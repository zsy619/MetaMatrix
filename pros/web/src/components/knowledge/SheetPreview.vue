<script setup lang="ts">
/**
 * 分享页里的多维表格只读预览。
 *
 * 按视图类型呈现：表格、看板、画廊、日历，不再把所有视图摊成同一张表。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { cellText, migrateSheet, viewRows, type SheetData, type SheetRow } from './sheetModel'
import { readSharePreview, writeSharePreview } from '../../utils/sharePreviewMemory'

const props = defineProps<{ data: unknown; storageKey?: string }>()

const sheet = computed<SheetData>(() => migrateSheet(props.data))
const viewIndex = ref(0)

function memoryKey() {
  return props.storageKey ? `mm.share.preview.${props.storageKey}` : ''
}

onMounted(() => {
  const key = memoryKey()
  if (!key || typeof localStorage === 'undefined') return
  viewIndex.value = readSharePreview(localStorage.getItem(key)).view
})
watch(viewIndex, (view) => {
  const key = memoryKey()
  if (!key || typeof localStorage === 'undefined') return
  const prev = readSharePreview(localStorage.getItem(key))
  localStorage.setItem(key, writeSharePreview({ ...prev, view }))
})
const view = computed(() => sheet.value.views[viewIndex.value] ?? sheet.value.views[0] ?? null)
const fields = computed(() => sheet.value.fields)
const rows = computed(() => (view.value ? viewRows(sheet.value, view.value) : sheet.value.rows))
const groupField = computed(() => fields.value.find((field) => field.id === view.value?.groupBy) ?? null)
const dateField = computed(() => fields.value.find((field) => field.type === 'date'))
const titleField = computed(() => fields.value[0])

const columns = computed(() => {
  if (view.value?.type !== 'kanban') return []
  const field = groupField.value
  const map = new Map<string, SheetRow[]>()
  const presets = field?.options ?? []
  for (const name of presets) map.set(name, [])
  for (const row of rows.value) {
    const raw = field ? row.cells[field.id] : ''
    const key = Array.isArray(raw) ? String(raw[0] || '未分类') : String(raw || '未分类')
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(row)
  }
  if (!map.size) map.set('全部', rows.value)
  return [...map.entries()].map(([key, list]) => ({ key, rows: list }))
})

const byDay = computed(() => {
  const field = dateField.value
  const map = new Map<string, SheetRow[]>()
  if (!field) return [] as Array<[string, SheetRow[]]>
  for (const row of rows.value) {
    const key = String(row.cells[field.id] || '').slice(0, 10) || '未定日期'
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(row)
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
})

function titleOf(row: SheetRow): string {
  const field = titleField.value
  if (!field) return '未命名'
  return cellText(row.cells[field.id]) || '未命名'
}
</script>

<template>
  <div class="sheet-preview">
    <div v-if="sheet.views.length > 1" class="sheet-preview__views" role="tablist">
      <button
        v-for="(item, index) in sheet.views"
        :key="item.id"
        type="button"
        class="sheet-preview__view"
        :aria-pressed="view?.id === item.id"
        @click="viewIndex = index"
      >
        {{ item.name || item.type }}
      </button>
    </div>

    <div v-if="view?.type === 'kanban'" class="sheet-preview__kanban">
      <section v-for="col in columns" :key="col.key" class="sheet-preview__col">
        <h3>{{ col.key }} <span>{{ col.rows.length }}</span></h3>
        <article v-for="row in col.rows" :key="row.id">{{ titleOf(row) }}</article>
      </section>
    </div>

    <div v-else-if="view?.type === 'gallery'" class="sheet-preview__gallery">
      <article v-for="row in rows" :key="row.id" class="sheet-preview__card">
        <strong>{{ titleOf(row) }}</strong>
        <p v-for="field in fields.slice(1, 5)" :key="field.id">
          {{ field.name }}：{{ cellText(row.cells[field.id]) }}
        </p>
      </article>
    </div>

    <div v-else-if="view?.type === 'calendar'" class="sheet-preview__agenda">
      <section v-for="[day, list] in byDay" :key="day">
        <h3>{{ day }}</h3>
        <p v-for="row in list" :key="row.id">{{ titleOf(row) }}</p>
      </section>
      <p v-if="!byDay.length" class="sheet-preview__empty">还没有排到日期上的记录。</p>
    </div>

    <table v-else-if="fields.length" class="sheet-preview__table">
      <thead>
        <tr>
          <th v-for="field in fields" :key="field.id">{{ field.name }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.id">
          <td v-for="field in fields" :key="field.id">
            {{ cellText(row.cells[field.id]) }}
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else class="sheet-preview__empty">这张多维表格还没有字段。</p>
    <p v-if="fields.length && !rows.length && view?.type !== 'calendar'" class="sheet-preview__empty">还没有记录。</p>
  </div>
</template>

<style scoped>
.sheet-preview { overflow-x: auto; }
.sheet-preview__views { display: flex; gap: 6px; margin-bottom: 10px; }
.sheet-preview__view {
  min-height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(15, 23, 42, 0.12);
  background: #fff;
  font-weight: 700;
  cursor: pointer;
}
.sheet-preview__view[aria-pressed='true'] { background: #3390ec; color: #fff; border-color: #3390ec; }
.sheet-preview__kanban, .sheet-preview__gallery { display: flex; gap: 10px; align-items: flex-start; }
.sheet-preview__col, .sheet-preview__card {
  min-width: 160px;
  padding: 8px;
  border-radius: 10px;
  background: #f7f8fa;
}
.sheet-preview__col h3, .sheet-preview__agenda h3 { margin: 0 0 8px; font-size: 14px; }
.sheet-preview__col article, .sheet-preview__agenda p { margin: 0 0 6px; }
.sheet-preview__table { width: 100%; border-collapse: collapse; font-size: 13px; }
.sheet-preview__table th, .sheet-preview__table td {
  border: 1px solid var(--glass-ring, rgba(15, 23, 42, 0.09));
  padding: 8px 10px;
  text-align: left;
  vertical-align: top;
  white-space: pre-wrap;
}
.sheet-preview__table th { background: rgba(255, 255, 255, 0.62); font-weight: 600; }
.sheet-preview__empty { text-align: center; color: var(--mm-muted, #86909c); font-size: 13px; padding: 24px 0; }
</style>
