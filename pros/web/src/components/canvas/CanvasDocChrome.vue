<script setup lang="ts">
/**
 * 画布文档外壳：统一标题 / 副标题 / 页脚。
 *
 * 84 个模板里只有一半自己画了标题，而且样式各不相同（h1/h2/自定义 class）。
 * 这里给**没有自带标题**的模板补一套统一排版，
 * 自带标题的模板保持原样（避免重复渲染）。
 */
import { computed } from 'vue'
import { readDocChrome } from './canvasDocChrome'

const props = defineProps<{
  doc: unknown
  /** 模板自己是否已经画了标题。 */
  hasOwnTitle?: boolean
  /** 模板自己是否已经画了页脚。 */
  hasOwnFooter?: boolean
  /** auto：标题 + 页脚；footer：只画页脚。 */
  mode?: 'auto' | 'footer'
}>()

const chrome = computed(() => readDocChrome(props.doc))
const isFooterOnly = computed(() => props.mode === 'footer')
const showTitle = computed(() => !isFooterOnly.value && !props.hasOwnTitle && !!chrome.value.title)
const showSubtitle = computed(() => !isFooterOnly.value && !props.hasOwnTitle && !!chrome.value.subtitle)
const showFooter = computed(() => !props.hasOwnFooter && !!chrome.value.footer)
</script>

<template>
  <header v-if="showTitle || showSubtitle" class="cv-chrome__head" data-cv-title-block>
    <h1 v-if="showTitle" class="cv-chrome__title" data-cv-title>{{ chrome.title }}</h1>
    <p v-if="showSubtitle" class="cv-chrome__subtitle">{{ chrome.subtitle }}</p>
  </header>
  <footer v-if="showFooter" class="cv-chrome__foot" data-cv-footer>{{ chrome.footer }}</footer>
</template>

<style scoped>
.cv-chrome__head {
  padding: 28px 32px 8px;
  text-align: center;
}
.cv-chrome__title {
  margin: 0;
  font-size: calc(26px * var(--cv-font-scale, 1));
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--cv-ink-strong, #202124);
}
.cv-chrome__subtitle {
  margin: 8px 0 0;
  font-size: calc(13px * var(--cv-font-scale, 1));
  color: var(--cv-muted, #5f6368);
}
.cv-chrome__foot {
  padding: 12px 32px 24px;
  text-align: center;
  font-size: calc(12px * var(--cv-font-scale, 1));
  color: var(--cv-muted, #5f6368);
  border-top: 1px solid var(--cv-hairline, rgba(60, 50, 20, 0.08));
  margin-top: auto;
}
</style>
