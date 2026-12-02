<script setup lang="ts">
import { computed } from 'vue'
import type { FieldMeta, RecordRow, ViewConfig } from '../types'
import { buildHierarchy, type HierarchyNode } from '../hierarchyLayout'

const props = defineProps<{
  fields: FieldMeta[]
  rows: RecordRow[]
  viewConfig?: ViewConfig
}>()
const emit = defineEmits<{
  (e: 'open-record', recordId: string): void
}>()

const parentField = computed(() => {
  const id = (props.viewConfig?.layout as { hierarchyParentFieldId?: string } | undefined)?.hierarchyParentFieldId
  if (id) return props.fields.find((field) => field.id === id)
  return props.fields.find((field) => field.type === 'link')
})
const titleField = computed(() => props.fields.find((field) => field.isPrimary) ?? props.fields[0])

function titleOf(row: RecordRow) {
  const value = titleField.value ? row.fields?.[titleField.value.id] : ''
  return value ? String(value) : '未命名'
}

const flat = computed(() => {
  const tree = buildHierarchy(props.rows, (row) => {
    const raw = parentField.value ? row.fields?.[parentField.value.id] : ''
    if (Array.isArray(raw)) return String(raw[0] || '')
    return raw ? String(raw) : ''
  })
  const out: Array<{ id: string; title: string; depth: number }> = []
  const walk = (nodes: HierarchyNode<RecordRow>[], depth: number) => {
    for (const node of nodes) {
      out.push({ id: node.id, title: titleOf(node.row), depth })
      walk(node.children, depth + 1)
    }
  }
  walk(tree, 0)
  return out
})
</script>

<template>
  <div class="be-tree">
    <p v-if="!parentField" class="be-tree__hint">指定一个关联到本表的字段作为父记录后，这里会按层级列出。</p>
    <button
      v-for="item in flat"
      :key="item.id"
      type="button"
      class="be-tree__item"
      :style="{ paddingLeft: `${12 + item.depth * 18}px` }"
      @click="emit('open-record', item.id)"
    >
      {{ item.title }}
    </button>
  </div>
</template>

<style scoped>
.be-tree { padding: 8px 0; overflow: auto; height: 100%; }
.be-tree__hint { margin: 0 16px 8px; color: var(--tg-text-2, #707579); font-size: 13px; }
.be-tree__item {
  display: block;
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  padding: 6px 12px;
  color: var(--tg-text, #0f0f0f);
}
.be-tree__item:hover { background: var(--tg-surface-2, #f4f4f5); }
</style>
