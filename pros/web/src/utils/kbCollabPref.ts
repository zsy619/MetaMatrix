const KEY = 'mm-kb-collab-default-on'

/** 知识库文档是否默认开启协同（本机偏好）。 */
export function getCollabDefaultOn(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function setCollabDefaultOn(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0')
  } catch {
    /* ignore */
  }
}
