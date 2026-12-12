<script setup lang="ts">
/**
 * 条 63：对外发布站点门户（短链 /site/:slug；无 slug 时按 Host 走 by-host）。
 * 只读列出公开目录，并允许打开公开文档正文；私有节点及其子孙不会出现在列表中。
 */
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  getPublicKnowledgeByHost,
  getPublicKnowledgeByHostNode,
  getPublicKnowledgeSite,
  getPublicKnowledgeSiteNode,
  type KnowledgeNode,
  type KnowledgeSpace,
  type PublicKnowledgeDoc,
} from '../api/knowledge'
import AppLoading from '../components/common/AppLoading.vue'
import { sanitizeShareHtml } from '../utils/rteHtmlSanitize'

const route = useRoute()
const router = useRouter()
const loading = ref(true)
const docLoading = ref(false)
const error = ref('')
const space = ref<KnowledgeSpace | null>(null)
const nodes = ref<KnowledgeNode[]>([])
const active = ref<PublicKnowledgeDoc | null>(null)
const mode = ref<'slug' | 'host'>('slug')

const title = computed(() => space.value?.name || '公开知识库')
const slug = computed(() => String(route.params.slug || '').trim())

async function load() {
  loading.value = true
  error.value = ''
  active.value = null
  try {
    if (slug.value) {
      mode.value = 'slug'
      const res = await getPublicKnowledgeSite(slug.value)
      space.value = res.space
      nodes.value = res.nodes || []
    } else {
      mode.value = 'host'
      const res = await getPublicKnowledgeByHost(window.location.host)
      space.value = res.space
      nodes.value = res.nodes || []
    }
    const qNode = String(route.query.node || '').trim()
    if (qNode) await openNode(qNode, false)
  } catch (e) {
    error.value = (e as Error)?.message || '无法打开公开站点'
  } finally {
    loading.value = false
  }
}

async function openNode(nodeId: string, pushQuery = true) {
  if (!nodeId) return
  docLoading.value = true
  try {
    const doc =
      mode.value === 'slug'
        ? await getPublicKnowledgeSiteNode(slug.value, nodeId)
        : await getPublicKnowledgeByHostNode(nodeId, window.location.host)
    active.value = doc
    if (pushQuery) {
      await router.replace({ query: { ...route.query, node: nodeId } })
    }
  } catch (e) {
    active.value = null
    error.value = (e as Error)?.message || '无法打开文档'
  } finally {
    docLoading.value = false
  }
}

function backToList() {
  active.value = null
  const q = { ...route.query } as Record<string, string | string[] | undefined>
  delete q.node
  void router.replace({ query: q })
}

onMounted(() => {
  void load()
})

watch(slug, () => {
  void load()
})
</script>

<template>
  <div class="public-site">
    <AppLoading v-if="loading" />
    <div v-else-if="error && !space" class="public-site__err" role="alert">{{ error }}</div>
    <template v-else>
      <header class="public-site__head">
        <span class="public-site__icon" aria-hidden="true">{{ space?.icon || '📚' }}</span>
        <div>
          <h1>{{ title }}</h1>
          <p v-if="space?.summary" class="public-site__summary">{{ space.summary }}</p>
          <p class="public-site__mode">{{ mode === 'host' ? '自定义域名门户（只读）' : '短链门户（只读）' }}</p>
        </div>
      </header>

      <div v-if="active" class="public-site__doc">
        <button type="button" class="public-site__back" @click="backToList">← 返回目录</button>
        <h2>{{ active.title || '未命名' }}</h2>
        <AppLoading v-if="docLoading" />
        <article
          v-else-if="active.html"
          class="public-site__html"
          v-html="sanitizeShareHtml(active.html)"
        />
        <p v-else class="public-site__empty">该节点暂无可公开的正文（画布/无文档）。</p>
      </div>

      <template v-else>
        <ul class="public-site__list">
          <li v-for="n in nodes" :key="n.id">
            <button
              type="button"
              class="public-site__item"
              :disabled="!(n.nodeType === 'doc' || n.nodeType === 'note' || n.documentId)"
              @click="openNode(n.id)"
            >
              <span>{{ n.icon || '📄' }}</span>
              <span>{{ n.title || '未命名' }}</span>
              <span class="public-site__kind">{{ n.nodeType }}</span>
            </button>
          </li>
        </ul>
        <p v-if="!nodes.length" class="public-site__empty">暂无公开内容</p>
        <p v-if="error" class="public-site__err" role="alert">{{ error }}</p>
      </template>
    </template>
  </div>
</template>

<style scoped>
.public-site { max-width: 720px; margin: 2rem auto; padding: 0 1rem; }
.public-site__head { display: flex; gap: 0.75rem; align-items: flex-start; margin-bottom: 1.5rem; }
.public-site__icon { font-size: 2rem; }
.public-site__summary { color: var(--el-text-color-secondary, #666); margin: 0.25rem 0 0; }
.public-site__mode { color: #999; font-size: 0.85rem; margin: 0.25rem 0 0; }
.public-site__list { list-style: none; padding: 0; margin: 0; }
.public-site__item {
  display: flex; gap: 0.5rem; width: 100%; padding: 0.5rem 0;
  border: 0; border-bottom: 1px solid #eee; background: transparent; cursor: pointer; text-align: left;
}
.public-site__item:disabled { opacity: 0.55; cursor: default; }
.public-site__kind { margin-left: auto; color: #999; font-size: 0.85rem; }
.public-site__err, .public-site__empty { color: #a00; }
.public-site__back { border: 0; background: transparent; color: #2563eb; cursor: pointer; margin-bottom: 0.75rem; padding: 0; }
.public-site__html { line-height: 1.7; word-break: break-word; }
</style>
