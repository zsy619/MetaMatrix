<script setup lang="ts">
/**
 * 画布外观控件（底色 / 强调色 / 字号 / 间距）。
 *
 * 一次设置对全部 84 个模板生效：写回 `current_data.theme`，
 * 令牌（--cv-page / --cv-accent / --cv-font-scale / --cv-gap）由 canvasChromeStyle 下发，
 * 模板自己的根节点也会拿到同一套变量。
 *
 * 之前这套控件是一个悬浮小面板，和右侧「页面设置」各说各话；
 * 现在收敛成控件组件，只在页面设置面板里出现一次。
 */
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useDocumentStore } from '../../stores/document'
import { canvasDensity, canvasFontScale } from './canvasChrome'
import type { CanvasDensity } from '../../types/canvas'

const store = useDocumentStore()

const PAGE_PRESETS = ['#f4f0e8', '#ffffff', '#f7f7f7', '#eef3f8', '#f3f0f7', '#fbf3e6']
const ACCENT_PRESETS = ['#3390ec', '#0f9d58', '#d93025', '#f2a600', '#7b5cf0', '#202124']
const FONT_SCALES = [0.9, 1, 1.1, 1.2]
const DENSITIES: CanvasDensity[] = ['compact', 'cozy', 'roomy']

const page = ref('#f4f0e8')
const accent = ref('#3390ec')
const fontScale = ref(1)
const density = ref<CanvasDensity>('cozy')

/** 从文档主题回填控件。 */
watch(
  () => store.current_data,
  () => {
    const theme = store.current_data?.theme
    page.value = theme?.paper || theme?.page || PAGE_PRESETS[0]!
    accent.value = theme?.accent || ACCENT_PRESETS[0]!
    fontScale.value = canvasFontScale(theme?.fontScale)
    density.value = canvasDensity(theme?.density)
  },
  { immediate: true, deep: true },
)

const densityLabel = computed(() => {
  if (density.value === 'compact') return '紧凑'
  if (density.value === 'roomy') return '宽松'
  return '标准'
})

/** 写入主题并触发保存。 */
function apply() {
  const ok = store.setCanvasTheme({
    page: page.value,
    accent: accent.value,
    fontScale: fontScale.value,
    density: density.value,
  })
  if (!ok) return
  void store.save().catch(() => {
    ElMessage.error('外观保存失败，稍后重试')
  })
  ElMessage.success('已应用外观')
}
</script>

<template>
  <div class="cac">
    <div class="cac__row">
      <span class="cac__label">页面底色</span>
      <div class="cac__swatches">
        <button
          v-for="color in PAGE_PRESETS"
          :key="color"
          type="button"
          class="cac__swatch"
          :class="{ 'is-active': page === color }"
          :style="{ background: color }"
          :aria-label="`底色 ${color}`"
          :aria-pressed="page === color"
          @click="page = color"
        />
      </div>
    </div>
    <div class="cac__row">
      <span class="cac__label">强调色</span>
      <div class="cac__swatches">
        <button
          v-for="color in ACCENT_PRESETS"
          :key="color"
          type="button"
          class="cac__swatch cac__swatch--dot"
          :class="{ 'is-active': accent === color }"
          :style="{ background: color }"
          :aria-label="`强调色 ${color}`"
          :aria-pressed="accent === color"
          @click="accent = color"
        />
      </div>
    </div>
    <div class="cac__row">
      <span class="cac__label">字号</span>
      <div class="cac__seg">
        <button
          v-for="scale in FONT_SCALES"
          :key="scale"
          type="button"
          class="cac__seg-btn"
          :class="{ 'is-active': fontScale === scale }"
          @click="fontScale = scale"
        >
          {{ Math.round(scale * 100) }}%
        </button>
      </div>
    </div>
    <div class="cac__row">
      <span class="cac__label">间距</span>
      <div class="cac__seg">
        <button
          v-for="item in DENSITIES"
          :key="item"
          type="button"
          class="cac__seg-btn"
          :class="{ 'is-active': density === item }"
          @click="density = item"
        >
          {{ item === 'compact' ? '紧凑' : item === 'roomy' ? '宽松' : '标准' }}
        </button>
      </div>
    </div>
    <div class="cac__foot">
      <span class="cac__hint">当前：{{ densityLabel }} · {{ Math.round(fontScale * 100) }}% 字号</span>
      <button type="button" class="cac__apply" @click="apply">应用</button>
    </div>
  </div>
</template>

<style scoped>
.cac {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cac__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cac__label {
  font-size: 12px;
  color: var(--mm-muted, #86909c);
  white-space: nowrap;
}
.cac__swatches {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.cac__swatch {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  border: 1px solid rgba(15, 23, 42, 0.14);
  cursor: pointer;
  padding: 0;
}
.cac__swatch--dot {
  border-radius: 50%;
}
.cac__swatch.is-active {
  outline: 2px solid var(--mm-blue, #3390ec);
  outline-offset: 1px;
}
.cac__seg {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.06);
}
.cac__seg-btn {
  border: 0;
  border-radius: 6px;
  padding: 4px 8px;
  font-size: 12px;
  background: transparent;
  color: var(--mm-text, #1d2129);
  cursor: pointer;
}
.cac__seg-btn.is-active {
  background: #fff;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
  font-weight: 600;
}
.cac__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 2px;
  padding-top: 10px;
  border-top: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
}
.cac__hint {
  font-size: 11px;
  color: var(--mm-muted, #86909c);
}
.cac__apply {
  height: 28px;
  padding: 0 14px;
  border: 0;
  border-radius: 8px;
  background: var(--mm-blue, #3390ec);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
</style>
