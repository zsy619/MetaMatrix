import { Extension } from '@tiptap/core'
import { isChangeOrigin } from '@tiptap/extension-collaboration'
import { trackTransaction, type SuggestionAuthor } from '../utils/rteSuggestions'

export type SuggestionModeOptions = {
  enabled: () => boolean
  author: () => SuggestionAuthor
}

/**
 * 建议模式：文本插入和删除改记成修订，不直接改掉原文。
 *
 * 条 013：协同下的远端事务**不能**记成本地修订。
 * 远端 Yjs 变更到达时 y-sync 插件会派发带 `ySyncPluginKey` meta 的事务
 * （isChangeOrigin 为 true），本扩展必须放行，否则会把别人的编辑
 * 记成「我的修订」，再接受/拒绝就等于替别人改稿。
 */
export const SuggestionMode = Extension.create<SuggestionModeOptions>({
  name: 'suggestionMode',

  addOptions() {
    return {
      enabled: () => false,
      author: () => ({ id: 'local', name: '我' }),
    }
  },

  dispatchTransaction({ transaction, next }) {
    const on = this.options.enabled()
    if (!on) {
      next(transaction)
      return
    }
    // 协同远端事务：不是我的修订，原样放过。
    if (isChangeOrigin(transaction)) {
      next(transaction)
      return
    }
    const tracked = trackTransaction(this.editor.state, transaction, this.options.author())
    next(tracked ?? transaction)
  },
})

export default SuggestionMode
