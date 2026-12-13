import { apiRequest } from './http'

export interface AiBuildPlan {
  mode: 'ai' | 'local'
  plan: string
  tables: { name: string; fields: string[] }[]
  thought: string[]
}

/** AI 构建模式：根据需求生成应用规划（AI 未配置时后端返回本地降级规划）。 */
export function aiBuilderPlan(prompt: string): Promise<AiBuildPlan> {
  return apiRequest<AiBuildPlan>('/ai-builder/plan', {
    method: 'POST',
    body: JSON.stringify({ prompt }),
  })
}

export interface AiBuildEditOp {
  op: 'add' | 'remove' | 'rename'
  table: string
  field: string
  newName?: string
  type?: string
}

export interface AiBuildEdit {
  mode: 'ai' | 'local'
  summary: string
  ops: AiBuildEditOp[]
}

/** AI 构建模式：把一句指令翻译成结构化的表结构改动。 */
export function aiBuilderEdit(payload: {
  prompt: string
  tables: string[]
  fields: string[]
}): Promise<AiBuildEdit> {
  return apiRequest<AiBuildEdit>('/ai-builder/edit', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}
