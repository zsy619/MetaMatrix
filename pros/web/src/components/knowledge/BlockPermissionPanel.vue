<script setup lang="ts">
import { computed } from 'vue'
import {
  BLOCK_PERMISSION_OPTIONS,
  canEditBlockContent,
  canSetBlockPermission,
  normalizeBlockPermission,
  type BlockPermission,
} from './blockPermission'

const props = defineProps<{
  blockId: string
  permission: string
  role: string
  canWrite: boolean
  saving?: boolean
  unavailable?: string
  /** 块尚未落库（文档未保存）：仍可选择，选择后由上层先保存文档再落权限。 */
  needsSave?: boolean
}>()

const emit = defineEmits<{
  change: [permission: BlockPermission]
}>()

const current = computed(() => normalizeBlockPermission(props.permission))
const canSet = computed(() => canSetBlockPermission(props.role, props.canWrite))
const canEdit = computed(() => canEditBlockContent(props.permission, props.role, props.canWrite))
/** 只有「读不到权限且无法通过保存补救」时才彻底禁用。 */
const locked = computed(() => Boolean(props.saving) || (Boolean(props.unavailable) && !props.needsSave))
</script>

<template>
  <section class="block-permission-panel" aria-labelledby="block-permission-title">
    <h3 id="block-permission-title">块级权限</h3>
    <p class="block-permission-panel__id" :title="blockId">
      <span class="block-permission-panel__id-chip">块 {{ blockId }}</span>
    </p>
    <p v-if="needsSave" class="block-permission-panel__hint">
      该块还没有保存，选择后会自动保存文档并立即生效。
    </p>
    <p v-else-if="unavailable" class="block-permission-panel__hint">{{ unavailable }}</p>
    <p v-else-if="!canEdit" class="block-permission-panel__hint">你没有权限修改这块的内容。</p>
    <div class="block-permission-panel__options" role="radiogroup" aria-label="块级权限">
      <label
        v-for="opt in BLOCK_PERMISSION_OPTIONS"
        :key="opt.value || 'inherit'"
        class="block-permission-panel__option"
        :class="{ 'is-checked': current === opt.value }"
      >
        <input
          type="radio"
          name="block-permission"
          :value="opt.value"
          :checked="current === opt.value"
          :disabled="!canSet || locked"
          @change="emit('change', opt.value)"
        />
        <span class="block-permission-panel__option-text">
          {{ opt.label }}
          <small>{{ opt.hint }}</small>
        </span>
      </label>
    </div>
    <p v-if="!canSet && !unavailable" class="block-permission-panel__hint">
      只有所有者或管理员可以更改块级权限。浏览者不能绕过。
    </p>
  </section>
</template>

<style scoped>
.block-permission-panel {
  /* 已并入右侧标签面板（与大纲同级），不再画卡片边框，避免面板里再套一层盒子。 */
  margin: 0;
  padding: 0;
}
.block-permission-panel h3 {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--tg-text, #0f0f0f);
}
.block-permission-panel__id,
.block-permission-panel__hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--tg-text-2, #707579);
  word-break: break-all;
}
.block-permission-panel__id { margin-bottom: 10px; }
/* 块 id 做成整行信息条：宽度与面板内容区一致（左对齐、通栏），
   完整 UUID 全量展示，放不下时按字符换行，不再截断。 */
.block-permission-panel__id-chip {
  display: block;
  width: 100%;
  max-width: 100%;
  padding: 6px 10px;
  border-radius: var(--tg-radius-sm, 8px);
  background: var(--tg-surface-2, #f4f4f5);
  color: var(--tg-text-2, #707579);
  font-size: 12px;
  line-height: 1.5;
  word-break: break-all;
}
.block-permission-panel__options {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
/* Telegram 列表行：白底 + 发丝线 + 8px 圆角，hover 变浅灰，选中态走品牌蓝。 */
.block-permission-panel__option {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 8px 10px;
  border: 1px solid var(--tg-border, #e6e6e6);
  border-radius: var(--tg-radius-sm, 8px);
  background: var(--tg-surface, #fff);
  font-size: 13px;
  line-height: 1.4;
  cursor: pointer;
  transition: background var(--tg-dur, 160ms) var(--tg-ease, cubic-bezier(0.2, 0.8, 0.3, 1)),
    border-color var(--tg-dur, 160ms) var(--tg-ease, cubic-bezier(0.2, 0.8, 0.3, 1));
}
.block-permission-panel__option:hover {
  background: var(--tg-surface-2, #f4f4f5);
}
.block-permission-panel__option.is-checked {
  border-color: rgba(51, 144, 236, 0.4);
  background: var(--tg-blue-soft, rgba(51, 144, 236, 0.12));
}
.block-permission-panel__option:has(input:disabled) {
  cursor: not-allowed;
  opacity: 0.72;
}
.block-permission-panel__option-text {
  min-width: 0;
  color: var(--tg-text, #0f0f0f);
}
.block-permission-panel__options input { margin-top: 2px; }
.block-permission-panel__option-text small {
  display: block;
  color: var(--tg-text-2, #707579);
  font-size: 12px;
  margin-top: 2px;
}
</style>
