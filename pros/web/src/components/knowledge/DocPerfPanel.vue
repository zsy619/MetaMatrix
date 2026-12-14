<script setup lang="ts">
/**
 * 关键路径指标看板（清单 v6 #86）。
 *
 * 放在右下角悬浮，不占文档版面；默认收起，点一下展开。
 * 数据来自 `rtePerfSession`：打开耗时三段 + 保存成功/失败/冲突计数。
 *
 * 另外挂上「输入延迟」三项（最近 / 中位 / 超预算次数）。
 * 这是「飞书级丝滑」唯一有意义的度量口径：**按键 → 文字出现在画面上**。
 *
 * 指标同时写进根节点的 `data-perf-*` 属性：
 * 自动化测量**无法在页面里执行 JS**，只能读 DOM，
 * 所以把数字放进属性里，测量脚本才能拿到真实数据（而不是靠轮询猜）。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  perfSessionSnapshot,
  subscribePerfSession,
  type PerfSessionSnapshot,
} from '../../utils/rtePerfSession'
import { getInputLatencyMetrics, subscribeInputLatency } from '../../utils/rteInputLatency'

const open = ref(false)
const snapshot = ref<PerfSessionSnapshot>(perfSessionSnapshot())
const latency = ref(getInputLatencyMetrics())
let unsubscribe: (() => void) | null = null
let unsubscribeLatency: (() => void) | null = null
let timer: ReturnType<typeof setInterval> | null = null

function refresh() {
  snapshot.value = perfSessionSnapshot()
  latency.value = getInputLatencyMetrics()
}

onMounted(() => {
  unsubscribe = subscribePerfSession(refresh)
  // 输入延迟每记一个样本就推一次，保证 DOM 上的数字是实时的
  // （实测靠 1 秒轮询会滞后一拍，自动化脚本读到的还是旧值）。
  unsubscribeLatency = subscribeInputLatency(refresh)
  // 保险：万一某个样本没触发通知（例如跨文档清理），低频轮询兜底。
  timer = setInterval(refresh, 1000)
})
onBeforeUnmount(() => {
  unsubscribe?.()
  unsubscribe = null
  unsubscribeLatency?.()
  unsubscribeLatency = null
  if (timer !== null) {
    clearInterval(timer)
    timer = null
  }
})

/** 可选的分段耗时可能没打点，统一显示成「—」。 */
function fmtMs(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return `${Math.round(value)} ms`
}

const rows = computed(() => {
  const { open: timing, save } = snapshot.value
  const lat = latency.value
  return [
    { label: '首屏可见', value: timing.firstPaintMs === null ? '—' : `${Math.round(timing.firstPaintMs)} ms` },
    { label: '可编辑', value: timing.editableMs === null ? '—' : `${Math.round(timing.editableMs)} ms` },
    { label: '协同就绪', value: timing.collabReadyMs === null ? '—' : `${Math.round(timing.collabReadyMs)} ms` },
    { label: '·正文到手', value: fmtMs(timing.contentReadyMs) },
    { label: '·扩展就绪', value: fmtMs(timing.extensionsBuiltMs) },
    { label: '·编辑器建成', value: fmtMs(timing.editorCreatedMs) },
    { label: '·收尾完成', value: fmtMs(timing.editorSettledMs) },
    {
      label: '·分片挂载',
      value: snapshot.value.hydration.chunked
        ? `${snapshot.value.hydration.done}/${snapshot.value.hydration.total}`
        : '未分片',
    },
    { label: '输入延迟(中位)', value: lat.count ? `${Math.round(lat.p50Ms)} ms` : '—' },
    { label: '输入延迟(最差)', value: lat.count ? `${Math.round(lat.maxMs)} ms` : '—' },
    { label: '超预算按键', value: `${lat.overBudgetCount}` },
    { label: '保存次数', value: `${save.count}` },
    { label: '保存失败', value: `${save.failureCount}` },
    { label: '版本冲突', value: `${save.conflictCount}` },
  ]
})
</script>

<template>
  <div
    class="doc-perf"
    :data-perf-input-latency-count="latency.count"
    :data-perf-input-latency-last="latency.lastMs ?? ''"
    :data-perf-input-latency-p50="latency.p50Ms"
    :data-perf-input-latency-p95="latency.p95Ms"
    :data-perf-input-latency-max="latency.maxMs"
    :data-perf-input-latency-over-budget="latency.overBudgetCount"
    :data-perf-input-latency-keydowns="latency.keydownCount"
    :data-perf-input-latency-renders="latency.renderCount"
    :data-perf-open-first-paint="snapshot.open.firstPaintMs ?? ''"
    :data-perf-open-editable="snapshot.open.editableMs ?? ''"
    :data-perf-open-collab="snapshot.open.collabReadyMs ?? ''"
    :data-perf-open-content-ready="snapshot.open.contentReadyMs ?? ''"
    :data-perf-open-extensions-built="snapshot.open.extensionsBuiltMs ?? ''"
    :data-perf-open-editor-created="snapshot.open.editorCreatedMs ?? ''"
    :data-perf-open-editor-settled="snapshot.open.editorSettledMs ?? ''"
    :data-perf-hydration-chunked="snapshot.hydration.chunked ? '1' : '0'"
    :data-perf-hydration-total="snapshot.hydration.total"
    :data-perf-hydration-done="snapshot.hydration.done"
    :data-perf-hydration-finished="snapshot.hydration.finished ? '1' : '0'"
  >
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
