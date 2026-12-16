<script setup lang="ts">
/**
 * 四象限画布的组合渲染。
 *
 * 原先这四个图层是在 CanvasViewport 的模板里内联拼的，
 * 模板注册表要「一个模板对应一个组件」，这里把它们收成组件，
 * 渲染结构与原来完全一致（数据、顺序、属性都不变）。
 */
import BackgroundLayer from './BackgroundLayer.vue'
import QuadrantGrid from './QuadrantGrid.vue'
import AxesLayer from './AxesLayer.vue'
import MarkersLayer from './MarkersLayer.vue'
import type { QuadrantDocumentJSON } from '../../types/canvas'

defineProps<{ doc: QuadrantDocumentJSON }>()
</script>

<template>
  <BackgroundLayer
    v-if="doc.theme?.background"
    :background="doc.theme.background"
  />
  <QuadrantGrid :quadrants="doc.quadrants" />
  <AxesLayer :axes="doc.axes" />
  <MarkersLayer :markers="doc.markers" />
</template>
