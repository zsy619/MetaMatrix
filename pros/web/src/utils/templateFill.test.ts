import { describe, expect, it } from 'vitest'
import { fillTemplatePlaceholders, findTemplatePlaceholders, hasTemplatePlaceholders } from './templateFill'

describe('占位符检测', () => {
  it('找出正文里还留着的占位符', () => {
    expect(findTemplatePlaceholders('日期{日期} 作者{作者}')).toEqual(['{日期}', '{作者}'])
    expect(findTemplatePlaceholders('标题{标题} 负责人{负责人}')).toEqual(['{标题}', '{负责人}'])
  })

  it('没有占位符时返回空数组', () => {
    expect(findTemplatePlaceholders('正文已经写好了 2026-12-02')).toEqual([])
    expect(hasTemplatePlaceholders('正文已经写好了')).toBe(false)
    expect(hasTemplatePlaceholders('')).toBe(false)
  })

  it('填过之后就不再算作待填', () => {
    const filled = fillTemplatePlaceholders('日期{日期}', { date: '2026-12-02' })
    expect(hasTemplatePlaceholders(filled)).toBe(false)
  })
})
