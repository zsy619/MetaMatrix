import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { inlineMaintenanceSkipped } from './rteTypingFastPath'
import {
  applyMediaPlaceholder,
  placeholderKind,
  type MediaPlaceholderStatus,
} from '../utils/mediaPlaceholder'

const captionPaintKey = new PluginKey<{ full: boolean }>('rteImageCaptionPaint')
const editingHosts = new WeakMap<EditorView, Set<HTMLElement>>()

function editingSet(view: EditorView): Set<HTMLElement> {
  let set = editingHosts.get(view)
  if (!set) {
    set = new Set()
    editingHosts.set(view, set)
  }
  return set
}

function imagePosAt(view: EditorView, host: HTMLElement): number | null {
  try {
    const pos = view.posAtDOM(host, 0)
    const direct = view.state.doc.nodeAt(pos)
    if (direct?.type.name === 'image') return pos
    const before = Math.max(0, pos - 1)
    const prev = view.state.doc.nodeAt(before)
    if (prev?.type.name === 'image') return before
    const $pos = view.state.doc.resolve(Math.min(pos, view.state.doc.content.size))
    for (let depth = $pos.depth; depth > 0; depth -= 1) {
      if ($pos.node(depth).type.name === 'image') return $pos.before(depth)
    }
  } catch {
    return null
  }
  return null
}

/** 题注画在图片格子内部，不作为图片组行里的额外子节点。 */
function captionHost(view: EditorView, pos: number): HTMLElement | null {
  const dom = view.nodeDOM(pos)
  if (!(dom instanceof HTMLElement)) return null
  if (dom.matches('[data-resize-container], [data-node="image"]') && dom.tagName !== 'IMG') return dom
  const box = dom.closest('[data-resize-container]')
  if (box instanceof HTMLElement && box.tagName !== 'IMG') return box
  return dom.parentElement
}

/**
 * 裂图换成自绘占位图。
 *
 * 浏览器自带的裂图图标 + alt 文本（文件名）又丑又占版面，
 * 这里改成按文件类型配色的占位图：正在加载 / 素材失效 / 加载失败。
 */
function markBrokenImages(view: EditorView) {
  view.dom.querySelectorAll('img.rte-image').forEach((node) => {
    if (!(node instanceof HTMLImageElement) || node.dataset.brokenBound) return
    node.dataset.brokenBound = '1'
    const showPlaceholder = (status: MediaPlaceholderStatus) => {
      // 已经是占位图就不重复换，避免 data URI 反复写入触发观察器
      if (node.dataset.mediaPlaceholder === '1') return
      const name = node.getAttribute('alt') || node.dataset.mediaOrigSrc?.split('/').pop() || '图片'
      applyMediaPlaceholder(node, { name, kind: placeholderKind(name), status })
    }
    node.addEventListener('error', () => showPlaceholder('error'))
    if (node.complete && node.naturalWidth === 0 && node.src) showPlaceholder('error')
  })
}

function paintCaptions(view: EditorView) {
  markBrokenImages(view)
  const editing = editingSet(view)
  view.dom.querySelectorAll('.rte-image-caption-inline').forEach((node) => {
    const host = node.parentElement
    if (host && editing.has(host)) return
    node.remove()
  })
  view.state.doc.descendants((node, pos) => {
    if (node.type.name !== 'image') return
    const text = String(node.attrs.caption || '').trim()
    if (!text) return
    const host = captionHost(view, pos)
    if (!(host instanceof HTMLElement) || host.tagName === 'IMG' || editing.has(host)) return
    const cap = document.createElement('div')
    cap.className = 'rte-image-caption rte-image-caption-inline'
    cap.dataset.pos = String(pos)
    cap.setAttribute('contenteditable', 'false')
    cap.setAttribute('aria-hidden', 'true')
    cap.title = '双击修改题注'
    cap.textContent = text
    const before = node.attrs.captionBefore
    if (before != null && before !== node.attrs.caption) {
      cap.classList.add('is-suggestion')
      cap.title = before ? `原题注：${before}` : '原题注为空'
    }
    let cancel = false
    cap.addEventListener('pointerdown', (event) => event.stopPropagation())
    cap.addEventListener('dblclick', (event) => {
      if (!view.editable) return
      event.preventDefault()
      event.stopPropagation()
      cancel = false
      editing.add(host)
      cap.contentEditable = 'true'
      cap.focus()
    })
    cap.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        cap.blur()
      } else if (event.key === 'Escape') {
        cancel = true
        cap.textContent = text
        cap.blur()
      }
    })
    cap.addEventListener('blur', () => {
      cap.contentEditable = 'false'
      editing.delete(host)
      const next = (cap.textContent || '').trim()
      const at = imagePosAt(view, host) ?? pos
      const current = view.state.doc.nodeAt(at)
      if (cancel || !current || current.type.name !== 'image' || next === String(current.attrs.caption || '').trim()) {
        paintCaptions(view)
        return
      }
      view.dispatch(
        view.state.tr.setNodeMarkup(at, undefined, {
          ...current.attrs,
          caption: next || null,
        }),
      )
    })
    host.appendChild(cap)
  })
}

export function createImageCaptionPlugin(): Plugin {
  return new Plugin({
    key: captionPaintKey,
    state: {
      init: () => ({ full: true }),
      apply(tr, _prev, _old, state) {
        // 正文击键不重画题注。图片增删、改题注才重画。
        if (inlineMaintenanceSkipped(state, [tr], ['image'])) return { full: false }
        return { full: true }
      },
    },
    view(editorView) {
      const paint = () => paintCaptions(editorView)
      queueMicrotask(paint)
      return {
        update(view) {
          if (view.composing) return
          if (!captionPaintKey.getState(view.state)?.full) return
          paint()
        },
        destroy() {
          editorView.dom.querySelectorAll('.rte-image-caption-inline').forEach((node) => node.remove())
        },
      }
    },
  })
}
