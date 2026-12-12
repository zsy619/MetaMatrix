export type TemplateFillInput = {
  title?: string
  author?: string
  date?: string
  projectName?: string
}

/** 正文里可以一键填入的占位符，已被替换成正式内容的不会再出现。 */
export const TEMPLATE_PLACEHOLDERS = ['{标题}', '{日期}', '{负责人}', '{作者}', '{项目名}'] as const

function todayStamp(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

/** 把正文里还留着的 {标题} {日期} {作者} {负责人} 换成当前值。已经换成正文的字不会再动。 */
export function fillTemplatePlaceholders(html: string, input: TemplateFillInput = {}): string {
  const title = input.title || ''
  const author = input.author || ''
  const date = input.date || todayStamp()
  const projectName = input.projectName || ''
  return String(html || '')
    .replaceAll('{标题}', title)
    .replaceAll('{日期}', date)
    .replaceAll('{负责人}', author)
    .replaceAll('{作者}', author)
    .replaceAll('{项目名}', projectName)
}

/** 正文里还剩哪些占位符。空数组表示没有可填的内容，入口就该藏起来。 */
export function findTemplatePlaceholders(html: string): string[] {
  const source = String(html || '')
  return TEMPLATE_PLACEHOLDERS.filter((token) => source.includes(token))
}

/** 是否还有占位符可填。 */
export function hasTemplatePlaceholders(html: string): boolean {
  return findTemplatePlaceholders(html).length > 0
}
