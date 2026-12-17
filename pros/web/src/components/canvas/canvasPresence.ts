/**
 * 画布协同 presence：他人光标 + 块级占用提示（模板无关）。
 *
 * 画布模板有 80 多个，每个模板的 DOM 结构都不一样，所以这里不碰模板内部，
 * 只约定一条最小协议：
 *
 * - 光标坐标走 awareness（临时状态，不落库），字段名 `canvas`；
 * - 坐标是**画布内容坐标系**（未缩放），别人缩放到 60% 也能看到同一个点；
 * - 块占用靠模板可选地打上 `data-cv-block-id`，谁的光标落在块里，
 *   别人就看到那个块被「占用」的描边。模板不打这个属性也不影响光标显示。
 */

/** 模板用来标记「可被占用」的块的属性名。 */
export const CANVAS_BLOCK_ATTR = 'data-cv-block-id'

export type CanvasCursor = {
  /** 内容坐标系里的 x（未缩放）。 */
  x: number
  /** 内容坐标系里的 y（未缩放）。 */
  y: number
  /** 光标所在的可占用块 id；没有则 null。 */
  blockId?: string | null
  /** 上报时的缩放比例，仅用于排查。 */
  zoom?: number
  /** 上报时刻（毫秒）。 */
  at?: number
}

export type CanvasPeer = {
  clientId: number
  id: string
  name: string
  color: string
  cursor: CanvasCursor
}

/** 光标上报节流：鼠标事件比网络帧快，太密会打爆 awareness。 */
export const CANVAS_CURSOR_THROTTLE_MS = 60

/**
 * 把屏幕坐标换算成内容坐标。
 *
 * 视口用 `transform: scale()` 且 `transform-origin: center center`，
 * 这时缩放后的矩形左边界 `rect.left` 依旧对应内容的 0 点，
 * 所以 `content = (client - rect.left) / zoom` 成立。
 */
export function canvasCursorFromPointer(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number },
  zoom: number,
): { x: number; y: number } {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  return {
    x: (clientX - rect.left) / z,
    y: (clientY - rect.top) / z,
  }
}

/** 从事件目标往上找可占用块；模板没打属性就返回 null。 */
export function pickCanvasBlockId(target: EventTarget | null): string | null {
  const el = target as Element | null
  if (!el || typeof el.closest !== 'function') return null
  const node = el.closest(`[${CANVAS_BLOCK_ATTR}]`)
  const id = node?.getAttribute?.(CANVAS_BLOCK_ATTR)
  return id ? id : null
}

/** 解析 awareness 里的画布光标；结构不对就当没有。 */
export function decodeCanvasCursor(raw: unknown): CanvasCursor | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const x = Number(obj.x)
  const y = Number(obj.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  const blockId = typeof obj.blockId === 'string' && obj.blockId ? obj.blockId : null
  const zoom = Number(obj.zoom)
  return {
    x,
    y,
    blockId,
    zoom: Number.isFinite(zoom) && zoom > 0 ? zoom : 1,
    at: typeof obj.at === 'number' ? obj.at : undefined,
  }
}

/** awareness 状态 → 他人光标列表（不含自己）。 */
export function canvasPeersFromStates(
  states: Map<number, unknown>,
  localClientId: number,
  colorOf: (id: string) => string,
): CanvasPeer[] {
  const out: CanvasPeer[] = []
  states.forEach((state, clientId) => {
    if (clientId === localClientId || !state || typeof state !== 'object') return
    const record = state as {
      user?: { id?: string; name?: string; color?: string }
      canvas?: unknown
    }
    const cursor = decodeCanvasCursor(record.canvas)
    if (!cursor) return
    const id = record.user?.id || `client-${clientId}`
    out.push({
      clientId,
      id,
      name: record.user?.name || '协作者',
      color: record.user?.color || colorOf(id),
      cursor,
    })
  })
  return out
}

/** 被占用的块在内容坐标系里的框（用于画描边）。 */
export function canvasBlockBox(
  blockRect: { left: number; top: number; width: number; height: number },
  viewportRect: { left: number; top: number },
  zoom: number,
): { left: number; top: number; width: number; height: number } {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  return {
    left: (blockRect.left - viewportRect.left) / z,
    top: (blockRect.top - viewportRect.top) / z,
    width: blockRect.width / z,
    height: blockRect.height / z,
  }
}

/** 光标是否已经太久没动（远端不再上报时清掉，避免留下鬼光标）。 */
export function isCanvasPeerStale(peer: CanvasPeer, now: number, timeoutMs = 30_000): boolean {
  const at = peer.cursor.at
  if (typeof at !== 'number') return false
  return now - at > timeoutMs
}

/** 外壳自带的标题 / 页脚不算「内容块」。 */
const CHROME_SELECTOR = '[data-cv-title-block],[data-cv-footer]'

/**
 * 给模板内容自动打上块 id，让「块被占用」提示开箱可用。
 *
 * - 模板自己写了 `data-cv-block-id` 的元素一律尊重，不覆盖；
 * - 模板根元素（外壳的直接子元素）默认算一块；
 * - 标题 / 页脚是外壳画的，不算内容块。
 *
 * 返回打上 id 的元素个数（便于回归测试）。
 */
export function assignCanvasBlockIds(container: HTMLElement | null): number {
  if (!container) return 0
  let count = 0
  const children = Array.from(container.children).filter(
    (el): el is HTMLElement => el instanceof HTMLElement,
  )
  for (const el of children) {
    if (el.matches(CHROME_SELECTOR)) continue
    if (!el.hasAttribute(CANVAS_BLOCK_ATTR)) {
      el.setAttribute(CANVAS_BLOCK_ATTR, `cv-auto-${count + 1}`)
    }
    count += 1
  }
  return count
}
