/**
 * 文档字数 / 篇幅统计（底栏字数面板、导出菜单的篇幅预估）。
 *
 * 为什么要独立成 composable：
 * - `getText()` 会序列化整篇正文，不能跟在每次击键后面做，所以统计统一
 *   延迟到「停手约 280ms」之后再算。
 * - 正则与中英文分词放到 Worker（`rteWordStatsClient`），主线程只做一次
 *   `getText()`；Worker 不可用时自动回落同步计算，口径一致。
 * - 统计只认最后一次请求（序号守卫），长文档下旧结果不会覆盖新结果。
 *
 * 抽出来之后 `RichTextEditor.vue` 不再持有这套状态与调度逻辑。
 */
import { computed, onBeforeUnmount, reactive, ref, watch, type Ref } from 'vue'
import type { Editor } from '@tiptap/core'
import type { EditorState } from '@tiptap/pm/state'
import { editorIsComposing } from '../../../extensions/rteTypingFastPath'
import { countWordParts, countWords, extraWordParts } from '../../../utils/rteContent'
import { createWordStatsClient, type WordStatsExtra } from '../../../utils/rteWordStatsClient'

/** 停手多久后统计一次（毫秒）。 */
const STATS_DEBOUNCE_MS = 280

export interface DocWordStats {
  /** 全文字符数（不含空白）。 */
  charCount: Ref<number>
  /** 中英分计 + 图片数。 */
  wordParts: Ref<{ cn: number; en: number; total: number; images: number }>
  /** 字数合计（中文按字、英文按词）。 */
  wordCount: Ref<number>
  /** 表格数量。 */
  tableCount: Ref<number>
  /** 段落 / 行 / 中英分计 / 标题数（Worker 侧算）。 */
  docExtraStats: Ref<WordStatsExtra>
  /** 预计阅读时长（分钟，按 400 字/分钟）。 */
  readingMinutes: Ref<number>
  /** 当前选区的字数（选中才有值）。 */
  selectionStats: Ref<{ chars: number; words: number; hasSelection: boolean }>
  /** 立刻重算一次（例如切换文档后）。 */
  refresh: () => Promise<void>
}

export function useDocWordStats(editor: Ref<Editor | undefined | null>): DocWordStats {
  const liveCharCount = ref(0)
  const liveTableCount = ref(0)
  const liveWordParts = reactive({ cn: 0, en: 0, total: 0, images: 0 })
  const charCount = computed(() => liveCharCount.value)
  const wordParts = computed(() => liveWordParts)
  const wordCount = computed(() => wordParts.value.total)
  const tableCount = computed(() => liveTableCount.value)

  /** 中文阅读约 400 字/分钟。 */
  const readingMinutes = computed(() => {
    const n = charCount.value
    if (n <= 0) return 0
    return Math.max(1, Math.ceil(n / 400))
  })

  /** 段落 / 行 / 中英分计（企业级字数面板扩展）。 */
  const docExtraStatsState = reactive<WordStatsExtra>({
    paragraphs: 0,
    lines: 0,
    cjk: 0,
    asciiWords: 0,
    headings: 0,
  })
  const docExtraStats = computed(() => docExtraStatsState)

  /**
   * 选区变化计数。
   * ProseMirror 的 selection 不是响应式对象，光靠 computed 读它拿不到更新，
   * 这里用 selectionUpdate 事件打一个版本号，选区字数才能跟着光标实时变化。
   */
  const selectionVersion = ref(0)

  /** 选区字数（选中才统计；无选中时全 0）。 */
  const selectionStats = computed(() => {
    void selectionVersion.value
    void editor.value?.state.selection
    const ed = editor.value
    if (!ed) return { chars: 0, words: 0, hasSelection: false }
    const { from, to, empty } = ed.state.selection
    if (empty) return { chars: 0, words: 0, hasSelection: false }
    const raw = ed.state.doc.textBetween(from, to, '\n', '\n')
    const chars = Array.from(raw.replace(/\s/g, '')).length
    return { chars, words: countWords(raw), hasSelection: true }
  })

  const wordStatsClient = createWordStatsClient()
  /** 统计请求序号：只认最后一次结果。 */
  let wordStatsSeq = 0
  /** 连续击键只保留最后一次统计，避免 getText 堵在输入这一帧。 */
  let docStatsTimer: ReturnType<typeof setTimeout> | null = null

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

  function scheduleDocExtraStats(ed: { state: EditorState; isDestroyed?: boolean }) {
    if (ed.isDestroyed) return
    if (editorIsComposing(ed.state)) return
    if (docStatsTimer != null) clearTimeout(docStatsTimer)
    docStatsTimer = setTimeout(() => {
      docStatsTimer = null
      void refreshDocExtraStats()
    }, STATS_DEBOUNCE_MS)
  }

  watch(
    editor,
    (ed, _prev, onCleanup) => {
      if (!ed) return
      const onUpdate = () => scheduleDocExtraStats(ed)
      const onSelectionUpdate = () => {
        selectionVersion.value += 1
      }
      ed.on('update', onUpdate)
      ed.on('selectionUpdate', onSelectionUpdate)
      const onComposeEnd = () => scheduleDocExtraStats(ed)
      ed.view?.dom?.addEventListener('compositionend', onComposeEnd)
      onCleanup(() => {
        ed.off('update', onUpdate)
        ed.off('selectionUpdate', onSelectionUpdate)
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

  return {
    charCount,
    wordParts,
    wordCount,
    tableCount,
    docExtraStats,
    readingMinutes,
    selectionStats,
    refresh: refreshDocExtraStats,
  }
}
