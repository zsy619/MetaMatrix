/** 知识库页内部跳转时要留下来的查询参数。点目录不能把当前知识库清成「全部」。 */

import type { LocationQuery, LocationQueryValue } from 'vue-router'

export function keepKnowledgeSpace(
  query: LocationQuery,
  spaceId: string,
): Record<string, LocationQueryValue | LocationQueryValue[]> {
  const next: Record<string, LocationQueryValue | LocationQueryValue[]> = {}
  for (const [key, value] of Object.entries(query)) {
    if (value == null || value === '') continue
    next[key] = value
  }
  if (spaceId) next.space = spaceId
  return next
}
