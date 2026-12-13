// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const webRoot = resolve(here, '../../../..')

function read(rel: string): string {
  return readFileSync(resolve(webRoot, rel), 'utf8')
}

describe('条 013：建议模式相关字段必须透出到 rte 对象', () => {
  const editor = read('src/components/RichTextEditor.vue')

  it('useSuggestionMode 解构出了 suggestionGroups 与整组接受/拒绝', () => {
    expect(editor).toMatch(/suggestionGroups,/)
    expect(editor).toMatch(/acceptSuggestionGroup,/)
    expect(editor).toMatch(/rejectSuggestionGroup,/)
  })

  it('rte 对象（return {...} 里）也透出了这些字段', () => {
    // 找出编辑器组件里 return 给模板的 rte 对象那一段（最后一次出现）。
    const idx = editor.lastIndexOf('suggestionAuthorFilter,')
    expect(idx).toBeGreaterThan(-1)
    const tail = editor.slice(idx, idx + 400)
    expect(tail).toMatch(/suggestionGroups,/)
    expect(tail).toMatch(/acceptSuggestionGroup,/)
    expect(tail).toMatch(/rejectSuggestionGroup,/)
  })

  it('模板里用到的 rte.xxx 在编辑器组件里都有定义', () => {
    const body = read('src/components/rte/RteDocumentBody.vue')
    const used = [...body.matchAll(/rte\.([A-Za-z0-9_]+)/g)].map((m) => m[1]!)
    const unique = [...new Set(used)]
    const missing = unique.filter((name) => !new RegExp(`\\b${name}\\b`).test(editor))
    expect(missing).toEqual([])
  })
})
