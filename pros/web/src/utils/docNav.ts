/** 文档导航出现在哪一层。分享页没有目录范围，不能露出相邻的未分享文档。 */
export type DocNavSurface = 'doc' | 'share'

export function neighborsForSurface(
  surface: DocNavSurface,
  prevId: string,
  nextId: string,
): { prevId: string; nextId: string } {
  if (surface === 'share') return { prevId: '', nextId: '' }
  return { prevId, nextId }
}
