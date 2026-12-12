<script setup lang="ts">
/**
 * 知识库文件节点面板（图片 / PDF / 其它文件）。
 *
 * 定位：文件在左侧目录树里就是一个「链接节点」，右侧点开直接预览。
 *  - 面板本身给出节点信息 + 文件链接地址（可复制 / 新窗口打开）
 *  - 预览留在右侧面板内：打开节点直接在右侧区域内预览
 *  - 「最大化预览」是显式操作：用户点了才弹全屏预览层
 * 数据存在节点的 kb_node_data 里（kind = attachment）：
 *   { files: [{ path, name, size, mime }] }
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  Close,
  CopyDocument,
  Download,
  Link,
  Picture,
  Refresh,
  ZoomIn,
  ZoomOut,
} from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { getNodeData, listMediaReferenceView } from '../../api/knowledge'
import type { KnowledgeNode } from '../../api/knowledge'
import IconGlyph from '../common/IconGlyph.vue'
import OfficeFilePreview from '../common/OfficeFilePreview.vue'
import MarkdownPreview from '../common/MarkdownPreview.vue'
import BrandMatrix from '../ui/BrandMatrix.vue'
import {
  attachmentKindFor,
  attachmentPreviewTooLarge,
  attachmentText,
  downloadAttachment,
  fetchOfficePreview,
  isMarkdownAttachment,
  loadAttachment,
} from '../../utils/rteAttachment'
import { recordAttachmentDownload } from '../../api/knowledge'
import { ensureMediaThumb, mediaThumbState, retryMediaThumb } from '../../utils/mediaThumb'
import { mediaFetchUrl } from '../../utils/mediaPath'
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
const refDocs = ref<{ nodeId: string; docId?: string; title: string }[]>([])
const refsLoading = ref(false)
const loading = ref(false)
const error = ref('')
const activeIndex = ref(0)
const zoom = ref(1)
const fitMode = ref(true)
/** 全屏预览层：仅在用户点「最大化预览」时打开。 */
const previewOpen = ref(false)
/** PDF / 文本等需要一次性取字节的场景：blob 地址。 */
const blobUrl = ref('')
const blobLoading = ref(false)
const blobError = ref('')
const textContent = ref('')
/** Office 文档（docx/doc/xlsx/pptx）的原始字节：交给 OfficeFilePreview 解析。 */
const officeBlob = ref<Blob | null>(null)
/**
 * Office 预览模式：
 *  - exact     服务端 LibreOffice 转 PDF，版式与原文件 1:1 一致
 *  - simplified 服务端没装转换器时，回落到浏览器端解析（简化版式）
 */
const officeMode = ref<'exact' | 'simplified' | ''>('')
/** 原样预览不可用的原因：决定提示文案与是否提供重试。 */
const officeReason = ref<'' | 'unsupported' | 'converter-missing' | 'convert-failed' | 'error'>('')
const officeHint = ref('')
/** Markdown 文件：在预览层里渲染，不当纯文本显示。 */
const isMarkdown = computed(() => {
  const file = activeFile.value
  if (!file) return false
  return isMarkdownAttachment(file.name, file.mime || '')
})

const activeFile = computed(() => files.value[activeIndex.value] ?? null)
const kind = computed(() => {
  const file = activeFile.value
  if (!file) return 'file'
  return attachmentKindFor(file.name, file.path, file.mime || '')
})
/** 需要用 OfficeFilePreview 渲染的格式。 */
const officeKind = computed<'docx' | 'doc' | 'sheet' | 'slides' | ''>(() => {
  const value = kind.value
  return value === 'docx' || value === 'doc' || value === 'sheet' || value === 'slides' ? value : ''
})
/** 需要撑满右侧面板高度的内嵌预览类型（文档 / PDF / 文本）。 */
const thumbFill = computed(() => !!officeKind.value || kind.value === 'pdf' || kind.value === 'text')
const imageState = computed<MediaThumbState>(() =>
  activeFile.value
    ? mediaThumbState(activeFile.value.path)
    : { status: 'direct', url: '', error: '' },
)
/** 文件链接地址：素材库内部路径，转成浏览器可打开的地址。 */
const linkUrl = computed(() => {
  const file = activeFile.value
  if (!file) return ''
  const url = mediaFetchUrl(file.path)
  if (!url) return file.path
  return url.startsWith('http') ? url : `${window.location.origin}${url}`
})

/** 预览水印：与分享页策略对齐（访客标识 · 日期）。 */
const previewWatermark = computed(() => {
  const who = (typeof localStorage !== 'undefined' && localStorage.getItem('mm-display-name')) || '预览'
  const d = new Date()
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${who} · ${stamp}`
})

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

/** PDF / 文本 / Office 文档：取字节后本地渲染，图片走 mediaThumb 的鉴权取图。 */
async function loadBlob() {
  releaseBlob()
  const file = activeFile.value
  if (!file) return
  blobLoading.value = true
  blobError.value = ''
  try {
    if (officeKind.value) {
      // 先走服务端 1:1 预览：Office 转 PDF，版式与原文件一致。
      const exact = await fetchOfficePreview(file.path)
      if (exact.blob && exact.blob.size > 0) {
        blobUrl.value = URL.createObjectURL(exact.blob)
        officeMode.value = 'exact'
        officeReason.value = ''
        officeHint.value = ''
        return
      }
      officeReason.value = exact.reason === 'ok' ? 'convert-failed' : exact.reason
      officeHint.value = exact.message
      // 服务器没开 Office 转换 → 回落到浏览器端解析（简化预览）。
      if (file.size !== undefined && attachmentPreviewTooLarge(file.size)) {
        throw new Error('文件超过 8MB，在线预览会拖慢页面，请下载后查看')
      }
      const loaded = await loadAttachment(file.path, file.name)
      officeBlob.value = loaded.blob
      officeMode.value = 'simplified'
      return
    }
    const needsBlob = kind.value === 'pdf' || kind.value === 'text'
    if (!needsBlob) return
    if (file.size !== undefined && attachmentPreviewTooLarge(file.size)) {
      throw new Error('文件超过 8MB，在线预览会拖慢页面，请下载后查看')
    }
    const loaded = await loadAttachment(file.path, file.name)
    blobUrl.value = URL.createObjectURL(loaded.blob)
    if (kind.value === 'text') textContent.value = isMarkdown.value
      ? await attachmentText(loaded.blob)
      : await loaded.blob.text()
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
  officeBlob.value = null
  officeMode.value = ''
  officeReason.value = ''
  officeHint.value = ''
}

/** 重试服务端 1:1 原样预览：服务器补装转换器后，文档损坏之外的情况都能恢复。 */
async function retryExactPreview() {
  const file = activeFile.value
  if (!file) return
  blobLoading.value = true
  blobError.value = ''
  try {
    const exact = await fetchOfficePreview(file.path)
    if (exact.blob && exact.blob.size > 0) {
      releaseBlob()
      blobUrl.value = URL.createObjectURL(exact.blob)
      officeMode.value = 'exact'
      officeReason.value = ''
      officeHint.value = ''
      return
    }
    officeReason.value = exact.reason === 'ok' ? 'convert-failed' : exact.reason
    officeHint.value = exact.message
  } catch (err) {
    blobError.value = (err as Error).message || '原样预览加载失败'
  } finally {
    blobLoading.value = false
  }
}

async function download() {
  const file = activeFile.value
  if (!file) return
  try {
    const loaded = await loadAttachment(file.path, file.name)
    downloadAttachment(loaded.blob, loaded.name)
    if (props.projectId) {
      void recordAttachmentDownload(props.projectId, {
        nodeId: props.node?.id,
        detail: JSON.stringify({ kind: 'panel', name: loaded.name }),
      }).catch(() => {})
    }
  } catch (err) {
    error.value = (err as Error).message || '下载失败'
  }
}

async function copyLink() {
  if (!linkUrl.value) return
  try {
    await navigator.clipboard.writeText(linkUrl.value)
    ElMessage.success('文件链接已复制')
  } catch {
    ElMessage.warning('复制失败，请手动选中链接复制')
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


function assetIdFromPath(path: string | undefined): string {
  if (!path) return ''
  const m = String(path).match(/\/media\/([0-9a-fA-F-]{36})/)
  return m?.[1] || ''
}

async function loadRefDocs() {
  refsLoading.value = true
  refDocs.value = []
  try {
    const assetId = assetIdFromPath(files.value[activeIndex.value]?.path)
    if (!assetId || !props.projectId) return
    const rows = await listMediaReferenceView(props.projectId)
    const hit = rows.find((r) => r.assetId === assetId)
    refDocs.value = hit?.docs || []
  } catch {
    refDocs.value = []
  } finally {
    refsLoading.value = false
  }
}

watch(() => props.node.id, load, { immediate: true })
watch([() => props.node.id, activeIndex, () => files.value.length, () => files.value[0]?.path], () => { void loadRefDocs() })


watch(
  () => props.node.id,
  () => {
    // 换节点时收回全屏层：回到右侧区域内的内嵌预览。
    previewOpen.value = false
  },
)

onBeforeUnmount(releaseBlob)
</script>

<template>
  <!-- 入口说明：附件面板 / 个人媒体库 / 目录树附件节点，文件实体都在个人附件库；删树节点不删库内原件。 -->
  <section class="kn-att">
    <p class="attach-entry-hint">与个人媒体库、目录树「附件节点」共用同一附件库；替换文件请用树菜单「替换附件文件」以保持节点 ID。</p>
    <header class="kn-att__head">
      <span class="kn-att__head-icon"><IconGlyph :char="node.icon || '📎'" :size="20" /></span>
      <div class="kn-att__head-main">
        <div class="kn-att__title">{{ node.title }}</div>
        <div class="kn-att__meta">
          <span v-if="activeFile">{{ activeFile.name }}</span>
          <span v-if="activeFile && activeFile.size !== undefined">{{ formatSize(activeFile.size) }}</span>
          <span v-if="activeFile && activeFile.mime">{{ activeFile.mime }}</span>
        </div>
      </div>
      <div class="kn-att__head-actions">
        <el-button size="small" type="primary" :icon="Picture" @click="previewOpen = true">最大化预览</el-button>
        <el-button size="small" :icon="Download" @click="download">下载</el-button>
      </div>
    </header>

    <div class="kn-att__link">
      <el-icon class="kn-att__link-icon"><Link /></el-icon>
      <span class="kn-att__link-label">文件链接</span>
      <a class="kn-att__link-url" :href="linkUrl" target="_blank" rel="noopener">{{ linkUrl }}</a>
      <el-button size="small" text :icon="CopyDocument" @click="copyLink">复制</el-button>
    </div>

    <div class="kn-att__refs">
      <div class="kn-att__refs-title">引用文档</div>
      <p v-if="refsLoading" class="kn-att__hint">正在加载引用…</p>
      <p v-else-if="!refDocs.length" class="kn-att__hint">暂无文档引用此附件</p>
      <ul v-else class="kn-att__refs-list">
        <li v-for="d in refDocs" :key="d.nodeId || d.docId || d.title">{{ d.title || d.docId || d.nodeId }}</li>
      </ul>
    </div>

    <div class="kn-att__body">
      <BrandMatrix v-if="loading" class="kn-att__loading" size="md" label="加载中" />
      <p v-else-if="error" class="kn-att__hint kn-att__hint--error">{{ error }}</p>
      <p v-else-if="!files.length" class="kn-att__hint">这个文件节点里没有文件。</p>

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

        <div class="kn-att__thumb" :class="{ 'kn-att__thumb--fill': thumbFill }">
          <template v-if="kind === 'image'">
            <BrandMatrix v-if="imageState.status === 'loading'" class="kn-att__loading" size="md" label="图片加载中" />
            <p v-else-if="imageState.status === 'error'" class="kn-att__hint kn-att__hint--error">
              {{ imageState.error }}
            </p>
            <img
              v-else-if="imageState.url"
              class="kn-att__thumb-image"
              :src="imageState.url"
              :alt="activeFile ? activeFile.name : '图片'"
            />
          </template>
          <div v-else-if="officeKind" class="kn-att__thumb-office">
            <BrandMatrix v-if="blobLoading" class="kn-att__loading" size="md" label="文档加载中" />
            <p v-else-if="blobError" class="kn-att__hint kn-att__hint--error">{{ blobError }}</p>
            <iframe
              v-else-if="officeMode === 'exact' && blobUrl"
              class="kn-att__frame kn-att__frame--thumb"
              :src="blobUrl"
              :title="activeFile ? activeFile.name : '文档预览'"
            ></iframe>
            <div v-else class="kn-att__office-fallback">
              <p v-if="officeHint" class="kn-att__hint">{{ officeHint }}</p>
              <OfficeFilePreview :kind="officeKind" :blob="officeBlob" />
            </div>
          </div>
          <div v-else-if="kind === 'pdf'" class="kn-att__thumb-pdf">
            <BrandMatrix v-if="blobLoading" class="kn-att__loading" size="md" label="PDF 加载中" />
            <p v-else-if="blobError" class="kn-att__hint kn-att__hint--error">{{ blobError }}</p>
            <iframe
              v-else-if="blobUrl"
              class="kn-att__frame kn-att__frame--thumb"
              :src="blobUrl"
              :title="activeFile ? activeFile.name : 'PDF'"
            ></iframe>
          </div>
          <div
            v-else-if="kind === 'text'"
            class="kn-att__thumb-text"
            :class="{ 'kn-att__thumb-md': isMarkdown }"
          >
            <BrandMatrix
              v-if="blobLoading"
              class="kn-att__loading"
              size="md"
              :label="isMarkdown ? 'Markdown 加载中' : '文本加载中'"
            />
            <p v-else-if="blobError" class="kn-att__hint kn-att__hint--error">{{ blobError }}</p>
            <MarkdownPreview
              v-else-if="isMarkdown"
              class="kn-att__thumb-md-body"
              :source="textContent"
              :show-toggle="false"
            />
            <pre v-else class="kn-att__text kn-att__text--thumb">{{ textContent }}</pre>
          </div>
          <div v-else class="kn-att__fallback">
            <el-icon class="kn-att__fallback-icon"><Picture /></el-icon>
            <p class="kn-att__fallback-name">{{ activeFile ? activeFile.name : '' }}</p>
            <p class="kn-att__hint">该格式暂不支持在线预览，可下载后查看。</p>
            <el-button type="primary" :icon="Download" @click="download">下载文件</el-button>
          </div>
        </div>
      </template>
    </div>

    <!-- 最大化预览层：仅在用户点「最大化预览」后打开 -->
    <div v-if="previewOpen" class="kn-att__overlay" role="dialog" aria-modal="true">
      <div class="kn-att__watermark" aria-hidden="true">{{ previewWatermark }}</div>
      <header class="kn-att__overlay-head">
        <span class="kn-att__overlay-icon"><IconGlyph :char="node.icon || '📎'" :size="18" /></span>
        <span class="kn-att__overlay-title">{{ activeFile ? activeFile.name : node.title }}</span>
        <span class="kn-att__overlay-meta">
          <span v-if="activeFile && activeFile.size !== undefined">{{ formatSize(activeFile.size) }}</span>
          <span v-if="activeFile && activeFile.mime">{{ activeFile.mime }}</span>
          <span v-if="officeKind && officeMode" class="kn-att__badge" :class="officeMode === 'exact' ? 'is-exact' : 'is-simple'">
            {{ officeMode === 'exact' ? '1:1 原样预览' : '简化预览' }}
          </span>
          <el-button
            v-if="officeKind && officeMode === 'simplified' && officeReason !== 'unsupported'"
            size="small"
            text
            :loading="blobLoading"
            @click="retryExactPreview"
          >
            原样预览
          </el-button>
        </span>
        <div class="kn-att__overlay-actions">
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
          <el-button size="small" circle :icon="Close" title="关闭预览" @click="previewOpen = false" />
        </div>
      </header>

      <div class="kn-att__overlay-body">
        <template v-if="kind === 'image'">
          <BrandMatrix v-if="imageState.status === 'loading'" class="kn-att__loading" size="md" label="图片加载中" />
          <p v-else-if="imageState.status === 'error'" class="kn-att__hint kn-att__hint--error">
            {{ imageState.error }}
          </p>
          <img
            v-else-if="imageState.url"
            class="kn-att__image"
            :src="imageState.url"
            :style="fitMode ? undefined : { transform: 'scale(' + zoom + ')' }"
            :alt="activeFile ? activeFile.name : '图片'"
          />
        </template>

        <template v-else-if="kind === 'pdf'">
          <BrandMatrix v-if="blobLoading" class="kn-att__loading" size="md" label="PDF 加载中" />
          <p v-else-if="blobError" class="kn-att__hint kn-att__hint--error">{{ blobError }}</p>
          <iframe
            v-else-if="blobUrl"
            class="kn-att__frame"
            :src="blobUrl"
            :title="activeFile ? activeFile.name : 'PDF'"
          ></iframe>
        </template>

        <template v-else-if="kind === 'text'">
          <BrandMatrix v-if="blobLoading" class="kn-att__loading" size="md" label="文本加载中" />
          <p v-else-if="blobError" class="kn-att__hint kn-att__hint--error">{{ blobError }}</p>
          <MarkdownPreview
            v-else-if="isMarkdown"
            class="kn-att__markdown"
            :source="textContent"
          />
          <pre v-else class="kn-att__text">{{ textContent }}</pre>
        </template>

        <div v-else-if="officeKind" class="kn-att__office">
          <BrandMatrix v-if="blobLoading" class="kn-att__loading" size="md" label="文档加载中" />
          <p v-else-if="blobError" class="kn-att__hint kn-att__hint--error">{{ blobError }}</p>
          <iframe
            v-else-if="officeMode === 'exact' && blobUrl"
            class="kn-att__frame"
            :src="blobUrl"
            :title="activeFile ? activeFile.name : '文档预览'"
          ></iframe>
          <div v-else class="kn-att__office-fallback">
            <p v-if="officeHint" class="kn-att__hint">{{ officeHint }}</p>
            <OfficeFilePreview :kind="officeKind" :blob="officeBlob" />
          </div>
        </div>

        <div v-else class="kn-att__fallback">
          <el-icon class="kn-att__fallback-icon"><Picture /></el-icon>
          <p class="kn-att__fallback-name">{{ activeFile ? activeFile.name : '' }}</p>
          <p class="kn-att__hint">该格式暂不支持在线预览，可下载后查看。</p>
          <el-button type="primary" :icon="Download" @click="download">下载文件</el-button>
        </div>
      </div>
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

.kn-att__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--tg-border, #e5e7eb);
}

.kn-att__head-icon {
  font-size: 22px;
}

.kn-att__head-main {
  flex: 1;
  min-width: 0;
}

.kn-att__title {
  font-size: 16px;
  font-weight: 600;
  color: var(--tg-text-1, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kn-att__refs {
  margin: 8px 12px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
}
.kn-att__refs-title { font-size: 12px; font-weight: 600; margin-bottom: 4px; }
.kn-att__refs-list { margin: 0; padding-left: 18px; font-size: 12px; }
.kn-att__meta {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
}

.kn-att__head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.kn-att__link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--tg-border, #e5e7eb);
  background: var(--tg-canvas, #f7f8fa);
}

.kn-att__link-icon {
  color: var(--tg-blue, #3390ec);
}

.kn-att__link-label {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
}

.kn-att__link-url {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--tg-blue, #3390ec);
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

.kn-att__thumb {
  flex: 1;
  min-height: 160px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

/* Office 内嵌预览：撑满右侧面板高度，不留上下空白。 */
.kn-att__thumb--fill {
  align-items: stretch;
  padding: 0;
}

.kn-att__thumb-image {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.kn-att__thumb-office {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  max-height: 100%;
  overflow: auto;
}

.kn-att__office-fallback {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  min-height: 0;
}

.kn-att__office {
  display: flex;
  flex-direction: column;
  width: 100%;
  align-self: stretch;
  max-height: 100%;
  min-height: 0;
  overflow: auto;
}

.kn-att__thumb-md {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 12px;
  background: #fff;
  border-radius: 12px;
  text-align: left;
  overflow: hidden;
}

.kn-att__thumb-text {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.kn-att__thumb-text.kn-att__thumb-md {
  padding: 12px;
  background: #fff;
  border-radius: 12px;
  text-align: left;
}

.kn-att__thumb-md-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.kn-att__thumb-pdf {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.kn-att__text--thumb {
  flex: 1;
  min-height: 0;
  max-height: 100%;
  padding: 16px;
  border-radius: 0;
}

.kn-att__hint {
  font-size: 13px;
  color: var(--tg-text-3, #64748b);
  text-align: center;
}

.kn-att__hint--error {
  color: var(--el-color-danger);
}

/* 加载态：与登录页共用九宫格动画（BrandMatrix），撑满可用区域。 */
.kn-att__loading {
  flex: 1;
  min-height: 0;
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

/* 最大化预览层 */
.kn-att__overlay {
  position: fixed;
  inset: 0;
  z-index: 2400;
  display: flex;
  flex-direction: column;
  background: var(--tg-surface, #fff);
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.18);
}

.kn-att__overlay-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--tg-border, #e5e7eb);
}

.kn-att__overlay-icon {
  font-size: 20px;
}

.kn-att__overlay-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--tg-text-1, #0f172a);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kn-att__overlay-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
}

.kn-att__badge {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}

.kn-att__badge.is-exact {
  color: var(--tg-blue, #3390ec);
  background: rgba(51, 144, 236, 0.12);
}

.kn-att__badge.is-simple {
  color: var(--tg-text-3, #64748b);
  background: rgba(15, 23, 42, 0.06);
}

.kn-att__overlay-actions {
  margin-left: auto;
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

.kn-att__overlay-body {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: var(--tg-canvas, #f7f8fa);
  overflow: auto;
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
  min-height: 70vh;
  border: 0;
  border-radius: 12px;
  background: #fff;
}

.kn-att__frame--thumb {
  flex: 1;
  height: 100%;
  min-height: 180px;
  border-radius: 0;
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

.kn-att__markdown {
  width: 100%;
  height: 100%;
  max-height: 100%;
  padding: 16px 20px;
  background: #fff;
  border-radius: 12px;
  text-align: left;
}

.kn-att__watermark {
  pointer-events: none;
  position: absolute;
  inset: 0;
  z-index: 5;
  display: grid;
  place-items: center;
  font-size: 18px;
  font-weight: 600;
  color: rgba(0, 0, 0, 0.12);
  transform: rotate(-24deg);
  user-select: none;
  letter-spacing: 0.08em;
}
.kn-att__overlay { position: relative; }
</style>
