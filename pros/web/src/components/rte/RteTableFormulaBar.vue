<script setup lang="ts">
/**
 * 表格公式栏（类飞书 / Excel）。
 *
 * 选中表格单元格时出现：显示单元格地址 + 单元格原始公式/值，可直接编辑；
 * 回车后回写到单元格并重算整张表；公式非法或循环引用时显示 #VALUE! / #REF! 等错误码。
 */
import { computed, onBeforeUnmount, ref, toRaw, watch } from 'vue'
import type { Editor } from '@tiptap/core'
import {
  applyCellInput,
  cellDisplayText,
  cellFormulaText,
  findSelectedCell,
  formulaScopeFor,
  tableGrid,
  type TableCellLocation,
} from '../../utils/rteTableFormulaOps'
import { evaluateFormula, formulaReferences, isFormulaCell } from '../../utils/rteTableFormula'
import { describeFormulaError } from '../../utils/rteFormulaErrorText'
import { debugFormula } from '../../utils/rteFormulaDebug'
import { tableNameMap } from '../../utils/rteTableNamedRange'
import {
  applyFormulaFunction,
  formulaSuggestPrefix,
  matchFormulaFunctions,
  type FormulaFunction,
} from '../../utils/rteFormulaSuggest'
import {
  BAR_FALLBACK_HEIGHT,
  placeFormulaBar,
  resolveTableElement,
} from '../../utils/rteFormulaBarPosition'

const props = defineProps<{ editor?: Editor; readonly?: boolean }>()

/**
 * 原始编辑器实例。
 *
 * props 可能是 Vue 的 reactive 代理；一旦代理了 ProseMirror 的 doc / schema，
 * 新建的事务与真实 state 的 doc 就不一致，dispatch 会抛
 * "Applying a mismatched transaction"。这里统一取 raw 实例。
 */
const rawEditor = computed<Editor | undefined>(() => {
  const ed = props.editor
  return ed ? (toRaw(ed) as Editor) : undefined
})

/** 选区/内容变化时自增，触发重新计算。 */
const version = ref(0)

function bump() {
  version.value += 1
}

watch(
  rawEditor,
  (ed, old) => {
    if (old) {
      old.off('selectionUpdate', bump)
      old.off('update', bump)
    }
    if (ed) {
      ed.on('selectionUpdate', bump)
      ed.on('update', bump)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  const ed = rawEditor.value
  if (!ed) return
  ed.off('selectionUpdate', bump)
  ed.off('update', bump)
})

/** 当前选中的单元格。 */
const active = computed(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return null
  return findSelectedCell(ed.state)
})

const visible = computed(() => !!active.value && !props.readonly)

/** 单元格地址，如 B3。 */
const address = computed(() => active.value?.address ?? '')

/** 公式栏里的原始内容：公式原文优先，否则是显示文本。 */
const source = computed(() => {
  const cell = active.value?.cell
  if (!cell) return ''
  return cellFormulaText(cell) || cellDisplayText(cell)
})

/** 公式栏里的计算结果（错误时是错误码）。 */
const result = computed(() => {
  const loc = active.value
  if (!loc) return { value: '', error: null as string | null, hint: null, detail: null }
  const formula = cellFormulaText(loc.cell)
  if (!isFormulaCell(formula)) {
    return { value: cellDisplayText(loc.cell), error: null, hint: null, detail: null }
  }
  const grid = tableGrid(loc.table)
  const ed = rawEditor.value
  const scope = ed ? formulaScopeFor(ed.state.doc, loc.table) ?? undefined : undefined
  const evaluated = evaluateFormula(
    formula,
    grid,
    loc.rowIndex,
    loc.colIndex,
    tableNameMap(loc.table),
    scope,
  )
  return evaluated.ok
    ? { value: evaluated.value, error: null, hint: null }
    : {
        value: '',
        error: evaluated.error,
        // 机器码看不懂：补一句人话 + 可疑位置。
        hint: describeFormulaError(formula, evaluated.error)?.title ?? null,
        detail: describeFormulaError(formula, evaluated.error)?.detail ?? null,
      }
})

/** 调试面板开关。 */
const debugOpen = ref(false)

/** 调试报告：依赖、每个依赖的当前值、循环路径。 */
const debugReport = computed(() => {
  const loc = active.value
  if (!loc) return null
  const formula = cellFormulaText(loc.cell)
  if (!isFormulaCell(formula)) return null
  const ed = rawEditor.value
  const scope = ed ? formulaScopeFor(ed.state.doc, loc.table) ?? undefined : undefined
  return debugFormula(
    formula,
    tableGrid(loc.table),
    loc.rowIndex,
    loc.colIndex,
    tableNameMap(loc.table),
    scope,
  )
})

/** 输入框里的草稿。 */
const draft = ref('')
const refsText = computed(() => {
  const list = formulaReferences(draft.value)
  return list.length ? `引用 ${list.join('、')}` : ''
})
const editing = ref(false)
/** 开始输入时的格子。光标移走后再写入，避免写到新选中的格子。 */
let editingAt: TableCellLocation | null = null
let skipBlur = false

watch(
  () => [address.value, source.value] as const,
  () => {
    if (!editing.value) draft.value = source.value
  },
  { immediate: true },
)

watch(address, (next, prev) => {
  if (!editing.value || !prev || next === prev) return
  commitDraft()
})

/** 回写公式并重算。只在回车、应用或离开输入框时写入，输入过程中不提前落盘。 */
function commitDraft() {
  const ed = rawEditor.value
  const loc = editingAt || active.value
  editingAt = null
  editing.value = false
  if (!ed || !loc) return
  applyCellInput(ed, loc, draft.value)
  bump()
}

function apply() {
  commitDraft()
}

function onInput(event: Event) {
  const value = (event.target as HTMLInputElement).value
  if (!editing.value) editingAt = active.value
  editing.value = true
  draft.value = value
  suggestDismissed.value = false
}

/* ---------- 函数提示（清单 25） ---------- */

/** Esc 关掉提示后不再自动弹回来，用户继续打字才重新打开。 */
const suggestDismissed = ref(false)

/** 当前输入该提示哪个函数；null = 不提示（正在写参数 / 不是公式）。 */
const suggestPrefix = computed(() => (editing.value ? formulaSuggestPrefix(draft.value) : null))

/** 候选函数列表。 */
const suggestions = computed<FormulaFunction[]>(() => {
  const prefix = suggestPrefix.value
  if (prefix === null || suggestDismissed.value) return []
  return matchFormulaFunctions(prefix).slice(0, 40)
})

/** 高亮的候选项。 */
const suggestIndex = ref(0)

watch(suggestions, () => {
  suggestIndex.value = 0
})

/** 插入选中的函数：替换掉正在敲的函数名，并补上左括号。 */
function insertSuggestion(fn: FormulaFunction) {
  draft.value = applyFormulaFunction(draft.value, fn)
  editing.value = true
  suggestDismissed.value = true
  bump()
}

/**
 * 公式栏键盘：
 * - ↑↓ 在候选里移动，Enter 插入候选，Esc 先关候选再放弃编辑；
 * - 没有候选时，Enter 仍然是「写入并重算」。
 */
function onKeydown(event: KeyboardEvent) {
  const list = suggestions.value
  // 键名统一小写：浏览器给 'Enter'，测试与部分环境给 'enter' / 'esc'。
  const key = String(event.key || '').toLowerCase()
  if (key === 'arrowdown' && list.length) {
    event.preventDefault()
    suggestIndex.value = (suggestIndex.value + 1) % list.length
    return
  }
  if (key === 'arrowup' && list.length) {
    event.preventDefault()
    suggestIndex.value = (suggestIndex.value - 1 + list.length) % list.length
    return
  }
  if (key === 'enter') {
    event.preventDefault()
    if (list.length) {
      insertSuggestion(list[suggestIndex.value]!)
      return
    }
    apply()
    return
  }
  if (key === 'escape' || key === 'esc') {
    event.preventDefault()
    if (list.length) {
      suggestDismissed.value = true
      return
    }
    onEscape()
  }
}

function onBlur() {
  if (skipBlur) {
    skipBlur = false
    return
  }
  if (!editing.value) return
  commitDraft()
}

function onEscape() {
  skipBlur = true
  editing.value = false
  editingAt = null
  draft.value = source.value
}

/** 公式栏根元素，用来量真实宽高。 */
const barEl = ref<HTMLElement | null>(null)

/** 公式栏浮在表格上方（或下方）；拿不到位置时退化为画布左上角。 */
const barStyle = computed(() => {
  version.value
  const ed = rawEditor.value
  const loc = active.value
  if (!ed || !loc) return {}
  const canvas = ed.view.dom.closest?.('.rte-canvas') as HTMLElement | null
  if (!canvas) return {}
  const tableEl = resolveTableElement(ed, loc.tablePos)
  if (!tableEl) return {}
  const canvasRect = canvas.getBoundingClientRect()
  const tableRect = tableEl.getBoundingClientRect()
  if (!tableRect.width && !tableRect.height) return { top: '0px', left: '0px' }
  const toolbar = canvas.closest('.rte-root')?.querySelector('.rte-toolbar') as HTMLElement | null
  const toolbarBottom = toolbar ? toolbar.getBoundingClientRect().bottom : 0
  const safeTop = Math.max(0, toolbarBottom)
  const bar = {
    width: barEl.value?.offsetWidth || 0,
    height: barEl.value?.offsetHeight || BAR_FALLBACK_HEIGHT,
  }
  const pos = placeFormulaBar(
    tableRect,
    bar,
    { width: window.innerWidth, height: window.innerHeight },
    safeTop,
  )
  const top = pos.top - canvasRect.top - canvas.clientTop + canvas.scrollTop
  const left = pos.left - canvasRect.left - canvas.clientLeft + canvas.scrollLeft
  return {
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
  }
})

/** 滚动 / 缩放时跟随表格。 */
function onViewportChange() {
  if (active.value) bump()
}
if (typeof window !== 'undefined') {
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
}
onBeforeUnmount(() => {
  if (typeof window === 'undefined') return
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
})

/** 首次出现时量到真实尺寸后再算一次。 */
watch(barEl, (el) => {
  if (el) bump()
})
</script>

<template>
  <div
    v-if="visible"
    ref="barEl"
    class="rte-formula-bar"
    :style="barStyle"
    role="group"
    aria-label="表格公式栏"
    @mousedown.stop
    @click.stop
  >
    <span class="rte-formula-address" aria-label="单元格地址" :title="'当前单元格 ' + address">{{ address }}</span>
    <span class="rte-formula-sign" aria-hidden="true">=</span>
    <span class="rte-formula-field">
      <input
        class="rte-formula-input"
        type="text"
        :value="draft"
        placeholder="输入公式，如 =SUM(A1:B3)"
        title="公式写在等号后面。Enter 写入并重算，Esc 放弃"
        aria-label="单元格公式"
        @input="onInput"
        @blur="onBlur"
        @keydown="onKeydown"
      />
      <div
        v-if="suggestions.length"
        class="rte-formula-suggest"
        role="listbox"
        aria-label="公式函数提示"
      >
        <button
          v-for="(fn, index) in suggestions"
          :key="fn.name"
          class="rte-formula-suggest__item"
          :class="{ 'is-active': index === suggestIndex }"
          type="button"
          role="option"
          :aria-selected="index === suggestIndex"
          @mousedown.prevent
          @click="insertSuggestion(fn)"
        >
          <span class="rte-formula-suggest__head">
            <span class="rte-formula-suggest__name">{{ fn.name }}</span>
            <span class="rte-formula-suggest__signature">{{ fn.signature }}</span>
          </span>
          <span class="rte-formula-suggest__summary">{{ fn.summary }}</span>
          <span class="rte-formula-suggest__example">{{ fn.example }}</span>
        </button>
      </div>
    </span>
    <span v-if="refsText" class="rte-formula-refs">{{ refsText }}</span>
    <span
      v-if="result.error"
      class="rte-formula-error"
      role="status"
      :title="result.detail || result.hint || result.error"
    >
      {{ result.error }}<em v-if="result.hint" class="rte-formula-error__hint">（{{ result.hint }}）</em>
    </span>
    <span v-else class="rte-formula-value" role="status">{{ result.value }}</span>
    <button
      class="rte-formula-debug"
      type="button"
      title="查看这个公式引用了哪些单元格、各自当前值是多少"
      aria-label="公式调试"
      :class="{ 'is-open': debugOpen }"
      @mousedown.prevent
      @click="debugOpen = !debugOpen"
    >
      调试
    </button>
    <button
      class="rte-formula-apply"
      type="button"
      title="把公式写入这个单元格并重算"
      aria-label="写入公式并重算"
      @mousedown.prevent
      @click="apply"
    >
      应用
    </button>
    <div v-if="debugOpen && debugReport" class="rte-formula-debug-panel" role="group" aria-label="公式调试面板">
      <div class="rte-formula-debug-row">
        <span class="rte-formula-debug-key">结果</span>
        <span class="rte-formula-debug-val">
          {{ debugReport.ok ? debugReport.result : debugReport.error }}
          <em v-if="!debugReport.ok && debugReport.errorText">（{{ debugReport.errorText }}）</em>
        </span>
      </div>
      <div v-if="debugReport.cycle" class="rte-formula-debug-row">
        <span class="rte-formula-debug-key">循环</span>
        <span class="rte-formula-debug-val is-error">{{ debugReport.cycle.join(' → ') }}</span>
      </div>
      <div v-for="ref in debugReport.refs" :key="ref.ref" class="rte-formula-debug-row">
        <span class="rte-formula-debug-key">{{ ref.ref }}</span>
        <span class="rte-formula-debug-val">
          <em v-for="cell in ref.cells" :key="cell.address" class="rte-formula-debug-cell">
            {{ cell.address }}={{ cell.value }}<template v-if="cell.error">（{{ cell.error }}）</template>
          </em>
        </span>
      </div>
      <div v-if="!debugReport.refs.length" class="rte-formula-debug-row">
        <span class="rte-formula-debug-key">依赖</span>
        <span class="rte-formula-debug-val">没有引用任何单元格</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rte-formula-refs {
  flex: 0 1 auto;
  max-width: 180px;
  overflow: hidden;
  color: var(--tg-text-3, #8e8e8e);
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.rte-formula-bar {
  position: absolute;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-md, 12px);
  background: var(--tg-surface, #fff);
  box-shadow: var(--tg-shadow-2, 0 8px 24px rgba(15, 23, 42, 0.1));
  font-size: 12px;
  max-width: min(640px, 90%);
}

.rte-formula-address {
  min-width: 44px;
  padding: 2px 6px;
  border-radius: var(--tg-radius-sm, 8px);
  background: var(--tg-surface-2, #f4f4f5);
  color: var(--tg-text, #0f0f0f);
  font-weight: 600;
  text-align: center;
}

.rte-formula-sign {
  color: var(--tg-text-2, #707579);
}

.rte-formula-field {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-width: 120px;
}

.rte-formula-input {
  flex: 1 1 auto;
  width: 100%;
  min-width: 120px;
  padding: 3px 6px;
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-sm, 8px);
  font: inherit;
  color: inherit;
  background: transparent;
  outline: none;
  transition: border-color var(--tg-dur, 160ms) var(--tg-ease, ease),
    box-shadow var(--tg-dur, 160ms) var(--tg-ease, ease);
}

.rte-formula-input:focus {
  border-color: var(--tg-blue, #3390ec);
  box-shadow: 0 0 0 3px var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}

.rte-formula-value {
  color: var(--tg-text-2, #707579);
  white-space: nowrap;
}

.rte-formula-debug {
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--rte-line, #e5e6eb);
  border-radius: 8px;
  background: #fff;
  color: var(--rte-ink, #1d2129);
  font-size: 12px;
  cursor: pointer;
}
.rte-formula-debug.is-open {
  border-color: var(--rte-accent, #3390ec);
  color: var(--rte-accent, #3390ec);
}
.rte-formula-debug-panel {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  z-index: 40;
  min-width: 260px;
  max-width: 420px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #fff;
  border: 1px solid var(--rte-line, #e5e6eb);
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.18);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.rte-formula-debug-row {
  display: flex;
  gap: 8px;
  align-items: baseline;
  font-size: 12px;
}
.rte-formula-debug-key {
  flex: 0 0 56px;
  color: var(--rte-muted, #86909c);
  font-variant-numeric: tabular-nums;
}
.rte-formula-debug-val {
  flex: 1;
  color: var(--rte-ink, #1d2129);
  word-break: break-all;
}
.rte-formula-debug-val.is-error {
  color: #d93025;
}
.rte-formula-debug-cell {
  font-style: normal;
  margin-right: 8px;
  white-space: nowrap;
}
.rte-formula-error__hint {
  font-style: normal;
  opacity: 0.85;
}
.rte-formula-error {
  color: var(--tg-red, #e53935);
  font-weight: 600;
  white-space: nowrap;
}

.rte-formula-apply {
  padding: 3px 8px;
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-sm, 8px);
  background: var(--tg-surface-2, #f4f4f5);
  cursor: pointer;
  font: inherit;
}

.rte-formula-suggest {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 40;
  min-width: 300px;
  max-width: min(420px, 72vw);
  max-height: 264px;
  overflow-y: auto;
  padding: 4px;
  background: var(--tg-surface, #fff);
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-md, 12px);
  box-shadow: var(--tg-shadow-3, 0 24px 64px rgba(15, 23, 42, 0.18));
}

.rte-formula-suggest__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 6px 8px;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: var(--tg-radius-sm, 8px);
  cursor: pointer;
  transition: background-color var(--tg-dur, 160ms) var(--tg-ease, ease);
}

.rte-formula-suggest__item:hover,
.rte-formula-suggest__item.is-active {
  background: var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}

.rte-formula-suggest__head {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.rte-formula-suggest__name {
  color: var(--tg-text, #0f0f0f);
  font-size: 12px;
  font-weight: 600;
}

.rte-formula-suggest__signature {
  color: var(--tg-text-2, #707579);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}

.rte-formula-suggest__summary {
  color: var(--tg-text-2, #707579);
  font-size: 11px;
}

.rte-formula-suggest__example {
  color: var(--tg-blue, #3390ec);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
}
</style>
