// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  addChild,
  buildTree,
  copySubtree,
  cyclePriority,
  emptyMindmap,
  normalizeMindmapLink,
  setLink,
  duplicateSubtree,
  fromFreeMind,
  fromMarkdown,
  fromOPML,
  indentNode,
  migrateMindmap,
  moveSibling,
  navigateNode,
  nodeNumbers,
  outdentNode,
  pasteSubtree,
  pasteMarkdownAsChildren,
  subtreeToMarkdown,
  presentationOrder,
  presentationStep,
  reparentNode,
  removeNode,
  searchMindmapNodes,
  setNote,
  setPriority,
  toFreeMind,
  toMarkdown,
  toOPML,
  toXMindContent,
  replaceMindmapText,
  type MindmapDoc,
} from './mindmapModel'

const sample = (): MindmapDoc => {
  const doc = migrateMindmap({
    title: '项目',
    children: [{ title: '甲' }, { title: '乙', children: [{ title: '乙一' }] }],
  })
  return doc
}

describe('思维导图模型', () => {
  it('旧数据迁移成节点图', () => {
    const doc = sample()
    expect(doc.nodes).toHaveLength(4)
    expect(doc.edges).toHaveLength(3)
    expect(buildTree(doc)[0].children).toHaveLength(2)
  })

  it('迁移时丢弃指向不存在节点的孤儿边', () => {
    const doc = migrateMindmap({
      title: '项目',
      nodes: [{ id: 'a', title: '甲', type: 'richtext', x: 0, y: 0, width: 170, height: 44 }],
      edges: [{ id: 'e', source: 'a', target: 'ghost', label: '' }],
    })
    expect(doc.nodes).toHaveLength(1)
    expect(doc.edges).toHaveLength(0)
  })

  it('增删子节点与同级', () => {
    const doc = sample()
    const root = doc.nodes[0].id
    const child = addChild(doc, root, '丙')
    expect(child).toBeTruthy()
    expect(doc.nodes).toHaveLength(5)
    removeNode(doc, child!)
    expect(doc.nodes).toHaveLength(4)
  })

  it('删除子树后不留下孤儿边', () => {
    const doc = sample()
    const second = buildTree(doc)[0].children[1].node.id
    const child = addChild(doc, second, '丙')!
    addChild(doc, child, '丁')
    removeNode(doc, second)
    const ids = new Set(doc.nodes.map((node) => node.id))
    expect(doc.edges.every((edge) => ids.has(edge.source) && ids.has(edge.target))).toBe(true)
  })

  it('升级降级与同级换序', () => {
    const doc = sample()
    const tree = buildTree(doc)[0]
    const first = tree.children[0].node.id
    const second = tree.children[1].node.id
    expect(indentNode(doc, second)).toBe(true)
    expect(doc.edges.find((e) => e.target === second)?.source).toBe(first)
    expect(outdentNode(doc, second)).toBe(true)
    expect(doc.edges.find((e) => e.target === second)?.source).toBe(doc.nodes[0].id)
    expect(moveSibling(doc, second, -1)).toBe(true)
    const order = doc.edges.filter((e) => e.source === doc.nodes[0].id).map((e) => e.target)
    expect(order[0]).toBe(second)
  })

  it('Markdown 大纲往返', () => {
    const doc = sample()
    const md = toMarkdown(doc)
    expect(md).toContain('# 项目')
    const back = fromMarkdown(md)
    expect(back.nodes.length).toBe(doc.nodes.length)
    expect(back.edges.length).toBe(doc.edges.length)
  })

  it('FreeMind 与 OPML 往返', () => {
    const doc = sample()
    expect(fromFreeMind(toFreeMind(doc)).nodes.length).toBe(doc.nodes.length)
    expect(fromOPML(toOPML(doc)).nodes.length).toBe(doc.nodes.length)
  })

  it('XMind content.json 结构', () => {
    const content = toXMindContent(sample()) as Array<{ rootTopic: { title: string; children?: { attached: unknown[] } } }>
    expect(content[0].rootTopic.title).toBe('项目')
    expect(content[0].rootTopic.children?.attached.length).toBe(2)
  })

  it('优先级设置与循环', () => {
    const doc = sample()
    const id = doc.nodes[1].id
    expect(setPriority(doc, id, 3)).toBe(3)
    expect(doc.nodes[1].priority).toBe(3)
    expect(cyclePriority(doc, id)).toBe(0)
    expect(cyclePriority(doc, id)).toBe(1)
    expect(setPriority(doc, id, 99)).toBe(3)
    expect(setPriority(doc, id, -5)).toBe(0)
  })

  it('备注写入与清除', () => {
    const doc = sample()
    const id = doc.nodes[1].id
    setNote(doc, id, '  要点  ')
    expect(doc.nodes[1].note).toBe('要点')
    setNote(doc, id, '   ')
    expect(doc.nodes[1].note).toBeUndefined()
  })

  it('兄弟编号按层级递增', () => {
    const doc = sample()
    const tree = buildTree(doc)[0]
    const numbers = nodeNumbers(doc)
    expect(numbers.get(tree.children[0].node.id)).toBe('1')
    expect(numbers.get(tree.children[1].node.id)).toBe('2')
    expect(numbers.get(tree.children[1].children[0].node.id)).toBe('2.1')
    expect(numbers.has(tree.node.id)).toBe(false)
  })

  it('编号跟随同级换序更新', () => {
    const doc = sample()
    const tree = buildTree(doc)[0]
    const first = tree.children[0].node.id
    const second = tree.children[1].node.id
    moveSibling(doc, second, -1)
    const numbers = nodeNumbers(doc)
    expect(numbers.get(second)).toBe('1')
    expect(numbers.get(first)).toBe('2')
  })

  it('演示模式按先序遍历并能前后翻页', () => {
    const doc = sample()
    const order = presentationOrder(doc)
    expect(order).toHaveLength(4)
    expect(order[0]).toBe(doc.nodes[0].id)
    expect(presentationStep(doc, order[0], 'next')).toBe(order[1])
    expect(presentationStep(doc, order[1], 'prev')).toBe(order[0])
    expect(presentationStep(doc, order[1], 'parent')).toBe(doc.nodes[0].id)
    expect(presentationStep(doc, doc.nodes[0].id, 'firstChild')).toBe(order[1])
    expect(presentationStep(doc, order[order.length - 1], 'next')).toBeNull()
  })

  it('方向键在父子与兄弟之间导航', () => {
    const doc = sample()
    const root = doc.nodes[0].id
    const [a, b] = buildTree(doc)[0].children.map((c) => c.node.id)
    const b1 = buildTree(doc)[0].children[1].children[0].node.id
    expect(navigateNode(doc, a, 'parent')).toBe(root)
    expect(navigateNode(doc, a, 'nextSibling')).toBe(b)
    expect(navigateNode(doc, b, 'prevSibling')).toBe(a)
    expect(navigateNode(doc, b, 'firstChild')).toBe(b1)
    expect(navigateNode(doc, b1, 'parent')).toBe(b)
    // 走到头就没有目标
    expect(navigateNode(doc, a, 'prevSibling')).toBeNull()
    expect(navigateNode(doc, b, 'nextSibling')).toBeNull()
    expect(navigateNode(doc, root, 'parent')).toBeNull()
  })

  it('关键词能搜到标题与备注', () => {
    const doc = sample()
    setNote(doc, doc.nodes[1].id, '补充说明')
    expect(searchMindmapNodes(doc, '甲').map((n) => n.id)).toContain(doc.nodes[1].id)
    expect(searchMindmapNodes(doc, '补充').map((n) => n.id)).toContain(doc.nodes[1].id)
    expect(searchMindmapNodes(doc, '')).toHaveLength(0)
  })

  it('复制子树后粘贴出来的是新 id，且挂到目标父节点下', () => {
    const doc = sample()
    const b = buildTree(doc)[0].children[1].node.id
    const clip = copySubtree(doc, b)!
    expect(clip.nodes).toHaveLength(2)
    const pasted = pasteSubtree(doc, clip, doc.nodes[0].id)!
    expect(pasted).not.toBe(b)
    expect(doc.nodes.length).toBe(6)
    const kids = doc.edges.filter((e) => e.source === doc.nodes[0].id).map((e) => e.target)
    expect(kids).toContain(pasted)
  })

  it('复制节点会在同级多出一份', () => {
    const doc = sample()
    const a = buildTree(doc)[0].children[0].node.id
    const copyId = duplicateSubtree(doc, a)!
    expect(copyId).not.toBe(a)
    expect(doc.nodes.length).toBe(5)
  })

  it('换父节点不会成环', () => {
    const doc = sample()
    const a = buildTree(doc)[0].children[0].node.id
    const b = buildTree(doc)[0].children[1].node.id
    const b1 = buildTree(doc)[0].children[1].children[0].node.id
    // 挂到自己的子孙下会成环，必须拒绝
    expect(reparentNode(doc, b, b1)).toBe(false)
    expect(reparentNode(doc, a, a)).toBe(false)
    // 挂到别的分支下是允许的
    expect(reparentNode(doc, b1, a)).toBe(true)
  })
})

describe('节点链接', () => {
  it('补全裸域名，拒绝脚本协议', () => {
    expect(normalizeMindmapLink('example.com/a')).toBe('https://example.com/a')
    expect(normalizeMindmapLink('https://example.com')).toBe('https://example.com')
    expect(normalizeMindmapLink('mailto:a@example.com')).toBe('mailto:a@example.com')
    expect(normalizeMindmapLink('javascript:alert(1)')).toBe('')
  })

  it('保存可用链接，清空时删除字段', () => {
    const doc = emptyMindmap()
    const id = doc.nodes[0]!.id
    expect(setLink(doc, id, 'example.com')).toBe(true)
    expect(doc.nodes[0]!.link).toBe('https://example.com')
    expect(setLink(doc, id, 'javascript:alert(1)')).toBe(false)
    expect(doc.nodes[0]!.link).toBe('https://example.com')
    expect(setLink(doc, id, '')).toBe(true)
    expect(doc.nodes[0]!.link).toBeUndefined()
  })

  it('导出导入保留节点链接', () => {
    const doc = sample()
    const root = doc.nodes[0]!
    const child = buildTree(doc)[0].children[0].node
    root.link = 'https://example.com/root'
    child.link = 'https://example.com/child'
    const md = fromMarkdown(toMarkdown(doc))
    expect(md.nodes[0]!.link).toBe('https://example.com/root')
    expect(md.nodes.find((node) => node.title === '甲')!.link).toBe('https://example.com/child')
    const fm = fromFreeMind(toFreeMind(doc))
    expect(fm.nodes[0]!.link).toBe('https://example.com/root')
    expect(fm.nodes.find((node) => node.title === '甲')!.link).toBe('https://example.com/child')
    const opml = fromOPML(toOPML(doc))
    expect(opml.nodes[0]!.link).toBe('https://example.com/root')
    expect(opml.nodes.find((node) => node.title === '甲')!.link).toBe('https://example.com/child')
    const content = toXMindContent(doc) as Array<{ rootTopic: { href?: string; children?: { attached: Array<{ title: string; href?: string }> } } }>
    expect(content[0]!.rootTopic.href).toBe('https://example.com/root')
    expect(content[0]!.rootTopic.children!.attached.find((item) => item.title === '甲')!.href).toBe('https://example.com/child')
  })

  it('导出导入保留备注和优先级', () => {
    const doc = sample()
    const root = doc.nodes[0]!
    const child = buildTree(doc)[0].children[0].node
    root.note = '根备注'
    root.priority = 3
    child.note = '子备注 <&>'
    child.priority = 1
    const md = fromMarkdown(toMarkdown(doc))
    expect(md.nodes[0]!.note).toBe('根备注')
    expect(md.nodes[0]!.priority).toBe(3)
    expect(md.nodes.find((node) => node.title === '甲')!.note).toBe('子备注 <&>')
    expect(md.nodes.find((node) => node.title === '甲')!.priority).toBe(1)
    const fm = fromFreeMind(toFreeMind(doc))
    expect(fm.nodes[0]!.note).toBe('根备注')
    expect(fm.nodes.find((node) => node.title === '甲')!.note).toBe('子备注 <&>')
    expect(fm.nodes.find((node) => node.title === '甲')!.priority).toBe(1)
    const opml = fromOPML(toOPML(doc))
    expect(opml.nodes[0]!.note).toBe('根备注')
    expect(opml.nodes.find((node) => node.title === '甲')!.note).toBe('子备注 <&>')
    expect(opml.nodes[0]!.priority).toBe(3)
    const content = toXMindContent(doc) as Array<{ rootTopic: { notes?: { plain?: { content?: string } }; markers?: Array<{ markerId?: string }>; children?: { attached: Array<{ title: string; notes?: { plain?: { content?: string } }; markers?: Array<{ markerId?: string }> }> } } }>
    expect(content[0]!.rootTopic.notes?.plain?.content).toBe('根备注')
    expect(content[0]!.rootTopic.markers?.[0]?.markerId).toBe('priority-3')
    const exported = content[0]!.rootTopic.children!.attached.find((item) => item.title === '甲')
    expect(exported?.notes?.plain?.content).toBe('子备注 <&>')
    expect(exported?.markers?.[0]?.markerId).toBe('priority-1')
  })

  it('导出导入保留折叠状态', () => {
    const doc = sample()
    const child = buildTree(doc)[0].children[1].node
    child.collapsed = true
    const md = fromMarkdown(toMarkdown(doc))
    expect(md.nodes.find((node) => node.title === '乙')!.collapsed).toBe(true)
    expect(md.nodes.find((node) => node.title === '乙一')).toBeTruthy()
    const fm = fromFreeMind(toFreeMind(doc))
    expect(fm.nodes.find((node) => node.title === '乙')!.collapsed).toBe(true)
    expect(fm.nodes.find((node) => node.title === '乙一')).toBeTruthy()
    const opml = fromOPML(toOPML(doc))
    expect(opml.nodes.find((node) => node.title === '乙')!.collapsed).toBe(true)
    const content = toXMindContent(doc) as Array<{ rootTopic: { children?: { attached: Array<{ title: string; branch?: string }> } } }>
    expect(content[0]!.rootTopic.children!.attached.find((item) => item.title === '乙')!.branch).toBe('folded')
  })

  it('导出导入保留节点颜色', () => {
    const doc = sample()
    const child = buildTree(doc)[0].children[0].node
    child.color = '#1677ff'
    const md = fromMarkdown(toMarkdown(doc))
    expect(md.nodes.find((node) => node.title === '甲')!.color).toBe('#1677ff')
    const fm = fromFreeMind(toFreeMind(doc))
    expect(fm.nodes.find((node) => node.title === '甲')!.color).toBe('#1677ff')
    const opml = fromOPML(toOPML(doc))
    expect(opml.nodes.find((node) => node.title === '甲')!.color).toBe('#1677ff')
    const content = toXMindContent(doc) as Array<{ rootTopic: { children?: { attached: Array<{ title: string; mmColor?: string }> } } }>
    expect(content[0]!.rootTopic.children!.attached.find((item) => item.title === '甲')!.mmColor).toBe('#1677ff')
  })
})

describe('导图替换', () => {
  it('替换标题和备注，并可只改一个节点', () => {
    const doc = sample()
    const child = buildTree(doc)[0].children[0].node
    child.note = '甲的备注'
    expect(replaceMindmapText(doc, '甲', '丙', child.id)).toBe(1)
    expect(child.title).toBe('丙')
    expect(child.note).toBe('丙的备注')
    const other = buildTree(doc)[0].children[1].node
    other.title = '甲二'
    expect(replaceMindmapText(doc, '甲', '丁')).toBe(1)
    expect(other.title).toBe('丁二')
    expect(child.title).toBe('丙')
  })
})

describe('导图系统剪贴板大纲', () => {
  it('子树写出 Markdown，粘贴后保留标题、备注和子节点', () => {
    const doc = sample()
    const child = buildTree(doc)[0].children[0].node
    child.note = '甲的备注'
    const text = subtreeToMarkdown(doc, child.id)
    expect(text.startsWith('- 甲')).toBe(true)
    const target = buildTree(doc)[0].children[1].node
    const before = doc.nodes.length
    const created = pasteMarkdownAsChildren(doc, target.id, text)
    expect(created).toHaveLength(1)
    expect(doc.nodes.length).toBeGreaterThan(before)
    const pasted = doc.nodes.find((node) => node.id === created[0])!
    expect(pasted.title).toBe('甲')
    expect(pasted.note).toBe('甲的备注')
  })

  it('多行普通文字会分别粘成子节点', () => {
    const doc = sample()
    const root = doc.nodes[0]!
    const created = pasteMarkdownAsChildren(doc, root.id, '外部一\n外部二')
    expect(created).toHaveLength(2)
    expect(doc.nodes.some((node) => node.title === '外部一')).toBe(true)
    expect(doc.nodes.some((node) => node.title === '外部二')).toBe(true)
  })
})
