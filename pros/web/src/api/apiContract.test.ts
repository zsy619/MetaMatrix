/**
 * 前后端接口契约测试（清单 v6 #94）。
 *
 * 做法：
 * 1. 解析后端路由注册文件 `pros/api/cmd/server/main.go`，还原出「方法 + 完整路径」；
 * 2. 解析前端 `src/api/*.ts` 里对 `apiRequest / httpGet / httpPost …` 的调用，取第一个参数里的路径；
 * 3. 路径归一化（`:param` 与 `${param}` 都记作 `{}`，查询串变量丢弃），然后逐条比对。
 *
 * 目的：前端调了后端没注册（或写错）的接口时，这里直接红，
 * 而不是等到线上 404。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../../..')
const backendMain = join(repoRoot, 'api/cmd/server/main.go')
const apiDir = here

/** 后端路由清单：路径 → 方法集合。 */
function backendRoutes(): Map<string, Set<string>> {
  const src = readFileSync(backendMain, 'utf8')
  const prefixes = new Map<string, string>([['h', '']])
  for (const m of src.matchAll(/(\w+)\s*:?=\s*h\.Group\("([^"]*)"/g)) {
    prefixes.set(m[1]!, m[2]!)
  }
  const routes = new Map<string, Set<string>>()
  for (const m of src.matchAll(/(\w+)\.(GET|POST|PUT|DELETE|PATCH)\("([^"]*)"/g)) {
    const prefix = prefixes.get(m[1]!) ?? m[1]!
    const full = `${prefix}${m[3]!}`
    const key = full.replace(/\/:[\w]+/g, '/{}')
    const set = routes.get(key) ?? new Set<string>()
    set.add(m[2]!)
    routes.set(key, set)
  }
  return routes
}

/** 表达式变量：查询串构造变量一律丢弃，其余记作路径参数。 */
const QUERY_VARS = /^(q|qs|qp|query|queries|params|searchParams|search|suffix|extra)\b/

/** 归一化路径：去 `/api` 前缀、`:param` 与 `${param}` 都记 `{}`。 */
function normalizePath(raw: string): string {
  let path = raw.trim()
  if (path.startsWith('/api/')) path = path.slice(4)
  const q = path.indexOf('?')
  if (q >= 0) path = path.slice(0, q)
  return path.replace(/\/:[\w]+/g, '/{}').replace(/\/+$/, '') || '/'
}

/**
 * 取一次调用的第一个参数（字符串字面量或模板字符串）。
 * 模板字符串里可能嵌套模板（`${qs ? `?${qs}` : ''}`），需要按括号配对扫描。
 */
function firstArgument(source: string, openIndex: number): string | null {
  let i = openIndex
  let out = ''
  const readTemplate = (): string => {
    // 当前位于反引号之后
    let text = ''
    let depth = 0
    while (i < source.length) {
      const ch = source[i]!
      if (ch === '\\') {
        text += source[i + 1] ?? ''
        i += 2
        continue
      }
      if (ch === '`') {
        i += 1
        return text
      }
      if (ch === '$' && source[i + 1] === '{') {
        depth += 1
        i += 2
        let expr = ''
        while (i < source.length && depth > 0) {
          const c = source[i]!
          if (c === '{') depth += 1
          else if (c === '}') {
            depth -= 1
            if (depth === 0) {
              i += 1
              break
            }
          } else if (c === '`') {
            // 嵌套模板：整段跳过，只保留「是否查询串变量」的判断
            expr += '`'
            i += 1
            while (i < source.length && source[i] !== '`') i += 1
            i += 1
            continue
          }
          expr += c
          i += 1
        }
        text += QUERY_VARS.test(expr.trim()) ? '' : '{}'
        continue
      }
      text += ch
      i += 1
    }
    return text
  }
  const readQuoted = (quote: string): string => {
    let text = ''
    i += 1
    while (i < source.length) {
      const ch = source[i]!
      if (ch === '\\') {
        text += source[i + 1] ?? ''
        i += 2
        continue
      }
      if (ch === quote) {
        i += 1
        return text
      }
      text += ch
      i += 1
    }
    return text
  }
  while (i < source.length && /\s/.test(source[i]!)) i += 1
  const ch = source[i]
  if (ch === '`') {
    i += 1
    out = readTemplate()
  } else if (ch === "'" || ch === '"') {
    out = readQuoted(ch)
  } else {
    return null
  }
  return out
}

type FrontCall = { file: string; method: string; path: string }

function frontendCalls(): FrontCall[] {
  const calls: FrontCall[] = []
  const files = readdirSync(apiDir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  const helpers = ['apiRequest', 'httpGet', 'httpPost', 'httpPut', 'httpDelete', 'httpPatch']
  for (const file of files) {
    const src = readFileSync(join(apiDir, file), 'utf8')
    for (const helper of helpers) {
      let idx = src.indexOf(`${helper}<`)
      let plain = src.indexOf(`${helper}(`)
      while (idx !== -1 || plain !== -1) {
        const useGeneric = idx !== -1 && (plain === -1 || idx < plain)
        const start = useGeneric ? idx + helper.length + 1 : plain + helper.length
        const open = src.indexOf('(', start)
        if (open === -1) break
        const raw = firstArgument(src, open + 1)
        if (raw && raw.startsWith('/')) {
          const after = src.slice(open + 1)
          const methodMatch = after.slice(0, 400).match(/method:\s*'([A-Z]+)'/)
          calls.push({
            file,
            method: methodMatch?.[1] ?? 'GET',
            path: normalizePath(raw),
          })
        }
        if (useGeneric) idx = src.indexOf(`${helper}<`, open)
        else plain = src.indexOf(`${helper}(`, open)
      }
    }
  }
  return calls
}

describe('前后端接口契约', () => {
  const routes = backendRoutes()
  const calls = frontendCalls()

  function missingPaths(list: FrontCall[]): string[] {
    const out: string[] = []
    for (const call of list) {
      if (!routes.has(call.path)) out.push(`${call.file}: ${call.path}`)
    }
    return [...new Set(out)]
  }

  it('能解析出后端路由与前端调用', () => {
    expect(routes.size).toBeGreaterThan(100)
    expect(calls.length).toBeGreaterThan(50)
  })

  it('前端调用的路径在后端都有注册', () => {
    const missing = missingPaths(calls)
    expect(missing, missing.join('\n')).toEqual([])
  })

  it('反向验证：路径漂移会被抓出来', () => {
    // 造一个后端没注册过的路径，检测器必须报出来（证明这条断言不是空跑）。
    const fake: FrontCall[] = [{ file: 'fake.ts', method: 'GET', path: '/projects/{}/knowledge/漂移了' }]
    expect(missingPaths(fake)).toEqual(['fake.ts: /projects/{}/knowledge/漂移了'])
  })
})
