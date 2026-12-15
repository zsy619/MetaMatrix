import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

type ParagraphSpacingToolsDeps = {
  icon: (key: string) => Component | undefined
  indentBlock: () => void
  outdentBlock: () => void
  currentTextIndent: () => string
  toggleFirstLineIndent: () => void
  currentLetterSpacing: () => string
  currentMarginTop: () => string
  currentMarginBottom: () => string
}

/** 缩进与段距工具；状态与编辑命令通过依赖注入提供。 */
export function createParagraphSpacingTools(deps: ParagraphSpacingToolsDeps): RteToolbarTool[] {
  const icon = deps.icon
  return [
    {
      key: 'indent',
      label: '缩进',
      title: '把整段向右缩进',
      icon: '→',
      iconComp: icon('indent'),
      run: deps.indentBlock,
    },
    {
      key: 'outdent',
      label: '减缩进',
      title: '把整段向左退回',
      icon: '←',
      iconComp: icon('outdent'),
      run: deps.outdentBlock,
    },
    {
      key: 'firstIndent',
      label: '首行',
      title: deps.currentTextIndent() ? '首行缩进已开启，再点一次取消' : '首行缩进 2 字',
      icon: '⇨',
      iconComp: icon('firstIndent'),
      active: () => !!deps.currentTextIndent(),
      run: deps.toggleFirstLineIndent,
    },
    {
      key: 'spacing',
      label: '段距',
      title: deps.currentLetterSpacing() || deps.currentMarginTop() || deps.currentMarginBottom()
        ? '已设置段距或字间距'
        : '段前、段后和字间距',
      icon: '↕',
      iconComp: icon('spacing'),
      kind: 'spacing',
      active: () => !!(deps.currentLetterSpacing() || deps.currentMarginTop() || deps.currentMarginBottom()),
    },
  ]
}
