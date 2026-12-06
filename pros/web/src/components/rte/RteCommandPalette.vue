<script setup lang="ts">
/**
 * 命令面板（清单 #94 / #1）。
 *
 * 为什么需要它：
 * - 工具栏有 200+ 个按钮，记不住；
 * - 斜杠菜单只有「刚输入的 /」能找到；
 * - 快捷键只有默认那几十个。
 *
 * 命令面板把「所有可执行动作」汇到一个入口：⌘K（Windows 是 Ctrl+K）打开，
 * 输入关键词过滤，回车执行。面板里的条目直接来自命令总线（`utils/rteCommandBus.ts`），
 * 因此工具栏、斜杠菜单、右键菜单、快捷键四个入口共用同一张命令表 ——
 * 加一个动作只要注册一次。
 *
 * 视觉口径按 AGENTS.md §2（纯白底 / 12px 圆角 / 中性投影 / 遮罩模糊）。
 */
import { computed, nextTick, ref, watch } from 'vue'
import type { RteCommand, RteCommandGroup } from '../../utils/rteCommandBus'

const props = defineProps<{
  open: boolean
  commands: RteCommand[]
  /** 命令 id → 展示用快捷键文案。 */
  shortcuts?: Record<string, string>
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'run', id: string): void
}>()

const query = ref('')
const activeIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)

const GROUP_ORDER: RteCommandGroup[] = ['编辑', '插入', '表格', '视图', '导航', '协作', '工具']

/** 打分：标题命中 > 关键词命中；命中位置越靠前分越高。 */
function scoreCommand(command: RteCommand, q: string): number {
  if (!q) return 1
  const needle = q.toLowerCase()
  const title = command.title.toLowerCase()
  const index = title.indexOf(needle)
  if (index >= 0) return 100 - index
  const group = command.group.toLowerCase()
  if (group.includes(needle)) return 40
  for (const keyword of command.keywords ?? []) {
    const lower = keyword.toLowerCase()
    if (lower.includes(needle)) return 20
  }
  return 0
}

const filtered = computed(() => {
  const q = query.value.trim()
  const list = props.commands
    .map((command) => ({ command, score: scoreCommand(command, q) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.command.title.localeCompare(b.command.title, 'zh-Hans-CN'))
  return list.map((item) => item.command)
})

/** 按分组分区展示，组内保持过滤后的打分顺序。 */
const groups = computed(() =>
  GROUP_ORDER.map((group) => ({
    group,
    items: filtered.value.filter((command) => command.group === group),
  })).filter((section) => section.items.length > 0),
)

/** 扁平列表，用于键盘上下移动。 */
const flat = computed(() => groups.value.flatMap((section) => section.items))

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    query.value = ''
    activeIndex.value = 0
    await nextTick()
    inputRef.value?.focus()
  },
)

watch(query, () => {
  activeIndex.value = 0
})

function move(step: number) {
  const total = flat.value.length
  if (!total) return
  activeIndex.value = (activeIndex.value + step + total) % total
}

function runActive() {
  const command = flat.value[activeIndex.value]
  if (!command) return
  emit('run', command.id)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    move(1)
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    move(-1)
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    runActive()
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  }
}
</script>

<template>
  <div v-if="open" class="rte-cp-mask" @mousedown.self="emit('close')">
    <div class="rte-cp" role="dialog" aria-label="命令面板" @keydown="onKeydown">
      <div class="rte-cp-head">
        <input
          ref="inputRef"
          v-model="query"
          class="rte-cp-input"
          type="text"
          placeholder="输入命令名或关键词…"
          aria-label="搜索命令"
        />
        <button type="button" class="rte-cp-close" aria-label="关闭命令面板" @click="emit('close')">
          ×
        </button>
      </div>

      <div class="rte-cp-body">
        <div v-if="!flat.length" class="rte-cp-empty">
          没有匹配的命令。<span class="rte-cp-empty-hint">试试「加粗」「表格」「导出」</span>
        </div>

        <section v-for="section in groups" :key="section.group" class="rte-cp-group">
          <div class="rte-cp-group-title">{{ section.group }}</div>
          <button
            v-for="command in section.items"
            :key="command.id"
            type="button"
            class="rte-cp-item"
            :class="{ 'is-active': flat.indexOf(command) === activeIndex }"
            @mouseenter="activeIndex = flat.indexOf(command)"
            @click="emit('run', command.id)"
          >
            <span class="rte-cp-item-title">{{ command.title }}</span>
            <kbd v-if="shortcuts?.[command.id]" class="rte-cp-item-key">{{ shortcuts[command.id] }}</kbd>
          </button>
        </section>
      </div>

      <div class="rte-cp-foot">
        <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
        <span><kbd>↵</kbd> 执行</span>
        <span><kbd>Esc</kbd> 关闭</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rte-cp-mask {
  position: fixed;
  inset: 0;
  z-index: 2200;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: 12vh;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(3px);
  animation: rte-cp-fade 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.rte-cp {
  width: min(560px, calc(100vw - 32px));
  max-height: 68vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #fff;
  border-radius: 12px;
  box-shadow: 0 24px 64px rgba(15, 23, 42, 0.18);
}

.rte-cp-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 14px 12px;
  border-bottom: 1px solid var(--tg-border, #e5e6eb);
}

.rte-cp-input {
  flex: 1;
  height: 36px;
  padding: 0 12px;
  font-size: 14px;
  color: var(--tg-text, #1d2129);
  background: #f7f8fa;
  border: 1px solid transparent;
  border-radius: 12px;
  outline: none;
  transition: border-color 160ms cubic-bezier(0.2, 0.8, 0.3, 1), box-shadow 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.rte-cp-input:focus {
  background: #fff;
  border-color: var(--tg-blue, #3390ec);
  box-shadow: 0 0 0 3px rgba(51, 144, 236, 0.16);
}

.rte-cp-close {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--tg-text-secondary, #646a73);
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
  transition: background 160ms cubic-bezier(0.2, 0.8, 0.3, 1);
}

.rte-cp-close:hover {
  background: #f2f3f5;
}

.rte-cp-body {
  flex: 1;
  overflow-y: auto;
  padding: 6px 0 8px;
}

.rte-cp-group + .rte-cp-group {
  margin-top: 4px;
}

.rte-cp-group-title {
  padding: 8px 16px 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--tg-text-tertiary, #8f959e);
  letter-spacing: 0.02em;
}

.rte-cp-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 16px;
  font-size: 14px;
  color: var(--tg-text, #1d2129);
  text-align: left;
  background: transparent;
  border: 0;
  cursor: pointer;
}

.rte-cp-item.is-active {
  background: rgba(51, 144, 236, 0.1);
}

.rte-cp-item-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rte-cp-item-key {
  flex: none;
  padding: 2px 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  color: var(--tg-text-tertiary, #8f959e);
  background: #f2f3f5;
  border-radius: 6px;
}

.rte-cp-empty {
  padding: 28px 16px;
  font-size: 13px;
  color: var(--tg-text-secondary, #646a73);
  text-align: center;
}

.rte-cp-empty-hint {
  display: block;
  margin-top: 6px;
  font-size: 12px;
  color: var(--tg-text-tertiary, #8f959e);
}

.rte-cp-foot {
  display: flex;
  gap: 16px;
  padding: 10px 16px;
  font-size: 12px;
  color: var(--tg-text-tertiary, #8f959e);
  border-top: 1px solid var(--tg-border, #e5e6eb);
}

.rte-cp-foot kbd {
  margin-right: 4px;
  padding: 1px 5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  background: #f2f3f5;
  border-radius: 5px;
}

@keyframes rte-cp-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .rte-cp-mask {
    animation: none;
  }
}
</style>
