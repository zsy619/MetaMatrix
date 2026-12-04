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
import { suggestWriting, type WritingSuggestion } from '../../api/knowledge_v6'
import { friendlyApiMessage } from '../../utils/apiMessage'
import { aiGeneratedHTML } from '../../extensions/aiGenerated'
import { announce } from '../../utils/a11yAnnounce'

const props = defineProps<{
  documentId: string
  /** 当前段落文本，作为续写上下文。 */
  paragraph?: string
}>()
/**
 * 插入回调。
 *
 * `html` 而不是纯文本：模型生成的文字必须带 `data-ai-generated` 标记落库，
 * 否则事后没人能回答「这段是谁让模型写的」。
 */
const emit = defineEmits<{ insert: [html: string] }>()

const visible = ref(false)
const loading = ref(false)
const suggestion = ref<WritingSuggestion | null>(null)

async function request() {
  if (!props.documentId) return
  loading.value = true
  try {
    const data = await suggestWriting(props.documentId, props.paragraph ?? '')
    suggestion.value = data
    visible.value = true
    if (!data.text) {
      ElMessage.info('暂时没有可用的续写建议')
      return
    }
    if (data.sensitiveKinds?.length) {
      // 模型续写同样可能编出看似真实的号码：先说清楚，再让用户决定插不插。
      ElMessage.warning(`建议里含${data.sensitiveKinds.join('、')}，插入前请核对`)
      announce(`建议里含${data.sensitiveKinds.join('、')}，插入前请核对`, { assertive: true })
    }
  } catch (err) {
    ElMessage.error(friendlyApiMessage(err, '生成建议失败'))
  } finally {
    loading.value = false
  }
}

function insert() {
  if (!suggestion.value?.text) return
  const { text, aiGenerated, sensitiveKinds } = suggestion.value
  if (sensitiveKinds?.length) {
    ElMessage.warning(`已插入含${sensitiveKinds.join('、')}的内容，发出去前请再看一眼`)
  }
  emit('insert', aiGenerated ? aiGeneratedHTML(text, 'writing') : text)
  visible.value = false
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
        <p class="write-assist__text">{{ suggestion.text }}</p>
        <p v-if="suggestion.sensitiveKinds?.length" class="write-assist__warn">
          含{{ suggestion.sensitiveKinds.join('、') }}，插入前请核对
        </p>
        <el-button size="small" type="primary" @click="insert">插入正文</el-button>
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
