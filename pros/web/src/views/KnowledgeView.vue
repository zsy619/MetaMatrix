<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowDown, ArrowLeft, ArrowRight, Collection, Document, FolderOpened, Odometer, Plus, Search, Share } from '@element-plus/icons-vue'
import * as projectsApi from '../api/projects'
import * as knowledgeApi from '../api/knowledge'
import * as documentsApi from '../api/documents'
import type { Project } from '../types/project'
import KnowledgeTree from '../components/knowledge/KnowledgeTree.vue'
import DocView from '../components/knowledge/DocView.vue'
import CanvasPanel from '../components/knowledge/CanvasPanel.vue'
import SpaceHome from '../components/knowledge/SpaceHome.vue'
import KnowledgeGraph from '../components/knowledge/KnowledgeGraph.vue'
import KbSearchPanel from '../components/knowledge/KbSearchPanel.vue'
import BaseEngineView from '../modules/base/BaseEngineView.vue'
import MindmapEditor from '../components/knowledge/MindmapEditor.vue'
import FolderPanel from '../components/knowledge/FolderPanel.vue'
import AttachmentPanel from '../components/knowledge/AttachmentPanel.vue'
import type { KnowledgeNode, KnowledgeSpace } from '../api/knowledge'
import { friendlyApiMessage } from '../utils/apiMessage'
import { readKbPanelWidth, writeKbPanelWidth } from '../utils/kbPanelWidth'
import { readKbSplitWidth, writeKbSplitWidth } from '../utils/kbSplitWidth'
import { useNarrow } from '../utils/useNarrow'
import {
  buildCanvasOpenLocation,
  buildKnowledgeNodeOpenQuery,
  clearKnowledgeNodeOpenQuery,
  keepKnowledgeSpace,
  parseKbSplitQuery,
  parseKnowledgeNodeOpenQuery,
  withKbSplitQuery,
} from '../utils/knowledgeRoute'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  canGoBack as canVisitGoBack,
  canGoForward as canVisitGoForward,
  createVisitStack,
  goBack as visitStepBack,
  goForward as visitStepForward,
  parseVisitStack,
  pushVisit,
  serializeVisitStack,
  visitStackKey,
  type VisitStack,
} from '../utils/kbVisitStack'

const route = useRoute()
const router = useRouter()

const projectId = computed(() => String(route.params.projectId ?? ''))
/**
 * 窄屏（清单 008）：手机上目录树改成抽屉，主区占满整屏。
 *
 * 窄屏时左侧 splitter 面板整体换成 <el-drawer>，主区独占宽度；
 * 目录树组件是**同一个实例**在两种容器里切换（用 v-if 换容器，
 * 不是渲染两份），否则展开/折叠状态、滚动位置会两份不一致。
 */
const narrow = useNarrow()
/** 窄屏下抽屉的开关状态。 */
const treeDrawerOpen = ref(false)
/**
 * 分屏并排编辑两篇文档（清单 004）。
 *
 * 清单描述是「单编辑区，切文档即替换」，与现状不符：分屏早就有了（树右键菜单
 * 「分屏」→ emit split-doc），但有两个真缺口：
 *   1. 分屏文档只存在内存 ref 里，刷新就没了；
 *   2. 分屏的 DocView 堆在主区**下方**（纵向），不是并排。
 * 这里把状态提到路由（?split=<documentId>）里，并改成左右并排。
 */
const splitDocumentId = ref('')
/**
 * 分屏左栏宽度（像素）。
 *
 * el-splitter 的 `size` 传数字时是**像素**，不是百分比
 * （见 element-plus 的 useSize：只有带 "%" 后缀才当百分比）。
 * 之前传 52 会被当成 52px，左栏被压成一条，右栏吃掉全部宽度。
 */
const splitRatio = ref(readKbSplitWidth())

/** 从路由同步分屏文档：刷新 / 分享链接都能还原。 */
watch(
  () => route.query.split,
  (raw) => {
    const id = parseKbSplitQuery(route.query)
    if (id) splitDocumentId.value = id
    else if (!raw) splitDocumentId.value = ''
  },
  { immediate: true },
)

/** 分屏栏宽度：拖动结束时落盘，刷新回到同一位置。 */
function onSplitResizeEnd(_index: number, sizes: number[]) {
  const width = sizes?.[0]
  if (typeof width !== 'number') return
  splitRatio.value = width
  writeKbSplitWidth(width)
}

/** 打开分屏（右栏）：写路由，刷新不丢。 */
function openSplitDoc(documentId: string) {
  if (!documentId) return
  splitDocumentId.value = documentId
  showHome.value = false
  mainTab.value = 'doc'
  void router.replace({
    name: 'knowledge-doc',
    params: { projectId: projectId.value, documentId: activeDocumentId.value || '' },
    query: withKbSplitQuery(route.query, currentSpaceId.value, documentId),
  })
}

/** 关闭分屏：清掉路由参数。 */
function closeSplitDoc() {
  splitDocumentId.value = ''
  void router.replace({
    name: 'knowledge-doc',
    params: { projectId: projectId.value, documentId: activeDocumentId.value || '' },
    query: withKbSplitQuery(route.query, currentSpaceId.value, ''),
  })
}

// ────────────────────────────────────────────────────────────────
// 条 003：知识库内的前进 / 后退导航栈。
//
// 切换文档用的是 router.replace（不新增浏览器历史），所以浏览器后退会直接
// 离开知识库。这里维护一个独立访问栈，Alt+←/→ 在知识库内部穿梭。
// ────────────────────────────────────────────────────────────────
function readVisitStack(): VisitStack {
  try {
    return parseVisitStack(sessionStorage.getItem(visitStackKey(projectId.value)))
  } catch {
    // 隐私模式下 sessionStorage 读写会抛错，退化成内存栈。
    return createVisitStack()
  }
}

const visitStack = ref<VisitStack>(readVisitStack())
/** 前进/后退跳转期间抑制压栈，否则会把「跳转本身」记成一次新访问。 */
let suppressVisitPush = false

function saveVisitStack() {
  try {
    sessionStorage.setItem(visitStackKey(projectId.value), serializeVisitStack(visitStack.value))
  } catch {
    /* 隐私模式忽略 */
  }
}

const canVisitBack = computed(() => canVisitGoBack(visitStack.value))
const canVisitForward = computed(() => canVisitGoForward(visitStack.value))

function visitBack() {
  applyVisitStep(visitStepBack(visitStack.value))
}

function visitForward() {
  applyVisitStep(visitStepForward(visitStack.value))
}

function applyVisitStep(step: { stack: VisitStack; path: string } | null) {
  if (!step) return
  visitStack.value = step.stack
  saveVisitStack()
  suppressVisitPush = true
  void router.replace(step.path).finally(() => {
    // 等路由变更的 watch 跑完再恢复，避免把这次跳转记成新访问。
    void nextTick(() => {
      suppressVisitPush = false
    })
  })
}

// 路由每次变化都压栈（首次进入也记一笔，这样才有「从哪来」）。
watch(
  () => route.fullPath,
  (path) => {
    if (suppressVisitPush) return
    const next = pushVisit(visitStack.value, path)
    if (next === visitStack.value) return
    visitStack.value = next
    saveVisitStack()
  },
  { immediate: true },
)

// 切换项目时换一份栈（不同项目的访问历史不混在一起）。
watch(projectId, () => {
  visitStack.value = readVisitStack()
}, { immediate: false })

function onVisitKeydown(event: KeyboardEvent) {
  if (!event.altKey || event.metaKey || event.ctrlKey) return
  const target = event.target as HTMLElement | null
  const tag = target?.tagName
  // 在输入框 / 可编辑区里 Alt+←→ 是移动光标，不要抢。
  if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return
  if (event.key === 'ArrowLeft') {
    if (!canVisitBack.value) return
    event.preventDefault()
    visitBack()
  } else if (event.key === 'ArrowRight') {
    if (!canVisitForward.value) return
    event.preventDefault()
    visitForward()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onVisitKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onVisitKeydown)
})
const project = ref<Project | null>(null)
// 知识库（知识空间）：一个项目可以有多个，目录树按它分组。
const spaces = ref<KnowledgeSpace[]>([])
// 高级检索面板（DSL 检索）：目录树里的搜索框是快速检索，这里是完整语法入口。
const advancedSearchOpen = ref(false)
// 当前聚焦的知识库；空 = 全部知识库（保持历史行为）。
const currentSpaceId = computed(() => {
  const raw = route.query.space
  const value = Array.isArray(raw) ? raw[0] : raw
  return value ? String(value) : ''
})
const currentSpace = computed(
  () => spaces.value.find((space) => space.id === currentSpaceId.value) ?? null,
)
// 当前文档只认路由：树点击、@ 文档跳转、浏览器前进后退走同一条路。
const activeDocumentId = computed(() =>
  route.name === 'knowledge-doc' ? String(route.params.documentId ?? '') : '',
)
// 左侧面板宽度：记住用户拖动的位置，刷新 / 下次进入恢复到同一宽度。
const leftPanelSize = ref(readKbPanelWidth())

// 只在拖动结束（resize-end）时落盘，避免拖动过程中高频写 localStorage。
function onLayoutResizeEnd(_index: number, sizes: number[]) {
  const width = sizes?.[0]
  if (typeof width !== 'number') return
  leftPanelSize.value = width
  writeKbPanelWidth(width)
}

const graphRef = ref<InstanceType<typeof KnowledgeGraph> | null>(null)
const treeRef = ref<InstanceType<typeof KnowledgeTree>>()
const myKnowledgeRole = ref('')
const viewerCanComment = ref(false)
const trashRetainDays = ref(0)
const canEditTree = computed(() => {
  const r = (myKnowledgeRole.value || '').toLowerCase()
  return r !== 'viewer' && r !== 'view'
})
async function loadMyRole() {
  try {
    const row = await knowledgeApi.getMyKnowledgeRole(projectId.value || String(route.params.projectId || ''))
    myKnowledgeRole.value = row.role || ''
  } catch {
    myKnowledgeRole.value = ''
  }
}

watch(projectId, () => { void loadMyRole() }, { immediate: true })
watch(currentSpace, (sp) => {
  trashRetainDays.value = sp?.trashRetainDays && sp.trashRetainDays > 0 ? sp.trashRetainDays : 0
  viewerCanComment.value = !!sp?.viewerCanComment
}, { immediate: true })

const docViewRef = ref<InstanceType<typeof DocView>>()
const canvasPanelRef = ref<InstanceType<typeof CanvasPanel>>()
// 空间概览是知识库的首页：没有打开文档时显示看板。
const showHome = ref(true)
// 主区视图：概览 / 文档 / 图谱。
const mainTab = ref<'home' | 'doc' | 'graph'>('home')
// 表格与导图没有文档正文，单独用结构化编辑器承载。
const structuredNode = ref<KnowledgeNode | null>(null)
// 画布在右侧面板里渲染：和文档同级，不跳到独立画布页。
const canvasNode = ref<KnowledgeNode | null>(null)
// 从模板新建时，把要插入的编辑器模板 id 传给文档视图。
const pendingEditorTemplate = ref('')
// 打开的文件夹：右侧展示它的子节点列表。
const folderView = ref<{ folder: KnowledgeNode; children: KnowledgeNode[] } | null>(null)
// 附件 / 图片节点：右侧直接预览文件，不进文档。
const attachmentNode = ref<KnowledgeNode | null>(null)

async function loadProject() {
  try {
    project.value = await projectsApi.getProject(projectId.value)
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '加载项目失败'))
  }
}

/** 拉项目下的知识库列表：切换器与面包屑都要用。 */
async function loadSpaces() {
  try {
    spaces.value = await knowledgeApi.listKnowledgeSpaces(projectId.value)
  } catch {
    spaces.value = []
  }
}

/** 留在当前知识库里跳转：点目录、回概览都不能把 space 清掉。 */
function spaceQuery() {
  return keepKnowledgeSpace(route.query, currentSpaceId.value)
}

/** 切换知识库：带上 space 查询参数，目录树随之过滤。 */
function switchSpace(spaceId: string) {
  if (spaceId === '__new') {
    void createSpace()
    return
  }
  void router.replace({
    name: route.name === 'knowledge-doc' ? 'knowledge-doc' : 'knowledge',
    params: {
      projectId: projectId.value,
      ...(route.name === 'knowledge-doc' ? { documentId: activeDocumentId.value } : {}),
    },
    query: spaceId ? { space: spaceId } : {},
  })
}

/** 在当前项目下新建知识库：建完直接切过去。 */
async function createSpace() {
  try {
    const { value } = await ElMessageBox.prompt('知识库名称', '新建知识库', {
      confirmButtonText: '创建',
      cancelButtonText: '取消',
      inputValue: '新知识库',
      inputValidator: (input) => (input && input.trim() ? true : '请输入知识库名称'),
    })
    const created = await knowledgeApi.createKnowledgeSpace(projectId.value, {
      name: value.trim(),
      icon: '📚',
    })
    await loadSpaces()
    switchSpace(created.id)
    ElMessage.success('知识库已创建')
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '创建知识库失败'))
  }
}

/** 深链直接打开文档时不能停在概览页。 */
watch(
  activeDocumentId,
  (docId) => {
    if (docId) {
      showHome.value = false
      mainTab.value = 'doc'
      structuredNode.value = null
    }
  },
  { immediate: true },
)

function openDoc(node: KnowledgeNode, editorTemplateId?: string) {
  showHome.value = false
  mainTab.value = 'doc'
  structuredNode.value = null
  canvasNode.value = null
  folderView.value = null
  attachmentNode.value = null
  pendingEditorTemplate.value = editorTemplateId ?? ''
  void router.replace({
    name: 'knowledge-doc',
    params: { projectId: projectId.value, documentId: node.documentId ?? '' },
    query: clearKnowledgeNodeOpenQuery(route.query, currentSpaceId.value),
  })
}

function openHome() {
  showHome.value = true
  mainTab.value = 'home'
  structuredNode.value = null
  canvasNode.value = null
  folderView.value = null
  attachmentNode.value = null
  void router.replace({
    name: 'knowledge',
    params: { projectId: projectId.value },
    query: clearKnowledgeNodeOpenQuery(route.query, currentSpaceId.value),
  })
}

// 高级检索结果 → 打开对应文档（命中的是节点就走节点，落到文档就走文档）。
function onAdvancedSearchSelect(hit: knowledgeApi.KnowledgeSearchHit) {
  if (!hit?.documentId) return
  advancedSearchOpen.value = false
  openDocById(hit.documentId)
  // 检索 → 图谱：若用户在图谱页，同步聚焦
  focusGraphDoc(hit.documentId)
}

function openDocById(documentId: string) {
  showHome.value = false
  mainTab.value = 'doc'
  structuredNode.value = null
  canvasNode.value = null
  folderView.value = null
  attachmentNode.value = null
  void router.replace({
    name: 'knowledge-doc',
    params: { projectId: projectId.value, documentId },
    query: clearKnowledgeNodeOpenQuery(route.query, currentSpaceId.value),
  })
  // 图谱/检索 → 目录定位（条 75 闭环）
  const node = treeRef.value?.nodeOf(documentId)
  if (node?.id) treeRef.value?.revealInTree(node.id)
}

/** 图谱选中节点 → 写入树内检索并打开高级检索（搜索跳转闭环）。 */
function onGraphSearchTitle(title: string) {
  treeRef.value?.setSearchQuery?.(title, true)
  advancedSearchOpen.value = true
}

/** 高级检索打开文档后，若图谱已挂载则尝试聚焦。 */
function focusGraphDoc(documentId: string) {
  if (mainTab.value !== 'graph') return
  void nextTick(() => graphRef.value?.focusByDocumentId?.(documentId))
}


/** 多维表格里的「关联文档」字段：按节点 ID 在目录树里找，再走既有打开逻辑。 */
function openKnowledgeNodeById(nodeId: string) {
  const node = treeRef.value?.nodeById(nodeId)
  if (!node) {
    ElMessage.warning('关联的文档已不存在或被删除')
    return
  }
  if (node.nodeType === 'canvas') {
    openCanvasNode(node)
    return
  }
  if (node.nodeType === 'sheet' || node.nodeType === 'mindmap') {
    openStructuredNode(node)
    return
  }
  if (node.nodeType === 'attachment') {
    openAttachmentNode(node)
    return
  }
  if (!node.documentId) {
    ElMessage.warning('该关联文档还没有正文，先在目录里写点内容再打开')
    return
  }
  openDoc(node)
}

function backToTree() {
  void router.replace({ name: 'knowledge', params: { projectId: projectId.value }, query: spaceQuery() })
}

/** 表格 / 导图节点：右侧切换到结构化编辑器。 */
function openStructuredNode(node: KnowledgeNode) {
  if (node.nodeType === 'attachment') {
    openAttachmentNode(node)
    return
  }
  structuredNode.value = node
  canvasNode.value = null
  folderView.value = null
  attachmentNode.value = null
  mainTab.value = 'doc'
  showHome.value = false
  // 条 98：sheet/mindmap 写入 node+nt，刷新后可还原右侧面板。
  void router.replace({
    name: 'knowledge',
    params: { projectId: projectId.value },
    query: buildKnowledgeNodeOpenQuery(route.query, currentSpaceId.value, node),
  })
}

/** 附件 / 图片节点：右侧用附件面板预览原始文件。 */
function openAttachmentNode(node: KnowledgeNode) {
  attachmentNode.value = node
  structuredNode.value = null
  canvasNode.value = null
  folderView.value = null
  mainTab.value = 'doc'
  showHome.value = false
  void router.replace({
    name: 'knowledge',
    params: { projectId: projectId.value },
    query: buildKnowledgeNodeOpenQuery(route.query, currentSpaceId.value, node),
  })
}

/** 正文内嵌数据库块：打开知识库树上既有的独立表格，不另建一份。 */
function openSheetFromEmbed(payload: { nodeId: string; title: string }) {
  const node = treeRef.value?.nodeById(payload.nodeId)
  if (!node || node.nodeType !== 'sheet') {
    ElMessage.warning('未找到对应的知识库表格，嵌入块只打开树上已有的独立表')
    return
  }
  openStructuredNode(node)
}

/** 画布节点：跳到画布编辑器，按模板 id 选组件，带文档 id 打开本项目这一份。 */
function openCanvasNode(node: KnowledgeNode, templateId?: string) {
  const id = (templateId || node.documentTemplateId || node.documentCanvasType || '').replace(/_/g, '-')
  if (!id || !node.documentId) {
    ElMessage.warning('这张画布没有可用的模板信息')
    return
  }
  canvasNode.value = node
  structuredNode.value = null
  folderView.value = null
  attachmentNode.value = null
  showHome.value = false
  mainTab.value = 'doc'
  void router.replace({
    name: 'knowledge',
    params: { projectId: projectId.value },
    query: buildKnowledgeNodeOpenQuery(route.query, currentSpaceId.value, { id: node.id, nodeType: 'canvas' }),
  })
}

/** 点击文件夹：右侧展示该文件夹的子节点列表。 */
function openFolder(folder: KnowledgeNode, children: KnowledgeNode[]) {
  folderView.value = { folder, children }
  structuredNode.value = null
  canvasNode.value = null
  attachmentNode.value = null
  showHome.value = false
  mainTab.value = 'doc'
  void router.replace({ name: 'knowledge', params: { projectId: projectId.value }, query: spaceQuery() })
}

/** 子列表里点开一项：按节点类型分派到对应编辑器。 */
function openFolderChild(node: KnowledgeNode) {
  if (node.nodeType === 'canvas') return openCanvasNode(node)
  if (node.nodeType === 'sheet' || node.nodeType === 'mindmap') return openStructuredNode(node)
  if (node.nodeType === 'attachment') return openAttachmentNode(node)
  if (node.nodeType === 'folder') return openFolder(node, treeRef.value?.childrenOf(node.id) ?? [])
  if (node.documentId) return openDoc(node)
}

/** 在文件夹下新建子文档：复用目录树的快速新建面板。 */
function createInFolder(folder: KnowledgeNode) {
  treeRef.value?.openQuickCreate(folder.id)
}

function importInFolder(folder: KnowledgeNode) {
  treeRef.value?.openImport(folder.id)
}

/** 目录树刷新后，同步右侧打开着的文件夹子列表。 */
function onTreeUpdated() {
  // 树重载后节点对象会换新：把右侧打开着的面板重新绑到新对象，标题 / 图标才不是旧的。
  if (canvasNode.value) {
    canvasNode.value = treeRef.value?.nodeById(canvasNode.value.id) ?? canvasNode.value
  }
  if (structuredNode.value) {
    structuredNode.value = treeRef.value?.nodeById(structuredNode.value.id) ?? structuredNode.value
  }
  if (attachmentNode.value) {
    attachmentNode.value = treeRef.value?.nodeById(attachmentNode.value.id) ?? attachmentNode.value
  }
  const view = folderView.value
  if (view) {
    folderView.value = {
      folder: view.folder,
      children: treeRef.value?.childrenOf(view.folder.id) ?? view.children,
    }
  }
  // 条 98：URL ?node=&nt= 在树就绪后还原 sheet/mindmap/attachment/canvas 面板。
  void restoreStructuredFromQuery()
}

function restoreStructuredFromQuery() {
  if (route.name === 'knowledge-doc' || activeDocumentId.value) return
  const parsed = parseKnowledgeNodeOpenQuery(route.query)
  if (!parsed) return
  // 已打开同一节点则不重复 replace，避免树刷新时抖路由。
  if (
    structuredNode.value?.id === parsed.nodeId ||
    canvasNode.value?.id === parsed.nodeId ||
    attachmentNode.value?.id === parsed.nodeId
  ) {
    return
  }
  const node = treeRef.value?.nodeById(parsed.nodeId)
  if (!node) return
  if (node.nodeType === 'canvas') openCanvasNode(node)
  else if (node.nodeType === 'attachment') openAttachmentNode(node)
  else if (node.nodeType === 'sheet' || node.nodeType === 'mindmap') openStructuredNode(node)
}

/** 独立窗口打开：在画布编辑器里打开这一份，带完整工具栏。 */
function openCanvasFull(node: KnowledgeNode) {
  const loc = buildCanvasOpenLocation(node)
  if (!loc) return
  void router.push(loc)
}

/** 画布标题保存：回写目录树（树里防抖落库，刷新后标题不回退）。 */
function onCanvasSaved(node: KnowledgeNode, title: string) {
  const clean = title.trim()
  if (!clean) return
  treeRef.value?.setDocTitle(node.documentId ?? '', clean)
}

/** 画布标题图标：写回目录树节点，树的行图标与画布标题保持一致。 */
async function setCanvasIcon(node: KnowledgeNode, icon: string) {
  try {
    await knowledgeApi.updateKnowledgeNode(projectId.value, node.id, { icon })
    node.icon = icon
    if (node.documentId) {
      await documentsApi.setDocumentIcon(node.documentId, icon)
      // 改图标会推进文档的 save_version：同步刷新面板手里的版本号，下一次保存才不会误判冲突。
      if (canvasNode.value?.id === node.id) await canvasPanelRef.value?.refreshSaveVersion()
    }
  } catch {
    ElMessage.error('修改图标失败')
  }
}

/** 树里改了标题 / 图标：同步右侧打开着的面板。 */
function onTreeNodeMeta(nodeId: string, meta: { title?: string; icon?: string }) {
  const apply = (node: KnowledgeNode | null) => {
    if (!node || node.id !== nodeId) return
    if (meta.title !== undefined) node.title = meta.title
    if (meta.icon !== undefined) node.icon = meta.icon
  }
  apply(canvasNode.value)
  apply(structuredNode.value)
  if (meta.title !== undefined) void syncDocTitle(nodeId, meta.title)
  if (meta.icon !== undefined) void syncDocIcon(nodeId, meta.icon)
}

/**
 * 文档侧标题：面板开着就让面板自己存（它手里有当前 save_version，直接写会撞乐观锁），
 * 面板没开才直接改文档。
 */
async function syncDocTitle(nodeId: string, title: string) {
  const node = treeRef.value?.nodeById(nodeId)
  const documentId = node?.documentId
  if (!documentId) return
  if (canvasNode.value?.id === nodeId) {
    canvasPanelRef.value?.applyTitle(title)
    return
  }
  try {
    await documentsApi.renameDocument(documentId, title)
    // 文档面板开着：把输入框对齐，并刷新它手里的 save_version，避免下次保存误判冲突。
    if (activeDocumentId.value === documentId) {
      docViewRef.value?.setTitle(title)
      await docViewRef.value?.refreshSaveVersion()
    }
  } catch {
    ElMessage.warning('节点已改名，文档标题同步失败')
  }
}

/** 文档侧图标：面板开着只更新面板显示（节点图标就是面板的图标来源），面板没开才写文档。 */
async function syncDocIcon(nodeId: string, icon: string) {
  const node = treeRef.value?.nodeById(nodeId)
  const documentId = node?.documentId
  if (!documentId) return
  const panelOpen =
    canvasNode.value?.id === nodeId || activeDocumentId.value === documentId
  if (panelOpen) return
  try {
    await documentsApi.setDocumentIcon(documentId, icon)
  } catch {
    ElMessage.warning('节点图标已更新，文档图标同步失败')
  }
}

function openGraph() {
  mainTab.value = 'graph'
  showHome.value = false
}

/**
 * 窄屏下打开任何内容后自动收起抽屉（清单 008）。
 *
 * 不在每个 openXxx 里手写 close：那样漏一个就会「抽屉盖着正文」。
 * 这里统一盯住「当前看的是哪个东西」，变了就收。
 */
watch(
  [activeDocumentId, structuredNode, canvasNode, folderView, attachmentNode, showHome, mainTab],
  () => {
    if (narrow.value) treeDrawerOpen.value = false
  },
)

function onTreeRenamed(documentId: string, title: string) {
  if (documentId === activeDocumentId.value) docViewRef.value?.setTitle(title)
}

function goBack() {
  void router.push({ name: 'project-detail', params: { projectId: projectId.value } })
}

loadProject()
loadSpaces()
</script>

<template>
  <div class="kn-page">
    <nav class="kn-crumb">
      <el-button text :icon="ArrowLeft" @click="goBack">返回项目</el-button>
      <!-- 条 003：知识库内的访问历史（与浏览器历史无关，切换文档不改变浏览器历史） -->
      <span class="kn-visit-nav" role="group" aria-label="知识库访问历史">
        <el-button
          text
          size="small"
          :icon="ArrowLeft"
          :disabled="!canVisitBack"
          title="回到上一篇（Alt+←）"
          aria-label="回到上一篇"
          @click="visitBack"
        />
        <el-button
          text
          size="small"
          :icon="ArrowRight"
          :disabled="!canVisitForward"
          title="回到下一篇（Alt+→）"
          aria-label="回到下一篇"
          @click="visitForward"
        />
      </span>
      <span class="kn-crumb__sep">/</span>
      <span>{{ project?.emoji }} {{ project?.name || '…' }} / 知识库</span>
      <!-- 知识库切换器：一个项目可以有多个知识库，目录树按它分组。 -->
      <el-dropdown v-if="spaces.length" trigger="click" @command="switchSpace">
        <button type="button" class="kn-space-pill">
          <el-icon><Collection /></el-icon>
          <span class="kn-space-pill__name">{{ currentSpace?.name || '全部知识库' }}</span>
          <span class="kn-space-pill__count">{{ currentSpace?.nodeCount ?? spaces.length }}</span>
          <el-icon class="kn-space-pill__caret"><ArrowDown /></el-icon>
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="">
              <el-icon><FolderOpened /></el-icon>全部知识库
            </el-dropdown-item>
            <el-dropdown-item v-for="space in spaces" :key="space.id" :command="space.id">
              <span class="kn-space-option__icon">{{ space.icon || '📚' }}</span>
              {{ space.name }}
              <span class="kn-space-option__count">{{ space.nodeCount }}</span>
            </el-dropdown-item>
            <el-dropdown-item command="__new" divided>
              <el-icon><Plus /></el-icon>新建知识库…
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <button type="button" class="kn-advanced-search" @click="advancedSearchOpen = true">
        <el-icon><Search /></el-icon>
        <span>高级检索</span>
      </button>

      <!-- 窄屏：目录树收进抽屉，主区独占整屏（清单 008） -->
      <button
        v-if="narrow"
        type="button"
        class="kn-tree-toggle"
        aria-label="打开目录"
        title="打开目录"
        @click="treeDrawerOpen = true"
      >
        <el-icon><Collection /></el-icon>
        <span>目录</span>
      </button>
    </nav>

    <el-splitter class="kn-layout" @resize-end="onLayoutResizeEnd">
      <!-- 目录树那一栏。
           窄屏时**不把 panel 用 v-if 删掉**，而是把它的 size 压成 0%：
           el-splitter 移除 panel 时不会干净注销（浏览器实测：主区仍按
           「1280 - 280」= 1000px 算，整个页面横向溢出到 1280px，
           导航栏里的「目录」按钮因此落到 x=497、超出 375 视口点不到）。
           两个 panel 都在，尺寸和为 100%，el-splitter 每次都会重算。
           目录树本体在 .kn-tree-host 里（页面级），不依赖这一栏的宽度。 -->
      <el-splitter-panel
        :size="narrow ? '0%' : leftPanelSize"
        :min="narrow ? 0 : 200"
        :max="narrow ? 0 : 520"
      >
        <div class="kn-tree-slot" />
      </el-splitter-panel>
      <el-splitter-panel :size="narrow ? '100%' : undefined" :min="narrow ? 0 : 360">
        <!-- 分屏时主区拆成左右两栏（清单 004）：左栏当前文档，右栏对照文档。 -->
        <el-splitter
          v-if="splitDocumentId && splitDocumentId !== activeDocumentId"
          class="kn-layout kn-layout--split"
          @resize-end="onSplitResizeEnd"
        >
          <el-splitter-panel :size="splitRatio" :min="240">
            <main class="kn-main">
              <div class="kn-main__tabs">
                <el-radio-group v-model="mainTab" size="small">
                  <el-radio-button value="home" @click="openHome()">
                    <el-icon class="kn-main__tab-icon"><Odometer /></el-icon>概览
                  </el-radio-button>
                  <el-radio-button value="doc" @click="showHome = false">
                    <el-icon class="kn-main__tab-icon"><Document /></el-icon>内容
                  </el-radio-button>
                  <el-radio-button value="graph">
                    <el-icon class="kn-main__tab-icon"><Share /></el-icon>图谱
                  </el-radio-button>
                </el-radio-group>
                <span class="kn-split-hint">分屏对照中</span>
              </div>
              <KnowledgeGraph
                v-if="mainTab === 'graph'"
                ref="graphRef"
                :project-id="projectId"
                :space-id="currentSpaceId"
                @open-node="openDocById"
                @search-title="onGraphSearchTitle"
              />
              <BaseEngineView
                v-else-if="structuredNode && structuredNode.nodeType === 'sheet'"
                :key="structuredNode.id"
                :project-id="projectId"
                :node-id="structuredNode.id"
                :title="structuredNode.title"
                @open-doc="openKnowledgeNodeById"
              />
              <MindmapEditor
                v-else-if="structuredNode && structuredNode.nodeType === 'mindmap'"
                :key="structuredNode.id"
                :project-id="projectId"
                :node-id="structuredNode.id"
              />
              <AttachmentPanel
                v-else-if="attachmentNode"
                :key="attachmentNode.id"
                :project-id="projectId"
                :node="attachmentNode"
              />
              <CanvasPanel
                v-else-if="canvasNode"
                ref="canvasPanelRef"
                :key="canvasNode.id"
                :document-id="canvasNode.documentId ?? ''"
                :template-id="(canvasNode.documentTemplateId || canvasNode.documentCanvasType || '').replace(/_/g, '-')"
                :icon="canvasNode.icon"
                @saved="(title) => onCanvasSaved(canvasNode!, title)"
                @icon-change="(icon) => setCanvasIcon(canvasNode!, icon)"
                @open-full="openCanvasFull(canvasNode!)"
              />
              <FolderPanel
                v-else-if="folderView && !showHome"
                :key="folderView.folder.id"
                :folder="folderView.folder"
                :children="folderView.children"
                @open="openFolderChild"
                @back="openHome"
                @create="createInFolder"
                @import-files="importInFolder"
              />
              <DocView
                v-else-if="activeDocumentId && !showHome"
                ref="docViewRef"
                :viewer-can-comment="viewerCanComment"
                :can-edit="canEditTree"
                :compact="true"
                :key="activeDocumentId"
                :document-id="activeDocumentId"
                :project-id="projectId"
                :icon="treeRef?.docIcon(activeDocumentId)"
                :editor-template="pendingEditorTemplate"
                :locked="treeRef?.nodeOf(activeDocumentId)?.locked"
                :breadcrumb="treeRef?.pathOf(activeDocumentId) ?? []"
                :node-id="treeRef?.nodeOf(activeDocumentId)?.id"
                @back="backToTree"
                @open-related="openDocById"
                @open-sheet-node="openSheetFromEmbed"
                @open-node="openKnowledgeNodeById"
                @title-change="(title) => treeRef?.setDocTitle(activeDocumentId, title)"
                @locate="(nodeId) => treeRef?.revealInTree(nodeId)"
                @icon-change="(icon) => treeRef?.setDocIcon(activeDocumentId, icon)"
                @editor-template-applied="pendingEditorTemplate = ''"
              />
              <SpaceHome
                v-else
                :project-id="projectId"
                :space-id="currentSpaceId"
                @open-doc="openDocById"
              />
            </main>
          </el-splitter-panel>
          <el-splitter-panel :min="240">
            <div class="kn-split">
              <div class="kn-split__head">
                <span class="kn-split__label">对照文档</span>
                <button
                  type="button"
                  class="kn-split__close"
                  title="关闭分屏"
                  aria-label="关闭分屏"
                  @click="closeSplitDoc"
                >×</button>
              </div>
              <DocView
                :key="`split-${splitDocumentId}`"
                class="kn-split__doc"
                :document-id="splitDocumentId"
                :project-id="projectId"
                :can-edit="canEditTree"
                :viewer-can-comment="viewerCanComment"
                :compact="true"
                :icon="treeRef?.docIcon(splitDocumentId)"
                :locked="treeRef?.nodeOf(splitDocumentId)?.locked"
                @back="closeSplitDoc"
                @open-related="openDocById"
              />
            </div>
          </el-splitter-panel>
        </el-splitter>
        <main v-else class="kn-main">
          <div class="kn-main__tabs">
            <el-radio-group v-model="mainTab" size="small">
              <el-radio-button value="home" @click="openHome()">
                <el-icon class="kn-main__tab-icon"><Odometer /></el-icon>概览
              </el-radio-button>
              <el-radio-button value="doc" @click="showHome = false">
                <el-icon class="kn-main__tab-icon"><Document /></el-icon>内容
              </el-radio-button>
              <el-radio-button value="graph">
                <el-icon class="kn-main__tab-icon"><Share /></el-icon>图谱
              </el-radio-button>
            </el-radio-group>
          </div>
          <KnowledgeGraph
            v-if="mainTab === 'graph'"
            ref="graphRef"
            :project-id="projectId"
            :space-id="currentSpaceId"
            @open-node="openDocById"
            @search-title="onGraphSearchTitle"
          />
          <BaseEngineView
            v-else-if="structuredNode && structuredNode.nodeType === 'sheet'"
            :key="structuredNode.id"
            :project-id="projectId"
            :node-id="structuredNode.id"
            :title="structuredNode.title"
            @open-doc="openKnowledgeNodeById"
          />
          <MindmapEditor
            v-else-if="structuredNode && structuredNode.nodeType === 'mindmap'"
            :key="structuredNode.id"
            :project-id="projectId"
            :node-id="structuredNode.id"
          />
          <AttachmentPanel
            v-else-if="attachmentNode"
            :key="attachmentNode.id"
            :project-id="projectId"
            :node="attachmentNode"
          />
          <CanvasPanel
            v-else-if="canvasNode"
            ref="canvasPanelRef"
            :key="canvasNode.id"
            :document-id="canvasNode.documentId ?? ''"
            :template-id="(canvasNode.documentTemplateId || canvasNode.documentCanvasType || '').replace(/_/g, '-')"
            :icon="canvasNode.icon"
            @saved="(title) => onCanvasSaved(canvasNode!, title)"
            @icon-change="(icon) => setCanvasIcon(canvasNode!, icon)"
            @open-full="openCanvasFull(canvasNode!)"
          />
          <FolderPanel
            v-else-if="folderView && !showHome"
            :key="folderView.folder.id"
            :folder="folderView.folder"
            :children="folderView.children"
            @open="openFolderChild"
            @back="openHome"
            @create="createInFolder"
            @import-files="importInFolder"
          />
          <DocView
            v-else-if="activeDocumentId && !showHome"
            ref="docViewRef"
            :viewer-can-comment="viewerCanComment"
            :can-edit="canEditTree"
            :key="activeDocumentId"
            :document-id="activeDocumentId"
            :project-id="projectId"
            :icon="treeRef?.docIcon(activeDocumentId)"
            :editor-template="pendingEditorTemplate"
            :locked="treeRef?.nodeOf(activeDocumentId)?.locked"
            :breadcrumb="treeRef?.pathOf(activeDocumentId) ?? []"
            :node-id="treeRef?.nodeOf(activeDocumentId)?.id"
            @back="backToTree"
            @open-related="openDocById"
            @open-sheet-node="openSheetFromEmbed"
            @open-node="openKnowledgeNodeById"
            @title-change="(title) => treeRef?.setDocTitle(activeDocumentId, title)"
            @locate="(nodeId) => treeRef?.revealInTree(nodeId)"
            @icon-change="(icon) => treeRef?.setDocIcon(activeDocumentId, icon)"
            @editor-template-applied="pendingEditorTemplate = ''"
          />
          <SpaceHome
            v-else
            :project-id="projectId"
            :space-id="currentSpaceId"
            @open-doc="openDocById"
          />
        </main>
      </el-splitter-panel>
    </el-splitter>
  </div>

    <el-dialog
      v-model="advancedSearchOpen"
      title="高级检索"
      width="780px"
      top="6vh"
      class="kn-search-dialog"
      :close-on-click-modal="false"
    >
      <KbSearchPanel
        :project-id="projectId"
        :space-id="currentSpaceId || null"
        @select="onAdvancedSearchSelect"
      />
    </el-dialog>

    <!-- 目录树本体：自绘抽屉（清单 008）。
         不用 el-drawer + Teleport，有两个坑：
           1. el-drawer 首次打开前不渲染 body（内部 rendered 初始 false），
              抽屉槽位不存在，Teleport 找不到目标会报错；
           2. 宽屏时 el-splitter 左栏被 v-if 移除，槽位连着一起没了，
              Teleport 同样失去目标。
         自绘方案让树**始终是同一个实例、只在一个容器里**，
         用 CSS 在「左栏」与「抽屉」两个位置之间移动。
         项目里 NodeGraphView.vue 也是自绘面板（el-drawer 的全屏层会吃掉画布点击）。

         这个容器在 splitter 之外（页面级），宽屏时用 absolute 定位盖在左栏上，
         窄屏时用 fixed 变成抽屉。 -->
    <!-- 遮罩是页面级节点（不能在 .kn-tree-host 内部，见样式注释）。 -->
    <div v-if="narrow && treeDrawerOpen" class="kn-tree-scrim" @click="treeDrawerOpen = false" />

    <div
      class="kn-tree-host"
      :class="{ 'kn-tree-host--drawer': narrow, 'kn-tree-host--open': narrow && treeDrawerOpen }"
      :style="narrow ? undefined : { width: `${leftPanelSize}px` }"
    >
      <KnowledgeTree
        ref="treeRef"
        :project-id="projectId"
        :space-id="currentSpaceId"
        :active-document-id="activeDocumentId"
        :can-edit="canEditTree"
        :trash-retain-days="trashRetainDays"
        :viewer-can-comment="viewerCanComment"
        @open-doc="openDoc"
        @open-node="openStructuredNode"
        @open-canvas="openCanvasNode"
        @open-folder="openFolder"
        @tree-updated="onTreeUpdated"
        @renamed="onTreeRenamed"
        @node-meta="onTreeNodeMeta"
        @home="openHome"
        @graph="openGraph"
        @split-doc="(id: string) => openSplitDoc(id)"
      />
    </div>
</template>

<style scoped>
.kn-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: transparent;
}

/* 面包屑：返回项目做成返回按钮，路径文字降级为辅助信息 */
.kn-crumb {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--tg-sep, var(--glass-ring, rgba(15, 23, 42, 0.09)));
  font-size: 13px;
  color: var(--ent-text-2, #5a6472);
  background: rgba(255, 255, 255, 0.34);
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  /* 窄屏：面包屑一行放不下，允许横向滚动，但「目录」按钮必须留在视口内
     （浏览器实测：按钮落在 x=497，超出 375 视口，真实手机点不到）。 */
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  /* 一行放不下就横向滚动，绝不换行：换行会把导航栏撑到两三百像素高。 */
  flex-wrap: nowrap;
  white-space: nowrap;
}
.kn-crumb::-webkit-scrollbar { display: none; }
/* 目录按钮钉在导航栏最左：DOM 里它在末尾，用 order 提到最前。
   （曾用 position:sticky 试图钉住，但按钮初始就在滚动区之外时
     sticky 不会把它夹回视口，实测仍落在 x=497 点不到。） */
.kn-crumb .kn-tree-toggle {
  order: -1;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.92);
}
.kn-crumb__sep {
  color: var(--ent-text-3, #8a94a3);
}
/* 条 003：访问历史的前进/后退按钮，紧凑成一组，不抢面包屑的视觉重量 */
.kn-visit-nav {
  display: inline-flex;
  align-items: center;
  gap: 0;
  margin-left: -4px;
}
.kn-visit-nav :deep(.el-button) {
  margin-left: 0;
  padding: 0 4px;
}
.kn-visit-nav :deep(.el-button.is-disabled) {
  opacity: 0.32;
}
/* 知识库切换器：药丸按钮 + 计数胶囊，与项目页的画布卡片同一套语言。 */
.kn-space-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px 0 12px;
  border: 1px solid var(--tg-sep, var(--glass-ring, rgba(15, 23, 42, 0.09)));
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--ent-text-1, #1d2129);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.kn-space-pill:hover {
  background: #fff;
  border-color: rgba(51, 144, 236, 0.45);
}
.kn-space-pill__name {
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kn-space-pill__count {
  min-width: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.06);
  color: var(--ent-text-3, #8a94a3);
  font-size: 11px;
  line-height: 18px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.kn-space-pill__caret {
  color: var(--ent-text-3, #8a94a3);
  font-size: 12px;
}
.kn-space-option__icon {
  margin-right: 4px;
}
.kn-space-option__count {
  margin-left: 6px;
  color: var(--ent-text-3, #8a94a3);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

/* 高级检索入口：与知识库切换器同一套药丸语言，hover 走品牌蓝描边。 */
.kn-advanced-search {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px 0 10px;
  border: 1px solid var(--tg-sep, var(--glass-ring, rgba(15, 23, 42, 0.09)));
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--ent-text-1, #1d2129);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.kn-advanced-search .el-icon {
  font-size: 14px;
  color: var(--ent-text-3, #8a94a3);
  transition: color 140ms ease;
}
.kn-advanced-search:hover {
  background: #fff;
  border-color: rgba(51, 144, 236, 0.45);
  color: var(--tg-blue, #3390ec);
}
.kn-advanced-search:hover .el-icon {
  color: var(--tg-blue, #3390ec);
}
.kn-advanced-search:active {
  background: rgba(51, 144, 236, 0.08);
}

/* ------------------------------------------------------------------
 * 窄屏抽屉式目录树（清单 008）
 * ------------------------------------------------------------------ */

/* 目录树槽位：宽屏时在 splitter 左栏，窄屏时在抽屉里。
   两个槽位都用 100% 高度，树组件自己撑满。 */
.kn-tree-slot {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.kn-tree-slot--drawer {
  height: 100%;
  padding: 0;
}

/* 导航栏里的「目录」按钮：与高级检索同一套药丸语言。 */
.kn-tree-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px 0 10px;
  border: 1px solid var(--tg-sep, var(--glass-ring, rgba(15, 23, 42, 0.09)));
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--ent-text-1, #1d2129);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}
.kn-tree-toggle .el-icon {
  font-size: 14px;
  color: var(--ent-text-3, #8a94a3);
  transition: color 140ms ease;
}
.kn-tree-toggle:hover {
  background: #fff;
  border-color: rgba(51, 144, 236, 0.45);
  color: var(--tg-blue, #3390ec);
}
.kn-tree-toggle:hover .el-icon {
  color: var(--tg-blue, #3390ec);
}
.kn-tree-toggle:active {
  background: rgba(51, 144, 236, 0.08);
}

/* 目录树的宿主容器。
   宽屏：绝对定位盖在 splitter 左栏上（宽度由 leftPanelSize 给），
         这样宽窄切换时目录树实例不重建（展开/折叠状态不丢）。
   窄屏：fixed 定位变成从左侧滑入的抽屉。 */
.kn-tree-host {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 2;
  height: auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  /* 宽屏时贴在左栏上，需要自己的底色与分隔线 */
  background: rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  border-right: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
}

/* 窄屏抽屉：固定在左侧，默认移出视口，展开时滑入。 */
.kn-tree-host--drawer {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 2001;
  width: min(82vw, 340px);
  height: auto;
  transform: translateX(-100%);
  transition: transform 200ms cubic-bezier(.2, .8, .3, 1);
  background: var(--tg-surface, #fff);
  box-shadow: 0 24px 64px rgba(15, 23, 42, .18);
  border-right: 1px solid var(--tg-sep, var(--glass-ring, rgba(15, 23, 42, 0.09)));
}
.kn-tree-host--open {
  transform: translateX(0);
}

/* 抽屉的遮罩：点击关闭。用遮罩而不是 el-drawer 自带层，
   因为 el-drawer 的全屏层会吃掉页面点击（NodeGraphView 踩过这个坑）。

   注意：遮罩不能放在 .kn-tree-host 内部 —— 那个容器在窄屏时带 transform，
   而 transform 会给后代创建新的包含块，导致 position:fixed 的后代
   相对**容器**定位而不是视口（浏览器实测：遮罩只有 306px 宽，
   右侧 68px 露出来了）。所以遮罩是页面级兄弟节点。 */
.kn-tree-scrim {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  z-index: 2000;
  background: rgba(0, 0, 0, .45);
  backdrop-filter: blur(3px);
  -webkit-backdrop-filter: blur(3px);
}

@media (prefers-reduced-motion: reduce) {
  .kn-tree-host--drawer { transition: none; }
}

/* 高级检索弹窗：内容可滚动，搜索面板不再自带外框。 */
:deep(.kn-search-dialog .el-dialog__body) {
  max-height: 72vh;
  padding: 4px 0 0;
  overflow-y: auto;
}
:deep(.kn-search-dialog .kb-search) {
  padding: 0;
  background: transparent;
  border-radius: 0;
}
.kn-crumb :deep(.el-button) {
  height: 32px;
  padding: 0 12px 0 8px;
  border-radius: 999px;
  font-weight: 500;
  font-size: 13px;
  color: var(--ent-text, #1f2733);
  transition: background-color 0.16s ease, transform 0.16s ease;
}
.kn-crumb :deep(.el-button:hover) {
  background: rgba(255, 255, 255, 0.72);
  transform: translateY(-1px);
}
.kn-crumb :deep(.el-button .el-icon) {
  font-size: 15px;
}
.kn-crumb > span:last-child {
  font-size: 14px;
}

.kn-layout {
  flex: 1;
  min-height: 0;
}

/* 分屏时外层面板本身要能撑满，内部再分左右两栏。 */
.kn-layout--split {
  width: 100%;
  height: 100%;
}

.kn-split {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  border-left: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  background: transparent;
}
.kn-split__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--tg-sep, var(--glass-ring, rgba(15, 23, 42, 0.09)));
  background: rgba(255, 255, 255, 0.28);
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
}
.kn-split__label {
  font-size: 12px;
  color: var(--tg-text-2, #707579);
}
.kn-split__close {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--tg-text-2, #707579);
  cursor: pointer;
  font-size: 15px;
  line-height: 1;
}
.kn-split__close:hover { background: rgba(15, 23, 42, 0.08); color: var(--tg-text-1, #1d2129); }
.kn-split__doc {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.kn-split-hint {
  margin-left: 10px;
  font-size: 12px;
  color: var(--tg-blue, #3390ec);
}

/* 左侧目录与右侧主区之间的分隔线 */
.kn-layout :deep(.el-splitter-panel) {
  background: rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
}
.kn-layout :deep(.el-splitter-bar) {
  background: var(--glass-ring, rgba(15, 23, 42, 0.09));
}

.kn-main {
  height: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: transparent;
}

/* 视图切换：分段控件贴顶，右侧留白 */
.kn-main__tabs {
  padding: 10px 16px;
  border-bottom: 1px solid var(--tg-sep, var(--glass-ring, rgba(15, 23, 42, 0.09)));
  background: rgba(255, 255, 255, 0.28);
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
}
/* Telegram / iOS 风格分段控件：灰底容器 + 白色选中块 */
.kn-main__tabs :deep(.el-radio-group) {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.07);
}
.kn-main__tabs :deep(.el-radio-button__inner) {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  /* 去掉单项描边，整组表现为一个分段控件 */
  outline: none !important;
  height: 26px;
  padding: 0 16px;
  border: 0 !important;
  border-radius: 999px !important;
  box-shadow: none !important;
  background: transparent;
  color: var(--ent-text-2, #5a6472);
  font-size: 13px;
  line-height: 26px;
  transition: background-color 0.16s ease, color 0.16s ease;
}
.kn-main__tabs :deep(.el-radio-button__original-radio:focus-visible + .el-radio-button__inner) {
  outline: 2px solid var(--tg-blue, #3390ec) !important;
  outline-offset: 1px;
}
.kn-main__tabs :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) {
  background: rgba(255, 255, 255, 0.94);
  color: var(--tg-blue, #3390ec);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.16) !important;
}
/* 分段控件图标：概览 / 内容 / 图谱 三个入口统一尺寸 */
.kn-main__tabs :deep(.kn-main__tab-icon) {
  font-size: 14px;
  line-height: 1;
  opacity: 0.85;
}
.kn-main__tabs :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) .kn-main__tab-icon {
  opacity: 1;
}

.kn-main__empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--ent-text-2, #5a6472);
  font-size: 14px;
}
</style>
