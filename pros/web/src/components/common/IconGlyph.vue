<script setup lang="ts">
/**
 * 图标渲染的统一出口。
 *
 * 数字 0~99 / 字母 A~Z 在库里就是普通文本（"A" / "42"），
 * 只有渲染成 CSS 徽标才是「真实图标」的样子。
 * 这里统一判定 + 渲染，选择器与所有展示位共用，杜绝两套样式漂移。
 */
import { computed } from 'vue'
import { iconBadgeKind, type IconBadgeKind } from '../../utils/iconBadge'

const props = withDefaults(
  defineProps<{
    /** 图标值（库里存的原始字符串）。 */
    char?: string | null
    /** 徽标直径（px）；非徽标字符忽略该参数。 */
    size?: number
    /** 图标为空时的占位字符。 */
    fallback?: string
  }>(),
  { char: '', size: 24, fallback: '' },
)

const kind = computed<IconBadgeKind | null>(() => iconBadgeKind(props.char))
const text = computed(() => props.char || props.fallback)

/** 徽标尺寸：直径随 size 缩放，字号取直径的 54%（数字）/ 58%（字母）。 */
const badgeStyle = computed(() => ({
  '--mm-badge-size': `${props.size}px`,
  '--mm-badge-font': `${Math.max(9, Math.round(props.size * (kind.value === 'letter' ? 0.58 : 0.54)))}px`,
}))
</script>

<template>
  <span
    v-if="kind"
    class="mm-icon-badge"
    :class="`is-${kind}`"
    :style="badgeStyle"
    :title="text"
  >{{ text }}</span>
  <span v-else class="mm-icon-glyph">{{ text }}</span>
</template>
