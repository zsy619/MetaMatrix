import { Node, mergeAttributes } from '@tiptap/core'
import { apiRequest } from '../api/http'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    queryBlock: {
      insertQueryBlock: () => ReturnType
    }
  }
}

function projectIdFromPath() {
  const matched = location.pathname.match(/\/projects\/([^/]+)/)
  return matched?.[1] ?? ''
}

/** 查询块：按标题包含关系列出当前项目的知识节点。 */
export const QueryBlock = Node.create({
  name: 'queryBlock',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      query: { default: '' },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="query-block"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'query-block', class: 'rte-query-block' })]
  },

  addCommands() {
    return {
      insertQueryBlock:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { query: '' } }),
    }
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      let current = node
      const dom = document.createElement('div')
      dom.className = 'rte-query-block'
      dom.contentEditable = 'false'
      const input = document.createElement('input')
      input.placeholder = '标题包含…'
      input.value = String(current.attrs.query || '')
      const run = document.createElement('button')
      run.type = 'button'
      run.textContent = '运行查询'
      const list = document.createElement('ul')

      async function execute() {
        const projectId = projectIdFromPath()
        list.replaceChildren()
        if (!projectId) {
          list.textContent = '不在项目页，无法查询'
          return
        }
        const rows = await apiRequest<Array<{ id: string; title: string }>>(
          `/projects/${projectId}/knowledge/query`,
          { method: 'POST', body: { titleContains: input.value.trim() } },
        )
        for (const row of rows ?? []) {
          const item = document.createElement('li')
          item.textContent = row.title || '未命名'
          list.append(item)
        }
        if (!rows?.length) list.textContent = '没有匹配的页面'
      }

      input.addEventListener('change', () => {
        const pos = getPos()
        if (typeof pos !== 'number') return
        editor.commands.command(({ tr }) => {
          tr.setNodeMarkup(pos, undefined, { ...current.attrs, query: input.value })
          return true
        })
      })
      run.addEventListener('click', () => {
        void execute().catch(() => {
          list.textContent = '查询失败'
        })
      })
      dom.append(input, run, list)
      return {
        dom,
        update(next) {
          if (next.type.name !== 'queryBlock') return false
          current = next
          input.value = String(next.attrs.query || '')
          return true
        },
      }
    }
  },
})
