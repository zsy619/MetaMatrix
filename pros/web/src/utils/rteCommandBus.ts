/**
 * 编辑器命令总线（清单 #94）。
 *
 * 为什么需要它：工具栏、快捷键、斜杠菜单、右键菜单、命令面板
 * 各自维护一份「动作实现」，同一个动作（比如「加粗」）会在五处重复，
 * 于是「加了新动作要改五个地方」「某个入口漏了快捷键」这类问题反复出现。
 *
 * 总线把动作收敛成一张命令表：每条命令有稳定 id、标题、分组、可选快捷键，
 * 各入口只负责「触发 id」，具体怎么做由命令自己决定。
 * 这样新增一个动作 = 注册一条命令，所有入口自动可用。
 */

export type RteCommandGroup = '编辑' | '插入' | '表格' | '视图' | '导航' | '协作' | '工具'

export type RteCommandContext = {
  /** 当前编辑器实例；命令面板等宿主可能没有编辑器，此时为 null。 */
  editor: unknown
  /** 是否处于编辑态（只读态下大部分编辑命令应禁用）。 */
  editable: boolean
}

export type RteCommand = {
  /** 稳定标识，快捷键与命令面板都按它索引。 */
  id: string
  /** 面板里展示的标题。 */
  title: string
  /** 分组，面板按它分区。 */
  group: RteCommandGroup
  /** 关键词，命令面板搜索用（中文/英文都可）。 */
  keywords?: string[]
  /** 默认快捷键，形如 'Mod-k'、'Mod-Shift-7'。 */
  shortcut?: string
  /**
   * 是否由命令层独占这个键位。
   *
   * true  = 命令层负责监听并执行（⌘J 开命令面板这类新键位）；
   * false = 键位是编辑器内置的（⌘B 加粗），只用于展示，不能在这里改，
   *         否则会和 ProseMirror keymap 抢同一个键（按一次触发两次）。
   */
  ownsShortcut?: boolean
  /** 是否可用；不传视为始终可用。 */
  enabled?: (ctx: RteCommandContext) => boolean
  /** 可在快捷键面板改键位；默认键位为空时也允许用户自己绑。 */
  bindable?: boolean
  /** 执行；返回 false 表示执行失败（宿主可据此提示）。 */
  run: (ctx: RteCommandContext) => boolean | void | Promise<boolean | void>
}

export type RteCommandBus = {
  register: (command: RteCommand) => () => void
  registerAll: (commands: RteCommand[]) => () => void
  unregister: (id: string) => void
  get: (id: string) => RteCommand | undefined
  list: () => RteCommand[]
  /** 执行命令；命令不存在或被禁用时返回 false。 */
  dispatch: (id: string, ctx: RteCommandContext) => Promise<boolean>
  /** 订阅命令表变化（注册/注销），命令面板用它刷新列表。 */
  subscribe: (listener: () => void) => () => void
}

/**
 * 创建命令总线。做成工厂而不是单例，是为了能在测试里造一个干净实例，
 * 避免测试之间互相污染（单例在应用里由 rteCommandBus 导出）。
 */
export function createCommandBus(): RteCommandBus {
  const commands = new Map<string, RteCommand>()
  const listeners = new Set<() => void>()

  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        // 订阅者自己的异常不该影响总线：命令表刷新失败时不能连带阻断编辑。
      }
    }
  }

  const register = (command: RteCommand): (() => void) => {
    if (!command?.id) throw new Error('命令必须带 id')
    commands.set(command.id, command)
    notify()
    return () => {
      unregister(command.id)
    }
  }

  const unregister = (id: string) => {
    if (commands.delete(id)) notify()
  }

  const registerAll = (list: RteCommand[]): (() => void) => {
    const disposers = list.map((command) => register(command))
    return () => {
      for (const dispose of disposers) dispose()
    }
  }

  const get = (id: string) => commands.get(id)

  const list = () =>
    [...commands.values()].sort((a, b) => a.title.localeCompare(b.title, 'zh-Hans-CN'))

  const dispatch = async (id: string, ctx: RteCommandContext) => {
    const command = commands.get(id)
    if (!command) return false
    if (command.enabled && !command.enabled(ctx)) return false
    const result = await command.run(ctx)
    return result !== false
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  return { register, registerAll, unregister, get, list, dispatch, subscribe }
}

/** 应用级命令总线。 */
export const rteCommandBus = createCommandBus()

/** 命令 id 常量：避免各处硬编码字符串导致改名漏改。 */
export const RTE_COMMAND = {
  openCommandPalette: 'rte.openCommandPalette',
  openShortcuts: 'rte.openShortcuts',
  toggleMultiSelect: 'rte.toggleMultiSelect',
  clearMultiSelect: 'rte.clearMultiSelect',
  copyBlocks: 'rte.copyBlocks',
  cutBlocks: 'rte.cutBlocks',
  pasteBlocks: 'rte.pasteBlocks',
} as const
