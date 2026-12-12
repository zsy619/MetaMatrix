import { describe, expect, it } from 'vitest'
import {
  deleteKbOfflineSnapshot,
  loadKbOfflineSnapshot,
  saveKbOfflineSnapshot,
  type KbOfflineSnapshot,
  fillKbOfflineCanvasBodies,
  serializeCanvasForOffline,
} from './kbOfflineSnapshot'

/** 极简内存 IDB stub：只覆盖本工具用到的 put/get/delete。 */
function memoryIdb(): IDBFactory {
  const map = new Map<string, KbOfflineSnapshot>()
  const store = {
    put: (v: KbOfflineSnapshot, key: string) => {
      const req = { result: key, error: null, onsuccess: null as null | (() => void), onerror: null as null | (() => void) }
      queueMicrotask(() => {
        map.set(String(key), v)
        req.onsuccess?.()
      })
      return req as unknown as IDBRequest
    },
    get: (key: string) => {
      const req = { result: map.get(String(key)), error: null, onsuccess: null as null | (() => void), onerror: null as null | (() => void) }
      queueMicrotask(() => req.onsuccess?.())
      return req as unknown as IDBRequest
    },
    delete: (key: string) => {
      const req = { result: undefined, error: null, onsuccess: null as null | (() => void), onerror: null as null | (() => void) }
      queueMicrotask(() => {
        map.delete(String(key))
        req.onsuccess?.()
      })
      return req as unknown as IDBRequest
    },
  }
  const db = {
    objectStoreNames: { contains: (n: string) => n === 'snapshots' },
    transaction: () => ({ objectStore: () => store }),
  }
  return {
    open: () => {
      const req = {
        result: db,
        error: null,
        onsuccess: null as null | (() => void),
        onerror: null as null | (() => void),
        onupgradeneeded: null as null | (() => void),
      }
      queueMicrotask(() => req.onsuccess?.())
      return req as unknown as IDBOpenDBRequest
    },
  } as unknown as IDBFactory
}

describe('kbOfflineSnapshot', () => {
  it('saves and loads read-only snapshot', async () => {
    const idb = memoryIdb()
    const snap: KbOfflineSnapshot = {
      spaceId: 's1',
      spaceName: '库',
      savedAt: 1,
      nodes: [{ id: 'n1', title: 'A', nodeType: 'doc', html: '<p>x</p>' }],
    }
    await saveKbOfflineSnapshot(snap, idb)
    const got = await loadKbOfflineSnapshot('s1', idb)
    expect(got?.nodes[0]?.html).toBe('<p>x</p>')
    await deleteKbOfflineSnapshot('s1', idb)
    expect(await loadKbOfflineSnapshot('s1', idb)).toBeUndefined()
  })
})

describe('kbOfflineSnapshot bodies (条 100)', () => {
  it('fills doc bodies, skips canvas and failed fetches', async () => {
    const { fillKbOfflineBodies, kbOfflineHtmlToText } = await import('./kbOfflineSnapshot')
    const nodes: { id: string; title: string; nodeType: string; html?: string }[] = [
      { id: 'a', title: 'A', nodeType: 'doc' },
      { id: 'b', title: 'B', nodeType: 'canvas' },
      { id: 'c', title: 'C', nodeType: 'doc' },
    ]
    const sources = [
      { id: 'a', nodeType: 'doc', documentId: 'da' },
      { id: 'b', nodeType: 'canvas', documentId: 'db' },
      { id: 'c', nodeType: 'doc', documentId: 'dc' },
    ]
    const filled = await fillKbOfflineBodies(nodes, sources, async (docId) => {
      if (docId === 'dc') throw new Error('forbidden')
      return `<p>${docId}</p>`
    })
    expect(filled).toBe(1)
    expect(nodes[0].html).toBe('<p>da</p>')
    expect(nodes[1].html).toBeUndefined()
    expect(nodes[2].html).toBeUndefined()
    expect(kbOfflineHtmlToText('<h1>题</h1><p>甲&amp;乙</p><script>x()</script>')).toBe('题\n甲&乙')
  })
})

describe('kbOfflineSnapshot sheets (条 100)', () => {
  it('serializes sheet fields/rows as TSV text', async () => {
    const { serializeSheetForOffline, fillKbOfflineSheetBodies } = await import('./kbOfflineSnapshot')
    const textBody = serializeSheetForOffline({
      fields: [{ id: 'f1', name: '姓名' }, { id: 'f2', name: '状态' }],
      rows: [
        { id: 'r1', cells: { f1: '甲', f2: '进行中' } },
        { id: 'r2', cells: { f1: '乙', f2: '完成' } },
      ],
    })
    expect(textBody).toContain('姓名\t状态')
    expect(textBody).toContain('甲\t进行中')
    expect(textBody).toContain('乙\t完成')

    const nodes: { id: string; title: string; nodeType: string; html?: string }[] = [
      { id: 's1', title: '表', nodeType: 'sheet' },
      { id: 's2', title: '坏', nodeType: 'sheet' },
      { id: 'd1', title: '文', nodeType: 'doc' },
    ]
    const filled = await fillKbOfflineSheetBodies(
      nodes,
      [
        { id: 's1', nodeType: 'sheet' },
        { id: 's2', nodeType: 'sheet' },
        { id: 'd1', nodeType: 'doc' },
      ],
      async (nodeId) => {
        if (nodeId === 's2') throw new Error('nope')
        return {
          fields: [{ id: 'f1', name: 'A' }],
          rows: [{ id: 'r1', cells: { f1: 'v' } }],
        }
      },
    )
    expect(filled).toBe(1)
    expect(nodes[0].html).toContain('A')
    expect(nodes[0].html).toContain('v')
    expect(nodes[1].html).toBeUndefined()
    expect(nodes[2].html).toBeUndefined()
  })
})


describe('serializeCanvasForOffline / fillKbOfflineCanvasBodies', () => {
  it('extracts known text fields and skips dataURL', () => {
    const text = serializeCanvasForOffline({
      type: 'swot',
      title: '战略画布',
      quadrants: {
        s: { items: [{ id: '1', text: '优势一' }] },
        w: { items: [{ id: '2', text: '短板' }] },
      },
      axes: { x: { leftLabel: '左', rightLabel: '右' } },
      junk: { dataUrl: 'data:image/png;base64,AAAA', color: '#fff' },
    })
    expect(text).toContain('战略画布')
    expect(text).toContain('优势一')
    expect(text).toContain('短板')
    expect(text).toContain('左')
    expect(text).not.toContain('data:image')
  })

  it('fills canvas bodies and skips failures', async () => {
    const nodes: Array<{ id: string; title: string; nodeType: string; html?: string }> = [
      { id: 'c1', title: 'C1', nodeType: 'canvas' },
      { id: 'c2', title: 'C2', nodeType: 'canvas' },
      { id: 'd1', title: 'D1', nodeType: 'doc' },
    ]
    const filled = await fillKbOfflineCanvasBodies(
      nodes,
      [
        { id: 'c1', nodeType: 'canvas', documentId: 'doc-1' },
        { id: 'c2', nodeType: 'canvas', documentId: 'doc-2' },
        { id: 'd1', nodeType: 'doc', documentId: 'doc-3' },
      ],
      async (documentId) => {
        if (documentId === 'doc-2') throw new Error('nope')
        return { title: '画布正文', items: [{ text: '节点文案' }] }
      },
    )
    expect(filled).toBe(1)
    expect(nodes[0].html).toContain('画布正文')
    expect(nodes[0].html).toContain('节点文案')
    expect(nodes[1].html).toBeUndefined()
    expect(nodes[2].html).toBeUndefined()
  })
})


describe('serializeMindmapForOffline / fillKbOfflineMindmapBodies', () => {
  it('serializes nodes/edges and legacy children as indented outline', async () => {
    const { serializeMindmapForOffline, fillKbOfflineMindmapBodies } = await import('./kbOfflineSnapshot')
    const graph = serializeMindmapForOffline({
      title: '中心',
      nodes: [
        { id: 'r', title: '中心' },
        { id: 'a', title: '甲' },
        { id: 'b', title: '乙' },
        { id: 'b1', title: '乙一' },
      ],
      edges: [
        { source: 'r', target: 'a' },
        { source: 'r', target: 'b' },
        { source: 'b', target: 'b1' },
      ],
    })
    expect(graph).toContain('- 中心')
    expect(graph).toContain('  - 甲')
    expect(graph).toContain('  - 乙')
    expect(graph).toContain('    - 乙一')

    const legacy = serializeMindmapForOffline({
      title: '根',
      children: [{ title: '子', children: [{ title: '孙' }] }],
    })
    expect(legacy).toContain('- 根')
    expect(legacy).toContain('  - 子')
    expect(legacy).toContain('    - 孙')

    const nodes: Array<{ id: string; title: string; nodeType: string; html?: string }> = [
      { id: 'm1', title: '图1', nodeType: 'mindmap' },
      { id: 'm2', title: '图2', nodeType: 'mindmap' },
      { id: 'd1', title: '文', nodeType: 'doc' },
    ]
    const filled = await fillKbOfflineMindmapBodies(
      nodes,
      [
        { id: 'm1', nodeType: 'mindmap' },
        { id: 'm2', nodeType: 'mindmap' },
        { id: 'd1', nodeType: 'doc' },
      ],
      async (nodeId) => {
        if (nodeId === 'm2') throw new Error('nope')
        return { title: '主题', children: [{ title: '分支' }] }
      },
    )
    expect(filled).toBe(1)
    expect(nodes[0].html).toContain('- 主题')
    expect(nodes[0].html).toContain('  - 分支')
    expect(nodes[1].html).toBeUndefined()
    expect(nodes[2].html).toBeUndefined()
  })
})

describe('fillKbOfflineAttachments (条 100)', () => {
  it('caches blobs under size limits and keeps metadata when load fails', async () => {
    const {
      fillKbOfflineAttachments,
      listKbOfflineAttachmentNodes,
      readKbOfflineAttachmentFiles,
      isKbOfflineTextAttachment,
    } = await import('./kbOfflineSnapshot')

    expect(isKbOfflineTextAttachment('a.txt', 'text/plain')).toBe(true)
    expect(isKbOfflineTextAttachment('a.png', 'image/png')).toBe(false)
    expect(readKbOfflineAttachmentFiles({
      files: [
        { path: '/media/aaa', name: '说明.txt', mimeType: 'text/plain', size: 12 },
        { path: 'http://x', name: 'bad' },
      ],
    })).toEqual([{ path: '/media/aaa', name: '说明.txt', mime: 'text/plain', size: 12 }])

    const nodes: Array<{
      id: string
      title: string
      nodeType: string
      html?: string
      attachments?: Array<{ path: string; name: string; blob?: Blob; text?: string }>
    }> = [
      { id: 'att1', title: '附件一', nodeType: 'attachment' },
      { id: 'att2', title: '附件二', nodeType: 'attachment' },
      { id: 'doc1', title: '文档', nodeType: 'doc' },
    ]

    const result = await fillKbOfflineAttachments(
      nodes,
      [
        { id: 'att1', nodeType: 'attachment' },
        { id: 'att2', nodeType: 'attachment' },
        { id: 'doc1', nodeType: 'doc' },
      ],
      async (nodeId) => {
        if (nodeId === 'att2') {
          return {
            files: [{ path: '/media/bbb', filename: '大图.bin', mime: 'application/octet-stream', size: 100 }],
          }
        }
        return {
          files: [
            { path: '/media/aaa', name: '说明.txt', mime: 'text/plain', size: 5 },
            { path: '/media/ccc', name: '图.png', mime: 'image/png', size: 4 },
          ],
        }
      },
      async (path, name) => {
        if (path === '/media/bbb') return undefined
        if (path === '/media/ccc') throw new Error('forbidden')
        return { blob: new Blob(['hello'], { type: 'text/plain' }), name, mime: 'text/plain' }
      },
    )

    expect(result.nodes).toBe(2)
    expect(result.files).toBe(3)
    expect(result.cached).toBe(1)
    expect(nodes[0].attachments?.[0]?.blob).toBeTruthy()
    expect(nodes[0].attachments?.[0]?.text).toContain('hello')
    expect(nodes[0].attachments?.[1]?.blob).toBeUndefined()
    expect(nodes[0].attachments?.[1]?.path).toBe('/media/ccc')
    expect(nodes[1].attachments?.[0]?.blob).toBeUndefined()
    expect(nodes[1].attachments?.[0]?.name).toBe('大图.bin')
    expect(nodes[0].html).toContain('说明.txt')

    const listed = listKbOfflineAttachmentNodes(nodes)
    expect(listed).toHaveLength(2)
    expect(listed[0].files[0].cached).toBe(true)
    expect(listed[0].files[1].cached).toBe(false)
  })

  it('skips caching when single file exceeds 8MB', async () => {
    const mod = await import('./kbOfflineSnapshot')
    const { fillKbOfflineAttachments, KB_OFFLINE_MAX_ATTACHMENT_BYTES } = mod
    const nodes: import('./kbOfflineSnapshot').KbOfflineNode[] = [
      { id: 'att1', title: '大', nodeType: 'attachment' },
    ]
    let loadCalls = 0
    await fillKbOfflineAttachments(
      nodes,
      [{ id: 'att1', nodeType: 'attachment' }],
      async () => ({
        files: [{ path: '/media/big', name: 'big.bin', size: KB_OFFLINE_MAX_ATTACHMENT_BYTES + 1 }],
      }),
      async () => {
        loadCalls += 1
        return { blob: new Blob(['x']) }
      },
    )
    expect(loadCalls).toBe(0)
    expect(nodes[0].attachments?.[0]?.blob).toBeUndefined()
  })
})

