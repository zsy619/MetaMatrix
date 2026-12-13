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
