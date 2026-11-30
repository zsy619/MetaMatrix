/**
 * 外部内容落到编辑器前的守门员。
 *
 * 编辑器把正文以 HTML 交给父级，父级再把 HTML 回传（回声）；
 * 服务端 / 协同 / 画布状态也可能把一份**更旧的快照**回写进来。
 * 只要这份旧快照被整篇 setContent 写回编辑器，用户刚删掉的内容就会
 * 「原样弹回来」—— 表现和插件抛错回滚一模一样，但根因完全不同。
 *
 * 这里记住最近若干份**已经落到编辑器里**的外部内容：
 * 收到重复的旧快照时直接忽略，绝不覆盖编辑器当前（更新的）内容。
 *
 * 取舍：极少数场景下「父级主动把正文改回某个更早的版本」会被忽略。
 * 版本恢复走的是 `useDocChrome` 里的显式 setContent，不经过本守门员，不受影响。
 */

export type ExternalContentGuard = {
  /** 记录刚交给父级的内容（回声）。 */
  noteEmitted: (html: string) => void
  /** 记录已落到编辑器里的外部内容。 */
  noteApplied: (html: string) => void
  /** 判断这份外部内容是否应该写进编辑器。 */
  shouldApply: (next: string, current: string) => boolean
  /** 清空历史（切换文档 / 切换画布时调用）。 */
  reset: () => void
}

export function normalizeExternalHtml(html: string): string {
  return (html ?? '').replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim()
}

export function createExternalContentGuard(options?: {
  normalize?: (html: string) => string
  historyLimit?: number
}): ExternalContentGuard {
  const normalize = options?.normalize ?? normalizeExternalHtml
  const limit = Math.max(1, options?.historyLimit ?? 8)

  let emittedNorm = ''
  const applied: string[] = []

  const push = (value: string) => {
    const norm = normalize(value)
    if (!norm) return
    const idx = applied.lastIndexOf(norm)
    if (idx >= 0) applied.splice(idx, 1)
    applied.push(norm)
    while (applied.length > limit) applied.shift()
  }

  return {
    noteEmitted(html: string) {
      emittedNorm = normalize(html)
    },
    noteApplied(html: string) {
      push(html)
    },
    shouldApply(next: string, current: string) {
      const nextNorm = normalize(next)
      const currentNorm = normalize(current)
      // 内容没变，不用动编辑器。
      if (nextNorm === currentNorm) return false
      // 父级把我们刚交出去的内容原样送回来（回声），不动编辑器。
      if (emittedNorm && nextNorm === emittedNorm) return false
      // 收到的是**已经落地过的内容**（旧快照）：
      // 要么比最近一次外部内容更旧（服务端 / 协同落后），要么是同一份内容
      // 在用户改过之后又被送回来。两种情况都不能覆盖编辑器当前的内容。
      if (applied.includes(nextNorm)) return false
      return true
    },
    reset() {
      emittedNorm = ''
      applied.length = 0
    },
  }
}
