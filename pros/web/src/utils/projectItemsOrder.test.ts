import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import { useSortableSection } from './projectItemsOrder'

// node 环境下没有 DOM，Element Plus 的 Message 会直接报错，这里只关心排序逻辑。
vi.mock('element-plus', () => ({
  ElMessage: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}))

type Item = { id: string; pinned?: boolean; title: string }

function makeItems(): Item[] {
  return [
    { id: 'a', title: '画布一' },
    { id: 'b', title: '画布二', pinned: true },
    { id: 'c', title: '画布三' },
  ]
}

/** 造一个分区：items 是响应式数组，persist 记录落库的顺序。 */
function setup(initial: Item[] = makeItems()) {
  const items = ref<Item[]>(initial)
  const persisted: string[][] = []
  const section = useSortableSection<Item>(
    () => items.value,
    (next) => {
      items.value = next
    },
    async (ids) => {
      persisted.push(ids)
    },
    async () => {
      items.value = makeItems()
    },
  )
  return { items, persisted, section }
}

describe('项目页条目排序', () => {
  it('按固定状态拆成「已固定 / 其它」两段', () => {
    const { section } = setup()
    expect(section.pinnedItems.value.map((item) => item.id)).toEqual(['b'])
    expect(section.otherItems.value.map((item) => item.id)).toEqual(['a', 'c'])
  })

  it('拖拽后按新顺序落库', async () => {
    const { items, persisted, section } = setup()
    const event = {
      preventDefault: () => {},
      dataTransfer: null,
    } as unknown as DragEvent
    section.dragId.value = 'c'
    section.dropTarget.value = { id: 'a', before: true }
    await section.onDrop(event, items.value.find((item) => item.id === 'a')!)
    // 固定项永远排在前面（与服务端 pinned DESC 的口径一致）。
    expect(items.value.map((item) => item.id)).toEqual(['b', 'c', 'a'])
    expect(persisted[0]).toEqual(['b', 'c', 'a'])
  })

  it('固定组与普通组之间不互拖', async () => {
    const { items, persisted, section } = setup()
    const event = {
      preventDefault: () => {},
      dataTransfer: null,
    } as unknown as DragEvent
    section.dragId.value = 'b'
    section.dropTarget.value = { id: 'a', before: true }
    await section.onDrop(event, items.value.find((item) => item.id === 'a')!)
    expect(persisted).toHaveLength(0)
    expect(items.value.map((item) => item.id)).toEqual(['a', 'b', 'c'])
  })

  it('键盘上下移动只在同组内生效', async () => {
    const { items, persisted, section } = setup()
    const event = {
      key: 'ArrowDown',
      preventDefault: () => {},
    } as unknown as KeyboardEvent
    await section.onHandleKeydown(event, items.value.find((item) => item.id === 'a')!)
    expect(items.value.map((item) => item.id)).toEqual(['b', 'c', 'a'])
    expect(persisted[0]).toEqual(['b', 'c', 'a'])
  })

  it('落库失败时回滚到服务端顺序', async () => {
    const items = ref<Item[]>(makeItems())
    const section = useSortableSection<Item>(
      () => items.value,
      (next) => {
        items.value = next
      },
      async () => {
        throw new Error('boom')
      },
      async () => {
        items.value = makeItems()
      },
    )
    const event = {
      preventDefault: () => {},
      dataTransfer: null,
    } as unknown as DragEvent
    section.dragId.value = 'c'
    section.dropTarget.value = { id: 'a', before: true }
    await section.onDrop(event, items.value.find((item) => item.id === 'a')!)
    await nextTick()
    expect(items.value.map((item) => item.id)).toEqual(['a', 'b', 'c'])
  })

  it('拖拽结束会清空拖拽状态', () => {
    const { section } = setup()
    section.dragId.value = 'a'
    section.dropTarget.value = { id: 'c', before: true }
    section.onDragEnd()
    expect(section.dragId.value).toBe('')
    expect(section.dropTarget.value).toBeNull()
  })
})

