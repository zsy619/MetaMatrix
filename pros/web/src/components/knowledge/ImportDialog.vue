<script setup lang="ts">
import { formatKbImportJobLine, kbImportJobCancellable, kbImportJobResumable } from '../../utils/kbImportJobLabels'
import { notifyKbImportBackground, trackKbImport } from '../../utils/kbImportBackground'
/**
 * 知识库文件导入：一次选多个文件，逐个决定「转为在线文档」还是「保存为文件」。
 *
 * 转为在线文档：Word / Excel / PPT / PDF / Markdown / CSV / HTML / 纯文本
 *   —— 服务端解析成 HTML 正文，可以在知识库里继续编辑。
 * 保存为文件：原始文件进素材库，建成独立的附件节点（不创建任何文档），
 *   图片在右侧面板直接预览，PDF / 文本在应用内预览，其它格式可下载。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Delete, Document, Paperclip, Picture, Upload } from '@element-plus/icons-vue'
import { importKnowledgeFiles, importKnowledgeMediaNode, previewImport, preflightKnowledgeImportFiles } from '../../api/knowledge_v5'
import { importFeishuDocs, importFeishuSpace, importNotionZip, createKbImportJob, updateKbImportJob, listKbImportJobs, resumeKbImportJob, cancelKbImportJob, createKnowledgeNode, saveNodeData, type KbImportJob } from '../../api/knowledge'
import { ensureBase, listTables, createField, createRecord, listFields } from '../../modules/base/api'
import { uploadMediaFile } from '../../api/mediaUpload'
import { attachmentUploadTooLarge } from '../../utils/uploadLimits'
import {
  buildCsvSheetFields,
  CSV_FIELD_TYPE_OPTIONS,
  prefillCsvMappingTypes,
  type CsvFieldMapping,
} from '../../utils/csvFieldInfer'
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
type ImportSource = 'local' | 'feishuDoc' | 'feishuSpace' | 'notionZip'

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
/** 条 37：关闭弹窗后导入仍继续；收尾走后台总线，不依赖弹窗 emit。 */
const importDetached = ref(false)
const activeImportJobId = ref('')
const source = ref<ImportSource>('local')
/** 飞书文档链接，一行一个。 */
const feishuLinks = ref('')
/** 飞书知识空间链接或 space token。 */
const feishuSpace = ref('')
const feishuResults = ref<FeishuImportResult[]>([])
const importJobs = ref<KbImportJob[]>([])
const csvAsSheet = ref(false)
const feishuFailReport = computed(() => {
  const fails = feishuResults.value.filter((r) => !!(r as { error?: string }).error || (r as { status?: string }).status === 'failed' || (r as { status?: string }).status === 'unsupported')
  return {
    total: feishuResults.value.length,
    failed: fails.length,
    rows: fails.map((r) => ({
      title: r.title || r.token || '未命名',
      error: (r as { error?: string }).error || (r as { status?: string }).status || '失败',
      token: r.token || '',
      link: (r as { link?: string }).link || '',
    })),
  }
})
const csvMapping = ref<CsvFieldMapping[]>([])
const csvFieldTypeOptions = CSV_FIELD_TYPE_OPTIONS
const csvPreviewFile = ref<File | null>(null)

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
  await trackKbImport(async () => {
    await beginImportJob('feishu', links.length, { links, parentId: props.parentId ?? null, spaceId: props.spaceId ?? null })
    try {
      const res = await importFeishuDocs(props.projectId, links, props.parentId ?? null, props.spaceId ?? null)
      feishuResults.value = res.results || []
      const failed = feishuFailReport.value.failed
      const done = Math.max(0, feishuResults.value.length - failed)
      const status = failed <= 0 ? 'succeeded' : (failed >= feishuResults.value.length ? 'failed' : 'partial')
      await finalizeImportJob(status, done, failed, { rows: feishuFailReport.value.rows })
      finishImport(nodesFromFeishuResults(feishuResults.value), '已导入飞书文档')
    } catch (err) {
      await finalizeImportJob('failed', 0, links.length, { error: (err as Error).message || '飞书文档导入失败' })
      ElMessage.error((err as Error).message || '飞书文档导入失败')
      if (importDetached.value) {
        notifyKbImportBackground({ type: 'error', projectId: props.projectId, message: (err as Error).message || '飞书文档导入失败' })
      }
    } finally {
      busy.value = false
    }
  })
}


/** Notion / Markdown ZIP 整库导入。 */
async function importNotionZipFile() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.zip,application/zip'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    busy.value = true
    await trackKbImport(async () => {
    await beginImportJob('notion', 1, { fileName: file.name, parentId: props.parentId ?? null, spaceId: props.spaceId ?? null })
    try {
      const res = await importNotionZip(
        props.projectId,
        file,
        props.parentId,
        props.spaceId,
      )
      const created = (res.results || [])
        .filter((item) => item.nodeId && !item.error)
        .map((item) => ({ id: item.nodeId, title: item.title }))
      const failed = (res.results || []).filter((item) => item.error).length
      if (failed) ElMessage.warning(`Notion ZIP：成功 ${created.length}，失败 ${failed}`)
      finishImport(created as any, '已导入 Wiki/Markdown ZIP')
      const status = failed <= 0 ? 'succeeded' : (created.length <= 0 ? 'failed' : 'partial')
      await finalizeImportJob(status, created.length, failed, {
        results: res.results || [],
        parentId: props.parentId ?? null,
        spaceId: props.spaceId ?? null,
      })
    } catch (err) {
      await finalizeImportJob('failed', 0, 1, { error: (err as Error).message || 'Notion ZIP 导入失败' })
      ElMessage.error((err as Error).message || 'Notion ZIP 导入失败')
      if (importDetached.value) {
        notifyKbImportBackground({ type: 'error', projectId: props.projectId, message: (err as Error).message || 'Notion ZIP 导入失败' })
      }
    } finally {
      busy.value = false
    }
    })
  }
  input.click()
}

/** 导入飞书知识空间：整棵树导入，目录在知识库里建成文件夹。 */
async function runFeishuSpace() {
  const value = feishuSpace.value.trim()
  if (!value) {
    ElMessage.warning('请填写飞书知识空间链接或 space token')
    return
  }
  busy.value = true
  await trackKbImport(async () => {
    await beginImportJob('feishu', 1, { space: value, parentId: props.parentId ?? null, spaceId: props.spaceId ?? null })
    try {
      const res = await importFeishuSpace(props.projectId, value, props.parentId ?? null, props.spaceId ?? null)
      feishuResults.value = res.results || []
      const failed = feishuFailReport.value.failed
      const done = Math.max(0, feishuResults.value.length - failed)
      const status = failed <= 0 ? 'succeeded' : (failed >= feishuResults.value.length ? 'failed' : 'partial')
      await finalizeImportJob(status, done, failed, { rows: feishuFailReport.value.rows })
      finishImport(nodesFromFeishuResults(feishuResults.value), '已导入飞书文档')
    } catch (err) {
      await finalizeImportJob('failed', 0, 1, { error: (err as Error).message || '飞书知识空间导入失败' })
      ElMessage.error((err as Error).message || '飞书知识空间导入失败')
      if (importDetached.value) {
        notifyKbImportBackground({ type: 'error', projectId: props.projectId, message: (err as Error).message || '飞书知识空间导入失败' })
      }
    } finally {
      busy.value = false
    }
  })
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
  const msg = failed
    ? `导入完成：成功 ${created.length} 个，失败 ${failed} 个`
    : (created.length ? `${successLabel}：${created.length} 个` : successLabel)
  if (created.length) {
    if (importDetached.value) {
      notifyKbImportBackground({
        type: 'imported',
        projectId: props.projectId,
        nodes: created.map((n) => ({ id: n.id, title: n.title, nodeType: n.nodeType })),
        message: msg,
      })
    } else {
      emit('imported', created)
    }
  }
  if (failed) {
    ElMessage.warning(msg)
    if (importDetached.value) {
      notifyKbImportBackground({ type: 'done', projectId: props.projectId, message: msg })
    }
    return
  }
  ElMessage.success(msg)
  if (importDetached.value) {
    notifyKbImportBackground({ type: 'done', projectId: props.projectId, message: msg })
  } else {
    emit('close')
  }
}

async function saveAsLibraryFile(item: ImportItem, created: KnowledgeNode[], doneMessage = '已保存到个人附件库，可在线预览') {
  item.status = 'running'
  try {
    // 先进个人附件库，再挂独立附件节点（不建文档）；删除左侧节点时不删库内原件。
    const node = await importAsAttachment(item.file, item)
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
  await trackKbImport(async () => {
  const created: KnowledgeNode[] = []
  // 超过 100MB 的文件已在选文件时标红，这里不再发请求。
  const usable = items.value.filter((item) => !item.oversized)
  const docItems = usable.filter((item) => item.mode === 'document')
  const fileItems = usable.filter((item) => item.mode === 'file')
  await beginImportJob('local', usable.length, { parentId: props.parentId ?? null, spaceId: props.spaceId ?? null })

  if (docItems.length) {
    docItems.forEach((item) => (item.status = 'running'))
    try {
      const csvSheetItems = csvAsSheet.value
        ? docItems.filter((item) => /\.csv$/i.test(item.file.name) || /\.tsv$/i.test(item.file.name))
        : []
      const normalDocs = docItems.filter((item) => !csvSheetItems.includes(item))
      for (const item of csvSheetItems) {
        try {
          const node = await importCsvAsSheet(item.file)
          item.status = 'done'
          item.message = '已按字段映射导入为表格节点'
          created.push(node)
        } catch (err) {
          item.status = 'failed'
          item.message = (err as Error).message || 'CSV 表格导入失败'
        }
      }
      if (normalDocs.length) {
        await preflightKnowledgeImportFiles(normalDocs.map((item) => item.file))
        const results = await importKnowledgeFiles(
          props.projectId,
          normalDocs.map((item) => item.file),
          props.parentId ?? null,
          props.spaceId ?? null,
        )
        results.forEach((result, index) => {
          const item = normalDocs[index]
          if (!item) return
          if (result.error) {
            item.status = 'failed'
            item.message = result.error
          } else {
            item.status = 'done'
            item.message = '已转为在线文档'
            if (result.nodeId) {
              created.push(importedNode(result.nodeId, result.title || item.file.name, 'doc'))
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
      }
      // 失败项先上传到素材库，写入 staged，便于 Resume 落成附件节点。
      for (const it of docItems.filter((x) => x.status === 'failed' && !(x as any).mediaAssetId)) {
        try {
          const stored = await uploadMediaFile(it.file, { projectId: props.projectId })
          ;(it as any).mediaAssetId = stored.id
          ;(it as any).mediaMime = it.file.type || ''
        } catch { /* 仍无 asset 则 resume 跳过 */ }
      }
      const staged = docItems
        .filter((it) => !!(it as any).mediaAssetId)
        .map((it) => ({
          name: it.file.name,
          assetId: (it as any).mediaAssetId,
          mime: (it as any).mediaMime || it.file.type || '',
        }))
      const failedNames = docItems.filter((it) => it.status === 'failed').map((it) => it.file.name)
      const doneCount = docItems.filter((it) => it.status === 'done').length
      const status = failedNames.length || staged.length ? (failedNames.length ? 'pending' : 'succeeded') : 'succeeded'
      await finalizeImportJob(status, doneCount, failedNames.length, {
        csvSheet: csvSheetItems.length,
        docs: normalDocs.length,
        staged,
        failedNames,
        parentId: props.parentId ?? null,
        spaceId: props.spaceId ?? null,
      })
    } catch (err) {
      docItems.forEach((item) => {
        if (item.status === 'running') {
          item.status = 'failed'
          item.message = (err as Error).message || '导入失败'
        }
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

  if (activeImportJobId.value) {
    const failedNames = items.value.filter((it) => it.status === 'failed').map((it) => it.file.name)
    const doneCount = items.value.filter((it) => it.status === 'done').length
    const status = failedNames.length ? (doneCount ? 'partial' : 'failed') : 'succeeded'
    await finalizeImportJob(status, doneCount, failedNames.length, { parentId: props.parentId ?? null, spaceId: props.spaceId ?? null })
  }
  busy.value = false
  finishImport(created, '导入完成')
  })
}

/**
 * 文件 / 图片导入：先进个人附件库 → 服务端建一个「文件链接节点」。
 * 不创建文档，正文里也不会插入任何图片；删除左侧节点不会删掉附件库里的原件。
 */
async function importAsAttachment(file: File, item?: ImportItem): Promise<KnowledgeNode> {
  const stored = await uploadMediaFile(file, { projectId: props.projectId })
  if (item) {
    ;(item as any).mediaAssetId = stored.id
    ;(item as any).mediaMime = file.type || ''
  }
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


async function retryFeishuFailures() {
  const links = feishuFailReport.value.rows
    .map((r) => r.link || r.token)
    .filter(Boolean)
  if (!links.length) {
    ElMessage.warning('没有可重试的失败项')
    return
  }
  busy.value = true
  try {
    const res = await importFeishuDocs(props.projectId, links, props.parentId ?? null, props.spaceId ?? null)
    feishuResults.value = res.results || []
    void createKbImportJob(props.projectId, 'feishu', feishuResults.value.length, {
      status: feishuFailReport.value.failed <= 0
        ? 'succeeded'
        : (feishuFailReport.value.failed >= feishuResults.value.length ? 'failed' : 'partial'),
      done: Math.max(0, feishuResults.value.length - feishuFailReport.value.failed),
      failed: feishuFailReport.value.failed,
      rows: feishuFailReport.value.rows,
    }).catch(() => undefined)
    finishImport(nodesFromFeishuResults(feishuResults.value), '已重试飞书导入')
    void refreshImportJobs()
  } catch (err) {
    ElMessage.error((err as Error).message || '重试失败')
  } finally {
    busy.value = false
  }
}


function csvDelimiterOf(fileName: string) {
  return /\.tsv$/i.test(fileName) ? '\t' : ','
}

function splitCsvLine(line: string, delimiter: string) {
  // 简易拆列：按分隔符，去掉首尾引号；不处理引号内嵌分隔符（与原 CSV 行为一致）。
  return line.split(delimiter).map((h) => h.trim().replace(/^"|"$/g, ''))
}

async function prepareCsvMapping(file: File) {
  const text = await file.text()
  const delimiter = csvDelimiterOf(file.name)
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const headers = splitCsvLine(lines[0] || '', delimiter)
  const mapping: CsvFieldMapping[] = headers.map((h, i) => ({ csv: h, field: h || `col_${i + 1}`, type: '' }))
  const sampleRows = lines.slice(1, 31).map((line) => {
    const cols = splitCsvLine(line, delimiter)
    const obj: Record<string, string> = {}
    mapping.forEach((m, i) => { obj[m.field] = cols[i] || '' })
    return obj
  })
  csvMapping.value = prefillCsvMappingTypes(mapping, sampleRows)
  csvPreviewFile.value = file
}

async function resumeImportJob(jobId: string) {
  try {
    await resumeKbImportJob(props.projectId, jobId)
    ElMessage.success('已继续导入任务')
    await refreshImportJobs()
  } catch (err) {
    ElMessage.error((err as Error).message || '继续任务失败')
  }
}

async function cancelImportJob(jobId: string) {
  try {
    await cancelKbImportJob(props.projectId, jobId)
    ElMessage.success('已取消导入任务')
    await refreshImportJobs()
  } catch (err) {
    ElMessage.error((err as Error).message || '取消任务失败')
  }
}


async function beginImportJob(kind: string, total: number, report: Record<string, unknown> = {}) {
  try {
    const job = await createKbImportJob(props.projectId, kind, total, {
      status: 'running',
      done: 0,
      failed: 0,
      ...report,
    })
    activeImportJobId.value = job?.id || ''
    void refreshImportJobs()
    return job?.id || ''
  } catch {
    activeImportJobId.value = ''
    return ''
  }
}

async function finalizeImportJob(status: string, done: number, failed: number, report: Record<string, unknown> = {}) {
  const jobId = activeImportJobId.value
  if (!jobId) return
  try {
    await updateKbImportJob(props.projectId, jobId, { status, done, failed, report })
  } catch {
    /* 终态写回失败不阻断导入结果 */
  }
  activeImportJobId.value = ''
  void refreshImportJobs()
}

/** 底部「取消」不经过 before-close；导入中点它同样转入后台继续（条 37）。 */
function requestCloseImportDialog() {
  if (busy.value && !importDetached.value) {
    importDetached.value = true
    ElMessage.info('导入在后台继续，可在历史任务查看进度；完成后目录会自动刷新')
  }
  emit('close')
}

function onImportDialogBeforeClose(done: (ok?: boolean) => void) {
  if (!busy.value) {
    done(true)
    return
  }
  importDetached.value = true
  ElMessage.info('导入在后台继续，可在历史任务查看进度；完成后目录会自动刷新')
  done(true)
}

async function refreshImportJobs() {
  try {
    importJobs.value = await listKbImportJobs(props.projectId)
  } catch {
    importJobs.value = []
  }
}

async function importCsvAsSheet(file: File) {
  if (!csvMapping.value.length || csvPreviewFile.value !== file) {
    await prepareCsvMapping(file)
  }
  const text = await file.text()
  const delimiter = csvDelimiterOf(file.name)
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (!lines.length) throw new Error('CSV/TSV 为空')
  const headers = splitCsvLine(lines[0], delimiter)
  const mapping = csvMapping.value.length
    ? csvMapping.value
    : headers.map((h, i) => ({ csv: h, field: h || `col_${i + 1}` }))
  const rows = lines.slice(1).map((line) => {
    const cols = splitCsvLine(line, delimiter)
    const obj: Record<string, string> = {}
    mapping.forEach((m, i) => { obj[m.field] = cols[i] || '' })
    return obj
  })
  const node = await createKnowledgeNode(props.projectId, {
    title: file.name.replace(/\.(csv|tsv)$/i, '') || '表格',
    nodeType: 'sheet',
    parentId: props.parentId ?? null,
    spaceId: props.spaceId ?? null,
  })
  const sheetPayload = {
    fields: buildCsvSheetFields(mapping, rows),
    rows,
    fieldMapping: mapping,
  }
  await saveNodeData(props.projectId, node.id, 'sheet', sheetPayload)
  // 对齐 Base 引擎：ensureBase 后写入字段与行（失败不阻断 sheet 节点）。
  try {
    const base = await ensureBase(props.projectId, node.id, node.title)
    const tables = await listTables(props.projectId, base.id)
    let table = tables[0]
    if (!table) {
      const { createTable } = await import('../../modules/base/api')
      table = await createTable(props.projectId, base.id, node.title || 'CSV')
    }
    const existing = await listFields(props.projectId, table.id)
    const have = new Set(existing.map((f) => f.name))
    const fieldIds: Record<string, string> = {}
    for (const f of sheetPayload.fields) {
      const hit = existing.find((e) => e.name === f.name)
      if (hit) {
        fieldIds[f.id] = hit.id
        continue
      }
      if (have.has(f.name)) continue
      const created = await createField(props.projectId, table.id, { name: f.name, type: f.type || 'text' })
      fieldIds[f.id] = created.id
      have.add(f.name)
    }
    for (const row of sheetPayload.rows.slice(0, 500)) {
      const fields: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(row)) {
        const fid = fieldIds[k] || k
        fields[fid] = v
      }
      await createRecord(props.projectId, table.id, fields)
    }
  } catch (baseErr) {
    /* sheet 已落库；Base 同步失败 → 记 pending 任务便于 Resume 重建 sheet（条 37）。 */
    void createKbImportJob(props.projectId, 'csv_sheet', 1, {
      title: node.title,
      parentId: props.parentId ?? null,
      spaceId: props.spaceId ?? null,
      sheet: sheetPayload,
      nodeId: node.id,
      baseSyncError: (baseErr as Error)?.message || 'base sync failed',
      status: 'pending', done: 0, failed: 0,
    }).catch(() => undefined)
    return node
  }
  void createKbImportJob(props.projectId, 'csv_sheet', 1, {
    title: node.title,
    parentId: props.parentId ?? null,
    spaceId: props.spaceId ?? null,
    sheet: sheetPayload,
    nodeId: node.id,
    baseSynced: true,
  }).catch(() => undefined)
  return node
}

watch(csvAsSheet, async (on) => {
  if (!on) return
  const csv = items.value.find((it) => /\.csv$/i.test(it.file.name) || /\.tsv$/i.test(it.file.name))
  if (csv) await prepareCsvMapping(csv.file)
})
onMounted(() => { void refreshImportJobs() })

</script>

<template>
  <el-dialog
    :model-value="true"
    title="导入文件"
    width="720px"
    append-to-body
    destroy-on-close
    :before-close="onImportDialogBeforeClose"
    @close="emit('close')"
  >
    <el-radio-group v-model="source" size="small" class="imp-source">
      <el-radio-button value="local">本地文件</el-radio-button>
      <el-radio-button value="feishuDoc">飞书在线文档</el-radio-button>
      <el-radio-button value="feishuSpace">飞书知识空间</el-radio-button>
          <el-radio-button value="notionZip">Wiki ZIP</el-radio-button>
    </el-radio-group>

    <template v-if="source === 'local'">
      <label class="imp-csv-sheet"><input v-model="csvAsSheet" type="checkbox" /> CSV/TSV 按字段映射导入为表格节点</label>
      <div v-if="csvAsSheet && csvMapping.length" class="imp-csv-map">
        <h4>字段映射（目标字段名 + 类型；类型可改，默认按样例推断）</h4>
        <div v-for="(m, i) in csvMapping" :key="i" class="imp-csv-map__row">
          <span>{{ m.csv }}</span>
          <input v-model="m.field" type="text" aria-label="目标字段名" />
          <select v-model="m.type" aria-label="字段类型">
            <option v-for="opt in csvFieldTypeOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
        </div>
      </div>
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
            <div v-if="item.preview.columns.length" class="imp-item__map">
              字段映射提示：第 1 行作为表头（{{ item.preview.columns.slice(0, 6).join('、') }}{{ item.preview.columns.length > 6 ? '…' : '' }}）→ 在线文档 HTML 表格的 &lt;th&gt;；其后每行→&lt;td&gt;。导入后可在表格节点中再改列名。
            </div>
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

    <template v-else-if="source === 'feishuSpace'">
      <div class="imp-form">
        <div class="imp-form__label">飞书知识空间链接或 space token</div>
        <el-input v-model="feishuSpace" placeholder="https://xxx.feishu.cn/wiki/spcxxxx" />
        <div class="imp-form__hint">
          整棵目录树导入：飞书里的文件夹会在知识库中建成文件夹，文档挂在对应目录下。
        </div>
        <el-button type="primary" :loading="busy" @click="runFeishuSpace">导入知识空间</el-button>
      </div>
    </template>

    <template v-else-if="source === 'notionZip'">
      <div class="imp-form">
        <div class="imp-form__label">Notion / Outline / Wiki.js / Confluence HTML / Markdown ZIP</div>
        <div class="imp-form__hint">
          支持 Notion Markdown ZIP、Outline（含 outline.json 标题/层级）、Wiki.js（含 pages.json 路径）、Confluence「导出为 HTML」以及 Confluence 空间 entities.xml。每篇 .md/.html 建成一篇在线文档；宏/复杂附件/评论不保证还原，不是各平台一键全量迁移。
        </div>
        <el-button type="primary" :loading="busy" @click="importNotionZipFile">选择 ZIP 并导入</el-button>
      </div>
    </template>

    <div v-if="feishuFailReport.failed" class="imp-fail-report">
      <h4>飞书失败报表（{{ feishuFailReport.failed }}/{{ feishuFailReport.total }}）</h4>
      <ul>
        <li v-for="(row, i) in feishuFailReport.rows" :key="i">{{ row.title }} — {{ row.error }}</li>
      </ul>
      <button type="button" :disabled="busy" @click="retryFeishuFailures">重试失败项</button>
    </div>
    <div v-if="importJobs.length" class="imp-jobs">
      <h4>导入任务历史（关闭弹窗后可再打开继续）</h4>
      <div v-for="job in importJobs" :key="job.id" class="imp-job-row">
        <button
          type="button"
          class="imp-job"
          :disabled="!kbImportJobResumable(job.status, job.kind)"
          @click="kbImportJobResumable(job.status, job.kind) && resumeImportJob(job.id)"
        >
          {{ formatKbImportJobLine(job) }}
        </button>
        <button
          v-if="kbImportJobCancellable(job.status)"
          type="button"
          class="imp-job-cancel"
          :disabled="busy"
          @click="cancelImportJob(job.id)"
        >
          取消
        </button>
      </div>
    </div>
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
      <el-button @click="requestCloseImportDialog">{{ busy ? '后台继续' : '取消' }}</el-button>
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

.imp-csv-map__row {
  display: grid;
  grid-template-columns: minmax(80px, 1fr) minmax(100px, 1.2fr) 110px;
  gap: 8px;
  align-items: center;
  margin: 4px 0;
}
.imp-csv-map__row select {
  font-size: 12px;
  padding: 2px 4px;
}

.imp-job-row { display: flex; gap: 8px; align-items: center; margin: 4px 0; }
.imp-job-cancel { flex: none; }
</style>
