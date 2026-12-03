<script setup lang="ts">
/**
 * Markdown 在线预览。
 *
 * 复用 rteMarkdown.markdownToHtml：原始 HTML 一律转义、危险协议链接按纯文本输出，
 * 因此这里用 v-html 渲染是安全的。
 */
import { computed, ref } from 'vue'
import { markdownToHtml } from '../../utils/rteMarkdown'

const props = withDefaults(
  defineProps<{
    /** Markdown 源码。 */
    source: string
    /** 默认展示模式。 */
    defaultView?: 'preview' | 'source'
    /** 是否显示「预览 / 源码」切换条。 */
    showToggle?: boolean
  }>(),
  { defaultView: 'preview', showToggle: true },
)

const view = ref<'preview' | 'source'>(props.defaultView)
const html = computed(() => markdownToHtml(props.source || ''))
</script>

<template>
  <div class="mmd-preview">
    <div v-if="showToggle" class="mmd-preview__seg" role="tablist" aria-label="Markdown 展示方式">
      <button
        type="button"
        role="tab"
        :class="{ 'is-active': view === 'preview' }"
        :aria-selected="view === 'preview'"
        @click="view = 'preview'"
      >
        预览
      </button>
      <button
        type="button"
        role="tab"
        :class="{ 'is-active': view === 'source' }"
        :aria-selected="view === 'source'"
        @click="view = 'source'"
      >
        源码
      </button>
    </div>

    <div v-show="view === 'preview'" class="mmd-preview__body" v-html="html"></div>
    <pre v-show="view === 'source'" class="mmd-preview__source">{{ source }}</pre>
  </div>
</template>

<style scoped>
.mmd-preview {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
}

.mmd-preview__seg {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  align-self: flex-start;
  padding: 2px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.06);
}

.mmd-preview__seg button {
  border: 0;
  padding: 4px 12px;
  border-radius: 6px;
  background: transparent;
  color: var(--tg-text-2, #475569);
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
  transition: background 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.mmd-preview__seg button:hover {
  background: rgba(15, 23, 42, 0.05);
}

.mmd-preview__seg button.is-active {
  background: #fff;
  color: var(--tg-text-1, #0f172a);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.12);
}

.mmd-preview__body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 16px 4px;
  color: var(--tg-text-1, #0f172a);
  font-size: 15px;
  line-height: 1.75;
}

.mmd-preview__body :deep(h1),
.mmd-preview__body :deep(h2),
.mmd-preview__body :deep(h3),
.mmd-preview__body :deep(h4) {
  margin: 20px 0 10px;
  font-weight: 600;
  line-height: 1.4;
}

.mmd-preview__body :deep(h1) {
  font-size: 24px;
}

.mmd-preview__body :deep(h2) {
  font-size: 20px;
}

.mmd-preview__body :deep(h3) {
  font-size: 17px;
}

.mmd-preview__body :deep(p) {
  margin: 8px 0;
}

.mmd-preview__body :deep(ul),
.mmd-preview__body :deep(ol) {
  margin: 8px 0;
  padding-left: 24px;
}

.mmd-preview__body :deep(blockquote) {
  margin: 10px 0;
  padding: 8px 14px;
  border-left: 3px solid var(--tg-blue, #3390ec);
  background: rgba(51, 144, 236, 0.06);
  color: var(--tg-text-2, #475569);
}

.mmd-preview__body :deep(pre) {
  margin: 10px 0;
  padding: 12px 14px;
  border-radius: 10px;
  background: #0f172a;
  color: #e2e8f0;
  font-size: 13px;
  line-height: 1.6;
  overflow: auto;
}

.mmd-preview__body :deep(code) {
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.07);
  font-size: 13px;
}

.mmd-preview__body :deep(pre code) {
  padding: 0;
  background: transparent;
}

.mmd-preview__body :deep(table) {
  width: 100%;
  margin: 10px 0;
  border-collapse: collapse;
  font-size: 14px;
}

.mmd-preview__body :deep(th),
.mmd-preview__body :deep(td) {
  border: 1px solid var(--tg-border, #e5e7eb);
  padding: 7px 10px;
  text-align: left;
}

.mmd-preview__body :deep(th) {
  background: rgba(15, 23, 42, 0.04);
  font-weight: 600;
}

.mmd-preview__body :deep(a) {
  color: var(--tg-blue, #3390ec);
}

.mmd-preview__body :deep(img) {
  max-width: 100%;
  border-radius: 8px;
}

.mmd-preview__source {
  flex: 1;
  min-height: 0;
  margin: 0;
  overflow: auto;
  padding: 14px 16px;
  border-radius: 10px;
  background: #0f172a;
  color: #e2e8f0;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
