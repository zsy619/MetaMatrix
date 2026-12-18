/**
 * 正文右键菜单（飞书式）。
 *
 * - 入口：ProseMirror 的 `contextmenu` 事件（表格内的右键仍走表格菜单）。
 * - 行为：右键即弹自定义菜单并屏蔽浏览器原生菜单；点外面 / Esc / 滚动即收起。
 * - 动作：剪切、复制、粘贴 + 行内格式 + 链接 + 评论 + 清除格式 + 删除。
 *
 * 菜单项的编排在 `utils/rteContextMenu.ts`（纯函数，便于单测）。
 */
import { computed, onBeforeUnmount, ref } from 'vue'
import type { Editor } from '@tiptap/core'
import {
  buildRteContextMenuItems,
  resolveContextMenuPosition,
  type RteContextMenuAction,
  type RteContextMenuItem,
  type RteContextMenuState,
} from '../../../utils/rteContextMenu'

const MENU_WIDTH = 208

export function useRteContextMenu(deps: {
  /** 编辑器实例（Ref / ShallowRef 均可，只要能读到 .value）。 */
  editor: { value: Editor | undefined }
  /** 打开链接编辑（宿主已有对话框）。 */
  openLinkDialog?: () => void
  /** 新建评论（宿主已有对话框 / 评论面板）。 */
  openComment?: () => void
  /** 宿主是否允许评论。 */
  canComment?: () => boolean
  /** 宿主是否可写（只读态只给复制类动作）。 */
  editable?: () => boolean
}) {
  const open = ref(false)
  const x = ref(0)
  const y = ref(0)
  const state = ref<RteContextMenuState>({ hasSelection: false, editable: true })

  const items = computed<RteContextMenuItem[]>(() => buildRteContextMenuItems(state.value))

  function close() {
    open.value = false
  }

  function selectionText(): string {
    const sel = typeof window !== 'undefined' ? window.getSelection() : null
    return sel ? sel.toString() : ''
  }

  function selectionHtml(): string {
    const sel = typeof window !== 'undefined' ? window.getSelection() : null
    if (!sel || sel.rangeCount === 0) return ''
    const range = sel.getRangeAt(0)
    const host = document.createElement('div')
    host.appendChild(range.cloneContents())
    return host.innerHTML
  }

  async function writeClipboard(html: string, text: string) {
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard?.write &&
        typeof ClipboardItem !== 'undefined' &&
        html
      ) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([text], { type: 'text/plain' }),
          }),
        ])
        return true
      }
      await navigator.clipboard?.writeText(text)
      return true
    } catch {
      return false
    }
  }

  async function copySelection(cut: boolean) {
    const ed = deps.editor.value
    if (!ed || ed.isDestroyed) return
    const html = selectionHtml()
    const domText = selectionText()
    const { from, to } = ed.state.selection
    const text = domText || (from < to ? ed.state.doc.textBetween(from, to, ' ') : '')
    const ok = await writeClipboard(html, text)
    if (cut) {
      ed.chain().focus().deleteSelection().run()
      if (ok) return
    }
  }

  async function pasteClipboard() {
    const ed = deps.editor.value
    if (!ed || ed.isDestroyed) return
    try {
      const text = await navigator.clipboard?.readText()
      if (text) ed.chain().focus().insertContent(text).run()
    } catch {
      /* 剪贴板不可读（权限 / 非安全上下文）：保持静默 */
    }
  }

  function toggleMark(action: RteContextMenuAction) {
    const ed = deps.editor.value
    if (!ed || ed.isDestroyed) return
    const chain = ed.chain().focus()
    if (action === 'bold') chain.toggleBold().run()
    else if (action === 'italic') chain.toggleItalic().run()
    else if (action === 'underline') chain.toggleUnderline().run()
    else if (action === 'strike') chain.toggleStrike().run()
    else if (action === 'code') chain.toggleCode().run()
    else if (action === 'highlight') {
      if (ed.isActive('highlight')) chain.unsetHighlight().run()
      else chain.setHighlight({ color: '#fff3bf' }).run()
    }
  }

  async function run(action: RteContextMenuAction) {
    const ed = deps.editor.value
    close()
    if (!ed || ed.isDestroyed) return
    if (action === 'copy') {
      await copySelection(false)
      return
    }
    if (action === 'cut') {
      await copySelection(true)
      return
    }
    if (action === 'paste') {
      await pasteClipboard()
      return
    }
    if (action === 'link') {
      deps.openLinkDialog?.()
      return
    }
    if (action === 'comment') {
      deps.openComment?.()
      return
    }
    if (action === 'clearFormat') {
      ed.chain().focus().unsetAllMarks().clearNodes().run()
      return
    }
    if (action === 'delete') {
      ed.chain().focus().deleteSelection().run()
      return
    }
    toggleMark(action)
  }

  /** 采集当前状态（选区 + 行内格式）。 */
  function readState(): RteContextMenuState {
    const ed = deps.editor.value
    if (!ed || ed.isDestroyed) return { hasSelection: false, editable: false }
    const { empty } = ed.state.selection
    return {
      hasSelection: !empty,
      editable: deps.editable ? deps.editable() : ed.isEditable,
      canPaste: true,
      bold: ed.isActive('bold'),
      italic: ed.isActive('italic'),
      underline: ed.isActive('underline'),
      strike: ed.isActive('strike'),
      code: ed.isActive('code'),
      highlight: ed.isActive('highlight'),
      link: ed.isActive('link'),
      canComment: deps.canComment ? deps.canComment() : false,
    }
  }

  /**
   * 处理正文右键。
   * 返回 true 表示已接管（调用方要 preventDefault 并跳过浏览器原生菜单）。
   */
  function onTextContextMenu(event: MouseEvent): boolean {
    const target = event.target as HTMLElement | null
    // 表格、代码块里的右键保持原有行为（表格菜单 / 代码块选词）。
    if (target?.closest?.('td, th, table, .tableWrapper, pre, code')) return false
    const ed = deps.editor.value
    if (!ed || ed.isDestroyed) return false
    state.value = readState()
    const next = resolveContextMenuPosition(
      event.clientX,
      event.clientY,
      { width: MENU_WIDTH, height: items.value.length * 34 + 16 },
      {
        width: typeof window !== 'undefined' ? window.innerWidth : 1024,
        height: typeof window !== 'undefined' ? window.innerHeight : 768,
      },
    )
    x.value = next.x
    y.value = next.y
    open.value = true
    return true
  }

  function onPointerDown(event: MouseEvent) {
    if (!open.value) return
    const target = event.target as HTMLElement | null
    if (target?.closest?.('.rte-ctx-menu')) return
    close()
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && open.value) {
      close()
      event.stopPropagation()
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeydown, true)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
  }

  onBeforeUnmount(() => {
    if (typeof window === 'undefined') return
    window.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('keydown', onKeydown, true)
    window.removeEventListener('resize', close)
    window.removeEventListener('scroll', close, true)
  })

  return {
    ctxMenuOpen: open,
    ctxMenuX: x,
    ctxMenuY: y,
    ctxMenuItems: items,
    ctxMenuState: state,
    onTextContextMenu,
    runContextMenuAction: run,
    closeContextMenu: close,
  }
}

