import { describe, expect, it } from 'vitest'
import {
  estimateStaticSiteBytes,
  staticSiteFiles,
  STATIC_SITE_WARN_BYTES,
  type ExportDoc,
} from './kbExport'
import type { KbState } from './kbHundred'

describe('estimateStaticSiteBytes', () => {
  it('grows with doc html', () => {
    const small = estimateStaticSiteBytes([{ id: '1', title: 'a', html: '<p>x</p>' }])
    const big = estimateStaticSiteBytes([{ id: '1', title: 'a', html: 'x'.repeat(20_000_000) }])
    expect(big).toBeGreaterThan(small)
    expect(STATIC_SITE_WARN_BYTES).toBe(32 * 1024 * 1024)
    expect(big).toBeGreaterThan(STATIC_SITE_WARN_BYTES)
  })

  it('refuses extreme static site builds', () => {
    const docs: ExportDoc[] = [{ id: '1', title: 'huge', html: 'x'.repeat(70_000_000) }]
    const state = { nodes: [], docsById: {} } as unknown as KbState
    expect(() => staticSiteFiles(docs, state, '站点')).toThrow(/体积过大/)
  })
})
