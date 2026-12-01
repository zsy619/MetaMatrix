const KEY_PREFIX = 'mm.publish.'

export type PublishSettings = {
  scope: 'space' | 'internal' | 'public'
  watermark: boolean
  at: number
}

export function publishStorageKey(panelId: string): string {
  return KEY_PREFIX + (panelId || 'doc')
}

export function readPublishSettings(raw: string | null): PublishSettings | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<PublishSettings>
    if (parsed.scope !== 'space' && parsed.scope !== 'internal' && parsed.scope !== 'public') return null
    return { scope: parsed.scope, watermark: !!parsed.watermark, at: Number(parsed.at) || 0 }
  } catch {
    return null
  }
}

export function normalizePublishScope(value: string): PublishSettings['scope'] {
  if (value === 'internal' || value === 'public' || value === 'space') return value
  return 'space'
}
