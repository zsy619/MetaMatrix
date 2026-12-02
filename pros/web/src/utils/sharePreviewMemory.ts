/** 分享预览记住缩放、上次节点和表格视图。只存在本机。 */

export function clampShareZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  const stepped = Math.round(zoom * 10) / 10
  return Math.min(2.5, Math.max(0.4, stepped))
}

export type SharePreviewMemory = { zoom: number; nodeId: string; view: number }

export function readSharePreview(raw: string | null): SharePreviewMemory {
  try {
    const parsed = JSON.parse(raw || '') as { zoom?: unknown; nodeId?: unknown; view?: unknown }
    const view = Number(parsed.view)
    return {
      zoom: clampShareZoom(Number(parsed.zoom)),
      nodeId: typeof parsed.nodeId === 'string' ? parsed.nodeId : '',
      view: Number.isInteger(view) && view >= 0 ? view : 0,
    }
  } catch {
    return { zoom: 1, nodeId: '', view: 0 }
  }
}

export function writeSharePreview(state: SharePreviewMemory): string {
  return JSON.stringify({
    zoom: clampShareZoom(state.zoom),
    nodeId: state.nodeId || '',
    view: state.view >= 0 ? state.view : 0,
  })
}
