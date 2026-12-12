<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import * as knowledgeApi from '../../api/knowledge'

const props = defineProps<{
  projectId: string
  documentId: string
  nodeId?: string
}>()

const emit = defineEmits<{
  openDoc: [documentId: string]
}>()

const unlinked = ref<knowledgeApi.KnowledgeNode[]>([])
const due = ref<Array<{ id: string; front: string; back: string }>>([])
const surfaceMode = ref('page')
const clipUrl = ref('')
const cardFront = ref('')
const cardBack = ref('')
const preview = ref('')

async function reload() {
  try {
    unlinked.value = await knowledgeApi.unlinkedMentions(props.projectId, props.documentId)
    due.value = await knowledgeApi.dueFlashcards(props.projectId)
    const surface = await knowledgeApi.getDocSurface(props.projectId, props.documentId)
    surfaceMode.value = surface.mode || 'page'
  } catch {
    unlinked.value = []
  }
}

async function clip() {
  if (!clipUrl.value.trim()) return
  try {
    await knowledgeApi.clipUrl(props.projectId, clipUrl.value.trim())
    clipUrl.value = ''
    ElMessage.success('已剪藏')
  } catch (err) {
    ElMessage.error((err as Error).message || '剪藏失败')
  }
}

async function daily() {
  try {
    const node = await knowledgeApi.ensureDailyNote(props.projectId)
    if (node.documentId) emit('openDoc', node.documentId)
  } catch (err) {
    ElMessage.error((err as Error).message || '日记创建失败')
  }
}

async function addCard() {
  if (!cardFront.value.trim()) return
  await knowledgeApi.createFlashcard(props.projectId, {
    documentId: props.documentId,
    front: cardFront.value.trim(),
    back: cardBack.value.trim(),
  })
  cardFront.value = ''
  cardBack.value = ''
  await reload()
}

async function review(id: string, rating: number) {
  await knowledgeApi.reviewFlashcard(props.projectId, id, rating)
  await reload()
}

async function saveSurface(mode: string) {
  surfaceMode.value = mode
  await knowledgeApi.saveDocSurface(props.projectId, props.documentId, { mode, frames: [], scene: {} })
}

function showPreview(title: string) {
  preview.value = title
}

onMounted(() => void reload())
</script>

<template>
  <div class="kn-net">
    <div class="kn-net__row">
      <el-button size="small" @click="daily">今日日记</el-button>
      <el-button size="small" :type="surfaceMode === 'edgeless' ? 'primary' : 'default'" @click="saveSurface(surfaceMode === 'edgeless' ? 'page' : 'edgeless')">
        {{ surfaceMode === 'edgeless' ? '白板' : '页面' }}
      </el-button>
    </div>
    <div class="kn-net__row">
      <el-input v-model="clipUrl" size="small" placeholder="剪藏网页地址" @keyup.enter="clip" />
      <el-button size="small" @click="clip">剪藏</el-button>
    </div>
    <p v-if="preview" class="kn-net__preview">{{ preview }}</p>
    <h4>未链接提及</h4>
    <button
      v-for="node in unlinked"
      :key="node.id"
      type="button"
      class="kn-net__link"
      @mouseenter="showPreview(node.title)"
      @click="node.documentId && emit('openDoc', node.documentId)"
    >
      {{ node.title }}
    </button>
    <p v-if="!unlinked.length" class="kn-net__empty">正文里没有未链接的页面标题</p>
    <h4>闪卡</h4>
    <el-input v-model="cardFront" size="small" placeholder="正面" />
    <el-input v-model="cardBack" size="small" placeholder="背面" />
    <el-button size="small" @click="addCard">加入</el-button>
    <div v-for="card in due" :key="card.id" class="kn-net__card">
      <strong>{{ card.front }}</strong>
      <span>{{ card.back }}</span>
      <el-button size="small" @click="review(card.id, 1)">重来</el-button>
      <el-button size="small" @click="review(card.id, 3)">记住</el-button>
    </div>
    <p v-if="nodeId" class="kn-net__empty">节点 {{ nodeId.slice(0, 8) }}</p>
  </div>
</template>

<style scoped>
.kn-net { display: flex; flex-direction: column; gap: 8px; padding: 8px 0; }
.kn-net__row { display: flex; gap: 8px; }
.kn-net__link { text-align: left; background: transparent; border: 0; color: var(--tg-blue, #3390ec); cursor: pointer; }
.kn-net__preview { margin: 0; padding: 8px; border-radius: 8px; background: #fff; }
.kn-net__empty { margin: 0; color: #64748b; font-size: 12px; }
.kn-net__card { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px; border-radius: 12px; background: #fff; }
h4 { margin: 8px 0 0; font-size: 13px; }
</style>
