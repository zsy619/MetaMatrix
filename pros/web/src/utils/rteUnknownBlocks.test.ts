// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  collectUnknownTypes,
  escapeAttrValue,
  knownDataTypesFromSchema,
  rewriteUnknownBlocks,
  rewriteUnknownBlocksForSchema,
  unknownBlockRaw,
  RTE_UNKNOWN_BLOCK_TYPE,
} from './rteUnknownBlocks'

const known = ['paragraph', 'heading', 'baseEmbed', RTE_UNKNOWN_BLOCK_TYPE]

describe('collectUnknownTypes', () => {
  it('找出当前 schema 不认识的 data-type', () => {
    const html = '<div data-type="baseEmbed"></div><div data-type="zzFuture"></div><p data-type="zzOther"></p>'
    expect(collectUnknownTypes(html, known)).toEqual(['zzFuture', 'zzOther'])
  })

  it('已知类型不算未知', () => {
    expect(collectUnknownTypes('<div data-type="baseEmbed"></div>', known)).toEqual([])
  })
})

describe('rewriteUnknownBlocks', () => {
  it('未知块被换成占位节点，原文存进属性', () => {
    const html = '<p>正文</p><div data-type="zzFuture" data-x="1">未来组件</div>'
    const out = rewriteUnknownBlocks(html, known)
    expect(out.unknownTypes).toEqual(['zzFuture'])
    expect(out.html).not.toContain('data-type="zzFuture"')
    expect(out.html).toContain(`data-type="${RTE_UNKNOWN_BLOCK_TYPE}"`)
    expect(out.html).toContain('data-origin-type="zzFuture"')
    expect(out.html).toContain('data-rte-raw=')
    // 原始 HTML（含原文与原属性）被保留下来
    expect(unknownBlockRaw(out.html)[0]).toContain('未来组件')
  })

  it('已知块与普通段落原样保留', () => {
    const html = '<p>正文</p><div data-type="baseEmbed" data-base-id="b1"></div>'
    const out = rewriteUnknownBlocks(html, known)
    expect(out.unknownTypes).toEqual([])
    expect(out.html).toBe(html)
  })

  it('往返幂等：占位节点不会被二次改写', () => {
    const html = '<div data-type="zzFuture">未来组件</div>'
    const once = rewriteUnknownBlocks(html, known).html
    const twice = rewriteUnknownBlocks(once, known)
    expect(twice.unknownTypes).toEqual([])
    expect(twice.html).toBe(once)
  })

  it('按 schema 节点名判断未知类型', () => {
    const html = '<div data-type="zzFuture"></div><div data-type="paragraphish"></div>'
    const out = rewriteUnknownBlocksForSchema(html, { nodes: { paragraph: {}, paragraphish: {} } })
    expect(out.unknownTypes).toEqual(['zzFuture'])
  })
})

describe('escapeAttrValue', () => {
  it('转义引号与尖括号', () => {
    expect(escapeAttrValue('a"b<c>&d')).toBe('a&quot;b&lt;c&gt;&amp;d')
  })
})

describe('knownDataTypesFromSchema', () => {
  it('收集节点名与 parseDOM 里出现过的 data-type（含 kebab-case）', () => {
    const schema = {
      nodes: {
        echartsBlock: { spec: { parseDOM: [{ tag: 'div[data-type="echarts-block"]' }] } },
        baseEmbed: { spec: { parseDOM: [{ tag: 'div[data-type="baseEmbed"]' }] } },
        paragraph: { spec: { parseDOM: [{ tag: 'p' }] } },
      },
    }
    const known = knownDataTypesFromSchema(schema)
    expect(known.has('echartsBlock')).toBe(true)
    expect(known.has('echarts-block')).toBe(true)
    expect(known.has('baseEmbed')).toBe(true)
  })

  it('kebab-case 的 data-type 不会被误判成未知组件', () => {
    const schema = {
      nodes: { echartsBlock: { spec: { parseDOM: [{ tag: 'div[data-type="echarts-block"]' }] } } },
    }
    const out = rewriteUnknownBlocksForSchema('<div data-type="echarts-block" data-option="{}"></div>', schema)
    expect(out.unknownTypes).toEqual([])
    expect(out.html).toContain('echarts-block')
  })
})
