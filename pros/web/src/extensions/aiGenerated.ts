import { Mark, mergeAttributes } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    aiGenerated: {
      /** 把选区标记为「模型生成」。 */
      markAIGenerated: () => ReturnType
      /** 去掉选区上的模型生成标记。 */
      unmarkAIGenerated: () => ReturnType
    }
  }
}

/**
 * 「模型生成」标记。
 *
 * 为什么需要：AI 续写 / 会议纪要 / 转写出来的文字和人工写的混在一起，
 * 事后没人能回答「这段是谁让模型写的」。这里给一段文字打上可持久化的标记，
 * 落库后仍然在，导出与审计都能据此识别。
 *
 * 标记本身不改变排版（无 class 样式），只留 `data-ai-generated` 属性，
 * 视觉提示由工具栏与导出层决定，避免正文里出现突兀的底色。
 */
export const AIGenerated = Mark.create({
  name: 'aiGenerated',
  excludes: '',

  addAttributes() {
    return {
      /** 生成来源：writing / minutes / transcript，便于审计区分。 */
      source: {
        default: 'writing',
        parseHTML: (element: HTMLElement) => element.getAttribute('data-ai-source') || 'writing',
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-ai-source': String(attributes.source || 'writing'),
        }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-ai-generated]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-ai-generated': '1' }), 0]
  },

  addCommands() {
    return {
      markAIGenerated:
        () =>
        ({ commands }) =>
          commands.setMark(this.name),
      unmarkAIGenerated:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    }
  },
})

/** 把一段纯文本包成带标记的 HTML，供 `insertContent` 直接用。 */
export function aiGeneratedHTML(text: string, source = 'writing'): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
  return `<span data-ai-generated="1" data-ai-source="${source}">${escaped}</span>`
}
