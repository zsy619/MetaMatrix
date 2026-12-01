<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Editor } from '@tiptap/core'
import type { DocumentSummary } from '../../api/documents'
import {
  HUNDRED_TITLES,
  runHundred,
  type HundredCtx,
} from '../../utils/hundredFeatures'
import { loadKbState, saveKbState, type KbDocRef, type KbState } from '../../utils/kbHundred'
import { getWorkspaceState, putWorkspaceState } from '../../api/knowledgeWorkspace'
import { createWorkspaceSync, type SyncStatus } from '../../utils/kbWorkspaceSync'
import KbWorkbench from './KbWorkbench.vue'
import { useDocumentStore } from '../../stores/document'

const props = defineProps<{
  mode: 'kb' | 'editor'
  docs?: DocumentSummary[]
  editor?: Editor | null
  docId?: string
}>()

const open = ref(false)
const query = ref('')
const log = ref('')
const state = ref(loadKbState())
const documentStore = useDocumentStore()
const syncStatus = ref<SyncStatus>('idle')
const projectId = computed(() => documentStore.loaded_project_id || '')
let sync: ReturnType<typeof createWorkspaceSync> | null = null

function adoptState(next: Record<string, unknown>) {
  state.value = { ...state.value, ...(next as Partial<KbState>) } as KbState
  saveKbState(state.value)
}

async function startSync(id: string) {
  sync = createWorkspaceSync(
    {
      load: () => getWorkspaceState(id),
      save: (payload, version) => putWorkspaceState(id, payload, version),
    },
    { onMerged: adoptState, onStatus: (s) => (syncStatus.value = s) },
  )
  adoptState(await sync.init(state.value as unknown as Record<string, unknown>))
}

onMounted(() => {
  if (projectId.value) void startSync(projectId.value)
})
watch(projectId, (id, prev) => {
  if (id && id !== prev) void startSync(id)
})
onBeforeUnmount(() => {
  void sync?.flush()
})

const items = computed(() =>
  HUNDRED_TITLES.map((title, index) => ({ id: index + 1, title })).filter((item) => {
    const inGroup = props.mode === 'kb' ? item.id <= 40 : item.id > 40
    return inGroup && (!query.value || item.title.includes(query.value) || String(item.id) === query.value)
  }),
)

function docsOf(): KbDocRef[] {
  return (props.docs || []).map((doc) => ({
    id: doc.id,
    title: doc.title,
    templateId: doc.templateId,
    notes: doc.notes,
    updatedAt: doc.updatedAt,
    text: doc.notes,
  }))
}

function apply(id: number) {
  const docs = docsOf()
  const docId = props.docId || docs[0]?.id || 'local-doc'
  if (!docs.some((doc) => doc.id === docId)) docs.unshift({ id: docId, title: '当前文档', text: '' })
  const ed = props.editor
  const selection = ed ? ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to, '\n') : ''
  const ctx: HundredCtx = {
    state: state.value,
    docs,
    docId,
    selection,
    html: ed?.getHTML() || '',
    now: new Date().toISOString().slice(0, 10),
    userId: '我',
  }
  const out = runHundred(id, ctx)
  state.value = out.state
  saveKbState(out.state)
  sync?.push(out.state as unknown as Record<string, unknown>)
  log.value = `${id}. ${out.summary}`
  if (!ed) return
  if (out.block) {
    ed.chain().focus().insertHundredBlock(out.block).run()
    return
  }
  const html = out.html || ''
  if (html && !html.startsWith('<w:')) {
    ed.chain().focus().insertContent(html).run()
    return
  }
  if (out.text) {
    const { from, to } = ed.state.selection
    if (from === to) ed.chain().focus().insertContent(out.text).run()
    else ed.chain().focus().insertContentAt({ from, to }, out.text).run()
  }
}
</script>

<template>
  <button type="button" class="hundred-open" :class="{ 'is-float': mode === 'editor' }" @click="open = true">
    {{ mode === 'kb' ? '知识库能力' : '编辑器能力' }}
  </button>
  <div v-if="open" class="hundred-mask" @click.self="open = false">
    <section class="hundred-panel" role="dialog" aria-label="一百项能力">
      <header>
        <strong>{{ mode === 'kb' ? '知识库' : '富文本' }}</strong>
        <button type="button" @click="open = false">关闭</button>
      </header>
      <KbWorkbench v-if="mode === 'kb' && projectId" :project-id="projectId" :docs="docs || []" />
      <input v-model="query" type="search" placeholder="搜功能，例如 分享、目录、任务" aria-label="搜索功能" />
      <p v-if="projectId" class="hundred-sync" :data-status="syncStatus">
        {{ { idle: '已同步到云端', dirty: '等待同步…', saving: '同步中…', offline: '离线，仅保存在本机' }[syncStatus] }}
      </p>
      <p v-if="log" class="hundred-log">{{ log }}</p>
      <ul>
        <li v-for="item in items" :key="item.id">
          <button type="button" @click="apply(item.id)">{{ item.id }}. {{ item.title }}</button>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.hundred-open {
  border: 1px solid #dee0e3;
  background: #fff;
  border-radius: 8px;
  height: 28px;
  padding: 0 10px;
  cursor: pointer;
}
.hundred-open.is-float {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 5;
}
.hundred-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  z-index: 80;
  display: flex;
  justify-content: flex-end;
}
.hundred-panel {
  width: min(420px, 100%);
  height: 100%;
  background: #fff;
  border-radius: 12px 0 0 12px;
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.18);
  display: flex;
  flex-direction: column;
  padding: 16px;
  gap: 10px;
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
header button,
li button {
  border: 0;
  background: transparent;
  cursor: pointer;
  text-align: left;
}
input {
  border: 1px solid #dee0e3;
  border-radius: 12px;
  height: 36px;
  padding: 0 12px;
}
.hundred-sync {
  margin: 0;
  font-size: 12px;
  color: #646a73;
}
.hundred-sync[data-status='offline'] {
  color: #d83931;
}
.hundred-log {
  margin: 0;
  color: #1456f0;
}
ul {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow: auto;
}
li button {
  width: 100%;
  padding: 8px 4px;
  border-radius: 8px;
}
li button:hover {
  background: #f2f3f5;
}
</style>
