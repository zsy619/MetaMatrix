<script setup lang="ts">
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue'
import { RTE_BINDINGS } from './bindings'
import {
  attachmentDisplayName,
  attachmentTable,
  attachmentText,
  downloadAttachment,
  attachmentKindFor,
  attachmentPreviewTooLarge,
  fetchOfficePreviewPdf,
  isMarkdownAttachment,
  loadAttachment,
  type LoadedAttachment,
} from '../../utils/rteAttachment'
import { previewDoc, previewDocx, previewSheets, type SheetPreview } from '../../utils/rteOfficePreview'
import { applyMediaPlaceholder, placeholderKind } from '../../utils/mediaPlaceholder'
import OfficeFilePreview from '../common/OfficeFilePreview.vue'
import MarkdownPreview from '../common/MarkdownPreview.vue'

const rte = inject(RTE_BINDINGS)
if (!rte) throw new Error('RteAttachmentPreview 必须放在 RichTextEditor 里')

const loading = ref(false)
const error = ref('')
const text = ref('')
const html = ref('')
const sheets = ref<SheetPreview[]>([])
const sheetIndex = ref(0)
const objectUrl = ref('')
const loaded = ref<LoadedAttachment | null>(null)
/** Office 原件的 1:1 预览（服务端转 PDF）：命中时用 PDF 渲染，而不是浏览器端解析。 */
const officeExact = ref(false)

const target = computed(() => rte.attachmentPreview as { href: string; name: string } | null)
const open = computed(() => !!target.value)
const kind = computed(() => loaded.value?.kind || 'file')
const fileName = computed(() => attachmentDisplayName(loaded.value?.name || target.value?.name || ''))
const textRows = computed(() => (kind.value === 'text' ? attachmentTable(text.value, fileName.value) : []))
/** Markdown 附件：渲染成排版后的 HTML，而不是纯文本源码。 */
const isMarkdown = computed(() =>
  kind.value === 'text' && isMarkdownAttachment(fileName.value, loaded.value?.mime || ''),
)

let objectOwned = ''

function objectType(kind: LoadedAttachment['kind'], mime: string): string {
  if (kind === 'pdf') return 'application/pdf'
  if (kind === 'image') return mime.startsWith('image/') ? mime : 'image/png'
  if (kind === 'audio') return mime.startsWith('audio/') ? mime : 'audio/mpeg'
  if (kind === 'video') return mime.startsWith('video/') ? mime : 'video/mp4'
  return mime || 'application/octet-stream'
}

async function openObject(blob: Blob, type: string) {
  if (attachmentPreviewTooLarge(blob.size)) {
    throw new Error('文件较大，整份读入会占满内存。请下载后在本地打开。')
  }
  const typed = blob.type === type ? blob : new Blob([await blob.arrayBuffer()], { type })
  objectOwned = URL.createObjectURL(typed)
  objectUrl.value = objectOwned
}

function releaseObject() {
  if (!objectOwned) return
  URL.revokeObjectURL(objectOwned)
  objectOwned = ''
  objectUrl.value = ''
}

function close() {
  rte?.closeAttachmentPreview()
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
  }
}

/**
 * 预览图读不出来时换一张按类型配色的占位图，
 * 不要让浏览器画裂图图标 + alt 文本（看起来像坏掉了）。
 */
function onImageError(event: Event) {
  const el = event.target as HTMLImageElement | null
  if (!el) return
  applyMediaPlaceholder(el, {
    name: fileName.value,
    kind: placeholderKind(fileName.value, loaded.value?.mime || ''),
    status: 'error',
  })
}

async function onDownload() {
  // 1:1 预览时预览的是 PDF，但下载的仍是原文件。
  if (officeExact.value && target.value?.href) {
    try {
      const original = await loadAttachment(target.value.href, target.value.name)
      downloadAttachment(original.blob, original.name)
    } catch (err) {
      error.value = err instanceof Error ? err.message : '下载失败'
    }
    return
  }
  if (!loaded.value) return
  downloadAttachment(loaded.value.blob, loaded.value.name)
}

watch(open, (isOpen) => {
  if (isOpen) window.addEventListener('keydown', onKeydown)
  else window.removeEventListener('keydown', onKeydown)
})

watch(target, async (next) => {
  releaseObject()
  loaded.value = null
  text.value = ''
  html.value = ''
  sheets.value = []
  sheetIndex.value = 0
  officeExact.value = false
  error.value = ''
  if (!next?.href) return
  loading.value = true
  try {
    // Office 文档先要服务端转换的 PDF：版式与原文件 1:1 一致。
    const previewKind = attachmentKindFor(next.name || '', next.href, '')
    if (previewKind === 'docx' || previewKind === 'doc' || previewKind === 'sheet' || previewKind === 'slides') {
      const pdf = await fetchOfficePreviewPdf(next.href)
      if (pdf && pdf.size > 0 && rte.attachmentPreview?.href === next.href) {
        officeExact.value = true
        await openObject(pdf, 'application/pdf')
        return
      }
    }
    const file = await loadAttachment(next.href, next.name)
    if (rte.attachmentPreview?.href !== next.href) return
    loaded.value = file
    if (attachmentPreviewTooLarge(file.blob.size) && file.kind !== 'text') {
      throw new Error('文件较大，整份读入会占满内存。请下载后在本地打开。')
    }
    if (file.kind === 'text') text.value = await attachmentText(file.blob)
    else if (file.kind === 'docx') html.value = await previewDocx(file.blob)
    else if (file.kind === 'doc') html.value = await previewDoc(file.blob)
    else if (file.kind === 'sheet') {
      sheets.value = await previewSheets(file.blob)
      html.value = sheets.value[0]?.html || ''
    }     else if (file.kind === 'image' || file.kind === 'pdf' || file.kind === 'audio' || file.kind === 'video') {
      await openObject(file.blob, objectType(file.kind, file.mime))
      if (rte.attachmentPreview?.href !== next.href) releaseObject()
    }
  } catch (err) {
    if (rte.attachmentPreview?.href === next.href) {
      error.value = err instanceof Error ? err.message : '无法预览附件'
    }
  } finally {
    if (rte.attachmentPreview?.href === next?.href) loading.value = false
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  releaseObject()
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="rte-attach-preview"
      role="dialog"
      aria-modal="true"
      :aria-label="`预览 ${fileName}`"
      @click.self="close"
    >
      <div class="rte-attach-preview-card">
        <header class="rte-attach-preview-head">
          <h3>{{ fileName }}</h3>
          <div class="rte-attach-preview-actions">
            <button type="button" :disabled="!loaded && !officeExact" @click="onDownload">下载</button>
            <button type="button" aria-label="关闭预览" @click="close">关闭</button>
          </div>
        </header>
        <div class="rte-attach-preview-body">
          <p v-if="loading" class="rte-attach-preview-status">正在打开附件…</p>
          <p v-else-if="error" class="rte-attach-preview-status is-error">{{ error }}</p>
          <img
            v-else-if="kind === 'image' && objectUrl"
            :src="objectUrl"
            :alt="fileName"
            class="rte-attach-image"
            @error="onImageError"
          />
          <iframe
            v-else-if="(kind === 'pdf' || officeExact) && objectUrl"
            :src="objectUrl"
            :title="fileName"
          ></iframe>
          <audio v-else-if="kind === 'audio' && objectUrl" :src="objectUrl" :aria-label="fileName" controls></audio>
          <video v-else-if="kind === 'video' && objectUrl" :src="objectUrl" :aria-label="fileName" controls></video>
          <div v-else-if="kind === 'sheet'" class="rte-attach-sheet">
            <div v-if="sheets.length > 1" class="rte-attach-sheet-tabs" role="tablist">
              <button
                v-for="(sheet, index) in sheets"
                :key="sheet.name"
                type="button"
                role="tab"
                :class="{ active: index === sheetIndex }"
                :aria-selected="index === sheetIndex"
                @click="sheetIndex = index"
              >
                {{ sheet.name }}
              </button>
            </div>
            <div
              v-if="sheets[sheetIndex]"
              class="rte-attach-sheet-table"
              v-html="sheets[sheetIndex].html"
            ></div>
            <p v-else class="rte-attach-preview-status">这张表里没有可预览的内容，可以下载原文件。</p>
          </div>
          <div
            v-else-if="(kind === 'docx' || kind === 'doc') && html"
            class="rte-attach-doc"
            v-html="html"
          ></div>
          <div v-else-if="kind === 'slides' && loaded" class="rte-attach-slides">
            <OfficeFilePreview kind="slides" :blob="loaded.blob" />
          </div>
          <div v-else-if="kind === 'text' && textRows.length" class="rte-attach-sheet-table">
            <table>
              <tbody>
                <tr v-for="(row, rowIndex) in textRows" :key="rowIndex">
                  <td v-for="(cell, cellIndex) in row" :key="cellIndex">{{ cell }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <MarkdownPreview
            v-else-if="isMarkdown"
            class="rte-attach-md"
            :source="text"
          />
          <pre v-else-if="kind === 'text'">{{ text || '这份文档里没有可预览的文字，可以下载原文件。' }}</pre>
          <p v-else-if="kind === 'docx' || kind === 'doc'" class="rte-attach-preview-status">
            这份文档里没有可预览的文字，可以下载原文件。
          </p>
          <p v-else class="rte-attach-preview-status">
            此格式请下载后查看。
            <a v-if="target?.href" :href="target.href" target="_blank" rel="noopener noreferrer">用新标签打开</a>
          </p>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.rte-attach-preview {
  position: fixed;
  inset: 0;
  z-index: 12000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(15, 23, 42, 0.45);
}
.rte-attach-preview-card {
  width: min(960px, 100%);
  height: min(720px, 100%);
  display: flex;
  flex-direction: column;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 18px 48px rgba(15, 23, 42, 0.24);
  overflow: hidden;
}
.rte-attach-preview-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid #e5e6eb;
}
.rte-attach-preview-head h3 {
  flex: 1;
  min-width: 0;
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: #1d2129;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rte-attach-preview-actions {
  display: flex;
  gap: 8px;
}
.rte-attach-preview-actions button {
  border: 1px solid #e5e6eb;
  background: #fff;
  border-radius: 6px;
  padding: 4px 12px;
  font-size: 13px;
  color: #1d2129;
  cursor: pointer;
}
.rte-attach-preview-actions button:first-child {
  border-color: #165dff;
  background: #165dff;
  color: #fff;
}
.rte-attach-preview-actions button:disabled {
  opacity: 0.45;
  cursor: default;
}
.rte-attach-preview-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 16px;
  background: #f7f8fa;
}
.rte-attach-preview-body img,
.rte-attach-preview-body iframe {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 420px;
  border: 0;
  background: #fff;
}
.rte-attach-preview-body audio,
.rte-attach-preview-body video {
  display: block;
  width: 100%;
  max-height: 100%;
  background: #111;
}
.rte-attach-preview-body video {
  min-height: 240px;
}
.rte-attach-preview-body pre {
  margin: 0;
  padding: 16px;
  min-height: 100%;
  white-space: pre-wrap;
  word-break: break-word;
  background: #fff;
  border-radius: 8px;
  color: #1d2129;
  font: 14px/1.7 ui-sans-serif, system-ui, sans-serif;
}
.rte-attach-preview-status {
  margin: 48px 0;
  text-align: center;
  color: #4e5969;
}
.rte-attach-preview-status.is-error {
  color: #f53f3f;
}
.rte-attach-doc,
.rte-attach-sheet-table {
  min-height: 100%;
  padding: 20px 24px;
  background: #fff;
  border-radius: 8px;
  color: #1d2129;
  font: 15px/1.75 ui-sans-serif, system-ui, sans-serif;
  box-sizing: border-box;
}
.rte-attach-md {
  min-height: 100%;
  padding: 20px 24px;
  background: #fff;
  border-radius: 8px;
  color: #1d2129;
  box-sizing: border-box;
}
.rte-attach-doc :deep(h1),
.rte-attach-doc :deep(h2),
.rte-attach-doc :deep(h3) {
  margin: 1.1em 0 0.4em;
  line-height: 1.35;
}
.rte-attach-doc :deep(p) {
  margin: 0.4em 0;
}
.rte-attach-doc :deep(table),
.rte-attach-sheet-table :deep(table) {
  border-collapse: collapse;
  width: max-content;
  max-width: 100%;
  margin: 8px 0;
}
.rte-attach-doc :deep(td),
.rte-attach-doc :deep(th),
.rte-attach-sheet-table :deep(td),
.rte-attach-sheet-table :deep(th),
.rte-attach-sheet-table td,
.rte-attach-sheet-table th {
  border: 1px solid #e5e6eb;
  padding: 6px 8px;
  text-align: left;
  vertical-align: top;
  white-space: pre-wrap;
}
.rte-attach-doc :deep(img) {
  max-width: 100%;
  height: auto;
}
.rte-attach-slides {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
}
.rte-attach-sheet-tabs {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
  overflow-x: auto;
}
.rte-attach-sheet-tabs button {
  border: 1px solid #e5e6eb;
  background: #fff;
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 13px;
  color: #4e5969;
  cursor: pointer;
  white-space: nowrap;
}
.rte-attach-sheet-tabs button.active {
  border-color: #165dff;
  background: #165dff;
  color: #fff;
}
</style>
