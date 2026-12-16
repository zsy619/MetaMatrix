import type { Component } from 'vue'
import type { RteToolbarTool } from '../toolbarToolTypes'

/** 粘贴模式：保留格式 / 纯文本 / Markdown */
export type PasteFormatMode = 'keep' | 'plain' | 'markdown'

type MiscToolsDeps = {
  icon: (key: string) => Component | undefined
  /** 书签节点是否处于激活态 */
  isBookmarkActive: () => boolean
  bookmarkPanelOpen: () => boolean
  spellcheckEnabled: () => boolean
  pasteFormatMode: () => PasteFormatMode
  markdownInlineEnabled: () => boolean
  openPrintPreview: () => Promise<void>
  toggleBookmarkPanel: () => void
  toggleSpellcheck: () => void
  cyclePasteFormatMode: () => void
  pasteAsMarkdownNow: () => void
  toggleMarkdownInline: () => void
}

/** 杂项工具（打印、书签、拼写检查、粘贴模式、Markdown 内联语法）。 */
export function createMiscTools(deps: MiscToolsDeps): RteToolbarTool[] {
  const icon = deps.icon

  return [
    {
      key: 'print',
      label: '打印',
      title: '打开打印预览',
      icon: '🖨',
      iconComp: icon('print'),
      run: () => {
        void deps.openPrintPreview()
      },
    },
    {
      key: 'bookmark',
      label: '书签',
      title: '打开书签列表，也可新建书签',
      icon: '⚓',
      iconComp: icon('link'),
      active: () => deps.isBookmarkActive() || deps.bookmarkPanelOpen(),
      run: deps.toggleBookmarkPanel,
    },
    {
      key: 'spellcheck',
      label: '拼写',
      title: deps.spellcheckEnabled() ? '拼写检查已开启，再点一次关闭' : '拼写检查（用浏览器词典）',
      icon: 'Abc',
      iconComp: icon('note'),
      active: () => deps.spellcheckEnabled(),
      run: deps.toggleSpellcheck,
    },
    {
      key: 'pasteFormat',
      label:
        deps.pasteFormatMode() === 'plain'
          ? '粘贴·纯文本'
          : deps.pasteFormatMode() === 'markdown'
            ? '粘贴·MD'
            : '粘贴·保留',
      title: '再点一次，在保留格式、纯文本和 Markdown 之间切换；选「粘贴·MD」后，之后每次粘贴都会按 Markdown 解析',
      icon: '📋',
      iconComp: icon('import'),
      active: () => deps.pasteFormatMode() !== 'keep',
      run: deps.cyclePasteFormatMode,
    },
    {
      key: 'pasteMarkdown',
      label: '粘贴·MD源',
      title: '读取剪贴板文本，按 Markdown 解析后插入光标处（快捷键 ⌘/Ctrl + ⇧ + M）',
      icon: 'Md',
      iconComp: icon('markdown'),
      run: deps.pasteAsMarkdownNow,
    },
    {
      key: 'markdownInline',
      label: deps.markdownInlineEnabled() ? 'MD语法·开' : 'MD语法·关',
      title: '输入 **粗体**、*斜体*、[文字](地址)、==高亮== 时直接转成富文本；再点一次关闭',
      icon: 'Md',
      iconComp: icon('markdown'),
      active: () => deps.markdownInlineEnabled(),
      run: deps.toggleMarkdownInline,
    },
  ]
}
