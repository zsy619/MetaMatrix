<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import type { DocumentSummary } from '../../api/documents'
import { createKnowledgeNode, searchAttachments, searchKnowledgeSpace, type KnowledgeSearchHit } from '../../api/knowledge'
import {
  buildKnowledgeSpaceSearchParams,
  DEFAULT_ATTACHMENT_SEARCH_LIMIT,
  mergeAttachmentSearchHits,
} from '../../utils/knowledgeSpaceSearch'
import { importKnowledgeFiles, preflightKnowledgeImportFiles } from '../../api/knowledge_v5'
import { listOpenComments, type OpenComment } from '../../api/knowledgeWorkspace'
import {
  listAssignedComments,
  listReadLater,
  forgetSearch,
  listCommented,
  listSearchHistory,
  listUnread,
  listCatalogViews,
  rememberSearch,
  saveCatalogView,
  suggestSearch,
  type CatalogView,
  type AssignedComment,
  type CommentedDoc,
  type ReadingState,
} from '../../api/knowledgeExpand'
import {
  advanceImport,
  buildHomeDigest,
  groupSearchHits,
  highlightParts,
  importProgress,
  parseSearchQuery,
  planMarkdownImport,
  pushSearchHistory,
  suggestFromHistory,
  type ImportProgress,
} from '../../utils/kbDeep'
import { loadKbState } from '../../utils/kbHundred'
import { dropSearchHistory } from '../../utils/kbRound'

const props = defineProps<{
  projectId: string
  docs: DocumentSummary[]
  /** 当前聚焦的知识库（知识空间）id。为空表示全部知识库视图。 */
  spaceId?: string | null
}>()
const router = useRouter()

const HISTORY_KEY = 'mm.kb.search-history.v1'
const shareSavedView = ref(false)
const subscribeSavedView = ref(false)
const query = ref('')
const hits = ref<KnowledgeSearchHit[]>([])
const searching = ref(false)
const searchError = ref('')
const history = ref<string[]>(readHistory())
const commented = ref<CommentedDoc[]>([])
const comments = ref<OpenComment[]>([])
const later = ref<ReadingState[]>([])
const assigned = ref<AssignedComment[]>([])
const unreadCount = ref(0)
const unreadItems = ref<{ docId: string; title: string }[]>([])
const suggestion = ref('')
const progress = ref<ImportProgress | null>(null)
const importNote = ref('')
const savedViews = ref<CatalogView[]>([])
const paletteOpen = ref(false)
const paletteQuery = ref('')

function readHistory(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

const digest = computed(() =>
  buildHomeDigest(
    props.docs.map((d) => ({ id: d.id, title: d.title, updatedAt: d.updatedAt })),
    loadKbState(),
    new Date().toISOString().slice(0, 10),
  ),
)
const terms = computed(() => {
  const p = parseSearchQuery(query.value)
  return [p.text, ...p.title, ...p.tag].flatMap((x) => x.split(/\s+/)).filter(Boolean)
})
const suggestions = computed(() => suggestFromHistory(history.value, query.value))
const hitGroups = computed(() => groupSearchHits(hits.value))
const paletteItems = computed(() => {
  const q = paletteQuery.value.trim().toLowerCase()
  const items = [
    ...props.docs.map((d) => ({ id: `doc-${d.id}`, label: d.title || '未命名', docId: d.id })),
    ...unreadItems.value.map((item) => ({ id: `unread-${item.docId}`, label: `未读 · ${item.title}`, docId: item.docId })),
  ]
  return items.filter((item) => !q || item.label.toLowerCase().includes(q)).slice(0, 12)
})

function openPalette() {
  paletteQuery.value = ''
  paletteOpen.value = true
}

function pickPalette(docId: string) {
  paletteOpen.value = false
  openDoc(docId)
}

async function loadSavedViews() {
  if (!props.projectId) return
  try {
    savedViews.value = await listCatalogViews(props.projectId)
  } catch {
    savedViews.value = []
  }
}

function openSavedView(view: CatalogView) {
  query.value = view.query || view.name
  void runSearch()
}

async function keepSearch() {
  const name = query.value.trim()
  if (!name || !props.projectId) return
  try {
    await saveCatalogView(props.projectId, name.slice(0, 32), name, shareSavedView.value, subscribeSavedView.value)
    importNote.value = `已保存检索「${name.slice(0, 32)}」`
    await loadSavedViews()
  } catch (err) {
    searchError.value = err instanceof Error ? err.message : '保存搜索失败'
  }
}

async function runSearch() {
  const q = query.value.trim()
  if (!q || !props.projectId) return
  searching.value = true
  searchError.value = ''
  try {
    const params = buildKnowledgeSpaceSearchParams({
      q,
      spaceId: props.spaceId || undefined,
      limit: DEFAULT_ATTACHMENT_SEARCH_LIMIT,
    })
    let rows = await searchKnowledgeSpace(props.projectId, params)
    try {
      // 条 71：与目录树 / KbSearchPanel 共用 buildKnowledgeSpaceSearchParams + mergeAttachmentSearchHits。
      const attHits = await searchAttachments(props.projectId, q, params.limit)
      rows = mergeAttachmentSearchHits(rows, attHits, props.spaceId)
    } catch {
      /* 附件检索失败不阻断主检索 */
    }
    hits.value = rows
    suggestion.value = ''
    void rememberSearch(props.projectId, q).catch(() => undefined)
    if (!hits.value.length) {
      const hinted = await suggestSearch(props.projectId, q).catch(() => ({ suggestion: '' }))
      suggestion.value = hinted.suggestion
    }
    history.value = pushSearchHistory(history.value, q)
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.value))
  } catch (err) {
    searchError.value = err instanceof Error ? err.message : '检索失败'
  } finally {
    searching.value = false
  }
}

async function removeHistory(item: string) {
  history.value = dropSearchHistory(history.value, item)
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history.value))
  if (!props.projectId) return
  try {
    await forgetSearch(props.projectId, item)
  } catch {
    /* 服务端删不掉时，本机已经去掉 */
  }
}

async function loadCommented() {
  if (!props.projectId) return
  try {
    commented.value = await listCommented(props.projectId)
  } catch {
    commented.value = []
  }
}

async function loadSearchHistory() {
  if (!props.projectId) return
  try {
    const remote = await listSearchHistory(props.projectId)
    if (remote.length) {
      history.value = remote
      localStorage.setItem(HISTORY_KEY, JSON.stringify(remote))
    }
  } catch {
    /* 沿用本机历史 */
  }
}

async function loadComments() {
  if (!props.projectId) return
  try {
    comments.value = await listOpenComments(props.projectId, 20)
  } catch {
    comments.value = []
  }
  try {
    later.value = await listReadLater(props.projectId)
  } catch {
    later.value = []
  }
  try {
    const unread = await listUnread(props.projectId)
    unreadItems.value = unread.map((item) => ({ docId: item.docId, title: item.title || '未命名' }))
    unreadCount.value = unreadItems.value.length
  } catch {
    unreadCount.value = 0
    unreadItems.value = []
  }
  try {
    assigned.value = await listAssignedComments(props.projectId)
  } catch {
    assigned.value = []
  }
}

function openDoc(documentId: string, commentId?: string) {
  const to = commentId
    ? { name: 'knowledge-doc' as const, params: { projectId: props.projectId, documentId }, query: { comment: commentId } }
    : { name: 'knowledge-doc' as const, params: { projectId: props.projectId, documentId } }
  void router.push(to).catch(() => undefined)
}

async function importFolder(ev: Event) {
  const input = ev.target as HTMLInputElement
  const files = [...(input.files || [])]
  input.value = ''
  if (!files.length || !props.projectId) return
  const read = await Promise.all(
    files.map(async (f) => ({
      path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name,
      text: /\.(md|markdown|txt)$/i.test(f.name) ? await f.text() : '',
    })),
  )
  const plan = planMarkdownImport(read)
  let p = importProgress(plan.nodes.length)
  progress.value = p
  importNote.value = plan.skipped.length ? `已跳过 ${plan.skipped.length} 个非 Markdown 或过大的文件` : ''
  const folderIds = new Map<string, string>()
  async function ensureFolder(names: string[]): Promise<string | null> {
    let parent: string | null = null
    for (let i = 1; i <= names.length; i += 1) {
      const key = names.slice(0, i).join('/')
      let id = folderIds.get(key)
      if (!id) {
        const node = await createKnowledgeNode(props.projectId, {
          spaceId: props.spaceId ?? null,
          parentId: parent,
          nodeType: 'folder',
          title: names[i - 1]!,
        })
        id = node.id
        folderIds.set(key, id)
      }
      parent = id
    }
    return parent
  }
  for (const node of plan.nodes) {
    try {
      const parentId = await ensureFolder(node.folders)
      const file = new File([node.body], `${node.title}.md`, { type: 'text/markdown' })
      await preflightKnowledgeImportFiles([file])
      const [result] = await importKnowledgeFiles(props.projectId, [file], parentId, props.spaceId ?? null)
      p = advanceImport(p, node.path, result?.error || undefined)
    } catch (err) {
      p = advanceImport(p, node.path, err instanceof Error ? err.message : '导入失败')
    }
    progress.value = p
  }
}

onMounted(() => {
  void loadSearchHistory()
  void loadComments()
  void loadSavedViews()
  void loadCommented()
})
watch(() => props.projectId, loadComments)
</script>

<template>
  <section class="kbw" aria-label="知识库工作台">
    <form class="kbw-search" @submit.prevent="runSearch">
      <input
        v-model="query"
        type="search"
        list="kbw-history"
        placeholder="搜索，支持 title:标题 tag:标签 from:作者"
        aria-label="知识库搜索"
      />
      <datalist id="kbw-history">
        <option v-for="s in suggestions" :key="s" :value="s" />
      </datalist>
      <button type="submit" :disabled="searching">搜索</button>
      <label class="kbw-share"><input v-model="shareSavedView" type="checkbox" /> 共享给成员</label>
      <label class="kbw-share"><input v-model="subscribeSavedView" type="checkbox" /> 订阅变更通知</label>
      <button type="button" :disabled="!query.trim()" @click="keepSearch">保存搜索</button>
      <button type="button" class="kbw-ghost" @click="openPalette">转到</button>
    </form>
    <p v-if="history.length" class="kbw-saved">
      <span v-for="item in history" :key="item">
        <button type="button" @click="query = item">{{ item }}</button>
        <button type="button" :aria-label="`删除检索 ${item}`" @click="removeHistory(item)">×</button>
      </span>
    </p>
    <section v-if="commented.length" class="kbw-group">
      <h4>我评论过的</h4>
      <ul class="kbw-list">
        <li v-for="item in commented" :key="item.docId">
          <button type="button" @click="openDoc(item.docId)">{{ item.title || '未命名文档' }}</button>
        </li>
      </ul>
    </section>
    <div v-if="paletteOpen" class="kbw-palette" role="dialog" aria-label="转到文档">
      <input v-model="paletteQuery" type="search" aria-label="转到" placeholder="输入标题" @keydown.esc="paletteOpen = false" />
      <ul class="kbw-list">
        <li v-for="item in paletteItems" :key="item.id">
          <button type="button" @click="pickPalette(item.docId)">{{ item.label }}</button>
        </li>
      </ul>
      <p v-if="!paletteItems.length" class="kbw-stat">没有匹配的文档</p>
    </div>
    <p v-if="savedViews.length" class="kbw-saved">
      <button v-for="view in savedViews" :key="view.id" type="button" @click="openSavedView(view)">{{ view.name }}</button>
    </p>
    <p v-if="suggestion" class="kbw-stat">是不是要找「{{ suggestion }}」</p>
    <p v-if="searchError" class="kbw-err">{{ searchError }}</p>
    <section v-for="group in hitGroups" :key="group.spaceId || 'none'" class="kbw-group">
      <h4>{{ group.spaceName }}</h4>
      <ul class="kbw-list">
        <li v-for="hit in group.hits" :key="hit.nodeId || hit.documentId">
          <button type="button" @click="openDoc(hit.documentId, hit.commentId)">
            <strong>
              <template v-for="(part, i) in highlightParts(hit.title, terms, 60)" :key="i">
                <mark v-if="part.hit">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </strong>
            <span class="kbw-snippet">
              <template v-for="(part, i) in highlightParts(hit.snippet || hit.summary || '', terms)" :key="i">
                <mark v-if="part.hit">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </span>
          </button>
        </li>
      </ul>
    </section>

    <div class="kbw-grid">
      <div>
        <h4>最近更新</h4>
        <ul class="kbw-list">
          <li v-for="d in digest.recent" :key="d.id">
            <button type="button" @click="openDoc(d.id)">{{ d.title || '未命名' }}</button>
          </li>
        </ul>
      </div>
      <div>
        <h4>待我处理</h4>
        <p class="kbw-stat">未完成任务 {{ digest.openTasks.length }}（到期 {{ digest.dueTasks.length }}）</p>
        <p class="kbw-stat">待审核 {{ digest.inReview.length }}</p>
        <ul class="kbw-list">
          <li v-for="c in comments" :key="c.id">
            <button type="button" @click="openDoc(c.docId)">
              <strong>{{ c.docTitle || '未命名' }}</strong>
              <span class="kbw-snippet">{{ c.author }}：{{ c.content }}</span>
            </button>
          </li>
        </ul>
        <p v-if="!comments.length" class="kbw-stat">没有未解决的评论</p>
        <p v-if="later.length" class="kbw-stat">稍后读 {{ later.length }} 篇</p>
        <p v-if="unreadCount" class="kbw-stat">未读更新 {{ unreadCount }} 篇</p>
        <ul v-if="unreadItems.length" class="kbw-list">
          <li v-for="item in unreadItems" :key="item.docId">
            <button type="button" @click="openDoc(item.docId)">{{ item.title }}</button>
          </li>
        </ul>
        <ul v-if="assigned.length" class="kbw-list">
          <li v-for="item in assigned" :key="item.commentId">
            <button type="button" @click="openDoc(item.docId)">指派给我：{{ item.content }}</button>
          </li>
        </ul>
      </div>
    </div>

    <label class="kbw-import">
      导入 Markdown 文件夹
      <input type="file" multiple webkitdirectory @change="importFolder" />
    </label>
    <p v-if="progress" class="kbw-stat" role="status">
      已导入 {{ progress.done }} / {{ progress.total }}<template v-if="progress.failed.length">，失败 {{ progress.failed.length }}</template>
      <template v-if="importNote">；{{ importNote }}</template>
    </p>
    <ul v-if="progress?.failed.length" class="kbw-list">
      <li v-for="f in progress.failed" :key="f.path" class="kbw-err">{{ f.path }}：{{ f.reason }}</li>
    </ul>
  </section>
</template>

<style scoped>
.kbw {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 12px;
}
.kbw-search {
  display: flex;
  gap: 8px;
}
.kbw-search input {
  flex: 1;
  height: 36px;
  border: 1px solid #dee0e3;
  border-radius: 12px;
  padding: 0 12px;
}
.kbw-search button {
  height: 36px;
  min-width: 64px;
  border: 0;
  border-radius: 12px;
  background: var(--tg-blue, #3390ec);
  color: #fff;
  cursor: pointer;
}
.kbw-search button.kbw-ghost {
  background: #fff;
  color: #1f2329;
  border: 1px solid #dee0e3;
}
.kbw-palette {
  margin: 0 0 12px;
  padding: 8px;
  border: 1px solid #dee0e3;
  border-radius: 12px;
  background: #fff;
}
.kbw-palette input {
  width: 100%;
  height: 36px;
  box-sizing: border-box;
  border: 1px solid #dee0e3;
  border-radius: 12px;
  padding: 0 12px;
}
.kbw-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
h4 {
  margin: 0 0 6px;
  font-size: 13px;
  color: #646a73;
}
.kbw-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.kbw-list button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  border: 0;
  background: transparent;
  text-align: left;
  padding: 6px 4px;
  border-radius: 8px;
  cursor: pointer;
}
.kbw-list button:hover {
  background: #f2f3f5;
}
.kbw-snippet {
  font-size: 12px;
  color: #646a73;
}
.kbw-saved {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 0 0 8px;
}
.kbw-saved button {
  height: 32px;
  border: 1px solid #dee0e3;
  border-radius: 12px;
  background: #fff;
  cursor: pointer;
}
.kbw-stat {
  margin: 0 0 4px;
  font-size: 12px;
  color: #646a73;
}
.kbw-err {
  color: #d83931;
  font-size: 12px;
}
mark {
  background: #fff3bf;
  color: inherit;
  border-radius: 2px;
}
.kbw-import {
  font-size: 13px;
  color: var(--tg-blue, #3390ec);
  cursor: pointer;
}
.kbw-import input {
  display: block;
  margin-top: 6px;
  font-size: 12px;
}
</style>
