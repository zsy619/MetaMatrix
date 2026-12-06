/**
 * 编辑器命令注册表（清单 v6 #1）。
 *
 * 之前命令表写死在 `useRteCommandLayer` 里：只有文档编辑器能用，
 * 画布块 / 多维表格 / 画布内编辑器想用同一套命令与键位时只能复制一份，
 * 于是「加一个命令要改多处」「某个宿主漏了命令」的问题又回来了。
 *
 * 这里把命令表抽成**独立、声明式、可按宿主筛选**的注册表：
 * - 定义只写一份，带作用域（document / canvas / sheet）；
 * - 表格命令与文档命令放在同一张表里，键位统一由快捷键面板管理；
 * - 宿主用 `definitionsForScope(scope)` 拿到自己能用的那批。
 */
import type { RteCommand, RteCommandContext, RteCommandGroup } from './rteCommandBus'

/** 命令适用的宿主。`undefined` 表示通用。 */
export type RteCommandScope = 'document' | 'canvas' | 'sheet'

export type RteCommandDefinition = {
  id: string
  title: string
  group: RteCommandGroup
  /** 默认键位，形如 'Mod-Alt-t'。 */
  shortcut?: string
  keywords?: string[]
  /** 由命令层独占键位（⌘J 这类新键位）。 */
  ownsShortcut?: boolean
  /** 可在快捷键面板改键位；默认键位为空时也允许用户自己绑。 */
  bindable?: boolean
  /** 适用宿主；不填表示所有宿主通用。 */
  scopes?: RteCommandScope[]
  enabled?: (ctx: RteCommandContext) => boolean
  run?: (ctx: RteCommandContext) => boolean | void | Promise<boolean | void>
}

/**
 * 执行一条 TipTap 命令。
 *
 * TipTap v3 的 `editor.commands.X()` 直接返回 boolean，链式必须走 `editor.chain().X().run()`，
 * 所以命令表统一走 chain 一条路径；命令不存在时返回 false（不抛错）。
 */
export function runChainCommand(
  ctx: RteCommandContext,
  name: string,
  ...args: unknown[]
): boolean {
  const editor = ctx?.editor as
    | { chain?: () => Record<string, (...a: unknown[]) => { run: () => boolean }> }
    | null
    | undefined
  const chain = editor?.chain?.()
  const fn = chain?.[name]
  if (typeof fn !== 'function') return false
  try {
    return fn.apply(chain, args).run()
  } catch {
    return false
  }
}

function chainCommand(
  id: string,
  title: string,
  group: RteCommandGroup,
  chainName: string,
  options: { shortcut?: string; keywords?: string[]; args?: unknown[]; scopes?: RteCommandScope[] } = {},
): RteCommandDefinition {
  return {
    id,
    title,
    group,
    shortcut: options.shortcut,
    keywords: options.keywords,
    scopes: options.scopes,
    bindable: true,
    run: (ctx) => runChainCommand(ctx, chainName, ...(options.args ?? [])),
  }
}

/** 文档 / 画布通用的编辑与插入命令。 */
export const EDITOR_COMMAND_DEFS: RteCommandDefinition[] = [
  chainCommand('rte.bold', '加粗', '编辑', 'toggleBold', { shortcut: 'Mod-b', keywords: ['粗体', 'bold'] }),
  chainCommand('rte.italic', '斜体', '编辑', 'toggleItalic', { shortcut: 'Mod-i', keywords: ['italic'] }),
  chainCommand('rte.underline', '下划线', '编辑', 'toggleUnderline', { shortcut: 'Mod-u', keywords: ['underline'] }),
  chainCommand('rte.strike', '删除线', '编辑', 'toggleStrike', { shortcut: 'Mod-Shift-x', keywords: ['strike'] }),
  chainCommand('rte.code', '行内代码', '编辑', 'toggleCode', { shortcut: 'Mod-e', keywords: ['code'] }),
  chainCommand('rte.h1', '标题 1', '插入', 'toggleHeading', { keywords: ['heading'], args: [{ level: 1 }] }),
  chainCommand('rte.h2', '标题 2', '插入', 'toggleHeading', { keywords: ['heading'], args: [{ level: 2 }] }),
  chainCommand('rte.h3', '标题 3', '插入', 'toggleHeading', { keywords: ['heading'], args: [{ level: 3 }] }),
  chainCommand('rte.bulletList', '无序列表', '插入', 'toggleBulletList', { shortcut: 'Mod-Shift-8', keywords: ['list'] }),
  chainCommand('rte.orderedList', '有序列表', '插入', 'toggleOrderedList', { shortcut: 'Mod-Shift-7', keywords: ['list'] }),
  chainCommand('rte.taskList', '任务列表', '插入', 'toggleTaskList', { keywords: ['task', 'todo'] }),
  chainCommand('rte.blockquote', '引用', '插入', 'toggleBlockquote', { keywords: ['quote'] }),
  chainCommand('rte.codeBlock', '代码块', '插入', 'toggleCodeBlock', { shortcut: 'Mod-Alt-c', keywords: ['code'] }),
  chainCommand('rte.horizontalRule', '分隔线', '插入', 'setHorizontalRule', { keywords: ['hr', 'divider'] }),
  chainCommand('rte.undo', '撤销', '编辑', 'undo', { shortcut: 'Mod-z', keywords: ['undo'] }),
  chainCommand('rte.redo', '重做', '编辑', 'redo', { shortcut: 'Mod-Shift-z', keywords: ['redo'] }),
]

/** 表格命令：文档正文表格、表格块、多维表格单元格编辑共用同一批。 */
export const TABLE_COMMAND_DEFS: RteCommandDefinition[] = [
  chainCommand('rte.table.insert', '插入表格', '插入', 'insertTable', {
    shortcut: 'Mod-Alt-t',
    keywords: ['table', '表格'],
    args: [{ rows: 3, cols: 3, withHeaderRow: true }],
  }),
  chainCommand('rte.table.addRowBefore', '在上方插入行', '表格', 'addRowBefore', { keywords: ['table', 'row'] }),
  chainCommand('rte.table.addRowAfter', '在下方插入行', '表格', 'addRowAfter', { keywords: ['table', 'row'] }),
  chainCommand('rte.table.deleteRow', '删除当前行', '表格', 'deleteRow', { keywords: ['table', 'row'] }),
  chainCommand('rte.table.addColumnBefore', '在左侧插入列', '表格', 'addColumnBefore', { keywords: ['table', 'column'] }),
  chainCommand('rte.table.addColumnAfter', '在右侧插入列', '表格', 'addColumnAfter', { keywords: ['table', 'column'] }),
  chainCommand('rte.table.deleteColumn', '删除当前列', '表格', 'deleteColumn', { keywords: ['table', 'column'] }),
  chainCommand('rte.table.deleteTable', '删除表格', '表格', 'deleteTable', { keywords: ['table'] }),
  chainCommand('rte.table.mergeCells', '合并单元格', '表格', 'mergeCells', { keywords: ['table', 'merge', '合并'] }),
  chainCommand('rte.table.splitCell', '拆分单元格', '表格', 'splitCell', { keywords: ['table', 'split', '拆分'] }),
  chainCommand('rte.table.toggleHeaderRow', '切换表头行', '表格', 'toggleHeaderRow', { keywords: ['table', 'header'] }),
  chainCommand('rte.table.toggleHeaderColumn', '切换表头列', '表格', 'toggleHeaderColumn', { keywords: ['table', 'header'] }),
]

/** 全部定义（注册表唯一事实源）。 */
export function allCommandDefinitions(): RteCommandDefinition[] {
  return [...EDITOR_COMMAND_DEFS, ...TABLE_COMMAND_DEFS]
}

/** 按宿主筛选；`scope` 为空表示全部。 */
export function definitionsForScope(
  scope?: RteCommandScope,
  defs: RteCommandDefinition[] = allCommandDefinitions(),
): RteCommandDefinition[] {
  if (!scope) return defs
  return defs.filter((def) => !def.scopes || def.scopes.includes(scope))
}

/** 注册表里的 id 冲突（同一 id 出现两次）——用于自检。 */
export function findDuplicateIds(defs: RteCommandDefinition[] = allCommandDefinitions()): string[] {
  const seen = new Set<string>()
  const dup = new Set<string>()
  for (const def of defs) {
    if (seen.has(def.id)) dup.add(def.id)
    seen.add(def.id)
  }
  return [...dup]
}

/** 默认键位冲突（同一条键位被两个命令占用）。 */
export function findShortcutConflicts(
  defs: RteCommandDefinition[] = allCommandDefinitions(),
): { shortcut: string; commandIds: string[] }[] {
  const byShortcut = new Map<string, string[]>()
  for (const def of defs) {
    if (!def.shortcut) continue
    const list = byShortcut.get(def.shortcut) ?? []
    list.push(def.id)
    byShortcut.set(def.shortcut, list)
  }
  return [...byShortcut.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([shortcut, ids]) => ({ shortcut, commandIds: ids }))
}

/** 把定义转成命令总线上可注册的命令。 */
export function toCommand(def: RteCommandDefinition): RteCommand {
  return {
    id: def.id,
    title: def.title,
    group: def.group,
    keywords: def.keywords,
    shortcut: def.shortcut,
    ownsShortcut: def.ownsShortcut,
    bindable: def.bindable,
    enabled: def.enabled,
    run: def.run ?? (() => undefined),
  }
}
