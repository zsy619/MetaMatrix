<script setup lang="ts">
/**
 * 画布模板选择器（从 KnowledgeTree 拆出，条 1/95）。
 * 分类筛选 + 名称搜索 + 最近使用。
 */
import { computed, ref, watch } from 'vue'
import {
  type TemplateCategory,
  type TemplateId,
} from '../../stores/document'
import {
  filterCanvasTemplateItems,
  pushCanvasTemplateRecent,
  resolveCanvasTemplateRecentItems,
} from '../../utils/kbCanvasTemplatePicker'

const props = defineProps<{
  modelValue: boolean
  groups: { id: TemplateCategory; label: string; items: { id: TemplateId; name: string; description?: string }[] }[]
}>()
const emit = defineEmits<{
  'update:modelValue': [open: boolean]
  pick: [templateId: TemplateId]
}>()

const category = ref<'all' | TemplateCategory>('all')
const query = ref('')
const CANVAS_RECENT_KEY = 'mm-kb-canvas-template-recent'
const recentIds = ref<string[]>([])

const open = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
})

function loadRecent() {
  try {
    const raw = localStorage.getItem(CANVAS_RECENT_KEY)
    const ids = raw ? (JSON.parse(raw) as string[]) : []
    recentIds.value = Array.isArray(ids) ? ids.slice(0, 8) : []
  } catch {
    recentIds.value = []
  }
}

function pushRecent(templateId: string) {
  const next = pushCanvasTemplateRecent(recentIds.value, templateId, 8)
  recentIds.value = next
  try {
    localStorage.setItem(CANVAS_RECENT_KEY, JSON.stringify(next))
  } catch { /* ignore */ }
}

const allItems = computed(() => props.groups.flatMap((g) => g.items))

/** 「全部」计数：只受搜索影响，不受当前分类影响（条 95 信息架构）。 */
const allFilteredCount = computed(() => filterCanvasTemplateItems(allItems.value, query.value).length)

const templates = computed(() => {
  const items =
    category.value === 'all'
      ? allItems.value
      : props.groups.find((g) => g.id === category.value)?.items ?? []
  return filterCanvasTemplateItems(items, query.value)
})

const recentItems = computed(() =>
  resolveCanvasTemplateRecentItems(allItems.value, recentIds.value) as typeof allItems.value,
)

watch(
  () => props.modelValue,
  (v) => {
    if (v) {
      category.value = 'all'
      query.value = ''
      loadRecent()
    }
  },
)

function pick(id: TemplateId) {
  pushRecent(id)
  open.value = false
  emit('pick', id)
}
</script>

<template>
  <el-dialog v-model="open" title="选择画布模板" width="640px" append-to-body>
    <div class="kn-quick">
      <el-input
        v-model="query"
        size="small"
        clearable
        placeholder="搜索画布模板名称 / 说明"
        class="kn-quick__canvas-search"
        style="margin-bottom: 8px"
      />
      <div
        v-if="recentItems.length && !query.trim()"
        class="kn-quick__template-list kn-quick__template-list--canvas"
        style="margin-bottom: 10px"
      >
        <p class="kn-quick__template-empty" style="margin: 0 0 6px">最近使用</p>
        <button
          v-for="item in recentItems"
          :key="'recent-' + item.id"
          type="button"
          class="kn-quick__template kn-quick__template--canvas"
          @click="pick(item.id)"
        >
          <span class="kn-quick__template-label">{{ item.name }}</span>
          <span class="kn-quick__template-desc">{{ item.description }}</span>
        </button>
      </div>
      <div class="kn-quick__template-cats">
        <button
          type="button"
          class="kn-quick__template-cat"
          :class="{ 'is-active': category === 'all' }"
          @click="category = 'all'"
        >
          全部<span class="kn-quick__template-cat-count">{{ allFilteredCount }}</span>
        </button>
        <button
          v-for="group in groups"
          :key="group.id"
          type="button"
          class="kn-quick__template-cat"
          :class="{ 'is-active': category === group.id }"
          @click="category = group.id"
        >
          {{ group.label }}<span class="kn-quick__template-cat-count">{{ group.items.length }}</span>
        </button>
      </div>
      <div class="kn-quick__template-list kn-quick__template-list--canvas">
        <button
          v-for="item in templates"
          :key="item.id"
          type="button"
          class="kn-quick__template kn-quick__template--canvas"
          @click="pick(item.id)"
        >
          <span class="kn-quick__template-label">{{ item.name }}</span>
          <span class="kn-quick__template-desc">{{ item.description }}</span>
        </button>
        <p v-if="!templates.length" class="kn-quick__template-empty">该分类下还没有画布模板。</p>
      </div>
    </div>
  </el-dialog>
</template>
