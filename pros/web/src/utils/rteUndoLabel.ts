/**
 * 撤销粒度与撤销文案（清单 #9）。
 *
 现状问题：ProseMirror 的 history 插件按「时间窗」合并撤销步，
 于是会出现两种很别扭的行为：
  - 连续输入一句话，按一次撤销整段全没了（粒度过粗）；
  - 删了一个表格、按一次撤销只恢复了一行（粒度过细）。
 *
 这里给出两条可落地的规则：
  1. **切段**：块类型变化、选区跨块、插入/删除整块 → 结束当前撤销组；
  2. **文案**：给每类事务打一个中文标签，撤销面板/提示里能说清「撤回了什么」。
 *
 本文件只做纯计算（不依赖 DOM），便于单测；真正的 `closeHistory` 调用在
 `extensions/rteUndoGroup.ts` 里。
 */

export type UndoActionKind =
  | 'input' // 纯输入
  | 'delete' // 删除内容
  | 'format' // 仅改样式（加粗、字号、颜色）
  | 'structure' // 改块结构（换块类型、升降级、拆合）
  | 'insert' // 插入块 / 插入媒体
  | 'paste' // 粘贴
  | 'other'

/** 一条事务的最小描述（不直接依赖 ProseMirror 类型，便于测试）。 */
export type UndoTxnLike = {
  /** 是否修改了文档内容（false = 仅选区变化）。 */
  docChanged: boolean
  /** 被删除的节点类型（若整块被删）。 */
  removedType?: string
  /** 被插入的节点类型（若整块被插入）。 */
  addedType?: string
  /** 事务涉及的位置范围。 */
  from?: number
  to?: number
  /** 事务元信息里带的自定义标记。 */
  meta?: Record<string, unknown>
}

/** 分类事务，用于决定撤销文案与合并策略。 */
export function classifyTransaction(tr: UndoTxnLike): UndoActionKind {
  const meta = tr.meta ?? {}
  if (meta.paste === true || meta['rte/paste'] === true) return 'paste'
  if (meta.rteAction === 'format' || meta['rte/action'] === 'format') return 'format'
  if (tr.removedType || tr.addedType) {
    // 块类型变了 = 结构变了；只是同一类型（如 paragraph→paragraph）算插入/删除。
    if (tr.removedType && tr.addedType && tr.removedType !== tr.addedType) return 'structure'
    if (tr.addedType) return 'insert'
    return 'delete'
  }
  if (!tr.docChanged) return 'other'
  if (tr.removedType) return 'delete'
  return 'input'
}

/** 生成中文撤销文案。 */
export function describeUndoAction(tr: UndoTxnLike): string {
  const kind = classifyTransaction(tr)
  switch (kind) {
    case 'paste':
      return '撤销粘贴'
    case 'format':
      return '撤销格式修改'
    case 'structure':
      return '撤销结构调整'
    case 'insert':
      return `撤销插入${blockTypeLabel(tr.addedType)}`
    case 'delete':
      return `撤销删除${blockTypeLabel(tr.removedType)}`
    case 'input':
      return '撤销输入'
    default:
      return '撤销'
  }
}

function blockTypeLabel(type?: string): string {
  if (!type) return ''
  const map: Record<string, string> = {
    paragraph: '段落',
    heading: '标题',
    bulletList: '无序列表',
    orderedList: '有序列表',
    taskList: '任务列表',
    blockquote: '引用',
    codeBlock: '代码块',
    table: '表格',
    image: '图片',
    horizontalRule: '分隔线',
    callout: '提示块',
    toggleBlock: '折叠块',
    columns: '分栏',
    tabsBlock: '标签页',
    echartsBlock: '图表',
    mermaidBlock: '流程图',
    diagramBlock: '图',
    queryBlock: '查询',
    timeline: '时间轴',
    syncBlock: '同步块',
  }
  return map[type] ?? ''
}

/**
 * 是否要结束当前撤销组。
 *
 * 规则（保守）：只有「结构性变化」或「跨块选区」才切段，
 * 纯输入和样式修改保持合并 —— 这正是用户期待的手感：
 * 撤销一次能撤掉整句输入，但不会把删掉的表格拆成很多步。
 */
export function shouldCloseUndoGroup(prev: UndoTxnLike | null, next: UndoTxnLike): boolean {
  if (!prev) return false
  if (!next.docChanged) return false
  const prevKind = classifyTransaction(prev)
  const nextKind = classifyTransaction(next)
  if (nextKind === 'structure') return true
  if (prevKind === 'structure') return true
  if (nextKind === 'paste' || prevKind === 'paste') return true
  if (nextKind === 'insert' && prevKind === 'input') return true
  if (nextKind === 'delete' && prevKind === 'input') return true
  // 跨块操作单独一步。
  if (next.from != null && next.to != null && next.to - next.from > 0) {
    if (prev.from != null && prev.to != null) {
      const prevSpan = prev.to - prev.from
      const nextSpan = next.to - next.from
      if (Math.abs(nextSpan - prevSpan) > 0 && prevSpan === 0 && nextSpan > 0) return true
    }
  }
  return false
}

/**
 * 把撤销步合并成可读的时间线（撤销面板用）。
 * 输入 entries 形如 [{ label, at }]，输出按时间倒序、合并同名相邻项的结果。
 */
export type UndoTimelineEntry = {
  label: string
  at: number
  count: number
}

export function buildUndoTimeline(
  entries: Array<{ label: string; at: number }>,
): UndoTimelineEntry[] {
  const sorted = [...entries].sort((a, b) => b.at - a.at)
  const out: UndoTimelineEntry[] = []
  for (const entry of sorted) {
    const last = out[0]
    if (last && last.label === entry.label) {
      last.count += 1
      continue
    }
    out.push({ label: entry.label, at: entry.at, count: 1 })
  }
  return out
}
