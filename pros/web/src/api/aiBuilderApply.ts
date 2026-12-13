/**
 * AI 构建模式：把规划真正落进知识库。
 *
 * 落库路径与项目里已有的「导入 CSV → sheet 节点」保持一致（见 ImportDialog.vue）：
 *   1. 在目标项目里建一个 sheet 节点（目录树入口）；
 *   2. ensureBase 拿到（必要时创建）该节点对应的多维表格；
 *   3. 在 Base 里建表、建字段。
 *
 * 为什么走 sheet 节点而不是独立 Base：知识库目录树是用户的入口，
 * 建出来的表必须在树里看得见、点得开，否则「构建应用」没有产物。
 */

import * as knowledgeApi from '../api/knowledge'
import {
  createTable,
  createField,
  ensureBase,
  listFields,
  listTables,
  updateTable,
} from '../modules/base/api'
import { planTablesToFields, type PlannedTable } from '../utils/aiBuilderBuild'

export interface AiBuildApplyOptions {
  projectId: string
  /** 目标知识库（可选）：不传则落到项目的默认知识库。 */
  spaceId?: string | null
  /** 父节点（可选）：不传则挂在目录树根部。 */
  parentId?: string | null
}

export interface AiBuildApplyTableResult {
  /** 原始表名（含英文标识）。 */
  source: string
  /** 落库后的表名。 */
  name: string
  /** 目录树里的 sheet 节点 id（可点开）。 */
  nodeId: string
  /** Base 里的表 id。 */
  tableId: string
  /** 实际建成的字段数。 */
  fieldCount: number
}

export interface AiBuildApplyResult {
  nodeIds: string[]
  tables: AiBuildApplyTableResult[]
  /** 部分表失败时的错误描述（不阻断其它表）。 */
  errors: string[]
}

/**
 * 逐张建表。任一张表失败只记进 errors，其余表继续建。
 * 返回结果里带上每个表的节点 id，页面可以给出「点开」的入口。
 */
export async function applyAiBuildPlan(
  tables: PlannedTable[],
  options: AiBuildApplyOptions,
): Promise<AiBuildApplyResult> {
  const result: AiBuildApplyResult = { nodeIds: [], tables: [], errors: [] }
  const planned = planTablesToFields(tables)
  for (const table of planned) {
    try {
      const node = await knowledgeApi.createKnowledgeNode(options.projectId, {
        title: table.name,
        nodeType: 'sheet',
        parentId: options.parentId ?? null,
        spaceId: options.spaceId ?? null,
      })
      const base = await ensureBase(options.projectId, node.id, table.name)
      const tables = await listTables(options.projectId, base.id)
      let baseTable = tables.find((t) => t.name === table.name)
      if (!baseTable) {
        // ensureBase 会给每个节点建一张默认表（叫「数据表」）。
        // 直接改名比再建一张好：否则每个节点里都多一张空表。
        const reusable = tables[0]
        if (reusable) {
          await updateTable(options.projectId, reusable.id, { name: table.name })
          baseTable = { ...reusable, name: table.name }
        } else {
          baseTable = await createTable(options.projectId, base.id, table.name)
        }
      }
      const existing = await listFields(options.projectId, baseTable.id)
      const have = new Set(existing.map((f) => f.name))
      let created = 0
      for (const field of table.fields) {
        if (have.has(field.name)) continue
        await createField(options.projectId, baseTable.id, {
          name: field.name,
          type: field.type,
          config: field.config,
        })
        have.add(field.name)
        created += 1
      }
      result.nodeIds.push(node.id)
      result.tables.push({
        source: table.name,
        name: table.name,
        nodeId: node.id,
        tableId: baseTable.id,
        fieldCount: created,
      })
    } catch (err) {
      result.errors.push(`${table.name}：${(err as Error)?.message || '创建失败'}`)
    }
  }
  return result
}
