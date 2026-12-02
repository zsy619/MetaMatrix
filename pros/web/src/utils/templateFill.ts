export type TemplateFillInput = {
  title?: string
  author?: string
  date?: string
}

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
  return String(html || '')
    .replaceAll('{标题}', title)
    .replaceAll('{日期}', date)
    .replaceAll('{负责人}', author)
    .replaceAll('{作者}', author)
}
