<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  reactive,
  ref,
  watch,
} from 'vue'
import { storeToRefs } from 'pinia'
import { useAuthStore } from '../stores/auth'
import { useDocumentStore } from '../stores/document'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { isBlankHtml } from '../utils/rteBlankHtml'
import { decideExternalApply } from '../utils/rteExternalApply'
import { TABLE_CELL_BG_PRESETS, TABLE_BORDER_STYLE_PRESETS } from '../extensions/rteTableCells'
import { HR_VARIANT_OPTIONS, type RteHrVariant } from '../extensions/rteHorizontalRule'
import { letterSpacingTarget } from '../extensions/letterSpacing'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  confirmLibraryDelete,
  dropLibraryAssets,
  forgetStoredMedia,
  releaseLibraryCategory,
} from '../utils/libraryDelete'
import { looksLikeHtml, escapeHtml } from '../utils/itemsHtml'
import { normalizePublishScope, publishStorageKey, readPublishSettings } from '../utils/rtePublish'
import { ensureFormulaTexIssue, formulaTexIssue, renderKatex } from '../extensions/math'
import { ensureKatex, getKatex, onKatexReady } from '../extensions/katexLoader'
import {
  collectFormIssues,
  duplicateFormNode,
  isFormNodeName,
  type FormNodeName,
} from '../extensions/forms'
import { toolbarIconMap, chartGroupIcon, IconTableRows, IconTableCols } from './rteToolbarIcons'
import { NARROW_LAYOUT_MEDIA_QUERY, resolveToolbarLayout } from '../utils/rteNarrowLayout'
import { RTE_CODE_LANGUAGES } from '../extensions/codeHighlight'
import 'highlight.js/styles/github.css'
import {
  RTE_DOC_TEMPLATES,
  RTE_DOC_TEMPLATE_GROUPS,
  getRteDocTemplate,
  sanitizeRteJsonNodes,
} from './rteDocTemplates'
import type { Component } from 'vue'
import {
  rteSlashGlyph,
  rteSlashSectionLabel,
  type RteSlashItem,
} from './rteSlashItems'
import { mentionSectionLabel } from './rteMentionItems'
import { ensureBase, listTables, listViews } from '../modules/base/api'
import {
  FEISHU_BATCH3_SHORTCUTS,
} from '../utils/rteBatch3'
import {
  FEISHU_HIGHLIGHT_COLORS,
  FEISHU_TEXT_COLORS,
} from '../utils/rtePasteClean'
import { todayIso } from '../utils/rteRound5'
import { RTE_PAGE_SIZES } from '../utils/rtePageSize'
import { applyAutoRuby } from '../utils/rteRuby'
import { loadPinyin } from '../utils/pinyinRuntime'
import { tianziCharKey } from '../extensions/rteTianziGrid'
import {
  WRITING_PAPERS,
  readWritingPaper,
  writeWritingPaper,
  type WritingPaperId,
} from '../utils/rteWritingPaper'
import { PAGE_MARGIN_PRESETS } from '../utils/rtePageMargin'
import { buildExportStats } from '../utils/rteExportStats'
import { createWordStatsClient, type WordStatsExtra } from '../utils/rteWordStatsClient'
import { focusDialogRoot, htmlEmitDelay, rememberDialogReturnFocus, restoreDialogReturnFocus } from '../utils/rteRound8'
import { normalizeLinkHref } from '../utils/rteLinkHref'
import { detectVideoEmbed } from '../utils/rteVideoEmbed'
import { detectPlatformLinkCard } from '../utils/rtePlatformLinkCard'
import {
  embedIframeSrc,
} from '../utils/rteRound6'
import { refreshLinkCard } from '../extensions/linkCard'
import {
  filterLabeledTargets,
  mentionEmptyHint,
  shortcutSearchText,
  stepMenuIndex,
  textMatchesQuery,
  togglePreviewMode,
} from '../utils/rteRound7'
import { type CalloutVariant } from '../extensions/callout'
import { markdownInlineEnabled, setMarkdownInlineEnabled } from '../extensions/rteInlineMarkdown'
import { useRteScrollMemory } from './rte/composables/useRteScrollMemory'
import { MERMAID_TEMPLATES, mermaidTemplate } from '../extensions/mermaidFlow'
import {
  BLOCK_MENU,
  blockMenuButtonLabel,
  findBlockMenuItem,
  isBlockMenuItemActive,
  visibleBlockMenuItems,
  type BlockMenuState,
} from './rte/rteBlockMenu'
import {
  colorsEqual,
  highlightColorLabel,
  isLightHighlight,
  pushRecentColor,
  textColorLabel,
  WORD_HIGHLIGHT_SOFT,
  WORD_HIGHLIGHT_VIVID,
  WORD_STANDARD_COLOR_ITEMS,
  WORD_THEME_FLAT,
} from './rte/rteColorPalette'
import {
  EMPTY_WATERMARK,
  readWatermark,
  WATERMARK_PRESETS,
  type PanelWatermark,
} from '../utils/rteWatermark'
import {
  classifyHref,
  DEFAULT_OUTBOUND_POLICY,
  externalHrefRows,
  hostAllowed,
  linkHost,
  normalizeHost,
  OUTBOUND_HOST_LIMIT,
  readOutboundPolicy,
  type OutboundPolicy,
} from '../utils/rteOutbound'
import {
  appendAudit,
  AUDIT_ACTION_LABEL,
  formatAuditTime,
  readAuditLog,
  type AuditAction,
  type AuditEvent,
} from '../utils/rteAudit'
import { INLINE_AI_MODES, inlineAiLabel, rewriteWithContext, type InlineAiMode } from '../utils/rteInlineAi'
import { orderedListContinuation, retargetList } from '../utils/rteListContinue'
import { planListRenumber } from '../utils/rteListRenumber'
import {
  FIRST_LINE_INDENT,
  LINK_BUTTON_TONES,
  safeLinkButtonHref,
  type LinkButtonTone,
} from '../utils/rtePracticalToolbar'
import { QUOTE_STYLE_OPTIONS, type QuoteStyle } from '../extensions/rteBlockquote'
import { collectCrossRefTargets } from '../extensions/crossRef'
import { deepOptimizeDocument, type OptimizeAction, type OptimizeReportLine } from '../utils/rteDeepOptimize'
import { cascadeHeadingAt, moveHeadingAt } from '../utils/rteHeadingSection'
import { syncPrintTableHeads } from '../utils/rtePrintTableHead'
import { printPageSideCss } from '../utils/rtePageChrome'
import { setGroupLayout } from '../extensions/imageGroupOps'
import { continueOrderedList, promoteTableHeader } from '../utils/rteOptimizeActions'
import {
  applyParagraphStyle,
  PARA_STYLE_OPTIONS,
  ORDERED_LIST_STYLE_OPTIONS,
  checkHeadingHierarchy,
  checkDocumentLinks,
  estimateReadingMinutes,
    loadSnippets,
  saveSnippets,
  DEFAULT_SNIPPETS,
  STATUS_CHIP_TONES,
  IMAGE_RADIUS_PRESETS,
  IMAGE_SHADOW_PRESETS,
  IMAGE_BORDER_PRESETS,
  type RteSnippet,
  type ParaStyleId as WaveParaStyleId,
} from '../utils/rteWave21'
import {
  applyCaseToSelection,
  copySelectionOrDocAsMarkdown,
  speakText,
  readSpeakResume,
  stopSpeak,
  collectFootnotes,
  renumberFootnotes,
  jumpToPos,
  renumberCaptions,
  RTE_ZOOM_PRESETS,
  type CaseMode,
} from './rteWave20'
import { matchingFootnote } from '../extensions/footnote'
import { TEXT_MENU_ITEMS, TEXT_TIDY_ACTIONS } from '../utils/rteTextTidy'
import { applyTextTidy } from '../utils/rteTextPlay'
import { countWordParts, countWords, extraWordParts, normalizeHtml, toEditorContent } from '../utils/rteContent'
import { editorIsComposing } from '../extensions/rteTypingFastPath'
import { reportHydration } from '../utils/rtePerfSession'
import { createExternalContentGuard } from '../utils/rteExternalContent'
import { getToken } from '../api/http'
import { uploadMediaFile } from '../api/mediaUpload'
import { attachmentInsertHref, rteAttachmentUploadReject } from '../utils/rteAttachment'
import { imageReplaceSrc } from '../utils/rteImageCrop'
import { imageDisplayWidthPatch } from '../utils/rteImageLayout'
import { DOMSerializer } from '@tiptap/pm/model'
import { htmlWithSuggestionsAccepted } from '../utils/rteSuggestions'
import { composePrintBody } from '../utils/rtePrintBody'
import { glossaryTerms, linkGlossary } from '../utils/rteGlossary'
import { buildExportHtmlWithCharts } from '../utils/rteExportChartSnapshots'
import { rewritePrintMediaSrc } from '../utils/rtePrintMedia'
import { useCommentThreads } from './rte/composables/useCommentThreads'
import { useSuggestionMode } from './rte/composables/useSuggestionMode'
import { RTE_CTX, type RteEditorEmit, type RteEditorProps } from './rte/context'
import { provideRteBindings } from './rte/bindings'
import RteToolbar from './rte/RteToolbar.vue'
import RteDocumentBody from './rte/RteDocumentBody.vue'
import RtePortals from './rte/RtePortals.vue'
import { bindAskMore, useAskDialog } from './rte/composables/useAskDialog'
import { useRtePageLayout } from './rte/composables/useRtePageLayout'
import { usePageChrome } from './rte/composables/usePageChrome'
import { EMPTY_PAGE_CHROME, PAGE_NUMBER_OPTIONS, normalizePageChrome, type PanelPageChrome } from '../utils/rtePageChrome'
import type { PanelSettingsBridge } from '../utils/rtePanelSettings'
import {
  pageSetupDraftDirty,
  pageSetupDraftOf,
  resolvePageSetupDraft,
  type PageSetupDraft,
  type PageSetupSnap,
} from '../utils/rtePageSetupDraft'
import { readRteViewPref, writeRteViewPref } from '../utils/rteViewPrefs'
import {
  EDITOR_FRAME_COLORS,
  EDITOR_FRAME_STYLES,
  EDITOR_FRAME_WIDTHS,
  editorFrame,
  editorFrameStyleVars,
  setEditorFrame,
} from '../utils/rteEditorFrame'
import { readHeadingAutoNum } from '../utils/rteHeadingAutoNum'
import {
  readSessionRevisions,
  resolveRevisionHostMode,
  revisionHostNote,
  writeSessionRevisions,
} from '../utils/rteRevisionHost'
import { DOC_PAYLOAD_TOO_LARGE_MESSAGE } from '../utils/docPayloadLimits'
import { rewriteUnknownBlocksForSchema } from '../utils/rteUnknownBlocks'
import {
  createHydrationPlanner,
  LONG_DOC_BLOCK_THRESHOLD,
  LONG_DOC_CHUNK_BLOCKS,
} from '../utils/rteLongDoc'
import { DOMParser as ProseMirrorDOMParser } from '@tiptap/pm/model'
import { clearEditorFormat } from '../utils/rteClearFormat'
import { maskShouldDismiss } from '../utils/rteDialogMask'
import { useToolbarGroups } from './rte/composables/useToolbarGroups'
import {
  buildToolbarGroups,
  bumpToolbarUndoEpoch,
  COMPACT_PRIMARY_KEY_SET,
} from '../utils/rteToolbarGroups'
import { fontSizeCaption, pushRecentValue, recentOptions, zoomToolTitle } from '../utils/rteToolbarOptimize'
import { useFindReplace } from './rte/composables/useFindReplace'
import { useExport } from './rte/composables/useExport'
import { useImport } from './rte/composables/useImport'
import { useMediaLibrary } from './rte/composables/useMediaLibrary'
import { useTableOps } from './rte/composables/useTableOps'
import { useSlashMenu } from './rte/composables/useSlashMenu'
import { useMentionMenu } from './rte/composables/useMentionMenu'
import { useFloatMenus } from './rte/composables/useFloatMenus'
import { useOverlayStack } from './rte/composables/useOverlayStack'
import { useViewMode } from './rte/composables/useViewMode'
import { useBlockHandle } from './rte/composables/useBlockHandle'
import { useSelectionBubble } from './rte/composables/useSelectionBubble'
import {
  applyFontFamilyToSelection,
  applyFontSizeToSelection,
  applyTextAlignToSelection,
} from './rte/selectionFormat'
import { useImageTools } from './rte/composables/useImageTools'
import { useDocChrome } from './rte/composables/useDocChrome'
import { useRteExtensions } from './rte/composables/useRteExtensions'
import { useRteCommandLayer } from './rte/composables/useRteCommandLayer'
import RteCommandPalette from './rte/RteCommandPalette.vue'
import RteShortcutsPanel from './rte/RteShortcutsPanel.vue'
import RteMultiSelectBar from './rte/RteMultiSelectBar.vue'
import RteMarkdownPreview from './rte/RteMarkdownPreview.vue'
import { useDirectoryPeople } from './rte/composables/useDirectoryPeople'
import { useKnowledgeDocs } from './rte/composables/useKnowledgeDocs'
import { useCrossDoc } from './rte/composables/useCrossDoc'
import type { DirectoryPermission } from '../utils/rteDirectory'
import { RTE_EMOJI_CATEGORIES } from '../utils/rteEmojiList'
import { RTE_SPECIAL_CHAR_CATEGORIES } from '../utils/rteSpecialChars'
import {
  ECHARTS_CHART_TYPES,
  ECHARTS_MAX_PER_DOCUMENT,
  buildEchartsTemplateOption,
  buildTemplateOption,
  serializeEchartsOption,
  type EchartsChartType,
  type EchartsTableData,
} from '../utils/rteEchartsOption'
import {
  ECHARTS_CATEGORIES,
  ECHARTS_TEMPLATES,
  findEchartsTemplate,
} from '../utils/echarts/templates'
import { CHART_GROUPS } from '../utils/echarts/chartGroups'
import {
  RTE_AFTER_EXPORT_EVENT,
  RTE_BEFORE_EXPORT_EVENT,
} from '../extensions/echartsBlock'
import { useChartPanelBridge } from './rte/chart-panel/useChartPanelBridge'
import ChartPanel from './rte/chart-panel/ChartPanel.vue'
import ColumnsPanel from './rte/ColumnsPanel.vue'

const props = withDefaults(
  defineProps<{
    modelValue: string
    title?: string
    showTitle?: boolean
    placeholder?: string
    compact?: boolean
    /**
     * 最大化时为 true：主栏 + 高级工具第二行。
     * false：飞书式主栏（可横向滚动）+「更多」，避免撑高画布面板。
     */
    expanded?: boolean
    showBottomBar?: boolean
    showPublishActions?: boolean
    showMarkdownHint?: boolean
    /** 与最大化 key / 相关资料 panelId 对齐，页面大小写入画布 JSON。 */
    panelId?: string
    /**
     * 页面设置（大小 / 页边距 / 页眉页脚）的读写源。
     * 不传时回落到 documentStore（画布页）；知识库文档页传自己的桥，
     * 把设置写进文档自身的 current_data，否则设置会被静默丢弃。
     */
    panelSettings?: PanelSettingsBridge | null
    /** 知识库项目 id：提供后 @ 菜单可 @ 当前项目知识库里的文档。 */
    knowledgeProjectId?: string
    /**
     * 正文协同用的 Y.Doc。传入后走 @tiptap/extension-collaboration，
     * 从第一天携带 A1 的 data-block-id。不传时保持单人编辑与原保存路径。
     */
    collabDocument?: import('yjs').Doc | null
    /** 协同光标用的 awareness provider（Y.Doc 已接同一条 Hertz 通道）。 */
    collabProvider?: { awareness: unknown } | null
    /** 本地协作者名称与配色；用于 CollaborationCaret，不会在本地再画自己的光标。 */
    collabUser?: { name: string; color: string } | null
    /** 为 false 时编辑器不可写（协同浏览者进房后强制只读）。默认 true。 */
    editable?: boolean
    /**
     * 是否按「纸张」排版（默认 true，A4 + 窄边距）。
     * 画布里嵌入的紧凑区块传 false：正文按内容流式排版，不再撑出 A4 纸张高度，
     * 也不会把页面大小写回文档。最大化/独立文档仍走默认的纸张视图。
     */
    pageSheet?: boolean
    /**
     * 阅读位置记忆的作用域（如 doc:xxx）。
     * 传了才会记住滚动位置并在下次打开时回到原处；不传（画布内嵌面板等）不记忆。
     */
    scrollMemoryKey?: string
    /**
     * 编辑器所属的文档 id。用于判断「画布 store 当前托管的文档」是不是本文档，
     * 避免把正文版本写进别的文档。
     */
    documentId?: string
    /**
     * 正文版本的存放位置：document = 写进文档 JSON（画布）；session = 只存本次会话。
     * 知识库文档页不是画布 JSON 的宿主，需要显式声明 session。
     */
    revisionHostScope?: 'document' | 'session'
    /**
     * 命令注册表的作用域（清单 v6 #1）。
     * 文档页传 'document'；画布内嵌区块传 'canvas'；多维表格单元格传 'sheet'。
     * 同一张命令表按作用域筛选，各宿主共用命令与键位定义。
     */
    commandScope?: 'document' | 'canvas' | 'sheet'
  }>(),
  {
    title: '',
    showTitle: false,
    placeholder: '输入「/」快速插入内容',
    compact: false,
    expanded: false,
    showBottomBar: true,
    showPublishActions: false,
    showMarkdownHint: true,
    panelId: '',
    panelSettings: null,
    knowledgeProjectId: '',
    pageSheet: true,
    scrollMemoryKey: '',
    editable: true,
    documentId: '',
    revisionHostScope: 'document',
    commandScope: 'document',
  },
)

const emit = defineEmits<{
  'update:modelValue': [html: string]
  'update:title': [title: string]
  focus: []
  blur: []
  /**
   * 编辑器**真正可编辑**——宿主用来打「可编辑」关键路径指标点。
   *
   * 注意：分片挂载期间编辑器是只读的（`setEditable(false)`），
   * 所以这个事件在**挂载完成**之后才发，不是编辑器实例建成时。
   */
  ready: []
  /** 超长文档分片挂载进度（清单 v6 #82）。 */
  hydration: [state: { done: number; total: number; finished: boolean }]
}>()

const localTitle = ref(props.title ?? '')
const rteRootEl = ref<HTMLElement | null>(null)
/**
 * 阅读位置记忆：同一篇文档下次打开回到上次滚动的地方。
 * 作用域由外部传入（doc:xxx），不传就不记忆。
 */
const scrollMemoryScope = computed(() => props.scrollMemoryKey || '')
useRteScrollMemory({ rootEl: rteRootEl, scope: scrollMemoryScope })
watch(
  () => props.title,
  (v) => {
    if (v !== localTitle.value) localTitle.value = v ?? ''
  },
)

function onTitleInput(event: Event) {
  const v = (event.target as HTMLInputElement).value.slice(0, 100)
  localTitle.value = v
  emit('update:title', v)
}

/** 表格菜单状态（须在 useEditor 之前声明，供 contextmenu 回调闭包使用） */
const {
  tableMenuOpen,
  tableOpsSheetOpen,
  tableCtx,
  closeTableCtx,
  openTableContextMenu,
  tableHeaderSticky,
  tableColSticky,
  copyCurrentTable,
  promptTableRowFilter,
  reapplyTableFilter,
  setTableCellBg,
  setTableCellBorderColor,
  setTableCellBorderStyle,
  tableDialogOpen,
  tableQuickOpen,
  tableQuickHover,
  tableQuickCells,
  tableRows,
  tableCols,
  tableSizeHint,
  tableGridHover,
  TABLE_GRID_MAX_ROWS,
  TABLE_GRID_MAX_COLS,
  onTableGridHover,
  onTableGridLeave,
  pickTableGridSize,
  openTableDialog,
  closeTableDialog,
  onTableDialogMask,
  onTableRowsInput,
  onTableColsInput,
  stepTableRows,
  stepTableCols,
  confirmInsertTable,
  isInTable,
  closeTableMenu,
  insertQuickTable,
  onTableQuickKeydown,
  closeTableOpsSheet,
  tableAddRowBefore,
  tableAddRowAfter,
  tableAddColBefore,
  tableAddColAfter,
  tableOpItems,
  tableInsertCounts,
  normalizeTableInsertCount,
  rememberTableInsertSelection,
  onTableToolClick,
  onTableToolbarButtonClick,
} = useTableOps({
  editor: () => editor,
  viewMode: () => viewMode,
  moreOpen: () => moreOpen,
  headingOpen: () => headingOpen,
  listOpen: () => listOpen,
  formOpen: () => formOpen,
  colorOpen: () => colorOpen,
  highlightOpen: () => highlightOpen,
  alignOpen: () => alignOpen,
  closeImportMenu: () => {
    closeImportMenu()
  },
  closeExportMenu: () => {
    closeExportMenu()
  },
  closeFontMenus: () => {
    closeFontMenus()
  },
  focusOpenDialog: () => {
    focusOpenDialog()
  },
  onOpened: () => noteDialogOpened(),
  onClosed: () => noteDialogClosed(),
  announceRte: (msg) => {
    announceRte(msg)
  },
  rteToast: (type, message) => {
    rteToast(type, message)
  },
  openRtePrompt: (opts) => openRtePrompt(opts),
})

/** —— Slash「/」命令菜单状态（须在 useEditor 前声明，供 Suggestion 闭包） —— */
const {
  slashOpen,
  slashItems,
  slashIndex,
  slashQuery,
  slashMenuStyle,
  slashMenuEl,
  slashUi,
  pickSlashItem,
} = useSlashMenu({
  editor: () => editor,
  applySlashCommandItem,
})
void slashMenuEl

/** —— @提及建议菜单（与 Slash 同定位模式；候选见 rteMentionItems） —— */
const {
  mentionOpen,
  mentionItems,
  mentionIndex,
  mentionQuery,
  mentionMenuStyle,
  mentionMenuEl,
  mentionUi,
  pickMentionItem,
} = useMentionMenu({
  editor: () => editor,
})
void mentionMenuEl

/**
 * 组织通讯录里的真人。
 * - 数据来自 api/directory.listDirectoryUsers（后端 /directory/users，真实用户）。
 * - 接口失败时没有候选人，@ 菜单显示「通讯录加载失败，请稍后重试」。
 * - 权限钩子：画布 JSON 的 mentionPermissionByPanelId，按面板决定谁能被 @。
 */
const mentionPermission = computed<DirectoryPermission | null>(() =>
  props.panelId ? documentStore.getPanelMentionPermission(props.panelId) : null,
)
const directoryPeople = useDirectoryPeople({
  editor: () => editor,
  permission: () => mentionPermission.value,
})
const knowledgeDocs = useKnowledgeDocs(() => props.knowledgeProjectId)

/**
 * 多维表格节点 → 文档内嵌 Base 视图块的引用参数。
 * ensureBase 会复用已有 Base（同一知识库节点），不会重复建表。
 */
async function resolveBaseEmbed(nodeId: string) {
  const pid = props.knowledgeProjectId
  if (!pid || !nodeId) return null
  try {
    const base = await ensureBase(pid, nodeId)
    const tables = await listTables(pid, base.id)
    const table = tables[0]
    if (!table) return null
    const views = await listViews(pid, table.id)
    const view = views.find((item) => item.isDefault) ?? views[0]
    return {
      projectId: pid,
      baseId: base.id,
      tableId: table.id,
      viewId: view?.id ?? '',
      nodeId,
      title: table.name,
    }
  } catch {
    return null
  }
}

/** —— 大纲右键菜单 —— */
const outlineMenuOpen = ref(false)
const outlineMenuIndex = ref(-1)
const outlineMenuStyle = ref<Record<string, string>>({ position: 'fixed', left: '0px', top: '0px' })

/** 点别处时收起大纲右键菜单 */
function onDocPointerDownOutlineMenu(event: PointerEvent) {
  if (!outlineMenuOpen.value) return
  const t = event.target as HTMLElement | null
  if (t?.closest?.('.rte-outline-item')) return
  if (t?.closest?.('.rte-outline-menu')) return
  closeOutlineMenu()
}

function openOutlineMenu(index: number, event: MouseEvent) {
  outlineMenuIndex.value = index
  outlineMenuOpen.value = true
  outlineMenuStyle.value = {
    position: 'fixed',
    left: `${Math.max(8, event.clientX)}px`,
    top: `${Math.max(8, event.clientY)}px`,
  }
}

function closeOutlineMenu() {
  outlineMenuOpen.value = false
  outlineMenuIndex.value = -1
}

/** 大纲里当前右键的那一项 */
function outlineMenuItem() {
  const idx = outlineMenuIndex.value
  if (idx < 0) return null
  return outlineHeadings.value[idx] || null
}

function outlineMenuJump() {
  const item = outlineMenuItem()
  closeOutlineMenu()
  if (item) jumpToOutlineHeading(item)
}

function outlineMenuCascade(delta: 1 | -1) {
  const item = outlineMenuItem()
  closeOutlineMenu()
  const ed = editor.value
  if (!item || !ed) return
  if (!cascadeHeadingAt(ed, item.pos, delta)) ElMessage.info('这一级不能再调')
}

function outlineMenuMove(dir: -1 | 1) {
  const item = outlineMenuItem()
  closeOutlineMenu()
  const ed = editor.value
  if (!item || !ed) return
  if (!moveHeadingAt(ed, item.pos, dir)) {
    ElMessage.info(dir < 0 ? '这一节已经在最上面' : '这一节已经在最下面')
  }
}

async function outlineMenuCopyTitle() {
  const item = outlineMenuItem()
  closeOutlineMenu()
  if (!item) return
  try {
    await navigator.clipboard.writeText(item.text)
    ElMessage.success('已复制标题')
  } catch {
    ElMessage.error('复制失败，请手动复制')
  }
}

async function outlineMenuCopyLink() {
  const item = outlineMenuItem()
  closeOutlineMenu()
  if (!item) return
  const docId = document_id.value || ''
  const panel = props.panelId || ''
  const href = `#/canvas/${encodeURIComponent(docId)}${
    panel ? `?panel=${encodeURIComponent(panel)}` : ''
  }#${encodeURIComponent(item.text)}`
  try {
    await navigator.clipboard.writeText(href)
    ElMessage.success('已复制标题链接')
  } catch {
    ElMessage.error('复制失败，请手动复制')
  }
}

/** —— 页面设置面板（页面大小 / 页边距 / 页眉 / 页脚 / 页码） —— */
const pageSetupOpen = ref(false)

/** —— @ 提及权限面板 —— */
const directoryLoading = computed(() => directoryPeople.directoryLoading.value)
const directoryError = computed(() => directoryPeople.directoryError.value)
const mentionPermOpen = ref(false)
const mentionPermDepartments = ref<string[]>([])
const mentionPermRoles = ref<string[]>([])

/** 通讯录里出现过的部门 / 角色，作为勾选清单。 */
const directoryDepartments = computed(() => {
  const set = new Set<string>()
  for (const u of directoryPeople.directoryUsers.value) {
    const dept = String(u.department || '').trim()
    if (dept) set.add(dept)
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh'))
})
const directoryRoles = computed(() => {
  const set = new Set<string>()
  for (const u of directoryPeople.directoryUsers.value) {
    const role = String(u.role || '').trim()
    if (role) set.add(role)
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh'))
})

function openMentionPermission() {
  const perm = mentionPermission.value
  mentionPermDepartments.value = [...(perm?.allowedDepartments || [])]
  mentionPermRoles.value = [...(perm?.allowedRoles || [])]
  mentionPermOpen.value = true
  void directoryPeople.loadDirectoryUsers()
}

function toggleMentionPermValue(list: string[], value: string) {
  const at = list.indexOf(value)
  if (at < 0) list.push(value)
  else list.splice(at, 1)
}

function saveMentionPermission() {
  const panelId = props.panelId
  if (!panelId) {
    ElMessage.warning('当前面板没有 id，无法保存 @ 权限')
    mentionPermOpen.value = false
    return
  }
  const departments = mentionPermDepartments.value.filter(Boolean)
  const roles = mentionPermRoles.value.filter(Boolean)
  const permission: DirectoryPermission | null =
    departments.length || roles.length
      ? {
          allowedDepartments: departments.length ? departments : undefined,
          allowedRoles: roles.length ? roles : undefined,
        }
      : null
  documentStore.setPanelMentionPermission(panelId, permission)
  mentionPermOpen.value = false
  ElMessage.success(permission ? '已保存 @ 提及权限' : '已恢复默认可提及所有人')
}

function resetMentionPermission() {
  mentionPermDepartments.value = []
  mentionPermRoles.value = []
}

/** 粘贴为纯文本（工具栏开关；影响后续粘贴） */
type PasteFormatMode = 'keep' | 'plain' | 'markdown'
const PASTE_FORMAT_KEY = 'rte-paste-format'
function readPasteFormat(): PasteFormatMode {
  try {
    const saved = localStorage.getItem(PASTE_FORMAT_KEY)
    if (saved === 'plain' || saved === 'markdown' || saved === 'keep') return saved
  } catch {
    /* 隐私模式 */
  }
  return 'keep'
}
const pasteFormatMode = ref<PasteFormatMode>(readPasteFormat())
const taskOpenOnly = ref(false)
const printLinkUrls = ref(false)
const printHideComments = ref(false)
const printSelectionOnly = ref(false)
const printCaptionToc = ref(false)
const printBaseHtml = ref('')
const printSelectionHtml = ref('')
const pastePlainTextMode = computed(() => pasteFormatMode.value === 'plain')
/** 浏览器拼写检查（默认关；可工具栏开启） */
const spellcheckEnabled = ref(false)
/** 打印预览浮层 */
const printPreviewOpen = ref(false)
const printPreviewHtml = ref('')

/** 统一自定义询问弹层（替代 window.prompt / confirm）。moreOpen 在工具栏状态处声明，这里先留钩子。 */
const askMoreCloser = { close: () => {} }
const {
  askOpen,
  askKind,
  askTitle,
  askMessage,
  askPlaceholder,
  askValue,
  askConfirmLabel,
  askCancelLabel,
  askMaxlength,
  askInputRef,
  closeAskDialog,
  onAskMask,
  openRtePrompt,
  openRteConfirm,
} = useAskDialog({
  closeMore: () => askMoreCloser.close(),
  onOpened: () => noteDialogOpened(),
  onClosed: () => noteDialogClosed(),
})
void askInputRef

/** 链接卡片专用弹层 */
const linkCardDialogOpen = ref(false)
const linkCardHref = ref('https://')
const linkCardMode = ref<'card' | 'iframe'>('card')

function openLinkCardDialog() {
  linkCardHref.value = 'https://'
  linkCardMode.value = 'card'
  linkCardDialogOpen.value = true
  moreOpen.value = false
}

function closeLinkCardDialog() {
  linkCardDialogOpen.value = false
}

function confirmLinkCardDialog() {
  const href = linkCardHref.value.trim()
  if (!href) {
    ElMessage.warning('请输入网页链接')
    return
  }
  let mode = linkCardMode.value
  if (mode === 'iframe' && !embedIframeSrc(href)) {
    ElMessage.warning('该地址不在嵌入白名单，已改为链接卡片')
    mode = 'card'
  }
  const ok = editor.value?.chain().focus().insertLinkCard({ href, mode }).run()
  if (!ok) ElMessage.warning('链接无效（仅支持 http/https）')
  else {
    ElMessage.success(mode === 'iframe' ? '已插入嵌入' : '已插入链接卡片')
    const ed = editor.value
    if (ed && mode === 'card') {
      void refreshLinkCard(ed, href).then((status) => {
        if (status === 'failed') ElMessage.warning('没有取到网页标题，可以在卡片上重新获取')
      })
    }
  }
  closeLinkCardDialog()
}
/** 视图：缩放 / 专注 / 暗色 / 纸张参考线 */
const editorZoom = ref(1)
const focusMode = ref(false)
const darkEditor = ref(false)
const paperGuide = ref(false)
const immersiveFullscreen = ref(false)
const writingPaper = ref<WritingPaperId>(readWritingPaper(props.panelId))

function setWritingPaper(id: string) {
  const next = WRITING_PAPERS.some((item) => item.id === id) ? (id as WritingPaperId) : ''
  writingPaper.value = next
  writeWritingPaper(props.panelId, next)
}
let applyingViewPref = false

function applyStoredViewPref(panelId: string | undefined) {
  applyingViewPref = true
  const pref = readRteViewPref(typeof localStorage === 'undefined' ? null : localStorage, panelId)
  tableHeaderSticky.value = pref.sticky
  tableColSticky.value = pref.stickyCol
  darkEditor.value = pref.dark
  editorZoom.value = pref.zoom
  focusMode.value = pref.focus
  paperGuide.value = pref.guide
  immersiveFullscreen.value = pref.immersive
  applyingViewPref = false
}

watch(() => props.panelId, (id) => applyStoredViewPref(id), { immediate: true })

watch([tableHeaderSticky, tableColSticky, darkEditor, editorZoom, focusMode, paperGuide, immersiveFullscreen], () => {
  if (applyingViewPref || !props.panelId) return
  writeRteViewPref(typeof localStorage === 'undefined' ? null : localStorage, props.panelId, {
    sticky: tableHeaderSticky.value,
    stickyCol: tableColSticky.value,
    dark: darkEditor.value,
    zoom: editorZoom.value,
    focus: focusMode.value,
    guide: paperGuide.value,
    immersive: immersiveFullscreen.value,
  })
})
const sensitiveOn = ref(false)
const revisionOn = ref(false)
const footnotePanelOpen = ref(false)
const caseMenuOpen = ref(false)
const zoomMenuOpen = ref(false)
const viewExtrasOpen = ref(false)
/** Wave21 */
const headingAutoNumber = ref(false)
const paraStyleOpen = ref(false)
const listStyleOpen = ref(false)
const wave21ReportOpen = ref(false)
const wave21ReportTitle = ref('')
const wave21ReportLines = ref<OptimizeReportLine[]>([])
const snippetDialogOpen = ref(false)
const snippetList = ref<RteSnippet[]>(loadSnippets())
const snippetEditing = ref<RteSnippet | null>(null)
const snippetTitle = ref('')
const snippetBody = ref('')
const xrefDialogOpen = ref(false)
const xrefTargets = ref<ReturnType<typeof collectCrossRefTargets>>([])
const xrefQuery = ref('')
const xrefIndex = ref(0)
const filteredXrefTargets = computed(() => filterLabeledTargets(xrefTargets.value, xrefQuery.value))
watch(xrefQuery, () => {
  xrefIndex.value = 0
})
const readTimeDialogOpen = ref(false)
const imageCompressOnInsert = ref(true)
/** 格式刷：复制选区 marks + 块级缩进/段距；sticky 可连续刷 */
type FormatPainterBlock = {
  indent?: number
  marginTop?: string | null
  marginBottom?: string | null
  textIndent?: string | null
  dir?: 'ltr' | 'rtl' | null
  textAlign?: string | null
  lineHeight?: string | null
  headingLevel?: number | null
  nodeType?: 'paragraph' | 'heading' | null
}
const formatPainter = ref<{
  marks: Array<{ type: string; attrs: Record<string, unknown> }>
  block: FormatPainterBlock | null
  sticky: boolean
} | null>(null)
const formatPainterArmed = computed(() => !!formatPainter.value)
let formatPainterSkipSelection = false
let formatPainterClickTimer: ReturnType<typeof setTimeout> | null = null

const emojiOpen = ref(false)
const emojiTabId = ref(RTE_EMOJI_CATEGORIES[0]?.id ?? 'frequent')
const specialCharsOpen = ref(false)
const specialCharTabId = ref(RTE_SPECIAL_CHAR_CATEGORIES[0]?.id ?? 'punct')
const columnsOpen = ref(false)
const spacingOpen = ref(false)
/** 段距改完后让工具栏重新读当前段落的值。 */
const spacingTick = ref(0)
function bumpSpacing() {
  spacingTick.value += 1
}
const wordStatsOpen = ref(false)
const wordCountDockOpen = ref(false)

function toggleWordCountDock() {
  wordCountDockOpen.value = !wordCountDockOpen.value
}
const shortcutsOpen = ref(false)
const calloutOpen = ref(false)
const moreCalloutOpen = ref(false)
const outlineOpen = ref(false)

const activeEmojiCategory = computed(() => {
  return RTE_EMOJI_CATEGORIES.find((c) => c.id === emojiTabId.value) ?? RTE_EMOJI_CATEGORIES[0]
})
const activeEmojiList = computed(() => {
  return activeEmojiCategory.value?.emojis ?? []
})
const isLargeEmojiTab = computed(() => !!activeEmojiCategory.value?.large)
const isKaomojiTab = computed(() => !!activeEmojiCategory.value?.kaomoji)
const activeSpecialCharList = computed(() => {
  const cat = RTE_SPECIAL_CHAR_CATEGORIES.find((c) => c.id === specialCharTabId.value)
  return cat?.chars ?? RTE_SPECIAL_CHAR_CATEGORIES[0]?.chars ?? []
})

const editorReady = ref(false)
const editorBootError = ref('')

/** 粘贴清洗：去掉脚本、Office 垃圾和危险协议，保留段落/列表/标题/链接/表格等结构。 */

const auth = useAuthStore()
const documentStore = useDocumentStore()
const { saving, dirty, conflict, document_id, current_data, payloadTooLarge } = storeToRefs(documentStore)
const toolbarUndoBridge = {
  disarm() {},
  isNewer(_stamp: number) {
    return false
  },
}
const pageChrome = ref<PanelPageChrome>({ ...EMPTY_PAGE_CHROME })
const watermark = ref<PanelWatermark>({ ...EMPTY_WATERMARK })
const outboundPolicy = ref<OutboundPolicy>({ confirmExternal: true, hosts: [] })
const auditLog = ref<AuditEvent[]>([])
const governOpen = ref(false)
const governTab = ref<'watermark' | 'outbound' | 'audit' | 'ai'>('watermark')
const watermarkDraft = ref('')
const outboundHostsDraft = ref('')
const externalLinkRows = ref<Array<{ href: string; host: string }>>([])
const {
  pageChromeActive,
  screenPageLabel,
  screenHeader,
  screenFooter,
  previewPageLabel,
  setPageHeader,
  setPageHeaderEven,
  setPageFooterEven,
  setPageGutter,
  setPageFooter,
  setPageNumber,
  replacePageChrome,
  scheduleMeasure,
  presentOpen,
  presentUnit,
  presentIndex,
  presentSlides,
  presentRoot,
  openPresent,
  closePresent,
  stepPresent,
  setPresentUnit,
  onPresentStageClick,
} = usePageChrome({
  pageChrome,
  panelId: () => props.panelId,
  chromeMap: () =>
    props.panelSettings?.chromeMap() ?? current_data.value?.pageChromeByPanelId,
  setPanelPageChrome: (panelId, chrome) =>
    props.panelSettings
      ? props.panelSettings.setChrome(panelId, chrome)
      : documentStore.setPanelPageChrome(panelId, chrome),
  viewMode: () => viewMode.value,
  editor: () => editor.value,
  rootEl: rteRootEl,
  pageSize: () => pageSize.value,
  margin: () => pageScreenMargin.value,
  announce: (message) => announceRte(message),
})
const {
  pageSize,
  pageSizeMeta,
  pageSheetEnabled,
  renderPaper,
  pageMargin,
  pageScreenMargin,
  pageSheetStyle,
  printPreviewMarginStyle,
  printPreviewPaperStyle,
  applyPrintPageStyle,
  undoPageMargin,
  setMarginPreset,
  replacePageMargin,
  setMarginSide,
  setPageSize,
  marginUndoArmed,
  marginUndoStamp,
  disarmMarginUndo,
} = useRtePageLayout({
  panelId: () => props.panelId,
  pageSizeMap: () => props.panelSettings?.pageSizeMap() ?? current_data.value?.pageSizeByPanelId,
  pageMarginMap: () => props.panelSettings?.pageMarginMap() ?? current_data.value?.pageMarginByPanelId,
  setPanelPageSize: (panelId, size) =>
    props.panelSettings
      ? props.panelSettings.setPageSize(panelId, size)
      : documentStore.setPanelPageSize(panelId, size),
  setPanelPageMargin: (panelId, margin, paper) =>
    props.panelSettings
      ? props.panelSettings.setPageMargin(panelId, margin, paper)
      : documentStore.setPanelPageMargin(panelId, margin, paper),
  viewMode: () => viewMode.value,
  closePageMenus: () => {
    viewExtrasOpen.value = false
    moreOpen.value = false
  },
  announce: (message) => announceRte(message),
  disarmToolbarUndo: () => toolbarUndoBridge.disarm(),
  toolbarUndoIsNewer: (stamp) => toolbarUndoBridge.isNewer(stamp),
  chrome: () => pageChrome.value,
  pageSheet: () => props.pageSheet,
})

const pageSetupDraft = ref<PageSetupDraft | null>(null)
const pageSetupBase = ref<PageSetupDraft | null>(null)
const pageSetupUndo = ref<PageSetupSnap | null>(null)
const pageSetupRedo = ref<PageSetupSnap | null>(null)
let pageSetupUndoStamp = 0

function currentPageSetupSnap(): PageSetupSnap {
  return {
    size: pageSize.value,
    margin: { ...pageMargin.value },
    chrome: { ...pageChrome.value },
  }
}

function disarmPageSetupUndo() {
  pageSetupUndo.value = null
  pageSetupRedo.value = null
}

function applyPageSetupSnap(snap: PageSetupSnap) {
  if (snap.size !== pageSize.value) setPageSize(snap.size)
  if (
    snap.margin.preset !== pageMargin.value.preset ||
    snap.margin.top !== pageMargin.value.top ||
    snap.margin.right !== pageMargin.value.right ||
    snap.margin.bottom !== pageMargin.value.bottom ||
    snap.margin.left !== pageMargin.value.left
  ) {
    replacePageMargin({ ...snap.margin })
  }
  const chrome = snap.chrome
  if (
    chrome.header !== pageChrome.value.header ||
    chrome.footer !== pageChrome.value.footer ||
    chrome.pageNumber !== pageChrome.value.pageNumber
  ) {
    replacePageChrome(normalizePageChrome(chrome))
  }
}

function pageSetupHistoryBlocked(): boolean {
  if (marginUndoArmed() && marginUndoStamp() > pageSetupUndoStamp) return true
  return toolbarUndoBridge.isNewer(pageSetupUndoStamp)
}

function undoPageSetup(): boolean {
  const prev = pageSetupUndo.value
  if (!prev || pageSetupHistoryBlocked()) return false
  pageSetupRedo.value = currentPageSetupSnap()
  pageSetupUndo.value = null
  applyPageSetupSnap(prev)
  return true
}

function redoPageSetup(): boolean {
  const next = pageSetupRedo.value
  if (!next || pageSetupHistoryBlocked()) return false
  pageSetupUndo.value = currentPageSetupSnap()
  pageSetupRedo.value = null
  applyPageSetupSnap(next)
  return true
}

function openPageSetup() {
  const snap = currentPageSetupSnap()
  const draft = pageSetupDraftOf(snap)
  pageSetupDraft.value = draft
  pageSetupBase.value = { ...draft }
  pageSetupOpen.value = true
  noteDialogOpened()
}

function closePageSetup() {
  pageSetupOpen.value = false
  pageSetupDraft.value = null
  pageSetupBase.value = null
  noteDialogClosed()
}

function onPageSetupMask() {
  const draft = pageSetupDraft.value
  const base = pageSetupBase.value
  const dirty = !!draft && !!base && pageSetupDraftDirty(base, draft)
  if (!maskShouldDismiss({ dirty, filePickActive: false })) return
  closePageSetup()
}

function confirmPageSetup() {
  const draft = pageSetupDraft.value
  if (!draft) return
  const current = currentPageSetupSnap()
  const next = resolvePageSetupDraft(current, draft)
  if (next) {
    pageSetupUndo.value = current
    pageSetupRedo.value = null
    pageSetupUndoStamp = bumpToolbarUndoEpoch()
    toolbarUndoBridge.disarm()
    applyPageSetupSnap(next)
  }
  closePageSetup()
}

/**
 * 规划超长文档的分片（清单 v6 #82）。
 *
 * 只做一次规划，返回「应该立刻交给编辑器的首片」。
 * 其余片放进 `hydrationChunks`，由 `startHydration` 在空闲时逐片追加。
 *
 * ## 两处入口都要用它
 *
 * 文档正文有两条到达路径，**两条都要分片**，否则等于没优化：
 * 1. **同步**：`props.modelValue` 在挂载时就有值（协同 / 已缓存的场景）；
 * 2. **异步**：编辑器先以空内容挂载，正文随后通过 `modelValue` watch 到达
 *    （知识库文档的实际路径 —— 之前只处理了第 1 条，所以大文档照样一次解析全文）。
 */
/**
 * 分片规划器（纯逻辑在 `utils/rteLongDoc.createHydrationPlanner`，有单测兜着）。
 *
 * 关键点：**空内容不算已规划**——编辑器常先以空内容挂载、正文随后异步到达，
 * 若把空内容当成「已规划」，正文到达后就再也不会分片（实测踩过）。
 */
const hydrationPlanner = createHydrationPlanner({
  threshold: LONG_DOC_BLOCK_THRESHOLD,
  chunkSize: LONG_DOC_CHUNK_BLOCKS,
})

function planHydration(fullHtml: string): string {
  // 协同文档由 Y.Doc 持有全文，不能只塞第一片。
  if (props.collabDocument) return fullHtml
  const plan = hydrationPlanner.plan(fullHtml)
  if (!plan.chunked) return fullHtml
  hydrationChunks = plan.restChunks
  hydrationTotal = plan.total
  // 上报给看板：让「分片有没有生效」变成可观测的事实，而不是靠猜。
  reportHydration({ chunked: true, total: plan.total, done: 1, finished: false })
  return plan.firstChunk || fullHtml
}

function initialEditorContent(): string {
  try {
    return planHydration(toEditorContent(props.modelValue))
  } catch {
    editorBootError.value = '正文无法解析，已从空白文档继续。'
    return '<p></p>'
  }
}

/* ------------------------------------------------------------------ *
 * 超长文档分片挂载（清单 v6 #82）
 *
 * 十万字级别的文档一次性塞进编辑器，首屏要等整篇解析 + 渲染，
 * 白屏时间随字数线性增长。
 * 这里把正文按顶层块切片：编辑器先挂第一片，其余片在空闲时逐片追加，
 * 追加的事务不进撤销历史（addToHistory: false），用户按 ⌘Z 不会把正文撤没。
 * 挂载期间：不可编辑、不向外发 HTML、不接受外部 setContent —— 宁可慢，也不能存半截正文。
 * ------------------------------------------------------------------ */

/** 是否正在分片挂载。 */
const hydrating = ref(false)
/** 挂载进度（宿主可展示）。 */
const hydrationProgress = ref({ done: 0, total: 0 })
/** 待挂载的片。 */
let hydrationChunks: string[] = []
/** 总片数。 */
let hydrationTotal = 0
/** 是否已经规划过分片（初始内容只算一次）。 */
let hydrationPlanned = false
/** 组件卸载后不再追加后续片。 */
let hydrationStopped = false
/** 避免 onCreate 与 watch 各启动一次。 */
let hydrationStarted = false

/** 把一片 HTML 追加到文末。事务不进撤销历史。 */
function appendHydrationChunk(ed: any, html: string) {
  const view = ed?.view
  if (!view || !ed?.schema) return
  const container = document.createElement('div')
  container.innerHTML = rewriteUnknownBlocksForSchema(html, ed.schema).html
  const slice = ProseMirrorDOMParser.fromSchema(ed.schema).parseSlice(container)
  if (!slice.content.size) return
  const tr = view.state.tr.insert(view.state.doc.content.size, slice.content)
  tr.setMeta('addToHistory', false)
  view.dispatch(tr)
}

/** 空闲时执行下一片。 */
function scheduleHydrationStep(step: () => void) {
  const idle = (globalThis as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
  }).requestIdleCallback
  if (typeof idle === 'function') {
    idle(() => step(), { timeout: 200 })
    return
  }
  setTimeout(step, 0)
}

/** 开始分片挂载。 */
function startHydration() {
  if (hydrationStarted || hydrationStopped || !hydrationChunks.length) return
  hydrationStarted = true
  const ed = editor.value as { setEditable?: (on: boolean) => void } | null
  ed?.setEditable?.(false)
  hydrating.value = true
  hydrationProgress.value = { done: 1, total: hydrationTotal }
  emit('hydration', { done: 1, total: hydrationTotal, finished: false })
  const step = () => {
    if (hydrationStopped) return
    const ed = editor.value as any
    if (!ed || ed.isDestroyed) return
    const chunk = hydrationChunks.shift()
    if (chunk) {
      try {
        appendHydrationChunk(ed, chunk)
      } catch (err) {
        // 追加失败（结构不兼容等）：退回整篇 setContent，宁可慢也不能丢正文。
        console.error('[rte] 分片挂载失败，回退整篇设置', err)
        hydrationChunks = []
        try {
          ed.commands.setContent(toEditorContent(props.modelValue), { emitUpdate: false })
        } catch {
          /* 回退也失败时保持现状，不抛给用户 */
        }
      }
      hydrationProgress.value = {
        done: hydrationProgress.value.done + 1,
        total: hydrationTotal,
      }
      emit('hydration', {
        done: hydrationProgress.value.done,
        total: hydrationTotal,
        finished: false,
      })
      reportHydration({ done: hydrationProgress.value.done, total: hydrationTotal, finished: false })
    }
    if (hydrationChunks.length) {
      scheduleHydrationStep(step)
      return
    }
    finishHydration()
  }
  scheduleHydrationStep(step)
}

/** 挂载完成：补尾段、把完整正文交回宿主、恢复可编辑。 */
function finishHydration() {
  const ed = editor.value as any
  hydrating.value = false
  if (ed && !ed.isDestroyed && props.editable !== false) {
    try {
      ed.setEditable(true)
    } catch {
      /* 恢复可编辑失败时保持只读，避免半截正文被改 */
    }
  }
  hydrationProgress.value = { done: hydrationTotal, total: hydrationTotal }
  if (ed && !ed.isDestroyed) {
    try {
      ensureTrailingParagraphIfNeeded(ed)
    } catch {
      /* 补尾段失败不影响正文 */
    }
    let html = ''
    try {
      html = ed.getHTML()
    } catch {
      html = ''
    }
    if (html) {
      lastEmittedHtmlNorm = normalizeHtml(html)
      externalContentGuard.noteApplied(html)
      emit('update:modelValue', html)
    }
  }
  emit('hydration', { done: hydrationTotal, total: hydrationTotal, finished: true })
  reportHydration({ done: hydrationTotal, total: hydrationTotal, finished: true })
  // 挂载完成 = 全文都在编辑器里、且已恢复可编辑。
  // 这才是用户真正能开始打字的那一刻，宿主的「可编辑」指标应打在这里。
  emit('ready')
}

/** 最近一次已交给父级的 HTML。大文档节流期间用它挡住回声 setContent。 */
let lastEmittedHtmlNorm = ''
let htmlEmitTimer: ReturnType<typeof setTimeout> | null = null
/**
 * 外部内容守门员：父级 / 服务端 / 协同回写的**旧快照**不能覆盖用户刚改过的内容。
 * 这是「删掉的内容立刻弹回来」的第二条通道（与插件抛错回滚无关）。
 */
const externalContentGuard = createExternalContentGuard()

function scheduleHtmlEmit(
  ed: {
    isDestroyed?: boolean
    getHTML: () => string
    state?: { doc?: { nodeSize?: number } }
  } | null | undefined,
  immediate = false,
) {
  const flush = () => {
    htmlEmitTimer = null
    if (hydrating.value) return
    if (!ed || ed.isDestroyed) return
    let html = ''
    try {
      html = ed.getHTML()
    } catch {
      return
    }
    const norm = normalizeHtml(html)
    if (norm === lastEmittedHtmlNorm) return
    lastEmittedHtmlNorm = norm
    externalContentGuard.noteEmitted(html)
    emit('update:modelValue', html)
  }
  if (immediate) {
    if (htmlEmitTimer != null) {
      clearTimeout(htmlEmitTimer)
      htmlEmitTimer = null
    }
    flush()
    return
  }
  if (htmlEmitTimer != null) clearTimeout(htmlEmitTimer)
  const nodeSize = ed?.state?.doc?.nodeSize ?? 0
  htmlEmitTimer = setTimeout(flush, htmlEmitDelay(nodeSize))
}

function rteAuthor() {
  return {
    id: auth.user?.id || 'local',
    name: auth.user?.displayName || auth.user?.email || '我',
  }
}

const {
  suggesting,
  suggestionEnabled,
  suggestionAuthor,
  suggestionColor,
  toggleSuggesting,
  bumpSuggestions,
  suggestionRanges,
  visibleSuggestionRanges,
  suggestionAuthors,
  suggestionAuthorFilter,
  // 条 013：批处理分组。没有透出到 rte 上，RteDocumentBody 读 rte.suggestionGroups 会报
  // undefined.length，导致整个编辑器在建议模式开启时被卸载。
  suggestionGroups,
  activeSuggestionId,
  acceptAllSuggestions,
  rejectAllSuggestions,
  acceptActiveSuggestion,
  rejectActiveSuggestion,
  acceptSuggestionGroup,
  rejectSuggestionGroup,
} = useSuggestionMode({
  editor: () => editor,
  author: rteAuthor,
})

const editor = useRteExtensions({
  closeTableCtx,
  closeTableMenu,
  editorReady,
  isInTable,
  mentionUi,
  openTableContextMenu,
  pastePlainTextMode,
  shortcutsOpen,
  slashUi,
  tableAddColAfter,
  tableAddColBefore,
  tableAddRowAfter,
  tableAddRowBefore,
  tableCtx,
  tableMenuOpen,
  tableOpsSheetOpen,
  tableQuickOpen,
  undoPageMargin,
  undoPageSetup,
  redoPageSetup,
  applyFormatPainterIfNeeded,
  cancelFormatPainter: () => {
    const armed = !!formatPainter.value || !!formatPainterClickTimer
    if (formatPainterClickTimer) {
      clearTimeout(formatPainterClickTimer)
      formatPainterClickTimer = null
    }
    if (formatPainter.value) {
      formatPainter.value = null
      ElMessage.info('已取消格式刷')
    }
    return armed
  },
  initialEditorContent,
  insertFormula,
  openFormulaFromChip,
  openLinkDialog,
  onEditorLinkClick: (href: string) => {
    requestOpenHref(href)
  },
  onAttachmentOpen: (href: string, name: string) => {
    openAttachmentPreview(href, name)
  },
  openPrintPreview,
  scheduleHtmlEmit,
  syncLastEmittedHtml: (ed: { getHTML: () => string }) => {
    lastEmittedHtmlNorm = normalizeHtml(ed.getHTML())
    // 初始正文视作「已落地的外部内容」：之后收到同一份旧快照时不再回写。
    externalContentGuard.noteApplied(ed.getHTML())
  },
  collabDocument: () => props.collabDocument ?? null,
  collabProvider: () => props.collabProvider ?? null,
  collabUser: () => props.collabUser ?? { name: '协作者', color: '#2563eb' },
  setHeading,
  syncSelectedFormFromEditor,
  toggleShortcutsPanel,
  props,
  emit,
  blockMenuOpen: () => blockMenuOpen,
  findDialogOpen: () => findDialogOpen,
  formSelectionTick: () => formSelectionTick,
  pasteFormatMode: () => pasteFormatMode,
  selectedFormPos: () => selectedFormPos,
  viewMode: () => viewMode,
  closeFindDialog: () => {
    closeFindDialog()
  },
  duplicateCurrentBlock: () => {
    duplicateCurrentBlock()
  },
  exportAsMarkdown: () => {
    void exportAsMarkdown()
  },
  imageFilesFromClipboard: (data: any) => imageFilesFromClipboard(data),
  insertDroppedBeside: (imagePos: any, side: any, files: any) => {
    void insertDroppedBeside(imagePos, side, files)
  },
  insertUserImages: (files: any, at?: any) => {
    void insertUserImages(files, at)
  },
  markdownToHtml: (text: any) => markdownToHtml(text),
  moveCurrentBlock: (dir: any) => {
    moveCurrentBlock(dir)
  },
  noteToolbarOrderEdited: () => {
    noteToolbarOrderEdited()
    disarmPageSetupUndo()
  },
  openBlockMenuForSelection: () => {
    openBlockMenuForSelection()
  },
  openFindDialog: () => {
    openFindDialog()
  },
  replaceOrInsertDroppedImages: (view: any, files: any, at?: any) => {
    void replaceOrInsertDroppedImages(view, files, at)
  },
  scheduleDocChrome: () => {
    scheduleDocChrome()
  },
  selectCurrentBlock: () => {
    selectCurrentBlock()
  },
  setViewMode: (mode: any) => {
    setViewMode(mode)
  },
  syncImageBubbleCaption: () => {
    syncImageBubbleCaption()
  },
  syncImageCropState: () => {
    syncImageCropState()
  },
  toggleOutlinePanel: () => {
    toggleOutlinePanel()
  },
  undoToolbarGroupOrder: () => undoToolbarGroupOrder(),
  suggestingEnabled: () => suggestionEnabled(),
  suggestionAuthor,
  bumpSuggestions: () => bumpSuggestions(),
  mentionPeople: () => directoryPeople.mentionPeople(),
  mentionDocuments: () => knowledgeDocs.mentionDocuments(),
  mentionBaseEmbed: (nodeId: string) => resolveBaseEmbed(nodeId),
  reapplyTableFilter: (ed, transaction, appended) => reapplyTableFilter(ed as never, transaction, appended),
})

/**
 * 编辑器就绪广播：宿主据此打点「可编辑」耗时（清单 v6 #86）。
 *
 * 分片挂载期间编辑器是只读的，所以要等挂载完成（`finishHydration`）才算真正可编辑；
 * 短文档没有分片，`editorReady` 一到就绪。
 */
watch(
  editorReady,
  (ready) => {
    if (!ready) return
    // 还有待挂载的片：等挂载完成后由 finishHydration 发 ready。
    // 这里查的是「还有没有片」而不是 hydrating 标志 ——
    // 分片启动在另一个 watcher 里，标志置位的时机不保证在这里之前。
    if (hydrationChunks.length || hydrationStarted) return
    emit('ready')
  },
  { immediate: true },
)

// 命令层：命令面板（⌘K）、快捷键自定义、多段选择（清单 #1 / #2 / #3 / #94）
const commandLayer = useRteCommandLayer(editor, props.commandScope)

/** 全局快捷键：⌘K 开命令面板，⌘/ 开快捷键设置。输入框内不拦截。 */
function onCommandLayerKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  const tag = target?.tagName?.toLowerCase()
  // 只避开真正的表单输入框；正文是 contenteditable，⌘K 必须在里面也能开面板。
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return
  const mod = event.metaKey || event.ctrlKey
  if (!mod) return
  // 先按用户键位表派发命令（命令面板里的每条命令都有键位，可自定义）。
  if (commandLayer.handleShortcut(event)) return
  const key = event.key.toLowerCase()
  // ⌘J 开命令面板（⌘K 已被「插入链接」占用）。
  if (key === 'j' && !event.shiftKey && !event.altKey) {
    event.preventDefault()
    commandLayer.openPalette()
    return
  }
  // ⌘⇧/ 开快捷键设置（⌘/ 是只读的快捷键说明）。
  if (event.key === '/' && event.shiftKey) {
    event.preventDefault()
    commandLayer.openShortcuts()
  }
}

onMounted(() => {
  window.addEventListener('keydown', onCommandLayerKeydown)
})

onBeforeUnmount(() => {
  hydrationStopped = true
  hydrationChunks = []
  window.removeEventListener('keydown', onCommandLayerKeydown)
})

watch(
  [editor, () => props.editable],
  () => {
    const ed = editor.value
    if (!ed) return
    if (hydrationChunks.length && !hydrationStarted) startHydration()
    const next = !hydrating.value && props.editable !== false
    if (ed.isEditable !== next) ed.setEditable(next)
    if (!next && suggesting.value) suggesting.value = false
  },
  { immediate: true },
)

watch([writingPaper, editor], () => {
  const ed = editor.value
  if (!ed?.view) return
  ed.view.dispatch(ed.state.tr.setMeta(tianziCharKey, writingPaper.value === 'tianzi'))
}, { immediate: true })

// 图表属性面板：选中图表块即弹出（侧栏）
const chartPanelBridge = useChartPanelBridge(editor)

const {
  commentsOpen,
  showResolved,
  orphansOnly,
  draft: commentDraft,
  replyDrafts,
  activeThreadId,
  shownThreads,
  orphanIds,
  unresolvedCount,
  beginComment,
  cancelDraft,
  submitDraft,
  submitReply,
  toggleResolved,
  removeMessage,
  reanchorThread,
  jumpToThread,
} = useCommentThreads({
  editor: () => editor,
  panelId: () => props.panelId || '',
  getMap: () => current_data.value?.commentThreadsByPanelId,
  setThreads: (panelId, threads) => documentStore.setPanelCommentThreads(panelId, threads),
  author: rteAuthor,
  isEditable: () => viewMode.value === 'edit',
})


type CapturedFormSel = {
  type: FormNodeName
  name: string
  pos: number
}

function captureSelectedFormTarget(ed: {
  state: {
    selection: unknown
    doc: {
      nodeAt: (pos: number) => { type: { name: string }; attrs: Record<string, unknown> } | null
    }
  }
}): CapturedFormSel | null {
  const sel = ed.state.selection
  if (sel instanceof NodeSelection && isFormNodeName(sel.node.type.name)) {
    return {
      type: sel.node.type.name,
      name: String(sel.node.attrs.name ?? ''),
      pos: sel.from,
    }
  }
  const pos = selectedFormPos.value
  const typ = selectedFormType.value
  if (pos == null || !typ) return null
  const node = ed.state.doc.nodeAt(pos)
  if (!node || node.type.name !== typ) return null
  return {
    type: typ,
    name: String(node.attrs.name ?? ''),
    pos,
  }
}

function findFormNodePos(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ed: { state: { doc: { nodeAt: (pos: number) => any; descendants: (f: (node: any, pos: number) => boolean | void) => void; content: { size: number } } } },
  target: CapturedFormSel,
): number | null {
  try {
    const size = ed.state.doc.content.size
    if (target.pos >= 0 && target.pos <= size) {
      const at = ed.state.doc.nodeAt(target.pos)
      if (at && at.type.name === target.type) {
        if (!target.name || String(at.attrs.name ?? '') === target.name) {
          return target.pos
        }
      }
    }
  } catch {
    /* pos 越界时走扫描 */
  }
  let found: number | null = null
  try {
    ed.state.doc.descendants((node, pos) => {
      if (found != null) return false
      if (node.type.name !== target.type) return
      if (target.name && String(node.attrs.name ?? '') !== target.name) return
      found = pos
      return false
    })
  } catch {
    return null
  }
  return found
}

function restoreFormNodeSelection(
  // TipTap Editor；用宽松类型避免 Transaction 链式与 Selection 泛型摩擦
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ed: any,
  target: CapturedFormSel | null,
): boolean {
  if (!ed || !target || ed.isDestroyed) return false
  const pos = findFormNodePos(ed, target)
  if (pos == null) return false
  try {
    const tr = ed.state.tr
      .setSelection(NodeSelection.create(ed.state.doc, pos))
      .setMeta('addToHistory', false)
    ed.view.dispatch(tr)
    selectedFormPos.value = pos
    selectedFormType.value = target.type
    if (formInspectorDismissedPos.value !== pos) {
      formInspectorPinned.value = true
    }
    formSelectionTick.value += 1
    return true
  } catch {
    return false
  }
}

/** 文末若不是段落（常见 form* 原子），补空段落；不改选区（供外部 HTML 回写后调用）。 */
function ensureTrailingParagraphIfNeeded(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ed: any,
): boolean {
  if (!ed || ed.isDestroyed) return false
  const last = ed.state.doc.lastChild
  if (!last || last.type.name === 'paragraph') return false
  const paraType = ed.schema.nodes.paragraph
  if (!paraType) return false
  try {
    const para = paraType.create()
    const tr = ed.state.tr
      .insert(ed.state.doc.content.size, para)
      .setMeta('addToHistory', false)
    ed.view.dispatch(tr)
    return true
  } catch {
    return false
  }
}

/** 保证文末可编辑段落，并把选区落到文末文本光标（避免 NodeSelection 卡在 form*）。 */
function focusTextCaretAtEnd(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ed: any,
): boolean {
  if (!ed || ed.isDestroyed) return false
  try {
    ensureTrailingParagraphIfNeeded(ed)
    const doc = ed.state.doc
    const last = doc.lastChild
    // 文末已是段落时，显式 TextSelection（勿用 Selection.atEnd：文末原子时会落成 NodeSelection）
    if (last?.type.name === 'paragraph') {
      const sel = TextSelection.create(doc, doc.content.size - 1)
      if (!ed.state.selection.eq(sel)) {
        ed.view.dispatch(ed.state.tr.setSelection(sel).scrollIntoView())
      }
      ed.view.focus()
      return true
    }
    return Boolean(ed.chain().focus('end').run())
  } catch {
    try {
      return Boolean(ed.chain().focus('end').run())
    } catch {
      return false
    }
  }
}


/**
 * 清空撤销栈，把「当前正文」当作历史起点。
 *
 * 为什么必须做：编辑器先以空内容挂载、文档异步到达后才 setContent，
 * 这条 setContent 会进撤销历史；用户随后按 ⌘Z 就退回到「还没有内容」，
 * 整篇正文被清空（实测发生过，还触发了保存冲突）。
 * 用一份新 state 重建 plugin 实例，是最可靠的「重置历史」方式。
 */
function resetUndoHistory(ed: { state: EditorState; view: { updateState: (state: EditorState) => void } }) {
  try {
    // 用同一份 doc + plugins 新建 state：history 插件的内部计数归零，
    // 于是「当前正文」成为撤销栈的起点。
    ed.view.updateState(EditorState.create({ doc: ed.state.doc, plugins: ed.state.plugins }))
  } catch {
    /* 重建失败就保持原状，至少不阻断编辑 */
  }
}

/** 首份外部正文是否已经落定（落定后要把历史起点前移一次）。 */
let undoHistorySeeded = false

/**
 * 超长文档的「首片落地」。
 *
 * 与普通 `setContent` 的区别：
 * - 只应用首片，其余片留给 `startHydration` 空闲追加；
 * - 立刻进入 `hydrating` 只读态（避免用户在半截正文上编辑，也避免外部回写冲掉）；
 * - 撤销起点照常重置一次（整篇正文都挂完后才允许用户撤销，
 *   所以这里重置也只是把「空 → 有正文」这一步剔出历史）。
 */
function applyChunkedFirstSlice(ed: any, firstSlice: string) {
  ed.commands.setContent(firstSlice, { emitUpdate: false })
  lastEmittedHtmlNorm = normalizeHtml(ed.getHTML())
  externalContentGuard.noteApplied(ed.getHTML())
  if (!undoHistorySeeded) {
    undoHistorySeeded = true
    resetUndoHistory(ed)
  }
  // 由 startHydration 接管只读态与进度；挂完 finishHydration 恢复可编辑。
  startHydration()
}

watch(
  () => props.modelValue,
  (value) => {
    const ed = editor.value
    if (!ed) return
    // 分片挂载期间（清单 v6 #82）：正文还没挂完，
    // 外部任何一次 setContent 都会把已挂载的片段冲掉。宁可等挂完再应用。
    if (hydrating.value) return
    /*
     * 快速路径（飞书级丝滑的关键）：父层把我们刚 emit 的正文原样送回来时，
     * **什么都不用做**。
     *
     * 代价对比（6 万字文档，每次按键都会走这里）：
     *   慢路径：DOMParser 解析全文 + ed.getHTML() 全量序列化 + 两次 normalize
     *   快路径：一次 normalizeHtml 的字符串比较
     *
     * 早前把回声判断放在最贵的操作**之后**，等于每次按键都先付一遍全文解析的钱，
     * 再发现「其实不用动」——这正是「不丝滑」的主要来源。
     */
    const echo = decideExternalApply(value, lastEmittedHtmlNorm)
    if (echo.skip) return

    // 外部内容同样要先按 schema 处理「不认识的组件」：
    // 父级 / 服务端 / 协同回写的 HTML 里可能有当前版本不认识的块，
    // 直接 setContent 会被解析成普通段落，保存后原结构丢失。
    const next = rewriteUnknownBlocksForSchema(toEditorContent(value), ed.schema).html
    const nextNorm = normalizeHtml(next)
    // ed.getHTML() 是全量序列化，只取一次。
    const curNorm = normalizeHtml(ed.getHTML())
    // 内容与编辑器现状一致：不需要 setContent。
    if (nextNorm === curNorm) return
    /*
     * 超长文档：**第一次**拿到正文时不要一次 setContent 全文。
     *
     * 知识库文档的实际路径是「编辑器先以空内容挂载，正文随后异步到达」，
     * 走的就是这里。之前只在同步入口做了分片，于是这条路径上一次
     * `setContent` 解析 + 渲染 600 段要 700ms 以上（实测
     * `editor-created 874ms`，其中 800ms 花在这个 setContent 上）。
     *
     * 处理：只应用首片，其余片交给既有的空闲分片挂载（`startHydration`），
     * 挂载期间编辑器只读、不向外发 HTML，挂完再恢复。
     */
    const chunked = !hydrationPlanned ? planHydration(next) : null
    if (chunked !== null && hydrationChunks.length) {
      applyChunkedFirstSlice(ed, chunked)
      return
    }
    /** 应用前编辑器是不是空的：只有这一次需要重置撤销起点。 */
    const wasBlankBeforeApply = isBlankHtml(curNorm)
    if (!looksLikeHtml(value ?? '') && ed.getText() === (value ?? '')) return
    // 收到的是旧快照（父级 / 服务端 / 协同把更早的一份内容送回来）：
    // 编辑器里已经是用户改过的新内容，绝不能被这份旧快照整篇覆盖。
    if (!externalContentGuard.shouldApply(next, curNorm)) return

    const captured = captureSelectedFormTarget(ed)
    // 属性面板改表单期间：即使外部 HTML 有微小序列化差异，也优先原地保留选区，避免跳到文末
    if (
      captured &&
      (inspectorInteracting.value || formInspectorPinned.value)
    ) {
      // 仍应用内容（真正外部变更），但随后立刻恢复 NodeSelection
      ed.commands.setContent(next, { emitUpdate: false })
      if (ensureTrailingParagraphIfNeeded(ed)) {
        /* 补尾段后 HTML 变了，下面重读 */
      }
      lastEmittedHtmlNorm = curNorm
      externalContentGuard.noteApplied(ed.getHTML())
      restoreFormNodeSelection(ed, captured)
      void nextTick(() => restoreFormNodeSelection(editor.value, captured))
      return
    }

    ed.commands.setContent(next, { emitUpdate: false })
    if (ensureTrailingParagraphIfNeeded(ed)) {
      /* 补尾段：避免回写丢掉空 <p> 后文末卡在 form* */
    }
    lastEmittedHtmlNorm = normalizeHtml(ed.getHTML())
    externalContentGuard.noteApplied(ed.getHTML())
    // 从「空文档」变成「有正文」这一次，必须把撤销起点前移：
    // 否则这条 setContent 留在历史里，⌘Z 会把整篇正文撤没。
    // 之后的外部回写不再重置，避免把用户的正常撤销栈清掉。
    if (!undoHistorySeeded && wasBlankBeforeApply) {
      undoHistorySeeded = true
      resetUndoHistory(ed)
    }
    if (captured) {
      restoreFormNodeSelection(ed, captured)
    } else if (
      ed.state.selection instanceof NodeSelection &&
      isFormNodeName(ed.state.selection.node.type.name)
    ) {
      // 无显式表单选中意图时，不要把光标留在 form NodeSelection
      focusTextCaretAtEnd(ed)
      lastEmittedHtmlNorm = normalizeHtml(ed.getHTML())
    }
  },
)

watch(
  () => props.placeholder,
  (ph) => {
    // Placeholder is extension-level; content class still shows attr
    void ph
  },
)


const syncLabel = computed(() => {
  if (editorBootError.value) return editorBootError.value
  if (!editorReady.value) return '编辑器加载中…'
  if (conflict.value) return '云端已更新，请选择保留或恢复'
  if (payloadTooLarge.value) return '内容过大，未保存'
  if (saving.value) return '正在同步…'
  if (dirty.value) return '已写入画布，等待同步'
  if (!auth.isAuthenticated) return '仅保存在本机'
  if (document_id.value) return '已与云端一致'
  return '尚未建档'
})

const syncTone = computed(() => {
  if (editorBootError.value || conflict.value || payloadTooLarge.value) return 'is-alert'
  if (saving.value || dirty.value) return 'is-pending'
  return 'is-ok'
})

const syncHint = computed(() => {
  if (conflict.value) {
    return '保存返回 409：云端有更新。请在文档冲突条选择保留本机或恢复云端，编辑器内容不会被静默覆盖。'
  }
  if (payloadTooLarge.value) return DOC_PAYLOAD_TOO_LARGE_MESSAGE
  if (saving.value) return '正在把画布写入云端'
  if (dirty.value) return '改动已写入画布，自动保存会继续同步'
  if (!auth.isAuthenticated) return '未登录，内容只留在本机'
  if (document_id.value) return '与云端一致'
  return '尚未建档'
})

/**
 * 底栏字数。getText() 会序列化整篇，不能跟在每次击键后面做。
 * 停手约 280ms 后由 scheduleDocExtraStats 写入。
 */
const liveCharCount = ref(0)
const liveTableCount = ref(0)
const liveWordParts = reactive({ cn: 0, en: 0, total: 0, images: 0 })
const charCount = computed(() => liveCharCount.value)
const wordParts = computed(() => liveWordParts)
const wordCount = computed(() => wordParts.value.total)

const selectionStats = computed(() => {
  void editor.value?.state.selection
  const ed = editor.value
  if (!ed) return { chars: 0, words: 0, hasSelection: false }
  const { from, to, empty } = ed.state.selection
  if (empty) return { chars: 0, words: 0, hasSelection: false }
  const raw = ed.state.doc.textBetween(from, to, '\n', '\n')
  const chars = Array.from(raw.replace(/\s/g, '')).length
  return { chars, words: countWords(raw), hasSelection: true }
})

/** 中文阅读约 400 字/分钟 */
const readingMinutes = computed(() => {
  const n = charCount.value
  if (n <= 0) return 0
  return Math.max(1, Math.ceil(n / 400))
})

/** 段落 / 行 / 中英分计（企业级字数面板扩展） */
const docExtraStatsState = reactive<WordStatsExtra>({
  paragraphs: 0,
  lines: 0,
  cjk: 0,
  asciiWords: 0,
  headings: 0,
})
/**
 * 中英分计的重活放到 Worker（清单 #81）：
 * 十万字文档每次按键都在主线程跑一遍正则会直接拖慢输入，
 * 现在主线程只做一次 getText()，正则与分词交给 Worker；
 * Worker 不可用（SSR / 老浏览器）时客户端自动回落同步计算，数值口径一致。
 */
const wordStatsClient = createWordStatsClient()
/** 统计请求序号：只认最后一次结果，避免长文档下旧结果覆盖新结果。 */
let wordStatsSeq = 0

async function refreshDocExtraStats() {
  const ed = editor.value
  if (!ed || ed.isDestroyed) return
  if (editorIsComposing(ed.state)) return
  let paragraphs = 0
  let headings = 0
  let images = 0
  let tables = 0
  const extras: string[] = []
  ed.state.doc.descendants((node) => {
    if (node.type.name === 'paragraph' && node.textContent.trim()) paragraphs += 1
    else if (node.type.name === 'heading') headings += 1
    else if (node.type.name === 'table') tables += 1
    else if (node.type.name === 'image') {
      images += 1
      const caption = String(node.attrs.caption || node.attrs.title || '').trim()
      const alt = String(node.attrs.alt || '').trim()
      if (caption) extras.push(caption)
      if (alt && alt !== caption) extras.push(alt)
    } else if (node.type.name === 'statusChip') {
      extras.push(String(node.attrs.label || ''))
    } else if (node.type.name === 'progressBar') {
      const label = String(node.attrs.label || '').trim()
      if (label) extras.push(label)
    } else if (node.type.name === 'codeBlock') {
      const filename = String(node.attrs.filename || '').trim()
      if (filename) extras.push(filename)
    }
  })
  const text = ed.getText()
  const parts = countWordParts(text)
  const extra = extraWordParts(extras)
  liveCharCount.value = Array.from(text.replace(/\s/g, '')).length
  liveWordParts.cn = parts.cn + extra.cn
  liveWordParts.en = parts.en + extra.en
  liveWordParts.total = parts.total + extra.total
  liveWordParts.images = images
  liveTableCount.value = tables
  docExtraStatsState.paragraphs = paragraphs
  docExtraStatsState.headings = headings
  const mySeq = ++wordStatsSeq
  const next = await wordStatsClient.request(text, paragraphs, headings)
  if (mySeq !== wordStatsSeq) return
  Object.assign(docExtraStatsState, next)
}

/** 连续击键只保留最后一次统计，避免 getText 堵在输入这一帧。 */
let docStatsTimer: ReturnType<typeof setTimeout> | null = null
function scheduleDocExtraStats(ed: { state: EditorState; isDestroyed?: boolean }) {
  if (ed.isDestroyed) return
  if (editorIsComposing(ed.state)) return
  if (docStatsTimer != null) clearTimeout(docStatsTimer)
  docStatsTimer = setTimeout(() => {
    docStatsTimer = null
    void refreshDocExtraStats()
  }, 280)
}

const docExtraStats = computed(() => docExtraStatsState)

watch(
  editor,
  (ed, _prev, onCleanup) => {
    if (!ed) return
    const onUpdate = () => scheduleDocExtraStats(ed)
    ed.on('update', onUpdate)
    const onComposeEnd = () => scheduleDocExtraStats(ed)
    ed.view?.dom?.addEventListener('compositionend', onComposeEnd)
    onCleanup(() => {
      ed.off('update', onUpdate)
      if (!ed.isDestroyed) ed.view.dom.removeEventListener('compositionend', onComposeEnd)
    })
    void refreshDocExtraStats()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (docStatsTimer != null) clearTimeout(docStatsTimer)
  wordStatsClient.dispose()
})

/**
 * 导出前的篇幅预估（导出菜单顶部那一行）。
 * 表格与图片都从文档树里数，和正文导出的是同一份内容，不会对不上。
 */
const exportStats = computed(() => buildExportStats({
  chars: charCount.value,
  images: liveWordParts.images,
  tables: liveTableCount.value,
  paragraphs: docExtraStats.value.paragraphs,
}))

function chain() {
  return editor.value?.chain().focus()
}

function isActive(
  nameOrAttrs: string | Record<string, unknown>,
  attrs?: Record<string, unknown>,
) {
  return editor.value?.isActive(nameOrAttrs as never, attrs) ?? false
}

function currentOrderedListStyle(): string {
  const ed = editor.value
  if (!ed?.isActive('orderedList')) return ''
  return String(ed.getAttributes('orderedList').listStyleType || 'decimal')
}

function undo() {
  chain()?.undo().run()
}
function redo() {
  chain()?.redo().run()
}
function clearFormat() {
  const ed = editor.value
  if (!ed) return
  if (!clearEditorFormat(ed)) return
  announceRte('已清除格式')
  ElMessage.success('已清除所选格式')
}

function activateFormatPainter(sticky = false) {
  const ed = editor.value
  if (!ed) return
  const { from, to, empty } = ed.state.selection
  if (empty) {
    ElMessage.warning('请先选中要复制格式的文字')
    return
  }
  const marks: Array<{ type: string; attrs: Record<string, unknown> }> = []
  ed.state.doc.nodesBetween(from, to, (node) => {
    if (!node.isText) return
    for (const m of node.marks) {
      const key = m.type.name
      if (!marks.some((x) => x.type === key && JSON.stringify(x.attrs) === JSON.stringify(m.attrs))) {
        marks.push({ type: key, attrs: { ...m.attrs } })
      }
    }
  })
  // 也抓 textStyle 属性
  const ts = ed.getAttributes('textStyle') || {}
  if (Object.values(ts).some((v) => v != null && v !== '')) {
    const idx = marks.findIndex((x) => x.type === 'textStyle')
    if (idx >= 0) marks[idx] = { type: 'textStyle', attrs: { ...ts } }
    else marks.push({ type: 'textStyle', attrs: { ...ts } })
  }
  // 块级：缩进 / 段距 / 首行缩进 / 方向 / 对齐 / 行高 / 标题级别（跨块刷）
  let block: FormatPainterBlock | null = null
  for (const type of ['paragraph', 'heading'] as const) {
    if (!ed.isActive(type)) continue
    const attrs = ed.getAttributes(type) || {}
    const indent = Number(attrs.indent || 0)
    const marginTop = (attrs.marginTop as string | null | undefined) ?? null
    const marginBottom = (attrs.marginBottom as string | null | undefined) ?? null
    const textIndent = (attrs.textIndent as string | null | undefined) ?? null
    const dirRaw = attrs.dir
    const dir =
      dirRaw === 'rtl' || dirRaw === 'ltr' ? (dirRaw as 'ltr' | 'rtl') : null
    const textAlign = (ed.getAttributes('paragraph')?.textAlign ||
      ed.getAttributes('heading')?.textAlign ||
      null) as string | null
    // TextAlign 存在节点 attrs
    const alignAttr =
      (attrs.textAlign as string | null | undefined) ||
      (ed.isActive({ textAlign: 'left' })
        ? 'left'
        : ed.isActive({ textAlign: 'center' })
          ? 'center'
          : ed.isActive({ textAlign: 'right' })
            ? 'right'
            : ed.isActive({ textAlign: 'justify' })
              ? 'justify'
              : null)
    const lineHeight =
      (typeof ed.getAttributes('textStyle')?.lineHeight === 'string'
        ? (ed.getAttributes('textStyle').lineHeight as string)
        : null) || null
    const headingLevel =
      type === 'heading' ? Number(attrs.level || 0) || null : null
    if (
      indent ||
      marginTop ||
      marginBottom ||
      textIndent ||
      dir ||
      alignAttr ||
      lineHeight ||
      headingLevel
    ) {
      block = {
        indent: indent || 0,
        marginTop: marginTop || null,
        marginBottom: marginBottom || null,
        textIndent: textIndent || null,
        dir,
        textAlign: alignAttr || textAlign || null,
        lineHeight,
        headingLevel,
        nodeType: type,
      }
    }
    break
  }
  if (!marks.length && !block) {
    ElMessage.warning('选区无明显格式可复制')
    return
  }
  formatPainter.value = { marks, block, sticky }
  formatPainterSkipSelection = true
  ElMessage.success(sticky ? '格式刷已锁定（再点取消）' : '格式刷已启用：请选择目标文字')
}

function toggleFormatPainter() {
  if (formatPainter.value) {
    if (formatPainterClickTimer) {
      clearTimeout(formatPainterClickTimer)
      formatPainterClickTimer = null
    }
    formatPainter.value = null
    ElMessage.info('已取消格式刷')
    return
  }
  if (formatPainterClickTimer) {
    clearTimeout(formatPainterClickTimer)
    formatPainterClickTimer = null
    activateFormatPainter(true)
    return
  }
  formatPainterClickTimer = setTimeout(() => {
    formatPainterClickTimer = null
    activateFormatPainter(false)
  }, 280)
}

function onFormatPainterDblClick() {
  if (formatPainterClickTimer) {
    clearTimeout(formatPainterClickTimer)
    formatPainterClickTimer = null
  }
  if (formatPainter.value?.sticky) {
    formatPainter.value = null
    ElMessage.info('已取消格式刷')
    return
  }
  activateFormatPainter(true)
}

function applyFormatPainterIfNeeded(ed: {
  state: { selection: { empty: boolean; from: number; to: number } }
  chain: () => any
  isActive: (name: string | Record<string, unknown>) => boolean
  getAttributes: (name: string) => Record<string, unknown>
}) {
  if (!formatPainter.value) return
  if (formatPainterSkipSelection) {
    formatPainterSkipSelection = false
    return
  }
  if (ed.state.selection.empty) return
  const marks = formatPainter.value.marks
  const block = formatPainter.value.block
  let c = ed.chain().focus()
  for (const m of marks) {
    c = c.setMark(m.type, m.attrs)
  }
  if (block?.lineHeight) {
    c = c.setMark('textStyle', { lineHeight: block.lineHeight })
  }
  if (block?.textAlign) {
    c = c.setTextAlign(block.textAlign)
  }
  // 跨块：对选区内每个 paragraph/heading 写入块属性
  if (block) {
    const patch: Record<string, unknown> = {}
    if (typeof block.indent === 'number') patch.indent = block.indent
    if ('marginTop' in block) patch.marginTop = block.marginTop
    if ('marginBottom' in block) patch.marginBottom = block.marginBottom
    if ('textIndent' in block) patch.textIndent = block.textIndent
    if ('dir' in block) patch.dir = block.dir
    if (Object.keys(patch).length) {
      // updateAttributes 作用于选区内该类型全部节点 → 跨块刷段属性
      c = c.updateAttributes('paragraph', patch)
      c = c.updateAttributes('heading', patch)
    }
    if (block.nodeType === 'heading' && block.headingLevel && ed.isActive('heading')) {
      c = c.setHeading({ level: block.headingLevel })
    }
  }
  c.run()
  if (!formatPainter.value.sticky) {
    formatPainter.value = null
  }
}

function indentBlock() {
  chain()?.indent().run()
}
function outdentBlock() {
  chain()?.outdent().run()
}

function insertEmoji(emoji: string) {
  chain()?.insertContent(emoji).run()
  emojiOpen.value = false
  moreOpen.value = false
}

function insertSpecialChar(ch: string) {
  chain()?.insertContent(ch).run()
  specialCharsOpen.value = false
  moreOpen.value = false
}

function insertPageBreak() {
  chain()?.setPageBreak().run()
}

const CALLOUT_MENU_ITEMS: { variant: CalloutVariant; label: string; hint: string }[] = [
  { variant: 'info', label: '提示', hint: '蓝色信息' },
  { variant: 'warn', label: '警告', hint: '橙色注意' },
  { variant: 'success', label: '成功', hint: '绿色确认' },
  { variant: 'error', label: '错误', hint: '红色危险' },
]

function insertCallout(variant: CalloutVariant = 'info') {
  const ed = editor.value
  if (!ed) return
  ed.chain().focus().toggleCallout(variant).run()
  calloutOpen.value = false
  moreCalloutOpen.value = false
  moreOpen.value = false
}

/**
 * 正文版本写到哪里。
 *
 * 画布里的面板：store 托管的正是当前文档 → 写文档 JSON，随画布保存并同步给协作者。
 * 知识库文档页：store 里是「最后打开的画布文档」→ 版本既不落库又会污染别的文档，
 * 所以退回会话存储（宿主显式声明 session，或 store 文档 id 与本文档不一致）。
 */
const revisionHostMode = computed(() =>
  resolveRevisionHostMode({
    scope: props.revisionHostScope,
    editorDocumentId: props.documentId,
    storeDocumentId: document_id.value,
  }),
)

const {
  toggleOutlinePanel,
  closeOutlinePanel,
  outlineHeadings,
  noteRows,
  notesOpen,
  historyOpen,
  revisions,
  revisionNote,
  formatRevisionTime,
  scheduleDocChrome,
  jumpNote,
  removeNote,
  nameCurrentRevision,
  restoreRevision,
  insertDocTitleBlock,
  activeOutlineIndex,
  showEmptyGuide,
  jumpToOutlineHeading,
} = useDocChrome({
  editor,
  outlineOpen,
  editorReady,
  charCount,
  props,
  viewMode: () => viewMode,
  closeAllToolbarMenus: () => {
    closeAllToolbarMenus()
  },
  openRtePrompt,
  openRteConfirm,
  panelId: () => props.panelId || '',
  readRevisions: () => {
    const id = props.panelId
    if (!id) return []
    if (revisionHostMode.value === 'session') return readSessionRevisions(id)
    return current_data.value?.editorRevisionsByPanelId?.[id]
  },
  setRevisions: (panelId, revisions) => {
    if (revisionHostMode.value === 'session') {
      writeSessionRevisions(panelId, revisions)
      return
    }
    documentStore.setPanelRevisions(panelId, revisions)
  },
})

const SHORTCUT_GROUPS: { title: string; items: { keys: string; desc: string }[] }[] = [
  {
    title: '与飞书文档接近',
    items: [
      { keys: 'Ctrl/⌘ + B / I / U', desc: '加粗 / 斜体 / 下划线' },
      { keys: 'Ctrl/⌘ + Shift + X', desc: '删除线（Shift + S 同样有效）' },
      { keys: 'Ctrl/⌘ + K', desc: '插入或编辑链接' },
      { keys: 'Ctrl/⌘ + Alt + 1 / 2 / 3', desc: '标题 1–3（4–6 同样可用）' },
      { keys: 'Ctrl/⌘ + Alt + 0', desc: '回到正文' },
      { keys: 'Ctrl/⌘ + Shift + 8', desc: '无序列表' },
      { keys: 'Ctrl/⌘ + Shift + 7', desc: '有序列表' },
      { keys: 'Ctrl/⌘ + Alt + 9', desc: '任务列表' },
      { keys: 'Ctrl/⌘ + Shift + 9', desc: '引用' },
      { keys: 'Ctrl/⌘ + E', desc: '行内代码' },
      { keys: 'Ctrl/⌘ + Shift + E', desc: '代码块' },
      { keys: '/', desc: '斜杠命令，快速插入段落类型' },
      { keys: 'Tab / Shift + Tab', desc: '段落、引用与列表缩进；表格内切换单元格' },
      { keys: 'Ctrl/⌘ + Enter', desc: '打开光标处的链接；折叠块内展开或收起' },
      { keys: 'Ctrl/⌘ + Alt + \\', desc: '只读预览与编辑切换' },
      { keys: 'Ctrl/⌘ + /', desc: '打开快捷键说明' },
      ...FEISHU_BATCH3_SHORTCUTS,
      { keys: 'Ctrl/⌘ + Alt + H', desc: '高亮 / 取消高亮' },
      { keys: 'Ctrl/⌘ + Alt + Enter', desc: '打开当前块的操作菜单' },
      { keys: '悬停块 · ⋮', desc: '在下方插入、转成标题或列表，或复制、删除、上下移' },
    ],
  },
  {
    title: '编辑',
    items: [
      { keys: 'Ctrl/⌘ + Z', desc: '撤销' },
      { keys: 'Ctrl/⌘ + Shift + Z', desc: '重做' },
      { keys: 'Ctrl/⌘ + F', desc: '查找替换' },
      { keys: 'Ctrl/⌘ + A', desc: '全选' },
      { keys: 'Ctrl/⌘ + Shift + ↑/↓', desc: '块上移 / 下移' },
      { keys: 'Alt + ↑/↓', desc: '选中图片后上移 / 下移，可移入或移出分栏' },
      { keys: 'Ctrl/⌘ + Shift + D', desc: '复制当前块' },
      { keys: "Ctrl/⌘ + Shift + \\（反斜杠）", desc: '全选当前块' },
    ],
  },
  {
    title: '格式',
    items: [
      { keys: 'Ctrl/⌘ + B', desc: '加粗' },
      { keys: 'Ctrl/⌘ + I', desc: '斜体' },
      { keys: 'Ctrl/⌘ + U', desc: '下划线' },
      { keys: 'Ctrl/⌘ + Shift + S', desc: '删除线' },
      { keys: 'Ctrl/⌘ + E', desc: '行内代码' },
      { keys: 'Ctrl/⌘ + Shift + E', desc: '代码块' },
      { keys: 'Ctrl/⌘ + K', desc: '插入/编辑链接' },
    ],
  },
  {
    title: '段落',
    items: [
      { keys: 'Ctrl/⌘ + Alt + 1…6', desc: '标题 1–6' },
      { keys: 'Ctrl/⌘ + Alt + ↑↓←→', desc: '表格旁插入行/列' },
      { keys: 'Ctrl/⌘ + Shift + 8', desc: '无序列表' },
      { keys: 'Ctrl/⌘ + Shift + 7', desc: '有序列表' },
      { keys: 'Ctrl/⌘ + Shift + 9', desc: '引用' },
      { keys: '/', desc: '斜杠命令菜单' },
      { keys: '@', desc: '提及' },
      { keys: '::: info + 空格', desc: '插入告示框' },
    ],
  },
]

const shortcutQuery = ref('')
const filteredShortcutGroups = computed(() => {
  const q = shortcutQuery.value
  return SHORTCUT_GROUPS.map((group) => ({
    title: group.title,
    items: group.items.filter((item) =>
      textMatchesQuery(shortcutSearchText(item.keys, item.desc), q),
    ),
  })).filter((group) => group.items.length > 0)
})

function toggleShortcutsPanel() {
  markToolbarMenuOpening()
  const next = !shortcutsOpen.value
  closeAllToolbarMenus()
  shortcutQuery.value = ''
  shortcutsOpen.value = next
}

type ColumnCount = 2 | 3 | 4 | 5 | 6

/** 分栏菜单：等宽 + 常用比例预设 */
const COLUMN_MENU_ITEMS: Array<
  | { type: 'label'; text: string }
  | { type: 'sep' }
  | { type: 'item'; label: string; cols: ColumnCount; ratios?: number[] }
> = [
  { type: 'label', text: '两栏' },
  { type: 'item', label: '均分（1:1）', cols: 2 },
  { type: 'item', label: '左窄右宽（1:2）', cols: 2, ratios: [1, 2] },
  { type: 'item', label: '左宽右窄（2:1）', cols: 2, ratios: [2, 1] },
  { type: 'sep' },
  { type: 'label', text: '三栏' },
  { type: 'item', label: '均分（1:1:1）', cols: 3 },
  { type: 'item', label: '中宽（1:2:1）', cols: 3, ratios: [1, 2, 1] },
  { type: 'sep' },
  { type: 'label', text: '更多分栏' },
  { type: 'item', label: '四栏', cols: 4 },
  { type: 'item', label: '五栏', cols: 5 },
  { type: 'item', label: '六栏', cols: 6 },
]

function insertColumns(cols: ColumnCount, ratios?: number[]) {
  const ed = editor.value
  if (!ed) return
  // 工具栏菜单用了 @mousedown.prevent，需显式 focus 后再插
  const ok = ed.chain().focus().setColumns(cols, ratios).run()
  if (!ok) {
    console.warn('[RTE] setColumns failed', { cols, ratios })
  }
  columnsOpen.value = false
  moreOpen.value = false
}

function togglePastePlain() {
  pasteFormatMode.value = pasteFormatMode.value === 'plain' ? 'keep' : 'plain'
  ElMessage.success(
    pastePlainTextMode.value ? '已开启：粘贴为纯文本' : '已关闭：粘贴为纯文本',
  )
}

/**
 * 读取剪贴板纯文本并按 Markdown 解析后插入光标处。
 *
 * 剪贴板同时带 text/plain 与 text/html 时（从网页、飞书、Notion 复制即是），
 * 浏览器默认走富文本粘贴；这里显式走 Markdown 解析。
 * 快捷键等价：⌘/Ctrl + ⇧ + M（对"下一次粘贴"生效）。
 */
async function pasteAsMarkdownNow() {
  const ed = editor.value
  if (!ed) return
  let text = ''
  try {
    text = await navigator.clipboard.readText()
  } catch {
    ElMessage.warning('浏览器未授权读取剪贴板，请改用 ⌘/Ctrl + ⇧ + M 后再粘贴')
    return
  }
  if (!text.trim()) {
    ElMessage.info('剪贴板里没有文本内容')
    return
  }
  const html = markdownToHtml(text)
  ed.chain().focus().insertContent(html).run()
  ElMessage.success(`已按 Markdown 粘贴：${text.length} 字符`)
  moreOpen.value = false
}

/** 粘贴后格式：保留 / 纯文本 / Markdown 智能（下一轮粘贴生效） */
const pasteFormatOpen = ref(false)
function setPasteFormatMode(mode: PasteFormatMode) {
  pasteFormatMode.value = mode
  try {
    localStorage.setItem(PASTE_FORMAT_KEY, mode)
  } catch {
    /* 隐私模式 */
  }
  const labels: Record<PasteFormatMode, string> = {
    keep: '保留原格式',
    plain: '粘贴为纯文本',
    markdown: 'Markdown 智能转换',
  }
  ElMessage.success(`粘贴格式：${labels[mode]}`)
  moreOpen.value = false
}

function cyclePasteFormatMode() {
  const order: PasteFormatMode[] = ['keep', 'plain', 'markdown']
  const i = order.indexOf(pasteFormatMode.value)
  setPasteFormatMode(order[(i + 1) % order.length]!)
}

/**
 * 行内 Markdown 语法开关。
 * 开启时输入 **粗体**、*斜体*、[文字](地址)、==高亮== 会直接转成富文本；
 * 关闭后这些符号保持原样，适合需要写出字面符号的场景。
 */
function toggleMarkdownInline() {
  const next = !markdownInlineEnabled.value
  setMarkdownInlineEnabled(next)
  ElMessage.success(next ? 'Markdown 行内语法：开' : 'Markdown 行内语法：关')
  moreOpen.value = false
}

function syncSpellcheckToDom() {
  const ed = editor.value
  if (!ed?.view?.dom) return
  ed.view.dom.setAttribute('spellcheck', spellcheckEnabled.value ? 'true' : 'false')
  ;(ed.view.dom as HTMLElement).spellcheck = spellcheckEnabled.value
}

function toggleSpellcheck() {
  spellcheckEnabled.value = !spellcheckEnabled.value
  syncSpellcheckToDom()
  ElMessage.success(
    spellcheckEnabled.value
      ? '已开启拼写检查（依赖浏览器词典，中文支持因浏览器而异）'
      : '已关闭拼写检查',
  )
  moreOpen.value = false
}

async function insertBookmark() {
  const ed = editor.value
  if (!ed) return
  const { from, to, empty } = ed.state.selection
  let label = ''
  if (!empty) {
    label = ed.state.doc.textBetween(from, to, ' ').trim().slice(0, 40)
  }
  if (!label) {
    const raw = await openRtePrompt({
      title: '插入书签',
      message: '书签名称将作为跳转锚点显示',
      placeholder: '书签名称',
      defaultValue: '书签',
      maxlength: 40,
    })
    if (raw == null) return
    label = raw.trim().slice(0, 40) || '书签'
  }
  if (empty) {
    const id = `bm-${Date.now().toString(36)}`
    ed.chain()
      .focus()
      .insertContent({
        type: 'text',
        text: label,
        marks: [{ type: 'bookmark', attrs: { id, label } }],
      })
      .run()
  } else {
    ed.chain().focus().setBookmark({ label }).run()
  }
  ElMessage.success(`已插入书签「${label}」`)
  moreOpen.value = false
}

function listBookmarks(): Array<{ id: string; label: string; from: number }> {
  const ed = editor.value
  if (!ed) return []
  const out: Array<{ id: string; label: string; from: number }> = []
  ed.state.doc.descendants((node, pos) => {
    if (!node.isText) return
    for (const m of node.marks) {
      if (m.type.name !== 'bookmark') continue
      const id = String(m.attrs.id || '')
      if (!id) continue
      out.push({
        id,
        label: String(m.attrs.label || id),
        from: pos,
      })
    }
  })
  return out
}

function jumpToBookmark(id: string) {
  const ed = editor.value
  if (!ed || !id) return
  const found = listBookmarks().find((b) => b.id === id)
  if (!found) {
    ElMessage.warning('未找到该书签')
    return
  }
  const $pos = ed.state.doc.resolve(found.from)
  const tr = ed.state.tr.setSelection(TextSelection.near($pos)).scrollIntoView()
  ed.view.dispatch(tr)
  ed.view.focus()
  // 高亮目标 DOM
  nextTick(() => {
    const el = ed.view.dom.querySelector(`#${CSS.escape(id)}`) as HTMLElement | null
    el?.classList.add('rte-bookmark-flash')
    setTimeout(() => el?.classList.remove('rte-bookmark-flash'), 1200)
  })
}

const bookmarkPanelOpen = ref(false)
function toggleBookmarkPanel() {
  bookmarkPanelOpen.value = !bookmarkPanelOpen.value
  moreOpen.value = false
}

function applyTextIndent(v: string) {
  const ed = editor.value
  if (!ed) return
  ed.chain()
    .focus()
    .setTextIndent(v || null)
    .run()
  bumpSpacing()
}

function applyTextDir(dir: 'ltr' | 'rtl' | '') {
  const ed = editor.value
  if (!ed) return
  ed.chain()
    .focus()
    .setTextDir(dir || null)
    .run()
  bumpSpacing()
}

function currentTextIndent(): string {
  void spacingTick.value
  const ed = editor.value
  if (!ed) return ''
  for (const type of ['paragraph', 'heading'] as const) {
    if (ed.isActive(type)) {
      const v = ed.getAttributes(type).textIndent
      return typeof v === 'string' ? v : ''
    }
  }
  return ''
}

function currentTextDir(): string {
  void spacingTick.value
  const ed = editor.value
  if (!ed) return ''
  for (const type of ['paragraph', 'heading'] as const) {
    if (ed.isActive(type)) {
      const v = ed.getAttributes(type).dir
      return v === 'rtl' || v === 'ltr' ? v : ''
    }
  }
  return ''
}

function currentQuoteStyle(): QuoteStyle {
  const ed = editor.value
  if (!ed || !ed.isActive('blockquote')) return 'default'
  const v = ed.getAttributes('blockquote').quoteStyle
  return v === 'emphasis' || v === 'verse' || v === 'default' ? v : 'default'
}

function applyQuoteStyle(style: QuoteStyle) {
  const ed = editor.value
  if (!ed) return
  const next = ed.isActive('blockquote') ? ed.chain().focus() : ed.chain().focus().toggleBlockquote()
  next.updateAttributes('blockquote', { quoteStyle: style }).run()
  moreOpen.value = false
  calloutOpen.value = false
}

const IMAGE_WIDTH_PRESETS: Array<{ label: string; value: string }> = [
  { label: '原始', value: '' },
  { label: '25%', value: '25%' },
  { label: '50%', value: '50%' },
  { label: '75%', value: '75%' },
  { label: '100%', value: '100%' },
]

function setImageDisplayWidth(w: string) {
  const ed = editor.value
  if (!ed || !isImageNodeSelected()) return
  ed.chain()
    .focus()
    .updateAttributes('image', imageDisplayWidthPatch(w))
    .run()
}

/* ========== Wave20 企业能力 ========== */
function runCaseTransform(mode: CaseMode) {
  const ed = editor.value
  if (!ed) return
  if (!applyCaseToSelection(ed, mode)) {
    ElMessage.info('请先选中要转换的文字')
    return
  }
  const labels = { upper: '全大写', lower: '全小写', title: '词首大写' }
  ElMessage.success(`已转换：${labels[mode]}`)
  caseMenuOpen.value = false
  moreOpen.value = false
}

function closeTextMenu() {
  caseMenuOpen.value = false
  moreOpen.value = false
}

function toggleSpoiler() {
  const ed = editor.value
  if (!ed) return
  closeTextMenu()
  if (ed.state.selection.empty) {
    ed.chain()
      .focus()
      .insertContent({ type: 'text', text: '点击揭晓', marks: [{ type: 'spoiler' }] })
      .run()
    ElMessage.success('已插入揭晓文字，点击可打开')
    return
  }
  const on = ed.isActive('spoiler')
  ed.chain().focus().toggleSpoiler().run()
  ElMessage.success(on ? '已取消揭晓' : '已设为揭晓文字，点击可打开')
}

function toggleDropCap() {
  const ed = editor.value
  if (!ed) return
  closeTextMenu()
  const on = !!(ed.getAttributes('paragraph').dropCap || ed.getAttributes('heading').dropCap)
  ed.chain().focus().toggleDropCap().run()
  ElMessage.success(on ? '已取消首字下沉' : '已开启首字下沉')
}

function textMenuActive(id: string): boolean {
  const ed = editor.value
  if (!ed) return false
  if (id === 'spoiler') return ed.isActive('spoiler')
  if (id === 'dropCap') return !!(ed.getAttributes('paragraph').dropCap || ed.getAttributes('heading').dropCap)
  return false
}

function runTextMenu(id: string) {
  if (id === 'upper' || id === 'lower' || id === 'title') {
    runCaseTransform(id)
    return
  }
  if (id === 'spoiler') {
    toggleSpoiler()
    return
  }
  if (id === 'dropCap') {
    toggleDropCap()
    return
  }
  const ed = editor.value
  if (!ed) return
  const labels: Record<string, string> = {
    half: '转为半角',
    full: '转为全角',
    pangu: '中英文加空格',
    squeeze: '去掉多余空格',
    sortLines: '按行排序',
    uniqueLines: '去掉重复行',
    numberLines: '给每行编号',
  }
  const mode = id as 'half' | 'full' | 'pangu' | 'squeeze' | 'sortLines' | 'uniqueLines' | 'numberLines'
  const result = applyTextTidy(ed, mode)
  closeTextMenu()
  if (result === 'applied') {
    ElMessage.success(`已整理：${labels[id] || '文字'}`)
    return
  }
  if (result === 'need-lines') {
    ElMessage.info('请选中连续的几段文字')
    return
  }
  ElMessage.info('没有需要改的文字')
}

function toggleEmphasisDot() {
  chain()?.toggleEmphasisDot().run()
}

async function copyAsMarkdown() {
  const ed = editor.value
  if (!ed) return
  try {
    const md = await copySelectionOrDocAsMarkdown(ed, headingAutoNumber.value)
    await navigator.clipboard.writeText(md)
    ElMessage.success('已复制为 Markdown')
  } catch (e) {
    console.error(e)
    ElMessage.error('复制失败（需剪贴板权限）')
  }
  moreOpen.value = false
}

async function insertToggleBlock() {
  const summary = await openRtePrompt({
    title: '插入折叠块',
    message: '点击标题可展开 / 收起内容',
    placeholder: '折叠标题',
    defaultValue: '折叠标题',
    maxlength: 80,
  })
  if (summary == null) return
  chain()?.insertToggleBlock({ summary: summary.trim() || '折叠标题' }).run()
  moreOpen.value = false
}


function insertLinkCardBlock() {
  openLinkCardDialog()
}

async function insertFootnoteAtCursor() {
  const ed = editor.value
  if (!ed) return
  const text = await openRtePrompt({
    title: '插入脚注',
    message: '脚注将显示为上标，并可在脚注区汇总',
    placeholder: '脚注内容',
    defaultValue: '',
    maxlength: 500,
  })
  if (text == null || !text.trim()) return
  const note = text.trim()
  const existing = matchingFootnote(ed.state.doc, note)
  const id = existing?.id || `fn-${Date.now().toString(36)}`
  const n = existing?.n || collectFootnotes(ed).length + 1
  if (ed.state.selection.empty) {
    ed.chain()
      .focus()
      .insertContent({
        type: 'text',
        text: `[${n}]`,
        marks: [{ type: 'footnote', attrs: { id, text: note, n } }],
      })
      .run()
  } else {
    ed.chain().focus().setFootnote({ id, text: note }).run()
  }
  renumberFootnotes(ed)
  footnotePanelOpen.value = true
  ElMessage.success('已插入脚注')
  moreOpen.value = false
}

function openFootnotePanel() {
  const ed = editor.value
  if (ed) renumberFootnotes(ed)
  footnotePanelOpen.value = !footnotePanelOpen.value
  moreOpen.value = false
}

function doRenumberCaptions() {
  const ed = editor.value
  if (!ed) return
  const r = renumberCaptions(ed)
  ElMessage.success(`题注已编号：图 ${r.images} · 表 ${r.tables}`)
  moreOpen.value = false
}

const qrDialogOpen = ref(false)
const qrEditingPos = ref<number | null>(null)
const qrDraft = ref<{
  text: string
  description: string
  presetId: string
  style: string
  errorLevel: string
  caption: boolean
  quiet?: number
} | null>(null)

function insertQrCode() {
  qrEditingPos.value = null
  qrDraft.value = null
  qrDialogOpen.value = true
  moreOpen.value = false
}

function openQrEditor(pos: number) {
  const node = editor.value?.state.doc.nodeAt(pos)
  const raw = String(node?.attrs?.qrMeta || '')
  if (!raw) return false
  try {
    qrDraft.value = JSON.parse(raw)
  } catch {
    return false
  }
  qrEditingPos.value = pos
  qrDialogOpen.value = true
  return true
}

async function insertQrArtwork(dataUrl: string, meta?: string) {
  try {
    const ed = editor.value
    if (!ed) return
    const attrs = { src: dataUrl, alt: '二维码', ...(meta ? { qrMeta: meta } : {}) }
    if (qrEditingPos.value != null && ed.state.doc.nodeAt(qrEditingPos.value)?.type.name === 'image') {
      ed.chain().focus().setNodeSelection(qrEditingPos.value).updateAttributes('image', attrs).run()
      ElMessage.success('已更新二维码')
    } else {
      ed.chain().focus().setImage(attrs).run()
      ElMessage.success('已插入二维码')
    }
    qrDialogOpen.value = false
    qrEditingPos.value = null
  } catch (e) {
    console.error(e)
    ElMessage.error('二维码生成失败')
  }
}

function speakSelection() {
  const ed = editor.value
  if (!ed) return
  const { from, to, empty } = ed.state.selection
  let text = ''
  if (!empty) text = ed.state.doc.textBetween(from, to, ' ')
  else {
    let sectionStart = 0
    ed.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading' && pos <= from) sectionStart = pos
    })
    const bits: string[] = []
    let inside = false
    ed.state.doc.descendants((node, pos) => {
      if (pos < sectionStart) return
      if (node.type.name === 'heading') {
        if (inside) return false
        inside = true
      }
      if (!inside && sectionStart === 0) inside = true
      if (!inside) return
      if (node.isText && node.text) bits.push(node.text)
      if (node.type.name === 'image') {
        const alt = String(node.attrs.alt || node.attrs.caption || '').trim()
        bits.push(alt || '图片')
      }
    })
    text = bits.join('。')
  }
  const resume = readSpeakResume(text)
  if (!speakText(text.slice(0, 4000), 'zh-CN', resume)) ElMessage.warning('当前环境不支持朗读')
  else ElMessage.success(resume > 0 ? '从上次停下的地方继续朗读' : '开始朗读（再次可点停止）')
  moreOpen.value = false
}

function stopSpeaking() {
  stopSpeak()
  ElMessage.info('已停止朗读')
}

function toggleSensitiveCheck() {
  sensitiveOn.value = !sensitiveOn.value
  editor.value?.commands.setSensitiveHighlight(sensitiveOn.value)
  ElMessage.success(sensitiveOn.value ? '已开启敏感词/错别字提示' : '已关闭敏感词提示')
  moreOpen.value = false
}

function toggleRevisionHighlight() {
  const ed = editor.value
  if (!ed) return
  if (!revisionOn.value) {
    ed.commands.captureRevisionBaseline()
    ed.commands.setRevisionHighlight(true)
    revisionOn.value = true
    ElMessage.success('已开启单机修订高亮（相对当前基线）')
  } else {
    ed.commands.setRevisionHighlight(false)
    revisionOn.value = false
    ElMessage.info('已关闭修订高亮')
  }
  moreOpen.value = false
}

function resetRevisionBaseline() {
  editor.value?.commands.captureRevisionBaseline()
  ElMessage.success('已重新标记修订基线')
}

function setEditorZoom(z: number) {
  editorZoom.value = z
  zoomMenuOpen.value = false
  moreOpen.value = false
}

function toggleFocusMode() {
  focusMode.value = !focusMode.value
  ElMessage.success(focusMode.value ? '专注模式' : '已退出专注模式')
  moreOpen.value = false
}

function toggleDarkEditor() {
  darkEditor.value = !darkEditor.value
  moreOpen.value = false
}

function togglePaperGuide() {
  paperGuide.value = !paperGuide.value
  moreOpen.value = false
}


/** —— Wave21：标题自动编号 / 样式集 / 列表样式 / 注音 / 结构块 / 检查 / 全屏 / 片段 —— */
watch(
  () => [props.panelId, current_data.value?.headingAutoNumByPanelId] as const,
  () => {
    if (!props.panelId) return
    headingAutoNumber.value = readHeadingAutoNum(current_data.value?.headingAutoNumByPanelId, props.panelId)
  },
  { immediate: true },
)

function toggleHeadingAutoNumber() {
  const next = !headingAutoNumber.value
  if (props.panelId && current_data.value) {
    documentStore.setPanelHeadingAutoNum(props.panelId, next)
    headingAutoNumber.value = readHeadingAutoNum(current_data.value.headingAutoNumByPanelId, props.panelId)
  } else {
    headingAutoNumber.value = next
  }
  moreOpen.value = false
  ElMessage.success(headingAutoNumber.value ? '已开启标题自动编号' : '已关闭标题自动编号')
}

function applyParaStyleId(id: WaveParaStyleId) {
  const ed = editor.value
  if (!ed) return
  applyParagraphStyle(ed, id)
  paraStyleOpen.value = false
  moreOpen.value = false
  ElMessage.success('已应用段落样式')
}

function applyListStyle(style: string) {
  const ed = editor.value
  if (!ed) return
  ed.chain().focus().setOrderedListStyle(style as any).run()
  listStyleOpen.value = false
  listOpen.value = false
  moreOpen.value = false
}

function ensureOrderedList(): boolean {
  const ed = editor.value
  if (!ed) return false
  if (ed.isActive('orderedList')) return true
  return ed.chain().focus().toggleOrderedList().run() && ed.isActive('orderedList')
}

function continueOrderedNumbering() {
  const ed = editor.value
  if (!ed || !ensureOrderedList()) return
  const found = orderedListContinuation(ed.state.doc, ed.state.selection.from)
  listOpen.value = false
  if (!found) {
    ElMessage.info('前面没有可延续的有序列表')
    return
  }
  ed.chain().focus().setOrderedListStart(found.next).run()
}

function restartOrderedNumbering() {
  const ed = editor.value
  if (!ed || !ensureOrderedList()) return
  ed.chain().focus().setOrderedListStart(1).run()
  listOpen.value = false
}

async function applyListStart() {
  const raw = await openRtePrompt({
    title: '列表起始序号',
    message: '有序列表从几开始？',
    defaultValue: '1',
    placeholder: '1',
    maxlength: 4,
  })
  if (raw == null) return
  const n = parseInt(raw.trim(), 10)
  if (!Number.isFinite(n) || n < 1) {
    ElMessage.warning('请输入正整数')
    return
  }
  if (!ensureOrderedList()) return
  editor.value?.chain().focus().setOrderedListStart(n).run()
  listStyleOpen.value = false
  listOpen.value = false
}

/**
 * 「列表从此处重编号」：把有序列表在当前项处切成两段，
 * 当前项及之后从 1 重新编号，前半段保持原编号。
 */
function renumberListFromHere() {
  const ed = editor.value
  if (!ed) return
  const plan = planListRenumber(ed.state.doc, ed.state.selection.from)
  listOpen.value = false
  if (!plan) {
    ElMessage.info('这里已经是列表的第一项，且从 1 开始')
    return
  }
  const list = ed.state.doc.nodeAt(plan.listPos)
  if (!list) return
  const items: any[] = []
  list.forEach((item: any) => items.push(item))
  const tr = ed.state.tr
  if (plan.itemIndex <= 0) {
    tr.setNodeMarkup(plan.listPos, undefined, { ...list.attrs, start: 1 })
  } else {
    const head = list.type.create(list.attrs, items.slice(0, plan.itemIndex))
    const tail = list.type.create({ ...list.attrs, start: 1 }, items.slice(plan.itemIndex))
    tr.replaceWith(plan.listPos, plan.listPos + list.nodeSize, [head, tail])
  }
  ed.view.dispatch(tr)
  ElMessage.success('已从这一项重新编号')
}

function toggleFirstLineIndent() {
  applyTextIndent(currentTextIndent() ? '' : FIRST_LINE_INDENT)
}

function setFirstLineIndent(on: boolean) {
  applyTextIndent(on ? FIRST_LINE_INDENT : '')
}

const linkButtonOpen = ref(false)

function paintLinkButton(tone: LinkButtonTone) {
  const ed = editor.value
  if (!ed) return
  linkButtonOpen.value = false
  if (!ed.isActive('linkButton')) {
    void insertLinkButton(tone)
    return
  }
  ed.chain().focus().updateAttributes('linkButton', { tone }).run()
}

async function insertLinkButton(tone: LinkButtonTone = 'blue') {
  const ed = editor.value
  if (!ed) return
  linkButtonOpen.value = false
  moreOpen.value = false
  const editing = ed.isActive('linkButton')
  const current = editing ? ed.getAttributes('linkButton') : {}
  const label = await openRtePrompt({
    title: '按钮文字',
    message: '按钮会打开你填的网页。编辑时用 Ctrl 或 ⌘ 点击打开。',
    defaultValue: String(current.label || '打开链接'),
    maxlength: 40,
  })
  if (label == null) return
  const hrefRaw = await openRtePrompt({
    title: '打开的链接',
    placeholder: 'https://',
    defaultValue: String(current.href || ''),
    maxlength: 500,
  })
  if (hrefRaw == null) return
  const href = safeLinkButtonHref(hrefRaw)
  if (!href) {
    ElMessage.warning('请输入 http 或 https 链接')
    return
  }
  const attrs = { label: label.trim() || '打开链接', href, tone }
  if (editing) ed.chain().focus().updateAttributes('linkButton', attrs).run()
  else ed.chain().focus().insertLinkButton(attrs).run()
}

async function editLinkButton() {
  const ed = editor.value
  if (!ed || !ed.isActive('linkButton')) return
  linkButtonOpen.value = false
  const attrs = ed.getAttributes('linkButton')
  const label = await openRtePrompt({
    title: '按钮文字',
    defaultValue: String(attrs.label || '打开链接'),
    maxlength: 40,
  })
  if (label == null) return
  const hrefRaw = await openRtePrompt({
    title: '打开的链接',
    defaultValue: String(attrs.href || ''),
    maxlength: 500,
  })
  if (hrefRaw == null) return
  const href = safeLinkButtonHref(hrefRaw)
  if (!href) {
    ElMessage.warning('请输入 http 或 https 链接')
    return
  }
  ed.chain().focus().updateAttributes('linkButton', { label: label.trim() || '打开链接', href }).run()
}

async function insertRubyAnnotation() {
  const ed = editor.value
  if (!ed) return
  const sel = ed.state.selection
  if (sel.empty) {
    ElMessage.info('请先选中要注音的文字')
    return
  }
  const ann = await openRtePrompt({
    title: '注音 / 拼音',
    message: '为选中文字添加注音（显示在字上方）',
    placeholder: '如：pin yin',
    maxlength: 80,
  })
  if (ann == null) return
  if (!ann.trim()) {
    ed.chain().focus().unsetRuby().run()
    ElMessage.success('已清除注音')
    return
  }
  ed.chain().focus().setRuby(ann.trim()).run()
  ElMessage.success('已添加注音')
}

async function insertAutoRuby() {
  const ed = editor.value
  if (!ed) return
  if (ed.state.selection.empty) {
    ElMessage.info('请先选中要注音的文字')
    return
  }
  // 拼音库按需加载：第一次点「自动注音」时先把它拉进来。
  await loadPinyin()
  const marked = applyAutoRuby(ed)
  if (!marked) {
    ElMessage.info('选区里没有可以自动注音的汉字')
    return
  }
  ElMessage.success(`已为 ${marked} 个字自动加上拼音`)
}

function insertTimelineBlock() {
  editor.value?.chain().focus().insertTimeline().run()
  moreOpen.value = false
  ElMessage.success('已插入时间线')
}

/** 在光标所在节点下方追加节点；光标不在时间线里就新建一条。 */
function addTimelineNode() {
  const ed = editor.value
  if (!ed) return
  ed.chain().focus().addTimelineItem().run()
  ElMessage.success('已添加时间线节点')
}

/** 删除光标所在的节点；只有一个节点时整条时间线一起删。 */
function deleteTimelineNode() {
  const ed = editor.value
  if (!ed) return
  const ok = ed.chain().focus().deleteTimelineItem().run()
  if (ok) ElMessage.success('已删除时间线节点')
  else ElMessage.info('请先把光标放到时间线的某个节点上')
}

async function insertStatusChipBlock() {
  const label = await openRtePrompt({
    title: '状态徽章',
    message: '输入徽章文字（如：进行中）',
    defaultValue: '进行中',
    maxlength: 20,
  })
  if (label == null) return
  const toneRaw = await openRtePrompt({
    title: '徽章颜色',
    message: 'gray / blue / green / orange / red / purple',
    defaultValue: 'blue',
    maxlength: 12,
  })
  if (toneRaw == null) return
  const tone = (STATUS_CHIP_TONES as readonly { value: string }[]).some(
    (x) => x.value === toneRaw.trim(),
  )
    ? toneRaw.trim()
    : 'blue'
  editor.value
    ?.chain()
    .focus()
    .insertStatusChip({ label: label.trim() || '状态', tone: tone as any })
    .run()
  ElMessage.success('已插入状态徽章')
}

async function insertProgressBarBlock() {
  const raw = await openRtePrompt({
    title: '进度条',
    message: '进度 0–100',
    defaultValue: '60',
    maxlength: 3,
  })
  if (raw == null) return
  const label = await openRtePrompt({
    title: '进度说明',
    message: '可选标签',
    defaultValue: '完成度',
    maxlength: 40,
  })
  if (label == null) return
  editor.value
    ?.chain()
    .focus()
    .insertProgressBar({ percent: parseFloat(raw) || 0, label: label.trim() })
    .run()
  ElMessage.success('已插入进度条')
}

async function insertTabsBlockAtCursor() {
  const raw = await openRtePrompt({
    title: '标签页',
    message: '用逗号或顿号分隔标签名（至少 2 个）',
    defaultValue: '概览,细节,附录',
    maxlength: 80,
  })
  if (raw == null) return
  const titles = raw
    .split(/[,，、]/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (titles.length < 2) {
    ElMessage.warning('至少两个标签')
    return
  }
  editor.value?.chain().focus().insertTabsBlock(titles).run()
  ElMessage.success('已插入标签页')
}

function insertDiagramAtCursor() {
  editor.value?.chain().focus().insertDiagramBlock().run()
  ElMessage.success('已插入图块')
}

function insertQueryAtCursor() {
  editor.value?.chain().focus().insertQueryBlock().run()
  ElMessage.success('已插入查询块')
}

function insertMermaidAtCursor(id?: string) {
  editor.value?.chain().focus().insertMermaidBlock(mermaidTemplate(id)).run()
  moreOpen.value = false
  ElMessage.success('已插入流程图，可直接改步骤名称')
}

/** 文档里的图表块数量（超过上限会提示）。 */
function countEchartsBlocks(): number {
  const ed = editor.value
  if (!ed) return 0
  let count = 0
  ed.state.doc.descendants((node) => {
    if (node.type.name === 'echartsBlock') count += 1
  })
  return count
}

/** 光标所在表格的数据（表头 + 数据行），不在表格里返回 null。 */
function currentEchartsTableData(): EchartsTableData | null {
  const ed = editor.value
  if (!ed) return null
  const { $from } = ed.state.selection
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth)
    if (node.type.name !== 'table') continue
    const rows: string[][] = []
    node.forEach((row) => {
      const cells: string[] = []
      row.forEach((cell) => {
        cells.push(cell.textContent.trim())
      })
      rows.push(cells)
    })
    if (rows.length < 2) return null
    return { headers: rows[0] || [], rows: rows.slice(1) }
  }
  return null
}

/** 当前展开的图表分类下拉（工具栏上的 9 个一级分类各一个）。null 表示都收起。 */
const echartsGroupMenuKey = ref<string | null>(null)
const echartsDialogOpen = ref(false)
const echartsDialogTable = ref<EchartsTableData | null>(null)
const echartsDialogType = ref<EchartsChartType>('bar')
const echartsDialogTemplateId = ref('')
const echartsDialogTitle = ref('')
const echartsDialogUseTable = ref(false)
const echartsDialogTableRef = ref('')
/** 工具栏下拉里展开的类别（null 表示全折叠）。 */
const echartsOpenCategory = ref<string | null>(null)

function echartsTypeLabel(type: EchartsChartType): string {
  return ECHARTS_CHART_TYPES.find((item) => item.value === type)?.label || '图表'
}

/** 插入一个带示例数据的可用图表。 */
function currentTableXref(): string {
  const ed = editor.value
  if (!ed) return ''
  const { $from } = ed.state.selection
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth)
    if (node.type.name === 'table') return String(node.attrs.xrefId || '')
  }
  return ''
}

function insertEchartsBlockAtCursor(
  type: EchartsChartType,
  opts: { title?: string; table?: EchartsTableData | null; tableRef?: string } = {},
) {
  const ed = editor.value
  if (!ed) return
  const count = countEchartsBlocks()
  if (count >= ECHARTS_MAX_PER_DOCUMENT) {
    ElMessage.warning(
      `单文档图表已达 ${ECHARTS_MAX_PER_DOCUMENT} 个，继续插入会拖慢页面（建议拆分文档）`,
    )
  }
  const option = buildTemplateOption(type, {
    title: opts.title || '',
    table: opts.table ?? null,
  })
  ed.chain()
    .focus()
    .insertEchartsBlock({
      option: serializeEchartsOption(option),
      chartType: type,
      theme: 'light',
      renderer: 'svg',
      tableRef: opts.tableRef || '',
    })
    .run()
  echartsGroupMenuKey.value = null
  moreOpen.value = false
  ElMessage.success(`已插入${echartsTypeLabel(type)}（选中图表可在属性面板改类型 / 改数据）`)
}

/** 按模板 id 插入（工具栏下拉 / 对话框共用）。 */
function insertEchartsTemplateById(
  templateId: string,
  opts: { title?: string; table?: EchartsTableData | null; tableRef?: string } = {},
) {
  const ed = editor.value
  if (!ed) return
  const template = findEchartsTemplate(templateId)
  if (!template) return
  const count = countEchartsBlocks()
  if (count >= ECHARTS_MAX_PER_DOCUMENT) {
    ElMessage.warning(
      `单文档图表已达 ${ECHARTS_MAX_PER_DOCUMENT} 个，继续插入会拖慢页面（建议拆分文档）`,
    )
  }
  const option = buildEchartsTemplateOption(templateId, {
    title: opts.title || '',
    table: opts.table ?? null,
  })
  if (!option) return
  ed.chain()
    .focus()
    .insertEchartsBlock({
      option: serializeEchartsOption(option),
      chartType: template.categoryId,
      theme: 'light',
      renderer: template.renderer,
      tableRef: opts.tableRef || '',
    })
    .run()
  echartsGroupMenuKey.value = null
  echartsOpenCategory.value = null
  moreOpen.value = false
  moreChartGroupKey.value = ''
  ElMessage.success(`已插入${template.label}（选中图表可在属性面板改类型 / 改数据）`)
}

/** 下拉里展开 / 收起某个类别。 */
function toggleEchartsCategory(categoryId: string) {
  echartsOpenCategory.value = echartsOpenCategory.value === categoryId ? null : categoryId
}

/** 一键生成面板：选类型 + 可选标题 + 可选用表格数据。 */
function openEchartsDialog() {
  echartsDialogTable.value = currentEchartsTableData()
  echartsDialogType.value = 'bar'
  echartsDialogTemplateId.value = 'bar-basic'
  echartsDialogTitle.value = ''
  echartsDialogUseTable.value = !!echartsDialogTable.value
  echartsDialogTableRef.value = currentTableXref()
  echartsDialogOpen.value = true
  echartsGroupMenuKey.value = null
  moreOpen.value = false
}

/** 对话框里切换类别（同步选中该类别的第一个子类型）。 */
function selectEchartsDialogCategory(categoryId: string) {
  echartsDialogType.value = categoryId
  const category = ECHARTS_CATEGORIES.find((item) => item.id === categoryId)
  if (category?.templates[0]) echartsDialogTemplateId.value = category.templates[0].id
}

function applyEchartsDialog(payload: {
  type: EchartsChartType
  templateId: string
  title: string
  useTable: boolean
}) {
  const table = payload.useTable
    ? echartsDialogTable.value || currentEchartsTableData()
    : null
  const tableRef = payload.useTable ? echartsDialogTableRef.value || currentTableXref() : ''
  const templateId = payload.templateId || ''
  if (templateId) {
    insertEchartsTemplateById(templateId, { title: payload.title, table, tableRef })
  } else {
    insertEchartsBlockAtCursor(payload.type, { title: payload.title, table, tableRef })
  }
  echartsDialogOpen.value = false
}


function openXrefDialog() {
  const ed = editor.value
  if (!ed) return
  xrefTargets.value = collectCrossRefTargets(ed)
  xrefQuery.value = ''
  xrefIndex.value = 0
  xrefDialogOpen.value = true
  moreOpen.value = false
  focusOpenDialog()
}

function onXrefDialogKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    xrefDialogOpen.value = false
    return
  }
  const items = filteredXrefTargets.value
  const next = stepMenuIndex(xrefIndex.value, items.length, event.key)
  if (next != null) {
    event.preventDefault()
    xrefIndex.value = next
    return
  }
  if (event.key === 'Enter') {
    const target = items[xrefIndex.value]
    if (!target) return
    event.preventDefault()
    confirmInsertXref(target)
  }
}

function confirmInsertXref(target: (typeof xrefTargets.value)[number]) {
  editor.value
    ?.chain()
    .focus()
    .insertCrossRef({
      kind: target.kind,
      targetId: target.id,
      label: target.label,
    })
    .run()
  xrefDialogOpen.value = false
  ElMessage.success('已插入交叉引用')
}

function insertMentionFromToolbar() {
  const ed = editor.value
  if (!ed) return
  // 提前把通讯录拉回来，@ 菜单打开时直接是真人
  void directoryPeople.loadDirectoryUsers()
  ed.chain().focus().insertContent('@').run()
  moreOpen.value = false
  ElMessage.info('已插入 @，请继续选择提及对象')
}

/** —— 选区气泡：复制 / 转链接 / 转表格 / 改写 —— */
/** 选区气泡里展开的二级菜单（颜色、改写等）。 */
const bubbleRewrite = ref<string | null>(null)

function selectionRange(): { from: number; to: number; text: string } | null {
  const ed = editor.value
  if (!ed) return null
  const { from, to } = ed.state.selection
  if (from === to) return null
  const text = ed.state.doc.textBetween(from, to, '\n')
  return { from, to, text }
}

/** 复制选中的文字。 */
async function copySelectedText() {
  const range = selectionRange()
  if (!range) {
    ElMessage.info('先选中一段文字')
    return
  }
  if (!range.text.trim()) {
    ElMessage.info('选区里没有文字')
    return
  }
  try {
    await navigator.clipboard.writeText(range.text)
    ElMessage.success('已复制选中文字')
  } catch {
    ElMessage.error('复制失败，请手动复制')
  }
}

/** 把选中的文字变成链接。 */
async function selectionToLink() {
  const range = selectionRange()
  if (!range) {
    ElMessage.info('先选中要加链接的文字')
    return
  }
  const href = await openRtePrompt({
    title: '把选中文字变成链接',
    message: '填一个 http(s) 地址。留空则取消。',
    placeholder: 'https://',
    confirmLabel: '设为链接',
  })
  const url = (href || '').trim()
  if (!url) return
  if (!/^https?:\/\//i.test(url)) {
    ElMessage.warning('链接需要以 http:// 或 https:// 开头')
    return
  }
  editor.value?.chain().focus().setLink({ href: url }).run()
  noteExternalLink(url)
  ElMessage.success('已设为链接')
}

/** 把选中的文字转成表格：按行拆行，按制表符拆列。 */
function selectionToTable() {
  const ed = editor.value
  const range = selectionRange()
  if (!ed || !range) {
    ElMessage.info('先选中要转成表格的文字')
    return
  }
  const lines = range.text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/g, ''))
    .filter((line) => line.trim().length > 0)
  if (!lines.length) {
    ElMessage.info('选区里没有可转换的文字')
    return
  }
  const rows = lines.map((line) => line.split('\t').map((cell) => cell.trim()))
  const cols = Math.max(...rows.map((row) => row.length))
  const body = rows
    .map((row) => {
      const cells = Array.from({ length: cols }, (_, i) => row[i] ?? '')
      return `<tr>${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`
    })
    .join('')
  const html = `<table><tbody>${body}</tbody></table>`
  ed.chain().focus().insertContentAt({ from: range.from, to: range.to }, html).run()
  ElMessage.success('已转成表格')
}

function pageOrigin(): string {
  if (typeof location === 'undefined' || !location.origin || location.origin === 'null') return ''
  return location.origin
}

function auditActor(): string {
  return rteAuthor().name
}

function recordAudit(action: AuditAction, detail: string) {
  auditLog.value = appendAudit(auditLog.value, {
    at: Date.now(),
    action,
    detail,
    actor: auditActor(),
  })
  const panelId = props.panelId
  if (panelId && current_data.value) documentStore.setPanelAuditLog(panelId, auditLog.value)
}

watch(
  () => [
    props.panelId,
    current_data.value?.watermarkByPanelId,
    current_data.value?.outboundPolicyByPanelId,
    current_data.value?.auditLogByPanelId,
  ] as const,
  () => {
    if (!props.panelId) return
    const mark = readWatermark(current_data.value?.watermarkByPanelId, props.panelId)
    const policy = readOutboundPolicy(current_data.value?.outboundPolicyByPanelId, props.panelId)
    watermark.value = mark
    outboundPolicy.value = policy
    auditLog.value = readAuditLog(current_data.value?.auditLogByPanelId, props.panelId)
    if (governOpen.value) return
    watermarkDraft.value = mark.text
    outboundHostsDraft.value = policy.hosts.join('\n')
  },
  { immediate: true },
)

function refreshExternalLinks() {
  externalLinkRows.value = externalHrefRows(editor.value?.getHTML() || '', pageOrigin())
}

function openGovern(tab: 'watermark' | 'outbound' | 'audit' | 'ai') {
  governTab.value = tab
  watermarkDraft.value = watermark.value.text
  outboundHostsDraft.value = outboundPolicy.value.hosts.join('\n')
  outboundHostInput.value = ''
  if (tab === 'outbound') refreshExternalLinks()
  governOpen.value = true
  moreOpen.value = false
}

function saveWatermark() {
  const next: PanelWatermark = {
    enabled: watermarkDraft.value.trim().length > 0,
    text: watermarkDraft.value,
  }
  const normalized = readWatermark({ draft: next }, 'draft')
  if (watermark.value.enabled === normalized.enabled && watermark.value.text === normalized.text) {
    ElMessage.info(normalized.enabled ? '水印没有变化' : '水印已经关闭')
    return
  }
  watermark.value = normalized
  watermarkDraft.value = normalized.text
  const panelId = props.panelId
  if (panelId && current_data.value) documentStore.setPanelWatermark(panelId, normalized)
  recordAudit('watermark', normalized.enabled ? `开启「${normalized.text}」` : '关闭水印')
  ElMessage.success(normalized.enabled ? `已加上水印「${normalized.text}」` : '已关闭水印')
}

function applyWatermarkPreset(text: string) {
  watermarkDraft.value = text
}

function onWatermarkDraftInput(event: Event) {
  watermarkDraft.value = (event.target as HTMLInputElement).value
}

/** 白名单主机输入框（新增主机用）。 */
const outboundHostInput = ref('')

/**
 * 白名单主机列表（草稿态）。
 * 直接从 outboundHostsDraft 解析，保证「看到的芯片」和「保存时写入的名单」始终一致。
 */
const outboundHostList = computed(() => {
  const out: string[] = []
  const seen = new Set<string>()
  for (const part of outboundHostsDraft.value.split(/[\s,，]+/)) {
    const host = normalizeHost(part)
    if (!host || seen.has(host)) continue
    seen.add(host)
    out.push(host)
  }
  return out
})

function onOutboundHostInput(event: Event) {
  outboundHostInput.value = (event.target as HTMLInputElement).value
}

/** 加入一个白名单主机。 */
function addOutboundHost() {
  const host = normalizeHost(outboundHostInput.value)
  if (!host) {
    ElMessage.warning('请输入主机名，例如 feishu.cn')
    return
  }
  if (outboundHostList.value.includes(host)) {
    ElMessage.info('这个主机已经在白名单里了')
    outboundHostInput.value = ''
    return
  }
  if (outboundHostList.value.length >= OUTBOUND_HOST_LIMIT) {
    ElMessage.warning(`白名单最多 ${OUTBOUND_HOST_LIMIT} 个主机`)
    return
  }
  outboundHostsDraft.value = [...outboundHostList.value, host].join('\n')
  outboundHostInput.value = ''
}

/** 移除一个白名单主机。 */
function removeOutboundHost(host: string) {
  outboundHostsDraft.value = outboundHostList.value.filter((item) => item !== host).join('\n')
}

/** 某个链接是否命中白名单（命中则直接打开，不弹确认）。 */
function isOutboundHostAllowed(href: string) {
  return hostAllowed(outboundPolicy.value, href)
}

function saveOutboundPolicy() {
  const hosts = outboundHostsDraft.value.split(/[\s,，]+/).map((item) => normalizeHost(item)).filter(Boolean)
  const next: OutboundPolicy = {
    confirmExternal: outboundPolicy.value.confirmExternal,
    hosts,
  }
  outboundPolicy.value = { ...DEFAULT_OUTBOUND_POLICY, ...next, hosts: [...new Set(hosts)] }
  outboundHostsDraft.value = outboundPolicy.value.hosts.join('\n')
  const panelId = props.panelId
  if (panelId && current_data.value) documentStore.setPanelOutboundPolicy(panelId, outboundPolicy.value)
  recordAudit(
    'policy',
    `${outboundPolicy.value.confirmExternal ? '打开前确认' : '直接打开'}，白名单 ${outboundPolicy.value.hosts.length} 个`,
  )
  ElMessage.success('已保存外链策略')
}

function toggleOutboundConfirm() {
  outboundPolicy.value = {
    ...outboundPolicy.value,
    confirmExternal: !outboundPolicy.value.confirmExternal,
  }
  const panelId = props.panelId
  if (panelId && current_data.value) documentStore.setPanelOutboundPolicy(panelId, outboundPolicy.value)
}

function requestOpenHref(href: string) {
  const kind = classifyHref(href, pageOrigin())
  if (kind === 'empty') {
    ElMessage.warning('没有可打开的链接')
    return
  }
  if (kind === 'unsafe') {
    recordAudit('outbound-block', href)
    ElMessage.warning('已拦截不安全链接')
    return
  }
  if (kind !== 'external') {
    if (/^(https?:|mailto:|\/|#)/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
    else ElMessage.warning('链接协议不受支持')
    return
  }
  const open = () => {
    recordAudit('outbound-open', href)
    window.open(href, '_blank', 'noopener,noreferrer')
  }
  if (!outboundPolicy.value.confirmExternal || hostAllowed(outboundPolicy.value, href)) {
    open()
    return
  }
  const host = linkHost(href) || href
  void ElMessageBox.confirm(`即将打开外链 ${host}。确认后才会离开本文。`, '外链确认', {
    confirmButtonText: '打开',
    cancelButtonText: '取消',
    type: 'warning',
    appendTo: 'body',
    modalClass: 'rte-outbound-confirm',
  }).then(() => {
    open()
  }).catch(() => {
    recordAudit('outbound-block', host)
  })
}

function noteExternalLink(href: string) {
  if (classifyHref(href, pageOrigin()) === 'external') recordAudit('link-set', href)
}

/**
 * 文内改写。只用选区和紧挨着的上文，不调用外部模型。
 */
function rewriteSelection(mode: InlineAiMode) {
  const ed = editor.value
  const range = selectionRange()
  if (!ed || !range) {
    ElMessage.info('先选中要改写的文字')
    return
  }
  const context = ed.state.doc.textBetween(Math.max(0, range.from - 80), range.from, '\n')
  const result = rewriteWithContext(mode, range.text, context)
  if (!result) {
    ElMessage.info('这段文字不用改')
    bubbleRewrite.value = null
    return
  }
  ed.chain()
    .focus()
    .insertContentAt({ from: range.from, to: range.to }, result.html ?? result.text)
    .run()
  bubbleRewrite.value = null
  governOpen.value = false
  recordAudit('ai', `${inlineAiLabel(mode)}：${range.text.slice(0, 40)}`)
  ElMessage.success(`已${inlineAiLabel(mode)}`)
}


function runDeepOptimize(options?: { quiet?: boolean }) {
  const ed = editor.value
  if (!ed) return
  const result = deepOptimizeDocument(ed)
  wave21ReportTitle.value = '深度优化'
  const lines = result.lines.slice()
  if (!result.changes.length) lines.unshift({ text: '没有需要自动修改的地方。', done: true })
  if (suggesting.value && result.changes.length) {
    lines.splice(result.changes.length, 0, { text: '文字修改已记成修订，可逐条接受或拒绝。', done: true })
  }
  wave21ReportLines.value = lines
  wave21ReportOpen.value = true
  moreOpen.value = false
  if (options?.quiet) return
  const pending = lines.filter((line) => !line.done && line.text !== '下面这些仍要手工处理：').length
  if (result.changes.length && pending) ElMessage.success(`已深度优化 ${result.changes.length} 项，还有 ${pending} 项待处理`)
  else if (result.changes.length) ElMessage.success(`已深度优化 ${result.changes.length} 项`)
  else if (pending) ElMessage.info(`还有 ${pending} 项待处理`)
  else ElMessage.success('文档已经比较整齐')
}

function applyOptimizeAction(action: OptimizeAction) {
  const ed = editor.value
  if (!ed) return
  if (action.id === 'continueList') {
    if (!continueOrderedList(ed.view, action.pos)) {
      ElMessage.info('这个列表现在接不上编号')
      return
    }
    runDeepOptimize({ quiet: true })
    ElMessage.success('已接上编号')
    return
  }
  if (action.id === 'makeHeader') {
    if (!promoteTableHeader(ed.view, action.pos)) {
      ElMessage.info('这一行现在不能标成表头')
      return
    }
    runDeepOptimize({ quiet: true })
    ElMessage.success('已把第一行标成表头')
    return
  }
  const layout = action.id === 'layout12' ? '12' : action.id === 'layout21' ? '21' : action.id === 'layoutRows' ? 'rows' : null
  if (!layout || !setGroupLayout(ed.view, action.pos, layout, { suggest: suggesting.value })) {
    ElMessage.info('这组图片现在不能套用该布局')
    return
  }
  runDeepOptimize({ quiet: true })
  ElMessage.success(layout === '12' ? '已排成 12' : layout === '21' ? '已排成 21' : '已排成上下两行')
}

function appendOptimizeChecklist() {
  const ed = editor.value
  if (!ed) return
  const items = wave21ReportLines.value
    .filter((line) => !line.done && line.text !== '下面这些仍要手工处理：')
    .map((line) => line.text)
  const taskList = ed.schema.nodes.taskList
  const taskItem = ed.schema.nodes.taskItem
  const paragraph = ed.schema.nodes.paragraph
  const heading = ed.schema.nodes.heading
  if (!items.length || !taskList || !taskItem || !paragraph || !heading) return
  const list = taskList.create(
    null,
    items.map((text) => taskItem.create({ checked: false }, paragraph.create(null, ed.schema.text(text)))),
  )
  const title = heading.create({ level: 2 }, ed.schema.text('优化清单'))
  const end = ed.state.doc.content.size
  ed.view.dispatch(ed.state.tr.insert(end, [title, list]).scrollIntoView())
  wave21ReportOpen.value = false
  ElMessage.success('已把待处理项写到文末')
}

function runHeadingHierarchyCheck() {
  const ed = editor.value
  if (!ed) return
  const issues = checkHeadingHierarchy(ed)
  wave21ReportTitle.value = '标题层级检查'
  if (!issues.length) {
    wave21ReportLines.value = [{ text: '未发现问题：标题层级连续且非空。' }]
  } else {
    wave21ReportLines.value = issues.map((it) => ({
      text: `H${it.level}「${it.text}」— ${it.message}`,
      pos: it.pos,
    }))
  }
  wave21ReportOpen.value = true
  moreOpen.value = false
}

function runDeadLinkCheck() {
  const ed = editor.value
  if (!ed) return
  const issues = checkDocumentLinks(ed)
  wave21ReportTitle.value = '死链 / 空链检查'
  if (!issues.length) {
    wave21ReportLines.value = [{ text: '未发现空链接或不安全协议链接。' }]
  } else {
    wave21ReportLines.value = issues.map((it) => ({
      text: `${it.message}｜「${it.text || '(无文本)'}」 ${it.href || ''}`.trim(),
      pos: it.pos,
    }))
  }
  wave21ReportOpen.value = true
  moreOpen.value = false
}

function jumpWave21Report(pos?: number) {
  if (pos == null || !editor.value) return
  jumpToPos(editor.value, pos)
  wave21ReportOpen.value = false
}

function openReadTimeDialog() {
  readTimeDialogOpen.value = true
  moreOpen.value = false
}

function toggleImmersiveFullscreen() {
  immersiveFullscreen.value = !immersiveFullscreen.value
  moreOpen.value = false
  ElMessage.success(immersiveFullscreen.value ? '已进入全屏沉浸' : '已退出全屏')
}

function onImmersiveKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && immersiveFullscreen.value) {
    immersiveFullscreen.value = false
  }
}

function openSnippetDialog() {
  snippetList.value = loadSnippets()
  snippetEditing.value = null
  snippetTitle.value = ''
  snippetBody.value = ''
  snippetDialogOpen.value = true
  moreOpen.value = false
}

function insertSnippet(sn: RteSnippet) {
  editor.value?.chain().focus().insertContent(sn.body).run()
  snippetDialogOpen.value = false
  ElMessage.success(`已插入「${sn.title}」`)
}

function startEditSnippet(sn: RteSnippet | null) {
  snippetEditing.value = sn
  snippetTitle.value = sn?.title || ''
  snippetBody.value = sn?.body || ''
}

function saveSnippetForm() {
  const title = snippetTitle.value.trim()
  const body = snippetBody.value.trim()
  if (!title || !body) {
    ElMessage.warning('请填写标题与内容')
    return
  }
  const list = [...snippetList.value]
  if (snippetEditing.value) {
    const i = list.findIndex((x) => x.id === snippetEditing.value!.id)
    if (i >= 0) list[i] = { ...list[i]!, title, body }
  } else {
    list.push({ id: `s-${Date.now().toString(36)}`, title, body })
  }
  snippetList.value = list
  saveSnippets(list)
  snippetEditing.value = null
  snippetTitle.value = ''
  snippetBody.value = ''
  ElMessage.success('片段已保存')
}

function deleteSnippet(sn: RteSnippet) {
  const list = snippetList.value.filter((x) => x.id !== sn.id)
  snippetList.value = list.length ? list : [...DEFAULT_SNIPPETS]
  saveSnippets(snippetList.value)
  ElMessage.success('已删除片段')
}

function currentImageAttr(name: string): string {
  const ed = editor.value
  if (!ed || !isImageNodeSelected()) return ''
  const value = ed.getAttributes('image')?.[name]
  return typeof value === 'string' ? value : ''
}

function setImageBorderRadius(v: string) {
  editor.value?.chain().focus().updateAttributes('image', { borderRadius: v || null }).run()
}
function setImageBoxShadow(v: string) {
  editor.value?.chain().focus().updateAttributes('image', { boxShadow: v || null }).run()
}
function setImageBorderStyle(v: string) {
  editor.value?.chain().focus().updateAttributes('image', { borderStyle: v || null }).run()
}

function showCjkTypographyTip() {
  ElMessage.info('已启用轻量中文禁则样式（避头尾/标点挤压）；完整排版引擎请用导出 PDF/打印校对')
  moreOpen.value = false
}

async function openPrintPreview() {
  const ed = editor.value
  if (!ed) {
    ElMessage.warning('编辑器未就绪')
    return
  }
  const accepted = htmlWithSuggestionsAccepted(ed.getHTML() || '<p></p>')
  // 打印预览里图表要是真图：复用导出用的白底快照（预览纸面里不是空白块）
  let body = accepted
  try {
    body = await buildExportHtmlWithCharts({
      editorHtml: accepted,
      root: rteRootEl.value,
    })
  } catch {
    body = accepted
  }
  try {
    body = await rewritePrintMediaSrc(body, rteRootEl.value)
  } catch {
    /* 图片地址换不成时仍用原文，避免预览打不开 */
  }
  printBaseHtml.value = body
  printSelectionHtml.value = selectedEditorHtml()
  composePrintPreview()
  scheduleMeasure()
  printPreviewOpen.value = true
  moreOpen.value = false
  recordAudit('export', '打印预览')
}

function selectedEditorHtml(): string {
  const ed = editor.value
  if (!ed || ed.state.selection.empty) return ''
  const slice = ed.state.selection.content()
  const serializer = DOMSerializer.fromSchema(ed.schema)
  const frag = serializer.serializeFragment(slice.content)
  const holder = document.createElement('div')
  holder.appendChild(frag)
  return holder.innerHTML
}

function composePrintPreview() {
  const body = composePrintBody(printBaseHtml.value, printSelectionHtml.value, {
    hideComments: printHideComments.value,
    selectionOnly: printSelectionOnly.value,
    captionToc: printCaptionToc.value,
  })
  const title = (localTitle.value || '').trim()
  printPreviewHtml.value = title
    ? `<h1 class="rte-print-title">${escapeHtml(title)}</h1>${body}`
    : body
}

function closePrintPreview() {
  printPreviewOpen.value = false
  printPreviewHtml.value = ''
}

function printEditor() {
  const root = rteRootEl.value
  if (!root) {
    ElMessage.warning('编辑器未就绪')
    return
  }
  applyPrintPageStyle(pageSize.value)
  syncPrintTableHeads(root)
  const oddEvenCss = printPageSideCss(pageChrome.value)
  let oddEvenStyle: HTMLStyleElement | null = null
  if (oddEvenCss) {
    oddEvenStyle = document.createElement('style')
    oddEvenStyle.id = 'rte-print-odd-even'
    oddEvenStyle.textContent = oddEvenCss
    document.head.appendChild(oddEvenStyle)
  }
  root.classList.add('rte-printing')
  // 嵌入区块本身不套纸张，但打印仍按文档的页面设置（A4 + 窄边距）出纸。
  const paperForPrint = !renderPaper.value && pageSizeMeta.value.paper
  if (paperForPrint) root.classList.add('is-page-sheet')
  // 打印前把图表换成白底静态快照，打印完还原
  window.dispatchEvent(new CustomEvent(RTE_BEFORE_EXPORT_EVENT))
  const cleanup = () => {
    oddEvenStyle?.remove()
    root.classList.remove('rte-printing')
    if (paperForPrint) root.classList.remove('is-page-sheet')
    window.dispatchEvent(new CustomEvent(RTE_AFTER_EXPORT_EVENT))
    window.removeEventListener('afterprint', cleanup)
  }
  window.addEventListener('afterprint', cleanup)
  window.print()
  // 部分浏览器不触发 afterprint
  setTimeout(cleanup, 1500)
}

function printHtmlFragment(html: string) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.position = 'fixed'
  frame.style.left = '-10000px'
  frame.style.width = '800px'
  frame.style.height = '600px'
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  if (!doc) {
    frame.remove()
    return
  }
  doc.open()
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>打印</title></head><body>${html}</body></html>`)
  doc.close()
  frame.contentWindow?.focus()
  frame.contentWindow?.print()
  setTimeout(() => frame.remove(), 1500)
}

function confirmPrintFromPreview() {
  const html = printPreviewHtml.value
  const custom = printHideComments.value || printCaptionToc.value || (printSelectionOnly.value && !!printSelectionHtml.value.trim())
  closePrintPreview()
  nextTick(() => {
    if (custom) printHtmlFragment(html)
    else printEditor()
  })
}

function currentLetterSpacing(): string {
  void spacingTick.value
  const v = editor.value?.getAttributes('textStyle')?.letterSpacing
  return typeof v === 'string' ? v : ''
}
function currentMarginTop(): string {
  void spacingTick.value
  const ed = editor.value
  if (!ed) return ''
  for (const type of ['paragraph', 'heading'] as const) {
    if (ed.isActive(type)) {
      const v = ed.getAttributes(type).marginTop
      return typeof v === 'string' ? v : ''
    }
  }
  return ''
}
function currentMarginBottom(): string {
  void spacingTick.value
  const ed = editor.value
  if (!ed) return ''
  for (const type of ['paragraph', 'heading'] as const) {
    if (ed.isActive(type)) {
      const v = ed.getAttributes(type).marginBottom
      return typeof v === 'string' ? v : ''
    }
  }
  return ''
}
function applyLetterSpacing(v: string) {
  const ed = editor.value
  if (!ed) return
  const saved = { from: ed.state.selection.from, to: ed.state.selection.to }
  const target = letterSpacingTarget(ed.state.selection)
  const collapsed = ed.state.selection.empty
  let run = ed.chain().focus()
  if (collapsed && target) run = run.setTextSelection(target)
  run = v ? run.setLetterSpacing(v) : run.unsetLetterSpacing()
  if (collapsed) run = run.setTextSelection(saved)
  run.run()
  bumpSpacing()
}
function applyMarginTop(v: string) {
  chain()?.setParagraphSpacing({ marginTop: v || null }).run()
  bumpSpacing()
}
function applyMarginBottom(v: string) {
  chain()?.setParagraphSpacing({ marginBottom: v || null }).run()
  bumpSpacing()
}
type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

const headingFocusIndex = ref(0)
/** 正文菜单里当前展开的下级（其他标题 / 引用 / 高亮块）。 */
const blockSubmenuId = ref<string | null>(null)
/** 下级菜单贴着屏幕右缘时改到左侧展开。 */
const blockSubmenuFlip = ref(false)

function readBlockMenuState(): BlockMenuState {
  const ed = editor.value
  if (!ed) {
    return {
      headingLevel: 0,
      bullet: false,
      ordered: false,
      task: false,
      code: false,
      quote: null,
      callout: null,
      sync: false,
    }
  }
  let headingLevel: BlockMenuState['headingLevel'] = 0
  for (let lv = 1; lv <= 6; lv++) {
    if (ed.isActive('heading', { level: lv })) {
      headingLevel = lv as HeadingLevel
      break
    }
  }
  const quote = ed.isActive('blockquote') ? currentQuoteStyle() : null
  let callout: CalloutVariant | null = null
  if (ed.isActive('callout')) {
    const variant = ed.getAttributes('callout').variant
    callout = variant === 'warn' || variant === 'success' || variant === 'error' || variant === 'info' ? variant : 'info'
  }
  return {
    headingLevel,
    bullet: ed.isActive('bulletList'),
    ordered: ed.isActive('orderedList'),
    task: ed.isActive('taskList'),
    code: ed.isActive('codeBlock'),
    quote,
    callout,
    sync: ed.isActive('syncBlock'),
  }
}

const currentParaStyleLabel = computed(() => {
  void editor.value?.state
  return blockMenuButtonLabel(readBlockMenuState())
})

function isBlockMenuActive(id: string): boolean {
  void editor.value?.state
  return isBlockMenuItemActive(id, readBlockMenuState())
}

function visibleHeadingRows() {
  return visibleBlockMenuItems(blockSubmenuId.value)
}

function setHeading(level: HeadingLevel | 0) {
  const ed = editor.value
  if (!ed) return
  if (level === 0) {
    // 若在引用中，先升起再设正文（菜单「设为」而非 toggle）
    let c = ed.chain().focus()
    if (ed.isActive('blockquote')) c = c.lift('blockquote')
    c.setParagraph().run()
    return
  }
  let c = ed.chain().focus()
  if (ed.isActive('blockquote')) c = c.lift('blockquote')
  // 使用 setHeading：从菜单点选即为「设为该样式」，避免再次点击把自己关掉
  c.setHeading({ level }).run()
}

/** 把当前块从列表、引用、代码块、高亮块里升出来，再设成标题或正文。 */
function chainAsPlainBlock() {
  const ed = editor.value
  if (!ed) return null
  let c = ed.chain().focus()
  if (ed.isActive('codeBlock')) c = c.toggleCodeBlock()
  if (ed.isActive('taskList')) c = c.toggleTaskList()
  if (ed.isActive('orderedList')) c = c.toggleOrderedList()
  if (ed.isActive('bulletList')) c = c.toggleBulletList()
  if (ed.isActive('blockquote')) c = c.lift('blockquote')
  if (ed.isActive('callout')) c = c.unsetCallout()
  return c
}

function closeBlockMenus() {
  headingOpen.value = false
  blockSubmenuId.value = null
}

function applyBlockMenu(id: string) {
  const ed = editor.value
  const item = findBlockMenuItem(id)
  if (!ed || !item) return
  const action = item.action
  if (action.type === 'submenu') {
    blockSubmenuId.value = item.id
    return
  }
  if (action.type === 'sync') {
    closeBlockMenus()
    openCrossDoc()
    return
  }
  if (action.type === 'paragraph') {
    chainAsPlainBlock()?.setParagraph().run()
  } else if (action.type === 'heading') {
    chainAsPlainBlock()?.setHeading({ level: action.level }).run()
  } else if (action.type === 'bullet' || action.type === 'ordered' || action.type === 'task' || action.type === 'code') {
    const already =
      (action.type === 'bullet' && ed.isActive('bulletList')) ||
      (action.type === 'ordered' && ed.isActive('orderedList')) ||
      (action.type === 'task' && ed.isActive('taskList')) ||
      (action.type === 'code' && ed.isActive('codeBlock'))
    if (!already) {
      let c = chainAsPlainBlock()
      if (action.type === 'bullet') c = c?.toggleBulletList() ?? null
      else if (action.type === 'ordered') c = c?.toggleOrderedList() ?? null
      else if (action.type === 'task') c = c?.toggleTaskList() ?? null
      else c = c?.toggleCodeBlock() ?? null
      c?.run()
    }
  } else if (action.type === 'quote') {
    chainAsPlainBlock()
      ?.setParagraph()
      .setBlockquote()
      .updateAttributes('blockquote', { quoteStyle: action.style })
      .run()
  } else if (action.type === 'callout') {
    if (!ed.isActive('callout', { variant: action.variant })) {
      ed.chain().focus().toggleCallout(action.variant).run()
    }
  }
  closeBlockMenus()
}

function onBlockMenuEnter(id: string) {
  const item = findBlockMenuItem(id)
  if (!item) return
  const parent = BLOCK_MENU.find((row) => row.id === id || row.children?.some((child) => child.id === id))
  blockSubmenuId.value = parent?.children ? parent.id : null
  const root = floatMenuEls.get('heading')
  if (root) {
    const rect = root.getBoundingClientRect()
    blockSubmenuFlip.value = rect.right + 188 > window.innerWidth
  }
  const idx = visibleHeadingRows().findIndex((row) => row.id === id)
  if (idx >= 0) headingFocusIndex.value = idx
}

function openHeadingMenu() {
  markToolbarMenuOpening()
  closeColorMenus()
  closeHighlightMenus()
  closeFontMenus()
  listOpen.value = false
  formOpen.value = false
  templateOpen.value = false
  alignOpen.value = false
  const next = !headingOpen.value
  headingOpen.value = next
  if (!next) {
    blockSubmenuId.value = null
    return
  }
  const selected = findBlockMenuItem(blockMenuSelectionId())
  const parent = BLOCK_MENU.find((row) => row.children?.some((child) => child.id === selected?.id))
  blockSubmenuId.value = parent?.id || null
  const idx = visibleHeadingRows().findIndex((row) => row.id === selected?.id)
  headingFocusIndex.value = idx >= 0 ? idx : 0
  nextTick(() => focusHeadingMenuItem(headingFocusIndex.value))
}

function blockMenuSelectionId(): string {
  const state = readBlockMenuState()
  if (state.sync) return 'sync'
  if (state.callout) return `callout-${state.callout}`
  if (state.code) return 'code'
  if (state.task) return 'task'
  if (state.ordered) return 'ordered'
  if (state.bullet) return 'bullet'
  if (state.quote === 'emphasis') return 'quote-emphasis'
  if (state.quote === 'verse') return 'quote-verse'
  if (state.quote) return 'quote-default'
  if (state.headingLevel >= 1) return `h${state.headingLevel}`
  return 'paragraph'
}

function focusHeadingMenuItem(index: number) {
  const root = floatMenuEls.get('heading') || document.querySelector('[data-rte-float-key="heading"]')
  if (!(root instanceof HTMLElement)) return
  const buttons = root.querySelectorAll<HTMLElement>('[data-para-style]')
  const btn = buttons[index]
  btn?.focus?.()
}

function onHeadingMenuKeydown(event: KeyboardEvent) {
  const rows = visibleHeadingRows()
  const len = rows.length
  if (!len) return
  if (event.key === 'Escape') {
    event.preventDefault()
    if (blockSubmenuId.value) {
      const parentIdx = rows.findIndex((row) => row.id === blockSubmenuId.value)
      blockSubmenuId.value = null
      headingFocusIndex.value = parentIdx >= 0 ? parentIdx : 0
      nextTick(() => focusHeadingMenuItem(headingFocusIndex.value))
      return
    }
    headingOpen.value = false
    return
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    headingFocusIndex.value = (headingFocusIndex.value + 1) % len
    focusHeadingMenuItem(headingFocusIndex.value)
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    headingFocusIndex.value = (headingFocusIndex.value - 1 + len) % len
    focusHeadingMenuItem(headingFocusIndex.value)
    return
  }
  if (event.key === 'ArrowRight') {
    const item = rows[headingFocusIndex.value]
    if (item?.children?.length) {
      event.preventDefault()
      blockSubmenuId.value = item.id
      nextTick(() => {
        const next = visibleHeadingRows().findIndex((row) => row.id === item.children![0]!.id)
        headingFocusIndex.value = next >= 0 ? next : headingFocusIndex.value
        focusHeadingMenuItem(headingFocusIndex.value)
      })
    }
    return
  }
  if (event.key === 'ArrowLeft' && blockSubmenuId.value) {
    event.preventDefault()
    const parentId = blockSubmenuId.value
    blockSubmenuId.value = null
    const next = visibleBlockMenuItems(null).findIndex((row) => row.id === parentId)
    headingFocusIndex.value = next >= 0 ? next : 0
    nextTick(() => focusHeadingMenuItem(headingFocusIndex.value))
    return
  }
  if (event.key === 'Home') {
    event.preventDefault()
    headingFocusIndex.value = 0
    focusHeadingMenuItem(0)
    return
  }
  if (event.key === 'End') {
    event.preventDefault()
    headingFocusIndex.value = len - 1
    focusHeadingMenuItem(len - 1)
    return
  }
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    const item = rows[headingFocusIndex.value]
    if (item) applyBlockMenu(item.id)
  }
}
function toggleBold() {
  chain()?.toggleBold().run()
}
function toggleItalic() {
  chain()?.toggleItalic().run()
}
function toggleUnderline() {
  chain()?.toggleUnderline().run()
}
function toggleStrike() {
  chain()?.toggleStrike().run()
}
function toggleSubscript() {
  chain()?.toggleSubscript().run()
}
function toggleSuperscript() {
  chain()?.toggleSuperscript().run()
}
function toggleCode() {
  chain()?.toggleCode().run()
}
function setHighlightColor(color: string) {
  if (!color) {
    chain()?.unsetHighlight().run()
    return
  }
  chain()?.setHighlight({ color }).run()
}
function setColor(color: string) {
  if (!color) {
    chain()?.unsetColor().run()
    return
  }
  chain()?.setColor(color).run()
}
const recentTextColors = ref<string[]>([])
const recentHighlightColors = ref<string[]>([])

function applyTextColor(color: string) {
  setColor(color)
  recentTextColors.value = pushRecentColor(recentTextColors.value, color)
  colorOpen.value = false
  moreColorOpen.value = false
  moreOpen.value = false
  const name = textColorLabel(color)
  announceRte(color ? `已应用文字颜色：${name}` : '已恢复自动文字颜色')
}
function applyHighlightColor(color: string) {
  setHighlightColor(color)
  recentHighlightColors.value = pushRecentColor(recentHighlightColors.value, color)
  highlightOpen.value = false
  moreHighlightOpen.value = false
  moreOpen.value = false
  customHighlightOpen.value = false
  announceRte(color ? `已应用高亮：${highlightColorLabel(color)}` : '已清除高亮')
}
function currentTextColor(): string {
  const ed = editor.value
  if (!ed) return ''
  const c = ed.getAttributes('textStyle')?.color
  return typeof c === 'string' ? c.toLowerCase() : ''
}
function currentHighlightColor(): string {
  const ed = editor.value
  if (!ed) return ''
  const attrs = ed.getAttributes('highlight')
  if (!attrs || !attrs.color) {
    return ed.isActive('highlight') ? '__default__' : ''
  }
  return String(attrs.color).toLowerCase()
}
function setAlign(align: 'left' | 'center' | 'right' | 'justify') {
  applyTextAlignToSelection(editor.value, align)
}
function toggleBulletList() {
  const ed = editor.value
  if (ed?.isActive('orderedList') && retargetList(ed, 'bulletList')) return
  chain()?.toggleBulletList().run()
}
function toggleOrderedList() {
  const ed = editor.value
  if (ed?.isActive('bulletList') && retargetList(ed, 'orderedList')) return
  chain()?.toggleOrderedList().run()
}
function padListItem(delta: number) {
  editor.value?.chain().focus().padListItem(delta).run()
}
function toggleTaskList() {
  chain()?.toggleTaskList().run()
}
function toggleTaskOpenOnly() {
  taskOpenOnly.value = !taskOpenOnly.value
}
function toggleTableZebra() {
  const ed = editor.value
  if (!ed) return
  ed.chain().focus().toggleTableZebra().run()
}

/**
 * 字号对齐 Word：先中文字号，再磅值。
 * 五号=10.5 磅、小四=12 磅，和 Word 字号表一致。
 */
const FONT_SIZE_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '默认', value: '' },
  { label: '初号', value: '42pt' },
  { label: '小初', value: '36pt' },
  { label: '一号', value: '26pt' },
  { label: '小一', value: '24pt' },
  { label: '二号', value: '22pt' },
  { label: '小二', value: '18pt' },
  { label: '三号', value: '16pt' },
  { label: '小三', value: '15pt' },
  { label: '四号', value: '14pt' },
  { label: '小四', value: '12pt' },
  { label: '五号', value: '10.5pt' },
  { label: '小五', value: '9pt' },
  { label: '六号', value: '7.5pt' },
  { label: '小六', value: '6.5pt' },
  { label: '七号', value: '5.5pt' },
  { label: '八号', value: '5pt' },
  { label: '5', value: '5pt' },
  { label: '5.5', value: '5.5pt' },
  { label: '6.5', value: '6.5pt' },
  { label: '7.5', value: '7.5pt' },
  { label: '8', value: '8pt' },
  { label: '9', value: '9pt' },
  { label: '10', value: '10pt' },
  { label: '10.5', value: '10.5pt' },
  { label: '11', value: '11pt' },
  { label: '12', value: '12pt' },
  { label: '14', value: '14pt' },
  { label: '16', value: '16pt' },
  { label: '18', value: '18pt' },
  { label: '20', value: '20pt' },
  { label: '22', value: '22pt' },
  { label: '24', value: '24pt' },
  { label: '26', value: '26pt' },
  { label: '28', value: '28pt' },
  { label: '36', value: '36pt' },
  { label: '48', value: '48pt' },
  { label: '72', value: '72pt' },
]
const FONT_FAMILY_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '默认字体', value: '' },
  { label: '系统默认', value: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  { label: '苹方 / 微软雅黑', value: '"PingFang SC", "Microsoft YaHei", sans-serif' },
  { label: '宋体', value: '"Songti SC", SimSun, serif' },
  { label: '黑体', value: '"Heiti SC", SimHei, sans-serif' },
  { label: '楷体', value: '"Kaiti SC", KaiTi, serif' },
  { label: '仿宋', value: '"STFangsong", FangSong, serif' },
  { label: '等宽', value: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
  { label: '衬线', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Arial', value: 'Arial, Helvetica, sans-serif' },
]
const LINE_HEIGHT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '默认行高', value: '' },
  { label: '单倍行距', value: '1' },
  { label: '1.15 倍', value: '1.15' },
  { label: '1.5 倍', value: '1.5' },
  { label: '1.75 倍', value: '1.75' },
  { label: '双倍行距', value: '2' },
  { label: '2.5 倍', value: '2.5' },
  { label: '三倍行距', value: '3' },
]

function currentFontSize(): string {
  const v = editor.value?.getAttributes('textStyle')?.fontSize
  return typeof v === 'string' ? v : ''
}
function currentFontFamily(): string {
  const v = editor.value?.getAttributes('textStyle')?.fontFamily
  return typeof v === 'string' ? v : ''
}
function currentLineHeight(): string {
  const v = editor.value?.getAttributes('textStyle')?.lineHeight
  return typeof v === 'string' ? v : ''
}
const RECENT_FONT_KEY = 'rte-recent-font-sizes'
function readRecentFontSizes(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_FONT_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((item) => typeof item === 'string').slice(0, 5) : []
  } catch {
    return []
  }
}
const recentFontSizes = ref<string[]>(readRecentFontSizes())
const fontSizeButtonLabel = computed(() => fontSizeCaption(currentFontSize(), FONT_SIZE_OPTIONS))
const recentFontSizeOptions = computed(() => recentOptions(FONT_SIZE_OPTIONS, recentFontSizes.value))
const toolbarQuery = ref('')

function applyFontSize(size: string) {
  // 复用选区格式封装：跨段落选区时选区内所有段落一起生效
  applyFontSizeToSelection(editor.value, size)
  if (size.trim()) {
    recentFontSizes.value = pushRecentValue(recentFontSizes.value, size.trim(), 5)
    try {
      localStorage.setItem(RECENT_FONT_KEY, JSON.stringify(recentFontSizes.value))
    } catch {
      /* 隐私模式 */
    }
  }
  fontSizeOpen.value = false
  moreFontSizeOpen.value = false
  moreOpen.value = false
}
function applyFontFamily(family: string) {
  applyFontFamilyToSelection(editor.value, family)
  fontFamilyOpen.value = false
  moreFontFamilyOpen.value = false
  moreOpen.value = false
}
function applyLineHeight(lh: string) {
  if (!lh) chain()?.unsetLineHeight().run()
  else chain()?.setLineHeight(lh).run()
  lineHeightOpen.value = false
  moreLineHeightOpen.value = false
  moreOpen.value = false
}
function closeFontMenus() {
  fontSizeOpen.value = false
  fontFamilyOpen.value = false
  lineHeightOpen.value = false
  moreFontSizeOpen.value = false
  moreFontFamilyOpen.value = false
  moreLineHeightOpen.value = false
}
function toggleBlockquote() {
  chain()?.toggleBlockquote().run()
}

const {
  selectCurrentBlock,
  duplicateCurrentBlock,
  moveCurrentBlock,
  blockHandle,
  blockDropLine,
  blockMenuOpen,
  bubbleSwatch,
  onCanvasBlockHover,
  hideBlockHandle,
  syncBlockHandleForSelection,
  toggleBlockMenu,
  onBlockAddEnter,
  onBlockPanelEnter,
  onBlockPanelLeave,
  openBlockMenuForSelection,
  onBlockMenuKeydown,
  turnHoveredBlock,
  copyHoveredBlock,
  deleteHoveredBlock,
  moveHoveredBlock,
  insertBelowHoveredBlock,
  prepareInsertBelowHoveredBlock,
  onBlockAddClick,
  onBlockDragStart,
  onBlockDragEnd,
  onCanvasBlockDragOver,
  onCanvasBlockDrop,
} = useBlockHandle({
  editor,
  viewMode: () => viewMode,
  rteRootEl,
  // 选中文字时字体菜单浮在选区上方，「+」块手柄必须让位，两者不同时出现。
  selectionBubbleActive: () => {
    const ed = editor.value
    if (!ed || ed.isDestroyed) return false
    const { from, to } = ed.state.selection
    return selectionBubbleShouldShow({ editor: ed, from, to })
  },
})

// 键盘选区（Shift+方向键 / 双击选词）不会触发 mousemove，
// 这里跟着选区事件再同步一次，保证字体菜单一出现「+」就收起。
watch(
  editor,
  (ed, prev) => {
    prev?.off('selectionUpdate', syncBlockHandleForSelection)
    ed?.on('selectionUpdate', syncBlockHandleForSelection)
  },
  { immediate: true },
)

const codeChrome = ref<{ top: number; left: number } | null>(null)

function syncCodeChrome() {
  const ed = editor.value
  const canvas = rteRootEl.value?.querySelector('.rte-canvas') as HTMLElement | null
  if (!ed || ed.isDestroyed || !canvas || viewMode.value !== 'edit' || !ed.isActive('codeBlock')) {
    codeChrome.value = null
    return
  }
  const { $from } = ed.state.selection
  let depth = $from.depth
  while (depth > 0 && $from.node(depth).type.name !== 'codeBlock') depth -= 1
  if (depth <= 0) {
    codeChrome.value = null
    return
  }
  let dom: HTMLElement | null = null
  try {
    dom = ed.view.nodeDOM($from.before(depth)) as HTMLElement | null
  } catch {
    dom = null
  }
  if (!dom || typeof dom.getBoundingClientRect !== 'function') {
    codeChrome.value = null
    return
  }
  const canvasRect = canvas.getBoundingClientRect()
  const rect = dom.getBoundingClientRect()
  codeChrome.value = {
    top: rect.top - canvasRect.top + canvas.scrollTop + 6,
    left: Math.max(8, rect.right - canvasRect.left - 280),
  }
}

function onCanvasScroll() {
  syncCodeChrome()
  blockMenuOpen.value = false
}

/** 插入纯文本日期 / 日期时间 */
function insertPlainDate() {
  const s = new Date().toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  chain()?.insertContent(s).run()
}
function insertPlainDateTime() {
  const s = new Date().toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  chain()?.insertContent(s).run()
}

/** 列表嵌套层级（listItem / taskItem 层数） */
function currentListDepth(): number {
  const ed = editor.value
  if (!ed) return 0
  const { $from } = ed.state.selection
  let d = 0
  for (let i = $from.depth; i > 0; i -= 1) {
    const name = $from.node(i).type.name
    if (name === 'listItem' || name === 'taskItem') d += 1
  }
  return d
}

const listDepthLabel = computed(() => {
  void editor.value?.state.selection
  const d = currentListDepth()
  return d > 0 ? `当前层级 ${d}` : ''
})

const {
  imageBubbleCaption,
  IMAGE_LAYOUT_OPTIONS,
  isImageNodeSelected,
  syncImageBubbleCaption,
  setImagePlacement,
  imageLightboxSrc,
  imagePreviewOpen,
  imagePreviewItems,
  imagePreviewIndex,
  closeImagePreview,
  setImagePreviewIndex,
  stepImagePreview,
  deleteSelectedImage,
  downloadSelectedImage,
  openSelectedImage,
  applyImageCaption,
  imageBubbleShouldShow,
  CROP_PRESETS,
  imageAlt,
  imageCropPreset,
  imageCropState,
  applyCropPreset,
  replaceImageSource,
  setImageAlt,
  setImageCrop,
  syncImageCropState,
} = useImageTools({
  editor,
  viewMode: () => viewMode,
  openQr: (pos) => openQrEditor(pos),
})

/** 图片气泡：换图（保留裁剪与题注）。 */
async function replaceImageByUrl() {
  const raw = await openRtePrompt({
    title: '换图',
    message: '填一个图片地址。裁剪比例与题注会一起带过去。',
    placeholder: 'https://',
    confirmLabel: '替换',
  })
  const url = imageReplaceSrc(raw || '')
  if (!url) {
    ElMessage.warning('图片地址需要是 http(s) 链接、素材库路径，或 PNG、JPEG、GIF、WebP 图片')
    return
  }
  if (!replaceImageSource(url)) return
  ElMessage.success('已替换图片')
}

async function promptImageAlt() {
  const ed = editor.value
  if (!ed || !isImageNodeSelected()) {
    ElMessage.info('先选中一张图片')
    return
  }
  const current = String(ed.getAttributes('image')?.alt || '')
  const raw = await openRtePrompt({
    title: '替代文本',
    message: '读屏和图片打不开时会读这段说明',
    defaultValue: current,
    placeholder: '这张图在说什么',
  })
  if (raw == null) return
  setImageAlt(raw)
}

function toggleTableHeaderStickyBar() {
  tableHeaderSticky.value = !tableHeaderSticky.value
  ElMessage.success(tableHeaderSticky.value ? '表头在滚动时保持可见' : '已取消表头固定')
}

function toggleTableColStickyBar() {
  tableColSticky.value = !tableColSticky.value
  ElMessage.success(tableColSticky.value ? '首列在横向滚动时保持可见' : '已取消首列固定')
}

function runTableOpFromToolbar(key: string) {
  const item = tableOpItems.value.find((op) => op.key === key)
  if (!item || item.disabled?.()) {
    ElMessage.info('请把光标放进表格')
    return
  }
  item.run()
}

function togglePrintLinkUrls() {
  printLinkUrls.value = !printLinkUrls.value
  ElMessage.success(printLinkUrls.value ? '打印时会在链接后印出网址' : '打印时不再印出网址')
}

/** —— 跨文档：搜索跳转 + 同步块 —— */
const {
  crossDocOpen,
  crossDocQuery,
  crossDocHits,
  crossDocBusy,
  crossDocError,
  crossDocSyncing,
  openCrossDoc,
  closeCrossDoc,
  searchCrossDoc,
  jumpToCrossDoc,
  insertSyncBlock,
  syncBlockPreview,
} = useCrossDoc({
  editor: () => editor,
  announce: (message) => announceRte(message),
})

/** —— 分割线样式 —— */
const hrOpen = ref(false)
const editorBorderOpen = ref(false)
const blockOpsOpen = ref(false)
const insertDateOpen = ref(false)
function insertHrVariant(variant: RteHrVariant) {
  const ed = editor.value
  if (!ed) return
  ed.chain().focus().insertContent({ type: 'horizontalRule', attrs: { variant } }).run()
  hrOpen.value = false
  moreOpen.value = false
}

async function copyCurrentLinkUrl() {
  const ed = editor.value
  const hrefFromDialog = linkDialogOpen.value ? linkHref.value.trim() : ''
  if (!hrefFromDialog && (!ed || !ed.isActive('link'))) return
  const href = hrefFromDialog || ((ed?.getAttributes('link').href as string) || '')
  if (!href) {
    ElMessage.warning('当前链接无地址')
    return
  }
  try {
    await navigator.clipboard.writeText(href)
    ElMessage.success('已复制链接地址')
  } catch {
    ElMessage.error('复制失败')
  }
}

function toggleCodeBlock() {
  chain()?.toggleCodeBlock().run()
}

/** 代码块语言（lowlight）；仅在 codeBlock 内有效 */
const CODE_LANG_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '纯文本', value: 'plaintext' },
  { label: 'JavaScript', value: 'javascript' },
  { label: 'TypeScript', value: 'typescript' },
  { label: 'JSON', value: 'json' },
  { label: 'HTML', value: 'xml' },
  { label: 'CSS', value: 'css' },
  { label: 'Python', value: 'python' },
  { label: 'Java', value: 'java' },
  { label: 'Go', value: 'go' },
  { label: 'Rust', value: 'rust' },
  { label: 'SQL', value: 'sql' },
  { label: 'Bash', value: 'bash' },
  { label: 'Markdown', value: 'markdown' },
  { label: 'C', value: 'c' },
  { label: 'C++', value: 'cpp' },
].filter((o) => o.value === 'plaintext' || RTE_CODE_LANGUAGES.includes(o.value))

function currentCodeLanguage(): string {
  const ed = editor.value
  if (!ed || !ed.isActive('codeBlock')) return ''
  const lang = ed.getAttributes('codeBlock')?.language
  return typeof lang === 'string' && lang ? lang : 'plaintext'
}

function setCodeLanguage(lang: string) {
  const ed = editor.value
  if (!ed || !ed.isActive('codeBlock')) return
  const next = lang || 'plaintext'
  ed.chain().focus().updateAttributes('codeBlock', { language: next }).run()
}

function currentCodeFilename(): string {
  const ed = editor.value
  if (!ed || !ed.isActive('codeBlock')) return ''
  const name = ed.getAttributes('codeBlock')?.filename
  return typeof name === 'string' ? name : ''
}

function applyGlossaryLinks() {
  const ed = editor.value
  if (!ed) return
  const html = ed.getHTML()
  const terms = glossaryTerms(html)
  const next = linkGlossary(html, terms)
  if (!terms.length || next === html) {
    ElMessage.info('先用定义列表写下术语，正文里出现后再链接')
    return
  }
  ed.commands.setContent(next, { emitUpdate: true })
  ElMessage.success(`已给 ${terms.length} 个术语加上链接`)
}

function setCodeFilename(name: string) {
  const ed = editor.value
  if (!ed || !ed.isActive('codeBlock')) return
  ed.chain().focus().updateAttributes('codeBlock', { filename: name.trim().slice(0, 80) }).run()
}

const codeBlockUiTick = ref(0)

function codeBlockFlag(name: 'lineNumbers' | 'wordWrap'): boolean {
  void codeBlockUiTick.value
  const ed = editor.value
  if (!ed || !ed.isActive('codeBlock')) return false
  return ed.getAttributes('codeBlock')?.[name] === true
}

function toggleCodeBlockFlag(name: 'lineNumbers' | 'wordWrap') {
  const ed = editor.value
  if (!ed || !ed.isActive('codeBlock')) {
    ElMessage.warning('请先将光标放在代码块内')
    return
  }
  const next = !codeBlockFlag(name)
  ed.chain().focus().updateAttributes('codeBlock', { [name]: next }).run()
  codeBlockUiTick.value += 1
  const label = name === 'lineNumbers' ? '行号' : '自动换行'
  announceRte(next ? `已打开代码${label}` : `已关闭代码${label}`)
}

const codeLangOpen = ref(false)

function codeLanguageLabel(lang: string): string {
  const hit = CODE_LANG_OPTIONS.find((o) => o.value === lang)
  return hit?.label || lang || '纯文本'
}

function applyCodeLanguage(lang: string) {
  setCodeLanguage(lang)
  codeLangOpen.value = false
  announceRte(`代码语言：${codeLanguageLabel(lang)}`)
}

async function copyActiveCodeBlock() {
  const ed = editor.value
  if (!ed || !ed.isActive('codeBlock')) {
    ElMessage.warning('请先将光标放在代码块内')
    return
  }
  const { $from } = ed.state.selection
  let depth = $from.depth
  while (depth > 0 && $from.node(depth).type.name !== 'codeBlock') depth -= 1
  const node = depth > 0 ? $from.node(depth) : null
  const text = node?.textContent ?? ''
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success('已复制代码')
  } catch {
    ElMessage.error('复制失败，请检查剪贴板权限')
  }
}

/** —— 插入表单控件 —— */
function insertFormRadio() {
  editor.value?.chain().focus().insertFormRadioGroup().run()
  formOpen.value = false
  moreFormOpen.value = false
  moreOpen.value = false
}
function insertFormCheckbox() {
  editor.value?.chain().focus().insertFormCheckboxGroup().run()
  formOpen.value = false
  moreFormOpen.value = false
  moreOpen.value = false
}
function insertFormText() {
  editor.value?.chain().focus().insertFormTextInput().run()
  formOpen.value = false
  moreFormOpen.value = false
  moreOpen.value = false
}
function insertFormSelect() {
  editor.value?.chain().focus().insertFormSelect().run()
  formOpen.value = false
  moreFormOpen.value = false
  moreOpen.value = false
}
function insertFormTextarea() {
  editor.value?.chain().focus().insertFormTextarea().run()
  formOpen.value = false
  moreFormOpen.value = false
  moreOpen.value = false
}
function insertFormNumber() {
  editor.value?.chain().focus().insertFormNumberInput().run()
  formOpen.value = false
  moreFormOpen.value = false
  moreOpen.value = false
}
function insertFormDate() {
  editor.value?.chain().focus().insertFormDateInput({ kind: 'date' }).run()
  formOpen.value = false
  moreFormOpen.value = false
  moreOpen.value = false
}
function insertFormDateTime() {
  editor.value?.chain().focus().insertFormDateInput({ kind: 'datetime' }).run()
  formOpen.value = false
  moreFormOpen.value = false
  moreOpen.value = false
}
function insertFormSwitch() {
  editor.value?.chain().focus().insertFormSwitch().run()
  formOpen.value = false
  moreFormOpen.value = false
  moreOpen.value = false
}

/** Slash「/」选中后执行（range 已由 suggestion command 删除） */
function applySlashCommandItem(item: RteSlashItem) {
  const action = item.action
  switch (action.type) {
    case 'heading':
      setHeading(action.level)
      break
    case 'paragraph':
      setHeading(0)
      break
    case 'bulletList':
      toggleBulletList()
      break
    case 'orderedList':
      toggleOrderedList()
      break
    case 'taskList':
      toggleTaskList()
      break
    case 'blockquote':
      toggleBlockquote()
      break
    case 'spoiler':
      toggleSpoiler()
      break
    case 'dropCap':
      toggleDropCap()
      break
    case 'codeBlock':
      toggleCodeBlock()
      break
    case 'hr':
      insertHrVariant('solid')
      break
    case 'plainDate':
      insertPlainDate()
      break
    case 'plainDateTime':
      insertPlainDateTime()
      break
    case 'dateChip':
      void insertDateChip('date')
      break
    case 'dateRemind':
      void insertDateChip('remind')
      break
    case 'columns':
      insertColumns(action.cols)
      break
    case 'docTitle':
      void insertDocTitleBlock()
      break
    case 'table':
      openTableDialog()
      break
    case 'databaseBlock':
      editor.value?.chain().focus().insertDatabaseBlock().run()
      break
    case 'mention':
      insertMentionFromToolbar()
      break
    case 'image':
      insertImage()
      break
    case 'video':
      insertVideo()
      break
    case 'link':
      insertLink()
      break
    case 'linkButton':
      void insertLinkButton('blue')
      break
    case 'formula':
      insertFormula()
      break
    case 'attach':
      onAttachment()
      break
    case 'note':
      insertNote()
      break
    case 'bookmark':
      insertBookmark()
      break
    case 'toggleBlock':
      insertToggleBlock()
      break
    case 'audio':
      insertAudio()
      break
    case 'linkCard':
      insertLinkCardBlock()
      break
    case 'footnote':
      insertFootnoteAtCursor()
      break
    case 'toc':
      editor.value?.chain().focus().insertContent({ type: 'toc' }).run()
      break
    case 'qrcode':
      void insertQrCode()
      break
    case 'timeline':
      insertTimelineBlock()
      break
    case 'statusChip':
      void insertStatusChipBlock()
      break
    case 'progressBar':
      void insertProgressBarBlock()
      break
    case 'tabsBlock':
      void insertTabsBlockAtCursor()
      break
    case 'mermaid':
      void insertMermaidAtCursor()
      break
    case 'echarts':
      openEchartsDialog()
      break
    case 'ruby':
      void insertRubyAnnotation()
      break
    case 'xref':
      openXrefDialog()
      break
    case 'snippet':
      openSnippetDialog()
      break
    case 'callout':
      insertCallout(action.variant)
      break
    case 'form':
      switch (action.kind) {
        case 'radio':
          insertFormRadio()
          break
        case 'checkbox':
          insertFormCheckbox()
          break
        case 'text':
          insertFormText()
          break
        case 'textarea':
          insertFormTextarea()
          break
        case 'number':
          insertFormNumber()
          break
        case 'select':
          insertFormSelect()
          break
        case 'date':
          insertFormDate()
          break
        case 'datetime':
          insertFormDateTime()
          break
        case 'switch':
          insertFormSwitch()
          break
      }
      break
    case 'template':
      insertDocTemplate(action.id)
      break
  }
}

/**
 * 「+」面板的统一插入入口。
 * 先在目标块后建立空段，再复用斜杠命令，避免复制一套插入逻辑或遗留「/」。
 */
function applyBlockInsertItem(item: RteSlashItem) {
  if (!prepareInsertBelowHoveredBlock()) return
  applySlashCommandItem(item)
}

function closeTemplateMenus() {
  templateOpen.value = false
  moreTemplateOpen.value = false
  moreOpen.value = false
  formOpen.value = false
}

/**
 * 插入内置文档模板。
 * 根因修复：表单原子块插入后，TipTap setContent 不校正选区 / insertContent 的
 * selectionToInsertionEnd(bias=-1) 会落成 NodeSelection 在 form* 上；
 * 随后击键会整块替换该表单（内容异常），属性面板也会误弹出。
 * 另：父级 syncItemsFromHtml 若丢掉尾部空 <p>，回写后文末再次落在 form* 上——
 * itemsHtml 已保留「有内容后的空段落」；此处再强制 focusTextCaretAtEnd。
 * 策略：统一 JSON 块数组；保证末尾可编辑段落；插入后文本选区在文末。
 */
function insertDocTemplate(id: string) {
  const ed = editor.value
  const tpl = getRteDocTemplate(id)
  if (!ed || !tpl) return
  const built = sanitizeRteJsonNodes(tpl.build())
  if (!built.length) return
  // 末尾补空段落，确保光标有可输入落点（即使 schema/插件未自动补）
  const last = built[built.length - 1]
  const blocks =
    last?.type === 'paragraph' ? built : [...built, { type: 'paragraph' as const }]

  // 先关菜单，避免插入时焦点/mouseleave 与菜单开关竞态
  closeTemplateMenus()

  try {
    let ok = false
    if (ed.isEmpty) {
      // 传块数组（Fragment），避免 doc 包一层依赖 PM Fitter 解包
      ok = ed.chain().focus().setContent(blocks).run()
    } else {
      ok = ed.chain().focus().insertContent(blocks).run()
      // 约束父级（如表格单元格）可能拒绝块级表单：回退到文末插入
      if (!ok) {
        ok = ed.chain().focus('end').insertContent(blocks).run()
      }
    }
    if (!ok) {
      // 最后手段：整篇 JSON 合并（仍走 schema.nodeFromJSON，不走 HTML 以免丢 data-*）
      const prev = ed.getJSON()
      const prevBlocks = Array.isArray(prev.content) ? prev.content : []
      const merged = ed.isEmpty ? blocks : [...prevBlocks, ...blocks]
      ok = ed.chain().setContent(merged).run()
    }
    // 不依赖 chain 内 focus('end')：显式落到文末 TextSelection
    focusTextCaretAtEnd(ed)
    if (!ok) {
      console.warn('[RTE] insertDocTemplate: command returned false', id)
    }
  } catch (err) {
    console.error('[RTE] insertDocTemplate failed', id, err)
  }

  // 与 onUpdate 对齐，避免父级 items 往返回写再整篇 setContent 打乱选区
  lastEmittedHtmlNorm = normalizeHtml(ed.getHTML())
  // 父级 sync 一拍后 dual-assert，防止回声 setContent 再次卡在 form NodeSelection
  void nextTick(() => {
    const live = editor.value
    if (!live || live.isDestroyed) return
    focusTextCaretAtEnd(live)
    lastEmittedHtmlNorm = normalizeHtml(live.getHTML())
  })
}

/** —— 表单属性检查器（选中表单原子时右侧面板） —— */
const formInspectorPinned = ref(false)
/** 用户点关闭后暂不自动弹出，直到选区离开该节点 */
const formInspectorDismissedPos = ref<number | null>(null)
const selectedFormPos = ref<number | null>(null)
const selectedFormType = ref<FormNodeName | null>(null)
const formSelectionTick = ref(0)
const inspectorInteracting = ref(false)

function syncSelectedFormFromEditor(ed?: {
  state: {
    selection: unknown
    doc: {
      nodeAt: (
        pos: number,
      ) => { type: { name: string }; attrs: Record<string, unknown> } | null
    }
  }
} | null) {
  const editorInst = ed ?? editor.value
  if (!editorInst) {
    if (!inspectorInteracting.value) {
      selectedFormPos.value = null
      selectedFormType.value = null
      formInspectorPinned.value = false
    }
    return
  }
  const sel = editorInst.state.selection
  if (sel instanceof NodeSelection && isFormNodeName(sel.node.type.name)) {
    selectedFormPos.value = sel.from
    selectedFormType.value = sel.node.type.name
    if (formInspectorDismissedPos.value === sel.from) {
      formInspectorPinned.value = false
      formSelectionTick.value += 1
      return
    }
    formInspectorDismissedPos.value = null
    formInspectorPinned.value = true
    formSelectionTick.value += 1
    return
  }
  // 选区已离开表单节点：允许下次再自动打开
  formInspectorDismissedPos.value = null
  // 属性面板内操作时编辑器可能短暂失焦：若节点仍在，保持面板
  if (
    inspectorInteracting.value &&
    formInspectorPinned.value &&
    selectedFormPos.value != null
  ) {
    const node = editorInst.state.doc.nodeAt(selectedFormPos.value)
    if (node && isFormNodeName(node.type.name)) {
      selectedFormType.value = node.type.name
      formSelectionTick.value += 1
      return
    }
  }
  selectedFormPos.value = null
  selectedFormType.value = null
  formInspectorPinned.value = false
  formSelectionTick.value += 1
}

const selectedFormAttrs = computed(() => {
  void formSelectionTick.value
  const ed = editor.value
  const pos = selectedFormPos.value
  const typ = selectedFormType.value
  if (!ed || pos == null || !typ) return null
  const node = ed.state.doc.nodeAt(pos)
  if (!node || node.type.name !== typ) return null
  return { ...node.attrs } as Record<string, unknown>
})

const {
  VIEW_MODE_OPTIONS,
  viewMode,
  sourceHtml,
  sourceDirty,
  applySourceHtmlToEditor,
  bubbleShouldShow,
  setViewMode,
  onSourceInput,
  setSourceHtml,
  applySourceNow,
} = useViewMode({
  editor,
  props,
  emit,
  isImageNodeSelected,
  syncCodeChrome,
  formInspectorPinned,
  readOnly: () => props.editable === false,
  setLastEmitted: (norm: string) => {
    lastEmittedHtmlNorm = norm
  },
})

/**
 * 只读态切到「预览」模式。
 * 预览模式本身不可编辑，和 props.editable=false 的语义一致；
 * 否则工具栏会停在「编辑」模式，而编辑器其实写不进去，容易误解。
 */
watch(
  () => props.editable,
  (value) => {
    if (value !== false) return
    if (viewMode.value !== 'preview') setViewMode('preview')
  },
)

/** 选区浮动工具条：空选区 / 代码块 / 图表块内不出现。 */
const { selectionBubbleShouldShow } = useSelectionBubble({
  editor,
  viewMode: () => viewMode,
  isImageNodeSelected,
})

onBeforeUnmount(() => {
  if (viewMode.value === 'source') {
    // 只有改过源码才写回正文；仅查看源码不改动画布内容
    if (sourceDirty.value) applySourceHtmlToEditor(sourceHtml.value, { focus: false })
  } else if (editor.value && !editor.value.isDestroyed) {
    scheduleHtmlEmit(editor.value, true)
  }
  if (htmlEmitTimer != null) {
    clearTimeout(htmlEmitTimer)
    htmlEmitTimer = null
  }
  if (editor.value && !editor.value.isDestroyed) editor.value.destroy()
})

const showFormInspector = computed(() => {
  // 最大化浮层（expanded）下与工具同排显示（紧跟导入）；紧凑单元格不挤入
  // 仅「编辑」模式展示表单属性面板
  return Boolean(
    props.expanded &&
      viewMode.value === 'edit' &&
      formInspectorPinned.value &&
      selectedFormType.value &&
      selectedFormAttrs.value,
  )
})

function applySelectedFormPatch(patch: Record<string, unknown>) {
  const ed = editor.value
  const pos = selectedFormPos.value
  const typ = selectedFormType.value
  if (!ed || pos == null || !typ) return
  const node = ed.state.doc.nodeAt(pos)
  if (!node || node.type.name !== typ) return
  const nextAttrs = { ...node.attrs, ...patch }
  const captured: CapturedFormSel = {
    type: typ,
    name: String(nextAttrs.name ?? node.attrs.name ?? ''),
    pos,
  }

  // 面板交互中：挡住 selection sync 清面板；并撑过父级 modelValue 回写
  inspectorInteracting.value = true
  let tr = ed.state.tr.setNodeMarkup(pos, undefined, nextAttrs)
  try {
    tr = tr.setSelection(NodeSelection.create(tr.doc, pos))
  } catch {
    /* 位置无效时忽略重选 */
  }
  tr.setMeta('addToHistory', true)
  ed.view.dispatch(tr)
  // 标记刚 emit 的内容，避免紧随其后的 props.modelValue watch 整篇 setContent
  lastEmittedHtmlNorm = normalizeHtml(ed.getHTML())
  formSelectionTick.value += 1

  const reassert = () => {
    const live = editor.value
    if (!live) return
    restoreFormNodeSelection(live, captured)
  }
  reassert()
  queueMicrotask(reassert)
  void nextTick(() => {
    reassert()
    requestAnimationFrame(() => {
      reassert()
      inspectorInteracting.value = false
    })
  })
}

function duplicateSelectedForm() {
  const ed = editor.value
  const pos = selectedFormPos.value
  formOpen.value = false
  moreOpen.value = false
  if (!ed || pos == null || !duplicateFormNode(ed, pos)) {
    ElMessage.info('请先选中一个表单字段')
    return
  }
  ElMessage.success('已在下方复制该字段')
}

function checkFormFields() {
  const ed = editor.value
  formOpen.value = false
  moreOpen.value = false
  if (!ed) return
  const issues = collectFormIssues(ed.state.doc)
  ed.state.doc.descendants((node, pos) => {
    if (!isFormNodeName(node.type.name)) return
    const dom = ed.view.nodeDOM(pos)
    if (!(dom instanceof HTMLElement)) return
    dom.classList.toggle('rte-form-invalid', issues.some((issue) => issue.pos === pos))
  })
  if (!issues.length) {
    ElMessage.success('必填项都已填写')
    return
  }
  const first = issues[0]!
  try {
    ed.chain().focus().setNodeSelection(first.pos).run()
  } catch {
    /* 选不中时仍保留提示 */
  }
  const preview = issues.slice(0, 3).map((issue) => `${issue.label}（${issue.reason}）`).join('、')
  ElMessage.warning(`${issues.length} 个字段需要处理：${preview}`)
}

function closeFormInspector() {
  formInspectorDismissedPos.value = selectedFormPos.value
  formInspectorPinned.value = false
  inspectorInteracting.value = false
  formSelectionTick.value += 1
}

function onFormInspectorMouseDown(_event: MouseEvent) {
  inspectorInteracting.value = true
}

function onFormInspectorMouseUp() {
  // 下一帧再允许 selection sync 清面板，避免输入框抢焦点时闪断
  requestAnimationFrame(() => {
    inspectorInteracting.value = false
  })
}



/** —— 查找 / 替换 —— */
const {
  findDialogOpen,
  findDialogStyle,
  onFindDialogDragStart,
  onFindDialogDragMove,
  onFindDialogDragEnd,
  findQuery,
  findReplaceText,
  findCaseSensitive,
  findWholeWord,
  findRegex,
  findMultiline,
  findScope,
  refreshFindMatches,
  openFindDialog,
  closeFindDialog,
  onFindQueryInput,
  findGo,
  doReplaceOne,
  doReplaceAll,
  findStatusText,
  canReplaceFind,
} = useFindReplace({
  editor,
  closeMore: () => {
    moreOpen.value = false
  },
})

/** —— 插入链接 —— */
const linkDialogOpen = ref(false)
const linkText = ref('')
const linkHref = ref('')
const linkHrefInputRef = ref<HTMLInputElement | null>(null)
const linkPopoverStyle = ref<Record<string, string>>({})
/** 当前是否在编辑已有链接（影响标题与「取消链接」按钮） */
const linkDialogEditing = ref(false)
/**
 * 链接弹窗里的「嵌入播放器」开关。
 * 粘的是视频播放页（哔哩哔哩 / YouTube …）时，识别出来并允许直接嵌播放器。
 */
const linkEmbedMode = ref<'link' | 'embed'>('link')
/** 当前地址是不是视频播放页；不是则为 null。 */
const linkVideoInfo = computed(() => detectVideoEmbed(normalizeLinkHref(linkHref.value)))

/**
 * 链接弹窗里的「插入链接卡片」。
 * 视频号 / 公众号文章 / 钉钉文档 / 语雀 / 腾讯文档 / 金山文档等内容页禁止第三方 iframe，
 * 识别出来后默认插成链接卡片（标题 + 能抓到的封面，点击打开原站）。
 * 视频播放页不走这里，仍是播放器。
 *
 * 飞书 / Lark 链接**不在此列**：按用户要求不做任何特殊处理，直接插入原始链接地址。
 */
const linkPlatformInfo = computed(() =>
  linkVideoInfo.value ? null : detectPlatformLinkCard(normalizeLinkHref(linkHref.value)),
)
/** 用户是否手动切换过；null = 没切换，按默认（新插入默认卡片，编辑已有链接默认普通链接）。 */
const linkPlatformCardChoice = ref<boolean | null>(null)
const linkPlatformCardOn = computed(() => {
  if (!linkPlatformInfo.value) return false
  if (linkPlatformCardChoice.value != null) return linkPlatformCardChoice.value
  return !linkDialogEditing.value
})

function toggleLinkPlatformCard() {
  if (!linkPlatformInfo.value) return
  linkPlatformCardChoice.value = !linkPlatformCardOn.value
}

/** 在「普通链接」与「嵌入播放器」之间切换。 */
function toggleLinkEmbedMode() {
  if (!linkVideoInfo.value) return
  linkEmbedMode.value = linkEmbedMode.value === 'embed' ? 'link' : 'embed'
}

// 地址不是视频页时，嵌入模式自动退回普通链接。
watch(linkHref, () => {
  if (!linkVideoInfo.value && linkEmbedMode.value === 'embed') linkEmbedMode.value = 'link'
})

function positionLinkPopover() {
  const ed = editor.value
  const margin = 8
  const width = 360
  const height = 252
  let left = 24
  let top = 72
  if (ed && !ed.isDestroyed) {
    try {
      const coords = ed.view.coordsAtPos(ed.state.selection.from)
      left = coords.left
      top = coords.bottom + margin
    } catch {
      /* 选区失效时用默认位置 */
    }
  }
  const maxLeft = Math.max(margin, window.innerWidth - width - margin)
  const maxTop = Math.max(margin, window.innerHeight - height - margin)
  if (top > maxTop) top = Math.max(margin, top - height - 28)
  linkPopoverStyle.value = {
    top: `${Math.min(Math.max(margin, top), maxTop)}px`,
    left: `${Math.min(Math.max(margin, left), maxLeft)}px`,
  }
}

function resetLinkDialog() {
  linkText.value = ''
  linkHref.value = ''
  linkDialogEditing.value = false
  linkEmbedMode.value = 'link'
  linkPlatformCardChoice.value = null
}

function openLinkDialog() {
  const ed = editor.value
  resetLinkDialog()
  if (ed) {
    const { from, to, empty } = ed.state.selection
    const prev = ed.getAttributes('link').href as string | undefined
    const inLink = ed.isActive('link') && !!prev
    linkDialogEditing.value = inLink
    if (inLink) {
      // 扩展到整段链接文本，便于编辑显示文字
      const attrs = ed.getAttributes('link')
      try {
        ed.chain().focus().extendMarkRange('link').run()
      } catch {
        /* ignore */
      }
      const sel = ed.state.selection
      linkText.value = ed.state.doc.textBetween(sel.from, sel.to, ' ')
      linkHref.value = (attrs.href as string) || prev || ''
    } else if (!empty) {
      linkText.value = ed.state.doc.textBetween(from, to, ' ')
    }
  }
  linkDialogOpen.value = true
  moreOpen.value = false
  void nextTick(() => {
    positionLinkPopover()
    linkHrefInputRef.value?.focus()
    if (linkDialogEditing.value) linkHrefInputRef.value?.select()
  })
}

function closeLinkDialog() {
  linkDialogOpen.value = false
  resetLinkDialog()
}

function insertLink() {
  openLinkDialog()
}

function unlinkSelection() {
  const ed = editor.value
  if (!ed) return
  ed.chain().focus().extendMarkRange('link').unsetLink().run()
  closeLinkDialog()
}

function openCurrentLink() {
  const ed = editor.value
  const href =
    (linkDialogOpen.value ? normalizeLinkHref(linkHref.value) : '') ||
    (ed?.getAttributes('link').href as string | undefined) ||
    ''
  if (!href) {
    ElMessage.warning('没有可打开的链接')
    return
  }
  requestOpenHref(href)
}

function confirmInsertLink() {
  const ed = editor.value
  if (!ed) return
  // 规范化：去掉末尾粘连的标点、裸域名补 https://
  const href = normalizeLinkHref(linkHref.value)
  const text = linkText.value.trim()
  if (!href) {
    ElMessage.warning('请输入链接地址')
    return
  }
  if (!/^https?:\/\//i.test(href) && !href.startsWith('/') && !href.startsWith('#') && !href.startsWith('mailto:')) {
    ElMessage.warning('请输入有效的链接地址（http/https）')
    return
  }
  // 视频播放页：允许直接嵌播放器（走官方播放器地址，不嵌播放页本身）。
  const video = linkVideoInfo.value
  if (linkEmbedMode.value === 'embed' && video) {
    const title = text || `${video.providerLabel}视频 ${video.videoId}`
    const ok = ed
      .chain()
      .focus()
      .insertLinkCard({
        href: video.pageUrl,
        mode: 'iframe',
        embedSrc: video.embedUrl,
        title,
      })
      .run()
    if (ok) {
      ElMessage.success(`已嵌入${video.providerLabel}播放器`)
      closeLinkDialog()
      return
    }
    // 播放器地址没过白名单：退回普通链接，不丢内容。
    ElMessage.warning('该视频地址无法嵌入，已按普通链接插入')
    linkEmbedMode.value = 'link'
  }
  // 大厂内容链接：插成链接卡片，随后异步抓标题与封面。
  const platform = linkPlatformInfo.value
  if (linkPlatformCardOn.value && platform) {
    const ok = ed
      .chain()
      .focus()
      .insertLinkCard({
        href: platform.pageUrl,
        mode: 'card',
        title: text || platform.fallbackTitle,
      })
      .run()
    if (ok) {
      ElMessage.success(`已插入${platform.label}链接卡片`)
      void refreshLinkCard(ed, platform.pageUrl)
      closeLinkDialog()
      return
    }
  }
  const { empty } = ed.state.selection
  if (!empty) {
    // 有选区：更新链接；若填写了不同文本则替换选区文本并加链接
    if (text && text !== ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to, ' ')) {
      ed.chain()
        .focus()
        .insertContent(`<a href="${href.replace(/"/g, '&quot;')}" class="rte-link">${escapeHtml(text)}</a>`)
        .run()
    } else {
      ed.chain().focus().extendMarkRange('link').setLink({ href }).run()
    }
  } else if (text) {
    ed.chain()
      .focus()
      .insertContent(`<a href="${href.replace(/"/g, '&quot;')}" class="rte-link">${escapeHtml(text)}</a>`)
      .run()
  } else {
    // 无选区、也没填显示文字：直接以原始链接地址作为可见文字插入。
    // 之前只调 setLink，空选区上不产生任何可见内容 —— 用户粘贴一个网址
    // 到链接框、不填文字，结果什么都没出现。飞书等链接不做卡片后也走这里，
    // 正好满足「显示原始链接地址」。
    ed.chain()
      .focus()
      .insertContent(`<a href="${href.replace(/"/g, '&quot;')}" class="rte-link">${escapeHtml(href)}</a>`)
      .run()
  }
  noteExternalLink(href)
  closeLinkDialog()
}

/** —— 插入图片 —— */
const {
  imageDialogOpen,
  imageRefDocs,
  imageRefsLoading,
  imageDialogTab,
  imageSidebarKey,
  imageCategories,
  imageSelectedIds,
  imageSelectAll,
  imageExternalUrls,
  imageFileInputRef,
  addingCategory,
  newCategoryName,
  filteredImageAssets,
  imageThumb,
  retryImageThumb,
  imageThumbFailed,
  closeImageDialog,
  onImageDialogMask,
  insertImage,
  uid,
  rteToast,
  toggleImageSelect,
  onImageSelectAllChange,
  startAddCategory,
  confirmAddCategory,
  deleteImageAsset,
  deleteSelectedImages,
  deleteImageCategory,
  triggerLocalImagePick,
  imageFilesFromClipboard,
  replaceOrInsertDroppedImages,
  insertDroppedBeside,
  insertUserImages,
  onLocalImageFilesChange,
  confirmInsertImages,
  videoPicker,
  audioPicker,
  videoDialogOpen,
  audioDialogOpen,
  videoFileInputRef,
  audioFileInputRef,
  closeVideoDialog,
  closeAudioDialog,
  insertVideo,
  insertAudio,
  onLocalVideoFilesChange,
  onLocalAudioFilesChange,
} = useMediaLibrary({
  editor,
  closeMore: () => {
    moreOpen.value = false
  },
  imageCompressOnInsert,
  onOpened: () => noteDialogOpened(),
  onClosed: () => noteDialogClosed(),
  projectId: () => props.knowledgeProjectId,
})
void imageFileInputRef
void videoFileInputRef
void audioFileInputRef

const FORMULA_SYMBOL_GROUPS: { title: string; items: { label: string; tex: string }[] }[] = [
  {
    title: '希腊字母',
    items: [
      { label: 'α', tex: '\\alpha' },
      { label: 'β', tex: '\\beta' },
      { label: 'γ', tex: '\\gamma' },
      { label: 'δ', tex: '\\delta' },
      { label: 'Δ', tex: '\\Delta' },
      { label: 'θ', tex: '\\theta' },
      { label: 'λ', tex: '\\lambda' },
      { label: 'μ', tex: '\\mu' },
      { label: 'π', tex: '\\pi' },
      { label: 'σ', tex: '\\sigma' },
      { label: 'φ', tex: '\\phi' },
      { label: 'ω', tex: '\\omega' },
      { label: 'Ω', tex: '\\Omega' },
      { label: 'Σ', tex: '\\Sigma' },
    ],
  },
  {
    title: '运算',
    items: [
      { label: '±', tex: '\\pm' },
      { label: '×', tex: '\\times' },
      { label: '÷', tex: '\\div' },
      { label: '·', tex: '\\cdot' },
      { label: '∑', tex: '\\sum' },
      { label: '∏', tex: '\\prod' },
      { label: '∫', tex: '\\int' },
      { label: '∞', tex: '\\infty' },
      { label: '∂', tex: '\\partial' },
    ],
  },
  {
    title: '关系',
    items: [
      { label: '=', tex: '=' },
      { label: '≠', tex: '\\neq' },
      { label: '≈', tex: '\\approx' },
      { label: '≤', tex: '\\leq' },
      { label: '≥', tex: '\\geq' },
      { label: '∈', tex: '\\in' },
      { label: '⊂', tex: '\\subset' },
      { label: '⊆', tex: '\\subseteq' },
      { label: '∝', tex: '\\propto' },
    ],
  },
  {
    title: '结构',
    items: [
      { label: '√', tex: '\\sqrt{}' },
      { label: '∛', tex: '\\sqrt[3]{}' },
      { label: '( )', tex: '\\left(\\right)' },
      { label: '[ ]', tex: '\\left[\\right]' },
      { label: '{ }', tex: '\\left\\{\\right\\}' },
      { label: 'x²', tex: '^{2}' },
      { label: 'xₙ', tex: '_{n}' },
      { label: 'x̄', tex: '\\bar{x}' },
      { label: 'â', tex: '\\hat{a}' },
      { label: '分数', tex: '\\frac{a}{b}' },
    ],
  },
  {
    title: '箭头',
    items: [
      { label: '→', tex: '\\rightarrow' },
      { label: '←', tex: '\\leftarrow' },
      { label: '⇒', tex: '\\Rightarrow' },
      { label: '⇔', tex: '\\Leftrightarrow' },
      { label: '↦', tex: '\\mapsto' },
      { label: '↑', tex: '\\uparrow' },
      { label: '↓', tex: '\\downarrow' },
    ],
  },
]

type FormulaMode = 'inline' | 'display'
const formulaDialogOpen = ref(false)
const formulaMode = ref<FormulaMode>('inline')
const formulaTex = ref('')
const formulaBaseline = ref('')
const formulaError = ref('')
const formulaPreviewExpanded = ref(false)
const formulaTexareaRef = ref<HTMLTextAreaElement | null>(null)

/** katex 到位后重算公式预览（面板打开期间才需要下载 katex）。 */
const formulaKatexReady = ref(getKatex() != null)
onKatexReady(() => {
  formulaKatexReady.value = true
})

const formulaPreviewHtml = computed(() => {
  const tex = formulaTex.value.trim()
  if (!tex) return ''
  // formulaKatexReady 参与依赖：katex 到位后强制重算，把 TeX 原文换成排版结果。
  void formulaKatexReady.value
  return renderKatex(tex, formulaMode.value === 'display')
})

function resetFormulaDialog() {
  formulaMode.value = 'inline'
  formulaTex.value = ''
  formulaBaseline.value = ''
  formulaError.value = ''
  formulaPreviewExpanded.value = false
}

function focusOpenDialog() {
  nextTick(() => {
    const nodes = document.querySelectorAll('[role="dialog"][aria-modal="true"]')
    const last = nodes[nodes.length - 1]
    if (last instanceof HTMLElement) focusDialogRoot(last)
  })
}

function noteDialogOpened() {
  rememberDialogReturnFocus()
  focusOpenDialog()
}

function noteDialogClosed() {
  nextTick(() => {
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
    restoreDialogReturnFocus(() => editor.value?.commands.focus())
  })
}

useOverlayStack({
  askOpen: () => askOpen,
  linkImportOpen: () => linkImportOpen,
  markdownImportOpen: () => markdownImportOpen,
  closeMarkdownImport: () => closeMarkdownImport(),
  imageDialogOpen: () => imageDialogOpen,
  videoDialogOpen: () => videoDialogOpen,
  audioDialogOpen: () => audioDialogOpen,
  formulaDialogOpen: () => formulaDialogOpen,
  tableDialogOpen: () => tableDialogOpen,
  tableOpsSheetOpen: () => tableOpsSheetOpen,
  closeTableOpsSheet: () => closeTableOpsSheet(),
  noteDialogOpen: () => noteDialogOpen,
  attachDialogOpen: () => attachDialogOpen,
  snippetDialogOpen: () => snippetDialogOpen,
  xrefDialogOpen: () => xrefDialogOpen,
  readTimeDialogOpen: () => readTimeDialogOpen,
  linkCardDialogOpen: () => linkCardDialogOpen,
  wave21ReportOpen: () => wave21ReportOpen,
  findDialogOpen: () => findDialogOpen,
  linkDialogOpen: () => linkDialogOpen,
  printPreviewOpen: () => printPreviewOpen,
  wordCountDockOpen: () => wordCountDockOpen,
  shortcutsOpen: () => shortcutsOpen,
  blockMenuOpen: () => blockMenuOpen,
  notesOpen: () => notesOpen,
  historyOpen: () => historyOpen,
  closeAskDialog: (...args) => closeAskDialog(...args),
  closeImportLinkDialog: (...args) => closeImportLinkDialog(...args),
  closeImageDialog: (...args) => closeImageDialog(...args),
  closeVideoDialog: (...args) => closeVideoDialog(...args),
  closeAudioDialog: (...args) => closeAudioDialog(...args),
  closeFormulaDialog: (...args) => closeFormulaDialog(...args),
  closeTableDialog: (...args) => closeTableDialog(...args),
  closeNoteDialog: (...args) => closeNoteDialog(...args),
  closeAttachDialog: (...args) => closeAttachDialog(...args),
  closeLinkCardDialog: (...args) => closeLinkCardDialog(...args),
  closeFindDialog: (...args) => closeFindDialog(...args),
  closeLinkDialog: (...args) => closeLinkDialog(...args),
  closePrintPreview: (...args) => closePrintPreview(...args),
  pageSetupOpen: () => pageSetupOpen,
  closePageSetup: () => closePageSetup(),
})

function openFormulaDialog() {
  resetFormulaDialog()
  formulaDialogOpen.value = true
  moreOpen.value = false
  noteDialogOpened()
  // 面板打开就预热 katex，避免首次预览空白。
  void ensureKatex().catch(() => undefined)
}

function closeFormulaDialog() {
  formulaDialogOpen.value = false
  resetFormulaDialog()
  noteDialogClosed()
}

function onFormulaMask() {
  const dirty = formulaTex.value.trim() !== formulaBaseline.value.trim()
  if (!maskShouldDismiss({ dirty, filePickActive: false })) return
  closeFormulaDialog()
}

function setFormulaMode(mode: FormulaMode) {
  formulaMode.value = mode
}

function insertFormulaSymbol(tex: string) {
  const el = formulaTexareaRef.value
  const cur = formulaTex.value
  if (!el) {
    formulaTex.value = cur + tex
    return
  }
  const start = el.selectionStart ?? cur.length
  const end = el.selectionEnd ?? cur.length
  formulaTex.value = cur.slice(0, start) + tex + cur.slice(end)
  requestAnimationFrame(() => {
    el.focus()
    const caret = start + tex.length
    // 若插入带 {}，尽量把光标放进第一个括号内
    const brace = tex.indexOf('{')
    if (brace >= 0) {
      const pos = start + brace + 1
      el.setSelectionRange(pos, pos)
    } else {
      el.setSelectionRange(caret, caret)
    }
  })
}

function insertFormula() {
  openFormulaDialog()
}

function openFormulaFromChip(el: HTMLElement) {
  const ed = editor.value
  if (!ed) return
  const display =
    el.getAttribute('data-type') === 'math-display' || el.classList.contains('rte-math-display')
  const tex = el.getAttribute('data-tex') || ''
  try {
    const pos = ed.view.posAtDOM(el, 0)
    const node = ed.state.doc.nodeAt(pos)
    if (node && (node.type.name === 'mathInline' || node.type.name === 'mathDisplay')) {
      ed.view.dispatch(ed.state.tr.setSelection(NodeSelection.create(ed.state.doc, pos)))
    }
  } catch {
    /* 点在公式渲染节点内部时仍打开编辑 */
  }
  formulaMode.value = display ? 'display' : 'inline'
  formulaTex.value = tex
  formulaBaseline.value = tex.trim()
  formulaError.value = ''
  formulaPreviewExpanded.value = false
  formulaDialogOpen.value = true
  noteDialogOpened()
}

async function insertDateChip(kind: 'date' | 'remind' = 'date') {
  const ed = editor.value
  if (!ed) return
  const iso = todayIso()
  if (kind === 'remind') {
    const label = await openRtePrompt({
      title: '提醒',
      message: '写一句说明，留空则只插入日期。',
      placeholder: '例如：评审',
      confirmLabel: '插入',
      maxlength: 40,
    })
    if (label == null) return
    ed.chain().focus().insertDateChip({ iso, kind: 'remind', label }).run()
    return
  }
  ed.chain().focus().insertDateChip({ iso, kind: 'date', label: '' }).run()
}

async function confirmInsertFormula() {
  const ed = editor.value
  if (!ed) return
  const tex = formulaTex.value.trim()
  // katex 可能尚未加载完（面板刚打开就点确认），先确保到位再校验语法。
  const issue = getKatex() ? formulaTexIssue(tex) : await ensureFormulaTexIssue(tex)
  if (issue) {
    formulaError.value = issue
    return
  }
  formulaError.value = ''
  const selected = ed.state.selection
  const node = selected instanceof NodeSelection ? selected.node : null
  const want = formulaMode.value === 'display' ? 'mathDisplay' : 'mathInline'
  let ok = false
  if (node && (node.type.name === 'mathInline' || node.type.name === 'mathDisplay')) {
    ok =
      node.type.name === want
        ? ed.chain().focus().updateAttributes(node.type.name, { tex }).run()
        : ed.chain().focus().insertContent({ type: want, attrs: { tex } }).run()
  } else if (formulaMode.value === 'display') {
    ok = ed.chain().focus().insertMathDisplay({ tex }).run()
  } else {
    ok = ed.chain().focus().insertMathInline({ tex }).run()
  }
  if (!ok) {
    formulaError.value = '无法写入公式，请把光标放回正文后再试'
    return
  }
  closeFormulaDialog()
}

const NOTE_TYPES = [
  { value: '新注释', icon: 'N', label: '新注释', title: '普通注释，标在选中的文字上' },
  { value: '重要', icon: '!', label: '重要', title: '标成重要注释' },
  { value: '待办', icon: '✓', label: '待办', title: '标成待办注释' },
] as const

const noteDialogOpen = ref(false)
const noteTypeOpen = ref(false)
const noteType = ref<string>('新注释')
const noteText = ref('')
const noteHref = ref('')

const noteTypeMeta = computed(() => {
  return NOTE_TYPES.find((t) => t.value === noteType.value) ?? NOTE_TYPES[0]
})

function resetNoteDialog() {
  noteType.value = '新注释'
  noteText.value = ''
  noteHref.value = ''
  noteTypeOpen.value = false
}

function openNoteDialog() {
  resetNoteDialog()
  // 若选区已有注释，预填
  const ed = editor.value
  if (ed?.isActive('annotation')) {
    const attrs = ed.getAttributes('annotation') as {
      type?: string
      note?: string
      href?: string
    }
    if (attrs.type) noteType.value = attrs.type
    if (attrs.note) noteText.value = attrs.note
    if (attrs.href) noteHref.value = attrs.href
  } else if (ed) {
    const { from, to } = ed.state.selection
    const selected = ed.state.doc.textBetween(from, to, ' ')
    if (selected.trim()) noteText.value = selected.trim()
  }
  noteDialogOpen.value = true
  moreOpen.value = false
  focusOpenDialog()
}

function closeNoteDialog() {
  noteDialogOpen.value = false
  noteTypeOpen.value = false
  resetNoteDialog()
}

function selectNoteType(value: string) {
  noteType.value = value
  noteTypeOpen.value = false
}

function insertNote() {
  openNoteDialog()
}

function confirmInsertNote() {
  const ed = editor.value
  if (!ed) return
  const note = noteText.value.trim()
  const href = noteHref.value.trim()
  const type = noteType.value || '新注释'
  if (!note && ed.state.selection.empty) {
    ElMessage.warning('请输入注释文本')
    return
  }

  const attrs = { type, note: note || type, href }

  if (ed.state.selection.empty) {
    // 无选区：插入注释文本并套上标记
    ed.chain()
      .focus()
      .insertContent({
        type: 'text',
        text: note || type,
        marks: [
          {
            type: 'annotation',
            attrs,
          },
        ],
      })
      .run()
  } else {
    ed.chain().focus().setAnnotation(attrs).run()
  }

  noteDialogOpen.value = false
  resetNoteDialog()
}

/** —— 选择附件（单栏：分类素材，无外部链接） —— */
type AttachCategory = { id: string; name: string }
type StoredAttach = {
  id: string
  src: string
  name: string
  mime: string
  size: number
  categoryId: string
  createdAt: number
}

const ATTACH_CAT_LS = 'metamatrix-rte-attach-categories'
const ATTACH_ASSET_LS = 'metamatrix-rte-attach-assets'

const attachDialogOpen = ref(false)
const attachSidebarKey = ref<'all' | 'uncategorized' | string>('all')
const attachCategories = ref<AttachCategory[]>([])
const attachAssets = ref<StoredAttach[]>([])
const attachSelectedIds = ref<Set<string>>(new Set())
const attachSelectAll = ref(false)
const attachFileInputRef = ref<HTMLInputElement | null>(null)
const attachAddingCategory = ref(false)
const attachNewCategoryName = ref('')

function loadAttachStore() {
  try {
    const cats = JSON.parse(localStorage.getItem(ATTACH_CAT_LS) || '[]') as AttachCategory[]
    const assets = JSON.parse(localStorage.getItem(ATTACH_ASSET_LS) || '[]') as StoredAttach[]
    attachCategories.value = Array.isArray(cats) ? cats : []
    attachAssets.value = Array.isArray(assets) ? assets : []
  } catch {
    attachCategories.value = []
    attachAssets.value = []
  }
}

function saveAttachStore() {
  try {
    localStorage.setItem(ATTACH_CAT_LS, JSON.stringify(attachCategories.value))
    const persistable = attachAssets.value
      .filter((a) => a.src && !String(a.src).startsWith('blob:'))
      .map((a) => ({
        ...a,
        src: a.src.startsWith('data:') && a.src.length > 200_000 ? '' : a.src,
      }))
      .filter((a) => !!a.src)
    try {
      localStorage.setItem(ATTACH_ASSET_LS, JSON.stringify(persistable))
    } catch {
      const light = persistable
        .filter((a) => /^https?:\/\//i.test(a.src) || a.src.length < 80_000)
        .slice(0, 40)
      localStorage.setItem(ATTACH_ASSET_LS, JSON.stringify(light))
    }
  } catch {
    /* quota / private mode */
  }
}

const filteredAttachAssets = computed(() => {
  const key = attachSidebarKey.value
  if (key === 'all') return attachAssets.value
  if (key === 'uncategorized') {
    return attachAssets.value.filter((a) => !a.categoryId || a.categoryId === 'uncategorized')
  }
  return attachAssets.value.filter((a) => a.categoryId === key)
})

function resetAttachDialog() {
  attachSidebarKey.value = 'all'
  attachSelectedIds.value = new Set()
  attachSelectAll.value = false
  attachAddingCategory.value = false
  attachNewCategoryName.value = ''
}

function openAttachDialog() {
  loadAttachStore()
  resetAttachDialog()
  attachDialogOpen.value = true
  moreOpen.value = false
  focusOpenDialog()
}

function closeAttachDialog() {
  attachDialogOpen.value = false
  resetAttachDialog()
}

function onAttachment() {
  openAttachDialog()
}

function currentAttachCategoryId() {
  const key = attachSidebarKey.value
  if (key === 'all' || key === 'uncategorized') return 'uncategorized'
  return key
}

function toggleAttachSelect(id: string) {
  const next = new Set(attachSelectedIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  attachSelectedIds.value = next
  attachSelectAll.value =
    filteredAttachAssets.value.length > 0 &&
    filteredAttachAssets.value.every((a) => next.has(a.id))
}

function onAttachSelectAllChange() {
  const checked = !attachSelectAll.value
  attachSelectAll.value = checked
  if (checked) {
    attachSelectedIds.value = new Set(filteredAttachAssets.value.map((a) => a.id))
  } else {
    attachSelectedIds.value = new Set()
  }
}

function startAddAttachCategory() {
  attachAddingCategory.value = true
  attachNewCategoryName.value = ''
}

function confirmAddAttachCategory() {
  const name = attachNewCategoryName.value.trim()
  if (!name) {
    attachAddingCategory.value = false
    return
  }
  if (attachCategories.value.some((c) => c.name === name)) {
    rteToast('warning', '分类已存在')
    return
  }
  const cat: AttachCategory = { id: uid(), name }
  attachCategories.value = [...attachCategories.value, cat]
  saveAttachStore()
  attachSidebarKey.value = cat.id
  attachAddingCategory.value = false
  attachNewCategoryName.value = ''
}

function syncAttachSelectAll() {
  attachSelectAll.value =
    filteredAttachAssets.value.length > 0 &&
    filteredAttachAssets.value.every((asset) => attachSelectedIds.value.has(asset.id))
}

async function removeAttachAssets(ids: string[], message: string) {
  if (!ids.length) return
  if (!(await confirmLibraryDelete(message, '删除素材'))) return
  const dropping = attachAssets.value.filter((asset) => ids.includes(asset.id))
  await Promise.all(dropping.map((asset) => forgetStoredMedia(asset.src)))
  attachAssets.value = dropLibraryAssets(attachAssets.value, ids)
  attachSelectedIds.value = new Set([...attachSelectedIds.value].filter((id) => !ids.includes(id)))
  syncAttachSelectAll()
  saveAttachStore()
  rteToast('success', ids.length > 1 ? `已删除 ${ids.length} 项` : '已删除')
}

function deleteAttachAsset(id: string) {
  const asset = attachAssets.value.find((item) => item.id === id)
  if (!asset) return
  const name = asset.name || '这个附件'
  return removeAttachAssets([id], `删除「${name}」？素材库里不再显示。`)
}

function deleteSelectedAttaches() {
  const ids = [...attachSelectedIds.value]
  if (!ids.length) return
  return removeAttachAssets(ids, `删除选中的 ${ids.length} 项？素材库里不再显示。`)
}

async function deleteAttachCategory(id: string) {
  const cat = attachCategories.value.find((item) => item.id === id)
  if (!cat) return
  const count = attachAssets.value.filter((asset) => asset.categoryId === id).length
  const message = count
    ? `删除分类「${cat.name}」？里面的 ${count} 个素材会回到未分类。`
    : `删除分类「${cat.name}」？`
  if (!(await confirmLibraryDelete(message, '删除分类'))) return
  attachCategories.value = attachCategories.value.filter((item) => item.id !== id)
  attachAssets.value = releaseLibraryCategory(attachAssets.value, id)
  if (attachSidebarKey.value === id) attachSidebarKey.value = 'all'
  syncAttachSelectAll()
  saveAttachStore()
  rteToast('success', '已删除分类')
}

function triggerLocalAttachPick() {
  attachFileInputRef.value?.click()
}

function formatAttachSize(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function attachExtIcon(name: string) {
  const ext = (name.split('.').pop() || '').toLowerCase()
  if (['pdf'].includes(ext)) return 'PDF'
  if (['doc', 'docx'].includes(ext)) return 'DOC'
  if (['xls', 'xlsx', 'csv'].includes(ext)) return 'XLS'
  if (['ppt', 'pptx'].includes(ext)) return 'PPT'
  if (['zip', 'rar', '7z'].includes(ext)) return 'ZIP'
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'IMG'
  if (['mp4', 'webm', 'mov'].includes(ext)) return 'VID'
  if (['mp3', 'wav', 'aac'].includes(ext)) return 'AUD'
  if (['txt', 'md', 'json'].includes(ext)) return 'TXT'
  return 'FILE'
}

async function onLocalAttachFilesChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) {
    rteToast('warning', '请选择附件文件')
    return
  }
  if (!getToken()) {
    rteToast('warning', '请登录后再上传附件')
    return
  }
  const catId = currentAttachCategoryId()
  const added: StoredAttach[] = []
  const rejected: string[] = []
  for (const file of files) {
    const reason = rteAttachmentUploadReject(file.name, file.type || '', file.size)
    if (reason) {
      if (!rejected.includes(reason)) rejected.push(reason)
      continue
    }
    try {
      const src = attachmentInsertHref((await uploadMediaFile(file, { mediaType: 'file', projectId: props.knowledgeProjectId })).insertedPath)
      if (!src) continue
      added.push({
        id: uid(),
        src,
        name: file.name,
        mime: file.type || 'application/octet-stream',
        size: file.size,
        categoryId: catId,
        createdAt: Date.now(),
      })
    } catch (error) {
      rteToast('error', error instanceof Error ? error.message : '附件上传失败')
    }
  }
  if (!added.length) {
    rteToast('error', rejected.join('\n') || '附件读取失败')
    return
  }
  if (rejected.length) rteToast('warning', rejected.join('\n'))
  attachAssets.value = [...added, ...attachAssets.value]
  saveAttachStore()
  const next = new Set(attachSelectedIds.value)
  added.forEach((a) => next.add(a.id))
  attachSelectedIds.value = next
  const count = insertAttachItems(added)
  if (!count) return
  closeAttachDialog()
  rteToast('success', `已插入 ${count} 个附件`)
}

const attachmentPreview = ref<{ href: string; name: string } | null>(null)

function openAttachmentPreview(href: string, name: string) {
  const link = attachmentInsertHref(href)
  if (!link) {
    rteToast('warning', '这个附件不是可打开的链接，请重新上传')
    return
  }
  attachmentPreview.value = { href: link, name: name || '附件' }
}

function closeAttachmentPreview() {
  attachmentPreview.value = null
}

function insertAttachItems(items: StoredAttach[]): number {
  const ed = editor.value
  if (!ed || !items.length) return 0
  const usable = items.flatMap((item) => {
    const href = attachmentInsertHref(item.src)
    return href ? [{ ...item, href }] : []
  })
  if (!usable.length) {
    rteToast('warning', '附件需要先上传成链接后再插入')
    return 0
  }
  if (usable.length < items.length) rteToast('warning', '已跳过还不是链接的附件')
  const nodes: Record<string, unknown>[] = []
  usable.forEach((item, index) => {
    if (index > 0) nodes.push({ type: 'text', text: ' ' })
    nodes.push({
      type: 'text',
      text: `📎 ${item.name}`,
      marks: [
        {
          type: 'link',
          attrs: {
            href: item.href,
            target: '_blank',
            rel: 'noopener noreferrer nofollow',
            class: 'rte-attachment-link rte-link',
            title: item.name,
          },
        },
      ],
    })
  })
  ed.chain().focus().insertContent(nodes).run()
  return usable.length
}

function confirmInsertAttaches() {
  const selected = attachAssets.value.filter((a) => attachSelectedIds.value.has(a.id))
  if (!selected.length) {
    rteToast('warning', '请选择附件，或使用「本地附件上传」')
    return
  }
  const usable = selected.filter((a) => a.src)
  if (!usable.length) {
    rteToast('warning', '所选附件还不是链接，请重新上传')
    return
  }
  const count = insertAttachItems(usable)
  if (!count) return
  closeAttachDialog()
  rteToast('success', `已插入 ${count} 个附件`)
}

const {
  importMenuOpen,
  importFileInputRef,
  linkImportOpen,
  linkImportUrl,
  linkImportBusy,
  closeImportMenu,
  onImport,
  pickImportDocument,
  openImportLinkDialog,
  closeImportLinkDialog,
  onImportFileChange,
  confirmImportLink,
  markdownToHtml,
  markdownImportOpen,
  markdownFileName,
  markdownSource,
  markdownHtml,
  markdownStats,
  markdownView,
  markdownMode,
  markdownMatchesSource,
  openMarkdownImport,
  openMarkdownPreview,
  closeMarkdownImport,
  confirmMarkdownImport,
} = useImport({
  editor,
  closeMore: () => {
    moreOpen.value = false
  },
})
void importFileInputRef
void presentRoot

const {
  exportMenuOpen,
  exportBusy,
  // 导出菜单在任务开始后会关闭，因此进度与取消必须交给独立状态条消费。
  exportProgress,
  exportPhase,
  exportStatus,
  cancelExport,
  closeExportMenu,
  onExportMenu,
  copyAsFeishuHtml,
  exportAsHtml,
  exportAsSingleFileHtml,
  exportAsEpub,
  exportAsPlainText,
  exportAsMarkdown,
  exportAsPng,
  exportAsPdf,
  exportAsDocx,
  exportCleanOptions,
  setExportCleanOption,
  exportPdfOutline,
  exportPdfToc,
  exportImageMargin,
  setExportImageMargin,
} = useExport({
  editor,
  title: localTitle,
  rootEl: rteRootEl,
  pageSize,
  pageSizeMeta,
  pageMargin,
  pageScreenMargin,
  pageChrome,
  closeMore: () => {
    moreOpen.value = false
  },
  headingNumbers: () => headingAutoNumber.value,
  onAudit: (detail) => recordAudit('export', detail),
})

/** 工具栏分组内的按钮配置菜单（右键分组打开） */
const toolbarGroupButtonsOpen = ref(false)
const toolbarGroupButtonsGroupId = ref('')

function closeToolbarGroupButtons() {
  toolbarGroupButtonsOpen.value = false
}

function onToolbarGroupContextMenu(groupId: string, event: MouseEvent) {
  const el = event.currentTarget as HTMLElement | null
  if (el) setFloatAnchor('toolbarGroupButtons', el)
  toolbarGroupButtonsGroupId.value = groupId
  toolbarGroupButtonsOpen.value = true
}

const {
  floatAnchors,
  floatMenuEls,
  markToolbarMenuOpening,
  setFloatAnchor,
  onToolMenuEnter: keepToolMenuOpen,
  onToolMenuLeave: keepToolMenuLeave,
  isPointerOnToolMenu,
  closeAllToolbarMenus,
  vRteFloat,
} = useFloatMenus({
  closeToolbarGroupButtons: () => {
    closeToolbarGroupButtons()
  },
  headingOpen: () => headingOpen,
  listOpen: () => listOpen,
  formOpen: () => formOpen,
  templateOpen: () => templateOpen,
  alignOpen: () => alignOpen,
  tableMenuOpen: () => tableMenuOpen,
  importMenuOpen: () => importMenuOpen,
  exportMenuOpen: () => exportMenuOpen,
  pasteFormatOpen: () => pasteFormatOpen,
  bookmarkPanelOpen: () => bookmarkPanelOpen,
  caseMenuOpen: () => caseMenuOpen,
  zoomMenuOpen: () => zoomMenuOpen,
  viewExtrasOpen: () => viewExtrasOpen,
  emojiOpen: () => emojiOpen,
  specialCharsOpen: () => specialCharsOpen,
  columnsOpen: () => columnsOpen,
  spacingOpen: () => spacingOpen,
  wordStatsOpen: () => wordStatsOpen,
  shortcutsOpen: () => shortcutsOpen,
  calloutOpen: () => calloutOpen,
  moreCalloutOpen: () => moreCalloutOpen,
  hrOpen: () => hrOpen,
  editorBorderOpen: () => editorBorderOpen,
  blockOpsOpen: () => blockOpsOpen,
  insertDateOpen: () => insertDateOpen,
  codeLangOpen: () => codeLangOpen,
  closeFontMenus: () => {
    closeFontMenus()
  },
  closeColorMenus: () => {
    closeColorMenus()
  },
  closeHighlightMenus: () => {
    closeHighlightMenus()
  },
  closeMore: () => {
    closeMore()
  },
})

onMounted(() => {
  // 后台预热拼音库（拼音检索 / 注音要用），不阻塞首屏。
  void loadPinyin()
  nextTick(() => {
    syncSpellcheckToDom()
    editor.value?.commands.captureRevisionBaseline()
  })
  document.addEventListener('pointerdown', onDocPointerDownOutlineMenu, true)
  // 窄屏判定：工具栏在窄视口自动切紧凑态（主栏 +「更多」），避免横向撑破视口。
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    narrowMediaQuery = window.matchMedia(NARROW_LAYOUT_MEDIA_QUERY)
    narrowViewport.value = narrowMediaQuery.matches
    narrowMediaQuery.addEventListener('change', onNarrowMediaChange)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDownOutlineMenu, true)
  narrowMediaQuery?.removeEventListener('change', onNarrowMediaChange)
  narrowMediaQuery = null
})

watch(spellcheckEnabled, () => syncSpellcheckToDom())
watch(
  () => editor.value,
  (ed) => {
    if (ed) nextTick(() => syncSpellcheckToDom())
  },
)


function onDraftBackup() {
  ElMessage.success('草稿已保存在本地编辑状态')
}
function onPublishSettings() {
  const key = publishStorageKey(props.panelId || '')
  const prev = readPublishSettings(typeof localStorage === 'undefined' ? null : localStorage.getItem(key))
  void ElMessageBox.prompt('可见范围填写 space、internal 或 public', '发布设置', {
    inputValue: prev?.scope || 'space',
    confirmButtonText: '保存',
    cancelButtonText: '取消',
  })
    .then(({ value }) => {
      const scope = normalizePublishScope(String(value || ''))
      localStorage.setItem(
        key,
        JSON.stringify({ scope, watermark: prev?.watermark || false, at: Date.now() }),
      )
      ElMessage.success(`发布设置已保存：${scope}`)
    })
    .catch(() => undefined)
}
function onPreview() {
  if (props.expanded) {
    setViewMode('preview')
    return
  }
  ElMessage.info('请先最大化面板，再使用预览')
}
function onPublish() {
  ElMessage.success('内容已写入文档（面板内无需单独发布）')
}

const headingOpen = ref(false)
const listOpen = ref(false)
const imageLayoutOpen = ref(false)
const textTidyOpen = ref(false)
const presetMenuKey = ref('')

function closePresetMenu() {
  presetMenuKey.value = ''
}

function togglePresetMenu(key: string) {
  closeAllToolbarMenus()
  textTidyOpen.value = false
  imageLayoutOpen.value = false
  presetMenuKey.value = presetMenuKey.value === key ? '' : key
}

/**
 * 打开预置菜单（注音 / 着重号 等带 presetOptions 的工具）。
 * 与「大小写」一致：悬停即展开，点击只保证展开，不做开合切换——
 * 否则鼠标悬停已经展开后再点击会把面板关掉，手感与参考按钮不一致。
 */
function openPresetMenu(key: string) {
  closeAllToolbarMenus()
  textTidyOpen.value = false
  imageLayoutOpen.value = false
  presetMenuKey.value = key
}

/** 该 key 是否是带下级的预置菜单工具（注音 / 着重号 …）。 */
function isPresetMenuTool(key: string): boolean {
  return allTools.value.some((t) => t.key === key && t.kind === 'presetMenu')
}
const formOpen = ref(false)
const templateOpen = ref(false)
const moreFormOpen = ref(false)
const moreTemplateOpen = ref(false)
const moreOpen = ref(false)
/**
 * 紧凑态「更多」里展开的图表一级分类下拉（图表 9 分类入口）。
 * 空串表示没展开；值是工具 key（chart:basic / chart:stats / …）。
 */
const moreChartGroupKey = ref('')
bindAskMore(askMoreCloser, moreOpen)
const colorOpen = ref(false)
const highlightOpen = ref(false)
const moreColorOpen = ref(false)
const moreHighlightOpen = ref(false)
const alignOpen = ref(false)
const fontSizeOpen = ref(false)
const fontFamilyOpen = ref(false)
const lineHeightOpen = ref(false)
const moreFontSizeOpen = ref(false)
const moreFontFamilyOpen = ref(false)
const moreLineHeightOpen = ref(false)

let hoverOpenTimer: ReturnType<typeof setTimeout> | null = null

function toolbarSubmenuOpen(key: string): boolean {
  if (presetMenuKey.value === key) return true
  if (key.startsWith('chart:')) return echartsGroupMenuKey.value === key
  switch (key) {
    case 'heading': return headingOpen.value
    case 'list': return listOpen.value
    case 'form': return formOpen.value
    case 'template': return templateOpen.value
    case 'highlight': return highlightOpen.value
    case 'color': return colorOpen.value
    case 'fontSize': return fontSizeOpen.value
    case 'fontFamily': return fontFamilyOpen.value
    case 'lineHeight': return lineHeightOpen.value
    case 'linkButton': return linkButtonOpen.value
    case 'align': return alignOpen.value
    case 'table': return tableMenuOpen.value
    case 'import': return importMenuOpen.value
    case 'export': return exportMenuOpen.value
    case 'codeLang': return codeLangOpen.value
    case 'emoji': return emojiOpen.value
    case 'specialChars': return specialCharsOpen.value
    case 'columns': return columnsOpen.value
    case 'spacing': return spacingOpen.value
    case 'paraStyle': return paraStyleOpen.value
    case 'listStyle': return listStyleOpen.value
    case 'wordStats': return wordStatsOpen.value
    case 'callout': return calloutOpen.value
    case 'shortcuts': return shortcutsOpen.value
    case 'hr': return hrOpen.value
    case 'blockOps': return blockOpsOpen.value
    case 'insertDate': return insertDateOpen.value
    case 'caseTransform': return caseMenuOpen.value
    case 'zoom': return zoomMenuOpen.value
    case 'viewExtras': return viewExtrasOpen.value
    case 'editorBorder': return editorBorderOpen.value
    case 'more': return moreOpen.value
    default: return false
  }
}

function openToolbarSubmenu(key: string) {
  if (toolbarSubmenuOpen(key)) return
  closeAllToolbarMenus()
  presetMenuKey.value = ''
  paraStyleOpen.value = false
  listStyleOpen.value = false
  linkButtonOpen.value = false
  echartsGroupMenuKey.value = null
  moreChartGroupKey.value = ''
  if (key.startsWith('chart:')) {
    echartsGroupMenuKey.value = key
    return
  }
  // 预置菜单（注音 / 着重号 …）：与「大小写」一样悬停即展开下拉面板
  if (isPresetMenuTool(key)) {
    presetMenuKey.value = key
    return
  }
  switch (key) {
    case 'heading': headingOpen.value = true; break
    case 'list': listOpen.value = true; break
    case 'form': formOpen.value = true; break
    case 'template': templateOpen.value = true; break
    case 'highlight': highlightOpen.value = true; break
    case 'color': colorOpen.value = true; break
    case 'fontSize': fontSizeOpen.value = true; break
    case 'fontFamily': fontFamilyOpen.value = true; break
    case 'lineHeight': lineHeightOpen.value = true; break
    case 'linkButton': linkButtonOpen.value = true; break
    case 'align': alignOpen.value = true; break
    case 'table': tableMenuOpen.value = true; break
    case 'import': importMenuOpen.value = true; break
    case 'export': exportMenuOpen.value = true; break
    case 'codeLang': codeLangOpen.value = true; break
    case 'emoji': emojiOpen.value = true; break
    case 'specialChars': specialCharsOpen.value = true; break
    case 'columns': columnsOpen.value = true; break
    case 'spacing': spacingOpen.value = true; break
    case 'paraStyle': paraStyleOpen.value = true; break
    case 'listStyle': listStyleOpen.value = true; break
    case 'wordStats': wordStatsOpen.value = true; break
    case 'callout': calloutOpen.value = true; break
    case 'shortcuts': shortcutsOpen.value = true; break
    case 'hr': hrOpen.value = true; break
    case 'blockOps': blockOpsOpen.value = true; break
    case 'insertDate': insertDateOpen.value = true; break
    case 'caseTransform': caseMenuOpen.value = true; break
    case 'zoom': zoomMenuOpen.value = true; break
    case 'viewExtras': viewExtrasOpen.value = true; break
    case 'editorBorder': editorBorderOpen.value = true; break
    case 'more': moreOpen.value = true; break
    default: break
  }
}

/** 鼠标经过带下级的工具时展开菜单；指针还在按钮上时不因为浮层重排而关掉。 */
function onToolMenuEnter(key: string) {
  keepToolMenuOpen(key)
  if (toolbarSubmenuOpen(key)) return
  if (hoverOpenTimer != null) clearTimeout(hoverOpenTimer)
  hoverOpenTimer = setTimeout(() => {
    hoverOpenTimer = null
    if (!isPointerOnToolMenu(key)) return
    openToolbarSubmenu(key)
  }, 90)
}

function onToolMenuLeave(event: MouseEvent, key: string, close: () => void) {
  const next = event.relatedTarget as Node | null
  const wrap = event.currentTarget as HTMLElement | null
  const menu =
    floatMenuEls.get(key) || document.querySelector(`[data-rte-float-key="${key}"]`)
  const staying =
    (!!next && !!wrap && wrap.contains(next)) || (!!next && !!menu && menu.contains(next))
  if (!staying && hoverOpenTimer != null && (next || !isPointerOnToolMenu(key))) {
    clearTimeout(hoverOpenTimer)
    hoverOpenTimer = null
  }
  keepToolMenuLeave(event, key, close)
}
const customColorOpen = ref(false)
const customColorHex = ref('#165dff')


const customHighlightOpen = ref(false)
const customHighlightHex = ref('#FFF3BF')
const highlightHoverLabel = ref('')
const colorHoverLabel = ref('')
const rteAriaStatus = ref('')

function announceRte(msg: string) {
  rteAriaStatus.value = msg
}


function currentHighlightLabel(): string {
  return highlightColorLabel(currentHighlightColor())
}

function applyCustomHighlight() {
  let hex = customHighlightHex.value.trim()
  if (!hex) return
  if (!hex.startsWith('#')) hex = `#${hex}`
  if (!/^#[0-9a-fA-F]{6}$/.test(hex) && !/^#[0-9a-fA-F]{3}$/.test(hex)) {
    ElMessage.warning('请输入有效的十六进制颜色，如 #FFF3BF')
    return
  }
  applyHighlightColor(hex)
  customHighlightOpen.value = false
}

function onCustomHighlightNativeInput(event: Event) {
  const el = event.target as HTMLInputElement | null
  if (el?.value) customHighlightHex.value = el.value
}

function closeColorMenus() {
  colorOpen.value = false
  moreColorOpen.value = false
  customColorOpen.value = false
}

function closeHighlightMenus() {
  highlightOpen.value = false
  moreHighlightOpen.value = false
  customHighlightOpen.value = false
  highlightHoverLabel.value = ''
}

function toggleColorMenu() {
  closeHighlightMenus()
  closeFontMenus()
  headingOpen.value = false
  listOpen.value = false
  formOpen.value = false
  templateOpen.value = false
  alignOpen.value = false
  customColorOpen.value = false
  colorOpen.value = !colorOpen.value
}

function toggleHighlightMenu() {
  closeColorMenus()
  closeFontMenus()
  headingOpen.value = false
  listOpen.value = false
  formOpen.value = false
  templateOpen.value = false
  alignOpen.value = false
  highlightOpen.value = !highlightOpen.value
}

function applyCustomColor() {
  let hex = customColorHex.value.trim()
  if (!hex) return
  if (!hex.startsWith('#')) hex = `#${hex}`
  if (!/^#[0-9a-fA-F]{6}$/.test(hex) && !/^#[0-9a-fA-F]{3}$/.test(hex)) return
  applyTextColor(hex)
}
function onCustomColorNativeInput(event: Event) {
  const el = event.target as HTMLInputElement | null
  if (el?.value) customColorHex.value = el.value
}


function moreSubmenuOpen(t: ToolItem): boolean {
  if (t.kind === 'presetMenu') return presetMenuKey.value === t.key
  if (t.kind === 'color') return moreColorOpen.value
  if (t.key === 'highlight') return moreHighlightOpen.value
  if (t.kind === 'form') return moreFormOpen.value
  if (t.kind === 'template') return moreTemplateOpen.value
  if (t.kind === 'fontSize') return moreFontSizeOpen.value
  if (t.kind === 'fontFamily') return moreFontFamilyOpen.value
  if (t.kind === 'lineHeight') return moreLineHeightOpen.value
  if (t.kind === 'callout') return moreCalloutOpen.value
  if (t.kind === 'echartsGroup') return moreChartGroupKey.value === t.key
  if (t.kind === 'caseTransform') return caseMenuOpen.value
  if (t.kind === 'zoom') return zoomMenuOpen.value
  if (t.kind === 'viewExtras') return viewExtrasOpen.value
  return false
}

const MORE_HOVER_KINDS = new Set([
  'color', 'form', 'template', 'fontSize', 'fontFamily', 'lineHeight',
  'callout', 'caseTransform', 'zoom', 'viewExtras', 'echartsGroup', 'imageLayout', 'textTidy', 'presetMenu',
])

/** 「更多」里带下级的项，鼠标经过就展开，不重复点击把它关掉。 */
function hoverMoreSubmenu(t: ToolItem, event?: MouseEvent) {
  if (t.kind === 'editorBorder') {
    const anchor = event?.currentTarget as HTMLElement | undefined
    if (anchor) setFloatAnchor('editorBorder', anchor)
    openEditorBorderPanel()
    return
  }
  if (t.key !== 'highlight' && (t.kind == null || !MORE_HOVER_KINDS.has(t.kind))) return
  if (moreSubmenuOpen(t)) return
  onMoreToolClick(t)
}

/** 「边框」配置面板：鼠标移到入口上就直接展开，不必再点一下。 */
function openEditorBorderPanel() {
  if (!editorBorderOpen.value) editorBorderOpen.value = true
}

function onMoreToolClick(t: ToolItem) {
  if (t.kind === 'presetMenu') {
    textTidyOpen.value = false
    imageLayoutOpen.value = false
    presetMenuKey.value = presetMenuKey.value === t.key ? '' : t.key
    return
  }
  presetMenuKey.value = ''
  if (t.kind === 'textTidy') {
    textTidyOpen.value = !textTidyOpen.value
    return
  }
  if (t.kind === 'imageLayout') {
    imageLayoutOpen.value = !imageLayoutOpen.value
    return
  }
  if (t.kind === 'editorBorder') {
    openEditorBorderPanel()
    return
  }
  if (t.kind === 'color') {
    moreHighlightOpen.value = false
    moreFormOpen.value = false
    moreTemplateOpen.value = false
    moreFontSizeOpen.value = false
    moreFontFamilyOpen.value = false
    moreLineHeightOpen.value = false
    moreCalloutOpen.value = false
    moreColorOpen.value = !moreColorOpen.value
    customColorOpen.value = false
    return
  }
  if (t.key === 'highlight') {
    moreColorOpen.value = false
    moreFormOpen.value = false
    moreTemplateOpen.value = false
    moreFontSizeOpen.value = false
    moreFontFamilyOpen.value = false
    moreLineHeightOpen.value = false
    moreCalloutOpen.value = false
    customColorOpen.value = false
    moreHighlightOpen.value = !moreHighlightOpen.value
    return
  }
  if (t.kind === 'form') {
    moreColorOpen.value = false
    moreHighlightOpen.value = false
    moreTemplateOpen.value = false
    moreFontSizeOpen.value = false
    moreFontFamilyOpen.value = false
    moreLineHeightOpen.value = false
    customColorOpen.value = false
    moreFormOpen.value = !moreFormOpen.value
    return
  }
  if (t.kind === 'template') {
    moreColorOpen.value = false
    moreHighlightOpen.value = false
    moreFormOpen.value = false
    moreFontSizeOpen.value = false
    moreFontFamilyOpen.value = false
    moreLineHeightOpen.value = false
    customColorOpen.value = false
    moreTemplateOpen.value = !moreTemplateOpen.value
    return
  }
  if (t.kind === 'fontSize') {
    moreColorOpen.value = false
    moreHighlightOpen.value = false
    moreFormOpen.value = false
    moreTemplateOpen.value = false
    moreFontFamilyOpen.value = false
    moreLineHeightOpen.value = false
    customColorOpen.value = false
    moreFontSizeOpen.value = !moreFontSizeOpen.value
    return
  }
  if (t.kind === 'fontFamily') {
    moreColorOpen.value = false
    moreHighlightOpen.value = false
    moreFormOpen.value = false
    moreTemplateOpen.value = false
    moreFontSizeOpen.value = false
    moreLineHeightOpen.value = false
    customColorOpen.value = false
    moreFontFamilyOpen.value = !moreFontFamilyOpen.value
    return
  }
  if (t.kind === 'lineHeight') {
    moreColorOpen.value = false
    moreHighlightOpen.value = false
    moreFormOpen.value = false
    moreTemplateOpen.value = false
    moreFontSizeOpen.value = false
    moreFontFamilyOpen.value = false
    customColorOpen.value = false
    moreLineHeightOpen.value = !moreLineHeightOpen.value
    return
  }
  if (t.kind === 'emoji' || t.kind === 'specialChars' || t.kind === 'spacing' || t.kind === 'wordStats') {
    // 紧凑模式工具不在顶栏：把浮层锚到「更多」按钮，避免无 anchor 飞到视口角落
    const moreBtn =
      floatAnchors.get('more') ||
      (document.querySelector('[data-rte-anchor="more"]') as HTMLElement | null)
    const panelKey =
      t.kind === 'emoji'
        ? 'emoji'
        : t.kind === 'specialChars'
          ? 'specialChars'
          : t.kind === 'spacing'
            ? 'spacing'
            : 'wordStats'
    if (moreBtn instanceof HTMLElement) floatAnchors.set(panelKey, moreBtn)
    moreOpen.value = false
    markToolbarMenuOpening()
    nextTick(() => {
      if (panelKey === 'emoji') {
        specialCharsOpen.value = false
        emojiOpen.value = true
      } else if (panelKey === 'specialChars') {
        emojiOpen.value = false
        specialCharsOpen.value = true
      } else if (panelKey === 'spacing') spacingOpen.value = true
      else wordStatsOpen.value = true
    })
    return
  }
  if (t.kind === 'callout') {
    moreColorOpen.value = false
    moreHighlightOpen.value = false
    moreFormOpen.value = false
    moreTemplateOpen.value = false
    moreFontSizeOpen.value = false
    moreFontFamilyOpen.value = false
    moreLineHeightOpen.value = false
    customColorOpen.value = false
    moreCalloutOpen.value = !moreCalloutOpen.value
    return
  }
  if (t.kind === 'shortcuts') {
    moreOpen.value = false
    const moreBtn =
      floatAnchors.get('more') ||
      (document.querySelector('[data-rte-anchor="more"]') as HTMLElement | null)
    if (moreBtn instanceof HTMLElement) floatAnchors.set('shortcuts', moreBtn)
    markToolbarMenuOpening()
    nextTick(() => {
      shortcutsOpen.value = true
    })
    return
  }
  if (t.kind === 'columns') {
    moreOpen.value = false
    insertColumns(2)
    return
  }
  if (t.kind === 'hr' || t.kind === 'blockOps' || t.kind === 'insertDate') {
    const moreBtn =
      floatAnchors.get('more') ||
      (document.querySelector('[data-rte-anchor="more"]') as HTMLElement | null)
    const panelKey = t.kind
    if (moreBtn instanceof HTMLElement) floatAnchors.set(panelKey, moreBtn)
    moreOpen.value = false
    markToolbarMenuOpening()
    nextTick(() => {
      hrOpen.value = panelKey === 'hr'
      blockOpsOpen.value = panelKey === 'blockOps'
      insertDateOpen.value = panelKey === 'insertDate'
    })
    return
  }
  if (t.kind === 'echartsGroup') {
    // 紧凑模式（未最大化）：就地展开该一级分类的下拉（分类 → 具体图表类型），
    // 保证窄屏下也能在「更多」里找到 9 个分类的图表入口（不再只能跳「一键生成」）。
    moreChartGroupKey.value = moreChartGroupKey.value === t.key ? '' : t.key
    if (moreChartGroupKey.value) {
      moreColorOpen.value = false
      moreHighlightOpen.value = false
      moreFormOpen.value = false
      moreTemplateOpen.value = false
      moreFontSizeOpen.value = false
      moreFontFamilyOpen.value = false
      moreLineHeightOpen.value = false
      moreCalloutOpen.value = false
      customColorOpen.value = false
    }
    return
  }
  moreColorOpen.value = false
  moreHighlightOpen.value = false
  moreFormOpen.value = false
  moreTemplateOpen.value = false
  moreFontSizeOpen.value = false
  moreFontFamilyOpen.value = false
  moreLineHeightOpen.value = false
  moreCalloutOpen.value = false
  customColorOpen.value = false
    if (t.kind === 'caseTransform') {
    caseMenuOpen.value = !caseMenuOpen.value
    return
  }
  if (t.kind === 'zoom') {
    zoomMenuOpen.value = !zoomMenuOpen.value
    return
  }
  if (t.kind === 'viewExtras') {
    viewExtrasOpen.value = !viewExtrasOpen.value
    return
  }
  if (t.kind === 'paraStyle') {
    paraStyleOpen.value = !paraStyleOpen.value
    listStyleOpen.value = false
    return
  }
  if (t.kind === 'listStyle') {
    listStyleOpen.value = !listStyleOpen.value
    paraStyleOpen.value = false
    return
  }
moreOpen.value = false
  t.run?.()
}

/**
 * 紧凑态（未最大化）主栏的高频键。
 *
 * 口径（P0-5）：紧凑主栏不再单独维护一份扁平顺序表，而是从方案 A 的分组定义派生
 * （见 utils/rteToolbarGroups.ts 的 COMPACT_PRIMARY_KEYS_BY_GROUP）：
 * - 组内相对顺序 = 该组 TOOLBAR_GROUPS.keys 的顺序（与最大化工具栏一致）；
 * - 组间顺序 = 用户可拖拽的分组顺序（拖完紧凑主栏自动同步）；
 * - 图表 9 个一级分类不进主栏，统一收在「更多」里，窄屏也能找到入口。
 */
const PRIMARY_KEYS = COMPACT_PRIMARY_KEY_SET

/**
 * 窄屏（≤900px）时工具栏自动切紧凑态：
 * 最大化工具栏 11 个分组在窄视口会横向撑破视口（整页出现横向滚动条），
 * 窄屏改用飞书式主栏 +「更多」，其余工具收进「更多」下拉。
 * 阈值与 CSS 断点见 utils/rteNarrowLayout.ts。
 */
const narrowViewport = ref(false)
let narrowMediaQuery: MediaQueryList | null = null
function onNarrowMediaChange(event: MediaQueryListEvent) {
  narrowViewport.value = event.matches
}

/**
 * 工具栏样式：tg = Telegram 式紧凑图标条，ribbon = 完整功能区。
 * 持久化在 localStorage，供用户自己选择（工具栏右侧可一键切换）。
 */
const TOOLBAR_STYLE_KEY = 'rte.toolbar.style'
/** 默认保持既有功能区工具栏；用户主动切到 Telegram 风格后写入 localStorage。 */
const tgStyle = ref(false)
try {
  const saved = localStorage.getItem(TOOLBAR_STYLE_KEY)
  if (saved === 'ribbon' || saved === 'tg') tgStyle.value = saved === 'tg'
} catch {
  /* 读不到偏好就用默认的 Telegram 风格 */
}
function setToolbarStyle(style: 'tg' | 'ribbon') {
  tgStyle.value = style === 'tg'
  try {
    localStorage.setItem(TOOLBAR_STYLE_KEY, style)
  } catch {
    /* 偏好写不进去也不影响使用 */
  }
}
function toggleTgStyle() {
  setToolbarStyle(tgStyle.value ? 'ribbon' : 'tg')
}

/**
 * 实际生效的工具栏形态：窄屏一律紧凑（compact），其余跟随 expanded。
 * Telegram 风格只改「呈现」（图标化 + 分组分隔线），不改变功能区 / 紧凑主栏的布局：
 * 最大化时仍是 Ribbon 功能区菜单，只是按钮换成 Telegram 式纯图标。
 */
const effectiveExpanded = computed(
  () => resolveToolbarLayout(props.expanded, narrowViewport.value) === 'expanded',
)

/** 最大化时工具栏默认展开。收起后只留第一行，再次进入最大化会重新展开。 */
const toolbarRowsOpen = ref(effectiveExpanded.value)
watch(effectiveExpanded, (open) => {
  if (open) toolbarRowsOpen.value = true
})
function toggleToolbarRows() {
  toolbarRowsOpen.value = !toolbarRowsOpen.value
}

type ToolItem = {
  disabled?: () => boolean
  key: string
  label: string
  /** 悬停完整说明；缺省用 label */
  title?: string
  icon: string
  iconComp?: Component
  kind?: 'heading' | 'list' | 'more' | 'btn' | 'color' | 'highlight' | 'align' | 'fontSize' | 'fontFamily' | 'lineHeight' | 'import' | 'export' | 'table' | 'attach' | 'form' | 'template' | 'code' | 'divider' | 'emoji' | 'specialChars' | 'columns' | 'spacing' | 'wordStats' | 'callout' | 'shortcuts' | 'hr' | 'blockOps' | 'insertDate' | 'pasteFormat' | 'caseTransform' | 'zoom' | 'viewExtras' | 'paraStyle' | 'listStyle' | 'linkButton' | 'echarts' | 'echartsGroup' | 'imageLayout' | 'textTidy' | 'presetMenu' | 'paperGroup' | 'editorBorder'
  currentPreset?: () => string
  presetOptions?: { id: string; label: string }[]
  applyPreset?: (id: string) => void
  active?: () => boolean
  run?: () => void
}

function toolIcon(key: string): Component | undefined {
  return toolbarIconMap[key]
}

const allTools = computed((): ToolItem[] => {
  void editor.value?.state // reactive tick
  const ic = (key: string) => toolIcon(key)
  /**
   * 最大化工具栏分组（企业级，方案 A）：
   * 编辑 | 字体与颜色 | 段落与列表 | 插入 | 图表 | 表格 | 块与结构 | 注释与引用 | 审阅 | 视图 | 文件与导出
   * （分组定义见 utils/rteToolbarGroups.ts 的 TOOLBAR_GROUPS）
   * 目录已按产品要求移除，勿恢复。分组靠发丝竖线；换行靠 flex-wrap。
   */
  return [
    // —— 编辑 ——
    {
      key: 'undo',
      label: '撤销',
      title: editor.value?.can().undo() ? '撤销 (Ctrl/⌘+Z)' : '没有可撤销的操作',
      icon: '↶',
      iconComp: ic('undo'),
      run: undo,
      disabled: () => !(editor.value?.can().undo() ?? false),
    },
    {
      key: 'redo',
      label: '重做',
      title: editor.value?.can().redo() ? '重做 (Ctrl/⌘+Shift+Z)' : '没有可重做的操作',
      icon: '↷',
      iconComp: ic('redo'),
      run: redo,
      disabled: () => !(editor.value?.can().redo() ?? false),
    },
    {
      key: 'clear',
      label: '清除格式',
      title: '清除选中文字的加粗、颜色等格式',
      icon: '⌫',
      iconComp: ic('clear'),
      run: clearFormat,
    },
    {
      key: 'find',
      label: '查找',
      title: findDialogOpen.value ? '查找与替换已打开 (Ctrl/⌘+F)' : '查找与替换 (Ctrl/⌘+F)',
      icon: '🔍',
      iconComp: ic('find'),
      active: () => findDialogOpen.value,
      run: openFindDialog,
    },
    {
      key: 'formatPainter',
      label: formatPainter.value?.sticky ? '连刷' : formatPainter.value ? '刷中' : '格式刷',
      title: formatPainter.value?.sticky
        ? '格式刷连续使用中，按 Esc 退出'
        : formatPainter.value
          ? '格式刷已启用，按 Esc 退出'
          : '格式刷（单击一次，双击连续，Esc 退出）',
      icon: '🖌',
      iconComp: ic('formatPainter'),
      active: () => formatPainterArmed.value,
      run: toggleFormatPainter,
    },
    {
      key: 'pastePlain',
      label: '纯文本',
      title: pastePlainTextMode.value ? '纯文本粘贴已开启，再点一次恢复' : '粘贴为纯文本，再点一次关闭',
      icon: 'TXT',
      iconComp: ic('pastePlain'),
      active: () => pastePlainTextMode.value,
      run: togglePastePlain,
    },
    { key: 'div-ops', label: '', icon: '', kind: 'divider' },
    // —— 字体与颜色 / 段落与列表 ——
    { key: 'heading', label: '段落', title: '段落样式：正文、标题或引用', icon: 'H▾', iconComp: ic('heading'), kind: 'heading', active: () => isActive('heading') || isActive('blockquote') },
    {
      key: 'bold',
      label: '加粗',
      title: '加粗 (Ctrl/⌘+B)',
      icon: 'B',
      iconComp: ic('bold'),
      active: () => isActive('bold'),
      run: toggleBold,
    },
    {
      key: 'italic',
      label: '斜体',
      title: '斜体 (Ctrl/⌘+I)',
      icon: 'I',
      iconComp: ic('italic'),
      active: () => isActive('italic'),
      run: toggleItalic,
    },
    {
      key: 'underline',
      label: '下划线',
      title: '下划线 (Ctrl/⌘+U)',
      icon: 'U',
      iconComp: ic('underline'),
      active: () => isActive('underline'),
      run: toggleUnderline,
    },
    {
      key: 'strike',
      label: '删除线',
      title: '删除线 (Ctrl/⌘+Shift+X)',
      icon: 'S̶',
      iconComp: ic('strike'),
      active: () => isActive('strike'),
      run: toggleStrike,
    },
    {
      key: 'subscript',
      label: '下标',
      title: '下标 (Ctrl/⌘+,)',
      icon: 'x₂',
      iconComp: ic('subscript'),
      active: () => isActive('subscript'),
      run: toggleSubscript,
    },
    {
      key: 'superscript',
      label: '上标',
      title: '上标 (Ctrl/⌘+.)',
      icon: 'x²',
      iconComp: ic('superscript'),
      active: () => isActive('superscript'),
      run: toggleSuperscript,
    },
    {
      key: 'codeInline',
      label: '行内代码',
      title: '行内代码 (Ctrl/⌘+E)',
      icon: '`',
      iconComp: ic('codeInline'),
      active: () => isActive('code'),
      run: toggleCode,
    },
    {
      key: 'highlight',
      label: '高亮',
      title: '高亮颜色，再点一次可取消',
      icon: '🖍',
      iconComp: ic('highlight'),
      kind: 'highlight',
      active: () => isActive('highlight'),
    },
    { key: 'color', label: '颜色', title: '设置文字颜色', icon: 'A', iconComp: ic('color'), kind: 'color' },
    { key: 'fontSize', label: '字号', title: '设置字号，如小四、12 磅', icon: 'Aa', iconComp: ic('fontSize'), kind: 'fontSize', active: () => !!currentFontSize() },
    { key: 'fontFamily', label: '字体', title: '设置字体，如宋体、黑体', icon: 'F', iconComp: ic('fontFamily'), kind: 'fontFamily', active: () => !!currentFontFamily() },
    { key: 'lineHeight', label: '行距', title: '设置行距，如 1.5 倍', icon: '↕', iconComp: ic('lineHeight'), kind: 'lineHeight', active: () => !!currentLineHeight() },
    { key: 'align', label: '对齐', title: '左对齐、居中、右对齐或两端对齐', icon: '≡', iconComp: ic('align'), kind: 'align' },
    { key: 'list', label: '列表', title: '无序、有序或任务列表', icon: '☰▾', iconComp: ic('list'), kind: 'list' },
    {
      key: 'indent',
      label: '缩进',
      title: '把整段向右缩进',
      icon: '→',
      iconComp: ic('indent'),
      run: indentBlock,
    },
    {
      key: 'outdent',
      label: '减缩进',
      title: '把整段向左退回',
      icon: '←',
      iconComp: ic('outdent'),
      run: outdentBlock,
    },
    {
      key: 'firstIndent',
      label: '首行',
      title: currentTextIndent() ? '首行缩进已开启，再点一次取消' : '首行缩进 2 字',
      icon: '⇨',
      iconComp: ic('firstIndent'),
      active: () => !!currentTextIndent(),
      run: toggleFirstLineIndent,
    },
    { key: 'spacing', label: '段距', title: (currentLetterSpacing() || currentMarginTop() || currentMarginBottom()) ? '已设置段距或字间距' : '段前、段后和字间距', icon: '↕', iconComp: ic('spacing'), kind: 'spacing', active: () => !!(currentLetterSpacing() || currentMarginTop() || currentMarginBottom()) },
    { key: 'div-text', label: '', icon: '', kind: 'divider' },
    // —— 高级（段落）——
    {
      key: 'textDir',
      label: '方向',
      title: '段落从左到右或从右到左',
      icon: '向',
      iconComp: ic('align'),
      kind: 'presetMenu',
      presetOptions: [
        { id: 'ltr', label: '从左到右' },
        { id: 'rtl', label: '从右到左' },
        { id: '', label: '自动' },
      ],
      applyPreset: (id: string) => applyTextDir(id === 'rtl' ? 'rtl' : id === 'ltr' ? 'ltr' : ''),
      currentPreset: () => currentTextDir(),
    },
    {
      key: 'quoteStyle',
      label: '引用样式',
      title: '标准、强调或诗文引用',
      icon: '引',
      iconComp: ic('quote'),
      kind: 'presetMenu',
      presetOptions: QUOTE_STYLE_OPTIONS.map((opt) => ({ id: opt.value, label: opt.label })),
      applyPreset: (id: string) => applyQuoteStyle(id === 'emphasis' || id === 'verse' ? id : 'default'),
      currentPreset: () => (isActive('blockquote') ? currentQuoteStyle() : ''),
    },
    {
      key: 'writingPaper',
      label: '纸样',
      title: '小红书、公众号、信纸、稿纸、田字格',
      icon: '纸', iconComp: ic('paperSample'),
      kind: 'paperGroup',
      currentPreset: () => writingPaper.value,
      presetOptions: WRITING_PAPERS.map((item) => ({ id: item.id, label: item.label })),
      applyPreset: (id: string) => setWritingPaper(id),
    },
    {
      key: 'quote',
      label: '引用',
      title: isActive('blockquote') ? '已在引用中，再点一次取消 (Ctrl/⌘+Shift+9)' : '引用 (Ctrl/⌘+Shift+9)',
      icon: '❝',
      iconComp: ic('quote'),
      active: () => isActive('blockquote'),
      run: toggleBlockquote,
    },
    {
      key: 'callout',
      label: '告示',
      title: '插入提示、警告、成功或错误告示',
      icon: '!',
      iconComp: ic('callout'),
      kind: 'callout',
      active: () => isActive('callout'),
    },
    { key: 'hr', label: '分割线', title: '插入分割线，并可选择样式。也可输入 ---', icon: '┄', iconComp: ic('hr'), kind: 'hr' },
    {
      key: 'blockOps',
      label: '块操作',
      title: '全选、复制、上移或下移当前块',
      icon: '▣',
      iconComp: ic('more'),
      kind: 'blockOps',
    },
    {
      key: 'insertDate',
      label: '日期',
      title: '插入今天日期',
      icon: '📅',
      iconComp: ic('note'),
      kind: 'insertDate',
    },
    {
      key: 'code',
      label: '代码块',
      title: isActive('codeBlock') ? '光标在代码块里，再点一次取消' : '代码块 (Ctrl/⌘+Shift+E)',
      icon: '</>',
      iconComp: ic('code'),
      kind: 'code',
      active: () => isActive('codeBlock'),
      run: toggleCodeBlock,
    },
    { key: 'pageSetup', label: '页面', title: '纸张、页边距、页眉页脚', icon: '纸', iconComp: ic('pageBreak'), run: openPageSetup },
    { key: 'printPreview', label: '打印预览', title: '按当前纸张看打印效果', icon: '看', iconComp: ic('print'), run: () => void openPrintPreview() },
    { key: 'paperGuide', label: '参考线', title: paperGuide.value ? '纸张参考线已显示，再点一次关闭' : '在编辑区显示纸张边界', icon: '框', iconComp: ic('guide'), run: togglePaperGuide, active: () => paperGuide.value },
    {
      key: 'editorBorder',
      label: '边框',
      title: '设置纸张正文虚线框：线型、粗细和颜色。记在本机，所有编辑器共用',
      icon: '框',
      iconComp: ic('guide'),
      kind: 'editorBorder',
      active: () => editorBorderOpen.value,
    },
    { key: 'printUrls', label: '印出链接', title: printLinkUrls.value ? '打印时会印出网址，再点一次关闭' : '打印时在链接后面印出网址', icon: '链', iconComp: ic('printLink'), run: togglePrintLinkUrls, active: () => printLinkUrls.value },
    {
      key: 'pageBreak',
      label: '分页符',
      title: '插入分页符，打印和导出 PDF 时从这里换页',
      icon: '=======',
      iconComp: ic('pageBreak'),
      run: insertPageBreak,
    },
    { key: 'columns', label: '分栏', title: '把内容分成 2 到 6 栏', icon: '▥', iconComp: ic('columns'), kind: 'columns' },
    { key: 'div-block', label: '', icon: '', kind: 'divider' },
    // —— 插入 ——
    { key: 'image', label: '图片', title: '插入图片，也可直接粘贴', icon: '🖼', iconComp: ic('image'), run: insertImage },
    { key: 'imageLayout', label: '排法', title: '图片居中、居左、居右或环绕', icon: '▢', iconComp: ic('image'), kind: 'imageLayout', active: () => isImageNodeSelected() },
    { key: 'imageReplace', label: '换图', title: '替换选中图片，保留题注和裁剪', icon: '↻', iconComp: ic('image'), run: () => void replaceImageByUrl(), disabled: () => !isImageNodeSelected() },
    { key: 'imageAlt', label: '替代文本', title: '给选中图片写替代文本', icon: 'Alt', iconComp: ic('image'), run: () => void promptImageAlt(), disabled: () => !isImageNodeSelected() },
    { key: 'spoiler', label: '揭晓', title: '把选中文字收成揭晓文字', icon: '眼', iconComp: ic('eye'), run: toggleSpoiler },
    { key: 'dropCap', label: '首字', title: '把段落第一个字放大下沉', icon: 'A', iconComp: ic('dropCap'), run: toggleDropCap },
    {
      key: 'imageRadius',
      label: '圆角',
      title: '给选中图片加圆角',
      icon: '圆',
      iconComp: ic('image'),
      kind: 'presetMenu',
      presetOptions: IMAGE_RADIUS_PRESETS.map((opt) => ({ id: opt.value, label: opt.label })),
      applyPreset: (id: string) => setImageBorderRadius(id),
      currentPreset: () => currentImageAttr('borderRadius'),
      disabled: () => !isImageNodeSelected(),
    },
    {
      key: 'imageShadow',
      label: '阴影',
      title: '给选中图片加阴影',
      icon: '影',
      iconComp: ic('image'),
      kind: 'presetMenu',
      presetOptions: IMAGE_SHADOW_PRESETS.map((opt) => ({ id: opt.value, label: opt.label })),
      applyPreset: (id: string) => setImageBoxShadow(id),
      currentPreset: () => currentImageAttr('boxShadow'),
      disabled: () => !isImageNodeSelected(),
    },
    {
      key: 'imageBorder',
      label: '边框',
      title: '给选中图片加边框',
      icon: '框',
      iconComp: ic('image'),
      kind: 'presetMenu',
      presetOptions: IMAGE_BORDER_PRESETS.map((opt) => ({ id: opt.value, label: opt.label })),
      applyPreset: (id: string) => setImageBorderStyle(id),
      currentPreset: () => currentImageAttr('borderStyle'),
      disabled: () => !isImageNodeSelected(),
    },
    { key: 'video', label: '视频', title: '插入本地或网络视频', icon: '▶', iconComp: ic('video'), run: insertVideo },
    {
      key: 'link',
      label: '链接',
      title: '插入或编辑链接 (Ctrl/⌘+K)',
      icon: '🔗',
      iconComp: ic('link'),
      active: () => isActive('link'),
      run: insertLink,
    },
    {
      key: 'linkButton',
      label: '按钮',
      title: '插入打开链接的按钮',
      icon: '钮',
      iconComp: ic('linkButton'),
      kind: 'linkButton',
      active: () => linkButtonOpen.value || isActive('linkButton'),
      run: () => { void insertLinkButton('blue') },
    },
    { key: 'formula', label: '公式', title: '插入数学公式', icon: 'Σ', iconComp: ic('formula'), run: insertFormula },
    // —— 图表：一级分类各一个下拉（基础 / 统计 / 关系 / 层级 / 地理 / 金融 / 坐标系 / 组件 / 3D·GL）——
    ...CHART_GROUPS.map((group) => ({
      key: `chart:${group.id}`,
      label: group.label,
      title: `插入${group.label}图表：${group.hint}`,
      icon: group.icon,
      // Telegram 风格：图表一级分类用线稿 SVG，替代原先的彩色 Emoji
      iconComp: chartGroupIcon(group.id),
      kind: 'echartsGroup' as const,
    })),
    {
      key: 'form',
      label: '表单',
      title: '插入单选、多选、文本、日期等控件',
      icon: '☑▾',
      iconComp: ic('form'),
      kind: 'form',
      active: () =>
        isActive('formTextInput') ||
        isActive('formRadioGroup') ||
        isActive('formCheckboxGroup') ||
        isActive('formSelect') ||
        isActive('formTextarea') ||
        isActive('formNumberInput') ||
        isActive('formDateInput') ||
        isActive('formSwitch'),
    },
    {
      key: 'template',
      label: '模板',
      title: '插入会议纪要、周报等模板',
      icon: '📄▾',
      iconComp: ic('template'),
      kind: 'template',
    },
    { key: 'table', label: '表格', title: '插入表格，或在表内做行列操作', icon: '▦', iconComp: ic('table'), kind: 'table', active: () => isInTable(), run: onTableToolClick },
    { key: 'attach', label: '附件', title: '插入或选择附件', icon: '☁▾', iconComp: ic('attach'), kind: 'attach', run: onAttachment },
    { key: 'note', label: '注释', title: '在光标处插入文内注释', icon: '[1]', iconComp: ic('note'), run: insertNote },
    {
      key: 'comment',
      label: '评论',
      title: commentsOpen.value ? '评论已打开，再点一次收起' : '对选区添加评论',
      icon: '💬',
      iconComp: ic('note'),
      active: () => commentsOpen.value,
      run: beginComment,
    },
    { key: 'emoji', label: '表情', title: '插入表情符号', icon: '☺', iconComp: ic('emoji'), kind: 'emoji' },
    { key: 'specialChars', label: '符号', title: '插入特殊符号，如箭头、希腊字母', icon: 'Ω', iconComp: ic('specialChars'), kind: 'specialChars' },
    { key: 'div-insert', label: '', icon: '', kind: 'divider' },
    // —— 其他 ——
    {
      key: 'print',
      label: '打印',
      title: '打开打印预览',
      icon: '🖨',
      iconComp: ic('print'),
      run: openPrintPreview,
    },
    {
      key: 'bookmark',
      label: '书签',
      title: '打开书签列表，也可新建书签',
      icon: '⚓',
      iconComp: ic('link'),
      active: () => isActive('bookmark') || bookmarkPanelOpen.value,
      run: toggleBookmarkPanel,
    },
    {
      key: 'spellcheck',
      label: '拼写',
      title: spellcheckEnabled.value ? '拼写检查已开启，再点一次关闭' : '拼写检查（用浏览器词典）',
      icon: 'Abc',
      iconComp: ic('note'),
      active: () => spellcheckEnabled.value,
      run: toggleSpellcheck,
    },
    {
      key: 'pasteFormat',
      label: pasteFormatMode.value === 'plain' ? '粘贴·纯文本' : pasteFormatMode.value === 'markdown' ? '粘贴·MD' : '粘贴·保留',
      title: '再点一次，在保留格式、纯文本和 Markdown 之间切换；选「粘贴·MD」后，之后每次粘贴都会按 Markdown 解析',
      icon: '📋',
      iconComp: ic('import'),
      active: () => pasteFormatMode.value !== 'keep',
      run: cyclePasteFormatMode,
    },
    {
      key: 'pasteMarkdown',
      label: '粘贴·MD源',
      title: '读取剪贴板文本，按 Markdown 解析后插入光标处（快捷键 ⌘/Ctrl + ⇧ + M）',
      icon: 'Md',
      iconComp: ic('markdown'),
      run: pasteAsMarkdownNow,
    },
    {
      key: 'markdownInline',
      label: markdownInlineEnabled.value ? 'MD语法·开' : 'MD语法·关',
      title: '输入 **粗体**、*斜体*、[文字](地址)、==高亮== 时直接转成富文本；再点一次关闭',
      icon: 'Md', iconComp: ic('markdown'),
      active: () => markdownInlineEnabled.value,
      run: toggleMarkdownInline,
    },
    { key: 'div-wave20a', label: '', icon: '', kind: 'divider' },
    // —— 书写 / 结构 / 审阅 / 视图（Wave20）——
    {
      key: 'caseTransform',
      label: '大小写',
      title: '大小写、整理、揭晓、首字下沉',
      icon: 'Aa',
      iconComp: ic('fontSize'),
      kind: 'caseTransform',
    },
    {
      key: 'emphasisDot',
      label: '着重号',
      title: '给选中的汉字加着重号',
      icon: '••',
      iconComp: ic('highlight'),
      active: () => isActive('emphasisDot'),
      run: toggleEmphasisDot,
    },
    {
      key: 'copyMd',
      label: 'Markdown',
      title: '把正文复制成 Markdown',
      icon: 'MD',
      iconComp: ic('exportText'),
      run: copyAsMarkdown,
    },
    {
      key: 'cjkTip',
      label: '禁则',
      title: '中文标点不要出现在行首或行尾',
      icon: '禁',
      iconComp: ic('note'),
      run: showCjkTypographyTip,
    },
    {
      key: 'toggleBlock',
      label: '折叠',
      title: '插入折叠块',
      icon: '▸',
      iconComp: ic('outline'),
      run: insertToggleBlock,
    },
    {
      key: 'audio',
      label: '音频',
      title: '插入可播放的音频',
      icon: '♪',
      iconComp: ic('audio'),
      run: insertAudio,
    },
    {
      key: 'linkCard',
      label: '网页卡',
      title: '把链接做成一张卡片',
      icon: '⧉',
      iconComp: ic('link'),
      run: insertLinkCardBlock,
    },
    {
      key: 'footnote',
      label: '脚注',
      title: '插入脚注，或打开脚注列表',
      icon: '[n]',
      iconComp: ic('note'),
      active: () => footnotePanelOpen.value,
      run: insertFootnoteAtCursor,
    },
    {
      key: 'footnoteList',
      label: '脚注区',
      title: '在文末列出全部脚注',
      icon: '脚',
      iconComp: ic('outline'),
      run: openFootnotePanel,
    },
    {
      key: 'captionNum',
      label: '题注号',
      title: '给图和表的题注重新编号',
      icon: '№',
      iconComp: ic('note'),
      run: doRenumberCaptions,
    },
    {
      key: 'qrcode',
      label: '二维码',
      title: '插入二维码，可改内容和样式',
      icon: '▦',
      iconComp: ic('qrcode'),
      run: insertQrCode,
    },
    {
      key: 'speak',
      label: '朗读',
      title: '朗读选区（无选区则读全文开头）',
      icon: '🔊',
      iconComp: ic('note'),
      run: speakSelection,
    },
    {
      key: 'speakStop',
      label: '停止',
      title: '停止朗读',
      icon: '⏹',
      iconComp: ic('clear'),
      run: stopSpeaking,
    },
    {
      key: 'sensitive',
      label: '敏感词',
      title: sensitiveOn.value ? '敏感词检查已开启，再点一次关闭' : '检查敏感词和错别字',
      icon: '⚠',
      iconComp: ic('highlight'),
      active: () => sensitiveOn.value,
      run: toggleSensitiveCheck,
    },
    {
      key: 'revision',
      label: '修订',
      title: revisionOn.value ? '修订标记已开启，再点一次关闭' : '标出相对基线的改动',
      icon: '✎+',
      iconComp: ic('highlight'),
      active: () => revisionOn.value,
      run: toggleRevisionHighlight,
    },
    {
      key: 'revisionBase',
      label: '基线',
      title: '把当前内容记为修订起点',
      icon: '⚓',
      iconComp: ic('note'),
      run: resetRevisionBaseline,
    },
    {
      key: 'suggest',
      label: '建议',
      title: suggesting.value ? '建议模式已开启，再点一次关闭' : '把插入和删除记成修订',
      icon: '改',
      iconComp: ic('highlight'),
      active: () => suggesting.value,
      run: toggleSuggesting,
    },
    {
      key: 'suggestAccept',
      label: '接受',
      title: '接受全部修订',
      icon: '✓',
      iconComp: ic('note'),
      disabled: () => suggestionRanges.value.length === 0,
      run: acceptAllSuggestions,
    },
    {
      key: 'suggestReject',
      label: '拒绝',
      title: '拒绝全部修订',
      icon: '✕',
      iconComp: ic('clear'),
      disabled: () => suggestionRanges.value.length === 0,
      run: rejectAllSuggestions,
    },
    {
      key: 'zoom',
      label: '缩放',
      title: zoomToolTitle(editorZoom.value),
      icon: '🔍',
      iconComp: ic('wordStats'),
      kind: 'zoom',
      active: () => editorZoom.value !== 1,
    },
    {
      key: 'viewExtras',
      label: '视图',
      title: '专注、暗色和纸张参考线',
      icon: '👁',
      iconComp: ic('outline'),
      kind: 'viewExtras',
      active: () => focusMode.value || darkEditor.value || paperGuide.value,
    },
    { key: 'div-wave21', label: '', icon: '', kind: 'divider' },
    {
      key: 'headingAutoNum',
      label: '标题号',
      title: headingAutoNumber.value ? '标题编号已开启，再点一次关闭' : '标题自动编号 1 / 1.1 / 1.1.1',
      icon: '1.',
      iconComp: ic('list'),
      active: () => headingAutoNumber.value,
      run: toggleHeadingAutoNumber,
    },
    {
      key: 'paraStyle',
      label: '段样式',
      title: '套用导语、摘要等段落样式',
      icon: '¶',
      iconComp: ic('fontSize'),
      kind: 'paraStyle',
      active: () => paraStyleOpen.value,
    },
    {
      key: 'listStyle',
      label: '编号样式',
      title: '选择数字、字母或罗马数字，并可设置起始号',
      icon: 'a.',
      iconComp: ic('list'),
      kind: 'listStyle',
      active: () => listStyleOpen.value,
    },
    {
      key: 'ruby',
      label: '注音',
      title: '手动填写注音，或按选中汉字自动加拼音',
      icon: 'あ',
      iconComp: ic('fontSize'),
      kind: 'presetMenu',
      active: () => isActive('ruby'),
      presetOptions: [
        { id: 'manual', label: '手动填写' },
        { id: 'auto', label: '自动注音' },
      ],
      applyPreset: (id: string) => {
        if (id === 'auto') insertAutoRuby()
        else void insertRubyAnnotation()
      },
    },
    {
      key: 'timeline',
      label: '时间线',
      title: '按时间顺序插入一条时间线',
      icon: '⏱',
      iconComp: ic('note'),
      run: insertTimelineBlock,
    },
    {
      key: 'timelineAdd',
      label: '加节点',
      title: '在光标所在节点下方添加一个节点',
      icon: '＋',
      iconComp: ic('list'),
      run: addTimelineNode,
    },
    {
      key: 'timelineDelete',
      label: '删节点',
      title: '删除当前时间线里光标所在的节点',
      icon: '✕',
      iconComp: ic('clear'),
      run: deleteTimelineNode,
    },
    {
      key: 'statusChip',
      label: '徽章',
      title: '插入状态徽章',
      icon: '●',
      iconComp: ic('highlight'),
      run: () => { void insertStatusChipBlock() },
    },
    {
      key: 'progressBar',
      label: '进度条',
      title: '插入一条进度条',
      icon: '▮',
      iconComp: ic('wordStats'),
      run: () => { void insertProgressBarBlock() },
    },
    {
      key: 'tabsBlock',
      label: '标签页',
      title: '插入多页标签，每页一段内容',
      icon: '⧉',
      iconComp: ic('columns'),
      run: () => { void insertTabsBlockAtCursor() },
    },
    {
      key: 'mermaid',
      label: '流程图',
      title: '插入横向、纵向或判断流程图',
      icon: '⌥',
      iconComp: ic('code'),
      kind: 'presetMenu',
      presetOptions: MERMAID_TEMPLATES.map((item) => ({ id: item.id, label: item.label })),
      applyPreset: (id: string) => insertMermaidAtCursor(id),
    },
    {
      key: 'diagramBlock',
      label: '图',
      title: '嵌入 draw.io，或放一组可定位的图形',
      icon: '◻',
      iconComp: ic('code'),
      run: () => { void insertDiagramAtCursor() },
    },
    {
      key: 'queryBlock',
      label: '查询',
      title: '按标题列出知识库页面',
      icon: '⌕',
      iconComp: ic('find'),
      run: () => { void insertQueryAtCursor() },
    },
    {
      key: 'xref',
      label: '交叉引用',
      title: '引用文中的标题、图或表',
      icon: '※',
      iconComp: ic('link'),
      run: openXrefDialog,
    },
    {
      key: 'mentionBtn',
      label: '@提及',
      title: '在正文里 @ 一个人',
      icon: '@',
      iconComp: ic('note'),
      run: insertMentionFromToolbar,
    },
    {
      key: 'crossDoc',
      label: '跨文档',
      title: '从其它文档插入一块同步内容',
      icon: '⇄',
      iconComp: ic('link'),
      run: openCrossDoc,
    },
    {
      key: 'mentionPerm',
      label: '@权限',
      title: '设置本文可以 @ 哪些人',
      icon: '@',
      iconComp: ic('note'),
      run: openMentionPermission,
    },
    {
      key: 'tableCsv',
      label: '导出表',
      title: '把当前表格复制成 CSV',
      icon: 'CSV',
      iconComp: ic('table'),
      run: () => { void copyCurrentTable('csv') },
    },
    { key: 'textTidy', label: '整理', title: '半角、全角、空格和按行整理', icon: '理', iconComp: ic('tidy'), kind: 'textTidy' },
    { key: 'tidyHalf', label: '半角', title: '把全角字母数字转成半角', icon: '半', iconComp: ic('halfWidth'), run: () => runTextMenu('half') },
    { key: 'tidyFull', label: '全角', title: '把半角字母数字转成全角', icon: '全', iconComp: ic('fullWidth'), run: () => runTextMenu('full') },
    { key: 'tidyPangu', label: '中英空格', title: '汉字和英文数字之间补空格', icon: '空', iconComp: ic('cjkSpace'), run: () => runTextMenu('pangu') },
    { key: 'tidySqueeze', label: '收空格', title: '连续空格收成一个', icon: '挤', iconComp: ic('squeezeSpace'), run: () => runTextMenu('squeeze') },
    { key: 'tableZebra', label: '斑马纹', title: editor.value?.getAttributes('table')?.zebra === true ? '斑马纹已开启，再点一次关闭' : '隔行底色只用于显示', icon: '斑马', iconComp: ic('zebra'), run: toggleTableZebra, active: () => editor.value?.getAttributes('table')?.zebra === true, disabled: () => !isInTable() },
    { key: 'tableEqual', label: '均分列', title: '把当前表格的列宽均分，一步撤销', icon: '均', iconComp: ic('equalColumns'), run: () => runTableOpFromToolbar('equal-cols'), disabled: () => !isInTable() },
    { key: 'tableFormula', label: '求和', title: '在当前格对上方的数字求和', icon: 'Σ', iconComp: ic('sigma'), run: () => runTableOpFromToolbar('cell-formula'), disabled: () => !isInTable() },
    { key: 'tableSort', label: '升序', title: '按当前列从小到大排序', icon: '序', iconComp: ic('sortAsc'), run: () => runTableOpFromToolbar('sort-asc'), disabled: () => !isInTable() },
    {
      key: 'tableStruct',
      label: '行列',
      title: '插入行、删除行、合并、拆分、表头和降序',
      icon: '表',
      iconComp: ic('table'),
      kind: 'presetMenu',
      presetOptions: [
        { id: 'row-after', label: '向下插入行' },
        { id: 'del-row', label: '删除行' },
        { id: 'merge', label: '合并单元格' },
        { id: 'split', label: '拆分单元格' },
        { id: 'header', label: '切换表头行' },
        { id: 'sort-desc', label: '按列降序' },
      ],
      applyPreset: (id: string) => runTableOpFromToolbar(id),
      disabled: () => !isInTable(),
    },
    { key: 'tableSticky', label: '冻结表头', title: tableHeaderSticky.value ? '表头冻结已开启，再点一次关闭' : '滚动时表头保持可见', icon: '表头', iconComp: ic('freezeHeader'), run: toggleTableHeaderStickyBar, active: () => tableHeaderSticky.value },
    { key: 'tableColSticky', label: '冻结首列', title: tableColSticky.value ? '首列冻结已开启，再点一次关闭' : '横向滚动时首列保持可见', icon: '首列', iconComp: ic('freezeColumn'), run: toggleTableColStickyBar, active: () => tableColSticky.value },
    {
      key: 'tableFilter',
      label: '筛选',
      title: '按文字隐藏不匹配的表格行',
      icon: '▽',
      iconComp: ic('table'),
      run: () => { void promptTableRowFilter() },
    },
    {
      key: 'deepOptimize',
      label: '一键整理',
      title: '一键整理标题、空段、空格、标点、间距和题注，并列出仍要处理的项',
      icon: '✦',
      iconComp: ic('deepOptimize'),
      run: runDeepOptimize,
    },
    {
      key: 'glossaryLink',
      label: '术语链接',
      title: '把定义列表里的术语，在后文第一次出现时加上链接',
      icon: '术',
      iconComp: ic('link'),
      run: applyGlossaryLinks,
    },
    {
      key: 'headingCheck',
      label: '标题检查',
      title: '检查标题是否跳级或为空',
      icon: 'H✓',
      iconComp: ic('outline'),
      run: runHeadingHierarchyCheck,
    },
    {
      key: 'linkCheck',
      label: '链接检查',
      title: '检查打不开或空着的链接',
      icon: '🔗✓',
      iconComp: ic('link'),
      run: runDeadLinkCheck,
    },
    {
      key: 'watermark',
      label: '水印',
      title: watermark.value.enabled ? '水印已开启，点此修改' : '给文档加水印',
      icon: '印',
      iconComp: ic('note'),
      active: () => watermark.value.enabled,
      run: () => openGovern('watermark'),
    },
    {
      key: 'outbound',
      label: '外链',
      title: '设置打开外链前是否先确认',
      icon: '外',
      iconComp: ic('link'),
      run: () => openGovern('outbound'),
    },
    {
      key: 'audit',
      label: '审计',
      title: '查看这篇文档的操作记录',
      icon: '录',
      iconComp: ic('wordStats'),
      run: () => openGovern('audit'),
    },
    {
      key: 'inlineAi',
      label: '改写',
      title: '用选区和上文改写，不调用外部模型',
      icon: 'AI',
      iconComp: ic('highlight'),
      run: () => openGovern('ai'),
    },
    {
      key: 'readTime',
      label: '阅读时长',
      title: '阅读时长估算',
      icon: '⌛',
      iconComp: ic('wordStats'),
      run: openReadTimeDialog,
    },
    {
      key: 'immersive',
      label: '全屏',
      title: immersiveFullscreen.value ? '已是全屏，按 Esc 退出' : '全屏编辑，按 Esc 退出',
      icon: '⛶',
      iconComp: ic('outline'),
      active: () => immersiveFullscreen.value,
      run: toggleImmersiveFullscreen,
    },
    {
      key: 'snippets',
      label: '片段',
      title: '插入保存过的文字片段',
      icon: '✂',
      iconComp: ic('note'),
      run: openSnippetDialog,
    },
    {
      key: 'wordStats',
      label: '字数',
      title: wordStatsOpen.value ? '字数统计已打开' : '查看字数和阅读时长',
      icon: '∑',
      iconComp: ic('wordStats'),
      kind: 'wordStats',
      active: () => wordStatsOpen.value,
    },
    {
      key: 'outline',
      label: '大纲',
      title: outlineOpen.value ? '大纲已打开，再点一次收起' : '按标题浏览文档',
      icon: '☰',
      iconComp: ic('outline'),
      active: () => outlineOpen.value,
      run: toggleOutlinePanel,
    },
    {
      key: 'shortcuts',
      label: '快捷键',
      title: '查看全部快捷键',
      icon: '⌨',
      iconComp: ic('shortcuts'),
      kind: 'shortcuts',
      active: () => shortcutsOpen.value,
      run: toggleShortcutsPanel,
    },
    { key: 'import', label: '导入', title: '导入 Markdown 或文档', icon: '⇪▾', iconComp: ic('import'), kind: 'import', run: onImport },
    { key: 'export', label: '导出', title: '导出 HTML、文本、图片、PDF 或 Word', icon: '⇩▾', iconComp: ic('export'), kind: 'export', run: onExportMenu },
    // 草稿备份：按产品要求先隐藏入口（保留 onDraftBackup 逻辑）
    // { key: 'draft', label: '草稿备份', icon: '⏱', run: onDraftBackup },
  ]
})

/**
 * 仅最大化（expanded）时展示：不进紧凑顶栏，也不进「更多」。
 * 导入 / 导出等同款；「更改」若后续加回工具条，请放入此集合。
 */
const EXPANDED_ONLY_KEYS = new Set(['import', 'export'])

/** 顶栏：飞书式主栏；最大化时主栏后换行接高级工具 */
const {
  toolbarOrder,
  toolbarGroups,
  visibleToolbarGroups,
  ribbonTab,
  ribbonTabs,
  setRibbonTab,
  toolbarGroupButtonConfigs,
  toolbarGroupButtonEntries,
  toggleToolbarGroupButton,
  moveToolbarGroupButton,
  moveToolbarGroupButtonToEdge,
  toolbarDropIndex,
  toolbarDragSource,
  undoToolbarGroupOrder,
  noteToolbarOrderEdited,
  disarmToolbarUndo,
  toolbarUndoIsNewer,
  onToolbarHandlePointerDown,
  onToolbarHandlePointerMove,
  onToolbarHandlePointerUp,
  onToolbarGroupDragStart,
  onToolbarGroupDragOver,
  onToolbarGroupDrop,
  onToolbarGroupDragEnd,
  onToolbarGroupKeydown,
  restoreToolbarGroupButtons,
} = useToolbarGroups({
  panelId: () => props.panelId,
  expanded: () => effectiveExpanded.value,
  orderMap: () => current_data.value?.toolbarGroupOrderByPanelId,
  setPanelToolbarOrder: (panelId, order) => documentStore.setPanelToolbarOrder(panelId, order),
  buttonConfigMap: () => current_data.value?.toolbarGroupButtonsByPanelId,
  // 知识库文档页自己加载文档，store 里没有 currentData，
  // 组内按钮顺序要落到本地镜像，不能只依赖画布 JSON。
  hasStoreDoc: () => !!current_data.value,
  setPanelGroupButtons: (panelId, groupId, config) =>
    documentStore.setPanelToolbarGroupButtons(panelId, groupId, config),
  tools: () => allTools.value,
  primaryKeys: PRIMARY_KEYS,
  viewMode: () => viewMode.value,
  // 只读态：工具栏只保留查看 / 导出 / 页面类按钮。
  editable: () => props.editable !== false,
  announce: (message) => announceRte(message),
  rootEl: rteRootEl,
  marginUndoArmed,
  marginUndoStamp,
  undoPageMargin,
  disarmMarginUndo,
  openToolbarRows: () => {
    toolbarRowsOpen.value = true
  },
  toolbarQuery: () => toolbarQuery.value,
  focusMode: () => focusMode.value,
})
toolbarUndoBridge.disarm = disarmToolbarUndo
toolbarUndoBridge.isNewer = toolbarUndoIsNewer

/** 收起模式下「更多」下拉内容 */
const moreTools = computed(() => {
  if (effectiveExpanded.value) return [] as ToolItem[]
  return allTools.value.filter(
    (t) =>
      t.kind !== 'divider' &&
      !PRIMARY_KEYS.has(t.key) &&
      !EXPANDED_ONLY_KEYS.has(t.key),
  )
})

/** 「更多」按工具栏同一套分组展示，每组胶囊可单独排序。 */
const moreGroups = computed(() => {
  if (effectiveExpanded.value) return []
  return buildToolbarGroups(moreTools.value, toolbarOrder.value, toolbarGroupButtonConfigs.value)
})

function openMoreMenu() {
  moreOpen.value = true
}

function closeMore() {
  moreOpen.value = false
  moreChartGroupKey.value = ''
  moreColorOpen.value = false
  moreHighlightOpen.value = false
  moreFormOpen.value = false
  moreTemplateOpen.value = false
  moreFontSizeOpen.value = false
  moreFontFamilyOpen.value = false
  moreLineHeightOpen.value = false
  moreCalloutOpen.value = false
  customColorOpen.value = false
  // 表情/特殊字符/段距/字数/分栏/快捷键是独立浮层：可能刚从「更多」接力打开，勿连带关掉
}

/**
 * 正在用鼠标拖选正文（多行 / 跨块）。
 * 这期间块手柄不接收指针事件，否则跨块拖选会被手柄 / 块菜单打断。
 */
const dragSelecting = ref(false)

function beginDragSelect() {
  if (dragSelecting.value) return
  dragSelecting.value = true
  const stop = () => {
    dragSelecting.value = false
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
  }
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

function onRootMouseDown(event: MouseEvent) {
  event.stopPropagation()
  const target = event.target as HTMLElement | null
  if (target?.closest?.('.ProseMirror')) beginDragSelect()
}

/**
 * 程序化聚焦到文末（供 maximize / 父组件调用）。
 * 注意：不要在画布 click 上无条件调用，否则会把单元格内刚点中的光标拽到文档末尾。
 */
function focusEditor() {
  editor.value?.commands.focus('end')
}

/** 仅点击编辑器空白衬底时聚焦文末；点到 ProseMirror / 表格单元格则保留原生选区 */
function onCanvasClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (!target) return
  // 节点视图在点击里改文档时，目标节点可能已从树上卸下，closest 会失效。
  // 用派发时的路径判断，避免把光标拽到文末。
  const path = event.composedPath()
  const insideEditor = path.some(
    (node) =>
      node instanceof Element &&
      Boolean(
        node.matches(
          '.rte-title, .rte-block-menu, .rte-block-tools, .rte-code-chrome, .ProseMirror, .tiptap, .rte-body',
        ),
      ),
  )
  if (insideEditor) return
  editor.value?.commands.focus('end')
}

provide(RTE_CTX, {
  editor,
  props: props as RteEditorProps,
  emit: emit as RteEditorEmit,
  ui: { rootEl: rteRootEl },
})

provideRteBindings({
  CALLOUT_MENU_ITEMS,
  ECHARTS_CHART_TYPES,
  ECHARTS_CATEGORIES,
  ECHARTS_TEMPLATES,
  CODE_LANG_OPTIONS,
  COLUMN_MENU_ITEMS,
  FEISHU_HIGHLIGHT_COLORS,
  FEISHU_TEXT_COLORS,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_OPTIONS,
  FORMULA_SYMBOL_GROUPS,
  HR_VARIANT_OPTIONS,
  IMAGE_BORDER_PRESETS,
  IMAGE_LAYOUT_OPTIONS,
  isImageNodeSelected,
  /** 只读态（宿主没有写权限）：源码模式被禁用，编辑模式也不会把编辑器设成可写。 */
  readOnly: () => props.editable === false,
  /** 正文版本存放位置的说明（文档态 / 会话态），文案跟实际行为一致。 */
  revisionHostNote: () => revisionHostNote(revisionHostMode.value),
  IMAGE_RADIUS_PRESETS,
  IMAGE_SHADOW_PRESETS,
  IMAGE_WIDTH_PRESETS,
  IconTableCols,
  IconTableRows,
  LINE_HEIGHT_OPTIONS,
  NOTE_TYPES,
  ORDERED_LIST_STYLE_OPTIONS,
  PAGE_MARGIN_PRESETS,
  BLOCK_MENU,
  PARA_STYLE_OPTIONS,
  QUOTE_STYLE_OPTIONS,
  RTE_DOC_TEMPLATES,
  RTE_DOC_TEMPLATE_GROUPS,
  RTE_EMOJI_CATEGORIES,
  RTE_PAGE_SIZES,
  RTE_SPECIAL_CHAR_CATEGORIES,
  RTE_ZOOM_PRESETS,
  TABLE_BORDER_STYLE_PRESETS,
  TABLE_CELL_BG_PRESETS,
  TABLE_GRID_MAX_COLS,
  TABLE_GRID_MAX_ROWS,
  VIEW_MODE_OPTIONS,
  WORD_HIGHLIGHT_SOFT,
  WORD_HIGHLIGHT_VIVID,
  WORD_STANDARD_COLOR_ITEMS,
  WORD_THEME_FLAT,
  activeEmojiList,
  activeOutlineIndex,
  activeSpecialCharList,
  addingCategory,
  alignOpen,
  applyCodeLanguage,
  applyCustomColor,
  applyCustomHighlight,
  applyFontFamily,
  applyFontSize,
  applyHighlightColor,
  applyImageCaption,
  applyLetterSpacing,
  applyLineHeight,
  applyListStart,
  applyListStyle,
  applyMarginBottom,
  applyMarginTop,
  applyBlockMenu,
  applyBlockInsertItem,
  applyParaStyleId,
  applyQuoteStyle,
  applySelectedFormPatch,
  applySourceNow,
  applyTextColor,
  applyTextDir,
  applyTextIndent,
  askCancelLabel,
  askConfirmLabel,
  askInputRef,
  askKind,
  askMaxlength,
  askMessage,
  askOpen,
  askPlaceholder,
  askTitle,
  askValue,
  attachAddingCategory,
  attachCategories,
  attachDialogOpen,
  attachExtIcon,
  attachNewCategoryName,
  attachSelectAll,
  attachSelectedIds,
  attachSidebarKey,
  blockDropLine,
  blockHandle,
  blockMenuOpen,
  blockOpsOpen,
  bookmarkPanelOpen,
  bubbleShouldShow,
  bubbleSwatch,
  selectionBubbleShouldShow,
  crossDocOpen,
  crossDocQuery,
  crossDocHits,
  crossDocBusy,
  crossDocError,
  crossDocSyncing,
  openCrossDoc,
  closeCrossDoc,
  searchCrossDoc,
  jumpToCrossDoc,
  insertSyncBlock,
  syncBlockPreview,
  bubbleRewrite,
  copySelectedText,
  selectionToLink,
  selectionToTable,
  rewriteSelection,
  watermark,
  watermarkDraft,
  WATERMARK_PRESETS,
  applyWatermarkPreset,
  onWatermarkDraftInput,
  outboundHostInput,
  outboundHostList,
  onOutboundHostInput,
  addOutboundHost,
  removeOutboundHost,
  isOutboundHostAllowed,
  saveWatermark,
  outboundPolicy,
  outboundHostsDraft,
  externalLinkRows,
  refreshExternalLinks,
  toggleOutboundConfirm,
  saveOutboundPolicy,
  requestOpenHref,
  auditLog,
  AUDIT_ACTION_LABEL,
  formatAuditTime,
  governOpen,
  governTab,
  openGovern,
  INLINE_AI_MODES,
  calloutOpen,
  canReplaceFind,
  caseMenuOpen,
  charCount,
  exportStats,
  closeAskDialog,
  onAskMask,
  closeAttachDialog,
  closeColorMenus,
  closeExportMenu,
  echartsDialogOpen,
  echartsDialogTable,
  echartsDialogTemplateId,
  echartsDialogTitle,
  echartsDialogType,
  echartsDialogUseTable,
  echartsGroupMenuKey,
  echartsOpenCategory,
  applyEchartsDialog,
  insertEchartsBlockAtCursor,
  insertEchartsTemplateById,
  toggleEchartsCategory,
  selectEchartsDialogCategory,
  openEchartsDialog,
  closeFindDialog,
  closeFontMenus,
  closeFormInspector,
  checkFormFields,
  duplicateSelectedForm,
  closeFormulaDialog,
  onFormulaMask,
  formulaError,
  closeHighlightMenus,
  closeImageDialog,
  onImageDialogMask,
  closeImportLinkDialog,
  closeImportMenu,
  closeLinkCardDialog,
  closeLinkDialog,
  closeMore,
  closeNoteDialog,
  closeOutlinePanel,
  closePrintPreview,
  closeTableCtx,
  closeTableDialog,
  onTableDialogMask,
  closeTableMenu,
  closeTableOpsSheet,
  closeVideoDialog,
  codeChrome,
  codeLangOpen,
  codeLanguageLabel,
  collectFootnotes,
  colorHoverLabel,
  colorOpen,
  colorsEqual,
  clearFormat,
  columnsOpen,
  confirmAddAttachCategory,
  deleteAttachAsset,
  deleteSelectedAttaches,
  deleteAttachCategory,
  confirmAddCategory,
  deleteImageAsset,
  deleteSelectedImages,
  deleteImageCategory,
  confirmImportLink,
  confirmInsertAttaches,
  confirmInsertFormula,
  confirmInsertImages,
  confirmInsertLink,
  confirmInsertNote,
  confirmInsertTable,
  confirmInsertXref,
  confirmLinkCardDialog,
  confirmPrintFromPreview,
  copyActiveCodeBlock,
  codeBlockFlag,
  toggleCodeBlockFlag,
  copyAsFeishuHtml,
  copyCurrentLinkUrl,
  copyHoveredBlock,
  insertBelowHoveredBlock,
  onBlockAddClick,
  currentCodeLanguage,
  currentCodeFilename,
  currentFontFamily,
  currentFontSize,
  currentHighlightColor,
  currentHighlightLabel,
  highlightColorLabel,
  textColorLabel,
  recentTextColors,
  recentHighlightColors,
  currentLetterSpacing,
  currentLineHeight,
  currentMarginBottom,
  currentMarginTop,
  currentParaStyleLabel,
  currentQuoteStyle,
  currentTextColor,
  currentTextDir,
  currentTextIndent,
  customColorHex,
  customColorOpen,
  customHighlightHex,
  customHighlightOpen,
  darkEditor,
  deleteHoveredBlock,
  deleteSelectedImage,
  deleteSnippet,
  doReplaceAll,
  doReplaceOne,
  docExtraStats,
  downloadSelectedImage,
  duplicateCurrentBlock,
  editor,
  editorZoom,
  emojiOpen,
  emojiTabId,
  estimateReadingMinutes,
  get expanded() { return effectiveExpanded.value },
  get tgStyle() { return tgStyle.value },
  toggleTgStyle,
  setToolbarStyle,
  toolbarRowsOpen,
  toggleToolbarRows,
  exportAsDocx,
  exportAsHtml,
  exportAsSingleFileHtml,
  exportAsEpub,
  exportCleanOptions,
  setExportCleanOption,
  exportPdfOutline,
  exportPdfToc,
  exportImageMargin,
  setExportImageMargin,
  exportAsMarkdown,
  openMarkdownPreviewDialog: () => {
    const ed = editor.value
    openMarkdownPreview(ed ? ed.getHTML() : '', '当前正文')
  },
  exportAsPdf,
  exportAsPlainText,
  exportAsPng,
  exportBusy,
  exportMenuOpen,
  exportProgress,
  exportPhase,
  exportStatus,
  cancelExport,
  filteredAttachAssets,
  filteredImageAssets,
  imageThumb,
  retryImageThumb,
  imageThumbFailed,
  filteredShortcutGroups,
  filteredXrefTargets,
  findCaseSensitive,
  findDialogOpen,
  findDialogStyle,
  onFindDialogDragStart,
  onFindDialogDragMove,
  onFindDialogDragEnd,
  findGo,
  findQuery,
  findReplaceText,
  findRegex,
  findMultiline,
  findScope,
  findStatusText,
  findWholeWord,
  focusMode,
  fontFamilyOpen,
  fontSizeOpen,
  footnotePanelOpen,
  formOpen,
  formatAttachSize,
  formulaDialogOpen,
  formulaMode,
  formulaPreviewExpanded,
  formulaPreviewHtml,
  formulaTex,
  formulaTexareaRef,
  headingFocusIndex,
  headingOpen,
  hideBlockHandle,
  highlightHoverLabel,
  highlightOpen,
  historyOpen,
  hrOpen,
  editorBorderOpen,
  openEditorBorderPanel,
  editorFrame,
  EDITOR_FRAME_STYLES,
  EDITOR_FRAME_WIDTHS,
  EDITOR_FRAME_COLORS,
  setEditorFrame,
  imageBubbleCaption,
  imageBubbleShouldShow,
  CROP_PRESETS,
  imageAlt,
  imageCropPreset,
  imageCropState,
  applyCropPreset,
  replaceImageSource,
  setImageAlt,
  setImageCrop,
  syncImageCropState,
  replaceImageByUrl,
  imageCategories,
  imageCompressOnInsert,
  imageDialogOpen,
  imageDialogTab,
  imageExternalUrls,
  imageLightboxSrc,
  imagePreviewOpen,
  imagePreviewItems,
  imagePreviewIndex,
  closeImagePreview,
  attachmentPreview,
  closeAttachmentPreview,
  setImagePreviewIndex,
  stepImagePreview,
  imageSelectAll,
  imageSelectedIds,
  imageRefDocs,
  imageRefsLoading,
  imageSidebarKey,
  importMenuOpen,
  indentBlock,
  insertBookmark,
  insertCallout,
  insertColumns,
  insertDateChip,
  insertDateOpen,
  insertDocTemplate,
  insertEmoji,
  insertFootnoteAtCursor,
  insertFormCheckbox,
  insertFormDate,
  insertFormDateTime,
  insertFormNumber,
  insertFormRadio,
  insertFormSelect,
  insertFormSwitch,
  insertFormText,
  insertFormTextarea,
  insertFormula,
  insertFormulaSymbol,
  insertHrVariant,
  insertLink,
  insertLinkButton,
  paintLinkButton,
  editLinkButton,
  LINK_BUTTON_TONES,
  linkButtonOpen,
  insertPlainDate,
  insertPlainDateTime,
  insertQuickTable,
  insertSnippet,
  insertSpecialChar,
  isActive,
  currentOrderedListStyle,
  isInTable,
  isKaomojiTab,
  isLargeEmojiTab,
  isLightHighlight,
  isBlockMenuActive,
  onBlockMenuEnter,
  blockSubmenuId,
  blockSubmenuFlip,
  jumpNote,
  jumpToBookmark,
  jumpToOutlineHeading,
  jumpToPos,
  jumpWave21Report,
  applyOptimizeAction,
  appendOptimizeChecklist,
  optimizePendingCount: computed(() =>
    wave21ReportLines.value.filter((line) => !line.done && line.text !== '下面这些仍要手工处理：').length,
  ),
  lineHeightOpen,
  linkCardDialogOpen,
  linkCardHref,
  linkCardMode,
  linkDialogEditing,
  linkDialogOpen,
  linkEmbedMode,
  linkVideoInfo,
  toggleLinkEmbedMode,
  linkPlatformInfo,
  linkPlatformCardOn,
  toggleLinkPlatformCard,
  linkHref,
  linkHrefInputRef,
  linkImportBusy,
  linkImportOpen,
  linkImportUrl,
  linkPopoverStyle,
  markdownImportOpen,
  markdownFileName,
  markdownSource,
  markdownHtml,
  markdownStats,
  markdownView,
  markdownMode,
  openMarkdownImport,
  openMarkdownPreview,
  closeMarkdownImport,
  confirmMarkdownImport,
  linkText,
  listBookmarks,
  listDepthLabel,
  listOpen,
  imageLayoutOpen,
  textTidyOpen,
  presetMenuKey,
  togglePresetMenu,
  openPresetMenu,
  closePresetMenu,
  TEXT_TIDY_ACTIONS,
  listStyleOpen,
  localTitle,
  markToolbarMenuOpening,
  pageSetupOpen,
  pageSetupDraft,
  openPageSetup,
  closePageSetup,
  onPageSetupMask,
  confirmPageSetup,
  outlineMenuOpen,
  outlineMenuIndex,
  outlineMenuStyle,
  openOutlineMenu,
  closeOutlineMenu,
  outlineMenuJump,
  outlineMenuMove,
  outlineMenuCascade,
  outlineMenuCopyTitle,
  outlineMenuCopyLink,
  mentionEmptyHint,
  mentionIndex,
  mentionItems,
  mentionMenuEl,
  mentionMenuStyle,
  mentionOpen,
  mentionPermDepartments,
  mentionPermOpen,
  mentionPermRoles,
  mentionPermission,
  mentionQuery,
  mentionSectionLabel,
  directoryDepartments,
  directoryError,
  directoryLoading,
  directoryRoles,
  openMentionPermission,
  resetMentionPermission,
  saveMentionPermission,
  toggleMentionPermValue,
  moreCalloutOpen,
  moreChartGroupKey,
  moreColorOpen,
  moreFontFamilyOpen,
  moreFontSizeOpen,
  moreFormOpen,
  moreGroups,
  moreHighlightOpen,
  moreLineHeightOpen,
  moreOpen,
  openMoreMenu,
  insertMentionFromToolbar,
  moreTemplateOpen,
  moreTools,
  moveCurrentBlock,
  moveHoveredBlock,
  newCategoryName,
  noteDialogOpen,
  noteHref,
  noteRows,
  noteText,
  noteType,
  noteTypeMeta,
  noteTypeOpen,
  notesOpen,
  onAttachSelectAllChange,
  onBlockAddEnter,
  onBlockDragEnd,
  onBlockDragStart,
  onBlockMenuKeydown,
  onBlockPanelEnter,
  onBlockPanelLeave,
  onCanvasBlockDragOver,
  onCanvasBlockDrop,
  onCanvasBlockHover,
  onCanvasClick,
  onCanvasScroll,
  onCustomColorNativeInput,
  onCustomHighlightNativeInput,
  onFindQueryInput,
  onFormInspectorMouseDown,
  onFormInspectorMouseUp,
  onFormatPainterDblClick,
  onHeadingMenuKeydown,
  onImageSelectAllChange,
  onMoreToolClick,
  hoverMoreSubmenu,
  onPreview,
  onPublish,
  onPublishSettings,
  onSourceInput,
  setSourceHtml,
  onTableColsInput,
  onTableGridHover,
  onTableGridLeave,
  onTableQuickKeydown,
  onTableRowsInput,
  onTableToolbarButtonClick,
  onTitleInput,
  onToolMenuEnter,
  onToolMenuLeave,
  onToolbarGroupDragEnd,
  onToolbarGroupDragOver,
  onToolbarGroupDragStart,
  onToolbarGroupDrop,
  onToolbarGroupKeydown,
  onToolbarHandlePointerDown,
  onToolbarHandlePointerMove,
  onToolbarHandlePointerUp,
  onXrefDialogKeydown,
  openCurrentLink,
  openHeadingMenu,
  openImportLinkDialog,
  openPrintPreview,
  openSelectedImage,
  openTableDialog,
  outdentBlock,
  outlineHeadings,
  outlineOpen,
  pageMargin,
  pageSheetEnabled,
  pageSize,
  pageSizeMeta,
  paperGuide,
  writingPaper,
  paraStyleOpen,
  pickImportDocument,
  pickMentionItem,
  pickSlashItem,
  pickTableGridSize,
  printPreviewHtml,
  printPreviewMarginStyle,
  printPreviewPaperStyle,
  printPreviewOpen,
  printLinkUrls,
  printHideComments,
  printSelectionOnly,
  printCaptionToc,
  composePrintPreview,
  taskOpenOnly,
  toggleTaskOpenOnly,
  toggleTableZebra,
  padListItem,
  readTimeDialogOpen,
  readingMinutes,
  refreshFindMatches,
  removeNote,
  renumberFootnotes,
  restoreRevision,
  nameCurrentRevision,
  revisionNote,
  formatRevisionTime,
  rteAriaStatus,
  rteSlashGlyph,
  rteSlashSectionLabel,
  runCaseTransform,
  runTextMenu,
  textMenuActive,
  toggleDropCap,
  toggleSpoiler,
  TEXT_MENU_ITEMS,
  saveSnippetForm,
  selectCurrentBlock,
  selectNoteType,
  selectedFormAttrs,
  selectedFormType,
  selectionStats,
  revisions,
  setAlign,
  setCodeLanguage,
  setCodeFilename,
  setEditorZoom,
  setFloatAnchor,
  setFormulaMode,
  setHeading,
  setImageBorderRadius,
  setImageBorderStyle,
  setImageBoxShadow,
  setImageDisplayWidth,
  setImagePlacement,
  setMarginPreset,
  setMarginSide,
  setPageSize,
  setTableCellBg,
  setTableCellBorderColor,
  setTableCellBorderStyle,
  setViewMode,
  shortcutQuery,
  shortcutsOpen,
  get showBottomBar() { return props.showBottomBar },
  showEmptyGuide,
  showFormInspector,
  get showMarkdownHint() { return props.showMarkdownHint },
  get showPublishActions() { return props.showPublishActions },
  get showTitle() { return props.showTitle },
  slashIndex,
  slashItems,
  slashMenuEl,
  slashMenuStyle,
  slashOpen,
  slashQuery,
  snippetBody,
  snippetDialogOpen,
  snippetEditing,
  snippetList,
  snippetTitle,
  sourceDirty,
  sourceHtml,
  spacingOpen,
  specialCharTabId,
  specialCharsOpen,
  startAddAttachCategory,
  startAddCategory,
  startEditSnippet,
  stepTableCols,
  stepTableRows,
  syncHint,
  syncLabel,
  syncTone,
  tableCols,
  tableCtx,
  tableDialogOpen,
  tableGridHover,
  tableMenuOpen,
  tableOpItems,
  tableInsertCounts,
  normalizeTableInsertCount,
  rememberTableInsertSelection,
  tableOpsSheetOpen,
  tableQuickCells,
  tableQuickHover,
  tableQuickOpen,
  tableRows,
  tableSizeHint,
  templateOpen,
  toggleAttachSelect,
  toggleBlockMenu,
  toggleBlockquote,
  toggleBold,
  toggleBulletList,
  toggleCodeBlock,
  toggleColorMenu,
  toggleDarkEditor,
  toggleFocusMode,
  toggleHighlightMenu,
  toggleImageSelect,
  toggleItalic,
  toggleOrderedList,
  continueOrderedNumbering,
  restartOrderedNumbering,
  renumberListFromHere,
  toggleFirstLineIndent,
  setFirstLineIndent,
  togglePaperGuide,
  togglePreviewMode,
  toggleShortcutsPanel,
  toggleStrike,
  toggleCode,
  toggleTaskList,
  toggleUnderline,
  toggleWordCountDock,
  toolIcon,
  toolbarDragSource,
  toolbarDropIndex,
  toolbarGroups,
  visibleToolbarGroups,
  ribbonTab,
  ribbonTabs,
  setRibbonTab,
  toolbarQuery,
  fontSizeButtonLabel,
  recentFontSizeOptions,
  restoreToolbarGroupButtons,
  toolbarGroupButtonEntries,
  toolbarGroupButtonsGroupId,
  toolbarGroupButtonsOpen,
  toggleToolbarGroupButton,
  moveToolbarGroupButton,
  moveToolbarGroupButtonToEdge,
  closeToolbarGroupButtons,
  onToolbarGroupContextMenu,
  qrDialogOpen,
  qrEditingPos,
  qrDraft,
  insertQrArtwork,
  toolbarOrder,
  triggerLocalAttachPick,
  triggerLocalImagePick,
  turnHoveredBlock,
  unlinkSelection,
  vRteFloat,
  audioPicker,
  videoPicker,
  audioDialogOpen,
  videoDialogOpen,
  viewExtrasOpen,
  viewMode,
  wave21ReportLines,
  wave21ReportOpen,
  wave21ReportTitle,
  wordCount,
  wordParts,
  wordCountDockOpen,
  wordStatsOpen,
  xrefDialogOpen,
  xrefIndex,
  xrefQuery,
  xrefTargets,
  zoomMenuOpen,
  PAGE_NUMBER_OPTIONS,
  closePresent,
  onPresentStageClick,
  openPresent,
  pageChrome,
  presentIndex,
  presentOpen,
  presentRoot,
  presentSlides,
  presentUnit,
  previewPageLabel,
  screenPageLabel,
  screenHeader,
  screenFooter,
  setPageFooter,
  setPageHeader,
  setPageHeaderEven,
  setPageFooterEven,
  setPageGutter,
  setPageNumber,
  setPresentUnit,
  stepPresent,
  suggesting,
  suggestionColor,
  suggestionRanges,
  visibleSuggestionRanges,
  suggestionAuthors,
  suggestionAuthorFilter,
  suggestionGroups,
  activeSuggestionId,
  acceptAllSuggestions,
  rejectAllSuggestions,
  acceptActiveSuggestion,
  rejectActiveSuggestion,
  acceptSuggestionGroup,
  rejectSuggestionGroup,
  rteAuthor,
  commentsOpen,
  showResolved,
  orphansOnly,
  commentDraft,
  replyDrafts,
  activeThreadId,
  shownThreads,
  orphanIds,
  unresolvedCount,
  beginComment,
  cancelDraft,
  submitDraft,
  submitReply,
  toggleResolved,
  removeMessage,
  reanchorThread,
  jumpToThread,
})

defineExpose({ focusEditor, editor, onDraftBackup, openRtePrompt, openRteConfirm, insertDocTemplate })
</script>

<template>
  <div
    ref="rteRootEl"
    class="rte-root"
    :data-page-size="pageSize"
    :data-writing-paper="writingPaper || undefined"
    :data-margin="pageMargin.preset"
    :data-editor-frame="editorFrame.style"
    :style="{ ...pageSheetStyle, ...editorFrameStyleVars(editorFrame) }"
    :class="{
      compact,
      expanded: effectiveExpanded,
      'has-title': showTitle,
      'has-form-inspector': showFormInspector,
      'mode-edit': viewMode === 'edit',
      'mode-preview': viewMode === 'preview',
      'mode-source': viewMode === 'source',
      'is-focus-mode': focusMode,
      // Telegram 紧凑风格只在非最大化（紧凑条）下生效；最大化始终保持原始 Ribbon 功能区样式
      'is-tg-style': tgStyle && !effectiveExpanded,
      'is-dark-editor': darkEditor,
      'is-heading-auto-num': headingAutoNumber,
      'is-immersive': immersiveFullscreen,
      'is-paper-guide': paperGuide,
      'is-page-sheet': renderPaper,
      'has-page-chrome': pageChromeActive,
      'is-page-feishu': pageSize === 'feishu',
      'is-table-sticky': tableHeaderSticky,
      'is-task-open-only': taskOpenOnly,
      'is-print-urls': printLinkUrls,
      'is-table-col-sticky': tableColSticky,
      'is-cjk-typography': true,
      'is-drag-select': dragSelecting,
    }"
    @mousedown="onRootMouseDown"
    @keydown="onImmersiveKeydown"
  >
    <p v-if="hydrating" class="rte-boot" role="status">
      正在载入长文档 {{ hydrationProgress.done }}/{{ hydrationProgress.total }}
    </p>
    <p v-if="!editorReady" class="rte-boot" role="status">正在加载编辑器…</p>
    <p v-else-if="editorBootError" class="rte-boot is-error" role="alert">{{ editorBootError }}</p>
    <RteToolbar />
    <RteDocumentBody />
    <RtePortals />
    <ChartPanel :host="chartPanelBridge.host" />
    <ColumnsPanel :editor="editor" />

    <!-- 命令层：命令面板 / 快捷键设置 / 多段选择操作条 -->
    <RteCommandPalette
      :open="commandLayer.paletteOpen.value"
      :commands="commandLayer.commands.value"
      :shortcuts="commandLayer.shortcutText.value"
      @close="commandLayer.closePalette()"
      @run="commandLayer.runCommand($event)"
    />
    <RteShortcutsPanel
      :open="commandLayer.shortcutsOpen.value"
      :entries="commandLayer.keymapEntries.value"
      @close="commandLayer.closeShortcuts()"
    />
    <RteMultiSelectBar
      :visible="commandLayer.multiSelectBar.value.visible"
      :count="commandLayer.multiSelectBar.value.count"
      :chars="commandLayer.multiSelectBar.value.chars"
      :top="commandLayer.multiSelectBar.value.top"
      :left="commandLayer.multiSelectBar.value.left"
      @bold="commandLayer.applyToRanges((ed: any) => ed.chain().focus().toggleBold().run())"
      @italic="commandLayer.applyToRanges((ed: any) => ed.chain().focus().toggleItalic().run())"
      @remove="commandLayer.removeRanges()"
      @clear="commandLayer.clearMultiSelect()"
    />

    <!-- 隐藏文件选择：导入文档 -->
    <input
      ref="importFileInputRef"
      type="file"
      class="rte-hidden-file"
      accept=".md,.markdown,.txt,.docx,.doc,text/markdown,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      @change="onImportFileChange"
    />

        <input
      ref="attachFileInputRef"
      type="file"
      multiple
      class="rte-hidden-file"
      @change="onLocalAttachFilesChange"
    />
<input
      ref="imageFileInputRef"
      type="file"
      class="rte-hidden-file"
      accept="image/*"
      multiple
      @change="onLocalImageFilesChange"
    />
    <input
      ref="videoFileInputRef"
      type="file"
      class="rte-hidden-file"
      accept="video/*,.mp4,.webm,.mov,.m4v,.ogg,.ogv"
      multiple
      @change="onLocalVideoFilesChange"
    />
    <input
      ref="audioFileInputRef"
      type="file"
      class="rte-hidden-file"
      accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm,.opus"
      multiple
      @change="onLocalAudioFilesChange"
    />

    <!-- 导入 Markdown：所见即所得预览（源码 / 预览并排，确认后再落库） -->
    <Teleport to="body">
      <div
        v-if="markdownImportOpen"
        class="rte-modal-overlay rte-md-import-overlay"
        @mousedown.self="closeMarkdownImport"
      >
        <div
          class="rte-md-import-dialog"
          role="dialog"
          aria-modal="true"
          :aria-label="markdownMode === 'preview' ? 'Markdown 实时预览' : '导入 Markdown'"
          @mousedown.stop
          @keydown.esc.prevent="closeMarkdownImport"
        >
          <header class="rte-md-import-head">
            <div class="rte-md-import-title-wrap">
              <h3 class="rte-md-import-title">
                {{ markdownMode === 'preview' ? 'Markdown 实时预览' : '导入 Markdown' }}
              </h3>
              <span class="rte-md-import-file" :title="markdownFileName">{{ markdownFileName }}</span>
            </div>
            <button
              type="button"
              class="rte-md-import-close"
              title="关闭"
              aria-label="关闭"
              @click="closeMarkdownImport"
            >
              ✕
            </button>
          </header>

          <div class="rte-md-import-toolbar">
            <div class="rte-md-import-seg" role="tablist" aria-label="预览方式">
              <button
                type="button"
                :class="{ 'is-active': markdownView === 'split' }"
                role="tab"
                :aria-selected="markdownView === 'split'"
                title="源码与预览并排"
                @click="markdownView = 'split'"
              >
                并排
              </button>
              <button
                type="button"
                :class="{ 'is-active': markdownView === 'preview' }"
                role="tab"
                :aria-selected="markdownView === 'preview'"
                title="只看渲染结果"
                @click="markdownView = 'preview'"
              >
                预览
              </button>
              <button
                type="button"
                :class="{ 'is-active': markdownView === 'source' }"
                role="tab"
                :aria-selected="markdownView === 'source'"
                title="只看 Markdown 源码"
                @click="markdownView = 'source'"
              >
                源码
              </button>
            </div>
            <div class="rte-md-import-meta">
              <span class="rte-md-import-stats">{{ markdownStats }}</span>
              <span
                v-if="markdownMode === 'preview'"
                class="rte-md-import-hint"
                :title="markdownMatchesSource()
                  ? '未改动源码：右侧直接渲染正文原样，所见即所得'
                  : '源码已改动：右侧按 Markdown 源码渲染'"
              >
                {{ markdownMatchesSource() ? '预览 = 正文原样' : '预览 = 按源码渲染' }}
              </span>
            </div>
          </div>

          <div class="rte-md-import-body" :data-view="markdownView">
            <textarea
              v-show="markdownView !== 'preview'"
              class="rte-md-import-source"
              spellcheck="false"
              aria-label="Markdown 源码，可直接编辑，右侧实时预览"
              v-model="markdownSource"
            />
            <RteMarkdownPreview
              v-show="markdownView !== 'source'"
              :html="markdownHtml"
              :schema="editor?.schema"
            />
          </div>

          <div class="rte-modal-actions rte-md-import-actions">
            <button
              type="button"
              class="rte-modal-cancel"
              title="不导入这份文档"
              @click="closeMarkdownImport"
            >
              取消
            </button>
            <button
              type="button"
              class="rte-md-import-action"
              title="用预览里的内容替换整篇正文"
              @click="confirmMarkdownImport('replace')"
            >
              替换全文
            </button>
            <button
              type="button"
              class="rte-modal-confirm"
              title="把预览里的内容插入到当前光标处"
              @click="confirmMarkdownImport('cursor')"
            >
              插入到光标
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped src="./rte/styles/editor.scoped.css"></style>
<style src="./rte/styles/editor.global.css"></style>
<style src="./rte/styles/telegram.ui.css"></style>
<style src="./rte/styles/telegram.dialogs.css"></style>
<style src="./rte/styles/linkCardRetry.css"></style>
