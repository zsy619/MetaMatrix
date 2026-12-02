<script setup lang="ts">
/**
 * 办公文档在线预览（Word / Excel / PPT）。
 *
 * 数据来自附件字节（媒体库按需取回），解析在浏览器里做：
 *  - docx / doc：转成正文 HTML，按段落、标题、表格排版；
 *  - sheet：每张工作表一个表格，用页签切换；
 *  - slides：逐页渲染文字框、图片、表格，按幻灯片比例排版。
 *
 * 解析逻辑与正文里的附件预览共用 utils/rteOfficePreview，两处表现一致。
 */
import { computed, ref, watch } from 'vue'
import {
  previewDoc,
  previewDocx,
  previewSheets,
  previewSlides,
  type SheetPreview,
  type SlidePreview,
} from '../../utils/rteOfficePreview'

const props = defineProps<{
  kind: 'docx' | 'doc' | 'sheet' | 'slides'
  blob: Blob | null
}>()

const loading = ref(false)
const error = ref('')
const html = ref('')
const sheets = ref<SheetPreview[]>([])
const slides = ref<SlidePreview[]>([])
const sheetIndex = ref(0)

const activeSheet = computed(() => sheets.value[sheetIndex.value] ?? null)
/** 解析出来但没有内容：提示改用下载。 */
const empty = computed(
  () =>
    !loading.value &&
    !error.value &&
    (props.kind === 'sheet'
      ? !sheets.value.length
      : props.kind === 'slides'
        ? !slides.value.length
        : !html.value),
)

async function parse() {
  html.value = ''
  sheets.value = []
  slides.value = []
  sheetIndex.value = 0
  error.value = ''
  const blob = props.blob
  if (!blob) return
  loading.value = true
  try {
    if (props.kind === 'docx') html.value = await previewDocx(blob)
    else if (props.kind === 'doc') html.value = await previewDoc(blob)
    else if (props.kind === 'sheet') sheets.value = await previewSheets(blob)
    else if (props.kind === 'slides') slides.value = await previewSlides(blob)
  } catch (err) {
    error.value = (err as Error).message || '预览解析失败'
  } finally {
    loading.value = false
  }
}

watch(() => [props.kind, props.blob] as const, () => void parse(), { immediate: true })
</script>

<template>
  <div class="kn-office">
    <p v-if="loading" class="kn-office__hint">正在解析文档…</p>
    <p v-else-if="error" class="kn-office__hint kn-office__hint--error">{{ error }}</p>

    <template v-else-if="kind === 'sheet'">
      <div v-if="sheets.length > 1" class="kn-office__tabs">
        <button
          v-for="(sheet, index) in sheets"
          :key="sheet.name + index"
          type="button"
          class="kn-office__tab"
          :class="{ 'is-active': index === sheetIndex }"
          @click="sheetIndex = index"
        >
          {{ sheet.name }}
        </button>
      </div>
      <div v-if="activeSheet" class="kn-office__html" v-html="activeSheet.html"></div>
      <p v-else class="kn-office__hint">这份表格里没有可预览的数据。</p>
    </template>

    <template v-else-if="kind === 'slides'">
      <div v-if="slides.length" class="kn-office__slides">
        <figure v-for="slide in slides" :key="slide.name" class="kn-office__slide">
          <figcaption class="kn-office__slide-name">{{ slide.name }}</figcaption>
          <div class="kn-office__slide-canvas" v-html="slide.html"></div>
        </figure>
      </div>
      <p v-else class="kn-office__hint">这份演示文稿里没有可预览的页面（.ppt 旧格式需下载后查看）。</p>
    </template>

    <div v-else-if="html" class="kn-office__html" v-html="html"></div>

    <p v-else-if="empty" class="kn-office__hint">这份文件里没有可预览的内容，可以下载后查看。</p>
  </div>
</template>

<style scoped>
.kn-office {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
  width: 100%;
}

.kn-office__hint {
  margin: 0;
  font-size: 13px;
  color: var(--tg-text-3, #64748b);
}

.kn-office__hint--error {
  color: var(--tg-danger, #e5534b);
}

.kn-office__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.kn-office__tab {
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--tg-border, #e5e7eb);
  border-radius: 8px;
  background: #fff;
  color: var(--tg-text-2, #475569);
  font-size: 13px;
  cursor: pointer;
}

.kn-office__tab.is-active {
  border-color: var(--tg-blue, #3390ec);
  color: var(--tg-blue, #3390ec);
  background: rgba(51, 144, 236, 0.08);
}

.kn-office__html {
  overflow: auto;
  padding: 18px 20px;
  border-radius: 10px;
  background: #fff;
  border: 1px solid var(--tg-border, #e5e7eb);
  font-size: 14px;
  line-height: 1.7;
  color: var(--tg-text-1, #0f172a);
}

.kn-office__html :deep(h1),
.kn-office__html :deep(h2),
.kn-office__html :deep(h3) {
  margin: 16px 0 8px;
  font-weight: 600;
  line-height: 1.4;
}

.kn-office__html :deep(p) {
  margin: 0 0 8px;
}

.kn-office__html :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 8px 0 12px;
  font-size: 13px;
}

.kn-office__html :deep(td),
.kn-office__html :deep(th) {
  border: 1px solid var(--tg-border, #e5e7eb);
  padding: 6px 8px;
  vertical-align: top;
}

.kn-office__html :deep(img) {
  max-width: 100%;
}

.kn-office__slides {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.kn-office__slide {
  margin: 0;
  width: 100%;
  max-width: 960px;
  margin-inline: auto;
  padding: 10px;
  border-radius: 12px;
  background: #fff;
  border: 1px solid var(--tg-border, #e5e7eb);
}

.kn-office__slide-name {
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--tg-text-3, #64748b);
}

.kn-office__slide-canvas {
  width: 100%;
}

/* 幻灯片内部结构由 previewSlides 生成，走 v-html，需要 :deep 才能命中。 */
.kn-office__slide-canvas :deep(.kn-slide) {
  position: relative;
  width: 100%;
  background: #fff;
  border-radius: 8px;
  overflow: hidden;
}

.kn-office__slide-canvas :deep(.kn-slide__shape) {
  position: absolute;
  overflow: hidden;
  padding: 4px 6px;
}

.kn-office__slide-canvas :deep(.kn-slide__flow) {
  position: relative;
  padding: 6px 10px;
}

.kn-office__slide-canvas :deep(.kn-slide__img) {
  position: absolute;
  object-fit: contain;
}

.kn-office__slide-canvas :deep(.kn-slide__img--flow) {
  position: relative;
  max-width: 100%;
}

.kn-office__slide-canvas :deep(.kn-slide__title) {
  color: var(--tg-text-1, #0f172a);
}

.kn-office__slide-canvas :deep(.kn-slide__title .kn-slide__text) {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
}

.kn-office__slide-canvas :deep(.kn-slide__text) {
  font-size: 13px;
  line-height: 1.5;
  color: var(--tg-text-1, #0f172a);
}

.kn-office__slide-canvas :deep(.kn-slide__p) {
  margin: 0 0 4px;
}

.kn-office__slide-canvas :deep(.kn-slide__bullet) {
  padding-left: 12px;
  position: relative;
}

.kn-office__slide-canvas :deep(.kn-slide__bullet::before) {
  content: '';
  position: absolute;
  left: 2px;
  top: 9px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--tg-text-2, #475569);
}

.kn-office__slide-canvas :deep(.kn-slide__table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}

.kn-office__slide-canvas :deep(.kn-slide__table td) {
  border: 1px solid var(--tg-border, #e5e7eb);
  padding: 3px 6px;
}
</style>
