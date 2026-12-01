/**
 * 项目页两类条目（画布 / 知识库）的拖拽排序与固定。
 *
 * 抽成独立模块是为了能脱离组件做单测：
 * 视图层只负责交互（拖拽事件、菜单点击），
 * 「怎么分组、怎么重排、怎么落库」这类逻辑放在这里。
 *
 * 排序口径与服务端一致：固定优先 → 手工顺序位 → 最近更新倒序。
 * 拖拽只在同一分组内进行（固定组 / 普通组不互拖）。
 */
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { buildOrderedList, dropBefore, reorderIds } from './projectOrder'
import { friendlyApiMessage } from './apiMessage'

/** 带排序语义的条目最小形状。 */
export type SortItem = { id: string; pinned?: boolean }

/**
 * 创建一个可排序分区。
 *
 * @param getItems 读取当前条目（响应式）
 * @param setItems 写回重排后的条目（响应式）
 * @param persist 落库：传入拖拽后的完整 id 顺序
 * @param reload 落库失败时的回滚来源（重新拉服务端顺序）
 */
export function useSortableSection<T extends SortItem>(
  getItems: () => T[],
  setItems: (items: T[]) => void,
  persist: (ids: string[]) => Promise<unknown>,
  reload: () => Promise<void>,
) {
  const dragId = ref('')
  const dropTarget = ref<{ id: string; before: boolean } | null>(null)

  const pinnedItems = computed(() => getItems().filter((item) => item.pinned))
  const otherItems = computed(() => getItems().filter((item) => !item.pinned))

  function idsOf(items: T[]): string[] {
    return items.map((item) => item.id)
  }

  /** 按新的分组顺序重建列表并落库；失败时回滚到服务端顺序。 */
  async function commit(pinnedIds: string[], otherIds: string[]) {
    const byId = new Map(getItems().map((item) => [item.id, item]))
    const next = buildOrderedList(byId, pinnedIds, otherIds)
    setItems(next as T[])
    try {
      await persist(next.map((item) => item.id))
    } catch (err) {
      ElMessage.error(friendlyApiMessage(err, '排序保存失败'))
      await reload()
    }
  }

  function onDragStart(event: DragEvent, item: T) {
    dragId.value = item.id
    dropTarget.value = null
    if (!event.dataTransfer) return
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', item.id)
    const card = (event.currentTarget as HTMLElement).closest('.pg-card') as HTMLElement | null
    // 拖起来的是小把手，拖影换成整张卡片，用户才知道在拖哪一条。
    if (card && event.dataTransfer.setDragImage) event.dataTransfer.setDragImage(card, 24, 24)
  }

  function onDragOver(event: DragEvent, item: T) {
    if (!dragId.value || dragId.value === item.id) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const before = dropBefore(rect, { x: event.clientX, y: event.clientY })
    if (!dropTarget.value || dropTarget.value.id !== item.id || dropTarget.value.before !== before) {
      dropTarget.value = { id: item.id, before }
    }
  }

  async function onDrop(event: DragEvent, item: T) {
    event.preventDefault()
    const sourceId = dragId.value
    const target = dropTarget.value
    resetDrag()
    if (!sourceId || !target || sourceId === target.id) return
    const source = getItems().find((entry) => entry.id === sourceId)
    if (!source) return
    // 固定组与普通组之间不互拖：跨组会打乱「固定优先」的语义。
    if (!!source.pinned !== !!item.pinned) return
    const group = source.pinned ? pinnedItems.value : otherItems.value
    const ids = reorderIds(idsOf(group), sourceId, item.id, target.before)
    await commit(
      source.pinned ? ids : idsOf(pinnedItems.value),
      source.pinned ? idsOf(otherItems.value) : ids,
    )
  }

  function resetDrag() {
    dragId.value = ''
    dropTarget.value = null
  }

  function onDragEnd() {
    resetDrag()
  }

  /** 键盘排序：把手聚焦后用上下方向键在同组内移动。 */
  async function onHandleKeydown(event: KeyboardEvent, item: T) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    const group = item.pinned ? pinnedItems.value : otherItems.value
    const index = group.findIndex((entry) => entry.id === item.id)
    if (index < 0) return
    const neighbor = group[index + (event.key === 'ArrowUp' ? -1 : 1)]
    if (!neighbor) return
    event.preventDefault()
    const ids = reorderIds(idsOf(group), item.id, neighbor.id, event.key === 'ArrowUp')
    await commit(
      item.pinned ? ids : idsOf(pinnedItems.value),
      item.pinned ? idsOf(otherItems.value) : ids,
    )
  }

  return {
    pinnedItems,
    otherItems,
    dragId,
    dropTarget,
    onDragStart,
    onDragOver,
    onDrop,
    onDragEnd,
    onHandleKeydown,
  }
}

