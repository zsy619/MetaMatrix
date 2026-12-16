// @vitest-environment happy-dom
/** 画布模板注册表：派发顺序、类型判定、空态。 */
import { describe, expect, it } from 'vitest'
import { CANVAS_TEMPLATE_ENTRIES, pickCanvasTemplate } from './canvasRegistry'
import { TEMPLATES, cloneTemplate } from '../../stores/document'

describe('画布模板注册表', () => {
  it('注册表覆盖了全部模板，且 key 不重复', () => {
    expect(CANVAS_TEMPLATE_ENTRIES.length).toBeGreaterThanOrEqual(80)
    const keys = CANVAS_TEMPLATE_ENTRIES.map((entry) => entry.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const entry of CANVAS_TEMPLATE_ENTRIES) {
      expect(entry.component).toBeTruthy()
      expect(typeof entry.match).toBe('function')
    }
  })

  it('按类型派发到对应模板', () => {
    const dual = cloneTemplate('dual-triangle')
    const picked = pickCanvasTemplate(dual)
    expect(picked).not.toBeNull()
    expect(picked!.key).toBe('dualDoc')
  })

  it('human-ai 变体优先于普通 dual（与旧模板顺序一致）', () => {
    const dual = cloneTemplate('dual-triangle')
    expect(pickCanvasTemplate(dual, 'dual-triangle-human-ai')!.key).toBe('dual-triangle-human-ai')
    expect(pickCanvasTemplate(dual, 'dual-triangle')!.key).toBe('dualDoc')
  })

  it('不同模板派发到不同组件', () => {
    const a = pickCanvasTemplate(cloneTemplate('dual-triangle'))
    const b = pickCanvasTemplate(cloneTemplate('swot'))
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(a!.key).not.toBe(b!.key)
    expect(a!.component).not.toBe(b!.component)
  })

  it('每一个模板 id 都能派发到组件（模板全覆盖守门）', () => {
    const ids = Object.keys(TEMPLATES)
    expect(ids.length).toBeGreaterThanOrEqual(40)
    const missed: string[] = []
    for (const id of ids) {
      const doc = cloneTemplate(id as never)
      const picked = pickCanvasTemplate(doc, id)
      if (!picked) missed.push(id)
    }
    expect(missed).toEqual([])
  })

  it('空文档与未知类型返回 null（渲染空态）', () => {
    expect(pickCanvasTemplate(null)).toBeNull()
    expect(pickCanvasTemplate(undefined)).toBeNull()
    expect(pickCanvasTemplate({ type: 'not-a-template' })).toBeNull()
  })
})
