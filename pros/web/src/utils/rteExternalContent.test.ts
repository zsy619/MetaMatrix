import { describe, expect, it } from 'vitest'
import { createExternalContentGuard } from './rteExternalContent'

describe('createExternalContentGuard', () => {
  it('内容没变时不重复写回编辑器', () => {
    const guard = createExternalContentGuard()
    expect(guard.shouldApply('<p>甲</p>', '<p>甲</p>')).toBe(false)
  })

  it('父级回声（刚交出去的内容）不再写回编辑器', () => {
    const guard = createExternalContentGuard()
    guard.noteEmitted('<p>新内容</p>')
    expect(guard.shouldApply('<p>新内容</p>', '<p>用户改过的</p>')).toBe(false)
  })

  it('旧快照不能覆盖用户刚改过的内容', () => {
    const guard = createExternalContentGuard()
    // 初始正文已经落地
    guard.noteApplied('<p>旧正文</p>')
    // 用户删掉了正文 → 编辑器内容与最近一次外部内容不同
    const current = '<p></p>'
    expect(current).not.toBe('<p>旧正文</p>')
    // 服务端把更早的一份快照送回来
    expect(guard.shouldApply('<p>旧正文</p>', current)).toBe(false)
  })

  it('全新的外部内容正常写回编辑器', () => {
    const guard = createExternalContentGuard()
    guard.noteApplied('<p>旧正文</p>')
    expect(guard.shouldApply('<p>来自服务端的全新正文</p>', '<p>用户改过的</p>')).toBe(true)
  })

  it('编辑器未被用户改动时不会被旧快照规则误伤', () => {
    const guard = createExternalContentGuard()
    guard.noteApplied('<p>旧正文</p>')
    // 与当前内容相同 → 不需要动编辑器
    expect(guard.shouldApply('<p>旧正文</p>', '<p>旧正文</p>')).toBe(false)
    // 全新内容 → 正常回写
    expect(guard.shouldApply('<p>另一份</p>', '<p>旧正文</p>')).toBe(true)
  })

  it('比最近一次外部内容更旧的快照一律不写回', () => {
    const guard = createExternalContentGuard()
    guard.noteApplied('<p>第一版</p>')
    guard.noteApplied('<p>第二版</p>')
    // 第一版已经落后，无论编辑器当前是什么都不该被写回
    expect(guard.shouldApply('<p>第一版</p>', '<p>第二版</p>')).toBe(false)
    expect(guard.shouldApply('<p>第一版</p>', '<p>用户改过的</p>')).toBe(false)
  })

  it('reset 后历史清空', () => {
    const guard = createExternalContentGuard()
    guard.noteApplied('<p>旧正文</p>')
    guard.reset()
    expect(guard.shouldApply('<p>旧正文</p>', '<p>用户改过的</p>')).toBe(true)
  })

  it('历史超出上限后不再识别为旧快照', () => {
    const guard = createExternalContentGuard({ historyLimit: 2 })
    guard.noteApplied('<p>a</p>')
    guard.noteApplied('<p>b</p>')
    guard.noteApplied('<p>c</p>')
    // 'a' 已被挤出历史 → 不再被拦
    expect(guard.shouldApply('<p>a</p>', '<p>用户改过的</p>')).toBe(true)
    // 'c' 仍在历史里 → 拦住
    expect(guard.shouldApply('<p>c</p>', '<p>用户改过的</p>')).toBe(false)
  })
})
