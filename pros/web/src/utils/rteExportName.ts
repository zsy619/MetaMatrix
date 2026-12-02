/** 导出文件名用当前名称。只去掉系统不允许的字符，空格和中文保留。 */
export function exportFileBasename(name: string): string {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 80)
    .trim()
  return cleaned || '未命名文档'
}
