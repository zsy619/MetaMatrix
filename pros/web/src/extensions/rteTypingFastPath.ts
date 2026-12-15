import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state'
import { AddMarkStep, RemoveMarkStep, ReplaceStep, type Step } from '@tiptap/pm/transform'

/**
 * 打字热路径。
 *
 * 飞书文档的手感来自两件事：组字期间正文不被插件改写，
 * 以及普通击键不触发整篇扫描。结构维护（块 ID、目录、脚注、
 * 图表、图片）只在结构变化、组字结束，或击键正好打在它们关心的块上时才跑。
 *
 * 组字事件顺序各浏览器不一致：Chrome 在 compositionend 之后同步插入正文，
 * Safari 要晚一帧才把字写进 DOM，Firefox 失焦时经常不派发 compositionend。
 * 闸门同时听 composition*、beforeinput 和 keyCode 229。上屏后的补维护晚于
 * ProseMirror 自己的组字收尾，避免冲掉还没落进文档的候选词。
 */

export const RTE_COMPOSITION_FLUSH = 'rteCompositionFlush'
/**
 * 上屏后的补维护要晚于 ProseMirror 自己的 20ms 组字收尾。
 * 早于它派发事务，Safari 还没把候选词写进 DOM，块维护会把刚上屏的字冲掉。
 */
export const COMPOSITION_FLUSH_DELAY_MS = 50
export const rteCompositionGateKey = new PluginKey<CompositionGate>('rteCompositionGate')

const COMPOSITION_INPUT_TYPES = new Set([
  'insertCompositionText',
  'deleteCompositionText',
  'insertFromComposition',
  'deleteByComposition',
])

type CompositionGate = { composing: boolean }

export function editorIsComposing(state: EditorState): boolean {
  return rteCompositionGateKey.getState(state)?.composing === true
}

/** 组字还没上屏：appendTransaction 不得改正文。flush 事务放行，用来补上被推迟的维护。 */
export function compositionMutationBlocked(
  state: EditorState,
  transactions: readonly Transaction[],
): boolean {
  if (transactions.some((tr) => tr.getMeta(RTE_COMPOSITION_FLUSH) === true)) return false
  return editorIsComposing(state)
}

type ForeignStep = {
  jsonID?: string
  from?: number
  to?: number
  slice?: ReplaceStep['slice']
  mark?: { type?: { name?: string } }
}

/**
 * 协同或分包可能带进另一份 prosemirror-transform，instanceof 会失败。
 * jsonID 是步骤的稳定标识，两边都能认。
 */
function foreignStep(step: Step): ForeignStep {
  return step as ForeignStep
}

function replaceFields(step: Step): { from: number; to: number; slice: ReplaceStep['slice'] } | null {
  if (step instanceof ReplaceStep) return step
  const raw = foreignStep(step)
  if (raw.jsonID === 'replace' && typeof raw.from === 'number' && typeof raw.to === 'number' && raw.slice) {
    return { from: raw.from, to: raw.to, slice: raw.slice }
  }
  return null
}

function markFields(step: Step): { from: number; name: string } | null {
  if ((step instanceof AddMarkStep || step instanceof RemoveMarkStep) && step.mark?.type?.name) {
    return { from: step.from, name: step.mark.type.name }
  }
  const raw = foreignStep(step)
  const name = raw.mark?.type?.name
  if ((raw.jsonID === 'addMark' || raw.jsonID === 'removeMark') && typeof raw.from === 'number' && name) {
    return { from: raw.from, name }
  }
  return null
}

function stepFrom(step: Step): number | null {
  return replaceFields(step)?.from ?? markFields(step)?.from ?? null
}

/** 这一步只改文字或行内标记，不拆块、不换块类型。 */
export function stepIsInline(step: Step, doc: PMNode): boolean {
  const mark = markFields(step)
  if (mark) {
    const pos = Math.max(0, Math.min(mark.from, doc.content.size))
    return doc.resolve(pos).parent.isTextblock
  }
  const replace = replaceFields(step)
  if (!replace) return false
  if (replace.from < 0 || replace.to > doc.content.size || replace.from > replace.to) return false
  if (replace.slice.openStart || replace.slice.openEnd) return false
  let insertedBlock = false
  replace.slice.content.forEach((node) => {
    if (node.isBlock) insertedBlock = true
  })
  if (insertedBlock) return false
  const $from = doc.resolve(replace.from)
  if (!$from.parent.isTextblock) return false
  return replace.to <= $from.end()
}

/** 有正文改动，且每一步都是行内编辑。纯选区变化返回 false。 */
export function transactionsAreInlineOnly(transactions: readonly Transaction[]): boolean {
  let sawDocChange = false
  for (const tr of transactions) {
    if (!tr.docChanged) continue
    sawDocChange = true
    for (let index = 0; index < tr.steps.length; index += 1) {
      const step = tr.steps[index]
      const doc = tr.docs[index]
      if (!step || !doc || !stepIsInline(step, doc)) return false
    }
  }
  return sawDocChange
}

function parentChainHas(doc: PMNode, pos: number, names: ReadonlySet<string>): boolean {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)))
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (names.has($pos.node(depth).type.name)) return true
  }
  return false
}

/** 行内编辑落在这些节点里面（含自身）。用于「在标题里打字仍要刷新目录」。 */
export function inlineEditHitsParent(
  transactions: readonly Transaction[],
  parents: readonly string[],
): boolean {
  const names = new Set(parents)
  for (const tr of transactions) {
    if (!tr.docChanged) continue
    for (let index = 0; index < tr.steps.length; index += 1) {
      const step = tr.steps[index]
      const doc = tr.docs[index]
      if (!step || !doc) continue
      const from = stepFrom(step)
      if (from == null) continue
      if (parentChainHas(doc, from, names)) return true
    }
  }
  return false
}

/** 这次行内编辑碰到了某种 mark（删掉脚注、加上修订）。 */
export function inlineEditTouchesMark(
  transactions: readonly Transaction[],
  markType: string,
): boolean {
  for (const tr of transactions) {
    for (let index = 0; index < tr.steps.length; index += 1) {
      const step = tr.steps[index]
      const doc = tr.docs[index]
      if (!step || !doc) continue
      const mark = markFields(step)
      if (mark?.name === markType) return true
      const replace = replaceFields(step)
      if (!replace) continue
      let inserted = false
      replace.slice.content.descendants((node) => {
        if (node.marks.some((item) => item.type.name === markType)) inserted = true
      })
      if (inserted) return true
      if (replace.from < replace.to) {
        let removed = false
        doc.nodesBetween(replace.from, replace.to, (node) => {
          if (node.marks.some((item) => item.type.name === markType)) removed = true
        })
        if (removed) return true
      }
    }
  }
  return false
}

export type StructuralAppendOptions = {
  /** 行内编辑落在这些父节点里时，仍然要跑维护。 */
  unlessParent?: readonly string[]
  /** 行内编辑碰到这种 mark 时，仍然要跑维护。 */
  unlessMark?: string
}

/**
 * appendTransaction 应直接返回 null。
 * 组字中、没有正文变化、或只是普通击键时为 true。
 */
export function structuralAppendBlocked(
  state: EditorState,
  transactions: readonly Transaction[],
  options: StructuralAppendOptions = {},
): boolean {
  const flush = transactions.some((tr) => tr.getMeta(RTE_COMPOSITION_FLUSH) === true)
  if (!flush && editorIsComposing(state)) return true
  const changed = transactions.some((tr) => tr.docChanged)
  if (!changed && !flush) return true
  if (flush) return false
  if (!transactionsAreInlineOnly(transactions)) return false
  if (options.unlessParent?.length && inlineEditHitsParent(transactions, options.unlessParent)) {
    return false
  }
  if (options.unlessMark && inlineEditTouchesMark(transactions, options.unlessMark)) return false
  return true
}

/**
 * 普通击键和没有正文变化的组字收尾，不必整篇扫描。
 * 拆块、粘贴、删块，以及击键正好落在这些节点里，仍然要扫。
 */
export function inlineMaintenanceSkipped(
  state: EditorState,
  transactions: readonly Transaction[],
  parents: readonly string[] = [],
): boolean {
  if (compositionMutationBlocked(state, transactions)) return true
  if (!transactions.some((tr) => tr.docChanged)) return true
  if (!transactionsAreInlineOnly(transactions)) return false
  if (parents.length && inlineEditHitsParent(transactions, parents)) return false
  return true
}

export const RteCompositionGate = Extension.create({
  name: 'rteCompositionGate',

  addProseMirrorPlugins() {
    const gate: CompositionGate = { composing: false }
    return [
      new Plugin({
        key: rteCompositionGateKey,
        state: {
          init: () => gate,
          apply: () => gate,
        },
        view(editorView) {
          const dom = editorView.dom
          let flushTimer: ReturnType<typeof setTimeout> | null = null
          let endedAt = 0

          const clearFlush = () => {
            if (flushTimer == null) return
            clearTimeout(flushTimer)
            flushTimer = null
          }
          const markComposing = () => {
            clearFlush()
            gate.composing = true
          }
          const scheduleFlush = () => {
            gate.composing = false
            endedAt = Date.now()
            clearFlush()
            flushTimer = setTimeout(() => {
              flushTimer = null
              if (editorView.isDestroyed || gate.composing) return
              const tr = editorView.state.tr
                .setMeta(RTE_COMPOSITION_FLUSH, true)
                .setMeta('addToHistory', false)
              editorView.dispatch(tr)
            }, COMPOSITION_FLUSH_DELAY_MS)
          }
          // 上屏确认键在 Safari 上仍是 229，而且发生在 compositionend 之后。
          const justEnded = () => Date.now() - endedAt < 500
          const onBeforeInput = (event: Event) => {
            const input = event as InputEvent
            if (input.isComposing === false) return
            if (justEnded() && input.isComposing !== true) return
            const type = input.inputType || ''
            if (input.isComposing === true || COMPOSITION_INPUT_TYPES.has(type)) markComposing()
          }
          const onKeyDown = (event: Event) => {
            const key = event as KeyboardEvent
            if (!(key.isComposing || key.keyCode === 229)) return
            if (!gate.composing && justEnded()) return
            markComposing()
          }
          const onBlur = () => {
            if (!gate.composing) return
            scheduleFlush()
          }

          dom.addEventListener('compositionstart', markComposing)
          dom.addEventListener('compositionupdate', markComposing)
          dom.addEventListener('compositionend', scheduleFlush)
          dom.addEventListener('beforeinput', onBeforeInput)
          dom.addEventListener('keydown', onKeyDown)
          dom.addEventListener('blur', onBlur)
          return {
            destroy() {
              clearFlush()
              dom.removeEventListener('compositionstart', markComposing)
              dom.removeEventListener('compositionupdate', markComposing)
              dom.removeEventListener('compositionend', scheduleFlush)
              dom.removeEventListener('beforeinput', onBeforeInput)
              dom.removeEventListener('keydown', onKeyDown)
              dom.removeEventListener('blur', onBlur)
            },
          }
        },
      }),
    ]
  },
})
