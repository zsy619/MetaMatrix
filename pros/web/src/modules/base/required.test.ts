import { describe, expect, it } from 'vitest'
import { isEmptyFieldValue, missingRequiredFields } from './required'

describe('必填字段', () => {
  it('空文本、空数组算没填，勾选否算已填', () => {
    expect(isEmptyFieldValue('text', '  ')).toBe(true)
    expect(isEmptyFieldValue('multi_select', [])).toBe(true)
    expect(isEmptyFieldValue('checkbox', false)).toBe(false)
    expect(isEmptyFieldValue('number', 0)).toBe(false)
  })

  it('只列出还空着的必填项', () => {
    const missing = missingRequiredFields(
      [
        { id: 'name', name: '名称', type: 'text', required: true },
        { id: 'note', name: '备注', type: 'text' },
        { id: 'done', name: '完成', type: 'checkbox', required: true },
      ],
      { name: '', done: false },
    )
    expect(missing.map((field) => field.name)).toEqual(['名称'])
  })
})
