<script setup lang="ts">
/**
 * 安全的高亮文本渲染。
 *
 * 条 009 / 052：树搜索结果此前用 `v-html="highlight(title, query)"` 渲染，
 * 有两个问题：
 *
 *  1. **转义顺序错了** —— 旧实现先把整段文本转义（& → &amp;），
 *     再拿**原始查询词**去匹配。于是搜 "A&B" 时，
 *     文本里已经是 "A&amp;B"，跟 "A&B" 匹配不上 → 高亮不出来。
 *     搜 "a<b" 同理。
 *  2. **多关键词不支持** —— 只拿整条查询串去匹配，
 *     搜 "预算 报告" 时两个词都命中的话一个都不会标。
 *
 * 现在改成：先按码点定位命中区间，**只对命中片段做转义**，
 * 未命中的部分原样输出（Vue 的文本插值本身会转义）。
 * 不再用 v-html，也就不存在 XSS 面。
 */
import { computed } from 'vue'
import { highlightParts } from '../../utils/kbDeep'

const props = withDefaults(
  defineProps<{
    /** 要高亮的文本。 */
    text?: string
    /** 命中关键词。 */
    terms?: string[]
  }>(),
  { text: '', terms: () => [] },
)

const parts = computed(() => highlightParts(props.text || '', props.terms || [], Number.MAX_SAFE_INTEGER))
</script>

<template>
  <span class="kb-hl">
    <template v-for="(part, index) in parts" :key="index">
      <mark v-if="part.hit">{{ part.text }}</mark>
      <template v-else>{{ part.text }}</template>
    </template>
  </span>
</template>

<style scoped>
.kb-hl mark {
  background: #fef7e0;
  color: inherit;
  padding: 0 2px;
  border-radius: 3px;
}
</style>
