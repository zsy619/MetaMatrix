<script setup lang="ts">
import {
  ARCHIVE_SUCCESS,
  ARCHIVE_VIEW_BANNER,
  UNARCHIVE_MENU_LABEL,
  UNARCHIVE_SUCCESS,
} from '../../utils/kbArchiveVsPublish'
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Odometer, Share } from '@element-plus/icons-vue'
import * as knowledgeApi from '../../api/knowledge'
import {
  DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT,
  buildKnowledgeSpaceSearchParams,
  mergeAttachmentSearchHits,
} from '../../utils/knowledgeSpaceSearch'
import { defaultNodeIcon, iconForNode } from '../../utils/kbNodeIcon'
import * as knowledgeApiV6 from '../../api/knowledge_v6'
import * as knowledgeApiV5 from '../../api/knowledge_v5'
import { loadPinyin, pinyinImpl } from '../../utils/pinyinRuntime'
import { KB_TREE_VIRTUAL_THRESHOLD, KB_SEARCH_HIT_ROW_HEIGHT, computeVirtualWindow, sliceVirtualWindow, pageWindow } from '../../utils/kbTreeVirtual'
import { mergeTreeChanges, mergeTreePages } from '../../utils/kbTreeIncremental'
import KbHighlightText from './KbHighlightText.vue'
import { computeAccessMap, type AccessInfo } from '../../utils/kbAccessState'
import { hybridKey, reorderByFusion, rrfFuse } from '../../utils/kbHybridRank'
import { buildNodeDeepLink, copyText } from '../../utils/kbDeepLink'
import { subscribeKbImportBackground } from '../../utils/kbImportBackground'
import type { KnowledgeNode, KnowledgeTemplate } from '../../api/knowledge'
import { createDocument, getDocument, updateDocument } from '../../api/documents'
import { useAuthStore } from '../../stores/auth'
import {
  CATEGORY_LABELS,
  TEMPLATE_META,
  TEMPLATES,
  type TemplateCategory,
  type TemplateId,
} from '../../stores/document'
import ImportDialog from './ImportDialog.vue'
import KnowledgeCanvasPicker from './KnowledgeCanvasPicker.vue'
import { resolveCreateParent } from './treePlacement'
import { SEARCH_SYNTAX_HINTS, searchHintsVisible } from '../../utils/kbSearchHints'
import {
  matchTypeaheadNodes,
  moveTypeaheadIndex,
  type TypeaheadMatch,
} from '../../utils/knowledgeTreeTypeahead'
import {
  QUICK_CREATE_KEYS,
  nodePathLabel,
  omitArchivedOnlyDocuments,
  quickCreateIndexFromDigit,
  type QuickCreateKey,
} from '../../utils/kbTreeUx'
import {
  adoptLegacyCollapsed,
  collapsedStorageKey,
  computeExpandedKeys,
  legacyCollapsedStorageKey,
  parseCollapsed,
  pruneCollapsed,
  serializeCollapsed,
} from './treeCollapse'
import {
  parseTreeFilters,
  serializeTreeFilters,
  treeFilterStorageKey,
} from './treeFilters'
import MenuCascade from './MenuCascade.vue'
import type { MenuAnchor, MenuNode } from './MenuCascade.vue'
import NodeMenu from './NodeMenu.vue'
import { RTE_DOC_TEMPLATES, RTE_DOC_TEMPLATE_GROUPS } from '../rteDocTemplates'
import { SHEET_PRESETS, type SheetPreset } from './sheetModel'
import { kbTreeRenameConflictMessage } from '../../utils/kbTreeRenameConflict'
import { mindmapFromHeadings } from './mindmapModel'
import IconGlyph from '../common/IconGlyph.vue'
import { fillTemplatePlaceholders } from '../../utils/templateFill'
import {
  TREE_TYPE_FILTERS,
  filterTreeByType,
  keepMissingSummary,
  splitHighlight,
  type KnowledgeTreeTypeFilter,
} from '../../utils/knowledgeTreeFilter'
import {
  TREE_SORT_MODES,
  TREE_SORTERS,
  allowDropInSortMode,
  isTreeSortMode,
  sortModeDropHint,
  sortSiblings,
  type TreeSortMode,
} from '../../utils/treeSort'
import {
  flattenTreeIds,
  resolveSelectionMode,
  selectRange,
  selectionCountLabel,
  toggleId,
} from '../../utils/knowledgeTreeSelection'
import {
  RECENT_OPENED_KEY,
  formatRecentOpened,
  getRecentOpenedAt,
  readRecentOpened,
  recordOpened,
  type RecentOpenedMap,
  type StorageLike,
} from '../../utils/knowledgeTreeRecent'
// 图标库按需加载：右键菜单里点「改图标」时才下载。
const IconPickerPopover = defineAsyncComponent(() => import('../common/IconPickerPopover.vue'))

const props = defineProps<{
  projectId: string
  activeDocumentId?: string
  /**
   * 当前知识库（知识空间）id。
   * 为空表示全量视图：目录树显示项目下所有节点。
   */
  spaceId?: string
  /** false 时禁用创建/拖拽（只读成员）。 */
  canEdit?: boolean
  /** 空间回收站保留天数；清理时若不传覆盖天数则走服务端按空间设置。 */
  trashRetainDays?: number
  viewerCanComment?: boolean
}>()
const router = useRouter()
const auth = useAuthStore()
const treeEditable = computed(() => props.canEdit !== false)
function assertTreeEditable() {
  if (treeEditable.value) return true
  ElMessage.warning('当前为只读权限，不能创建、拖拽或修改目录')
  return false
}
const emit = defineEmits<{
  /** 打开文档；第二个参数是需要在文档里插入的编辑器模板 id。 */
  'open-doc': [node: KnowledgeNode, editorTemplateId?: string]
  /** 表格 / 导图这类没有文档正文的节点：交给右侧编辑器接管。 */
  'open-node': [node: KnowledgeNode]
  /** 画布节点：用画布编辑器打开。新建节点还没回填模板 id，所以模板 id 一起带出去。 */
  'open-canvas': [node: KnowledgeNode, templateId?: string]
  /** 点击文件夹：右侧展示该文件夹的子节点列表（图标 / 名称 / 创建时间等）。 */
  'open-folder': [node: KnowledgeNode, children: KnowledgeNode[]]
  /** 目录树数据刷新（新建 / 重命名 / 删除后）：右侧文件夹列表据此同步。 */
  'tree-updated': []
  renamed: [documentId: string, title: string]
  /** 树里改了节点的标题 / 图标：右侧打开着的面板要同步。 */
  'node-meta': [nodeId: string, meta: { title?: string; icon?: string }]
  'split-doc': [documentId: string]
  home: []
  graph: []
}>()

const nodes = ref<KnowledgeNode[]>([])

const flatNodeCount = computed(() => nodes.value.length)
/** 大库时可改走 children API 懒加载；当前默认仍全量，避免打断多选/搜索。 */
const lazyTreeMode = ref(false)
function lazyTreeStorageKey() {
  return `mm-kb-lazy-tree-${props.projectId}-${props.spaceId || 'default'}`
}
function loadLazyTreePref() {
  try {
    lazyTreeMode.value = localStorage.getItem(lazyTreeStorageKey()) === '1'
  } catch {
    lazyTreeMode.value = false
  }
}
function persistLazyTreePref() {
  try {
    localStorage.setItem(lazyTreeStorageKey(), lazyTreeMode.value ? '1' : '0')
  } catch { /* ignore */ }
}
const lazyTreeData = ref<TreeNode[]>([])

/** 条 12：游标分页的每页条数。 */
const KB_TREE_PAGE_LIMIT = 200
/** 条 12：游标翻页的最大页数，防止服务端返回坏游标导致死循环。 */
const KB_TREE_MAX_PAGES = 50
/** 条 12：目录树总节点数（游标分页返回的 total）。 */
const treeTotal = ref(0)
/** 条 12：是否还有下一页没拉完。 */
const treeHasMore = ref(false)
/** 条 12：增量变更的水位游标。 */
const treeChangeCursor = ref('')

/**
 * 条 12：广播「目录变了」，让其它标签页增量同步。
 *
 * 以前只在改名时广播（kb-tree-rename），新建 / 删除 / 移动都不广播，
 * 于是别的标签页的目录会停在旧状态。现在统一走这个通道。
 */
function broadcastTreeChanged(nodeId?: string) {
  try {
    const bc = new BroadcastChannel('kb-tree-rename')
    bc.postMessage({ projectId: props.projectId, nodeId, at: Date.now() })
    bc.close()
  } catch { /* 无 BroadcastChannel */ }
}

/**
 * 条 12：增量刷新目录树。
 *
 * 用服务端返回的变更集（added / updated / removed）在本地合并，
 * 而不是整树重拉。目录树节点多时，整树重拉的代价随规模线性增长。
 */
async function refreshTreeIncremental(): Promise<boolean> {
  try {
    const changes = await knowledgeApi.getKnowledgeTreeChanges(props.projectId, {
      spaceId: props.spaceId,
      cursor: treeChangeCursor.value || undefined,
    })
    const merged = mergeTreeChanges<KnowledgeNode>(nodes.value, changes)
    nodes.value = merged.nodes
    treeChangeCursor.value = changes.cursor
    if (merged.applied > 0) {
      // 选中的节点可能被删了：回退到根，否则后端会因父节点不存在报错。
      if (selectedTreeId.value && !merged.nodes.some((n) => n.id === selectedTreeId.value)) {
        selectedTreeId.value = null
      }
      pruneCollapsedState()
      void applyExpandedState()
      emit('tree-updated')
    }
    return true
  } catch {
    // 增量失败就退回整树重拉：宁可慢一点，也不能让目录停在旧状态。
    try {
      nodes.value = await loadTreeNodes()
      emit('tree-updated')
      return true
    } catch {
      return false
    }
  }
}

async function enableLazyTreeIfNeeded() {
  // 节点过多时自动切懒加载：根级走 children API，展开再拉子级。
  if (nodes.value.length >= KB_TREE_VIRTUAL_THRESHOLD) {
    lazyTreeMode.value = true
    persistLazyTreePref()
  }
  if (!lazyTreeMode.value) return
  try {
    const roots = await knowledgeApi.getKnowledgeTreeChildren(props.projectId, {
      spaceId: props.spaceId,
      parentId: null,
    })
    lazyTreeData.value = roots.map((n) => ({
      id: n.id,
      label: n.title,
      node: n,
      children: n.nodeType === 'folder' ? [] : undefined,
      isLeaf: n.nodeType !== 'folder',
    })) as TreeNode[]
  } catch {
    lazyTreeMode.value = false
  }
}

async function lazyLoadTreeNode(node: any, resolve: (data: TreeNode[]) => void) {
  const parentId = node?.data?.id || node?.key || null
  if (!parentId || parentId === 'root') {
    resolve(lazyTreeData.value)
    return
  }
  try {
    const kids = await knowledgeApi.getKnowledgeTreeChildren(props.projectId, {
      spaceId: props.spaceId,
      parentId,
    })
    resolve(
      kids.map((n) => ({
        id: n.id,
        label: n.title,
        node: n,
        children: n.nodeType === 'folder' ? [] : undefined,
        isLeaf: n.nodeType !== 'folder',
      })) as TreeNode[],
    )
  } catch {
    resolve([])
  }
}
const trashNodes = ref<KnowledgeNode[]>([])
const templates = ref<KnowledgeTemplate[]>([])
const loading = ref(false)
const error = ref('')
const view = ref<'all' | 'favorite' | 'archived' | 'trash'>('all')
const crossFavorites = ref<KnowledgeNode[] | null>(null)
watch(view, (next) => {
  crossFavorites.value = null
  if (next !== 'favorite' || !props.projectId) return
  void knowledgeApi.getKnowledgeTree(props.projectId).then((all) => {
    if (view.value === 'favorite') crossFavorites.value = all.filter((node) => node.favorite)
  }).catch(() => {
    crossFavorites.value = null
  })
})
/** 检索筛选区暂时隐藏（保留代码，改回 true 即恢复）。 */
const showSearchFilters = false
const archivedNodes = ref<KnowledgeNode[]>([])
/** 目录排序视图：按树结构 / 按最近更新。 */
const sortMode = ref<TreeSortMode>('tree')
/** 文件夹与文档混排开关（清单 007）：开启后文件夹排在前面。 */
const mixedOrder = ref(false)
/** 图标 Emoji 面板的目标节点。 */
/** 节点悬浮统计缓存（子节点数 / 字数 / 评论数）。 */
const statsCache = new Map<string, knowledgeApi.KnowledgeNodeStats>()
const hoveredStats = ref<knowledgeApi.KnowledgeNodeStats | null>(null)
const hoveredNodeId = ref('')
/** 删除策略：子节点级联删除还是提升到父级。 */
const deleteTarget = ref<KnowledgeNode | null>(null)
const deletePromote = ref(false)
const deleteDialogOpen = computed({
  get: () => deleteTarget.value !== null,
  set: (value: boolean) => {
    if (!value) deleteTarget.value = null
  },
})
/** 批量移动的目标：只有文件夹能作为父节点。 */
const moveTargets = computed(() => {
  const byParent = new Map<string | null, KnowledgeNode[]>()
  for (const node of nodes.value) {
    if (node.nodeType !== 'folder') continue
    const key = node.parentId
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key)!.push(node)
  }
  const make = (parentId: string | null): unknown[] =>
    (byParent.get(parentId) || []).map((node) => ({
      id: node.id,
      value: node.id,
      label: node.title,
      children: make(node.id),
    }))
  return make(null)
})
/** 目标知识库里的文件夹树：作为「移动到」的落点。 */
const moveSpaceTargets = computed(() => {
  const byParent = new Map<string | null, KnowledgeNode[]>()
  for (const node of moveTargetNodes.value) {
    if (node.nodeType !== 'folder') continue
    const key = node.parentId
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key)!.push(node)
  }
  const make = (parentId: string | null): unknown[] =>
    (byParent.get(parentId) || []).map((node) => ({
      id: node.id,
      value: node.id,
      label: node.title,
      children: make(node.id),
    }))
  return make(null)
})

/** 批量移动到指定父节点。 */
const batchMoveOpen = ref(false)
const batchMoveParent = ref<string | null>(null)
/** 单节点「移动到…」：右键菜单直接可达，不用先去批量栏。 */
const moveDialogOpen = ref(false)
const moveTargetParent = ref<string | null>(null)
/** 移动到的目标知识库 + 该库里的可选文件夹。 */
const moveTargetSpaceId = ref('')
const moveTargetNodes = ref<KnowledgeNode[]>([])
const moveSpaceOptions = ref<{ id: string; name: string }[]>([])
const moveTreeLoading = ref(false)
const moveTargetNode = ref<KnowledgeNode | null>(null)
/** 批量改节点类型。 */
const batchTypeValue = ref<KnowledgeNode['nodeType']>('doc')
/** 目录键盘导航的焦点下标。 */
const focusedIndex = ref(-1)
const createOpen = ref(false)
const createAnchor = ref<MenuAnchor | null>(null)
const createBtn = ref<unknown>(null)
const selectedIds = ref<string[]>([])
/**
 * 多选锚点（清单 #41）：Shift 范围选从这个节点起算。
 */
const selectionAnchorId = ref<string | null>(null)
/**
 * 目录树类型过滤器（清单 #42）：只影响显示，不改数据。
 */
const typeFilter = ref<KnowledgeTreeTypeFilter>('all')
/** 只显示还没写摘要的内容，文件夹仅作为路径保留。 */
const onlyMissingSummary = ref(false)
const pinnedIds = ref<string[]>([])
/**
 * 节点「最近打开」记录（清单 #43）：本地存储，只存 id + 时间戳。
 */
const recentOpened = ref<RecentOpenedMap>({})
/**
 * 就地重命名的目标节点（清单 #45）。
 */
const editingNodeId = ref<string | null>(null)
const editingTitle = ref('')
const renameInputRef = ref<HTMLInputElement | null>(null)
/** 左侧目录树当前选中的节点：新建 / 导入挂到它下面；没有选中则挂到根。 */
const selectedTreeId = ref<string | null>(null)
/** el-tree 实例：折叠状态回放时需要直接操作节点。 */
const treeRef = ref<{
  store?: {
    getNode: (
      id: string,
    ) => { expand: (cb?: () => void, expandParent?: boolean) => void; collapse: () => void } | null
  }
} | null>(null)
/** 被折叠的节点 id：只存折叠项，展开项是它的补集（新增节点默认展开）。 */
const collapsedIds = ref<string[]>([])
/** 最近一次服务端 tree-prefs 的 updatedAt，用于多标签/跨设备冲突比较。 */
const treePrefsUpdatedAt = ref('')
let applyingCollapsedFromPeer = false

function collapsedMetaKey(projectId: string, spaceId: string | null | undefined) {
  return `${collapsedStorageKey(projectId, spaceId)}::updatedAt`
}

function broadcastCollapsed(ids: string[], updatedAt: string) {
  try {
    const ch = new BroadcastChannel('mm-kb-tree-prefs')
    ch.postMessage({
      projectId: props.projectId,
      spaceId: props.spaceId,
      collapsed: ids,
      updatedAt,
    })
    ch.close()
  } catch { /* 不支持 BroadcastChannel 时靠 storage 事件 */ }
}

/** 回放折叠状态时为 true：屏蔽 el-tree 程序化展开/收起触发的事件回写。 */
let applyingExpandedState = false

async function loadCollapsedState() {
  try {
    // 跨设备：只要服务端已有记录（exists），即使是 []（全展开）也采用远端，避免本机旧折叠盖住。
    if (props.spaceId) {
      try {
        const remote = await knowledgeApi.getTreePrefs(props.projectId, props.spaceId)
        if (remote.exists) {
          const remoteIds = parseCollapsed(remote.collapsedJson)
          collapsedIds.value = remoteIds
          treePrefsUpdatedAt.value = remote.updatedAt || ''
          // 服务端也存了排序偏好（清单 007）：有值时以服务端为准（跟折叠一个口径）。
          if (remote.sortMode && isTreeSortMode(remote.sortMode)) {
            sortMode.value = remote.sortMode
          }
          if (typeof remote.mixedOrder === 'boolean') {
            mixedOrder.value = remote.mixedOrder
          }
          try {
            localStorage.setItem(
              collapsedStorageKey(props.projectId, props.spaceId),
              serializeCollapsed(remoteIds),
            )
            if (remote.updatedAt) {
              localStorage.setItem(
                collapsedMetaKey(props.projectId, props.spaceId),
                remote.updatedAt,
              )
            }
          } catch { /* ignore */ }
          return
        }
      } catch { /* 离线或旧后端时忽略 */ }
    }
    const raw = localStorage.getItem(collapsedStorageKey(props.projectId, props.spaceId))
    const ids = parseCollapsed(raw)
    if (ids.length || raw === '[]') {
      // 本机显式存过 [] 也算有效（全展开），避免再吃 legacy。
      collapsedIds.value = ids
      return
    }
    const legacy = parseCollapsed(
      localStorage.getItem(legacyCollapsedStorageKey(props.projectId)),
    )
    collapsedIds.value = adoptLegacyCollapsed(legacy, nodes.value.map((n) => n.id))
  } catch {
    collapsedIds.value = []
  }
}
function pruneCollapsedState() {
  const next = pruneCollapsed(collapsedIds.value, nodes.value.map((n) => n.id))
  if (next.length === collapsedIds.value.length) return
  collapsedIds.value = next
  persistCollapsedState()
}

function pinStorageKey() {
  return `mm-kb-pins-${props.projectId}`
}

function loadPins() {
  try {
    const raw = localStorage.getItem(pinStorageKey())
    const parsed = raw ? JSON.parse(raw) as unknown : []
    pinnedIds.value = Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : []
  } catch {
    pinnedIds.value = []
  }
}

function togglePin(node: KnowledgeNode) {
  const next = new Set(pinnedIds.value)
  if (next.has(node.id)) next.delete(node.id)
  else next.add(node.id)
  pinnedIds.value = [...next]
  try {
    localStorage.setItem(pinStorageKey(), JSON.stringify(pinnedIds.value))
  } catch {
    /* 隐私模式只留在当前会话 */
  }
}

function forgetRecent(node: KnowledgeNode) {
  const store = recentStore()
  const next = { ...recentOpened.value }
  delete next[node.id]
  recentOpened.value = next
  try {
    store?.setItem(RECENT_OPENED_KEY, JSON.stringify(next))
  } catch {
    /* 删不掉也不影响目录 */
  }
}

function collapseSiblings(node: KnowledgeNode) {
  const siblingIds = nodes.value
    .filter((item) => item.parentId === node.parentId && item.id !== node.id)
    .map((item) => item.id)
  const merged = new Set([...collapsedIds.value, ...siblingIds])
  collapsedIds.value = [...merged]
  persistCollapsedState()
  void applyExpandedState()
}

function revealInTree(nodeId: string) {
  const byId = new Map(nodes.value.map((node) => [node.id, node]))
  const openIds: string[] = []
  let cursor = byId.get(nodeId)
  const seen = new Set<string>()
  while (cursor?.parentId && !seen.has(cursor.parentId)) {
    seen.add(cursor.parentId)
    openIds.push(cursor.parentId)
    cursor = byId.get(cursor.parentId)
  }
  collapsedIds.value = collapsedIds.value.filter((id) => !openIds.includes(id))
  persistCollapsedState()
  selectedTreeId.value = nodeId
  void applyExpandedState().then(() => {
    const row = document.querySelector<HTMLElement>(`[data-node-id="${nodeId}"]`)
    const list = row?.closest('.el-tree') as HTMLElement | null
    // 只滚动目录树自身，避免 scrollIntoView 把整页带走。
    if (row && list) {
      const listRect = list.getBoundingClientRect()
      const rowRect = row.getBoundingClientRect()
      if (rowRect.top < listRect.top) list.scrollTop -= listRect.top - rowRect.top
      else if (rowRect.bottom > listRect.bottom) list.scrollTop += rowRect.bottom - listRect.bottom
    }
  })
}

function openNodeInNewTab(node: KnowledgeNode) {
  if (!node.documentId) {
    ElMessage.info('这个节点没有可单独打开的文档')
    return
  }
  const href = router.resolve({
    name: 'knowledge-doc',
    params: { projectId: props.projectId, documentId: node.documentId },
  }).href
  window.open(href, '_blank', 'noopener')
}

function persistCollapsedState() {
  if (applyingCollapsedFromPeer) return
  const payload = serializeCollapsed(collapsedIds.value)
  try {
    localStorage.setItem(collapsedStorageKey(props.projectId, props.spaceId), payload)
  } catch {
    /* 隐私模式下忽略 */
  }
  if (props.spaceId) {
    void knowledgeApi
      .putTreePrefs(props.projectId, props.spaceId, payload)
      .then((row) => {
        treePrefsUpdatedAt.value = row.updatedAt || ''
        try {
          if (row.updatedAt) {
            localStorage.setItem(collapsedMetaKey(props.projectId, props.spaceId), row.updatedAt)
          }
        } catch { /* ignore */ }
        broadcastCollapsed(collapsedIds.value, row.updatedAt || '')
      })
      .catch(() => undefined)
  } else {
    broadcastCollapsed(collapsedIds.value, treePrefsUpdatedAt.value)
  }
}

function applyPeerCollapsed(ids: string[], updatedAt: string) {
  if (updatedAt && treePrefsUpdatedAt.value && updatedAt < treePrefsUpdatedAt.value) {
    // 更旧的对端变更丢弃（多标签 last-write-wins）。
    return
  }
  applyingCollapsedFromPeer = true
  collapsedIds.value = ids
  if (updatedAt) treePrefsUpdatedAt.value = updatedAt
  try {
    localStorage.setItem(collapsedStorageKey(props.projectId, props.spaceId), serializeCollapsed(ids))
    if (updatedAt) localStorage.setItem(collapsedMetaKey(props.projectId, props.spaceId), updatedAt)
  } catch { /* ignore */ }
  void applyExpandedState().finally(() => {
    applyingCollapsedFromPeer = false
  })
}

function onCollapsedStorage(ev: StorageEvent) {
  if (!ev.key || ev.key !== collapsedStorageKey(props.projectId, props.spaceId)) return
  if (ev.newValue == null) return
  const ids = parseCollapsed(ev.newValue)
  const meta = localStorage.getItem(collapsedMetaKey(props.projectId, props.spaceId)) || ''
  applyPeerCollapsed(ids, meta)
}

function onCollapsedBroadcast(ev: MessageEvent) {
  const data = ev.data as { projectId?: string; spaceId?: string; collapsed?: string[]; updatedAt?: string }
  if (!data || data.projectId !== props.projectId || data.spaceId !== props.spaceId) return
  applyPeerCollapsed(Array.isArray(data.collapsed) ? data.collapsed : [], data.updatedAt || '')
}

/**
 * 读回目录筛选状态（类型 / 排序 / 无摘要 / 钉住）。
 * 与折叠状态同一套分桶：按「项目 + 知识库」存，切换空间互不干扰。
 */
function loadFilterState() {
  try {
    const state = parseTreeFilters(
      localStorage.getItem(treeFilterStorageKey(props.projectId, props.spaceId)),
    )
    typeFilter.value = state.typeFilter
    sortMode.value = state.sortMode
    mixedOrder.value = state.mixedOrder
    onlyMissingSummary.value = state.onlyMissingSummary
    onlyPinned.value = state.onlyPinned
  } catch {
    typeFilter.value = 'all'
    sortMode.value = 'tree'
    mixedOrder.value = false
    onlyMissingSummary.value = false
    onlyPinned.value = false
  }
}

/** 排序偏好同步到服务端（清单 007）：跟着用户 + 项目 + 知识库走，换设备不丢。 */
function syncSortPrefsToServer() {
  if (!props.spaceId) return
  void knowledgeApi
    .putTreePrefs(props.projectId, props.spaceId, serializeCollapsed(collapsedIds.value), {
      sortMode: sortMode.value,
      mixedOrder: mixedOrder.value,
    })
    .then((row) => {
      treePrefsUpdatedAt.value = row.updatedAt || ''
    })
    .catch(() => undefined)
}

/** 排序 / 混排变化：写本机 + 写服务端。 */
function persistSortPrefs() {
  persistFilterState()
  syncSortPrefsToServer()
}

function persistFilterState() {
  try {
    localStorage.setItem(
      treeFilterStorageKey(props.projectId, props.spaceId),
      serializeTreeFilters({
        typeFilter: typeFilter.value,
        sortMode: sortMode.value,
        mixedOrder: mixedOrder.value,
        onlyMissingSummary: onlyMissingSummary.value,
        onlyPinned: onlyPinned.value,
      }),
    )
  } catch {
    /* 隐私模式下忽略 */
  }
}

function onNodeExpand(data: TreeNode) {
  if (applyingExpandedState) return
  if (!collapsedIds.value.includes(data.id)) return
  collapsedIds.value = collapsedIds.value.filter((id) => id !== data.id)
  persistCollapsedState()
}

function onNodeCollapse(data: TreeNode) {
  if (applyingExpandedState) return
  if (collapsedIds.value.includes(data.id)) return
  collapsedIds.value = [...collapsedIds.value, data.id]
  persistCollapsedState()
}

function placementParentId() {
  // 带上当前树上的有效节点：选中节点已被删除 / 移入回收站时回退到根。
  return resolveCreateParent(undefined, selectedTreeId.value, nodes.value.map((n) => n.id))
}

function goHome() {
  selectedTreeId.value = null
  emit('home')
}

interface TreeNode {
  id: string
  node: KnowledgeNode
  children?: TreeNode[]
  /** 懒加载叶子标记（el-tree props.isLeaf） */
  isLeaf?: boolean
  label?: string
}

/** el-tree 拖拽回调里的节点：只声明落点计算用到的字段。 */
interface DropTarget {
  data: TreeNode
  parent: DropTarget | null
  childNodes: DropTarget[]
}

const hoistRootId = ref<string | null>(null)

function isUnderHoist(node: KnowledgeNode, rootId: string, byId: Map<string, KnowledgeNode>) {
  let current: KnowledgeNode | undefined = node
  const seen = new Set<string>()
  while (current && !seen.has(current.id)) {
    if (current.id === rootId) return true
    seen.add(current.id)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return false
}

async function cloneKnowledgeNode(node: KnowledgeNode) {
  try {
    await knowledgeApi.cloneNode(props.projectId, node.id)
    ElMessage.success('已克隆为引用')
    await load()
  } catch (err) {
    ElMessage.error((err as Error).message || '克隆失败')
  }
}

async function hoistNode(node: KnowledgeNode) {
  hoistRootId.value = hoistRootId.value === node.id ? null : node.id
  try {
    await knowledgeApi.setHoistRoot(props.projectId, hoistRootId.value ?? '')
  } catch {
    /* 本地聚焦仍然生效 */
  }
}

const visibleNodes = computed(() => {
  let list = view.value === 'favorite'
    ? (crossFavorites.value ?? nodes.value.filter((n) => n.favorite))
    : nodes.value
  if (onlyPinned.value) {
    const pins = new Set(pinnedIds.value)
    const byId = new Map(nodes.value.map((node) => [node.id, node]))
    const wanted = new Set<string>()
    for (const id of pins) {
      if (!list.some((node) => node.id === id)) continue
      wanted.add(id)
      let parentId = byId.get(id)?.parentId
      const seen = new Set<string>([id])
      while (parentId && !seen.has(parentId)) {
        seen.add(parentId)
        wanted.add(parentId)
        parentId = byId.get(parentId)?.parentId ?? null
      }
    }
    list = list.filter((node) => wanted.has(node.id))
  }
  if (onlyMissingSummary.value) list = keepMissingSummary(list)
  if (hoistRootId.value) {
    const byId = new Map(nodes.value.map((node) => [node.id, node]))
    const rootId = hoistRootId.value
    list = list
      .filter((node) => isUnderHoist(node, rootId, byId))
      .map((node) => (node.id === rootId ? { ...node, parentId: null } : node))
  }
  return list
})
const onlyPinned = ref(false)
/**
 * 目录排序（清单 007）。
 *
 * tree 档保留父子层级（按手工顺序 + 可选文件夹优先）；
 * 其余档位把目录拉平成一列，按对应字段排序。
 */
const treeData = computed<TreeNode[]>(() => {
  let base: TreeNode[]
  if (sortMode.value === 'tree') {
    base = buildTree(visibleNodes.value)
  } else {
    const sorter = TREE_SORTERS[sortMode.value]
    base = [...visibleNodes.value].sort(sorter).map((n) => ({ id: n.id, node: n }))
  }
  // 类型过滤只裁剪显示，不动数据；命中节点为空时父级也会一起消失。
  return filterTreeByType(base, typeFilter.value)
})
/** 需要默认展开的节点 id：折叠集合的补集。 */
const expandedKeys = computed(() => computeExpandedKeys(treeData.value, collapsedIds.value))

/**
 * 把折叠状态回放到 el-tree。
 * el-tree 的 default-expanded-keys 只在节点创建时生效，数据刷新后不会重新展开，
 * 所以这里在数据加载完成 / 视图切换后显式设置每个节点的 expanded。
 */
async function applyExpandedState() {
  await nextTick()
  const store = treeRef.value?.store
  if (!store) return
  const collapsed = new Set(collapsedIds.value)
  // 回放期间屏蔽事件回写：程序化 collapse() 同样会触发 el-tree 的 node-collapse，
  // 不屏蔽的话「父级折叠下的子节点」会被误记成用户主动折叠，
  // 刷新后展开父级时子树仍然是收起的。
  applyingExpandedState = true
  try {
    const visit = (list: TreeNode[], ancestorCollapsed: boolean) => {
    for (const item of list) {
      const node = store.getNode(item.id)
      const isCollapsed = collapsed.has(item.id)
      if (node && item.children?.length) {
          if (isCollapsed) node.collapse()
          // 父级已经收起的子节点不动：它的展开态由父级决定，
          // 强行 collapse 会污染折叠集合，强行 expand 又会把隐藏节点撑开。
          else if (!ancestorCollapsed) node.expand(undefined, false)
      }
        visit(item.children || [], ancestorCollapsed || isCollapsed)
    }
  }
    visit(treeData.value, false)
  } finally {
    applyingExpandedState = false
  }
}
/** 顶部角标：收藏 / 归档 / 回收站各自的数量。 */
const counts = computed(() => ({
  favorite: nodes.value.filter((n) => n.favorite).length,
  archived: archivedNodes.value.length,
  trash: trashNodes.value.length,
}))
const currentKey = computed(
  () => nodes.value.find((n) => n.documentId && n.documentId === props.activeDocumentId)?.id,
)
watch(
  currentKey,
  (id) => {
    // 深链打开文档时同步选中；关掉文档时不要清掉用户刚点过的文件夹。
    if (id) selectedTreeId.value = id
  },
  { immediate: true },
)

// 切换知识库时重置类型过滤与多选：不同知识库的节点集合完全不同，
// 沿用旧过滤条件会出现「树上什么都没有」的错觉。
watch(
  () => props.spaceId,
  () => {
    typeFilter.value = 'all'
    selectedIds.value = []
    selectionAnchorId.value = null
    editingNodeId.value = null
  },
)

function buildTree(list: KnowledgeNode[]): TreeNode[] {
  const byParent = new Map<string | null, KnowledgeNode[]>()
  const present = new Set(list.map((n) => n.id))
  for (const n of list) {
    // 父级不在本集合里（例如收藏视图只收了子节点）时按根级展示，
    // 否则这一项在树里彻底消失。
    const key = n.parentId && present.has(n.parentId) ? n.parentId : null
    if (!byParent.has(key)) byParent.set(key, [])
    byParent.get(key)!.push(n)
  }
  const make = (parentId: string | null): TreeNode[] => {
    const kids = byParent.get(parentId) || []
    // 不读 title：改标题只重绘那一行，不会重建整棵树把折叠状态冲掉。
    // 排序：手工顺序（sort_order），混排开关开启时文件夹排前面（清单 007）。
    return sortSiblings(kids, mixedOrder.value).map((n) => ({ id: n.id, node: n, children: make(n.id) }))
  }
  return make(null)
}

/** 文件夹的直接子节点：右侧「子列表」面板用。 */
function childrenOf(folderId: string): KnowledgeNode[] {
  return nodes.value
    .filter((n) => n.parentId === folderId && !n.trashedAt && !n.archivedAt)
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

/** 画布按分类分组：菜单里的「画布 → 分类 → 画布」两级。 */
const canvasGroups = computed(() => {
  const ids = Object.keys(TEMPLATE_META) as TemplateId[]
  return (Object.keys(CATEGORY_LABELS) as TemplateCategory[])
    .map((id) => ({
      id,
      label: CATEGORY_LABELS[id],
      items: ids
        .filter((tid) => TEMPLATE_META[tid].category === id)
        .map((tid) => ({ id: tid, ...TEMPLATE_META[tid] })),
    }))
    .filter((group) => group.items.length > 0)
})

/** 空间检索：支持关键词、节点类型与作者筛选。 */
const searchQuery = ref('')
const searchHits = ref<knowledgeApi.KnowledgeSearchHit[]>([])
// 条 055：检索分面（按类型 / 知识库 / 作者 / 标签给出命中计数）。
const searchFacets = ref<knowledgeApi.KnowledgeSearchFacets | null>(null)
/** 检索结果窗口化：先渲染前 N 条，避免大结果列表撑爆 DOM（条 2 局部）。 */
const searchHitsWindow = ref(40)
const searchHitsScrollTop = ref(0)
const searchHitsViewportH = ref(280)
const searchHitsPages = ref(1)
/** 检索超时降级（069）：服务端只按标题命中时提示用户。 */
const searchDegraded = ref(false)
const searching = ref(false)
const searchType = ref<'all' | 'doc' | 'sheet' | 'mindmap' | 'folder'>('all')
/** 检索范围：本空间 / 全部项目（060）。 */
const searchScope = ref<'space' | 'global'>('space')
/** 结果排序：最近更新 / 字数 / 标题（057）。 */
const searchSort = ref<'updated' | 'word' | 'title'>('updated')
/** 语义检索（106）：开启后用向量召回补充关键词结果。 */
const semanticSearchOn = ref(false)
/** 默认不搜已归档节点。开关按项目记在本机。 */
const searchIncludeArchived = ref(false)
const searchFocused = ref(false)
const searchHintsOpen = computed(() => searchHintsVisible(searchFocused.value, searchQuery.value))
const searchAuthor = ref('')
const authors = ref<{ id: string; name: string }[]>([])
let searchTimer: ReturnType<typeof setTimeout> | null = null
let searchSeq = 0

// ---------------------------------------------------------------- 树内 typeahead 定位（清单 v6 #42）

/** 搜索词在**当前已加载的树**里命中的节点（与服务端全文检索结果互补）。 */
const typeaheadMatches = computed<TypeaheadMatch[]>(() =>
  matchTypeaheadNodes(nodes.value, searchQuery.value),
)
/** ↑↓ 切换的命中下标。 */
const typeaheadIndex = ref(0)
/** 当前激活的命中节点 id。 */
const typeaheadActiveId = computed(() => typeaheadMatches.value[typeaheadIndex.value]?.id ?? '')
/** 全部命中 id（行内高亮）。 */
const typeaheadHitIds = computed(() => new Set(typeaheadMatches.value.map((m) => m.id)))

/** 在树里定位到第 index 个命中：展开祖先 + 滚动到该行 + 选中。 */
function locateTypeahead(index: number) {
  const match = typeaheadMatches.value[index]
  if (!match) return
  typeaheadIndex.value = index
  revealInTree(match.id)
}

/** ↑↓ 在命中之间循环。 */
function moveTypeahead(delta: number) {
  if (!typeaheadMatches.value.length) return
  typeaheadIndex.value = moveTypeaheadIndex(
    typeaheadIndex.value,
    delta,
    typeaheadMatches.value.length,
  )
  locateTypeahead(typeaheadIndex.value)
}

/** 回车：定位到当前命中（树内滚动 + 高亮）。 */
function onTypeaheadEnter() {
  if (typeaheadMatches.value.length) {
    locateTypeahead(typeaheadIndex.value)
    return
  }
  // 树里没有命中但服务端全文检索有结果时，回车打开第一条。
  const first = filteredHits.value[0]
  if (first) openSearchHit(first)
}

// 关键词变化时重置下标并自动定位到第一条命中
watch(searchQuery, () => {
  typeaheadIndex.value = 0
  if (typeaheadMatches.value.length) locateTypeahead(0)
})

function includeArchivedKey() {
  return `mm-kb-include-archived-${props.projectId}`
}

function loadIncludeArchived() {
  try {
    searchIncludeArchived.value = localStorage.getItem(includeArchivedKey()) === '1'
  } catch {
    searchIncludeArchived.value = false
  }
}

function onIncludeArchivedChange() {
  try {
    localStorage.setItem(includeArchivedKey(), searchIncludeArchived.value ? '1' : '0')
  } catch {
    /* 隐私模式下只在当前会话生效 */
  }
  if (searchQuery.value.trim() || searchHits.value.length) void runSearch()
}

function applySearchHint(example: string) {
  searchQuery.value = example
  searchFocused.value = false
  void runSearch()
}

/** 条 055：取检索分面。失败时静默忽略（分面是锦上添花，不该拖垮检索）。 */
async function loadFacets(seq: number) {
  if (searchScope.value !== 'space') {
    searchFacets.value = null
    return
  }
  try {
    const facets = await knowledgeApi.searchKnowledgeFacets(props.projectId, {
      q: searchQuery.value.trim(),
      includeArchived: searchIncludeArchived.value,
    })
    if (seq !== searchSeq) return
    searchFacets.value = facets
  } catch {
    if (seq === searchSeq) searchFacets.value = null
  }
}

function onSearchInput() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(runSearch, 250)
}

async function runSearch() {
  detectFeishuLink(searchQuery.value)
  searching.value = true
  const seq = ++searchSeq
  try {
    const hits =
      searchScope.value === 'global'
        ? await knowledgeApi.globalSearchKnowledge({
            q: searchQuery.value.trim(),
            nodeType: searchType.value === 'all' ? '' : searchType.value,
            sort: searchSort.value === 'updated' ? '' : searchSort.value,
            limit: DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT,
            includeArchived: searchIncludeArchived.value,
          })
        : await knowledgeApi.searchKnowledgeSpace(
            props.projectId,
            buildKnowledgeSpaceSearchParams({
              q: searchQuery.value.trim(),
              nodeType: searchType.value,
              authorId: searchAuthor.value || '',
              sort: searchSort.value,
              limit: DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT,
              includeArchived: searchIncludeArchived.value,
              // 「空间检索」= 当前知识库内检索
              spaceId: props.spaceId || undefined,
            }),
          )
    if (seq !== searchSeq) return
    let merged = hits
    // 附件正文检索（条 39/71）：与 KbSearchPanel 共用 mergeAttachmentSearchHits。
    if (searchScope.value === 'space' && searchQuery.value.trim()) {
      try {
        const attHits = await knowledgeApi.searchAttachments(props.projectId, searchQuery.value.trim(), DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT)
        merged = mergeAttachmentSearchHits(merged, attHits, props.spaceId)
      } catch {
        /* 附件检索失败不阻断主检索 */
      }
    }
    // 语义召回：与关键词结果用 RRF 融合排序（条 056）。
    //
    // 之前是「把语义结果 push 到关键词结果末尾」—— 语义命中的文档永远
    // 排在所有关键词命中之后，哪怕余弦相似度 0.95、而关键词只是正文里
    // 偶然出现一次。
    //
    // 现在用 RRF（score = Σ 1/(k + rank)）：只用排名、不用原始分数，
    // 因此天然免疫「8.0 分 vs 0.95 分」的量纲差异。
    if (semanticSearchOn.value && searchScope.value === 'space' && searchQuery.value.trim()) {
      try {
        const semantic = await knowledgeApiV6.semanticSearch(
          props.projectId,
          searchQuery.value.trim(),
          20,
          searchIncludeArchived.value,
        )
        const seen = new Set(hits.map((hit) => hit.documentId))
        const liveDocs = new Set(
          nodes.value.map((node) => node.documentId).filter((id): id is string => Boolean(id)),
        )
        const archivedDocs = new Set(
          archivedNodes.value.map((node) => node.documentId).filter((id): id is string => Boolean(id)),
        )
        const semanticHits: knowledgeApi.KnowledgeSearchHit[] = []
        for (const item of omitArchivedOnlyDocuments(semantic, liveDocs, archivedDocs, searchIncludeArchived.value)) {
          if (!item.documentId || seen.has(item.documentId)) continue
          seen.add(item.documentId)
          semanticHits.push({
            nodeId: '',
            documentId: item.documentId,
            title: item.title,
            summary: item.snippet,
            nodeType: 'doc',
            author: '',
            authorId: '',
            tags: '',
            updatedAt: '',
            snippet: item.snippet,
            words: 0,
          })
        }
        if (semanticHits.length) {
          const keywordKeys = merged.map((hit) => hybridKey(hit)).filter(Boolean)
          const semanticKeys = semanticHits.map((hit) => hybridKey(hit)).filter(Boolean)
          const fused = rrfFuse([keywordKeys, semanticKeys])
          merged = reorderByFusion([...merged, ...semanticHits], fused, hybridKey)
        }
      } catch {
        /* 语义检索不可用时退回关键词结果 */
      }
    }
    if (seq !== searchSeq) return
    searchHits.value = merged
    searchHitsWindow.value = 40
    searchHitsPages.value = 1
    searchHitsScrollTop.value = 0
    searchDegraded.value = hits.some((hit) => hit.degraded === true)
    // 条 055：分面与主检索并行取，失败不影响结果展示。
    void loadFacets(seq)
  } catch {
    if (seq === searchSeq) {
      searchHits.value = []
      searchDegraded.value = false
    }
  } finally {
    if (seq === searchSeq) searching.value = false
  }
}

/** 作者下拉：拿全量节点去重出贡献人。 */
async function loadAuthors() {
  try {
    const hits = await knowledgeApi.searchKnowledgeSpace(props.projectId, {
      limit: 100,
      spaceId: props.spaceId || undefined,
    })
    const seen = new Map<string, string>()
    for (const hit of hits) {
      if (hit.authorId && hit.author) seen.set(hit.authorId, hit.author)
    }
    authors.value = [...seen.entries()].map(([id, name]) => ({ id, name }))
  } catch {
    authors.value = []
  }
}

/** 粘贴的飞书文档链接：命中时给出「一键导入」入口（087）。 */
const feishuLink = ref('')

function detectFeishuLink(query: string) {
  feishuLink.value = /feishu\.cn\/(docx|docs)\//i.test(query) ? query.trim() : ''
}

/** 从飞书链接导入：打开导入面板并预填链接。 */
function importFeishuDoc() {
  const link = feishuLink.value
  feishuLink.value = ''
  searchQuery.value = ''
  pickFeishu('feishuDoc', link)
}

/** 关键词高亮（054）：命中片段用 <mark> 标出。 */
function openSearchHit(hit: knowledgeApi.KnowledgeSearchHit) {
  const node: KnowledgeNode = {
    id: hit.nodeId,
    spaceId: null,
    documentId: hit.documentId || null,
    nodeType: hit.nodeType as KnowledgeNode['nodeType'],
    title: hit.title,
    sortOrder: 0,
    icon: '📄',
    alias: '',
    pinyin: '',
    visibility: 'space',
    allowedUsers: '',
    summary: hit.summary,
    favorite: false,
    locked: false,
    trashedAt: null,
    archivedAt: null,
    documentCanvasType: '',
    documentTemplateId: '',
    projectId: props.projectId,
    parentId: null,
    createdAt: hit.updatedAt,
    updatedAt: hit.updatedAt,
  }
  if (hit.documentId) emit('open-doc', node)
  else emit('open-node', node)
  searchQuery.value = ''
  searchHits.value = []
  searchDegraded.value = false
}

/**
 * 条 12：目录树的全量装载。
 *
 * 节点少时直接一次拉完（默认路径）；节点多时走游标分页，
 * 避免一次性把整棵树塞进响应体。
 */
async function loadTreeNodes(): Promise<KnowledgeNode[]> {
  const first = await knowledgeApi.getKnowledgeTreePage(props.projectId, {
    spaceId: props.spaceId,
    limit: KB_TREE_PAGE_LIMIT,
  })
  treeTotal.value = first.total
  treeHasMore.value = first.hasMore
  // 每页都带回自己的 cursor（= 该页最后一行在变更流里的位置）。
  // 最后一页的 cursor 就是增量刷新的基线 —— 服务端分页与增量用同一套谓词。
  let baseCursor = first.cursor || ''
  if (!first.hasMore) {
    treeChangeCursor.value = baseCursor
    return first.items
  }
  // 继续按游标翻页，直到拉完。
  const pages: KnowledgeNode[][] = [first.items]
  let cursor = first.nextCursor || ''
  let guard = 0
  while (cursor && guard < KB_TREE_MAX_PAGES) {
    guard += 1
    const page = await knowledgeApi.getKnowledgeTreePage(props.projectId, {
      spaceId: props.spaceId,
      limit: KB_TREE_PAGE_LIMIT,
      cursor,
    })
    pages.push(page.items)
    treeTotal.value = page.total
    treeHasMore.value = page.hasMore
    baseCursor = page.cursor || baseCursor
    cursor = page.hasMore ? page.nextCursor || '' : ''
  }
  treeHasMore.value = false
  treeChangeCursor.value = baseCursor
  // 分页期间服务端可能又有新写入，按 id 去重合并。
  return mergeTreePages<KnowledgeNode>([], pages)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    nodes.value = await loadTreeNodes()
    trashNodes.value = await knowledgeApi.listTrash(props.projectId, props.spaceId)
    archivedNodes.value = await knowledgeApi.listArchivedNodes(props.projectId, props.spaceId)
    // 选中的节点可能已经被删掉 / 移入回收站：新建与导入要回退到根，
    // 否则后端会因为父节点不存在直接报错。
    if (selectedTreeId.value && !nodes.value.some((n) => n.id === selectedTreeId.value)) {
      selectedTreeId.value = null
    }
    // 折叠状态：先读回本地记录，再按当前节点集合裁剪，最后回放到树上。
    void loadCollapsedState()
    pruneCollapsedState()
    void applyExpandedState()
    emit('tree-updated')
    void nextTick(() => restoreTreeScroll())
    void enableLazyTreeIfNeeded()
  } catch {
    error.value = '加载目录失败'
  } finally {
    loading.value = false
  }
}

async function loadTemplates() {
  try {
    templates.value = await knowledgeApi.listTemplates(props.projectId)
  } catch {
    templates.value = []
  }
  // 换空间后旧分类可能不存在了，回到「全部」。
  if (templateCategory.value !== 'all' && !templateCategories.value.includes(templateCategory.value)) {
    templateCategory.value = 'all'
  }
}

/** 模板按分类筛选（066）：模板多了以后一屏放不下，必须能按分类缩小范围。 */
const templateCategory = ref('all')
const templateCategories = computed(() => {
  const seen = new Set<string>()
  for (const tpl of templates.value) {
    const name = tpl.category?.trim()
    if (name) seen.add(name)
  }
  return [...seen].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
})
const filteredTemplates = computed(() => {
  if (templateCategory.value === 'all') return templates.value
  return templates.value.filter((tpl) => (tpl.category?.trim() || '') === templateCategory.value)
})

function templateCategoryCount(name: string): number {
  if (name === 'all') return templates.value.length
  return templates.value.filter((tpl) => (tpl.category?.trim() || '') === name).length
}

watch(
  () => [props.projectId, props.spaceId],
  () => {
    // 先读回折叠记录，再拉数据：首屏展开集合就能算对。
    void loadCollapsedState()
    loadLazyTreePref()
    loadFilterState()
    void load()
    void loadTemplates()
    void loadAuthors()
  },
  { immediate: true },
)

watch(view, () => void load())
// 排序方式 / 视图切换会重建树数据，需要重新回放折叠状态。
watch(treeData, () => void applyExpandedState())

// 筛选条件变化即落盘（按项目 + 知识库分桶），下次进同一空间直接恢复上次筛选。
// 排序 / 混排还要同步到服务端（清单 007）：换设备时也能恢复。
watch(
  [typeFilter, sortMode, mixedOrder, onlyMissingSummary, onlyPinned],
  () => persistSortPrefs(),
)

/** 右侧编辑器改标题：先本地回写左侧，再防抖落库到节点（否则刷新后标题回退）。 */
let titleSyncTimer: ReturnType<typeof setTimeout> | null = null
function setDocTitle(documentId: string, title: string) {
  const node = nodes.value.find((n) => n.documentId === documentId)
  if (!node) return
  const clean = title.trim() || '无标题'
  node.title = clean
  if (titleSyncTimer) clearTimeout(titleSyncTimer)
  titleSyncTimer = setTimeout(() => {
    void knowledgeApi
      .updateKnowledgeNode(props.projectId, node.id, {
        title: clean,
        pinyin: pinyinOf(clean),
        expectedUpdatedAt: node.updatedAt,
      })
      .then((row) => {
        if (row?.updatedAt) node.updatedAt = row.updatedAt
      })
      .catch((err) => {
        const msg = (err as Error)?.message || ''
        if (/conflict|冲突|title/i.test(msg)) {
          ElMessage.error('标题冲突：其他人刚改过这个节点，请刷新后重试')
        } else {
          ElMessage.error('标题同步失败')
        }
      })
  }, 600)
}

function docIcon(documentId: string) {
  return nodes.value.find((n) => n.documentId === documentId)?.icon ?? ''
}

/** 文档头部换图标：图标存在节点上，改完原地更新那一行；空串由后端回落到默认图标。 */
async function setDocIcon(documentId: string, icon: string) {
  const node = nodes.value.find((n) => n.documentId === documentId)
  if (!node) return
  try {
    const updated = await knowledgeApi.updateKnowledgeNode(props.projectId, node.id, { icon })
    node.icon = updated.icon
    // 图标只写节点：面板显示的就是节点图标，写文档会顶掉面板正在用的 save_version。
    emit('node-meta', node.id, { icon: updated.icon })
  } catch {
    ElMessage.error('修改图标失败')
  }
}


// ---------------------------------------------------------------- 悬浮统计

/** 悬浮节点时拉统计（子节点数 / 正文字数 / 评论数），结果进缓存不重复请求。 */
async function onNodeHover(node: KnowledgeNode) {
  hoveredNodeId.value = node.id
  if (!statsCache.has(node.id)) {
    try {
      statsCache.set(node.id, await knowledgeApi.getKnowledgeNodeStats(props.projectId, node.id))
    } catch {
      statsCache.set(node.id, { children: 0, words: 0, comments: 0 })
    }
  }
  hoveredStats.value = statsCache.get(node.id) ?? null
}

async function applyEmoji(node: KnowledgeNode, icon: string) {
  if (!node) return
  try {
    const updated = await knowledgeApi.updateKnowledgeNode(props.projectId, node.id, { icon })
    node.icon = updated.icon
    emit('node-meta', node.id, { icon: updated.icon })
  } catch {
    ElMessage.error('修改图标失败')
  }
}

// ---------------------------------------------------------------- 删除策略

/** 删除：子节点可以级联删除，也可以提升到父级（飞书删除时的两种处置）。 */
function askDelete(node: KnowledgeNode) {
  deleteTarget.value = node
  deletePromote.value = false
}

async function confirmDelete() {
  const node = deleteTarget.value
  deleteTarget.value = null
  if (!node) return
  try {
    await knowledgeApi.deleteKnowledgeNode(props.projectId, node.id, deletePromote.value)
    ElMessage.success(deletePromote.value ? '已删除，子节点已提升' : '已删除')
    await load()
    broadcastTreeChanged(node.id)
  } catch {
    ElMessage.error('删除失败')
  }
}

// ---------------------------------------------------------------- 批量操作

/** 批量移动：选一个父节点（根目录或某个文件夹）。 */
const batchBusy = ref(false)
const batchProgress = ref({ done: 0, total: 0, failed: 0 })

async function applyBatchMove() {
  if (!selectedIds.value.length) return
  batchMoveOpen.value = false
  const ids = [...selectedIds.value]
  batchBusy.value = true
  batchProgress.value = { done: 0, total: ids.length, failed: 0 }
  const failed: string[] = []
  for (const id of ids) {
    try {
      await knowledgeApi.batchKnowledgeNodes(props.projectId, {
        ids: [id],
        op: 'move',
        parentId: batchMoveParent.value,
      })
    } catch {
      failed.push(id)
      batchProgress.value.failed += 1
    } finally {
      batchProgress.value.done += 1
    }
  }
  batchBusy.value = false
  selectedIds.value = failed
  if (failed.length) ElMessage.warning(`移动完成：成功 ${ids.length - failed.length}，失败 ${failed.length}（已留在多选）`)
  else ElMessage.success(`已移动 ${ids.length} 个节点`)
  await load()
}

/** 批量改节点类型。 */
async function applyBatchType() {
  if (!selectedIds.value.length) return
  const ids = [...selectedIds.value]
  batchBusy.value = true
  batchProgress.value = { done: 0, total: ids.length, failed: 0 }
  const failed: string[] = []
  for (const id of ids) {
    try {
      await knowledgeApi.batchKnowledgeNodes(props.projectId, {
        ids: [id],
        op: 'type',
        value: batchTypeValue.value,
      })
    } catch {
      failed.push(id)
      batchProgress.value.failed += 1
    } finally {
      batchProgress.value.done += 1
    }
  }
  batchBusy.value = false
  selectedIds.value = failed
  if (failed.length) ElMessage.warning(`改类型完成：成功 ${ids.length - failed.length}，失败 ${failed.length}`)
  else ElMessage.success(`已修改 ${ids.length} 个节点类型`)
  await load()
}

// ---------------------------------------------------------------- 键盘导航

/** 扁平化的可见节点顺序：↑↓ 在这里移动。 */
const flatVisible = computed(() => {
  const out: KnowledgeNode[] = []
  const walk = (items: TreeNode[]) => {
    for (const item of items) {
      out.push(item.node)
      if (item.children) walk(item.children)
    }
  }
  walk(treeData.value)
  return out
})

function focusNode(index: number) {
  const list = flatVisible.value
  if (!list.length) return
  focusedIndex.value = Math.max(0, Math.min(list.length - 1, index))
  const node = list[focusedIndex.value]
  if (node.documentId) emit('open-doc', node)
  else if (node.nodeType === 'sheet' || node.nodeType === 'mindmap' || node.nodeType === 'attachment')
    emit('open-node', node)
  else if (node.nodeType === 'folder') emit('open-folder', node, childrenOf(node.id))
}

/** 目录键盘导航：↑↓ 切换、Enter 打开、Delete 进回收站。 */
function onTreeKeydown(event: KeyboardEvent) {
  const tag = (event.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA') return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    focusNode(focusedIndex.value + 1)
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    focusNode(focusedIndex.value - 1)
  } else if (event.key === 'ArrowRight') {
    const node = flatVisible.value[focusedIndex.value]
    if (node) {
      event.preventDefault()
      onNodeExpand({ id: node.id } as TreeNode)
      treeRef.value?.store?.getNode?.(node.id)?.expand?.(undefined, false)
    }
  } else if (event.key === 'ArrowLeft') {
    const node = flatVisible.value[focusedIndex.value]
    if (node) {
      event.preventDefault()
      onNodeCollapse({ id: node.id } as TreeNode)
      treeRef.value?.store?.getNode?.(node.id)?.collapse?.()
    }
  } else if (event.key === 'Delete') {
    const node = flatVisible.value[focusedIndex.value]
    if (node) {
      event.preventDefault()
      void trashNode(node)
    }
  }
}

// ---------------------------------------------------------------- 模板占位符

function fillNodeTemplate(html: string, title: string) {
  return fillTemplatePlaceholders(html, {
    title,
    author: auth.user?.displayName ?? '',
    projectName: (props as any).projectName || (props as any).projectTitle || '',
  })
}

// ---------------------------------------------------------------- 空间级操作

/** 一键回填缺失摘要。 */
async function packAttachmentsZip() {
  try {
    const tag = window.prompt('按标签/关键词筛选附件（可留空=当前空间全部附件）', '') ?? ''
    await knowledgeApi.packKnowledgeAttachments(props.projectId, {
      spaceId: props.spaceId,
      tag: tag.trim() || undefined,
    })
    ElMessage.success('已开始下载附件打包')
  } catch (err) {
    ElMessage.error(`打包失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function showAttachmentHistory() {
  const id = selectedTreeId.value
  const node = nodes.value.find((n) => n.id === id)
  if (!node || node.nodeType !== 'attachment') {
    ElMessage.warning('请先选中附件节点')
    return
  }
  try {
    const row = await knowledgeApi.getAttachmentNodeData(props.projectId, node.id)
    const data = (row as any)?.data || row
    const history = Array.isArray(data?.history) ? data.history : []
    if (!history.length) {
      ElMessage.info('还没有替换历史；替换附件后会保留上一版路径')
      return
    }
    // history 按时间从早到晚；展示时倒序，回滚 index 仍按原始下标。
    const choices = history
      .map((h: any, index: number) => ({
        index,
        label: `${h.filename || h.name || h.path || '文件'} ${h.replacedAt || ''}`.trim(),
      }))
      .reverse()
    const listed = choices.map((c: any, i: number) => `${i + 1}. ${c.label}`).join('\n')
    const { value } = await ElMessageBox.prompt(
      listed + '\n\n输入要恢复的序号（1=最近一次被替换的版本），节点 ID 不变',
      '附件版本历史 / 回滚',
      { confirmButtonText: '恢复该版本', cancelButtonText: '关闭', inputPattern: /^[1-9]\d*$/, inputErrorMessage: '请输入有效序号' },
    )
    const pick = Number(value)
    if (!pick || pick > choices.length) {
      ElMessage.warning('序号超出范围')
      return
    }
    const target = choices[pick - 1]
    await knowledgeApi.restoreAttachmentVersion(props.projectId, node.id, target.index)
    ElMessage.success('已恢复历史附件版本')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(`操作失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function backfillPinyin() {
  try {
    const res = await knowledgeApi.backfillKnowledgePinyin(props.projectId)
    ElMessage.success(res.updated ? `已回填 ${res.updated} 条拼音` : '没有空拼音需要回填')
    await load()
  } catch {
    ElMessage.error('拼音回填失败')
  }
}

async function fillSummaries() {
  try {
    const res = await knowledgeApi.fillKnowledgeSummaries(props.projectId)
    ElMessage.success(res.filled ? `已回填 ${res.filled} 条摘要` : '所有节点都有摘要了')
    await load()
  } catch {
    ElMessage.error('回填摘要失败')
  }
}

/** 整空间打包导出。 */
async function exportSpace() {
  try {
    await knowledgeApi.exportKnowledgeSpaceZip(props.projectId, props.spaceId)
    ElMessage.success('已导出知识空间压缩包')
  } catch {
    ElMessage.error('导出失败')
  }
}

/** 仅导出目录 Markdown（不含正文）。 */
async function exportSelectedSubtree() {
  const id = selectedTreeId.value
  if (!id) {
    ElMessage.warning('先选中一个文件夹或节点')
    return
  }
  try {
    const res = await knowledgeApi.exportKnowledgeSubtree(props.projectId, id)
    const blob = new Blob([res.content || ''], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = res.filename || '子树目录.md'
    a.click()
    URL.revokeObjectURL(url)
    ElMessage.success('已导出选中分支目录')
  } catch {
    ElMessage.error('导出子树失败')
  }
}

async function exportTreeToc() {
  try {
    const res = await knowledgeApi.exportKnowledgeTree(props.projectId, props.spaceId)
    const blob = new Blob([res.content || ''], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = res.filename || '知识库目录.md'
    a.click()
    URL.revokeObjectURL(url)
    ElMessage.success('已导出目录 Markdown')
  } catch {
    ElMessage.error('导出目录失败')
  }
}

/** 为当前选中节点创建快捷方式。 */
async function replaceAttachmentForSelected() {
  const id = selectedTreeId.value
  const node = nodes.value.find((n) => n.id === id)
  if (!node) {
    ElMessage.warning('先选中一个附件节点')
    return
  }
  await replaceAttachmentKeepId(node)
}

async function createShortcutForSelected() {
  const id = selectedTreeId.value
  if (!id) {
    ElMessage.warning('先选中一个节点')
    return
  }
  try {
    const parentId = resolveCreateParent(undefined, id, nodes.value.map((n) => n.id))
    await knowledgeApi.createKnowledgeShortcut(props.projectId, {
      targetNodeId: id,
      parentId,
      spaceId: props.spaceId,
    })
    ElMessage.success('已创建快捷方式')
    await load()
  } catch (err) {
    ElMessage.error(`创建快捷方式失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

/** 清理超过保留期的回收站节点（073）。 */
async function purgeTrash() {
  try {
    // 不传 keepDays：服务端按各空间 trashRetainDays 清理；立即清空仍传 0。
    const res = await knowledgeApi.purgeExpiredTrash(props.projectId)
    ElMessage.success(res.purged ? `已清理 ${res.purged} 个超期节点` : '没有超期节点')
    await load()
  } catch {
    ElMessage.error('清理失败')
  }
}

/** 清空回收站：保留期传 0 表示立即清空。 */
async function emptyTrash() {
  try {
    await ElMessageBox.confirm(
      '回收站里的节点会被彻底删除，没有其它节点引用的正文会一并清理；附件库里的文件仍然保留。',
      '清空回收站？',
      {
        confirmButtonText: '清空',
        cancelButtonText: '取消',
        type: 'warning',
        customClass: 'rte-confirm-danger',
      },
    )
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
  }
  try {
    const res = await knowledgeApi.purgeExpiredTrash(props.projectId, 0)
    ElMessage.success(res.purged ? `已清理 ${res.purged} 个节点` : '回收站已经是空的')
    await load()
  } catch {
    ElMessage.error('清空失败')
  }
}

/** 打开模板中心。 */
function openTemplateCenter() {
  void router.push({ name: 'knowledge-templates', params: { projectId: props.projectId } })
}

/** 文档在目录树里的路径：面包屑用（从根到该节点）。 */
function pathOf(documentId: string): { id: string; title: string }[] {
  const node = nodes.value.find((n) => n.documentId === documentId)
  if (!node) return []
  const byId = new Map(nodes.value.map((n) => [n.id, n]))
  const chain: KnowledgeNode[] = []
  let cursor: KnowledgeNode | undefined = node
  while (cursor) {
    chain.unshift(cursor)
    cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined
  }
  return chain.map((item) => ({ id: item.id, title: item.title }))
}

/** 文档对应的目录节点：锁定状态等从这里读。 */
function nodeOf(documentId: string): KnowledgeNode | null {
  return nodes.value.find((n) => n.documentId === documentId) ?? null
}

/** 按节点 id 取当前树里的节点（树重载后对象会换新，右侧面板要重新绑定）。 */
function nodeById(id: string): KnowledgeNode | null {
  return nodes.value.find((n) => n.id === id) ?? null
}



function setSearchQuery(q: string, run = true) {
  searchQuery.value = q
  if (run) void runSearch()
}
defineExpose({ setDocTitle, docIcon, setDocIcon, pathOf, nodeOf, nodeById, childrenOf, openQuickCreate, openImport, revealInTree, setSearchQuery, refreshTreeIncremental })

function onNodeClick(data: TreeNode, _node?: unknown, _component?: unknown, event?: MouseEvent) {
  // 点「⋯」这类操作按钮时不打开文档，只让菜单自己处理。
  const target = event?.target as HTMLElement | undefined
  if (target?.closest?.('.kn-tree__node-tools')) return
  // 正在就地改名：这一轮点击不要打开文档，否则右侧会跳走、输入框也会失焦。
  if (editingNodeId.value) return

  // 多选（清单 #41）：⌘/Ctrl 点选、Shift 范围选；普通点击仍然打开节点。
  const mode = resolveSelectionMode(event)
  if (mode === 'toggle') {
    selectedIds.value = toggleId(selectedIds.value, data.node.id)
    selectionAnchorId.value = data.node.id
    return
  }
  if (mode === 'range') {
    const anchor = selectionAnchorId.value
    if (anchor && anchor !== data.node.id) {
      selectedIds.value = selectRange(flattenTreeIds(treeData.value), anchor, data.node.id)
    } else {
      selectedIds.value = [data.node.id]
    }
    selectionAnchorId.value = anchor ?? data.node.id
    return
  }

  selectedTreeId.value = data.node.id
  selectionAnchorId.value = data.node.id
  markNodeOpened(data.node)
  if (data.node.nodeType === 'folder') {
    emit('open-folder', data.node, childrenOf(data.node.id))
    return
  }
  if (data.node.nodeType === 'canvas') {
    emit('open-canvas', data.node)
    return
  }
  // 附件节点（docx / xlsx / pptx / pdf 等）：走附件面板在线预览原件，
  // 而不是打开那张只写着文件名的附件卡片。
  if (data.node.nodeType === 'attachment') {
    emit('open-node', data.node)
    return
  }
  if (data.node.documentId) {
    emit('open-doc', data.node)
    return
  }
  if (
    data.node.nodeType === 'sheet' ||
    data.node.nodeType === 'mindmap'
  ) {
    emit('open-node', data.node)
  }
}

/** 清空多选并收起批量操作条。 */
function clearSelection() {
  selectedIds.value = []
  selectionAnchorId.value = null
}

/** 批量改可见范围：逐个走已有的单节点接口，失败的留下名字。 */
const batchAccessOpen = ref(false)
const batchAccessVisibility = ref<'space' | 'private'>('space')
const batchAccessUsers = ref('')

function openBatchPermission() {
  if (!selectedIds.value.length) return
  batchAccessVisibility.value = 'space'
  batchAccessUsers.value = ''
  batchAccessOpen.value = true
}

async function saveBatchAccess() {
  const ids = [...selectedIds.value]
  const failed: string[] = []
  for (const id of ids) {
    try {
      await knowledgeApiV5.setNodeAccess(props.projectId, id, {
        visibility: batchAccessVisibility.value,
        allowedUsers: batchAccessVisibility.value === 'private' ? batchAccessUsers.value : '',
      })
    } catch {
      failed.push(nodes.value.find((node) => node.id === id)?.title || id)
    }
  }
  batchAccessOpen.value = false
  const ok = ids.length - failed.length
  if (failed.length) {
    ElMessage.warning(`已更新 ${ok} 个，失败 ${failed.length} 个：${failed.slice(0, 5).join('、')}`)
  } else {
    ElMessage.success(`已更新 ${ok} 个节点的可见范围`)
    selectedIds.value = []
  }
  await load()
}

// ---------------------------------------------------------------- 最近打开（清单 #43）

/** localStorage 只放「非鉴权」数据：节点 id + 打开时间戳。 */
function recentStore(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    // 隐私模式 / 被禁用：降级为「没有最近打开记录」。
    return null
  }
}

function loadRecentOpened() {
  recentOpened.value = readRecentOpened(recentStore())
}

/** 节点被打开时记录时间。 */
function markNodeOpened(node: KnowledgeNode) {
  recentOpened.value = recordOpened(recentStore(), node.id)
}

/** 悬浮信息里的「最近查看」文案。 */
function recentText(nodeId: string): string {
  const at = getRecentOpenedAt(recentOpened.value, nodeId)
  if (!at) return ''
  return formatRecentOpened(at)
}

// ---------------------------------------------------------------- 搜索命中行内高亮（清单 #43）

/** 把节点标题按搜索词切成片段，命中片段单独标出。 */
function titleSegments(node: KnowledgeNode) {
  return splitHighlight(node.title, searchQuery.value)
}

// ---------------------------------------------------------------- 就地改名（清单 #45）

function startInlineRename(node: KnowledgeNode) {
  editingNodeId.value = node.id
  editingTitle.value = node.title
  void nextTick(() => {
    renameInputRef.value?.focus()
    renameInputRef.value?.select()
  })
}

function cancelInlineRename() {
  editingNodeId.value = null
  editingTitle.value = ''
}

async function commitInlineRename() {
  const id = editingNodeId.value
  if (!id) return
  const node = nodes.value.find((item) => item.id === id)
  const title = editingTitle.value.trim()
  editingNodeId.value = null
  editingTitle.value = ''
  if (!node || !title || title === node.title) return
  try {
    // 改名时同步写拼音列：中文按拼音检索靠它（055）。拼音库按需加载，先等它就绪。
    await loadPinyin()
    await knowledgeApi.updateKnowledgeNode(props.projectId, id, {
      title,
      pinyin: pinyinOf(title),
      expectedUpdatedAt: node.updatedAt,
    })
    if (node.documentId) emit('renamed', node.documentId, title)
    emit('node-meta', id, { title })
    await load()
    ElMessage.success('已重命名')
    broadcastTreeChanged(id)
  } catch (err) {
    const msg = (err as Error)?.message || ''
    ElMessage.error(kbTreeRenameConflictMessage(msg))
  }
}

/**
 * 拖拽落点校验（清单 #46）：不能把节点拖进自己的子孙里，
 * 否则目录树会形成环，后端 parent_id 也无法还原出层级。
 */
const dropDenyReason = ref('')

// ────────────────────────────────────────────────────────────────
// 条 001：拖拽落点可视化。
//
// allow-drop 在 dragover 时高频调用，这里顺带更新「当前落点」的 DOM 标记
// 与提示文案 —— 用户拖到边界/跨空间时不再盲拖。
// ────────────────────────────────────────────────────────────────
const dragHintText = ref('')
let lastDropHost: HTMLElement | null = null
const DROP_MARKS = ['is-kb-drop-before', 'is-kb-drop-after', 'is-kb-drop-inner'] as const

function clearDropMark() {
  if (lastDropHost) {
    lastDropHost.classList.remove(...DROP_MARKS)
    lastDropHost = null
  }
  dragHintText.value = ''
}

/** 兼容 Element Plus 的 prev/next 与内部使用的 before/after 两种写法。 */
function dropEdge(type: string): 'before' | 'after' | 'inner' {
  if (type === 'inner') return 'inner'
  if (type === 'before' || type === 'prev') return 'before'
  return 'after'
}

function markDropTarget(dropNode: { data: TreeNode } | undefined, type: string) {
  clearDropMark()
  const node = dropNode?.data?.node
  if (!node?.id) return
  const edge = dropEdge(type)
  const host =
    document
      .querySelector<HTMLElement>(`[data-node-id="${CSS.escape(node.id)}"]`)
      ?.closest<HTMLElement>('.el-tree-node') ?? null
  if (host) {
    host.classList.add(
      edge === 'inner' ? 'is-kb-drop-inner' : edge === 'before' ? 'is-kb-drop-before' : 'is-kb-drop-after',
    )
    lastDropHost = host
  }
  dragHintText.value =
    edge === 'inner'
      ? `成为《${node.title}》的子级`
      : `放到《${node.title}》${edge === 'before' ? '之前' : '之后'}`
}

/**
 * 包一层：把「允许 / 拒绝」同步到落点标记上。
 *
 * 不把标记逻辑塞进原函数，是因为它有多处 return —— 包一层不会有漏掉的分支。
 */
function allowDrop(
  draggingNode: { data: TreeNode; parent: unknown },
  dropNode: { data: TreeNode; parent: unknown },
  type: 'before' | 'after' | 'inner',
): boolean {
  const ok = allowDropInner(draggingNode, dropNode, type)
  if (ok) markDropTarget(dropNode, type)
  else clearDropMark()
  return ok
}

function allowDropInner(
  draggingNode: { data: TreeNode; parent: unknown },
  dropNode: { data: TreeNode; parent: unknown },
  type: 'before' | 'after' | 'inner',
): boolean {
  dropDenyReason.value = ''
  const target = dropNode?.data?.node
  // 清单 007：非「树结构」档位下目录是**拉平的一列**，不同父级的节点排在一起。
  // 此时拖拽落点的语义是错的（before/after 会把节点排到另一个父级的兄弟里），
  // 所以只允许「拖成子级」（inner 语义明确）。
  if (!allowDropInSortMode(sortMode.value, type)) {
    dropDenyReason.value = sortModeDropHint(sortMode.value)
    return false
  }
  if (target?.trashedAt) {
    dropDenyReason.value = '不能拖进回收站里的节点'
    return false
  }
  if (target?.archivedAt) {
    dropDenyReason.value = '不能拖进已归档节点'
    return false
  }
  if (target?.locked) {
    dropDenyReason.value = '目标节点已锁定'
    return false
  }
  if (type === 'inner' && target && target.nodeType !== 'folder' && target.nodeType !== 'shortcut') {
    // 允许落到文件夹；其它类型仅 before/after
    dropDenyReason.value = '只能放进文件夹内'
    // still allow before/after only — for inner reject
    return false
  }
  if (type !== 'inner') return true
  let cursor: { data: TreeNode; parent: unknown } | null = dropNode
  while (cursor) {
    if (cursor.data.id === draggingNode.data.id) {
      dropDenyReason.value = '不能拖进自己的下级'
      return false
    }
    cursor = cursor.parent as { data: TreeNode; parent: unknown } | null
  }
  return true
}

/** 把画布模板复制一份到本项目，并作为节点挂进目录树。 */
async function addCanvasFromTemplate(templateId: string, parentId?: string | null) {
  const id = templateId as TemplateId
  const meta = TEMPLATE_META[id]
  const data = TEMPLATES[id]
  if (!meta || !data) return
  try {
    const doc = await createDocument({
      title: meta.name,
      canvasType: id,
      templateId: id,
      projectId: props.projectId,
      data,
    })
    const node = await knowledgeApi.createKnowledgeNode(props.projectId, {
      spaceId: props.spaceId,
      parentId: parentId !== undefined ? parentId : createParentId(),
      nodeType: 'canvas',
      title: meta.name,
      icon: defaultNodeIcon('canvas'),
      documentId: doc.id,
    })
    ElMessage.success(`已加入「${meta.name}」`)
    await load()
    broadcastTreeChanged(node.id)
    emit('open-canvas', node, id)
  } catch {
    ElMessage.error('加入画布失败')
  }
}

/** 从模板建文档：createDocWithNode 建空文档，非空模板再 updateDocument 注入预设 HTML。 */
async function addDocWithTemplate(parentId: string | null, title: string, html: string) {
  const node = await knowledgeApi.createKnowledgeNode(props.projectId, {
    spaceId: props.spaceId,
    parentId,
    nodeType: 'doc',
    title,
    createDoc: true,
  })
  const filled = fillNodeTemplate(html, title)
  if (filled && node.documentId) {
    await updateDocument(node.documentId, {
      title,
      currentData: { type: 'doc', html: filled } as never,
      operationId: `doc-template-${node.documentId}-${Date.now()}`,
    })
  }
  ElMessage.success('已创建')
  await load()
  broadcastTreeChanged(node.id)
  emit('open-doc', node)
  return node
}

/**
 * 从编辑器模板库（100+ 个）建文档：先建空文档，再让文档编辑器插入模板内容。
 * 模板是 TipTap JSON，只能由编辑器自己序列化，直接写 HTML 会丢表单/表格节点。
 */
async function addDocFromEditorTemplate(title: string, editorTemplateId: string) {
  try {
    const node = await knowledgeApi.createKnowledgeNode(props.projectId, {
      spaceId: props.spaceId,
      parentId: createParentId(),
      nodeType: 'doc',
      title,
      createDoc: true,
    })
    ElMessage.success('已创建')
    await load()
    broadcastTreeChanged(node.id)
    emit('open-doc', node, editorTemplateId)
  } catch {
    ElMessage.error('创建文档失败')
  }
}

/** 从推荐模板建多维表格：建节点后把模板数据写进节点数据。 */
async function addSheetFromPreset(preset: SheetPreset) {
  try {
    const node = await knowledgeApi.createKnowledgeNode(props.projectId, {
      spaceId: props.spaceId,
      parentId: createParentId(),
      nodeType: 'sheet',
      title: preset.name,
      icon: preset.icon,
    })
    await knowledgeApi.saveNodeData(props.projectId, node.id, 'sheet', preset.build())
    ElMessage.success(`已创建「${preset.name}」`)
    await load()
    broadcastTreeChanged(node.id)
    emit('open-node', node)
  } catch {
    ElMessage.error('创建多维表格失败')
  }
}

/** 新建表格 / 导图等结构化节点：没有文档正文，直接交给右侧编辑器。 */
async function addStructuredNode(parentId: string | null, nodeType: 'sheet' | 'mindmap' | 'folder') {
  const labels: Record<string, string> = { sheet: '多维表格', mindmap: '思维导图', folder: '文件夹' }
  try {
    const { value } = await ElMessageBox.prompt('名称', `新建${labels[nodeType]}`, {
      confirmButtonText: '创建',
      cancelButtonText: '取消',
      inputValue: `未命名${labels[nodeType]}`,
      inputValidator: (i) => (i && i.trim() ? true : '请输入名称'),
    })
    const icons: Record<string, string> = {
      sheet: defaultNodeIcon('sheet'),
      mindmap: defaultNodeIcon('mindmap'),
      folder: defaultNodeIcon('folder'),
    }
    const node = await knowledgeApi.createKnowledgeNode(props.projectId, {
      spaceId: props.spaceId,
      parentId,
      nodeType,
      title: value.trim(),
      icon: icons[nodeType] || '📄',
    })
    ElMessage.success('已创建')
    await load()
    broadcastTreeChanged(node.id)
    emit('open-node', node)
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error('创建失败')
  }
}

/** 文档 → 一键脑图：取正文标题层级生成导图节点。 */
async function convertToMindmap(node: KnowledgeNode) {
  if (!node.documentId) {
    ElMessage.warning('该节点没有文档正文')
    return
  }
  try {
    const doc = await getDocument(node.documentId)
    const html = (doc.currentData as { html?: string } | undefined)?.html ?? ''
    const map = mindmapFromHeadings(doc.title || node.title, html)
    const created = await knowledgeApi.createKnowledgeNode(props.projectId, {
      spaceId: props.spaceId,
      parentId: node.parentId,
      nodeType: 'mindmap',
      title: `${node.title} · 脑图`,
      icon: '🧠',
    })
    await knowledgeApi.saveNodeData(props.projectId, created.id, 'mindmap', map)
    ElMessage.success('已生成思维导图')
    await load()
    broadcastTreeChanged(created.id)
    emit('open-node', created)
  } catch {
    ElMessage.error('生成思维导图失败')
  }
}

async function addDoc(parentId: string | null, tpl?: KnowledgeTemplate) {
  try {
    await addDocWithTemplate(parentId, tpl?.label || '无标题文档', tpl?.html || '')
  } catch {
    ElMessage.error('创建失败')
  }
}

async function renameNode(node: KnowledgeNode) {
  try {
    const { value } = await ElMessageBox.prompt('名称', '重命名', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValue: node.title,
      inputValidator: (i) => (i && i.trim() ? true : '请输入名称'),
    })
    const title = value.trim()
    // 改名时同步写拼音列：中文按拼音检索靠它（055）。拼音库按需加载，先等它就绪。
    await loadPinyin()
    await knowledgeApi.updateKnowledgeNode(props.projectId, node.id, {
      title,
      pinyin: pinyinOf(title),
      expectedUpdatedAt: node.updatedAt,
    })
    if (node.documentId) emit('renamed', node.documentId, title)
    emit('node-meta', node.id, { title })
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    const msg = (err as Error)?.message || ''
    ElMessage.error(kbTreeRenameConflictMessage(msg))
  }
}

/** 删除改为进回收站：节点可恢复，文档内容始终保留。 */
async function trashNode(node: KnowledgeNode) {
  try {
    await ElMessageBox.confirm(
      node.nodeType === 'attachment'
        ? '节点会移入回收站，可随时恢复；对应文件仍保留在个人附件库中，不会被删除。'
        : '节点会移入回收站，可随时恢复；文档内容仍保留在项目中。',
      '移入回收站？',
      {
        confirmButtonText: '移入回收站',
        cancelButtonText: '取消',
        type: 'warning',
        customClass: 'rte-confirm-danger',
      },
    )
    await knowledgeApi.updateNodeMeta(props.projectId, node.id, { trashed: true })
    ElMessage.success(
      node.nodeType === 'attachment' ? '已移入回收站，文件仍保留在附件库' : '已移入回收站',
    )
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error('操作失败')
  }
}

async function toggleFavorite(node: KnowledgeNode) {
  await knowledgeApi.updateNodeMeta(props.projectId, node.id, { favorite: !node.favorite })
  await load()
}

async function copyNode(node: KnowledgeNode) {
  await knowledgeApi.copyNode(props.projectId, node.id, node.parentId)
  ElMessage.success('已复制')
  await load()
}

async function archiveNode(node: KnowledgeNode) {
  await knowledgeApi.updateNodeMeta(props.projectId, node.id, { archived: true })
  ElMessage.success(ARCHIVE_SUCCESS)
  await load()
}

const restoreParentOpen = ref(false)
const restoreNodeTarget = ref<KnowledgeNode | null>(null)
const restoreParentId = ref<string | null>(null)

function parentStillThere(node: KnowledgeNode) {
  if (!node.parentId) return true
  return nodes.value.some((item) => item.id === node.parentId)
}

/** 恢复落点说明：父节点失效时会要求重选父级。 */
async function finishRestore(node: KnowledgeNode, parentId: string | null) {
  const parentOk = parentStillThere(node) && (!node.spaceId || !props.spaceId || node.spaceId === props.spaceId)
  await knowledgeApi.updateNodeMeta(props.projectId, node.id, { trashed: false })
  if (!parentOk) {
    await knowledgeApi.moveKnowledgeNode(props.projectId, node.id, { parentId })
    ElMessage.success(parentId ? '原父节点不可用，已恢复到所选位置' : '原父节点不可用，已恢复到知识库根目录')
  } else {
    ElMessage.success('已恢复到原位置')
  }
  await load()
}


async function replaceAttachmentKeepId(node: KnowledgeNode) {
  if (node.nodeType !== 'attachment') {
    ElMessage.warning('请选择附件节点')
    return
  }
  const input = document.createElement('input')
  input.type = 'file'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    try {
      const { uploadMediaFile } = await import('../../api/mediaUpload')
      const stored = await uploadMediaFile(file, { projectId: props.projectId })
      await knowledgeApi.replaceKnowledgeAttachment(props.projectId, node.id, {
        path: stored.insertedPath,
        filename: file.name,
        size: file.size,
        mimeType: file.type || '',
      })
      ElMessage.success('已替换附件文件（节点 ID 不变）')
      await load()
    } catch (err) {
      ElMessage.error(`替换失败：${(err as Error)?.message ?? '未知错误'}`)
    }
  }
  input.click()
}

async function previewTrashNode(node: KnowledgeNode) {
  if (node.documentId) {
    emit('open-doc', node)
    ElMessage.info('回收站预览：未恢复，只读打开')
    return
  }
  ElMessage.info('该节点没有可预览的正文')
}

async function restoreNode(node: KnowledgeNode) {
  const parentAlive = parentStillThere(node)
  const parentTrashed = !!(node.parentId && trashNodes.value.some((t) => t.id === node.parentId))
  if (!parentAlive || parentTrashed) {
    restoreNodeTarget.value = node
    restoreParentId.value = null
    restoreParentOpen.value = true
    ElMessage.info(parentTrashed ? '原父节点也在回收站，请选择新的恢复位置' : '原父节点已不存在，请选择恢复位置')
    return
  }
  await finishRestore(node, node.parentId)
}

async function applyRestoreParent() {
  const node = restoreNodeTarget.value
  restoreParentOpen.value = false
  if (!node) return
  try {
    await finishRestore(node, restoreParentId.value)
  } catch {
    ElMessage.error('恢复失败')
  }
}

/** 取消归档：节点回到默认目录。 */
async function restoreArchived(node: KnowledgeNode) {
  await knowledgeApi.updateNodeMeta(props.projectId, node.id, { archived: false })
  ElMessage.success(UNARCHIVE_SUCCESS)
  await load()
}

async function purgeNode(node: KnowledgeNode) {
  await ElMessageBox.confirm(
    node.nodeType === 'attachment'
      ? '彻底删除后不可恢复；对应文件仍保留在个人附件库中，不会被删除。'
      : '彻底删除后不可恢复。',
    '确认彻底删除？',
    {
      confirmButtonText: '彻底删除',
      cancelButtonText: '取消',
      type: 'warning',
      customClass: 'rte-confirm-danger',
    },
  )
  await knowledgeApi.purgeNode(props.projectId, node.id)
  ElMessage.success('已彻底删除')
  await load()
}

async function batch(op: string, value = '') {
  if (!selectedIds.value.length) return
  const ids = [...selectedIds.value]
  try {
    await knowledgeApi.batchKnowledgeNodes(props.projectId, {
      ids,
      op,
      value,
    })
    ElMessage.success(`已处理 ${ids.length} 个节点`)
    selectedIds.value = []
    await load()
  } catch {
    ElMessage.error(`批量操作失败，${ids.length} 个节点都还保持原样，可以再试一次`)
  }
}

async function onDrop(dragging: DropTarget, drop: DropTarget, dropType: 'before' | 'after' | 'inner') {
  if (dropDenyReason.value) {
    ElMessage.warning(dropDenyReason.value)
    return
  }
  const fromSpace = dragging.data.node.spaceId || ''
  const toSpace = drop.data.node.spaceId || ''
  if (fromSpace && toSpace && fromSpace !== toSpace) {
    try {
      await ElMessageBox.confirm(
        `把「${dragging.data.node.title}」搬到另一个知识库？`,
        '搬到其他知识库',
        { confirmButtonText: '搬走', cancelButtonText: '取消', type: 'warning' },
      )
      await knowledgeApi.moveNodeToSpace(props.projectId, dragging.data.node.id, {
        spaceId: toSpace,
        parentId: dropType === 'inner' ? drop.data.node.id : drop.data.node.parentId,
      })
      ElMessage.success('已搬到其他知识库')
    } catch (err) {
      if (err !== 'cancel' && err !== 'close') ElMessage.error('搬走失败')
    }
    await load()
    return
  }
  // 回调触发时 el-tree 已把节点插到新位置，落点所在那一层的 childNodes 就是新顺序。
  const inner = dropType === 'inner'
  const siblings = (inner ? drop : drop.parent)?.childNodes ?? []
  try {
    await knowledgeApi.moveKnowledgeNode(props.projectId, dragging.data.id, {
      parentId: inner ? drop.data.id : drop.data.node.parentId,
    })
    await knowledgeApi.reorderKnowledgeNodes(
      props.projectId,
      siblings.map((sibling) => sibling.data.id),
    )
  } catch {
    ElMessage.error('移动失败')
  }
  await load()
}

// ---------------------------------------------------------------- 快速创建面板（021/023）

/** 统一快速创建面板：空白 / 模板 / 导入 / 表格 / 导图 / 文件夹 / 画布。 */
const quickOpen = ref(false)
const quickTitle = ref('')
const quickParentId = ref<string | null>(null)
const quickTitleInput = ref<{ focus: () => void } | null>(null)

/** 模板预览（025）。 */
const previewTemplate = ref<KnowledgeTemplate | null>(null)

/** 批量属性（033）。 */
const batchPropsOpen = ref(false)
const batchProps = ref({ status: '', priority: '', tags: '', members: '' })

/** 节点可见范围（069/070）。 */
const accessTarget = ref<KnowledgeNode | null>(null)
const accessVisibility = ref<'space' | 'private'>('space')
const accessUsers = ref('')

/** 文件导入：在线文档 / 文件附件双模式（090/091 增强）。 */
const importOpen = ref(false)
const offKbImportBg = subscribeKbImportBackground((ev) => {
  if (ev.projectId !== props.projectId) return
  if (ev.type === 'imported') {
    void load()
  }
})
onBeforeUnmount(() => {
  offKbImportBg()
})

const importFiles = ref<File[]>([])
/** 点导入时锁定的父节点。快速创建面板随后关掉，不能再靠 quickOpen 取父级。 */
const importParentId = ref<string | null>(null)

/** 保存的筛选视图（058）与结果内再筛（059）。 */
type SavedView = { name: string; type: string; author: string; scope: string; sort: string; shared?: boolean }
const savedViews = ref<SavedView[]>([])
const viewShared = ref(false)
const viewName = ref('')
const resultFilter = ref('')

const filteredHits = computed(() => {
  const q = resultFilter.value.trim().toLowerCase()
  if (!q) return searchHits.value
  return searchHits.value.filter((hit) =>
    `${hit.title} ${hit.snippet ?? ''} ${hit.author ?? ''}`.toLowerCase().includes(q),
  )
})

// 条 005：标签聚合。
const tagPanelOpen = ref(false)
const tagLoading = ref(false)
const projectTags = ref<knowledgeApi.KnowledgeTagAggregate[]>([])
const tagDocsOpen = ref(false)
const tagDocsLoading = ref(false)
const activeTag = ref('')
const tagDocNodes = ref<KnowledgeNode[]>([])
const tagDocLooseIds = ref<string[]>([])

async function openTagPanel() {
  tagPanelOpen.value = true
  if (projectTags.value.length) return
  tagLoading.value = true
  try {
    projectTags.value = await knowledgeApi.listProjectTags(props.projectId)
  } catch {
    projectTags.value = []
  } finally {
    tagLoading.value = false
  }
}

/** 点一个标签：列出它的全部文档。 */
async function openTag(tag: string) {
  activeTag.value = tag
  tagDocsOpen.value = true
  tagDocsLoading.value = true
  try {
    const result = await knowledgeApi.listTagDocuments(props.projectId, tag)
    tagDocNodes.value = result.nodes ?? []
    tagDocLooseIds.value = result.docIds ?? []
  } catch {
    tagDocNodes.value = []
    tagDocLooseIds.value = []
  } finally {
    tagDocsLoading.value = false
  }
}

/** 从标签列表打开一篇文档。 */
function openTagDoc(node: KnowledgeNode) {
  tagDocsOpen.value = false
  if (!node.documentId) {
    ElMessage.info('这个节点没有可打开的文档')
    return
  }
  emit('open-doc', node)
}

// 条 011：节点的权限状态（哪些是被收紧的、收紧来自哪里）。
//
// 只保留「收紧」的节点（own / inherit）—— 空间内全员可见的不用标图标。
const accessMap = computed(() => {
  const list = nodes.value.map((n) => ({
    id: n.id,
    title: n.title,
    parentId: n.parentId,
    visibility: n.visibility,
    allowedUsers: n.allowedUsers,
  }))
  return computeAccessMap(list)
})

/** 取某节点的权限状态（没有则 undefined）。 */
function accessOf(nodeId: string): AccessInfo | undefined {
  return accessMap.value.get(nodeId)
}

// 条 055：把后端分面整理成可展示的分组。
//
// 只展示有值的维度；每个维度最多展示前 6 个值（更多交给筛选器）。
const FACET_LABELS: Record<string, string> = {
  type: '类型',
  space: '知识库',
  author: '作者',
  tag: '标签',
}
const FACET_MAX_SHOWN = 6
const facetGroups = computed(() => {
  const facets = searchFacets.value
  if (!facets || !facets.facets.length) return []
  const out: { field: string; label: string; values: { value: string; text: string; count: number }[] }[] = []
  for (const facet of facets.facets) {
    if (!facet.values.length) continue
    out.push({
      field: facet.field,
      label: FACET_LABELS[facet.field] ?? facet.field,
      values: facet.values.slice(0, FACET_MAX_SHOWN).map((v) => ({
        value: v.value,
        text: v.label || v.value,
        count: v.count,
      })),
    })
  }
  return out
})

// 条 009：高亮用的关键词。
//
// 优先用后端给的 terms（它知道这条结果到底命中了哪个词），
// 没有就退回查询串按空白拆词 —— 拆出来的词要能对上，
// 标不出来的高亮反而误导用户。
const hitTerms = computed(() => {
  const fromHit = searchHits.value.flatMap((hit) => hit.terms ?? [])
  if (fromHit.length) return [...new Set(fromHit.map((t) => t.trim()).filter(Boolean))]
  return searchQuery.value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
})

const searchHitsVirtualWin = computed(() => {
  const total = filteredHits.value.length
  // 条 2：结果多时按滚动窗口化 DOM；少量结果仍整表渲染。
  if (total <= 40) {
    return pageWindow(total, 40, 1)
  }
  if (searchHitsViewportH.value > 0) {
    return computeVirtualWindow(
      total,
      searchHitsScrollTop.value,
      searchHitsViewportH.value,
      KB_SEARCH_HIT_ROW_HEIGHT,
    )
  }
  return pageWindow(total, 40, searchHitsPages.value)
})
const visibleSearchHits = computed(() => sliceVirtualWindow(filteredHits.value, searchHitsVirtualWin.value))
function onSearchHitsScroll(ev: Event) {
  const el = ev.target as HTMLElement | null
  if (!el) return
  searchHitsScrollTop.value = el.scrollTop
  searchHitsViewportH.value = el.clientHeight || 280
}
const searchHitsBottomSpacer = computed(() => {
  const win = searchHitsVirtualWin.value
  const shown = visibleSearchHits.value.length
  return Math.max(0, win.totalHeight - win.offsetY - shown * KB_SEARCH_HIT_ROW_HEIGHT)
})

function loadMoreSearchHits() {
  searchHitsPages.value += 1
  searchHitsWindow.value = 40 * searchHitsPages.value
}

/** 标题的拼音与首字母：中文按拼音检索（055）。拼音库按需加载，未就绪时留空。 */
function pinyinOf(title: string) {
  if (!title) return ''
  const pinyin = pinyinImpl()
  if (!pinyin) return ''
  const full = pinyin(title, { toneType: 'none', type: 'array' }).join('')
  const first = pinyin(title, { pattern: 'first', toneType: 'none', type: 'array' }).join('')
  return `${full} ${first}`.toLowerCase()
}

/** 本次新建/导入的父节点：快速创建面板打开时用已解析的父级，否则用当前选中节点。 */
/** 落点父节点名称：导入面板上提示用户内容会建在哪里。 */
function createParentTitle() {
  const id = createParentId()
  if (!id) return ''
  return nodes.value.find((n) => n.id === id)?.title ?? ''
}

function createParentId() {
  // 导入窗已经打开时，父级锁在点「导入」那一刻，避免关掉快速创建面板后掉回根目录。
  if (importOpen.value) return importParentId.value
  return quickOpen.value ? quickParentId.value : placementParentId()
}

const lastQuickKey = ref<QuickCreateKey | ''>('')

function quickPrefKey() {
  return `mm-kb-last-quick-${props.projectId}`
}

function loadLastQuick() {
  try {
    const raw = localStorage.getItem(quickPrefKey()) || ''
    lastQuickKey.value = (QUICK_CREATE_KEYS as readonly string[]).includes(raw) ? (raw as QuickCreateKey) : ''
  } catch {
    lastQuickKey.value = ''
  }
}

function rememberQuick(key: QuickCreateKey) {
  lastQuickKey.value = key
  try {
    localStorage.setItem(quickPrefKey(), key)
  } catch {
    /* 隐私模式只记在当前面板 */
  }
}

/** 九张卡片共用一条入口，方便数字键和「上次用过」描边。 */
function runQuickAction(key: QuickCreateKey) {
  rememberQuick(key)
  const parent = quickParentId.value
  switch (key) {
    case 'doc':
      void quickBlankDoc()
      break
    case 'file':
      pickFiles()
      quickOpen.value = false
      break
    case 'image':
      pickFiles([], 'image/*')
      quickOpen.value = false
      break
    case 'sheet':
      quickOpen.value = false
      void addStructuredNode(parent, 'sheet')
      break
    case 'mindmap':
      quickOpen.value = false
      void addStructuredNode(parent, 'mindmap')
      break
    case 'folder':
      quickOpen.value = false
      void addStructuredNode(parent, 'folder')
      break
    case 'canvas':
      quickOpen.value = false
      openCanvasTemplatePicker()
      break
    case 'feishu':
      quickOpen.value = false
      pickFeishu('feishuDoc', '', parent)
      break
    case 'advanced':
      quickOpen.value = false
      toggleCreate()
      break
  }
}

function openQuickCreate(parentId?: string | null) {
  if (!assertTreeEditable()) return

  quickParentId.value = resolveCreateParent(parentId, selectedTreeId.value, nodes.value.map((n) => n.id))
  quickTitle.value = ''
  loadLastQuick()
  quickOpen.value = true
  void nextTick(() => quickTitleInput.value?.focus())
}

/** 快速创建：空白文档。 */
async function quickBlankDoc() {
  const title = quickTitle.value.trim() || '无标题文档'
  try {
    if (props.spaceId) {
      const spaces = await knowledgeApi.listKnowledgeSpaces(props.projectId)
      const current = spaces.find((space) => space.id === props.spaceId)
      if (current?.defaultTemplateId) {
        const node = await knowledgeApiV5.createDocFromTemplate(props.projectId, current.defaultTemplateId, {
          parentId: quickParentId.value,
          title,
        })
        quickOpen.value = false
        ElMessage.success('已按知识库默认模板创建')
        await load()
        broadcastTreeChanged(node.id)
        emit('open-doc', node)
        return
      }
    }
    await loadPinyin()
    const node = await knowledgeApi.createKnowledgeNode(props.projectId, {
      spaceId: props.spaceId,
      parentId: quickParentId.value,
      nodeType: 'doc',
      title,
      icon: '📄',
      createDoc: true,
      pinyin: pinyinOf(title),
    })
    quickOpen.value = false
    ElMessage.success('已创建')
    await load()
    broadcastTreeChanged(node.id)
    emit('open-doc', node)
  } catch {
    ElMessage.error('创建失败')
  }
}

/** 快速创建：用模板建文档（017：模板自带属性定义）。 */
async function quickFromTemplate(tpl: KnowledgeTemplate) {
  const title = quickTitle.value.trim() || tpl.label
  try {
    const node = await knowledgeApiV5.createDocFromTemplate(props.projectId, tpl.id, {
      parentId: quickParentId.value,
      title,
    })
    quickOpen.value = false
    ElMessage.success('已按模板创建')
    await load()
    emit('open-doc', node)
  } catch {
    ElMessage.error('按模板创建失败')
  }
}

/** 模板拖拽：把模板拖到目录树里直接生成节点（024）。 */
function onTemplateDragStart(tpl: KnowledgeTemplate, e: DragEvent) {
  e.dataTransfer?.setData('application/x-kb-template', tpl.id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy'
}

async function onTemplateDrop(e: DragEvent) {
  const templateId = e.dataTransfer?.getData('application/x-kb-template')
  if (!templateId) return
  const target = (e.target as HTMLElement)?.closest('[data-node-id]') as HTMLElement | null
  const parentId = target?.dataset.nodeId ?? quickParentId.value
  try {
    const node = await knowledgeApiV5.createDocFromTemplate(props.projectId, templateId, {
      parentId: parentId || null,
    })
    ElMessage.success('已按模板创建节点')
    await load()
    emit('open-doc', node)
  } catch {
    ElMessage.error('按模板创建失败')
  }
}

/** 批量属性（033）。 */
function openBatchProps() {
  batchProps.value = { status: '', priority: '', tags: '', members: '' }
  batchPropsOpen.value = true
}

async function applyBatchProps() {
  const docIds = nodes.value
    .filter((node) => selectedIds.value.includes(node.id) && node.documentId)
    .map((node) => node.documentId as string)
  if (!docIds.length) {
    ElMessage.warning('选中的节点里没有文档')
    return
  }
  const input: Record<string, unknown> = {}
  if (batchProps.value.status) input.status = batchProps.value.status
  if (batchProps.value.priority) input.priority = batchProps.value.priority
  if (batchProps.value.tags) input.tags = batchProps.value.tags
  if (batchProps.value.members) input.members = batchProps.value.members
  try {
    const res = await knowledgeApiV5.batchUpdateDocProps(props.projectId, docIds, input)
    ElMessage.success(`已更新 ${res.updated} 篇文档的属性`)
    batchPropsOpen.value = false
    selectedIds.value = []
  } catch {
    ElMessage.error('批量改属性失败')
  }
}

/** 节点可见范围（069/070）。 */
function openAccess(node: KnowledgeNode) {
  accessTarget.value = node
  accessVisibility.value = node.visibility === 'private' ? 'private' : 'space'
  accessUsers.value = node.allowedUsers ?? ''
}

async function saveAccess() {
  if (!accessTarget.value) return
  try {
    await knowledgeApiV5.setNodeAccess(props.projectId, accessTarget.value.id, {
      visibility: accessVisibility.value,
      allowedUsers: accessUsers.value,
    })
    ElMessage.success('可见范围已更新')
    accessTarget.value = null
    await load()
  } catch {
    ElMessage.error('更新可见范围失败')
  }
}

/** 打开文件导入面板（可选带上已选文件与来源）。 */
const importSource = ref<'local' | 'feishuDoc' | 'feishuSpace'>('local')
const importFeishuLinks = ref('')
const importFeishuSpaceLink = ref('')
/** 文件选择器的 accept 过滤：导入图片时只让用户挑图片。 */
const importAccept = ref('')

function pickFiles(files?: File[], accept = '', parentId?: string | null) {
  const parent = parentId !== undefined
    ? parentId
    : (quickOpen.value ? quickParentId.value : placementParentId())
  quickParentId.value = parent
  importParentId.value = parent
  importFiles.value = files ?? []
  importSource.value = 'local'
  importFeishuLinks.value = ''
  importFeishuSpaceLink.value = ''
  importAccept.value = accept
  importOpen.value = true
}

/** 从文件夹空态打开导入，父级就是这个文件夹。 */
function openImport(parentId?: string | null, accept = '') {
  const parent = parentId === undefined
    ? placementParentId()
    : resolveCreateParent(parentId, selectedTreeId.value, nodes.value.map((n) => n.id))
  pickFiles([], accept, parent)
}

/** 从飞书导入：在线文档（粘贴链接）或知识空间（整棵树）。 */
function pickFeishu(source: 'feishuDoc' | 'feishuSpace', preset = '', parentId?: string | null) {
  if (parentId !== undefined) quickParentId.value = parentId
  else if (!quickOpen.value) quickParentId.value = placementParentId()
  importParentId.value = quickParentId.value
  importFiles.value = []
  importSource.value = source
  importFeishuLinks.value = source === 'feishuDoc' ? preset : ''
  importFeishuSpaceLink.value = source === 'feishuSpace' ? preset : ''
  importAccept.value = ''
  importOpen.value = true
}

// ------------------------------------------------- 快速创建：画布模板选择
// 快速创建面板里的「画布」卡片：按分类挑一个画布模板直接建到目录树。
const canvasPickerOpen = ref(false)

/** 画布模板落点：快速创建面板打开时已解析好的父节点。 */
const canvasPickerParentId = ref<string | null>(null)

function openCanvasTemplatePicker() {
  canvasPickerParentId.value = quickParentId.value
  canvasPickerOpen.value = true
}

async function createCanvasFromTemplate(templateId: TemplateId) {
  canvasPickerOpen.value = false
  await addCanvasFromTemplate(templateId, canvasPickerParentId.value)
}

/** 导入完成：刷新目录树并打开刚建的节点。本地上传与飞书导入共用这条回写。 */
async function onImported(nodes: KnowledgeNode[]) {
  await load()
  const firstId = nodes[0]?.id
  if (!firstId) return
  const first = nodeById(firstId) ?? nodes[0]
  if (first.nodeType === 'folder') {
    emit('open-folder', first, childrenOf(first.id))
    return
  }
  if (first.nodeType === 'attachment' || first.nodeType === 'sheet' || first.nodeType === 'mindmap') {
    emit('open-node', first)
    return
  }
  if (first.documentId || first.nodeType === 'doc' || first.nodeType === 'canvas' || first.nodeType === 'note') {
    emit('open-doc', first)
    return
  }
  emit('open-node', first)
}

/** 保存常用筛选视图（058）。 */
async function saveCurrentView() {
  const name = viewName.value.trim()
  if (!name) {
    ElMessage.warning('请给筛选视图起个名字')
    return
  }
  const shared = !!viewShared.value
  savedViews.value.push({
    name,
    type: searchType.value,
    author: searchAuthor.value,
    scope: searchScope.value,
    sort: searchSort.value,
    shared,
  })
  if (shared) {
    try {
      const { saveCatalogView } = await import('../../api/knowledgeExpand')
      await saveCatalogView(props.projectId, name.slice(0, 32), name, true)
      ElMessage.success('已保存并共享视图')
    } catch {
      ElMessage.warning('本机视图已保存；共享到服务器失败')
    }
  }
  viewName.value = ''
  viewShared.value = false
  persistViews()
}

function applyView(view: SavedView) {
  searchType.value = view.type as typeof searchType.value
  searchAuthor.value = view.author
  searchScope.value = view.scope as typeof searchScope.value
  searchSort.value = view.sort as typeof searchSort.value
  void runSearch()
}

function removeView(view: SavedView) {
  savedViews.value = savedViews.value.filter((item) => item.name !== view.name)
  persistViews()
}

function persistViews() {
  try {
    localStorage.setItem(`mm-kb-views-${props.projectId}`, JSON.stringify(savedViews.value))
  } catch {
    /* 隐私模式下忽略 */
  }
}

function loadViews() {
  try {
    const raw = localStorage.getItem(`mm-kb-views-${props.projectId}`)
    if (raw) savedViews.value = JSON.parse(raw) as SavedView[]
  } catch {
    savedViews.value = []
  }
}

/** 右键菜单：与飞书一致的动作集合。 */
async function onContext(cmd: string, node: KnowledgeNode) {
  if (cmd === 'child') return openQuickCreate(node.id)
  if (cmd === 'sibling') return openQuickCreate(node.parentId)
  if (cmd === 'path') return copyNodePath(node)
  if (cmd === 'link') return copyNodeDeepLink(node)
  if (cmd === 'node-id') return copyNodeId(node)
  if (cmd === 'tab') return openNodeInNewTab(node)
  if (cmd === 'split' && node.documentId) return emit('split-doc', node.documentId)
  if (cmd === 'clone') return cloneKnowledgeNode(node)
  if (cmd === 'hoist') return hoistNode(node)
  if (cmd === 'siblings') return collapseSiblings(node)
  if (cmd === 'pin') return togglePin(node)
  if (cmd === 'forget-recent') return forgetRecent(node)
  if (cmd === 'rename') return renameNode(node)
  if (cmd === 'favorite') return toggleFavorite(node)
  if (cmd === 'copy') return copyNode(node)
  if (cmd === 'archive') return archiveNode(node)
  if (cmd === 'trash') return trashNode(node)
  if (cmd === 'trash-preview') return previewTrashNode(node)
  if (cmd === 'replace-attachment') return replaceAttachmentKeepId(node)
  if (cmd === 'delete') return askDelete(node)
  if (cmd === 'access') return openAccess(node)
  if (cmd === 'mindmap') return convertToMindmap(node)
  if (cmd === 'move') return openMoveDialog(node)
}

/** 打开单节点移动对话框：先选目标知识库，再选目标文件夹；不选则移到该库根目录。 */
async function openMoveDialog(node: KnowledgeNode) {
  moveTargetNode.value = node
  moveTargetParent.value = node.parentId
  moveTargetSpaceId.value = node.spaceId || props.spaceId || ''
  await loadMoveTargets()
  moveDialogOpen.value = true
}

/** 读取目标知识库的节点与项目下的知识库清单。 */
async function loadMoveTargets() {
  const spaceId = moveTargetSpaceId.value
  moveTreeLoading.value = true
  try {
    moveTargetNodes.value = await knowledgeApi.getKnowledgeTree(props.projectId, spaceId || undefined)
    const spaces = await knowledgeApi.listKnowledgeSpaces(props.projectId)
    moveSpaceOptions.value = spaces.map((space) => ({ id: space.id, name: space.name }))
  } catch {
    ElMessage.error('读取目标知识库失败')
  } finally {
    moveTreeLoading.value = false
  }
}

/** 换目标知识库：原来的父节点多半不在新库里，落点重置为该库根目录。 */
function onMoveSpaceChange() {
  moveTargetParent.value = null
  void loadMoveTargets()
}

/** 执行单节点移动：同库内改父节点，跨库则搬到目标知识库。 */
async function applyMove() {
  const node = moveTargetNode.value
  if (!node) return
  const targetSpace = moveTargetSpaceId.value
  const currentSpace = node.spaceId || props.spaceId || ''
  moveDialogOpen.value = false
  try {
    if (targetSpace && targetSpace !== currentSpace) {
      await knowledgeApi.moveNodeToSpace(props.projectId, node.id, {
        spaceId: targetSpace,
        parentId: moveTargetParent.value ?? null,
      })
      ElMessage.success('已移动到目标知识库')
    } else {
      await knowledgeApi.moveKnowledgeNode(props.projectId, node.id, {
        parentId: moveTargetParent.value,
      })
      ElMessage.success('已移动')
    }
    await load()
    emit('tree-updated')
  } catch (err) {
    ElMessage.error((err as Error).message || '移动失败')
  }
}

/** 右键 / 「⋯」共用的节点菜单。 */
const nodeMenu = ref<{ node: KnowledgeNode; x: number; y: number } | null>(null)

function openNodeMenu(event: MouseEvent, node: KnowledgeNode) {
  const target = event.currentTarget as HTMLElement | null
  const rect = target?.getBoundingClientRect()
  const x = event.type === 'contextmenu' ? event.clientX : (rect?.left ?? 0)
  const y = event.type === 'contextmenu' ? event.clientY : (rect?.bottom ?? 0)
  nodeMenu.value = {
    node,
    x: Math.min(x, window.innerWidth - 190),
    y: Math.min(y, window.innerHeight - 340),
  }
}

function onNodeMenuCommand(cmd: string, node: KnowledgeNode) {
  nodeMenu.value = null
  void onContext(cmd, node)
}

/** 合并后的新建菜单：新建项 + 文档模板（分类→模板）+ 画布（分类→画布）+ 导入。 */
const menuNodes = computed<MenuNode[]>(() => [
  { key: 'folder', label: '文件夹', icon: '📁', action: () => addStructuredNode(createParentId(), 'folder') },
  {
    key: 'sheets',
    label: '多维表格',
    icon: '📊',
    children: [
      {
        key: 'sheet-blank',
        label: '空白多维表格',
        icon: '⬜',
        action: () => addStructuredNode(createParentId(), 'sheet'),
      },
      ...SHEET_PRESETS.map((preset) => ({
        key: `sheet-preset-${preset.key}`,
        label: preset.name,
        icon: preset.icon,
        desc: preset.description,
        action: () => addSheetFromPreset(preset),
      })),
    ],
  },
  { key: 'mindmap', label: '思维导图', icon: '🧠', action: () => addStructuredNode(createParentId(), 'mindmap') },
  {
    key: 'docs',
    label: '文档',
    icon: '📄',
    children: [
      {
        key: 'doc-group-kb',
        label: '知识库模板',
        children: templates.value.map((tpl) => ({
          key: `doc-${tpl.id}`,
          label: tpl.label,
          icon: tpl.icon,
          desc: tpl.category,
          action: () => addDoc(createParentId(), tpl),
        })),
      },
      ...RTE_DOC_TEMPLATE_GROUPS.map((group) => ({
        key: `doc-group-${group.id}`,
        label: group.label,
        children: RTE_DOC_TEMPLATES.filter((tpl) => tpl.group === group.id).map((tpl) => ({
          key: `doc-rte-${tpl.id}`,
          label: tpl.label,
          desc: tpl.description,
          action: () => addDocFromEditorTemplate(tpl.label, tpl.id),
        })),
      })),
    ],
  },
  {
    key: 'canvases',
    label: '画布',
    icon: defaultNodeIcon('canvas'),
    children: canvasGroups.value.map((group) => ({
      key: `canvas-group-${group.id}`,
      label: group.label,
      children: group.items.map((item) => ({
        key: `canvas-${item.id}`,
        label: item.name,
        badge: item.badge,
        action: () => addCanvasFromTemplate(item.id),
      })),
    })),
  },
  {
    key: 'import',
    label: '导入文件（Word / Excel / PDF / Markdown…）',
    icon: '⬆️',
    action: () => pickFiles(),
  },
  {
    key: 'import-image',
    label: '导入图片（PNG / JPG / SVG…）',
    icon: '🖼️',
    action: () => pickFiles([], 'image/*'),
  },
  { key: 'feishu', label: '从飞书导入（文档 / 知识空间）', icon: '🛫', action: () => pickFeishu('feishuDoc') },
])

function onMenuSelect(node: MenuNode) {
  createOpen.value = false
  node.action?.()
}

/** 展开式菜单：自己管开合，避免 el-popover 的 clickoutside 把浮层一起关掉。 */
function toggleCreate() {
  if (createOpen.value) {
    createOpen.value = false
    return
  }
  createOpen.value = true
  updateAnchor()
}

function updateAnchor() {
  if (!createOpen.value) return
  const inst = createBtn.value as unknown as { $el?: HTMLElement } | HTMLElement | null
  const el = inst && '$el' in inst ? inst.$el : (inst as HTMLElement | null)
  if (!el) return
  const r = el.getBoundingClientRect()
  createAnchor.value = { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
}

function onDocMouseDown(e: MouseEvent) {
  const t = e.target as HTMLElement | null
  if (nodeMenu.value) {
    if (t?.closest('.node-menu')) return
    nodeMenu.value = null
    return
  }
  if (!createOpen.value) return
  if (t?.closest('.mm-menu-root, .mm-flyout, .kn-create__btn')) return
  createOpen.value = false
}

function onDocKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') nodeMenu.value = null
  if (e.key === 'Escape') createOpen.value = false
  if (!quickOpen.value) return
  const index = quickCreateIndexFromDigit(e.key)
  if (index == null) return
  const target = e.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
  e.preventDefault()
  runQuickAction(QUICK_CREATE_KEYS[index])
}

function treeScrollElement(): HTMLElement | null {
  const inst = treeRef.value as { $el?: HTMLElement } | null
  return inst?.$el ?? null
}

function treeScrollKey() {
  return `mm-kb-tree-scroll-${props.projectId}-${props.spaceId || 'all'}`
}

function rememberTreeScroll() {
  const el = treeScrollElement()
  if (!el) return
  try {
    sessionStorage.setItem(treeScrollKey(), String(el.scrollTop))
  } catch {
    /* 隐私模式不记滚动 */
  }
}

function restoreTreeScroll() {
  const el = treeScrollElement()
  if (!el) return
  if (!el.dataset.kbScroll) {
    el.dataset.kbScroll = '1'
    el.addEventListener('scroll', rememberTreeScroll, { passive: true })
  }
  try {
    const raw = sessionStorage.getItem(treeScrollKey())
    const top = Number(raw)
    if (raw && Number.isFinite(top)) el.scrollTop = top
  } catch {
    /* 读不到就停在顶部 */
  }
}

async function copyNodePath(node: KnowledgeNode) {
  const label = nodePathLabel(nodes.value, node.id)
  try {
    await navigator.clipboard.writeText(label)
    ElMessage.success(label ? `已复制 ${label}` : '没有可复制的路径')
  } catch {
    ElMessage.error('复制路径失败')
  }
}

/**
 * 条 002：复制节点深链。
 *
 * 有文档给 `/knowledge/docs/:docId`（与 @ mention 同一路由），
 * 没文档（目录/附件）退回 `/knowledge?node=:nodeId`。
 */
async function copyNodeDeepLink(node: KnowledgeNode) {
  const link = buildNodeDeepLink(window.location.origin, props.projectId, {
    id: node.id,
    documentId: node.documentId,
    nodeType: node.nodeType,
  })
  if (await copyText(link)) {
    ElMessage.success('已复制链接')
  } else {
    ElMessage.error('复制链接失败')
  }
}

/** 条 002：复制节点 ID（外部集成用）。 */
async function copyNodeId(node: KnowledgeNode) {
  if (await copyText(node.id)) {
    ElMessage.success(`已复制节点 ID：${node.id}`)
  } else {
    ElMessage.error('复制节点 ID 失败')
  }
}


/** 固定到顶部 / 最近访问独立区（清单 #7）。 */
const pinZoneNodes = computed(() => {
  const byId = new Map(nodes.value.map((n) => [n.id, n]))
  return pinnedIds.value.map((id) => byId.get(id)).filter((n): n is KnowledgeNode => !!n && !n.trashedAt)
})
const recentZoneNodes = computed(() => {
  const byId = new Map(nodes.value.map((n) => [n.id, n]))
  return Object.entries(recentOpened.value)
    .sort((a, b) => (b[1] as number) - (a[1] as number))
    .slice(0, 8)
    .map(([id]) => byId.get(id))
    .filter((n): n is KnowledgeNode => !!n && !n.trashedAt)
})
const favoriteZoneNodes = computed(() => nodes.value.filter((n) => n.favorite && !n.trashedAt).slice(0, 12))

function searchAgainArchived() {
  searchIncludeArchived.value = true
  onIncludeArchivedChange()
}

function searchAgainGlobal() {
  searchScope.value = 'global'
  void runSearch()
}

/** Cmd/Ctrl+K 聚焦搜索框：飞书的全局搜索入口。 */
function onKeydown(event: KeyboardEvent) {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    document.querySelector<HTMLInputElement>('.kn-tree__search input')?.focus()
  }
}

let treePrefsChannel: BroadcastChannel | null = null

onMounted(() => {
  // 多标签目录重命名通知（条 91）。
  // 条 12：这类「别的标签页改了目录」的信号走**增量**刷新，
  // 不必整树重拉 —— 树大时整树重拉的代价随规模线性增长。
  let renameBc: BroadcastChannel | null = null
  try {
    renameBc = new BroadcastChannel('kb-tree-rename')
    renameBc.onmessage = (ev) => {
      const data = ev.data as { projectId?: string; nodeId?: string }
      if (data?.projectId === props.projectId) void refreshTreeIncremental()
    }
  } catch { /* ignore */ }
  onBeforeUnmount(() => { try { renameBc?.close() } catch { /* */ } })

  // 条 12：切回本标签页时增量同步一次。
  //
  // 用 visibilitychange 而不是 focus：**切换浏览器标签页不会触发 focus**，
  // 只触发 visibilitychange（hidden → visible）。只监听 focus 的话，
  // 跨标签页的场景根本不会同步。
  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible') return
    void refreshTreeIncremental()
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibilityChange))

  // 后台预热拼音库（拼音检索要用），不阻塞首屏渲染。
  void loadPinyin()
  loadViews()
  // 读本地「最近打开」记录（只含 id + 时间戳，非鉴权数据）。
  loadRecentOpened()
  loadPins()
  loadIncludeArchived()
  window.addEventListener('keydown', onKeydown)
  document.addEventListener('mousedown', onDocMouseDown)
  document.addEventListener('keydown', onDocKeydown)
  window.addEventListener('resize', updateAnchor)
  window.addEventListener('scroll', updateAnchor, true)
  // 多标签：localStorage 与 BroadcastChannel 同步折叠（last-write-wins by updatedAt）。
  window.addEventListener('storage', onCollapsedStorage)
  try {
    treePrefsChannel = new BroadcastChannel('mm-kb-tree-prefs')
    treePrefsChannel.addEventListener('message', onCollapsedBroadcast)
  } catch {
    treePrefsChannel = null
  }
})
onBeforeUnmount(() => {
  if (titleSyncTimer) clearTimeout(titleSyncTimer)
  window.removeEventListener('keydown', onKeydown)
  document.removeEventListener('mousedown', onDocMouseDown)
  document.removeEventListener('keydown', onDocKeydown)
  window.removeEventListener('resize', updateAnchor)
  window.removeEventListener('scroll', updateAnchor, true)
  window.removeEventListener('storage', onCollapsedStorage)
  if (treePrefsChannel) {
    treePrefsChannel.removeEventListener('message', onCollapsedBroadcast)
    treePrefsChannel.close()
    treePrefsChannel = null
  }
  rememberTreeScroll()
})
</script>

<template>
  <aside class="kn-tree">
    <div class="kn-tree__head">
      <span class="kn-tree__title">知识库</span>
      <div class="kn-tree__actions">
        <el-button size="small" text @click="goHome">
          <el-icon class="kn-tree__action-icon"><Odometer /></el-icon>概览
        </el-button>
        <el-button size="small" text @click="emit('graph')">
          <el-icon class="kn-tree__action-icon"><Share /></el-icon>图谱
        </el-button>
        <el-dropdown trigger="click">
          <el-button size="small" text title="更多">⋯</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item @click="fillSummaries">一键补全摘要</el-dropdown-item>
              <el-dropdown-item @click="exportSpace">导出整个空间</el-dropdown-item>
              <el-dropdown-item @click="exportTreeToc">仅导出目录</el-dropdown-item>
              <el-dropdown-item @click="backfillPinyin">回填空拼音</el-dropdown-item>
              <el-dropdown-item @click="packAttachmentsZip">打包下载附件</el-dropdown-item>
              <el-dropdown-item @click="showAttachmentHistory">附件版本历史</el-dropdown-item>
              <el-dropdown-item @click="createShortcutForSelected">创建快捷方式</el-dropdown-item>
              <el-dropdown-item @click="replaceAttachmentForSelected">替换附件文件</el-dropdown-item>
              <el-dropdown-item @click="exportSelectedSubtree">导出选中分支</el-dropdown-item>
              <el-dropdown-item divided disabled>导出入口说明：目录 TOC / 子树走知识库 API；整库 ZIP 走空间导出；单篇格式在文档菜单</el-dropdown-item>
              <el-dropdown-item @click="openTemplateCenter">模板中心</el-dropdown-item>
              <el-dropdown-item divided @click="purgeTrash">清理超期回收站</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button ref="createBtn" class="kn-create__btn" size="small" text @click="openQuickCreate()">
          + 新建
        </el-button>
        <MenuCascade
          :nodes="menuNodes"
          :visible="createOpen"
          :anchor="createAnchor"
          @select="onMenuSelect"
        />
      </div>
    </div>

    <div
      v-if="dropDenyReason || dragHintText"
      class="kn-tree__drop-deny"
      :class="{ 'is-hint': !dropDenyReason }"
    >
      {{ dropDenyReason || dragHintText }}
    </div>
    <div v-if="flatNodeCount >= 400" class="kn-tree__virt-hint">
      当前 {{ flatNodeCount }} 个节点，已超过虚拟树阈值；请优先用搜索定位，可开启懒加载目录。
      <el-button size="small" text @click="lazyTreeMode = !lazyTreeMode; persistLazyTreePref(); void enableLazyTreeIfNeeded()">{{ lazyTreeMode ? '关闭懒加载' : '启用懒加载' }}</el-button>
    </div>
    <div class="kn-tree__views">
      <el-radio-group v-model="view" size="small">
        <el-radio-button value="all">目录</el-radio-button>
        <el-radio-button value="favorite">
          收藏<span v-if="counts.favorite" class="kn-tree__count">{{ counts.favorite }}</span>
        </el-radio-button>
        <el-radio-button value="archived">
          归档区<span v-if="counts.archived" class="kn-tree__count">{{ counts.archived }}</span>
        </el-radio-button>
        <el-radio-button value="trash">
          回收站<span v-if="counts.trash" class="kn-tree__count">{{ counts.trash }}</span>
        </el-radio-button>
      </el-radio-group>
      <div v-if="view !== 'trash' && view !== 'archived'" class="kn-tree__sort">
        <el-select
          v-model="sortMode"
          size="small"
          class="kn-tree__sort-select"
          aria-label="目录排序方式"
        >
          <el-option
            v-for="mode in TREE_SORT_MODES"
            :key="mode.value"
            :label="mode.label"
            :value="mode.value"
          />
        </el-select>
        <el-tooltip content="文件夹排前面（文档混排）" placement="top">
          <el-checkbox v-model="mixedOrder" size="small" class="kn-tree__semantic">文件夹优先</el-checkbox>
        </el-tooltip>
        <el-tooltip content="语义检索：用向量召回补充关键词结果" placement="top">
          <el-checkbox v-model="semanticSearchOn" size="small" class="kn-tree__semantic">语义</el-checkbox>
          <span v-if="semanticSearchOn" class="kn-tree__semantic-hint" title="未配置外部向量服务时会退回关键词检索">无向量服务时自动降级</span>
        </el-tooltip>
      </div>
    </div>


    <div v-if="view === 'all' && (pinZoneNodes.length || recentZoneNodes.length || favoriteZoneNodes.length)" class="kn-tree__zones">
      <div v-if="pinZoneNodes.length" class="kn-tree__zone">
        <div class="kn-tree__zone-title">固定到顶部</div>
        <button
          v-for="n in pinZoneNodes"
          :key="'pin-' + n.id"
          type="button"
          class="kn-tree__zone-item"
          @click="onNodeClick({ id: n.id, node: n })"
        >
          <IconGlyph :char="n.icon" :size="15" />
          <span>{{ n.title }}</span>
        </button>
      </div>
      <div v-if="recentZoneNodes.length" class="kn-tree__zone">
        <div class="kn-tree__zone-title">最近访问</div>
        <button
          v-for="n in recentZoneNodes"
          :key="'recent-' + n.id"
          type="button"
          class="kn-tree__zone-item"
          @click="onNodeClick({ id: n.id, node: n })"
        >
          <IconGlyph :char="n.icon" :size="15" />
          <span>{{ n.title }}</span>
        </button>
      </div>
      <div v-if="favoriteZoneNodes.length" class="kn-tree__zone">
        <div class="kn-tree__zone-title">收藏</div>
        <button
          v-for="n in favoriteZoneNodes"
          :key="'fav-' + n.id"
          type="button"
          class="kn-tree__zone-item"
          @click="onNodeClick({ id: n.id, node: n })"
        >
          <IconGlyph :char="n.icon" :size="15" />
          <span>{{ n.title }}</span>
        </button>
      </div>
    </div>

    <div v-if="view !== 'trash'" class="kn-tree__search">
      <el-input
        v-model="searchQuery"
        placeholder="搜索文档…（⌘K）"
        size="small"
        clearable
        @input="onSearchInput"
        @keydown.down.prevent="moveTypeahead(1)"
        @keydown.up.prevent="moveTypeahead(-1)"
        @keydown.enter.prevent="onTypeaheadEnter"
        @focus="searchFocused = true"
        @blur="searchFocused = false"
      />
      <ul v-if="searchHintsOpen" class="kn-tree__hints">
        <li v-for="hint in SEARCH_SYNTAX_HINTS" :key="hint.example">
          <button type="button" @mousedown.prevent="applySearchHint(hint.example)">
            <code>{{ hint.example }}</code>
            <span>{{ hint.meaning }}</span>
          </button>
        </li>
      </ul>
      <p v-if="typeaheadMatches.length" class="kn-tree__typeahead-tip">
        树内命中 {{ typeaheadMatches.length }} 个 · ↑↓ 切换 · 回车定位
      </p>
      <!-- 条 055：分面计数。显示每个维度里各值的命中数。 -->
      <div v-if="facetGroups.length" class="kn-tree__facets">
        <div v-for="group in facetGroups" :key="group.field" class="kn-tree__facet">
          <span class="kn-tree__facet-label">{{ group.label }}</span>
          <span class="kn-tree__facet-values">
            <span
              v-for="item in group.values"
              :key="item.value"
              class="kn-tree__facet-value"
              :class="{ 'is-empty': item.count === 0 }"
            >
              {{ item.text }}<b>{{ item.count }}</b>
            </span>
          </span>
        </div>
      </div>
      <div class="kn-tree__filters">
        <el-select v-if="showSearchFilters" v-model="searchType" size="small">
          <el-option label="全部类型" value="all" />
          <el-option label="知识库文档" value="doc" />
          <el-option label="多维表格" value="sheet" />
          <el-option label="思维导图" value="mindmap" />
          <el-option label="文件夹" value="folder" />
        </el-select>
        <el-select v-if="showSearchFilters" v-model="searchAuthor" size="small" clearable placeholder="作者">
          <el-option label="全部作者" value="" />
          <el-option v-for="author in authors" :key="author.id" :label="author.name" :value="author.id" />
        </el-select>
        <el-select v-if="showSearchFilters" v-model="searchScope" size="small">
          <el-option label="本空间" value="space" />
          <el-option label="全部项目" value="global" />
        </el-select>
        <span
          v-if="showSearchFilters && searchScope === 'global'"
          class="kn-tree__scope-hint"
          title="跨项目检索仅返回你有权访问的项目与文档，不会出现无权内容"
        >仅限有权项目</span>
        <el-select v-if="showSearchFilters" v-model="searchSort" size="small">
          <el-option label="最近更新" value="updated" />
          <el-option label="字数最多" value="word" />
          <el-option label="标题" value="title" />
        </el-select>
        <el-checkbox v-model="searchIncludeArchived" size="small" @change="onIncludeArchivedChange">包含归档</el-checkbox>
        <!-- 目录筛选（无摘要 / 钉住）与「包含归档」同栏，避免散落在类型过滤行 -->
        <el-checkbox v-model="onlyMissingSummary" size="small">无摘要</el-checkbox>
        <el-checkbox v-model="onlyPinned" size="small">钉住</el-checkbox>
      </div>
      <div v-if="feishuLink" class="kn-tree__feishu">
        <span>识别到飞书文档链接</span>
        <el-button size="small" type="primary" @click="importFeishuDoc">导入到知识库</el-button>
      </div>
      <div v-if="searchDegraded" class="kn-tree__degraded">
        本次检索超时，已降级为标题匹配；正文命中可能不完整。
      </div>

      <div v-if="showSearchFilters" class="kn-tree__views-saved">
        <el-input v-model="viewName" size="small" placeholder="保存当前筛选为视图" style="width: 150px" />
        <label class="kn-tree__share-view"><input v-model="viewShared" type="checkbox" /> 共享</label>
        <el-button size="small" text @click="saveCurrentView">保存视图</el-button>
        <el-tag
          v-for="saved in savedViews"
          :key="saved.name"
          size="small"
          closable
          class="kn-tree__view-tag"
          @click="applyView(saved)"
          @close="removeView(saved)"
        >
          {{ saved.name }}
        </el-tag>
      </div>
      <el-input
        v-if="searchHits.length"
        v-model="resultFilter"
        size="small"
        clearable
        placeholder="在结果内再筛…"
        class="kn-tree__result-filter"
      />
      <ul
        v-if="filteredHits.length"
        class="kn-tree__hits"
        :class="{ 'kn-tree__hits--virtual': filteredHits.length > 40 }"
        @scroll.passive="onSearchHitsScroll"
      >
        <li
          v-if="filteredHits.length > 40"
          class="kn-tree__hit-spacer"
          :style="{ height: searchHitsVirtualWin.offsetY + 'px' }"
          aria-hidden="true"
        />
        <li
          v-for="hit in visibleSearchHits"
          :key="hit.nodeId"
          class="kn-tree__hit"
          @click="openSearchHit(hit)"
        >
          <span class="kn-tree__hit-title">
            <KbHighlightText :text="hit.title" :terms="hitTerms" />
          </span>
          <span v-if="hit.author" class="kn-tree__hit-author">{{ hit.author }}</span>
          <span class="kn-tree__hit-snippet" v-if="hit.snippet">
            <KbHighlightText :text="hit.snippet" :terms="hitTerms" />
          </span>
        </li>
        <li
          v-if="filteredHits.length > 40"
          class="kn-tree__hit-spacer"
          :style="{ height: searchHitsBottomSpacer + 'px' }"
          aria-hidden="true"
        />
      </ul>
      <button
        v-if="filteredHits.length > 40 && searchHitsVirtualWin.end < filteredHits.length && searchHitsViewportH <= 0"
        type="button"
        class="kn-tree__hits-more"
        @click="loadMoreSearchHits"
      >显示更多结果（{{ visibleSearchHits.length }}/{{ filteredHits.length }}）</button>
      <div v-else-if="searchQuery.trim() && !searching" class="kn-tree__miss">
        <p>没有找到「{{ searchQuery.trim() }}」</p>
        <button v-if="!searchIncludeArchived" type="button" @click="searchAgainArchived">包含归档再搜</button>
        <button v-if="searchScope === 'space'" type="button" @click="searchAgainGlobal" title="结果只来自当前用户有权访问的项目/文档">搜全部项目</button>
        <span v-if="searchScope === 'global'" class="kn-tree__scope-hint">结果只来自你有权访问的项目/文档，不能看到无权内容</span>
      </div>
    </div>

    <div v-if="selectedIds.length" class="kn-tree__batch">
      <span class="kn-tree__batch-count">{{ selectionCountLabel(selectedIds.length) }}</span>
      <span v-if="batchBusy" class="kn-tree__batch-progress">进度 {{ batchProgress.done }}/{{ batchProgress.total }}，失败 {{ batchProgress.failed }}</span>
      <el-button size="small" text @click="clearSelection">取消选择</el-button>
      <el-button size="small" text @click="batch('favorite', 'on')">收藏</el-button>
      <IconPickerPopover title="批量改图标" @update:model-value="(icon: string) => batch('icon', icon)">
        <template #default>
          <el-button size="small" text>改图标</el-button>
        </template>
      </IconPickerPopover>
      <el-button size="small" text @click="batch('archive', 'on')">归档</el-button>
      <el-button size="small" text @click="batchMoveOpen = true">移动</el-button>
      <!-- TODO(api): 等后端提供批量权限接口后接上真实逻辑 -->
      <el-button size="small" text @click="openBatchPermission">改权限</el-button>
      <el-select v-model="batchTypeValue" size="small" class="kn-tree__batch-type">
        <el-option label="文档" value="doc" />
        <el-option label="文件夹" value="folder" />
        <el-option label="多维表格" value="sheet" />
        <el-option label="思维导图" value="mindmap" />
        <el-option label="附件" value="attachment" />
      </el-select>
      <el-button size="small" text @click="applyBatchType">改类型</el-button>
      <el-button size="small" text @click="openBatchProps">批量属性</el-button>
      <el-button size="small" text @click="batch('trash')">移入回收站</el-button>
    </div>

    <p v-if="error" class="kn-tree__error">{{ error }}</p>
    <p v-if="loading && !nodes.length" class="kn-tree__empty">加载中…</p>

    <!-- 归档区：目录收起，≠ 撤回发布 -->
    <div v-else-if="view === 'archived'" class="kn-tree__trash">
      <p class="kn-tree__archive-banner" role="note">{{ ARCHIVE_VIEW_BANNER }}</p>
      <p v-if="!archivedNodes.length" class="kn-tree__empty">还没有归档内容。</p>
      <div v-for="node in archivedNodes" :key="node.id" class="kn-tree__trash-row">
        <span class="kn-tree__node-icon"><IconGlyph :char="node.icon" :size="17" /></span>
        <span class="kn-tree__node-label">{{ node.title }}</span>
        <el-button size="small" text @click="restoreArchived(node)">{{ UNARCHIVE_MENU_LABEL }}</el-button>
      </div>
    </div>

    <!-- 回收站 -->
    <div v-else-if="view === 'trash'" class="kn-tree__trash">
      <p v-if="!trashNodes.length" class="kn-tree__empty">回收站是空的。</p>
      <div v-else class="kn-tree__trash-actions">
        <el-button size="small" @click="purgeTrash">清理超期（30 天）</el-button>
        <el-button size="small" type="danger" @click="emptyTrash">清空回收站</el-button>
      </div>
      <div v-for="node in trashNodes" :key="node.id" class="kn-tree__trash-row">
        <span class="kn-tree__node-icon"><IconGlyph :char="node.icon" :size="17" /></span>
        <span class="kn-tree__node-label">
          {{ node.title }}
          <small v-if="node.trashParent">来自 {{ node.trashParent }}</small>
        </span>
        <el-button size="small" text @click="previewTrashNode(node)">预览</el-button>
        <el-button size="small" text @click="restoreNode(node)">恢复</el-button>
        <el-button size="small" text type="danger" @click="purgeNode(node)">彻底删除</el-button>
      </div>
    </div>

    <p v-else-if="!nodes.length" class="kn-tree__empty">空知识库。点上方按钮新建。</p>

    <div
      v-else
      class="kn-tree__dropzone"
      @dragover.prevent
      @drop="onTemplateDrop"
    >
    <!-- 类型过滤（清单 #42）：只裁剪显示，不改数据；切换知识库时自动重置 -->
    <div class="kn-tree__type-filter" role="group" aria-label="按类型过滤目录树">
      <el-radio-group v-model="typeFilter" size="small">
        <el-radio-button
          v-for="option in TREE_TYPE_FILTERS"
          :key="option.value"
          :value="option.value"
        >
          {{ option.label }}
        </el-radio-button>
      </el-radio-group>
      <el-tooltip content="⌘/Ctrl 点选多个节点，Shift 连选" placement="top">
        <span class="kn-tree__type-filter-hint">多选</span>
      </el-tooltip>
    </div>
    <el-tree
      ref="treeRef"
      :data="lazyTreeMode ? lazyTreeData : treeData"
      node-key="id"
      :draggable="treeEditable"
      highlight-current
      :current-node-key="currentKey"
      tabindex="0"
      :lazy="lazyTreeMode"
      :load="lazyTreeMode ? lazyLoadTreeNode : undefined"
      :props="{ label: 'label', children: 'children', isLeaf: 'isLeaf' }"
      :allow-drop="allowDrop"
      @node-drop="onDrop"
      @node-drag-end="clearDropMark"
      @node-click="onNodeClick"
      :expand-on-click-node="false"
      :auto-expand-parent="false"
      :default-expanded-keys="expandedKeys"
      @node-expand="onNodeExpand"
      @node-collapse="onNodeCollapse"
      @keydown="onTreeKeydown"
    >
      <template #default="{ data }">
        <div
          class="kn-tree__node"
          :class="{
            'is-selected': selectedIds.includes(data.node.id),
            'is-typeahead-hit': typeaheadHitIds.has(data.node.id),
            'is-typeahead-active': typeaheadActiveId === data.node.id,
          }"
          :data-node-id="data.node.id"
          @mouseenter="onNodeHover(data.node)"
          @mouseleave="hoveredNodeId = ''"
          @contextmenu.prevent="openNodeMenu($event, data.node)"
        >
            <IconPickerPopover
              :model-value="iconForNode(data.node)"
              placement="right-start"
              title="更换图标"
              @update:model-value="(icon: string) => applyEmoji(data.node, icon)"
            >
              <template #default>
                <span class="kn-tree__node-icon" title="更换图标"><IconGlyph :char="iconForNode(data.node)" :size="17" /></span>
              </template>
            </IconPickerPopover>
            <!--
              条 011：权限状态标记。
              区分「独立设置」与「继承自私有祖先」——
              后者最容易让人困惑（节点自己写着空间内可见，实际却被父级收紧）。
            -->
            <span
              v-if="accessOf(data.node.id)"
              class="kn-tree__access"
              :class="`is-${accessOf(data.node.id)!.state}`"
              :title="accessOf(data.node.id)!.hint"
              :aria-label="accessOf(data.node.id)!.hint"
              role="img"
            >
              <span aria-hidden="true">{{ accessOf(data.node.id)!.state === 'own' ? '🔒' : '🔗' }}</span>
            </span>
            <!--
              悬浮信息（清单 #43）：统计 + 「最近查看」合并成一个浮层，
              绝对定位覆盖在标题右侧，不参与行内 flex，
              否则 280px 的侧栏里标题会被压到只剩 35px。
            -->
            <span
              v-if="hoveredNodeId === data.node.id && (hoveredStats || recentText(data.node.id) || data.node.summary)"
              class="kn-tree__hover-info"
            >
              <span v-if="data.node.summary" class="kn-tree__node-summary">{{ data.node.summary }}</span>
              <span v-if="hoveredStats" class="kn-tree__node-stats">
                {{ hoveredStats.children }} 子 · {{ hoveredStats.words }} 字 ·
                {{ hoveredStats.comments }} 评
              </span>
              <span v-if="recentText(data.node.id)" class="kn-tree__node-recent">
                {{ recentText(data.node.id) }}
              </span>
            </span>
            <!-- 就地改名（清单 #45）：标题双击进入编辑 -->
            <span v-if="editingNodeId === data.node.id" class="kn-tree__node-label is-editing">
              <input
                ref="renameInputRef"
                v-model="editingTitle"
                class="kn-tree__rename-input"
                aria-label="重命名节点"
                @click.stop
                @keydown.enter.prevent="commitInlineRename"
                @keydown.esc.prevent="cancelInlineRename"
                @blur="commitInlineRename"
              />
            </span>
            <span
              v-else
              class="kn-tree__node-label"
              :class="{
                'is-stale': data.node.nodeType === 'doc' && !data.node.documentId,
                'is-link': data.node.nodeType === 'attachment',
              }"
              :title="data.node.summary || data.node.title"
              @dblclick.stop.prevent="startInlineRename(data.node)"
            >
              <!-- 搜索命中行内高亮（清单 #43）：标题按关键词切段 -->
              <template v-if="searchQuery.trim()">
                <span
                  v-for="(segment, index) in titleSegments(data.node)"
                  :key="index"
                  :class="{ 'is-hit': segment.hit }"
                >{{ segment.text }}</span>
              </template>
              <template v-else>{{ data.node.title }}</template>
              <span v-if="data.node.alias" class="kn-tree__alias">@{{ data.node.alias }}</span>
            </span>
            <span class="kn-tree__node-tools">
              <button
                type="button"
                class="kn-tree__more"
                title="在此新建"
                aria-label="在此新建"
                @click.stop="openQuickCreate(data.node.id)"
              >+</button>
              <button
                type="button"
                class="kn-tree__star"
                :class="{ 'is-on': data.node.favorite }"
                :title="data.node.favorite ? '取消收藏' : '收藏'"
                aria-label="收藏"
                @click.stop="toggleFavorite(data.node)"
              >★</button>
              <button
                type="button"
                class="kn-tree__more"
                title="更多操作"
                aria-label="更多操作"
                @click.stop="openNodeMenu($event, data.node)"
              >⋯</button>
            </span>
          </div>
      </template>
    </el-tree>

    <!-- 条 005：标签聚合区。点标签看它的全部文档。 -->
    <div v-if="tagPanelOpen" class="kn-tree__tags">
      <div class="kn-tree__tags-head">
        <span>标签</span>
        <el-button size="small" text @click="tagPanelOpen = false">收起</el-button>
      </div>
      <div v-if="tagLoading" class="kn-tree__tags-hint">加载中…</div>
      <div v-else-if="!projectTags.length" class="kn-tree__tags-hint">还没有标签。</div>
      <div v-else class="kn-tree__tag-list">
        <button
          v-for="t in projectTags"
          :key="t.tag"
          type="button"
          class="kn-tree__tag-chip"
          :class="{ 'is-active': activeTag === t.tag }"
          @click="openTag(t.tag)"
        >
          {{ t.tag }}<b>{{ t.count }}</b>
        </button>
      </div>
    </div>
    <button
      v-else-if="!view || view === 'all'"
      type="button"
      class="kn-tree__tags-toggle"
      @click="openTagPanel"
    >
      标签
    </button>
    </div>

    <!-- 标签聚合的文档列表 -->
    <el-dialog
      v-model="tagDocsOpen"
      :title="activeTag ? `标签「${activeTag}」的文档` : '标签文档'"
      width="520px"
      append-to-body
    >
      <div v-if="tagDocsLoading" class="kn-tree__tags-hint">加载中…</div>
      <div v-else-if="!tagDocNodes.length && !tagDocLooseIds.length" class="kn-tree__tags-hint">
        这个标签下还没有文档。
      </div>
      <ul v-else class="kn-tree__tag-docs">
        <li
          v-for="n in tagDocNodes"
          :key="n.id"
          class="kn-tree__tag-doc"
          @click="openTagDoc(n)"
        >
          <span class="kn-tree__node-icon"><IconGlyph :char="iconForNode(n)" :size="17" /></span>
          <span class="kn-tree__node-label">{{ n.title }}</span>
        </li>
        <li v-for="id in tagDocLooseIds" :key="id" class="kn-tree__tag-doc">
          <span class="kn-tree__node-icon"><IconGlyph char="📄" :size="17" /></span>
          <span class="kn-tree__node-label">散落文档 {{ id.slice(0, 8) }}</span>
        </li>
      </ul>
    </el-dialog>

    <!-- 传送到 body：侧栏 overflow:hidden 会把浮层裁掉，菜单要能溢出面板 -->
    <Teleport to="body">
      <NodeMenu
        v-if="nodeMenu"
        :node="nodeMenu.node"
        :x="nodeMenu.x"
        :y="nodeMenu.y"
        :pinned="pinnedIds.includes(nodeMenu.node.id)"
        @command="onNodeMenuCommand"
      />
    </Teleport>

    <el-dialog v-model="deleteDialogOpen" title="删除节点" width="380px" append-to-body>
      <p class="kn-tree__dialog-text">
        节点「{{ deleteTarget?.title ?? '' }}」下面的子节点如何处理？
      </p>
      <el-radio-group v-model="deletePromote">
        <el-radio :value="false">一起删除（级联）</el-radio>
        <el-radio :value="true">提升到父级</el-radio>
      </el-radio-group>
      <template #footer>
        <el-button size="small" @click="deleteDialogOpen = false">取消</el-button>
        <el-button size="small" type="danger" @click="confirmDelete">删除</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="restoreParentOpen" title="选择恢复位置（原父节点已失效或不在当前空间）" width="380px" append-to-body>
      <p class="kn-move__hint">原来的文件夹已经不在，请给「{{ restoreNodeTarget?.title || '' }}」选一个新位置。不选则放到根目录。</p>
      <el-tree-select
        v-model="restoreParentId"
        :data="moveTargets"
        check-strictly
        clearable
        placeholder="不选则恢复到根目录"
        :props="{ label: 'label', children: 'children' }"
      />
      <template #footer>
        <el-button size="small" @click="restoreParentOpen = false">取消</el-button>
        <el-button size="small" type="primary" @click="applyRestoreParent">恢复</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="moveDialogOpen" title="移动到" width="420px" append-to-body>
      <p class="kn-move__hint">
        选择「{{ moveTargetNode?.title || '' }}」的新位置，可移动到本项目的任意知识库。
      </p>
      <el-form label-width="84px" size="small" class="kn-move__form">
        <el-form-item label="目标知识库">
          <el-select
            v-model="moveTargetSpaceId"
            class="kn-move__select"
            placeholder="选择目标知识库"
            @change="onMoveSpaceChange"
          >
            <el-option
              v-for="space in moveSpaceOptions"
              :key="space.id"
              :label="space.name"
              :value="space.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="目标位置">
          <el-tree-select
            v-model="moveTargetParent"
            :data="moveSpaceTargets"
            :loading="moveTreeLoading"
            check-strictly
            clearable
            node-key="id"
            placeholder="不选则移动到该知识库根目录"
            :props="{ label: 'label', children: 'children', value: 'value' }"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button size="small" @click="moveDialogOpen = false">取消</el-button>
        <el-button size="small" type="primary" @click="applyMove">移动</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="batchMoveOpen" title="批量移动到" width="380px" append-to-body>
      <el-tree-select
        v-model="batchMoveParent"
        :data="moveTargets"
        check-strictly
        clearable
        placeholder="不选则移动到根目录"
        :props="{ label: 'label', children: 'children' }"
      />
      <template #footer>
        <el-button size="small" @click="batchMoveOpen = false">取消</el-button>
        <el-button size="small" type="primary" @click="applyBatchMove">移动</el-button>
      </template>
    </el-dialog>

    <ImportDialog
      v-if="importOpen"
      :project-id="props.projectId"
      :space-id="props.spaceId || null"
      :parent-id="createParentId()"
      :parent-title="createParentTitle()"
      :initial-files="importFiles"
      :initial-source="importSource"
      :initial-feishu-links="importFeishuLinks"
      :initial-feishu-space="importFeishuSpaceLink"
      :accept="importAccept"
      @close="importOpen = false"
      @imported="onImported"
    />

    <!-- 统一快速创建面板（021/023） -->
    <el-dialog v-model="quickOpen" title="快速创建" width="620px" append-to-body>
      <div class="kn-quick">
        <el-input
          ref="quickTitleInput"
          v-model="quickTitle"
          placeholder="标题（创建后自动聚焦）"
          @keyup.enter="quickBlankDoc"
        />
        <div class="kn-quick__grid">
          <button type="button" class="kn-quick__card" :class="{ 'is-last': lastQuickKey === 'doc' }" @click="runQuickAction('doc')">
            <span class="kn-quick__icon">📄</span><span>空白文档</span>
          </button>
          <button type="button" class="kn-quick__card" :class="{ 'is-last': lastQuickKey === 'file' }" @click="runQuickAction('file')">
            <span class="kn-quick__icon">⬆️</span><span>导入文件</span>
          </button>
          <button type="button" class="kn-quick__card" :class="{ 'is-last': lastQuickKey === 'image' }" @click="runQuickAction('image')">
            <span class="kn-quick__icon">🖼️</span><span>导入图片</span>
          </button>
          <button type="button" class="kn-quick__card" :class="{ 'is-last': lastQuickKey === 'sheet' }" @click="runQuickAction('sheet')">
            <span class="kn-quick__icon">📊</span><span>多维表格</span>
          </button>
          <button type="button" class="kn-quick__card" :class="{ 'is-last': lastQuickKey === 'mindmap' }" @click="runQuickAction('mindmap')">
            <span class="kn-quick__icon">🧠</span><span>思维导图</span>
          </button>
          <button type="button" class="kn-quick__card" :class="{ 'is-last': lastQuickKey === 'folder' }" @click="runQuickAction('folder')">
            <span class="kn-quick__icon">📁</span><span>文件夹</span>
          </button>
          <button type="button" class="kn-quick__card" :class="{ 'is-last': lastQuickKey === 'canvas' }" @click="runQuickAction('canvas')">
            <span class="kn-quick__icon">🖼️</span><span>画布</span>
          </button>
          <button type="button" class="kn-quick__card" :class="{ 'is-last': lastQuickKey === 'feishu' }" @click="runQuickAction('feishu')">
            <span class="kn-quick__icon">🛫</span><span>从飞书导入</span>
          </button>
          <button type="button" class="kn-quick__card" :class="{ 'is-last': lastQuickKey === 'advanced' }" @click="runQuickAction('advanced')">
            <span class="kn-quick__icon">🧩</span><span>高级创建</span>
          </button>
        </div>
        <p class="kn-quick__hint">焦点离开标题框后，按 1–9 选择。描边的是上次用过的类型。</p>
        <div class="kn-quick__templates">
          <div class="kn-quick__label">
            从模板创建（可拖到目录树）
            <span class="kn-quick__label-count">{{ filteredTemplates.length }}/{{ templates.length }}</span>
          </div>
          <div v-if="templateCategories.length > 1" class="kn-quick__template-cats">
            <button
              type="button"
              class="kn-quick__template-cat"
              :class="{ 'is-active': templateCategory === 'all' }"
              @click="templateCategory = 'all'"
            >
              全部<span class="kn-quick__template-cat-count">{{ templateCategoryCount('all') }}</span>
            </button>
            <button
              v-for="name in templateCategories"
              :key="name"
              type="button"
              class="kn-quick__template-cat"
              :class="{ 'is-active': templateCategory === name }"
              @click="templateCategory = name"
            >
              {{ name }}<span class="kn-quick__template-cat-count">{{ templateCategoryCount(name) }}</span>
            </button>
          </div>
          <div class="kn-quick__template-list">
            <div
              v-for="tpl in filteredTemplates"
              :key="tpl.id"
              class="kn-quick__template"
              draggable="true"
              @dragstart="onTemplateDragStart(tpl, $event)"
              @click="quickFromTemplate(tpl)"
              @dblclick="previewTemplate = tpl"
            >
              <span class="kn-quick__template-icon">{{ tpl.icon }}</span>
              <span class="kn-quick__template-label">{{ tpl.label }}</span>
              <el-button size="small" text @click.stop="previewTemplate = tpl">预览</el-button>
            </div>
            <p v-if="!filteredTemplates.length" class="kn-quick__template-empty">该分类下还没有模板。</p>
          </div>
        </div>
      </div>
    </el-dialog>

    <KnowledgeCanvasPicker
      v-model="canvasPickerOpen"
      :groups="canvasGroups"
      @pick="createCanvasFromTemplate"
    />

    <!-- 模板预览（025） -->
    <el-dialog
      :model-value="!!previewTemplate"
      :title="previewTemplate?.label ?? ''"
      width="520px"
      append-to-body
      @close="previewTemplate = null"
    >
      <div class="kn-preview" v-html="previewTemplate?.html || '（空模板）'"></div>
      <template #footer>
        <el-button @click="previewTemplate = null">关闭</el-button>
        <el-button
          type="primary"
          @click="previewTemplate && quickFromTemplate(previewTemplate)"
        >
          用此模板创建
        </el-button>
      </template>
    </el-dialog>

    <!-- 批量属性（033） -->
    <el-dialog v-model="batchPropsOpen" title="批量改属性" width="420px" append-to-body>
      <div class="kn-quick">
        <el-select v-model="batchProps.status" placeholder="状态" clearable style="width: 100%">
          <el-option label="草稿" value="draft" />
          <el-option label="已发布" value="published" />
          <el-option label="已归档" value="archived" />
        </el-select>
        <el-select v-model="batchProps.priority" placeholder="优先级" clearable style="width: 100%">
          <el-option label="低" value="low" />
          <el-option label="普通" value="normal" />
          <el-option label="高" value="high" />
          <el-option label="紧急" value="urgent" />
        </el-select>
        <el-input v-model="batchProps.tags" placeholder="标签（逗号分隔）" />
        <el-input v-model="batchProps.members" placeholder="参与人（用户 ID，逗号分隔）" />
      </div>
      <template #footer>
        <el-button @click="batchPropsOpen = false">取消</el-button>
        <el-button type="primary" @click="applyBatchProps">应用</el-button>
      </template>
    </el-dialog>

    <!-- 节点可见范围（069/070） -->
    <el-dialog
      :model-value="!!accessTarget"
      title="可见范围"
      width="420px"
      append-to-body
      @close="accessTarget = null"
    >
      <div class="kn-quick">
        <el-radio-group v-model="accessVisibility">
          <el-radio value="space">空间内可见</el-radio>
          <el-radio value="private">仅指定成员可见</el-radio>
        </el-radio-group>
        <el-input
          v-model="accessUsers"
          placeholder="用户 ID，逗号分隔（子节点继承该范围）"
          :disabled="accessVisibility !== 'private'"
        />
      </div>
      <template #footer>
        <el-button @click="accessTarget = null">取消</el-button>
        <el-button type="primary" @click="saveAccess">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="batchAccessOpen" title="批量改可见范围" width="420px" append-to-body>
      <div class="kn-quick">
        <p class="kn-tree__hint-line">将应用到已选的 {{ selectedIds.length }} 个节点。失败的会留在名单里。</p>
        <el-radio-group v-model="batchAccessVisibility">
          <el-radio value="space">空间内可见</el-radio>
          <el-radio value="private">仅指定成员可见</el-radio>
        </el-radio-group>
        <el-input
          v-model="batchAccessUsers"
          placeholder="用户 ID，逗号分隔"
          :disabled="batchAccessVisibility !== 'private'"
        />
      </div>
      <template #footer>
        <el-button @click="batchAccessOpen = false">取消</el-button>
        <el-button type="primary" @click="saveBatchAccess">保存</el-button>
      </template>
    </el-dialog>

  </aside>
</template>

<style scoped>
.kn-tree {
  width: 100%;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background: transparent;
}

/* 侧栏头部：标题 + 操作 */
.kn-tree__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 12px 10px 10px 14px;
  border-bottom: 1px solid var(--tg-sep, var(--ent-border, #e6e9ef));
}
.kn-tree__title {
  /* 标题宽度固定；空间不够时由右侧操作区换行，保证「+ 新建」始终可见 */
  flex: 0 0 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--ent-text, #1f2733);
}
.kn-tree__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 3px;
  align-items: center;
  /* 允许收缩 + 换行：侧栏再窄也不会把「+ 新建」挤出可视区 */
  flex: 0 1 auto;
  min-width: 0;
}
/* Element Plus 默认给相邻按钮加 12px 外边距，头部放不下，这里去掉 */
.kn-tree__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.kn-tree__actions :deep(.el-button + .el-dropdown) {
  margin-left: 0;
}
/* 头部按钮统一 28px 高：文字按钮做胶囊，⋯ 做圆形图标按钮，新建做品牌蓝实心 */
.kn-tree__actions :deep(.el-button) {
  height: 28px;
  padding: 0 7px;
  border-radius: 999px;
  font-weight: 500;
  font-size: 12.5px;
  color: var(--ent-text-2, #5a6472);
  transition: background-color 0.16s ease, color 0.16s ease, transform 0.16s ease;
}
.kn-tree__actions :deep(.el-button:hover) {
  background: rgba(255, 255, 255, 0.72);
  color: var(--ent-text, #1f2733);
  transform: translateY(-1px);
}
.kn-tree__actions :deep(.el-button .el-icon) {
  font-size: 14px;
}
/* 概览 / 图谱 前置图标与文字留一点缝 */
.kn-tree__actions :deep(.kn-tree__action-icon) {
  margin-right: 3px;
  vertical-align: -2px;
}
/* 「⋯」只占一个图标位，做圆形 */
.kn-tree__actions :deep(.el-button[title='更多']) {
  width: 28px;
  padding: 0;
  font-size: 15px;
  line-height: 26px;
  border-radius: 999px;
}
/* 「+ 新建」：唯一的主操作，品牌蓝实心 */
.kn-tree__actions :deep(.kn-create__btn) {
  color: #fff;
  background: linear-gradient(135deg, #3d97ff, #1a6df0);
  border: 0;
  box-shadow: 0 3px 10px rgba(26, 109, 240, 0.3);
}
.kn-tree__actions :deep(.kn-create__btn:hover) {
  color: #fff;
  background: linear-gradient(135deg, #4aa2ff, #2a7bf5);
  box-shadow: 0 5px 14px rgba(26, 109, 240, 0.36);
}

/* 视图切换（目录/收藏/归档/回收站） */
.kn-tree__views {
  padding: 10px 12px 0;
}
/* Telegram 分段：灰底容器 + 白色选中块，回收站角标挂在文字右侧。
   按钮组形态：容器内按钮紧贴排列，整组看起来是一个可点的分段控件。 */
.kn-tree__views :deep(.el-radio-group) {
  display: inline-flex;
  gap: 2px;
  flex-wrap: nowrap;
  max-width: 100%;
  padding: 3px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.07);
}
/* 去掉按钮自身的描边，交由外层容器统一表达「一组」 */
.kn-tree__views :deep(.el-radio-button__inner),
.kn-tree__sort :deep(.el-radio-button__inner) {
  outline: none !important;
}
.kn-tree__views :deep(.el-radio-button__original-radio:focus-visible + .el-radio-button__inner),
.kn-tree__sort :deep(.el-radio-button__original-radio:focus-visible + .el-radio-button__inner) {
  outline: 2px solid var(--tg-blue, #3390ec) !important;
  outline-offset: 1px;
}
.kn-tree__views :deep(.el-radio-button) {
  /* 不强制等宽：等宽会把「回收站 12」的角标挤掉 */
  flex: 0 0 auto;
}
.kn-tree__count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  height: 12px;
  min-width: 14px;
  flex: none;
  margin-left: 5px;
  padding: 0 4px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.08);
  color: var(--ent-text-2, #5a6472);
  font-size: 10px;
  line-height: 12px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
/* 带角标的「回收站」曾经比其它按钮高：角标撑高了行盒。
   统一锁死按钮高度并用 flex 居中，角标不再影响按钮高度。 */
.kn-tree__views :deep(.el-radio-button__inner) {
  box-sizing: border-box;
  width: 100%;
  height: 26px;
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  border: 0 !important;
  border-radius: 999px !important;
  box-shadow: none !important;
  background: transparent;
  color: var(--ent-text-2, #5a6472);
  font-size: 12px;
  transition: background-color 0.16s ease, color 0.16s ease;
}
.kn-tree__views :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) {
  background: rgba(255, 255, 255, 0.94);
  color: var(--tg-blue, #3390ec);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.16) !important;
}
.kn-tree__sort {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
/* 排序下拉（清单 007）：五档排序用下拉，比分段控件省地方。 */
.kn-tree__sort-select { width: 108px; }
.kn-tree__sort-select :deep(.el-select__wrapper) {
  min-height: 26px;
  border-radius: 999px;
  padding: 0 10px;
}
/* 树结构 / 最近更新：与上面同一套胶囊分段 */
.kn-tree__sort :deep(.el-radio-group) {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.07);
}
.kn-tree__sort :deep(.el-radio-button__inner) {
  height: 24px;
  padding: 0 12px;
  border: 0 !important;
  border-radius: 999px !important;
  box-shadow: none !important;
  background: transparent;
  color: var(--ent-text-2, #5a6472);
  font-size: 12px;
  line-height: 24px;
  transition: background-color 0.16s ease, color 0.16s ease;
}
.kn-tree__sort :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) {
  background: rgba(255, 255, 255, 0.94);
  color: var(--tg-blue, #3390ec);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.16) !important;
}
.kn-tree__semantic {
  height: 26px;
  margin: 0;
  padding: 0 10px 0 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.5);
  font-size: 12px;
}
.kn-tree__semantic :deep(.el-checkbox__label) {
  font-size: 12px;
  color: var(--ent-text-2, #5a6472);
}
.kn-tree__batch-type { width: 96px; }
.kn-tree__dialog-text { margin: 0 0 10px; font-size: 13px; color: var(--ent-text, #1f2733); }

/* 搜索区 */
.kn-tree__search { padding: 10px 12px; position: relative; }
/* Telegram 搜索框：圆角浅灰底，聚焦时一圈品牌蓝 */
.kn-tree__search :deep(.el-input__wrapper) {
  border-radius: var(--tg-radius-input, 10px);
  background: rgba(15, 23, 42, 0.06);
  box-shadow: none;
  padding: 0 12px;
}
.kn-tree__search :deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 2px var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}
.kn-tree__search :deep(.el-input__inner) {
  height: 32px;
  font-size: 13px;
}
.kn-tree__search :deep(.el-input__inner::placeholder) {
  color: var(--ent-text-3, #8a94a3);
}
.kn-tree__search :deep(.el-input__prefix-inner .el-icon) {
  color: var(--ent-text-3, #8a94a3);
  font-size: 14px;
}
/* 条 055：分面计数条 */
.kn-tree__facets {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.04);
}
.kn-tree__facet { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.kn-tree__facet-label {
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--ent-text-2, #5a6472);
}
.kn-tree__facet-values {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  min-width: 0;
}
.kn-tree__facet-value {
  font-size: 11px;
  color: var(--ent-text, #1f2733);
  white-space: nowrap;
}
.kn-tree__facet-value b {
  margin-left: 3px;
  font-weight: 600;
  color: var(--ent-text-2, #5a6472);
}
.kn-tree__facet-value.is-empty { opacity: 0.45; }

.kn-tree__filters { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
.kn-tree__filters :deep(.el-select) { flex: 1 1 40%; min-width: 84px; }
/* 「包含归档 / 无摘要 / 钉住」三个开关同栏：统一间距，去掉 element 默认右边距 */
.kn-tree__filters :deep(.el-checkbox) { margin-right: 0; }
.kn-tree__filters :deep(.el-checkbox__label) { font-size: 12px; }
.kn-tree__group { font-size: 11px; color: var(--ent-text-2, #5a6472); }
.kn-tree__hits {
  list-style: none; margin: 8px 0 0; padding: 0;
  max-height: 240px; overflow: auto;
  border: 1px solid var(--ent-border, #e6e9ef); border-radius: var(--ent-radius-sm, 8px);
  background: var(--ent-surface, #fff);
  box-shadow: var(--ent-shadow-md, 0 6px 16px rgba(15, 23, 42, 0.08));
  position: relative; z-index: 2;
}
.kn-tree__hit {
  padding: 7px 10px; cursor: pointer;
  border-bottom: 1px solid var(--ent-border, #e6e9ef);
  transition: background-color 0.16s ease;
}
.kn-tree__hit:last-child { border-bottom: none; }
.kn-tree__hit:hover { background: var(--ent-surface-2, #f8fafc); }
.kn-tree__hit-title {
  display: block; font-size: 13px; color: var(--ent-text, #1f2733);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.kn-tree__hit-author {
  margin-left: 6px;
  font-size: 11px;
  color: var(--ent-text-3, #8a94a3);
}
.kn-tree__hints {
  list-style: none;
  margin: 8px 0 0;
  padding: 4px;
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: 12px;
  background: #fff;
}
/* typeahead 提示条（清单 v6 #42） */
.kn-tree__typeahead-tip {
  margin: 6px 0 0;
  font-size: 11px;
  color: var(--tg-text-2, #707579);
}
.kn-tree__hints button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  padding: 6px 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.kn-tree__hints button:hover {
  background: rgba(15, 23, 42, 0.05);
}
.kn-tree__hints code {
  font-size: 12px;
  color: var(--tg-blue, #3390ec);
}
.kn-tree__hints span {
  font-size: 12px;
  color: var(--tg-text-2, #707579);
}
.kn-tree__hint-line {
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--tg-text-2, #707579);
}
.kn-tree__feishu {
  display: flex; align-items: center; gap: 8px;
  margin-top: 8px; padding: 8px 10px;
  font-size: 12px; color: var(--ent-text, #1f2733);
  border: 1px dashed var(--ent-primary, #1a73e8); border-radius: var(--ent-radius-sm, 8px);
  background: var(--ent-primary-soft, #eaf1fe);
}
.kn-tree__degraded {
  margin-top: 8px; padding: 6px 10px;
  font-size: 12px; color: var(--tg-text-2, #707579);
  border: 1px solid var(--tg-yellow, #f7bc2f); border-radius: var(--tg-radius-sm, 8px);
  background: var(--tg-surface-2, #f4f4f5);
}
.kn-tree__file { display: none; }
.kn-tree__hit :deep(mark) { background: #fff3a3; color: inherit; padding: 0 1px; }
.kn-tree__hit-snippet {
  display: block; font-size: 11px; color: var(--ent-text-2, #5a6472); margin-top: 2px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}

/* 批量操作条 */
.kn-tree__batch {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  padding: 8px 10px; font-size: 12px; color: var(--ent-text-2, #5a6472);
  background: var(--ent-primary-soft, #eaf1fe);
  border-top: 1px solid var(--ent-border, #e6e9ef);
  border-bottom: 1px solid var(--ent-border, #e6e9ef);
}
/* 选中计数胶囊：Telegram 药丸，深色文字 + 浅蓝底 */
.kn-tree__batch-count {
  flex: none;
  padding: 2px 8px;
  border-radius: var(--tg-radius-pill, 999px);
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  color: var(--tg-blue, #3390ec);
  background: var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}

/* 类型过滤段控（清单 #42）：与「目录/收藏/归档」「树结构/最近更新」同一套
   Telegram 分段按钮组 —— 灰底胶囊容器 + 白色药丸选中块，整组是一个按钮组。 */
.kn-tree__type-filter {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 12px 4px;
}
.kn-tree__type-filter :deep(.el-radio-group) {
  display: inline-flex;
  flex-wrap: nowrap;
  max-width: 100%;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.07);
}
.kn-tree__type-filter :deep(.el-radio-button__inner) {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  padding: 0 12px;
  height: 26px;
  line-height: 26px;
  font-size: 12px;
  font-weight: 500;
  color: var(--ent-text-2, #5a6472);
  background: transparent;
  border: 0 !important;
  border-radius: 999px !important;
  outline: none !important;
  box-shadow: none !important;
  transition: background-color 0.16s ease, color 0.16s ease;
}
.kn-tree__type-filter :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) {
  color: var(--tg-blue, #3390ec);
  font-weight: 600;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.16) !important;
}
.kn-tree__type-filter :deep(.el-radio-button__original-radio:focus-visible + .el-radio-button__inner) {
  outline: 2px solid var(--tg-blue, #3390ec) !important;
  outline-offset: 1px;
}
.kn-tree__type-filter-hint {
  margin-left: auto;
  font-size: 11px;
  color: var(--ent-text-2, #5a6472);
  cursor: default;
}

.kn-tree__error, .kn-tree__empty {
  padding: 16px 14px; font-size: 13px; color: var(--ent-text-3, #8a94a3);
}
.kn-tree__error { color: var(--el-color-danger); }
.kn-tree__trash { flex: 1; overflow: auto; }
.kn-tree__trash-row {
  display: flex; align-items: center; gap: 8px;
  padding: 7px 12px; border-bottom: 1px solid var(--ent-border, #e6e9ef);
}

/* 目录树 */
.kn-tree :deep(.el-tree) {
  flex: 1; overflow: auto; padding: 6px 8px 16px;
  --el-tree-node-hover-bg-color: rgba(15, 23, 42, 0.05);
}
.kn-tree :deep(.el-tree-node__content) {
  height: 34px;
  border-radius: 10px;
}
/* 当前文档：Telegram 浅蓝选中态 */
.kn-tree :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background: var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}
.kn-tree__node {
  display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0;
  height: 100%;
  position: relative;
}
/* 悬浮信息浮层：绝对定位，右侧让开工具按钮，不挤压标题 */
.kn-tree__node-summary {
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--tg-text-2, #707579);
}
.kn-tree__hover-info {
  position: absolute;
  right: 76px;
  top: 50%;
  transform: translateY(-50%);
  display: flex; align-items: center; gap: 4px;
  max-width: calc(100% - 84px);
  z-index: 1;
  pointer-events: none;
}
/* 多选选中态（清单 #41）：浅蓝底 + 品牌蓝描边，和「当前打开」的浅蓝底区分开 */
.kn-tree__node.is-selected {
  border-radius: 10px;
  background: var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
  box-shadow: inset 0 0 0 1px var(--tg-blue, #3390ec);
}
/* 搜索命中片段（清单 #43） */
.kn-tree__node-label .is-hit {
  padding: 0 1px;
  border-radius: 3px;
  background: #fff3a3;
  color: inherit;
}
/* typeahead 命中行（清单 v6 #42）：淡黄描边，激活项再叠一层品牌蓝 */
.kn-tree__node.is-typeahead-hit {
  border-radius: 10px;
  box-shadow: inset 0 0 0 1px rgba(250, 173, 20, 0.55);
}
.kn-tree__node.is-typeahead-active {
  background: var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
  box-shadow: inset 0 0 0 1px var(--tg-blue, #3390ec);
}
/* 最近打开提示（清单 #43） */
.kn-tree__node-recent {
  flex: none;
  font-size: 10.5px;
  color: var(--ent-text-2, #5a6472);
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  border-radius: 999px;
  padding: 1px 4px;
  white-space: nowrap;
}
/* 就地改名输入框（清单 #45） */
.kn-tree__node-label.is-editing {
  display: flex;
  align-items: center;
  min-width: 0;
}
.kn-tree__rename-input {
  width: 100%;
  min-width: 40px;
  height: 24px;
  padding: 0 6px;
  font-size: 14px;
  color: var(--ent-text, #1f2733);
  background: var(--tg-surface, #ffffff);
  border: 1px solid var(--tg-blue, #3390ec);
  border-radius: var(--tg-radius-xs, 6px);
  outline: none;
  box-shadow: 0 0 0 3px var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}
/* 悬停统计挪到右侧（图标 → 标题 → 统计 → 操作），标题不再被挤成省略号 */
.kn-tree__node-icon { order: 1; }
.kn-tree__node-label { order: 2; }
.kn-tree__node-tools { order: 4; }

/* 条 001：拖拽落点可视化。
   allow-drop 合法时给目标节点加标记：
     - before / after：2px 插入线（用在 content 上，避免撑高行高）
     - inner：整行浅蓝底 + 描边，表示「成为它的子级」
   拒绝时由 .kn-tree__drop-deny 显示原因。 */
:deep(.el-tree-node.is-kb-drop-before > .el-tree-node__content) {
  box-shadow: inset 0 2px 0 0 var(--tg-blue, #3390ec);
}
:deep(.el-tree-node.is-kb-drop-after > .el-tree-node__content) {
  box-shadow: inset 0 -2px 0 0 var(--tg-blue, #3390ec);
}
:deep(.el-tree-node.is-kb-drop-inner > .el-tree-node__content) {
  background: rgba(51, 144, 236, 0.12);
  box-shadow: inset 0 0 0 1px rgba(51, 144, 236, 0.45);
  border-radius: 8px;
}

/* 拖拽提示条：拒绝时是警告口径，允许时是行动提示口径 */
.kn-tree__drop-deny {
  margin: 4px 12px 0;
  padding: 4px 8px;
  border-radius: 8px;
  font-size: 11px;
  color: #b45309;
  background: rgba(245, 158, 11, 0.12);
}
.kn-tree__drop-deny.is-hint {
  color: var(--tg-blue, #3390ec);
  background: rgba(51, 144, 236, 0.1);
}

/* 条 005：标签聚合区 */
.kn-tree__tags {
  flex: none;
  border-top: 1px solid var(--tg-sep, var(--ent-border, #e6e9ef));
  padding: 8px 10px 10px;
  max-height: 200px;
  overflow: auto;
}
.kn-tree__tags-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: var(--ent-text-2, #5a6472);
  margin-bottom: 6px;
}
.kn-tree__tags-hint {
  font-size: 11px;
  color: var(--ent-text-2, #5a6472);
  padding: 2px 0;
}
.kn-tree__tag-list { display: flex; flex-wrap: wrap; gap: 4px; }
.kn-tree__tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--tg-sep, var(--ent-border, #e6e9ef));
  background: rgba(255, 255, 255, 0.72);
  font-size: 11px;
  color: var(--ent-text, #1f2733);
  cursor: pointer;
}
.kn-tree__tag-chip:hover { background: rgba(15, 23, 42, 0.06); }
.kn-tree__tag-chip.is-active {
  border-color: var(--tg-blue, #3390ec);
  color: var(--tg-blue, #3390ec);
}
.kn-tree__tag-chip b {
  font-weight: 600;
  color: var(--ent-text-2, #5a6472);
}
.kn-tree__tags-toggle {
  flex: none;
  margin: 0 10px 8px;
  padding: 4px 0;
  border: 0;
  background: transparent;
  font-size: 11px;
  color: var(--ent-text-2, #5a6472);
  cursor: pointer;
  text-align: left;
}
.kn-tree__tags-toggle:hover { color: var(--tg-blue, #3390ec); }
.kn-tree__tag-docs {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.kn-tree__tag-doc {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-radius: 8px;
  cursor: pointer;
}
.kn-tree__tag-doc:hover { background: rgba(15, 23, 42, 0.05); }

/* 条 011：权限状态标记。
   独立设置 = 实心锁；继承自私有祖先 = 链接符号（表示"受限来自别处"）。 */
.kn-tree__access {
  order: 3;
  flex: none;
  display: grid;
  place-items: center;
  width: 16px;
  height: 16px;
  margin-left: 2px;
  font-size: 11px;
  line-height: 1;
  opacity: 0.75;
  cursor: help;
}
.kn-tree__access.is-own { opacity: 0.9; }
.kn-tree__access.is-inherit { opacity: 0.7; }
/* 节点图标磁贴：圆角方块 + 细描边，像 Telegram 的 App 图标 */
.kn-tree__node-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  text-align: center;
  cursor: pointer;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.72);
  box-shadow: inset 0 0 0 1px var(--tg-sep, var(--ent-border, #e6e9ef));
  font-size: 14px;
  line-height: 1;
  transition: background-color 0.16s ease, box-shadow 0.16s ease;
}
.kn-tree__node-icon:hover {
  background: #fff;
  box-shadow: inset 0 0 0 1px var(--tg-blue, #3390ec);
}
.kn-tree__node-stats {
  flex: none;
  font-size: 10.5px;
  color: var(--ent-text-2, #5a6472);
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
  border-radius: 999px;
  padding: 1px 4px;
  white-space: nowrap;
}
.kn-tree__node-label {
  flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 14px; color: var(--ent-text, #1f2733);
}
.kn-tree__node-label.is-stale { color: var(--ent-text-3, #8a94a3); text-decoration: line-through; }
/* 文件节点：像一个可点开的文档链接 */
.kn-tree__trash-actions {
  display: flex;
  gap: 8px;
  margin-bottom: 8px;
}
.kn-move__hint {
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--tg-text-3, #64748b);
}
.kn-move__form { margin: 0; }
.kn-move__form :deep(.el-form-item) { margin-bottom: 12px; }
.kn-move__form :deep(.el-form-item__label) {
  color: var(--tg-text-2, #5a6472);
  font-size: 13px;
  white-space: nowrap;
}
.kn-move__select { width: 100%; }
.kn-tree__node-label.is-link { color: var(--tg-blue, #3390ec); }
.kn-tree__node-label.is-link:hover { text-decoration: underline; }
.kn-tree__alias { color: var(--ent-text-3, #8a94a3); font-size: 11px; margin-left: 4px; }
.kn-tree__node-tools {
  display: flex; align-items: center; gap: 2px;
  opacity: 0; transition: opacity 0.15s;
}
.kn-tree__node:hover .kn-tree__node-tools,
.kn-tree__node-tools:focus-within { opacity: 1; }
.kn-tree__more, .kn-tree__star {
  cursor: pointer; font-size: 13px; color: var(--ent-text-3, #8a94a3);
  padding: 0; border: 0; background: none;
  width: 22px; height: 22px; line-height: 20px; text-align: center;
  border-radius: 999px;
}
.kn-tree__more:hover, .kn-tree__star:hover {
  background: rgba(15, 23, 42, 0.07);
  color: var(--ent-text, #1f2733);
}
.kn-tree__star.is-on { color: #f5a623; opacity: 1; }
.kn-tree__dropzone { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.kn-tree__views-saved {
  display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-top: 8px;
}
.kn-tree__view-tag { cursor: pointer; }
.kn-tree__result-filter { margin-top: 8px; }

/* 新建面板 */
.kn-quick { display: flex; flex-direction: column; gap: 12px; }
/* 快速创建：Telegram 风格磁贴卡片（图标方块 + 文案，hover 上浮） */
.kn-quick__grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.kn-quick__card {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px;
  padding: 16px 8px 14px;
  border: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.5);
  backdrop-filter: blur(var(--glass-blur-sm, 10px));
  -webkit-backdrop-filter: blur(var(--glass-blur-sm, 10px));
  box-shadow: var(--glass-shadow-sm, 0 6px 18px rgba(15, 23, 42, 0.1));
  cursor: pointer; font-size: 13px; color: var(--ent-text, #1f2733);
  transition: border-color 0.18s ease, background-color 0.18s ease, transform 0.18s ease,
    box-shadow 0.18s ease;
}
.kn-quick__card:hover {
  border-color: rgba(51, 144, 236, 0.45);
  background: rgba(255, 255, 255, 0.78);
  transform: translateY(-2px);
  box-shadow: var(--glass-shadow, 0 12px 30px rgba(15, 23, 42, 0.16));
}
.kn-quick__card.is-last {
  border-color: var(--tg-blue, #3390ec);
}
.kn-quick__hint {
  margin: 0;
  font-size: 12px;
  color: var(--tg-text-2, #707579);
}
.kn-tree__miss {
  margin-top: 8px;
  font-size: 12px;
  color: var(--tg-text-2, #707579);
}
.kn-tree__miss p { margin: 0 0 6px; }
.kn-tree__miss button {
  margin-right: 8px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--tg-blue, #3390ec);
  cursor: pointer;
  font-size: 12px;
}
/* 图标磁贴 */
.kn-quick__icon {
  display: grid; place-items: center;
  width: 42px; height: 42px; border-radius: 13px;
  font-size: 21px; line-height: 1;
  background: rgba(255, 255, 255, 0.82);
  box-shadow: inset 0 0 0 1px var(--glass-ring, rgba(15, 23, 42, 0.09));
  transition: box-shadow 0.18s ease, background-color 0.18s ease;
}
.kn-quick__card:hover .kn-quick__icon {
  background: #fff;
  box-shadow: inset 0 0 0 1px rgba(51, 144, 236, 0.4);
}
.kn-quick__label { font-size: 12px; color: var(--ent-text-2, #5a6472); }
.kn-quick__label-count {
  margin-left: 6px;
  font-size: 11px;
  color: var(--ent-text-3, #86909c);
  font-variant-numeric: tabular-nums;
}
.kn-quick__template-cats {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 6px 0 8px;
}
.kn-quick__template-cat {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border: none;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.05);
  color: var(--ent-text-2, #5a6472);
  font-size: 12px;
  line-height: 1.5;
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease;
}
.kn-quick__template-cat:hover { background: rgba(15, 23, 42, 0.09); }
.kn-quick__template-cat.is-active {
  background: var(--tg-blue, #3390ec);
  color: #fff;
}
.kn-quick__template-cat-count {
  font-size: 11px;
  opacity: 0.72;
  font-variant-numeric: tabular-nums;
}
.kn-quick__template-empty {
  margin: 0;
  padding: 10px;
  font-size: 12px;
  color: var(--ent-text-3, #86909c);
}
.kn-quick__template-list {
  display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow: auto;
}
.kn-quick__template {
  display: flex; align-items: center; gap: 10px; padding: 7px 10px;
  border-radius: 10px; cursor: grab; font-size: 13px;
  transition: background-color 0.16s ease;
}
.kn-quick__template-icon {
  display: grid; place-items: center;
  width: 24px; height: 24px; border-radius: 7px; font-size: 14px;
  background: rgba(255, 255, 255, 0.72);
  box-shadow: inset 0 0 0 1px var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.kn-quick__template:hover { background: rgba(15, 23, 42, 0.045); }
.kn-quick__template-label { flex: 1; }
/* 画布模板：两列卡片网格，信息密度比文档模板高 */
.kn-quick__template-list--canvas {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  max-height: 360px;
}
.kn-quick__template--canvas {
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.5);
  cursor: pointer;
  text-align: left;
  transition: border-color 0.16s ease, background-color 0.16s ease, transform 0.16s ease;
}
.kn-quick__template--canvas:hover {
  border-color: rgba(51, 144, 236, 0.45);
  background: rgba(255, 255, 255, 0.78);
  transform: translateY(-1px);
}
.kn-quick__template--canvas .kn-quick__template-label {
  display: block; flex: none; width: 100%; font-weight: 600; line-height: 1.4;
  overflow-wrap: anywhere;
}
.kn-quick__template-desc {
  font-size: 12px;
  line-height: 1.5;
  color: var(--ent-text-3, #86909c);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.kn-preview { max-height: 420px; overflow: auto; font-size: 13px; }
.kn-preview__hint { font-size: 12px; color: var(--ent-text-2, #5a6472); }
.kn-preview__item {
  border: 1px solid var(--ent-border, #e6e9ef); border-radius: var(--ent-radius-sm, 8px);
  padding: 10px; margin-bottom: 8px; background: var(--ent-surface, #fff);
}
.kn-preview__file { display: flex; align-items: center; gap: 8px; font-size: 13px; }
.kn-preview__columns { font-size: 12px; color: var(--ent-text-2, #5a6472); margin-top: 4px; }
.kn-preview__headings { margin: 4px 0 0; padding-left: 18px; font-size: 12px; color: var(--ent-text-2, #5a6472); }

/* 减少动效：类型过滤段控的选中态切换不再过渡（AGENTS §2 动效规范）。 */
@media (prefers-reduced-motion: reduce) {
  .kn-tree__type-filter :deep(.el-radio-button__inner) {
    transition: none;
  }
}

.kn-tree__zones {
  padding: 6px 10px 2px;
  border-bottom: 1px solid var(--el-border-color-lighter, #eee);
  max-height: 220px;
  overflow: auto;
}
.kn-tree__zone + .kn-tree__zone { margin-top: 6px; }
.kn-tree__zone-title {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  margin-bottom: 4px;
}
.kn-tree__zone-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  padding: 3px 4px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  color: var(--el-text-color-primary);
}
.kn-tree__zone-item:hover { background: var(--el-fill-color-light, #f5f7fa); }
.kn-tree__zone-item span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kn-tree__scope-hint {
  font-size: 11px;
  color: var(--el-text-color-secondary, #909399);
  margin-left: 4px;
  white-space: nowrap;
}

.kn-tree__hits--virtual {
  max-height: 280px;
  overflow: auto;
}
.kn-tree__hit-spacer {
  list-style: none;
  padding: 0;
  margin: 0;
  pointer-events: none;
}
</style>
