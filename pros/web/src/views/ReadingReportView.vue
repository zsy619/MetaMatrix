<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { getReadingReport, type ReadingReportRow } from '../api/knowledge'

const route = useRoute()
const router = useRouter()
const loading = ref(false)
const rows = ref<ReadingReportRow[]>([])

const projectId = computed(() => String(route.params.projectId || ''))
const spaceId = computed(() => {
  const q = route.query.spaceId
  return typeof q === 'string' && q ? q : null
})

const hot = computed(() => rows.value.filter((r) => r.readers > 0).slice(0, 50))
const cold = computed(() => rows.value.filter((r) => r.readers === 0).slice(0, 50))

async function load() {
  if (!projectId.value) return
  loading.value = true
  try {
    rows.value = await getReadingReport(projectId.value, spaceId.value)
  } catch (err) {
    ElMessage.error(`加载阅读报表失败：${(err as Error)?.message ?? '未知错误'}`)
  } finally {
    loading.value = false
  }
}

function openDoc(docId: string) {
  router.push({
    name: 'knowledge-doc',
    params: { projectId: projectId.value, documentId: docId },
  })
}

function back() {
  router.push({ name: 'knowledge', params: { projectId: projectId.value } })
}

watch([projectId, spaceId], load)
onMounted(load)
</script>

<template>
  <div class="rr">
    <header class="rr__head">
      <button type="button" class="rr__back" @click="back">← 返回知识库</button>
      <h1>阅读报表</h1>
      <p class="rr__hint">按读者数区分热门与冷门；稍后读单独统计。{{ spaceId ? '当前仅本知识库。' : '当前为项目全部知识库。' }}</p>
    </header>
    <div v-loading="loading" class="rr__grid">
      <section class="rr__panel">
        <h2>热门（有人读过）</h2>
        <ul v-if="hot.length">
          <li v-for="r in hot" :key="r.docId">
            <button type="button" @click="openDoc(r.docId)">{{ r.title || r.docId }}</button>
            <span>读者 {{ r.readers }} · 稍后读 {{ r.laterCount }}</span>
          </li>
        </ul>
        <p v-else class="rr__empty">暂无热门文档</p>
      </section>
      <section class="rr__panel">
        <h2>冷门（尚无阅读记录）</h2>
        <ul v-if="cold.length">
          <li v-for="r in cold" :key="r.docId">
            <button type="button" @click="openDoc(r.docId)">{{ r.title || r.docId }}</button>
            <span>读者 0 · 稍后读 {{ r.laterCount }}</span>
          </li>
        </ul>
        <p v-else class="rr__empty">没有冷门文档，或还没有报表数据</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.rr { padding: 20px 24px; max-width: 1100px; margin: 0 auto; }
.rr__head h1 { margin: 8px 0 4px; font-size: 20px; }
.rr__hint { margin: 0 0 16px; color: var(--mm-muted, #86909c); font-size: 13px; }
.rr__back { border: 0; background: transparent; color: var(--mm-blue, #1677ff); cursor: pointer; padding: 0; }
.rr__grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.rr__panel { border: 1px solid var(--el-border-color-lighter, #eee); border-radius: 12px; padding: 14px; background: #fff; }
.rr__panel h2 { margin: 0 0 10px; font-size: 14px; }
.rr__panel ul { list-style: none; margin: 0; padding: 0; }
.rr__panel li { display: flex; justify-content: space-between; gap: 8px; padding: 8px 0; border-bottom: 1px solid #f2f3f5; font-size: 13px; }
.rr__panel button { border: 0; background: transparent; color: var(--mm-text, #1d2129); cursor: pointer; text-align: left; font-weight: 600; }
.rr__panel span { color: var(--mm-muted, #86909c); white-space: nowrap; }
.rr__empty { color: var(--mm-muted, #86909c); font-size: 13px; }
@media (max-width: 800px) { .rr__grid { grid-template-columns: 1fr; } }
</style>
