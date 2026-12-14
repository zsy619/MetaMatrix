import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import {
  defaultInputLatencyProbe,
  type InputLatencyProbe,
} from '../utils/rteInputLatency'

/**
 * 输入延迟埋点扩展（飞书级丝滑的度量）。
 *
 * ## 为什么放在这里
 *
 * 要测「按键 → 文字出现在画面上」，需要两个时间点：
 * - `t0`：按键发生（keydown）；
 * - `t1`：DOM 已经写入并即将被浏览器绘制。
 *
 * ProseMirror 的 `updateStateInner` 顺序是：
 *   1. `docView.update(...)` —— 把新 doc 写进 DOM；
 *   2. `updatePluginViews(prev)` —— 调用各插件 `view.update()`。
 *
 * 所以插件的 `view.update()` 正好落在「DOM 已写、还没画」的缝里，
 * 再往后借一帧 rAF，就拿到「用户能看见」的时刻。
 *
 * ## keydown 为什么用 addEventListener 而不是 handleDOMEvents
 *
 * **踩过的坑**：最初把 keydown 挂在插件的 `props.handleDOMEvents` 上，
 * 真机上测出来 `keydowns = 0` —— 一个按键都没记上，而 `renders = 60` 正常。
 *
 * 原因在 ProseMirror 的 `someProp` 语义：
 * `view.someProp('handleDOMEvents', f)` **只返回第一个匹配到的插件的处理器**，
 * 不会把多个插件的同名 handler 串起来。编辑器里已经有别的插件注册了
 * `handleDOMEvents`（`tocBlock` / `spoiler` / `rteTableCrosshair` 等），
 * 谁排在前面谁的 handler 就独占这个事件类型，后面的永远不会被调用。
 *
 * 所以这里改成在 `view()` 里直接对 `view.dom` 挂 `keydown` 监听：
 * 监听器是**真正挂在 DOM 上的**，不经过 `someProp`，不会被别人抢走。
 * `view.dom` 会随编辑器重建而更换，`view()` 每次都会重新拿到正确的 dom，
 * 销毁时 ProseMirror 会调用 `view.destroy()`，我们在那里解绑。
 *
 * ## 另一个容易踩的坑
 *
 * `view.update()` 在「只改选区」时也会被调用，那时并没有文字落到屏幕上。
 * 若不区分，会把「按键后跟了一次纯选区更新」算成一个偏小的样本，污染中位数。
 * 因此这里只在 doc 真的变了时才配对。
 */

export const inputLatencyPluginKey = new PluginKey('rteInputLatency')

export interface InputLatencyExtensionOptions {
  /** 注入探针（单测用）。 */
  probe?: InputLatencyProbe
}

export const InputLatency = Extension.create<InputLatencyExtensionOptions>({
  name: 'rteInputLatency',

  addOptions() {
    return {}
  },

  addProseMirrorPlugins() {
    const probe = this.options.probe ?? defaultInputLatencyProbe
    return [
      new Plugin({
        key: inputLatencyPluginKey,
        view(editorView) {
          const dom = editorView.dom
          const onKeydown = () => {
            probe.markKeydown()
          }
          // beforeinput 是「输入即将落到文档」的信号。
          // 有些自动化工具只派发 input、不派发 keydown，这时用它兜底，
          // 否则会一个样本都采不到（实测踩过：keydowns 恒为 0）。
          const onBeforeInput = () => {
            probe.markInput()
          }
          // 直接挂在编辑器 DOM 上，绕开 ProseMirror 的 someProp「独占」语义。
          dom.addEventListener('keydown', onKeydown)
          dom.addEventListener('beforeinput', onBeforeInput)
          return {
            update(view, prevState) {
              // 只有正文真的变了，才算「这一下有文字落到屏幕上」。
              if (view.state.doc === prevState.doc) return
              probe.markDomRendered()
            },
            destroy() {
              dom.removeEventListener('keydown', onKeydown)
              dom.removeEventListener('beforeinput', onBeforeInput)
              probe.dispose()
            },
          }
        },
      }),
    ]
  },
})

export default InputLatency
