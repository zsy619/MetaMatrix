<script setup lang="ts">
/**
 * 思维导图（KityMinder 式）：左侧大纲、右侧导图，双向联动。
 *
 * 数据是 nodeGraph 的 nodes/edges 存进 kb_node_data（kind=mindmap），
 * 自动布局复用 nodeGraph 的 computeLayout。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Check,
  Download,
  Expand,
  Fold,
  FullScreen,
  List,
  Minus,
  Plus,
  Present,
  RefreshLeft,
  RefreshRight,
  Search,
  Share,
  Upload,
} from '@element-plus/icons-vue'
import { getNodeData, saveNodeData, touchNodePresence } from '../../api/knowledge'
import type { LayoutMode } from '../../components/canvas/nodeGraph/layout'
import { NODE_COLORS } from '../../components/canvas/nodeGraph/colors'
import ShareDialog from './ShareDialog.vue'
import {
  applyLayout,
  addChild,
  addSibling,
  copySubtree,
  cyclePriority,
  duplicateSubtree,
  downloadBlob,
  emptyMindmap,
  fromFreeMind,
  fromMarkdown,
  fromOPML,
  fromXMind,
  batchRemoveNodes,
  batchSetPriority,
  batchShiftLevel,
  copySubtrees,
  indentNode,
  migrateMindmap,
  moveSibling,
  navigateNode,
  outlineRows,
  outdentNode,
  parentMap,
  pasteSubtree,
  pasteMarkdownAsChildren,
  subtreeToMarkdown,
  reparentNode,
  childrenMap,
  nodeNumbers,
  presentationOrder,
  presentationStep,
  PRIORITY_LABELS,
  PRIORITY_MARKS,
  removeNode,
  searchMindmapNodes,
  replaceMindmapText,
  setCollapsed,
  setNote,
  setLink,
  selectNodeRange,
  subtreeIds,
  toggleSelectedId,
  toFreeMind,
  toMarkdown,
  toOPML,
  toXMind,
  type MindmapClipboard,
  type MindmapDoc,
  type MindmapNode,
} from './mindmapModel'
import AppLoading from '../common/AppLoading.vue'

const props = defineProps<{ projectId: string; nodeId: string; title?: string }>()

const LAYOUTS: Array<{ mode: LayoutMode; label: string }> = [
  { mode: 'mindmap', label: '脑图排列' },
  { mode: 'tree', label: '树形排列' },
  { mode: 'org', label: '组织架构' },
  { mode: 'outline', label: '大纲排列' },
  { mode: 'center', label: '中心聚拢' },
  { mode: 'radial', label: '辐射排列' },
  { mode: 'fishbone', label: '鱼骨排列' },
]

const ZOOM_LEVELS = [25, 50, 75, 100, 150, 200, 250]

const BRANCH_COLORS = ['#2563eb', '#7c3aed', '#0891b2', '#16a34a', '#f97316', '#db2777', '#0d9488', '#6366f1']

const doc = ref<MindmapDoc>(emptyMindmap())
const loading = ref(false)
const saving = ref(false)
const dirty = ref(false)
const savedStamp = ref('')
const layoutMode = ref<LayoutMode>('mindmap')
const selectedId = ref('')
const editingId = ref('')
const query = ref('')
const zoom = ref(1)
/** 显示兄弟编号（1 / 1.2）。 */
const showNumbers = ref(false)
/** 演示模式：当前展示的节点 id。 */
const presentId = ref('')
const offset = ref({ x: 40, y: 40 })
const shareVisible = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const undoStack = ref<string[]>([])
const redoStack = ref<string[]>([])
/** 节点剪贴板（导图内部剪贴板，跨文档粘贴不在范围内）。 */
const clipboard = ref<MindmapClipboard | null>(null)
/** 最近一次写入系统剪贴板的大纲文本。和读回的文字一致时，仍用内部剪贴板，避免丢掉 Markdown 没记下的属性。 */
let lastCopiedMarkdown = ''

function writeSystemClipboard(text: string) {
  lastCopiedMarkdown = text
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return
  void navigator.clipboard.writeText(text).catch(() => {})
}

async function readSystemClipboard(): Promise<string> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) return ''
  try {
    return await navigator.clipboard.readText()
  } catch {
    return ''
  }
}

function rememberCopiedNode(id: string) {
  const clip = copySubtree(doc.value, id)
  if (!clip) return null
  clipboard.value = clip
  writeSystemClipboard(subtreeToMarkdown(doc.value, id))
  return clip
}

async function pasteIntoNode(id: string) {
  const external = (await readSystemClipboard()).trim()
  let pastedIds: string[] = []
  if (external && external !== lastCopiedMarkdown.trim()) {
    pastedIds = pasteMarkdownAsChildren(doc.value, id, external)
  }
  if (!pastedIds.length) {
    const pasted = pasteSubtree(doc.value, clipboard.value, id)
    if (pasted) pastedIds = [pasted]
  }
  if (!pastedIds.length) {
    ElMessage.info('剪贴板里没有可粘贴的节点')
    return
  }
  const last = pastedIds[pastedIds.length - 1]!
  revealAncestors(last)
  selectedId.value = last
  commit()
  ElMessage.success(pastedIds.length > 1 ? `已粘贴 ${pastedIds.length} 个节点` : '已粘贴节点')
}
/** 拖拽落点：悬停时高亮「将成为父节点」的那个节点。 */
const dropTargetId = ref('')
/** 搜索框（Cmd+F 聚焦）。 */
const searchInputRef = ref<{ focus: () => void } | null>(null)
const replaceText = ref('')
const replaceOpen = ref(false)
/** 画布节点右键菜单。 */
const menu = reactive({ visible: false, x: 0, y: 0, nodeId: '' })
let saveTimer: ReturnType<typeof setTimeout> | null = null
let historyBase = ''
let dragState: {
  kind: 'none' | 'node' | 'pan'
  ids: string[]
  startX: number
  startY: number
  origins: Record<string, { x: number; y: number }>
  originX: number
  originY: number
  moved: boolean
} = { kind: 'none', ids: [], startX: 0, startY: 0, origins: {}, originX: 0, originY: 0, moved: false }

const rows = computed(() => outlineRows(doc.value))
const nodeById = computed(() => new Map(doc.value.nodes.map((n) => [n.id, n])))
const rootId = computed(() => doc.value.nodes[0]?.id ?? '')
const childMap = computed(() => childrenMap(doc.value))
const parents = computed(() => parentMap(doc.value))
const selectedNode = computed(() => nodeById.value.get(selectedId.value) ?? null)
const canUndo = computed(() => undoStack.value.length > 0)
const canRedo = computed(() => redoStack.value.length > 0)
const matchedIds = computed(() => {
  const keyword = query.value.trim()
  if (!keyword) return null
  // 标题与备注都参与匹配（与模型层 searchMindmapNodes 一致）。
  return new Set(searchMindmapNodes(doc.value, keyword).map((node) => node.id))
})
/** 折叠节点的子树在图上不画。 */
const hiddenIds = computed(() => {
  const hide = new Set<string>()
  for (const node of doc.value.nodes) {
    if (!node.collapsed) continue
    for (const id of subtreeIds(doc.value, node.id)) {
      // 折叠节点自身要保留，否则根节点折叠后整张图会消失，也没有展开入口。
      if (id !== node.id) hide.add(id)
    }
  }
  return hide
})
const visibleNodes = computed(() => doc.value.nodes.filter((n) => !hiddenIds.value.has(n.id)))
const visibleEdges = computed(() =>
  doc.value.edges.filter((e) => !hiddenIds.value.has(e.source) && !hiddenIds.value.has(e.target)),
)

function snapshot(): string {
  return JSON.stringify(doc.value)
}

function resetHistory() {
  undoStack.value = []
  redoStack.value = []
  historyBase = snapshot()
}

function restoreFrom(serialized: string) {
  doc.value = JSON.parse(serialized) as MindmapDoc
  if (!nodeById.value.has(selectedId.value)) selectedId.value = doc.value.nodes[0]?.id ?? ''
  historyBase = snapshot()
  scheduleSave()
}

function undo() {
  const previous = undoStack.value.pop()
  if (!previous) return
  redoStack.value.push(snapshot())
  restoreFrom(previous)
}

function redo() {
  const next = redoStack.value.pop()
  if (!next) return
  undoStack.value.push(snapshot())
  restoreFrom(next)
}

const LAYOUT_STORE_PREFIX = 'metamatrix:mindmap-layout:'

function readStoredLayout(nodeId: string): LayoutMode | null {
  try {
    const raw = localStorage.getItem(LAYOUT_STORE_PREFIX + nodeId)
    return LAYOUTS.some((item) => item.mode === raw) ? (raw as LayoutMode) : null
  } catch {
    return null
  }
}

function onLayoutChange() {
  try {
    localStorage.setItem(LAYOUT_STORE_PREFIX + props.nodeId, layoutMode.value)
  } catch {
    /* 存不下时这一次排列仍然生效 */
  }
  relayout()
  commit()
}

async function load() {
  loading.value = true
  layoutMode.value = readStoredLayout(props.nodeId) ?? 'mindmap'
  try {
    const res = await getNodeData(props.projectId, props.nodeId)
    doc.value = migrateMindmap(res.data)
    savedStamp.value = res.updatedAt || ''
    selectedId.value = doc.value.nodes[0]?.id ?? ''
    relayout()
    resetHistory()
  } catch {
    ElMessage.error('加载导图失败')
  } finally {
    loading.value = false
  }
}

function scheduleSave() {
  dirty.value = true
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void save(), 1200)
}

async function save() {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  saving.value = true
  try {
    const saved = await saveNodeData(props.projectId, props.nodeId, 'mindmap', doc.value, savedStamp.value)
    savedStamp.value = saved.updatedAt || savedStamp.value
    dirty.value = false
    void touchNodePresence(props.projectId, props.nodeId, true)
  } catch {
    ElMessage.error('保存导图失败')
  } finally {
    saving.value = false
  }
}

function relayout() {
  applyLayout(doc.value, layoutMode.value)
}

/** 画布内容都变了之后重新排一次并落盘。 */
function commit(relayoutAfter = true) {
  if (relayoutAfter) relayout()
  const next = snapshot()
  if (historyBase && historyBase !== next) {
    undoStack.value.push(historyBase)
    if (undoStack.value.length > 50) undoStack.value.shift()
    redoStack.value = []
  }
  historyBase = next
  scheduleSave()
}

// ---------------- 大纲操作 ----------------

/**
 * 多选（飞书式）：
 * - Shift + 点击：选中 anchor → 目标之间的整段（大纲顺序）
 * - Cmd/Ctrl + 点击：加选 / 取消选
 * - 普通点击：单选
 */
const selectedIds = ref<string[]>([])

function select(id: string) {
  selectedId.value = id
  selectedIds.value = [id]
  ensureNodeVisible(id)
}

function selectWithModifier(id: string, event?: MouseEvent | KeyboardEvent) {
  const additive = !!(event && (event.metaKey || event.ctrlKey))
  const range = !!(event && event.shiftKey)
  if (range) {
    const ids = selectNodeRange(doc.value, selectedId.value || id, id)
    selectedIds.value = ids
    selectedId.value = id
    ensureNodeVisible(id)
    return
  }
  if (additive) {
    selectedIds.value = toggleSelectedId(selectedIds.value, id)
    selectedId.value = id
    ensureNodeVisible(id)
    return
  }
  selectedIds.value = [id]
  selectedId.value = id
  ensureNodeVisible(id)
}

/** 批量工具条：复制 / 删除 / 优先级 / 升降级 / 取消选择。 */
function batchCopy() {
  const ids = selectedIds.value.length ? selectedIds.value : [selectedId.value]
  const clip = copySubtrees(doc.value, ids)
  if (!clip) {
    ElMessage.info('没有可复制的节点')
    return
  }
  clipboard.value = clip
  writeSystemClipboard(ids.map((id) => subtreeToMarkdown(doc.value, id)).join('\n'))
  ElMessage.success(`已复制 ${ids.length} 个节点`)
}

function batchDelete() {
  const ids = selectedIds.value.length ? selectedIds.value : [selectedId.value]
  const removed = batchRemoveNodes(doc.value, ids)
  if (!removed.length) return
  selectedIds.value = []
  selectedId.value = doc.value.nodes[0]?.id ?? ''
  commit()
  ElMessage.success(`已删除 ${ids.length} 个节点`)
}

function batchPriority(level: 0 | 1 | 2 | 3) {
  const ids = selectedIds.value.length ? selectedIds.value : [selectedId.value]
  const changed = batchSetPriority(doc.value, ids, level)
  if (!changed) return
  commit()
  ElMessage.success(`已设置 ${changed} 个节点的优先级`)
}

function batchLevel(dir: 'indent' | 'outdent') {
  const ids = selectedIds.value.length ? selectedIds.value : [selectedId.value]
  const changed = batchShiftLevel(doc.value, ids, dir)
  if (!changed) {
    ElMessage.info(dir === 'indent' ? '这些节点无法再升级' : '这些节点无法再降级')
    return
  }
  commit()
  ElMessage.success(`已调整 ${changed} 个节点的层级`)
}

function clearSelection() {
  selectedIds.value = []
}

/** 方向键选到视口外的节点时，只把画布平移到能看见它，已经在画面里的节点不动。 */
function ensureNodeVisible(id: string) {
  const node = nodeById.value.get(id)
  const el = canvasEl.value
  if (!node || !el) return
  const pad = 24
  const left = offset.value.x + node.x * zoom.value
  const top = offset.value.y + node.y * zoom.value
  const right = left + node.width * zoom.value
  const bottom = top + node.height * zoom.value
  let dx = 0
  let dy = 0
  if (left < pad) dx = pad - left
  else if (right > el.clientWidth - pad) dx = el.clientWidth - pad - right
  if (top < pad) dy = pad - top
  else if (bottom > el.clientHeight - pad) dy = el.clientHeight - pad - bottom
  if (dx || dy) offset.value = { x: offset.value.x + dx, y: offset.value.y + dy }
}

function startEdit(id: string) {
  // 折叠的祖先会让大纲里没有这一行，编辑框出不来。先展开再进入编辑。
  revealAncestors(id)
  editCancelled = false
  editingId.value = id
}

let editCancelled = false

function cancelEdit() {
  editCancelled = true
  editingId.value = ''
}

function onEditBlur(id: string, value: string) {
  if (editCancelled) {
    editCancelled = false
    return
  }
  finishEdit(id, value)
}

function finishEdit(id: string, value: string) {
  const node = nodeById.value.get(id)
  if (node && value.trim()) {
    node.title = value.trim()
    node.width = Math.min(280, Math.max(120, node.title.length * 14 + 28))
    if (id === doc.value.nodes[0]?.id) doc.value.title = node.title
    commit()
  }
  editingId.value = ''
}

function onChild(parentId: string) {
  const id = addChild(doc.value, parentId)
  if (!id) return
  const parent = nodeById.value.get(parentId)
  if (parent?.collapsed) parent.collapsed = false
  revealAncestors(id)
  selectedId.value = id
  editCancelled = false
  editingId.value = id
  commit()
}

function onSibling(id: string) {
  const next = addSibling(doc.value, id)
  if (!next) return
  revealAncestors(next)
  selectedId.value = next
  editCancelled = false
  editingId.value = next
  commit()
}

function onRemove(id: string) {
  if (doc.value.nodes.length <= 1) {
    ElMessage.warning('至少保留中心主题')
    return
  }
  const node = nodeById.value.get(id)
  if (!node) return
  void ElMessageBox.confirm(`删除「${node.title}」及其子节点？`, '删除节点', {
    type: 'warning',
    confirmButtonText: '删除',
    cancelButtonText: '取消',
    customClass: 'rte-confirm-danger',
  })
    .then(() => {
      // 删掉当前节点后选中它的父节点，不要一下子跳回中心主题。
      const parentId = parents.value.get(id) ?? ''
      const removingSelected = selectedId.value === id || subtreeIds(doc.value, id).includes(selectedId.value)
      removeNode(doc.value, id)
      if (removingSelected) selectedId.value = parentId || doc.value.nodes[0]?.id || ''
      commit()
    })
    .catch(() => undefined)
}

/** 画布节点右键：选中并弹出操作菜单。 */
function onNodeContextMenu(event: MouseEvent, id: string) {
  const el = canvasEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  select(id)
  menu.nodeId = id
  menu.x = Math.min(event.clientX - rect.left, Math.max(8, rect.width - 176))
  menu.y = Math.min(event.clientY - rect.top, Math.max(8, rect.height - 240))
  menu.visible = true
  // 菜单项比预留的 240px 高，靠近底边时按实际高度再夹一次，避免最后几项被裁掉。
  void nextTick(() => {
    const box = menuEl.value
    const host = canvasEl.value
    if (!box || !host) return
    const maxX = Math.max(8, host.clientWidth - box.offsetWidth - 8)
    const maxY = Math.max(8, host.clientHeight - box.offsetHeight - 8)
    menu.x = Math.min(Math.max(8, menu.x), maxX)
    menu.y = Math.min(Math.max(8, menu.y), maxY)
  })
}

function closeMenu() {
  menu.visible = false
  menu.nodeId = ''
}


/** 剪切：先放进剪贴板，再移除节点，可用撤销找回。中心主题不能剪切。 */
function cutNode(id: string) {
  if (!id || id === rootId.value) {
    ElMessage.warning('中心主题不能剪切')
    return
  }
  const clip = rememberCopiedNode(id)
  if (!clip) return
  const parentId = parents.value.get(id) ?? ''
  const removingSelected = selectedId.value === id || subtreeIds(doc.value, id).includes(selectedId.value)
  removeNode(doc.value, id)
  if (removingSelected) selectedId.value = parentId || rootId.value
  commit()
  ElMessage.success('已剪切节点，可粘贴到其它节点下')
}

function menuAction(action: string) {
  const id = menu.nodeId
  closeMenu()
  if (!id) return
  if (action === 'rename') startEdit(id)
  else if (action === 'child') onChild(id)
  else if (action === 'sibling') onSibling(id)
  else if (action === 'indent') onIndent(id)
  else if (action === 'outdent') onOutdent(id)
  else if (action === 'up') onMove(id, -1)
  else if (action === 'down') onMove(id, 1)
  else if (action === 'collapse') onToggleCollapse(id)
  else if (action === 'color') setColor(id, '')
  else if (action === 'priority') togglePriority(id)
  else if (action === 'note') void editNote(id)
  else if (action === 'link') void editLink(id)
  else if (action === 'openLink') openNodeLink(id)
  else if (action === 'copy') {
    const clip = rememberCopiedNode(id)
    if (clip) {
      ElMessage.success(`已复制「${nodeById.value.get(id)?.title ?? ''}」及其子节点`)
    }
  } else if (action === 'duplicate') {
    const copyId = duplicateSubtree(doc.value, id)
    if (copyId) {
      revealAncestors(copyId)
      selectedId.value = copyId
      commit()
      ElMessage.success('已复制一份节点')
    }
  } else if (action === 'cut') {
    cutNode(id)
  } else if (action === 'paste') {
    void pasteIntoNode(id)
  }
  else if (action === 'present') startPresent(id)
  else if (action === 'delete') onRemove(id)
}

function onIndent(id: string) {
  if (!indentNode(doc.value, id)) return
  // 降级后如果新的父节点是折叠的，节点会从图上消失。先展开再提交。
  revealAncestors(id)
  commit()
}

function onOutdent(id: string) {
  if (outdentNode(doc.value, id)) commit()
}

function onMove(id: string, dir: -1 | 1) {
  if (moveSibling(doc.value, id, dir)) commit()
}

function onToggleCollapse(id: string) {
  const node = nodeById.value.get(id)
  if (!node) return
  setCollapsed(doc.value, id, !node.collapsed)
  commit(false)
}

/** 每行一个取色板开关：节点 id → 展开状态。 */
const colorOpen = reactive<Record<string, boolean>>({})

function setColor(id: string, color: string) {
  const node = nodeById.value.get(id)
  if (!node) return
  if (color) node.color = color
  else delete node.color
  commit(false)
  colorOpen[id] = false
}

/** 一级分支颜色：同一支的所有节点和连线共用一种颜色。 */
function branchColor(id: string): string {
  const node = nodeById.value.get(id)
  if (node?.color) return node.color
  if (id === rootId.value) return BRANCH_COLORS[0]
  let current = id
  let parent = parents.value.get(current)
  while (parent && parent !== rootId.value) {
    current = parent
    parent = parents.value.get(current)
  }
  const branch = (childMap.value.get(rootId.value) ?? []).indexOf(current)
  return BRANCH_COLORS[Math.max(0, branch) % BRANCH_COLORS.length]
}

function depthOf(id: string): number {
  let depth = 0
  let parent = parents.value.get(id)
  while (parent) {
    depth += 1
    parent = parents.value.get(parent)
  }
  return depth
}

function isDim(id: string): boolean {
  return !!matchedIds.value && !matchedIds.value.has(id)
}

function isMatch(id: string): boolean {
  return !!matchedIds.value?.has(id)
}

function centerOn(id: string) {
  const node = nodeById.value.get(id)
  const el = canvasEl.value
  if (!node || !el) return
  const rect = el.getBoundingClientRect()
  offset.value = {
    x: rect.width / 2 - (node.x + node.width / 2) * zoom.value,
    y: rect.height / 2 - (node.y + node.height / 2) * zoom.value,
  }
}

function revealAncestors(id: string) {
  let parentId = parents.value.get(id)
  let opened = false
  while (parentId) {
    const parent = nodeById.value.get(parentId)
    if (parent?.collapsed) {
      parent.collapsed = false
      opened = true
    }
    parentId = parents.value.get(parentId)
  }
  if (opened) relayout()
}

function focusFirstMatch(event?: KeyboardEvent) {
  // 折叠起来的子孙也算搜索结果；跳过去之前先展开祖先，否则图上看不见。
  const matches = doc.value.nodes.filter((node) => matchedIds.value?.has(node.id))
  if (!matches.length) return
  const rank = new Map<string, number>()
  const walk = (id: string) => {
    rank.set(id, rank.size)
    for (const child of childMap.value.get(id) ?? []) walk(child)
  }
  if (rootId.value) walk(rootId.value)
  matches.sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999))
  const current = matches.findIndex((node) => node.id === selectedId.value)
  const step = event?.shiftKey ? -1 : 1
  const next = current < 0 ? (step > 0 ? 0 : matches.length - 1) : (current + step + matches.length) % matches.length
  const target = matches[next]
  revealAncestors(target.id)
  selectedId.value = target.id
  centerOn(target.id)
}

function replaceCurrentMatch() {
  const keyword = query.value.trim()
  if (!keyword) return
  const rank = new Map<string, number>()
  const walk = (id: string) => {
    rank.set(id, rank.size)
    for (const child of childMap.value.get(id) ?? []) walk(child)
  }
  if (rootId.value) walk(rootId.value)
  const matches = doc.value.nodes
    .filter((node) => matchedIds.value?.has(node.id))
    .sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999))
  if (!matches.length) {
    ElMessage.info('没有可替换的节点')
    return
  }
  const target = matches.find((node) => node.id === selectedId.value) ?? matches[0]
  const changed = replaceMindmapText(doc.value, keyword, replaceText.value, target.id)
  if (!changed) {
    ElMessage.info('这个节点没有可替换的文字')
    return
  }
  commit()
  const remaining = doc.value.nodes
    .filter((node) => matchedIds.value?.has(node.id) && node.id !== target.id)
    .sort((a, b) => (rank.get(a.id) ?? 9999) - (rank.get(b.id) ?? 9999))
  const targetRank = rank.get(target.id) ?? -1
  const next = remaining.find((node) => (rank.get(node.id) ?? 9999) > targetRank) ?? remaining[0]
  if (next) {
    revealAncestors(next.id)
    select(next.id)
  }
  ElMessage.success('已替换当前节点')
}

function replaceAllMatches() {
  const keyword = query.value.trim()
  if (!keyword) return
  const changed = replaceMindmapText(doc.value, keyword, replaceText.value)
  if (!changed) {
    ElMessage.info('没有可替换的节点')
    return
  }
  commit()
  ElMessage.success(`已替换 ${changed} 个节点`)
}

function collapseAll() {
  for (const node of doc.value.nodes) node.collapsed = childMap.value.has(node.id)
  commit(false)
}

function expandAll() {
  for (const node of doc.value.nodes) node.collapsed = false
  commit(false)
}

function onRowCommand(id: string, command: string) {
  if (command === 'edit') startEdit(id)
  else if (command === 'indent') onIndent(id)
  else if (command === 'outdent') onOutdent(id)
  else if (command === 'up') onMove(id, -1)
  else if (command === 'down') onMove(id, 1)
  else if (command === 'collapse') onToggleCollapse(id)
  else if (command === 'priority') togglePriority(id)
  else if (command === 'note') void editNote(id)
  else if (command === 'link') void editLink(id)
  else if (command === 'openLink') openNodeLink(id)
  else if (command === 'copy' || command === 'duplicate' || command === 'paste' || command === 'cut') {
    menu.nodeId = id
    menuAction(command)
  }
  else if (command === 'present') startPresent(id)
  else if (command === 'delete') onRemove(id)
}

// ---------------- 优先级 / 备注 / 编号 / 演示模式 ----------------

const numbers = computed(() => (showNumbers.value ? nodeNumbers(doc.value) : new Map<string, string>()))

/** 循环切换节点优先级：无 → 低 → 中 → 高。 */
function togglePriority(id: string) {
  const level = cyclePriority(doc.value, id)
  commit(false)
  ElMessage.closeAll()
  ElMessage({ message: PRIORITY_LABELS[level], type: 'info', duration: 900 })
}

/** 编辑节点备注。 */
async function editNote(id: string) {
  const node = nodeById.value.get(id)
  if (!node) return
  try {
    const { value } = await ElMessageBox.prompt('给节点加一条备注', '节点备注', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValue: node.note ?? '',
      inputPlaceholder: '例如：需要和法务确认',
    })
    setNote(doc.value, id, value ?? '')
    commit(false)
  } catch {
    // 取消备注编辑，保留原值。
  }
}

/** 编辑节点链接。留空则清除。 */
async function editLink(id: string) {
  const node = nodeById.value.get(id)
  if (!node) return
  try {
    const { value } = await ElMessageBox.prompt('填写 http、https 或邮箱链接。留空则清除。', '节点链接', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValue: node.link ?? '',
      inputPlaceholder: 'https://',
    })
    const raw = value ?? ''
    if (!setLink(doc.value, id, raw)) {
      ElMessage.warning('只支持 http、https 或 mailto 链接')
      return
    }
    commit(false)
  } catch {
    // 取消链接编辑，保留原值。
  }
}

function openNodeLink(id: string) {
  const link = nodeById.value.get(id)?.link
  if (!link) return
  window.open(link, '_blank', 'noopener,noreferrer')
}

const presentOrder = computed(() => presentationOrder(doc.value))
const presentIndex = computed(() => presentOrder.value.indexOf(presentId.value))
const presentNode = computed(() => nodeById.value.get(presentId.value) ?? null)
const presentChildren = computed(() =>
  (childMap.value.get(presentId.value) ?? [])
    .map((id) => nodeById.value.get(id))
    .filter((node): node is NonNullable<typeof node> => !!node),
)
/** 演示模式的面包屑：从根节点到当前节点。 */
const presentPath = computed(() => {
  const path: string[] = []
  let current: string | undefined = presentId.value
  while (current) {
    path.unshift(current)
    current = parents.value.get(current)
  }
  return path
})

function startPresent(id?: string) {
  presentId.value = id || rootId.value
}

function stopPresent() {
  presentId.value = ''
}

function presentGo(dir: 'next' | 'prev' | 'parent' | 'firstChild') {
  const target = presentationStep(doc.value, presentId.value, dir)
  if (target) presentId.value = target
}

// ---------------- 画布交互 ----------------

function worldPoint(event: PointerEvent) {
  const el = canvasEl.value
  if (!el) return { x: 0, y: 0 }
  const rect = el.getBoundingClientRect()
  return {
    x: (event.clientX - rect.left - offset.value.x) / zoom.value,
    y: (event.clientY - rect.top - offset.value.y) / zoom.value,
  }
}

function onNodePointerDown(event: PointerEvent, id: string) {
  event.stopPropagation()
  trackPointerDown(event)
  if (pinch) return
  // Shift / Cmd 加选：只改选中集合，不进入拖拽（拖拽仍按单节点走）。
  if (event.shiftKey || event.metaKey || event.ctrlKey) {
    selectWithModifier(id, event)
    return
  }
  select(id)
  const point = worldPoint(event)
  const origins: Record<string, { x: number; y: number }> = {}
  for (const node of doc.value.nodes) origins[node.id] = { x: node.x, y: node.y }
  dragState = {
    kind: 'node',
    ids: [id],
    startX: point.x,
    startY: point.y,
    origins,
    originX: offset.value.x,
    originY: offset.value.y,
    moved: false,
  }
  ;(event.target as HTMLElement).setPointerCapture?.(event.pointerId)
}

function onCanvasPointerDown(event: PointerEvent) {
  trackPointerDown(event)
  if (pinch) return
  closeMenu()
  dragState = {
    kind: 'pan',
    ids: [],
    startX: event.clientX,
    startY: event.clientY,
    origins: {},
    originX: offset.value.x,
    originY: offset.value.y,
    moved: false,
  }
  // 平移时抓住指针，拖出画布后仍能继续移动，松手也还能收到。
  ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
}

/** 世界坐标下命中的节点（排除指定 id）。 */
function nodeAtWorld(x: number, y: number, exclude: Set<string>): MindmapNode | null {
  for (const node of doc.value.nodes) {
    if (exclude.has(node.id)) continue
    if (x >= node.x && x <= node.x + node.width && y >= node.y && y <= node.y + node.height) return node
  }
  return null
}

const activePointers = new Map<number, { x: number; y: number }>()
let pinch: { distance: number; zoom: number; midX: number; midY: number } | null = null

function pinchDistance() {
  const pts = [...activePointers.values()]
  if (pts.length < 2) return 0
  return Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y)
}

function pinchMid() {
  const pts = [...activePointers.values()]
  return { x: (pts[0]!.x + pts[1]!.x) / 2, y: (pts[0]!.y + pts[1]!.y) / 2 }
}

function trackPointerDown(event: PointerEvent) {
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (activePointers.size === 2) {
    // 第二根手指落下：结束单指拖动，改为双指缩放。
    if (dragState.kind === 'node' && dragState.moved) relayout()
    dragState = { kind: 'none', ids: [], startX: 0, startY: 0, origins: {}, originX: 0, originY: 0, moved: false }
    dropTargetId.value = ''
    const mid = pinchMid()
    pinch = { distance: pinchDistance() || 1, zoom: zoom.value, midX: mid.x, midY: mid.y }
  }
}


let nodeDragEdgeTimer = 0
let nodeDragEdgeEvent: PointerEvent | null = null

function stopNodeDragEdgePan() {
  if (nodeDragEdgeTimer) window.clearInterval(nodeDragEdgeTimer)
  nodeDragEdgeTimer = 0
  nodeDragEdgeEvent = null
}

function panCanvasAtDragEdge(event: PointerEvent) {
  const el = canvasEl.value
  if (!el || dragState.kind !== 'node' || !dragState.moved) return false
  const rect = el.getBoundingClientRect()
  const edge = 36
  let dx = 0
  let dy = 0
  if (event.clientX < rect.left + edge) dx = 14
  else if (event.clientX > rect.right - edge) dx = -14
  if (event.clientY < rect.top + edge) dy = 14
  else if (event.clientY > rect.bottom - edge) dy = -14
  if (!dx && !dy) return false
  offset.value = { x: offset.value.x + dx, y: offset.value.y + dy }
  return true
}

function armNodeDragEdgePan(event: PointerEvent) {
  nodeDragEdgeEvent = event
  if (nodeDragEdgeTimer) return
  nodeDragEdgeTimer = window.setInterval(() => {
    const latest = nodeDragEdgeEvent
    if (!latest || dragState.kind !== 'node') {
      stopNodeDragEdgePan()
      return
    }
    if (!panCanvasAtDragEdge(latest)) return
    const point = worldPoint(latest)
    const dx = point.x - dragState.startX
    const dy = point.y - dragState.startY
    for (const id of dragState.ids) {
      const origin = dragState.origins[id]
      const node = nodeById.value.get(id)
      if (!origin || !node) continue
      node.x = origin.x + dx
      node.y = origin.y + dy
    }
  }, 50)
}

function onPointerMove(event: PointerEvent) {
  if (activePointers.has(event.pointerId)) {
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  }
  if (pinch && activePointers.size >= 2) {
    const el = canvasEl.value
    if (!el) return
    const distance = pinchDistance()
    const next = Math.min(2.5, Math.max(0.25, pinch.zoom * (distance / pinch.distance)))
    const rect = el.getBoundingClientRect()
    const mid = pinchMid()
    const cx = mid.x - rect.left
    const cy = mid.y - rect.top
    const ratio = next / zoom.value
    offset.value = { x: cx - (cx - offset.value.x) * ratio, y: cy - (cy - offset.value.y) * ratio }
    zoom.value = next
    pinch = { distance: distance || 1, zoom: next, midX: mid.x, midY: mid.y }
    return
  }
  if (dragState.kind === 'pan') {
    offset.value = {
      x: dragState.originX + (event.clientX - dragState.startX),
      y: dragState.originY + (event.clientY - dragState.startY),
    }
    return
  }
  if (dragState.kind === 'node') {
    panCanvasAtDragEdge(event)
    armNodeDragEdgePan(event)
    const point = worldPoint(event)
    const dx = point.x - dragState.startX
    const dy = point.y - dragState.startY
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) dragState.moved = true
    // 拖到别的节点上 = 换父节点（飞书脑图的手感）。
    const exclude = new Set<string>()
    for (const id of dragState.ids) {
      for (const sub of subtreeIds(doc.value, id)) exclude.add(sub)
    }
    const hit = nodeAtWorld(point.x, point.y, exclude)
    dropTargetId.value = hit && hit.id !== dragState.ids[0] ? hit.id : ''
    for (const id of dragState.ids) {
      const origin = dragState.origins[id]
      const node = nodeById.value.get(id)
      if (!origin || !node) continue
      node.x = origin.x + dx
      node.y = origin.y + dy
    }
  }
}

const outlineDragId = ref('')
const outlineDropId = ref('')
const outlineDropPlace = ref<'before' | 'after' | 'child'>('child')
let outlineDragStartY = 0
let outlineDragMoved = false

function onOutlineRowPointerDown(event: PointerEvent, id: string) {
  if (event.pointerType !== 'mouse' || event.button !== 0 || editingId.value === id) return
  const target = event.target as HTMLElement | null
  if (target?.closest?.('button, input, .el-dropdown')) return
  outlineDragId.value = id
  outlineDropId.value = ''
  outlineDragStartY = event.clientY
  outlineDragMoved = false
  const row = event.currentTarget
  if (row instanceof HTMLElement) {
    try { row.setPointerCapture(event.pointerId) } catch { /* 合成指针没有有效 id */ }
  }
}

function onOutlineRowPointerMove(event: PointerEvent) {
  if (!outlineDragId.value) return
  if (!outlineDragMoved && Math.abs(event.clientY - outlineDragStartY) < 6) return
  outlineDragMoved = true
  const under = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null
  const row = under?.closest?.('[data-mm-row]') as HTMLElement | null
  const hit = row?.getAttribute('data-mm-row') || ''
  outlineDropId.value = hit && hit !== outlineDragId.value ? hit : ''
  if (row && outlineDropId.value) {
    const rect = row.getBoundingClientRect()
    const ratio = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0.5
    outlineDropPlace.value = ratio < 0.28 ? 'before' : ratio > 0.72 ? 'after' : 'child'
  }
}

function finishOutlineDrag(commitDrop: boolean) {
  const dragged = outlineDragId.value
  const target = outlineDropId.value
  const moved = outlineDragMoved
  const place = outlineDropPlace.value
  outlineDragId.value = ''
  outlineDropId.value = ''
  outlineDragMoved = false
  outlineDropPlace.value = 'child'
  if (!commitDrop || !moved || !dragged || !target) return
  const changed = place === 'child'
    ? reparentNode(doc.value, dragged, target)
    : placeOutlineBeside(dragged, target, place)
  if (changed) {
    revealAncestors(dragged)
    selectedId.value = dragged
    commit()
    ElMessage.success(place === 'child' ? '已调整层级' : '已调整顺序')
  }
}

/** 大纲拖到某一行的上沿或下沿时，放到它前面或后面，而不是变成它的子节点。 */
function placeOutlineBeside(dragged: string, target: string, place: 'before' | 'after') {
  const parentId = parents.value.get(target)
  if (!parentId) return false
  if (!reparentNode(doc.value, dragged, parentId) && parents.value.get(dragged) !== parentId) return false
  const siblings = () => doc.value.edges.filter((edge) => edge.source === parentId).map((edge) => edge.target)
  let guard = 0
  while (guard < 80) {
    guard += 1
    const order = siblings()
    const from = order.indexOf(dragged)
    const at = order.indexOf(target)
    if (from < 0 || at < 0) return false
    const want = place === 'before' ? at - (from < at ? 1 : 0) : at + (from > at ? 1 : 0)
    if (from === want) return true
    if (!moveSibling(doc.value, dragged, from < want ? 1 : -1)) return false
  }
  return false
}

function onPointerLeave(event: PointerEvent) {
  // 指针仍按着时离开画布，不算松手。否则拖到边缘会被提前结束，节点停在半路。
  if (event.buttons !== 0) return
  onPointerUp()
}

function onPointerUp(event?: PointerEvent) {
  stopNodeDragEdgePan()
  if (event) activePointers.delete(event.pointerId)
  if (activePointers.size < 2) pinch = null
  if (pinch) return
  // 只是点选（没拖动）不该把导图标记成未保存。
  if (dragState.kind === 'node' && dragState.moved) {
    const target = dropTargetId.value
    const dragged = dragState.ids[0]
    dropTargetId.value = ''
    if (target && dragged && reparentNode(doc.value, dragged, target)) {
      revealAncestors(dragged)
      commit()
      ElMessage.success('已调整层级')
    } else {
      // 没落到别的节点上时，拖动只是临时位移。重新排版，避免节点停在布局之外。
      relayout()
      commit(false)
    }
  }
  dragState = { kind: 'none', ids: [], startX: 0, startY: 0, origins: {}, originX: 0, originY: 0, moved: false }
}

function onWheel(event: WheelEvent) {
  const el = canvasEl.value
  if (!el) return
  // 右键菜单自己滚动时，不要把滚轮拿去平移画布。
  const target = event.target as HTMLElement | null
  if (target?.closest?.('.mm__menu')) return
  event.preventDefault()
  // 触控板捏合在浏览器里会带上 ctrlKey。按住 Cmd/Ctrl 的滚轮也缩放。
  // 普通滚轮和双指滑动改为平移，避免页面跟着滚，也更接近飞书画布的手感。
  if (event.ctrlKey || event.metaKey) {
    const rect = el.getBoundingClientRect()
    const cx = event.clientX - rect.left
    const cy = event.clientY - rect.top
    // 按滚轮幅度连续缩放，触控板小步不会一下子跳一档。
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1
    const delta = Math.max(-120, Math.min(120, event.deltaY * unit))
    const next = Math.min(2.5, Math.max(0.25, zoom.value * Math.exp(-delta * 0.0015)))
    const ratio = next / zoom.value
    offset.value = { x: cx - (cx - offset.value.x) * ratio, y: cy - (cy - offset.value.y) * ratio }
    zoom.value = next
    return
  }
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1
  offset.value = {
    x: offset.value.x - event.deltaX * unit,
    y: offset.value.y - event.deltaY * unit,
  }
}

function fitView() {
  const el = canvasEl.value
  if (!el || !visibleNodes.value.length) return
  const rect = el.getBoundingClientRect()
  const pad = 56
  const nodes = visibleNodes.value
  const minX = Math.min(...nodes.map((n) => n.x)) - pad
  const minY = Math.min(...nodes.map((n) => n.y)) - pad
  const maxX = Math.max(...nodes.map((n) => n.x + n.width)) + pad
  const maxY = Math.max(...nodes.map((n) => n.y + n.height + (n.note ? 18 : 0))) + pad
  const scale = Math.min(
    1.8,
    Math.max(0.25, Math.min(rect.width / (maxX - minX || 1), rect.height / (maxY - minY || 1))),
  )
  zoom.value = scale
  offset.value = {
    x: (rect.width - (maxX - minX) * scale) / 2 - minX * scale,
    y: (rect.height - (maxY - minY) * scale) / 2 - minY * scale,
  }
}

/** 缩放下拉：百分比直接跳转，另有「适应视图」。 */
function onZoomCommand(command: string | number) {
  if (command === 'fit') {
    fitView()
    return
  }
  setZoom(Number(command) / 100)
}

function zoomBy(delta: number) {
  setZoom(zoom.value + delta)
}

/** 设定缩放比例，保持画布中心点不动。 */
function setZoom(target: number) {
  const el = canvasEl.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const next = Math.min(2.5, Math.max(0.2, target))
  const ratio = next / zoom.value
  offset.value = {
    x: rect.width / 2 - (rect.width / 2 - offset.value.x) * ratio,
    y: rect.height / 2 - (rect.height / 2 - offset.value.y) * ratio,
  }
  zoom.value = next
}

/** 导出画布为图片：SVG 直接序列化，PNG 用 canvas 栅格化。 */
async function exportImage(kind: 'svg' | 'png') {
  const svg = canvasEl.value?.querySelector<SVGSVGElement>('.mm__svg')
  if (!svg || !visibleNodes.value.length) {
    ElMessage.warning('没有可导出的内容')
    return
  }
  // 折叠起来的子孙不画，导出范围也不把它们算进去，否则图边会留出空白。
  const nodes = visibleNodes.value
  const pad = 24
  const minX = Math.min(...nodes.map((n) => n.x)) - pad
  const minY = Math.min(...nodes.map((n) => n.y)) - pad
  const maxX = Math.max(...nodes.map((n) => n.x + n.width)) + pad
  const maxY = Math.max(...nodes.map((n) => n.y + n.height + (n.note ? 18 : 0))) + pad
  const width = Math.ceil(maxX - minX)
  const height = Math.ceil(maxY - minY)

  const clone = svg.cloneNode(true) as SVGSVGElement
  const group = clone.querySelector('g')
  if (group) group.setAttribute('transform', `translate(${-minX}, ${-minY})`)
  clone.setAttribute('width', String(width))
  clone.setAttribute('height', String(height))
  clone.setAttribute('viewBox', `0 0 ${width} ${height}`)
  // scoped 样式不会进克隆体，这里补一份导出专用样式。
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = `
    text { font-family: system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif; }
    .mm__edge { fill: none; stroke-linecap: round; opacity: 0.46; }
    .mm__fold { opacity: 0; }
    .mm__node-ring { display: none; }
  `
  clone.insertBefore(style, clone.firstChild)
  const source = new XMLSerializer().serializeToString(clone)
  const name = (doc.value.title || '思维导图').replace(/[\\/:*?"<>|]/g, '_')

  if (kind === 'svg') {
    downloadBlob(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }), `${name}.svg`)
    ElMessage.success('已导出 SVG')
    return
  }

  const img = new Image()
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve()
    img.onerror = () => reject(new Error('渲染失败'))
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`
  }).catch(() => {
    ElMessage.error('导出 PNG 失败')
  })
  const scale = 2
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    ElMessage.error('当前浏览器不支持导出 PNG')
    return
  }
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) {
    ElMessage.error('导出 PNG 失败')
    return
  }
  downloadBlob(blob, `${name}.png`)
  ElMessage.success('已导出 PNG')
}

// ---------------- 导入导出 ----------------

function triggerImport() {
  fileInput.value?.click()
}

async function onFilePicked(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    const name = file.name.toLowerCase()
    let next: MindmapDoc
    if (name.endsWith('.xmind')) next = await fromXMind(file)
    else {
      const text = await file.text()
      if (name.endsWith('.mm')) next = fromFreeMind(text)
      else if (name.endsWith('.opml')) next = fromOPML(text)
      else next = fromMarkdown(text)
    }
    doc.value = next
    selectedId.value = next.nodes[0]?.id ?? ''
    relayout()
    commit()
    ElMessage.success(`已导入 ${file.name}`)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '导入失败')
  }
}

async function exportAs(kind: 'md' | 'mm' | 'opml' | 'xmind') {
  const name = (doc.value.title || '思维导图').replace(/[\\/:*?"<>|]/g, '_')
  if (kind === 'md') {
    downloadBlob(new Blob([toMarkdown(doc.value)], { type: 'text/markdown' }), `${name}.md`)
  } else if (kind === 'mm') {
    downloadBlob(new Blob([toFreeMind(doc.value)], { type: 'application/xml' }), `${name}.mm`)
  } else if (kind === 'opml') {
    downloadBlob(new Blob([toOPML(doc.value)], { type: 'application/xml' }), `${name}.opml`)
  } else {
    downloadBlob(await toXMind(doc.value), `${name}.xmind`)
  }
  ElMessage.success('已导出')
}

function onKeydown(event: KeyboardEvent) {
  // 演示模式独占键盘：方向键翻页，Esc 退出。
  if (presentId.value) {
    if (event.key === 'Escape') {
      event.preventDefault()
      stopPresent()
    } else if (event.key === 'ArrowRight' || event.key === ' ' || event.key === 'PageDown') {
      event.preventDefault()
      presentGo('next')
    } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
      event.preventDefault()
      presentGo('prev')
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      presentGo('firstChild')
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      presentGo('parent')
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const order = presentOrder.value
      const target = event.key === 'Home' ? order[0] : order[order.length - 1]
      if (target) presentId.value = target
    }
    return
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    void save()
    return
  }
  const target = event.target as HTMLElement | null
  // 事件挂在 window 上时 target 可能是 window/document（没有 closest），先判一下再问。
  const inField =
    typeof (target as unknown as { closest?: unknown })?.closest === 'function' &&
    !!target!.closest('input, textarea, select, button, a, [contenteditable="true"], [role="button"]')
  // 工具按钮上保留浏览器自己的 Tab/Enter 导航，不在画布外抢快捷键。
  if (inField) {
    if (event.key === 'Escape') {
      editingId.value = ''
      // 搜索框里按 Esc 清掉关键字，匹配高亮一起消失，焦点回到画布。
      if (target?.closest?.('.mm__search') && query.value) {
        query.value = ''
        target.blur?.()
      }
    }
    return
  }
  if (event.key === 'Escape') {
    closeMenu()
    return
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
    return
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'y') {
    event.preventDefault()
    redo()
    return
  }
  // 搜索框聚焦：Cmd/Ctrl+F
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
    event.preventDefault()
    searchInputRef.value?.focus()
    return
  }
  // 缩放：Cmd/Ctrl+0 复位、Cmd/Ctrl+= 放大、Cmd/Ctrl+- 缩小
  if (event.metaKey || event.ctrlKey) {
    const key = event.key
    if (key === '0') {
      event.preventDefault()
      setZoom(1)
      return
    }
    if (key === '=' || key === '+') {
      event.preventDefault()
      zoomBy(0.1)
      return
    }
    if (key === '-' || key === '_') {
      event.preventDefault()
      zoomBy(-0.1)
      return
    }
    // 复制 / 粘贴 / 复制一份节点
    if (key.toLowerCase() === 'x') {
      event.preventDefault()
      cutNode(selectedId.value)
      return
    }
    if (key.toLowerCase() === 'c') {
      const clip = rememberCopiedNode(selectedId.value)
      if (clip) {
        ElMessage.success(`已复制「${nodeById.value.get(selectedId.value)?.title ?? ''}」及其子节点`)
      }
      event.preventDefault()
      return
    }
    if (key.toLowerCase() === 'v') {
      event.preventDefault()
      void pasteIntoNode(selectedId.value)
      return
    }
    if (key.toLowerCase() === 'd') {
      event.preventDefault()
      const copyId = duplicateSubtree(doc.value, selectedId.value)
      if (copyId) {
        revealAncestors(copyId)
        selectedId.value = copyId
        commit()
        ElMessage.success('已复制一份节点')
      }
      return
    }
  }
  if (!selectedId.value) return
  // Home 回到中心主题，End 选到当前可见顺序里的最后一个节点。
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault()
    if (event.key === 'Home') {
      if (rootId.value) select(rootId.value)
      return
    }
    const last = rows.value[rows.value.length - 1]
    if (last) select(last.node.id)
    return
  }
  // Alt+方向键调整层级与顺序：← 升级、→ 降级、↑ 上移、↓ 下移。
  // 不带 Alt 的方向键保持原来的选中移动。
  if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault()
    if (event.key === 'ArrowLeft') onOutdent(selectedId.value)
    else if (event.key === 'ArrowRight') onIndent(selectedId.value)
    else if (event.key === 'ArrowUp') onMove(selectedId.value, -1)
    else onMove(selectedId.value, 1)
    return
  }
  // 方向键：← 父节点、→ 第一个子节点、↑↓ 同级
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    const dir =
      event.key === 'ArrowLeft'
        ? 'parent'
        : event.key === 'ArrowRight'
          ? 'firstChild'
          : event.key === 'ArrowUp'
            ? 'prevSibling'
            : 'nextSibling'
    // 折叠节点按 → 先展开，避免选中一个图上看不见的子节点。
    if (dir === 'firstChild') {
      const current = nodeById.value.get(selectedId.value)
      if (current?.collapsed && (childMap.value.get(current.id)?.length ?? 0) > 0) {
        event.preventDefault()
        setCollapsed(doc.value, current.id, false)
        commit(true)
        return
      }
    }
    const target = navigateNode(doc.value, selectedId.value, dir)
    if (target) {
      event.preventDefault()
      revealAncestors(target)
      select(target)
    }
    return
  }
  if (event.key === 'Tab') {
    event.preventDefault()
    // Shift+Tab 升级，和飞书大纲/脑图一致；单独按 Tab 仍是新建子节点。
    if (event.shiftKey) onOutdent(selectedId.value)
    else onChild(selectedId.value)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    onSibling(selectedId.value)
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    onRemove(selectedId.value)
  } else if (event.key === 'F2') {
    event.preventDefault()
    startEdit(selectedId.value)
  }
}

const canvasEl = ref<HTMLElement | null>(null)
const menuEl = ref<HTMLElement | null>(null)

watch(() => props.nodeId, (next, prev) => {
  // 切换导图前先把上一篇还没落盘的改动存回它自己的节点，避免 1.2 秒内的修改被清掉。
  if (prev && prev !== next && dirty.value) {
    const pending = JSON.parse(JSON.stringify(doc.value)) as MindmapDoc
    const stamp = savedStamp.value
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    dirty.value = false
    void saveNodeData(props.projectId, prev, 'mindmap', pending, stamp).catch(() => {
      ElMessage.error('保存导图失败')
    })
  }
  void load()
})
// 图谱里选中节点后，大纲同步滚动到对应行（双向联动的另一半）。
watch(selectedId, (id) => {
  if (!id) return
  nextTick(() => {
    const row = document.querySelector<HTMLElement>(`[data-mm-row="${id}"]`)
    const list = row?.closest('.mm__list') as HTMLElement | null
    // 只滚动左侧大纲，避免 scrollIntoView 把整页或画布一起带走。
    if (!row || !list) return
    const listRect = list.getBoundingClientRect()
    const rowRect = row.getBoundingClientRect()
    if (rowRect.top < listRect.top) list.scrollTop -= listRect.top - rowRect.top
    else if (rowRect.bottom > listRect.bottom) list.scrollTop += rowRect.bottom - listRect.bottom
  })
})
onMounted(() => {
  void load()
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerUp)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('pointercancel', onPointerUp)
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  if (dirty.value) {
    const pending = JSON.parse(JSON.stringify(doc.value)) as MindmapDoc
    void saveNodeData(props.projectId, props.nodeId, 'mindmap', pending, savedStamp.value).catch(() => undefined)
    dirty.value = false
  }
})

/** 边：按父子相对方向选择横向或纵向锚点，环形/鱼骨布局也不会画出穿节点的直线。 */
function edgePath(sourceId: string, targetId: string): string {
  const s = nodeById.value.get(sourceId)
  const t = nodeById.value.get(targetId)
  if (!s || !t) return ''
  const sx = s.x + s.width / 2
  const sy = s.y + s.height / 2
  const tx = t.x + t.width / 2
  const ty = t.y + t.height / 2
  if (Math.abs(tx - sx) >= Math.abs(ty - sy)) {
    const right = tx >= sx
    const x1 = right ? s.x + s.width : s.x
    const x2 = right ? t.x : t.x + t.width
    const dx = Math.max(28, Math.abs(x2 - x1) / 2) * (right ? 1 : -1)
    return `M ${x1} ${sy} C ${x1 + dx} ${sy}, ${x2 - dx} ${ty}, ${x2} ${ty}`
  }
  const down = ty >= sy
  const y1 = down ? s.y + s.height : s.y
  const y2 = down ? t.y : t.y + t.height
  const dy = Math.max(28, Math.abs(y2 - y1) / 2) * (down ? 1 : -1)
  return `M ${sx} ${y1} C ${sx} ${y1 + dy}, ${tx} ${y2 - dy}, ${tx} ${y2}`
}

function nodeFill(nodeId: string): string {
  const node = nodeById.value.get(nodeId)
  if (node?.color) return `${node.color}${nodeId === rootId.value ? '26' : '1f'}`
  if (nodeId === rootId.value) return 'url(#mm-root-fill)'
  return `${branchColor(nodeId)}12`
}

function nodeStroke(nodeId: string): string {
  const node = nodeById.value.get(nodeId)
  if (node?.color) return node.color
  return branchColor(nodeId)
}

function nodeTextColor(nodeId: string): string {
  const node = nodeById.value.get(nodeId)
  return nodeId === rootId.value && !node?.color ? '#ffffff' : '#1d2129'
}

function edgeColor(sourceId: string, targetId: string): string {
  return targetId === rootId.value ? branchColor(sourceId) : branchColor(targetId)
}

function edgeActive(edge: { source: string; target: string }): boolean {
  return !!selectedId.value && (edge.source === selectedId.value || edge.target === selectedId.value)
}

function edgeDim(edge: { source: string; target: string }): boolean {
  if (!matchedIds.value) return false
  return !matchedIds.value.has(edge.source) && !matchedIds.value.has(edge.target)
}

function childCount(id: string): number {
  return childMap.value.get(id)?.length ?? 0
}

function shortText(text: string, width: number): string {
  const max = Math.max(4, Math.floor((width - 24) / 14))
  return text.length > max ? `${text.slice(0, max)}…` : text
}
</script>

<template>
  <section class="mm">
    <header class="mm__bar">
      <div class="mm__identity">
        <span class="mm__icon">🧠</span>
        <input
          class="mm__title"
          :value="doc.title"
          placeholder="中心主题"
          maxlength="120"
          @input="doc.title = ($event.target as HTMLInputElement).value; commit(false)"
        />
      </div>
      <span
        class="mm__status"
        :class="{ 'is-saving': saving, 'is-dirty': dirty && !saving, 'is-saved': !dirty && !saving }"
      >
        <i class="mm__status-dot" />
        <span v-if="saving">保存中…</span>
        <span v-else-if="dirty">未保存</span>
        <span v-else>已保存</span>
      </span>

      <div class="mm__tools">
        <el-input
          ref="searchInputRef"
          v-model="query"
          size="small"
          clearable
          :prefix-icon="Search"
          placeholder="搜索节点，回车下一个"
          class="mm__search"
          @keyup.enter="focusFirstMatch"
        />
        <span v-if="query.trim()" class="mm__search-count">{{ matchedIds?.size ?? 0 }} 个匹配</span>
        <button type="button" class="mm__tool mm__replace-toggle" title="替换节点标题和备注里的文字" @click="replaceOpen = !replaceOpen">替换</button>
        <template v-if="replaceOpen">
          <el-input
            v-model="replaceText"
            size="small"
            clearable
            placeholder="替换为"
            class="mm__replace"
            @keyup.enter="replaceCurrentMatch"
          />
          <button type="button" class="mm__tool mm__replace-action" title="替换当前选中的匹配节点" @click="replaceCurrentMatch">替换当前</button>
          <button type="button" class="mm__tool mm__replace-action" title="替换全部匹配节点的标题和备注" @click="replaceAllMatches">全部替换</button>
        </template>
        <el-select v-model="layoutMode" size="small" class="mm__layout" @change="onLayoutChange">
          <el-option v-for="l in LAYOUTS" :key="l.mode" :label="l.label" :value="l.mode" />
        </el-select>
        <div class="mm__history">
          <button type="button" title="撤销 (Ctrl/⌘+Z)" :disabled="!canUndo" @click="undo">
            <el-icon><RefreshLeft /></el-icon>
          </button>
          <button type="button" title="重做 (Ctrl/⌘+Shift+Z)" :disabled="!canRedo" @click="redo">
            <el-icon><RefreshRight /></el-icon>
          </button>
        </div>
        <i class="mm__divider" />
        <button
          type="button"
          class="mm__tool"
          :class="{ 'is-on': showNumbers }"
          title="显示编号"
          @click="showNumbers = !showNumbers"
        >
          <el-icon><List /></el-icon><span>编号</span>
        </button>
        <button type="button" class="mm__tool" title="演示模式" @click="startPresent()">
          <el-icon><Present /></el-icon><span>演示</span>
        </button>
        <button type="button" class="mm__tool" title="导入文件" @click="triggerImport">
          <el-icon><Upload /></el-icon><span>导入</span>
        </button>
        <el-dropdown
          trigger="click"
          @command="(k: string) => (k === 'png' || k === 'svg' ? exportImage(k) : exportAs(k as 'md'))"
        >
          <button type="button" class="mm__tool" title="导出">
            <el-icon><Download /></el-icon><span>导出</span>
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="png">PNG 图片 (.png)</el-dropdown-item>
              <el-dropdown-item command="svg">SVG 图片 (.svg)</el-dropdown-item>
              <el-dropdown-item command="md" divided>Markdown 大纲 (.md)</el-dropdown-item>
              <el-dropdown-item command="mm">FreeMind (.mm)</el-dropdown-item>
              <el-dropdown-item command="opml">OPML (.opml)</el-dropdown-item>
              <el-dropdown-item command="xmind">XMind (.xmind)</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <button type="button" class="mm__tool" title="分享" @click="shareVisible = true">
          <el-icon><Share /></el-icon><span>分享</span>
        </button>
      </div>
      <el-button class="mm__save" size="small" type="primary" :loading="saving" @click="save">
        <el-icon v-if="!saving"><Check /></el-icon><span>保存</span>
      </el-button>
      <input ref="fileInput" type="file" accept=".md,.mm,.opml,.xmind" hidden @change="onFilePicked" />
    </header>

    <ShareDialog
      :project-id="props.projectId"
      :node-id="props.nodeId"
      kind="mindmap"
      :visible="shareVisible"
      @close="shareVisible = false"
    />

    <div class="mm__body">
      <aside class="mm__outline">
        <div class="mm__outline-head">
          <span class="mm__outline-title">大纲</span>
          <span class="mm__outline-count">{{ rows.length }} 个节点</span>
          <span class="mm__outline-actions">
            <button type="button" title="全部收起" @click="collapseAll">
              <el-icon><Fold /></el-icon>
            </button>
            <button type="button" title="全部展开" @click="expandAll">
              <el-icon><Expand /></el-icon>
            </button>
          </span>
        </div>
        <div v-if="selectedIds.length > 1" class="mm__batch" role="toolbar" aria-label="批量操作">
          <span class="mm__batch-count">已选 {{ selectedIds.length }} 个</span>
          <button type="button" class="mm__batch-btn" title="复制所选节点" @click="batchCopy">复制</button>
          <button type="button" class="mm__batch-btn" title="升级为上一个兄弟的子节点" @click="batchLevel('indent')">升级</button>
          <button type="button" class="mm__batch-btn" title="降级为上一个兄弟" @click="batchLevel('outdent')">降级</button>
          <el-dropdown trigger="click" @command="(v: number) => batchPriority(v as 0 | 1 | 2 | 3)">
            <button type="button" class="mm__batch-btn" title="批量设置优先级">优先级</button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item :command="0">无</el-dropdown-item>
                <el-dropdown-item :command="1">低</el-dropdown-item>
                <el-dropdown-item :command="2">中</el-dropdown-item>
                <el-dropdown-item :command="3">高</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <button type="button" class="mm__batch-btn mm__batch-btn--danger" title="删除所选节点" @click="batchDelete">删除</button>
          <button type="button" class="mm__batch-btn" title="取消多选" @click="clearSelection">取消选择</button>
        </div>
        <ul class="mm__list">
          <li
            v-for="row in rows"
            :key="row.node.id"
            class="mm__row"
            :data-mm-row="row.node.id"
            :class="{
              'is-selected': selectedIds.includes(row.node.id) || row.node.id === selectedId,
              'is-dim': isDim(row.node.id),
              'is-match': isMatch(row.node.id),
              'is-drop': row.node.id === outlineDropId && outlineDropPlace === 'child',
              'is-drop-before': row.node.id === outlineDropId && outlineDropPlace === 'before',
              'is-drop-after': row.node.id === outlineDropId && outlineDropPlace === 'after',
            }"
            :style="{ paddingLeft: `${8 + row.depth * 16}px` }"
            @click="selectWithModifier(row.node.id, $event)"
            @pointerdown="onOutlineRowPointerDown($event, row.node.id)"
            @pointermove="onOutlineRowPointerMove"
            @pointerup="finishOutlineDrag(true)"
            @pointercancel="finishOutlineDrag(false)"
          >
            <button
              v-if="row.children.length"
              type="button"
              class="mm__toggle"
              @click.stop="onToggleCollapse(row.node.id)"
            >
              {{ row.node.collapsed ? '▸' : '▾' }}
            </button>
            <span v-else class="mm__toggle mm__toggle--empty" />
            <i class="mm__branch-dot" :style="{ background: branchColor(row.node.id) }" />
            <span v-if="numbers.get(row.node.id)" class="mm__row-no">{{ numbers.get(row.node.id) }}</span>
            <input
              v-if="editingId === row.node.id"
              class="mm__input"
              :value="row.node.title"
              autofocus
              @click.stop
              @keydown.enter.prevent="finishEdit(row.node.id, ($event.target as HTMLInputElement).value)"
              @keydown.esc.prevent="cancelEdit"
              @blur="onEditBlur(row.node.id, ($event.target as HTMLInputElement).value)"
            />
            <span
              v-else
              class="mm__row-title"
              @dblclick.stop="startEdit(row.node.id)"
            >{{ row.node.title }}</span>
            <span
              v-if="row.node.priority"
              class="mm__row-priority"
              :title="PRIORITY_LABELS[row.node.priority]"
            >{{ PRIORITY_MARKS[row.node.priority] }}</span>
            <span v-if="row.node.note" class="mm__row-note" title="有备注">备注</span>
            <button v-if="row.node.link" type="button" class="mm__row-note" title="打开链接" @click.stop="openNodeLink(row.node.id)">链接</button>
            <span class="mm__ops">
              <button type="button" class="mm__op" title="添加子节点" @click.stop="onChild(row.node.id)">＋子</button>
              <button type="button" class="mm__op" title="添加同级节点" @click.stop="onSibling(row.node.id)">＋同</button>
              <button
                type="button"
                class="mm__op mm__op--priority"
                :title="`优先级：${PRIORITY_LABELS[row.node.priority ?? 0]}（点击切换）`"
                @click.stop="togglePriority(row.node.id)"
              >优</button>
              <el-popover
                v-model:visible="colorOpen[row.node.id]"
                placement="right-start"
                :width="252"
                trigger="click"
              >
                <template #reference>
                  <button type="button" class="mm__op" title="换色">
                    <i class="mm__op-swatch" :style="{ background: row.node.color || branchColor(row.node.id) }" />
                  </button>
                </template>
                <div class="mm__palette">
                  <button
                    v-for="color in NODE_COLORS"
                    :key="color"
                    type="button"
                    class="mm__palette-dot"
                    :style="{ background: color, color }"
                    :class="{ 'is-on': row.node.color === color }"
                    :title="color"
                    @click.stop="setColor(row.node.id, color)"
                  ></button>
                  <el-color-picker
                    :model-value="row.node.color"
                    size="small"
                    title="自定义颜色"
                    @change="(c: string | null) => c && setColor(row.node.id, c)"
                  />
                  <button
                    type="button"
                    class="mm__palette-dot mm__palette-dot--reset"
                    title="恢复默认"
                    @click.stop="setColor(row.node.id, '')"
                  >×</button>
                </div>
              </el-popover>
              <el-dropdown trigger="click" @command="(cmd: string) => onRowCommand(row.node.id, cmd)">
                <button type="button" class="mm__op" title="更多操作" @click.stop>⋯</button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item command="edit">重命名</el-dropdown-item>
                    <el-dropdown-item command="outdent">升级</el-dropdown-item>
                    <el-dropdown-item command="indent">降级</el-dropdown-item>
                    <el-dropdown-item command="up">上移</el-dropdown-item>
                    <el-dropdown-item command="down">下移</el-dropdown-item>
                    <el-dropdown-item command="collapse">
                      {{ row.node.collapsed ? '展开子节点' : '收起子节点' }}
                    </el-dropdown-item>
                    <el-dropdown-item command="priority">
                      优先级：{{ PRIORITY_LABELS[row.node.priority ?? 0] }}
                    </el-dropdown-item>
                    <el-dropdown-item command="note">
                      {{ row.node.note ? '编辑备注' : '添加备注' }}
                    </el-dropdown-item>
                    <el-dropdown-item command="link">
                      {{ row.node.link ? '编辑链接' : '添加链接' }}
                    </el-dropdown-item>
                    <el-dropdown-item v-if="row.node.link" command="openLink">打开链接</el-dropdown-item>
                    <el-dropdown-item command="cut">剪切节点</el-dropdown-item>
                    <el-dropdown-item command="copy">复制节点</el-dropdown-item>
                    <el-dropdown-item command="duplicate">复制一份</el-dropdown-item>
                    <el-dropdown-item command="paste">粘贴为子节点</el-dropdown-item>
                    <el-dropdown-item command="present">从此节点演示</el-dropdown-item>
                    <el-dropdown-item command="delete" divided>删除节点</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
              <button type="button" class="mm__op mm__op--danger" title="删除" @click.stop="onRemove(row.node.id)">✕</button>
            </span>
          </li>
        </ul>
      </aside>

      <div
        ref="canvasEl"
        class="mm__canvas"
        @pointerdown="onCanvasPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointerleave="onPointerLeave"
        @wheel="onWheel"
      >
        <svg class="mm__svg" width="100%" height="100%">
          <defs>
            <linearGradient id="mm-root-fill" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#2563eb" />
              <stop offset="1" stop-color="#7c3aed" />
            </linearGradient>
            <filter id="mm-node-shadow" x="-30%" y="-30%" width="160%" height="180%">
              <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#334155" flood-opacity="0.12" />
            </filter>
          </defs>
          <g :transform="`translate(${offset.x}, ${offset.y}) scale(${zoom})`">
            <path
              v-for="edge in visibleEdges"
              :key="edge.id"
              :d="edgePath(edge.source, edge.target)"
              class="mm__edge"
              :class="{ 'is-active': edgeActive(edge), 'is-dim': edgeDim(edge) }"
              fill="none"
              :stroke="edgeColor(edge.source, edge.target)"
              :stroke-width="Math.max(1.2, 2.2 - depthOf(edge.target) * 0.22)"
            />
            <g
              v-for="node in visibleNodes"
              :key="node.id"
              class="mm__node"
              :class="{
                'is-selected': selectedIds.includes(node.id) || node.id === selectedId,
                'is-dim': isDim(node.id),
                'is-match': isMatch(node.id),
                'is-root': node.id === rootId,
                'is-drop-target': node.id === dropTargetId,
              }"
              @pointerdown="onNodePointerDown($event, node.id)"
              @contextmenu.prevent="onNodeContextMenu($event, node.id)"
              @dblclick.stop="startEdit(node.id)"
            >
              <rect
                v-if="selectedIds.includes(node.id) || node.id === selectedId"
                class="mm__node-ring"
                :x="node.x - 4"
                :y="node.y - 4"
                :width="node.width + 8"
                :height="node.height + 8"
                rx="14"
                :stroke="branchColor(node.id)"
              />
              <rect
                class="mm__node-bg"
                :x="node.x"
                :y="node.y"
                :width="node.width"
                :height="node.height"
                rx="12"
                :fill="nodeFill(node.id)"
                :stroke="nodeStroke(node.id)"
                stroke-width="1.2"
                filter="url(#mm-node-shadow)"
              />
              <rect
                :x="node.x + 1"
                :y="node.y + 10"
                width="4"
                :height="node.height - 20"
                rx="2"
                :fill="node.id === rootId && !node.color ? 'rgba(255,255,255,.82)' : branchColor(node.id)"
              />
              <text
                :x="node.x + (numbers.get(node.id) ? 30 : 14)"
                :y="node.y + node.height / 2"
                dominant-baseline="central"
                font-size="13"
                :font-weight="node.id === rootId ? 700 : 500"
                :fill="nodeTextColor(node.id)"
              >{{ shortText(node.title, node.width) }}</text>
              <text
                v-if="numbers.get(node.id)"
                class="mm__node-no"
                :x="node.x + 14"
                :y="node.y + node.height / 2"
                dominant-baseline="central"
                font-size="10"
                :fill="nodeTextColor(node.id)"
                opacity="0.62"
              >{{ numbers.get(node.id) }}</text>
              <text
                v-if="node.priority"
                class="mm__node-priority"
                :x="node.x + node.width - 12"
                :y="node.y + node.height / 2"
                text-anchor="end"
                dominant-baseline="central"
                font-size="12"
                :fill="nodeTextColor(node.id)"
              >{{ PRIORITY_MARKS[node.priority] }}</text>
              <text
                v-if="node.link"
                class="mm__node-link"
                :x="node.x + node.width - 10"
                :y="node.y + 14"
                text-anchor="end"
                font-size="11"
                fill="#3370ff"
                @pointerdown.stop
                @click.stop="openNodeLink(node.id)"
              >↗<title>{{ node.link }}</title></text>
              <text
                v-if="node.note"
                class="mm__node-note"
                :x="node.x + 14"
                :y="node.y + node.height + 14"
                font-size="10.5"
                fill="#6b645c"
              >{{ shortText(node.note, node.width) }}</text>
              <g
                v-if="childCount(node.id)"
                class="mm__fold"
                :class="{ 'is-collapsed': node.collapsed }"
                :transform="`translate(${node.x + node.width + 12}, ${node.y + node.height / 2})`"
                @pointerdown.stop
                @click.stop="onToggleCollapse(node.id)"
              >
                <rect
                  class="mm__fold-pill"
                  x="-11"
                  y="-9"
                  width="22"
                  height="18"
                  rx="9"
                  :stroke="branchColor(node.id)"
                />
                <text
                  x="0"
                  y="3.5"
                  text-anchor="middle"
                  font-size="9"
                  font-weight="600"
                  :fill="branchColor(node.id)"
                >{{ node.collapsed ? `+${Math.min(99, childCount(node.id))}` : '−' }}</text>
                <title>{{ node.collapsed ? `展开 ${childCount(node.id)} 个节点` : '收起子节点' }}</title>
              </g>
              <title>{{ node.title }}</title>
            </g>
          </g>
        </svg>
        <div class="mm__zoom">
          <button type="button" title="缩小" @click="zoomBy(-0.1)">
            <el-icon><Minus /></el-icon>
          </button>
          <el-dropdown trigger="click" @command="onZoomCommand">
            <button type="button" class="mm__zoom-value">{{ Math.round(zoom * 100) }}%</button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item v-for="pct in ZOOM_LEVELS" :key="pct" :command="pct">
                  {{ pct }}%
                </el-dropdown-item>
                <el-dropdown-item command="fit" divided>适应视图</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
          <button type="button" title="放大" @click="zoomBy(0.1)">
            <el-icon><Plus /></el-icon>
          </button>
          <i class="mm__divider" />
          <button type="button" title="适应视图" @click="fitView">
            <el-icon><FullScreen /></el-icon>
          </button>
        </div>
        <!-- 节点右键菜单 -->
        <div
          v-if="menu.visible"
          ref="menuEl"
          class="mm__menu"
          :style="{ left: `${menu.x}px`, top: `${menu.y}px` }"
          @pointerdown.stop
          @contextmenu.prevent
        >
          <button type="button" @click="menuAction('rename')">重命名</button>
          <button type="button" @click="menuAction('child')">添加子节点</button>
          <button type="button" @click="menuAction('sibling')">添加同级节点</button>
          <i class="mm__menu-sep" />
          <button type="button" @click="menuAction('outdent')">升级</button>
          <button type="button" @click="menuAction('indent')">降级</button>
          <button type="button" @click="menuAction('up')">上移</button>
          <button type="button" @click="menuAction('down')">下移</button>
          <button type="button" @click="menuAction('collapse')">
            {{ nodeById.get(menu.nodeId)?.collapsed ? '展开子节点' : '收起子节点' }}
          </button>
          <button
            v-if="nodeById.get(menu.nodeId)?.color"
            type="button"
            @click="menuAction('color')"
          >
            恢复默认颜色
          </button>
          <i class="mm__menu-sep" />
          <button type="button" @click="menuAction('priority')">
            优先级：{{ PRIORITY_LABELS[nodeById.get(menu.nodeId)?.priority ?? 0] }}
          </button>
          <button type="button" @click="menuAction('note')">
            {{ nodeById.get(menu.nodeId)?.note ? '编辑备注' : '添加备注' }}
          </button>
          <button type="button" @click="menuAction('link')">
            {{ nodeById.get(menu.nodeId)?.link ? '编辑链接' : '添加链接' }}
          </button>
          <button v-if="nodeById.get(menu.nodeId)?.link" type="button" @click="menuAction('openLink')">打开链接</button>
          <i class="mm__menu-sep" />
          <button type="button" @click="menuAction('cut')">剪切节点</button>
          <button type="button" @click="menuAction('copy')">复制节点</button>
          <button type="button" @click="menuAction('duplicate')">复制一份</button>
          <button type="button" @click="menuAction('paste')">粘贴为子节点</button>
          <button type="button" @click="menuAction('present')">从此节点演示</button>
          <i class="mm__menu-sep" />
          <button type="button" class="is-danger" @click="menuAction('delete')">删除节点</button>
        </div>
        <div class="mm__shortcuts">
          <span v-if="selectedNode" class="mm__current">当前：{{ selectedNode.title }}</span>
          <span>Tab 子级 · Shift+Tab 升级 · Enter 同级 · Del 删除 · 双击重命名 · ⌘/Ctrl+X 剪切 · Alt+← 升级 · Alt+→ 降级 · Alt+↑↓ 移动 · Home 回中心 · End 到末尾</span>
        </div>
        <div v-if="loading" class="mm__empty"><AppLoading /></div>
        <div v-else-if="!rows.length" class="mm__empty">还没有内容，先在左侧添加节点。</div>
      </div>
    </div>

    <!-- 演示模式：全屏逐节点展示 -->
    <div
      v-if="presentNode"
      class="mm__present"
      role="dialog"
      aria-modal="true"
      aria-label="演示模式"
      @click.self="stopPresent"
    >
      <div class="mm__present-card">
        <header class="mm__present-head">
          <span class="mm__present-crumb">
            <span
              v-for="(id, index) in presentPath"
              :key="id"
              class="mm__present-crumb-item"
            >
              {{ nodeById.get(id)?.title }}
              <i v-if="index < presentPath.length - 1">›</i>
            </span>
          </span>
          <button type="button" class="mm__present-close" title="退出演示 (Esc)" @click="stopPresent">
            ✕
          </button>
        </header>
        <div class="mm__present-body">
          <h2 class="mm__present-title">
            <span v-if="presentNode.priority" class="mm__present-priority">
              {{ PRIORITY_MARKS[presentNode.priority] }}
            </span>
            {{ presentNode.title }}
          </h2>
          <p v-if="presentNode.note" class="mm__present-note">{{ presentNode.note }}</p>
          <button v-if="presentNode.link" type="button" class="mm__present-link" :title="presentNode.link" @click="openNodeLink(presentNode.id)">打开链接</button>
          <ul v-if="presentChildren.length" class="mm__present-kids">
            <li v-for="kid in presentChildren" :key="kid.id">
              <button type="button" @click="presentId = kid.id">
                <span v-if="kid.priority" class="mm__present-priority">
                  {{ PRIORITY_MARKS[kid.priority] }}
                </span>
                {{ kid.title }}
              </button>
            </li>
          </ul>
          <p v-else class="mm__present-leaf">没有子节点</p>
        </div>
        <footer class="mm__present-foot">
          <button type="button" class="mm__present-nav" title="上一个 (←)" @click="presentGo('prev')">‹</button>
          <span class="mm__present-count">{{ presentIndex + 1 }} / {{ presentOrder.length }}</span>
          <button type="button" class="mm__present-nav" title="下一个 (→)" @click="presentGo('next')">›</button>
          <span class="mm__present-hint">← → 翻页 · ↑ 父节点 · ↓ 子节点 · Home 第一步 · End 最后一步 · Esc 退出</span>
        </footer>
      </div>
    </div>
  </section>
</template>

<style scoped>
.mm {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: transparent;
  overflow: hidden;
}
.mm__bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 54px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  background: rgba(255, 255, 255, 0.38);
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
}
.mm__identity {
  flex: 1;
  min-width: 120px;
  display: flex;
  align-items: center;
  gap: 5px;
}
.mm__icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  flex: none;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.66);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), var(--glass-shadow-sm, 0 6px 18px rgba(15, 23, 42, 0.1));
  font-size: 16px;
}
.mm__title {
  flex: 1;
  min-width: 0;
  max-width: 300px;
  border: none;
  border-bottom: 2px solid transparent;
  outline: none;
  padding: 3px 2px;
  font-size: 15px;
  font-weight: 600;
  color: var(--mm-text, #1d2129);
  background: transparent;
  transition: border-color 0.16s ease;
}
.mm__title:focus {
  border-bottom: 2px solid var(--mm-blue, #3370ff);
}
.mm__status {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.52);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.8);
  font-size: 12px;
  color: var(--mm-muted, #86909c);
  white-space: nowrap;
}
.mm__status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #a9b0bb;
}
.mm__status.is-saved {
  color: var(--el-color-success);
}
.mm__status.is-saved .mm__status-dot {
  background: var(--el-color-success);
  box-shadow: 0 0 0 3px rgba(103, 194, 58, 0.14);
}
.mm__status.is-dirty {
  color: #d46b08;
}
.mm__status.is-dirty .mm__status-dot {
  background: #fa8c16;
  box-shadow: 0 0 0 3px rgba(250, 140, 22, 0.14);
}
.mm__status.is-saving .mm__status-dot {
  background: var(--el-color-primary);
  animation: mm-pulse 1s ease-in-out infinite;
}
.mm__tools {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  padding: 3px;
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.46);
  backdrop-filter: blur(var(--glass-blur-sm, 10px));
  -webkit-backdrop-filter: blur(var(--glass-blur-sm, 10px));
  box-shadow: var(--glass-shadow-sm, 0 6px 18px rgba(15, 23, 42, 0.1));
}
.mm__search {
  width: 158px;
  flex: 0 1 auto;
}
.mm__search :deep(.el-input__wrapper) {
  min-height: 27px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.48);
  box-shadow: inset 0 0 0 1px var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.mm__search :deep(.el-input__wrapper.is-focus) {
  box-shadow: inset 0 0 0 1px rgba(37, 99, 235, 0.5);
}
.mm__layout {
  width: 116px;
  flex: none;
}
.mm__layout :deep(.el-select__wrapper) {
  min-height: 27px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.48);
  box-shadow: inset 0 0 0 1px var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.mm__history {
  display: flex;
  align-items: center;
  gap: 1px;
}
.mm__history button,
.mm__tool,
.mm__outline-actions button,
.mm__zoom button {
  border: 0;
  background: transparent;
  cursor: pointer;
  color: var(--ent-text-2, #5a6472);
  transition: background-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease, color 0.16s ease;
}
.mm__history button,
.mm__outline-actions button {
  width: 25px;
  height: 25px;
  padding: 0;
  border-radius: 7px;
  display: grid;
  place-items: center;
}
.mm__history button:disabled {
  opacity: 0.3;
  cursor: default;
}
.mm__tool {
  height: 27px;
  padding: 0 8px;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  white-space: nowrap;
}
.mm__tool.is-on {
  background: rgba(255, 255, 255, 0.9);
  color: var(--mm-blue, #3370ff);
  box-shadow: var(--glass-shadow-sm, 0 6px 18px rgba(15, 23, 42, 0.1));
}
.mm__history button:hover:not(:disabled),
.mm__tool:hover,
.mm__outline-actions button:hover,
.mm__zoom button:hover {
  background: rgba(255, 255, 255, 0.86);
  box-shadow: var(--glass-shadow-sm, 0 6px 18px rgba(15, 23, 42, 0.1));
  transform: translateY(-1px);
}
.mm__divider {
  display: inline-block;
  width: 1px;
  height: 16px;
  margin: 0 2px;
  background: var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.mm__save {
  height: 34px;
  padding: 0 14px;
  border: 0;
  border-radius: 10px;
  background: linear-gradient(135deg, #2f8cff, #1264e8);
  box-shadow: 0 6px 16px rgba(22, 119, 255, 0.28);
  font-weight: 600;
  transition: transform 0.16s ease, box-shadow 0.16s ease, filter 0.16s ease;
}
.mm__save:hover {
  background: linear-gradient(135deg, #3d97ff, #1a6df0);
  box-shadow: 0 8px 20px rgba(22, 119, 255, 0.34);
  transform: translateY(-1px);
  filter: saturate(1.08);
}
.mm__body {
  flex: 1;
  min-height: 0;
  display: flex;
}
.mm__outline {
  width: 292px;
  flex: none;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  background: rgba(255, 255, 255, 0.42);
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
}
.mm__outline-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px 8px 14px;
  font-size: 13px;
  font-weight: 600;
  border-bottom: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.mm__outline-title {
  color: var(--ent-text, #1f2733);
}
.mm__outline-count {
  font-size: 11px;
  font-weight: 400;
  color: var(--mm-muted, #86909c);
}
/* 多选批量工具条：贴在大纲头部下方，灰底圆角容器 + 白色药丸按钮（与全局分段控件一致） */
.mm__batch {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  margin: 8px 10px 4px;
  padding: 6px 8px;
  border-radius: 12px;
  background: var(--tg-secondary-bg, #f1f3f7);
}
.mm__batch-count {
  margin-right: 2px;
  font-size: 11px;
  color: var(--mm-muted, #86909c);
}
.mm__batch-btn {
  height: 24px;
  padding: 0 10px;
  border: none;
  border-radius: 8px;
  background: #fff;
  color: var(--ent-text, #1f2733);
  font-size: 12px;
  cursor: pointer;
  transition: background 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}
.mm__batch-btn:hover {
  background: rgba(255, 255, 255, 0.86);
}
.mm__batch-btn--danger {
  color: #d93025;
}
.mm__outline-actions {
  margin-left: auto;
  display: flex;
  gap: 1px;
}
.mm__list {
  flex: 1;
  list-style: none;
  margin: 0;
  padding: 6px;
  overflow: auto;
}
.mm__row {
  display: flex;
  align-items: center;
  gap: 4px;
  position: relative;
  min-height: 30px;
  padding: 2px 6px 2px 0;
  border-radius: 8px;
  font-size: 13px;
  cursor: pointer;
  transition: background-color 0.14s ease, opacity 0.16s ease;
}
.mm__row:hover {
  background: rgba(255, 255, 255, 0.66);
}
.mm__row.is-selected {
  background: linear-gradient(90deg, rgba(37, 99, 235, 0.13), rgba(255, 255, 255, 0.36));
  box-shadow: inset 2px 0 0 rgba(37, 99, 235, 0.7);
}
.mm__row.is-match {
  background: rgba(37, 99, 235, 0.1);
}
.mm__row.is-drop-before {
  box-shadow: inset 0 2px 0 #ff7a00;
}
.mm__row.is-drop-after {
  box-shadow: inset 0 -2px 0 #ff7a00;
}
.mm__row.is-drop {
  outline: 1px solid #f97316;
  outline-offset: -1px;
  background: #fff7ed;
}
.mm__row.is-dim {
  opacity: 0.34;
}
.mm__toggle {
  width: 16px;
  border: 0;
  background: none;
  cursor: pointer;
  color: var(--mm-muted, #86909c);
  font-size: 11px;
  padding: 0;
}
.mm__toggle--empty {
  display: inline-block;
}
.mm__branch-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.72);
}
.mm__row-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mm__row-no {
  flex: none;
  min-width: 18px;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: var(--mm-muted, #86909c);
  opacity: 0.85;
}
.mm__row-priority {
  flex: none;
  font-size: 12px;
  line-height: 1;
  color: #e0a32e;
}
.mm__row-note {
  flex: none;
  padding: 0 4px;
  border-radius: 4px;
  background: rgba(22, 119, 255, 0.1);
  color: var(--mm-blue, #3370ff);
  font-size: 10px;
  line-height: 15px;
}
.mm__input {
  flex: 1;
  min-width: 0;
  border: 1px solid rgba(37, 99, 235, 0.65);
  border-radius: 6px;
  outline: none;
  padding: 2px 5px;
  background: rgba(255, 255, 255, 0.9);
  font: inherit;
}
.mm__ops {
  display: flex;
  opacity: 0;
  transition: opacity 0.15s;
  gap: 2px;
  flex: none;
  /* 操作按钮浮在行尾，不占布局宽度，标题能占满整行 */
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  padding: 0 3px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
}
.mm__row:hover .mm__ops,
.mm__row.is-selected .mm__ops {
  opacity: 1;
}
.mm__op {
  border: 0;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  color: var(--mm-muted, #86909c);
  height: 18px;
  padding: 0 3px;
  border-radius: 5px;
  display: inline-grid;
  place-items: center;
  transition: background-color 0.16s ease, color 0.16s ease, transform 0.16s ease;
}
.mm__op:hover {
  background: rgba(255, 255, 255, 0.85);
  color: var(--mm-blue, #3370ff);
  transform: translateY(-1px);
}
.mm__op--danger:hover {
  color: #ef4444;
}
.mm__op--priority {
  color: #d99a25;
}
.mm__op-swatch {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.15);
}
.mm__palette {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 6px;
  align-items: center;
}
.mm__palette-dot {
  width: 20px;
  height: 20px;
  padding: 0;
  border: 1px solid rgba(15, 23, 42, 0.12);
  border-radius: 6px;
  cursor: pointer;
}
.mm__palette-dot:hover {
  transform: scale(1.12);
}
.mm__palette-dot.is-on {
  box-shadow: 0 0 0 2px #fff, 0 0 0 4px currentColor;
}
.mm__palette-dot--reset {
  background: #fff;
  color: #94a3b8;
  border-style: dashed;
  font-size: 12px;
  line-height: 1;
}
.mm__palette :deep(.el-color-picker__trigger) {
  width: 20px;
  height: 20px;
  padding: 0;
  border-radius: 6px;
}
.mm__canvas {
  flex: 1;
  min-width: 0;
  position: relative;
  overflow: hidden;
  background:
    radial-gradient(circle at 1px 1px, rgba(100, 116, 139, 0.14) 1px, transparent 0) 0 0 / 22px 22px,
    radial-gradient(ellipse at 28% 18%, rgba(37, 99, 235, 0.08), transparent 55%),
    radial-gradient(ellipse at 82% 76%, rgba(124, 58, 237, 0.09), transparent 55%),
    #f8fafc;
  touch-action: none;
}
.mm__svg {
  display: block;
  width: 100%;
  height: 100%;
  user-select: none;
}
.mm__node {
  cursor: grab;
}
.mm__node:active {
  cursor: grabbing;
}
.mm__edge {
  opacity: 0.46;
  stroke-linecap: round;
  transition: opacity 0.16s ease, stroke-width 0.16s ease;
}
.mm__edge.is-active {
  opacity: 1;
  stroke-width: 2.5;
}
.mm__edge.is-dim {
  opacity: 0.07;
}
.mm__node-bg {
  transition: filter 0.16s ease, stroke-width 0.16s ease;
}
.mm__node:hover .mm__node-bg,
.mm__node.is-selected .mm__node-bg {
  stroke-width: 2;
}
.mm__node.is-match .mm__node-bg {
  stroke-width: 2.4;
}
/* 拖拽落点：将成为父节点的节点。 */
.mm__node.is-drop-target .mm__node-bg {
  stroke: #f97316;
  stroke-width: 2.6;
  stroke-dasharray: 5 3;
}
.mm__node.is-dim {
  opacity: 0.18;
}
.mm__node-ring {
  fill: none;
  stroke-width: 2.5;
  opacity: 0.3;
}
.mm__node:hover .mm__node-ring,
.mm__node.is-selected .mm__node-ring {
  opacity: 1;
}
.mm__fold {
  opacity: 0;
  cursor: pointer;
  transition: opacity 0.14s ease;
}
.mm__node:hover .mm__fold,
.mm__node.is-selected .mm__fold,
.mm__fold.is-collapsed {
  opacity: 1;
}
.mm__fold-pill {
  fill: #ffffff;
  stroke-width: 1.2;
}
.mm__zoom {
  position: absolute;
  right: 16px;
  bottom: 16px;
  display: flex;
  align-items: center;
  gap: 1px;
  padding: 4px;
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.64);
  backdrop-filter: blur(var(--glass-blur-sm, 10px));
  -webkit-backdrop-filter: blur(var(--glass-blur-sm, 10px));
  box-shadow: var(--glass-shadow-sm, 0 6px 18px rgba(15, 23, 42, 0.1));
}
.mm__zoom button {
  width: 27px;
  height: 27px;
  padding: 0;
  border-radius: 7px;
  display: grid;
  place-items: center;
}
.mm__zoom > span {
  width: 42px;
  text-align: center;
  font-size: 11px;
  color: var(--ent-text-2, #5a6472);
  font-variant-numeric: tabular-nums;
}
.mm__zoom-value {
  width: 46px;
  height: 27px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  cursor: pointer;
  font-size: 11px;
  color: var(--ent-text-2, #5a6472);
  font-variant-numeric: tabular-nums;
  transition: background-color 0.16s ease, transform 0.16s ease;
}
.mm__zoom-value:hover {
  background: rgba(255, 255, 255, 0.86);
  box-shadow: var(--glass-shadow-sm, 0 6px 18px rgba(15, 23, 42, 0.1));
  transform: translateY(-1px);
}
/* 节点右键菜单 */
.mm__menu {
  position: absolute;
  z-index: 12;
  min-width: 168px;
  padding: 5px;
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: calc(100% - 16px);
  overflow-y: auto;
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  border-radius: 11px;
  background: var(--glass-bg-strong, rgba(255, 255, 255, 0.82));
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  box-shadow: var(--glass-shadow, 0 18px 48px rgba(15, 23, 42, 0.18));
}
.mm__menu button {
  border: 0;
  background: transparent;
  cursor: pointer;
  text-align: left;
  padding: 6px 10px;
  border-radius: 7px;
  font-size: 12.5px;
  color: var(--ent-text, #1f2733);
  transition: background-color 0.14s ease, color 0.14s ease;
}
.mm__menu button:hover {
  background: rgba(255, 255, 255, 0.92);
  color: var(--mm-blue, #3370ff);
}
.mm__menu button.is-danger {
  color: #d93025;
}
.mm__menu button.is-danger:hover {
  background: #fce8e6;
  color: #d93025;
}
.mm__menu-sep {
  height: 1px;
  margin: 3px 6px;
  background: var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.mm__shortcuts {
  position: absolute;
  left: 16px;
  bottom: 16px;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  max-width: calc(100% - 160px);
  padding: 5px 10px;
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.58);
  backdrop-filter: blur(var(--glass-blur-sm, 10px));
  -webkit-backdrop-filter: blur(var(--glass-blur-sm, 10px));
  box-shadow: var(--glass-shadow-sm, 0 6px 18px rgba(15, 23, 42, 0.08));
  color: var(--ent-text-3, #8a94a3);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mm__current {
  color: var(--ent-text-2, #5a6472);
  font-weight: 600;
}
@keyframes mm-pulse {
  50% {
    opacity: 0.35;
  }
}
.mm__empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--mm-muted, #86909c);
  font-size: 13px;
  pointer-events: none;
}

/* ---------------- 演示模式 ---------------- */
.mm__present {
  position: fixed;
  inset: 0;
  z-index: 2200;
  display: grid;
  place-items: center;
  padding: 40px;
  background: rgba(15, 23, 42, 0.42);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
}
.mm__present-card {
  width: min(880px, 100%);
  max-height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--glass-border, rgba(255, 255, 255, 0.7));
  border-radius: 18px;
  background: var(--glass-bg-strong, rgba(255, 255, 255, 0.86));
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  box-shadow: var(--glass-shadow, 0 24px 64px rgba(15, 23, 42, 0.28));
}
.mm__present-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.mm__present-crumb {
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  overflow: hidden;
  white-space: nowrap;
  font-size: 12px;
  color: var(--mm-muted, #86909c);
}
.mm__present-crumb-item i {
  margin-left: 4px;
  font-style: normal;
  opacity: 0.5;
}
.mm__present-close {
  flex: none;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mm-muted, #86909c);
  font-size: 14px;
  cursor: pointer;
}
.mm__present-close:hover {
  background: rgba(255, 255, 255, 0.85);
  color: var(--mm-red, #d93025);
}
.mm__present-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 28px 32px 22px;
}
.mm__present-title {
  margin: 0;
  font-size: 30px;
  line-height: 1.35;
  font-weight: 700;
  color: var(--cv-ink, #1f2733);
}
.mm__present-priority {
  color: #e0a32e;
  margin-right: 6px;
}
.mm__present-link {
  margin-top: 8px;
  border: none;
  background: transparent;
  color: #3370ff;
  cursor: pointer;
  font-size: 14px;
}
.mm__node-link {
  cursor: pointer;
}
.mm__present-note {
  margin: 14px 0 0;
  padding: 10px 14px;
  border-left: 3px solid var(--mm-blue, #3370ff);
  border-radius: 0 8px 8px 0;
  background: rgba(22, 119, 255, 0.08);
  font-size: 14px;
  line-height: 1.6;
  color: var(--ent-text-2, #5a6472);
}
.mm__present-kids {
  margin: 20px 0 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 10px;
}
.mm__present-kids button {
  width: 100%;
  text-align: left;
  padding: 12px 14px;
  border: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--ent-text, #1f2733);
  font-size: 14px;
  font-family: inherit;
  cursor: pointer;
  transition:
    transform 0.16s ease,
    box-shadow 0.16s ease,
    border-color 0.16s ease;
}
.mm__present-kids button:hover {
  transform: translateY(-2px);
  border-color: var(--mm-blue, #3370ff);
  box-shadow: var(--glass-shadow-sm, 0 8px 20px rgba(15, 23, 42, 0.12));
}
.mm__present-leaf {
  margin: 20px 0 0;
  font-size: 13px;
  color: var(--mm-muted, #86909c);
}
.mm__present-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-top: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.mm__present-nav {
  width: 28px;
  height: 28px;
  border: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.8);
  color: var(--ent-text-2, #5a6472);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
}
.mm__present-nav:hover {
  border-color: var(--mm-blue, #3370ff);
  color: var(--mm-blue, #3370ff);
}
.mm__present-count {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--ent-text-2, #5a6472);
}
.mm__present-hint {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--mm-muted, #86909c);
}

@media (max-width: 720px) {
  .mm__outline {
    width: min(42vw, 220px);
  }
  .mm__shortcuts {
    display: none;
  }
  .mm__bar {
    flex-wrap: wrap;
  }
}
.mm__search-count {
  font-size: 12px;
  color: var(--mm-muted, #86909c);
  white-space: nowrap;
}
.mm__replace {
  width: 120px;
  flex: none;
}
.mm__replace-toggle,
.mm__replace-action {
  height: 25px;
  padding: 0 8px;
  border-radius: 7px;
  font-size: 12px;
  white-space: nowrap;
}
.mm__replace-toggle:hover,
.mm__replace-action:hover {
  background: rgba(37, 99, 235, 0.08);
}
</style>
