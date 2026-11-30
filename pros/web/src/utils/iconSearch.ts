/**
 * 图标搜索排序。
 *
 * 原实现是「命中即返回」，结果顺序 = 全库顺序：搜「星」时 ⭐（常用）
 * 和几百个后置图标混在一起，用户要自己扫。现在按命中质量打分并稳定排序：
 *
 *   字符完全命中 > 字符前缀 > 名称完全命中 > 名称前缀 > 名称包含 > 别名命中
 *
 * 「常用」分组的图标额外加权（人工精选过的优先展示）。
 */

import type { IconItem } from '../components/common/iconData'

/** 各档命中对应的分数，数值大小即优先级。 */
export const ICON_SCORE = {
  charExact: 1000,
  charPrefix: 760,
  nameExact: 680,
  namePrefix: 560,
  nameIncludes: 420,
  aliasIncludes: 240,
  aliasPinyin: 180,
  favoriteBoost: 30,
} as const

/**
 * 文本命中分数：只看图标字符与英文名，不含别名 / 拼音。
 *
 * @returns 命中分；0 表示未命中。
 */
export function iconTextScore(item: IconItem, query: string): number {
  const keyword = query.trim().toLowerCase()
  if (!keyword) return 0

  const char = item.char.toLowerCase()
  if (char === keyword) return ICON_SCORE.charExact
  if (char.startsWith(keyword)) return ICON_SCORE.charPrefix

  const name = item.name.toLowerCase()
  if (name === keyword) return ICON_SCORE.nameExact
  if (name.startsWith(keyword)) return ICON_SCORE.namePrefix
  if (name.includes(keyword)) return ICON_SCORE.nameIncludes
  return 0
}

/** 参与排序的候选项。 */
export interface IconCandidate {
  item: IconItem
  /** 别名 / 拼音命中的基础分（0 表示未命中）。 */
  aliasScore?: number
  /** 是否属于「常用」分组。 */
  favorite?: boolean
}

/**
 * 按命中质量排序图标。
 *
 * 排序稳定：同分保持传入顺序（库里「常用」在前、其余按分类顺序），
 * 不会因为排序而让结果在两次渲染之间跳动。
 *
 * @param candidates 候选项
 * @param query 关键词
 * @param limit 最多返回多少条
 */
export function rankIconResults(
  candidates: IconCandidate[],
  query: string,
  limit = 400,
): IconItem[] {
  const keyword = query.trim().toLowerCase()
  if (!keyword) return []

  const scored: { item: IconItem; score: number; index: number }[] = []
  candidates.forEach((candidate, index) => {
    const score = Math.max(
      iconTextScore(candidate.item, keyword),
      candidate.aliasScore ?? 0,
    )
    if (score <= 0) return
    scored.push({
      item: candidate.item,
      score: score + (candidate.favorite ? ICON_SCORE.favoriteBoost : 0),
      index,
    })
  })

  scored.sort((a, b) => (b.score === a.score ? a.index - b.index : b.score - a.score))
  return scored.slice(0, limit).map((entry) => entry.item)
}
