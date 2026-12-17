/**
 * 长文分层索引的接线层。
 *
 * 职责：
 * - 正文变了才重建索引（防抖），没变直接复用；
 * - 索引与正文实例解耦，外部拿标题 / 批注 / 块位置都是 O(1) 查表。
 */
import { onBeforeUnmount, shallowRef, watch, type ShallowRef } from 'vue'
import type { Editor } from '@tiptap/core'
import {
  buildDocLayerIndex,
  docLayerSignature,
  emptyDocLayerIndex,
  type DocLayerIndex,
} from '../../../utils/rteDocLayers'

export type DocLayerIndexApi = {
  /** 当前索引。 */
  index: ShallowRef<DocLayerIndex>
  /** 立刻重建（强制）。 */
  rebuild: (force?: boolean) => void
  /** 排一次重建（防抖）。 */
  schedule: () => void
}

export function useDocLayerIndex(
  editor: ShallowRef<Editor | undefined>,
  options: { delay?: number } = {},
): DocLayerIndexApi {
  const index = shallowRef<DocLayerIndex>(emptyDocLayerIndex())
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastSignature = ''
  let unbind: (() => void) | null = null

  function clearTimer() {
    if (timer != null) {
      clearTimeout(timer)
      timer = null
    }
  }

  function rebuild(force = false) {
    const ed = editor.value
    if (!ed || ed.isDestroyed) {
      lastSignature = ''
      index.value = emptyDocLayerIndex()
      return
    }
    const doc = ed.state.doc
    const signature = docLayerSignature(doc)
    if (!force && signature === lastSignature) return
    lastSignature = signature
    index.value = buildDocLayerIndex(doc)
  }

  function schedule() {
    if (timer != null) return
    timer = setTimeout(() => {
      timer = null
      rebuild()
    }, options.delay ?? 200)
  }

  function bind(ed: Editor | undefined) {
    unbind?.()
    unbind = null
    if (!ed) return
    const onUpdate = (payload: { transaction?: { docChanged?: boolean } }) => {
      if (payload?.transaction?.docChanged) schedule()
    }
    ed.on('update', onUpdate)
    unbind = () => {
      ed.off('update', onUpdate)
    }
  }

  watch(
    editor,
    (ed) => {
      bind(ed)
      rebuild(true)
    },
    { immediate: true },
  )

  onBeforeUnmount(() => {
    clearTimer()
    unbind?.()
    unbind = null
  })

  return { index, rebuild, schedule }
}
