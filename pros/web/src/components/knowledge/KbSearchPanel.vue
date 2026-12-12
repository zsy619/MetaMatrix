<script setup lang="ts">
// 知识库检索面板（DSL 版）。
//
// 独立组件：搜索框 + 语法提示 + 条件胶囊 + 结果（含上下文段落）+ 相关文档。
// 不改动 KnowledgeTree.vue，由宿主按需引入（接线位置见 docs/kb-search-dsl.md）。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { InfoFilled, Search } from '@element-plus/icons-vue'
import * as knowledgeApi from '../../api/knowledge'
import {
  DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT,
  buildKnowledgeSpaceSearchParams,
  mergeAttachmentSearchHits,
} from '../../utils/knowledgeSpaceSearch'
import {
  KB_DSL_FIELDS,
  KB_DSL_OPERATORS,
  describeKbSearchDsl,
  suggestKbSearchDsl,
} from '../../utils/kbSearchDsl'
import { formatDateTime } from '../../utils/formatDate'

const props = withDefaults(
  defineProps<{
    projectId: string
    /** 只在这个知识库里检索；不传 = 全部知识库。 */
    spaceId?: string | null
    /** 检索词（可用 v-model 绑定）。 */
    modelValue?: string
    /** 返回条数上限。 */
    limit?: number
    /** 传入文档 id 时额外展示「相关文档」推荐。 */
    relatedDocId?: string | null
  }>(),
  { modelValue: '', limit: DEFAULT_KNOWLEDGE_SPACE_SEARCH_LIMIT, spaceId: null, relatedDocId: null },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'select', hit: knowledgeApi.KnowledgeSearchHit): void
}>()

const input = ref(props.modelValue)
const hits = ref<knowledgeApi.KnowledgeSearchHit[]>([])
const related = ref<knowledgeApi.RelatedDoc[]>([])
const searching = ref(false)
const errorMsg = ref('')
const degraded = ref(false)
const showHelp = ref(false)
const focused = ref(false)
const caret = ref(0)

let timer: ReturnType<typeof setTimeout> | null = null
let seq = 0

watch(
  () => props.modelValue,
  (value) => {
    if (value !== input.value) input.value = value
  },
)

// 条件胶囊：把检索串解析成可读的字段条件。
const conditions = computed(() => describeKbSearchDsl(input.value))

// 语法补全：正在输入字段名或字段值时给建议。
const suggestions = computed(() => {
  if (!focused.value) return []
  return suggestKbSearchDsl(input.value, caret.value).slice(0, 8)
})

function onInput() {
  emit('update:modelValue', input.value)
  if (timer) clearTimeout(timer)
  timer = setTimeout(runSearch, 280)
}

function onCaret(event: Event) {
  const el = event.target as HTMLInputElement | null
  caret.value = el?.selectionStart ?? input.value.length
}

function applySuggestion(insert: string) {
  const before = input.value.slice(0, caret.value)
  const at = before.search(/[^\s()]+$/)
  const head = at >= 0 ? before.slice(0, at) : before
  const tail = input.value.slice(caret.value)
  input.value = `${head}${insert}${tail}`
  caret.value = head.length + insert.length
  emit('update:modelValue', input.value)
  if (timer) clearTimeout(timer)
  timer = setTimeout(runSearch, 120)
}

function clearQuery() {
  input.value = ''
  emit('update:modelValue', '')
  hits.value = []
  errorMsg.value = ''
}

/** 语法面板里点字段 / 运算符：直接拼到检索串后面并立刻检索。 */
function applySnippet(snippet: string) {
  const value = snippet.trim()
  if (!value) return
  const prefix = input.value.trim() ? `${input.value.trim()} ` : ''
  input.value = `${prefix}${value}`
  caret.value = input.value.length
  emit('update:modelValue', input.value)
  if (timer) clearTimeout(timer)
  timer = setTimeout(runSearch, 120)
}

async function runSearch() {
  const query = input.value.trim()
  if (!query) {
    hits.value = []
    errorMsg.value = ''
    return
  }
  const current = ++seq
  searching.value = true
  errorMsg.value = ''
  try {
    const params = buildKnowledgeSpaceSearchParams({
      q: query,
      spaceId: props.spaceId,
      limit: props.limit,
      includeArchived: false,
    })
    const rows = await knowledgeApi.searchKnowledgeSpace(props.projectId, params)
    if (current !== seq) return
    let merged = rows
    try {
      const attHits = await knowledgeApi.searchAttachments(props.projectId, query, params.limit)
      merged = mergeAttachmentSearchHits(rows, attHits, props.spaceId)
    } catch {
      /* 附件检索失败不阻断 */
    }
    if (current !== seq) return
    hits.value = merged
    degraded.value = merged.some((row) => row.degraded === true)
  } catch (err) {
    if (current !== seq) return
    hits.value = []
    errorMsg.value = err instanceof Error ? err.message : '检索失败'
  } finally {
    if (current === seq) searching.value = false
  }
}

async function loadRelated() {
  if (!props.relatedDocId) {
    related.value = []
    return
  }
  try {
    related.value = await knowledgeApi.listRelatedDocs(props.projectId, props.relatedDocId, 6)
  } catch {
    related.value = []
  }
}

watch(() => props.relatedDocId, loadRelated, { immediate: true })
watch(() => props.spaceId, runSearch)

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
})

// 高亮：命中词包一层 <mark>，避免 v-html。
function parts(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const value = text || ''
  const needles = [...new Set((terms || []).map((t) => t.trim()).filter(Boolean))]
  if (!needles.length) return [{ text: value, hit: false }]
  const lower = value.toLowerCase()
  const marks: [number, number][] = []
  for (const needle of needles) {
    const low = needle.toLowerCase()
    let at = lower.indexOf(low)
    while (at >= 0) {
      marks.push([at, at + low.length])
      at = lower.indexOf(low, at + low.length)
    }
  }
  if (!marks.length) return [{ text: value, hit: false }]
  marks.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const merged: [number, number][] = []
  for (const [start, end] of marks) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end)
      continue
    }
    merged.push([start, end])
  }
  const out: { text: string; hit: boolean }[] = []
  let cursor = 0
  for (const [start, end] of merged) {
    if (start > cursor) out.push({ text: value.slice(cursor, start), hit: false })
    out.push({ text: value.slice(start, end), hit: true })
    cursor = end
  }
  if (cursor < value.length) out.push({ text: value.slice(cursor), hit: false })
  return out
}

// 每条结果命中的关键词：优先用后端给的 terms，退回标题与摘要。
function termsOf(hit: knowledgeApi.KnowledgeSearchHit): string[] {
  if (hit.terms?.length) return hit.terms
  return [hit.title]
}
</script>

<template>
  <section class="kb-search">
    <header class="kb-search__head">
      <div class="kb-search__box">
        <el-icon class="kb-search__icon"><Search /></el-icon>
        <input
          v-model="input"
          class="kb-search__input"
          type="search"
          placeholder="搜索文档、标签、作者，或用 tag: type: author: 精确过滤"
          @input="onInput"
          @click="onCaret"
          @keyup="onCaret"
          @focus="focused = true; onCaret($event)"
          @blur="focused = false"
        />
        <button v-if="input" class="kb-search__clear" type="button" title="清空" @click="clearQuery">✕</button>
        <button
          class="kb-search__help"
          :class="{ 'is-on': showHelp }"
          type="button"
          :aria-expanded="showHelp"
          @click="showHelp = !showHelp"
        >
          <el-icon><InfoFilled /></el-icon>
          <span>{{ showHelp ? '收起' : '语法' }}</span>
        </button>
      </div>

      <ul v-if="suggestions.length" class="kb-search__suggest">
        <li v-for="item in suggestions" :key="item.insert">
          <button type="button" @mousedown.prevent="applySuggestion(item.insert)">
            <b>{{ item.label }}</b>
            <span>{{ item.hint }}</span>
          </button>
        </li>
      </ul>
    </header>

    <div v-if="showHelp" class="kb-search__guide">
      <div class="kb-search__guide-col">
        <h4>字段</h4>
    <p class="kb-search__perm-hint">与目录树共用 buildKnowledgeSpaceSearchParams（默认 limit 30）并合并附件正文命中；面板默认不含类型/作者筛选。</p>
        <ul>
          <li v-for="doc in KB_DSL_FIELDS" :key="doc.field">
            <button type="button" class="kb-search__guide-code" @click="applySnippet(doc.example)">
              <code>{{ doc.example }}</code>
            </button>
            <span>{{ doc.label }} · {{ doc.hint }}</span>
          </li>
        </ul>
      </div>
      <div class="kb-search__guide-col">
        <h4>组合</h4>
        <ul>
          <li v-for="op in KB_DSL_OPERATORS" :key="op.token">
            <button type="button" class="kb-search__guide-code" @click="applySnippet(op.token)">
              <code>{{ op.token }}</code>
            </button>
            <span>{{ op.label }} · {{ op.hint }}</span>
          </li>
        </ul>
        <p class="kb-search__guide-tip">
          示例：<code>tag:财务 type:doc NOT 草稿</code>
        </p>
      </div>
    </div>

    <ul v-if="conditions.length" class="kb-search__chips">
      <li v-for="(item, index) in conditions" :key="`${item.text}-${index}`" :class="{ 'is-neg': item.negated }">
        <b>{{ item.field ? `${item.field}:` : '关键词' }}</b>
        <span>{{ item.field ? item.value : item.text }}</span>
        <em v-if="item.negated">非</em>
      </li>
    </ul>

    <p v-if="errorMsg" class="kb-search__error">{{ errorMsg }}</p>
    <p v-else-if="degraded" class="kb-search__tip">本次检索超时降级：只按标题类字段命中，正文未参与匹配。</p>

    <div v-if="hits.length" class="kb-search__count">
      共 <b>{{ hits.length }}</b> 条结果
      <span v-if="degraded">· 已降级为标题匹配</span>
    </div>

    <ul v-if="hits.length" class="kb-search__results">
      <li v-for="hit in hits" :key="hit.nodeId || hit.documentId" @click="emit('select', hit)">
        <div class="kb-search__result-head">
          <span class="kb-search__title">{{ hit.title }}</span>
          <div v-if="hit.folderPath" class="kb-search__path">{{ hit.folderPath }}</div>
          <span v-if="hit.spaceName" class="kb-search__space">{{ hit.spaceName }}</span>
          <span v-if="hit.author" class="kb-search__author">{{ hit.author }}</span>
        </div>
        <p v-if="hit.contextBefore" class="kb-search__context is-before">{{ hit.contextBefore }}</p>
        <p class="kb-search__snippet">
          <span v-for="(part, index) in parts(hit.snippet, termsOf(hit))" :key="index" :class="{ 'is-hit': part.hit }">{{ part.text }}</span>
        </p>
        <p v-if="hit.contextAfter" class="kb-search__context is-after">{{ hit.contextAfter }}</p>
        <div class="kb-search__meta">
          <span>{{ hit.words }} 字</span>
          <span v-if="hit.updatedAt">{{ formatDateTime(hit.updatedAt) }}</span>
        </div>
      </li>
    </ul>
    <p v-else-if="searching" class="kb-search__empty">检索中…</p>
    <p v-else-if="input.trim()" class="kb-search__empty">没有命中的内容，换个词或调整条件试试。</p>

    <div v-if="related.length" class="kb-search__related">
      <h4>相关文档</h4>
      <ul>
        <li v-for="doc in related" :key="doc.docId">
          <div>
            <span class="kb-search__title">{{ doc.title }}</span>
            <span class="kb-search__reason">{{ doc.reason }}</span>
          </div>
          <span class="kb-search__score">{{ doc.score.toFixed(1) }}</span>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.kb-search {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  background: var(--tg-surface);
  border-radius: var(--tg-radius-md);
  color: var(--tg-text);
}

.kb-search__head {
  position: relative;
}

.kb-search__box {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 42px;
  padding: 0 6px 0 12px;
  background: var(--tg-surface-2);
  border: 1px solid var(--tg-border);
  border-radius: var(--tg-input-radius);
  transition: box-shadow var(--tg-dur) var(--tg-ease), border-color var(--tg-dur) var(--tg-ease);
}

.kb-search__box:focus-within {
  border-color: var(--tg-blue);
  box-shadow: 0 0 0 3px var(--tg-blue-soft);
}

.kb-search__icon {
  font-size: 15px;
  color: var(--tg-text-3, #8a94a3);
}

.kb-search__input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 14px;
  color: var(--tg-text);
}

/* 隐藏浏览器自带的 search 清除按钮，避免与右侧自定义清空按钮重复 */
.kb-search__input::-webkit-search-cancel-button,
.kb-search__input::-webkit-search-decoration {
  appearance: none;
  display: none;
}

.kb-search__clear,
.kb-search__help {
  height: 26px;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border: none;
  border-radius: var(--tg-radius-xs);
  background: transparent;
  color: var(--tg-text-2, #6b7280);
  font-size: 12px;
  cursor: pointer;
  transition: background var(--tg-dur) var(--tg-ease), color var(--tg-dur) var(--tg-ease);
}

.kb-search__clear:hover,
.kb-search__help:hover {
  background: var(--tg-blue-soft);
  color: var(--tg-blue);
}

.kb-search__help.is-on {
  background: var(--tg-blue-soft);
  color: var(--tg-blue);
}

.kb-search__suggest {
  position: absolute;
  z-index: 20;
  top: 48px;
  left: 0;
  right: 0;
  margin: 0;
  padding: 6px;
  list-style: none;
  background: var(--tg-surface);
  border: 1px solid var(--tg-border);
  border-radius: var(--tg-radius-sm);
  box-shadow: var(--tg-shadow-2);
}

.kb-search__suggest button {
  display: flex;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: var(--tg-radius-xs);
  background: transparent;
  text-align: left;
  cursor: pointer;
}

.kb-search__suggest button:hover {
  background: var(--tg-surface-2);
}

.kb-search__suggest b {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  color: var(--tg-blue);
}

.kb-search__suggest span {
  font-size: 12px;
  color: var(--tg-text-2);
}

.kb-search__guide {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
  padding: 14px 16px;
  background: var(--tg-surface-2);
  border-radius: var(--tg-radius-sm);
}

.kb-search__guide h4 {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--tg-text);
}

.kb-search__guide ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.kb-search__guide li {
  display: flex;
  gap: 8px;
  align-items: baseline;
  padding: 3px 0;
  font-size: 12px;
  color: var(--tg-text-2);
}

.kb-search__guide code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  color: var(--tg-text);
}

.kb-search__guide-code {
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  line-height: 1.4;
}

.kb-search__guide-code:hover code {
  color: var(--tg-blue);
  text-decoration: underline;
}

.kb-search__guide-tip {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--tg-text-2);
}

.kb-search__count {
  font-size: 12px;
  color: var(--tg-text-2);
}

.kb-search__count b {
  color: var(--tg-text);
  font-variant-numeric: tabular-nums;
}

.kb-search__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.kb-search__chips li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  background: var(--tg-blue-soft);
  border-radius: var(--tg-radius-pill);
  font-size: 12px;
  color: var(--tg-blue);
}

.kb-search__chips li.is-neg {
  background: rgba(229, 57, 53, 0.1);
  color: var(--tg-red);
}

.kb-search__chips b {
  font-weight: 600;
}

.kb-search__chips em {
  font-style: normal;
  opacity: 0.8;
}

.kb-search__error {
  margin: 0;
  font-size: 13px;
  color: var(--tg-red);
}

.kb-search__tip,
.kb-search__empty {
  margin: 0;
  font-size: 13px;
  color: var(--tg-text-2);
}

.kb-search__results {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.kb-search__results li {
  padding: 10px 12px;
  background: var(--tg-surface-2);
  border: 1px solid transparent;
  border-radius: var(--tg-radius-sm);
  cursor: pointer;
  transition: border-color var(--tg-dur) var(--tg-ease), background var(--tg-dur) var(--tg-ease);
}

.kb-search__results li:hover {
  background: var(--tg-surface-3);
  border-color: var(--tg-border);
}

.kb-search__result-head {
  display: flex;
  gap: 8px;
  align-items: baseline;
}

.kb-search__title {
  font-size: 14px;
  font-weight: 600;
  color: var(--tg-text);
}

.kb-search__space,
.kb-search__author {
  font-size: 12px;
  color: var(--tg-text-3);
}

.kb-search__snippet,
.kb-search__context {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--tg-text-2);
}

.kb-search__context {
  opacity: 0.72;
}

.kb-search__snippet .is-hit {
  padding: 0 2px;
  background: var(--tg-blue-soft);
  border-radius: 3px;
  color: var(--tg-text);
}

.kb-search__meta {
  display: flex;
  gap: 12px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--tg-text-3);
}

.kb-search__related {
  padding-top: 8px;
  border-top: 1px solid var(--tg-border);
}

.kb-search__related h4 {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
}

.kb-search__related ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.kb-search__related li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--tg-border);
}

.kb-search__reason {
  margin-left: 8px;
  font-size: 12px;
  color: var(--tg-text-2);
}

.kb-search__score {
  font-size: 12px;
  color: var(--tg-text-3);
}
.kb-search__path{font-size:12px;opacity:.7;margin-top:2px}
</style>
