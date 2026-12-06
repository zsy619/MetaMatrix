/**
 * 字数统计的纯计算部分（可被 Worker 与主线程共用）。
 *
 * 为什么抽出来：
 *   中英分计要对整篇正文跑正则（`/[\u4e00-\u9fff]/g` + 单词切分），
 *   十万字文档在主线程每次按键都重算会直接拖慢输入。
 *   这里把重活放进 Worker，主线程只做一次 getText()。
 */

export interface TextCountStats {
  /** 行数：按换行切分，空文本算 0 行。 */
  lines: number
  /** 中日韩汉字数。 */
  cjk: number
  /** 非中文的西文单词数。 */
  asciiWords: number
}

const CJK_RE = /[\u4e00-\u9fff]/g

export function countTextStats(raw: string): TextCountStats {
  if (!raw) return { lines: 0, cjk: 0, asciiWords: 0 }
  const lines = raw.split('\n').length
  const cjk = (raw.match(CJK_RE) || []).length
  const asciiWords = raw
    .replace(CJK_RE, ' ')
    .split(/\s+/)
    .filter(Boolean).length
  return { lines, cjk, asciiWords }
}
