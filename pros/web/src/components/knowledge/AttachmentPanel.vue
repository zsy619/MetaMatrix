<script setup lang="ts">
/**
 * 知识库附件 / 图片节点面板。
 *
 * 数据存在节点的 kb_node_data 里（kind = attachment）：
 *   { files: [{ path, name, size, mime }] }
 * 图片走鉴权取字节 → blob 地址渲染；PDF / 文本按类型预览；其它格式提供下载。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Download, Loading, Picture, Refresh, ZoomIn, ZoomOut } from '@element-plus/icons-vue'
import { getNodeData } from '../../api/knowledge'
import type { KnowledgeNode } from '../../api/knowledge'
import { attachmentKindFor, downloadAttachment, loadAttachment } from '../../utils/rteAttachment'
import { ensureMediaThumb, mediaThumbState, retryMediaThumb } from '../../utils/mediaThumb'
import type { MediaThumbState } from '../../utils/mediaThumb'

type AttachmentFile = {
  path: string
  name: string
  size?: number
  mime?: string
}

const props = defineProps<{
  projectId: string
  node: KnowledgeNode
}>()

const files = ref<AttachmentFile[]>([])
const loading = ref(false)
const error = ref('')
const activeIndex = ref(0)
const zoom = ref(1)
const fitMode = ref(true)
/** PDF / 文本等需要一次性取字节的场景：blob 地址。 */
const blobUrl = ref('')
const blobLoading = ref(false)
const blobError = ref('')
const textContent = ref('')

const activeFile = computed(() => files.value[activeIndex.value] ?? null)
const kind = computed(() => {
  const file = activeFile.value
  if (!file) return 'file'
  return attachmentKindFor(file.name, file.path, file.mime || '')
})
const imageState = computed<MediaThumbState>(() =>
  activeFile.value
    ? mediaThumbState(activeFile.value.path)
    : { status: 'direct', url: '', error: '' },
)

function formatSize(size?: number) {
  if (size === undefined || size === null) return ''
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function readFiles(raw: unknown): AttachmentFile[] {
  if (!raw || typeof raw !== 'object') return []
  const list = (raw as { files?: unknown }).files
  if (!Array.isArray(list)) return []
  return list
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      path: String(item.path || ''),
      name: String(item.name || ''),
      size: typeof item.size === 'number' ? item.size : undefined,
      mime: typeof item.mime === 'string' ? item.mime : undefined,
    }))
    .filter((item) => item.path.startsWith('/media/'))
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const row = await getNodeData(props.projectId, props.node.id)
    files.value = readFiles(row.data)
    activeIndex.value = 0
  } catch (err) {
    error.value = (err as Error).message || '读取附件失败'
  } finally {
    loading.value = false
  }
}

/** PDF / 文本：取字节后本地渲染，图片走 mediaThumb 的鉴权取图。 */
async function loadBlob() {
  releaseBlob()
  const file = activeFile.value
  if (!file) return
  if (kind.value !== 'pdf' && kind.value !== 'text') return
  blobLoading.value = true
  blobError.value = ''
  try {
    const loaded = await loadAttachment(file.path, file.name)
    blobUrl.value = URL.createObjectURL(loaded.blob)
    if (kind.value === 'text') textContent.value = await loaded.blob.text()
  } catch (err) {
    blobError.value = (err as Error).message || '预览读取失败'
  } finally {
    blobLoading.value = false
  }
}

function releaseBlob() {
  if (blobUrl.value) {
    URL.revokeObjectURL(blobUrl.value)
    blobUrl.value = ''
  }
  textContent.value = ''
}

async function download() {
  const file = activeFile.value
  if (!file) return
  try {
    const loaded = await loadAttachment(file.path, file.name)
    downloadAttachment(loaded.blob, loaded.name)
  } catch (err) {
    error.value = (err as Error).message || '下载失败'
  }
}

function zoomIn() {
  zoom.value = Math.min(4, Math.round((zoom.value + 0.25) * 100) / 100)
  fitMode.value = false
}

function zoomOut() {
  zoom.value = Math.max(0.25, Math.round((zoom.value - 0.25) * 100) / 100)
  fitMode.value = false
}

function resetZoom() {
  zoom.value = 1
  fitMode.value = true
}

watch(
  () => [props.node.id, activeIndex.value, files.value.length] as const,
  () => {
    zoom.value = 1
    fitMode.value = true
    releaseBlob()
    const file = activeFile.value
    if (!file) return
    if (kind.value === 'image') ensureMediaThumb(file.path)
    else void loadBlob()
  },
  { immediate: true },
)

watch(() => props.node.id, load, { immediate: true })

onBeforeUnmount(releaseBlob)
</script>

<template>
  <section class="kn-att">
    <header class="kn-att__bar">
      <el-icon class="kn-att__bar-icon"><Picture /></el-icon>
      <div class="kn-att__bar-main">
        <div class="kn-att__title">{{ node.title }}</div>
        <div class="kn-att__meta">
          <span v-if="activeFile">{{ activeFile.name }}</span>
          <span v-if="activeFile && activeFile.size !== undefined">{{ formatSize(activeFile.size) }}</span>
          <span v-if="activeFile && activeFile.mime">{{ activeFile.mime }}</span>
        </div>
      </div>
      <div class="kn-att__actions">
        <template v-if="kind === 'image'">
          <el-button size="small" circle :icon="ZoomOut" :disabled="zoom <= 0.25" title="缩小" @click="zoomOut" />
          <span class="kn-att__zoom">{{ Math.round(zoom * 100) }}%</span>
          <el-button size="small" circle :icon="ZoomIn" :disabled="zoom >= 4" title="放大" @click="zoomIn" />
          <el-button size="small" text @click="resetZoom">适应窗口</el-button>
        </template>
        <el-button
          size="small"
          circle
          :icon="Refresh"
          title="重新加载"
          @click="retryMediaThumb(activeFile ? activeFile.path : '')"
        />
        <el-button size="small" :icon="Download" @click="download">下载</el-button>
      </div>
    </header>

    <div class="kn-att__body">
      <p v-if="loading" class="kn-att__hint">加载中…</p>
      <p v-else-if="error" class="kn-att__hint kn-att__hint--error">{{ error }}</p>
      <p v-else-if="!files.length" class="kn-att__hint">这个附件节点里没有文件。</p>

      <template v-else>
        <div v-if="files.length > 1" class="kn-att__list">
          <button
            v-for="(file, index) in files"
            :key="file.path + index"
            type="button"
            class="kn-att__list-item"
            :class="{ 'is-active': index === activeIndex }"
            @click="activeIndex = index"
          >
            <span class="kn-att__list-name">{{ file.name }}</span>
            <span class="kn-att__list-size">{{ formatSize(file.size) }}</span>
          </button>
        </div>

        <div class="kn-att__stage">
          <template v-if="kind === 'image'">
            <p v-if="imageState.status === 'loading'" class="kn-att__hint">图片加载中…</p>
            <p v-else-if="imageState.status === 'error'" class="kn-att__hint kn-att__hint--error">
              {{ imageState.error }}
            </p>
            <img
              v-else-if="imageState.url"
              class="kn-att__image"
              :class="{ 'kn-att__image--fit': fitMode }"
              :src="imageState.url"
              :style="fitMode ? undefined : { transform: 'scale(' + zoom + ')' }"
              :alt="activeFile ? activeFile.name : '图片'"
            />
          </template>

          <template v-else-if="kind === 'pdf'">
            <p v-if="blobLoading" class="kn-att__hint">
              <el-icon class="is-loading"><Loading /></el-icon> PDF 加载中…
            </p>
            <p v-else-if="blobError" class="kn-att__hint kn-att__hint--error">{{ blobError }}</p>
            <iframe
              v-else-if="blobUrl"
              class="kn-att__frame"
              :src="blobUrl"
              :title="activeFile ? activeFile.name : 'PDF'"
            ></iframe>
          </template>

          <template v-else-if="kind === 'text'">
            <p v-if="blobLoading" class="kn-att__hint">文本加载中…</p>
            <p v-else-if="blobError" class="kn-att__hint kn-att__hint--error">{{ blobError }}</p>
            <pre v-else class="kn-att__text">{{ textContent }}</pre>
          </template>

          <div v-else class="kn-att__fallback">
            <el-icon class="kn-att__fallback-icon"><Picture /></el-icon>
            <p class="kn-att__fallback-name">{{ activeFile ? activeFile.name : '' }}</p>
            <p class="kn-att__hint">该格式暂不支持在线预览，可下载后查看。</p>
            <el-button type="primary" :icon="Download" @click="download">下载文件</el-button>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.kn-att {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--tg-surface, #fff);
}

.kn-att__bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--tg-border, #e5e7eb);
}

.kn-att__bar-icon {
  font-size: 18px;
  color: var(--tg-blue, #3390ec);
}

.kn-att__bar-main {
  flex: 1;
  min-width: 0;
}

.kn-att__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--tg-text-1, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kn-att__meta {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
}

.kn-att__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.kn-att__zoom {
  min-width: 44px;
  text-align: center;
  font-size: 12px;
  color: var(--tg-text-2, #475569);
}

.kn-att__body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: auto;
}

.kn-att__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px;
  border-bottom: 1px solid var(--tg-border, #e5e7eb);
}

.kn-att__list-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  cursor: pointer;
  font-size: 13px;
  color: var(--tg-text-1, #0f172a);
  text-align: left;
}

.kn-att__list-item.is-active {
  background: var(--tg-blue-soft, #eaf2fe);
  color: var(--tg-blue, #3390ec);
}

.kn-att__list-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kn-att__list-size {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
}

.kn-att__stage {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: var(--tg-canvas, #f7f8fa);
}

.kn-att__image {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  transform-origin: center center;
  transition: transform 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.kn-att__frame {
  width: 100%;
  height: 100%;
  min-height: 60vh;
  border: 0;
  border-radius: 12px;
  background: #fff;
}

.kn-att__text {
  width: 100%;
  max-height: 100%;
  margin: 0;
  padding: 16px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  line-height: 1.6;
  color: var(--tg-text-1, #0f172a);
  background: #fff;
  border-radius: 12px;
}

.kn-att__hint {
  font-size: 13px;
  color: var(--tg-text-3, #64748b);
  text-align: center;
}

.kn-att__hint--error {
  color: var(--el-color-danger);
}

.kn-att__fallback {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.kn-att__fallback-icon {
  font-size: 34px;
  color: var(--tg-text-3, #94a3b8);
}

.kn-att__fallback-name {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--tg-text-1, #0f172a);
}
</style>
