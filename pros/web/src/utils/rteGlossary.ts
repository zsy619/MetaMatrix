/** 从定义列表里取出术语，并在后文第一次出现时加上链接。 */

export function glossaryTerms(html: string): string[] {
  const terms: string[] = []
  const seen = new Set<string>()
  for (const match of String(html || '').matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>/gi)) {
    const term = match[1]!.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    const key = term.toLowerCase()
    if (term.length < 2 || seen.has(key)) continue
    seen.add(key)
    terms.push(term)
  }
  return terms
}

function escapeAttr(text: string): string {
  return encodeURIComponent(text)
}

/** 给每个术语在定义之外的第一处出现加上链接。已经在链接里的不再套一层。 */
export function linkGlossary(html: string, terms: string[]): string {
  let out = String(html || '')
  const ordered = [...terms].filter((term) => term.trim().length >= 2).sort((a, b) => b.length - a.length)
  for (const term of ordered) out = linkTermOnce(out, term)
  return out
}

function linkTermOnce(html: string, term: string): string {
  const needle = term.toLowerCase()
  const lower = html.toLowerCase()
  let inAnchor = 0
  let inDefinition = 0
  for (let i = 0; i < html.length; i += 1) {
    if (html[i] === '<') {
      const close = html.indexOf('>', i)
      if (close < 0) break
      const raw = html.slice(i + 1, close).trim().toLowerCase()
      const name = raw.split(/\s+/)[0] || ''
      if (name === 'a') inAnchor += 1
      if (name === '/a') inAnchor = Math.max(0, inAnchor - 1)
      if (name === 'dt') inDefinition += 1
      if (name === '/dt') inDefinition = Math.max(0, inDefinition - 1)
      i = close
      continue
    }
    if (inAnchor > 0 || inDefinition > 0) continue
    if (!lower.startsWith(needle, i)) continue
    const before = i === 0 || !/[A-Za-z0-9]/.test(html[i - 1]!)
    const afterAt = i + term.length
    const after = afterAt >= html.length || !/[A-Za-z0-9]/.test(html[afterAt]!)
    if (!before || !after) continue
    const href = `#glossary-${escapeAttr(term)}`
    return `${html.slice(0, i)}<a class="rte-glossary" href="${href}">${html.slice(i, afterAt)}</a>${html.slice(afterAt)}`
  }
  return html
}
