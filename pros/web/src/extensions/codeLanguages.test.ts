// @vitest-environment happy-dom
/**
 * 代码语言的按需加载。
 *
 * 要点：
 * 1. 只加载白名单内的语言；
 * 2. 同一种语言并发请求只下载一次；
 * 3. 加载失败不抛错（保持纯文本显示）；
 * 4. 加载成功后触发一次回调（用于重建高亮装饰）。
 */
import { afterEach, describe, expect, it } from 'vitest'
import {
  isSupportedCodeLanguage,
  registerCodeLanguage,
  resetRegisteredCodeLanguages,
  SUPPORTED_CODE_LANGUAGES,
} from './codeLanguages'

afterEach(() => {
  resetRegisteredCodeLanguages()
})

describe('代码语言清单', () => {
  it('包含编辑器下拉里用到的常见语言', () => {
    for (const lang of ['plaintext', 'javascript', 'typescript', 'json', 'xml', 'css', 'python', 'java', 'go', 'rust', 'sql', 'bash', 'markdown', 'c', 'cpp']) {
      expect(isSupportedCodeLanguage(lang)).toBe(true)
    }
  })

  it('白名单外的语言不算支持', () => {
    expect(isSupportedCodeLanguage('brainfuck')).toBe(false)
    expect(isSupportedCodeLanguage('')).toBe(false)
    expect(isSupportedCodeLanguage('  ')).toBe(false)
  })

  it('大小写与空白不敏感', () => {
    expect(isSupportedCodeLanguage('JavaScript')).toBe(true)
    expect(isSupportedCodeLanguage('  python  ')).toBe(true)
  })

  it('清单里没有重复项', () => {
    expect(new Set(SUPPORTED_CODE_LANGUAGES).size).toBe(SUPPORTED_CODE_LANGUAGES.length)
  })
})

describe('按需注册', () => {
  it('注册成功后回调一次，且语法函数被交给 lowlight', async () => {
    const registered: Array<[string, unknown]> = []
    let called = 0
    await registerCodeLanguage('javascript', (name, grammar) => {
      registered.push([name, grammar])
    }, () => {
      called += 1
    })
    expect(registered.length).toBe(1)
    expect(registered[0][0]).toBe('javascript')
    expect(typeof registered[0][1]).toBe('function')
    expect(called).toBe(1)
  })

  it('重复注册同一种语言不会重复回调', async () => {
    let called = 0
    const reg = (_name: string, _grammar: unknown) => undefined
    await registerCodeLanguage('python', reg, () => {
      called += 1
    })
    await registerCodeLanguage('python', reg, () => {
      called += 1
    })
    expect(called).toBe(1)
  })

  it('白名单外的语言直接跳过，不报错', async () => {
    let called = 0
    await registerCodeLanguage('not-a-language', () => undefined, () => {
      called += 1
    })
    expect(called).toBe(0)
  })

  it('plaintext 不触发下载（实例里已经注册）', async () => {
    let called = 0
    await registerCodeLanguage('plaintext', () => undefined, () => {
      called += 1
    })
    expect(called).toBe(0)
  })
})
