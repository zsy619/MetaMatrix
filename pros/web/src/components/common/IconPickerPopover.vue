<script setup lang="ts">
/**
 * 固定（置顶）图标选择面板。
 *
 * 原先所有图标入口都用 el-popover 承载 IconPicker：
 *   - 面板跟随触发器滚动，浏览长列表时会飘走；
 *   - 点面板外任意位置就收起，选图过程中容易被误关。
 *
 * 这里改成 teleport 到 body 的 fixed 面板：
 *   - 位置锚定触发器，滚动 / 缩放时实时重算，始终贴在触发器旁边；
 *   - 关闭方式明确：点遮罩 / ✕ / Esc；
 *   - 表面按 telegram.css 规范：纯白底、12px 圆角、中性投影。
 */
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ICON_PICKER_HEIGHT, ICON_PICKER_WIDTH } from './iconPickerSize'

const IconPicker = defineAsyncComponent(() => import('./IconPicker.vue'))

const props = withDefaults(
  defineProps<{
    /** 当前图标值。 */
    modelValue?: string
    /** 面板宽度（px）。 */
    width?: number
    /** 面板固定高度（px）；超出视口时自动收敛到视口内。 */
    height?: number
    /** 相对触发器的展开方向。 */
    placement?: 'bottom-start' | 'right-start'
    /** 面板标题。 */
    title?: string
  }>(),
  {
    modelValue: '',
    width: ICON_PICKER_WIDTH,
    height: ICON_PICKER_HEIGHT,
    placement: 'bottom-start',
    title: '选择图标',
  },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const open = ref(false)
const triggerEl = ref<HTMLElement | null>(null)
const pos = ref({ top: 12, left: 12 })

/** 面板尺寸固定；高度超出视口时收敛，其余情况恒定。 */
const panelSize = ref({ width: props.width, height: props.height })

function toggle() {
  open.value ? close() : show()
}

function show() {
  open.value = true
  nextTick(() => {
    measure()
    place()
  })
}

function close() {
  open.value = false
}

function measure() {
  panelSize.value = {
    width: Math.min(props.width, window.innerWidth - 24),
    height: Math.min(props.height, window.innerHeight - 24),
  }
}

/** 贴着触发器摆位，越界时收敛到视口内（留 12px 边距）。 */
function place() {
  const trigger = triggerEl.value
  if (!trigger) return
  const rect = trigger.getBoundingClientRect()
  const gap = 8
  const margin = 12
  const width = panelSize.value.width || props.width
  const height = panelSize.value.height || 480

  let left = props.placement === 'right-start' ? rect.right + gap : rect.left
  let top = props.placement === 'right-start' ? rect.top : rect.bottom + gap

  const maxLeft = window.innerWidth - width - margin
  const maxTop = window.innerHeight - height - margin
  // 下方放不下就翻到触发器上方
  if (props.placement === 'bottom-start' && top + height > window.innerHeight - margin) {
    top = Math.max(margin, rect.top - height - gap)
  }
  left = Math.min(Math.max(margin, left), Math.max(margin, maxLeft))
  top = Math.min(Math.max(margin, top), Math.max(margin, maxTop))
  pos.value = { top, left }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) close()
}

function onViewportChange() {
  if (!open.value) return
  measure()
  place()
}

watch(open, (value) => {
  if (value) {
    window.addEventListener('keydown', onKeydown)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
  } else {
    window.removeEventListener('keydown', onKeydown)
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('scroll', onViewportChange, true)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
})

const panelStyle = computed(() => ({
  top: `${pos.value.top}px`,
  left: `${pos.value.left}px`,
  width: `${panelSize.value.width}px`,
  height: `${panelSize.value.height}px`,
}))
</script>

<template>
  <span ref="triggerEl" class="icon-picker-pop" @click.stop="toggle">
    <slot :open="open" :toggle="toggle" />
    <Teleport to="body">
      <div v-if="open" class="icon-picker-pop__mask" @click.stop="close">
        <div
          class="icon-picker-pop__panel"
          :style="panelStyle"
          @click.stop
        >
          <header class="icon-picker-pop__head">
            <span class="icon-picker-pop__title">{{ props.title }}</span>
            <button
              type="button"
              class="icon-picker-pop__close"
              aria-label="关闭图标选择"
              @click.stop="close"
            >✕</button>
          </header>
          <IconPicker
            embedded
            :model-value="props.modelValue"
            :width="panelSize.width"
            @update:model-value="(value: string) => emit('update:modelValue', value)"
          />
        </div>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.icon-picker-pop {
  display: inline-flex;
  align-items: center;
}

/* 透明遮罩只负责吃掉面板外的点击，让「点外面不收起」成立 */
.icon-picker-pop__mask {
  position: fixed;
  inset: 0;
  z-index: 2400;
}

.icon-picker-pop__panel {
  position: fixed;
  z-index: 2401;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--tg-surface, #fff);
  border-radius: 12px;
  box-shadow: var(--tg-shadow-3, 0 24px 64px rgba(15, 23, 42, 0.18));
  animation: icon-picker-pop-in 0.16s cubic-bezier(0.2, 0.8, 0.3, 1);
}

/* 面板尺寸固定：内部图标库撑满剩余高度，图标区自己滚动 */
.icon-picker-pop__panel :deep(.icon-picker) {
  flex: 1;
  min-height: 0;
  height: auto;
  width: 100% !important;
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.icon-picker-pop__panel :deep(.icon-picker__grid) {
  flex: 1;
  min-height: 0;
  max-height: none;
}

.icon-picker-pop__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid var(--tg-border, #e6e6e6);
}

.icon-picker-pop__title {
  font-size: 15px;
  font-weight: 600;
  color: var(--tg-text, #0f0f0f);
}

.icon-picker-pop__close {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--tg-text-3, #8e8e8e);
  font-size: 13px;
  cursor: pointer;
  transition: background-color 0.16s cubic-bezier(0.2, 0.8, 0.3, 1);
}

.icon-picker-pop__close:hover {
  background: var(--tg-surface-2, #f4f4f5);
  color: var(--tg-text, #0f0f0f);
}

@keyframes icon-picker-pop-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .icon-picker-pop__panel { animation: none; }
}
</style>
