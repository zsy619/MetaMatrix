import {
  normalizePageSize,
  readPageSize,
  writePageSizeMap,
  type RtePageSizeId,
} from './rtePageSize'
import {
  normalizePageMargin,
  readPageMargin,
  writePageMargin,
  type PageMargin,
} from './rtePageMargin'
import {
  normalizePageChrome,
  readPageChrome,
  writePageChrome,
  type StoredPageChrome,
} from './rtePageChrome'

/** 面板级页面设置在文档 JSON 里的三张映射表。键与面板 id 对齐。 */
export interface PanelSettingsMaps {
  pageSizeByPanelId?: Record<string, string>
  pageMarginByPanelId?: Record<string, { preset: string; top: number; right: number; bottom: number; left: number }>
  pageChromeByPanelId?: Record<string, StoredPageChrome>
}

/**
 * 页面设置的读写源。
 *
 * 画布页由 documentStore 托管；知识库文档页没有托管 store，
 * 宿主（DocView）自己持有文档 JSON，通过这个桥把设置读写到文档上。
 */
export interface PanelSettingsBridge {
  pageSizeMap: () => Record<string, string> | null | undefined
  pageMarginMap: () => Record<string, { preset: string; top: number; right: number; bottom: number; left: number }> | null | undefined
  chromeMap: () => Record<string, StoredPageChrome> | null | undefined
  setPageSize: (panelId: string, size: RtePageSizeId) => void
  setPageMargin: (panelId: string, margin: PageMargin, pageIsPaper: boolean) => void
  setChrome: (panelId: string, chrome: StoredPageChrome) => void
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/** 从文档 current_data 里取出页面设置三张表。 */
export function panelSettingsMaps(currentData: unknown): PanelSettingsMaps {
  const root = asRecord(currentData)
  if (!root) return {}
  const out: PanelSettingsMaps = {}
  const size = asRecord(root.pageSizeByPanelId)
  if (size) out.pageSizeByPanelId = size as Record<string, string>
  const margin = asRecord(root.pageMarginByPanelId)
  if (margin) out.pageMarginByPanelId = margin as PanelSettingsMaps['pageMarginByPanelId']
  const chrome = asRecord(root.pageChromeByPanelId)
  if (chrome) out.pageChromeByPanelId = chrome as Record<string, StoredPageChrome>
  return out
}

export function readPanelPageSize(
  maps: PanelSettingsMaps | null | undefined,
  panelId: string | null | undefined,
): RtePageSizeId {
  return readPageSize(maps?.pageSizeByPanelId, panelId)
}

export function readPanelPageMargin(
  maps: PanelSettingsMaps | null | undefined,
  panelId: string | null | undefined,
  pageIsPaper: boolean,
): PageMargin {
  return readPageMargin(maps?.pageMarginByPanelId, panelId, pageIsPaper)
}

export function readPanelPageChrome(
  maps: PanelSettingsMaps | null | undefined,
  panelId: string | null | undefined,
) {
  return readPageChrome(maps?.pageChromeByPanelId, panelId)
}

export function writePanelPageSize(
  maps: PanelSettingsMaps | null | undefined,
  panelId: string,
  size: RtePageSizeId,
): PanelSettingsMaps {
  const next: PanelSettingsMaps = { ...(maps || {}) }
  const written = writePageSizeMap(next.pageSizeByPanelId, panelId, normalizePageSize(size))
  if (written) next.pageSizeByPanelId = written
  else delete next.pageSizeByPanelId
  return next
}

export function writePanelPageMargin(
  maps: PanelSettingsMaps | null | undefined,
  panelId: string,
  margin: PageMargin,
  pageIsPaper: boolean,
): PanelSettingsMaps {
  const next: PanelSettingsMaps = { ...(maps || {}) }
  const normalized = normalizePageMargin(margin)
  if (!normalized) return next
  const written = writePageMargin(next.pageMarginByPanelId, panelId, normalized, pageIsPaper)
  if (written) next.pageMarginByPanelId = written
  else delete next.pageMarginByPanelId
  return next
}

export function writePanelPageChrome(
  maps: PanelSettingsMaps | null | undefined,
  panelId: string,
  chrome: StoredPageChrome,
): PanelSettingsMaps {
  const next: PanelSettingsMaps = { ...(maps || {}) }
  const written = writePageChrome(
    next.pageChromeByPanelId,
    panelId,
    normalizePageChrome(chrome),
  )
  if (written) next.pageChromeByPanelId = written
  else delete next.pageChromeByPanelId
  return next
}

/** 两份页面设置是否等价（只看三张表）。 */
export function panelSettingsEqual(
  a: PanelSettingsMaps | null | undefined,
  b: PanelSettingsMaps | null | undefined,
): boolean {
  return (
    JSON.stringify(a?.pageSizeByPanelId ?? null) ===
      JSON.stringify(b?.pageSizeByPanelId ?? null) &&
    JSON.stringify(a?.pageMarginByPanelId ?? null) ===
      JSON.stringify(b?.pageMarginByPanelId ?? null) &&
    JSON.stringify(a?.pageChromeByPanelId ?? null) ===
      JSON.stringify(b?.pageChromeByPanelId ?? null)
  )
}
