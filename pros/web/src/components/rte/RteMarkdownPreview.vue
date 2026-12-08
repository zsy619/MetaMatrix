<script setup lang="ts">
/**
 * Markdown 预览（1:1 版）。
 *
 * 之前预览面板只是把 Markdown 解析出的 HTML 用 v-html 塞进去：
 * - 流程图（```mermaid / ```flowchart）只剩一个空 div，因为真正画图的是
 *   MermaidBlock 的 NodeView，静态 HTML 不会触发它；
 * - 正文纸面跟编辑器不是同一套容器类名，标题/列表/引用的排版对不齐。
 *
 * 这里把预览改成「和编辑器同构」的容器，并在 HTML 落进 DOM 之后
 * 把节点视图类块补画出来（当前支持流程图），做到所见即所得。
 */
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { DOMParser as PMDOMParser, DOMSerializer, type Schema } from '@tiptap/pm/model'
import { mermaidErrorText, renderMermaidSvg } from '../../utils/rteMermaid'

const props = defineProps<{
  /** Markdown 解析出的 HTML */
  html: string
  /** 编辑器 schema：有值时按编辑器规则归一化，预览 = 导入后的样子 */
  schema?: Schema | null
}>()

const hostRef = ref<HTMLElement | null>(null)
/** 渲染批次号：源码连续改动时，旧批次的结果直接丢弃。 */
let batch = 0
let disposed = false

/** 画一张流程图。 */
async function paintFlowchart(el: HTMLElement, myBatch: number) {
  const code = el.getAttribute('data-code') || ''
  el.classList.add('rte-mermaid-block')
  let box = el.querySelector<HTMLElement>('.rte-mermaid-preview')
  if (!box) {
    box = document.createElement('div')
    box.className = 'rte-mermaid-preview'
    el.replaceChildren(box)
  }
  if (!code.trim()) {
    box.textContent = '流程图为空'
    return
  }
  try {
    const svg = await renderMermaidSvg(code)
    if (disposed || myBatch !== batch || !el.isConnected) return
    box.innerHTML = svg
  } catch (err) {
    if (disposed || myBatch !== batch || !el.isConnected) return
    const pre = document.createElement('pre')
    pre.className = 'rte-mermaid-error'
    pre.textContent = mermaidErrorText(err)
    box.replaceChildren(pre)
  }
}

/** 把静态 HTML 里「需要 NodeView 才能显示」的块补画出来。 */
async function hydrate() {
  const host = hostRef.value
  if (!host) return
  paintHtml(host)
  const myBatch = (batch += 1)
  const blocks = Array.from(host.querySelectorAll<HTMLElement>('[data-type="mermaid-block"]'))
  await Promise.all(blocks.map((el) => paintFlowchart(el, myBatch)))
}

/**
 * 把 Markdown 解析出的 HTML 按编辑器 schema 归一化后再渲染。
 *
 * 这样预览里看到的就是「导入后会得到的正文」：段落缩进、标题对齐、
 * 表格列宽、任务列表这类块级属性都会按编辑器的规则补齐，
 * 而不是 Markdown 解析器的粗糙输出。
 */
function paintHtml(host: HTMLElement) {
  const schema = props.schema
  if (schema) {
    try {
      const src = document.createElement('div')
      src.innerHTML = props.html
      const doc = PMDOMParser.fromSchema(schema).parse(src)
      const frag = DOMSerializer.fromSchema(schema).serializeFragment(doc.content)
      host.replaceChildren(frag)
      return
    } catch {
      // schema 解析失败（极端 HTML）时退回原始 HTML，至少不空屏
    }
  }
  host.innerHTML = props.html
}

watch(
  () => props.html,
  async () => {
    await nextTick()
    await hydrate()
  },
  { immediate: true, flush: 'post' },
)

// 编辑器是异步创建的：schema 后到时重画一次，预览才能按编辑器规则归一化
watch(
  () => props.schema,
  async () => {
    await nextTick()
    await hydrate()
  },
)

onBeforeUnmount(() => {
  disposed = true
})
</script>

<template>
  <div class="rte-root rte-md-import-preview-root mode-edit is-cjk-typography">
    <div ref="hostRef" class="ProseMirror rte-md-import-preview" v-html="html" />
  </div>
</template>

<style scoped>
/* 预览容器：沿用正文纸面的底色与圆角，滚动交给外层 */
.rte-md-import-preview-root {
  overflow: auto;
  max-height: 58vh;
  padding: 18px 20px;
  border-radius: 10px;
  background: #f7f8fa;
  border: 1px solid rgba(15, 23, 42, 0.06);
}
.rte-md-import-preview {
  /* 预览沿用正文排版，但不要块手柄列留白 */
  padding-left: 0 !important;
  min-height: 0;
  background: #fff;
  border-radius: 8px;
  padding: 20px 22px;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
}
</style>
