import { computed, ref, type Ref, type ShallowRef } from 'vue'
import { ElMessage } from 'element-plus'
import type { Editor } from '@tiptap/core'
import {
  collectSuggestionRanges,
  dispatchSuggestionDecision,
  suggestionColor,
  type SuggestionAuthor,
} from '../../../utils/rteSuggestions'
import {
  canApplySuggestionDecision,
  canEnableSuggestionMode,
  shouldTrackAsSuggestion,
} from '../../knowledge/collab/collabReviewPolicy'
import { canEditRange } from '../../../extensions/blockPermissionGuard'

/** 建议模式开关，以及接受 / 拒绝。正文里的标记就是修订本身。 */
export function useSuggestionMode(deps: {
  editor: () => ShallowRef<Editor | undefined>
  author: () => SuggestionAuthor
}) {
  const suggesting = ref(false)

  const writableCtx = () => ({
    editable: deps.editor().value?.isEditable,
  })

  const suggestionEnabled = () =>
    shouldTrackAsSuggestion({ ...writableCtx(), suggestionMode: suggesting.value })

  function toggleSuggesting() {
    if (!suggesting.value && !canEnableSuggestionMode(writableCtx())) {
      suggesting.value = false
      ElMessage.warning('只读或没有编辑权限时不能开启建议模式')
      return
    }
    suggesting.value = !suggesting.value
    ElMessage.success(suggesting.value ? '已进入建议模式。之后的增删会记成修订。' : '已回到直接编辑')
  }


  const suggestionTick = ref(0)
  let rangesDoc: unknown = null
  let bumpTimer: ReturnType<typeof setTimeout> | null = null
  function bump() {
    const doc = deps.editor().value?.state.doc
    // 光标移动不换 doc，不必重扫修订。击键的扫描放到下一拍，先把字画出来。
    if (doc && doc === rangesDoc) return
    if (bumpTimer != null) return
    bumpTimer = setTimeout(() => {
      bumpTimer = null
      suggestionTick.value += 1
    }, 32)
  }

  const suggestionAuthorFilter = ref('')
  /**
   * 修订范围。collectSuggestionRanges 会扫全篇，所以：
   * 光标移动（doc 没换）直接跳过；正文变化延到下一拍再扫，先把字画出来。
   */
  const emptySuggestionRanges: ReturnType<typeof collectSuggestionRanges> = []
  let rangesValue: ReturnType<typeof collectSuggestionRanges> = emptySuggestionRanges
  const suggestionRanges = computed(() => {
    void suggestionTick.value
    const ed = deps.editor().value
    if (!ed) return emptySuggestionRanges
    const doc = ed.state.doc
    if (rangesDoc === doc) return rangesValue
    const next = collectSuggestionRanges(doc)
    // 没有修订时复用同一份空数组，避免每个字都让整页工具栏重绘。
    rangesValue = next.length ? next : emptySuggestionRanges
    rangesDoc = doc
    return rangesValue
  })
  const suggestionAuthors = computed(() => {
    const names = suggestionRanges.value.map((range) => range.authorName).filter(Boolean)
    return [...new Set(names)]
  })

  /** 条 013：批处理分组。同一作者、同一时间窗内的修订归一组，可整组接受/拒绝。 */
  const suggestionGroups = computed(() => {
    const map = new Map<string, { groupId: string; authorId: string; authorName: string; count: number; kind: string }>()
    for (const range of suggestionRanges.value) {
      const groupId = range.groupId || range.id
      if (!groupId) continue
      const prev = map.get(groupId)
      if (prev) {
        prev.count += 1
      } else {
        map.set(groupId, {
          groupId,
          authorId: range.authorId,
          authorName: range.authorName,
          count: 1,
          kind: range.kind,
        })
      }
    }
    return [...map.values()].sort((a, b) => b.count - a.count)
  })
  const visibleSuggestionRanges = computed(() => {
    const list = [...suggestionRanges.value].sort(
      (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0),
    )
    const author = suggestionAuthorFilter.value
    if (!author) return list
    return list.filter((range) => range.authorName === author || range.authorId === author)
  })

  const activeSuggestionId = computed(() => {
    void suggestionTick.value
    const ed = deps.editor().value
    if (!ed) return ''
    const { from } = ed.state.selection
    const hit = suggestionRanges.value.find((range) => from > range.from && from <= range.to)
      || suggestionRanges.value.find((range) => from >= range.from && from < range.to)
    return hit?.id || ''
  })

  function decide(mode: 'accept' | 'reject', id?: string) {
    const ed = deps.editor().value
    if (!ed) return
    if (!canApplySuggestionDecision(writableCtx())) {
      ElMessage.warning('没有编辑权限，不能接受或拒绝修订')
      return
    }
    if (id) {
      // id 可能是单条修订的 id，也可能是批处理分组 id。
      const hits = suggestionRanges.value.filter((range) => range.id === id || range.groupId === id)
      const blocked = hits.find((range) => !canEditRange(ed, range.from, range.to))
      if (blocked) {
        ElMessage.warning('这块是只读的，不能接受或拒绝修订')
        return
      }
    }
    const ok = dispatchSuggestionDecision(ed, mode, id)
    if (!ok) ElMessage.info(id ? '这里没有可处理的修订' : '没有修订')
    bump()
  }

  return {
    suggesting: suggesting as Ref<boolean>,
    suggestionEnabled,
    suggestionAuthor: deps.author,
    suggestionColor,
    toggleSuggesting,
    bumpSuggestions: bump,
    suggestionRanges,
    visibleSuggestionRanges,
    suggestionAuthors,
    suggestionGroups,
    suggestionAuthorFilter,
    activeSuggestionId,
    acceptAllSuggestions: () => decide('accept'),
    rejectAllSuggestions: () => decide('reject'),
    /** 条 013：按批处理分组整组接受/拒绝。 */
    acceptSuggestionGroup: (groupId: string) => decide('accept', groupId),
    rejectSuggestionGroup: (groupId: string) => decide('reject', groupId),
    acceptActiveSuggestion: () => {
      if (activeSuggestionId.value) decide('accept', activeSuggestionId.value)
    },
    rejectActiveSuggestion: () => {
      if (activeSuggestionId.value) decide('reject', activeSuggestionId.value)
    },
  }
}
