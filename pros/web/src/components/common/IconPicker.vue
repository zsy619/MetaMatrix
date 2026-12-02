<script setup lang="ts">
/**
 * 统一图标选择器（系统级）。
 *
 * 全站凡是有「图标 / 表情」的地方都用它：知识库节点、文档标题、画布标题、
 * 项目图标。数据来自 Unicode emoji 全量库 + 扩展符号库，按分类分组，可搜索。
 */
import { computed, onMounted, ref } from 'vue'
import { Close, Search } from '@element-plus/icons-vue'
import {
  ICON_FAVORITE_CHARS,
  ICON_GROUPS,
  ICON_SEARCH,
  ICON_TOTAL,
  type IconItem,
} from './iconData'
import { ensurePinyin, matchesPinyin } from '../../utils/rtePinyin'
import { CN_ALIAS } from '../../utils/iconAliases'
import { rankIconResults, type IconCandidate } from '../../utils/iconSearch'
import { clearIconRecents, pushIconRecent, readIconRecents } from '../../utils/iconRecents'
import { iconBadgeKind, iconBadgeText } from '../../utils/iconBadge'
import { ICON_PICKER_HEIGHT, ICON_PICKER_WIDTH } from './iconPickerSize'

const props = withDefaults(
  defineProps<{
    modelValue?: string
    /** 「恢复默认图标」按钮的目标值。 */
    defaultIcon?: string
    /** 嵌在固定弹层里时由外层定高，自己不再写死高度。 */
    embedded?: boolean
  }>(),
  { modelValue: '', defaultIcon: '', embedded: false },
)

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

const query = ref('')
const searchPlaceholder = `搜索图标（共 ${ICON_TOTAL} 个）`
const activeGroup = ref('favorites')
const recents = ref<string[]>([])

onMounted(() => {
  // 拼音检索需要 pinyin-pro，后台预热，不阻塞面板打开
  void ensurePinyin()
  recents.value = readIconRecents()
})

/** 字符 → 图标，渲染「最近使用」分组时按字符回查。 */
const ICON_BY_CHAR = new Map(ICON_SEARCH.map((item) => [item.char, item]))

/** 别名 / 拼音命中分数（0 表示未命中）。 */
function aliasScoreOf(item: IconItem, keyword: string): number {
  const aliases = CN_ALIAS[item.char]
  if (!aliases?.length) return 0
  if (aliases.some((alias) => alias.toLowerCase().includes(keyword))) return 240
  if (aliases.some((alias) => matchesPinyin(alias, keyword))) return 180
  return 0
}

const searchResults = computed(() => {
  const keyword = query.value.trim().toLowerCase()
  if (!keyword) return null
  const candidates: IconCandidate[] = ICON_SEARCH.map((item) => ({
    item,
    aliasScore: aliasScoreOf(item, keyword),
    favorite: ICON_FAVORITE_CHARS.has(item.char),
  }))
  return rankIconResults(candidates, keyword, 400)
})

/** 分类列表：「最近使用」置顶，其余按库里的规范顺序。 */
const pickerGroups = computed(() => {
  const list = ICON_GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    items: group.items,
  }))
  const recentItems = recents.value
    .map((char) => ICON_BY_CHAR.get(char))
    .filter((item): item is IconItem => !!item)
  if (!recentItems.length) return list
  return [{ key: 'recents', label: '最近使用', items: recentItems }, ...list]
})

const visibleItems = computed(() => {
  if (searchResults.value) return searchResults.value
  return pickerGroups.value.find((g) => g.key === activeGroup.value)?.items ?? []
})

/**
 * 网格小节：同一小节的图标排在同一行网格里，小节之间用标题分隔。
 *
 * 只有「数字与字母」分组带小节（00–09 … 90–99 / A–Z），
 * 其余分组是整块网格，行为与原来一致。
 */
const visibleSections = computed(() => {
  const sections: { key: string; label: string; items: IconItem[] }[] = []
  for (const item of visibleItems.value) {
    const last = sections[sections.length - 1]
    if (last && last.label === (item.section ?? '')) {
      last.items.push(item)
      continue
    }
    sections.push({ key: `${item.section ?? 'all'}:${sections.length}`, label: item.section ?? '', items: [item] })
  }
  return sections
})

/** 当前选中图标的名称（用于底部回显）。 */
const currentName = computed(
  () => ICON_SEARCH.find((item) => item.char === props.modelValue)?.name ?? '未选择',
)

/** 当前选中的是否是徽标型图标（数字 / 字母），决定底栏怎么渲染。 */
const currentBadge = computed(() => {
  const kind = iconBadgeKind(props.modelValue)
  return kind ? { kind, text: iconBadgeText(props.modelValue, kind) } : null
})

/**
 * 单个图标的徽标判定。
 *
 * 数字 / 字母看库里的 badge 字段；方块字母（🅐~🅩）没有 badge 字段，
 * 靠码点识别——它们在系统字体里只有 A/B/O/P 是彩色方块，26 个格式不统一，
 * 统一改走 CSS 方块徽标（见 styles/iconBadge.css 的 is-square）。
 */
function badgeOf(char: string) {
  const kind = iconBadgeKind(char)
  return kind ? { kind, text: iconBadgeText(char, kind) } : null
}

function pick(char: string) {
  recents.value = pushIconRecent(char)
  emit('update:modelValue', char)
}

/** 清空「最近使用」：本地存储 + 面板状态一起清。 */
function clearRecents() {
  recents.value = clearIconRecents()
}
</script>

<template>
  <div
    class="icon-picker"
    :style="props.embedded ? undefined : { width: `${ICON_PICKER_WIDTH}px`, height: `${ICON_PICKER_HEIGHT}px` }"
  >
    <div class="icon-picker__head">
      <div class="icon-picker__search">
        <el-icon class="icon-picker__search-icon"><Search /></el-icon>
        <input
          v-model="query"
          class="icon-picker__search-input"
          type="text"
          :placeholder="searchPlaceholder"
          aria-label="搜索图标"
        />
        <button
          v-if="query"
          type="button"
          class="icon-picker__search-clear"
          aria-label="清空搜索"
          @click="query = ''"
        >
          <el-icon><Close /></el-icon>
        </button>
      </div>
      <span v-if="searchResults" class="icon-picker__count">
        匹配 <b>{{ searchResults.length }}</b> 个
      </span>
    </div>

    <div v-if="!searchResults" class="icon-picker__tabs" role="tablist" aria-label="图标分类">
      <button
        v-for="group in pickerGroups"
        :key="group.key"
        type="button"
        role="tab"
        class="icon-picker__tab"
        :class="{ 'is-on': activeGroup === group.key }"
        :aria-selected="activeGroup === group.key"
        @click="activeGroup = group.key"
      >
        <span class="icon-picker__tab-label">{{ group.label }}</span>
        <span class="icon-picker__tab-count">{{ group.items.length }}</span>
      </button>
    </div>

    <div class="icon-picker__grid" role="listbox" aria-label="图标列表">
      <template v-for="section in visibleSections" :key="section.key">
        <div v-if="section.label" class="icon-picker__section">{{ section.label }}</div>
        <div class="icon-picker__rows">
          <button
            v-for="item in section.items"
            :key="item.char"
            type="button"
            class="icon-picker__item"
            :class="{ 'is-on': item.char === props.modelValue }"
            :title="item.name"
            :aria-label="item.name"
            :aria-selected="item.char === props.modelValue"
            role="option"
            @click="pick(item.char)"
          >
            <span
              v-if="badgeOf(item.char)"
              class="mm-icon-badge"
              :class="`is-${badgeOf(item.char)!.kind}`"
            >{{ badgeOf(item.char)!.text }}</span>
            <span v-else class="icon-picker__glyph">{{ item.char }}</span>
          </button>
        </div>
      </template>
      <div v-if="!visibleItems.length" class="icon-picker__empty">
        <el-icon class="icon-picker__empty-icon"><Search /></el-icon>
        <span>没有匹配的图标</span>
        <button type="button" class="icon-picker__empty-reset" @click="query = ''">清空搜索</button>
      </div>
    </div>

    <div class="icon-picker__foot">
      <div class="icon-picker__current">
        <span class="icon-picker__current-icon">
          <span
            v-if="currentBadge"
            class="mm-icon-badge"
            :class="`is-${currentBadge.kind}`"
          >{{ currentBadge.text }}</span>
          <span v-else>{{ props.modelValue || '—' }}</span>
        </span>
        <span class="icon-picker__current-text">
          <span class="icon-picker__current-label">当前图标</span>
          <span class="icon-picker__current-name">{{ currentName }}</span>
        </span>
      </div>
      <button
        v-if="props.defaultIcon"
        type="button"
        class="icon-picker__reset"
        @click="pick(props.defaultIcon)"
      >
        恢复默认
      </button>
      <button
        v-if="recents.length"
        type="button"
        class="icon-picker__clear-recents"
        title="清空最近使用的图标"
        @click="clearRecents"
      >
        清空最近
      </button>
    </div>
  </div>
</template>

<style scoped>
/*
 * 玻璃拟态：外壳、搜索框、分类胶囊、网格、底栏全部用 --glass-* 令牌；
 * 图标本身是字形（纸面），保持清晰不透明。
 */
.icon-picker {
  display: flex;
  flex-direction: column;
  color: #1f2733;
  background: var(--glass-bg-strong);
  backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
  -webkit-backdrop-filter: blur(var(--glass-blur)) saturate(var(--glass-saturate));
  border: 1px solid var(--glass-border);
  border-radius: 14px;
  box-shadow: var(--glass-shadow);
  overflow: hidden;
}
.icon-picker__head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 12px 8px;
}
.icon-picker__search {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 8px 0 10px;
  border: 1px solid var(--glass-border);
  border-radius: 10px;
  background: var(--glass-bg);
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}
.icon-picker__search:focus-within {
  background: var(--glass-bg-strong);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.18);
}
.icon-picker__search-icon {
  color: rgba(15, 23, 42, 0.5);
  font-size: 14px;
  flex-shrink: 0;
}
.icon-picker__search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  font-size: 13px;
  color: #1f2733;
  outline: none;
}
.icon-picker__search-input::placeholder {
  color: rgba(15, 23, 42, 0.45);
}
.icon-picker__search-clear {
  display: flex;
  align-items: center;
  border: 0;
  padding: 2px;
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.08);
  color: rgba(15, 23, 42, 0.55);
  font-size: 12px;
  cursor: pointer;
}
.icon-picker__search-clear:hover {
  background: rgba(15, 23, 42, 0.14);
  color: #1f2733;
}
.icon-picker__count {
  flex-shrink: 0;
  padding: 3px 9px;
  border-radius: 999px;
  background: rgba(37, 99, 235, 0.12);
  color: #1d4ed8;
  font-size: 12px;
  white-space: nowrap;
}
.icon-picker__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  padding: 0 12px 10px;
  max-height: 124px;
  overflow-y: auto;
  scrollbar-width: thin;
  /* 分组多时底部渐隐，提示还可以继续滚动 */
  mask-image: linear-gradient(180deg, #000 0, #000 calc(100% - 14px), transparent 100%);
  -webkit-mask-image: linear-gradient(180deg, #000 0, #000 calc(100% - 14px), transparent 100%);
}
.icon-picker__tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.5);
  padding: 3px 9px;
  font-size: 11.5px;
  color: rgba(15, 23, 42, 0.72);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease,
    transform 0.15s ease, box-shadow 0.15s ease;
}
.icon-picker__tab:hover {
  background: var(--glass-bg-hover);
  transform: translateY(-1px);
  box-shadow: var(--glass-shadow-sm);
}
.icon-picker__tab.is-on {
  background: rgba(37, 99, 235, 0.14);
  border-color: rgba(37, 99, 235, 0.45);
  color: #1d4ed8;
  font-weight: 600;
}
.icon-picker__tab:focus-visible {
  outline: 2px solid rgba(37, 99, 235, 0.6);
  outline-offset: 1px;
}
.icon-picker__tab-count {
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.08);
  font-size: 11px;
  line-height: 16px;
  color: rgba(15, 23, 42, 0.55);
}
.icon-picker__tab.is-on .icon-picker__tab-count {
  background: rgba(37, 99, 235, 0.16);
  color: #1d4ed8;
}
.icon-picker__grid {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  max-height: none;
  overflow-y: auto;
  padding: 10px 12px 12px;
  border-top: 1px solid var(--glass-ring);
  scrollbar-width: thin;
  scrollbar-color: rgba(15, 23, 42, 0.18) transparent;
}
.icon-picker__rows {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(34px, 1fr));
  gap: 4px;
}
/* 小节标题：把 00~99 按十位、A~Z 单独分段，不再是一堵连续格子墙 */
.icon-picker__section {
  padding: 10px 2px 5px;
  font-size: 11px;
  font-weight: 600;
  line-height: 14px;
  letter-spacing: 0.6px;
  color: var(--tg-text-3, #8e8e8e);
  border-top: 1px solid rgba(15, 23, 42, 0.06);
}
.icon-picker__section:first-child {
  padding-top: 2px;
  border-top: 0;
}
.icon-picker__grid::-webkit-scrollbar {
  width: 6px;
}
.icon-picker__grid::-webkit-scrollbar-thumb {
  border-radius: 3px;
  background: rgba(15, 23, 42, 0.18);
}
.icon-picker__item {
  position: relative;
  height: 34px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease, transform 0.12s ease,
    box-shadow 0.12s ease;
}
.icon-picker__item:hover {
  background: var(--glass-bg-hover);
  transform: translateY(-1px);
  box-shadow: var(--glass-shadow-sm);
}
.icon-picker__item.is-on {
  border-color: rgba(37, 99, 235, 0.6);
  background: rgba(37, 99, 235, 0.14);
}
.icon-picker__item.is-on::after {
  content: '';
  position: absolute;
  right: 3px;
  bottom: 3px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #2563eb;
}
.icon-picker__item:focus-visible {
  outline: 2px solid rgba(37, 99, 235, 0.6);
  outline-offset: 1px;
}
.icon-picker__empty {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 28px 0;
  font-size: 12px;
  color: rgba(15, 23, 42, 0.5);
}
.icon-picker__empty-icon {
  font-size: 22px;
  color: rgba(15, 23, 42, 0.25);
}
.icon-picker__empty-reset {
  border: 0;
  background: none;
  padding: 0;
  font-size: 12px;
  color: #1d4ed8;
  cursor: pointer;
}
.icon-picker__foot {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-top: 1px solid var(--glass-ring);
  background: var(--glass-bg-soft);
}
.icon-picker__current {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.icon-picker__current-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 9px;
  border: 1px solid var(--glass-border);
  background: rgba(255, 255, 255, 0.55);
  font-size: 17px;
}
/* 底栏「当前图标」里的徽标比网格里小一号 */
.icon-picker__current-icon .mm-icon-badge {
  --mm-badge-size: 20px;
  --mm-badge-font: 11px;
}
.icon-picker__current-icon .mm-icon-badge.is-letter {
  --mm-badge-font: 12px;
}
.icon-picker__current-icon .mm-icon-badge.is-city {
  --mm-badge-font: 12px;
}
.icon-picker__current-icon .mm-icon-badge.is-text {
  --mm-badge-font: 12px;
}
.icon-picker__current-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.icon-picker__current-label {
  font-size: 11px;
  color: rgba(15, 23, 42, 0.5);
}
.icon-picker__current-name {
  font-size: 12px;
  color: rgba(15, 23, 42, 0.75);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.icon-picker__reset {
  margin-left: auto;
  border: 1px solid var(--glass-border);
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.55);
  padding: 5px 11px;
  font-size: 12px;
  color: rgba(15, 23, 42, 0.75);
  cursor: pointer;
  transition: background 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
}
.icon-picker__reset:hover {
  background: var(--glass-bg-hover);
  transform: translateY(-1px);
  box-shadow: var(--glass-shadow-sm);
}
/* 清空最近使用：与「恢复默认」同款按钮，弱化处理（次要操作） */
.icon-picker__clear-recents {
  flex: none;
  border: 0;
  border-radius: 9px;
  background: rgba(15, 23, 42, 0.06);
  padding: 5px 11px;
  font-size: 12px;
  color: rgba(15, 23, 42, 0.62);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.icon-picker__clear-recents:hover {
  background: rgba(15, 23, 42, 0.1);
  color: rgba(15, 23, 42, 0.85);
}
@media (prefers-reduced-motion: reduce) {
  .icon-picker__item,
  .icon-picker__tab,
  .icon-picker__reset {
    transition: none;
  }
  .icon-picker__clear-recents {
    transition: none;
  }
  .icon-picker__item:hover,
  .icon-picker__tab:hover,
  .icon-picker__reset:hover {
    transform: none;
  }
}
</style>
