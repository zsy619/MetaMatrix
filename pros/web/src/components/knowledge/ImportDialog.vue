<script setup lang="ts">
/**
 * 知识库文件导入：一次选多个文件，逐个决定「转为在线文档」还是「保存为文件」。
 *
 * 转为在线文档：Word / Excel / PPT / PDF / Markdown / CSV / HTML / 纯文本
 *   —— 服务端解析成 HTML 正文，可以在知识库里继续编辑。
 * 保存为文件：原始文件进素材库，文档里是一张附件卡片，点开在应用内预览
 *   —— 适合排版复杂的 PDF、扫描件、以及暂不支持解析的格式。
 */
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Delete, Document, Paperclip, Upload } from '@element-plus/icons-vue'
import { importKnowledgeAttachment, importKnowledgeFiles, previewImport } from '../../api/knowledge_v5'
import { uploadMediaFile } from '../../api/mediaUpload'
import type { KnowledgeNode } from '../../api/knowledge'

const props = defineProps<{
  projectId: string
  parentId?: string | null
  initialFiles?: File[]
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'imported', nodes: KnowledgeNode[]): void
}>()

type ImportMode = 'document' | 'file'

type ImportItem = {
  id: string
  file: File
  mode: ImportMode
  preview?: { headings: string[]; columns: string[] }
  previewing?: boolean
  status?: 'pending' | 'running' | 'done' | 'failed'
  message?: string
}

/** 与服务端 knowledge_import.go 的 ImportSupportedExt 保持一致。 */
const DOCUMENT_EXT = ['.md', '.markdown', '.txt', '.text', '.pdf', '.docx', '.xlsx', '.pptx', '.csv', '.tsv', '.html', '.htm']
/** PDF 扫描件没有文字层，只能走「保存为文件」。 */
const SCAN_RISK_EXT = ['.pdf']

const items = ref<ImportItem[]>([])
const busy = ref(false)
const dragging = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const hasItems = computed(() => items.value.length > 0)
const documentCount = computed(() => items.value.filter((item) => item.mode === 'document').length)
const fileCount = computed(() => items.value.filter((item) => item.mode === 'file').length)

function extOf(name: string) {
  const idx = name.lastIndexOf('.')
  return idx >= 0 ? name.slice(idx).toLowerCase() : ''
}

function canDocument(name: string) {
  return DOCUMENT_EXT.includes(extOf(name))
}

function defaultMode(name: string): ImportMode {
  return canDocument(name) ? 'document' : 'file'
}

function formatSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / 1024 / 1024).toFixed(1)} MB`
}

function pickFiles() {
  fileInput.value?.click()
}

function onFilesPicked(event: Event) {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  addFiles(files)
}

function onDrop(event: DragEvent) {
  dragging.value = false
  const files = [...(event.dataTransfer?.files ?? [])]
  if (files.length) addFiles(files)
}

function addFiles(files: File[]) {
  for (const file of files) {
    items.value.push({
      id: `${file.name}-${file.size}-${file.lastModified}-${items.value.length}`,
      file,
      mode: defaultMode(file.name),
      status: 'pending',
    })
  }
  void loadPreviews()
}

/** 预览只对「转为在线文档」且体积不大的文件做，避免大文件白白上传两遍。 */
async function loadPreviews() {
  for (const item of items.value) {
    if (item.mode !== 'document' || item.preview || item.previewing) continue
    if (item.file.size > 3 * 1024 * 1024) continue
    item.previewing = true
    try {
      const bytes = new Uint8Array(await item.file.arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
      const preview = await previewImport(props.projectId, item.file.name, btoa(binary))
      item.preview = { headings: preview.headings.slice(0, 5), columns: preview.columns.slice(0, 8) }
    } catch {
      item.preview = undefined
    } finally {
      item.previewing = false
    }
  }
}

function setMode(item: ImportItem, mode: ImportMode) {
  item.mode = mode
  if (mode === 'document') void loadPreviews()
}

function removeItem(id: string) {
  items.value = items.value.filter((item) => item.id !== id)
}

async function run() {
  if (!items.value.length || busy.value) return
  busy.value = true
  const created: KnowledgeNode[] = []
  const docItems = items.value.filter((item) => item.mode === 'document')
  const fileItems = items.value.filter((item) => item.mode === 'file')

  if (docItems.length) {
    docItems.forEach((item) => (item.status = 'running'))
    try {
      const results = await importKnowledgeFiles(
        props.projectId,
        docItems.map((item) => item.file),
        props.parentId ?? null,
      )
      results.forEach((result, index) => {
        const item = docItems[index]
        if (!item) return
        if (result.error) {
          item.status = 'failed'
          item.message = result.error
        } else {
          item.status = 'done'
          item.message = '已转为在线文档'
        }
      })
    } catch (err) {
      docItems.forEach((item) => {
        item.status = 'failed'
        item.message = (err as Error).message || '导入失败'
      })
    }
  }

  for (const item of fileItems) {
    item.status = 'running'
    try {
      const stored = await uploadMediaFile(item.file)
      const node = await importKnowledgeAttachment(props.projectId, {
        parentId: props.parentId ?? null,
        title: item.file.name,
        path: stored.insertedPath,
        filename: item.file.name,
        size: item.file.size,
        mimeType: item.file.type,
      })
      created.push(node)
      item.status = 'done'
      item.message = '已保存为文件，可在线预览'
    } catch (err) {
      item.status = 'failed'
      item.message = (err as Error).message || '上传失败'
    }
  }

  busy.value = false
  const failed = items.value.filter((item) => item.status === 'failed')
  if (failed.length) {
    ElMessage.warning(`导入完成：成功 ${items.value.length - failed.length} 个，失败 ${failed.length} 个`)
  } else {
    ElMessage.success(`导入完成：${items.value.length} 个文件`)
    emit('imported', created)
    emit('close')
  }
}

if (props.initialFiles?.length) addFiles(props.initialFiles)
</script>

<template>
  <el-dialog
    :model-value="true"
    title="导入文件"
    width="720px"
    append-to-body
    destroy-on-close
    @close="emit('close')"
  >
    <div
      class="imp-drop"
      :class="{ 'imp-drop--active': dragging }"
      @dragover.prevent="dragging = true"
      @dragleave.prevent="dragging = false"
      @drop.prevent="onDrop"
      @click="pickFiles"
    >
      <el-icon class="imp-drop__icon"><Upload /></el-icon>
      <div class="imp-drop__title">拖拽文件到这里，或点击选择</div>
      <div class="imp-drop__hint">
        可转在线文档：{{ DOCUMENT_EXT.join(' / ') }}
      </div>
      <div class="imp-drop__hint">其它格式按原文件保存，文档内可直接预览</div>
    </div>

    <input
      ref="fileInput"
      type="file"
      multiple
      class="imp-hidden"
      @change="onFilesPicked"
    />

    <div v-if="hasItems" class="imp-list">
      <div v-for="item in items" :key="item.id" class="imp-item">
        <el-icon class="imp-item__icon">
          <component :is="item.mode === 'document' ? Document : Paperclip" />
        </el-icon>
        <div class="imp-item__main">
          <div class="imp-item__name">{{ item.file.name }}</div>
          <div class="imp-item__meta">
            {{ formatSize(item.file.size) }}
            <span v-if="item.status === 'done'"> · {{ item.message }}</span>
            <span v-else-if="item.status === 'failed'" class="imp-item__error"> · {{ item.message }}</span>
            <span v-else-if="item.status === 'running'"> · 处理中…</span>
            <span v-else-if="SCAN_RISK_EXT.includes(extOf(item.file.name))" class="imp-item__warn">
              · 扫描件可能抽不出文字，可改存为文件
            </span>
            <span v-else-if="!canDocument(item.file.name)" class="imp-item__warn">
              · 该格式只能按原文件保存
            </span>
          </div>
          <div v-if="item.preview" class="imp-item__preview">
            <span v-if="item.preview.headings.length">章节：{{ item.preview.headings.join(' / ') }}</span>
            <span v-if="item.preview.columns.length">表格列：{{ item.preview.columns.join('、') }}</span>
          </div>
        </div>
        <el-radio-group
          :model-value="item.mode"
          size="small"
          @update:model-value="(value: string) => setMode(item, value as ImportMode)"
        >
          <el-radio-button value="document" :disabled="!canDocument(item.file.name)">
            在线文档
          </el-radio-button>
          <el-radio-button value="file">文件</el-radio-button>
        </el-radio-group>
        <el-button
          size="small"
          circle
          :icon="Delete"
          aria-label="移除文件"
          :disabled="busy"
          @click="removeItem(item.id)"
        />
      </div>
    </div>

    <template #footer>
      <span class="imp-foot">
        {{ hasItems ? `在线文档 ${documentCount} 个 · 文件 ${fileCount} 个` : '还没有选择文件' }}
      </span>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="busy" :disabled="!hasItems" @click="run">
        开始导入
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.imp-hidden {
  display: none;
}

.imp-drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 22px 16px;
  border: 1px dashed var(--el-border-color);
  border-radius: 12px;
  background: var(--el-fill-color-lighter);
  cursor: pointer;
  transition: border-color 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.imp-drop--active {
  border-color: var(--tg-blue, #3390ec);
  background: var(--el-color-primary-light-9);
}

.imp-drop__icon {
  font-size: 26px;
  color: var(--tg-blue, #3390ec);
}

.imp-drop__title {
  font-size: 14px;
  font-weight: 600;
}

.imp-drop__hint {
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
}

.imp-list {
  margin-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 320px;
  overflow-y: auto;
}

.imp-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
}

.imp-item__icon {
  font-size: 16px;
  color: var(--tg-text-2, #475569);
}

.imp-item__main {
  flex: 1;
  min-width: 0;
}

.imp-item__name {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.imp-item__meta,
.imp-item__preview {
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.imp-item__error {
  color: var(--el-color-danger);
}

.imp-item__warn {
  color: var(--el-color-warning);
}

.imp-foot {
  float: left;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
  line-height: 32px;
}
</style>
