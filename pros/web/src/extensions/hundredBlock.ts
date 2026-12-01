import { Node, mergeAttributes } from '@tiptap/core'

export type HundredBlockAttrs = {
  kind: string
  label: string
  payload: string
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    hundredBlock: {
      insertHundredBlock: (attrs: HundredBlockAttrs) => ReturnType
    }
  }
}

/** 投票、思维导图、白板、多维表格等块共用一个节点，数据写在 payload 里。 */
export const HundredBlock = Node.create({
  name: 'hundredBlock',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      kind: {
        default: 'note',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-kind') || 'note',
        renderHTML: (attrs: HundredBlockAttrs) => ({ 'data-kind': attrs.kind || 'note' }),
      },
      label: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-label') || '',
        renderHTML: (attrs: HundredBlockAttrs) => ({ 'data-label': attrs.label || '' }),
      },
      payload: {
        default: '{}',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-payload') || '{}',
        renderHTML: (attrs: HundredBlockAttrs) => ({ 'data-payload': attrs.payload || '{}' }),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="hundred-block"]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    const label = node.attrs.label || node.attrs.kind
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'hundred-block',
        class: `rte-hundred-block rte-hundred-block--${node.attrs.kind || 'note'}`,
        contenteditable: 'false',
      }),
      label,
    ]
  },

  addCommands() {
    return {
      insertHundredBlock:
        (attrs) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: {
              kind: attrs.kind || 'note',
              label: attrs.label || '',
              payload: attrs.payload || '{}',
            },
          }),
    }
  },
})
