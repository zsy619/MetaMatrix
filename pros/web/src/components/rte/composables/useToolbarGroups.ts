import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import {
  buildToolbarGroups,
  bumpToolbarUndoEpoch,
  currentToolbarUndoEpoch,
  isReadonlyToolVisible,
  migrateToolbarGroupButtons,
  moveToolbarGroup,
  READONLY_TOOLBAR_GROUP_IDS,
  readToolbarGroupOrder,
  RIBBON_TABS,
  ribbonGroupsFor,
  toolbarDropIndexFromBoxes,
  toolbarGroupLabels,
  toolbarOrdersEqual,
  TOOLBAR_GROUPS,
  type ToolbarDropBox,
} from '../../../utils/rteToolbarGroups'
import { FOCUS_TOOLBAR_KEYS, hiddenGroupPlaceholders, orderToolbarSearchGroups, readStoredRibbonTab, toolsForToolbar } from '../../../utils/rteToolbarOptimize'
import {
  isDefaultToolbarGroupConfig,
  moveGroupButton,
  readToolbarGroupButtons,
  toggleGroupButtonHidden,
  type ToolbarGroupButtonConfig,
  type ToolbarGroupButtonsByPanelId,
} from '../../../utils/rteToolbarGroupButtons'

type ToolLike = { key: string; kind?: string; label?: string }

type GroupLineBox = {
  left: number
  top: number
  width: number
  height: number
  seam: 'both' | 'before' | 'after' | 'none'
}

/** 组内按钮显隐与顺序的本地镜像。文档页不走 Pinia 文档 store，只能落在这里。 */
const GROUP_BUTTONS_STORE_KEY = 'metamatrix:rte-group-buttons'

type LocalGroupButtonMap = Record<string, Record<string, Required<ToolbarGroupButtonConfig>>>

function readLocalGroupButtonMap(): Record<string, ToolbarGroupButtonsByPanelId[string]> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const raw = localStorage.getItem(GROUP_BUTTONS_STORE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ToolbarGroupButtonsByPanelId[string]>) : {}
  } catch {
    return {}
  }
}

function writeLocalGroupButtonMap(map: LocalGroupButtonMap) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(GROUP_BUTTONS_STORE_KEY, JSON.stringify(map))
  } catch {
    /* 隐私模式 */
  }
}

/** 流式工具栏里分组本身不占盒子，按每一行按钮的外接矩形命中。 */
function groupLineBoxes(el: HTMLElement): GroupLineBox[] {
  const rect = el.getBoundingClientRect()
  if (getComputedStyle(el).display !== 'contents' && rect.width >= 8 && rect.height >= 8) {
    return [{ left: rect.left, top: rect.top, width: rect.width, height: rect.height, seam: 'both' }]
  }
  const rects = [...el.children]
    .filter((child): child is HTMLElement => child instanceof HTMLElement)
    .map((child) => child.getBoundingClientRect())
    .filter((item) => item.width >= 2 && item.height >= 2)
    .sort((a, b) => a.top - b.top || a.left - b.left)
  const lines: { left: number; right: number; top: number; bottom: number }[] = []
  for (const item of rects) {
    const line = lines.find((row) => Math.abs(row.top - item.top) < 10)
    if (!line) {
      lines.push({ left: item.left, right: item.right, top: item.top, bottom: item.bottom })
      continue
    }
    line.left = Math.min(line.left, item.left)
    line.right = Math.max(line.right, item.right)
    line.top = Math.min(line.top, item.top)
    line.bottom = Math.max(line.bottom, item.bottom)
  }
  return lines.map((line, index) => ({
    left: line.left,
    top: line.top,
    width: line.right - line.left,
    height: line.bottom - line.top,
    seam: lines.length === 1 ? 'both' : index === 0 ? 'before' : index === lines.length - 1 ? 'after' : 'none',
  }))
}

/** 顶栏分组顺序、拖拽排序，以及和页边距共用的 Ctrl+Z。监听在挂载时注册、卸载时移除。 */
export function useToolbarGroups<T extends ToolLike>(deps: {
  panelId: () => string | undefined
  expanded: () => boolean
  orderMap: () => Parameters<typeof readToolbarGroupOrder>[0]
  setPanelToolbarOrder: (panelId: string, order: readonly string[]) => void
  /** 组内按钮显隐与顺序的持久化入口（按面板）。 */
  buttonConfigMap: () => ToolbarGroupButtonsByPanelId | undefined
  /**
   * 画布 JSON 是否由 Pinia 文档 store 持有。
   * 知识库文档页自己加载文档、只存 html，store 里没有 currentData，
   * 这时组内顺序必须走本地镜像，否则上移/下移看起来毫无反应。
   */
  hasStoreDoc?: () => boolean
  setPanelGroupButtons: (
    panelId: string,
    groupId: string,
    config: ToolbarGroupButtonConfig | null,
  ) => void
  tools: () => readonly T[]
  primaryKeys: ReadonlySet<string>
  viewMode: () => string
  announce: (message: string) => void
  rootEl: Ref<HTMLElement | null>
  marginUndoArmed: () => boolean
  marginUndoStamp: () => number
  undoPageMargin: () => boolean
  disarmMarginUndo: () => void
  /** 拖动真正开始时把收起的工具栏展开，否则被裁掉的分组接不到指针。 */
  openToolbarRows?: () => void
  toolbarQuery?: () => string
  focusMode?: () => boolean
  /**
   * 是否可编辑。false 时工具栏只保留查看 / 导出 / 页面类按钮
 * （见 rteToolbarGroups 的 READONLY_TOOLBAR_GROUP_IDS）。
 * 不传则按可编辑处理。
   */
  editable?: () => boolean
}) {
  const localToolbarOrder = ref<string[] | null>(null)
  const toolbarOrderUndo = ref<string[][]>([])
  let toolbarUndoArmed = false
  let toolbarUndoStamp = 0
  const toolbarDropIndex = ref<number | null>(null)
  const toolbarDragSource = ref('')
  let toolbarDragId = ''

  const toolbarOrder = computed(() => {
    const panelId = deps.panelId()
    if (panelId) return readToolbarGroupOrder(deps.orderMap(), panelId)
    return readToolbarGroupOrder(
      localToolbarOrder.value ? { local: localToolbarOrder.value } : undefined,
      localToolbarOrder.value ? 'local' : '',
    )
  })

  const toolbarGroups = computed(() => {
    const tools = toolsForToolbar(deps.tools(), {
      expanded: deps.expanded(),
      querying: !!deps.toolbarQuery?.().trim(),
      primary: deps.primaryKeys,
    })
    const groups = buildToolbarGroups(tools, toolbarOrder.value, toolbarGroupButtonConfigs.value)
    if (deps.editable?.() !== false) return groups
    // 只读态：整组过滤掉会改内容的分组，组内再按白名单收一遍。
    return groups
      .filter((group) => READONLY_TOOLBAR_GROUP_IDS.includes(group.id))
      .map((group) => ({
        ...group,
        tools: group.tools.filter((tool) => isReadonlyToolVisible(group.id, tool.key)),
      }))
      .filter((group) => group.tools.length > 0)
  })

  const ribbonTab = ref(readStoredRibbonTab(
    typeof localStorage === 'undefined' ? null : localStorage.getItem('rte-ribbon-tab'),
    RIBBON_TABS.map((tab) => tab.id),
  ))
  /** 没有按钮的分组不占栏目。 */
  const ribbonTabs = computed(() =>
    RIBBON_TABS.filter((tab) => {
      // 只读态只保留查看 / 导出 / 页面这几个栏目。
      if (deps.editable?.() === false) {
        return tab.groups.some((id) => READONLY_TOOLBAR_GROUP_IDS.includes(id))
      }
      return tab.groups.some((id) => {
        if (toolbarGroups.value.some((group) => group.id === id)) return true
        const def = TOOLBAR_GROUPS.find((group) => group.id === id)
        return !!def && def.keys.length > 0
      })
    }),
  )
  function setRibbonTab(id: string) {
    const available = ribbonTabs.value.map((tab) => tab.id)
    const next = readStoredRibbonTab(id, available.length ? available : RIBBON_TABS.map((tab) => tab.id))
    if (!available.length && !RIBBON_TABS.some((tab) => tab.id === id)) return
    ribbonTab.value = next
    try {
      localStorage.setItem('rte-ribbon-tab', next)
    } catch {
      /* 隐私模式 */
    }
    const label = RIBBON_TABS.find((tab) => tab.id === next)?.label || next
    deps.announce(`功能区：${label}`)
    deps.openToolbarRows?.()
  }

  /** 最大化时只渲染当前分组。有搜索词时跨栏目列出匹配按钮。专注模式只留撤销、重做和查找。 */
  const visibleToolbarGroups = computed(() => {
    if (deps.focusMode?.()) {
      return toolbarGroups.value
        .filter((group) => group.id === 'edit')
        .map((group) => ({
          ...group,
          tools: group.tools.filter((tool) => (FOCUS_TOOLBAR_KEYS as readonly string[]).includes(tool.key)),
        }))
        .filter((group) => group.tools.length)
    }
    const query = deps.toolbarQuery?.().trim() || ''
    if (query) return orderToolbarSearchGroups(toolbarGroups.value, query, 24).groups
    if (!deps.expanded()) return toolbarGroups.value
    const allowIds = ribbonGroupsFor(ribbonTab.value)
    const visible = toolbarGroups.value.filter((group) => allowIds.includes(group.id))
    const defined = TOOLBAR_GROUPS.map((group) => ({ id: group.id, label: group.label, keyCount: group.keys.length }))
    const withPlaceholders = hiddenGroupPlaceholders(visible, allowIds, defined)
    if (withPlaceholders.length) return withPlaceholders
    const fallback = ribbonTabs.value[0]?.id
    if (fallback && fallback !== ribbonTab.value) ribbonTab.value = fallback
    const fallbackIds = ribbonGroupsFor(fallback || ribbonTab.value)
    return hiddenGroupPlaceholders(
      toolbarGroups.value.filter((group) => fallbackIds.includes(group.id)),
      fallbackIds,
      defined,
    )
  })

  /**
   * 组内按钮配置的本地镜像（按面板 → 分组）。
   * 画布页以 store 为准，文档页没有 store 文档，只能用这份镜像。
   */
  const localGroupButtons = ref<LocalGroupButtonMap>({})

  function loadLocalGroupButtons(panelId: string) {
    if (!panelId || localGroupButtons.value[panelId]) return
    const raw = readLocalGroupButtonMap()
    const panel = raw[panelId]
    const out: Record<string, Required<ToolbarGroupButtonConfig>> = {}
    for (const group of TOOLBAR_GROUPS) {
      const cfg = panel?.[group.id]
      if (!cfg) continue
      out[group.id] = readToolbarGroupButtons(
        { [panelId]: { [group.id]: cfg } } as ToolbarGroupButtonsByPanelId,
        panelId,
        group.id,
        group.keys,
      )
    }
    localGroupButtons.value = { ...localGroupButtons.value, [panelId]: out }
  }

  watch(
    () => deps.panelId(),
    (panelId) => {
      if (panelId) loadLocalGroupButtons(panelId)
    },
    { immediate: true },
  )

  /** 每个分组当前生效的组内按钮配置（已归一化）。旧分组 id 的配置先迁移到新分组。 */
  const toolbarGroupButtonConfigs = computed(() => {
    const map = migrateToolbarGroupButtons(deps.buttonConfigMap())
    const panelId = deps.panelId()
    const hasStoreDoc = deps.hasStoreDoc ? deps.hasStoreDoc() : !!deps.buttonConfigMap()
    const local = panelId ? localGroupButtons.value[panelId] : undefined
    const out: Record<string, Required<ToolbarGroupButtonConfig>> = {}
    for (const group of TOOLBAR_GROUPS) {
      const storeConfig = readToolbarGroupButtons(map, panelId, group.id, group.keys)
      const localConfig = local?.[group.id]
      out[group.id] = hasStoreDoc || !localConfig ? storeConfig : localConfig
    }
    return out
  })

  // 只读态切进来时，当前栏目可能落在被过滤掉的分组上（比如「编辑」）。
  // 这时把栏目拨到第一个可用的只读栏目，避免出现「无选中项」的功能区。
  // 放在 toolbarGroupButtonConfigs 之后：ribbonTabs 会算到 toolbarGroups，
  // 而 toolbarGroups 依赖 toolbarGroupButtonConfigs，提前求值会踩 TDZ。
  watch(
    () => [deps.editable?.() === false, ribbonTabs.value.join(',')] as const,
    ([readonly, tabs]) => {
      if (!readonly) return
      const available = tabs ? tabs.split(',') : []
      if (!available.length) return
      if (!available.includes(ribbonTab.value)) ribbonTab.value = available[0]!
    },
    { immediate: true },
  )

  /**
   * 某个分组里可配置的全部按钮（含被隐藏的），用于配置面板。
   * 列表按「当前生效顺序」返回：面板里看到的顺序 = 工具栏上的真实顺序，
   * 上移/下移才会立刻有视觉反馈（此前按默认顺序返回，调整后看起来没反应）。
   */
  function toolbarGroupButtonEntries(groupId: string) {
    const def = TOOLBAR_GROUPS.find((group) => group.id === groupId)
    if (!def) return []
    const config = toolbarGroupButtonConfigs.value[groupId]
    const labels = new Map(deps.tools().map((tool) => [tool.key, tool.label || tool.key]))
    const order = config.order
    const entries = def.keys
      .map((key, defaultIndex) => ({
        key,
        label: labels.get(key) || key,
        hidden: config.hidden.includes(key),
        order: order.indexOf(key),
        defaultIndex,
      }))
      .sort((a, b) => {
        const ao = a.order < 0 ? Number.MAX_SAFE_INTEGER : a.order
        const bo = b.order < 0 ? Number.MAX_SAFE_INTEGER : b.order
        if (ao !== bo) return ao - bo
        return a.defaultIndex - b.defaultIndex
      })
    return entries.map((entry, index) => ({
      ...entry,
      index,
      canMoveUp: index > 0,
      canMoveDown: index < entries.length - 1,
    }))
  }

  function restoreToolbarGroupButtons(groupId: string) {
    const def = TOOLBAR_GROUPS.find((group) => group.id === groupId)
    if (!def) return
    persistGroupButtonConfig(groupId, null)
    deps.announce(`${def.label}已恢复默认按钮`)
  }

  function persistGroupButtonConfig(groupId: string, config: ToolbarGroupButtonConfig | null) {
    const def = TOOLBAR_GROUPS.find((group) => group.id === groupId)
    if (!def) return
    const normalized =
      config && !isDefaultToolbarGroupConfig(config, def.keys) ? config : null
    const panelId = deps.panelId()
    if (!panelId) return
    deps.setPanelGroupButtons(panelId, groupId, normalized)
    // 本地镜像同步写一份：文档页没有画布 store，只靠 store 会「点了没反应」。
    const panel = { ...(localGroupButtons.value[panelId] || {}) }
    if (normalized) {
      panel[groupId] = {
        order: [...(normalized.order ?? [])],
        hidden: [...(normalized.hidden ?? [])],
      }
    } else {
      delete panel[groupId]
    }
    const nextLocal = { ...localGroupButtons.value, [panelId]: panel }
    localGroupButtons.value = nextLocal
    writeLocalGroupButtonMap(nextLocal)
  }

  /** 显示 / 隐藏某个组内按钮。 */
  function toggleToolbarGroupButton(groupId: string, key: string) {
    const def = TOOLBAR_GROUPS.find((group) => group.id === groupId)
    if (!def) return
    const current = toolbarGroupButtonConfigs.value[groupId]
    const next = toggleGroupButtonHidden(current, def.keys, key)
    if (!next) return
    persistGroupButtonConfig(groupId, next)
    deps.announce(`${def.label}分组：${key} ${(next.hidden ?? []).includes(key) ? '已隐藏' : '已显示'}`)
  }

  /** 组内按钮前后移动。dir: -1 上移，1 下移。 */
  function moveToolbarGroupButton(groupId: string, key: string, dir: -1 | 1) {
    const def = TOOLBAR_GROUPS.find((group) => group.id === groupId)
    if (!def) return
    const current = toolbarGroupButtonConfigs.value[groupId]
    const from = current.order.indexOf(key)
    if (from < 0) return
    const to = from + dir
    if (to < 0 || to >= current.order.length) return
    const next = moveGroupButton(current, def.keys, key, to)
    if (!next) return
    persistGroupButtonConfig(groupId, next)
    const label = toolbarGroupButtonEntries(groupId).find((e) => e.key === key)?.label || key
    deps.announce(`${def.label}分组：${label} 已${dir < 0 ? '上移' : '下移'}`)
  }

  /** 组内按钮置顶 / 置底（一次性挪到首尾）。 */
  function moveToolbarGroupButtonToEdge(groupId: string, key: string, edge: 'top' | 'bottom') {
    const def = TOOLBAR_GROUPS.find((group) => group.id === groupId)
    if (!def) return
    const current = toolbarGroupButtonConfigs.value[groupId]
    const from = current.order.indexOf(key)
    if (from < 0) return
    const to = edge === 'top' ? 0 : current.order.length - 1
    if (from === to) return
    const next = moveGroupButton(current, def.keys, key, to)
    if (!next) return
    persistGroupButtonConfig(groupId, next)
    const label = toolbarGroupButtonEntries(groupId).find((e) => e.key === key)?.label || key
    deps.announce(`${def.label}分组：${label} 已${edge === 'top' ? '置顶' : '置底'}`)
  }

  function applyToolbarOrder(next: readonly string[], recordUndo: boolean) {
    const prev = toolbarOrder.value
    if (toolbarOrdersEqual(prev, next)) return
    if (recordUndo) {
      toolbarOrderUndo.value = [...toolbarOrderUndo.value, prev].slice(-20)
      toolbarUndoStamp = bumpToolbarUndoEpoch()
      deps.disarmMarginUndo()
    }
    toolbarUndoArmed = recordUndo || toolbarOrderUndo.value.length > 0
    const panelId = deps.panelId()
    if (panelId) deps.setPanelToolbarOrder(panelId, next)
    else localToolbarOrder.value = [...next]
    deps.announce('工具栏分组顺序：' + toolbarGroupLabels(next))
  }

  /** 拖动过程中换位：不播报、不记撤销，松手时再记一次起点。 */
  function writeToolbarOrderSilent(next: readonly string[]) {
    if (toolbarOrdersEqual(toolbarOrder.value, next)) return
    const panelId = deps.panelId()
    if (panelId) deps.setPanelToolbarOrder(panelId, next)
    else localToolbarOrder.value = [...next]
  }

  function undoToolbarGroupOrder(): boolean {
    if (!toolbarUndoArmed || !toolbarOrderUndo.value.length) return false
    const prev = toolbarOrderUndo.value[toolbarOrderUndo.value.length - 1]!
    toolbarOrderUndo.value = toolbarOrderUndo.value.slice(0, -1)
    toolbarUndoArmed = toolbarOrderUndo.value.length > 0
    const panelId = deps.panelId()
    if (panelId) deps.setPanelToolbarOrder(panelId, prev)
    else localToolbarOrder.value = [...prev]
    deps.announce('工具栏分组顺序：' + toolbarGroupLabels(prev))
    return true
  }

  function noteToolbarOrderEdited() {
    toolbarUndoArmed = false
    deps.disarmMarginUndo()
  }

  function disarmToolbarUndo() {
    toolbarUndoArmed = false
  }

  function toolbarUndoIsNewer(marginStamp: number) {
    return toolbarUndoArmed && toolbarUndoStamp > marginStamp
  }

  /** 按下后移动这么多像素才算拖，避免点一下手柄就换位。 */
  const DRAG_START_PX = 3

  let toolbarPointerId = ''
  let toolbarPointerStartX = 0
  let toolbarPointerStartY = 0
  let toolbarGestureX = 0
  let toolbarGestureY = 0
  let toolbarDragFrame = 0
  let toolbarDragOrigin: string[] | null = null
  let toolbarRowsOpened = false
  let toolbarChip: HTMLDivElement | null = null
  let toolbarLiveX = 0
  let toolbarLiveY = 0
  let toolbarLiveApplied = false

  function clearDragChrome() {
    if (toolbarDragFrame) {
      cancelAnimationFrame(toolbarDragFrame)
      toolbarDragFrame = 0
    }
    toolbarChip?.remove()
    toolbarChip = null
    document.documentElement.classList.remove('rte-toolbar-dragging')
  }

  function dragChipLabel(id: string): string {
    if (typeof CSS === 'undefined' || typeof CSS.escape !== 'function') return id
    const sel = `[data-group-id="${CSS.escape(id)}"]`
    const root = deps.rootEl.value
    const label = root?.querySelector(`.rte-tool-group${sel} .rte-group-label`)
    const fromBar = label?.textContent?.trim()
    if (fromBar) return fromBar
    const capsule = document.querySelector(`.rte-more-group${sel} .rte-more-capsule`)
    return capsule?.textContent?.replace(/^[⠿\s]+/, '').trim() || id
  }

  function placeDragChip(clientX: number, clientY: number, id: string) {
    if (!toolbarChip) {
      toolbarChip = document.createElement('div')
      toolbarChip.className = 'rte-toolbar-drag-chip'
      document.body.appendChild(toolbarChip)
    }
    toolbarChip.textContent = dragChipLabel(id)
    toolbarChip.style.left = `${Math.round(clientX)}px`
    toolbarChip.style.top = `${Math.round(clientY)}px`
  }

  /** 主轴位移不明显时返回 0，改用中线，避免纵向换行时被误判成横向拖。 */
  function directionAlong(axis: 'x' | 'y'): -1 | 0 | 1 {
    const along = axis === 'x' ? toolbarGestureX : toolbarGestureY
    const across = axis === 'x' ? toolbarGestureY : toolbarGestureX
    if (Math.abs(along) < 8) return 0
    if (Math.abs(along) < Math.abs(across) * 0.75) return 0
    return along > 0 ? 1 : -1
  }

  function dropBoxesIn(root: ParentNode, selector: string, clip: DOMRect): ToolbarDropBox[] {
    const boxes: ToolbarDropBox[] = []
    for (const el of root.querySelectorAll<HTMLElement>(selector)) {
      const id = el.dataset.groupId || ''
      if (!id) continue
      const orderIndex = toolbarOrder.value.indexOf(id)
      if (orderIndex < 0) continue
      for (const rect of groupLineBoxes(el)) {
        const visibleW = Math.min(rect.left + rect.width, clip.right) - Math.max(rect.left, clip.left)
        const visibleH = Math.min(rect.top + rect.height, clip.bottom) - Math.max(rect.top, clip.top)
        if (visibleW < 8 || visibleH < 8) continue
        boxes.push({
          id,
          orderIndex,
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
          seam: rect.seam,
        })
      }
    }
    return boxes
  }

  function moreMenuAt(clientX: number, clientY: number): HTMLElement | null {
    for (const menu of document.querySelectorAll<HTMLElement>('.rte-more-menu')) {
      const rect = menu.getBoundingClientRect()
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return menu
      }
    }
    return null
  }

  function toolbarGroupDropIndexAt(clientX: number, clientY: number): number | null {
    const gesture = { dx: toolbarGestureX, dy: toolbarGestureY }
    const menu = moreMenuAt(clientX, clientY)
    if (menu) {
      return toolbarDropIndexFromBoxes(
        clientX,
        clientY,
        dropBoxesIn(menu, '.rte-more-group', menu.getBoundingClientRect()),
        'y',
        toolbarOrder.value.length,
        directionAlong('y'),
        gesture,
      )
    }
    const host = deps.rootEl.value?.querySelector('.rte-toolbar-tools')
    if (!(host instanceof HTMLElement)) return null
    return toolbarDropIndexFromBoxes(
      clientX,
      clientY,
      dropBoxesIn(host, '.rte-tool-group', host.getBoundingClientRect()),
      'x',
      toolbarOrder.value.length,
      directionAlong('x'),
      gesture,
    )
  }

  function autoScrollToolbar(clientX: number, clientY: number) {
    const menu = moreMenuAt(clientX, clientY)
    if (menu) {
      const rect = menu.getBoundingClientRect()
      const edge = 28
      if (clientY < rect.top + edge) menu.scrollTop -= 14
      else if (clientY > rect.bottom - edge) menu.scrollTop += 14
      return
    }
    const host = deps.rootEl.value?.querySelector('.rte-toolbar-tools')
    if (!(host instanceof HTMLElement)) return
    const rect = host.getBoundingClientRect()
    if (clientY < rect.top - 24 || clientY > rect.bottom + 24) return
    const edge = 36
    if (clientX < rect.left + edge) host.scrollLeft -= 18
    else if (clientX > rect.right - edge) host.scrollLeft += 18
  }

  function trackToolbarPointer(clientX: number, clientY: number) {
    if (!toolbarPointerId) return
    toolbarGestureX = clientX - toolbarPointerStartX
    toolbarGestureY = clientY - toolbarPointerStartY
    if (Math.hypot(toolbarGestureX, toolbarGestureY) < DRAG_START_PX) {
      if (toolbarDropIndex.value != null) toolbarDropIndex.value = null
      return
    }
    placeDragChip(clientX, clientY, toolbarPointerId)
    autoScrollToolbar(clientX, clientY)
    if (!toolbarRowsOpened) {
      toolbarRowsOpened = true
      const collapsed = !!deps.rootEl.value?.querySelector('.rte-toolbar.is-one-row')
      if (collapsed) deps.openToolbarRows?.()
      if (collapsed) {
        toolbarDragFrame = requestAnimationFrame(() => {
          toolbarDragFrame = 0
        })
        return
      }
    }
    if (toolbarDragFrame) return
    const index = toolbarGroupDropIndexAt(clientX, clientY)
    const next = index == null ? null : moveToolbarGroup(toolbarOrder.value, toolbarPointerId, index)
    const shown = next ? index : null
    if (toolbarDropIndex.value !== shown) toolbarDropIndex.value = shown
    if (!next || index == null) return
    toolbarLiveApplied = true
    toolbarLiveX = clientX
    toolbarLiveY = clientY
    writeToolbarOrderSilent(next)
    toolbarDragFrame = requestAnimationFrame(() => {
      toolbarDragFrame = 0
    })
  }

  function finishToolbarPointer(clientX: number, clientY: number) {
    const id = toolbarPointerId
    const origin = toolbarDragOrigin
    toolbarGestureX = clientX - toolbarPointerStartX
    toolbarGestureY = clientY - toolbarPointerStartY
    const moved = Math.hypot(toolbarGestureX, toolbarGestureY) >= DRAG_START_PX
    const index = id && moved ? toolbarGroupDropIndexAt(clientX, clientY) : null
    clearDragChrome()
    toolbarPointerId = ''
    toolbarDragSource.value = ''
    toolbarDropIndex.value = null
    toolbarDragOrigin = null
    toolbarRowsOpened = false
    toolbarGestureX = 0
    toolbarGestureY = 0
    if (!id || !moved || deps.viewMode() !== 'edit') return
    const sameSpot =
      toolbarLiveApplied && Math.hypot(clientX - toolbarLiveX, clientY - toolbarLiveY) < 2
    if (index != null && !sameSpot) {
      const next = moveToolbarGroup(toolbarOrder.value, id, index)
      if (next) writeToolbarOrderSilent(next)
    }
    if (!origin || toolbarOrdersEqual(origin, toolbarOrder.value)) return
    toolbarOrderUndo.value = [...toolbarOrderUndo.value, origin].slice(-20)
    toolbarUndoStamp = bumpToolbarUndoEpoch()
    deps.disarmMarginUndo()
    toolbarUndoArmed = true
    deps.announce('工具栏分组顺序：' + toolbarGroupLabels(toolbarOrder.value))
  }

  function onWindowToolbarPointerMove(event: PointerEvent) {
    trackToolbarPointer(event.clientX, event.clientY)
  }

  function onWindowToolbarPointerUp(event: PointerEvent) {
    if (!toolbarPointerId) return
    finishToolbarPointer(event.clientX, event.clientY)
  }

  function onWindowToolbarPointerCancel() {
    // 指针被系统取消时不按取消事件的坐标落点，恢复拖动前的分组顺序。
    if (!toolbarPointerId) return
    const origin = toolbarDragOrigin
    clearDragChrome()
    toolbarPointerId = ''
    toolbarDragSource.value = ''
    toolbarDropIndex.value = null
    toolbarDragOrigin = null
    toolbarRowsOpened = false
    toolbarGestureX = 0
    toolbarGestureY = 0
    if (origin && !toolbarOrdersEqual(origin, toolbarOrder.value)) writeToolbarOrderSilent([...origin])
    toolbarLiveApplied = false
  }

  function onToolbarHandlePointerDown(id: string, event: PointerEvent) {
    if (deps.viewMode() !== 'edit' || event.button !== 0) return
    toolbarPointerId = id
    toolbarDragSource.value = id
    toolbarPointerStartX = event.clientX
    toolbarPointerStartY = event.clientY
    toolbarGestureX = 0
    toolbarGestureY = 0
    toolbarDropIndex.value = null
    toolbarDragOrigin = [...toolbarOrder.value]
    toolbarRowsOpened = false
    toolbarLiveApplied = false
    document.documentElement.classList.add('rte-toolbar-dragging')
    const handle = event.currentTarget
    if (handle instanceof HTMLElement) {
      handle.focus()
      try {
        handle.setPointerCapture?.(event.pointerId)
      } catch {
        /* 合成指针事件没有有效 pointerId */
      }
    }
    event.preventDefault()
  }

  function onToolbarHandlePointerMove(event: PointerEvent) {
    trackToolbarPointer(event.clientX, event.clientY)
  }

  function onToolbarHandlePointerUp(event: PointerEvent) {
    if (!toolbarPointerId) return
    finishToolbarPointer(event.clientX, event.clientY)
  }

  function onToolbarGroupDragStart(id: string, event: DragEvent) {
    if (toolbarPointerId || deps.viewMode() !== 'edit') {
      event.preventDefault()
      return
    }
    toolbarDragId = id
    toolbarDragSource.value = id
    toolbarPointerStartX = event.clientX
    toolbarPointerStartY = event.clientY
    toolbarGestureX = 0
    toolbarGestureY = 0
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', id)
    }
  }

  function onToolbarGroupDragOver(event: DragEvent) {
    if (toolbarPointerId || !toolbarDragId || deps.viewMode() !== 'edit') return
    toolbarGestureX = event.clientX - toolbarPointerStartX
    toolbarGestureY = event.clientY - toolbarPointerStartY
    const index = toolbarGroupDropIndexAt(event.clientX, event.clientY)
    if (toolbarDropIndex.value !== index) toolbarDropIndex.value = index
  }

  function onWindowToolbarDragOver(event: DragEvent) {
    if (toolbarPointerId || !toolbarDragId || deps.viewMode() !== 'edit') return
    event.preventDefault()
    toolbarGestureX = event.clientX - toolbarPointerStartX
    toolbarGestureY = event.clientY - toolbarPointerStartY
    const index = toolbarGroupDropIndexAt(event.clientX, event.clientY)
    if (toolbarDropIndex.value !== index) toolbarDropIndex.value = index
  }

  function onToolbarGroupDrop() {
    if (!toolbarDragId || toolbarDropIndex.value == null) return
    const next = moveToolbarGroup(toolbarOrder.value, toolbarDragId, toolbarDropIndex.value)
    if (next) applyToolbarOrder(next, true)
    toolbarDragId = ''
    toolbarDragSource.value = ''
    toolbarDropIndex.value = null
  }

  function onWindowToolbarDrop(event: DragEvent) {
    if (!toolbarDragId) return
    event.preventDefault()
    onToolbarGroupDrop()
  }

  function onWindowToolbarUndo(event: KeyboardEvent) {
    if (!toolbarUndoArmed && !deps.marginUndoArmed()) return
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
    if (event.key.toLowerCase() !== 'z') return
    const target = event.target
    const root = deps.rootEl.value
    if (target instanceof Element && target.closest('input, textarea') && !root?.contains(target)) return
    const inThis = target instanceof Node && !!root?.contains(target)
    if (target instanceof Element) {
      const host = target.closest('.rte-root')
      if (host && host !== root) return
    }
    const stamp = deps.marginUndoArmed() ? deps.marginUndoStamp() : toolbarUndoStamp
    if (!inThis && stamp !== currentToolbarUndoEpoch()) return
    const undone = deps.marginUndoArmed() ? deps.undoPageMargin() : undoToolbarGroupOrder()
    if (!undone) return
    event.preventDefault()
    event.stopPropagation()
  }

  function onToolbarGroupDragEnd() {
    window.setTimeout(() => {
      if (toolbarPointerId) return
      toolbarDragId = ''
      toolbarDragSource.value = ''
      toolbarDropIndex.value = null
      document.documentElement.classList.remove('rte-toolbar-dragging')
    }, 50)
  }

  function onToolbarGroupKeydown(id: string, event: KeyboardEvent) {
    if (deps.viewMode() !== 'edit' || !event.altKey) return
    const dir = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!dir) return
    event.preventDefault()
    const order = toolbarOrder.value
    const index = order.indexOf(id)
    if (index < 0) return
    const next = moveToolbarGroup(order, id, dir < 0 ? index - 1 : index + 2)
    if (next) applyToolbarOrder(next, true)
  }

  onMounted(() => {
    window.addEventListener('pointermove', onWindowToolbarPointerMove)
    window.addEventListener('pointerup', onWindowToolbarPointerUp)
    window.addEventListener('pointercancel', onWindowToolbarPointerCancel)
    window.addEventListener('dragover', onWindowToolbarDragOver)
    window.addEventListener('drop', onWindowToolbarDrop)
    window.addEventListener('keydown', onWindowToolbarUndo, true)
  })
  onBeforeUnmount(() => {
    clearDragChrome()
    window.removeEventListener('pointermove', onWindowToolbarPointerMove)
    window.removeEventListener('pointerup', onWindowToolbarPointerUp)
    window.removeEventListener('pointercancel', onWindowToolbarPointerCancel)
    window.removeEventListener('dragover', onWindowToolbarDragOver)
    window.removeEventListener('drop', onWindowToolbarDrop)
    window.removeEventListener('keydown', onWindowToolbarUndo, true)
  })

  return {
    toolbarOrder,
    toolbarGroups,
    visibleToolbarGroups,
    ribbonTab,
    ribbonTabs,
    setRibbonTab,
    toolbarGroupButtonConfigs,
    toolbarGroupButtonEntries,
    toggleToolbarGroupButton,
    restoreToolbarGroupButtons,
    moveToolbarGroupButton,
    moveToolbarGroupButtonToEdge,
    toolbarDropIndex,
    toolbarDragSource,
    undoToolbarGroupOrder,
    noteToolbarOrderEdited,
    disarmToolbarUndo,
    toolbarUndoIsNewer,
    onToolbarHandlePointerDown,
    onToolbarHandlePointerMove,
    onToolbarHandlePointerUp,
    onToolbarGroupDragStart,
    onToolbarGroupDragOver,
    onToolbarGroupDrop,
    onToolbarGroupDragEnd,
    onToolbarGroupKeydown,
  }
}
