<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { reorderDocOutline } from '../../api/knowledge_v5'
import {
  activeOutlineIndex,
  findOutlineElement,
  outlineFromHTML,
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
  syncActiveHeading()
})

onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', onSelectionChange)
  if (pending) window.clearTimeout(pending)
})

/** 从编辑器 HTML 抽 h1-h6 作为大纲，带上 data-block-id，供点击跳转。 */
const headings = computed<OutlineHeading[]>(() => outlineFromHTML(props.html))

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

function jump(h: OutlineHeading) {
  // 编辑器渲染在父级 .doc-view__editor .ProseMirror 里。
  const root = editorRoot()
  if (!root) return
  const target = findOutlineElement(root, h)
  target?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
</script>

<template>
  <aside class="doc-outline" v-if="headings.length">
    <div class="doc-outline__title">大纲</div>
    <ul class="doc-outline__list">
      <li
        v-for="(h, index) in headings"
        :key="h.blockId || h.htmlId || (h.level + ':' + h.text + ':' + index)"
        :class="[
          `doc-outline__item is-h${h.level}`,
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
        @click="jump(h)"
      >
        {{ h.text }}
      </li>
    </ul>
  </aside>
</template>

<style scoped>
.doc-outline {
  padding: 12px 12px 16px;
  overflow: auto;
  font-size: 13px;
}
.doc-outline__title {
  font-size: 12px;
  color: var(--mm-muted, #86909c);
  margin-bottom: 8px;
  font-weight: 600;
}
.doc-outline__list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.doc-outline__item {
  padding: 4px 6px;
  border-radius: 4px;
  cursor: pointer;
  color: var(--mm-text, #1d2129);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background 0.15s;
}
.doc-outline__item:hover {
  background: var(--mm-hover, #f2f3f5);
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
.doc-outline__item.is-over { outline: 1px dashed var(--mm-blue, #1677ff); }
.doc-outline__item.is-dragging { opacity: 0.5; }
</style>
