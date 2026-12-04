/**
 * 跨空间引用的权限校验。
 *
 * 正文里的同步块 / @提及 / 嵌入块会指向别的知识库里的文档。
 * 对方的成员资格被撤销、或文档密级改成机密之后，
 * 引用处不能继续显示标题与快照——这里问一次服务端，
 * 前端据此把引用降级成「无权查看」。
 */
import { apiRequest } from './http'

export type ReferencePermission = {
  documentId: string
  readable: boolean
  /** 不可读原因：not-member / classified / no-project / not-found / lookup-failed。 */
  reason?: string
}

/** 批量判断当前用户对若干文档是否仍有读权限。 */
export async function checkReferencePermissions(documentIds: string[]) {
  const ids = Array.from(new Set(documentIds.filter(Boolean)))
  if (!ids.length) return new Map<string, ReferencePermission>()
  try {
    const list = await apiRequest<ReferencePermission[]>(
      `/knowledge/references/check?documentIds=${encodeURIComponent(ids.join(','))}`,
      { cache: 'no-store' },
    )
    const map = new Map<string, ReferencePermission>()
    for (const item of Array.isArray(list) ? list : []) map.set(item.documentId, item)
    return map
  } catch {
    // 校验接口不可用时按「可读」处理：不要因为一次网络抖动把正常引用全变成无权限。
    const map = new Map<string, ReferencePermission>()
    for (const id of ids) map.set(id, { documentId: id, readable: true })
    return map
  }
}

/** 单个文档的权限判断（带 5 分钟缓存，避免每个同步块都打一次接口）。 */
const cache = new Map<string, { readable: boolean; at: number }>()
const TTL = 5 * 60 * 1000

export async function checkReferencePermission(documentId: string) {
  if (!documentId) return true
  const hit = cache.get(documentId)
  if (hit && Date.now() - hit.at < TTL) return hit.readable
  const map = await checkReferencePermissions([documentId])
  const item = map.get(documentId)
  const readable = item ? item.readable !== false : true
  cache.set(documentId, { readable, at: Date.now() })
  return readable
}
