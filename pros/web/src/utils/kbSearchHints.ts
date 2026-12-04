/** 目录搜索框空态时展示的语法示例。口径与后端检索 DSL 一致。 */
export const SEARCH_SYNTAX_HINTS: { example: string; meaning: string }[] = [
  { example: '预算', meaning: '在标题、摘要和正文里找这个词' },
  { example: 'tag:周报', meaning: '只看打了这个标签的文档' },
  { example: 'type:doc', meaning: '只看文档；也可以写成 sheet / mindmap / folder' },
  { example: 'author:张三', meaning: '只看这位作者写的' },
  { example: 'from:2026-01-01 to:2026-12-31', meaning: '限定更新时间' },
  { example: '周报 AND NOT tag:草稿', meaning: '同时满足、并且排除' },
]

/** 空查询且搜索框聚焦时才展开语法提示。 */
export function searchHintsVisible(focused: boolean, query: string): boolean {
  return focused && query.trim() === ''
}
