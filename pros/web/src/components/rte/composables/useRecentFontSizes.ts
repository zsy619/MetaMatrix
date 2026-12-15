import { computed, ref } from 'vue'
import { FONT_SIZE_OPTIONS } from '../rteFontOptions'
import { fontSizeCaption, pushRecentValue, recentOptions } from '../../../utils/rteToolbarOptimize'

const RECENT_FONT_KEY = 'rte-recent-font-sizes'
const RECENT_FONT_LIMIT = 5

function readRecentFontSizes(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_FONT_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((item) => typeof item === 'string').slice(0, RECENT_FONT_LIMIT) : []
  } catch {
    return []
  }
}

export function useRecentFontSizes(currentFontSize: () => string) {
  const recentFontSizes = ref<string[]>(readRecentFontSizes())
  const fontSizeButtonLabel = computed(() => fontSizeCaption(currentFontSize(), FONT_SIZE_OPTIONS))
  const recentFontSizeOptions = computed(() => recentOptions(FONT_SIZE_OPTIONS, recentFontSizes.value))

  function rememberFontSize(size: string) {
    if (!size.trim()) return
    recentFontSizes.value = pushRecentValue(recentFontSizes.value, size.trim(), RECENT_FONT_LIMIT)
    try {
      localStorage.setItem(RECENT_FONT_KEY, JSON.stringify(recentFontSizes.value))
    } catch {
      /* 隐私模式 */
    }
  }

  return { recentFontSizes, fontSizeButtonLabel, recentFontSizeOptions, rememberFontSize }
}
