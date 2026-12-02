import { describe, expect, it } from 'vitest'
import {
  EDITOR_FRAME_DEFAULT,
  editorFrameStyleVars,
  normalizeEditorFrame,
  readEditorFrame,
  writeEditorFrame,
} from './rteEditorFrame'

function memory() {
  const bag = new Map<string, string>()
  return {
    getItem: (key: string) => bag.get(key) ?? null,
    setItem: (key: string, value: string) => {
      bag.set(key, value)
    },
  }
}

describe('编辑器边框全局设置', () => {
  it('缺省是现在的蓝色虚线', () => {
    expect(readEditorFrame(null)).toEqual(EDITOR_FRAME_DEFAULT)
    expect(readEditorFrame(memory()).style).toBe('dashed')
  })

  it('坏数据退回默认，合法值会记住', () => {
    const store = memory()
    writeEditorFrame(store, { style: 'dotted', width: '3', color: '#1d2129' })
    expect(readEditorFrame(store)).toEqual({ style: 'dotted', width: '3', color: '#1d2129' })
    writeEditorFrame(store, normalizeEditorFrame({ style: 'wave', width: '9', color: '' }))
    expect(readEditorFrame(store)).toEqual(EDITOR_FRAME_DEFAULT)
  })

  it('无边框时线型写成 none', () => {
    expect(editorFrameStyleVars({ style: 'none', width: '2', color: '#111' })['--rte-frame-style']).toBe('none')
    expect(editorFrameStyleVars(EDITOR_FRAME_DEFAULT)['--rte-frame-width']).toBe('1px')
  })
})
