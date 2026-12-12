// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { applyHydratedSheetToBlock, parseHydrateSheet, renderHydrateTableHtml } from './shareDatabaseHydrate'

describe('shareDatabaseHydrate', () => {
  it('parses columns and rows from sheet payload', () => {
    const sheet = parseHydrateSheet({
      columns: ['姓名', '状态'],
      rows: [['甲', '进行中'], ['乙', '完成']],
    })
    expect(sheet.columns).toEqual(['姓名', '状态'])
    expect(sheet.rows).toEqual([['甲', '进行中'], ['乙', '完成']])
  })

  it('renders a table with escaped cells', () => {
    const html = renderHydrateTableHtml({
      columns: ['A<'],
      rows: [['x&y']],
    })
    expect(html).toContain('<th>A&lt;</th>')
    expect(html).toContain('<td>x&amp;y</td>')
  })

  it('applies table into a stripped block element', () => {
    const el = document.createElement('div')
    el.setAttribute('data-type', 'database-block')
    el.setAttribute('data-rows-hidden', '1')
    el.setAttribute('data-sheet-node-id', 'n1')
    el.innerHTML = '<span class="rte-database-block__meta">0 行</span>'
    const sheet = applyHydratedSheetToBlock(el, {
      sheet: { columns: ['列 1'], rows: [['hello']] },
    })
    expect(sheet.rows).toHaveLength(1)
    expect(el.getAttribute('data-rows-hidden')).toBeNull()
    expect(el.dataset.liveHydrated).toBe('1')
    expect(el.querySelector('table')?.textContent).toContain('hello')
    expect(el.querySelector('.rte-database-block__meta')?.textContent).toContain('1 行')
  })

  it('must not write rows back into data-sheet', () => {
    const el = document.createElement('div')
    el.setAttribute('data-type', 'database-block')
    el.setAttribute('data-rows-hidden', '1')
    el.setAttribute('data-sheet', JSON.stringify({ sheet: { columns: ['列 1'], rows: [] } }))
    applyHydratedSheetToBlock(el, { sheet: { columns: ['列 1'], rows: [['secret-row']] } })
    expect(el.querySelector('table')?.textContent).toContain('secret-row')
    expect(el.getAttribute('data-sheet') || '').not.toContain('secret-row')
  })
})
