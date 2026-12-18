<script setup lang="ts">
import { scrollWithinContainer } from '../../utils/rteScrollWithin'
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  ArrowLeft,
  ArrowRight,
  ChatDotRound,
  Select,
  Clock,
  Collection,
  Connection,
  CopyDocument,
  Download,
  Link,
  List,
  Lock,
  MagicStick,
  Memo,
  MoreFilled,
  Setting,
  Share,
  Tickets,
  View,
} from '@element-plus/icons-vue'
// 富文本编辑器（~260KB 源码 + TipTap 全家桶）按需加载：
// 文档页挂载时先渲染骨架，编辑器 chunk 到达后再挂载。
const RichTextEditor = defineAsyncComponent(() => import('../RichTextEditor.vue'))
import DocOutline from './DocOutline.vue'
import DocBackrefs from './DocBackrefs.vue'
import KnowledgeNetworkPanel from './KnowledgeNetworkPanel.vue'
import DocHistory from './DocHistory.vue'
import DocProperties from './DocProperties.vue'
import DocComments from './DocComments.vue'
import DocVersions from './DocVersions.vue'
import AiPanel from './AiPanel.vue'
import WriteAssist from './WriteAssist.vue'
import MeetingMinutesDialog from './MeetingMinutesDialog.vue'
import { watchDocument, unwatchDocument, listDocWatches, requestDocumentAccess } from '../../api/knowledge'
import { listSpaceMembers } from '../../api/knowledge_v6'
import ShareDialog from './ShareDialog.vue'
import DocPolicyPanel from './DocPolicyPanel.vue'
import DocPerfPanel from './DocPerfPanel.vue'
import {
  handleRailWheel,
  railEdgesOf,
  revealScrollLeft,
  type RailEdges,
} from '../../utils/tabRailScroll'
// 图标库按需加载。
const IconPickerPopover = defineAsyncComponent(() => import('../common/IconPickerPopover.vue'))
import IconGlyph from '../common/IconGlyph.vue'
import OfficePreviewDialog from '../common/OfficePreviewDialog.vue'
import {
  getDocument,
  getDocumentBlock,
  listDocumentBlocks,
  requestCollabTicket,
  updateBlockPermission,
  updateDocument,
  patchDocumentBlocks,
} from '../../api/documents'
import { diffBlockPatches, mergeDisjointBlockEdits } from '../../utils/rteBlockPatch'
import {
  panelSettingsMaps,
  writePanelPageChrome,
  writePanelPageMargin,
  writePanelPageSize,
  type PanelSettingsBridge,
  type PanelSettingsMaps,
} from '../../utils/rtePanelSettings'
import { markPerfStage, startPerfSession } from '../../utils/rtePerfSession'
import { neighborsForSurface } from '../../utils/docNav'
import {
  clearCitationHighlight,
  highlightCitationRange,
  locateRangeByOffset,
  parseCitationRange,
} from '../../utils/kbCitationHighlight'
import { apiRequestBlob, getToken } from '../../api/http'
import { LiveCollabSession, collabLinkText, createCollabYDoc } from './collab/yDocCollab'
import { attachRestoredYjsState, planVersionRestore, type RestoredVersion } from './collab/yDocVersion'
import { isCollabWritable } from './collab/collabOfflineQueue'
import { collabCaretColor } from './collab/collabAwareness'
import CollabDegradeNotice from './collab/CollabDegradeNotice.vue'
import { getCollabDefaultOn, setCollabDefaultOn } from '../../utils/kbCollabPref'
import type { CollabBackpressureMetrics } from './collab/collabBackpressure'
import { useAuthStore } from '../../stores/auth'
import DocAudit from './DocAudit.vue'
import type { Doc as YDoc } from 'yjs'
import type { DocumentFull } from '../../api/documents'
import {
  exportKnowledgeDoc,
  touchView,
  heartbeatPresence,
  listPresence,
  getRelatedDocs,
  listVersionAuthors,
  saveDocAsTemplate,
  getNodeData,
  saveNodeData,
} from '../../api/knowledge'
import * as knowledgeApiV5 from '../../api/knowledge_v5'
import type { PresenceUser } from '../../api/knowledge'
import { friendlyApiMessage } from '../../utils/apiMessage'
import { htmlToMarkdown } from '../../utils/rteExportMd'
import { addHighlight, getDocPolicy, getNeighbors, getReadingState, listDocPresence, putReadingState, type DocPerson } from '../../api/knowledgeExpand'
import { plainSensitiveKinds } from '../../utils/sensitivePlain'
import { recordSave, resetSaveMetrics } from '../../utils/rtePerfMetrics'
import { resetInputLatencyMetrics } from '../../utils/rteInputLatency'
import { createAutoFlush } from '../../utils/rteAutoFlush'
import { clearUnsaved, stashUnsaved, takeUnsaved } from '../../utils/rteCrashRecovery'
import { claimDocTab } from '../../utils/rteExpand'
import { createDraftKeeper, defaultDraftAdapter, evaluateDraft, type RteDraft } from '../../utils/rteDraftStore'
import AppLoading from '../common/AppLoading.vue'
import SaveConflictPanel from './SaveConflictPanel.vue'
import BlockPermissionPanel from './BlockPermissionPanel.vue'
import { readBlockId } from '../../extensions/blockIdentity'
import { setBlockPermissionGuardState } from '../../extensions/blockPermissionGuard'
import { canEditBlockContent, describeBlockPermission, normalizeBlockPermission } from './blockPermission'
import { DATABASE_BLOCK_SYNC_EVENT, type DatabaseBlockSyncDetail } from '../../extensions/databaseBlockEvents'
import { syncLinkedDatabaseBlock, type DatabaseBlockSafeSyncSummary } from '../../extensions/databaseBlockSync'
import { createLiveLinkedDatabaseSync, transactionTouchesLinkedSheet, type LiveLinkedDatabaseSync } from '../../extensions/databaseBlockLiveSync'
import { describeSheetContentConflict } from '../../extensions/databaseBlockSheet'
import { resolveConflictHtml, type BlockConflictChoice, type SaveConflictChoice } from './saveConflict'
import { collapseCrumbs, omitKnownDocs } from '../../utils/kbRound'
import { fillTemplatePlaceholders, findTemplatePlaceholders } from '../../utils/templateFill'
import { formatDateTime } from '../../utils/formatDate'
import { announce } from '../../utils/a11yAnnounce'

const props = defineProps<{
  documentId: string
  projectId: string
  icon?: string
  /** 需要插入正文的编辑器模板 id（从「新建 → 文档」进来时带上）。 */
  editorTemplate?: string
  /** 节点被锁定时文档只读。 */
  locked?: boolean
  /** 目录树里的路径：文档头部面包屑。 */
  breadcrumb?: { id: string; title: string }[]
  /** 目录节点 id：关联推荐按节点查。 */
  nodeId?: string
  viewerCanComment?: boolean
  canEdit?: boolean
  /**
   * 紧凑模式（清单 004 分屏）：隐藏右侧 300px 的大纲/权限侧栏，
   * 正文区独占宽度。两栏并排时那 300px 会把正文挤成一条。
   */
  compact?: boolean
}>()
const emit = defineEmits<{
  back: []
  'open-related': [documentId: string]
  'open-sheet-node': [payload: { nodeId: string; title: string }]
  'open-node': [nodeId: string]
  'title-change': [title: string]
  'icon-change': [icon: string]
  locate: [nodeId: string]
  'editor-template-applied': []
}>()

const doc = ref<DocumentFull | null>(null)
const html = ref('')
/**
 * 上一次服务端认可的正文（块级增量保存的差分基线）。
 * 拿不准时退回整篇保存，不会拿它当权威。
 */
const savedHtml = ref('')
const title = ref('')
const loading = ref(false)
const saving = ref(false)
const dirty = ref(false)
const saveTimer = ref<ReturnType<typeof setTimeout> | null>(null)
const conflictOpen = ref(false)
const conflictMineHtml = ref('')
const conflictTheirsHtml = ref('')
const conflictRemoteVersion = ref<number | undefined>()
const selectedBlockId = ref('')
const selectedBlockPermission = ref('')
const selectedBlockPermHint = ref('')
/** 块尚未落库（文档未保存 / 该块是新插入的）：仍允许选择权限，选后先保存文档再落权限。 */
const selectedBlockPermNeedsSave = ref(false)
/** 条 50：文档内非「跟随文档」的块清单，方便从壳入口跳转。 */
const specialPermissionBlocks = ref<{ id: string; label: string; permission: string }[]>([])

const permSaving = ref(false)
/** 已自动切到「权限」页的块 id，避免同一块反复切页。 */
const lastPermissionTabBlockId = ref('')
const exporting = ref(false)
/** 导入原件（docx / xlsx / pptx / pdf）：文档正文是解析后的可编辑版本，原样预览看原件。 */
const sourceFile = ref<{ path: string; name: string; mime: string; size: number } | null>(null)
const sourcePreviewOpen = ref(false)
const sidebarTab = ref<'outline' | 'permission' | 'tasks' | 'properties' | 'comments' | 'backrefs' | 'network' | 'history' | 'versions' | 'audit' | 'ai'>('outline')
/**
 * 侧栏页签轨道可用性（11 个页签一行放不下）：
 * 鼠标滚轮在轨道上转成横向滚动，两端按是否有余量给渐隐提示，
 * 程序切换页签（如点正文批注跳到「评论」）时把该页签滚进可视区，
 * 否则用户看到的是一个「点不到的页签」。
 */
const sidebarRef = ref<HTMLElement>()
const tabRailEdges = ref<RailEdges>({ left: false, right: false })
let tabRailObserver: ResizeObserver | null = null
/** 已挂上 scroll 监听的轨道元素：el-tabs 可能晚于 onMounted 才渲染，需要幂等挂载。 */
let tabRailBound: HTMLElement | null = null

function tabRailEl(): HTMLElement | null {
  return sidebarRef.value?.querySelector('.el-tabs__nav-scroll') ?? null
}

function syncTabRailEdges() {
  const el = tabRailEl()
  if (!el) return
  tabRailEdges.value = railEdgesOf(el)
}

/**
 * 幂等绑定：找到轨道就挂 scroll 监听（只挂一次），并同步两端状态。
 * 观察的是侧栏容器而不是轨道本身 —— el-tabs 晚于 onMounted 渲染时，
 * 直接观察轨道会拿到 null，首屏永远不出渐隐提示（实测踩过）。
 */
function bindTabRail() {
  const rail = tabRailEl()
  if (rail && rail !== tabRailBound) {
    rail.addEventListener('scroll', syncTabRailEdges, { passive: true })
    tabRailBound = rail
  }
  syncTabRailEdges()
}

/** 当前页签滚进可视区（居中优先，两端夹紧）。 */
function revealActiveTab() {
  const rail = tabRailEl()
  if (!rail) return
  const item = rail.querySelector<HTMLElement>('.el-tabs__item.is-active')
  if (!item) return
  const max = Math.max(0, rail.scrollWidth - rail.clientWidth)
  const next = revealScrollLeft(item.offsetLeft, item.offsetWidth, rail.scrollLeft, rail.clientWidth, max)
  if (next !== rail.scrollLeft) rail.scrollLeft = next
  syncTabRailEdges()
}

function onTabRailWheel(e: WheelEvent) {
  const el = tabRailEl()
  if (!el) return
  const result = handleRailWheel(el, e.deltaX, e.deltaY)
  if (!result.handled) return
  e.preventDefault()
  el.scrollLeft = result.scrollLeft
  syncTabRailEdges()
}

watch(sidebarTab, () => {
  void nextTick(revealActiveTab)
})

/**
 * 侧栏（含 el-tabs）由 `v-else` 挂在 doc 上：文档加载完成前轨道根本不存在，
 * onMounted 里的 nextTick 只能拿到 null。所以首次挂载要等 doc 出现，
 * 否则首屏没有两端渐隐提示，要等用户第一次滚动才「突然」出现（实测踩过）。
 */
watch(
  () => !!doc.value,
  (has) => {
    if (has) void nextTick(bindTabRail)
  },
  { immediate: true },
)
const shareVisible = ref(false)
const minutesVisible = ref(false)
/** 协同编辑：开启后走正文 Yjs（A2a WebSocket），关掉后回到单人 HTTP 保存。 */
const collabOn = ref(getCollabDefaultOn())
/** 正文 Yjs 协同会话。旧 HTML 级 crdtDoc 旁路已只读，本按钮不再调用它。 */
const liveSession = ref<LiveCollabSession | null>(null)
const liveYDoc = shallowRef<YDoc | null>(null)
/** 协同进房后的可写状态：浏览者为 false，编辑器强制只读。 */
const collabWritable = ref(true)
/**
 * 协同背压降级状态（清单 40）：网络拥塞时降为低频批量推送，
 * 这里只做非阻塞提示，不打断编辑。
 */
const collabDegraded = ref(false)
/** 协同断线重试时的人话，连上后清空。 */
const collabLinkNote = ref('')
const collabDegradeReason = ref('')
const collabRecovered = ref(false)
const collabBackpressureMetrics = ref<CollabBackpressureMetrics | null>(null)
const permissionActor = computed(() => ({
  canWrite: !props.locked && collabWritable.value,
  role: liveSession.value?.role || (props.locked ? 'viewer' : 'owner'),
}))
const selectedBlockLocked = computed(() =>
  Boolean(selectedBlockId.value) &&
  !canEditBlockContent(selectedBlockPermission.value, permissionActor.value.role, permissionActor.value.canWrite),
)
const authStore = useAuthStore()
const collabUser = computed(() => {
  const user = authStore.user
  const name = (user?.displayName || user?.email || '协作者').trim() || '协作者'
  const id = user?.id || 'anon'
  return { name, color: collabCaretColor(id), id }
})
/** 切换协同时重挂编辑器，以便按需接入 Collaboration 扩展。 */
const editorSessionKey = ref(0)
const draftKeeper = createDraftKeeper(defaultDraftAdapter())
const draftKey = () => `doc:${props.documentId}`
const draftOffer = ref<RteDraft | null>(null)
const policyFrozen = ref(false)
const policyVisible = ref(false)
const readingNote = ref('')
const neighborPrev = ref('')
const commentComposerDisabled = computed(() => props.canEdit === false && props.viewerCanComment !== true)
const watchingDoc = ref(false)
const neighborNext = ref('')
const siblingList = ref<{ id: string; title: string; nodeType: string }[]>([])
const otherTabOpen = ref(false)
const tabSession = typeof sessionStorage === 'undefined' ? '' : sessionStorage.getItem('mm.tab') || `${Date.now()}`
if (typeof sessionStorage !== 'undefined' && !sessionStorage.getItem('mm.tab')) sessionStorage.setItem('mm.tab', tabSession)
const presence = ref<PresenceUser[]>([])
const docPeople = ref<DocPerson[]>([])
/**
 * 文档成员名单（@ 提及范围）。
 * 飞书只在文档成员里给 @ 候选；这里取项目知识库成员，接口失败时留空表示不额外限制。
 */
const mentionMemberIds = ref<string[]>([])

async function loadMentionMemberIds() {
  const projectId = props.projectId
  if (!projectId) return
  try {
    const members = await listSpaceMembers(projectId)
    mentionMemberIds.value = members
      .map((m) => String(m.userId || '').trim())
      .filter((id) => id)
  } catch {
    mentionMemberIds.value = []
  }
}
const quote = ref('')
/** 划线区间：正文字符偏移（041）。 */
const anchorFrom = ref(-1)
const anchorTo = ref(-1)
const editorRef = ref<InstanceType<typeof RichTextEditor>>()
/** 反向引用面板：多维表格引用需要知识库节点 ID（关联文档字段存的是节点 ID）。 */
const appliedTemplate = ref('')
/** 专注模式：隐藏侧栏与头部，只留正文。 */
const focusMode = ref(false)
/** 关联推荐（064）。 */
const relatedDocs = ref<import('../../api/knowledge').KnowledgeSearchHit[]>([])
const relatedLoading = ref(false)
/** 最后编辑人（081/052）。 */
const lastEditor = ref('')
/** 正文待办块（045）。 */
const tasks = ref<knowledgeApiV5.DocTask[]>([])
/** 正文标题层级（051 目录块 / 046 大纲）。 */
const outlineItems = ref<knowledgeApiV5.OutlineItem[]>([])
let presenceTimer: ReturnType<typeof setInterval> | null = null
let liveSheetSync: LiveLinkedDatabaseSync | null = null
let boundLiveSheetEditor: { on?: (ev: string, fn: (payload: { transaction: { docChanged?: boolean; before?: unknown; doc?: unknown } }) => void) => void; off?: (ev: string, fn: (payload: { transaction: { docChanged?: boolean; before?: unknown; doc?: unknown } }) => void) => void } | null = null

function editorForSheetSync() {
  const inst = editorRef.value as unknown as {
    editor?: Parameters<typeof syncLinkedDatabaseBlock>[0]
  } | null
  return inst?.editor
}

function onWindowFocusProbe() {
  void probeLinkedSheets()
}

function describeSafeSyncToast(summary: DatabaseBlockSafeSyncSummary): string | null {
  if (!summary.pulled && !summary.pushed && !summary.merged) return null
  const parts: string[] = []
  if (summary.pulled) parts.push(`已自动拉取 ${summary.pulled} 张树上有更新的表`)
  if (summary.pushed) parts.push(`已自动写回 ${summary.pushed} 张仅内嵌改过的表`)
  if (summary.merged) parts.push(`已自动合并 ${summary.merged} 张不相交改动的表`)
  return `${parts.join('，')}。相交冲突仍需确认，不是实时双向同步。`
}

function onEditorSheetTransaction(payload: { transaction: { docChanged?: boolean; before?: unknown; doc?: unknown } }) {
  if (transactionTouchesLinkedSheet(payload.transaction)) liveSheetSync?.notifyLocalChange()
}

function bindLiveSheetEditor(editor: typeof boundLiveSheetEditor) {
  if (boundLiveSheetEditor && boundLiveSheetEditor !== editor) {
    boundLiveSheetEditor.off?.('transaction', onEditorSheetTransaction)
    boundLiveSheetEditor = null
  }
  if (!editor?.on || boundLiveSheetEditor === editor) return
  editor.on('transaction', onEditorSheetTransaction)
  boundLiveSheetEditor = editor
}

function unbindLiveSheetEditor() {
  boundLiveSheetEditor?.off?.('transaction', onEditorSheetTransaction)
  boundLiveSheetEditor = null
}

function ensureLiveSheetSync() {
  if (!liveSheetSync) {
    liveSheetSync = createLiveLinkedDatabaseSync({
      getEditor: () => editorForSheetSync(),
      projectId: () => props.projectId,
      io: { load: getNodeData, save: saveNodeData },
      canWrite: () => permissionActor.value.canWrite,
    })
    liveSheetSync.arm()
  }
  const editor = editorForSheetSync()
  if (editor) bindLiveSheetEditor(editor as typeof boundLiveSheetEditor)
  return liveSheetSync
}

async function probeLinkedSheets() {
  const editor = editorForSheetSync()
  if (!editor || !props.projectId) return
  try {
    const summary = await ensureLiveSheetSync().tick()
    const message = summary ? describeSafeSyncToast(summary) : null
    if (message) ElMessage.success(message)
  } catch {
    // 对照失败不打断编辑；状态保持上次结果或尚未对照。
  }
}

const panelId = computed(() => `doc:${props.documentId}`)

/**
 * 页面设置（大小 / 页边距 / 页眉页脚）。
 *
 * 知识库文档页不托管 documentStore，设置必须写回文档自身的 current_data，
 * 否则会写进一个没人持有的 store，刷新即丢（页面设置“点了没反应”的根因）。
 */
const panelSettings = ref<PanelSettingsMaps>({})
const panelSettingsDirty = ref(false)

function markPanelSettingsDirty() {
  panelSettingsDirty.value = true
  scheduleSave()
}

const panelSettingsBridge: PanelSettingsBridge = {
  pageSizeMap: () => panelSettings.value.pageSizeByPanelId,
  pageMarginMap: () => panelSettings.value.pageMarginByPanelId,
  chromeMap: () => panelSettings.value.pageChromeByPanelId,
  setPageSize: (id, size) => {
    panelSettings.value = writePanelPageSize(panelSettings.value, id, size)
    markPanelSettingsDirty()
  },
  setPageMargin: (id, margin, pageIsPaper) => {
    panelSettings.value = writePanelPageMargin(panelSettings.value, id, margin, pageIsPaper)
    markPanelSettingsDirty()
  },
  setChrome: (id, chrome) => {
    panelSettings.value = writePanelPageChrome(panelSettings.value, id, chrome)
    markPanelSettingsDirty()
  },
}
/** 面包屑去掉最后一级：右侧已经有大标题，重复显示没有意义。 */
const crumbTrail = computed(() => {
  const list = props.breadcrumb ?? []
  const trail = list.length > 1 ? list.slice(0, -1) : []
  return collapseCrumbs(trail)
})
const backrefDocIds = ref<string[]>([])
const visibleRelated = computed(() => omitKnownDocs(relatedDocs.value, backrefDocIds.value))

function refillPlaceholders() {
  const pending = findTemplatePlaceholders(html.value)
  if (!pending.length) {
    ElMessage.info('正文里没有还没填的占位符')
    return
  }
  const next = fillTemplatePlaceholders(html.value, {
    title: title.value,
    author: authStore.user?.displayName || '',
  })
  if (next === html.value) {
    ElMessage.info('正文里没有还没填的占位符')
    return
  }
  html.value = next
  dirty.value = true
  ElMessage.success(`已填入 ${pending.join('、')}`)
}
/** 正文里还剩的占位符；一个都没有时，「填入占位」入口整块隐藏。 */
const pendingPlaceholders = computed(() => findTemplatePlaceholders(html.value))
/** 阅读位置记忆作用域：同一篇文档下次打开回到上次滚动的地方。 */
const scrollMemoryKey = computed(() => `doc:${props.documentId}`)
const route = useRoute()
const router = useRouter()
const commentFocus = computed(() => String(router.currentRoute.value.query.comment || ''))
const focusBlockId = computed(() => String(router.currentRoute.value.query.block || '').trim())
const focusQuote = computed(() => String(router.currentRoute.value.query.quote || '').trim())
// 条 062：引用精确到字符区间（?from=&to=，来自 KnowledgeCitation.start/end）
const focusRange = computed(() =>
  parseCitationRange(router.currentRoute.value.query.from, router.currentRoute.value.query.to),
)

function focusQueryBlock() {
  const id = focusBlockId.value
  const quote = focusQuote.value
  // 条 062：有字符区间时优先做「精确到句」的高亮。
  // 块级高亮在长段落里等于没定位 —— 用户看不出到底引了哪一句。
  if (focusRange.value && tryFocusCitationRange(focusRange.value, quote)) return
  if (!id && !quote) return
  const tryFocus = (attempt = 0) => {
    let el: HTMLElement | null = null
    if (id) el = document.querySelector(`[data-block-id="${CSS.escape(id)}"]`) as HTMLElement | null
    if (!el && quote) {
      const nodes = Array.from(document.querySelectorAll('.ProseMirror [data-block-id], .doc-body [data-block-id], .editor-content [data-block-id]')) as HTMLElement[]
      el = nodes.find((n) => (n.textContent || '').includes(quote)) || null
      if (!el) {
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        let node: Node | null = walker.nextNode()
        while (node) {
          if ((node.textContent || '').includes(quote)) {
            el = (node.parentElement as HTMLElement | null)
            break
          }
          node = walker.nextNode()
        }
      }
    }
    if (el) {
      scrollWithinContainer(el, 'center', 'smooth')
      el.classList.add('is-ask-focus')
      window.setTimeout(() => el.classList.remove('is-ask-focus'), 2400)
      return
    }
    if (attempt < 12) window.setTimeout(() => tryFocus(attempt + 1), 200)
  }
  tryFocus()
}

/**
 * 条 062：按字符区间高亮引用。
 *
 * 偏移来自后端对「正文纯文本」的计算，而 DOM 里的文本节点串可能与它
 * 不完全一致（列表 / 表格会多出空白）。所以：
 *   - 有 quote 时校验定位结果是否真的包含它（防偏到别处）；
 *   - 校验不过就放弃，让调用方退回块级定位 —— 绝不高亮错的地方。
 *
 * @returns 是否已成功高亮
 */
function tryFocusCitationRange(range: { start: number; end: number }, quote: string): boolean {
  const root =
    (document.querySelector('.doc-view__editor .ProseMirror') as HTMLElement | null) ??
    (document.querySelector('.doc-view__readonly') as HTMLElement | null)
  if (!root) return false
  const domRange = locateRangeByOffset(root, range.start, range.end)
  if (!domRange) return false
  if (quote && quote.length >= 4) {
    const located = domRange.toString()
    const head = quote.slice(0, 12)
    // 定位串应包含 quote 的开头（或 quote 包含定位串），否则视为偏了。
    if (!located.includes(head) && !quote.includes(located.slice(0, 12))) return false
  }
  const precise = highlightCitationRange(domRange)
  if (!precise) {
    // 浏览器不支持 Highlight API：至少把视线带到正确位置，仍算成功定位。
    return true
  }
  window.setTimeout(clearCitationHighlight, 4000)
  return true
}

watch(commentFocus, (id) => {
  if (id) sidebarTab.value = 'comments'
}, { immediate: true })

async function offerLocalDraft() {
  draftOffer.value = null
  const current = doc.value
  if (!current) return
  try {
    const draft = await draftKeeper.read(draftKey())
    const verdict = evaluateDraft(draft, { html: html.value, saveVersion: current.saveVersion })
    if (verdict === 'restore') draftOffer.value = draft ?? null
    else if (verdict === 'stale') await draftKeeper.clear(draftKey())
  } catch {
    draftOffer.value = null
  }
}

function restoreLocalDraft() {
  const draft = draftOffer.value
  if (!draft) return
  draftOffer.value = null
  html.value = draft.html
  dirty.value = true
  editorSessionKey.value += 1
  scheduleSave()
}

function discardLocalDraft() {
  draftOffer.value = null
  void draftKeeper.clear(draftKey())
}

async function requestAccess() {
  if (!props.projectId || !props.documentId) {
    ElMessage.warning('缺少项目或文档，无法申请权限')
    return
  }
  try {
    await requestDocumentAccess(props.projectId, props.documentId)
    ElMessage.success('已提交访问申请，等待管理员处理')
  } catch (err) {
    ElMessage.error(`申请失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function toggleDocWatch() {
  if (!props.projectId || !props.documentId) return
  try {
    if (watchingDoc.value) {
      await unwatchDocument(props.projectId, props.documentId)
      watchingDoc.value = false
      ElMessage.success('已取消订阅')
    } else {
      await watchDocument(props.projectId, props.documentId)
      watchingDoc.value = true
      ElMessage.success('已订阅文档变更')
    }
  } catch (err) {
    ElMessage.error(`订阅失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function loadNeighbors() {
  neighborPrev.value = ''
  neighborNext.value = ''
  siblingList.value = []
  watchingDoc.value = false
  if (!props.projectId || !props.nodeId) return
  if (props.documentId) {
    try {
      const rows = await listDocWatches(props.projectId)
      watchingDoc.value = rows.some((r) => r.docId === props.documentId)
    } catch { /* ignore */ }
  }
  try {
    const row = await getNeighbors(props.projectId, props.nodeId)
    const nav = neighborsForSurface('doc', row.prevId || '', row.nextId || '')
    neighborPrev.value = nav.prevId
    neighborNext.value = nav.nextId
    siblingList.value = Array.isArray(row.siblings) ? row.siblings : []
  } catch {
    neighborPrev.value = ''
    siblingList.value = []
  }
}

async function saveHighlight() {
  const text = quote.value.trim()
  if (!text || !props.projectId) return
  try {
    await addHighlight(props.projectId, props.documentId, text, anchorFrom.value, Math.max(anchorFrom.value, anchorTo.value))
    ElMessage.success('已保存为个人划线')
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '划线保存失败'))
  }
}

async function loadExpandState() {
  policyFrozen.value = false
  readingNote.value = ''
  const current = doc.value
  if (!current || !props.projectId) return
  try {
    const [policy, reading] = await Promise.all([
      getDocPolicy(props.projectId, props.documentId),
      getReadingState(props.projectId, props.documentId),
    ])
    policyFrozen.value = !!policy.frozen
    if (reading.seenVersion > 0 && reading.seenVersion < current.saveVersion) {
      readingNote.value = `自版本 ${reading.seenVersion} 以来有新改动（当前 ${current.saveVersion}）`
    }
  } catch {
    policyFrozen.value = false
  }
}

function dismissReadingNote() {
  const current = doc.value
  readingNote.value = ''
  if (!current || !props.projectId) return
  void putReadingState(props.projectId, props.documentId, {
    anchor: '',
    seenVersion: current.saveVersion,
    readLater: false,
  }).catch(() => undefined)
}

/** 读导入原件信息：只有 docx / xlsx / pptx / pdf 需要原样预览。 */
function readSourceFile(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  const path = typeof item.path === 'string' ? item.path : ''
  if (!/^\/media\/[0-9a-zA-Z-]+$/.test(path)) return null
  const name = typeof item.name === 'string' ? item.name : ''
  const mime = typeof item.mime === 'string' ? item.mime : ''
  const size = typeof item.size === 'number' ? item.size : 0
  return { path, name, mime, size }
}

async function load() {
  loading.value = true
  // 关键路径指标会话：一次打开 = 一个会话（清单 v6 #86）
  startPerfSession()
  resetSaveMetrics()
  resetInputLatencyMetrics()
  try {
    doc.value = await getDocument(props.documentId)
    const data = doc.value.currentData as { html?: string; sourceFile?: unknown }
    html.value = data.html ?? ''
    // 正文到手：后面「可编辑」耗时的起点参照。
    markPerfStage('contentReady')
    // 上一次服务端认可的正文快照：块级增量保存以它为基线做差分。
    savedHtml.value = html.value
    sourceFile.value = readSourceFile(data.sourceFile)
    panelSettings.value = panelSettingsMaps(doc.value.currentData)
    panelSettingsDirty.value = false
    title.value = doc.value.title
    dirty.value = false
    void loadExpandState()
    void loadNeighbors()
    void offerLocalDraft()
    void applyEditorTemplate()
    // 最近浏览：飞书知识库首页有「最近浏览」入口。
    void touchView(props.documentId).catch(() => undefined)
    void loadLastEditor()
    void loadRelated()
    void loadTasks()
    void loadOutline()
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '加载文档失败'))
  } finally {
    loading.value = false
    await nextTick()
    markPerfStage('firstPaint')
    void probeLinkedSheets()
    // 首次打开带 block / quote 的链接时，参数 watch 不会触发，这里补一次定位。
    if (focusRange.value || focusBlockId.value || focusQuote.value) focusQueryBlock()
  }
}

/** 最后编辑人：从版本作者表里取最近一次保存的人。 */
async function loadLastEditor() {
  try {
    const names = await listVersionAuthors(props.documentId)
    const entries = Object.entries(names)
    if (entries.length) {
      lastEditor.value = entries[entries.length - 1][1]
    }
  } catch {
    lastEditor.value = ''
  }
}

function onHtml(next: string) {
  html.value = next
  if (liveSession.value) {
    liveSession.value.noteHtml(next)
    dirty.value = true
    // 实时协同下 current_data 由服务端随 Yjs 增量双写，避免和 HTTP 保存抢同一把版本锁。
    // 单人编辑仍走下面的 scheduleSave，保存管线没有关掉。
    return
  }
  dirty.value = true
  if (doc.value) draftKeeper.queue(draftKey(), next, doc.value.saveVersion)
  scheduleSave()
}

/** 插入 AI 续写建议。 */
function insertSuggestion(text: string) {
  const inst = editorRef.value as unknown as {
    editor?: { commands?: { insertContent?: (content: string) => boolean } }
  } | null
  const inserted = inst?.editor?.commands?.insertContent?.(text)
  if (!inserted) {
    html.value = `${html.value}${text}`
    dirty.value = true
    scheduleSave()
  }
}

/** 撤回 AI 改写后重新读取正文：服务端已用快照覆盖 current_data。 */
async function reloadAfterAiRevert() {
  await load()
}

function stopLiveCollab() {
  liveSession.value?.stop()
  liveSession.value = null
  liveYDoc.value?.destroy()
  liveYDoc.value = null
  collabWritable.value = true
  collabDegraded.value = false
  collabDegradeReason.value = ''
  collabRecovered.value = false
  collabBackpressureMetrics.value = null
  collabLinkNote.value = ''
  if (collabOn.value) editorSessionKey.value += 1
  collabOn.value = false
}

/** 开启 / 关闭正文 Yjs 协同（编辑模式之一）。关闭后走单人保存，不再写 doc_crdt_updates。 */
async function toggleCollab() {
  if (collabOn.value) {
    stopLiveCollab()
    setCollabDefaultOn(false)
    ElMessage.info('已退出协同模式')
    return
  }
  const token = getToken()
  if (!token) {
    ElMessage.error('登录已失效，无法开启协同')
    return
  }
  const started = await startLiveCollab(token, createCollabYDoc())
  if (started) {
    setCollabDefaultOn(true)
    ElMessage.success(collabWritable.value ? '已进入协同模式' : '已进入只读协同模式')
  } else {
    ElMessage.error('协同模式开启失败')
  }
}

/** 挂上协同会话。恢复历史版本时必须用新的 Y.Doc，不能把旧快照 apply 到已经超前的文档上。 */
async function startLiveCollab(token: string, ydoc: YDoc): Promise<boolean> {
  const session = new LiveCollabSession({
    documentId: props.documentId,
    token,
    // 用一次性票据握手，避免把 JWT 写进 WebSocket 的 query（日志会留痕）。
    ticketProvider: async () => (await requestCollabTicket(props.documentId)).ticket,
    ydoc,
    htmlProvider: () => html.value,
    onLink: (info) => {
      collabLinkNote.value = collabLinkText(info)
    },
    onError: (err) => {
      // 权限收回走 onRevoked / hello，不要提示「继续本地编辑」。
      if (err && /read-only|access revoked/i.test(String(err.message || ''))) {
        collabWritable.value = false
        return
      }
      ElMessage.warning('协同同步暂时不可用，已继续本地编辑')
    },
    onHello: (info) => {
      const writable = isCollabWritable(info)
      const changed = collabWritable.value !== writable
      collabWritable.value = writable
      // 协同握手完成 = 协同就绪（清单 v6 #86）
      markPerfStage('collabReady')
      if (changed && !writable) {
        ElMessage.info('当前是只读协同，无法编辑正文')
      }
    },
    onRevoked: (info) => {
      collabWritable.value = isCollabWritable(info)
      ElMessage.info('写权限已收回，已改为只读')
    },
    onPresence: (users) => {
      if (Array.isArray(users)) presence.value = users as PresenceUser[]
    },
    // 背压降级 / 恢复：非阻塞提示，编辑不中断。
    onBackpressure: (notice) => {
      collabDegraded.value = notice.degraded
      collabDegradeReason.value = notice.reason || ''
      collabBackpressureMetrics.value = notice.metrics || null
      if (!notice.degraded) collabRecovered.value = true
    },
    user: collabUser.value,
  })
  try {
    await session.start()
    liveYDoc.value = ydoc
    liveSession.value = session
    collabWritable.value = isCollabWritable({ canWrite: session.canWrite, role: session.role })
    collabOn.value = true
    editorSessionKey.value += 1
    return true
  } catch {
    session.stop()
    ydoc.destroy()
    return false
  }
}

/**
 * 插入「新建」时选的模板：模板是 TipTap JSON，只能由编辑器自己插入并序列化，
 * 所以等编辑器就绪后调 insertDocTemplate，再把序列化出的 HTML 存回文档。
 */
async function applyEditorTemplate() {
  const id = props.editorTemplate
  if (!id || !doc.value || appliedTemplate.value === id) return
  appliedTemplate.value = id
  await nextTick()
  type EditorInstance = {
    editor?: { getHTML: () => string }
    insertDocTemplate?: (templateId: string) => void
  }
  let inst: EditorInstance | null = null
  for (let i = 0; i < 40; i++) {
    inst = editorRef.value as unknown as EditorInstance | null
    if (inst?.editor) break
    await new Promise((r) => setTimeout(r, 50))
  }
  if (!inst?.editor || !inst.insertDocTemplate) return
  inst.insertDocTemplate(id)
  onHtml(inst.editor.getHTML())
  emit('editor-template-applied')
}

/** 点击 @ 文档 mention 节点跳转到目标文档。 */
function onEditorClick(e: MouseEvent) {
  refreshSelectedBlock(e)
  const target = e.target as HTMLElement
  const mention = target.closest('.rte-mention[data-type="mention"]') as HTMLElement | null
  if (mention) {
    const docId = mention.getAttribute('data-id')
    if (docId && /^[0-9a-fA-F-]{36}$/.test(docId)) {
      e.preventDefault()
      emit('back')
      void router.push({
        name: 'knowledge-doc',
        params: { projectId: props.projectId, documentId: docId },
        query: route.query,
      })
    }
    return
  }
  const embed = target.closest('.rte-canvas-embed[data-type="canvasEmbed"]') as HTMLElement | null
  if (embed) {
    const docId = embed.getAttribute('data-doc-id')
    if (docId) {
      e.preventDefault()
      emit('back')
      void router.push({
        name: 'node-graph',
        params: { projectId: props.projectId, canvasId: docId },
      })
    }
    return
  }
  const sheet = target.closest('[data-type="database-block"], [data-type="databaseBlock"]') as HTMLElement | null
  if (sheet) {
    const nodeId = (sheet.getAttribute('data-sheet-node-id') || '').trim()
    if (nodeId) {
      e.preventDefault()
      emit('open-sheet-node', {
        nodeId,
        title: (sheet.getAttribute('data-title') || '').trim() || '多维表格',
      })
    }
  }
}


function refreshSelectedBlock(e?: Event) {
  const inst = editorRef.value as unknown as {
    editor?: { state?: { selection?: any; doc?: any } }
  } | null
  const sel = inst?.editor?.state?.selection
  const doc = inst?.editor?.state?.doc
  let id = ''
  if (e?.target instanceof Element) {
    const host = e.target.closest('[data-block-id]') as HTMLElement | null
    if (host) id = (host.getAttribute('data-block-id') || '').trim()
  }
  if (sel && doc) {
    const node = typeof sel.node === 'object' ? sel.node : null
    if (node) id = readBlockId(node) || ''
    if (!id && sel.$from) {
      for (let depth = sel.$from.depth; depth > 0; depth -= 1) {
        const got = readBlockId(sel.$from.node(depth))
        if (got) {
          id = got
          break
        }
      }
    }
  }
  if (id !== selectedBlockId.value) {
    selectedBlockId.value = id
    selectedBlockPermission.value = ''
    selectedBlockPermHint.value = ''
    selectedBlockPermNeedsSave.value = false
    if (id) {
      void loadBlockPermission(id)
      // 不再「选中任何块就跳权限页」：新建/刚落笔的块还没落库，
      // 一律跳到权限页只会看到「该块还没有保存」，把正在读的评论/大纲顶掉。
      // 改为在 loadBlockPermission 里确认「这个块确实设过块级权限」后再跳。
    } else {
      lastPermissionTabBlockId.value = ''
    }
  }
}

async function loadBlockPermission(blockId: string) {
  try {
    const row = await getDocumentBlock(props.documentId, blockId)
    if (selectedBlockId.value !== blockId) return
    selectedBlockPermission.value = row.permission || ''
    selectedBlockPermHint.value = ''
    selectedBlockPermNeedsSave.value = false
    // 只有设过块级权限的块才自动露出「权限」页：否则每选一个普通段落都跳页。
    if (row.permission && lastPermissionTabBlockId.value !== blockId) {
      lastPermissionTabBlockId.value = blockId
      sidebarTab.value = 'permission'
    }
  } catch (err: unknown) {
    if (selectedBlockId.value !== blockId) return
    const status = (err as { status?: number }).status
    if (status === 404) {
      // 块还没落库：不是「不可用」，而是「先保存再设置」。
      selectedBlockPermNeedsSave.value = true
      selectedBlockPermHint.value = ''
    } else {
      selectedBlockPermNeedsSave.value = false
      selectedBlockPermHint.value = '无法读取块级权限'
    }
  }
}


let boundSelectionEditor: { on?: (ev: string, fn: () => void) => void; off?: (ev: string, fn: () => void) => void } | null = null

function onEditorSelectionUpdate() {
  refreshSelectedBlock()
}

function bindEditorSelection(editor: typeof boundSelectionEditor) {
  if (boundSelectionEditor && boundSelectionEditor !== editor) {
    boundSelectionEditor.off?.('selectionUpdate', onEditorSelectionUpdate)
    boundSelectionEditor = null
  }
  if (!editor?.on || boundSelectionEditor === editor) return
  editor.on('selectionUpdate', onEditorSelectionUpdate)
  boundSelectionEditor = editor
}

function unbindEditorSelection() {
  boundSelectionEditor?.off?.('selectionUpdate', onEditorSelectionUpdate)
  boundSelectionEditor = null
}

async function refreshBlockPermissionGuard(attempt = 0) {
  const inst = editorRef.value as unknown as {
    editor?: Parameters<typeof setBlockPermissionGuardState>[0]
  } | null
  const editor = inst?.editor
  if (!editor) {
    if (attempt < 8) window.setTimeout(() => void refreshBlockPermissionGuard(attempt + 1), 80)
    return
  }
  bindEditorSelection(editor as typeof boundSelectionEditor)
  const actor = permissionActor.value
  try {
    const rows = await listDocumentBlocks(props.documentId)
    const permissions: Record<string, string> = {}
    for (const row of rows) {
      if (row.id) permissions[row.id] = row.permission || ''
    }
    setBlockPermissionGuardState(editor, {
      role: actor.role,
      canWrite: actor.canWrite,
      permissions,
    })
    specialPermissionBlocks.value = rows
      .filter((row) => normalizeBlockPermission(row.permission || '') !== '')
      .map((row) => ({
        id: row.id,
        label: (row.contentText || '').trim().slice(0, 40) || row.blockType || row.id.slice(0, 8),
        permission: normalizeBlockPermission(row.permission || ''),
      }))
  } catch {
    setBlockPermissionGuardState(editor, {
      role: actor.role,
      canWrite: actor.canWrite,
    })
  }
}



function focusSpecialPermissionBlock(blockId: string) {
  selectedBlockId.value = blockId
  selectedBlockPermission.value = ''
  selectedBlockPermHint.value = ''
  selectedBlockPermNeedsSave.value = false
  lastPermissionTabBlockId.value = blockId
  sidebarTab.value = 'permission'
  void loadBlockPermission(blockId)
}

async function onBlockPermissionChange(permission: string) {
  const blockId = selectedBlockId.value
  if (!blockId) return
  permSaving.value = true
  try {
    // 块还没落库（文档未保存）→ 先保存文档让块入库，再落权限，避免用户被死锁。
    if (selectedBlockPermNeedsSave.value) {
      const ok = await save()
      if (!ok) {
        if (!doc.value) ElMessage.error('文档尚未加载完成，无法设置块级权限')
        return
      }
      if (selectedBlockId.value !== blockId) return
      // 重新读一次：确认该块已落库。
      try {
        const row = await getDocumentBlock(props.documentId, blockId)
        selectedBlockPermission.value = row.permission || ''
        selectedBlockPermNeedsSave.value = false
      } catch {
        selectedBlockPermNeedsSave.value = true
        ElMessage.error('该块在当前文档中不存在，保存后仍无法设置权限')
        return
      }
    }
    const row = await updateBlockPermission(props.documentId, blockId, permission)
    if (selectedBlockId.value === blockId) {
      selectedBlockPermission.value = row.permission || permission
      selectedBlockPermHint.value = ''
      selectedBlockPermNeedsSave.value = false
    }
    await refreshBlockPermissionGuard()
    ElMessage.success('块级权限已更新')
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '设置块级权限失败'))
  } finally {
    permSaving.value = false
  }
}

/** 划线评论：记录选中的文本与字符区间，作为评论引用与跳转锚点。 */
function onSelectionChange(e?: Event) {
  refreshSelectedBlock(e)

  const selection = window.getSelection()
  const text = selection?.toString().trim() ?? ''
  if (text.length < 2 || text.length > 500) {
    quote.value = ''
    anchorFrom.value = -1
    anchorTo.value = -1
    return
  }
  quote.value = text
  const inst = editorRef.value as unknown as {
    editor?: { state?: { selection?: { from?: number; to?: number } } }
  } | null
  const sel = inst?.editor?.state?.selection
  if (sel && typeof sel.from === 'number' && typeof sel.to === 'number') {
    anchorFrom.value = sel.from
    anchorTo.value = sel.to
  } else {
    anchorFrom.value = -1
    anchorTo.value = -1
  }
}

/** 在线协作：定时上报心跳并刷新协作者列表。 */
async function syncPresence() {
  try {
    await heartbeatPresence(props.documentId, dirty.value, currentCursor())
    presence.value = await listPresence(props.documentId)
  } catch {
    /* 心跳失败不打扰用户 */
  }
  if (!props.projectId) return
  try {
    docPeople.value = await listDocPresence(props.projectId, props.documentId)
  } catch {
    docPeople.value = []
  }
}

/** 当前光标位置（077）：标题文本 + 段落偏移，用于「跳到 TA 的位置」。 */
function currentCursor() {
  const inst = editorRef.value as unknown as {
    editor?: { state?: { selection?: { $from?: { parent?: { textContent?: string } }; from?: number } } }
  } | null
  const sel = inst?.editor?.state?.selection
  if (!sel?.$from) return ''
  const text = sel.$from.parent?.textContent ?? ''
  return `${text.slice(0, 40)}@${sel.from ?? 0}`
}

/** 当前段落文本：写作补全的上下文。 */
function currentParagraph(): string {
  const inst = editorRef.value as unknown as {
    editor?: { state?: { selection?: { $from?: { parent?: { textContent?: string } } } } }
  } | null
  return inst?.editor?.state?.selection?.$from?.parent?.textContent ?? ''
}

/** 待办块（045）。 */
async function loadTasks() {
  try {
    tasks.value = await knowledgeApiV5.getDocTasks(props.documentId)
  } catch {
    tasks.value = []
  }
}

async function toggleTask(task: knowledgeApiV5.DocTask) {
  await knowledgeApiV5.toggleDocTask(props.documentId, task.index, !task.checked)
  await loadTasks()
}

/** 标题层级（051/046）。 */
async function loadOutline() {
  try {
    outlineItems.value = await knowledgeApiV5.getDocOutline(props.documentId)
  } catch {
    outlineItems.value = []
  }
}

/** 插入目录块（051）：优先走 TocBlock，点击条目按块身份跳转。 */
function insertToc() {
  type TocEditor = {
    editor?: {
      commands?: { insertToc?: () => boolean }
      getHTML?: () => string
    }
  }
  const inst = editorRef.value as unknown as TocEditor | null
  if (inst?.editor?.commands?.insertToc?.()) {
    const next = inst.editor.getHTML?.()
    if (next) onHtml(next)
    ElMessage.success('目录已插入')
    return
  }
  const items = outlineItems.value.filter((item) => item.text)
  if (!items.length) {
    ElMessage.warning('正文还没有标题，先加几个标题再插入目录')
    return
  }
  const list = items
    .map((item) => {
      const block = (item as { blockId?: string }).blockId
      const idAttr = block ? ` data-block-id="${block}"` : ''
      return `<li class="rte-toc-item" style="margin-left:${(item.level - 1) * 16}px"${idAttr}>${item.text}</li>`
    })
    .join('')
  const block = `<nav data-type="toc" class="rte-toc"><div class="rte-toc-title">目录</div><ul>${list}</ul></nav>`
  const next = /data-type="toc"/.test(html.value)
    ? html.value.replace(/<nav[^>]*data-type="toc"[\s\S]*?<\/nav>/, block)
    : `${html.value}${block}`
  onHtml(next)
  ElMessage.success('目录已插入')
}

/** 导出 PDF（093）：用 html2canvas 渲染正文，jspdf 分页输出。 */
async function exportPdf() {
  if (exporting.value) return
  exporting.value = true
  try {
    const root = document.querySelector('.doc-view__editor .ProseMirror') as HTMLElement | null
    if (!root) throw new Error('正文未渲染')
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import('html2canvas'),
      import('jspdf'),
    ])
    const canvas = await html2canvas(root, { scale: 2, backgroundColor: '#ffffff' })
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' })
    const pageWidth = pdf.internal.pageSize.getWidth()
    const pageHeight = pdf.internal.pageSize.getHeight()
    const ratio = canvas.height / canvas.width
    const imgHeight = pageWidth * ratio
    let remaining = imgHeight
    let position = 0
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, position, pageWidth, imgHeight)
    remaining -= pageHeight
    while (remaining > 0) {
      position -= pageHeight
      pdf.addPage()
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, position, pageWidth, imgHeight)
      remaining -= pageHeight
    }
    pdf.save(`${title.value || 'document'}.pdf`)
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '导出 PDF 失败'))
  } finally {
    exporting.value = false
  }
}

/** 导出 docx（094）：服务端生成，带登录态下载。 */
async function exportDocx() {
  if (exporting.value) return
  exporting.value = true
  try {
    const res = await apiRequestBlob(knowledgeApiV5.docxExportUrl(props.documentId))
    const url = URL.createObjectURL(res.data)
    const a = document.createElement('a')
    a.href = url
    a.download = `${title.value || 'document'}.docx`
    a.click()
    URL.revokeObjectURL(url)
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '导出 Word 失败'))
  } finally {
    exporting.value = false
  }
}

function onTitleInput(e: Event) {
  title.value = (e.target as HTMLInputElement).value
  dirty.value = true
  emit('title-change', title.value)
  scheduleSave()
}

function pickIcon(next: string) {
  emit('icon-change', next)
}

/** 另存为模板（018）。 */
async function saveAsTemplate() {
  try {
    const { value } = await ElMessageBox.prompt('模板名称', '另存为模板', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValue: title.value.trim() || '未命名模板',
    })
    await saveDocAsTemplate(props.documentId, value.trim())
    ElMessage.success('已保存到模板中心')
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error('保存模板失败')
  }
}

/** 关联推荐：同作者 / 同引用 / 同标签的文档。 */
async function loadRelated() {
  if (!props.nodeId) {
    relatedDocs.value = []
    return
  }
  relatedLoading.value = true
  try {
    relatedDocs.value = await getRelatedDocs(props.projectId, props.nodeId)
  } catch {
    relatedDocs.value = []
  } finally {
    relatedLoading.value = false
  }
}

/** 目录树里重命名后同步过来：后端已改文档标题，这里只对齐输入框，免得下次保存把旧标题写回去。 */
defineExpose({
  setTitle(next: string) {
    title.value = next
  },
  /** 后端改过文档元信息（标题 / 图标）会推进 save_version：刷新它，下一次保存才不会误判冲突。 */
  async refreshSaveVersion() {
    if (!props.documentId || !doc.value) return
    try {
      const fresh = await getDocument(props.documentId)
      if (fresh.saveVersion != null) doc.value.saveVersion = fresh.saveVersion
    } catch {
      // 刷不到就沿用旧版本号，保存冲突时走原有的冲突处理流程。
    }
  },
})

/** 按格式导出：Markdown / HTML / 纯文本 / JSON。 */
async function exportAs(format: string) {
  if (exporting.value) return
  exporting.value = true
  try {
    const res = await exportKnowledgeDoc(props.documentId, format)
    const blob = new Blob([res.content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = res.filename || 'document.txt'
    a.click()
    URL.revokeObjectURL(url)
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '导出失败'))
  } finally {
    exporting.value = false
  }
}

const restoredSnapshot = ref<{ html: string; yjsState?: string } | null>(null)

/** 恢复历史版本：写入 HTML，并退出正在进行的协同，避免服务端较新增量立刻覆盖这次恢复。 */
function onRestored(payload: RestoredVersion | string) {
  const plan = planVersionRestore(collabOn.value, payload)
  if (plan.stopCollab) {
    stopLiveCollab()
    ElMessage.info('已退出协同并载入该版本，保存后可重新开启协同')
  }
  html.value = plan.html
  restoredSnapshot.value = plan.yjsState ? { html: plan.html, yjsState: plan.yjsState } : null
  dirty.value = true
  scheduleSave()
}

/**
 * 长时编辑强制落盘（清单 87）。
 *
 * 编辑器自身是 1.2s 防抖保存；这里额外加一道「每 5 分钟检查一次」，
 * 防止用户长时间挂着标签页、断网、切后台导致改动一直悬着。
 * 复用同一个 save() 入口，避免并发写。
 */
const autoFlush = createAutoFlush({
  intervalMs: 5 * 60 * 1000,
  hasUnsaved: () => dirty.value,
  flush: () => {
    void save()
  },
  onError: () => {
    /* 落盘失败不打断编辑：下一轮继续 */
  },
})

/** 崩溃残留：未保存时把正文暂存本机，刷新 / 崩溃后可提示恢复（清单 88）。 */
watch(dirty, (isDirty) => {
  if (!props.documentId) return
  if (isDirty) stashUnsaved(props.documentId, html.value)
  else clearUnsaved(props.documentId)
})

/** 打开文档时检查有没有上次没存下来的草稿。 */
async function offerUnsavedRecovery() {
  const draft = takeUnsaved(props.documentId)
  if (!draft?.html) return
  const current = html.value
  if (!current || draft.html === current) {
    clearUnsaved(props.documentId)
    return
  }
  try {
    await ElMessageBox.confirm(
      '检测到这份文档上次有未保存的内容，要恢复吗？',
      '未保存内容',
      {
        confirmButtonText: '恢复',
        cancelButtonText: '丢弃',
        type: 'warning',
      },
    )
    html.value = draft.html
    dirty.value = true
    clearUnsaved(props.documentId)
    ElMessage.info('已恢复上次未保存的内容，记得点保存')
  } catch {
    clearUnsaved(props.documentId)
  }
}

function scheduleSave() {
  if (saveTimer.value) clearTimeout(saveTimer.value)
  saveTimer.value = setTimeout(save, 1200)
}

/**
 * 构造保存用的 current_data。
 *
 * 除了正文（html / markdown），还要带上页面设置三张表，
 * 否则整篇保存会把它们从文档里抹掉。
 */
type DocPayload = { type: string; html: string; markdown?: string } & Record<string, unknown>

function buildDocPayload(nextHtml: string, base?: unknown): DocPayload {
  const root = (
    base && typeof base === 'object' && !Array.isArray(base)
      ? { ...(base as Record<string, unknown>) }
      : {}
  ) as DocPayload
  const settings = panelSettings.value
  root.type = 'doc'
  root.html = nextHtml
  root.markdown = htmlToMarkdown(nextHtml)
  if (settings.pageSizeByPanelId) root.pageSizeByPanelId = settings.pageSizeByPanelId
  else delete root.pageSizeByPanelId
  if (settings.pageMarginByPanelId) root.pageMarginByPanelId = settings.pageMarginByPanelId
  else delete root.pageMarginByPanelId
  if (settings.pageChromeByPanelId) root.pageChromeByPanelId = settings.pageChromeByPanelId
  else delete root.pageChromeByPanelId
  return root
}

/** 失焦立即保存：编辑器内的防抖保存有 1.2s 延迟，切走时不该留下未保存内容。 */
function onEditorBlur() {
  if (!dirty.value) return
  if (saveTimer.value) {
    clearTimeout(saveTimer.value)
    saveTimer.value = null
  }
  void save()
}

const sensitiveNoted = ref(false)

/**
 * 保存正文：优先走块级增量通道，失败或拿不准时退回整篇保存。
 *
 * 增量通道只传变更块，请求体大小跟改动量走，不跟文档长度走；
 * 服务端的乐观锁、块权限守卫、抽取与审计与整篇保存完全一致。
 */
async function saveWithBlockPatch(
  fullPayload: { type: string; html: string; markdown?: string },
  forceWhole = false,
): Promise<DocumentFull> {
  // 页面设置只在 current_data 里，块级补丁通道不携带它：这时必须整篇保存。
  const patches = forceWhole ? null : diffBlockPatches(savedHtml.value, fullPayload.html)
  // 没有块级差异（正文没动）、无法安全差分，或一次改动超过服务端 500 个补丁 → 整篇保存。
  if (!patches || !patches.length || patches.length > 500) {
    const saved = await updateDocument(props.documentId, {
      title: title.value.trim() || '无标题',
      currentData: fullPayload as never,
      expectedSaveVersion: doc.value?.saveVersion,
      operationId: `doc-save-${Date.now()}`,
    })
    savedHtml.value = fullPayload.html
    return saved
  }
  const patchBody = {
    patches,
    title: title.value.trim() || '无标题',
    expectedSaveVersion: doc.value?.saveVersion,
    operationId: `doc-patch-${Date.now()}`,
  }
  // 增量请求本身也可能超过网关上限。这时改走可分片的整篇保存。
  if (new TextEncoder().encode(JSON.stringify(patchBody)).length > 4 * 1024 * 1024) {
    const savedWhole = await updateDocument(props.documentId, {
      title: title.value.trim() || '无标题',
      currentData: fullPayload as never,
      expectedSaveVersion: doc.value?.saveVersion,
      operationId: `doc-save-${Date.now()}`,
    })
    savedHtml.value = fullPayload.html
    return savedWhole
  }
  const saved = await patchDocumentBlocks(props.documentId, patchBody)
  savedHtml.value = fullPayload.html
  return saved
}

async function save() {
  if (!doc.value) return false
  // 协同会话里正文由 Yjs 写回。再走块补丁或整篇保存会和协同双写。
  if (collabOn.value) return true
  if (policyFrozen.value) {
    ElMessage.warning('文档已冻结，不能保存')
    announce('文档已冻结，不能保存', { assertive: true })
    return false
  }
  const kinds = plainSensitiveKinds(`${title.value}\n${html.value}`)
  if (kinds.length && !sensitiveNoted.value) {
    sensitiveNoted.value = true
    ElMessage.warning(`正文里有${kinds.join('、')}，已继续保存，发出去前请再看一眼`)
  }
  if (saveTimer.value) {
    clearTimeout(saveTimer.value)
    saveTimer.value = null
  }
  saving.value = true
  const startedAt = performance.now()
  try {
    // 正文仍然以 HTML 为事实源，同时把 Markdown 源码一起存进库（content_markdown 列）
    const payload = attachRestoredYjsState(
      buildDocPayload(html.value, doc.value.currentData),
      restoredSnapshot.value,
    )
    const updated = await saveWithBlockPatch(payload, panelSettingsDirty.value)
    doc.value = updated
    dirty.value = false
    panelSettingsDirty.value = false
    void draftKeeper.clear(draftKey())
    // 保存成功后清掉崩溃残留草稿（恢复流程会提示用户，不留脏数据）。
    clearUnsaved(props.documentId)
    restoredSnapshot.value = null
    void refreshBlockPermissionGuard()
    recordSave('success', performance.now() - startedAt)
    announce('已保存')
    return true
  } catch (err: unknown) {
    const status = (err as { status?: number }).status
    if (status === 409) {
      const merged = await saveDisjointMerge()
      if (merged) {
        recordSave('success', performance.now() - startedAt)
        return true
      }
      // 冲突不当成静默覆盖：给出可操作的三选一（086）。
      recordSave('conflict', performance.now() - startedAt)
      announce('保存冲突，需要选择保留哪一版', { assertive: true })
      await resolveConflict()
    } else {
      recordSave('failure', performance.now() - startedAt)
      ElMessage.error(friendlyApiMessage(err, '保存失败'))
      announce(`${friendlyApiMessage(err, '保存失败')}`, { assertive: true })
    }
    return false
  } finally {
    saving.value = false
  }
}

/** 两边改的不是同一块时直接合成再保存。合并不了就返回 false，交给冲突面板。 */
async function saveDisjointMerge(): Promise<boolean> {
  const mine = html.value
  const base = savedHtml.value
  if (!base) return false
  try {
    const latest = await getDocument(props.documentId)
    const data = latest.currentData as { html?: string }
    const theirs = data.html ?? ''
    const merged = mergeDisjointBlockEdits(base, mine, theirs)
    if (!merged) return false
    const payload = attachRestoredYjsState(
      buildDocPayload(merged, latest.currentData),
      restoredSnapshot.value,
    )
    doc.value = await updateDocument(props.documentId, {
      title: title.value.trim() || '无标题',
      currentData: payload as never,
      expectedSaveVersion: latest.saveVersion,
      operationId: `doc-merge-${Date.now()}`,
    })
    html.value = merged
    savedHtml.value = merged
    dirty.value = false
    return true
  } catch {
    return false
  }
}

/** 409 冲突处置：拉取对方版本，打开「谁的版本」面板。 */
async function resolveConflict() {
  const mine = html.value
  try {
    const latest = await getDocument(props.documentId)
    const data = latest.currentData as { html?: string }
    conflictMineHtml.value = mine
    conflictTheirsHtml.value = data.html ?? ''
    conflictRemoteVersion.value = latest.saveVersion
    conflictOpen.value = true
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '无法拉取对方版本，冲突仍未解决'))
  }
}

async function applyConflictChoice(choice: SaveConflictChoice, blockChoices?: Record<string, BlockConflictChoice>) {
  const next = resolveConflictHtml(choice, {
    mineHtml: conflictMineHtml.value,
    theirsHtml: conflictTheirsHtml.value,
  }, blockChoices)
  conflictOpen.value = false
  if (choice === 'theirs') {
    html.value = next
    await load()
    ElMessage.info('已使用对方的版本')
    return
  }
  html.value = next
  try {
    const payload = buildDocPayload(next, doc.value?.currentData)
    if (choice === 'mine') {
      doc.value = await updateDocument(props.documentId, {
        title: title.value.trim() || '无标题',
        currentData: payload as never,
        operationId: `doc-force-${Date.now()}`,
      })
      // 冲突处置后基线要跟着换：否则下一次块级差分是拿旧基线算的。
      savedHtml.value = next
      dirty.value = false
      ElMessage.success('已使用你的版本覆盖保存')
      return
    }
    doc.value = await updateDocument(props.documentId, {
      title: title.value.trim() || '无标题',
      currentData: payload as never,
      expectedSaveVersion: conflictRemoteVersion.value,
      operationId: `doc-merge-${Date.now()}`,
    })
    savedHtml.value = next
    dirty.value = false
    ElMessage.success('已合并两边并保存')
  } catch (err: unknown) {
    const status = (err as { status?: number }).status
    if (status === 409) {
      await resolveConflict()
      ElMessage.warning('保存时再次冲突，请重新选择')
      return
    }
    ElMessage.error(friendlyApiMessage(err, '解决冲突失败'))
  }
}


async function onDatabaseBlockSync(ev: Event) {
  const detail = (ev as CustomEvent<DatabaseBlockSyncDetail>).detail
  if (!detail?.sheetNodeId) return
  const editor = editorForSheetSync()
  if (!editor) return
  try {
    const io = {
      load: getNodeData,
      save: saveNodeData,
    }
    let result = await syncLinkedDatabaseBlock(editor, props.projectId, detail, io)
    if (detail.direction === 'safe') {
      if (result.action === 'noop') {
        ElMessage.info('已与知识库表格一致')
        return
      }
      if (result.action === 'aborted') {
        const detail = result.drift === 'both' && result.conflict
          ? describeSheetContentConflict(result.conflict)
          : '两边都改过或尚未对照，请手动选择拉取或写回。安全同步不会覆盖另一侧的改动。'
        ElMessage.warning(detail)
        return
      }
    }
    if (result.action === 'aborted' && (result.diverged || result.drift === 'local-only' || result.drift === 'remote-only')) {
      const cover = result.drift === 'local-only'
        ? '内嵌块有尚未写回的改动，拉取会丢掉这些改动'
        : result.drift === 'remote-only'
          ? '树上表格有更新，写回会丢掉树上的改动'
          : (detail.direction === 'pull' ? '拉取会用树上表格覆盖内嵌块' : '写回会用内嵌块覆盖树上表格')
      const head = result.drift === 'both'
        ? (result.conflict ? `${describeSheetContentConflict(result.conflict)}` : '两边都改过。')
        : ''
      try {
        await ElMessageBox.confirm(`${head}${cover}。这只是手动快照，不是实时同步。确定继续？`, '表格已分叉', {
          type: 'warning',
          confirmButtonText: '继续覆盖',
          cancelButtonText: '取消',
          customClass: 'rte-confirm-danger',
        })
      } catch {
        ElMessage.info('已取消同步')
        return
      }
      result = await syncLinkedDatabaseBlock(editor, props.projectId, { ...detail, force: true }, io)
    }
    if (result.action === 'aborted') return
    ElMessage.success(result.action === 'pulled' ? '已从知识库表格拉取' : '已写回知识库表格')
    if (result.action === 'pulled' && result.droppedFilters > 0) {
      ElMessage.warning(`有 ${result.droppedFilters} 条筛选条件因字段已不存在被去掉`)
    }
    if (result.diverged) ElMessage.warning('已按你确认的方向覆盖，另一边未合并的改动会丢掉')
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '同步知识库表格失败'))
  }
}

watch(() => props.documentId, load, { immediate: true })
watch(
  () => [props.documentId, permissionActor.value.role, permissionActor.value.canWrite, editorSessionKey.value, doc.value?.id] as const,
  () => { void refreshBlockPermissionGuard() },
)
/** 节点 ID 变化时，反查「哪些多维表格记录引用了本文档」。 */

watch(() => props.editorTemplate, () => void applyEditorTemplate())

/** 文档内嵌 Base 视图块里的「打开源表格」：跳到对应的多维表格节点。 */
function onOpenBaseNode(e: Event) {
  const nodeId = (e as CustomEvent<{ nodeId?: string }>).detail?.nodeId
  if (nodeId) emit('open-node', nodeId)
}


watch([() => props.documentId, focusBlockId, focusQuote, focusRange], () => {
  clearCitationHighlight()
  if (focusRange.value || focusBlockId.value || focusQuote.value) nextTick(() => focusQueryBlock())
})

onMounted(() => {
  if (typeof localStorage !== 'undefined' && tabSession) {
    let open: Record<string, string> = {}
    try {
      open = JSON.parse(localStorage.getItem('mm.doc.tabs') || '{}')
    } catch {
      open = {}
    }
    const claimed = claimDocTab(open, props.documentId, tabSession)
    otherTabOpen.value = claimed.conflict
    localStorage.setItem('mm.doc.tabs', JSON.stringify(claimed.open))
  }
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener(DATABASE_BLOCK_SYNC_EVENT, onDatabaseBlockSync)
  window.addEventListener('rte:open-base-node', onOpenBaseNode)
  window.addEventListener('focus', onWindowFocusProbe)
  void syncPresence()
  void loadMentionMemberIds()
  presenceTimer = setInterval(() => void syncPresence(), 12000)
  ensureLiveSheetSync()
  autoFlush.start()
  void offerUnsavedRecovery()
  // 页签轨道：首屏同步两端渐隐；el-tabs 晚渲染时靠 ResizeObserver 补绑定。
  void nextTick(() => {
    bindTabRail()
    revealActiveTab()
    const host = sidebarRef.value
    if (host && typeof ResizeObserver !== 'undefined') {
      tabRailObserver = new ResizeObserver(() => bindTabRail())
      tabRailObserver.observe(host)
    }
    window.addEventListener('resize', bindTabRail)
  })
})

onUnmounted(() => {
  tabRailObserver?.disconnect()
  tabRailObserver = null
  window.removeEventListener('resize', bindTabRail)
  clearCitationHighlight()
  if (typeof localStorage !== 'undefined' && tabSession) {
    try {
      const open = JSON.parse(localStorage.getItem('mm.doc.tabs') || '{}') as Record<string, string>
      if (open[props.documentId] === tabSession) {
        delete open[props.documentId]
        localStorage.setItem('mm.doc.tabs', JSON.stringify(open))
      }
    } catch {
      /* 忽略坏掉的本地记录 */
    }
  }
  const current = doc.value
  if (current && props.projectId) {
    void putReadingState(props.projectId, props.documentId, {
      anchor: quote.value || title.value,
      seenVersion: current.saveVersion,
      readLater: false,
    }).catch(() => undefined)
  }
  window.removeEventListener('beforeunload', onBeforeUnload)
  window.removeEventListener(DATABASE_BLOCK_SYNC_EVENT, onDatabaseBlockSync)
  window.removeEventListener('rte:open-base-node', onOpenBaseNode)
  window.removeEventListener('focus', onWindowFocusProbe)
  if (presenceTimer) clearInterval(presenceTimer)
  autoFlush.stop()
  liveSheetSync?.disarm()
  liveSheetSync = null
  unbindLiveSheetEditor()
  unbindEditorSelection()
  stopLiveCollab()
})

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (dirty.value) {
    void draftKeeper.flush(draftKey())
    e.preventDefault()
    e.returnValue = ''
  }
}
</script>

<template>
  <section class="doc-view">
    <header class="doc-view__head">
      <el-button
        class="doc-view__back"
        text
        :icon="ArrowLeft"
        title="返回目录"
        aria-label="返回目录"
        @click="emit('back')"
      />
      <!-- 路径只显示到父级：最后一级就是右侧的大标题，重复展示会显得冗余 -->
      <div
        v-if="neighborPrev || neighborNext || siblingList.length > 1"
        class="doc-nav"
        role="group"
        aria-label="同级文档切换（上一篇/下一篇）"
      >
        <button
          type="button"
          class="doc-nav__btn"
          :disabled="!neighborPrev"
          aria-label="上一篇"
          @click="neighborPrev && emit('open-node', neighborPrev)"
        >
          <el-icon aria-hidden="true"><ArrowLeft /></el-icon>
          <span>上一篇</span>
        </button>
        <button
          type="button"
          class="doc-nav__btn"
          :disabled="!neighborNext"
          aria-label="下一篇"
          @click="neighborNext && emit('open-node', neighborNext)"
        >
          <span>下一篇</span>
          <el-icon aria-hidden="true"><ArrowRight /></el-icon>
        </button>
        <el-dropdown v-if="siblingList.length > 1" trigger="click" @command="(id: string) => emit('open-node', id)">
          <button type="button" class="doc-nav__btn" aria-label="同级文档列表">
            <span>同级</span>
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-for="s in siblingList"
                :key="s.id"
                :command="s.id"
                :disabled="s.id === nodeId"
              >{{ s.title }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
      <button type="button" class="doc-view__crumb-item" @click="toggleDocWatch">{{ watchingDoc ? '取消订阅' : '订阅变更' }}</button>
      <button type="button" class="doc-view__crumb-item" @click="requestAccess">请求权限</button>
      <button v-if="quote" type="button" class="doc-view__crumb-item" @click="saveHighlight">保存划线</button>
      <nav v-if="crumbTrail.length" class="doc-view__crumb">
        <template v-for="(item, index) in crumbTrail" :key="item.id">
          <button type="button" class="doc-view__crumb-item" @click="emit('locate', item.id)">{{ item.title }}</button>
          <span v-if="index < crumbTrail.length - 1" class="doc-view__crumb-sep">/</span>
        </template>
      </nav>
      <button
        v-if="pendingPlaceholders.length"
        type="button"
        class="doc-view__crumb-item"
        :title="`把正文里留下的 ${pendingPlaceholders.join('、')} 填上`"
        @click="refillPlaceholders"
      >填入占位</button>
      <IconPickerPopover
        v-if="icon"
        :model-value="icon"
        title="更换图标"
        @update:model-value="pickIcon"
      >
        <template #default>
          <button type="button" class="doc-view__icon" title="更换图标" aria-label="更换图标">
            <IconGlyph :char="icon" :size="22" />
          </button>
        </template>
      </IconPickerPopover>
      <input
        class="doc-view__title"
        v-model="title"
        @input="onTitleInput"
        placeholder="无标题文档"
        maxlength="200"
      />
      <el-button
        v-if="sourceFile"
        class="doc-view__source-btn"
        size="small"
        :icon="View"
        title="按原文件版式 1:1 预览"
        @click="sourcePreviewOpen = true"
      >原样预览</el-button>
      <span
        class="mm-bar__status"
        :class="{ 'is-saving': saving, 'is-dirty': dirty && !saving, 'is-saved': !dirty && !saving }"
      >
        <i class="mm-bar__status-dot" />
        <span v-if="saving">保存中…</span>
        <span v-else-if="dirty">未保存</span>
        <span v-else>已保存</span>
      </span>
      <div class="doc-view__meta">
        <span v-if="lastEditor" class="doc-view__last-editor">
          最后编辑：{{ lastEditor }}
        </span>
        <div v-if="presence.length" class="doc-view__presence">
          <el-avatar-group :size="24">
            <el-avatar
              v-for="user in presence"
              :key="user.userId"
              :src="user.avatar || undefined"
              :style="{ outline: `2px solid ${collabCaretColor(user.userId)}` }"
              :title="`${user.name}${user.editing ? '（正在编辑）' : ''}`"
            >
              {{ user.name.slice(0, 1) }}
            </el-avatar>
          </el-avatar-group>
          <span v-if="collabOn" class="doc-view__presence-count">在线 {{ presence.length }}</span>
          <span v-if="collabLinkNote" class="doc-view__presence-count">{{ collabLinkNote }}</span>
        </div>
        <CollabDegradeNotice
          :degraded="collabDegraded"
          :reason="collabDegradeReason"
          :recovered="collabRecovered"
          :metrics="collabBackpressureMetrics"
        />
        <span v-if="docPeople.length" class="doc-view__presence-count">
          <template v-for="(person, index) in docPeople" :key="person.userId">
            <span v-if="index"> · </span>{{ person.name || '有人' }}{{ person.editing ? '在改' : '在看' }}
          </template>
        </span>
      </div>
      <!-- 工具栏：按使用频率排序，「更多」收口放最后 -->
      <div class="doc-view__actions">
        <!-- 次要操作：图标方块成组（Telegram 式紧凑工具簇） -->
        <div class="mm-bar__group mm-bar__group--icons">
          <el-button
            class="mm-bar__btn mm-bar__btn--square"
            text
            :icon="Tickets"
            title="插入目录"
            aria-label="插入目录"
            @click="insertToc"
          />
          <el-button
            class="mm-bar__btn mm-bar__btn--square"
            text
            :icon="Memo"
            title="会议纪要"
            aria-label="会议纪要"
            @click="minutesVisible = true"
          />
          <el-button
            class="mm-bar__btn mm-bar__btn--square"
            text
            :icon="Clock"
            title="版本历史"
            aria-label="版本历史"
            @click="sidebarTab = 'history'"
          />
          <el-button
            class="mm-bar__btn mm-bar__btn--square"
            :class="{ 'is-on': collabOn }"
            text
            :icon="Connection"
            :title="collabOn ? '退出协同编辑' : '开启协同编辑'"
            :aria-label="collabOn ? '退出协同编辑' : '开启协同编辑'"
            @click="toggleCollab"
          />
        </div>
        <div class="kn-doc__assist">
          <WriteAssist
            :document-id="props.documentId"
            :project-id="props.projectId"
            :paragraph="currentParagraph()"
            @insert="insertSuggestion"
            @reverted="reloadAfterAiRevert"
          />
        </div>
        <!-- 主要操作：分享（品牌蓝实心） -->
        <el-button
          class="mm-bar__btn mm-bar__btn--primary"
          text
          :icon="Share"
          title="分享"
          @click="shareVisible = true"
        >
          分享
        </el-button>
        <el-dropdown trigger="click" @command="(format: string) => exportAs(format)">
          <el-button
            class="mm-bar__btn mm-bar__btn--square"
            text
            :icon="Download"
            :loading="exporting"
            title="导出"
            aria-label="导出"
          />
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="markdown">Markdown</el-dropdown-item>
              <el-dropdown-item command="html">HTML</el-dropdown-item>
              <el-dropdown-item command="text">纯文本</el-dropdown-item>
              <el-dropdown-item command="json">JSON</el-dropdown-item>
              <el-dropdown-item command="pdf" divided @click.stop="exportPdf">PDF（分页）</el-dropdown-item>
              <el-dropdown-item command="docx" @click.stop="exportDocx">Word（docx）</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-dropdown trigger="click">
          <el-button
            class="mm-bar__btn mm-bar__btn--square"
            text
            :icon="MoreFilled"
            title="更多"
            aria-label="更多"
          />
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item @click="saveAsTemplate">另存为模板</el-dropdown-item>
              <el-dropdown-item @click="policyVisible = true">治理策略</el-dropdown-item>
              <el-dropdown-item @click="focusMode = !focusMode">
                {{ focusMode ? '退出专注模式' : '专注模式' }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </header>

    <div v-if="locked" class="doc-view__lock">
      <el-icon><Lock /></el-icon>
      目录已锁定，当前只读。解锁后才能改正文。
    </div>
    <div v-else-if="policyFrozen" class="doc-view__lock">
      <el-icon><Lock /></el-icon>
      文档已冻结，保存会被拒绝。这和目录锁定不是一回事。
    </div>
    <div v-else-if="collabOn && !collabWritable" class="doc-view__lock">
      <el-icon><Lock /></el-icon>
      协同房间为只读，浏览者不能编辑正文。
    </div>
    <div v-else-if="selectedBlockLocked" class="doc-view__lock">
      <el-icon><Lock /></el-icon>
      当前选中块只读，不能在编辑器里改这块，建议模式的接受或拒绝也不会绕过。
    </div>

    <div v-if="loading" class="doc-view__empty"><AppLoading /></div>
    <div v-else-if="!doc" class="doc-view__empty">文档不存在或已被删除。</div>
    <div v-else class="doc-view__body" :class="{ 'is-focus': focusMode, 'is-compact': props.compact }">
      <div v-if="otherTabOpen" class="doc-view__draft" role="status">这篇文档也在另一个标签页打开，同时编辑可能互相覆盖。</div>
      <div v-if="readingNote && !locked" class="doc-view__draft" role="status">
        <span>{{ readingNote }}</span>
        <button type="button" @click="dismissReadingNote">知道了</button>
      </div>
      <div v-if="draftOffer && !locked" class="doc-view__draft" role="status">
        <span>发现 {{ formatDateTime(draftOffer.at) }} 的本地未保存草稿</span>
        <button type="button" @click="restoreLocalDraft">恢复</button>
        <button type="button" @click="discardLocalDraft">丢弃</button>
      </div>
      <div v-if="locked" class="doc-view__readonly" v-html="html" />
      <RichTextEditor
        v-else
        :key="`${documentId}-${editorSessionKey}`"
        ref="editorRef"
        class="doc-view__editor"
        :panel-id="panelId"
        :panel-settings="panelSettingsBridge"
        :scroll-memory-key="scrollMemoryKey"
        :document-id="documentId"
        revision-host-scope="session"
        :knowledge-project-id="projectId"
        :mention-member-ids="mentionMemberIds"
        :collab-document="liveYDoc"
        :collab-provider="liveSession?.provider ?? null"
        :collab-user="collabUser"
        :editable="collabWritable"
        :compact="false"
        :expanded="true"
        :show-title="false"
        :show-bottom-bar="true"
        :show-publish-actions="false"
        placeholder="从这里开始写作…"
        :model-value="html"
        :title="title"
        @update:model-value="onHtml"
        @click="onEditorClick"
        @mouseup="onSelectionChange"
        @focusout="onEditorBlur"
        @ready="markPerfStage('editable')"
      />
      <aside ref="sidebarRef" class="doc-view__sidebar">
        <el-tabs
          v-model="sidebarTab"
          class="doc-view__tabs"
          :class="{ 'is-rail-left': tabRailEdges.left, 'is-rail-right': tabRailEdges.right }"
          @wheel="onTabRailWheel"
        >
          <el-tab-pane name="outline">
              <template #label>
                <el-icon class="doc-view__tab-icon"><List /></el-icon>大纲
              </template>
            
            <DocOutline
              :html="html"
              :document-id="documentId"
              @reordered="loadOutline"
            />
          </el-tab-pane>
          <el-tab-pane name="permission">
              <template #label>
                <el-icon class="doc-view__tab-icon"><Lock /></el-icon>权限
              </template>
            
            <div class="doc-view__permission">
              <BlockPermissionPanel
                v-if="selectedBlockId"
                :block-id="selectedBlockId"
                :permission="selectedBlockPermission"
                :role="permissionActor.role"
                :can-write="permissionActor.canWrite"
                :saving="permSaving"
                :unavailable="selectedBlockPermHint"
                :needs-save="selectedBlockPermNeedsSave"
                :doc-role-label="permissionActor.role"
                @change="onBlockPermissionChange"
              />
              <div v-else class="doc-view__permission-empty">
                <p>在正文中选中一个块，这里会显示该块的权限设置。</p>
                <p class="doc-view__permission-inherit">
                  当前文档角色：{{ permissionActor.role || '未知' }}（{{ permissionActor.canWrite ? '可编辑' : '只读' }}）。块级权限叠在此之上。
                </p>
                <div v-if="specialPermissionBlocks.length" class="doc-view__permission-special">
                  <p>本页已单独设权的块（{{ specialPermissionBlocks.length }}）</p>
                  <button
                    v-for="row in specialPermissionBlocks"
                    :key="row.id"
                    type="button"
                    class="doc-view__permission-special-item"
                    @click="focusSpecialPermissionBlock(row.id)"
                  >
                    <span>{{ row.label }}</span>
                    <small>{{ describeBlockPermission(row.permission) }}</small>
                  </button>
                </div>
              </div>
            </div>
          </el-tab-pane>
          <el-tab-pane name="tasks">
              <template #label>
                <el-icon class="doc-view__tab-icon"><Select /></el-icon>任务
              </template>
            
            <div class="doc-view__tasks">
              <p v-if="!tasks.length" class="doc-view__tasks-empty">正文里还没有待办块。</p>
              <label v-for="task in tasks" :key="task.index" class="doc-view__task">
                <el-checkbox
                  :model-value="task.checked"
                  @change="(v: boolean) => toggleTask({ ...task, checked: v })"
                />
                <span :class="{ 'is-done': task.checked }">{{ task.text }}</span>
              </label>
            </div>
          </el-tab-pane>
          <el-tab-pane name="properties">
              <template #label>
                <el-icon class="doc-view__tab-icon"><Setting /></el-icon>属性
              </template>
            
            <DocProperties :document-id="documentId" />
          </el-tab-pane>
          <el-tab-pane name="comments">
              <template #label>
                <el-icon class="doc-view__tab-icon"><ChatDotRound /></el-icon>评论
              </template>
            
            <DocComments
              :document-id="documentId"
              :project-id="projectId"
              :focus-id="commentFocus"
              :quote="quote"
              :anchor-from="anchorFrom"
              :anchor-to="anchorTo"
              :readonly="commentComposerDisabled"
              @quoted="quote = ''; anchorFrom = -1; anchorTo = -1"
            />
          </el-tab-pane>
          <el-tab-pane name="network">
            <template #label>
              <el-icon class="doc-view__tab-icon"><Connection /></el-icon>网络
            </template>
            <KnowledgeNetworkPanel
              :project-id="projectId"
              :document-id="documentId"
              :node-id="nodeId"
              @open-doc="(id) => emit('open-related', id)"
            />
          </el-tab-pane>
          <el-tab-pane name="backrefs">
              <template #label>
                <el-icon class="doc-view__tab-icon"><Link /></el-icon>反向引用
              </template>
            
            <DocBackrefs
              :document-id="documentId"
              :project-id="projectId"
              :node-id="props.nodeId"
              @back="emit('back')"
              @open-node="(nodeId) => emit('open-node', nodeId)"
              @sources="(ids) => { backrefDocIds = ids }"
            />
          </el-tab-pane>
          <el-tab-pane name="history">
              <template #label>
                <el-icon class="doc-view__tab-icon"><Clock /></el-icon>历史
              </template>
            
            <DocHistory :document-id="documentId" @restored="onRestored" />
          </el-tab-pane>
          <el-tab-pane name="versions">
              <template #label>
                <el-icon class="doc-view__tab-icon"><CopyDocument /></el-icon>版本
              </template>
            
            <DocVersions :document-id="documentId" @restored="onRestored" />
          </el-tab-pane>
          <el-tab-pane name="audit">
              <template #label>
                <el-icon class="doc-view__tab-icon"><Tickets /></el-icon>审计
              </template>
            <DocAudit :document-id="documentId" />
          </el-tab-pane>
          <el-tab-pane name="ai">
              <template #label>
                <el-icon class="doc-view__tab-icon"><MagicStick /></el-icon>智能
              </template>
            
            <AiPanel :project-id="projectId" :document-id="documentId" />
          </el-tab-pane>
          <el-tab-pane name="related">
              <template #label>
                <el-icon class="doc-view__tab-icon"><Collection /></el-icon>相关
              </template>
            
            <p v-if="relatedLoading" class="doc-view__related-empty">加载中…</p>
            <p v-else-if="!visibleRelated.length" class="doc-view__related-empty">暂无相关文档。</p>
            <ul v-else class="doc-view__related">
              <li
                v-for="item in visibleRelated"
                :key="item.nodeId"
                class="doc-view__related-item"
                @click="item.documentId && emit('open-related', item.documentId)"
              >
                <span class="doc-view__related-title">{{ item.title }}</span>
                <span v-if="item.author" class="doc-view__related-author">{{ item.author }}</span>
              </li>
            </ul>
          </el-tab-pane>
        </el-tabs>
      </aside>
      <!-- 关键路径指标看板（清单 v6 #86）：浮在正文与大纲之间，不遮挡大纲条目 -->
      <DocPerfPanel />
    </div>
    <OfficePreviewDialog
      v-model="sourcePreviewOpen"
      :path="sourceFile?.path ?? ''"
      :name="sourceFile?.name ?? ''"
      :mime="sourceFile?.mime ?? ''"
    />
    <MeetingMinutesDialog
      v-model="minutesVisible"
      :project-id="props.projectId"
      :parent-id="props.nodeId ?? null"
    />
    <ShareDialog :document-id="documentId" :project-id="projectId" :visible="shareVisible" @close="shareVisible = false" />
    <DocPolicyPanel
      :visible="policyVisible"
      :project-id="props.projectId"
      :document-id="props.documentId"
      @close="policyVisible = false"
      @changed="(policy) => (policyFrozen = !!policy.frozen)"
    />
    <SaveConflictPanel
      v-if="conflictOpen"
      :versions="{ mineHtml: conflictMineHtml, theirsHtml: conflictTheirsHtml }"
      :remote-version="conflictRemoteVersion"
      @choose="applyConflictChoice"
    />
  </section>
</template>

<style scoped>
/* 条 062：引用的字符级高亮。
   CSS Custom Highlight API 不修改 DOM，因此不会与 ProseMirror 的重绘冲突
   （用 <mark> 包裹会被 PM 删掉）。这里的 :global 是必须的 ——
   ::highlight() 是渲染层伪元素，不吃 scoped 的属性选择器。 */
:global(::highlight(kb-citation)) {
  background-color: #fff3bf;
  color: inherit;
}
.doc-view {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  overflow: hidden;
}
/* 头部玻璃条与功能区之间必须留出安全间距：
   1) z-index 高于功能区的 sticky(40)，任何滚动状态下头部都不会被功能区压住；
   2) 底部多留 6px + 动作组 4px，玻璃卡的圆角与投影不再压到功能区首行（此前被误读成「遮挡」）。 */
.doc-view__head {
  position: relative;
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px 14px;
  border-bottom: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  background: rgba(255, 255, 255, 0.34);
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
}
.doc-view__head .mm-bar__group {
  margin-bottom: 4px;
}
.doc-view__icon {
  flex: none;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}
.doc-view__icon:hover,
.doc-view__icon:focus-visible {
  background: var(--mm-hover, #f2f3f5);
}
.doc-view__icon-reset {
  margin-top: 8px;
}
.doc-view__title {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  font-size: 18px;
  font-weight: 600;
  color: var(--mm-text, #1d2129);
  background: transparent;
}
.doc-view__title:focus {
  border-bottom: 2px solid var(--mm-blue, #1677ff);
}
/* 工具栏：紧凑成组，靠右排列，分隔线与内容区区分 */
.doc-view__meta {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
}
.doc-view__actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0;
  margin-left: 4px;
  padding-left: 8px;
  border-left: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.doc-view__presence {
  margin-right: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.doc-view__presence :deep(.el-avatar) {
  outline-offset: 1px;
}
.doc-view__presence-count {
  font-size: 12px;
  color: var(--mm-muted, #86909c);
  white-space: nowrap;
}
.doc-view__empty {
  flex: 1;
  display: grid;
  place-items: center;
  color: var(--mm-muted, #86909c);
  font-size: 14px;
}
/* 相邻文档：与概览/内容分段同一套，灰底药丸组，单项不另描边 */
.doc-nav {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.07);
}
.doc-nav__btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 12px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--tg-text-2, #5a6472);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  transition: background-color 160ms cubic-bezier(0.2, 0.8, 0.3, 1),
    color 160ms cubic-bezier(0.2, 0.8, 0.3, 1),
    box-shadow 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}
.doc-nav__btn .el-icon {
  font-size: 14px;
}
.doc-nav__btn:hover:not(:disabled),
.doc-nav__btn:focus-visible:not(:disabled) {
  background: #fff;
  color: var(--tg-blue, #3390ec);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.16);
}
.doc-nav__btn:focus-visible {
  outline: 2px solid var(--tg-blue, #3390ec);
  outline-offset: 1px;
}
.doc-nav__btn:disabled {
  color: var(--tg-text-3, #8e8e8e);
  cursor: not-allowed;
}
@media (prefers-reduced-motion: reduce) {
  .doc-nav__btn { transition: none; }
}
.doc-view__crumb {
  /* 面包屑胶囊随内容伸缩，最多占 320px，超出部分省略；不再用 flex:1 撑满整行。 */
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 12px; color: var(--mm-muted, #86909c);
  max-width: 320px; min-width: 0; overflow: hidden; white-space: nowrap;
  flex: 0 1 auto;
}
.doc-view__crumb-item { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; min-width: 0; border: 0; background: transparent; color: inherit; padding: 0; }
.doc-view__crumb-sep { color: var(--mm-faint, #c9cdd4); }
.doc-view__last-editor { font-size: 12px; color: var(--mm-muted, #86909c); }
.doc-view__tasks { padding: 12px 12px 16px; display: flex; flex-direction: column; gap: 6px; }
.doc-view__tasks-empty { font-size: 12px; color: var(--tg-text-2, #707579); }
.doc-view__task { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.doc-view__task .is-done { text-decoration: line-through; color: var(--mm-muted, #86909c); }
/* 块级权限现在是大纲同级的标签页内容，不再占用正文下方整行空间。
   内边距与其它侧栏页签统一为 Telegram 节奏：左右 12px / 上 12px / 下 16px。 */
.doc-view__permission { padding: 12px 12px 16px; }
.doc-view__permission-empty { font-size: 12px; color: var(--tg-text-2, #707579); }
.doc-view__lock {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 16px;
  font-size: 12px;
  color: #b26a00;
  background: #fff7e6;
  border-bottom: 1px solid #ffe0a3;
}
.doc-view__draft {
  position: absolute; top: 8px; left: 50%; transform: translateX(-50%); z-index: 6;
  display: flex; align-items: center; gap: 10px; padding: 6px 12px;
  background: #fff; border: 1px solid var(--mm-line, #dee0e3); border-radius: 12px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12); font-size: 13px;
}
.doc-view__draft + .doc-view__draft { top: 52px; }
.doc-view__draft button {
  border: 0; background: transparent; color: var(--tg-blue, #3390ec); cursor: pointer; font-size: 13px;
}
.doc-view__readonly {
  flex: 1; min-width: 0; padding: 24px 32px; overflow: auto;
  background: var(--mm-surface, #fff);
}
.doc-view__related { list-style: none; margin: 0; padding: 0; }
.doc-view__related-item {
  padding: 6px 4px; cursor: pointer; border-bottom: 1px solid var(--mm-line, #f2f3f5);
  display: flex; flex-direction: column; gap: 2px;
}
.doc-view__related-item:hover { background: var(--mm-hover, #f2f3f5); }
.doc-view__related-title { font-size: 13px; color: var(--mm-text, #1d2129); }
.doc-view__related-author { font-size: 11px; color: var(--mm-muted, #86909c); }
.doc-view__related-empty { font-size: 12px; color: var(--tg-text-2, #707579); padding: 12px 12px 16px; }
.doc-view__body.is-focus .doc-view__sidebar { display: none; }
.doc-view__body {
  position: relative;
  /* 指标看板右偏移：让开 300px 的大纲侧栏（聚焦模式下侧栏隐藏，回到 18px） */
  --doc-perf-right: 316px;
  border-top: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  flex: 1;
  display: flex;
  flex-direction: row;
  overflow: auto;
  background: transparent;
}
.doc-view__body.is-focus { --doc-perf-right: 18px; }
/* 分屏紧凑模式：隐藏右侧侧栏，正文占满；指标看板回到默认偏移。 */
.doc-view__body.is-compact { --doc-perf-right: 18px; }
.doc-view__body.is-compact .doc-view__sidebar { display: none; }
.doc-view__editor {
  flex: 1;
  min-width: 0;
  min-height: 100%;
}
.doc-view__sidebar {
  flex: none;
  /* 220px 太窄：正文里的标题被截成「…」，侧栏页签也挤成一行。放宽 80px。 */
  width: 300px;
  display: flex;
  flex-direction: column;
  overflow: auto;
  border-left: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  background: rgba(255, 255, 255, 0.3);
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
}

/* 窄屏（手机）：大纲 / 权限 / 任务 / 属性侧栏改到正文下方，
   正文独占整屏宽度。
   之前侧栏是固定 300px 的行内 flex 项，390px 视口下正文只剩 ~88px，
   整篇被挤成一条竖排（飞书在手机上是「正文满宽 + 面板收起」）。 */
@media (max-width: 900px) {
  .doc-view__body {
    flex-direction: column;
    --doc-perf-right: 18px;
  }
  .doc-view__editor {
    width: 100%;
    min-height: 56vh;
  }
  .doc-view__sidebar {
    width: 100%;
    max-height: 42vh;
    border-left: none;
    border-top: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  }
}

/* ---------------- 侧栏页签：Telegram 分段按钮组 + 单行横向滚动 ---------------- */
/* 9 个页签一行放不下：保持单行不换行，用原生横向滚动条（滚动条隐藏），
   滚轮/触控板可左右滑动；整组表现为一个分段按钮组：
   灰色圆角容器 + 白色药丸选中块 + 每项带图标，单项不再各自描边。 */
.doc-view__tabs :deep(.el-tabs__header) {
  /* 分段控件离侧栏边缘 10px，离内容区 12px，形成 Telegram 的呼吸节奏。 */
  margin: 10px 10px 12px;
  padding: 0;
}
/* 胶囊外壳画在 nav-wrap 上（不随内容滚动），滚动区只做内容渐隐，
   这样右侧「还有更多页签」的提示不会被胶囊圆角切掉。 */
.doc-view__tabs :deep(.el-tabs__nav-wrap) {
  position: relative;
  height: auto;
  overflow: hidden;
  padding: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.42);
  backdrop-filter: blur(12px) saturate(165%);
  -webkit-backdrop-filter: blur(12px) saturate(165%);
  border: 1px solid rgba(255, 255, 255, 0.62);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
}
.doc-view__tabs :deep(.el-tabs__nav-scroll) {
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;
  border-radius: inherit;
}
/* 渐隐只在对应方向还有内容时出现：两端都到底就不再提示，
   否则用户会以为「右边还有东西」一直往右滑（清单 014 实测发现的可达性问题）。 */
.doc-view__tabs.is-rail-right :deep(.el-tabs__nav-scroll) {
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent 100%);
  mask-image: linear-gradient(to right, #000 calc(100% - 22px), transparent 100%);
}
.doc-view__tabs.is-rail-left :deep(.el-tabs__nav-scroll) {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 22px);
  mask-image: linear-gradient(to right, transparent 0, #000 22px);
}
.doc-view__tabs.is-rail-left.is-rail-right :deep(.el-tabs__nav-scroll) {
  -webkit-mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 22px,
    #000 calc(100% - 22px),
    transparent 100%
  );
  mask-image: linear-gradient(
    to right,
    transparent 0,
    #000 22px,
    #000 calc(100% - 22px),
    transparent 100%
  );
}
.doc-view__tabs :deep(.el-tabs__nav-scroll::-webkit-scrollbar) {
  display: none;
  height: 0;
}
.doc-view__tabs :deep(.el-tabs__nav) {
  height: auto;
  flex-wrap: nowrap;
  gap: 2px;
  width: max-content;
  min-width: 100%;
}
.doc-view__tabs :deep(.el-tabs__nav-prev),
.doc-view__tabs :deep(.el-tabs__nav-next) {
  display: none;
}
.doc-view__tabs :deep(.el-tabs__active-bar) {
  display: none;
}
.doc-view__tabs :deep(.el-tabs__item) {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  line-height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--tg-text-2, #707579);
  font-size: 12.5px;
  font-weight: 400;
  white-space: nowrap;
  transition: background 0.16s ease, color 0.16s ease, box-shadow 0.16s ease,
    transform 0.16s ease;
}
.doc-view__tabs :deep(.el-tabs__item:hover) {
  color: var(--tg-text, #0f0f0f);
  background: rgba(255, 255, 255, 0.72);
}
.doc-view__tabs :deep(.el-tabs__item:hover .doc-view__tab-icon) {
  color: var(--tg-blue, #3390ec);
}
.doc-view__tabs :deep(.el-tabs__item.is-active) {
  color: var(--tg-blue, #3390ec);
  font-weight: 600;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.14), 0 0 0 1px rgba(51, 144, 236, 0.12);
}
/* 页签图标：与文字基线对齐 */
.doc-view__tab-icon {
  font-size: 13.5px;
  line-height: 1;
  opacity: 0.9;
}
.doc-view__tabs :deep(.el-tabs__item.is-active) .doc-view__tab-icon {
  color: var(--tg-blue, #3390ec);
  opacity: 1;
}
.doc-view__tabs :deep(.el-tabs__content) {
  /* 内容内边距由各页签自己负责（统一 12/12/16），这里不再叠加。 */
  padding-top: 0;
}
</style>
