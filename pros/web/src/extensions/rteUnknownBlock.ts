import { Node, mergeAttributes } from '@tiptap/core'
import { VueNodeViewRenderer } from '@tiptap/vue-3'
import type { NodeViewProps } from '@tiptap/vue-3'
import type { Component } from 'vue'
import RteUnknownBlockView from '../components/rte/RteUnknownBlockView.vue'
import {
  RTE_UNKNOWN_BLOCK_TYPE,
  RTE_UNKNOWN_ORIGIN_ATTR,
  RTE_UNKNOWN_RAW_ATTR,
} from '../utils/rteUnknownBlocks'

/**
 * 未知组件占位块（清单 v5 #1）。
 *
 * 文档里出现当前版本不认识的组件时，解析前会把它换成这个节点：
 * 原始 HTML 存在 `data-rte-raw` 里，原组件类型存在 `data-origin-type` 里。
 * 保存时原样写回，作者看到的「原文」不会因为打开-编辑-保存这一轮而丢失。
 */
export const RteUnknownBlock = Node.create({
  name: RTE_UNKNOWN_BLOCK_TYPE,
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      originType: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute(RTE_UNKNOWN_ORIGIN_ATTR) || '',
        renderHTML: (attrs: { originType?: string }) => ({
          [RTE_UNKNOWN_ORIGIN_ATTR]: attrs.originType || '',
        }),
      },
      raw: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute(RTE_UNKNOWN_RAW_ATTR) || '',
        renderHTML: (attrs: { raw?: string }) => ({
          [RTE_UNKNOWN_RAW_ATTR]: attrs.raw || '',
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: `div[data-type="${RTE_UNKNOWN_BLOCK_TYPE}"]` }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': RTE_UNKNOWN_BLOCK_TYPE,
        class: 'rte-unknown-block',
      }),
    ]
  },

  addNodeView() {
    return VueNodeViewRenderer(RteUnknownBlockView as unknown as Component<NodeViewProps>)
  },
})
