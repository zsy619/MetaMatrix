import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'

/**
 * 输入法（IME）组合态保护（清单 #7）。
 *
 * 现状问题：`utils/rteIme.ts` 只挡住了「快捷键」在组字期间的误触发，
 * 但组合态期间按 Enter / Backspace 仍然会走到 ProseMirror 的默认处理：
 * - Enter → 拆块：候选词还没上屏就被切成两段，词被劈开；
 * - Backspace → 删块：候选字的反查输入把上一个块删掉了。
 *
 * 表现是「中文输入到一半，块突然断了 / 内容突然少了一段」。
 *
 * 处理方式：组合态（`view.composing === true` 或 `keyCode === 229`）下
 * 把 Enter / Backspace 吞掉，交给输入法自己处理（上屏 / 反查）。
 * 组合结束后（`compositionend`）恢复正常按键行为。
 */

export const rteImeGuardPluginKey = new PluginKey('rteImeGuard')

/** 组合态下需要吞掉的键。 */
const SWALLOW_KEYS = new Set(['Enter', 'Backspace', 'Delete'])

export type RteImeGuardOptions = {
  /** 是否吞掉组合态下的 Delete（默认吞，避免删掉候选词之外的字符）。 */
  swallowDelete: boolean
}

export const RteImeGuard = Extension.create<RteImeGuardOptions>({
  name: 'rteImeGuard',

  addOptions() {
    return {
      swallowDelete: true,
    }
  },

  addProseMirrorPlugins() {
    const options = (this.options ?? {}) as RteImeGuardOptions
    return [
      new Plugin({
        key: rteImeGuardPluginKey,
        props: {
          handleKeyDown: (view, event) => {
            // view.composing 是权威信号；keyCode 229 是部分浏览器的兜底。
            const composing = view.composing === true || event.keyCode === 229
            if (!composing) return false
            if (!SWALLOW_KEYS.has(event.key)) return false
            if (event.key === 'Delete' && !options.swallowDelete) return false
            // 吞掉：交回给输入法，不让 ProseMirror 处理。
            return true
          },
        },
      }),
    ]
  },
})

/**
 * 判断某个键盘事件是否发生在输入法组字期间。
 * 供工具栏 / 弹窗等非编辑器区域复用（那里拿不到 `view.composing`）。
 */
export function isComposingEvent(event: {
  isComposing?: boolean
  keyCode?: number
}): boolean {
  return event.isComposing === true || event.keyCode === 229
}
