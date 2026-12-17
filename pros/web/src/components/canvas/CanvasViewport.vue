<script setup lang="ts">
/**
 * 画布视口：按 current_data 的类型派发到对应模板。
 *
 * 派发逻辑已经搬到 `canvasRegistry.ts`（80 多个模板的注册表），
 * 这里只负责：缩放、数据源、空态。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useDocumentStore } from '../../stores/document'
import { useUiStore } from '../../stores/ui'
import { pickCanvasTemplate } from './canvasRegistry'
import CanvasShellControls from './CanvasShellControls.vue'
import CanvasDocChrome from './CanvasDocChrome.vue'
import CanvasPresenceCursors from './CanvasPresenceCursors.vue'
import { useCanvasPresence } from './useCanvasPresence'
import { canvasChromeStyle } from './canvasChrome'
import { detectOwnFooter, detectOwnTitle, readDocChrome } from './canvasDocChrome'
import { assignCanvasBlockIds } from './canvasPresence'

const props = defineProps<{ readonly?: boolean }>()

const documentStore = useDocumentStore()
const ui = useUiStore()
const { current_data, activeTemplateId, doc_title, document_id } = storeToRefs(documentStore)
const { zoom } = storeToRefs(ui)

/** 画布容器：外壳控制簇靠它量尺寸、导出内容。 */
const viewportEl = ref<HTMLElement | null>(null)
/** 文档内容容器：用来判断模板是否自带标题 / 页脚。 */
const docEl = ref<HTMLElement | null>(null)
/** 模板自己画了标题 / 页脚 → 外壳不重复画。 */
const hasOwnTitle = ref(false)
const hasOwnFooter = ref(false)

/** 外壳统一取值（标题 / 副标题 / 页脚）。 */
const chrome = computed(() => readDocChrome(current_data.value))
/** 外壳令牌：底色 / 强调色 / 字号档 / 间距档。 */
const chromeStyle = computed(() => canvasChromeStyle(current_data.value?.theme))

/** 协同 presence：他人光标 + 块占用提示（连不上也不影响画布）。 */
const presence = useCanvasPresence({
  documentId: () => document_id.value,
  zoom: () => zoom.value,
  root: () => viewportEl.value,
})

/** 模板渲染完再判断有没有自带标题（要等 DOM 出来）。 */
async function syncOwnChrome() {
  await nextTick()
  const root = docEl.value
  hasOwnTitle.value = detectOwnTitle(root, chrome.value.title)
  hasOwnFooter.value = detectOwnFooter(root, chrome.value.footer)
  // 给模板内容打上块 id，别人才能看到「这一块正在被编辑」。
  assignCanvasBlockIds(root)
}

watch(
  () => current_data.value,
  () => {
    void syncOwnChrome()
  },
  { immediate: true },
)

/** 编辑区里输入时不抢快捷键。 */
function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable === true
}

/** Cmd/Ctrl + 0 / = / - ：缩放快捷键，和飞书一致。 */
function onKeydown(event: KeyboardEvent) {
  if (!(event.metaKey || event.ctrlKey)) return
  if (isTypingTarget(event.target)) return
  const key = event.key
  if (key === '0' || key === ')') {
    event.preventDefault()
    ui.setZoom(1)
  } else if (key === '=' || key === '+') {
    event.preventDefault()
    ui.zoomIn()
  } else if (key === '-' || key === '_') {
    event.preventDefault()
    ui.zoomOut()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

/** 当前生效的模板（第一个命中的）。 */
const activeTemplate = computed(() =>
  pickCanvasTemplate(current_data.value, activeTemplateId.value),
)
</script>

<template>
  <div class="viewport-shell">
    <div class="canvas-stage">
      <div
        v-if="current_data"
        ref="viewportEl"
        class="canvas-viewport"
        data-export-root
        :style="{ transform: `scale(${zoom})` }"
        @pointermove="presence.trackPointer"
      >
        <div ref="docEl" class="cv-doc" :style="chromeStyle">
          <CanvasDocChrome
            :doc="current_data"
            :has-own-title="hasOwnTitle"
            :has-own-footer="hasOwnFooter"
          />
          <component
            :is="activeTemplate.component"
            v-if="activeTemplate"
            :doc="activeTemplate.doc"
          />
          <CanvasDocChrome
            mode="footer"
            :doc="current_data"
            :has-own-title="hasOwnTitle"
            :has-own-footer="hasOwnFooter"
          />
          <CanvasPresenceCursors
            :peers="presence.peers.value"
            :root="viewportEl"
            :zoom="zoom"
          />
        </div>
      </div>
      <CanvasShellControls
        v-if="current_data"
        :target="() => viewportEl"
        :filename="doc_title"
        :readonly="props.readonly"
      />
      <div v-else class="empty" role="status">
        <p class="empty-title">画布还没有打开</p>
        <p class="empty-hint">选择一份工作表后，内容会显示在这里。</p>
      </div>
    </div>
  </div>
</template>

<style src="./canvasPolish.css"></style>

<style scoped>
.viewport-shell {
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background:
    radial-gradient(980px 420px at 18% -10%, rgba(255, 252, 246, 0.7), transparent 58%),
    #e6dfd4;
  padding: 16px;
  box-sizing: border-box;
  display: flex;
}

.canvas-stage {
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: stretch;
  justify-content: stretch;
  overflow: hidden;
}

.canvas-viewport {
  position: relative;
  width: 100%;
  height: 100%;
  min-width: min(var(--canvas-min-width, 640px), 100%);
  min-height: min(var(--canvas-min-height, 480px), 100%);
  border-radius: 18px;
  overflow: hidden;
  border: 1px solid rgba(62, 48, 28, 0.08);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.75),
    0 18px 42px rgba(62, 48, 28, 0.14);
  transform-origin: center center;
  background: var(--cv-page, #f4f0e8);
}

.cv-doc {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  box-sizing: border-box;
}

.empty {
  margin: auto;
  max-width: 280px;
  padding: 28px 24px;
  text-align: center;
  color: var(--cv-muted, #5f6368);
  background: var(--cv-page, #f7f7f7);
  border: 1px solid var(--cv-frame, #ececec);
  border-radius: 12px;
}

.empty-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--cv-ink-strong, #202124);
  letter-spacing: 0.02em;
}

.empty-hint {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.6;
}
</style>
