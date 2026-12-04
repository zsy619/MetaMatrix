<script setup lang="ts">
import { computed } from 'vue'
import {
  degradeNoticeText,
  recoverNoticeText,
  type CollabBackpressureMetrics,
} from './collabBackpressure'

/**
 * 协同降级提示（清单 40）。
 *
 * 非阻塞：只是一条状态条文案 / 轻提示，不弹窗、不遮挡正文。
 * 沿用文档页协同状态条（.doc-view__presence-count）的排版节奏：
 * 12px 字号、次级文字色、圆角药丸；警示色用 telegram.css 的 --tg-* 令牌。
 *
 * 用法（宿主接线在 DocView.vue 的状态条一行）：
 * <CollabDegradeNotice :degraded="collabDegraded" :reason="collabReason" />
 */

const props = withDefaults(
  defineProps<{
    /** 是否处于降级模式。 */
    degraded: boolean
    /** 降级原因（中文短句）。 */
    reason?: string
    /** 恢复后是否继续显示「已恢复」提示。 */
    recovered?: boolean
    /** 背压度量，用于展示积压条数。 */
    metrics?: CollabBackpressureMetrics | null
  }>(),
  {
    reason: '',
    recovered: false,
    metrics: null,
  },
)

const text = computed(() => {
  if (props.degraded) return degradeNoticeText(props.reason)
  if (props.recovered) return recoverNoticeText()
  return ''
})

const visible = computed(() => props.degraded || props.recovered)

const pending = computed(() => {
  const m = props.metrics
  if (!m) return 0
  return Math.max(0, m.pendingMessages) + Math.max(0, m.pendingAcks)
})
</script>

<template>
  <span
    v-if="visible"
    class="collab-degrade"
    :class="{ 'is-degraded': degraded, 'is-recovered': !degraded && recovered }"
    role="status"
    aria-live="polite"
  >
    <i class="collab-degrade__dot" aria-hidden="true" />
    <span class="collab-degrade__text">{{ text }}</span>
    <span v-if="degraded && pending > 0" class="collab-degrade__count">积压 {{ pending }}</span>
  </span>
</template>

<style scoped>
.collab-degrade {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 2px 10px;
  border-radius: var(--tg-radius-pill, 999px);
  font-size: 12px;
  line-height: 18px;
  color: var(--tg-text-2, #707579);
  background: var(--tg-surface-2, #f4f4f5);
  border: 1px solid var(--tg-border, #e6e6e6);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: color var(--tg-dur, 160ms) var(--tg-ease, cubic-bezier(0.2, 0.8, 0.3, 1)),
    background var(--tg-dur, 160ms) var(--tg-ease, cubic-bezier(0.2, 0.8, 0.3, 1)),
    border-color var(--tg-dur, 160ms) var(--tg-ease, cubic-bezier(0.2, 0.8, 0.3, 1));
}

.collab-degrade.is-degraded {
  color: var(--tg-text);
  background: color-mix(in srgb, var(--tg-yellow) 16%, var(--tg-surface));
  border-color: color-mix(in srgb, var(--tg-yellow) 48%, var(--tg-border));
}

.collab-degrade.is-recovered {
  color: var(--tg-text-2, #707579);
  background: var(--tg-surface-2, #f4f4f5);
  border-color: var(--tg-border, #e6e6e6);
}

.collab-degrade__dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.75;
}

.collab-degrade.is-degraded .collab-degrade__dot {
  background: var(--tg-yellow, #f7bc2f);
  opacity: 1;
  animation: collab-degrade-pulse 1.6s var(--tg-ease, cubic-bezier(0.2, 0.8, 0.3, 1)) infinite;
}

.collab-degrade__text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.collab-degrade__count {
  flex: none;
  padding: 0 6px;
  border-radius: var(--tg-radius-xs, 6px);
  background: rgba(15, 23, 42, 0.06);
  font-variant-numeric: tabular-nums;
}

@keyframes collab-degrade-pulse {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .collab-degrade,
  .collab-degrade.is-degraded .collab-degrade__dot {
    animation: none;
    transition: none;
  }
}
</style>

