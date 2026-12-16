/**
 * 格式刷。
 *
 * 复制选区的文字格式（marks）与块级格式（缩进、段距、首行缩进、方向、对齐、行高、标题级别），
 * 再刷到另一段文字上。点一次是「刷一次」，双击是「锁住连刷」。
 *
 * 原本这段逻辑在根组件里，和编辑器生命周期混在一起；
 * 这里拆成独立组合式，根组件只留调用。
 */
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { Editor } from '@tiptap/core'

/** 块级格式。 */
export type FormatPainterBlock = {
  indent?: number
  marginTop?: string | null
  marginBottom?: string | null
  textIndent?: string | null
  dir?: 'ltr' | 'rtl' | null
  textAlign?: string | null
  lineHeight?: string | null
  headingLevel?: number | null
  nodeType?: 'paragraph' | 'heading' | null
}

export type FormatPainterState = {
  marks: Array<{ type: string; attrs: Record<string, unknown> }>
  block: FormatPainterBlock | null
  sticky: boolean
}

/** 双击判定窗口（毫秒）。 */
const FORMAT_PAINTER_DBLCLICK_MS = 280

export function useFormatPainter(deps: {
  /**
   * 取编辑器实例。用函数而不是 ref：
   * 根组件里编辑器是在这个组合式之后才创建的，先用函数包一层避开 TDZ。
   */
  getEditor: () => Editor | undefined
}) {
  const formatPainter = ref<FormatPainterState | null>(null)
  const formatPainterArmed = computed(() => !!formatPainter.value)
  let formatPainterSkipSelection = false
  let formatPainterClickTimer: ReturnType<typeof setTimeout> | null = null

  function clearClickTimer() {
    if (!formatPainterClickTimer) return
    clearTimeout(formatPainterClickTimer)
    formatPainterClickTimer = null
  }

  function activateFormatPainter(sticky = false) {
    const ed = deps.getEditor()
    if (!ed) return
    const { from, to, empty } = ed.state.selection
    if (empty) {
      ElMessage.warning('请先选中要复制格式的文字')
      return
    }
    const marks: Array<{ type: string; attrs: Record<string, unknown> }> = []
    ed.state.doc.nodesBetween(from, to, (node) => {
      if (!node.isText) return
      for (const m of node.marks) {
        const key = m.type.name
        if (!marks.some((x) => x.type === key && JSON.stringify(x.attrs) === JSON.stringify(m.attrs))) {
          marks.push({ type: key, attrs: { ...m.attrs } })
        }
      }
    })
    // 也抓 textStyle 属性
    const ts = ed.getAttributes('textStyle') || {}
    if (Object.values(ts).some((v) => v != null && v !== '')) {
      const idx = marks.findIndex((x) => x.type === 'textStyle')
      if (idx >= 0) marks[idx] = { type: 'textStyle', attrs: { ...ts } }
      else marks.push({ type: 'textStyle', attrs: { ...ts } })
    }
    // 块级：缩进 / 段距 / 首行缩进 / 方向 / 对齐 / 行高 / 标题级别（跨块刷）
    let block: FormatPainterBlock | null = null
    for (const type of ['paragraph', 'heading'] as const) {
      if (!ed.isActive(type)) continue
      const attrs = ed.getAttributes(type) || {}
      const indent = Number(attrs.indent || 0)
      const marginTop = (attrs.marginTop as string | null | undefined) ?? null
      const marginBottom = (attrs.marginBottom as string | null | undefined) ?? null
      const textIndent = (attrs.textIndent as string | null | undefined) ?? null
      const dirRaw = attrs.dir
      const dir =
        dirRaw === 'rtl' || dirRaw === 'ltr' ? (dirRaw as 'ltr' | 'rtl') : null
      const textAlign = (ed.getAttributes('paragraph')?.textAlign ||
        ed.getAttributes('heading')?.textAlign ||
        null) as string | null
      // TextAlign 存在节点 attrs
      const alignAttr =
        (attrs.textAlign as string | null | undefined) ||
        (ed.isActive({ textAlign: 'left' })
          ? 'left'
          : ed.isActive({ textAlign: 'center' })
            ? 'center'
            : ed.isActive({ textAlign: 'right' })
              ? 'right'
              : ed.isActive({ textAlign: 'justify' })
                ? 'justify'
                : null)
      const lineHeight =
        (typeof ed.getAttributes('textStyle')?.lineHeight === 'string'
          ? (ed.getAttributes('textStyle').lineHeight as string)
          : null) || null
      const headingLevel =
        type === 'heading' ? Number(attrs.level || 0) || null : null
      if (
        indent ||
        marginTop ||
        marginBottom ||
        textIndent ||
        dir ||
        alignAttr ||
        lineHeight ||
        headingLevel
      ) {
        block = {
          indent: indent || 0,
          marginTop: marginTop || null,
          marginBottom: marginBottom || null,
          textIndent: textIndent || null,
          dir,
          textAlign: alignAttr || textAlign || null,
          lineHeight,
          headingLevel,
          nodeType: type,
        }
      }
      break
    }
    if (!marks.length && !block) {
      ElMessage.warning('选区无明显格式可复制')
      return
    }
    formatPainter.value = { marks, block, sticky }
    formatPainterSkipSelection = true
    ElMessage.success(sticky ? '格式刷已锁定（再点取消）' : '格式刷已启用：请选择目标文字')
  }

  function toggleFormatPainter() {
    if (formatPainter.value) {
      clearClickTimer()
      formatPainter.value = null
      ElMessage.info('已取消格式刷')
      return
    }
    if (formatPainterClickTimer) {
      clearClickTimer()
      activateFormatPainter(true)
      return
    }
    formatPainterClickTimer = setTimeout(() => {
      formatPainterClickTimer = null
      activateFormatPainter(false)
    }, FORMAT_PAINTER_DBLCLICK_MS)
  }

  function onFormatPainterDblClick() {
    clearClickTimer()
    if (formatPainter.value?.sticky) {
      formatPainter.value = null
      ElMessage.info('已取消格式刷')
      return
    }
    activateFormatPainter(true)
  }

  /** 选区变化时把格式刷刷上去。 */
  function applyFormatPainterIfNeeded(ed: {
    state: { selection: { empty: boolean; from: number; to: number } }
    chain: () => any
    isActive: (name: string | Record<string, unknown>) => boolean
    getAttributes: (name: string) => Record<string, unknown>
  }) {
    if (!formatPainter.value) return
    if (formatPainterSkipSelection) {
      formatPainterSkipSelection = false
      return
    }
    if (ed.state.selection.empty) return
    const marks = formatPainter.value.marks
    const block = formatPainter.value.block
    let c = ed.chain().focus()
    for (const m of marks) {
      c = c.setMark(m.type, m.attrs)
    }
    if (block?.lineHeight) {
      c = c.setMark('textStyle', { lineHeight: block.lineHeight })
    }
    if (block?.textAlign) {
      c = c.setTextAlign(block.textAlign)
    }
    // 跨块：对选区内每个 paragraph/heading 写入块属性
    if (block) {
      const patch: Record<string, unknown> = {}
      if (typeof block.indent === 'number') patch.indent = block.indent
      if ('marginTop' in block) patch.marginTop = block.marginTop
      if ('marginBottom' in block) patch.marginBottom = block.marginBottom
      if ('textIndent' in block) patch.textIndent = block.textIndent
      if ('dir' in block) patch.dir = block.dir
      if (Object.keys(patch).length) {
        // updateAttributes 作用于选区内该类型全部节点 → 跨块刷段属性
        c = c.updateAttributes('paragraph', patch)
        c = c.updateAttributes('heading', patch)
      }
      if (block.nodeType === 'heading' && block.headingLevel && ed.isActive('heading')) {
        c = c.setHeading({ level: block.headingLevel })
      }
    }
    c.run()
    if (!formatPainter.value.sticky) {
      formatPainter.value = null
    }
  }

  /** 取消格式刷；返回是否本来就有格式刷在生效。 */
  function cancelFormatPainter(): boolean {
    const armed = !!formatPainter.value || !!formatPainterClickTimer
    clearClickTimer()
    if (formatPainter.value) {
      formatPainter.value = null
      ElMessage.info('已取消格式刷')
    }
    return armed
  }

  return {
    formatPainter,
    formatPainterArmed,
    activateFormatPainter,
    toggleFormatPainter,
    onFormatPainterDblClick,
    applyFormatPainterIfNeeded,
    cancelFormatPainter,
  }
}
