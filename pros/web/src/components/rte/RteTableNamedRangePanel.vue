<script setup lang="ts">
/**
 * 命名区域编辑面板。
 *
 * 命名区域**跟着表走**（存在表节点属性里），不是视图态：
 * 公式里写 =SUM(销售额) 的「销售额」必须长期有效，刷新页面不能丢。
 *
 * 交互：
 *  - 已有区域列表（名字 + 区域），可删；
 *  - 新增：名字 + 起始格 + 结束格，「用当前格」一键填当前光标所在格；
 *  - 名字不能长得像单元格地址（A1 / AB12），否则公式里会和地址打架。
 */
import { ref, watch } from 'vue'
import {
  draftError,
  draftToRange,
  type NamedRangeDraft,
  type TableNamedRange,
} from '../../utils/rteTableNamedRange'

const props = defineProps<{
  ranges: TableNamedRange[]
  /** 当前光标所在格的草稿（名字留空）。 */
  cellDraft: NamedRangeDraft
}>()

const emit = defineEmits<{
  (event: 'update:ranges', ranges: TableNamedRange[]): void
  (event: 'close'): void
}>()

const draft = ref<NamedRangeDraft>({ ...props.cellDraft })

watch(
  () => props.cellDraft,
  (next) => {
    // 换单元格时只带出区域，名字不丢（用户可能正在起名）。
    draft.value = { ...draft.value, from: next.from, to: next.to }
  },
)

const error = ref<string | null>(null)

function useCurrentCell() {
  draft.value = { ...draft.value, from: props.cellDraft.from, to: props.cellDraft.to }
}

function add() {
  const message = draftError(draft.value)
  error.value = message
  if (message) return
  const range = draftToRange(draft.value)
  if (!range) {
    error.value = '区域格式不对'
    return
  }
  const next = props.ranges.filter((item) => item.name !== range.name)
  next.push(range)
  emit('update:ranges', next)
  draft.value = { name: '', from: draft.value.from, to: draft.value.to }
  error.value = null
}

function remove(name: string) {
  emit('update:ranges', props.ranges.filter((item) => item.name !== name))
}
</script>

<template>
  <div class="rte-np" role="dialog" aria-label="命名区域" @mousedown.stop @click.stop>
    <header class="rte-np__head">
      <span class="rte-np__title">命名区域</span>
      <button class="rte-np__close" type="button" title="关闭" @mousedown.prevent @click="emit('close')">
        关闭
      </button>
    </header>

    <div class="rte-np__body">
      <p v-if="!ranges.length" class="rte-np__empty">
        还没有命名区域。命名之后，公式里可以直接写 =SUM(销售额)。
      </p>

      <div v-for="range in ranges" :key="range.name" class="rte-np__row">
        <span class="rte-np__name">{{ range.name }}</span>
        <span class="rte-np__range">{{ range.from }}:{{ range.to }}</span>
        <button class="rte-np__del" type="button" title="删除这个命名区域" @mousedown.prevent @click="remove(range.name)">
          删除
        </button>
      </div>

      <div class="rte-np__form">
        <input
          v-model="draft.name"
          class="rte-np__input rte-np__input--name"
          type="text"
          placeholder="名字，如 销售额"
          aria-label="命名区域名字"
          @mousedown.stop
          @keydown.enter.prevent="add"
        />
        <input
          v-model="draft.from"
          class="rte-np__input rte-np__input--cell"
          type="text"
          placeholder="起始格"
          aria-label="起始格"
          @mousedown.stop
          @keydown.enter.prevent="add"
        />
        <span class="rte-np__dash">:</span>
        <input
          v-model="draft.to"
          class="rte-np__input rte-np__input--cell"
          type="text"
          placeholder="结束格"
          aria-label="结束格"
          @mousedown.stop
          @keydown.enter.prevent="add"
        />
        <button class="rte-np__btn rte-np__btn--ghost" type="button" @mousedown.prevent @click="useCurrentCell">
          用当前格
        </button>
        <button class="rte-np__btn" type="button" @mousedown.prevent @click="add">添加</button>
      </div>
      <p v-if="error" class="rte-np__error">{{ error }}</p>
      <p v-else class="rte-np__hint">
        名字要写在公式里，别用 A1、AB12 这种像单元格地址的写法。
      </p>
    </div>
  </div>
</template>

<style scoped>
.rte-np {
  display: flex;
  flex-direction: column;
  width: 320px;
  font-size: 13px;
  color: var(--tg-text, #0f0f0f);
  background: var(--tg-surface, #fff);
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-md, 12px);
  box-shadow: var(--tg-shadow-2, 0 24px 64px rgba(15, 23, 42, 0.18));
}

.rte-np__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--tg-border, #e6e6e6);
}

.rte-np__title {
  font-size: 16px;
  font-weight: 600;
}

.rte-np__close,
.rte-np__del {
  height: 24px;
  padding: 0 8px;
  font-size: 12px;
  color: var(--tg-text-2, #707579);
  background: transparent;
  border: 0;
  border-radius: var(--tg-radius-sm, 8px);
  cursor: pointer;
  transition: background-color var(--tg-dur, 160ms) var(--tg-ease, ease);
}

.rte-np__close:hover,
.rte-np__del:hover {
  background: var(--tg-surface-2, #f4f4f5);
}

.rte-np__del:hover {
  color: var(--tg-red, #e53935);
}

.rte-np__body {
  padding: 8px 12px 12px;
}

.rte-np__empty {
  margin: 4px 0 8px;
  color: var(--tg-text-2, #707579);
  font-size: 12px;
  line-height: 18px;
}

.rte-np__row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px solid var(--tg-border-soft, #f0f1f3);
}

.rte-np__name {
  flex: 1;
  min-width: 0;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rte-np__range {
  font-size: 12px;
  color: var(--tg-text-2, #707579);
  font-variant-numeric: tabular-nums;
}

.rte-np__form {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.rte-np__input {
  height: 28px;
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

.rte-np__input--name {
  flex: 1;
  min-width: 120px;
}

.rte-np__input--cell {
  width: 62px;
  text-align: center;
}

.rte-np__input:focus {
  border-color: var(--tg-blue, #3390ec);
  box-shadow: 0 0 0 3px var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}

.rte-np__dash {
  color: var(--tg-text-2, #707579);
}

.rte-np__btn {
  height: 28px;
  padding: 0 12px;
  font-size: 12px;
  color: var(--tg-text-inverse, #fff);
  background: var(--tg-blue, #3390ec);
  border: 0;
  border-radius: var(--tg-radius-sm, 8px);
  cursor: pointer;
  transition: opacity var(--tg-dur, 160ms) var(--tg-ease, ease);
}

.rte-np__btn:hover {
  opacity: 0.88;
}

.rte-np__btn--ghost {
  color: var(--tg-text-2, #707579);
  background: var(--tg-surface-2, #f4f4f5);
}

.rte-np__hint,
.rte-np__error {
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 16px;
}

.rte-np__hint {
  color: var(--tg-text-2, #707579);
}

.rte-np__error {
  color: var(--tg-red, #e53935);
}
</style>
