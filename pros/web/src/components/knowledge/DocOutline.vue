<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { reorderDocOutline } from '../../api/knowledge_v5'
import { scrollWithinContainer } from '../../utils/rteScrollWithin'
import {
  activeOutlineIndex,
  findOutlineElement,
  outlineFromHTML,
  outlineAncestorIndexes,
  outlineHasChildren,
  visibleOutlineIndexes,
  type OutlineHeading,
} from '../../utils/rteOutline'

const props = defineProps<{ html: string; documentId?: string }>()
const emit = defineEmits<{ reordered: [] }>()

/** 拖拽排序（046）：拖动标题后按新顺序回写正文。 */
const dragIndex = ref<number | null>(null)
const overIndex = ref<number | null>(null)

/** 当前激活的大纲序号（光标所在章节）。-1 表示光标在第一个标题之前。 */
const activeIndex = ref(-1)

/** 编辑器正文根节点（大纲点击跳转也用它）。 */
function editorRoot(): HTMLElement | null {
  return document.querySelector('.doc-view__editor .ProseMirror')
}

/**
 * 根据当前选区算出激活的大纲序号。
 *
 * 做法：把正文里所有带 data-block-id 的块按文档顺序编号，
 * 标题块记下自己的序号；光标所在块取 `closest('[data-block-id]')`，
 * 再用纯函数挑出「最后一个位置 ≤ 光标位置」的标题。
 */
function syncActiveHeading() {
  const root = editorRoot()
  if (!root) {
    activeIndex.value = -1
    return
  }
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]'))
  const blockIndex = new Map<HTMLElement, number>()
  blocks.forEach((el, index) => blockIndex.set(el, index))
  const headingIndexes: number[] = []
  const headingEls: HTMLElement[] = []
  root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6').forEach((el) => {
    const index = blockIndex.get(el)
    if (index == null) return
    headingIndexes.push(index)
    headingEls.push(el)
  })
  if (!headingIndexes.length) {
    activeIndex.value = -1
    return
  }
  const selection = window.getSelection()
  const node = selection?.anchorNode ?? null
  let caretBlock: HTMLElement | null = null
  if (node) {
    const element = node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement
    caretBlock = element?.closest<HTMLElement>('[data-block-id]') ?? null
  }
  // 光标不在编辑器里（或没有块身份）：退回最后一个标题，保证不空高亮。
  const caretIndex = caretBlock ? (blockIndex.get(caretBlock) ?? -1) : headingIndexes[headingIndexes.length - 1]!
  const index = activeOutlineIndex(headingIndexes, caretIndex)
  activeIndex.value = index
  // 大纲高亮的标题块 id 与激活序号一一对应，便于外部（如滚动）联动。
  void headingEls
}

/** 选区变化时同步激活标题（合并高频事件）。 */
let pending = 0
function onSelectionChange() {
  if (pending) return
  pending = window.setTimeout(() => {
    pending = 0
    syncActiveHeading()
  }, 120)
}

onMounted(() => {
  document.addEventListener('selectionchange', onSelectionChange)
  document.addEventListener('mousedown', onOutlineMenuDismiss)
  document.addEventListener('keydown', onOutlineMenuKey)
  syncActiveHeading()
})

function onOutlineMenuDismiss(event: Event) {
  if (!outlineMenu.value) return
  const target = event.target as HTMLElement | null
  if (target?.closest('.doc-outline__menu')) return
  closeOutlineMenu()
}
function onOutlineMenuKey(event: KeyboardEvent) {
  if (event.key === 'Escape') closeOutlineMenu()
}

onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', onSelectionChange)
  document.removeEventListener('mousedown', onOutlineMenuDismiss)
  document.removeEventListener('keydown', onOutlineMenuKey)
  if (pending) window.clearTimeout(pending)
})

/** 从编辑器 HTML 抽 h1-h6 作为大纲，带上 data-block-id，供点击跳转。 */
const headings = computed<OutlineHeading[]>(() => outlineFromHTML(props.html))

/** 折叠只藏侧栏里的下级标题，不改正文。 */
const collapsedKeys = ref<string[]>([])

function headingKey(h: OutlineHeading, index: number) {
  return h.blockId || h.htmlId || `${h.level}:${h.text}:${index}`
}

const visibleIndexes = computed(() =>
  visibleOutlineIndexes(headings.value, new Set(collapsedKeys.value), (index) => headingKey(headings.value[index]!, index)),
)

function isCollapsed(index: number) {
  const heading = headings.value[index]
  return !!heading && collapsedKeys.value.includes(headingKey(heading, index))
}

watch(activeIndex, (index) => {
  if (index < 0 || visibleIndexes.value.includes(index)) return
  const drop = new Set(outlineAncestorIndexes(headings.value, index).map((ancestor) => headingKey(headings.value[ancestor]!, ancestor)))
  if (!drop.size) return
  collapsedKeys.value = collapsedKeys.value.filter((key) => !drop.has(key))
})

function toggleCollapse(index: number) {
  const heading = headings.value[index]
  if (!heading || !outlineHasChildren(headings.value, index)) return
  const key = headingKey(heading, index)
  collapsedKeys.value = collapsedKeys.value.includes(key)
    ? collapsedKeys.value.filter((item) => item !== key)
    : [...collapsedKeys.value, key]
}

/** 拖拽开始 / 经过 / 结束。 */
function onDragStart(index: number, e: DragEvent) {
  dragIndex.value = index
  e.dataTransfer?.setData('text/plain', String(index))
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}

function onDragOver(index: number, e: DragEvent) {
  e.preventDefault()
  overIndex.value = index
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
}

async function onDrop(index: number) {
  const from = dragIndex.value
  dragIndex.value = null
  overIndex.value = null
  if (from === null || from === index || !props.documentId) return
  const order = headings.value.map((_, i) => i)
  const [moved] = order.splice(from, 1)
  order.splice(index, 0, moved)
  try {
    await reorderDocOutline(props.documentId, order)
    emit('reordered')
  } catch {
    ElMessage.error('大纲排序失败')
  }
}

const outlineMenu = ref<{ index: number; x: number; y: number } | null>(null)

function closeOutlineMenu() {
  outlineMenu.value = null
}

function onOutlineContext(index: number, event: MouseEvent) {
  event.preventDefault()
  outlineMenu.value = { index, x: event.clientX, y: event.clientY }
}

async function copyOutlineText(text: string, ok: string) {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success(ok)
  } catch {
    ElMessage.error('复制失败')
  }
  closeOutlineMenu()
}

function outlineMenuCopyTitle() {
  const item = outlineMenu.value
  if (!item) return
  const heading = headings.value[item.index]
  if (!heading) return
  void copyOutlineText(heading.text, '已复制标题')
}

function outlineMenuCopyLink() {
  const item = outlineMenu.value
  if (!item) return
  const heading = headings.value[item.index]
  if (!heading) return
  const blockId = (heading.blockId || '').trim()
  if (!blockId) {
    ElMessage.warning('这个标题还没有可复制的链接')
    closeOutlineMenu()
    return
  }
  const url = new URL(window.location.href)
  url.searchParams.set('block', blockId)
  void copyOutlineText(url.toString(), '已复制标题链接')
}

function jump(h: OutlineHeading) {
  // 编辑器渲染在父级 .doc-view__editor .ProseMirror 里。
  const root = editorRoot()
  if (!root) return
  const target = findOutlineElement(root, h)
  scrollWithinContainer(target, 'start', 'smooth')
}

function onOutlineKey(index: number, event: KeyboardEvent) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    const heading = headings.value[index]
    if (heading) jump(heading)
    return
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    const collapsed = isCollapsed(index)
    if (event.key === 'ArrowLeft' && !collapsed) toggleCollapse(index)
    if (event.key === 'ArrowRight' && collapsed) toggleCollapse(index)
    return
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
  event.preventDefault()
  const list = (event.currentTarget as HTMLElement).parentElement
  if (!list) return
  const items = Array.from(list.querySelectorAll<HTMLElement>('.doc-outline__item'))
  const current = items.indexOf(event.currentTarget as HTMLElement)
  let next = current < 0 ? 0 : current
  if (event.key === 'ArrowDown') next = Math.min(items.length - 1, next + 1)
  else if (event.key === 'ArrowUp') next = Math.max(0, next - 1)
  else if (event.key === 'Home') next = 0
  else next = items.length - 1
  items[next]?.focus()
}
</script>

<template>
  <aside class="doc-outline" v-if="headings.length">
    <div class="doc-outline__title">
      <span>大纲</span>
      <button v-if="collapsedKeys.length" type="button" class="doc-outline__expand" title="展开全部标题" @click="collapsedKeys = []">展开全部</button>
    </div>
    <ul class="doc-outline__list">
      <li
        v-for="index in visibleIndexes"
        :key="headingKey(headings[index]!, index)"
        :class="[
          `doc-outline__item is-h${headings[index]!.level}`,
          {
            'is-over': overIndex === index,
            'is-dragging': dragIndex === index,
            'is-active': activeIndex === index,
          },
        ]"
        draggable="true"
        @dragstart="onDragStart(index, $event)"
        @dragover="onDragOver(index, $event)"
        @drop="onDrop(index)"
        @dragend="dragIndex = null; overIndex = null"
        tabindex="0"
        @click="jump(headings[index]!)"
        @contextmenu="onOutlineContext(index, $event)"
        @keydown="onOutlineKey(index, $event)"
      >
        <button
          v-if="outlineHasChildren(headings, index)"
          type="button"
          class="doc-outline__fold"
          :aria-expanded="!isCollapsed(index)"
          :title="isCollapsed(index) ? '展开下级标题' : '折叠下级标题'"
          @click.stop="toggleCollapse(index)"
        >{{ isCollapsed(index) ? '▸' : '▾' }}</button>
        <span v-else class="doc-outline__fold is-placeholder" aria-hidden="true"></span>
        <span class="doc-outline__text">{{ headings[index]!.text }}</span>
      </li>
    </ul>
    <Teleport to="body">
      <div
        v-if="outlineMenu"
        class="doc-outline__menu"
        :style="{ top: outlineMenu.y + 'px', left: outlineMenu.x + 'px' }"
        role="menu"
        aria-label="标题操作"
        @mousedown.prevent
      >
        <button type="button" role="menuitem" @click="outlineMenuCopyTitle">复制标题</button>
        <button type="button" role="menuitem" @click="outlineMenuCopyLink">复制标题链接</button>
      </div>
    </Teleport>
  </aside>
</template>

<style scoped>
.doc-outline {
  padding: 12px 12px 16px;
  overflow: auto;
  font-size: 13px;
}
.doc-outline__title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--mm-muted, #86909c);
  margin-bottom: 8px;
  font-weight: 600;
}
.doc-outline__expand {
  border: none;
  background: transparent;
  color: var(--mm-blue, #1677ff);
  cursor: pointer;
  font-size: 12px;
  padding: 0;
}
.doc-outline__list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.doc-outline__item {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  border-radius: 4px;
  cursor: pointer;
  color: var(--mm-text, #1d2129);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background 0.15s;
}
.doc-outline__item:hover,
.doc-outline__item:focus-visible {
  background: var(--mm-hover, #f2f3f5);
}
.doc-outline__item:focus-visible {
  outline: 2px solid var(--mm-accent, #3370ff);
  outline-offset: -2px;
}
/* 光标所在章节：跟随高亮，长文档滚动时一眼知道自己在哪一节 */
.doc-outline__item.is-active {
  background: var(--mm-blue-soft, rgba(51, 144, 236, 0.12));
  color: var(--mm-blue, #1677ff);
  font-weight: 600;
}
.is-h2 { padding-left: 14px; }
.is-h3 { padding-left: 22px; }
.is-h4 { padding-left: 30px; font-size: 12px; color: var(--mm-muted, #86909c); }
.is-h5 { padding-left: 38px; font-size: 12px; color: var(--mm-muted, #86909c); }
.is-h6 { padding-left: 46px; font-size: 12px; color: var(--mm-muted, #86909c); }
.doc-outline__fold {
  flex: none;
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--mm-muted, #86909c);
  cursor: pointer;
  line-height: 16px;
}
.doc-outline__fold.is-placeholder {
  display: inline-block;
  cursor: default;
}
.doc-outline__text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.doc-outline__item.is-over { outline: 1px dashed var(--mm-blue, #1677ff); }
.doc-outline__item.is-dragging { opacity: 0.5; }
.doc-outline__menu {
  position: fixed;
  z-index: 40;
  min-width: 140px;
  padding: 4px;
  border: 1px solid var(--mm-border, #e5e6eb);
  border-radius: 8px;
  background: var(--mm-surface, #fff);
  box-shadow: 0 8px 24px rgba(31, 35, 41, 0.12);
}
.doc-outline__menu button {
  display: block;
  width: 100%;
  padding: 6px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.doc-outline__menu button:hover { background: var(--mm-hover, #f2f3f5); }
</style>
