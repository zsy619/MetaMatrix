<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  Box,
  ChatDotRound,
  CircleCheck,
  Collection,
  CopyDocument,
  Download,
  Folder,
  Grid,
  PriceTag,
  Promotion,
  Reading,
  Tickets,
  User,
  Warning,
} from '@element-plus/icons-vue'
import * as knowledgeApi from '../../api/knowledge'
import * as knowledgeApiV5 from '../../api/knowledge_v5'
import SpaceMembers from './SpaceMembers.vue'
import IconGlyph from '../common/IconGlyph.vue'
import {
  COLD_START_DEFERRED,
  planColdStart,
  shouldLoadNow,
  type ColdStartResource,
} from '../../utils/knowledgeColdStart'
import type {
  KnowledgeEvent,
  KnowledgeQualityItem,
  KnowledgeSearchHit,
  PermMatrixRow,
} from '../../api/knowledge'
import { formatDateTime, formatDate } from '../../utils/formatDate'
import { fillKbOfflineAttachments, fillKbOfflineBodies, fillKbOfflineCanvasBodies, fillKbOfflineMindmapBodies, fillKbOfflineSheetBodies, kbOfflineHtmlToText, listKbOfflineAttachmentNodes, loadKbOfflineSnapshot, saveKbOfflineSnapshot, type KbOfflineNode } from '../../utils/kbOfflineSnapshot'
import { downloadAttachment, loadAttachment } from '../../utils/rteAttachment'
import { getDocument } from '../../api/documents'

const props = defineProps<{
  projectId: string
  /**
   * 当前知识库 id。概览的统计口径必须跟着当前知识库走：
   * 项目下可能有多个知识库，混在一起统计就答不出「这个库有多少内容」。
   * 空串 / undefined 表示「全部知识库」，即项目级口径。
   */
  spaceId?: string | null
}>()
const emit = defineEmits<{ 'open-doc': [documentId: string] }>()
const router = useRouter()
const permMatrix = ref<PermMatrixRow[]>([])
const permRole = ref('')
const permChecks = ref<{ action: string; expect: boolean; actual: boolean; ok: boolean; detail: string }[]>([])
const permOpen = ref(false)
const homeLayoutOrder = ref<string[]>(['health', 'quality', 'events', 'similar'])
const homeLayoutHidden = ref<Set<string>>(new Set())
function panelVisible(key: string) {
  return !homeLayoutHidden.value.has(key)
}
function panelOrderStyle(key: string) {
  const idx = homeLayoutOrder.value.indexOf(key)
  return { order: idx >= 0 ? idx : 99 }
}
async function loadHomeLayout() {
  if (!props.projectId || !props.spaceId) return
  try {
    const spaces = await knowledgeApi.listKnowledgeSpaces(props.projectId)
    const cur = spaces.find((s) => s.id === props.spaceId)
    const raw = (cur as { homeLayout?: string } | undefined)?.homeLayout || ''
    if (!raw.trim()) return
    const parsed = JSON.parse(raw) as { order?: string[]; hidden?: string[] }
    if (Array.isArray(parsed.order) && parsed.order.length) homeLayoutOrder.value = parsed.order
    if (Array.isArray(parsed.hidden)) homeLayoutHidden.value = new Set(parsed.hidden)
  } catch {
    /* ignore bad layout */
  }
}


const summary = ref<Awaited<ReturnType<typeof knowledgeApi.getKnowledgeSummaryLite>> | null>(null)
const loading = ref(false)
/** 最近活动（107）。 */
const events = ref<KnowledgeEvent[]>([])
/** 质量体检（101）。 */
const quality = ref<KnowledgeQualityItem[]>([])
/** 疑似重复文档（102）。 */
const similar = ref<KnowledgeSearchHit[][]>([])
/** 属性看板（034）。 */
const board = ref<knowledgeApiV5.DocBoardItem[]>([])
const boardGroupBy = ref<'status' | 'priority'>('status')
/** 业务标签词库（098）。 */
const dict = ref<knowledgeApiV5.TagDictEntry[]>([])
const dictTag = ref('')
const dictCategory = ref('')
const dictAliases = ref('')
/** 空间成员与角色（069）。 */
const membersVisible = ref(false)
/**
 * 冷启动裁剪（清单 v2 #85）：首屏只拉概览，其余面板可见时才拉。
 */
const gridRef = ref<HTMLElement | null>(null)
const loadedResources = ref<ColdStartResource[]>([])
/** 已经滚进视口的延后面板：进入视口才允许发请求。 */
const visibleResources = ref<ColdStartResource[]>([])
/** 空间代次：切换知识库时自增，迟到的响应直接丢弃。 */
let spaceEpoch = 0
let abortController: AbortController | null = null
let panelObserver: IntersectionObserver | null = null
/** 概览页关心的资源：概览先行，其余延后。 */
const OVERVIEW_SCOPE: readonly ColdStartResource[] = [
  'summary',
  'events',
  'quality',
  'similar',
  'board',
  'dict',
]

async function previewAndPurgeOrphans() {
  try {
    const prev = await knowledgeApi.previewKnowledgeOrphans(props.projectId)
    if (!prev.found) {
      ElMessage.success(prev.message || '没有孤儿节点')
      return
    }
    await ElMessageBox.confirm(prev.message + '。确认清理？', '孤儿节点清理', {
      type: 'warning',
      confirmButtonText: '清理',
      cancelButtonText: '取消',
    })
    const rep = await knowledgeApi.purgeKnowledgeOrphans(props.projectId)
    ElMessage.success(rep.message || `已删除 ${rep.deleted}`)
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(`清理失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function purgeExpiredShares() {
  try {
    const rows = await knowledgeApi.listExpiredKnowledgeShares(props.projectId)
    if (!rows.length) {
      ElMessage.success('没有过期分享链接')
      return
    }
    await ElMessageBox.confirm(`发现 ${rows.length} 条过期分享，确认批量撤销？`, '清理过期分享', {
      type: 'warning',
      confirmButtonText: '撤销',
      cancelButtonText: '取消',
    })
    const res = await knowledgeApi.purgeExpiredKnowledgeShares(props.projectId)
    ElMessage.success(`已撤销 ${res.revoked} 条`)
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(`清理失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function previewAndPurgeMediaOrphans() {
  try {
    const prev = await knowledgeApi.previewMediaOrphans(props.projectId)
    if (!prev.found) {
      ElMessage.success(prev.message || '没有媒体孤儿文件')
      return
    }
    const sample = (prev.items || []).slice(0, 5).map((i) => i.name || i.path).join('、')
    await ElMessageBox.confirm(
      `${prev.message}${sample ? '。例如：' + sample : ''}。确认清理？仍被引用的文件不会删除。`,
      '清理媒体孤儿文件',
      { type: 'warning', confirmButtonText: '清理', cancelButtonText: '取消' },
    )
    const rep = await knowledgeApi.purgeMediaOrphans(props.projectId)
    ElMessage.success(rep.message || `已删除 ${rep.deleted}`)
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(`清理失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function showAttachmentDownloadLogs() {
  try {
    const rows = await knowledgeApi.listAttachmentDownloads(props.projectId)
    if (!rows.length) {
      ElMessage.info('还没有附件下载记录（打包下载或面板下载后会出现）')
      return
    }
    const lines = rows.slice(0, 20).map((r, i) => `${i + 1}. ${r.createdAt} ${r.payload || r.nodeId || ''}`)
    await ElMessageBox.alert(lines.join('\n'), '附件下载日志', { confirmButtonText: '知道了' })
  } catch (err) {
    ElMessage.error(`读取失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function showPermissionEvents() {
  try {
    const rows = await knowledgeApi.listPermissionEvents(props.projectId)
    if (!rows.length) {
      ElMessage.info('还没有权限变更记录（调整节点可见性后会出现）')
      return
    }
    const lines = rows.slice(0, 20).map((r, i) => `${i + 1}. ${r.createdAt} ${r.payload || r.nodeId || ''}`)
    await ElMessageBox.alert(lines.join('\n'), '权限变更安全日志', { confirmButtonText: '知道了' })
  } catch (err) {
    ElMessage.error(`读取失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function showDocWatches() {
  try {
    const rows = await knowledgeApi.listDocWatches(props.projectId)
    if (!rows.length) {
      ElMessage.info('还没有订阅的文档；在文档页可点「订阅变更」')
      return
    }
    const lines = rows.slice(0, 20).map((r, i) => `${i + 1}. ${r.docId}`)
    await ElMessageBox.alert(lines.join('\n'), '我订阅的文档', { confirmButtonText: '知道了' })
  } catch (err) {
    ElMessage.error(`读取失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}


async function showAccessRequests() {
  try {
    const rows = await knowledgeApi.listAccessRequests(props.projectId, 'pending')
    if (!rows.length) {
      ElMessage.info('没有待处理的访问申请')
      return
    }
    const lines = rows.slice(0, 30).map((r, i) => `${i + 1}. ${r.id.slice(0, 8)}… doc=${r.docId.slice(0, 8)}… 申请人=${r.requesterId.slice(0, 8)}…`)
    const { value } = await ElMessageBox.prompt(
      lines.join('\n') + '\n\n输入序号并选择操作：批准填「批 序号」，拒绝填「拒 序号」',
      '访问申请',
      { confirmButtonText: '执行', cancelButtonText: '关闭', inputPlaceholder: '批 1 或 拒 1' },
    )
    const raw = String(value || '').trim()
    const m = raw.match(/^(批|拒)\s*(\d+)$/)
    if (!m) {
      ElMessage.warning('请输入「批 序号」或「拒 序号」')
      return
    }
    const idx = Number(m[2]) - 1
    const row = rows[idx]
    if (!row) {
      ElMessage.warning('序号无效')
      return
    }
    await knowledgeApi.decideAccessRequest(props.projectId, row.id, m[1] === '批')
    ElMessage.success(m[1] === '批' ? '已批准' : '已拒绝')
  } catch (err) {
    if ((err as { message?: string })?.message === 'cancel') return
    ElMessage.error(`处理失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}



async function showPermMatrix() {
  if (!props.projectId) return
  try {
    const [m, c] = await Promise.all([
      knowledgeApi.getPermissionMatrix(props.projectId),
      knowledgeApi.selfCheckPermissionMatrix(props.projectId),
    ])
    permMatrix.value = m.matrix || []
    permRole.value = c.role || ''
    permChecks.value = c.checks || []
    permOpen.value = true
  } catch (err) {
    ElMessage.error(`权限矩阵加载失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function showReadingReport() {
  await router.push({
    name: 'knowledge-reading-report',
    params: { projectId: props.projectId },
    query: props.spaceId ? { spaceId: props.spaceId } : {},
  })
}

async function showSpaceQuota() {
  if (!props.spaceId) {
    ElMessage.info('请先进入具体知识库再查看配额')
    return
  }
  try {
    const q = await knowledgeApi.getSpaceQuota(props.projectId, props.spaceId)
    const docs = q.maxDocs > 0 ? `${q.docCount}/${q.maxDocs}` : `${q.docCount}/不限`
    const bytes = q.maxAttachmentBytes > 0
      ? `${q.attachmentBytes}/${q.maxAttachmentBytes}`
      : `${q.attachmentBytes}/不限`
    await ElMessageBox.alert(
      `文档数：${docs}${q.docsExceeded ? '（已超额）' : ''}\n附件容量（字节）：${bytes}${q.bytesExceeded ? '（已超额）' : ''}\n\n可在空间设置里配置 maxDocs / maxAttachmentBytes。`,
      '空间配额',
      { confirmButtonText: '知道了' },
    )
  } catch (err) {
    ElMessage.error(`读取失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function createMeetingMinutesDoc() {
  try {
    const node = await knowledgeApi.createKnowledgeNode(props.projectId, {
      spaceId: props.spaceId || undefined,
      nodeType: 'doc',
      title: '会议纪要',
      createDoc: true,
      icon: '📝',
    })
    if (!node.documentId) {
      ElMessage.warning('已建节点但没有文档 ID')
      return
    }
    ElMessage.success('已创建会议纪要文档，可在文档页打开「会议纪要」面板完善')
    emit('open-doc', node.documentId)
  } catch (err) {
    ElMessage.error(`创建失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function repairDeadLinks() {
  try {
    const res = await knowledgeApi.repairDanglingRefs(props.projectId, props.spaceId)
    ElMessage.success(res.repaired ? `已清理 ${res.repaired} 条失效引用` : '没有可清理的死链')
    await load()
  } catch (err) {
    ElMessage.error(`修复失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

const healthLabels: Record<string, string> = {
  no_title: '缺标题',
  empty_doc: '正文为空',
  stale: '久未更新',
  no_summary: '缺摘要',
  dangling_ref: '失效引用',
}

/** 健康度徽标语义色：按问题严重度分档。 */
const healthTones: Record<string, string> = {
  no_title: 'danger',
  empty_doc: 'warning',
  stale: 'info',
  no_summary: 'purple',
  dangling_ref: 'danger',
}

/** 质量体检徽标语义色（kind 是后端返回的中文分类）。 */
const qualityTones: Record<string, string> = {
  缺少摘要: 'purple',
  空文档: 'warning',
  空段落: 'info',
  重复表述: 'cyan',
  超长文档: 'muted',
}

const cards = computed(() => {
  const s = summary.value
  if (!s) return []
  return [
    { label: '目录节点', value: s.nodeCount, icon: Grid, tone: 'info' },
    { label: '内容文档', value: s.docCount, icon: Reading, tone: 'cyan' },
    { label: '文件夹', value: s.folderCount, icon: Folder, tone: 'purple' },
    { label: '标签', value: s.tagCount, icon: PriceTag, tone: 'success' },
    { label: '评论', value: s.commentCount, icon: ChatDotRound, tone: 'warning' },
    { label: '未解决评论', value: s.openComments, icon: Tickets, tone: 'danger' },
  ]
})

/**
 * 首屏只加载概览汇总。
 *
 * 之前这里一次并发 6 个请求（概览 / 活动 / 体检 / 重复 / 看板 / 词库），
 * 首屏被最慢的那个拖住；现在概览先落地，其余面板等可见了再补。
 */
async function loadSummary() {
  const epoch = spaceEpoch
  abortController?.abort()
  abortController = new AbortController()
  loading.value = true
  try {
    const lite = await knowledgeApi.getKnowledgeSummaryLite(
      props.projectId,
      props.spaceId || undefined,
      { signal: abortController.signal },
    )
    if (epoch !== spaceEpoch) return
    summary.value = lite
    // 必须先收掉 loading：网格挂在 v-else-if="summary" 分支上，
    // loading 还是 true 时 gridRef 还没挂上，observer 建不起来，
    // 延后资源就永远不会被加载。
    loading.value = false
    await nextTick()
    observeDeferredPanels()
  } catch {
    if (epoch === spaceEpoch) summary.value = null
  } finally {
    if (epoch === spaceEpoch) loading.value = false
  }
}

/** 延后资源：面板进入视口（或用户点开）时才发请求。 */
async function loadResource(resource: ColdStartResource) {
  if (
    !shouldLoadNow(resource, {
      loaded: loadedResources.value,
      visible: visibleResources.value,
    })
  ) {
    return
  }
  const epoch = spaceEpoch
  const spaceId = props.spaceId || undefined
  try {
    if (resource === 'events') {
      const rows = await knowledgeApi.listKnowledgeEvents(props.projectId, 20, spaceId)
      if (epoch !== spaceEpoch) return
      events.value = rows
    } else if (resource === 'quality') {
      const rows = await knowledgeApi.listQualityIssues(props.projectId, 50, spaceId)
      if (epoch !== spaceEpoch) return
      quality.value = rows
    } else if (resource === 'similar') {
      const rows = await knowledgeApi.listSimilarDocs(props.projectId, spaceId)
      if (epoch !== spaceEpoch) return
      similar.value = rows
    } else if (resource === 'board') {
      const rows = await knowledgeApiV5.getDocPropsBoard(props.projectId, spaceId)
      if (epoch !== spaceEpoch) return
      board.value = rows
    } else if (resource === 'dict') {
      const rows = await knowledgeApiV5.listTagDict(props.projectId)
      if (epoch !== spaceEpoch) return
      dict.value = rows
    } else {
      return
    }
    if (epoch !== spaceEpoch) return
    loadedResources.value = [...loadedResources.value, resource]
  } catch {
    // 延后资源失败不阻塞概览：面板保持空态，下次可见时还能再试。
  }
}

/** 观察延后面板，进入视口前 240px 就开始预取。 */
function observeDeferredPanels() {
  panelObserver?.disconnect()
  panelObserver = null
  if (!gridRef.value) return
  if (typeof IntersectionObserver === 'undefined') {
    // 环境不支持观察：首屏之后补齐延后资源，避免面板永远空着。
    for (const resource of COLD_START_DEFERRED) void loadResource(resource)
    return
  }
  panelObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const resource = (entry.target as HTMLElement).dataset
          .coldResource as ColdStartResource | undefined
        if (!resource) continue
        if (!visibleResources.value.includes(resource)) {
          visibleResources.value = [...visibleResources.value, resource]
        }
        void loadResource(resource).then(() => {
          if (loadedResources.value.includes(resource)) {
            panelObserver?.unobserve(entry.target)
          }
        })
      }
    },
    { rootMargin: '240px 0px' },
  )
  for (const element of gridRef.value.querySelectorAll('[data-cold-resource]')) {
    panelObserver.observe(element)
  }
}

async function load() {
  void loadHomeLayout()
  // 切空间：作废旧请求、清空已加载标记，避免把上一个库的数据留在面板里。
  spaceEpoch += 1
  abortController?.abort()
  panelObserver?.disconnect()
  loadedResources.value = []
  visibleResources.value = []
  events.value = []
  quality.value = []
  similar.value = []
  board.value = []
  dict.value = []
  // 冷启动计划：概览立刻拉，其余面板等可见了再拉。
  const plan = planColdStart({ loaded: loadedResources.value, scope: OVERVIEW_SCOPE })
  if (plan.immediate.includes('summary')) await loadSummary()
}

/** 整空间打包导出（092/095）。 */

async function unifiedExport(kind: 'tree' | 'zip' | 'site') {
  // 统一导出入口：Markdown 目录树 / ZIP 整库 / 静态站，均走既有鉴权 API。
  if (kind === 'tree') return exportTree()
  if (kind === 'site') return exportStaticSite()
  return exportSpace()
}

/** 条 100：本机 IndexedDB 只读快照（目录 + 富文本正文；无后台同步/冲突合并）。 */
async function saveOfflineCatalogSnapshot() {
  if (!props.spaceId) {
    ElMessage.warning('请先选择知识库')
    return
  }
  try {
    const nodes = await knowledgeApi.getKnowledgeTree(props.projectId, props.spaceId)
    const snapNodes: KbOfflineNode[] = (nodes || []).map((n) => ({
      id: n.id,
      title: n.title || '未命名',
      nodeType: n.nodeType,
      parentId: n.parentId ?? null,
    }))
    const bodies = await fillKbOfflineBodies(snapNodes, nodes || [], async (documentId) => {
      const doc = await getDocument(documentId)
      if (doc.canvasType && doc.canvasType !== 'doc') return undefined
      const html = (doc.currentData as { html?: unknown } | null)?.html
      return typeof html === 'string' ? html : undefined
    })
    const sheets = await fillKbOfflineSheetBodies(snapNodes, nodes || [], async (nodeId) => {
      const row = await knowledgeApi.getNodeData(props.projectId, nodeId)
      return row?.data
    })
    const canvases = await fillKbOfflineCanvasBodies(snapNodes, nodes || [], async (documentId) => {
      const doc = await getDocument(documentId)
      return doc?.currentData
    })
    const mindmaps = await fillKbOfflineMindmapBodies(snapNodes, nodes || [], async (nodeId) => {
      const row = await knowledgeApi.getNodeData(props.projectId, nodeId)
      return row?.data
    })
    const attachments = await fillKbOfflineAttachments(
      snapNodes,
      nodes || [],
      async (nodeId) => {
        const row = await knowledgeApi.getNodeData(props.projectId, nodeId)
        return row?.data
      },
      async (path, name) => {
        try {
          const loaded = await loadAttachment(path, name)
          return { blob: loaded.blob, name: loaded.name, mime: loaded.mime }
        } catch {
          return undefined
        }
      },
    )
    await saveKbOfflineSnapshot({
      spaceId: props.spaceId,
      spaceName: props.spaceId,
      savedAt: Date.now(),
      nodes: snapNodes,
    })
    ElMessage.success(
      `已写入本机离线快照（${snapNodes.length} 个节点，含正文 ${bodies} 篇、表格 ${sheets} 张、画布 ${canvases} 张、导图 ${mindmaps} 张、附件节点 ${attachments.nodes} 个/已缓存文件 ${attachments.cached}；无后台同步）`,
    )
  } catch (err) {
    ElMessage.error(`离线快照失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function showOfflineCatalogSnapshot() {
  if (!props.spaceId) return
  try {
    const snap = await loadKbOfflineSnapshot(props.spaceId)
    if (!snap) {
      ElMessage.info('本机还没有该库的离线目录快照')
      return
    }
    const withBody = snap.nodes.filter((n) => typeof n.html === 'string')
    const attNodes = listKbOfflineAttachmentNodes(snap.nodes)
    const lines = withBody.length
      ? withBody
          .slice(0, 40)
          .map((n, i) => `${i + 1}. [${n.nodeType}] ${n.title}`)
          .join('\n')
      : snap.nodes
          .slice(0, 40)
          .map((n) => `${n.nodeType} · ${n.title}`)
          .join('\n')
    const attSummary = attNodes.length
      ? '\n附件节点：\n' + attNodes.slice(0, 20).map((n, i) => {
          const cached = n.files.filter((f) => f.cached).length
          return `A${i + 1}. ${n.title}（${n.files.length} 文件，已缓存 ${cached}）`
        }).join('\n')
      : ''
    let bodyPreview = ''
    if (withBody.length || attNodes.length) {
      try {
        const { value } = await ElMessageBox.prompt(
          `保存于 ${formatDateTime(snap.savedAt)}\n共 ${snap.nodes.length} 节点，含正文 ${withBody.length} 篇，附件节点 ${attNodes.length} 个（只读，无后台同步）\n\n${lines || '空'}${attSummary}\n\n输入序号查看正文（1-${withBody.length || 0}），或 A序号下载附件（如 A1）：`,
          '本机离线快照',
          { inputPlaceholder: '例如 1 或 A1', inputValidator: () => true },
        )
        const raw = String(value || '').trim()
        const attMatch = /^A(\d+)$/i.exec(raw)
        if (attMatch) {
          const aidx = Number.parseInt(attMatch[1], 10) - 1
          const pickedAtt = attNodes[aidx]
          const node = snap.nodes.find((n) => n.id === pickedAtt?.nodeId)
          if (!pickedAtt || !node?.attachments?.length) {
            ElMessage.info('没有该附件节点')
            return
          }
          const fileLines = node.attachments
            .map((f, i) => `${i + 1}. ${f.name}${f.blob ? '（可下载）' : '（仅元数据）'}`)
            .join('\n')
          const { value: fileValue } = await ElMessageBox.prompt(
            `${pickedAtt.title}\n\n${fileLines}\n\n输入文件序号下载已缓存原文件：`,
            '离线附件',
            { inputPlaceholder: '例如 1', inputValidator: () => true },
          )
          const fidx = Number.parseInt(String(fileValue || '').trim(), 10) - 1
          const file = node.attachments[fidx]
          if (!file) {
            ElMessage.info('序号无效')
            return
          }
          if (!file.blob) {
            ElMessage.warning(`「${file.name}」未缓存原文件（可能无权限或超限），仅有元数据`)
            return
          }
          downloadAttachment(file.blob, file.name)
          ElMessage.success(`已下载离线附件「${file.name}」`)
          return
        }
        const idx = Number.parseInt(raw, 10) - 1
        const picked = withBody[idx]
        if (picked) bodyPreview = `${picked.title}\n\n${kbOfflineHtmlToText(picked.html || '').slice(0, 4000) || '（空）'}`
      } catch {
        return
      }
    } else {
      await ElMessageBox.alert(
        `保存于 ${formatDateTime(snap.savedAt)}\n共 ${snap.nodes.length} 节点（只读目录，无正文）\n\n${lines || '空'}`,
        '本机离线目录快照',
      )
      return
    }
    if (bodyPreview) await ElMessageBox.alert(bodyPreview, '离线正文（只读）')
  } catch (err) {
    ElMessage.error(`读取离线快照失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function showMediaRefs() {
  try {
    const rows = await knowledgeApi.listMediaReferenceView(props.projectId)
    const lines = rows.slice(0, 30).map((r) => {
      const docs = (r.docs || []).map((d) => d.title || d.docId || d.nodeId).join('、')
      return `${r.originalName || r.assetId} · 引用 ${r.refCount}${docs ? ' → ' + docs : ''}`
    }).join('\n')
    await ElMessageBox.alert(lines || '暂无附件引用', '附件引用视图')
  } catch (err) {
    ElMessage.error(`加载附件引用失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function showUnifiedApprovals() {
  try {
    const rows = await knowledgeApi.listUnifiedApprovals(props.projectId)
    const access = rows.filter((r) => r.kind === 'access')
    const reviews = rows.filter((r) => r.kind === 'review')
    if (!access.length && !reviews.length && !rows.some((r) => r.kind === 'suggestion')) {
      const lines = rows.slice(0, 40).map((r) => `[${r.kind}] ${r.title} · ${r.status}`).join('\n')
      await ElMessageBox.alert(lines || '暂无待办审批', '统一审批')
      return
    }
    // 访问申请：逐条批准/拒绝
    for (const item of access.slice(0, 10)) {
      try {
        await ElMessageBox.confirm(
          `${item.title}\n申请 ID：${item.id}\n文档：${item.refId || '—'}`,
          '统一审批 · 访问申请',
          { confirmButtonText: '批准', cancelButtonText: '拒绝', distinguishCancelAndClose: true },
        )
        await knowledgeApi.decideAccessRequest(props.projectId, item.id, true)
        ElMessage.success('已批准')
      } catch (e) {
        if (e === 'cancel') {
          await knowledgeApi.decideAccessRequest(props.projectId, item.id, false)
          ElMessage.info('已拒绝')
        } else if (e === 'close') {
          break
        }
      }
    }
    // 条 89：建议修订可按单条（item.id=suggestionId）或整篇（无 suggestionId）接受/拒绝。
    const suggestions = rows.filter((r) => r.kind === 'suggestion')
    for (const item of suggestions.slice(0, 10)) {
      const docId = item.refId || item.id
      const suggestionId = item.refId && item.id && item.id !== item.refId ? item.id : ''
      const scopeLabel = suggestionId ? `本条建议 ${suggestionId}` : '本篇全部建议'
      try {
        await ElMessageBox.confirm(
          `${item.title}\n文档：${docId}\n处理范围：${scopeLabel}\n「接受」保留插入建议、删除被标记删除的内容；「拒绝」相反。关闭则跳过。`,
          '统一审批 · 建议修订',
          {
            confirmButtonText: suggestionId ? '接受本条' : '接受全部',
            cancelButtonText: suggestionId ? '拒绝本条' : '拒绝全部',
            distinguishCancelAndClose: true,
          },
        )
        try {
          const res = await knowledgeApi.decideDocSuggestions(
            props.projectId,
            docId,
            'accept',
            suggestionId || undefined,
          )
          ElMessage.success(`已接受 ${res.decided} 处建议` + (typeof res.remaining === 'number' ? `（剩余 ${res.remaining}）` : ''))
          if (typeof res.remaining === 'number' && res.remaining > 0) {
            void decideRemainingSuggestions(docId, 'accept', res.remaining)
          }
        } catch (err) {
          ElMessage.error(`接受建议失败：${(err as Error)?.message ?? '未知错误'}`)
        }
      } catch (e) {
        if (e === 'cancel') {
          try {
            const res = await knowledgeApi.decideDocSuggestions(
              props.projectId,
              docId,
              'reject',
              suggestionId || undefined,
            )
            ElMessage.info(`已拒绝 ${res.decided} 处建议` + (typeof res.remaining === 'number' ? `（剩余 ${res.remaining}）` : ''))
            if (typeof res.remaining === 'number' && res.remaining > 0) {
              void decideRemainingSuggestions(docId, 'reject', res.remaining)
            }
          } catch (err) {
            ElMessage.error(`拒绝建议失败：${(err as Error)?.message ?? '未知错误'}`)
          }
        }
      }
    }
    // 文档评审：可推进或退回（拒绝）
    for (const item of reviews.slice(0, 10)) {
      const stage = item.status || ''
      let forward = 'approve'
      let forwardLabel = '推进'
      if (stage === 'review' || stage === 'pending') {
        forward = 'approve'
        forwardLabel = '批准进入下一阶段'
      } else if (stage === 'approve') {
        forward = 'publish'
        forwardLabel = '发布'
      } else {
        forward = 'approve'
      }
      try {
        await ElMessageBox.confirm(
          `${item.title}\n文档：${item.refId || item.id}\n当前阶段：${stage}`,
          '统一审批 · 文档评审',
          {
            confirmButtonText: forwardLabel,
            cancelButtonText: '退回/拒绝',
            distinguishCancelAndClose: true,
          },
        )
        await knowledgeApi.actDocReview(props.projectId, item.refId || item.id, forward)
        ElMessage.success('评审已推进')
      } catch (e) {
        if (e === 'cancel') {
          try {
            await knowledgeApi.actDocReview(props.projectId, item.refId || item.id, 'back')
            ElMessage.info('已退回写作阶段')
          } catch (err) {
            ElMessage.error(`退回失败：${(err as Error)?.message ?? '未知错误'}`)
          }
        } else if (e === 'close') {
          break
        } else if (e !== 'cancel') {
          // confirm 抛出的业务错误
          const msg = (e as Error)?.message
          if (msg) ElMessage.error(msg)
        }
      }
    }
  } catch (err) {
    ElMessage.error(`加载审批失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}


/** 条 89：统一审批里处理完一条后，若还有剩余可一键整篇收尾。 */
async function decideRemainingSuggestions(docId: string, mode: 'accept' | 'reject', remaining: number) {
  if (!docId || !(remaining > 0)) return
  try {
    await ElMessageBox.confirm(
      '该文档还剩 ' + remaining + ' 处建议。是否对剩余全部' + (mode === 'accept' ? '接受' : '拒绝') + '？',
      '建议任务队列',
      { confirmButtonText: mode === 'accept' ? '全部接受剩余' : '全部拒绝剩余', cancelButtonText: '稍后再说', type: 'info' },
    )
  } catch {
    return
  }
  try {
    const res = await knowledgeApi.decideDocSuggestions(props.projectId, docId, mode)
    ElMessage.success((mode === 'accept' ? '已接受剩余 ' : '已拒绝剩余 ') + res.decided + ' 处' + (typeof res.remaining === 'number' ? '（仍剩 ' + res.remaining + '）' : ''))
  } catch (err) {
    ElMessage.error('处理剩余建议失败：' + ((err as Error)?.message ?? '未知错误'))
  }
}

async function runSpaceBackup() {
  if (!props.spaceId) {
    ElMessage.warning('请先选择知识库')
    return
  }
  try {
    const res = await knowledgeApi.backupSpaceNow(props.projectId, props.spaceId)
    ElMessage.success(`备份完成 ${res.bytes} 字节`)
  } catch (err) {
    ElMessage.error(`备份失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function showBackupHistory() {
  if (!props.spaceId) {
    ElMessage.warning('请先选择知识库')
    return
  }
  try {
    const rows = await knowledgeApi.listSpaceBackups(props.projectId, props.spaceId)
    const lines = rows
      .slice(0, 20)
      .map((r) => `${r.createdAt} · ${r.bytes} 字节 · ${r.path}`)
      .join('\n')
    await ElMessageBox.alert((lines ? '说明：本地磁盘备份，非对象存储/Git。\n\n' + lines : '暂无本地备份文件（非对象存储/Git）'), '备份历史（本地）')
  } catch (err) {
    ElMessage.error(`加载备份历史失败：${(err as Error)?.message ?? '未知错误'}`)
  }
}

async function configureBackupSchedule() {
  if (!props.spaceId) {
    ElMessage.warning('请先选择知识库')
    return
  }
  try {
    const cur = await knowledgeApi.getBackupSchedule(props.projectId, props.spaceId)
    const { value } = await ElMessageBox.prompt(
      '本地定时备份间隔（小时）。说明：只写本机磁盘，不是对象存储/Git。当前：'
      + (cur.enabled ? '已开启' : '未开启')
      + ' / '
      + (cur.intervalHours || 24)
      + ' 小时。输入 0 关闭；1–720 开启。',
      '定时备份（本地）',
      {
        inputValue: String(cur.enabled ? (cur.intervalHours || 24) : 0),
        confirmButtonText: '保存',
        cancelButtonText: '取消',
        inputPattern: /^\d{1,4}$/,
        inputErrorMessage: '请输入 0–720 的整数小时',
      },
    )
    const hours = Number(value)
    if (!Number.isFinite(hours) || hours < 0 || hours > 720) {
      ElMessage.warning('间隔需在 0–720 小时')
      return
    }
    const enabled = hours > 0
    const intervalHours = enabled ? Math.max(1, Math.floor(hours)) : 24
    await knowledgeApi.putBackupSchedule(props.projectId, props.spaceId, enabled, intervalHours)
    ElMessage.success(enabled ? ('已开启本地定时备份：每 ' + intervalHours + ' 小时') : '已关闭本地定时备份')
  } catch (err) {
    if ((err as string) === 'cancel' || (err as { message?: string })?.message === 'cancel') return
    ElMessage.error('保存定时备份失败：' + ((err as Error)?.message ?? '未知错误'))
  }
}

async function exportSpace() {
  try {
    await knowledgeApi.exportKnowledgeSpaceZip(props.projectId, props.spaceId || undefined)
    ElMessage.success('已导出知识空间压缩包')
  } catch {
    ElMessage.error('导出失败')
  }
}

async function exportStaticSite() {
  try {
    await knowledgeApi.exportKnowledgeStaticSite(props.projectId, props.spaceId || undefined)
    ElMessage.success('已导出静态站 ZIP（超大库会被服务端拒绝）')
  } catch (err) {
    const msg = (err as Error)?.message || ''
    ElMessage.error(msg.includes('体积') || msg.includes('too large') || msg.includes('export') ? (msg || '静态站过大，请缩小范围') : '静态站导出失败')
  }
}

const eventLabels: Record<string, string> = {
  'node.create': '新建节点',
  'node.update': '更新节点',
  'node.meta': '修改节点信息',
  'node.move': '移动节点',
  'node.delete': '删除节点',
  'doc.update': '更新文档',
  'doc.publish': '发布文档',
  'comment.create': '新增评论',
  'share.access': '通过链接访问',
}

/** 属性看板：按状态或优先级分组。 */
const boardGroups = computed(() => {
  const key = boardGroupBy.value
  const map = new Map<string, knowledgeApiV5.DocBoardItem[]>()
  for (const item of board.value) {
    const group = (item[key] || '未设置') as string
    const list = map.get(group) ?? []
    list.push(item)
    map.set(group, list)
  }
  const order = key === 'status' ? ['draft', 'published', 'archived'] : ['urgent', 'high', 'normal', 'low']
  return [...map.entries()].sort((a, b) => {
    const ia = order.indexOf(a[0])
    const ib = order.indexOf(b[0])
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })
})

/** 看板分组名本地化：后端给的是英文状态码。 */
const boardLabels: Record<string, string> = {
  draft: '草稿',
  published: '已发布',
  archived: '已归档',
  urgent: '紧急',
  high: '高',
  normal: '普通',
  low: '低',
}

/** 词库维护（098）。 */
async function addDictEntry() {
  if (!dictTag.value.trim()) {
    ElMessage.warning('请输入词条')
    return
  }
  try {
    await knowledgeApiV5.addTagDict(props.projectId, {
      tag: dictTag.value.trim(),
      category: dictCategory.value.trim(),
      aliases: dictAliases.value.trim(),
    })
    dictTag.value = ''
    dictCategory.value = ''
    dictAliases.value = ''
    dict.value = await knowledgeApiV5.listTagDict(props.projectId)
    ElMessage.success('已加入词库')
  } catch {
    ElMessage.error('加入词库失败')
  }
}

async function removeDictEntry(entry: knowledgeApiV5.TagDictEntry) {
  await knowledgeApiV5.deleteTagDict(props.projectId, entry.id)
  dict.value = await knowledgeApiV5.listTagDict(props.projectId)
}

async function exportTree() {
  const res = await knowledgeApi.exportKnowledgeTree(props.projectId, props.spaceId || undefined)
  const blob = new Blob([res.content], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = res.filename || 'knowledge-tree.md'
  a.click()
  URL.revokeObjectURL(url)
  ElMessage.success('已导出 Markdown 目录树')
}

onMounted(load)
onBeforeUnmount(() => {
  abortController?.abort()
  panelObserver?.disconnect()
  panelObserver = null
})
// 切换知识库要重算：概览统计的是「当前知识库」的汇总。
watch(() => props.spaceId, load)
</script>

<template>
  <section class="kn-home">
    <SpaceMembers v-model="membersVisible" :project-id="props.projectId" :space-id="props.spaceId" />

    <header class="kn-home__head">
      <div class="kn-home__head-text">
        <h2>空间概览</h2>
        <p>知识库的规模、活跃度与待补内容。</p>
      </div>
      <div class="kn-home__actions">
        <el-button size="small" :icon="Download" @click="unifiedExport('tree')">导出 Markdown</el-button>
        <el-button size="small" :icon="Box" @click="unifiedExport('zip')">导出 ZIP</el-button>
        <el-button size="small" :icon="Download" @click="unifiedExport('site')">导出静态站</el-button>
        <el-button size="small" @click="saveOfflineCatalogSnapshot">本机离线快照</el-button>
        <el-button size="small" @click="showOfflineCatalogSnapshot">查看离线快照</el-button>
        <el-button size="small" @click="showMediaRefs">附件引用</el-button>
        <el-button size="small" @click="showUnifiedApprovals">统一审批</el-button>
        <el-button size="small" @click="runSpaceBackup">立即备份</el-button>
        <el-button size="small" @click="showBackupHistory">备份历史</el-button>
        <el-button size="small" @click="configureBackupSchedule">定时备份</el-button>
        <el-button size="small" type="primary" :icon="User" @click="membersVisible = true">空间成员</el-button>
      </div>
    </header>

    <div v-if="loading" class="kn-home__empty">
      <el-skeleton :rows="6" animated />
    </div>

    <template v-else-if="summary">
      <!-- KPI -->
      <div class="kn-home__cards">
        <div
          v-for="card in cards"
          :key="card.label"
          class="ent-stat"
          :style="{
            '--ent-stat-accent': `var(--ent-${card.tone})`,
            '--ent-stat-soft': `var(--ent-${card.tone}-soft)`,
          }"
        >
          <span class="ent-stat__icon"><el-icon><component :is="card.icon" /></el-icon></span>
          <span class="ent-stat__body">
            <span class="ent-stat__value">{{ card.value }}</span>
            <span class="ent-stat__label">{{ card.label }}</span>
          </span>
        </div>
      </div>

      <div class="kn-home__ops" aria-label="空间运维入口">
        <button
          v-if="summary.health.some((h) => h.kind === 'dangling_ref')"
          type="button"
          class="kn-home__ops-btn"
          @click="repairDeadLinks"
        >一键修复死链</button>
        <button type="button" class="kn-home__ops-btn" @click="previewAndPurgeOrphans">清理孤儿节点</button>
        <button type="button" class="kn-home__ops-btn" @click="previewAndPurgeMediaOrphans">清理媒体孤儿</button>
        <button type="button" class="kn-home__ops-btn" @click="showAttachmentDownloadLogs">附件下载日志</button>
        <button type="button" class="kn-home__ops-btn" @click="showPermissionEvents">权限变更日志</button>
        <button type="button" class="kn-home__ops-btn" @click="showDocWatches">我的订阅</button>
        <button type="button" class="kn-home__ops-btn" @click="showAccessRequests">访问申请</button>
        <button type="button" class="kn-home__ops-btn" @click="showSpaceQuota">空间配额</button>
        <button type="button" class="kn-home__ops-btn" @click="showReadingReport">阅读报表</button>
        <button type="button" class="kn-home__ops-btn" @click="showPermMatrix">权限矩阵</button>
        <button type="button" class="kn-home__ops-btn" @click="createMeetingMinutesDoc">新建会议纪要</button>
        <button type="button" class="kn-home__ops-btn" @click="purgeExpiredShares">清理过期分享</button>
      </div>

      <div ref="gridRef" class="kn-home__grid">
        <!-- 健康度检查 -->
        <section v-show="panelVisible('health')" class="ent-card ent-card--tg-red" :style="panelOrderStyle('health')">
          <div class="ent-card__head">
            <span class="ent-card__icon"><el-icon><Warning /></el-icon></span>
            <span class="ent-card__title">健康度检查</span>
            <span v-if="summary.health.length" class="ent-card__count">{{ summary.health.length }}</span>
          </div>
          <div class="ent-card__body">
            <div v-if="!summary.health.length" class="ent-empty">
              <span class="ent-empty__icon"><el-icon><CircleCheck /></el-icon></span>
              <span>没有发现问题，知识库状态良好。</span>
            </div>
            <ul v-else class="ent-list">
              <li v-for="(item, index) in summary.health" :key="index" class="ent-list__row">
                <span class="ent-list__main">
                  <button
                    type="button"
                    class="ent-list__title"
                    @click="emit('open-doc', item.docId)"
                  >
                    {{ item.title || '未命名文档' }}
                  </button>
                  <span class="ent-badge" :class="`ent-badge--${healthTones[item.kind] || 'muted'}`">
                    {{ healthLabels[item.kind] || item.kind }}
                  </span>
                </span>
                <span class="ent-list__msg">{{ item.message }}</span>
              </li>
            </ul>
          </div>
        </section>

        <!-- 质量体检 -->
        <section v-show="panelVisible('quality')" class="ent-card ent-card--tg-purple" data-cold-resource="quality" :style="panelOrderStyle('quality')">
          <div class="ent-card__head">
            <span class="ent-card__icon"><el-icon><Tickets /></el-icon></span>
            <span class="ent-card__title">质量体检</span>
            <span v-if="quality.length" class="ent-card__count">{{ quality.length }}</span>
          </div>
          <div class="ent-card__body">
            <div v-if="!quality.length" class="ent-empty">
              <span class="ent-empty__icon"><el-icon><CircleCheck /></el-icon></span>
              <span>没有发现质量问题。</span>
            </div>
            <ul v-else class="ent-list">
              <li v-for="(item, index) in quality.slice(0, 20)" :key="index" class="ent-list__row">
                <span class="ent-list__main">
                  <button
                    type="button"
                    class="ent-list__title"
                    @click="emit('open-doc', item.docId)"
                  >
                    {{ item.title || '未命名文档' }}
                  </button>
                  <span class="ent-badge" :class="`ent-badge--${qualityTones[item.kind] || 'muted'}`">
                    {{ item.kind }}
                  </span>
                </span>
                <span class="ent-list__msg">{{ item.detail }} · {{ item.suggest }}</span>
              </li>
            </ul>
          </div>
        </section>

        <!-- 最近活动 -->
        <section v-show="panelVisible('events')" class="ent-card ent-card--tg-blue" data-cold-resource="events" :style="panelOrderStyle('events')">
          <div class="ent-card__head">
            <span class="ent-card__icon"><el-icon><Promotion /></el-icon></span>
            <span class="ent-card__title">最近活动</span>
            <span v-if="events.length" class="ent-card__count">{{ events.length }}</span>
          </div>
          <div class="ent-card__body">
            <div v-if="!events.length" class="ent-empty">
              <span class="ent-empty__icon"><el-icon><Promotion /></el-icon></span>
              <span>还没有活动记录。</span>
            </div>
            <ul v-else class="ent-list">
              <li v-for="event in events" :key="event.id" class="ent-list__row">
                <span class="ent-list__main">
                  <span class="ent-badge ent-badge--info">
                    {{ eventLabels[event.eventType] || event.eventType }}
                  </span>
                </span>
                <span class="ent-list__meta">{{ formatDateTime(event.createdAt) }}</span>
              </li>
            </ul>
          </div>
        </section>

        <!-- 疑似重复文档 -->
        <section v-show="panelVisible('similar')" class="ent-card ent-card--tg-cyan kn-home__panel--similar" data-cold-resource="similar" :style="panelOrderStyle('similar')">
          <div class="ent-card__head">
            <span class="ent-card__icon"><el-icon><CopyDocument /></el-icon></span>
            <span class="ent-card__title">疑似重复文档</span>
            <span v-if="similar.length" class="ent-card__count">{{ similar.length }}</span>
          </div>
          <div class="ent-card__body">
            <div v-if="!similar.length" class="ent-empty">
              <span class="ent-empty__icon"><el-icon><CircleCheck /></el-icon></span>
              <span>没有发现重复文档。</span>
            </div>
            <ul v-else class="ent-list">
              <li v-for="(group, index) in similar" :key="index" class="ent-list__row">
                <span class="ent-list__main">
                  <button
                    v-for="item in group"
                    :key="item.nodeId"
                    type="button"
                    class="ent-list__title"
                    @click="item.documentId && emit('open-doc', item.documentId)"
                  >
                    {{ item.title }}
                  </button>
                </span>
                <span class="ent-badge ent-badge--muted">{{ group.length }} 篇</span>
              </li>
            </ul>
          </div>
        </section>

        <!-- 业务标签词库 -->
        <section class="ent-card ent-card--tg-green" data-cold-resource="dict">
          <div class="ent-card__head">
            <span class="ent-card__icon"><el-icon><Collection /></el-icon></span>
            <span class="ent-card__title">业务标签词库</span>
            <span v-if="dict.length" class="ent-card__count">{{ dict.length }}</span>
          </div>
          <div class="ent-card__body">
            <div class="kn-home__dict">
              <el-input v-model="dictTag" size="small" placeholder="词条" style="width: 110px" />
              <el-input v-model="dictCategory" size="small" placeholder="分类" style="width: 90px" />
              <el-input v-model="dictAliases" size="small" placeholder="别名（逗号分隔）" style="width: 140px" />
              <el-button size="small" type="primary" @click="addDictEntry">添加</el-button>
            </div>
            <div v-if="!dict.length" class="ent-empty">
              <span class="ent-empty__icon"><el-icon><PriceTag /></el-icon></span>
              <span>词库还是空的：统一标签命名后，标签推荐会更准。</span>
            </div>
            <ul v-else class="ent-list">
              <li v-for="entry in dict" :key="entry.id" class="ent-list__row">
                <span class="ent-list__main">
                  <span class="ent-list__title ent-list__title--plain">{{ entry.tag }}</span>
                  <span v-if="entry.category" class="ent-badge ent-badge--info">{{ entry.category }}</span>
                </span>
                <span v-if="entry.aliases" class="ent-list__meta">{{ entry.aliases }}</span>
                <el-button size="small" text type="danger" @click="removeDictEntry(entry)">删除</el-button>
              </li>
            </ul>
          </div>
        </section>

        <!-- 最近更新 -->
        <section class="ent-card ent-card--tg-blue">
          <div class="ent-card__head">
            <span class="ent-card__icon"><el-icon><Promotion /></el-icon></span>
            <span class="ent-card__title">最近更新</span>
            <span v-if="summary.recentUpdates.length" class="ent-card__count">
              {{ summary.recentUpdates.length }}
            </span>
          </div>
          <div class="ent-card__body">
            <div v-if="!summary.recentUpdates.length" class="ent-empty">
              <span class="ent-empty__icon"><el-icon><Reading /></el-icon></span>
              <span>还没有内容。</span>
            </div>
            <ul v-else class="ent-list">
              <li v-for="node in summary.recentUpdates" :key="node.id" class="ent-list__row">
                <span class="ent-list__main">
                  <button
                    type="button"
                    class="ent-list__title"
                    @click="node.documentId && emit('open-doc', node.documentId)"
                  >
                    <IconGlyph :char="node.icon" :size="14" /> {{ node.title }}
                  </button>
                </span>
                <span class="ent-list__meta">{{ formatDateTime(node.updatedAt) }}</span>
              </li>
            </ul>
          </div>
        </section>

        <!-- 属性看板 -->
        <section class="ent-card ent-card--tg-amber kn-home__panel--board" data-cold-resource="board">
          <div class="ent-card__head">
            <span class="ent-card__icon"><el-icon><Grid /></el-icon></span>
            <span class="ent-card__title">属性看板</span>
            <div class="ent-card__actions">
              <el-radio-group v-model="boardGroupBy" size="small">
                <el-radio-button value="status">按状态</el-radio-button>
                <el-radio-button value="priority">按优先级</el-radio-button>
              </el-radio-group>
            </div>
          </div>
          <div class="ent-card__body">
            <div v-if="!board.length" class="ent-empty">
              <span class="ent-empty__icon"><el-icon><Grid /></el-icon></span>
              <span>还没有挂载到目录的文档。</span>
            </div>
            <div v-else class="kn-board">
              <div v-for="[group, items] in boardGroups" :key="group" class="kn-board__column">
                <div class="kn-board__column-title">
                  <span>{{ boardLabels[group] || group }}</span>
                  <span class="kn-board__column-count">{{ items.length }}</span>
                </div>
                <button
                  v-for="item in items"
                  :key="item.docId"
                  type="button"
                  class="kn-board__card"
                  @click="emit('open-doc', item.docId)"
                >
                  <span class="kn-board__card-title"><IconGlyph :char="item.icon" :size="14" /> {{ item.title }}</span>
                  <span v-if="item.dueAt" class="kn-board__card-meta">
                    截止 {{ formatDate(item.dueAt) }}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </section>

      </div>
    
    <div v-if="permOpen" class="perm-matrix-overlay" @click.self="permOpen = false">
      <div class="perm-matrix">
        <header><h3>权限矩阵自检</h3><button type="button" @click="permOpen = false">关闭</button></header>
        <p>当前角色：{{ permRole || '—' }}</p>
        <ul>
          <li v-for="(c, i) in permChecks" :key="i">{{ c.action }} · 期望 {{ c.expect }} / 实际 {{ c.actual }} · {{ c.ok ? '通过' : '异常' }}</li>
        </ul>
        <table>
          <thead><tr><th>角色</th><th>动作</th><th>允许</th><th>范围</th><th>说明</th></tr></thead>
          <tbody>
            <tr v-for="(r, i) in permMatrix" :key="i"><td>{{ r.role }}</td><td>{{ r.action }}</td><td>{{ r.allowed ? '是' : '否' }}</td><td>{{ r.scope }}</td><td>{{ r.note }}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
</template>
    <div v-else class="kn-home__empty">看板数据加载失败。</div>
  </section>
</template>

<style scoped>
.kn-home {
  padding: 18px 20px 28px;
  overflow: auto;
  background: transparent;
  /* 面板按自身宽度排版：右侧主区被拖窄时自动降列。 */
  container-type: inline-size;
  container-name: kn-home;
}

/* 页头：标题 + 右侧操作 */
.kn-home__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
  margin-bottom: 16px;
}
.kn-home__head-text {
  min-width: 0;
}
.kn-home__head h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ent-text, #1f2733);
}
.kn-home__head p {
  margin: 5px 0 0;
  font-size: 13px;
  color: var(--ent-text-2, #5a6472);
}
.kn-home__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  flex: 0 1 auto;
  max-width: 100%;
}
/* Telegram 胶囊按钮 */
.kn-home__actions :deep(.el-button) {
  height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  font-size: 13px;
}

/* 空间运维入口：横向换行，避免塞进卡片头被挤成竖排字 */
.kn-home__ops {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0 0 14px;
}
.kn-home__ops-btn {
  flex: 0 0 auto;
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--ent-border, #e6e9ef);
  background: rgba(255, 255, 255, 0.72);
  color: var(--ent-text, #1f2733);
  font-size: 13px;
  line-height: 28px;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease;
}
.kn-home__ops-btn:hover {
  border-color: var(--tg-blue, #3390ec);
  background: #fff;
}

/* KPI 区 */
.kn-home__cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}

/* 面板栅格：三列等宽等高，窄屏依次降到两列、一列 */
.kn-home__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  align-items: stretch;
}

/* 卡片统一为纵向弹性布局：头部固定，主体占满剩余高度 */
.kn-home__grid > .ent-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: var(--kn-panel-h, 396px);
}

/* 列表型面板：超出部分内部滚动，避免一张卡把整行撑高 */
.kn-home__grid > .ent-card > .ent-card__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--ent-border-strong, #c8cfda) transparent;
}

.kn-home__grid > .ent-card > .ent-card__body::-webkit-scrollbar {
  width: 6px;
}
.kn-home__grid > .ent-card > .ent-card__body::-webkit-scrollbar-thumb {
  background: var(--ent-border-strong, #c8cfda);
  border-radius: 999px;
}

/* 看板横跨整行 */
.kn-home__panel--board {
  grid-column: 1 / -1;
}

/* 看板自身有列内滚动，不受通用高度限制 */
.kn-home__grid > .kn-home__panel--board > .ent-card__body {
  overflow: visible;
}

/* 看板按内容自适应高度 */
.kn-home__grid > .kn-home__panel--board {
  height: auto;
}

/* 词库录入行 */
.kn-home__dict {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px dashed var(--ent-border, #e6e9ef);
}

/* 看板列 */
.kn-board {
  display: flex;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 4px;
  min-width: 0;
}
.kn-board__column {
  flex: 0 0 260px;
  width: 260px;
  max-height: 340px;
  overflow-y: auto;
  background: rgba(15, 23, 42, 0.045);
  border: 1px solid var(--tg-sep, var(--ent-border, #e6e9ef));
  border-radius: 12px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.kn-board__column-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ent-text-2, #5a6472);
}
.kn-board__column-count {
  min-width: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.08);
  color: var(--ent-text-2, #5a6472);
  font-size: 11px;
  line-height: 17px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.kn-board__card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  text-align: left;
  cursor: pointer;
  border: 1px solid var(--tg-sep, var(--ent-border, #e6e9ef));
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.72);
  padding: 8px 10px;
  font-size: 13px;
  color: var(--ent-text, #1f2733);
  box-shadow: none;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}
.kn-board__card:hover {
  border-color: var(--tg-blue, #3390ec);
  background: #fff;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.1);
  transform: translateY(-1px);
}
.kn-board__card-title {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kn-board__card-meta {
  font-size: 11px;
  color: var(--ent-text-3, #8a94a3);
}

/* 词库标签是纯文本，不可点击 */
.ent-list__title--plain {
  color: var(--ent-text, #1f2733);
  font-weight: 500;
  cursor: default;
}
.ent-list__title--plain:hover {
  text-decoration: none;
}

/* 重复文档：同组标题做成小标签，避免连排难读 */
.kn-home__panel--similar .ent-list__main {
  gap: 6px;
}
.kn-home__panel--similar .ent-list__title {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ent-surface-3, #f1f5f9);
}
.kn-home__panel--similar .ent-list__title:hover {
  background: var(--ent-primary-soft, #eaf1fd);
}

.kn-home__empty {
  padding: 24px;
  border: 1px solid var(--ent-border, #e6e9ef);
  border-radius: var(--ent-radius-md, 12px);
  background: var(--ent-surface, #fff);
}

/* 主区变窄：面板降列，KPI 收成两列 */
@container kn-home (max-width: 1080px) {
  .kn-home__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container kn-home (max-width: 720px) {
  .kn-home__grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .kn-home__cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
