<script setup lang="ts">
/**
 * 表格增强条：排序 / 筛选的入口（清单 21 / 22 / 23）。
 *
 * 为什么单独一条而不是塞进公式栏：
 *  - 公式栏是「单元格」级别的（地址 + 公式 + 应用），已经在表格上方；
 *  - 排序 / 筛选是「整张表」级别的，放表格下方不会和公式栏抢位置；
 *  - 两者都跟着表格走，滚动时不会飘。
 *
 * 语义与排序 / 筛选内核一致：
 *  - 排序列 = **光标所在的那一列**（合并单元格按展开后的视觉列号算）；
 *  - 排序 / 筛选都是**视图态**，不写文档：导出、协同、版本对比看到的仍是作者排好的顺序；
 *  - 筛选支持完整运算符（等于 / 不等于 / 大于 / 区间 / 属于 / 为空 …），多列之间是 AND。
 */
import { computed, onBeforeUnmount, ref, toRaw, watch } from 'vue'
import type { Editor } from '@tiptap/core'
import { findSelectedCell } from '../../utils/rteTableFormulaOps'
import { BAR_GAP, resolveTableElement } from '../../utils/rteFormulaBarPosition'
import { cellAtColumn, cellText, findTable, headerRowCount, tableRows } from '../../utils/rteTableCore'
import {
  clearTableFilter,
  filterTable,
  tableFilterConditions,
} from '../../utils/rteTableFilter'
import {
  clearTableSort,
  sortTable,
  tableSortState,
} from '../../utils/rteTableSort'
import {
  conditionFromInput,
  filterConditionOf,
  tableColumnLabel,
} from '../../utils/rteTableEnhanceBar'
import {
  describeFilter,
  FILTER_OP_LABELS,
  FILTER_OP_LIST,
  filterOpNeedsValue,
  inferColumnType,
  parseFilterValue,
  type FilterColumnType,
  type FilterOp,
} from '../../utils/rteTableFilterOps'
import {
  setTableValidationRules,
  tableValidationRules,
  validateTable,
} from '../../utils/rteTableValidate'
import { tableColumnHeaders } from '../../utils/rteTableValidateRules'
import {
  draftForCell,
  tableNamedRanges,
  withNamedRanges,
  type TableNamedRange,
} from '../../utils/rteTableNamedRange'
import RteTableValidatePanel from './RteTableValidatePanel.vue'
import RteTableNamedRangePanel from './RteTableNamedRangePanel.vue'

const props = defineProps<{ editor?: Editor; readonly?: boolean }>()

/** 原始编辑器实例：Vue 的 reactive 代理会让 ProseMirror 的 doc 与事务不一致。 */
const rawEditor = computed<Editor | undefined>(() => {
  const ed = props.editor
  return ed ? (toRaw(ed) as Editor) : undefined
})

/** 选区 / 内容变化时自增，触发重新计算。 */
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

/** 光标所在的单元格（表头行也算）。 */
const active = computed(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return null
  return findSelectedCell(ed.state)
})

/** 校验面板的开关。 */
const validateOpen = ref(false)

/** 命名区域面板的开关。 */
const namedOpen = ref(false)

/**
 * 定位锚点：光标所在表格的位置。
 *
 * 校验面板打开时，用户会去点面板里的输入框，
 * 此时光标可能暂时离开单元格——但面板不能因此消失（输入框会失焦）。
 * 所以面板开着时退回到「当前选区所在的表格」继续定位。
 */
const anchorPos = computed(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return null
  const loc = active.value
  if (loc) return loc.tablePos
  if (validateOpen.value) return findTable(ed)?.pos ?? null
  return null
})

const visible = computed(() => !props.readonly && anchorPos.value != null)

const colIndex = computed(() => active.value?.colIndex ?? 0)

/** 当前排序列与方向。 */
const sort = computed(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return null
  return tableSortState(ed)
})

const sortDir = computed(() => sort.value?.dir ?? null)
const sortedThisColumn = computed(() => sort.value?.colIndex === colIndex.value)

/** 当前表格的筛选条件。 */
const conditions = computed(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return []
  return tableFilterConditions(ed) ?? []
})

/** 运算符与取值草稿。 */
const filterOp = ref<FilterOp>('contains')
const draft = ref('')
const draftTo = ref('')

/**
 * 条件签名：只有条件真的变了才回填输入框。
 *
 * 直接 watch 条件数组会被「光标一动就重算」打脸——用户正在打字时草稿会被冲掉。
 * 用签名兜住：签名没变 = 条件没变 = 不动草稿。
 */
const filterSignature = computed(() => {
  const cond = filterConditionOf(conditions.value, colIndex.value)
  return `${colIndex.value}|${cond?.op ?? ''}|${cond?.value ?? ''}|${cond?.value2 ?? ''}`
})

let lastSignature: string | null = null
let lastColumn = -1

watch(
  filterSignature,
  (signature) => {
    if (signature === lastSignature) return
    const columnChanged = lastColumn !== colIndex.value
    lastSignature = signature
    lastColumn = colIndex.value
    const cond = filterConditionOf(conditions.value, colIndex.value)
    // 条件被清空时保留面板上选的运算符，别弹回「包含」。
    if (!cond && !columnChanged) return
    filterOp.value = cond?.op ?? 'contains'
    draft.value = cond?.value ?? ''
    draftTo.value = cond?.value2 ?? ''
  },
  { immediate: true },
)

/** 当前列的数据类型：决定输入框用数字 / 日期 / 文本，也决定描述文案。 */
const columnType = computed<FilterColumnType>(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return 'text'
  const found = findTable(ed)
  if (!found) return 'text'
  const rows = tableRows(found.table)
  const headerCount = headerRowCount(rows)
  const samples = rows.slice(headerCount).map((row) => {
    const cell = cellAtColumn(row, colIndex.value)
    return cell ? cellText(cell) : ''
  })
  return inferColumnType(samples)
})

/** 输入框类型：包含 / 集合类运算符永远是文本，其余跟着列类型走。 */
const valueInputType = computed(() => {
  const op = filterOp.value
  if (op === 'contains' || op === 'notContains' || op === 'in' || op === 'notIn') return 'text'
  if (columnType.value === 'number') return 'number'
  if (columnType.value === 'date') return 'date'
  return 'text'
})

const filterNeedsValue = computed(() => filterOpNeedsValue(filterOp.value))

const valuePlaceholder = computed(() => {
  switch (filterOp.value) {
    case 'in':
    case 'notIn':
      return '多个值用逗号分隔'
    case 'between':
      return '从'
    case 'empty':
    case 'notEmpty':
      return '无需输入'
    default:
      return '筛选值'
  }
})

/** 草稿的中文描述：面板上直接给用户看「数值 > 50」。 */
const draftDescription = computed(() =>
  describeFilter(
    filterOp.value,
    parseFilterValue(filterOp.value, draft.value, draftTo.value),
    columnType.value,
  ),
)

/** 已生效条件的中文描述。 */
const activeDescription = computed(() => {
  const cond = filterConditionOf(conditions.value, colIndex.value)
  if (!cond) return ''
  return describeFilter(
    cond.op,
    parseFilterValue(cond.op, cond.value ?? '', cond.value2 ?? ''),
    columnType.value,
  )
})

function applyFilter() {
  const ed = rawEditor.value
  if (!ed) return
  const next = conditionFromInput(
    conditions.value,
    colIndex.value,
    filterOp.value,
    draft.value,
    draftTo.value,
  )
  filterTable(ed, next)
  bump()
}

/**
 * 切换运算符。
 *
 * 值够（区间两端都填了）就立刻生效；值不够就先切模式，
 * 等用户填完按回车——否则一次误点就能把半截条件筛成空表。
 */
function onFilterOpChange() {
  const ed = rawEditor.value
  if (!ed) return
  const next = conditionFromInput(
    conditions.value,
    colIndex.value,
    filterOp.value,
    draft.value,
    draftTo.value,
  )
  if (!next.some((item) => item.col === colIndex.value)) return
  filterTable(ed, next)
  bump()
}

function clearAll() {
  const ed = rawEditor.value
  if (!ed) return
  clearTableSort(ed)
  clearTableFilter(ed)
  draft.value = ''
  draftTo.value = ''
}

/* ---------- 校验规则（清单 24） ---------- */

/** 当前表格的列标题（表头文字优先，缺表头时退回「第 N 列」）。 */
const headers = computed(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return []
  const found = findTable(ed)
  if (!found) return []
  return tableColumnHeaders(found.table)
})

/** 当前表格已登记的校验规则。 */
const rules = computed(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return []
  return tableValidationRules(ed)
})

/** 当前不合规的格子数。 */
const issues = computed(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return 0
  return validateTable(ed, rules.value).length
})

function applyRules(next: typeof rules.value) {
  const ed = rawEditor.value
  if (!ed) return
  setTableValidationRules(ed, next)
  bump()
}

/* ---------- 命名区域（清单 30） ---------- */

/** 当前表格的命名区域（存在表节点属性里，跟着文档走）。 */
const namedRanges = computed(() => {
  version.value
  const ed = rawEditor.value
  if (!ed) return [] as TableNamedRange[]
  const found = findTable(ed)
  if (!found) return [] as TableNamedRange[]
  return tableNamedRanges(found.table)
})

/** 当前光标所在格，作为命名区域的默认起止。 */
const namedCellDraft = computed(() => {
  version.value
  const loc = active.value
  if (!loc) return draftForCell(0, 0)
  return draftForCell(loc.colIndex, loc.rowIndex)
})

/**
 * 写回命名区域。
 *
 * 命名区域是表节点的属性（不是视图态），所以要写进文档：
 * 写完触发一次整表重算，公式里的名字立刻生效。
 */
function applyNamedRanges(next: TableNamedRange[]) {
  const ed = rawEditor.value
  if (!ed) return
  const found = findTable(ed)
  if (!found) return
  const tr = ed.state.tr.setNodeMarkup(found.pos, undefined, {
    ...found.table.attrs,
    namedRanges: withNamedRanges(next),
  })
  ed.view.dispatch(tr)
  bump()
}

/** 增强条浮在表格下方：表格上方留给公式栏，两者不打架。 */
const barEl = ref<HTMLElement | null>(null)

const barStyle = computed(() => {
  version.value
  const ed = rawEditor.value
  const tablePos = anchorPos.value
  if (!ed || tablePos == null) return {}
  const canvas = ed.view.dom.closest?.('.rte-canvas') as HTMLElement | null
  if (!canvas) return {}
  const tableEl = resolveTableElement(ed, tablePos)
  if (!tableEl) return {}
  const canvasRect = canvas.getBoundingClientRect()
  const tableRect = tableEl.getBoundingClientRect()
  if (!tableRect.width && !tableRect.height) return {}
  // 用「最后一行可见单元格」的下沿定位：纸张排版下 <table> 的盒子可能比行内容矮，
// 直接用 table 的 bottom 会把增强条放到表格中间。
  const body = tableEl.querySelector('tbody')
  const visibleRows = body
    ? Array.from(body.querySelectorAll('tr')).filter(
        (row) => (row as HTMLElement).style.display !== 'none',
      )
    : []
  const lastRow = visibleRows[visibleRows.length - 1] as HTMLElement | undefined
  const tableBottom = lastRow ? lastRow.getBoundingClientRect().bottom : tableRect.bottom
  const top = tableBottom + BAR_GAP - canvasRect.top - canvas.clientTop + canvas.scrollTop
  // 夹在视口内：表格贴右边时，增强条不能被裁掉。
  const width = barEl.value?.offsetWidth ?? 0
  const maxLeft = Math.max(BAR_GAP, window.innerWidth - width - BAR_GAP)
  const viewportLeft = Math.min(Math.max(tableRect.left, BAR_GAP), maxLeft)
  const left = viewportLeft - canvasRect.left - canvas.clientLeft + canvas.scrollLeft
  return {
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
  }
})

/** 滚动 / 缩放时跟随表格。 */
function onViewportChange() {
  bump()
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
</script>

<template>
  <div
    v-if="visible"
    class="rte-enhance-wrap"
    :style="barStyle"
    @mousedown.stop
    @click.stop
  >
    <div ref="barEl" class="rte-enhance-bar" role="group" aria-label="表格增强：排序、筛选与校验">
      <span class="rte-enhance-bar__label">表格增强</span>
      <button
        class="rte-enhance-bar__btn"
        :class="{ 'is-active': sortedThisColumn && sortDir === 'asc' }"
        type="button"
        title="按当前列升序"
        @mousedown.prevent
        @click="rawEditor && sortTable(rawEditor, colIndex, 'asc')"
      >
        升序
      </button>
      <button
        class="rte-enhance-bar__btn"
        :class="{ 'is-active': sortedThisColumn && sortDir === 'desc' }"
        type="button"
        title="按当前列降序"
        @mousedown.prevent
        @click="rawEditor && sortTable(rawEditor, colIndex, 'desc')"
      >
        降序
      </button>
      <span class="rte-enhance-bar__col">{{ tableColumnLabel(colIndex) }}</span>
      <span class="rte-enhance-bar__filter" role="group" aria-label="按当前列筛选">
        <select
          v-model="filterOp"
          class="rte-enhance-bar__select"
          aria-label="筛选运算符"
          @change="onFilterOpChange"
        >
          <option v-for="op in FILTER_OP_LIST" :key="op" :value="op">{{ FILTER_OP_LABELS[op] }}</option>
        </select>
        <template v-if="filterNeedsValue">
          <input
            v-model="draft"
            class="rte-enhance-bar__input"
            :type="valueInputType"
            :placeholder="valuePlaceholder"
            :title="draftDescription"
            aria-label="筛选值"
            @keydown.enter.prevent="applyFilter"
          />
          <input
            v-if="filterOp === 'between'"
            v-model="draftTo"
            class="rte-enhance-bar__input"
            :type="valueInputType"
            placeholder="至"
            title="区间结束值"
            aria-label="筛选结束值"
            @keydown.enter.prevent="applyFilter"
          />
        </template>
        <span v-else class="rte-enhance-bar__hint">无需输入</span>
        <button
          class="rte-enhance-bar__btn rte-enhance-bar__btn--apply"
          type="button"
          :title="draftDescription"
          @mousedown.prevent
          @click="applyFilter"
        >
          筛选
        </button>
      </span>
      <span v-if="activeDescription" class="rte-enhance-bar__desc">{{ activeDescription }}</span>
      <button
        class="rte-enhance-bar__btn"
        :class="{ 'is-active': validateOpen || issues > 0 }"
        type="button"
        title="配置表格校验规则"
        @mousedown.prevent
        @click="validateOpen = !validateOpen; namedOpen = false"
      >
        校验<template v-if="issues > 0"> · {{ issues }}</template>
      </button>
      <button
        class="rte-enhance-bar__btn"
        :class="{ 'is-active': namedOpen || namedRanges.length > 0 }"
        type="button"
        title="给表格区域起名字，公式里可以直接引用"
        @mousedown.prevent
        @click="namedOpen = !namedOpen; validateOpen = false"
      >
        命名<template v-if="namedRanges.length > 0"> · {{ namedRanges.length }}</template>
      </button>
      <button
        class="rte-enhance-bar__btn rte-enhance-bar__btn--clear"
        type="button"
        title="清除本表的排序与筛选"
        @mousedown.prevent
        @click="clearAll"
      >
        清除
      </button>
    </div>

    <RteTableValidatePanel
      v-if="validateOpen"
      class="rte-enhance-panel"
      :headers="headers"
      :rules="rules"
      :issues="issues"
      @update:rules="applyRules"
      @close="validateOpen = false"
    />

    <RteTableNamedRangePanel
      v-if="namedOpen"
      class="rte-enhance-panel"
      :ranges="namedRanges"
      :cell-draft="namedCellDraft"
      @update:ranges="applyNamedRanges"
      @close="namedOpen = false"
    />
  </div>
</template>

<style scoped>
.rte-enhance-wrap {
  position: absolute;
  z-index: 30;
}

.rte-enhance-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  row-gap: 4px;
  flex-wrap: wrap;
  max-width: calc(100vw - 32px);
  overflow-x: auto;
  padding: 4px 8px;
  font-size: 12px;
  color: var(--tg-text, #0f0f0f);
  background: var(--tg-surface, #fff);
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-md, 12px);
  box-shadow: var(--tg-shadow-2, 0 8px 24px rgba(15, 23, 42, 0.1));
}

.rte-enhance-panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 31;
}

.rte-enhance-bar__label {
  color: var(--tg-text-2, #707579);
  font-size: 11px;
}

.rte-enhance-bar__col {
  color: var(--tg-text-2, #707579);
  font-size: 11px;
}

.rte-enhance-bar__filter {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px;
  background: var(--tg-surface-2, #f4f4f5);
  border-radius: var(--tg-radius-sm, 8px);
}

.rte-enhance-bar__select {
  height: 24px;
  max-width: 108px;
  padding: 0 4px;
  font-size: 12px;
  color: var(--tg-text, #0f0f0f);
  background: var(--tg-surface, #fff);
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-sm, 8px);
  outline: none;
  cursor: pointer;
  transition: border-color var(--tg-dur, 160ms) var(--tg-ease, ease),
    box-shadow var(--tg-dur, 160ms) var(--tg-ease, ease);
}

.rte-enhance-bar__select:focus {
  border-color: var(--tg-blue, #3390ec);
  box-shadow: 0 0 0 3px var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}

.rte-enhance-bar__hint {
  padding: 0 6px;
  color: var(--tg-text-3, #8e8e8e);
  font-size: 11px;
  white-space: nowrap;
}

.rte-enhance-bar__desc {
  color: var(--tg-text-2, #707579);
  font-size: 11px;
  white-space: nowrap;
}

.rte-enhance-bar__btn {
  height: 24px;
  padding: 0 10px;
  font-size: 12px;
  color: var(--tg-text, #0f0f0f);
  background: var(--tg-surface-2, #f4f4f5);
  border: 0;
  border-radius: var(--tg-radius-sm, 8px);
  cursor: pointer;
  transition: background-color var(--tg-dur, 160ms) var(--tg-ease, ease);
}

.rte-enhance-bar__btn:hover {
  background: var(--tg-surface-3, #ececf1);
}

.rte-enhance-bar__btn.is-active {
  color: var(--tg-text-inverse, #fff);
  background: var(--tg-blue, #3390ec);
}

.rte-enhance-bar__btn--clear:hover {
  color: var(--tg-red, #e53935);
}

.rte-enhance-bar__btn--apply {
  color: var(--tg-blue, #3390ec);
}

.rte-enhance-bar__input {
  width: 132px;
  height: 24px;
  padding: 0 8px;
  font-size: 12px;
  color: var(--tg-text, #0f0f0f);
  background: var(--tg-surface, #fff);
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-sm, 8px);
  outline: none;
  transition: border-color var(--tg-dur, 160ms) var(--tg-ease, ease),
    box-shadow var(--tg-dur, 160ms) var(--tg-ease, ease);
}

.rte-enhance-bar__input:focus {
  border-color: var(--tg-blue, #3390ec);
  box-shadow: 0 0 0 3px var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}
</style>
