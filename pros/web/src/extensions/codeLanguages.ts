/**
 * 代码块语言的按需加载。
 *
 * 背景：`lowlight` 的 `common` 集合（36 种语言）整包静态 import 时，
 * 语言定义约 296 KB 源码会全部进编辑器首屏 chunk —— 而绝大多数文档一个代码块都没有，
 * 或者只用一两种语言。为了用不到的语言付首屏带宽不划算。
 *
 * 做法：
 * 1. 语法定义改成**每种语言一个动态 import**，只有文档里真的出现该语言的代码块时才下载；
 * 2. `lowlight` 实例初始只注册 plaintext，保证同步路径永远有可用的兜底；
 * 3. 语言到位后通过插件 meta 触发一次装饰重建，代码块即时着色。
 *
 * 与低亮实例的兼容性：`lowlight` 自带的 highlight.js 与本项目顶层依赖版本略有差异，
 * 但 v11 的语法定义都是 `(hljs) => Grammar` 的纯函数，跨实例注册安全
 * （vite.config.ts 里把 highlight.js 加进 dedupe，保证只有一份 core）。
 */

/** 支持的语言名（与 lowlight common 集合一致，覆盖常见场景）。 */
export const SUPPORTED_CODE_LANGUAGES = [
  'arduino',
  'bash',
  'c',
  'cpp',
  'csharp',
  'css',
  'diff',
  'go',
  'graphql',
  'ini',
  'java',
  'javascript',
  'json',
  'kotlin',
  'less',
  'lua',
  'makefile',
  'markdown',
  'objectivec',
  'perl',
  'php',
  'php-template',
  'plaintext',
  'python',
  'python-repl',
  'r',
  'ruby',
  'rust',
  'scss',
  'shell',
  'sql',
  'swift',
  'typescript',
  'vbnet',
  'wasm',
  'xml',
  'yaml',
] as const

export type SupportedCodeLanguage = (typeof SUPPORTED_CODE_LANGUAGES)[number]

const SUPPORTED = new Set<string>(SUPPORTED_CODE_LANGUAGES)

/** 该语言是否在本项目的支持清单里（清单外的语言按纯文本处理）。 */
export function isSupportedCodeLanguage(language: string): boolean {
  return SUPPORTED.has((language || '').trim().toLowerCase())
}

/**
 * 注册一种语言的回调。
 * 传回调而不是 lowlight 实例本身：lowlight.register 是重载签名，
 * 直接当类型用会让 TypeScript 报不兼容（见 codeLanguages.test.ts）。
 */
export type RegisterGrammar = (name: string, grammar: unknown) => void

/**
 * 各语言的动态 import 表。
 * 写成静态字面量（而不是 `import.meta.glob` + 变量路径），构建工具才能静态分析出
 * 动态 chunk 边界；每种语言最终是一个独立的懒加载 chunk。
 */
const LOADERS: Record<string, () => Promise<{ default: unknown }>> = {
  arduino: () => import('highlight.js/lib/languages/arduino'),
  bash: () => import('highlight.js/lib/languages/bash'),
  c: () => import('highlight.js/lib/languages/c'),
  cpp: () => import('highlight.js/lib/languages/cpp'),
  csharp: () => import('highlight.js/lib/languages/csharp'),
  css: () => import('highlight.js/lib/languages/css'),
  diff: () => import('highlight.js/lib/languages/diff'),
  go: () => import('highlight.js/lib/languages/go'),
  graphql: () => import('highlight.js/lib/languages/graphql'),
  ini: () => import('highlight.js/lib/languages/ini'),
  java: () => import('highlight.js/lib/languages/java'),
  javascript: () => import('highlight.js/lib/languages/javascript'),
  json: () => import('highlight.js/lib/languages/json'),
  kotlin: () => import('highlight.js/lib/languages/kotlin'),
  less: () => import('highlight.js/lib/languages/less'),
  lua: () => import('highlight.js/lib/languages/lua'),
  makefile: () => import('highlight.js/lib/languages/makefile'),
  markdown: () => import('highlight.js/lib/languages/markdown'),
  objectivec: () => import('highlight.js/lib/languages/objectivec'),
  perl: () => import('highlight.js/lib/languages/perl'),
  php: () => import('highlight.js/lib/languages/php'),
  'php-template': () => import('highlight.js/lib/languages/php-template'),
  python: () => import('highlight.js/lib/languages/python'),
  'python-repl': () => import('highlight.js/lib/languages/python-repl'),
  r: () => import('highlight.js/lib/languages/r'),
  ruby: () => import('highlight.js/lib/languages/ruby'),
  rust: () => import('highlight.js/lib/languages/rust'),
  scss: () => import('highlight.js/lib/languages/scss'),
  shell: () => import('highlight.js/lib/languages/shell'),
  sql: () => import('highlight.js/lib/languages/sql'),
  swift: () => import('highlight.js/lib/languages/swift'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  vbnet: () => import('highlight.js/lib/languages/vbnet'),
  wasm: () => import('highlight.js/lib/languages/wasm'),
  xml: () => import('highlight.js/lib/languages/xml'),
  yaml: () => import('highlight.js/lib/languages/yaml'),
}

/** 已经注册进 lowlight 实例的语言。 */
const registered = new Set<string>()
/** 正在加载中的语言（避免重复请求）。 */
const loading = new Map<string, Promise<void>>()

/**
 * 注册一种语言到 lowlight 实例。
 * 成功时调用 onLoaded（通常是触发一次装饰重建）。
 */
export function registerCodeLanguage(
  language: string,
  register: RegisterGrammar,
  onLoaded?: () => void,
): Promise<void> {
  const name = (language || '').trim().toLowerCase()
  if (!name || registered.has(name)) return Promise.resolve()
  const loader = LOADERS[name]
  if (!loader) return Promise.resolve()

  const existing = loading.get(name)
  if (existing) return existing

  const task = loader()
    .then((mod) => {
      const grammar = (mod as { default?: unknown }).default
      if (!grammar) return
      register(name, grammar)
      registered.add(name)
      onLoaded?.()
    })
    .catch(() => {
      /* 语言包下载失败：保持纯文本显示，不影响编辑 */
    })
    .finally(() => {
      loading.delete(name)
    })
  loading.set(name, task)
  return task
}

/** 该语言是否已经注册（可以立即高亮）。 */
export function isCodeLanguageRegistered(language: string): boolean {
  return registered.has((language || '').trim().toLowerCase())
}

/** 测试用：清空注册表（只影响测试进程）。 */
export function resetRegisteredCodeLanguages(): void {
  registered.clear()
  loading.clear()
}
