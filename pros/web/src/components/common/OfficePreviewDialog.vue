<script setup lang="ts">
/**
 * Office / PDF 原件的在线预览弹窗（1:1 版式）。
 *
 * 优先用服务端转换出的 PDF（LibreOffice → PDF），版式与原文件完全一致；
 * 服务端没装转换器（接口返回 501）时回落到浏览器端解析，并明确标注「简化预览」。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import OfficeFilePreview from './OfficeFilePreview.vue'
import BrandMatrix from '../ui/BrandMatrix.vue'
import { fetchOfficePreview, loadAttachment } from '../../utils/rteAttachment'

const props = defineProps<{
  modelValue: boolean
  /** 素材库内部路径 /media/{id}。 */
  path: string
  name?: string
  mime?: string
}>()

const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const loading = ref(false)
const error = ref('')
const pdfUrl = ref('')
const blob = ref<Blob | null>(null)
const mode = ref<'exact' | 'simple' | ''>('')
/** 原样预览不可用的原因，用于给出准确提示并提供重试。 */
const reason = ref<'' | 'unsupported' | 'converter-missing' | 'convert-failed' | 'error'>('')
const hint = ref('')

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
})

/** 浏览器端解析需要的格式分类。 */
const kind = computed<'docx' | 'doc' | 'sheet' | 'slides' | ''>(() => {
  const name = (props.name || '').toLowerCase()
  const mime = (props.mime || '').toLowerCase()
  if (mime.includes('wordprocessingml') || name.endsWith('.docx')) return 'docx'
  if (mime === 'application/msword' || name.endsWith('.doc')) return 'doc'
  if (mime.includes('spreadsheet') || mime.includes('excel') || /\.(xlsx|xlsm|xls)$/.test(name)) return 'sheet'
  if (mime.includes('presentation') || mime.includes('powerpoint') || /\.(pptx|pptm|ppt)$/.test(name)) return 'slides'
  return ''
})

function release() {
  if (pdfUrl.value) {
    URL.revokeObjectURL(pdfUrl.value)
    pdfUrl.value = ''
  }
  blob.value = null
  mode.value = ''
  reason.value = ''
  hint.value = ''
}

async function load() {
  release()
  if (!props.path) return
  loading.value = true
  error.value = ''
  try {
    const exact = await fetchOfficePreview(props.path)
    if (exact.blob && exact.blob.size > 0) {
      pdfUrl.value = URL.createObjectURL(exact.blob)
      mode.value = 'exact'
      reason.value = ''
      hint.value = ''
      return
    }
    reason.value = exact.reason === 'ok' ? 'convert-failed' : exact.reason
    hint.value = exact.message
    const loaded = await loadAttachment(props.path, props.name || 'file')
    blob.value = loaded.blob
    mode.value = 'simple'
  } catch (err) {
    error.value = (err as Error).message || '预览读取失败'
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.modelValue, props.path] as const,
  ([open]) => {
    if (open) void load()
    else release()
  },
  { immediate: true },
)

onBeforeUnmount(release)
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="name || '文档预览'"
    width="min(1080px, 92vw)"
    top="6vh"
    class="office-preview-dialog"
    append-to-body
    destroy-on-close
  >
    <div class="opd">
      <div class="opd__bar">
        <span class="opd__badge" :class="mode === 'exact' ? 'is-exact' : 'is-simple'">
          {{ mode === 'exact' ? '1:1 原样预览' : '简化预览' }}
        </span>
        <span v-if="mode === 'simple'" class="opd__hint">
          {{ hint || '服务器未开启 Office 转换，当前为浏览器解析的简化版式' }}
        </span>
        <el-button
          v-if="mode === 'simple' && reason !== 'unsupported'"
          size="small"
          text
          :loading="loading"
          @click="load"
        >
          原样预览
        </el-button>
      </div>
      <div class="opd__body">
        <BrandMatrix v-if="loading" class="opd__loading" size="md" label="文档加载中" />
        <p v-else-if="error" class="opd__hint opd__hint--error">{{ error }}</p>
        <iframe
          v-else-if="mode === 'exact' && pdfUrl"
          class="opd__frame"
          :src="pdfUrl"
          :title="name || '文档预览'"
        ></iframe>
        <OfficeFilePreview v-else-if="kind" :kind="kind" :blob="blob" />
        <p v-else class="opd__hint">该格式暂不支持在线预览，请下载后查看。</p>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
.opd {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.opd__bar {
  display: flex;
  align-items: center;
  gap: 10px;
}

.opd__badge {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
}

.opd__badge.is-exact {
  color: var(--tg-blue, #3390ec);
  background: rgba(51, 144, 236, 0.12);
}

.opd__badge.is-simple {
  color: var(--tg-text-3, #64748b);
  background: rgba(15, 23, 42, 0.06);
}

.opd__hint {
  margin: 0;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
}

.opd__hint--error {
  color: var(--el-color-danger, #f56c6c);
}

.opd__body {
  min-height: 60vh;
  max-height: 76vh;
  overflow: auto;
  border-radius: 12px;
  background: var(--tg-canvas, #f7f8fa);
}

/* 加载态：与登录页共用九宫格动画（BrandMatrix），撑满预览区。 */
.opd__loading {
  min-height: 60vh;
}

.opd__frame {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 60vh;
  border: 0;
  border-radius: 12px;
  background: #fff;
}
</style>
