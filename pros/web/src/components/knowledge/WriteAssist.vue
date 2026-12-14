<script setup lang="ts">
/**
 * 写作智能补全（清单 103）。
 *
 * 有外部模型时由模型续写；没有模型时后端从本人其它文档里找参考句，
 * 两种模式都走同一个接口，前端只负责展示与插入。
 */
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { MagicStick } from '@element-plus/icons-vue'
import {
  restoreDocVersion,
  suggestWriting,
  suggestWritingStream,
  type WritingSuggestion,
} from '../../api/knowledge_v6'
import { friendlyApiMessage } from '../../utils/apiMessage'
import { aiGeneratedHTML } from '../../extensions/aiGenerated'
import { announce } from '../../utils/a11yAnnounce'

const props = defineProps<{
  documentId: string
  /** 项目 id：撤回快照的接口挂在项目知识库域下。 */
  projectId?: string
  /** 当前段落文本，作为续写上下文。 */
  paragraph?: string
}>()
/**
 * 插入回调。
 *
 * `html` 而不是纯文本：模型生成的文字必须带 `data-ai-generated` 标记落库，
 * 否则事后没人能回答「这段是谁让模型写的」。
 */
const emit = defineEmits<{
  insert: [html: string]
  /** 已整体撤回这次 AI 改写，调用方需要重新加载正文。 */
  reverted: []
}>()

const visible = ref(false)
const loading = ref(false)
const suggestion = ref<WritingSuggestion | null>(null)
/** 已插入、但还能用快照撤回。 */
const inserted = ref(false)
const reverting = ref(false)
/** 正在流式接收：此时可以「停止」，已收到的部分保留。 */
const streaming = ref(false)
let streamAbort: AbortController | null = null

async function request() {
  if (!props.documentId) return
  loading.value = true
  inserted.value = false
  // 先把卡片打开：流式下用户要能马上看到字一个个出来，而不是等整段。
  suggestion.value = { text: '', mode: 'ai', source: '', aiGenerated: true }
  visible.value = true
  streaming.value = true
  streamAbort = new AbortController()
  let received = 0
  try {
    const snapshotVersionId = await suggestWritingStream(props.documentId, props.paragraph ?? '', {
      signal: streamAbort.signal,
      onDelta: (text) => {
        received += text.length
        if (suggestion.value) suggestion.value.text += text
      },
    })
    if (suggestion.value) {
      suggestion.value.snapshotVersionId = snapshotVersionId || undefined
      suggestion.value.sensitiveKinds = undefined
    }
    if (!received) {
      ElMessage.info('暂时没有可用的续写建议')
      visible.value = false
    }
  } catch (err) {
    // 已经被用户停止：保留已收到的部分，不算失败。
    if ((err as { name?: string }).name === 'AbortError') {
      return
    }
    // 流式通道不可用（网关不支持 / 网络中断）时退回一次性接口。
    try {
      const data = await suggestWriting(props.documentId, props.paragraph ?? '')
      suggestion.value = data
      if (!data.text) {
        ElMessage.info('暂时没有可用的续写建议')
        visible.value = false
        return
      }
    } catch (fallbackErr) {
      ElMessage.error(friendlyApiMessage(fallbackErr, '生成建议失败'))
      visible.value = false
      return
    }
  } finally {
    streaming.value = false
    streamAbort = null
    loading.value = false
  }
  const data = suggestion.value
  if (data?.sensitiveKinds?.length) {
    // 模型续写同样可能编出看似真实的号码：先说清楚，再让用户决定插不插。
    ElMessage.warning(`建议里含${data.sensitiveKinds.join('、')}，插入前请核对`)
    announce(`建议里含${data.sensitiveKinds.join('、')}，插入前请核对`, { assertive: true })
  }
}

/** 停止流式生成：保留已收到的文字，可继续插入。 */
function stopStream() {
  streamAbort?.abort()
  streaming.value = false
}

function insert() {
  if (!suggestion.value?.text) return
  const { text, aiGenerated, sensitiveKinds } = suggestion.value
  if (sensitiveKinds?.length) {
    ElMessage.warning(`已插入含${sensitiveKinds.join('、')}的内容，发出去前请再看一眼`)
  }
  emit('insert', aiGenerated ? aiGeneratedHTML(text, 'writing') : text)
  // 清单 015：不直接关掉卡片，留一个「撤回本次 AI 插入」的出口。
  // 正文改动仍可整体 Ctrl+Z，但协同场景下别人可能已经继续编辑，
  // 快照撤回是唯一不依赖本地 undo 栈的回退方式。
  inserted.value = true
}

/** 用 AI 改写前的快照整体撤回。 */
async function revert() {
  const versionId = suggestion.value?.snapshotVersionId
  if (!versionId) return
  if (!props.projectId) {
    ElMessage.warning('缺少项目信息，无法撤回')
    return
  }
  reverting.value = true
  try {
    await restoreDocVersion(props.projectId, props.documentId, versionId)
    ElMessage.success('已撤回本次 AI 改写')
    inserted.value = false
    visible.value = false
    emit('reverted')
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '撤回失败'))
  } finally {
    reverting.value = false
  }
}
</script>

<template>
  <div class="write-assist">
    <el-button class="mm-bar__btn" text size="small" :icon="MagicStick" :loading="loading" @click="request">AI 续写</el-button>
    <transition name="write-assist__fade">
      <div v-if="visible && suggestion?.text" class="write-assist__card">
        <div class="write-assist__meta">
          <span class="write-assist__badge">{{ suggestion.mode === 'ai' ? '模型建议' : '知识库参考' }}</span>
          <span v-if="suggestion.source" class="write-assist__source">来自《{{ suggestion.source }}》</span>
          <el-button link size="small" @click="visible = false">关闭</el-button>
        </div>
        <p class="write-assist__text">
          {{ suggestion.text }}<span v-if="streaming" class="write-assist__cursor">▍</span>
        </p>
        <p v-if="suggestion.sensitiveKinds?.length" class="write-assist__warn">
          含{{ suggestion.sensitiveKinds.join('、') }}，插入前请核对
        </p>
        <div class="write-assist__actions">
          <el-button v-if="streaming" size="small" @click="stopStream">停止生成</el-button>
          <el-button size="small" type="primary" :disabled="inserted || streaming" @click="insert">
            {{ inserted ? '已插入' : '插入正文' }}
          </el-button>
          <el-button
            v-if="inserted && suggestion.snapshotVersionId"
            size="small"
            :loading="reverting"
            @click="revert"
          >
            撤回本次 AI 插入
          </el-button>
        </div>
        <p v-if="inserted && suggestion.snapshotVersionId" class="write-assist__snap">
          已记录改写前快照，可随时整体撤回。
        </p>
      </div>
    </transition>
  </div>
</template>

<style scoped>
.write-assist {
  position: relative;
  display: inline-flex;
}
.write-assist__card {
  position: absolute;
  top: 32px;
  right: 0;
  z-index: 20;
  width: 320px;
  padding: 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 10px;
  background: var(--el-bg-color);
  box-shadow: 0 10px 28px rgb(15 23 42 / 12%);
}
.write-assist__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.write-assist__badge {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-size: 12px;
}
.write-assist__source {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.write-assist__text {
  margin: 0 0 10px;
  color: var(--el-text-color-primary);
  font-size: 13px;
  line-height: 1.6;
}
.write-assist__cursor {
  color: var(--tg-blue, #3390ec);
  animation: write-assist-blink 1s steps(2, start) infinite;
}
@keyframes write-assist-blink {
  to { opacity: 0; }
}
.write-assist__actions {
  display: flex;
  gap: 8px;
  align-items: center;
}
.write-assist__snap {
  margin: 8px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.write-assist__warn {
  margin: 0 0 10px;
  color: var(--tg-warning, #d9822b);
  font-size: 12px;
}
.write-assist__fade-enter-active,
.write-assist__fade-leave-active {
  transition: opacity 0.15s ease;
}
.write-assist__fade-enter-from,
.write-assist__fade-leave-to {
  opacity: 0;
}
</style>
