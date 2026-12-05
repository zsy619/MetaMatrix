import type { SheetContentConflictSummary, SheetDrift } from './databaseBlockSheet'
import {
  describeSheetSchemaChange,
  hasSheetSchemaChange,
  type SheetSchemaChange,
} from './databaseBlockSchema'

export const DATABASE_BLOCK_STATUS_EVENT = 'mm-database-block-status'

export type DatabaseBlockSyncStatus = {
  drift: SheetDrift
  checkedAt: number
  conflict?: SheetContentConflictSummary
  /** 最近一次发现的结构变更（保留，不会被后续「已一致」的对照清掉） */
  schema?: SheetSchemaChange
  /** 结构变更发生的时间 */
  schemaAt?: number
  /** 本次修复的单元格数量 */
  cells?: { droppedCells: number; coercedCells: number }
}

const statuses = new Map<string, DatabaseBlockSyncStatus>()

export function databaseBlockSyncKey(blockId: string, sheetNodeId: string): string {
  return `${blockId}::${sheetNodeId}`
}

export function getDatabaseBlockSyncStatus(key: string): DatabaseBlockSyncStatus | undefined {
  return statuses.get(key)
}

export function setDatabaseBlockSyncStatus(
  key: string,
  drift: SheetDrift,
  conflict?: SheetContentConflictSummary,
  extra?: { schema?: SheetSchemaChange; cells?: { droppedCells: number; coercedCells: number } },
) {
  const trimmed = (key || '').trim()
  if (!trimmed) return
  const prev = statuses.get(trimmed)
  // 结构变更「粘住」：只有再次出现新的变更才替换，
  // 否则拉取完成后对照结果变成「一致」，上一次的结构变更提示会被抹掉。
  const schema = extra?.schema
    ? hasSheetSchemaChange(extra.schema)
      ? extra.schema
      : prev?.schema
    : prev?.schema
  const next: DatabaseBlockSyncStatus = {
    drift,
    checkedAt: Date.now(),
    conflict,
    ...(schema ? { schema, schemaAt: extra?.schema && hasSheetSchemaChange(extra.schema) ? Date.now() : prev?.schemaAt } : {}),
    ...(extra?.cells ? { cells: extra.cells } : prev?.cells ? { cells: prev.cells } : {}),
  }
  statuses.set(trimmed, next)
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(
      new CustomEvent(DATABASE_BLOCK_STATUS_EVENT, {
        detail: {
          key: trimmed,
          drift,
          conflict,
          ...(next.schema ? { schema: next.schema } : {}),
          ...(next.cells ? { cells: next.cells } : {}),
        },
      }),
    )
  }
}

export function clearDatabaseBlockSyncStatus(key?: string) {
  if (key) statuses.delete(key)
  else statuses.clear()
}

export function describeSheetDrift(drift: SheetDrift): string {
  switch (drift) {
    case 'in-sync':
      return '与知识库表格一致'
    case 'local-only':
      return '有未写回改动'
    case 'remote-only':
      return '树上有更新'
    case 'both':
      return '两边都改过'
    default:
      return '尚未对照'
  }
}

export function describeSheetCellFix(cells?: { droppedCells: number; coercedCells: number }): string {
  if (!cells) return ''
  const parts: string[] = []
  if (cells.droppedCells) parts.push(`丢弃 ${cells.droppedCells} 个失效单元格`)
  if (cells.coercedCells) parts.push(`改写 ${cells.coercedCells} 个类型不兼容的单元格`)
  return parts.join('，')
}

export { describeSheetSchemaChange }
