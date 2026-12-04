<script setup lang="ts">
/**
 * 元矩阵品牌九宫格加载动画（登录提交遮罩那套）。
 *
 * 视觉语言与登录页 / 注册页的提交遮罩完全一致：
 * 八个外围格子沿对角线依次脉冲（延迟由 --i 决定），
 * 中心格子持续呼吸并带一个白色圆点，形成"正在处理"的视觉重心。
 *
 * 抽成独立组件的原因：这套动画原先只长在 AuthSubmitOverlay 里，
 * 而"文档加载中…"这类**局部**加载态拿不到它 —— 只能退化成一行灰字，
 * 用户看不到系统还在忙。现在全局共用同一个组件，加载态也是同一套符号。
 *
 * 颜色走 CSS 变量而不是写死：
 * - 默认取 Telegram 设计系统的 --tg-blue（知识库、文档等主界面）；
 * - 登录页保留自己的 --mm-blue 皮肤（由 AuthSubmitOverlay 就地覆盖这两个变量）。
 */
withDefaults(
  defineProps<{
    /** 尺寸：sm 适合行内提示，md 适合面板级空态。 */
    size?: 'sm' | 'md'
    /** 文案（可省略）。省略时只出动画，不出字。 */
    label?: string
    /** 文案末尾是否带省略号。 */
    ellipsis?: boolean
  }>(),
  { size: 'sm', label: '', ellipsis: true },
)

/**
 * 九宫格里 8 个外围格的坐标。
 *
 * 中心格（呼吸 + 白点）固定在第 2 行第 2 列，所以外围格只剩这 8 个位置。
 * step 是"对角线波纹"的步号：同一条反对角线上的格子共用一个步号，
 * 于是波纹从左上角沿对角线一路推到右下角，而不是按行平铺。
 */
const PERIPHERAL: { row: number; col: number; step: number }[] = [
  { row: 1, col: 1, step: 0 },
  { row: 2, col: 1, step: 1 },
  { row: 1, col: 2, step: 1 },
  { row: 3, col: 1, step: 2 },
  { row: 1, col: 3, step: 2 },
  { row: 3, col: 2, step: 3 },
  { row: 2, col: 3, step: 3 },
  { row: 3, col: 3, step: 4 },
]
</script>

<template>
  <div
    class="brand-matrix-wrap"
    :class="`brand-matrix-wrap--${size}`"
    :role="label ? 'status' : undefined"
    :aria-live="label ? 'polite' : undefined"
  >
    <div class="brand-matrix" :class="`brand-matrix--${size}`" aria-hidden="true">
      <span
        v-for="(cell, i) in PERIPHERAL"
        :key="i"
        class="brand-matrix__cell"
        :style="{ '--i': cell.step, 'grid-area': `${cell.row} / ${cell.col}` }"
      />
      <span class="brand-matrix__cell brand-matrix__cell--core" style="grid-area: 2 / 2">
        <span class="brand-matrix__core-dot" />
      </span>
    </div>
    <p v-if="label" class="brand-matrix__label">
      <span>{{ label }}</span>
      <span v-if="ellipsis" class="brand-matrix__dots" aria-hidden="true"><i></i><i></i><i></i></span>
    </p>
  </div>
</template>

<style scoped>
.brand-matrix-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-width: 0;
}

/* 九宫格：3x3 布局，中心格放核心点。 */
.brand-matrix {
  display: grid;
  grid-template-columns: repeat(3, 14px);
  grid-template-rows: repeat(3, 14px);
  gap: 3px;
}

.brand-matrix--md {
  grid-template-columns: repeat(3, 22px);
  grid-template-rows: repeat(3, 22px);
  gap: 5px;
}

.brand-matrix__cell {
  border-radius: 6px;
  background: var(--bm-accent-soft, var(--tg-blue-soft, rgba(51, 144, 236, 0.14)));
  border: 1px solid transparent;
  animation: bm-pulse 1.5s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  /* 对角线推进：延迟按格子序号递增。 */
  animation-delay: calc(var(--i) * 0.11s);
}

.brand-matrix--md .brand-matrix__cell {
  border-radius: 9px;
}

/* 中心格：持续呼吸的强调色，代表"正在处理"。 */
.brand-matrix__cell--core {
  display: grid;
  place-items: center;
  background: var(--bm-accent, var(--tg-blue, #3390ec));
  animation: bm-breathe 1.5s ease-in-out infinite;
  animation-delay: 0s;
}

.brand-matrix__core-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #fff;
  animation: bm-dot 1.5s ease-in-out infinite;
}

.brand-matrix--md .brand-matrix__core-dot {
  width: 9px;
  height: 9px;
}

.brand-matrix__label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 13px;
  color: var(--bm-label, var(--tg-text-2, #707579));
}

.brand-matrix-wrap--md .brand-matrix__label {
  font-size: 14px;
}

.brand-matrix__dots {
  display: inline-flex;
  gap: 3px;
}

.brand-matrix__dots i {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: currentColor;
  opacity: 0.4;
  animation: bm-dot 1.1s ease-in-out infinite;
}

.brand-matrix__dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.brand-matrix__dots i:nth-child(3) {
  animation-delay: 0.3s;
}

@keyframes bm-pulse {
  0%,
  100% {
    background: var(--bm-accent-soft, var(--tg-blue-soft, rgba(51, 144, 236, 0.14)));
    border-color: transparent;
    transform: scale(0.86);
  }
  45% {
    background: var(--bm-accent, var(--tg-blue, #3390ec));
    border-color: var(--bm-accent, var(--tg-blue, #3390ec));
    transform: scale(1);
  }
}

@keyframes bm-breathe {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(51, 144, 236, 0.35);
    transform: scale(1);
  }
  50% {
    box-shadow: 0 0 0 7px rgba(51, 144, 236, 0);
    transform: scale(1.08);
  }
}

@keyframes bm-dot {
  0%,
  100% {
    opacity: 0.55;
    transform: scale(0.8);
  }
  50% {
    opacity: 1;
    transform: scale(1.15);
  }
}

/* 尊重系统的"减少动态效果"偏好。 */
@media (prefers-reduced-motion: reduce) {
  .brand-matrix__cell,
  .brand-matrix__cell--core,
  .brand-matrix__core-dot,
  .brand-matrix__dots i {
    animation: none !important;
  }
  .brand-matrix__cell {
    background: var(--bm-accent-soft, var(--tg-blue-soft, rgba(51, 144, 236, 0.14)));
    opacity: 0.7;
  }
  .brand-matrix__cell--core {
    background: var(--bm-accent, var(--tg-blue, #3390ec));
  }
}
</style>
