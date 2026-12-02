<script setup lang="ts">
/**
 * 表格校验规则编辑面板。
 *
 * 为什么是浮层而不是另开一个弹窗：
 *  - 校验是「针对眼前这张表」的轻量配置，用户视线不该离开表格；
 *  - 浮层贴在表格下方，跟着光标所在列走，不打断编辑。
 *
 * 交互：
 *  - 每条规则 = 列 + 类型（必填 / 取值范围 / 格式）+ 参数 + 自定义提示；
 *  - 改完立刻生效（写进插件 state，是视图态，不写文档）；
 *  - 底部实时显示「当前 N 处不合规」，不合法的高亮在表格里（内核负责画红边）。
 */
import { ref, watch } from 'vue'
import type { TableValidationRule } from '../../utils/rteTableValidate'
import {
  VALIDATION_KIND_LABEL,
  VALIDATION_KIND_ORDER,
  columnLabel,
  describeValidationRule,
  draftError,
  draftsFromRules,
  emptyDraft,
  ruleFromDraft,
} from '../../utils/rteTableValidateRules'

const props = defineProps<{
  headers: string[]
  rules: TableValidationRule[]
  issues: number
}>()

const emit = defineEmits<{
  (event: 'update:rules', rules: TableValidationRule[]): void
  (event: 'close'): void
}>()

const drafts = ref(draftsFromRules(props.rules))

/**
 * 最近一次由本面板发出的规则（序列化）。
 *
 * 用来区分「父级回声」与「外部改动」：
 * 规则填到一半（比如刚把类型切到「取值范围」，上下限还没填）时，
 * 这条规则暂时不合法、不会进内核，父级回传的是**更短**的规则列表——
 * 若不区分，面板会把自己的草稿当成外部覆盖抹掉，用户刚点的「取值范围」就没了。
 */
let lastEmitted = ''

watch(
  () => props.rules,
  (rules) => {
    // 自己发出去的回声：不回写，否则光标会被表单重置。
    if (JSON.stringify(rules) === lastEmitted) return
    drafts.value = draftsFromRules(rules)
  },
)

function emitRules(next: TableValidationRule[]) {
  lastEmitted = JSON.stringify(next)
  emit('update:rules', next)
}

function upsertDraft(index: number, patch: Partial<(typeof drafts.value)[number]>) {
  const next = drafts.value.map((draft, i) => {
    if (i !== index) return draft
    const merged = { ...draft, ...patch }
    // 类型变了，key 也要跟着变，否则删规则会删错一条。
    merged.key = `${merged.col}:${merged.kind}`
    return merged
  })
  drafts.value = next
  applyDrafts(next)
}

function applyDrafts(next: typeof drafts.value) {
  const rules: TableValidationRule[] = []
  next.forEach((draft) => {
    const rule = ruleFromDraft(draft)
    if (rule) rules.push(rule)
  })
  emitRules(rules)
}

function addDraft() {
  const used = new Set(drafts.value.map((draft) => draft.key))
  const total = Math.max(props.headers.length, 1)
  for (let col = 0; col < total; col += 1) {
    const kind = VALIDATION_KIND_ORDER.find((item) => !used.has(`${col}:${item}`))
    if (!kind) continue
    const draft = { ...emptyDraft(col), kind }
    draft.key = `${col}:${kind}`
    drafts.value = [...drafts.value, draft]
    applyDrafts(drafts.value)
    return
  }
}

function removeDraft(index: number) {
  const target = drafts.value[index]
  const next = drafts.value.filter((_, i) => i !== index)
  drafts.value = next
  if (target) {
    // 用剩余草稿重算，别直接减 props.rules：
    // props.rules 里只有**已生效**的规则，暂时不合法的那条不在里面。
    applyDrafts(next)
  }
}

function clearAll() {
  drafts.value = []
  emitRules([])
}

const errorOf = (index: number) => draftError(drafts.value[index]!)
</script>

<template>
  <div class="rte-vp" role="dialog" aria-label="表格校验规则" @mousedown.stop @click.stop>
    <header class="rte-vp__head">
      <span class="rte-vp__title">表格校验</span>
      <button class="rte-vp__close" type="button" title="关闭" @mousedown.prevent @click="emit('close')">
        关闭
      </button>
    </header>

    <div class="rte-vp__body">
      <p v-if="!drafts.length" class="rte-vp__empty">
        还没有校验规则。加上以后，不合规的格子会自动标红。
      </p>

      <div v-for="(draft, index) in drafts" :key="draft.key + index" class="rte-vp__row">
        <div class="rte-vp__row-head">
          <select
            class="rte-vp__select"
            :value="draft.col"
            @mousedown.stop
            @change="upsertDraft(index, { col: Number(($event.target as HTMLSelectElement).value) })"
          >
            <option v-for="col in headers.length" :key="col - 1" :value="col - 1">
              {{ columnLabel(headers, col - 1) }}
            </option>
          </select>
          <select
            class="rte-vp__select"
            :value="draft.kind"
            @mousedown.stop
            @change="
              upsertDraft(index, {
                kind: ($event.target as HTMLSelectElement).value as typeof draft.kind,
              })
            "
          >
            <option v-for="kind in VALIDATION_KIND_ORDER" :key="kind" :value="kind">
              {{ VALIDATION_KIND_LABEL[kind] }}
            </option>
          </select>
          <button class="rte-vp__del" type="button" title="删除这条规则" @mousedown.prevent @click="removeDraft(index)">
            删除
          </button>
        </div>

        <div v-if="draft.kind === 'range'" class="rte-vp__params">
          <input
            class="rte-vp__input"
            type="number"
            placeholder="下限"
            :value="draft.min"
            @mousedown.stop
            @input="upsertDraft(index, { min: ($event.target as HTMLInputElement).value })"
          />
          <span class="rte-vp__dash">~</span>
          <input
            class="rte-vp__input"
            type="number"
            placeholder="上限"
            :value="draft.max"
            @mousedown.stop
            @input="upsertDraft(index, { max: ($event.target as HTMLInputElement).value })"
          />
        </div>
        <div v-else-if="draft.kind === 'pattern'" class="rte-vp__params">
          <input
            class="rte-vp__input rte-vp__input--wide"
            type="text"
            placeholder="正则，如 ^[A-Z]\d{3}$"
            :value="draft.pattern"
            @mousedown.stop
            @input="upsertDraft(index, { pattern: ($event.target as HTMLInputElement).value })"
          />
        </div>

        <input
          class="rte-vp__input rte-vp__input--wide"
          type="text"
          placeholder="自定义提示（可留空）"
          :value="draft.message"
          @mousedown.stop
          @input="upsertDraft(index, { message: ($event.target as HTMLInputElement).value })"
        />

        <p v-if="errorOf(index)" class="rte-vp__error">{{ errorOf(index) }}</p>
        <p v-else class="rte-vp__hint">{{ describeValidationRule(ruleFromDraft(draft)!, headers) }}</p>
      </div>
    </div>

    <footer class="rte-vp__foot">
      <span class="rte-vp__count" :class="{ 'is-bad': issues > 0 }">
        {{ issues > 0 ? `当前 ${issues} 处不合规` : '当前没有不合规的数据' }}
      </span>
      <button class="rte-vp__btn" type="button" @mousedown.prevent @click="addDraft">添加规则</button>
      <button class="rte-vp__btn rte-vp__btn--ghost" type="button" @mousedown.prevent @click="clearAll">
        清除全部
      </button>
    </footer>
  </div>
</template>

<style scoped>
.rte-vp {
  display: flex;
  flex-direction: column;
  width: 320px;
  max-height: 420px;
  overflow: hidden;
  font-size: 13px;
  color: var(--tg-text, #0f0f0f);
  background: var(--tg-surface, #fff);
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-md, 12px);
  box-shadow: var(--tg-shadow-2, 0 24px 64px rgba(15, 23, 42, 0.18));
}

.rte-vp__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border-bottom: 1px solid var(--tg-border, #e6e6e6);
}

.rte-vp__title {
  font-size: 16px;
  font-weight: 600;
}

.rte-vp__close,
.rte-vp__del {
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

.rte-vp__close:hover,
.rte-vp__del:hover {
  background: var(--tg-surface-2, #f4f4f5);
}

.rte-vp__del:hover {
  color: var(--tg-red, #e53935);
}

.rte-vp__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 12px;
}

.rte-vp__empty {
  margin: 8px 0;
  color: var(--tg-text-2, #707579);
  font-size: 12px;
  line-height: 18px;
}

.rte-vp__row {
  padding: 8px 0;
  border-bottom: 1px solid var(--tg-border-soft, #f0f1f3);
}

.rte-vp__row:last-child {
  border-bottom: 0;
}

.rte-vp__row-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.rte-vp__select {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 6px;
  font-size: 12px;
  color: var(--tg-text, #0f0f0f);
  background: var(--tg-surface-2, #f4f4f5);
  border: 1px solid transparent;
  border-radius: var(--tg-radius-sm, 8px);
  outline: none;
  cursor: pointer;
}

.rte-vp__select:focus {
  border-color: var(--tg-blue, #3390ec);
}

.rte-vp__params {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}

.rte-vp__input {
  flex: 1;
  min-width: 0;
  height: 28px;
  margin-top: 6px;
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

.rte-vp__input--wide {
  width: 100%;
}

.rte-vp__input:focus {
  border-color: var(--tg-blue, #3390ec);
  box-shadow: 0 0 0 3px var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}

.rte-vp__dash {
  margin-top: 6px;
  color: var(--tg-text-2, #707579);
}

.rte-vp__hint,
.rte-vp__error {
  margin: 6px 0 0;
  font-size: 11px;
  line-height: 16px;
}

.rte-vp__hint {
  color: var(--tg-text-2, #707579);
}

.rte-vp__error {
  color: var(--tg-red, #e53935);
}

.rte-vp__foot {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-top: 1px solid var(--tg-border, #e6e6e6);
}

.rte-vp__count {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--tg-text-2, #707579);
}

.rte-vp__count.is-bad {
  color: var(--tg-red, #e53935);
}

.rte-vp__btn {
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

.rte-vp__btn:hover {
  opacity: 0.88;
}

.rte-vp__btn--ghost {
  color: var(--tg-text-2, #707579);
  background: var(--tg-surface-2, #f4f4f5);
}
</style>
