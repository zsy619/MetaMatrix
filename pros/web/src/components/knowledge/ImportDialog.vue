<script setup lang="ts">
/**
 * 知识库文件导入：一次选多个文件，逐个决定「转为在线文档」还是「保存为文件」。
 *
 * 转为在线文档：Word / Excel / PPT / PDF / Markdown / CSV / HTML / 纯文本
 *   —— 服务端解析成 HTML 正文，可以在知识库里继续编辑。
 * 保存为文件：原始文件进素材库，建成独立的附件节点（不创建任何文档），
 *   图片在右侧面板直接预览，PDF / 文本在应用内预览，其它格式可下载。
 */
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Delete, Document, Paperclip, Picture, Upload } from '@element-plus/icons-vue'
import { importKnowledgeFiles, importKnowledgeMediaNode, previewImport } from '../../api/knowledge_v5'
import { importFeishuDocs, importFeishuSpace } from '../../api/knowledge'
import { uploadMediaFile } from '../../api/mediaUpload'
import { attachmentUploadTooLarge } from '../../utils/uploadLimits'
import type { FeishuImportResult, KnowledgeNode } from '../../api/knowledge'
import {
  analyzeImportLoss,
  buildImportProvenance,
  formatImportLossSummary,
  formatImportProvenance,
  saveImportProvenance,
  IMPORT_PARSER_VERSION,
  type ImportLossReport,
  type ImportProvenance,
} from '../../utils/rteImportReport'

const props = defineProps<{
  projectId: string
  parentId?: string | null
  /** 当前所在知识库：导入的节点要落在这里，而不是项目的默认知识库。 */
  spaceId?: string | null
  initialFiles?: File[]
  /** 打开时默认选中的来源。 */
  initialSource?: ImportSource
  /** 预填的飞书文档链接（每行一个）。 */
  initialFeishuLinks?: string
  /** 预填的飞书知识空间链接。 */
  initialFeishuSpace?: string
  /** 文件选择器的 accept 过滤（如 image/*）。 */
  accept?: string
  /** 落点父节点名称：面板上要让用户知道东西会建在哪里。 */
  parentTitle?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'imported', nodes: KnowledgeNode[]): void
}>()

type ImportMode = 'document' | 'file'
/** 导入来源：本地文件 / 飞书在线文档 / 飞书知识空间。 */
type ImportSource = 'local' | 'feishuDoc' | 'feishuSpace'

type ImportItem = {
  id: string
  file: File
  mode: ImportMode
  preview?: { headings: string[]; columns: string[]; loss?: ImportLossReport }
  previewing?: boolean
  status?: 'pending' | 'running' | 'done' | 'failed'
  message?: string
  /** 超过系统统一的 100MB 附件上限：直接标红，不发请求。 */
  oversized?: boolean
  /** 导入成功后的溯源信息（来源文件 / 解析器版本 / 导入时间）。 */
  provenance?: ImportProvenance
}

/** 与服务端 knowledge_import.go 的 ImportSupportedExt 保持一致。 */
const DOCUMENT_EXT = ['.md', '.markdown', '.txt', '.text', '.pdf', '.docx', '.xlsx', '.pptx', '.csv', '.tsv', '.html', '.htm']
/** PDF 扫描件没有文字层，只能走「保存为文件」。 */
const SCAN_RISK_EXT = ['.pdf']
/** 图片：永远按图片文件处理，直接预览，不插入任何文档。 */
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.ico', '.avif']
/** 文本类来源：浏览器端能读到原文，可以和解析结果逐项对照出缺损。 */
const TEXT_COMPARE_EXT = ['.md', '.markdown', '.html', '.htm', '.xhtml', '.txt', '.text']

const items = ref<ImportItem[]>([])
const busy = ref(false)
const source = ref<ImportSource>('local')
/** 飞书文档链接，一行一个。 */
const feishuLinks = ref('')
/** 飞书知识空间链接或 space token。 */
const feishuSpace = ref('')
const feishuResults = ref<FeishuImportResult[]>([])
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

function isImage(name: string) {
  return IMAGE_EXT.includes(extOf(name))
}

function defaultMode(name: string): ImportMode {
  if (isImage(name)) return 'file'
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
    const tooLarge = attachmentUploadTooLarge(file.size)
    items.value.push({
      id: `${file.name}-${file.size}-${file.lastModified}-${items.value.length}`,
      file,
      mode: defaultMode(file.name),
      status: tooLarge ? 'failed' : 'pending',
      message: tooLarge || undefined,
      oversized: Boolean(tooLarge),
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
      // 文本类来源把原文也读一遍，才能算出「少了几个表格 / 图片」。
      const sourceText = TEXT_COMPARE_EXT.includes(extOf(item.file.name))
        ? await item.file.text().catch(() => undefined)
        : undefined
      const loss = analyzeImportLoss({
        filename: item.file.name,
        sourceText,
        previewHtml: preview.preview,
      })
      item.preview = {
        headings: preview.headings.slice(0, 5),
        columns: preview.columns.slice(0, 8),
        loss,
      }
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

function parseLinks(text: string) {
  return text
    .split(/[\n,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

/** 导入飞书在线文档：一次可粘贴多个链接。 */
async function runFeishuDocs() {
  const links = parseLinks(feishuLinks.value)
  if (!links.length) {
    ElMessage.warning('请粘贴飞书文档链接')
    return
  }
  busy.value = true
  try {
    const res = await importFeishuDocs(props.projectId, links, props.parentId ?? null, props.spaceId ?? null)
    feishuResults.value = res.results || []
    finishImport(nodesFromFeishuResults(feishuResults.value), '已导入飞书文档')
  } catch (err) {
    ElMessage.error((err as Error).message || '飞书文档导入失败')
  } finally {
    busy.value = false
  }
}

/** 导入飞书知识空间：整棵树导入，目录在知识库里建成文件夹。 */
async function runFeishuSpace() {
  const value = feishuSpace.value.trim()
  if (!value) {
    ElMessage.warning('请填写飞书知识空间链接或 space token')
    return
  }
  busy.value = true
  try {
    const res = await importFeishuSpace(props.projectId, value, props.parentId ?? null, props.spaceId ?? null)
    feishuResults.value = res.results || []
    finishImport(nodesFromFeishuResults(feishuResults.value), '已导入飞书文档')
  } catch (err) {
    ElMessage.error((err as Error).message || '飞书知识空间导入失败')
  } finally {
    busy.value = false
  }
}

/** 把导入结果收成目录树能打开的节点摘要；完整字段在树刷新后由 nodeById 补齐。 */
function importedNode(id: string, title: string, nodeType: KnowledgeNode['nodeType']): KnowledgeNode {
  return { id, title, nodeType } as KnowledgeNode
}

function nodeTypeFromFeishuNote(note: string | undefined): KnowledgeNode['nodeType'] {
  if (note === '已建成文件夹') return 'folder'
  if (note === '已保存到个人附件库') return 'attachment'
  return 'doc'
}

function nodesFromFeishuResults(results: FeishuImportResult[]) {
  const created: KnowledgeNode[] = []
  for (const item of results) {
    if (!item.nodeId || item.error) continue
    created.push(importedNode(item.nodeId, item.title, nodeTypeFromFeishuNote(item.note)))
  }
  return created
}

/** 本地上传与飞书导入共用收尾：有成功节点就通知目录树刷新；全部成功才关面板。 */
function finishImport(created: KnowledgeNode[], successLabel: string) {
  const failed = source.value === 'local'
    ? items.value.filter((item) => item.status === 'failed').length
    : feishuResults.value.filter((item) => item.error).length
  if (created.length) emit('imported', created)
  if (failed) {
    ElMessage.warning(`导入完成：成功 ${created.length} 个，失败 ${failed} 个`)
    return
  }
  ElMessage.success(created.length ? `${successLabel}：${created.length} 个` : successLabel)
  emit('close')
}

async function saveAsLibraryFile(item: ImportItem, created: KnowledgeNode[], doneMessage = '已保存到个人附件库，可在线预览') {
  item.status = 'running'
  try {
    // 先进个人附件库，再挂独立附件节点（不建文档）；删除左侧节点时不删库内原件。
    const node = await importAsAttachment(item.file)
    created.push(node)
    item.status = 'done'
    item.message = doneMessage
  } catch (err) {
    item.status = 'failed'
    item.message = (err as Error).message || '上传失败'
  }
}

async function run() {
  if (!items.value.length || busy.value) return
  busy.value = true
  const created: KnowledgeNode[] = []
  // 超过 100MB 的文件已在选文件时标红，这里不再发请求。
  const usable = items.value.filter((item) => !item.oversized)
  const docItems = usable.filter((item) => item.mode === 'document')
  const fileItems = usable.filter((item) => item.mode === 'file')

  if (docItems.length) {
    docItems.forEach((item) => (item.status = 'running'))
    try {
      const results = await importKnowledgeFiles(
        props.projectId,
        docItems.map((item) => item.file),
        props.parentId ?? null,
        props.spaceId ?? null,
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
          if (result.nodeId) {
            created.push(importedNode(result.nodeId, result.title || item.file.name, 'doc'))
            // 记录导入溯源：来源文件名、解析器版本、导入时间。
            const provenance = buildImportProvenance({
              nodeId: result.nodeId,
              fileName: item.file.name,
              fileSize: item.file.size,
              mimeType: item.file.type,
              source: 'local-file',
            })
            saveImportProvenance(provenance)
            item.provenance = provenance
          }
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
    const doneMessage = isImage(item.file.name) ? '已上传为图片，可直接预览' : '已保存到个人附件库，可在线预览'
    await saveAsLibraryFile(item, created, doneMessage)
  }

  // 未能解析为在线预览的文件，改存个人附件库，保证统一管理。
  for (const item of docItems) {
    if (item.status === 'failed') {
      await saveAsLibraryFile(item, created, '无法解析为在线文档，已保存到个人附件库')
    }
  }

  busy.value = false
  finishImport(created, '导入完成')
}

/**
 * 文件 / 图片导入：先进个人附件库 → 服务端建一个「文件链接节点」。
 * 不创建文档，正文里也不会插入任何图片；删除左侧节点不会删掉附件库里的原件。
 */
async function importAsAttachment(file: File): Promise<KnowledgeNode> {
  const stored = await uploadMediaFile(file)
  return importKnowledgeMediaNode(props.projectId, {
    parentId: props.parentId ?? null,
    spaceId: props.spaceId ?? null,
    title: file.name,
    path: stored.insertedPath,
    filename: file.name,
    size: file.size,
    mimeType: file.type || '',
  })
}

if (props.initialFiles?.length) addFiles(props.initialFiles)
if (props.initialSource) source.value = props.initialSource
if (props.initialFeishuLinks) feishuLinks.value = props.initialFeishuLinks
if (props.initialFeishuSpace) feishuSpace.value = props.initialFeishuSpace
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
    <el-radio-group v-model="source" size="small" class="imp-source">
      <el-radio-button value="local">本地文件</el-radio-button>
      <el-radio-button value="feishuDoc">飞书在线文档</el-radio-button>
      <el-radio-button value="feishuSpace">飞书知识空间</el-radio-button>
    </el-radio-group>

    <template v-if="source === 'local'">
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
      <div class="imp-drop__hint">图片、其它格式按原文件保存成附件节点，不插入文档</div>
      <div class="imp-drop__hint">解析器版本：{{ IMPORT_PARSER_VERSION }}（导入后可查来源与缺损）</div>
      <div class="imp-drop__hint">导入位置：{{ props.parentTitle || '根目录' }}</div>
    </div>

    <input
      ref="fileInput"
      type="file"
      multiple
      :accept="props.accept || undefined"
      class="imp-hidden"
      @change="onFilesPicked"
    />

    <div v-if="hasItems" class="imp-list">
      <div v-for="item in items" :key="item.id" class="imp-item">
        <el-icon class="imp-item__icon">
          <component :is="item.mode === 'document' ? Document : isImage(item.file.name) ? Picture : Paperclip" />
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
            <span v-else-if="isImage(item.file.name)" class="imp-item__hint">
              · 图片会作为图片文件上传，直接预览，不插入任何文档
            </span>
            <span v-else-if="!canDocument(item.file.name)" class="imp-item__warn">
              · 该格式只能按原文件保存
            </span>
          </div>
          <div v-if="item.preview" class="imp-item__preview">
            <span v-if="item.preview.headings.length">章节：{{ item.preview.headings.join(' / ') }}</span>
            <span v-if="item.preview.columns.length">表格列：{{ item.preview.columns.join('、') }}</span>
          </div>
          <div
            v-if="item.preview && item.preview.loss"
            class="imp-item__loss"
            :class="{ 'imp-item__loss--ok': !item.preview.loss.losses.length }"
          >
            <span>{{ formatImportLossSummary(item.preview.loss) }}</span>
            <span v-if="item.preview.loss.notes.length" class="imp-item__loss-note">
              {{ item.preview.loss.notes.join('；') }}
            </span>
          </div>
          <div v-if="item.provenance" class="imp-item__prov">
            导入溯源：{{ formatImportProvenance(item.provenance) }}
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
          <el-radio-button value="file">{{ isImage(item.file.name) ? '图片' : '文件' }}</el-radio-button>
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
    </template>

    <template v-else-if="source === 'feishuDoc'">
      <div class="imp-form">
        <div class="imp-form__label">飞书文档链接（一行一个，可批量）</div>
        <el-input
          v-model="feishuLinks"
          type="textarea"
          :rows="6"
          placeholder="https://xxx.feishu.cn/docx/xxxxxxxx"
        />
        <div class="imp-form__hint">应用需开通「云文档」读取权限；导入后为可编辑的在线文档。</div>
        <el-button type="primary" :loading="busy" @click="runFeishuDocs">导入飞书文档</el-button>
      </div>
    </template>

    <template v-else>
      <div class="imp-form">
        <div class="imp-form__label">飞书知识空间链接或 space token</div>
        <el-input v-model="feishuSpace" placeholder="https://xxx.feishu.cn/wiki/spcxxxx" />
        <div class="imp-form__hint">
          整棵目录树导入：飞书里的文件夹会在知识库中建成文件夹，文档挂在对应目录下。
        </div>
        <el-button type="primary" :loading="busy" @click="runFeishuSpace">导入知识空间</el-button>
      </div>
    </template>

    <div v-if="feishuResults.length" class="imp-list">
      <div v-for="(result, index) in feishuResults" :key="`${result.token}-${index}`" class="imp-item">
        <div class="imp-item__main">
          <div class="imp-item__name">{{ result.title || '（无标题）' }}</div>
          <div class="imp-item__meta">
            <span v-if="result.error" class="imp-item__error">{{ result.error }}</span>
            <span v-else-if="result.note">{{ result.note }}</span>
            <span v-else>已导入</span>
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <span class="imp-foot">
        <template v-if="source === 'local'">
          {{ hasItems ? `在线文档 ${documentCount} 个 · 图片/文件 ${fileCount} 个` : '还没有选择文件' }}
        </template>
        <template v-else>导入内容会变成可编辑的在线文档</template>
      </span>
      <el-button @click="emit('close')">取消</el-button>
      <el-button v-if="source === 'local'" type="primary" :loading="busy" :disabled="!hasItems" @click="run">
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

.imp-source {
  margin-bottom: 14px;
}

.imp-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;
}

.imp-form__label {
  font-size: 13px;
  font-weight: 600;
}

.imp-form__hint {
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

.imp-item__hint {
  color: var(--tg-text-3, #64748b);
}

.imp-item__loss {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-color-warning);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.imp-item__loss--ok {
  color: var(--tg-text-3, #64748b);
}

.imp-item__loss-note {
  color: var(--tg-text-3, #64748b);
}

.imp-item__prov {
  margin-top: 4px;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
}

.imp-foot {
  float: left;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
  line-height: 32px;
}
</style>
