/**
 * 服务端时钟校准。
 *
 * 为什么需要它：有一部分数据会**随文档同步给所有协作者**，
 * 面板正文版本记录就存在画布 JSON 的 editorRevisionsByPanelId 里。
 * 这些时间戳如果用本机 Date.now() 写，时钟偏快的机器会把「未来时间」
 * 写进共享数据，版本顺序错乱、显示时间失真，而且污染会同步给所有人。
 *
 * 做法：HTTP 层每次拿到响应就读取服务端时间头，校准出一个偏移量；
 * 需要写共享时间戳时用 serverNow()，拿到的就是服务端口径的时间。
 */

/**
 * 偏移量上限。
 *
 * 校准来源是响应头 X-Server-Time，服务端在**响应那一刻**生成，
 * 所以它永远是当前时间，客户端时钟偏多少都该被采纳——
 * 哪怕偏了三天，也正是这个功能要治的病。
 * 上限只用来挡掉明显不是时间的东西（例如 0 或解析错的年份）。
 */
const MAX_OFFSET_MS = 365 * 24 * 60 * 60 * 1000

let offsetMs = 0
let anchored = false

/** 只依赖 get()，不绑定具体 Headers 实现，方便在测试里塞假响应头。 */
export type HeaderReader = { get(name: string): string | null }

/** 用一个服务端时间戳校准本地时钟。 */
export function applyServerTime(serverMs: number): void {
  if (!Number.isFinite(serverMs) || serverMs <= 0) return
  const next = serverMs - Date.now()
  if (Math.abs(next) > MAX_OFFSET_MS) return
  offsetMs = next
  anchored = true
}

/** 从响应头里读服务端时间并校准。没有该头时什么都不做。 */
export function syncServerClock(headers?: HeaderReader | null): void {
  if (!headers) return
  const raw = headers.get('x-server-time')
  if (!raw) return
  const serverMs = Number(raw)
  if (!Number.isFinite(serverMs)) return
  applyServerTime(serverMs)
}

/** 服务端口径的当前时间（毫秒）。没有校准过时等同于本地时间。 */
export function serverNow(): number {
  return Date.now() + offsetMs
}

/** 本机时钟与服务端的差值（毫秒）：正值表示本机慢。 */
export function serverClockOffsetMs(): number {
  return offsetMs
}

/** 是否已经拿到过服务端时间。 */
export function serverClockAnchored(): boolean {
  return anchored
}

/** 仅供测试：清掉校准状态。 */
export function resetServerClock(): void {
  offsetMs = 0
  anchored = false
}
