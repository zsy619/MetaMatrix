<script setup lang="ts">
/**
 * 画布 presence 层：渲染他人光标 + 「块被占用」描边。
 *
 * 放在缩放容器内部（与内容同一坐标系），所以缩放时光标跟着内容一起动，
 * 每个人看到的都是同一个内容位置。
 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { CANVAS_BLOCK_ATTR, canvasBlockBox, type CanvasPeer } from './canvasPresence'

const props = defineProps<{
  /** 他人光标。 */
  peers: CanvasPeer[]
  /** 缩放容器（内容坐标系原点）。 */
  root: HTMLElement | null
  /** 当前缩放比例。 */
  zoom: number
}>()

type BlockBox = {
  key: string
  left: number
  top: number
  width: number
  height: number
  color: string
  name: string
}

const boxes = ref<BlockBox[]>([])

/** 属性选择器里要转义 id 里的特殊字符。 */
function escapeAttr(value: string): string {
  return value.replace(/["\\]/g, '\\$&')
}

async function measure() {
  const root = props.root
  if (!root || !props.peers.length) {
    boxes.value = []
    return
  }
  const viewport = root.getBoundingClientRect()
  const out: BlockBox[] = []
  for (const peer of props.peers) {
    const id = peer.cursor.blockId
    if (!id) continue
    const el = root.querySelector(`[${CANVAS_BLOCK_ATTR}="${escapeAttr(id)}"]`)
    if (!el) continue
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    const box = canvasBlockBox(rect, viewport, props.zoom)
    out.push({
      key: `${peer.clientId}:${id}`,
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
      color: peer.color,
      name: peer.name,
    })
  }
  boxes.value = out
}

watch(
  () => [props.peers, props.zoom, props.root] as const,
  () => {
    void nextTick(measure)
  },
  { immediate: true, deep: true },
)

function onResize() {
  void measure()
}

onMounted(() => {
  window.addEventListener('resize', onResize)
  void measure()
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div class="cpc" aria-hidden="true">
    <div
      v-for="box in boxes"
      :key="box.key"
      class="cpc__block"
      :style="{
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
        borderColor: box.color,
      }"
    >
      <span class="cpc__block-tag" :style="{ background: box.color }">{{ box.name }} 正在编辑</span>
    </div>
    <div
      v-for="peer in props.peers"
      :key="peer.clientId"
      class="cpc__cursor"
      :style="{ left: `${peer.cursor.x}px`, top: `${peer.cursor.y}px` }"
    >
      <svg class="cpc__arrow" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path d="M1 1 L13 7 L7.2 8.2 L5 13 Z" :fill="peer.color" />
      </svg>
      <span class="cpc__name" :style="{ background: peer.color }">{{ peer.name }}</span>
    </div>
  </div>
</template>

<style scoped>
.cpc {
  position: absolute;
  inset: 0;
  z-index: 12;
  pointer-events: none;
  overflow: hidden;
}
.cpc__cursor {
  position: absolute;
  display: flex;
  align-items: flex-start;
  gap: 2px;
  transform: translate(-2px, -2px);
}
.cpc__arrow {
  filter: drop-shadow(0 1px 2px rgba(15, 23, 42, 0.35));
}
.cpc__name {
  margin-top: 10px;
  padding: 1px 6px;
  border-radius: 6px;
  font-size: 11px;
  line-height: 16px;
  color: #fff;
  white-space: nowrap;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.18);
}
.cpc__block {
  position: absolute;
  border: 2px solid;
  border-radius: 8px;
  box-sizing: border-box;
  background: color-mix(in srgb, currentColor 6%, transparent);
}
.cpc__block-tag {
  position: absolute;
  top: -18px;
  left: 0;
  padding: 0 6px;
  border-radius: 5px;
  font-size: 10px;
  line-height: 16px;
  color: #fff;
  white-space: nowrap;
}
</style>
