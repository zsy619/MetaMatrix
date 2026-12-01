<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  ArrowLeft,
  Delete,
  Edit,
  FolderOpened,
  MoreFilled,
  Plus,
  Rank,
  Star,
  StarFilled,
} from '@element-plus/icons-vue'
import * as projectsApi from '../api/projects'
import type { ProjectSummary } from '../types/project'
import { friendlyApiMessage } from '../utils/apiMessage'
import { buildOrderedList, dropBefore, reorderIds, splitByPinned } from '../utils/projectOrder'
import ProjectCreateDialog from '../components/project/ProjectCreateDialog.vue'
import AppLoading from '../components/common/AppLoading.vue'

const router = useRouter()
const projects = ref<ProjectSummary[]>([])
const loading = ref(false)
const error = ref('')
const createOpen = ref(false)

/** 固定的项目排前面，其余按顺序位排。服务端也是这个顺序，这里只是先给用户即时反馈。 */
const groups = computed(() => splitByPinned(projects.value))
const pinnedProjects = computed(() => groups.value.pinned)
const otherProjects = computed(() => groups.value.other)

/** 渲染用的分组：有固定项时先显示「已固定」，其余归到「其它项目」。 */
const sections = computed(() => {
  const list: { key: string; title: string; items: ProjectSummary[] }[] = []
  if (pinnedProjects.value.length) {
    list.push({ key: 'pinned', title: '已固定', items: pinnedProjects.value })
  }
  list.push({
    key: 'other',
    title: pinnedProjects.value.length ? '其它项目' : '',
    items: otherProjects.value,
  })
  return list
})

// ---- 拖拽排序状态 ----
const dragId = ref('')
const dropTarget = ref<{ id: string; before: boolean } | null>(null)

function sectionIds(items: ProjectSummary[]): string[] {
  return items.map((item) => item.id)
}

/** 按新的分组顺序重建整张列表，并落库。 */
async function commitOrder(pinned: string[], rest: string[]) {
  const byId = new Map(projects.value.map((item) => [item.id, item]))
  const next = buildOrderedList(byId, pinned, rest)
  projects.value = next
  try {
    await projectsApi.reorderProjects(next.map((item) => item.id))
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '排序保存失败'))
    await load()
  }
}

function onDragStart(event: DragEvent, project: ProjectSummary) {
  dragId.value = project.id
  dropTarget.value = null
  if (!event.dataTransfer) return
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', project.id)
  const card = (event.currentTarget as HTMLElement).closest('.pg-card') as HTMLElement | null
  // 拖起来的只有一个小把手，拖影换成整张卡片，视觉上才知道在拖哪张。
  if (card && event.dataTransfer.setDragImage) event.dataTransfer.setDragImage(card, 24, 24)
}

function onDragOver(event: DragEvent, project: ProjectSummary) {
  if (!dragId.value || dragId.value === project.id) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const before = dropBefore(rect, { x: event.clientX, y: event.clientY })
  if (!dropTarget.value || dropTarget.value.id !== project.id || dropTarget.value.before !== before) {
    dropTarget.value = { id: project.id, before }
  }
}

async function onDrop(event: DragEvent, project: ProjectSummary) {
  event.preventDefault()
  const sourceId = dragId.value
  const target = dropTarget.value
  resetDrag()
  if (!sourceId || !target || sourceId === target.id) return
  const source = projects.value.find((item) => item.id === sourceId)
  if (!source) return
  const pinned = source.pinned
  const group = pinned ? pinnedProjects.value : otherProjects.value
  const ids = reorderIds(sectionIds(group), sourceId, project.id, target.before)
  await commitOrder(
    pinned ? ids : sectionIds(pinnedProjects.value),
    pinned ? sectionIds(otherProjects.value) : ids,
  )
}

function resetDrag() {
  dragId.value = ''
  dropTarget.value = null
}

function onDragEnd() {
  resetDrag()
}

/** 键盘排序：把手聚焦后用上下方向键移动项目（拖拽之外的可达路径）。 */
async function onHandleKeydown(event: KeyboardEvent, project: ProjectSummary) {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  const group = project.pinned ? pinnedProjects.value : otherProjects.value
  const index = group.findIndex((item) => item.id === project.id)
  const target = event.key === 'ArrowUp' ? group[index - 1] : group[index + 1]
  if (!target) return
  event.preventDefault()
  const ids = reorderIds(sectionIds(group), project.id, target.id, event.key === 'ArrowUp')
  await commitOrder(
    project.pinned ? ids : sectionIds(pinnedProjects.value),
    project.pinned ? sectionIds(otherProjects.value) : ids,
  )
}

async function togglePin(project: ProjectSummary) {
  try {
    await projectsApi.updateProject(project.id, { pinned: !project.pinned })
    ElMessage.success(project.pinned ? '已取消固定' : '已固定到顶部')
    await load()
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    projects.value = await projectsApi.listProjects()
  } catch (err) {
    error.value = friendlyApiMessage(err, '操作失败')
  } finally {
    loading.value = false
  }
}

function goHome() {
  void router.push({ name: 'guide' })
}

async function onCreated(payload: { name: string; emoji: string }) {
  try {
    await projectsApi.createProject(payload.name, payload.emoji)
    ElMessage.success('项目已创建')
    createOpen.value = false
    await load()
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

async function renameProject(project: ProjectSummary) {
  try {
    const { value } = await ElMessageBox.prompt('项目名称', '重命名项目', {
      confirmButtonText: '保存',
      cancelButtonText: '取消',
      inputValue: project.name,
      inputValidator: (input) => (input && input.trim() ? true : '请输入项目名称'),
    })
    await projectsApi.updateProject(project.id, { name: value.trim() })
    ElMessage.success('已重命名')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

async function deleteProject(project: ProjectSummary) {
  try {
    await ElMessageBox.confirm(
      '删除项目「' + project.name + '」会同时删除项目里的 ' + project.canvasCount + ' 张画布，且无法恢复。',
      '确认删除项目？',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
    )
    await projectsApi.deleteProject(project.id)
    ElMessage.success('项目已删除')
    await load()
  } catch (err) {
    if (err === 'cancel' || err === 'close') return
    ElMessage.error(friendlyApiMessage(err, '操作失败'))
  }
}

function openProject(project: ProjectSummary) {
  void router.push({ name: 'project-detail', params: { projectId: project.id } })
}

onMounted(load)
</script>

<template>
  <div class="pg-page">
    <nav class="pg-crumb">
      <button class="pg-icon-btn" type="button" title="返回首页" aria-label="返回首页" @click="goHome">
        <el-icon><ArrowLeft /></el-icon>
      </button>
      <span class="pg-crumb__sep">/</span>
      <span class="pg-crumb__current">项目</span>
    </nav>

    <header class="pg-head">
      <div class="pg-head__text">
        <h1 class="pg-title">项目</h1>
        <p class="pg-sub">用项目把多张画布组织在一起。</p>
      </div>
      <button class="pg-primary-btn" type="button" @click="createOpen = true">
        <el-icon><Plus /></el-icon>
        <span>新建项目</span>
      </button>
    </header>

    <p v-if="error" class="pg-error">{{ error }}</p>

    <div v-if="loading" class="pg-empty"><AppLoading /></div>
    <div v-else-if="!projects.length" class="pg-empty">
      <span class="pg-empty__icon"><el-icon><FolderOpened /></el-icon></span>
      <p>还没有项目。点右上角「新建项目」开始。</p>
    </div>

    <div v-else class="pg-sections">
      <section v-for="section in sections" :key="section.key" class="pg-section">
        <header v-if="section.title" class="pg-section__head">
          <span class="pg-section__title">{{ section.title }}</span>
          <span class="pg-section__count">{{ section.items.length }}</span>
          <span class="pg-section__line" aria-hidden="true"></span>
        </header>
        <div class="pg-grid">
          <article
            v-for="project in section.items"
            :key="project.id"
            class="pg-card"
            :class="{
              'is-dragging': dragId === project.id,
              'is-drop-before': dropTarget?.id === project.id && dropTarget.before,
              'is-drop-after': dropTarget?.id === project.id && !dropTarget.before,
            }"
            tabindex="0"
            role="button"
            @click="openProject(project)"
            @keydown.enter="openProject(project)"
            @dragover="onDragOver($event, project)"
            @drop="onDrop($event, project)"
          >
            <div class="pg-card__main">
              <span class="pg-card__emoji" aria-hidden="true">{{ project.emoji || '📁' }}</span>
              <div class="pg-card__text">
                <h2 class="pg-card__name">
                  {{ project.name }}
                  <span v-if="project.pinned" class="pg-card__pin" title="已固定到顶部">
                    <el-icon><StarFilled /></el-icon>
                  </span>
                </h2>
                <div class="pg-card__meta">
                  <span class="pg-card__count">{{ project.canvasCount }} 张画布</span>
                  <span class="pg-card__bar" role="img" :aria-label="`进度 ${project.progress}%`">
                    <i :style="{ width: Math.max(0, Math.min(100, project.progress)) + '%' }"></i>
                  </span>
                  <span class="pg-card__pct">{{ project.progress }}%</span>
                </div>
              </div>
            </div>
            <div class="pg-card__actions" @click.stop>
              <button
                class="pg-card__handle"
                type="button"
                draggable="true"
                title="拖动排序（也可聚焦后用上下方向键移动）"
                aria-label="拖动排序"
                @click.stop
                @keydown.stop="onHandleKeydown($event, project)"
                @dragstart="onDragStart($event, project)"
                @dragend="onDragEnd"
              >
                <el-icon><Rank /></el-icon>
              </button>
              <el-dropdown
                trigger="click"
                @command="(cmd: string) => {
                  if (cmd === 'pin') togglePin(project)
                  else if (cmd === 'rename') renameProject(project)
                  else deleteProject(project)
                }"
              >
                <button class="pg-more-btn" type="button" title="更多操作" aria-label="更多操作">
                  <el-icon><MoreFilled /></el-icon>
                </button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item command="pin">
                      <el-icon><Star /></el-icon>{{ project.pinned ? '取消固定' : '固定到顶部' }}
                    </el-dropdown-item>
                    <el-dropdown-item command="rename"><el-icon><Edit /></el-icon>重命名</el-dropdown-item>
                    <el-dropdown-item command="delete" divided><el-icon><Delete /></el-icon>删除</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
          </article>
        </div>
      </section>
    </div>

    <ProjectCreateDialog v-model="createOpen" @created="onCreated" />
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

.pg-crumb a {
  color: var(--mm-blue);
  text-decoration: none;
}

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

.pg-title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  color: var(--mm-text);
}
.pg-primary-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: var(--el-color-primary, #165dff);
  color: #fff;
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(22, 93, 255, 0.24);
  transition: filter 120ms ease, transform 120ms ease;
}
.pg-primary-btn:hover { filter: brightness(1.06); transform: translateY(-1px); }

.pg-sub {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--mm-muted);
}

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

.pg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
}

.pg-sections {
  display: flex;
  flex-direction: column;
  gap: 22px;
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
  padding: 1px 7px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.06);
  font-size: 11px;
  color: var(--mm-muted);
  font-variant-numeric: tabular-nums;
}

.pg-section__line {
  flex: 1;
  height: 1px;
  background: rgba(15, 23, 42, 0.08);
}

.pg-card {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  position: relative;
  padding: 16px 16px 15px;
  border: 1px solid rgba(15, 23, 42, 0.07);
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.78);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  cursor: pointer;
  transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
}

.pg-card:hover {
  border-color: rgba(22, 93, 255, 0.28);
  transform: translateY(-2px);
  box-shadow: 0 8px 22px rgba(15, 23, 42, 0.09);
}

/* 正在被拖动的卡片：半透明，让用户看清落点。 */
.pg-card.is-dragging {
  opacity: 0.4;
  border-color: rgba(22, 93, 255, 0.4);
  box-shadow: none;
}

/* 落点指示：目标卡片的上 / 下边缘画一条品牌蓝线。 */
.pg-card.is-drop-before::before,
.pg-card.is-drop-after::after {
  content: '';
  position: absolute;
  left: 6px;
  right: 6px;
  height: 2px;
  border-radius: 2px;
  background: var(--mm-blue, #165dff);
}

.pg-card.is-drop-before::before { top: -9px; }
.pg-card.is-drop-after::after { bottom: -9px; }

.pg-card__main {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
}

.pg-card__emoji {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 13px;
  background: rgba(22, 93, 255, 0.08);
  font-size: 23px;
  line-height: 1;
}

.pg-card__text {
  min-width: 0;
}

.pg-card__name {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  color: var(--mm-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pg-card__pin {
  display: inline-flex;
  align-items: center;
  flex: none;
  color: #f0a020;
  font-size: 13px;
}

.pg-card__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--mm-muted);
}

.pg-card__count {
  white-space: nowrap;
}

.pg-card__bar {
  flex: 1;
  min-width: 40px;
  height: 6px;
  border-radius: 999px;
  background: #ececec;
  overflow: hidden;
}

.pg-card__bar i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--mm-blue);
}

.pg-card__pct {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.pg-card__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 2px;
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

.pg-card:hover .pg-card__handle,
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
</style>
