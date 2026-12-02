/**
 * 编辑器纸张虚线框的全局设置。
 *
 * 记在本机，所有富文本编辑器共用，不写进某一篇文档。
 */
import { ref } from 'vue'

export type EditorFrameStyle = 'none' | 'solid' | 'dashed' | 'dotted'
export type EditorFrameWidth = '1' | '2' | '3'

export type EditorFrame = {
  style: EditorFrameStyle
  width: EditorFrameWidth
  color: string
}

export const EDITOR_FRAME_KEY = 'metamatrix:rte-editor-frame'

export const EDITOR_FRAME_DEFAULT: EditorFrame = {
  style: 'dashed',
  width: '1',
  color: 'rgba(51, 112, 255, 0.35)',
}

export const EDITOR_FRAME_STYLES: ReadonlyArray<{ id: EditorFrameStyle; label: string }> = [
  { id: 'none', label: '无边框' },
  { id: 'solid', label: '实线' },
  { id: 'dashed', label: '虚线' },
  { id: 'dotted', label: '点线' },
]

export const EDITOR_FRAME_WIDTHS: ReadonlyArray<{ id: EditorFrameWidth; label: string }> = [
  { id: '1', label: '细' },
  { id: '2', label: '中' },
  { id: '3', label: '粗' },
]

export const EDITOR_FRAME_COLORS: ReadonlyArray<{ id: string; label: string }> = [
  { id: EDITOR_FRAME_DEFAULT.color, label: '蓝' },
  { id: 'rgba(95, 99, 104, 0.55)', label: '灰' },
  { id: 'rgba(24, 122, 78, 0.7)', label: '绿' },
  { id: 'rgba(197, 34, 31, 0.7)', label: '红' },
  { id: '#1d2129', label: '黑' },
]

const STYLES = new Set(EDITOR_FRAME_STYLES.map((item) => item.id))
const WIDTHS = new Set(EDITOR_FRAME_WIDTHS.map((item) => item.id))

export function normalizeEditorFrame(raw: unknown): EditorFrame {
  const source = raw && typeof raw === 'object' ? (raw as Partial<EditorFrame>) : {}
  const style = STYLES.has(source.style as EditorFrameStyle) ? (source.style as EditorFrameStyle) : EDITOR_FRAME_DEFAULT.style
  const width = WIDTHS.has(source.width as EditorFrameWidth) ? (source.width as EditorFrameWidth) : EDITOR_FRAME_DEFAULT.width
  const color = typeof source.color === 'string' && source.color.trim() ? source.color : EDITOR_FRAME_DEFAULT.color
  return { style, width, color }
}

export function readEditorFrame(storage: Pick<Storage, 'getItem'> | null | undefined): EditorFrame {
  if (!storage) return { ...EDITOR_FRAME_DEFAULT }
  try {
    const raw = storage.getItem(EDITOR_FRAME_KEY)
    if (!raw) return { ...EDITOR_FRAME_DEFAULT }
    return normalizeEditorFrame(JSON.parse(raw))
  } catch {
    return { ...EDITOR_FRAME_DEFAULT }
  }
}

export function writeEditorFrame(storage: Pick<Storage, 'setItem'> | null | undefined, frame: EditorFrame): void {
  if (!storage) return
  try {
    storage.setItem(EDITOR_FRAME_KEY, JSON.stringify(normalizeEditorFrame(frame)))
  } catch {
    /* 隐私模式 */
  }
}

/** 当前页所有编辑器共用这一份。 */
export const editorFrame = ref<EditorFrame>(
  readEditorFrame(typeof localStorage === 'undefined' ? null : localStorage),
)

export function setEditorFrame(patch: Partial<EditorFrame>): EditorFrame {
  const next = normalizeEditorFrame({ ...editorFrame.value, ...patch })
  editorFrame.value = next
  writeEditorFrame(typeof localStorage === 'undefined' ? null : localStorage, next)
  return next
}

export function editorFrameStyleVars(frame: EditorFrame): Record<string, string> {
  return {
    '--rte-frame-width': `${frame.width}px`,
    '--rte-frame-style': frame.style === 'none' ? 'none' : frame.style,
    '--rte-frame-color': frame.color,
  }
}
