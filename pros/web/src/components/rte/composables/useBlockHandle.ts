import { nextTick, ref, type Ref, type ShallowRef } from 'vue'
import { ElMessage } from 'element-plus'
import type { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { Fragment } from '@tiptap/pm/model'
import { reorderIndexes } from '../../../utils/rteBatch3'
import { moveHeadingAt } from '../../../utils/rteHeadingSection'
import { blockHandleLeft, proseContentLeft } from '../../../utils/rteGutter'
import { createRafScheduler } from '../../../utils/rteRafSchedule'
import { pickBlockHandleTarget, type BlockCandidate } from '../../../utils/rteBlockHandleTarget'
import { pickScoredBlock, type NestedBlockCandidate } from '../../../utils/rteBlockHandleScore'

/** 指针离开「+」/面板后的宽限期：够跨过两者之间的空隙，又不至于赖着不走。 */
const BLOCK_MENU_CLOSE_DELAY_MS = 200

/** 块手柄、块菜单与块拖拽。模板绑定名与原先一致。 */
export function useBlockHandle(deps: {
  editor: ShallowRef<Editor | undefined>
  viewMode: () => { value: string }
  rteRootEl: Ref<HTMLElement | null>
  /**
   * 选区浮动工具条（字体 / 字号 / 加粗那条）此刻是否会出现。
   * 为真时收起「+」与块操作面板：两个浮层抢同一块地方会互相遮挡。
   */
  selectionBubbleActive?: () => boolean
}) {
/** —— 块操作：全选当前块 / 复制块 / 上移下移 —— */
function getTopLevelBlockRange(): { from: number; to: number; node: { type: { name: string }; nodeSize: number; copy: (c?: unknown) => unknown } } | null {
  const ed = deps.editor.value
  if (!ed) return null
  const { $from } = ed.state.selection
  if ($from.depth < 1) return null
  const depth = 1
  const from = $from.before(depth)
  const node = $from.node(depth)
  return { from, to: from + node.nodeSize, node: node as any }
}

function selectCurrentBlock() {
  const ed = deps.editor.value
  const range = getTopLevelBlockRange()
  if (!ed || !range) {
    ElMessage.warning('无法选中当前块')
    return
  }
  try {
    ed.view.dispatch(
      ed.state.tr.setSelection(NodeSelection.create(ed.state.doc, range.from)),
    )
    ed.view.focus()
  } catch {
    ed.chain().focus().setTextSelection({ from: range.from, to: range.to }).run()
  }
}

/**
 * 选中第 index 个顶层块。
 *
 * 移动端长按正文时要先选中块、再弹块操作面板，
 * 这里把「按下标选中」单独暴露出去。
 */
function selectBlockAt(index: number): boolean {
  const ed = deps.editor.value
  if (!ed || ed.isDestroyed) return false
  const doc = ed.state.doc
  if (index < 0 || index >= doc.childCount) return false
  let pos = 0
  for (let i = 0; i < index; i += 1) pos += doc.child(i).nodeSize
  try {
    ed.view.dispatch(ed.state.tr.setSelection(NodeSelection.create(doc, pos)))
  } catch {
    return false
  }
  return true
}

function duplicateCurrentBlock() {
  const ed = deps.editor.value
  const range = getTopLevelBlockRange()
  if (!ed || !range) {
    ElMessage.warning('无法复制当前块')
    return
  }
  const copy = range.node.copy((range.node as any).content)
  const tr = ed.state.tr.insert(range.to, copy as any)
  ed.view.dispatch(tr.scrollIntoView())
  ed.view.focus()
  ElMessage.success('已复制当前块')
}

function moveCurrentBlock(dir: -1 | 1) {
  const ed = deps.editor.value
  if (!ed) return
  const { $from } = ed.state.selection
  if ($from.depth < 1) return
  const index = $from.index(0)
  const doc = ed.state.doc
  const targetIndex = index + dir
  if (targetIndex < 0 || targetIndex >= doc.childCount) {
    ElMessage.info(dir < 0 ? '已在最顶部' : '已在最底部')
    return
  }
  const current = doc.child(index)
  if (current?.type.name === 'heading') {
    const pos = $from.before(1)
    if (!moveHeadingAt(ed, pos, dir)) ElMessage.info(dir < 0 ? '已在最顶部' : '已在最底部')
    return
  }
  const children: ReturnType<typeof doc.child>[] = []
  doc.forEach((child) => {
    children.push(child)
  })
  const [moved] = children.splice(index, 1)
  children.splice(targetIndex, 0, moved)
  const copies = children.map((c) => c.copy(c.content))
  let tr = ed.state.tr
  tr = tr.replaceWith(0, doc.content.size, Fragment.from(copies))
  let selPos = 0
  for (let i = 0; i < targetIndex; i += 1) selPos += children[i].nodeSize
  try {
    tr = tr.setSelection(NodeSelection.create(tr.doc, selPos)).scrollIntoView()
  } catch {
    /* ignore */
  }
  ed.view.dispatch(tr)
  ed.view.focus()
}


/** 列表项拖到同一列表的另一项前后时，只移动这一项，不搬走整个列表。 */

/** 拖列表项时，落点线画在同一列表的两项之间，而不是整个列表前后。 */
function nestedListGapLine(source: HTMLElement, canvas: HTMLElement, clientY: number): number | null {
  if (source.tagName !== 'LI') return null
  const list = source.parentElement
  if (!list || !/^(UL|OL)$/.test(list.tagName)) return null
  const listRect = list.getBoundingClientRect()
  if (clientY < listRect.top - 4 || clientY > listRect.bottom + 4) return null
  const items = Array.from(list.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el.tagName === 'LI')
  if (items.length < 2) return null
  let gap = items.length
  for (let i = 0; i < items.length; i += 1) {
    const rect = items[i]!.getBoundingClientRect()
    if (clientY < rect.top + rect.height / 2) {
      gap = i
      break
    }
  }
  const canvasRect = canvas.getBoundingClientRect()
  const edge = gap >= items.length
    ? items[items.length - 1]!.getBoundingClientRect().bottom
    : items[gap]!.getBoundingClientRect().top
  return edge - canvasRect.top + canvas.scrollTop
}

function moveNestedListItem(source: HTMLElement, clientY: number): boolean {
  if (source.tagName !== 'LI') return false
  const list = source.parentElement
  if (!list || !/^(UL|OL)$/.test(list.tagName)) return false
  const ed = deps.editor.value
  if (!ed) return false
  const listRect = list.getBoundingClientRect()
  if (clientY < listRect.top - 4 || clientY > listRect.bottom + 4) return false
  const items = Array.from(list.children).filter((el): el is HTMLElement => el instanceof HTMLElement && el.tagName === 'LI')
  const from = items.indexOf(source)
  if (from < 0 || items.length < 2) return false
  let gap = items.length
  for (let i = 0; i < items.length; i += 1) {
    const rect = items[i]!.getBoundingClientRect()
    if (clientY < rect.top + rect.height / 2) {
      gap = i
      break
    }
  }
  if (gap === from || gap === from + 1) return true
  const view = ed.view
  let sourcePos = -1
  try {
    sourcePos = view.posAtDOM(source, 0) - 1
  } catch {
    return false
  }
  const sourceNode = view.state.doc.nodeAt(sourcePos)
  if (!sourceNode || (sourceNode.type.name !== 'listItem' && sourceNode.type.name !== 'taskItem')) return false
  const positions = items.map((item) => {
    try {
      return view.posAtDOM(item, 0) - 1
    } catch {
      return -1
    }
  })
  if (positions.some((pos) => pos < 0)) return false
  const insertPos = gap >= items.length ? positions[items.length - 1]! + (view.state.doc.nodeAt(positions[items.length - 1]!)?.nodeSize ?? 0) : positions[gap]!
  let tr = view.state.tr.delete(sourcePos, sourcePos + sourceNode.nodeSize)
  const mapped = tr.mapping.map(insertPos)
  tr = tr.insert(mapped, sourceNode)
  view.dispatch(tr)
  return true
}

function moveTopLevelBlock(from: number, toGap: number) {
  const ed = deps.editor.value
  if (!ed) return
  const doc = ed.state.doc
  const order = reorderIndexes(doc.childCount, from, toGap)
  if (!order) return
  const children: Array<ReturnType<typeof doc.child>> = []
  doc.forEach((child) => {
    children.push(child)
  })
  const copies = order.map((index) => {
    const node = children[index]!
    return node.copy(node.content)
  })
  let tr = ed.state.tr.replaceWith(0, doc.content.size, Fragment.from(copies))
  let selPos = 0
  const dest = toGap > from ? toGap - 1 : toGap
  for (let i = 0; i < dest; i += 1) selPos += copies[i]!.nodeSize
  try {
    tr = tr.setSelection(NodeSelection.create(tr.doc, selPos)).scrollIntoView()
  } catch {
    /* 选区落在原子块上失败时仍保留新顺序 */
  }
  ed.view.dispatch(tr)
  ed.view.focus()
}

/**
 * 块手柄状态。
 *
 * `index` 一直是**顶层块**的下标（拖拽重排只支持顶层）；
 * `depth` / `targetId` 描述「手柄当前贴在哪个更内层的块上」——
 * 指针在列表项里时，手柄应贴在列表项而不是外层列表（清单 017）。
 */
const blockHandle = ref({ visible: false, top: 0, left: 0, index: -1, depth: 0, targetId: '' })
const blockDropLine = ref<number | null>(null)
let nestedHoverEl: HTMLElement | null = null
let nestedDragEl: HTMLElement | null = null
let blockDragFrom = -1
let blockDropGap = 0
const blockDragRaf = createRafScheduler()
let pendingDragOver: { canvas: HTMLElement; clientY: number } | null = null
/** 刚拖完块时忽略紧接着的 click，避免松手又把块菜单打开。 */
let gripDragged = false

function topLevelBlockElements(canvas: HTMLElement): HTMLElement[] {
  const prose = canvas.querySelector('.ProseMirror')
  if (!prose) return []
  return Array.from(prose.children).filter((el): el is HTMLElement => el instanceof HTMLElement)
}

function blockGapAt(canvas: HTMLElement, clientY: number) {
  const blocks = topLevelBlockElements(canvas)
  const canvasRect = canvas.getBoundingClientRect()
  let gap = blocks.length
  for (let i = 0; i < blocks.length; i += 1) {
    const rect = blocks[i]!.getBoundingClientRect()
    if (clientY < rect.top + rect.height / 2) {
      gap = i
      break
    }
  }
  const edge =
    gap >= blocks.length
      ? (blocks.at(-1)?.getBoundingClientRect().bottom ?? canvasRect.top)
      : blocks[gap]!.getBoundingClientRect().top
  return { gap, line: edge - canvasRect.top + canvas.scrollTop }
}

const blockMenuOpen = ref(false)
const blockMenuIndex = ref(-1)
const bubbleSwatch = ref<'text' | 'highlight' | null>(null)
/** 面板是否被点击「钉住」；悬停打开的面板移开指针就关。 */
const blockMenuPinned = ref(false)
/** 指针从「+」挪到面板的宽限期，避免中途误关。 */
let blockMenuCloseTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 手柄左边界（相对 canvas 左边界）。
 *
 * 手柄整体落在正文左侧的留白（gutter）里，右边缘始终在正文左边界之前，
 * 因此不会盖住每行的第一个字，点击首字前也能正常放置光标。
 */
function handleLeftFor(canvas: HTMLElement, blockRect: { left: number }): number {
  const canvasRect = canvas.getBoundingClientRect()
  const prose = canvas.querySelector('.ProseMirror') as HTMLElement | null
  // 正文内容左边界；找不到 ProseMirror 时退回块自身的左边界。
  const contentLeft = prose ? proseContentLeft(prose) : blockRect.left
  const left = blockHandleLeft(contentLeft, canvasRect.left)
  // 留白被外部样式挤掉时也不要跑到 canvas 之外，避免手柄被裁掉。
  return Math.max(0, Math.round(left))
}

/**
 * 在顶层块内部找「指针真正指向的那个内层块」（清单 017）。
 *
 * 只看带 `data-block-id` 的内层元素：这些是 blockIdentity 认定的身份块
 * （D3 约定：顶层 + 一级嵌套），数量可控，不必遍历所有后代节点。
 * 容器白名单沿用 blockIdentity 的 IDENTITY_NEST_PARENTS，再加列表类容器
 * （列表项是最容易「误抓父块」的场景）。
 */
/**
 * 从 DOM 元素反推 TipTap 节点名。
 *
 * ProseMirror 渲染出来的是 HTML 标签（ul / ol / li / div…），
 * 但白名单里写的是节点名（bulletList / orderedList / listItem…）。
 * 优先读 ProseMirror 挂在 DOM 上的 `data-type`（自定义节点会带），
 * 读不到就退回一张标签 → 节点名的映射表。
 */
function rteNodeNameOf(el: Element | null): string {
  if (!el) return ''
  const explicit = el.getAttribute('data-type')
  if (explicit) return explicit
  const tag = el.tagName.toLowerCase()
  const map: Record<string, string> = {
    ul: 'bulletList',
    ol: 'orderedList',
    li: 'listItem',
    p: 'paragraph',
    h1: 'heading',
    h2: 'heading',
    h3: 'heading',
    h4: 'heading',
    h5: 'heading',
    h6: 'heading',
    blockquote: 'blockquote',
    pre: 'codeBlock',
    hr: 'horizontalRule',
    img: 'image',
    table: 'table',
    tr: 'tableRow',
    td: 'tableCell',
    th: 'tableHeader',
  }
  return map[tag] ?? tag
}

const NESTED_HANDLE_CONTAINERS = ['bulletList', 'orderedList', 'taskList', 'callout', 'toggleBlock', 'column', 'tabPane', 'timelineItem', 'blockquote']

function pickNestedBlockTarget(
  topBlock: HTMLElement,
  x: number,
  y: number,
): { id: string; rect: DOMRect; el: HTMLElement } | null {
  // 候选 = 列表项 + 带身份 id 的块。
  //
  // 为什么不能只靠 `[data-block-id]`：listItem 不在 blockIdentity 的
  // IDENTITY_ATTR_TYPES 里，属性在解析时就被丢掉了（存储的 HTML 有，DOM 上没有），
  // 于是「列表项内抓父块」永远修不掉。
  // 这里自己按 DOM 结构收集，不动身份块语义（改那里会波及协同与补丁链路）。
  const nestedEls = Array.from(topBlock.querySelectorAll<HTMLElement>('li, [data-block-id]')).filter(
    (el) => el !== topBlock,
  )
  if (!nestedEls.length) return null
  const candidates: NestedBlockCandidate[] = []
  const rects = new Map<HTMLElement, DOMRect>()
  nestedEls.forEach((el, i) => {
    const rect = el.getBoundingClientRect()
    rects.set(el, rect)
    candidates.push({
      index: i,
      depth: 1,
      // 容器类型用 TipTap 的**节点名**（bulletList / orderedList / callout…），
      // 不是 HTML 标签名（ul / ol / div），否则白名单永远匹配不上。
      // 对列表项来说父元素就是 ul/ol → bulletList/orderedList，正好命中白名单。
      containerType: rteNodeNameOf(el.parentElement),
      type: rteNodeNameOf(el),
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      right: rect.right,
    })
  })
  const picked = pickScoredBlock(candidates, { x, y }, { allowedContainers: NESTED_HANDLE_CONTAINERS })
  if (!picked) return null
  const el = nestedEls[picked.index]
  if (!el) return null
  const rect = rects.get(el)
  if (!rect) return null
  return { id: el.getAttribute('data-block-id') || '', rect, el }
}

function onCanvasBlockHover(event: MouseEvent) {
  if (deps.viewMode().value !== 'edit' || blockDragFrom >= 0) return
  // 选中文字时字体菜单会浮在选区上方，「+」必须让位（清单：选区与块手柄互斥）。
  if (deps.selectionBubbleActive?.()) {
    suppressBlockHandle()
    return
  }
  const target = event.target as HTMLElement | null
  if (target?.closest?.('.rte-block-menu, .rte-block-tools')) return
  const canvas = event.currentTarget as HTMLElement
  const blocks = topLevelBlockElements(canvas)
  const canvasRect = canvas.getBoundingClientRect()
  // 判定抽到纯函数里：包含优先、重叠取更内层、缝隙里按垂直距离兜底（清单 017）。
  const candidates: BlockCandidate[] = blocks.map((el, i) => {
    const rect = el.getBoundingClientRect()
    return { index: i, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right }
  })
  const picked = pickBlockHandleTarget(candidates, { x: event.clientX, y: event.clientY })
  if (picked) {
    const rect = blocks[picked.index]!.getBoundingClientRect()
    // 顶层块命中后，再看指针是不是落在某个**内层**块（列表项 / 引用内段落）上：
    // 是的话手柄贴内层，避免「列表项内抓父块」。
    const nested = pickNestedBlockTarget(blocks[picked.index]!, event.clientX, event.clientY)
    nestedHoverEl = nested?.el ?? null
    const targetRect = nested?.rect ?? rect
    blockHandle.value = {
      visible: true,
      top: targetRect.top - canvasRect.top + canvas.scrollTop,
      left: handleLeftFor(canvas, targetRect),
      index: picked.index,
      depth: nested ? 1 : 0,
      targetId: nested?.id ?? '',
    }
    return
  }
  blockHandle.value = { ...blockHandle.value, visible: false, index: -1 }
}

function hideBlockHandle() {
  if (blockDragFrom >= 0) return
  cancelBlockMenuClose()
  blockHandle.value = { ...blockHandle.value, visible: false, index: -1 }
  blockMenuOpen.value = false
  blockMenuPinned.value = false
}

/**
 * 选区变化后同步一次：键盘选区（Shift+方向键）不会触发 mousemove，
 * 只靠悬停判定会让「+」在字体菜单出现后还留在原地。
 */
function syncBlockHandleForSelection() {
  if (blockDragFrom >= 0) return
  if (!deps.selectionBubbleActive?.()) return
  suppressBlockHandle()
}

/** 收起「+」与块操作面板（拖拽中不动，拖完再由悬停恢复）。 */
function suppressBlockHandle() {
  cancelBlockMenuClose()
  blockHandle.value = { ...blockHandle.value, visible: false, index: -1 }
  blockMenuOpen.value = false
  blockMenuPinned.value = false
}

/**
 * 面板的开关只有两条路：悬停打开（移开即关）与点击钉住（再点一次才关）。
 * 两者共用一个关闭计时，指针在「+」与面板之间移动时不误关。
 */
function cancelBlockMenuClose() {
  if (blockMenuCloseTimer) {
    clearTimeout(blockMenuCloseTimer)
    blockMenuCloseTimer = null
  }
}

/** 指针进入「+」：直接亮出块操作面板，不抢正文焦点。 */
function onBlockAddEnter() {
  cancelBlockMenuClose()
  const index = blockHandle.value.index
  if (index < 0) return
  if (blockMenuOpen.value && blockMenuIndex.value === index) return
  blockMenuIndex.value = index
  blockMenuOpen.value = true
  blockMenuPinned.value = false
}

/** 指针进入面板：只取消关闭计时。 */
function onBlockPanelEnter() {
  cancelBlockMenuClose()
}

/** 指针离开「+」或面板：延迟关闭；只是挪到另一个部件上时不关。 */
function onBlockPanelLeave(event: MouseEvent) {
  const next = event.relatedTarget as Element | null
  if (next && typeof next.closest === 'function') {
    if (next.closest('.rte-block-tools, .rte-block-menu')) return
  }
  cancelBlockMenuClose()
  blockMenuCloseTimer = setTimeout(() => {
    blockMenuCloseTimer = null
    blockMenuOpen.value = false
    blockMenuPinned.value = false
  }, BLOCK_MENU_CLOSE_DELAY_MS)
}

function toggleBlockMenu() {
  const index = blockHandle.value.index
  // 点击「+」是钉住：钉住后再点一次才关闭；悬停打开的面板不因这次点击消失。
  if (
    blockMenuOpen.value &&
    blockMenuPinned.value &&
    blockMenuIndex.value === index
  ) {
    blockMenuOpen.value = false
    blockMenuPinned.value = false
    return
  }
  blockMenuIndex.value = index
  blockMenuOpen.value = blockMenuIndex.value >= 0
  blockMenuPinned.value = blockMenuOpen.value
  if (blockMenuOpen.value) focusBlockMenuSoon()
}


/** 长按落在列表项上时，把手柄贴到这一项，触摸拖动才能只移动这一项。 */
function attachNestedHandleAtPoint(index: number, x: number, y: number) {
  const canvas = deps.rteRootEl.value?.querySelector('.rte-canvas') as HTMLElement | null
  if (!canvas) return
  const top = topLevelBlockElements(canvas)[index]
  if (!top) return
  const nested = pickNestedBlockTarget(top, x, y)
  nestedHoverEl = nested?.el ?? null
  if (!nested) return
  const canvasRect = canvas.getBoundingClientRect()
  blockHandle.value = {
    ...blockHandle.value,
    visible: true,
    top: nested.rect.top - canvasRect.top + canvas.scrollTop,
    left: handleLeftFor(canvas, nested.rect),
    index,
    depth: 1,
    targetId: nested.id,
  }
}

function placeBlockToolsAtIndex(index: number) {
  const canvas = deps.rteRootEl.value?.querySelector('.rte-canvas') as HTMLElement | null
  if (!canvas) return
  const el = topLevelBlockElements(canvas)[index]
  if (!el) return
  const canvasRect = canvas.getBoundingClientRect()
  const rect = el.getBoundingClientRect()
  blockHandle.value = {
    visible: true,
    top: rect.top - canvasRect.top + canvas.scrollTop,
    left: handleLeftFor(canvas, rect),
    index,
    depth: 0,
    targetId: el.getAttribute('data-block-id') || '',
  }
}

function focusBlockMenuSoon() {
  void nextTick(() => {
    const btn = deps.rteRootEl.value?.querySelector(
      '.rte-block-menu [role="menuitem"]',
    ) as HTMLButtonElement | null
    btn?.focus()
  })
}

function openBlockMenuForSelection() {
  const ed = deps.editor.value
  if (!ed || deps.viewMode().value !== 'edit') return
  const index = ed.state.selection.$from.index(0)
  placeBlockToolsAtIndex(index)
  blockMenuIndex.value = index
  blockMenuOpen.value = true
  blockMenuPinned.value = true
  focusBlockMenuSoon()
}

function onBlockMenuKeydown(event: KeyboardEvent) {
  const menu = event.currentTarget as HTMLElement
  const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'))
  const current = items.indexOf(document.activeElement as HTMLButtonElement)
  if (event.key === 'Escape') {
    event.preventDefault()
    blockMenuOpen.value = false
    blockMenuPinned.value = false
    deps.editor.value?.commands.focus()
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  if (!items.length) return
  const next =
    event.key === 'ArrowDown'
      ? (current + 1) % items.length
      : (current - 1 + items.length) % items.length
  items[next]?.focus()
}

function focusTopLevelBlock(index: number): boolean {
  const ed = deps.editor.value
  if (!ed) return false
  if (index < 0 || index >= ed.state.doc.childCount) return false
  let pos = 0
  ed.state.doc.forEach((_node, offset, i) => {
    if (i === index) pos = offset
  })
  const node = ed.state.doc.child(index)
  const inside = Math.min(pos + 1, Math.max(pos, pos + node.nodeSize - 1))
  try {
    ed.chain().focus().setTextSelection(inside).run()
    return true
  } catch {
    return false
  }
}

type BlockTurn =
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'ordered'
  | 'task'
  | 'code'
  | 'quote'
  | 'info'
  | 'warn'
  | 'success'
  | 'error'

function turnHoveredBlock(kind: BlockTurn) {
  const index = blockMenuIndex.value
  if (!focusTopLevelBlock(index)) return
  const ed = deps.editor.value
  if (!ed) return
  const chain = ed.chain().focus()
  if (kind === 'paragraph') chain.setParagraph()
  else if (kind === 'h1') chain.setHeading({ level: 1 })
  else if (kind === 'h2') chain.setHeading({ level: 2 })
  else if (kind === 'h3') chain.setHeading({ level: 3 })
  else if (kind === 'bullet' && !ed.isActive('bulletList')) chain.toggleBulletList()
  else if (kind === 'ordered' && !ed.isActive('orderedList')) chain.toggleOrderedList()
  else if (kind === 'task' && !ed.isActive('taskList')) chain.toggleTaskList()
  else if (kind === 'code' && !ed.isActive('codeBlock')) chain.toggleCodeBlock()
  else if (kind === 'quote' && !ed.isActive('blockquote')) chain.toggleBlockquote()
  else if (kind === 'info' || kind === 'warn' || kind === 'success' || kind === 'error') {
    chain.setCallout(kind)
  }
  chain.run()
  blockMenuOpen.value = false
}

function copyHoveredBlock() {
  if (!focusTopLevelBlock(blockMenuIndex.value)) return
  duplicateCurrentBlock()
  blockMenuOpen.value = false
}


/** 复制指向当前块的链接。优先用手柄贴着的内层块身份。 */
async function copyHoveredBlockLink() {
  const canvas = deps.rteRootEl.value?.querySelector('.rte-canvas') as HTMLElement | null
  const index = blockMenuIndex.value
  const top = canvas ? topLevelBlockElements(canvas)[index] : null
  const nestedId = blockHandle.value.depth > 0 ? blockHandle.value.targetId : ''
  const blockId = nestedId || top?.getAttribute('data-block-id') || ''
  blockMenuOpen.value = false
  if (!blockId) {
    ElMessage.warning('这一块还没有可复制的链接')
    return
  }
  const url = new URL(window.location.href)
  url.searchParams.set('block', blockId)
  try {
    await navigator.clipboard.writeText(url.toString())
    ElMessage.success('已复制块链接')
  } catch {
    ElMessage.error('复制块链接失败')
  }
}


/** 剪切当前块：先把这一块的 HTML 和文字放进剪贴板，成功后再删除。 */
async function cutHoveredBlock() {
  const ed = deps.editor.value
  const index = blockMenuIndex.value
  const canvas = deps.rteRootEl.value?.querySelector('.rte-canvas') as HTMLElement | null
  const el = canvas ? topLevelBlockElements(canvas)[index] : null
  blockMenuOpen.value = false
  if (!ed || !el || index < 0 || index >= ed.state.doc.childCount) {
    ElMessage.warning('无法剪切当前块')
    return
  }
  const html = el.outerHTML
  const text = el.innerText || el.textContent || ''
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        }),
      ])
    } else {
      await navigator.clipboard.writeText(text)
    }
  } catch {
    ElMessage.error('剪切失败，这一块没有删除')
    return
  }
  deleteHoveredBlock()
  ElMessage.success('已剪切当前块')
}

function deleteHoveredBlock() {
  const ed = deps.editor.value
  const index = blockMenuIndex.value
  if (!ed || index < 0 || index >= ed.state.doc.childCount) return
  let pos = 0
  ed.state.doc.forEach((_node, offset, i) => {
    if (i === index) pos = offset
  })
  const node = ed.state.doc.child(index)
  if (ed.state.doc.childCount <= 1) {
    ed.chain().focus().setContent('<p></p>').run()
  } else {
    ed.view.dispatch(ed.state.tr.delete(pos, pos + node.nodeSize))
    ed.view.focus()
  }
  blockMenuOpen.value = false
  blockHandle.value = { ...blockHandle.value, visible: false, index: -1 }
}

function moveHoveredBlock(dir: -1 | 1) {
  if (!focusTopLevelBlock(blockMenuIndex.value)) return
  moveCurrentBlock(dir)
  blockMenuOpen.value = false
}

/**
 * 在目标顶层块后创建段落并放置光标。
 * 斜杠入口写入「/」，直接插入入口传空文本；两条路径共享同一个定位事务，
 * 避免图片、表格等命令落到原段段首，或把斜杠触发符留在正文里。
 */
function insertParagraphBelowHoveredBlock(text = ''): boolean {
  const ed = deps.editor.value
  const index = blockMenuIndex.value
  if (!ed || index < 0 || index >= ed.state.doc.childCount) return false
  const paragraph = ed.schema.nodes.paragraph
  if (!paragraph) return false
  let pos = 0
  ed.state.doc.forEach((_node, offset, i) => {
    if (i === index) pos = offset
  })
  const node = ed.state.doc.child(index)
  const at = pos + node.nodeSize
  const block = paragraph.create(null, text ? ed.schema.text(text) : null)
  let tr = ed.state.tr.insert(at, block)
  const cursor = at + block.nodeSize - 1
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(cursor)))
  ed.view.dispatch(tr.scrollIntoView())
  ed.commands.focus()
  blockMenuOpen.value = false
  return true
}

/** 保留原「在下方插入」行为：新段落写入 / 并唤起斜杠菜单。 */
function insertBelowHoveredBlock() {
  insertParagraphBelowHoveredBlock('/')
}

/** 在目标顶层块前插入一个空段落，并写入 / 唤起斜杠菜单。 */
function insertAboveHoveredBlock() {
  const ed = deps.editor.value
  const index = blockMenuIndex.value
  if (!ed || index < 0 || index >= ed.state.doc.childCount) return false
  const paragraph = ed.schema.nodes.paragraph
  if (!paragraph) return false
  let pos = 0
  ed.state.doc.forEach((_node, offset, i) => {
    if (i === index) pos = offset
  })
  const block = paragraph.create(null, ed.schema.text('/'))
  let tr = ed.state.tr.insert(pos, block)
  const cursor = pos + block.nodeSize - 1
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(cursor)))
  ed.view.dispatch(tr.scrollIntoView())
  ed.commands.focus()
  blockMenuOpen.value = false
  return true
}

/** 「+」面板直接插入前准备干净的新段落，不写斜杠触发符。 */
function prepareInsertBelowHoveredBlock(): boolean {
  return insertParagraphBelowHoveredBlock()
}

/** 「+」按钮点击：刚拖动完时不要再弹面板。 */
function onBlockAddClick() {
  if (gripDragged || blockDragFrom >= 0) return
  toggleBlockMenu()
}

function onBlockDragStart(event: DragEvent) {
  gripDragged = true
  blockDragFrom = blockHandle.value.index
  nestedDragEl = blockHandle.value.depth > 0 ? nestedHoverEl : null
  // 拖拽排序时收起面板，别让它跟着手柄留在原地。
  blockMenuOpen.value = false
  blockMenuPinned.value = false
  event.dataTransfer?.setData('application/x-rte-block', String(blockDragFrom))
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}

function onBlockDragEnd() {
  stopBlockDragAutoScroll()
  blockDragRaf.cancel()
  pendingDragOver = null
  blockDragFrom = -1
  blockDropLine.value = null
  window.setTimeout(() => {
    gripDragged = false
  }, 50)
}

/* ------------------------------------------------------------------
   移动端触摸拖动块（飞书式长按拖拽排序）

   桌面端用 HTML5 drag 事件；触屏没有这套事件，
   这里把同一套「落点计算 + 移动块」逻辑暴露成触摸接口，
   由 useMobileGestures 在长按之后驱动。
   ------------------------------------------------------------------ */

/** 进入触摸拖拽：记录被拖的顶层块序号。 */
function startTouchBlockDrag(index: number) {
  if (index < 0) return
  blockDragFrom = index
  nestedDragEl = null
  blockMenuOpen.value = false
  blockMenuPinned.value = false
}

/** 触摸拖拽中：按手指位置算落点，并画出插入线。 */
function updateTouchBlockDrag(clientY: number) {
  if (blockDragFrom < 0) return
  const canvas = deps.rteRootEl.value?.querySelector('.rte-canvas') as HTMLElement | null
  if (!canvas) return
  const metrics = blockGapAt(canvas, clientY)
  blockDropGap = metrics.gap
  blockDropLine.value = metrics.line
}

/** 松手：把块移动到最后的落点。 */
function finishTouchBlockDrag() {
  if (blockDragFrom < 0) return
  const from = blockDragFrom
  const gap = blockDropGap
  blockDragFrom = -1
  blockDropLine.value = null
  moveTopLevelBlock(from, gap)
}

/** 取消触摸拖拽（例如变成了滚动）。 */
function cancelTouchBlockDrag() {
  blockDragFrom = -1
  blockDropLine.value = null
}


/** 拖块靠近正文滚动区上下边缘时自动滚动，长文档不必先松手再滚。 */
let blockDragScrollTimer = 0
let blockDragScrollCanvas: HTMLElement | null = null
let blockDragScrollY = 0

function stopBlockDragAutoScroll() {
  if (blockDragScrollTimer) window.clearInterval(blockDragScrollTimer)
  blockDragScrollTimer = 0
  blockDragScrollCanvas = null
}

function armBlockDragAutoScroll(canvas: HTMLElement, clientY: number) {
  blockDragScrollCanvas = canvas
  blockDragScrollY = clientY
  if (blockDragScrollTimer) return
  blockDragScrollTimer = window.setInterval(() => {
    if (!blockDragScrollCanvas || blockDragFrom < 0) {
      stopBlockDragAutoScroll()
      return
    }
    autoScrollBlockDrag(blockDragScrollCanvas, blockDragScrollY)
    const metrics = blockGapAt(blockDragScrollCanvas, blockDragScrollY)
    blockDropGap = metrics.gap
    const nestedLine = nestedDragEl ? nestedListGapLine(nestedDragEl, blockDragScrollCanvas, blockDragScrollY) : null
    blockDropLine.value = nestedLine ?? metrics.line
  }, 50)
}

function autoScrollBlockDrag(canvas: HTMLElement, clientY: number) {
  let parent: HTMLElement | null = canvas
  while (parent) {
    const style = getComputedStyle(parent)
    if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight + 1) break
    parent = parent.parentElement
  }
  if (!parent) return
  const rect = parent.getBoundingClientRect()
  const edge = 48
  if (clientY < rect.top + edge) parent.scrollTop -= 18
  else if (clientY > rect.bottom - edge) parent.scrollTop += 18
}

function flushBlockDragOver() {
  const pending = pendingDragOver
  pendingDragOver = null
  if (!pending || blockDragFrom < 0) return
  autoScrollBlockDrag(pending.canvas, pending.clientY)
  armBlockDragAutoScroll(pending.canvas, pending.clientY)
  const metrics = blockGapAt(pending.canvas, pending.clientY)
  blockDropGap = metrics.gap
  const nestedLine = nestedDragEl ? nestedListGapLine(nestedDragEl, pending.canvas, pending.clientY) : null
  blockDropLine.value = nestedLine ?? metrics.line
}

function onCanvasBlockDragOver(event: DragEvent) {
  if (blockDragFrom < 0) return
  // preventDefault 必须同步，否则浏览器不给 drop。
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  pendingDragOver = {
    canvas: event.currentTarget as HTMLElement,
    clientY: event.clientY,
  }
  blockDragRaf.schedule(flushBlockDragOver)
}

function onCanvasBlockDrop(event: DragEvent) {
  if (blockDragFrom < 0) return
  // 先落到最后一帧指标，再清调度，避免松手时 gap 还停在上一格。
  flushBlockDragOver()
  stopBlockDragAutoScroll()
  blockDragRaf.cancel()
  event.preventDefault()
  event.stopPropagation()
  const from = blockDragFrom
  const gap = blockDropGap
  blockDragFrom = -1
  blockDropLine.value = null
  blockHandle.value = { ...blockHandle.value, visible: false, index: -1 }
  const nested = nestedDragEl
  nestedDragEl = null
  if (nested && moveNestedListItem(nested, event.clientY)) return
  moveTopLevelBlock(from, gap)
}


  return {
    getTopLevelBlockRange,
    selectCurrentBlock,
    selectBlockAt,
    duplicateCurrentBlock,
    moveCurrentBlock,
    moveTopLevelBlock,
    moveNestedListItem,
    autoScrollBlockDrag,
    nestedListGapLine,
    nestedHandleTarget: () => (blockHandle.value.depth > 0 ? nestedHoverEl : null),
    attachNestedHandleAtPoint,
    blockHandle,
    blockDropLine,
    blockDragFrom,
    blockDropGap,
    topLevelBlockElements,
    blockGapAt,
    blockMenuOpen,
    blockMenuIndex,
    bubbleSwatch,
    onCanvasBlockHover,
    hideBlockHandle,
    syncBlockHandleForSelection,
    toggleBlockMenu,
    onBlockAddEnter,
    onBlockPanelEnter,
    onBlockPanelLeave,
    placeBlockToolsAtIndex,
    focusBlockMenuSoon,
    openBlockMenuForSelection,
    onBlockMenuKeydown,
    focusTopLevelBlock,
    turnHoveredBlock,
    copyHoveredBlock,
    copyHoveredBlockLink,
    cutHoveredBlock,
    deleteHoveredBlock,
    moveHoveredBlock,
    insertBelowHoveredBlock,
    insertAboveHoveredBlock,
    prepareInsertBelowHoveredBlock,
    onBlockAddClick,
    onBlockDragStart,
    onBlockDragEnd,
    onCanvasBlockDragOver,
    onCanvasBlockDrop,
    startTouchBlockDrag,
    updateTouchBlockDrag,
    finishTouchBlockDrag,
    cancelTouchBlockDrag,
  }
}
