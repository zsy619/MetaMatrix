/**
 * 代码块工具（语言、文件名、行号 / 自动换行开关、复制）。
 *
 * 从 `RichTextEditor.vue` 搬出来的纯编辑器操作块（原本 5103–5215 行）。
 * 行为一个字没改，只是换了个文件住。
 *
 * 依赖注入方式与其它 composable 一致：编辑器实例由调用方传入，
 * 本模块不直接持有它。
 */
import { ref, type Ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { Editor } from '@tiptap/core'
import { RTE_CODE_LANGUAGES } from './codeHighlight'

/** 代码块语言（lowlight）；仅在 codeBlock 内有效 */
export const CODE_LANG_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '纯文本', value: 'plaintext' },
  { label: 'JavaScript', value: 'javascript' },
  { label: 'TypeScript', value: 'typescript' },
  { label: 'JSON', value: 'json' },
  { label: 'HTML', value: 'xml' },
  { label: 'CSS', value: 'css' },
  { label: 'Python', value: 'python' },
  { label: 'Java', value: 'java' },
  { label: 'Go', value: 'go' },
  { label: 'Rust', value: 'rust' },
  { label: 'SQL', value: 'sql' },
  { label: 'Bash', value: 'bash' },
  { label: 'Markdown', value: 'markdown' },
  { label: 'C', value: 'c' },
  { label: 'C++', value: 'cpp' },
].filter((o) => o.value === 'plaintext' || RTE_CODE_LANGUAGES.includes(o.value))

export function useCodeBlockTools(deps: {
  editor: Ref<Editor | undefined>
  /** 播报（无障碍）。 */
  announceRte: (message: string) => void
}) {
  const codeBlockUiTick = ref(0)
  const codeLangOpen = ref(false)

  function currentCodeLanguage(): string {
    const ed = deps.editor.value
    if (!ed || !ed.isActive('codeBlock')) return ''
    const lang = ed.getAttributes('codeBlock')?.language
    return typeof lang === 'string' && lang ? lang : 'plaintext'
  }

  function setCodeLanguage(lang: string) {
    const ed = deps.editor.value
    if (!ed || !ed.isActive('codeBlock')) return
    const next = lang || 'plaintext'
    ed.chain().focus().updateAttributes('codeBlock', { language: next }).run()
  }

  function currentCodeFilename(): string {
    const ed = deps.editor.value
    if (!ed || !ed.isActive('codeBlock')) return ''
    const name = ed.getAttributes('codeBlock')?.filename
    return typeof name === 'string' ? name : ''
  }

  function setCodeFilename(name: string) {
    const ed = deps.editor.value
    if (!ed || !ed.isActive('codeBlock')) return
    ed.chain().focus().updateAttributes('codeBlock', { filename: name.trim().slice(0, 80) }).run()
  }

  function codeBlockFlag(name: 'lineNumbers' | 'wordWrap'): boolean {
    void codeBlockUiTick.value
    const ed = deps.editor.value
    if (!ed || !ed.isActive('codeBlock')) return false
    return ed.getAttributes('codeBlock')?.[name] === true
  }

  function toggleCodeBlockFlag(name: 'lineNumbers' | 'wordWrap') {
    const ed = deps.editor.value
    if (!ed || !ed.isActive('codeBlock')) {
      ElMessage.warning('请先将光标放在代码块内')
      return
    }
    const next = !codeBlockFlag(name)
    ed.chain().focus().updateAttributes('codeBlock', { [name]: next }).run()
    codeBlockUiTick.value += 1
    const label = name === 'lineNumbers' ? '行号' : '自动换行'
    deps.announceRte(next ? `已打开代码${label}` : `已关闭代码${label}`)
  }

  function codeLanguageLabel(lang: string): string {
    const hit = CODE_LANG_OPTIONS.find((o) => o.value === lang)
    return hit?.label || lang || '纯文本'
  }

  function applyCodeLanguage(lang: string) {
    setCodeLanguage(lang)
    codeLangOpen.value = false
    deps.announceRte(`代码语言：${codeLanguageLabel(lang)}`)
  }

  async function copyActiveCodeBlock() {
    const ed = deps.editor.value
    if (!ed || !ed.isActive('codeBlock')) {
      ElMessage.warning('请先将光标放在代码块内')
      return
    }
    const { $from } = ed.state.selection
    let depth = $from.depth
    while (depth > 0 && $from.node(depth).type.name !== 'codeBlock') depth -= 1
    const node = depth > 0 ? $from.node(depth) : null
    const text = node?.textContent ?? ''
    try {
      await navigator.clipboard.writeText(text)
      ElMessage.success('已复制代码')
    } catch {
      ElMessage.error('复制失败，请检查剪贴板权限')
    }
  }

  return {
    CODE_LANG_OPTIONS,
    codeBlockUiTick,
    codeLangOpen,
    currentCodeLanguage,
    setCodeLanguage,
    currentCodeFilename,
    setCodeFilename,
    codeBlockFlag,
    toggleCodeBlockFlag,
    codeLanguageLabel,
    applyCodeLanguage,
    copyActiveCodeBlock,
  }
}
