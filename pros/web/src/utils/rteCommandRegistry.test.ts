import { describe, expect, it } from 'vitest'
import {
  allCommandDefinitions,
  definitionsForScope,
  findDuplicateIds,
  findShortcutConflicts,
  runChainCommand,
  TABLE_COMMAND_DEFS,
  toCommand,
} from './rteCommandRegistry'

describe('rteCommandRegistry', () => {
  it('命令 id 不重复', () => {
    expect(findDuplicateIds()).toEqual([])
  })

  it('默认键位不冲突', () => {
    expect(findShortcutConflicts()).toEqual([])
  })

  it('按宿主筛选：表格命令也在通用命令里', () => {
    const all = definitionsForScope()
    const doc = definitionsForScope('document')
    expect(all.length).toBe(doc.length)
    const sheet = definitionsForScope('sheet')
    expect(sheet.length).toBeGreaterThan(0)
    // 作用域不同的命令才会在筛选后变少
    expect(sheet.length).toBeLessThanOrEqual(all.length)
  })

  it('表格命令覆盖行列增删与合并拆分', () => {
    const ids = TABLE_COMMAND_DEFS.map((def) => def.id)
    for (const id of [
      'rte.table.insert',
      'rte.table.addRowAfter',
      'rte.table.deleteRow',
      'rte.table.addColumnAfter',
      'rte.table.deleteColumn',
      'rte.table.mergeCells',
      'rte.table.splitCell',
    ]) {
      expect(ids).toContain(id)
    }
  })

  it('runChainCommand 走 editor.chain().X().run()', () => {
    const calls: string[] = []
    const editor = {
      chain: () => ({
        toggleBold: (...args: unknown[]) => ({
          run: () => {
            calls.push(`bold:${JSON.stringify(args)}`)
            return true
          },
        }),
      }),
    }
    expect(runChainCommand({ editor, editable: true }, 'toggleBold')).toBe(true)
    expect(calls).toEqual(['bold:[]'])
  })

  it('命令不存在或抛错时返回 false，不影响编辑', () => {
    expect(runChainCommand({ editor: null, editable: false }, 'toggleBold')).toBe(false)
    const broken = {
      chain: () => ({
        toggleBold: () => ({
          run: () => {
            throw new Error('boom')
          },
        }),
      }),
    }
    expect(runChainCommand({ editor: broken, editable: true }, 'toggleBold')).toBe(false)
  })

  it('toCommand 保留 bindable 与快捷键元数据', () => {
    const def = allCommandDefinitions().find((item) => item.id === 'rte.table.addRowAfter')!
    const command = toCommand(def)
    expect(command.id).toBe('rte.table.addRowAfter')
    expect(command.bindable).toBe(true)
    expect(command.group).toBe('表格')
  })

  it('按作用域筛选带 scopes 的命令', () => {
    const defs = [
      { id: 'a', title: '通用', group: '编辑' as const },
      { id: 'b', title: '仅画布', group: '编辑' as const, scopes: ['canvas' as const] },
      { id: 'c', title: '画布与表格', group: '编辑' as const, scopes: ['canvas' as const, 'sheet' as const] },
    ]
    expect(definitionsForScope('canvas', defs).map((d) => d.id)).toEqual(['a', 'b', 'c'])
    expect(definitionsForScope('sheet', defs).map((d) => d.id)).toEqual(['a', 'c'])
    expect(definitionsForScope('document', defs).map((d) => d.id)).toEqual(['a'])
  })

  it('能查出重复的命令 id', () => {
    const defs = [
      { id: 'dup', title: '甲', group: '编辑' as const },
      { id: 'dup', title: '乙', group: '编辑' as const },
      { id: 'ok', title: '丙', group: '编辑' as const },
    ]
    expect(findDuplicateIds(defs)).toEqual(['dup'])
  })

  it('默认键位冲突能被查出', () => {
    const defs = [
      { id: 'a', title: '甲', group: '编辑' as const, shortcut: 'Mod-k' },
      { id: 'b', title: '乙', group: '编辑' as const, shortcut: 'Mod-k' },
    ]
    expect(findShortcutConflicts(defs)).toEqual([
      { shortcut: 'Mod-k', commandIds: ['a', 'b'] },
    ])
  })

  it('没有 run 的定义转成命令后执行不报错', () => {
    const command = toCommand({ id: 'x', title: '空实现', group: '工具' })
    expect(command.run({ editor: null, editable: false })).toBeUndefined()
  })
})
