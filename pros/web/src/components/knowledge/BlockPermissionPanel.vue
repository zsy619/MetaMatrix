<script setup lang="ts">
import { computed } from 'vue'
import {
  BLOCK_PERMISSION_OPTIONS,
  canEditBlockContent,
  canSetBlockPermission,
  canViewBlockContent,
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
  /** 文档/空间角色说明，用于展示继承来源。 */
  docRoleLabel?: string
}>()

const emit = defineEmits<{
  change: [permission: BlockPermission]
}>()

const current = computed(() => normalizeBlockPermission(props.permission))
const canSet = computed(() => canSetBlockPermission(props.role, props.canWrite))
const canEdit = computed(() => canEditBlockContent(props.permission, props.role, props.canWrite))
const canView = computed(() => canViewBlockContent(props.permission, props.role))
/** 只有「读不到权限且无法通过保存补救」时才彻底禁用。 */
const locked = computed(() => Boolean(props.saving) || (Boolean(props.unavailable) && !props.needsSave))
const inheritLine = computed(() => {
  const role = props.docRoleLabel || props.role || '未知'
  const write = props.canWrite ? '可编辑文档' : '文档只读'
  return `继承来源：文档/空间角色「${role}」（${write}）。块级档位叠在此之上。`
})
const effectiveHint = computed(() => {
  switch (current.value) {
    case '':
      return '生效：跟随文档编辑权（有文档编辑权的人可改这块）。'
    case 'edit':
      return '生效：空间/文档编辑者可改；浏览者只读。'
    case 'owner':
      return '生效：仅所有者与管理员可改；普通编辑者只读。'
    case 'readonly':
      return '生效：全员只读锁定，需先改权限才能编辑。'
    case 'hidden':
      return '生效：对浏览者与普通编辑者隐藏正文；仅所有者/管理员可见可改。'
    default:
      return ''
  }
})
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
    <p v-else-if="!canView" class="block-permission-panel__hint">这块对你隐藏，只有所有者或管理员可见。</p>
    <p v-else-if="!canEdit" class="block-permission-panel__hint">你没有权限修改这块的内容。</p>
    <p class="block-permission-panel__hint">{{ inheritLine }}</p>
    <p v-if="effectiveHint" class="block-permission-panel__hint">{{ effectiveHint }}</p>
    <details class="block-permission-panel__matrix">
      <summary>角色 × 档位：谁能看 / 改正文</summary>
      <table>
        <thead>
          <tr><th>角色</th><th>跟随/可编辑</th><th>仅所有者</th><th>只读锁定</th><th>隐藏</th></tr>
        </thead>
        <tbody>
          <tr><td>所有者/管理员</td><td>可改</td><td>可改</td><td>不可（需先改权限）</td><td>可见可改</td></tr>
          <tr><td>编辑者</td><td>可改</td><td>只读</td><td>不可</td><td>不可见</td></tr>
          <tr><td>浏览者</td><td>只读</td><td>只读</td><td>不可</td><td>不可见</td></tr>
        </tbody>
      </table>
      <p class="block-permission-panel__hint">块级档位叠在文档/空间角色之上；改档位仍仅所有者或管理员。仍无按人/部门 ACL。</p>
    </details>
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

.block-permission-panel__matrix {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--tg-text-2, #707579);
}
.block-permission-panel__matrix summary {
  cursor: pointer;
  user-select: none;
  margin-bottom: 6px;
  color: var(--tg-text, #0f0f0f);
}
.block-permission-panel__matrix table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 6px;
}
.block-permission-panel__matrix th,
.block-permission-panel__matrix td {
  border: 1px solid var(--tg-border, #e4e4e7);
  padding: 4px 6px;
  text-align: left;
}
</style>
