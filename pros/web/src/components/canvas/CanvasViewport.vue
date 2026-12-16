<script setup lang="ts">
/**
 * 画布视口：按 current_data 的类型派发到对应模板。
 *
 * 派发逻辑已经搬到 `canvasRegistry.ts`（80 多个模板的注册表），
 * 这里只负责：缩放、数据源、空态。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useDocumentStore } from '../../stores/document'
import { useUiStore } from '../../stores/ui'
import { pickCanvasTemplate } from './canvasRegistry'
import CanvasShellControls from './CanvasShellControls.vue'

const props = defineProps<{ readonly?: boolean }>()

const documentStore = useDocumentStore()
const ui = useUiStore()
const { current_data, activeTemplateId, doc_title } = storeToRefs(documentStore)
const { zoom } = storeToRefs(ui)

/** 画布容器：外壳控制簇靠它量尺寸、导出内容。 */
const viewportEl = ref<HTMLElement | null>(null)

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
      >
        <component
          :is="activeTemplate.component"
          v-if="activeTemplate"
          :doc="activeTemplate.doc"
        />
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
