<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { aggregateTable } from '../api'
import type { FieldMeta, RecordRow, ViewConfig } from '../types'

const props = defineProps<{
  type: string
  fields: FieldMeta[]
  rows: RecordRow[]
  viewConfig?: ViewConfig
  projectId?: string
  tableId?: string
}>()

const cells = ref<Array<{ row: string; col: string; value: number }>>([])

const layout = computed(() => (props.viewConfig?.layout as Record<string, string> | undefined) ?? {})

function fieldByType(types: string[]) {
  return props.fields.find((field) => types.includes(field.type))
}

function cellText(row: RecordRow, fieldId?: string) {
  if (!fieldId) return ''
  const value = row.fields?.[fieldId]
  return value === undefined || value === null ? '' : String(value)
}

const chartBars = computed(() => {
  const field = props.fields.find((item) => item.id === layout.value.chartField) ?? fieldByType(['single_select', 'text'])
  const counts = new Map<string, number>()
  for (const row of props.rows) {
    const key = cellText(row, field?.id) || '空'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const max = Math.max(1, ...counts.values())
  return [...counts.entries()].map(([label, count]) => ({ label, count, width: `${(count / max) * 100}%` }))
})

const timeline = computed(() => {
  const start = props.fields.find((item) => item.id === layout.value.startField) ?? fieldByType(['date', 'datetime'])
  return props.rows
    .map((row) => ({ id: row.id, title: cellText(row, props.fields.find((item) => item.isPrimary)?.id), when: cellText(row, start?.id) }))
    .filter((item) => item.when)
    .sort((a, b) => a.when.localeCompare(b.when))
})

const points = computed(() => {
  const lat = props.fields.find((item) => item.id === layout.value.latField) ?? props.fields.find((item) => /纬|lat/i.test(item.name))
  const lng = props.fields.find((item) => item.id === layout.value.lngField) ?? props.fields.find((item) => /经|lng|lon/i.test(item.name))
  return props.rows
    .map((row) => ({
      id: row.id,
      title: cellText(row, props.fields.find((item) => item.isPrimary)?.id) || '点',
      lat: Number(cellText(row, lat?.id)),
      lng: Number(cellText(row, lng?.id)),
    }))
    .filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng))
})

async function loadPivot() {
  if (props.type !== 'pivot' || !props.projectId || !props.tableId) {
    cells.value = []
    return
  }
  const rowField = layout.value.rowField || fieldByType(['single_select', 'text'])?.id || ''
  const colField = layout.value.colField || ''
  if (!rowField) return
  try {
    const res = await aggregateTable(props.projectId, props.tableId, {
      rowField,
      colField,
      valField: layout.value.valField || '',
      agg: layout.value.agg || 'count',
    })
    cells.value = res.cells ?? []
  } catch {
    cells.value = []
  }
}

watch(() => [props.type, props.tableId, props.rows.length], () => void loadPivot(), { immediate: true })
</script>

<template>
  <div class="be-insight">
    <table v-if="type === 'pivot'" class="be-insight__table">
      <tbody>
        <tr v-for="cell in cells" :key="`${cell.row}-${cell.col}`">
          <td>{{ cell.row || '空' }}</td>
          <td>{{ cell.col || '全部' }}</td>
          <td>{{ cell.value }}</td>
        </tr>
        <tr v-if="!cells.length"><td>还没有可汇总的记录</td></tr>
      </tbody>
    </table>
    <ol v-else-if="type === 'timeline'" class="be-insight__list">
      <li v-for="item in timeline" :key="item.id"><time>{{ item.when }}</time> {{ item.title }}</li>
      <li v-if="!timeline.length">选一个日期字段后，记录会按时间排开</li>
    </ol>
    <div v-else-if="type === 'chart'" class="be-insight__bars">
      <div v-for="bar in chartBars" :key="bar.label" class="be-insight__bar">
        <span>{{ bar.label }}</span>
        <i :style="{ width: bar.width }" />
        <b>{{ bar.count }}</b>
      </div>
    </div>
    <ul v-else class="be-insight__list">
      <li v-for="point in points" :key="point.id">{{ point.title }} · {{ point.lat }}, {{ point.lng }}</li>
      <li v-if="!points.length">需要纬度、经度两个数字字段</li>
    </ul>
  </div>
</template>

<style scoped>
.be-insight { padding: 12px 16px; overflow: auto; }
.be-insight__table { width: 100%; border-collapse: collapse; background: #fff; }
.be-insight__table td { border-bottom: 1px solid #e2e8f0; padding: 8px 10px; }
.be-insight__list { margin: 0; padding-left: 18px; }
.be-insight__bar { display: grid; grid-template-columns: 120px 1fr 32px; gap: 8px; align-items: center; margin-bottom: 8px; }
.be-insight__bar i { display: block; height: 8px; border-radius: 99px; background: var(--tg-blue, #3390ec); }
</style>
