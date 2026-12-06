<script setup lang="ts">
/**
 * 关键路径指标看板（清单 v6 #86）。
 *
 * 放在右下角悬浮，不占文档版面；默认收起，点一下展开。
 * 数据来自 `rtePerfSession`：打开耗时三段 + 保存成功/失败/冲突计数。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  perfSessionSnapshot,
  subscribePerfSession,
  type PerfSessionSnapshot,
} from '../../utils/rtePerfSession'

const open = ref(false)
const snapshot = ref<PerfSessionSnapshot>(perfSessionSnapshot())
let unsubscribe: (() => void) | null = null

onMounted(() => {
  unsubscribe = subscribePerfSession(() => {
    snapshot.value = perfSessionSnapshot()
  })
})
onBeforeUnmount(() => {
  unsubscribe?.()
  unsubscribe = null
})

const rows = computed(() => {
  const { open: timing, save } = snapshot.value
  return [
    { label: '首屏可见', value: timing.firstPaintMs === null ? '—' : `${Math.round(timing.firstPaintMs)} ms` },
    { label: '可编辑', value: timing.editableMs === null ? '—' : `${Math.round(timing.editableMs)} ms` },
    { label: '协同就绪', value: timing.collabReadyMs === null ? '—' : `${Math.round(timing.collabReadyMs)} ms` },
    { label: '保存次数', value: `${save.count}` },
    { label: '保存失败', value: `${save.failureCount}` },
    { label: '版本冲突', value: `${save.conflictCount}` },
  ]
})
</script>

<template>
  <div class="doc-perf">
    <button
      type="button"
      class="doc-perf__chip"
      :aria-expanded="open"
      title="关键路径指标"
      @click="open = !open"
    >
      <span class="doc-perf__dot" aria-hidden="true" />
      指标
    </button>
    <div v-if="open" class="doc-perf__panel" role="dialog" aria-label="关键路径指标">
      <div class="doc-perf__title">关键路径</div>
      <div v-for="row in rows" :key="row.label" class="doc-perf__row">
        <span class="doc-perf__label">{{ row.label }}</span>
        <span class="doc-perf__value">{{ row.value }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.doc-perf {
  position: fixed;
  /* 右侧大纲宽度 300px，看板落在正文与大纲之间的空档里，不遮挡大纲条目 */
  right: var(--doc-perf-right, 18px);
  /* 让开正文底部常驻的页面设置条（约 120px），看板不压住它 */
  bottom: 130px;
  z-index: 40;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  font-size: 12px;
}

.doc-perf__chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--tg-border, #e5e6eb);
  border-radius: 12px;
  background: var(--tg-surface, #fff);
  color: var(--tg-text-secondary, #4e5969);
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.08);
  transition: background 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.doc-perf__chip:hover {
  background: var(--tg-surface-hover, #f7f8fa);
}

.doc-perf__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--tg-blue, #3390ec);
}

.doc-perf__panel {
  min-width: 208px;
  padding: 12px 14px;
  border: 1px solid var(--tg-border, #e5e6eb);
  border-radius: 12px;
  background: var(--tg-surface, #fff);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.12);
}

.doc-perf__title {
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--tg-text, #1d2129);
}

.doc-perf__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 3px 0;
}

.doc-perf__label {
  color: var(--tg-text-secondary, #4e5969);
}

.doc-perf__value {
  font-variant-numeric: tabular-nums;
  color: var(--tg-text, #1d2129);
}
</style>
