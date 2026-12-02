<script setup lang="ts">
/**
 * 快捷键自定义面板（清单 #2）。
 *
 * 现状：编辑器里只有一块**只读**的「快捷键说明」。
 * 问题：不同平台习惯不同（⌘ vs Ctrl、Home vs Fn+←、反斜杠 vs 逗号），
 * 说明写得再全也替代不了「我想自己改」。
 *
 * 这里把键位变成可编辑的数据：
 *  - 点「键位」→ 进入录制态 → 直接按下新组合键 → 写入覆盖表；
 *  - 实时冲突检测（两个命令抢同一个键位会红字提示）；
 *  - 单条恢复默认 / 全部恢复默认。
 *
 * 覆盖表存 localStorage（`metamatrix:rte:keymap`）——纯个人配置，不是鉴权数据。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  detectConflicts,
  readOverrides,
  resetAllOverrides,
  resetOverride,
  resolveShortcut,
  setOverride,
  shortcutFromEvent,
  type RteKeymapEntry,
} from '../../utils/rteKeymap'

const props = defineProps<{
  open: boolean
  entries: RteKeymapEntry[]
}>()

const emit = defineEmits<{
  (e: 'close'): void
}>()

const overrides = ref<Record<string, string>>(readOverrides())
/** 正在录制的命令 id。 */
const recordingId = ref('')
const query = ref('')
const isMac = ref(false)

function detectMac() {
  const nav = globalThis.navigator as { platform?: string; userAgent?: string } | undefined
  const ua = nav?.userAgent ?? ''
  isMac.value = /Mac|iPhone|iPad/i.test(nav?.platform ?? ua)
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    overrides.value = readOverrides()
    recordingId.value = ''
    query.value = ''
    detectMac()
  },
  { immediate: true },
)

const conflicts = computed(() => detectConflicts(props.entries, overrides.value))

function conflictOf(commandId: string): string[] {
  const hit = conflicts.value.find((item) => item.commandIds.includes(commandId))
  return hit ? hit.commandIds.filter((id) => id !== commandId) : []
}

const rows = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.entries
    .filter((entry) => {
      if (!q) return true
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.commandId.toLowerCase().includes(q) ||
        entry.defaultShortcut.toLowerCase().includes(q)
      )
    })
    .map((entry) => ({
      entry,
      current: resolveShortcut(entry.commandId, props.entries, overrides.value),
      customized:
        Object.prototype.hasOwnProperty.call(overrides.value, entry.commandId) &&
        overrides.value[entry.commandId] !== entry.defaultShortcut,
    }))
})

function startRecording(commandId: string) {
  recordingId.value = commandId
}

function cancelRecording() {
  recordingId.value = ''
}

function onRecorderKeydown(event: KeyboardEvent) {
  if (!recordingId.value) return
  event.preventDefault()
  event.stopPropagation()
  if (event.key === 'Escape') {
    cancelRecording()
    return
  }
  // 忽略单独按下修饰键的中间态。
  if (['Meta', 'Control', 'Alt', 'Shift'].includes(event.key)) return
  const shortcut = shortcutFromEvent(
    {
      key: event.key,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
    },
    isMac.value,
  )
  if (!shortcut) return
  overrides.value = setOverride(recordingId.value, shortcut)
  recordingId.value = ''
}

function restore(commandId: string) {
  overrides.value = resetOverride(commandId)
}

function restoreAll() {
  overrides.value = resetAllOverrides()
}

/** 把 'Mod-Shift-7' 显示成 '⌘⇧7'。 */
function formatShortcut(shortcut: string): string {
  if (!shortcut) return '未设置'
  const mac = isMac.value
  return shortcut
    .split('-')
    .map((part) => {
      const lower = part.toLowerCase()
      if (lower === 'mod') return mac ? '⌘' : 'Ctrl'
      if (lower === 'ctrl') return mac ? '⌃' : 'Ctrl'
      if (lower === 'meta') return '⌘'
      if (lower === 'shift') return '⇧'
      if (lower === 'alt' || lower === 'option') return mac ? '⌥' : 'Alt'
      if (lower === 'space') return '空格'
      if (part.length === 1) return part.toUpperCase()
      return part
    })
    .join(mac ? '' : '+')
}

onBeforeUnmount(() => {
  recordingId.value = ''
})
</script>

<template>
  <div v-if="open" class="rte-sp-mask" @mousedown.self="emit('close')">
    <div class="rte-sp" role="dialog" aria-label="快捷键设置">
      <header class="rte-sp-head">
        <div>
          <h3 class="rte-sp-title">快捷键设置</h3>
          <p class="rte-sp-note">
            点键位后直接按下新组合键。设置只保存在本机，不影响其他设备。
          </p>
        </div>
        <button type="button" class="rte-sp-close" aria-label="关闭" @click="emit('close')">×</button>
      </header>

      <div class="rte-sp-toolbar">
        <input
          v-model="query"
          class="rte-sp-search"
          type="text"
          placeholder="搜索命令…"
          aria-label="搜索命令"
        />
        <button type="button" class="rte-sp-reset" @click="restoreAll">全部恢复默认</button>
      </div>

      <div class="rte-sp-body">
        <div v-if="!rows.length" class="rte-sp-empty">没有匹配的命令。</div>

        <div v-for="row in rows" :key="row.entry.commandId" class="rte-sp-row">
          <div class="rte-sp-row-main">
            <div class="rte-sp-row-title">{{ row.entry.title }}</div>
            <div class="rte-sp-row-id">{{ row.entry.commandId }}</div>
          </div>

          <div class="rte-sp-row-actions">
            <span
              v-if="row.entry.builtin"
              class="rte-sp-key is-builtin"
              :title="'内置键位，由编辑器 keymap 处理，不可修改'"
            >
              {{ formatShortcut(row.current) }}
              <span class="rte-sp-key-tag">内置</span>
            </span>
            <button
              v-else
              type="button"
              class="rte-sp-key"
              :class="{
                'is-recording': recordingId === row.entry.commandId,
                'is-custom': row.customized,
              }"
              @click="startRecording(row.entry.commandId)"
            >
              {{ recordingId === row.entry.commandId ? '按下新键位…' : formatShortcut(row.current) }}
            </button>
            <button
              v-if="row.customized && !row.entry.builtin"
              type="button"
              class="rte-sp-restore"
              @click="restore(row.entry.commandId)"
            >
              恢复
            </button>
          </div>

          <div v-if="conflictOf(row.entry.commandId).length" class="rte-sp-conflict">
            键位冲突：与「
            {{ conflictOf(row.entry.commandId).join('」「') }}」重复
          </div>
        </div>
      </div>

      <!-- 录制层：覆盖整个面板，捕获下一次按键 -->
      <div
        v-if="recordingId"
        class="rte-sp-recorder"
        tabindex="-1"
        @keydown="onRecorderKeydown"
        @click="cancelRecording"
      >
        <div class="rte-sp-recorder-card">
          <div class="rte-sp-recorder-title">按下新的快捷键</div>
          <div class="rte-sp-recorder-hint">Esc 取消</div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rte-sp-mask {
  position: fixed;
  inset: 0;
  z-index: 2200;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(3px);
}

.rte-sp {
  position: relative;
  width: min(620px, calc(100vw - 32px));
  max-height: 78vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.18);
}

.rte-sp-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 12px;
  border-bottom: 1px solid var(--tg-border, #e5e6eb);
}

.rte-sp-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--tg-text, #1d2129);
}

.rte-sp-note {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--tg-text-secondary, #646a73);
}

.rte-sp-close {
  width: 28px;
  height: 28px;
  flex: none;
  font-size: 18px;
  line-height: 1;
  color: var(--tg-text-secondary, #646a73);
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
  transition: background 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.rte-sp-close:hover {
  background: #f2f3f5;
}

.rte-sp-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 20px;
}

.rte-sp-search {
  flex: 1;
  height: 34px;
  padding: 0 12px;
  font-size: 14px;
  color: var(--tg-text, #1d2129);
  background: #fff;
  border: 1px solid var(--tg-border, #e5e6eb);
  border-radius: 12px;
  outline: none;
  transition: border-color 160ms cubic-bezier(0.2, 0.8, 0.3, 1), box-shadow 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.rte-sp-search:focus {
  border-color: var(--tg-blue, #3390ec);
  box-shadow: 0 0 0 3px rgba(51, 144, 236, 0.16);
}

.rte-sp-reset {
  height: 34px;
  padding: 0 14px;
  font-size: 13px;
  color: var(--tg-text-secondary, #646a73);
  background: #fff;
  border: 1px solid var(--tg-border, #e5e6eb);
  border-radius: 12px;
  cursor: pointer;
  transition: background 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.rte-sp-reset:hover {
  background: #f7f8fa;
}

.rte-sp-body {
  flex: 1;
  overflow-y: auto;
  padding: 0 12px 16px;
}

.rte-sp-empty {
  padding: 28px 0;
  font-size: 13px;
  color: var(--tg-text-tertiary, #8f959e);
  text-align: center;
}

.rte-sp-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 10px 8px;
  border-bottom: 1px solid #f0f1f3;
}

.rte-sp-row:last-child {
  border-bottom: 0;
}

.rte-sp-row-main {
  flex: 1;
  min-width: 160px;
}

.rte-sp-row-title {
  font-size: 14px;
  color: var(--tg-text, #1d2129);
}

.rte-sp-row-id {
  margin-top: 2px;
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--tg-text-tertiary, #8f959e);
}

.rte-sp-row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rte-sp-key {
  min-width: 92px;
  height: 30px;
  padding: 0 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  color: var(--tg-text, #1d2129);
  background: #f7f8fa;
  border: 1px solid var(--tg-border, #e5e6eb);
  border-radius: 8px;
  cursor: pointer;
  transition: all 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.rte-sp-key:hover {
  border-color: var(--tg-blue, #3390ec);
}

.rte-sp-key.is-builtin {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: default;
  color: var(--tg-text-secondary, #646a73);
  background: #f2f3f5;
}
.rte-sp-key-tag {
  padding: 1px 5px;
  font-size: 10px;
  color: var(--tg-text-tertiary, #8f959e);
  background: #fff;
  border-radius: 4px;
}

.rte-sp-key.is-custom {
  color: var(--tg-blue, #3390ec);
  background: rgba(51, 144, 236, 0.08);
  border-color: rgba(51, 144, 236, 0.4);
}

.rte-sp-key.is-recording {
  color: #fff;
  background: var(--tg-blue, #3390ec);
  border-color: var(--tg-blue, #3390ec);
}

.rte-sp-restore {
  height: 30px;
  padding: 0 10px;
  font-size: 12px;
  color: var(--tg-text-secondary, #646a73);
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
}

.rte-sp-restore:hover {
  background: #f2f3f5;
}

.rte-sp-conflict {
  width: 100%;
  font-size: 12px;
  color: #f53f3f;
}

.rte-sp-recorder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.86);
  backdrop-filter: blur(2px);
  cursor: pointer;
}

.rte-sp-recorder-card {
  padding: 20px 28px;
  text-align: center;
  background: #fff;
  border: 1px solid var(--tg-border, #e5e6eb);
  border-radius: 12px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.14);
}

.rte-sp-recorder-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--tg-text, #1d2129);
}

.rte-sp-recorder-hint {
  margin-top: 6px;
  font-size: 12px;
  color: var(--tg-text-tertiary, #8f959e);
}
</style>
