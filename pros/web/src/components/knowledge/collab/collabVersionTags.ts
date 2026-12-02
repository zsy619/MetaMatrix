/**
 * 版本标签与检索（清单 65）。
 *
 * 后端现状：`kb_document_versions` 只有一个 `label` 字段（单值备注），
 * 不足以承载「一个版本多个标签 + 按标签筛选」。
 *
 * 本轮策略：
 * - 前端先用**本地元数据**（localStorage，非鉴权数据）实现多标签、筛选与搜索，
 *   立刻可用、零后端改动；
 * - 同时给出后端建议：`kb_version_labels` 表（见同目录 README-collab-enhancements.md 的「后端契约建议」），
 *   前后端契约对齐后可无缝切到服务端存储。
 */

const STORAGE_PREFIX = 'mm-kb-version-tags-v1:'

/** 预设标签（宿主可追加）。 */
export const VERSION_TAG_PRESETS = [
  '评审稿',
  '终稿',
  '发布版',
  '草稿',
  '里程碑',
  '待复核',
  '已归档',
] as const

/** 文档 → 版本 id → 标签数组。 */
export type VersionTagMap = Record<string, string[]>

export type VersionTagStorage = {
  load(documentId: string): VersionTagMap
  save(documentId: string, map: VersionTagMap): void
}

/** 内存实现（测试用）。 */
export function memoryVersionTagStore(seed: Record<string, VersionTagMap> = {}): VersionTagStorage {
  const data: Record<string, VersionTagMap> = { ...seed }
  return {
    load(documentId) {
      return { ...(data[documentId] ?? {}) }
    },
    save(documentId, map) {
      data[documentId] = { ...map }
    },
  }
}

/** localStorage 实现（浏览器）。只存标签，不存任何凭证。 */
export function localStorageVersionTagStore(
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = localStorage,
): VersionTagStorage {
  return {
    load(documentId) {
      try {
        const raw = storage.getItem(STORAGE_PREFIX + documentId)
        if (!raw) return {}
        const parsed = JSON.parse(raw) as VersionTagMap
        if (!parsed || typeof parsed !== 'object') return {}
        const out: VersionTagMap = {}
        for (const [versionId, tags] of Object.entries(parsed)) {
          if (Array.isArray(tags)) {
            out[versionId] = tags.filter((t): t is string => typeof t === 'string' && !!t.trim())
          }
        }
        return out
      } catch {
        return {}
      }
    },
    save(documentId, map) {
      try {
        const clean: VersionTagMap = {}
        for (const [versionId, tags] of Object.entries(map)) {
          const list = tags.filter((t) => typeof t === 'string' && !!t.trim())
          if (list.length) clean[versionId] = list
        }
        if (!Object.keys(clean).length) {
          storage.removeItem(STORAGE_PREFIX + documentId)
          return
        }
        storage.setItem(STORAGE_PREFIX + documentId, JSON.stringify(clean))
      } catch {
        /* 本地存储不可用时静默降级：标签只留在内存里 */
      }
    },
  }
}

function defaultStore(): VersionTagStorage {
  if (typeof localStorage === 'undefined') return memoryVersionTagStore()
  return localStorageVersionTagStore()
}

/** 读取文档的全部版本标签。 */
export function loadVersionTags(
  documentId: string,
  store: VersionTagStorage = defaultStore(),
): VersionTagMap {
  if (!documentId) return {}
  return store.load(documentId)
}

/** 保存文档的全部版本标签。 */
export function saveVersionTags(
  documentId: string,
  map: VersionTagMap,
  store: VersionTagStorage = defaultStore(),
): void {
  if (!documentId) return
  store.save(documentId, map)
}

/** 归一化标签：去空白、去重、限长。 */
export function normalizeTag(tag: string): string {
  return String(tag || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 16)
}

/** 给版本加/去一个标签，返回新的标签表。 */
export function toggleVersionTag(
  map: VersionTagMap,
  versionId: string,
  tag: string,
): VersionTagMap {
  const clean = normalizeTag(tag)
  const next: VersionTagMap = { ...map }
  const current = next[versionId] ?? []
  if (!clean) {
    delete next[versionId]
    return next
  }
  next[versionId] = current.includes(clean)
    ? current.filter((t) => t !== clean)
    : [...current, clean]
  if (!next[versionId].length) delete next[versionId]
  return next
}

/** 取某个版本的标签。 */
export function versionTagsOf(map: VersionTagMap, versionId: string): string[] {
  return map[versionId] ?? []
}

/** 文档里出现过的所有标签（按使用次数倒序）。 */
export function collectTagStats(map: VersionTagMap): Array<{ tag: string; count: number }> {
  const counter = new Map<string, number>()
  for (const tags of Object.values(map)) {
    for (const tag of tags) counter.set(tag, (counter.get(tag) ?? 0) + 1)
  }
  return [...counter.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

export type VersionSearchTarget = {
  id: string
  label?: string
  title?: string
  saveVersion: number
  authorName?: string
}

/** 版本标签的合并展示名：优先自定义标签，其次备注，最后序号。 */
export function versionDisplayTitle(
  version: VersionSearchTarget,
  tags: string[],
): string {
  if (tags.length) return tags.join(' · ')
  const label = (version.label || '').trim()
  if (label) return label
  return `版本 ${version.saveVersion}`
}

/**
 * 按关键词 + 标签筛选版本。
 * 关键词命中范围：标签、备注、标题、作者、版本序号（支持 "v3" / "3"）。
 */
export function filterVersions<T extends VersionSearchTarget>(
  versions: T[],
  opts: {
    keyword?: string
    tag?: string | null
    tagMap?: VersionTagMap
  } = {},
): T[] {
  const keyword = (opts.keyword || '').trim().toLowerCase()
  const tag = opts.tag ? normalizeTag(opts.tag) : ''
  const tagMap = opts.tagMap ?? {}
  return versions.filter((v) => {
    const tags = versionTagsOf(tagMap, v.id)
    if (tag && !tags.includes(tag)) return false
    if (!keyword) return true
    const haystack = [
      ...tags,
      v.label || '',
      v.title || '',
      v.authorName || '',
      `v${v.saveVersion}`,
      String(v.saveVersion),
    ]
      .join(' ')
      .toLowerCase()
    return haystack.includes(keyword)
  })
}

