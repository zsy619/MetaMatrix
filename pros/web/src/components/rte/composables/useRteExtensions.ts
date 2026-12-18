import { scrollWithinContainer } from '../../../utils/rteScrollWithin'
import { nextTick } from 'vue'
import { shortcutBlockedByIme } from '../../../utils/rteIme'
import { isLinkCardRetrying, linkCardPosFromDom, refreshLinkCard } from '../../../extensions/linkCard'
import { pastedPlatformLinkCard } from '../../../utils/rtePlatformLinkCard'
import { ElMessage } from 'element-plus'
import { Extension } from '@tiptap/core'
import { useEditor } from '@tiptap/vue-3'
import StarterKit from '@tiptap/starter-kit'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import type { Doc as YDoc } from 'yjs'
import type { Awareness } from 'y-protocols/awareness'
import Placeholder from '@tiptap/extension-placeholder'
import Underline from '@tiptap/extension-underline'
import { TextStyle, FontSize, FontFamily, LineHeight } from '@tiptap/extension-text-style'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Color } from '@tiptap/extension-color'
import Highlight from '@tiptap/extension-highlight'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import TextAlign from '@tiptap/extension-text-align'
import Link from '@tiptap/extension-link'
import { isAttachmentAnchor } from '../../../utils/rteAttachment'
import { handleLinkDoubleClick, linkHrefAtSelection } from './linkDblClick'
import { RteTableEnhance, RteTableEnhanceView } from '../../../extensions/rteTableEnhance'
import { TocBlock } from '../../../extensions/tocBlock'
import { moveTableColumn, moveTableRow } from '../../../utils/rteTableLayout'
import { TableRow } from '@tiptap/extension-table-row'
import { RteImage } from '../../../extensions/rteImage'
import { RteTableCell, RteTableHeader } from '../../../extensions/rteTableCells'
import { RteTable } from '../../../extensions/rteTableNamed'
import { RteHorizontalRule } from '../../../extensions/rteHorizontalRule'
import { Annotation } from '../../../extensions/annotation'
import { CommentAnchor } from '../../../extensions/commentAnchor'
import { SuggestionInsert, SuggestionDelete } from '../../../extensions/suggestionMarks'
import { SuggestionFormat } from '../../../extensions/suggestionFormatMark'
import { SuggestionMode } from '../../../extensions/suggestionMode'
import { syncCaretWhenEndIsNoop } from '../../../utils/rteCaret'
import { decidePasteFormat } from '../../../utils/rtePasteMarkdown'
import { installTransactionFallback } from '../../../utils/rtePmSafe'
import type { Transaction } from '@tiptap/pm/state'
import { markPerfStage } from '../../../utils/rtePerfSession'
import { MathInline, MathDisplay } from '../../../extensions/math'
import { DateChip } from '../../../extensions/dateChip'
import { DocTitle } from '../../../extensions/docTitle'
import { Video } from '../../../extensions/video'
import {
  FormTextInput,
  FormRadioGroup,
  FormCheckboxGroup,
  FormSelect,
  FormTextarea,
  FormNumberInput,
  FormDateInput,
  FormSwitch,
  FormShowIf,
} from '../../../extensions/forms'
import { createRteMention } from '../../../extensions/mentionSuggestion'
import { RteCodeBlockLowlight } from '../../../extensions/codeHighlight'
import { SlashCommands } from '../../../extensions/slashCommands'
import { escapeHtml } from '../../../utils/itemsHtml'
import {
  FEISHU_HIGHLIGHT_COLORS,
  absorbPastedFigureCaptions,
  isBareHttpUrl,
  plainTextToPasteContent,
  sanitizePastedHtml,
  unwrapSinglePastedList,
} from '../../../utils/rtePasteClean'
import { hasMarkdownLinkSyntax, markdownLinksToHtml } from '../../../utils/rteMarkdownLinks'
import { normalizeLinkHref } from '../../../utils/rteLinkHref'
import { clearEditorFormat } from '../../../utils/rteClearFormat'
import { pasteVolume, previewShortcutAllowed } from '../../../utils/rteRound8'
import { filesFromImageDataUrls, pasteCarriesText } from '../../../utils/rtePasteImage'
import { pasteIntoCodeBlock } from '../../../utils/rteCodePaste'
import {
  htmlHasTable,
  looksLikeTsvTable,
  looksLikeCsvTable,
  csvToTableHtml,
  pasteTsvIntoTable,
  togglePreviewMode,
  tsvToTableHtml,
} from '../../../utils/rteRound7'
import { rtePlaceholderText } from '../../../utils/rteContent'
import { jumpToPos } from '../../rteWave20'
import { LetterSpacing } from '../../../extensions/letterSpacing'
import { ParagraphAttrs } from '../../../extensions/paragraphAttrs'
import { PageBreak } from '../../../extensions/pageBreak'
import { Columns, Column } from '../../../extensions/columns'
import { ImageGroup } from '../../../extensions/imageGroup'
import { imageEdgeAtPoint } from '../../../extensions/rteImageDrag'
import { Callout } from '../../../extensions/callout'
import { Bookmark } from '../../../extensions/bookmark'
import { RteBlockquote } from '../../../extensions/rteBlockquote'
import { EmphasisDot } from '../../../extensions/emphasisDot'
import { Spoiler } from '../../../extensions/spoiler'
import { AIGenerated } from '../../../extensions/aiGenerated'
import { ToggleBlock } from '../../../extensions/toggleBlock'
import { Audio } from '../../../extensions/audio'
import { LinkCard } from '../../../extensions/linkCard'
import { Footnote } from '../../../extensions/footnote'
import { SensitiveHighlight } from '../../../extensions/sensitiveHighlight'
import { RevisionHighlight } from '../../../extensions/revisionHighlight'
import { InputLatency } from '../../../extensions/inputLatency'
import { Ruby } from '../../../extensions/ruby'
import { StatusChip } from '../../../extensions/statusChip'
import { HundredBlock } from '../../../extensions/hundredBlock'
import { ProgressBar } from '../../../extensions/progressBar'
import { Timeline, TimelineItem } from '../../../extensions/timeline'
import { TabsBlock, TabPane } from '../../../extensions/tabsBlock'
import { MermaidBlock } from '../../../extensions/mermaidBlock'
import { DiagramBlock } from '../../../extensions/diagramBlock'
import { QueryBlock } from '../../../extensions/queryBlock'
import { EchartsBlock } from '../../../extensions/echartsBlock'
import { CrossRef, findCrossRefPos } from '../../../extensions/crossRef'
import { CanvasEmbed } from '../../../extensions/canvasEmbed'
import { DatabaseBlock, readDatabaseBlockOpenTarget } from '../../../extensions/databaseBlock'
import { BaseEmbed } from '../../../extensions/baseEmbed'
import { RteUnknownBlock } from '../../../extensions/rteUnknownBlock'
import { rewriteUnknownBlocksForSchema } from '../../../utils/rteUnknownBlocks'
import { getSchema } from '@tiptap/core'
import { ListStyleAttrs } from '../../../extensions/listStyleAttrs'
import { TianziGrid } from '../../../extensions/rteTianziGrid'
import { HeadingManualNum } from '../../../extensions/headingManualNum'
import { LinkButton } from '../../../extensions/linkButton'
import { SyncBlock } from '../../../extensions/syncBlock'
import { RteMarkdownInputRules } from '../../../extensions/rteMarkdownInputRules'
import { MediaHydrate } from '../../../extensions/mediaHydrate'
import { RteInlineMarkdown } from '../../../extensions/rteInlineMarkdown'
import { RteAutoLink } from '../../../extensions/rteAutoLink'
import { BlockIdentity } from '../../../extensions/blockIdentity'
import { RteImeGuard } from '../../../extensions/rteImeGuard'
import { RteUndoGroup } from '../../../extensions/rteUndoGroup'
import { RTE_COMPOSITION_FLUSH, RteCompositionGate, editorIsComposing } from '../../../extensions/rteTypingFastPath'
import {
  blockIdAt,
  collabBlockLockPlugin,
  publishBlockLockFor,
} from '../../knowledge/collab/collabBlockLock'
import { BlockPermissionGuard } from '../../../extensions/blockPermissionGuard'

type LateFn = (...args: any[]) => any

function lateRef<T>(get: () => { value: T }): { value: T } {
  return {
    get value() {
      return get().value
    },
    set value(v: T) {
      get().value = v
    },
  }
}

/** TipTap 扩展与 editorProps。后声明的绑定用 getter，调用点仍在原来的 setup 位置。 */
export function useRteExtensions(deps: {
  closeTableCtx: LateFn
  closeTableMenu: LateFn
  editorReady: { value: boolean }
  isInTable: LateFn
  mentionUi: any
  /** 组织通讯录真人候选。宿主从通讯录接口取人并按文档权限过滤。 */
  mentionPeople?: () => Promise<any[]>
  /** 知识库文档候选（@ 文档 mention）。宿主从知识树 API 取当前项目的文档节点。 */
  mentionDocuments?: () => Promise<any[]>
  /** 多维表格节点 → 文档内嵌 Base 视图块引用参数。 */
  mentionBaseEmbed?: (nodeId: string) => Promise<any | null>
  openTableContextMenu: LateFn
  pastePlainTextMode: { value: boolean }
  shortcutsOpen: { value: boolean }
  slashUi: any
  tableAddColAfter: LateFn
  tableAddColBefore: LateFn
  tableAddRowAfter: LateFn
  tableAddRowBefore: LateFn
  tableCtx: { value: { open: boolean; x: number; y: number } }
  tableMenuOpen: { value: boolean }
  tableOpsSheetOpen: { value: boolean }
  tableQuickOpen: { value: boolean }
  undoPageMargin: LateFn
  undoPageSetup: LateFn
  redoPageSetup: LateFn
  applyFormatPainterIfNeeded: LateFn
  cancelFormatPainter: () => boolean
  initialEditorContent: LateFn
  insertFormula: LateFn
  openFormulaFromChip: LateFn
  openLinkDialog: LateFn
  /** 正文里的链接点击。返回后由编辑器决定打开、确认或拦截。 */
  onEditorLinkClick?: (href: string) => void
  /** 附件芯片：用链接打开预览，不把 data 地址写进文档。 */
  onAttachmentOpen?: (href: string, name: string) => void
  /** 正文右键菜单（飞书式）。返回 true 表示已接管本次右键。 */
  onTextContextMenu?: (event: MouseEvent) => boolean
  openPrintPreview: LateFn
  scheduleHtmlEmit: LateFn
  setHeading: LateFn
  syncSelectedFormFromEditor: LateFn
  toggleShortcutsPanel: LateFn
  props: { placeholder?: string }
  emit: (...args: any[]) => void
  blockMenuOpen: () => { value: boolean }
  findDialogOpen: () => { value: boolean }
  formSelectionTick: () => { value: number }
  pasteFormatMode: () => { value: string }
  selectedFormPos: () => { value: number | null }
  viewMode: () => { value: 'edit' | 'preview' | 'source' }
  closeFindDialog: LateFn
  duplicateCurrentBlock: LateFn
  exportAsMarkdown: LateFn
  imageFilesFromClipboard: LateFn
  insertDroppedBeside: LateFn
  insertUserImages: LateFn
  markdownToHtml: LateFn
  moveCurrentBlock: LateFn
  noteToolbarOrderEdited: LateFn
  openBlockMenuForSelection: LateFn
  openFindDialog: LateFn
  replaceOrInsertDroppedImages: LateFn
  scheduleDocChrome: LateFn
  selectCurrentBlock: LateFn
  setViewMode: LateFn
  syncImageBubbleCaption: LateFn
  /** 同步图片气泡里的裁剪比例与 alt。 */
  syncImageCropState?: LateFn
  toggleOutlinePanel: LateFn
  undoToolbarGroupOrder: LateFn
  suggestingEnabled: () => boolean
  suggestionAuthor: () => { id: string; name: string }
  bumpSuggestions: LateFn
  reapplyTableFilter?: (
    ed: { state: { doc: unknown } },
    transaction: Transaction,
    appended?: readonly Transaction[],
  ) => void
  /** 打开或回填块 ID 后，只同步 lastEmitted 基线，不向父级 emit / 保存。 */
  syncLastEmittedHtml?: (ed: { getHTML: () => string }) => void
  /** 传入 Y.Doc 时启用正文协同；撤销改由 Collaboration 接管。不传则保持单人编辑。 */
  collabDocument?: () => YDoc | null
  /** 已有 Y.Doc / awareness 时接入 CollaborationCaret，展示他人光标与选区。 */
  collabProvider?: () => { awareness: unknown } | null
  collabUser?: () => { name: string; color: string }
}) {
  const {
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
    initialEditorContent,
    insertFormula,
    openFormulaFromChip,
    openLinkDialog,
    openPrintPreview,
    scheduleHtmlEmit,
    setHeading,
    syncSelectedFormFromEditor,
    toggleShortcutsPanel,
    props,
    emit,
  } = deps
  const blockMenuOpen = lateRef(deps.blockMenuOpen)
  const findDialogOpen = lateRef(deps.findDialogOpen)
  const formSelectionTick = lateRef(deps.formSelectionTick)
  const pasteFormatMode = lateRef(deps.pasteFormatMode)
  const selectedFormPos = lateRef(deps.selectedFormPos)
  const viewMode = lateRef(deps.viewMode)
  const closeFindDialog = (...args: any[]) => deps.closeFindDialog(...args)
  const duplicateCurrentBlock = (...args: any[]) => deps.duplicateCurrentBlock(...args)
  const exportAsMarkdown = (...args: any[]) => deps.exportAsMarkdown(...args)
  const imageFilesFromClipboard = (...args: any[]) => deps.imageFilesFromClipboard(...args)
  const insertDroppedBeside = (...args: any[]) => deps.insertDroppedBeside(...args)
  const insertUserImages = (...args: any[]) => deps.insertUserImages(...args)
  const markdownToHtml = (...args: any[]) => deps.markdownToHtml(...args)
  const moveCurrentBlock = (...args: any[]) => deps.moveCurrentBlock(...args)
  const noteToolbarOrderEdited = (...args: any[]) => deps.noteToolbarOrderEdited(...args)
  const openBlockMenuForSelection = (...args: any[]) => deps.openBlockMenuForSelection(...args)
  const openFindDialog = (...args: any[]) => deps.openFindDialog(...args)
  const replaceOrInsertDroppedImages = (...args: any[]) => deps.replaceOrInsertDroppedImages(...args)
  const scheduleDocChrome = (...args: any[]) => deps.scheduleDocChrome(...args)
  const selectCurrentBlock = (...args: any[]) => deps.selectCurrentBlock(...args)
  const setViewMode = (...args: any[]) => deps.setViewMode(...args)
  const syncImageBubbleCaption = (...args: any[]) => deps.syncImageBubbleCaption(...args)
  const toggleOutlinePanel = (...args: any[]) => deps.toggleOutlinePanel(...args)
  const undoToolbarGroupOrder = (...args: any[]) => deps.undoToolbarGroupOrder(...args)
  const mentionPeople = deps.mentionPeople
  const mentionDocuments = deps.mentionDocuments
  const mentionBaseEmbed = deps.mentionBaseEmbed
  let wordPasteHinted = false
  /** ⌘/Ctrl + ⇧ + M 触发的一次性强制 Markdown 粘贴。 */
  let forceMarkdownPaste = false

function qrHref(node: Element | null): string {
  if (!node) return ''
  try {
    const meta = JSON.parse(node.getAttribute('data-qr') || '{}') as { text?: string }
    return String(meta.text || '')
  } catch {
    return ''
  }
}

/**
 * 粘贴 Markdown 后的结构反馈。
 * 让用户确认"这段纯文本真的被当成 Markdown 解析了"，而不是原样落成一行。
 */
function notifyMarkdownParsed(html: string) {
  try {
    const count = (re: RegExp) => (html.match(re) || []).length
    const parts: string[] = []
    const headings = count(/<h[1-6][\s>]/g)
    const lists = count(/<(ul|ol)[\s>]/g)
    const tasks = count(/data-type="taskItem"/g)
    const tables = count(/<table[\s>]/g)
    const quotes = count(/<blockquote[\s>]/g)
    const codes = count(/<pre[\s>]/g)
    if (headings) parts.push(`${headings} 标题`)
    if (lists) parts.push(`${lists} 组列表`)
    if (tasks) parts.push(`${tasks} 任务项`)
    if (tables) parts.push(`${tables} 表格`)
    if (quotes) parts.push(`${quotes} 引用`)
    if (codes) parts.push(`${codes} 代码块`)
    ElMessage.success(`已按 Markdown 解析${parts.length ? `：${parts.join(' · ')}` : ''}`)
  } catch {
    /* ignore */
  }
}

  const collabYDoc = deps.collabDocument?.() ?? null
  const collabProvider = deps.collabProvider?.() ?? null
  const collabUser = deps.collabUser?.() ?? { name: '协作者', color: '#2563eb' }
  // 协同 awareness：块级编辑锁用它广播「我正在编辑哪一块」。
  const collabAwareness = (collabProvider as { awareness?: unknown } | null)?.awareness as
    | Awareness
    | null
  /** 本地当前正在编辑的块 id（光标所在块），用于自锁豁免与锁广播。 */
  let localLockedBlockId: string | null = null
  // 块级编辑锁扩展：raw Plugin 不能直接进 extensions 数组，用 Extension 包一层。
  const CollabBlockLockExtension = collabAwareness
    ? Extension.create({
        name: 'collabBlockLock',
        addProseMirrorPlugins() {
          return [
            collabBlockLockPlugin({
              awareness: collabAwareness as Awareness,
              policy: 'first-wins',
              getLocalBlockId: () => localLockedBlockId,
              onBlocked: (hit) => {
                ElMessage.warning(hit.message || '这一段正在被其他协作者编辑，稍后再试')
              },
            }),
          ]
        },
      })
    : null
/**
 * 扩展清单单独抽出来：创建编辑器之前要��� schema，
 * 用来识别「当前版本不认识的组件」（清单 v5 #1）。
 */
const editorExtensions = [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      // 使用 RteCodeBlockLowlight，避免与 StarterKit 自带 codeBlock 重复注册
      codeBlock: false,
      blockquote: false,
      // 使用 RteHorizontalRule（样式变体），关闭内置
      horizontalRule: false,
      bulletList: {},
      orderedList: {},
      listItem: {},
      // TipTap 3 StarterKit 自带 Link；关掉以免与下方 Link.configure 重复，
      // 否则 data:/blob: 附件链接会被默认协议校验剥掉 href
      link: false,
      // TipTap 3 StarterKit 也自带 Underline；关掉以免与下方 Underline 重复注册
      underline: false,
      // 拖拽图片到同行时更明显的落点指示（飞书式并排）
      dropcursor: { color: '#5b8cff', width: 2 },
      // Collaboration 自带撤销；与 StarterKit 的 UndoRedo 同时开会冲突。
      ...(collabYDoc ? { undoRedo: false as const } : {}),
    }),
    RteUndoGroup,
    Underline,
    Subscript,
    Superscript,
    RteCodeBlockLowlight,
    // Markdown 输入规则（# / - / 1. / [ ] / > / ``` / ---），优先于各扩展内置规则
    RteMarkdownInputRules,
    RteInlineMarkdown,
    RteAutoLink,
    MediaHydrate,
    TextStyle,
    FontSize,
    FontFamily,
    LineHeight,
    LetterSpacing,
    ParagraphAttrs,
    BlockIdentity,
    BlockPermissionGuard,
    RteImeGuard.configure({ swallowDelete: true }),
    RteCompositionGate,
    RteTableEnhance,
    ...(collabYDoc ? [Collaboration.configure({ document: collabYDoc })] : []),
    ...(collabYDoc && collabProvider
      ? [
          CollaborationCaret.configure({
            provider: collabProvider,
            user: collabUser,
          }),
        ]
      : []),
    // 块级编辑锁：别人正在编辑的块，本地输入会被整笔拦下（first-wins）。
    ...(CollabBlockLockExtension ? [CollabBlockLockExtension] : []),
    PageBreak,
    Columns,
    Column,
    ImageGroup,
    Callout,
    Bookmark,
    RteBlockquote,
    EmphasisDot,
    Spoiler,
    AIGenerated,
    ToggleBlock,
    Audio,
    LinkCard,
    Footnote,
    SensitiveHighlight,
    RevisionHighlight,
    // 输入延迟埋点：只观测、不改变编辑行为。
    InputLatency,
    Ruby,
    StatusChip,
    HundredBlock,
    ProgressBar,
    Timeline,
    TimelineItem,
    TabsBlock,
    TabPane,
    MermaidBlock,
    DiagramBlock,
    QueryBlock,
    EchartsBlock,
    CrossRef,
    CanvasEmbed,
    DatabaseBlock,
    BaseEmbed,
    RteUnknownBlock,
    ListStyleAttrs,
    TianziGrid,
    HeadingManualNum,
    LinkButton,
    Color,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({
      types: ['heading', 'paragraph'],
      alignments: ['left', 'center', 'right', 'justify'],
    }),
    Link.configure({
      openOnClick: false,
      // 自动链接交给 RteAutoLink：内置 linkify 会把中文标点吞进 href，
      // 且撤销一次会删掉整条网址，这里换成本项目自带的实现。
      autolink: false,
      // data/blob：本地附件 DataURL / ObjectURL 可作为链接芯片插入
      protocols: ['http', 'https', 'data', 'blob'],
      HTMLAttributes: { class: 'rte-link' },
      isAllowedUri: (url, ctx) => {
        if (!url) return false
        if (/^(data|blob):/i.test(url)) return true
        // 素材库稳定路径，不是磁盘路径，也不是带签名的临时地址
        if (/^\/media\/[0-9a-zA-Z-]+$/.test(url)) return true
        return ctx.defaultValidate(url)
      },
    }),
    RteImage.configure({
      // 块级图片才能在段落之间拖动；拖到另一张图的左右边缘会收成图片组
      inline: false,
      allowBase64: true,
      HTMLAttributes: { class: 'rte-image' },
      // TipTap 内置 ResizableNodeView：悬停/选中显示锚点，拖拽缩放并写入 width/height
      resize: {
        enabled: true,
        // 8 锚点：四角 + 四边中点
        directions: [
          'top-left',
          'top',
          'top-right',
          'left',
          'right',
          'bottom-left',
          'bottom',
          'bottom-right',
        ],
        minWidth: 48,
        minHeight: 48,
        alwaysPreserveAspectRatio: true,
      },
    }),
    Video.configure({
      inline: true,
      HTMLAttributes: { class: 'rte-video' },
      resize: {
        enabled: true,
        directions: [
          'top-left',
          'top',
          'top-right',
          'left',
          'right',
          'bottom-left',
          'bottom',
          'bottom-right',
        ],
        minWidth: 48,
        minHeight: 48,
        alwaysPreserveAspectRatio: true,
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    RteTable.configure({ resizable: true, handleWidth: 8, View: RteTableEnhanceView }),
    TocBlock,
    TableRow,
    RteTableHeader,
    RteTableCell,
    RteHorizontalRule,
    Placeholder.configure({
      placeholder: (args) => rtePlaceholderText(props.placeholder ?? '', args),
      emptyEditorClass: 'is-editor-empty',
      emptyNodeClass: 'is-empty',
      includeChildren: true,
      showOnlyCurrent: true,
      showOnlyWhenEditable: true,
    }),
    Annotation,
    CommentAnchor,
    SuggestionInsert,
    SuggestionDelete,
    SuggestionFormat,
    SuggestionMode.configure({
      enabled: deps.suggestingEnabled,
      author: deps.suggestionAuthor,
    }),
    MathInline,
    MathDisplay,
    DateChip,
    DocTitle,
    FormTextInput,
    FormRadioGroup,
    FormCheckboxGroup,
    FormSelect,
    FormTextarea,
    FormNumberInput,
    FormDateInput,
    FormSwitch,
    FormShowIf,
    SyncBlock,
    createRteMention({
      ui: mentionUi,
      people: mentionPeople,
      documents: mentionDocuments,
      resolveBaseEmbed: mentionBaseEmbed,
    }),
    SlashCommands.configure({
      ui: slashUi,
    }),
].filter((ext): ext is NonNullable<typeof ext> => ext != null)

/**
 * 当前 schema。创建编辑器之前就能拿到节点名，
 * 于是初始 HTML 可以在进入编辑器之前先把「不认识的组件」换成占位块，
 * 不会被 ProseMirror 静默压平成普通段落。
 */
function rteSchema() {
  try {
    return getSchema(editorExtensions as never)
  } catch {
    return null
  }
}

// 扩展数组与 schema 都已就绪，接下来才是 Editor.create（解析 + 渲染）。
markPerfStage('extensionsBuilt')
const editor = useEditor({
  content: collabYDoc ? undefined : rewriteUnknownBlocksForSchema(initialEditorContent(), rteSchema()).html,
  extensions: editorExtensions,
  editorProps: {
    // 光标离视口边缘还有大约四行时就开始滚，避免贴边才猛地跳一下。
    scrollThreshold: 96,
    scrollMargin: 128,
    // scrollIntoView 会连带滚动外层页面。块移动、插图后的定位只滚正文自己的容器。
    handleScrollToSelection(view) {
      try {
        const pos = view.state.selection.from
        const dom = view.domAtPos(pos).node
        const el = dom instanceof HTMLElement ? dom : dom.parentElement
        scrollWithinContainer(el, 'nearest', 'auto', 96)
      } catch {
        /* 位置失效时保持当前滚动 */
      }
      return true
    },
    attributes: {
      class: 'rte-prose',
      spellcheck: 'false', // 运行时由 syncSpellcheckToDom 同步
      // 读屏把 contenteditable 的 div 当普通文本，读不出「这里是可编辑区域」。
      // 显式给 textbox 角色 + 多行 + 可访问名，VoiceOver / NVDA 进文档时才会播报。
      role: 'textbox',
      'aria-multiline': 'true',
      'aria-label': '文档正文',
    },
    transformPastedHTML(html) {
      if (pastePlainTextMode.value) {
        const tmp = document.createElement('div')
        tmp.innerHTML = html
        const plain = tmp.textContent || tmp.innerText || ''
        return escapeHtml(plain).replace(/\n/g, '<br>')
      }
      // Paste cleanup: scripts/styles/handlers + Word/Office 深度清理
      const looksWord =
        /class=("|'|)Mso/i.test(html) ||
        /mso-/i.test(html) ||
        /xmlns:w=/i.test(html) ||
        /<!--\[if/i.test(html)
      if (looksWord && !wordPasteHinted) {
        wordPasteHinted = true
        try {
          ElMessage.info('已自动清理 Word 粘贴中的多余格式')
        } catch {
          /* ignore */
        }
      }
      let cleaned = sanitizePastedHtml(html)
      const ed = editor.value
      if (ed?.isActive('listItem') || ed?.isActive('taskItem')) cleaned = unwrapSinglePastedList(cleaned)
      return absorbPastedFigureCaptions(cleaned)
    },
    handlePaste(_view, event) {
      if (viewMode.value !== 'edit') {
        event.preventDefault()
        return true
      }
      const pastedImages = imageFilesFromClipboard(event.clipboardData)
      const plain = event.clipboardData?.getData('text/plain') || ''
      const html = event.clipboardData?.getData('text/html') || ''
      if (!pasteCarriesText(plain, html)) {
        const images = pastedImages.length ? pastedImages : filesFromImageDataUrls(html)
        if (images.length) {
          event.preventDefault()
          void insertUserImages(images)
          return true
        }
      }
      const volume = pasteVolume(Math.max(plain.length, html.length))
      if (volume === 'reject') {
        event.preventDefault()
        ElMessage.error('粘贴内容过大，请分段粘贴（约 120 万字符以内）')
        return true
      }
      if (volume === 'warn') {
        ElMessage.info('正在粘贴较大内容，编辑器可能短暂无响应')
      }
      /*
       * 代码块粘贴：一律按原文逐字插入。
       * 下面几条（Markdown 模式 / 纯文本模式 / Markdown 智能识别）都会把纯文本
       * 解析成 HTML 再 insertContent，而代码块是 text* 纯文本节点，
       * 块级 HTML 插不进去 —— 表现就是"粘不进去"。
       */
      if (pasteIntoCodeBlock(_view, plain, html)) {
        event.preventDefault()
        return true
      }
      if (plain && plain.includes('\t')) {
        const ed = editor.value
        if (ed && (ed.isActive('tableCell') || ed.isActive('tableHeader')) && pasteTsvIntoTable(ed, plain)) {
          event.preventDefault()
          return true
        }
      }
      if (
        plain &&
        pasteFormatMode.value === 'keep' &&
        looksLikeTsvTable(plain) &&
        !htmlHasTable(html)
      ) {
        event.preventDefault()
        const ed = editor.value
        if (!ed) return true
        ed.chain().focus().insertContent(tsvToTableHtml(plain)).run()
        return true
      }
      if (
        plain &&
        pasteFormatMode.value === 'keep' &&
        looksLikeCsvTable(plain) &&
        !htmlHasTable(html)
      ) {
        event.preventDefault()
        const ed = editor.value
        if (!ed) return true
        ed.chain().focus().insertContent(csvToTableHtml(plain)).run()
        return true
      }
      /*
       * 大厂内容链接（视频号 / 公众号文章 / 飞书文档 …）粘贴成链接卡片。
       * 这些站点禁止第三方 iframe，所以不嵌页面，只插一张可点开原站的卡片，
       * 再异步去服务端抓标题与封面。哔哩哔哩等视频站不在识别范围，行为不变。
       * 剪贴板带 HTML（浏览器复制链接常带一个 <a>）时，只要可见文字就是网址本身也算。
       */
      if (plain && !pastePlainTextMode.value && pasteFormatMode.value !== 'plain' && !forceMarkdownPaste) {
        const platformCard = pastedPlatformLinkCard(plain, html)
        const ed = editor.value
        if (platformCard && ed && ed.state.selection.empty) {
          event.preventDefault()
          const ok = ed
            .chain()
            .focus()
            .insertLinkCard({
              href: platformCard.pageUrl,
              mode: 'card',
              title: platformCard.fallbackTitle,
            })
            .run()
          if (ok) {
            void refreshLinkCard(ed, platformCard.pageUrl)
            return true
          }
        }
      }
      if (plain && isBareHttpUrl(plain) && !html.trim()) {
        event.preventDefault()
        const ed = editor.value
        if (!ed) return true
        const href = normalizeLinkHref(plain)
        if (!ed.state.selection.empty) {
          ed.chain().focus().setLink({ href }).run()
        } else {
          ed.chain()
            .focus()
            .insertContent(
              `<a href="${href.replace(/"/g, '&quot;')}" class="rte-link">${escapeHtml(href)}</a>`,
            )
            .run()
        }
        return true
      }
      // Markdown 强制模式：纯文本一律走 MD→HTML
      if (pasteFormatMode.value === 'markdown' && plain) {
        event.preventDefault()
        const ed = editor.value
        if (!ed) return true
        const normalized = plain.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        const mdHtml = markdownToHtml(normalized)
        ed.chain().focus().insertContent(mdHtml).run()
        notifyMarkdownParsed(mdHtml)
        return true
      }
      // ⌘/Ctrl + ⇧ + M：本次粘贴强制按 Markdown 解析（无视剪贴板里的 HTML）。
      if (forceMarkdownPaste && plain) {
        event.preventDefault()
        const ed = editor.value
        if (!ed) return true
        const normalized = plain.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        const mdHtml = markdownToHtml(normalized)
        ed.chain().focus().insertContent(mdHtml).run()
        notifyMarkdownParsed(mdHtml)
        forceMarkdownPaste = false
        return true
      }
      // 纯文本模式：始终按纯文本插入
      if (pastePlainTextMode.value || pasteFormatMode.value === 'plain') {
        if (plain == null) return false
        event.preventDefault()
        const ed = editor.value
        if (!ed) return true
        const chainCmd = ed.chain().focus()
        if (!ed.state.selection.empty) {
          chainCmd.deleteSelection()
        }
        chainCmd.insertContent(plainTextToPasteContent(plain)).run()
        return true
      }
      /*
       * Markdown 智能粘贴。
       *
       * 以前只要剪贴板里带 HTML（从网页、飞书、Notion 复制都会带），
       * 就一律走富文本，Markdown 源码被原样贴成行文本 —— 这就是「粘贴没解析」。
       * 现在统一交给 decidePasteFormat：纯文本有 Markdown 特征就按 Markdown 解析，
       * 只有当 HTML 里带着图片 / 表格这类 Markdown 表达不了的富结构时才保留富文本。
       */
      const decision = plain ? decidePasteFormat(plain, html) : null
      if (decision?.asMarkdown) {
        event.preventDefault()
        const ed = editor.value
        if (!ed) return true
        const normalized = plain.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        const mdHtml = markdownToHtml(normalized)
        ed.chain().focus().insertContent(mdHtml).run()
        notifyMarkdownParsed(mdHtml)
        return true
      }
      /*
       * 窄口径 Markdown 链接粘贴。
       *
       * 只含 "[文字](地址)" 的纯文本不满足 looksLikeMarkdown（要 2 处特征），
       * 会落到 ProseMirror 默认粘贴；而 Link 扩展自带的粘贴规则会把地址单独
       * 识别成链接，语法被拆成 "[文字](<a>地址</a>)"。这里先把它转成锚点，结构不丢。
       */
      if (plain && !html.trim() && hasMarkdownLinkSyntax(plain)) {
        event.preventDefault()
        const ed = editor.value
        if (!ed) return true
        const normalized = plain.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        ed.chain().focus().insertContent(markdownLinksToHtml(normalized)).run()
        return true
      }
      return false
    },
    handleDrop(view, event) {
      if (!view.editable || viewMode.value !== 'edit') {
        event.preventDefault()
        return true
      }
      const files = imageFilesFromClipboard(event.dataTransfer)
      if (!files.length) return false
      event.preventDefault()
      const edge = imageEdgeAtPoint(view, event.clientX, event.clientY)
      if (edge) {
        event.preventDefault()
        void insertDroppedBeside(edge.imagePos, edge.side, files)
        return true
      }
      const coords = view.posAtCoords({ left: event.clientX, top: event.clientY })
      const onImage = (event.target as HTMLElement | null)?.closest?.(
        '[data-resize-container][data-node="image"], img.rte-image',
      )
      if (onImage && files.length === 1) {
        void replaceOrInsertDroppedImages(view, files, coords?.pos)
      } else {
        void insertUserImages(files, coords?.pos)
      }
      return true
    },
    handleClick(view, _pos, event) {
      const target = event.target as HTMLElement | null
      const retry = target?.closest?.('[data-link-retry]')
      if (retry) {
        event.preventDefault()
        const card = retry.closest('[data-type="link-card"]') as HTMLElement | null
        const href = card?.getAttribute('data-href') || ''
        const ed = editor.value
        if (card && href && ed) {
          // 点的是哪张卡片就刷新哪张，同一链接有多张卡片时不会改错。
          const at = linkCardPosFromDom(view, card)
          // 正在获取中：忽略重复点击。
          if (at >= 0 && isLinkCardRetrying(ed, at)) return true
          const done = at >= 0 ? refreshLinkCard(ed, href, at) : refreshLinkCard(ed, href)
          void done.then((status) => {
            if (status === 'failed') ElMessage.warning('这次没有取到网页标题，可以稍后再试')
          })
        }
        return true
      }
      if (event.altKey && target) {
        const ed = editor.value
        const qr = target.closest('img[data-qr]')
        const card = target.closest('[data-type="link-card"]')
        if (ed && (qr || card)) {
          const href = card?.getAttribute('data-href') || qrHref(qr)
          if (href) {
            let found: number | null = null
            ed.state.doc.descendants((node, pos) => {
              if (found != null) return false
              if (qr && node.type.name === 'linkCard' && String(node.attrs.href || '') === href) {
                found = pos
                return false
              }
              if (card && node.type.name === 'image') {
                try {
                  const meta = JSON.parse(String(node.attrs.qrMeta || '{}')) as { text?: string }
                  if (meta.text === href) {
                    found = pos
                    return false
                  }
                } catch {
                  /* 没有二维码数据 */
                }
              }
              return true
            })
            if (found != null) {
              event.preventDefault()
              jumpToPos(ed, found)
              return true
            }
          }
        }
      }
      const math = target?.closest?.(
        '[data-type="math-inline"], [data-type="math-display"], .rte-math',
      ) as HTMLElement | null
      if (math) {
        event.preventDefault()
        openFormulaFromChip(math)
        return true
      }
      const dbOpen = readDatabaseBlockOpenTarget(target)
      if (dbOpen) {
        event.preventDefault()
        target?.dispatchEvent?.(
          new CustomEvent('rte-open-database-block', { bubbles: true, detail: dbOpen }),
        )
        return true
      }
      const xref = target?.closest?.('[data-type="cross-ref"]') as HTMLElement | null
      if (xref) {
        const ed = editor.value
        if (!ed) return true
        const pos = findCrossRefPos(
          ed.state.doc,
          xref.getAttribute('data-target') || '',
          xref.getAttribute('data-label') || xref.textContent || '',
        )
        if (pos != null) {
          event.preventDefault()
          jumpToPos(ed, pos)
        }
        return true
      }
      const ann = target?.closest?.('[data-annotation]') as HTMLElement | null
      if (ann) {
        const href = ann.getAttribute('data-href')?.trim()
        if (!href) return false
        event.preventDefault()
        deps.onEditorLinkClick?.(href)
        return true
      }
      const attach = target?.closest?.('a[href]') as HTMLAnchorElement | null
      if (attach && isAttachmentAnchor(attach.getAttribute('href') || '', attach.textContent || '', attach.className || '')) {
        const href = attach.getAttribute('href')?.trim() || ''
        event.preventDefault()
        const name = (attach.getAttribute('title') || attach.textContent || '').replace(/^📎\s*/, '').trim()
        deps.onAttachmentOpen?.(href, name)
        return true
      }
      const anchor = target?.closest?.('a[href]') as HTMLElement | null
      if (!anchor || viewMode.value === 'edit') return false
      const href = anchor.getAttribute('href')?.trim()
      if (!href) return false
      event.preventDefault()
      deps.onEditorLinkClick?.(href)
      return true
    },
    handleDOMEvents: {
      /*
       * 编辑态双击链接 = 打开链接。
       *
       * 为什么放在 DOM 事件而不是 handleClick：
       * 单击要留给"选中文字 / 唤出链接气泡"，只有第二次点击才是"我要打开"。
       * 打开动作统一走 deps.onEditorLinkClick（宿主侧 requestOpenHref），
       * 复用既有的外链确认、危险协议拦截与审计记录，
       * 不在这里另起一套 window.open，避免绕开安全策略。
       */
      dblclick: (_view, event) => {
        // 预览态单击已经会打开，双击会重复打开，这里不插手。
        if (viewMode.value !== 'edit') return false
        return handleLinkDoubleClick(event as MouseEvent, {
          onOpen: (href) => deps.onEditorLinkClick?.(href),
          onAttachmentOpen: (href, name) => deps.onAttachmentOpen?.(href, name),
        })
      },
      contextmenu: (_view, event) => {
        const target = event.target as HTMLElement | null
        if (target?.closest?.('td, th, table, .tableWrapper')) {
          event.preventDefault()
          openTableContextMenu(event)
          return true
        }
        // 正文右键：飞书式菜单（剪切/复制/粘贴 + 格式 + 评论）。
        if (deps.onTextContextMenu?.(event as MouseEvent)) {
          event.preventDefault()
          return true
        }
        return false
      },
      mousedown: (_view, event) => {
        // 左键点编辑区时收起表格菜单；右键留给 contextmenu
        if (event.button === 2) return false
        if (tableMenuOpen.value || tableQuickOpen.value) closeTableMenu()
        if (tableOpsSheetOpen.value) tableOpsSheetOpen.value = false
        if (tableCtx.value.open) closeTableCtx()
        return false
      },
    },
    handleKeyDown(view, event) {
      if (shortcutBlockedByIme(event)) return false
      /*
       * ⌘/Ctrl + Enter：打开光标所在的链接。
       * 这是双击打开的键盘等价操作 —— 同一个动作两种输入方式，
       * 不用鼠标也能打开，同时不占用普通 Enter 的换行语义。
       */
      if (
        event.key === 'Enter' &&
        (event.metaKey || event.ctrlKey) &&
        !event.shiftKey &&
        !event.altKey &&
        viewMode.value === 'edit'
      ) {
        const ed = editor.value
        if (!ed) return false
        const href = linkHrefAtSelection(ed)
        if (!href) return false
        event.preventDefault()
        deps.onEditorLinkClick?.(href)
        return true
      }
      if (
        event.key === 'End' &&
        !event.shiftKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        syncCaretWhenEndIsNoop(view)
      ) {
        event.preventDefault()
        return true
      }
      if (event.key === 'Escape' && blockMenuOpen.value) {
        event.preventDefault()
        blockMenuOpen.value = false
        return true
      }
      if (event.key === 'Escape' && deps.cancelFormatPainter()) {
        event.preventDefault()
        return true
      }
      if (event.key === 'Escape' && findDialogOpen.value) {
        event.preventDefault()
        closeFindDialog()
        return true
      }
      // Extra shortcuts (StarterKit already covers Mod-b/i etc.)
      if (
        event.altKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.shiftKey &&
        (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      ) {
        const tableEditor = editor.value
        if (tableEditor?.isActive('table')) {
          const dir = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1
          const moved =
            event.key === 'ArrowLeft' || event.key === 'ArrowRight'
              ? moveTableColumn(tableEditor, dir)
              : moveTableRow(tableEditor, dir)
          if (moved) {
            event.preventDefault()
            return true
          }
        }
      }
      const mod = event.metaKey || event.ctrlKey
      if (!mod) return false
      const ed = editor.value
      if (!ed) return false
      const key = event.key.toLowerCase()
      /*
       * ⌘/Ctrl + ⇧ + M：下一次粘贴强制按 Markdown 解析。
       * 剪贴板里既带纯文本又带 HTML 时（从网页、飞书、Notion 复制即是），
       * 用这个快捷键可以无视 HTML，明确把 Markdown 源码解析成结构化内容。
       */
      if (key === 'm' && event.shiftKey && !event.altKey && viewMode.value === 'edit') {
        event.preventDefault()
        forceMarkdownPaste = true
        ElMessage.info('下一次粘贴将按 Markdown 解析')
        return true
      }
      if (
        viewMode.value !== 'edit' &&
        !previewShortcutAllowed({ key, alt: event.altKey, shift: event.shiftKey })
      ) {
        event.preventDefault()
        return true
      }
      if (key === 'z' && event.shiftKey && !event.altKey && redoPageSetup()) {
        event.preventDefault()
        return true
      }
      if (key === 'z' && !event.shiftKey && !event.altKey && (undoPageSetup() || undoPageMargin() || undoToolbarGroupOrder())) {
        event.preventDefault()
        return true
      }
      if (key === 'arrowup' && event.altKey && !event.shiftKey) {
        event.preventDefault()
        const { from } = ed.state.selection
        let headingPos: number | null = null
        ed.state.doc.descendants((node, pos) => {
          if (node.type.name === 'heading' && pos <= from) headingPos = pos
        })
        if (headingPos != null) ed.chain().focus().setTextSelection(headingPos + 1).run()
        return true
      }
      if (key === '/' && !event.altKey && !event.shiftKey) {
        event.preventDefault()
        const willOpen = !shortcutsOpen.value
        toggleShortcutsPanel()
        if (willOpen) {
          void nextTick(() => {
            const panel = document.querySelector('.rte-shortcuts-panel') as HTMLElement | null
            panel?.focus()
          })
        }
        return true
      }
      if (key === 'u') {
        event.preventDefault()
        ed.chain().focus().toggleUnderline().run()
        return true
      }
      if (key === 'k') {
        event.preventDefault()
        openLinkDialog()
        return true
      }
      if (key === 'e' && event.shiftKey) {
        event.preventDefault()
        ed.chain().focus().toggleCodeBlock().run()
        return true
      }
      if (key === 'f') {
        event.preventDefault()
        openFindDialog()
        return true
      }
      // 段落样式：Ctrl/⌘+Alt+1…6 → 标题；Ctrl/⌘+Alt+0 → 正文
      if (event.altKey && !event.shiftKey) {
        if (key === 'o') {
          event.preventDefault()
          toggleOutlinePanel()
          return true
        }
        if (key === 'm') {
          event.preventDefault()
          insertFormula()
          return true
        }
        if (key === 'e') {
          event.preventDefault()
          exportAsMarkdown()
          return true
        }
        if (key === 'p') {
          event.preventDefault()
          openPrintPreview()
          return true
        }
        if (key === '\\' || key === '|') {
          event.preventDefault()
          setViewMode(togglePreviewMode(viewMode.value))
          return true
        }
        if (key === 'h') {
          event.preventDefault()
          if (ed.isActive('highlight')) ed.chain().focus().unsetHighlight().run()
          else ed.chain().focus().setHighlight({ color: FEISHU_HIGHLIGHT_COLORS[0] }).run()
          return true
        }
        if (key === '.' || key === 'enter') {
          event.preventDefault()
          openBlockMenuForSelection()
          return true
        }
        if (key === '0') {
          event.preventDefault()
          setHeading(0)
          return true
        }
        if (key >= '1' && key <= '6') {
          event.preventDefault()
          setHeading(Number(key) as 1 | 2 | 3 | 4 | 5 | 6)
          return true
        }
      }
      // 表格快捷：Ctrl/⌘+Alt+方向 — 在旁插入行/列
      if (event.altKey && isInTable()) {
        if (key === 'arrowup') {
          event.preventDefault()
          tableAddRowBefore()
          return true
        }
        if (key === 'arrowdown') {
          event.preventDefault()
          tableAddRowAfter()
          return true
        }
        if (key === 'arrowleft') {
          event.preventDefault()
          tableAddColBefore()
          return true
        }
        if (key === 'arrowright') {
          event.preventDefault()
          tableAddColAfter()
          return true
        }
      }
      if (event.shiftKey && !event.altKey) {
        // 与飞书文档接近：Shift+X 删除线，Shift+9 引用（Shift+S 仍由 StarterKit 处理）
        if (key === 'x') {
          event.preventDefault()
          ed.chain().focus().toggleStrike().run()
          return true
        }
        if (key === '9') {
          event.preventDefault()
          ed.chain().focus().toggleBlockquote().run()
          return true
        }
      }
      if (event.altKey && !event.shiftKey && key === '9') {
        event.preventDefault()
        ed.chain().focus().toggleTaskList().run()
        return true
      }
      if ((key === '\\' || key === '|') && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        clearEditorFormat(ed)
        return true
      }
      if (event.shiftKey) {
        if (key === 'd') {
          event.preventDefault()
          duplicateCurrentBlock()
          return true
        }
        if (key === 'arrowup') {
          event.preventDefault()
          moveCurrentBlock(-1)
          return true
        }
        if (key === 'arrowdown') {
          event.preventDefault()
          moveCurrentBlock(1)
          return true
        }
        if (key === '\\' || key === '|') {
          event.preventDefault()
          selectCurrentBlock()
          return true
        }
      }
      return false
    },
  },
  onCreate: ({ editor: ed }) => {
    // 编辑器实例已建好：初始内容解析 + 首次渲染都完成了。
    markPerfStage('editorCreated')
    // 装上事务兜底：插件在 appendTransaction 里抛错时，用户输入 / 删除不会被整笔丢弃。
    installTransactionFallback()
    // 协同文档若还没有片段，把当前 HTML 写入 Y.Doc，并回填 data-block-id。
    if (collabYDoc && collabYDoc.getXmlFragment('default').length === 0) {
      const initial = initialEditorContent()
      if (typeof initial === 'string' && initial.trim()) {
        ed.commands.setContent(rewriteUnknownBlocksForSchema(initial, ed.schema).html)
      }
    }
    // 块身份回填由 BlockIdentity 插件自己的 view() 钩子负责（同样在打开时跑一次），
    // 这里不再重复调用 —— 两处都做等于把「全篇扫 + 逐块补 ID」付两遍。
    deps.syncLastEmittedHtml?.(ed)
    // 收尾维护完成：到这里用户可以正常编辑了。
    markPerfStage('editorSettled')
    editorReady.value = true
  },
  onUpdate: ({ editor: ed }) => {
    noteToolbarOrderEdited()
    // 组字期间不序列化、不扫修订：getHTML 和整篇扫描会把候选词卡在半上屏。
    if (editorIsComposing(ed.state)) return
    scheduleHtmlEmit(ed)
    scheduleDocChrome()
    deps.bumpSuggestions()
  },
  onFocus: () => emit('focus'),
  onBlur: ({ editor: ed }) => {
    scheduleHtmlEmit(ed, true)
    emit('blur')
  },
  onSelectionUpdate: ({ editor: ed }) => {
    if (!editorIsComposing(ed.state)) {
      syncSelectedFormFromEditor(ed)
      applyFormatPainterIfNeeded(ed)
      syncImageBubbleCaption()
      deps.syncImageCropState?.()
      deps.bumpSuggestions()
    }
    // 协同块锁：把「我现在编辑哪一块」广播出去，别人就不会同时改同一块。
    if (collabAwareness) {
      const blockId = blockIdAt(ed.state.doc, ed.state.selection.from)
      if (blockId !== localLockedBlockId) {
        localLockedBlockId = blockId
        publishBlockLockFor(collabAwareness, blockId, collabUser)
      }
    }
  },
  onTransaction: ({ editor: ed, transaction, appendedTransactions }) => {
    const compositionFlush = transaction.getMeta(RTE_COMPOSITION_FLUSH) === true
    if (editorIsComposing(ed.state) && !compositionFlush) return
    if (compositionFlush) {
      scheduleHtmlEmit(ed)
      scheduleDocChrome()
      deps.bumpSuggestions()
    }
    if (selectedFormPos.value != null) formSelectionTick.value += 1
    syncSelectedFormFromEditor(ed)
    deps.reapplyTableFilter?.(ed, transaction, appendedTransactions)
  },
})
  return editor
}
