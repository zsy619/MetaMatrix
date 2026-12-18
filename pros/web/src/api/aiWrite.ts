import { apiRequest } from './http'

/** 后端支持的改写模式（与 `pros/api/internal/handler/ai_write.go` 保持一致）。 */
export type AiWriteMode =
  | 'polish'
  | 'shorten'
  | 'expand'
  | 'formal'
  | 'bullets'
  | 'continue'
  | 'summary'
  | 'translate'

export interface AiWriteStatus {
  enabled: boolean
  mode: 'ai' | 'local'
  modes: string[]
}

export interface AiWriteResult {
  mode: 'ai' | 'local'
  text: string
}

/** AI 是否可用（没配置模型时 enabled=false，前端回退本地规则）。 */
export function aiWriteStatus(): Promise<AiWriteStatus> {
  return apiRequest<AiWriteStatus>('/ai/status', { method: 'GET' })
}

/**
 * 让模型改写选区文本。
 * 后端未配置模型时返回 503，这里把错误原样抛出，由调用方决定是否回退本地规则。
 */
export function aiWriteRewrite(
  text: string,
  mode: AiWriteMode,
  context = '',
): Promise<AiWriteResult> {
  return apiRequest<AiWriteResult>('/ai/rewrite', {
    method: 'POST',
    body: { text, mode, context },
  })
}
