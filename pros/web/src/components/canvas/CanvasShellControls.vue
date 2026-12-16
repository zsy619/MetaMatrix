<script setup lang="ts">
/**
 * 画布外壳控制簇（右下角悬浮）。
 *
 * 之前每个画布模板的缩放条各写各的，84 个模板 = 84 套行为，
 * 有的能适应视图、有的不能，有的能导出、有的只能截图。
 * 这里收敛成一套外壳能力：**对全部模板一次生效**，模板本身不用改。
 */
import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage } from 'element-plus'
import { Aim, Download, Minus, Plus, Setting } from '@element-plus/icons-vue'
import CanvasAppearancePanel from './CanvasAppearancePanel.vue'
import { useUiStore } from '../../stores/ui'
import { exportCanvas, fitScale, measureContent } from './canvasShell'

const props = defineProps<{
  /** 内容元素：拿它量尺寸、导出内容。 */
  target: () => HTMLElement | null
  /** 导出文件名。 */
  filename?: string
  /** 只读视图（分享页）：不提供导出，避免把分享内容带出去。 */
  readonly?: boolean
}>()

const ui = useUiStore()
const { zoom } = storeToRefs(ui)
const exporting = ref(false)
/** 外观面板（底色 / 强调色 / 字号 / 间距）开关。 */
const appearanceOpen = ref(false)

const percent = computed(() => Math.round(zoom.value * 100))

/** 适应视图：按内容实际尺寸算缩放比。 */
function fit() {
  const el = props.target()
  if (!el) return
  const content = measureContent(el.firstElementChild as HTMLElement | null)
  const viewport = el.getBoundingClientRect()
  ui.setZoom(fitScale(content, { width: viewport.width, height: viewport.height }))
}

async function doExport(format: 'png' | 'svg') {
  const el = props.target()
  if (!el) return
  exporting.value = true
  // 导出前把缩放复位，否则导出的图会被放大截断。
  const previous = zoom.value
  try {
    if (previous !== 1) ui.setZoom(1)
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
    await exportCanvas(el.firstElementChild as HTMLElement | null, {
      format,
      filename: props.filename || '画布',
    })
    ElMessage.success(format === 'png' ? '已导出 PNG' : '已导出 SVG')
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '导出失败')
  } finally {
    if (previous !== 1) ui.setZoom(previous)
    exporting.value = false
  }
}
</script>

<template>
  <div class="csc" role="toolbar" aria-label="画布视图控制">
    <div class="csc__cluster" aria-label="缩放">
      <button
        type="button"
        class="csc__btn"
        title="缩小"
        aria-label="缩小"
        @click="ui.zoomOut()"
      >
        <el-icon><Minus /></el-icon>
      </button>
      <button
        type="button"
        class="csc__value"
        title="回到 100%"
        aria-label="缩放比例，点击回到 100%"
        @click="ui.setZoom(1)"
      >
        {{ percent }}%
      </button>
      <button
        type="button"
        class="csc__btn"
        title="放大"
        aria-label="放大"
        @click="ui.zoomIn()"
      >
        <el-icon><Plus /></el-icon>
      </button>
    </div>
    <i class="csc__sep" />
    <button type="button" class="csc__btn" title="适应视图" aria-label="适应视图" @click="fit">
      <el-icon><Aim /></el-icon>
    </button>
    <button
      type="button"
      class="csc__btn"
      title="画布外观"
      aria-label="画布外观"
      @click="appearanceOpen = !appearanceOpen"
    >
      <el-icon><Setting /></el-icon>
    </button>
    <template v-if="!props.readonly">
      <i class="csc__sep" />
      <button
        type="button"
        class="csc__btn"
        title="导出 PNG"
        aria-label="导出 PNG"
        :disabled="exporting"
        @click="doExport('png')"
      >
        <el-icon><Download /></el-icon>
      </button>
      <button
        type="button"
        class="csc__btn csc__btn--text"
        title="导出 SVG"
        aria-label="导出 SVG"
        :disabled="exporting"
        @click="doExport('svg')"
      >
        SVG
      </button>
    </template>
  </div>
  <CanvasAppearancePanel :visible="appearanceOpen" @close="appearanceOpen = false" />
</template>

<style scoped>
.csc {
  position: absolute;
  right: 16px;
  /* 抬高一点：多数模板底部自带一条参数栏，避免压住它的控件。 */
  bottom: 68px;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  box-shadow: var(--glass-shadow-sm, 0 6px 18px rgba(15, 23, 42, 0.1));
  backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  -webkit-backdrop-filter: blur(var(--glass-blur, 18px)) saturate(var(--glass-saturate, 165%));
  opacity: 0.92;
  transition: opacity 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}
.csc:hover {
  opacity: 1;
}
.csc__cluster {
  display: flex;
  align-items: center;
  gap: 2px;
}
.csc__btn {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mm-text, #1d2129);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}
.csc__btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.95);
  box-shadow: var(--glass-shadow-sm, 0 4px 12px rgba(15, 23, 42, 0.08));
  transform: translateY(-1px);
}
.csc__btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.csc__value {
  min-width: 46px;
  height: 28px;
  padding: 0 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--mm-text, #1d2129);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.csc__value:hover {
  background: rgba(255, 255, 255, 0.95);
}
.csc__sep {
  width: 1px;
  height: 16px;
  background: var(--glass-ring, rgba(15, 23, 42, 0.12));
}
@media (prefers-reduced-motion: reduce) {
  .csc,
  .csc__btn,
  .csc__value {
    transition: none;
  }
}
</style>
