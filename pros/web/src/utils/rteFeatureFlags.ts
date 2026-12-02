/**
 * 089 · 编辑器灰度开关。
 *
 * 目的：新能力（命令面板、懒渲染、表格排序……）上线时默认全关，
 * 按用户 / 项目 / 百分比逐步放量，出问题一键回退，不用回滚发版。
 *
 * 判定优先级（从高到低）：
 * 1. 本地人工覆盖（setOverride）：最高优先级，便于线上临时救火；
 * 2. 开关定义里显式放行的用户 id / 项目 id；
 * 3. 百分比放量（按用户 id 稳定散列，同一用户每次结果一致）；
 * 4. 都没命中 → 关闭。
 *
 * 存储说明：localStorage 只存「开关状态」这类非鉴权数据；
 * 令牌仍然只来自 Pinia 的 useUserStore().token，本模块不碰令牌。
 */

/** 开关存储键（localStorage）。 */
export const RTE_FEATURE_FLAGS_KEY = 'mm.rte.feature-flags'

/** 开关判定上下文。 */
export interface FlagContext {
  /** 当前用户 id */
  userId?: string | null
  /** 当前项目 id */
  projectId?: string | null
}

/** 一个开关的定义。 */
export interface FlagDefinition {
  /** 开关 key */
  key: string
  /** 说明（给调试面板看） */
  description: string
  /** 显式放行的用户 id 列表 */
  users?: string[]
  /** 显式放行的项目 id 列表 */
  projects?: string[]
  /** 百分比放量（0~100），按用户 id 稳定散列；没有用户 id 时不生效 */
  percent?: number
}

/**
 * 开关清单。
 *
 * 这里登记的是「新增能力」的开关，全部默认关闭（users / projects / percent 留空）。
 * 灰度时在对应字段填入测试用户 id、项目 id 或放量百分比即可，无需改调用处代码。
 */
export const RTE_FEATURE_FLAGS: FlagDefinition[] = [
  { key: 'rte.commandPalette', description: '命令面板（⌘K）' },
  { key: 'rte.shortcutCustomizer', description: '快捷键自定义面板' },
  { key: 'rte.blockReference', description: '块级引用（引用定位到段 / 表 / 图）' },
  { key: 'rte.blockComment', description: '块级评论串' },
  { key: 'rte.blockLock', description: '块级编辑锁（他人正在编辑的块显示占用态）' },
  { key: 'rte.tableSortFilter', description: '表格排序与筛选' },
  { key: 'rte.tableColumnWidth', description: '表格列宽持久化' },
  { key: 'rte.lazyRender', description: '十万字级块级懒渲染' },
  { key: 'rte.virtualTable', description: '大表格虚拟滚动' },
  { key: 'rte.versionBlockMerge', description: '版本差异按块逐项合并' },
  { key: 'rte.commandBus', description: '编辑命令统一总线（工具栏 / 快捷键共用命令表）' },
  { key: 'rte.crashRecovery', description: '崩溃自动恢复（未保存正文暂存与恢复提示）' },
  { key: 'rte.autoFlush', description: '长时编辑强制落盘' },
  { key: 'rte.perfMetrics', description: '编辑器性能与可观测性采集' },
]

/** localStorage 的最小接口，便于测试注入。 */
export interface FlagStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface FlagOptions {
  /** 注入的存储，默认 localStorage */
  storage?: FlagStorage | null
}

function defaultStorage(): FlagStorage | null {
  try {
    const storage = globalThis.localStorage
    return storage ?? null
  } catch {
    return null
  }
}

function resolveStorage(options: FlagOptions): FlagStorage | null {
  if ('storage' in options) return options.storage ?? null
  return defaultStorage()
}

/** 读取全部人工覆盖（key → boolean）。 */
export function readOverrides(options: FlagOptions = {}): Record<string, boolean> {
  const storage = resolveStorage(options)
  if (!storage) return {}
  try {
    const raw = storage.getItem(RTE_FEATURE_FLAGS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const result: Record<string, boolean> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'boolean') result[key] = value
    }
    return result
  } catch {
    return {}
  }
}

function writeOverrides(overrides: Record<string, boolean>, options: FlagOptions): void {
  const storage = resolveStorage(options)
  if (!storage) return
  try {
    if (!Object.keys(overrides).length) {
      storage.removeItem(RTE_FEATURE_FLAGS_KEY)
      return
    }
    storage.setItem(RTE_FEATURE_FLAGS_KEY, JSON.stringify(overrides))
  } catch {
    // 隐私模式 / 配额满：覆盖失败就退回「按定义判定」，不阻塞功能。
  }
}

/**
 * 人工覆盖某个开关。
 *
 * @param flag 开关 key
 * @param value true 开启 / false 关闭 / null 清除覆盖（回到定义口径）
 */
export function setOverride(
  flag: string,
  value: boolean | null,
  options: FlagOptions = {},
): void {
  if (!flag) return
  const overrides = readOverrides(options)
  if (value === null) delete overrides[flag]
  else overrides[flag] = value
  writeOverrides(overrides, options)
}

/** 清除全部人工覆盖。 */
export function resetOverrides(options: FlagOptions = {}): void {
  writeOverrides({}, options)
}

/** FNV-1a 32 位散列：同一用户 id 每次得到同样的桶位。 */
function stableHash(input: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

/**
 * 判断开关是否开启。
 *
 * 默认关闭：没有覆盖、没命中放行名单、没命中百分比放量时返回 false。
 */
export function isEnabled(
  flag: string,
  ctx: FlagContext = {},
  options: FlagOptions = {},
): boolean {
  const override = readOverrides(options)[flag]
  if (typeof override === 'boolean') return override

  const definition = RTE_FEATURE_FLAGS.find((item) => item.key === flag)
  if (!definition) return false

  const userId = ctx.userId ?? ''
  const projectId = ctx.projectId ?? ''
  if (userId && definition.users?.includes(userId)) return true
  if (projectId && definition.projects?.includes(projectId)) return true
  if (definition.percent && userId) {
    const bucket = stableHash(userId) % 100
    if (bucket < definition.percent) return true
  }
  return false
}

/** 开关列表 + 当前判定结果，供调试面板展示。 */
export function listFlags(
  ctx: FlagContext = {},
  options: FlagOptions = {},
): Array<FlagDefinition & { enabled: boolean; override: boolean | null }> {
  const overrides = readOverrides(options)
  return RTE_FEATURE_FLAGS.map((definition) => ({
    ...definition,
    enabled: isEnabled(definition.key, ctx, options),
    override: typeof overrides[definition.key] === 'boolean' ? overrides[definition.key] : null,
  }))
}
