/**
 * 条 013 追踪修订：格式变更（formatChange）的纯逻辑。
 *
 * 背景：行内插入 / 删除修订早就有了（suggestionInsert / suggestionDelete 两个 mark）。
 * 真正缺的是「格式变更」——比如把一段字从普通文本改成加粗。
 *
 * 这里的取舍：
 * - 只追踪「新增格式」（added）。移除格式（removed）本轮不做，见清单 013 的「本条未做」。
 *   原因是接受「移除格式」需要把正文里已有的 <strong> 拆掉，正则做不可靠，
 *   而新增格式可以统一表达成「把这段文字用某个标签包起来」，前后端都好处理。
 * - 追踪的做法是「先撤销原操作，再挂一个 format 建议标记」：
 *   正文回到变更前的状态，建议标记里记着「接受后要加上什么」。
 *   于是「拒绝」只要去掉标记，「接受」只要补上标签，两边都简单。
 */

/** ProseMirror mark 名 → HTML 标签名。只覆盖可安全用标签表达的常见格式。 */
const MARK_TO_TAG: Record<string, string> = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
  strike: 's',
  code: 'code',
  highlight: 'mark',
  superscript: 'sup',
  subscript: 'sub',
}

/** 建议标记自身不算「格式变更」，否则会把修订标记当成用户格式。 */
export function isSuggestionMarkName(name: string): boolean {
  return name.startsWith('suggestion')
}

/** mark 名 → HTML 标签名；不认识就返回空（表示这次格式变更不追踪）。 */
export function markNameToTag(name: string): string {
  return MARK_TO_TAG[name] || ''
}

/** 逗号分隔的标签列表 → 数组，过滤空值。 */
export function parseTagList(value: string | undefined | null): string[] {
  if (!value) return []
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}

/** 数组 → 逗号分隔字符串。 */
export function formatTagList(tags: string[]): string {
  return tags.join(',')
}

/** HTML 标签名 → ProseMirror mark 名。applyFormatTags 的逆映射。 */
const TAG_TO_MARK: Record<string, string> = {
  strong: 'bold',
  em: 'italic',
  u: 'underline',
  s: 'strike',
  code: 'code',
  mark: 'highlight',
  sup: 'superscript',
  sub: 'subscript',
}

/** 标签名 → mark 名；不认识就返回空。 */
export function tagNameToMark(name: string): string {
  return TAG_TO_MARK[name] || ''
}

/** 批处理分组的时间窗（毫秒）。同一作者在这个窗口内的修订算一组。 */
export const SUGGESTION_GROUP_WINDOW_MS = 5 * 60 * 1000

/**
 * 批处理分组 id：同一作者 + 同一时间窗内的修订归为一组。
 * 用 createdAt 推导而不是当前时间，这样刷新页面后分组不变。
 */
export function suggestionGroupId(authorId: string, createdAtMs: number): string {
  const bucket = Math.floor(createdAtMs / SUGGESTION_GROUP_WINDOW_MS)
  return `g_${authorId || 'local'}_${bucket}`
}

/**
 * 一批格式变更是否互相抵消。
 * 例如「先加粗又取消加粗」净变化为零，不该产生一条修订。
 */
export function netFormatTags(added: string[], removed: string[]): { added: string[]; removed: string[] } {
  const removedSet = new Set(removed)
  const netAdded = added.filter((tag) => !removedSet.has(tag))
  // 原来有、又被加回 → 净变化为零；原来没有、只被删 → 净变化是 removed。
  const addedSet = new Set(added)
  const netRemoved = removed.filter((tag) => !addedSet.has(tag))
  return { added: netAdded, removed: netRemoved }
}

/**
 * 接受格式变更后的 HTML：把 inner 用标签包起来。
 * 已经带着同名标签就不重复包（避免 <strong><strong>）。
 */
export function applyFormatTags(inner: string, tags: string[]): string {
  let out = inner
  for (const tag of tags) {
    const openRe = new RegExp(`<${tag}\\b`, 'i')
    if (openRe.test(out)) continue
    out = `<${tag}>${out}</${tag}>`
  }
  return out
}
