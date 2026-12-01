import { describe, expect, it, vi } from 'vitest'
import {
  READONLY_TOOLBAR_GROUP_IDS,
  READONLY_TOOL_KEYS,
  TOOLBAR_GROUPS,
  isReadonlyToolVisible,
} from './rteToolbarGroups.ts'
import { useViewMode } from '../components/rte/composables/useViewMode.ts'

/** 只读态工具栏白名单（020）：查看 / 导出 / 页面类按钮。 */
describe('只读态工具栏白名单', () => {
  it('只保留查看 / 文件与导出 / 页面三个分组', () => {
    expect(READONLY_TOOLBAR_GROUP_IDS).toEqual(['view', 'file', 'page'])
    expect(isReadonlyToolVisible('edit', 'bold')).toBe(false)
    expect(isReadonlyToolVisible('style', 'color')).toBe(false)
    expect(isReadonlyToolVisible('insert', 'image')).toBe(false)
  })

  it('查看 / 导出类按钮可见，会改内容的按钮不可见', () => {
    expect(isReadonlyToolVisible('view', 'zoom')).toBe(true)
    expect(isReadonlyToolVisible('view', 'wordStats')).toBe(true)
    expect(isReadonlyToolVisible('file', 'export')).toBe(true)
    expect(isReadonlyToolVisible('file', 'print')).toBe(true)
    // import 会写入文档，只读态不给
    expect(isReadonlyToolVisible('file', 'import')).toBe(false)
    // pageBreak 会插入分页符，只读态不给
    expect(isReadonlyToolVisible('page', 'pageBreak')).toBe(false)
    expect(isReadonlyToolVisible('page', 'pageSetup')).toBe(true)
  })

  it('白名单里的 key 必须都属于这三个分组（防止写错的 key 静默失效）', () => {
    const groupKeys = new Set(
      READONLY_TOOLBAR_GROUP_IDS.flatMap((id) => {
        const group = TOOLBAR_GROUPS.find((g) => g.id === id)
        return group ? [...group.keys] : []
      }),
    )
    for (const key of READONLY_TOOL_KEYS) {
      expect(groupKeys.has(key), `${key} 不在只读分组里`).toBe(true)
    }
  })
})

/** 只读态不能靠「源码模式」或「编辑模式」绕过。 */
describe('只读态视图模式守卫', () => {
  function makeEditor() {
    const setEditable = vi.fn()
    const editor = {
      isDestroyed: false,
      isEditable: true,
      setEditable,
      getHTML: () => '<p>hello</p>',
      isActive: () => false,
      state: { doc: { descendants: () => {} } },
      view: {},
      commands: { setContent: vi.fn(), focus: vi.fn() },
    }
    return { editor, setEditable }
  }

  function makeMode(readOnly: boolean) {
    const { editor, setEditable } = makeEditor()
    const mode = useViewMode({
      editor: { value: editor } as never,
      props: { modelValue: '<p>hello</p>' },
      emit: vi.fn(),
      isImageNodeSelected: () => false,
      syncCodeChrome: vi.fn(),
      formInspectorPinned: { value: false },
      setLastEmitted: vi.fn(),
      readOnly: () => readOnly,
    })
    return { mode, setEditable }
  }

  it('只读态切不到源码模式', () => {
    const { mode } = makeMode(true)
    mode.setViewMode('source')
    expect(mode.viewMode.value).toBe('edit')
  })

  it('只读态即便切到编辑模式，编辑器也不会变成可写', () => {
    const { mode, setEditable } = makeMode(true)
    mode.setViewMode('edit')
    expect(setEditable).not.toHaveBeenCalledWith(true)
  })

  it('只读态切到预览模式时编辑器保持不可写', () => {
    const { mode, setEditable } = makeMode(true)
    mode.setViewMode('preview')
    expect(setEditable).toHaveBeenCalledWith(false)
  })

  it('可编辑态行为不变：能进源码模式，编辑模式放开写权限', () => {
    const { mode, setEditable } = makeMode(false)
    mode.setViewMode('source')
    expect(mode.viewMode.value).toBe('source')
    mode.setViewMode('edit')
    expect(setEditable).toHaveBeenCalledWith(true)
  })
})
