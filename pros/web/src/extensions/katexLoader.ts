/**
 * katex 按需加载。
 *
 * 背景：katex 0.19 整包源码约 588 KB，压缩后约 250 KB（另含字体资源）。
 * 原先在 `extensions/math.ts` 里静态 import，会被打进编辑器首屏 chunk，
 * 但绝大多数文档根本没有公式，为用不到的资源付首屏带宽不划算。
 *
 * 做法：改成动态 import，只有文档里真的出现公式（或用户打开公式面板）才下载。
 * 节点视图先显示 TeX 原文，katex 到位后原地替换，不阻塞正文渲染。
 */

type KatexModule = typeof import('katex')

let loader: Promise<KatexModule> | null = null
let loaded: KatexModule | null = null
/** 订阅者：katex 到位时通知一次（用于公式面板预览与节点视图重绘）。 */
const listeners = new Set<() => void>()

function normalize(mod: unknown): KatexModule {
  const m = mod as { default?: KatexModule } & KatexModule
  return (m.default ?? m) as KatexModule
}

function notifyReady() {
  const pending = [...listeners]
  listeners.clear()
  pending.forEach((fn) => {
    try {
      fn()
    } catch {
      /* 订阅者异常不影响其它人 */
    }
  })
}

/**
 * 开始加载（幂等）。返回的 Promise 是同一个实例。
 * 失败时清空 loader，允许后续重试。
 */
export function ensureKatex(): Promise<KatexModule> {
  if (!loader) {
    loader = Promise.all([
      import('katex'),
      // 样式表一并懒加载：没有公式的文档连这 24KB CSS 也不用下载。
      import('katex/dist/katex.min.css'),
    ])
      .then(([mod]) => {
        loaded = normalize(mod)
        notifyReady()
        return loaded
      })
      .catch((err) => {
        loader = null
        throw err
      })
  }
  return loader
}

/** 已加载则返回同步实例，否则 null。 */
export function getKatex(): KatexModule | null {
  return loaded
}

/**
 * katex 到位时回调一次；已经到位则立即同步调用。
 * 本函数**不会**触发加载，调用方需自己决定何时 ensureKatex()。
 */
export function onKatexReady(fn: () => void): void {
  if (loaded) {
    fn()
    return
  }
  listeners.add(fn)
}
