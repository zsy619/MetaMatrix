import { Node, mergeAttributes } from '@tiptap/core'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    diagramBlock: {
      insertDiagramBlock: () => ReturnType
    }
  }
}

/** 图块：可嵌 draw.io 的 https 地址，或存一份元素 JSON（矩形 / 文本）。 */
export const DiagramBlock = Node.create({
  name: 'diagramBlock',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: '' },
      elements: { default: '[]' },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="diagram-block"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'diagram-block', class: 'rte-diagram-block' })]
  },

  addCommands() {
    return {
      insertDiagramBlock:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { src: '', elements: '[]' } }),
    }
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      let current = node
      const dom = document.createElement('div')
      dom.className = 'rte-diagram-block'
      dom.contentEditable = 'false'

      const src = document.createElement('input')
      src.placeholder = 'https:// 开头的 draw.io 嵌入地址'
      src.value = String(current.attrs.src || '')
      const box = document.createElement('div')
      box.className = 'rte-diagram-canvas'

      function paint() {
        box.replaceChildren()
        const url = String(current.attrs.src || '')
        if (url.startsWith('https://')) {
          const frame = document.createElement('iframe')
          frame.src = url
          frame.title = '图'
          frame.style.width = '100%'
          frame.style.height = '280px'
          frame.style.border = '0'
          box.append(frame)
          return
        }
        let items: Array<{ text?: string; x?: number; y?: number }> = []
        try {
          items = JSON.parse(String(current.attrs.elements || '[]'))
        } catch {
          items = []
        }
        if (!items.length) {
          box.textContent = '还没有图形。可填嵌入地址，或写入元素 JSON。'
          return
        }
        for (const item of items) {
          const el = document.createElement('span')
          el.textContent = item.text || '图形'
          el.style.position = 'absolute'
          el.style.left = `${Number(item.x) || 8}px`
          el.style.top = `${Number(item.y) || 8}px`
          el.style.padding = '6px 10px'
          el.style.border = '1px solid #cbd5e1'
          el.style.borderRadius = '8px'
          el.style.background = '#fff'
          box.append(el)
        }
      }

      src.addEventListener('change', () => {
        const pos = getPos()
        if (typeof pos !== 'number') return
        editor.commands.command(({ tr }) => {
          tr.setNodeMarkup(pos, undefined, { ...current.attrs, src: src.value.trim() })
          return true
        })
      })

      dom.append(src, box)
      paint()
      return {
        dom,
        update(next) {
          if (next.type.name !== 'diagramBlock') return false
          current = next
          src.value = String(next.attrs.src || '')
          paint()
          return true
        },
      }
    }
  },
})
