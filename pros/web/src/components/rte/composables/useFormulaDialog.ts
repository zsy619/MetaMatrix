/**
 * 插入公式（符号面板、实时预览、TeX 校验、写入正文）。
 *
 * 从 `RichTextEditor.vue` 搬出来的整块（原本 5776–6074 行区间内属于公式的部分）。
 * 行为一个字没改，只是换了个文件住。
 *
 * **没有搬走的**（它们被注释对话框等共用，留在根组件）：
 * `focusOpenDialog` / `noteDialogOpened` / `noteDialogClosed`、`useOverlayStack`、
 * `insertDateChip`（日期插入，与公式无关）。
 *
 * 依赖注入方式与其它 composable 一致：编辑器、对话框焦点管理、关闭「更多」菜单、
 * 遮罩关闭判定都由调用方传入。
 */
import { computed, ref, type Ref } from 'vue'
import type { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { ensureFormulaTexIssue, formulaTexIssue, renderKatex } from '../../../extensions/math'
import { ensureKatex, getKatex, onKatexReady } from '../../../extensions/katexLoader'

export type FormulaMode = 'inline' | 'display'

/** 公式符号面板的分组（纯数据）。 */
export const FORMULA_SYMBOL_GROUPS: { title: string; items: { label: string; tex: string }[] }[] = [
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

export function useFormulaDialog(deps: {
  editor: Ref<Editor | undefined>
  /** 对话框打开后的焦点处理（由调用方提供，与注释对话框共用）。 */
  noteDialogOpened: () => void
  /** 对话框关闭后的焦点归还（由调用方提供，与注释对话框共用）。 */
  noteDialogClosed: () => void
  /** 关掉「更多」工具菜单。 */
  closeMore: () => void
  /** 遮罩点击是否应当关闭对话框（带脏值保护）。 */
  maskShouldDismiss: (state: { dirty: boolean; filePickActive: boolean }) => boolean
}) {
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

  function openFormulaDialog() {
    resetFormulaDialog()
    formulaDialogOpen.value = true
    deps.closeMore()
    deps.noteDialogOpened()
    // 面板打开就预热 katex，避免首次预览空白。
    void ensureKatex().catch(() => undefined)
  }

  function closeFormulaDialog() {
    formulaDialogOpen.value = false
    resetFormulaDialog()
    deps.noteDialogClosed()
  }

  function onFormulaMask() {
    const dirty = formulaTex.value.trim() !== formulaBaseline.value.trim()
    if (!deps.maskShouldDismiss({ dirty, filePickActive: false })) return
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
    const ed = deps.editor.value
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
    deps.noteDialogOpened()
  }

  async function confirmInsertFormula() {
    const ed = deps.editor.value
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

  return {
    FORMULA_SYMBOL_GROUPS,
    formulaDialogOpen,
    formulaMode,
    formulaTex,
    formulaBaseline,
    formulaError,
    formulaPreviewExpanded,
    formulaTexareaRef,
    formulaPreviewHtml,
    resetFormulaDialog,
    openFormulaDialog,
    closeFormulaDialog,
    onFormulaMask,
    setFormulaMode,
    insertFormulaSymbol,
    insertFormula,
    openFormulaFromChip,
    confirmInsertFormula,
  }
}
