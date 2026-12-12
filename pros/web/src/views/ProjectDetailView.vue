<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  ArrowLeft,
  CopyDocument,
  Delete,
  DocumentAdd,
  Edit,
  MoreFilled,
  Picture,
  Rank,
  Star,
  StarFilled,
} from '@element-plus/icons-vue'
import { Collection } from '@element-plus/icons-vue'
import * as projectsApi from '../api/projects'
import * as documentsApi from '../api/documents'
import * as knowledgeApi from '../api/knowledge'
import type { DocumentSummary } from '../api/documents'
import type { KnowledgeSpace } from '../api/knowledge'
import type { Project } from '../types/project'
import { friendlyApiMessage } from '../utils/apiMessage'
import { useSortableSection } from '../utils/projectItemsOrder'
import { NODE_GRAPH_TYPE, emptyNodeGraphDoc } from '../types/nodeGraph'
// 图标库按需加载：点击画布图标 / 编辑项目时才下载。
const IconPicker = defineAsyncComponent(() => import('../components/common/IconPicker.vue'))
const IconPickerPopover = defineAsyncComponent(() => import('../components/common/IconPickerPopover.vue'))
import AppLoading from '../components/common/AppLoading.vue'
import IconGlyph from '../components/common/IconGlyph.vue'

const route = useRoute()
const router = useRouter()

const projectId = computed(() => String(route.params.projectId ?? ''))
const project = ref<Project | null>(null)
const canvases = ref<DocumentSummary[]>([])
// 知识库（知识空间）：一个项目可以有多个，与画布并列展示。
const spaces = ref<KnowledgeSpace[]>([])
const loading = ref(false)
const error = ref('')

/** 卡片元信息用的短时间：2026/12/01 16:13，避免长格式撑破卡片换行。 */
function shortTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

/** 编辑项目信息（名称 / 表情 / 进度）。 */
const editOpen = ref(false)
const editName = ref('')
const editEmoji = ref('📁')
const editProgress = ref(0)

async function load() {
  loading.value = true
  error.value = ''
  try {
    project.value = await projectsApi.getProject(projectId.value)
    // 项目画布只取 node-graph 这一类：
    // - doc（知识库富文本）有自己的知识库视图
    // - 模板 id 类型（fde-contract / pm-solution-triangle…）是节点绑定的画布副本
    // 混进来都会变成打不开的假条目，所以按内容分类取集合，而不是按 project_id 全取。
    const rows = await documentsApi.listDocuments({
      projectId: projectId.value,
      category: 'node-graph',
      // 项目页口径：固定优先，再按手工顺序位。
      projectItemsOrder: true,
    })
    // 客户端再兜一层：后端未升级（不认 category）时也不会把别的内容放进来。
    canvases.value = rows.filter((d) => d.canvasType === NODE_GRAPH_TYPE)
    spaces.value = await knowledgeApi.listKnowledgeSpaces(projectId.value)
  } catch (err) {
    error.value = friendlyApiMessage(err, '操作失败')
  } finally {
    loading.value = false
  }
}

function goBack() {
  void router.push({ name: 'projects' })
}

function goKnowledge() {
  void router.push({ name: 'knowledge', params: { projectId: projectId.value } })
}

/** 打开某个知识库：带上 space 参数，目录树只显示这个库。 */
function openSpace(space: KnowledgeSpace) {
  void router.push({
    name: 'knowledge',
    params: { projectId: projectId.value },
    query: { space: space.id },
  })
}

/** 新建知识库。 */
async function createSpace() {
  try {
    const { value } = await ElMessageBox.prompt('知识库名称', '新建知识库', {
      confirmButtonText: '创建',
      cancelButtonText: '取消',
      inputValue: '新知识库',
      inputValidator: (input) => (input && input.trim() ? true : '请输入知识库名称'),
    })
    await knowledgeApi.createKnowledgeSpace(projectId.value, {
      name: value.trim(),
      icon: '📚',
    })
    ElMessage.success('知识库已创建')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '创建知识库失败'))
  }
}

/** 知识库图标：走统一图标选择器，改完立即回写。 */
async function pickSpaceIcon(space: KnowledgeSpace, icon: string) {
  try {
    const updated = await knowledgeApi.updateKnowledgeSpace(projectId.value, space.id, { icon })
    space.icon = updated.icon
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '修改图标失败'))
  }
}

async function renameSpace(space: KnowledgeSpace) {
  try {
    const { value } = await ElMessageBox.prompt('知识库名称', '重命名知识库', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValue: space.name,
      inputValidator: (input) => (input && input.trim() ? true : '请输入知识库名称'),
    })
    await knowledgeApi.updateKnowledgeSpace(projectId.value, space.id, { name: value.trim() })
    ElMessage.success('已重命名')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '重命名失败'))
  }
}

async function copySpace(space: KnowledgeSpace) {
  try {
    await ElMessageBox.confirm(
      '会复制目录、图标和文档正文。不会复制评论、冻结策略、阅读进度和分享链接。',
      `复制「${space.name}」`,
      { confirmButtonText: '复制', cancelButtonText: '取消' },
    )
    const copied = await knowledgeApi.copyKnowledgeSpace(projectId.value, space.id)
    ElMessage.success((copied.copyNotes || []).join('；') || '已复制知识库')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '复制知识库失败'))
  }
}

async function deleteSpace(space: KnowledgeSpace) {
  try {
    let detail = '删除知识库「' + space.name + '」会把里面的 ' + space.nodeCount +
      ' 个节点移入回收站（可恢复），知识库本身无法恢复。分享链接与嵌入引用会随之失效。'
    try {
      const prev = await knowledgeApi.previewDeleteKnowledgeSpace(projectId.value, space.id)
      if (prev?.message) detail = prev.message
    } catch { /* 预览失败仍允许用本地文案确认 */ }
    await ElMessageBox.confirm(detail, '确认删除知识库？', {
      confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning',
    })
    await knowledgeApi.deleteKnowledgeSpace(projectId.value, space.id)
    ElMessage.success('知识库已删除')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '删除知识库失败'))
  }
}

function openEdit() {
  if (!project.value) return
  editName.value = project.value.name
  editEmoji.value = project.value.emoji || '📁'
  editProgress.value = project.value.progress ?? 0
  editOpen.value = true
}

async function saveEdit() {
  if (!project.value) return
  const name = editName.value.trim()
  if (!name) {
    ElMessage.warning('请输入项目名称')
    return
  }
  try {
    project.value = await projectsApi.updateProject(project.value.id, {
      name,
      emoji: editEmoji.value,
      progress: editProgress.value,
    })
    editOpen.value = false
    ElMessage.success('已保存')
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

async function createCanvas() {
  try {
    const { value } = await ElMessageBox.prompt('画布名称', '新建画布', {
      confirmButtonText: '创建',
      cancelButtonText: '取消',
      inputValue: '新画布',
      inputValidator: (input) => (input && input.trim() ? true : '请输入画布名称'),
    })
    const doc = await documentsApi.createDocument({
      title: value.trim(),
      canvasType: NODE_GRAPH_TYPE,
      templateId: NODE_GRAPH_TYPE,
      projectId: projectId.value,
      data: emptyNodeGraphDoc(''),
    })
    ElMessage.success('画布已创建')
    await router.push({
      name: 'node-graph',
      params: { projectId: projectId.value, canvasId: doc.id },
    })
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

/** 当前打开图标选择器的画布。 */

/** 画布标题图标：走统一的文档图标接口，改完立即回写列表。 */
async function pickCanvasIcon(canvas: DocumentSummary, icon: string) {
  try {
    await documentsApi.setDocumentIcon(canvas.id, icon)
    canvas.icon = icon
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '修改图标失败'))
  }
}

async function renameCanvas(canvas: DocumentSummary) {
  try {
    const { value } = await ElMessageBox.prompt('画布名称', '重命名画布', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValue: canvas.title,
      inputValidator: (input) => (input && input.trim() ? true : '请输入画布名称'),
    })
    await documentsApi.renameDocument(canvas.id, value.trim())
    ElMessage.success('已重命名')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

async function deleteCanvas(canvas: DocumentSummary) {
  try {
    await ElMessageBox.confirm(
      '删除画布「' + canvas.title + '」无法恢复。引用了它的节点会显示「已失效」。',
      '确认删除画布？',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
    )
    await documentsApi.deleteDocument(canvas.id)
    ElMessage.success('画布已删除')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

async function deleteProject() {
  if (!project.value) return
  try {
    await ElMessageBox.confirm(
      '删除项目「' + project.value.name + '」会同时删除项目里的全部画布、' +
        '节点绑定的画布副本与知识库文档，且无法恢复。',
      '确认删除项目？',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
    )
    await projectsApi.deleteProject(project.value.id)
    ElMessage.success('项目已删除')
    void router.push({ name: 'projects' })
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

function openCanvas(canvas: DocumentSummary) {
  void router.push({
    name: 'node-graph',
    params: { projectId: projectId.value, canvasId: canvas.id },
  })
}

// ---------------------------------------------------------------------------
// 拖拽排序 + 固定
//
// 画布与知识库是两个独立分区，各自维护一套顺序（互不影响）。
// 排序口径与服务端一致：固定优先 → 手工顺序位 → 最近更新倒序。
// ---------------------------------------------------------------------------

const {
  pinnedItems: canvasPinned,
  otherItems: canvasOthers,
  dragId: canvasDragId,
  dropTarget: canvasDropTarget,
  onDragStart: onCanvasDragStart,
  onDragOver: onCanvasDragOver,
  onDrop: onCanvasDrop,
  onDragEnd: onCanvasDragEnd,
  onHandleKeydown: onCanvasHandleKeydown,
} = useSortableSection<DocumentSummary>(
  () => canvases.value,
  (items) => {
    canvases.value = items
  },
  (ids) => documentsApi.reorderProjectCanvases(projectId.value, ids),
  load,
)

const {
  pinnedItems: spacePinned,
  otherItems: spaceOthers,
  dragId: spaceDragId,
  dropTarget: spaceDropTarget,
  onDragStart: onSpaceDragStart,
  onDragOver: onSpaceDragOver,
  onDrop: onSpaceDrop,
  onDragEnd: onSpaceDragEnd,
  onHandleKeydown: onSpaceHandleKeydown,
} = useSortableSection<KnowledgeSpace>(
  () => spaces.value,
  (items) => {
    spaces.value = items
  },
  (ids) => knowledgeApi.reorderKnowledgeSpaces(projectId.value, ids),
  load,
)

/** 画布分区：有固定项时分成「已固定 / 其它画布」两段。 */
const canvasSections = computed(() => {
  const list: { key: string; title: string; items: DocumentSummary[] }[] = []
  if (canvasPinned.value.length) {
    list.push({ key: 'canvas-pinned', title: '已固定', items: canvasPinned.value })
  }
  list.push({
    key: 'canvas-other',
    title: canvasPinned.value.length ? '其它画布' : '',
    items: canvasOthers.value,
  })
  return list
})

/** 知识库分区：与画布同构，各自独立排序。 */
const spaceSections = computed(() => {
  const list: { key: string; title: string; items: KnowledgeSpace[] }[] = []
  if (spacePinned.value.length) {
    list.push({ key: 'space-pinned', title: '已固定', items: spacePinned.value })
  }
  list.push({
    key: 'space-other',
    title: spacePinned.value.length ? '其它知识库' : '',
    items: spaceOthers.value,
  })
  return list
})

/** 固定 / 取消固定画布在项目页的位置。 */
async function toggleCanvasPin(canvas: DocumentSummary) {
  const pinned = !canvas.pinned
  try {
    await documentsApi.setDocumentPinned(canvas.id, pinned)
    canvas.pinned = pinned
    ElMessage.success(pinned ? '已固定到顶部' : '已取消固定')
    await load()
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

/** 固定 / 取消固定知识库在项目页的位置。 */
async function toggleSpacePin(space: KnowledgeSpace) {
  const pinned = !space.pinned
  try {
    await knowledgeApi.updateKnowledgeSpace(projectId.value, space.id, { pinned })
    space.pinned = pinned
    ElMessage.success(pinned ? '已固定到顶部' : '已取消固定')
    await load()
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

onMounted(load)
</script>

<template>
  <div class="pg-page">
    <nav class="pg-crumb">
      <button class="pg-icon-btn" type="button" title="返回项目列表" aria-label="返回项目列表" @click="goBack">
        <el-icon><ArrowLeft /></el-icon>
      </button>
      <span class="pg-crumb__sep">/</span>
      <span class="pg-crumb__current">项目</span>
    </nav>

    <header class="pg-head">
      <div class="pg-head__main">
        <span class="pg-hero-emoji" aria-hidden="true"><IconGlyph :char="project?.emoji || '📁'" :size="30" /></span>
        <div class="pg-head__text">
          <h1 class="pg-title">{{ project?.name || '项目' }}</h1>
          <div class="pg-head__meta">
            <span class="pg-head__count">{{ canvases.length }} 张画布 · {{ spaces.length }} 个知识库</span>
            <span class="pg-head__bar" role="img" :aria-label="`进度 ${project?.progress ?? 0}%`">
              <i :style="{ width: Math.max(0, Math.min(100, project?.progress ?? 0)) + '%' }"></i>
            </span>
            <span class="pg-head__pct">{{ project?.progress ?? 0 }}%</span>
          </div>
        </div>
      </div>
      <div class="pg-head__actions">
        <div class="pg-act-group">
          <button type="button" class="pg-act" title="打开知识库" @click="goKnowledge">
            <el-icon><Collection /></el-icon><span>知识库</span>
          </button>
          <button type="button" class="pg-act" title="编辑项目信息" @click="openEdit">
            <el-icon><Edit /></el-icon><span>编辑信息</span>
          </button>
          <button type="button" class="pg-act" title="新建画布" @click="createCanvas">
            <el-icon><DocumentAdd /></el-icon><span>新建画布</span>
          </button>
          <button type="button" class="pg-act" title="新建知识库" @click="createSpace">
            <el-icon><Collection /></el-icon><span>新建知识库</span>
          </button>
        </div>
        <button type="button" class="pg-act pg-act--danger" title="删除项目" @click="deleteProject">
          <el-icon><Delete /></el-icon><span>删除项目</span>
        </button>
      </div>
    </header>

    <p v-if="error" class="pg-error">{{ error }}</p>
    <div v-if="loading" class="pg-empty"><AppLoading /></div>
    <div v-else-if="!canvases.length && !spaces.length" class="pg-empty">
      <span class="pg-empty__icon"><el-icon><Picture /></el-icon></span>
      <p>这个项目还没有画布和知识库。点右上角「新建画布」或「新建知识库」。</p>
    </div>

    <template v-else>
      <!-- 画布区 -->
      <section class="pg-section">
        <header class="pg-section__head">
          <span class="pg-section__title">画布</span>
          <span class="pg-section__count">{{ canvases.length }}</span>
          <span class="pg-section__line" aria-hidden="true"></span>
        </header>
        <div v-if="!canvases.length" class="pg-section__empty">
          还没有画布。点右上角「新建画布」。
        </div>
        <template v-else>
          <template v-for="group in canvasSections" :key="group.key">
            <div v-if="group.title" class="pg-group">
              <span class="pg-group__label">{{ group.title }}</span>
            </div>
            <div class="pg-list">
              <article
                v-for="canvas in group.items"
                :key="canvas.id"
                class="pg-canvas pg-card"
                :class="{
                  'is-dragging': canvasDragId === canvas.id,
                  'is-drop-before': canvasDropTarget?.id === canvas.id && canvasDropTarget.before,
                  'is-drop-after': canvasDropTarget?.id === canvas.id && !canvasDropTarget.before,
                }"
                tabindex="0"
                role="button"
                @click="openCanvas(canvas)"
                @keydown.enter="openCanvas(canvas)"
                @dragover="onCanvasDragOver($event, canvas)"
                @drop="onCanvasDrop($event, canvas)"
              >
                <div class="pg-canvas__main">
                  <IconPickerPopover
                    :model-value="canvas.icon || '🖼️'"
                    placement="right-start"
                    title="更换图标"
                    @update:model-value="(icon: string) => pickCanvasIcon(canvas, icon)"
                  >
                    <template #default>
                      <button
                        type="button"
                        class="pg-canvas__icon"
                        title="更换图标"
                        aria-label="更换图标"
                        @click.stop
                      >
                        <IconGlyph :char="canvas.icon || '🖼️'" :size="18" />
                      </button>
                    </template>
                  </IconPickerPopover>
                  <div class="pg-canvas__text">
                    <h2 class="pg-canvas__name">
                      {{ canvas.title }}
                      <span v-if="canvas.pinned" class="pg-canvas__pin" title="已固定到顶部">
                        <el-icon><StarFilled /></el-icon>
                      </span>
                    </h2>
                    <p class="pg-canvas__meta">更新于 {{ shortTime(canvas.updatedAt) }}</p>
                  </div>
                </div>
                <div class="pg-canvas__actions" @click.stop>
                  <button
                    class="pg-card__handle"
                    type="button"
                    draggable="true"
                    title="拖动排序（也可聚焦后用上下方向键移动）"
                    aria-label="拖动排序"
                    @click.stop
                    @keydown.stop="onCanvasHandleKeydown($event, canvas)"
                    @dragstart="onCanvasDragStart($event, canvas)"
                    @dragend="onCanvasDragEnd"
                  >
                    <el-icon><Rank /></el-icon>
                  </button>
                  <el-dropdown
                    trigger="click"
                    @command="(cmd: string) => {
                      if (cmd === 'pin') toggleCanvasPin(canvas)
                      else if (cmd === 'rename') renameCanvas(canvas)
                      else deleteCanvas(canvas)
                    }"
                  >
                    <button class="pg-more-btn" type="button" title="更多操作" aria-label="更多操作">
                      <el-icon><MoreFilled /></el-icon>
                    </button>
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item command="pin">
                          <el-icon><Star /></el-icon>{{ canvas.pinned ? '取消固定' : '固定到顶部' }}
                        </el-dropdown-item>
                        <el-dropdown-item command="rename"><el-icon><Edit /></el-icon>重命名</el-dropdown-item>
                        <el-dropdown-item command="delete" divided><el-icon><Delete /></el-icon>删除</el-dropdown-item>
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </div>
              </article>
            </div>
          </template>
        </template>
      </section>

      <!-- 知识库区：与画布并列，一个项目可以有多个知识库。 -->
      <section class="pg-section">
        <header class="pg-section__head">
          <span class="pg-section__title">知识库</span>
          <span class="pg-section__count">{{ spaces.length }}</span>
          <span class="pg-section__line" aria-hidden="true"></span>
        </header>
        <div v-if="!spaces.length" class="pg-section__empty">
          还没有知识库。点右上角「新建知识库」。
        </div>
        <template v-else>
          <template v-for="group in spaceSections" :key="group.key">
            <div v-if="group.title" class="pg-group">
              <span class="pg-group__label">{{ group.title }}</span>
            </div>
            <div class="pg-list">
              <article
                v-for="space in group.items"
                :key="space.id"
                class="pg-canvas pg-card"
                :class="{
                  'is-dragging': spaceDragId === space.id,
                  'is-drop-before': spaceDropTarget?.id === space.id && spaceDropTarget.before,
                  'is-drop-after': spaceDropTarget?.id === space.id && !spaceDropTarget.before,
                }"
                :style="{
                  borderColor: space.themeColor || undefined,
                  backgroundImage: space.coverUrl ? `linear-gradient(180deg, rgba(255,255,255,.92), rgba(255,255,255,.96)), url(${space.coverUrl})` : undefined,
                  backgroundSize: 'cover',
                  backgroundPosition: 'center',
                }"
                tabindex="0"
                role="button"
                @click="openSpace(space)"
                @keydown.enter="openSpace(space)"
                @dragover="onSpaceDragOver($event, space)"
                @drop="onSpaceDrop($event, space)"
              >
                <div class="pg-canvas__main">
                  <IconPickerPopover
                    :model-value="space.icon || '📚'"
                    placement="right-start"
                    title="更换图标"
                    @update:model-value="(icon: string) => pickSpaceIcon(space, icon)"
                  >
                    <template #default>
                      <button
                        type="button"
                        class="pg-canvas__icon"
                        title="更换图标"
                        aria-label="更换图标"
                        @click.stop
                      >
                        <IconGlyph :char="space.icon || '📚'" :size="18" />
                      </button>
                    </template>
                  </IconPickerPopover>
                  <div class="pg-canvas__text">
                    <h2 class="pg-canvas__name">
                      {{ space.name }}
                      <span v-if="space.pinned" class="pg-canvas__pin" title="已固定到顶部">
                        <el-icon><StarFilled /></el-icon>
                      </span>
                    </h2>
                    <p class="pg-canvas__meta">
                      {{ space.nodeCount }} 个节点 · 更新于 {{ shortTime(space.updatedAt) }}
                      <span v-if="space.themeColor" class="pg-canvas__theme" :style="{ background: space.themeColor }" :title="space.themeColor"></span>
                      <span v-if="space.coverUrl" class="pg-canvas__cover-tag">有封面</span>
                    </p>
                  </div>
                </div>
                <div class="pg-canvas__actions" @click.stop>
                  <button
                    class="pg-card__handle"
                    type="button"
                    draggable="true"
                    title="拖动排序（也可聚焦后用上下方向键移动）"
                    aria-label="拖动排序"
                    @click.stop
                    @keydown.stop="onSpaceHandleKeydown($event, space)"
                    @dragstart="onSpaceDragStart($event, space)"
                    @dragend="onSpaceDragEnd"
                  >
                    <el-icon><Rank /></el-icon>
                  </button>
                  <el-dropdown
                    trigger="click"
                    @command="(cmd: string) => {
                      if (cmd === 'pin') toggleSpacePin(space)
                      else if (cmd === 'rename') renameSpace(space)
                      else if (cmd === 'copy') void copySpace(space)
                      else deleteSpace(space)
                    }"
                  >
                    <button class="pg-more-btn" type="button" title="更多操作" aria-label="更多操作">
                      <el-icon><MoreFilled /></el-icon>
                    </button>
                    <template #dropdown>
                      <el-dropdown-menu>
                        <el-dropdown-item command="pin">
                          <el-icon><Star /></el-icon>{{ space.pinned ? '取消固定' : '固定到顶部' }}
                        </el-dropdown-item>
                        <el-dropdown-item command="rename"><el-icon><Edit /></el-icon>重命名</el-dropdown-item>
                        <el-dropdown-item command="copy"><el-icon><CopyDocument /></el-icon>复制</el-dropdown-item>
                        <el-dropdown-item command="delete" divided><el-icon><Delete /></el-icon>删除</el-dropdown-item>
                      </el-dropdown-menu>
                    </template>
                  </el-dropdown>
                </div>
              </article>
            </div>
          </template>
        </template>
      </section>
    </template>

    <el-dialog
      v-model="editOpen"
      title="编辑项目信息"
      width="min(880px, 94vw)"
      class="pg-edit-dialog"
      :close-on-click-modal="false"
    >
      <div class="pg-edit">
        <section class="pg-edit__side">
          <div class="pg-edit__preview">
            <span class="pg-edit__emoji"><IconGlyph :char="editEmoji || '📁'" :size="24" /></span>
            <div class="pg-edit__preview-text">
              <strong>{{ editName || '未命名项目' }}</strong>
              <span>进度 {{ editProgress }}%</span>
            </div>
          </div>
          <label class="pg-field">
            <span class="pg-field__label">项目名称</span>
            <el-input v-model="editName" placeholder="项目名称" maxlength="120" />
          </label>
          <div class="pg-field">
            <span class="pg-field__label">项目进度（{{ editProgress }}%）</span>
            <el-slider v-model="editProgress" :min="0" :max="100" :step="5" />
          </div>
        </section>
        <section class="pg-edit__main">
          <span class="pg-field__label">项目表情</span>
          <IconPicker v-model="editEmoji" />
        </section>
      </div>
      <template #footer>
        <el-button @click="editOpen = false">取消</el-button>
        <el-button type="primary" :icon="Edit" @click="saveEdit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.pg-page {
  max-width: 1080px;
  margin: 0 auto;
  padding: 32px 20px 64px;
}

.pg-crumb {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
  font-size: 13px;
  color: var(--mm-muted);
}
.pg-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--mm-text, #1d2129);
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
  transition: background-color 120ms ease, transform 120ms ease;
}
.pg-icon-btn:hover { background: #fff; transform: translateY(-1px); }
.pg-crumb__current { color: var(--mm-text, #1d2129); font-weight: 500; }

.pg-crumb__sep {
  color: var(--mm-faint);
}

.pg-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 24px;
}

.pg-head__main {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.pg-hero-emoji {
  flex: none;
  width: 56px;
  height: 56px;
  display: grid;
  place-items: center;
  border-radius: 16px;
  background: #f1f3f4;
  font-size: 30px;
  line-height: 1;
}

.pg-head__text {
  min-width: 0;
}

.pg-head__meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--mm-muted);
}

.pg-head__count {
  white-space: nowrap;
}

.pg-head__bar {
  width: 160px;
  height: 6px;
  border-radius: 999px;
  background: #ececec;
  overflow: hidden;
}

.pg-head__bar i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--mm-blue);
}

.pg-head__pct {
  font-variant-numeric: tabular-nums;
}

.pg-title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  color: var(--mm-text);
}

.pg-head__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
  flex-wrap: wrap;
}
/* 头部动作按钮组：统一高度、比例一致，图标 + 文字 */
.pg-act-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.7);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08);
}
.pg-act {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 13px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: #3c4043;
  font-size: 13px;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.pg-act:hover { background: rgba(22, 93, 255, 0.1); color: #1456f0; }
.pg-act--danger { background: rgba(244, 63, 94, 0.1); color: #e11d48; }
.pg-act--danger:hover { background: rgba(244, 63, 94, 0.18); color: #be123c; }

.pg-error {
  margin: 0 0 16px;
  padding: 10px 12px;
  border-radius: 8px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 13px;
}

.pg-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 56px 0;
  text-align: center;
  color: var(--mm-faint);
  font-size: 14px;
}
.pg-empty__icon {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--el-color-primary, #165dff);
  font-size: 24px;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.08);
}

.pg-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 12px;
}

/* 分区标题：画布 / 知识库两段，标题 + 计数 + 发丝线 */
.pg-section + .pg-section {
  margin-top: 26px;
}
.pg-section__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.pg-section__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--mm-text, #1d2129);
}
.pg-section__count {
  min-width: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.06);
  color: var(--mm-muted, #5a6472);
  font-size: 11px;
  line-height: 18px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.pg-section__line {
  flex: 1;
  height: 1px;
  background: rgba(15, 23, 42, 0.08);
}
.pg-section__empty {
  padding: 18px 16px;
  border: 1px dashed rgba(15, 23, 42, 0.12);
  border-radius: 14px;
  color: var(--mm-faint, #8a94a3);
  font-size: 13px;
}

/* 分组小标题：「已固定 / 其它画布」。空标题时不渲染。 */
.pg-group {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 14px 0 8px;
}

.pg-group:first-child {
  margin-top: 0;
}

.pg-group__label {
  font-size: 12px;
  font-weight: 600;
  color: var(--mm-muted, #5a6472);
}

.pg-canvas {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border: 1px solid rgba(15, 23, 42, 0.07);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.78);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}

.pg-canvas:hover {
  border-color: rgba(22, 93, 255, 0.28);
  transform: translateY(-2px);
  box-shadow: 0 8px 22px rgba(15, 23, 42, 0.09);
}

/* 正在被拖动的卡片：半透明，让用户看清落点。 */
.pg-canvas.is-dragging {
  opacity: 0.4;
  border-color: rgba(22, 93, 255, 0.4);
  box-shadow: none;
}

/* 落点指示：网格布局里落点是左右关系，画竖线比横线更准确。 */
.pg-canvas.is-drop-before::before,
.pg-canvas.is-drop-after::after {
  content: '';
  position: absolute;
  top: 10px;
  bottom: 10px;
  width: 3px;
  border-radius: 3px;
  background: var(--mm-blue, #165dff);
}

.pg-canvas.is-drop-before::before { left: -8px; }
.pg-canvas.is-drop-after::after { right: -8px; }

.pg-canvas__main {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

/* 图标选择器的触发器包裹层是 inline-flex，作为 flex 子项必须禁止拉伸，
   否则它会吃掉整行宽度，把标题挤成竖排。 */
.pg-canvas__main :deep(.icon-picker-pop) {
  flex: none;
}

.pg-canvas__text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pg-canvas__icon {
  border: 0;
  background: rgba(22, 93, 255, 0.08);
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  padding: 8px 10px;
  border-radius: 12px;
}
.pg-canvas__icon:hover {
  background: var(--el-fill-color-light, #f2f3f5);
}

.pg-canvas__name {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--mm-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pg-canvas__pin {
  display: inline-flex;
  align-items: center;
  flex: none;
  color: #f0a020;
  font-size: 13px;
}

.pg-canvas__meta {
  margin: 0;
  font-size: 12px;
  color: var(--mm-muted);
}

.pg-canvas__actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}

/* 拖拽把手：默认半透明，hover 卡片时高亮。 */
.pg-card__handle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 28px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #8a94a3;
  cursor: grab;
  opacity: 0.55;
  transition: opacity 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}

.pg-canvas:hover .pg-card__handle,
.pg-card__handle:focus-visible {
  opacity: 1;
}

.pg-card__handle:hover {
  background: rgba(15, 23, 42, 0.06);
  color: #1d2129;
}

.pg-card__handle:active { cursor: grabbing; }

.pg-more-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #5b6675;
  cursor: pointer;
}
.pg-more-btn:hover { background: rgba(15, 23, 42, 0.06); color: #1d2129; }

.pg-field {
  display: block;
  margin-bottom: 14px;
}

.pg-field__label {
  display: block;
  margin-bottom: 6px;
  font-size: 12px;
  font-weight: 600;
  color: #5f6368;
}

/* 编辑项目信息弹窗：左信息右选图，两栏布局 */
.pg-edit {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 22px;
  align-items: start;
}

.pg-edit__side {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pg-edit__preview {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  margin-bottom: 14px;
  border: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.5);
  box-shadow: var(--glass-shadow-sm, 0 2px 8px rgba(15, 23, 42, 0.06));
}

.pg-edit__emoji {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  font-size: 24px;
  line-height: 1;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.72);
  border: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
}

.pg-edit__preview-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pg-edit__preview-text strong {
  font-size: 14px;
  font-weight: 650;
  color: var(--cv-ink, #3c4043);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pg-edit__preview-text span {
  font-size: 12px;
  color: var(--mm-muted, #5f6368);
}

.pg-edit__main {
  min-width: 0;
}

@media (max-width: 760px) {
  .pg-edit {
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }

  /* IconPicker 宽度是内联样式，窄屏必须强制覆盖，否则撑破弹窗 */
  .pg-edit__main :deep(.icon-picker) {
    width: 100% !important;
  }
}
</style>
