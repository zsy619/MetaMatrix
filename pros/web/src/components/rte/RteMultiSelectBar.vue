<script setup lang="ts">
/**
 * 多段选择操作条（清单 #3）。
 *
 * 交互：⌘/Ctrl + 拖选可以把不连续的多段文字加入「选区集合」，
 * 顶部浮出本操作条，点「加粗 / 斜体 / 删除」时对每一段依次执行。
 *
 * 位置：贴着最后一个选区的上方（用 fixed + 动态 top/left 定位），
 * 避免遮挡正在编辑的内容。
 */
import { computed } from 'vue'
import { IconBold, IconItalic, IconClear } from '../rteToolbarIcons'

const props = defineProps<{
  visible: boolean
  /** 已选段数。 */
  count: number
  /** 已选字符数。 */
  chars: number
  /** 浮条位置（视口坐标）。 */
  top: number
  left: number
}>()

const emit = defineEmits<{
  (e: 'bold'): void
  (e: 'italic'): void
  (e: 'remove'): void
  (e: 'clear'): void
}>()

const summary = computed(() => {
  if (props.chars > 0) return `已选 ${props.count} 段 · ${props.chars} 字`
  return `已选 ${props.count} 段`
})
</script>

<template>
  <div
    v-if="visible"
    class="rte-ms"
    role="toolbar"
    aria-label="多段选择操作"
    :style="{ top: `${top}px`, left: `${left}px` }"
  >
    <span class="rte-ms-summary">{{ summary }}</span>
    <span class="rte-ms-sep" />
    <button type="button" class="rte-ms-btn" title="加粗" @click="emit('bold')">
      <IconBold width="16" height="16" />
    </button>
    <button type="button" class="rte-ms-btn" title="斜体" @click="emit('italic')">
      <IconItalic width="16" height="16" />
    </button>
    <button type="button" class="rte-ms-btn is-danger" title="删除所选" @click="emit('remove')">
      <IconClear width="16" height="16" />
    </button>
    <span class="rte-ms-sep" />
    <button type="button" class="rte-ms-btn is-text" @click="emit('clear')">清除</button>
  </div>
</template>

<style scoped>
.rte-ms {
  position: fixed;
  z-index: 2100;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  font-size: 12px;
  color: #fff;
  background: rgba(29, 33, 41, 0.94);
  border-radius: 10px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.24);
  transform: translate(-50%, -100%);
}

.rte-ms-summary {
  padding: 0 6px;
  color: rgba(255, 255, 255, 0.86);
  white-space: nowrap;
}

.rte-ms-sep {
  width: 1px;
  height: 16px;
  background: rgba(255, 255, 255, 0.18);
}

.rte-ms-btn {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: rgba(255, 255, 255, 0.88);
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
  transition: background 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.rte-ms-btn:hover {
  background: rgba(255, 255, 255, 0.14);
}

.rte-ms-btn.is-danger:hover {
  background: rgba(245, 63, 63, 0.24);
}

.rte-ms-btn.is-text {
  width: auto;
  padding: 0 10px;
  font-size: 12px;
}
</style>
