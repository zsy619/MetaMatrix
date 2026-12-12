<script setup lang="ts">
/**
 * TgDialog —— 全站统一弹窗入口（清单 003 / 004 / 024）。
 *
 * 为什么需要它：
 *   全项目 40 个 el-dialog 里只有 1 个挂了 class，而 telegram.css 里有约 30 条
 *   .el-dialog__* 规则要靠 class 才能命中——也就是说规范事实上只对那 1 个弹窗生效。
 *   新的弹窗必须挂 class 才有规范、窄屏才不会溢出、焦点才被困住，
 *   这件事靠「写代码时记得」必然漂移，所以收敛成一个组件。
 *
 * 内置能力：
 *   - 语义宽度阶梯 tg-dialog--sm/md/lg/xl（配合 telegram.css 的 min() + max-width 兜底）
 *   - 焦点陷阱：Tab / Shift+Tab 不会跳出弹窗（清单 004）
 *   - 焦点还原：关闭后焦点回到打开它的那个元素（清单 004）
 *   - 提交中：loading 时禁用关闭，防止重复提交（清单 024）
 *
 * 迁移用法：
 *   <TgDialog v-model="open" title="删除文件" size="sm" :loading="busy" @confirm="onConfirm">
 *     正文
 *   </TgDialog>
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { trapTab } from '../../utils/focusTrap'

type Size = 'sm' | 'md' | 'lg' | 'xl'

const props = withDefaults(
  defineProps<{
    /**
     * 打开状态。也可用 v-model（走 modelValue 透传）。
     * 两种写法都支持，便于在用 defineModel 的父组件里直接替换 el-dialog。
     */
    open?: boolean
    modelValue?: boolean
    title?: string
    /** 语义尺寸档位；不传则用默认宽度（但仍有 max-width 兜底）。 */
    size?: Size
    /** 提交中：主按钮转圈、禁止关闭、禁止重复提交。 */
    loading?: boolean
    /** 点遮罩是否关闭，默认关闭（避免误触丢失未保存内容）。 */
    closeOnClickModal?: boolean
    /** 点 ESC 是否关闭，默认关闭。 */
    closeOnPressEscape?: boolean
    /** 隐藏底部动作区（由调用方自己放按钮）。 */
    hideFooter?: boolean
    /** 关闭按钮是否可见。 */
    showClose?: boolean
    /** 遮罩层的额外 class（透传给 el-dialog 的 modal-class）。 */
    modalClass?: string
  }>(),
  {
    title: '',
    size: 'md',
    open: false,
    modelValue: false,
    loading: false,
    closeOnClickModal: false,
    closeOnPressEscape: true,
    hideFooter: false,
    showClose: true,
    modalClass: '',
  },
)

const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'update:modelValue', value: boolean): void
  (e: 'confirm'): void
  (e: 'cancel'): void
  (e: 'closed'): void
}>()

/** 统一的打开状态：open 与 modelValue 任一为真即视为打开。 */
const isOpen = computed(() => props.open === true || props.modelValue === true)

/**
 * el-dialog 的 v-model 绑定。
 *
 * 写入时同时更新 open 与 modelValue，这样父组件无论用
 * `:open` + `@update:open` 还是 `v-model` 都能收到变更。
 */
const dialogOpen = computed({
  get: () => isOpen.value,
  set: (v: boolean) => {
    emit('update:open', v)
    emit('update:modelValue', v)
  },
})

/** 正文容器：作为焦点的兜底落点（配合 tabindex="-1"）。 */
const dialogRef = ref<HTMLElement | null>(null)
/** el-dialog 组件实例，用来拿 $el（弹窗根节点）。 */
const dialogRoot = ref<{ $el?: HTMLElement } | null>(null)

/** 打开弹窗前的焦点来源，关闭后还回去（清单 004）。 */
let opener: HTMLElement | null = null

/**
 * 取弹窗根节点。
 *
 * 焦点陷阱必须覆盖整个弹窗（header 关闭按钮 + body + footer 按钮），
 * 只圈 body 容器的话，Tab 到 footer 就跑到弹窗外了。
 *
 * 取不到 $el 时退到 DOM 查询：EP 2.x 的 el-dialog 根节点带
 * role="dialog" aria-modal="true"，取最后一个即最上层。
 */
function trapRoot(): HTMLElement | null {
  const el = dialogRoot.value?.$el
  if (el instanceof HTMLElement) return el
  const nodes = document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')
  return nodes.length ? nodes[nodes.length - 1] : null
}

function close(reason: 'cancel' | 'confirm') {
  if (props.loading) return
  emit('update:open', false)
  emit('update:modelValue', false)
  if (reason === 'confirm') emit('confirm')
  else emit('cancel')
}

function onCancel() {
  close('cancel')
}

/**
 * el-dialog 的 close 事件在多种情况下都会触发：
 * 点遮罩、点关闭按钮、按 ESC、以及我们主动置 open=false。
 * 主动关闭时我们已经 emit 过 cancel 了，所以这里用 open 状态做去重，
 * 避免「点确定」后 cancel 也跟着触发一次。
 */
function onDialogClose() {
  if (isOpen.value) {
    // 还处于打开态 → 是被用户交互关掉的
    close('cancel')
  }
}

function onConfirm() {
  if (props.loading) return
  close('confirm')
}

/**
 * 焦点陷阱。
 *
 * 用 window 级监听而不是绑在某个元素上：
 * footer 的按钮在 .tg-dialog__body 之外，绑在 body 上收不到它们的 Tab 事件。
 *
 * 只处理 Tab：Esc 交给 el-dialog 自己的 close-on-press-escape，
 * 这里再拦一次会导致「按 ESC 弹窗关了但事件没被消费」的边缘情况。
 */
function onWindowKeydown(event: KeyboardEvent) {
  if (!isOpen.value) return
  if (event.key !== 'Tab') return
  const root = trapRoot()
  if (!root) return
  trapTab(event, root)
}

onMounted(() => {
  window.addEventListener('keydown', onWindowKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydown)
})

watch(
  isOpen,
  async (open, wasOpen) => {
    if (open) {
      // 记住打开前的焦点，关闭后还回去。
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
      await nextTick()
      const root = trapRoot()
      if (!root) return
      // 焦点优先级：正文可交互元素 > 弹窗容器。
      // 故意不选 header 关闭按钮——用户一进弹窗就贴着关闭键很容易误触。
      const focusable = root.querySelector<HTMLElement>(
        '.tg-dialog__body input:not([type="hidden"]), .tg-dialog__body textarea, .tg-dialog__body select, .tg-dialog__body button, .tg-dialog__body [href], .tg-dialog__body [tabindex]:not([tabindex="-1"])',
      )
      ;(focusable ?? dialogRef.value ?? root).focus()
    } else if (wasOpen) {
      // 关闭后把焦点还给触发元素，避免焦点掉到 body（键盘用户会「丢失位置」）。
      await nextTick()
      opener?.focus?.()
      opener = null
      emit('closed')
    }
  },
  // immediate：弹窗组件本身常被 v-if 挂载，挂载时 open 已经是 true，
  // 不加 immediate 的话「进入弹窗 + 记住焦点」这段整段不会执行。
  { immediate: true },
)

defineExpose({ close })
</script>

<template>
  <el-dialog
    v-model="dialogOpen"
    ref="dialogRoot"
    :class="`tg-dialog--${size}`"
    :title="title"
    :width="undefined"
    :close-on-click-modal="closeOnClickModal"
    :close-on-press-escape="closeOnPressEscape && !loading"
    :show-close="showClose && !loading"
    :modal-class="modalClass || undefined"
    :destroy-on-close="true"
    append-to-body
    @close="onDialogClose"
  >
    <div ref="dialogRef" class="tg-dialog__body" tabindex="-1">
      <slot />
    </div>

    <template v-if="!hideFooter" #footer>
      <slot name="footer" :confirm="onConfirm" :cancel="onCancel" :loading="loading">
        <el-button :disabled="loading" @click="onCancel">取消</el-button>
        <el-button type="primary" :loading="loading" @click="onConfirm">确定</el-button>
      </slot>
    </template>
  </el-dialog>
</template>

<style scoped>
.tg-dialog__body {
  outline: none;
}
.tg-dialog__body:focus-visible {
  outline: none;
}
</style>
