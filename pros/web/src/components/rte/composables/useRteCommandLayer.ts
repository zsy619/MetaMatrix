/**
 * 编辑器「命令层」：命令面板 + 快捷键自定义 + 多段选择（清单 #1 / #2 / #3 / #94）。
 *
 * 这三件事共用一套基础设施，拆开做反而更乱：
 * - 命令面板需要一个**命令表**；
 * - 快捷键自定义需要知道「有哪些命令、各自默认键位是什么」；
 * - 多段选择产生的「批量加粗 / 批量删除」本身也是命令。
 *
 * 所以这里把三者收敛到一个 composable：
 *  - `commands`：注册到 `rteCommandBus` 的命令表；
 *  - `paletteOpen` / `shortcutsOpen`：两个面板的开关；
 *  - `ranges` / `multiSelectBar`：多段选择的选区集合与浮条位置。
 *
 * 单独抽成 composable 的另一个原因：`RichTextEditor.vue` 已经 9000+ 行，
 * 把这一坨逻辑塞进去只会让文件更难维护。
 */
import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import {
  applyToRanges,
  deleteCurrentSelection,
  rangeFromSelection,
  toggleRange,
  type RteRange,
} from '../../../utils/rteMultiRanges'
import {
  RTE_COMMAND,
  rteCommandBus,
  type RteCommand,
  type RteCommandContext,
} from '../../../utils/rteCommandBus'
import {
  buildKeymap,
  readOverrides,
  resolveShortcut,
  shortcutMatches,
  type RteKeyEvent,
  type RteKeymapEntry,
} from '../../../utils/rteKeymap'

const multiSelectPluginKey = new PluginKey('rteMultiSelect')

type EditorLike = {
  isEditable: boolean
  state: {
    selection: { from: number; to: number; anchor: number; head: number }
    doc: { textBetween: (from: number, to: number, blockSeparator?: string) => string }
  }
  commands: Record<string, (...args: any[]) => { run: () => boolean }>
  view?: {
    coordsAtPos: (pos: number) => { top: number; left: number; bottom: number }
    dom: HTMLElement
  }
  on: (event: string, cb: (...args: any[]) => void) => void
  off: (event: string, cb: (...args: any[]) => void) => void
}

export type RteCommandLayer = {
  paletteOpen: Ref<boolean>
  shortcutsOpen: Ref<boolean>
  multiSelectOn: Ref<boolean>
  ranges: Ref<RteRange[]>
  multiSelectBar: Ref<{ visible: boolean; top: number; left: number; count: number; chars: number }>
  commands: Ref<RteCommand[]>
  keymapEntries: Ref<RteKeymapEntry[]>
  shortcutText: Ref<Record<string, string>>
  openPalette: () => void
  closePalette: () => void
  openShortcuts: () => void
  closeShortcuts: () => void
  toggleMultiSelect: () => void
  clearMultiSelect: () => void
  runCommand: (id: string) => Promise<void>
  /** 按键命中键位表时执行对应命令；返回 true 表示已处理（宿主应 preventDefault）。 */
  handleShortcut: (event: KeyboardEvent) => boolean
  applyToRanges: (action: (editor: unknown) => boolean | void) => void
  /** 删除所有选中区间，并清空选区集合（文本已移除，区间位置全部失效）。 */
  removeRanges: () => void
}

/**
 * 编辑器引用。
 * 宿主传的是 `useRteExtensions` 返回的 `{ get value() }` 包装对象，
 * 不是 Vue 的 `Ref`，所以这里用鸭子类型而不是 `Ref<T>`。
 */
export type RteEditorRef = { value: unknown }

/** 把 'Mod-Shift-7' 显示成 '⌘⇧7'（macOS）/ 'Ctrl+Shift+7'（其它）。 */
function formatShortcut(shortcut: string, isMac: boolean): string {
  if (!shortcut) return ''
  const parts = shortcut.split('-')
  if (isMac) {
    return parts
      .map((part) => {
        const lower = part.toLowerCase()
        if (lower === 'mod') return '⌘'
        if (lower === 'ctrl') return '⌃'
        if (lower === 'shift') return '⇧'
        if (lower === 'alt' || lower === 'option') return '⌥'
        return part.length === 1 ? part.toUpperCase() : part
      })
      .join('')
  }
  return parts
    .map((part) => {
      const lower = part.toLowerCase()
      if (lower === 'mod' || lower === 'ctrl') return 'Ctrl'
      if (lower === 'shift') return 'Shift'
      if (lower === 'alt' || lower === 'option') return 'Alt'
      return part.length === 1 ? part.toUpperCase() : part
    })
    .join('+')
}

export function useRteCommandLayer(editor: RteEditorRef): RteCommandLayer {
  const paletteOpen = ref(false)
  const shortcutsOpen = ref(false)
  const multiSelectOn = ref(false)
  const ranges = ref<RteRange[]>([])
  const commands = ref<RteCommand[]>([])
  const keymapEntries = ref<RteKeymapEntry[]>([])
  const shortcutText = ref<Record<string, string>>({})
  const multiSelectBar = ref({ visible: false, top: 0, left: 0, count: 0, chars: 0 })

  const isMac = ref(false)
  const ed = () => (editor.value ?? null) as EditorLike | null
  function detectMac() {
    const nav = globalThis.navigator as { platform?: string; userAgent?: string } | undefined
    isMac.value = /Mac|iPhone|iPad/i.test(nav?.platform ?? nav?.userAgent ?? '')
  }
  detectMac()

  /** 命令表：工具栏能做的，这里都能做，且只有一处实现。 */
  function buildCommands(): RteCommand[] {
    const ctx = (): RteCommandContext => ({
      editor: ed(),
      editable: !!ed()?.isEditable,
    })
    const cmd = (id: string, title: string, group: RteCommand['group'], run: () => void, shortcut?: string, keywords?: string[]) => ({
      id,
      title,
      group,
      keywords,
      shortcut,
      run: () => {
        run()
      },
    })
    const list: RteCommand[] = [
      {
        ...cmd(RTE_COMMAND.openCommandPalette, '命令面板…', '工具', () => openPalette(), 'Mod-j', ['命令', 'command', 'palette']),
        ownsShortcut: true,
      },
      {
        ...cmd(RTE_COMMAND.openShortcuts, '快捷键设置', '工具', () => openShortcuts(), 'Mod-Shift-/', ['快捷键', 'keymap', 'shortcut']),
        ownsShortcut: true,
      },
      {
        ...cmd(RTE_COMMAND.toggleMultiSelect, '多段选择', '编辑', () => toggleMultiSelect(), 'Mod-Shift-b', ['多选', 'multi', 'select']),
        ownsShortcut: true,
      },
      cmd(RTE_COMMAND.clearMultiSelect, '清除多段选择', '编辑', () => clearMultiSelect(), undefined, ['清除', 'clear']),
      cmd('rte.bold', '加粗', '编辑', () => runEditorCommand('toggleBold'), 'Mod-b', ['粗体', 'bold']),
      cmd('rte.italic', '斜体', '编辑', () => runEditorCommand('toggleItalic'), 'Mod-i', ['italic']),
      cmd('rte.underline', '下划线', '编辑', () => runEditorCommand('toggleUnderline'), 'Mod-u', ['underline']),
      cmd('rte.strike', '删除线', '编辑', () => runEditorCommand('toggleStrike'), 'Mod-Shift-x', ['strike']),
      cmd('rte.code', '行内代码', '编辑', () => runEditorCommand('toggleCode'), 'Mod-e', ['code']),
      cmd('rte.h1', '标题 1', '插入', () => runEditorCommand('toggleHeading', { level: 1 }), undefined, ['heading']),
      cmd('rte.h2', '标题 2', '插入', () => runEditorCommand('toggleHeading', { level: 2 }), undefined, ['heading']),
      cmd('rte.h3', '标题 3', '插入', () => runEditorCommand('toggleHeading', { level: 3 }), undefined, ['heading']),
      cmd('rte.bulletList', '无序列表', '插入', () => runEditorCommand('toggleBulletList'), 'Mod-Shift-8', ['list']),
      cmd('rte.orderedList', '有序列表', '插入', () => runEditorCommand('toggleOrderedList'), 'Mod-Shift-7', ['list']),
      cmd('rte.taskList', '任务列表', '插入', () => runEditorCommand('toggleTaskList'), undefined, ['task', 'todo']),
      cmd('rte.blockquote', '引用', '插入', () => runEditorCommand('toggleBlockquote'), undefined, ['quote']),
      cmd('rte.codeBlock', '代码块', '插入', () => runEditorCommand('toggleCodeBlock'), 'Mod-Alt-c', ['code']),
      cmd('rte.horizontalRule', '分隔线', '插入', () => runEditorCommand('setHorizontalRule'), undefined, ['hr', 'divider']),
      cmd('rte.table', '插入表格', '插入', () => runEditorCommand('insertTable', { rows: 3, cols: 3, withHeaderRow: true }), undefined, ['table', '表格']),
      cmd('rte.undo', '撤销', '编辑', () => runEditorCommand('undo'), 'Mod-z', ['undo']),
      cmd('rte.redo', '重做', '编辑', () => runEditorCommand('redo'), 'Mod-Shift-z', ['redo']),
    ]
    void ctx
    return list
  }

  /**
   * 执行一条编辑器命令。
   *
   * TipTap v3 的 `editor.commands.X()` 直接返回 boolean（不再返回带 `.run()` 的链），
   * 链式调用统一走 `editor.chain().X().run()`，所以这里只走 chain 一条路径。
   */
  function runEditorCommand(name: string, ...args: unknown[]): boolean {
    const editor = ed() as unknown as {
      chain?: () => Record<string, (...a: unknown[]) => { run: () => boolean }>
    }
    const chain = editor?.chain?.()
    const fn = chain?.[name]
    if (typeof fn !== 'function') return false
    try {
      return fn.apply(chain, args).run()
    } catch {
      return false
    }
  }

  function syncKeymap() {
    const overrides = readOverrides()
    keymapEntries.value = commands.value
      .filter((command) => !!command.shortcut)
      .map((command) => ({
        commandId: command.id,
        title: command.title,
        defaultShortcut: command.shortcut ?? '',
        builtin: !command.ownsShortcut,
      }))
    const map = buildKeymap(keymapEntries.value, overrides)
    const text: Record<string, string> = {}
    for (const [id, shortcut] of Object.entries(map)) {
      if (shortcut) text[id] = formatShortcut(shortcut, isMac.value)
    }
    shortcutText.value = text
  }

  function openPalette() {
    paletteOpen.value = true
  }
  function closePalette() {
    paletteOpen.value = false
  }
  function openShortcuts() {
    shortcutsOpen.value = true
  }
  function closeShortcuts() {
    shortcutsOpen.value = false
  }

  function toggleMultiSelect() {
    multiSelectOn.value = !multiSelectOn.value
    if (!multiSelectOn.value) clearMultiSelect()
  }

  function clearMultiSelect() {
    ranges.value = []
    multiSelectBar.value = { visible: false, top: 0, left: 0, count: 0, chars: 0 }
  }

  /** 把一段文字计入多选集合（⌘ + 拖选）。 */
  function addRange(range: RteRange) {
    ranges.value = toggleRange(ranges.value, range)
    updateBar()
  }

  function updateBar() {
    const list = ranges.value
    if (!list.length || !ed()?.view) {
      multiSelectBar.value = { visible: false, top: 0, left: 0, count: 0, chars: 0 }
      return
    }
    const last = list[list.length - 1]
    let chars = 0
    for (const range of list) {
      chars += ed()!.state.doc.textBetween(range.from, range.to, '').length
    }
    let top = 0
    let left = 0
    try {
      const coords = ed()!.view!.coordsAtPos(last.to)
      top = coords.top - 10
      left = coords.left
    } catch {
      top = 0
      left = 0
    }
    multiSelectBar.value = { visible: true, top, left, count: list.length, chars }
  }

  /** 对所有选中区间执行同一个动作。 */
  function applyToRangesAction(action: (editor: unknown) => boolean | void) {
    if (!ed()) return
    applyToRanges(ed() as unknown as Parameters<typeof applyToRanges>[0], ranges.value, action)
    updateBar()
  }

  /**
   * 删除所有选中区间。
   *
   * 删除是破坏性操作：文本没了之后原来的区间位置全部失效，
   * 再拿旧位置算字数会得到错误的数字，所以删除后直接清空选区集合。
   */
  function removeRanges() {
    if (!ed()) return
    try {
      applyToRanges(
        ed() as unknown as Parameters<typeof applyToRanges>[0],
        ranges.value,
        (editor) => {
          deleteCurrentSelection(editor)
        },
      )
    } finally {
      // 无论删除是否成功，选区集合都要清掉：区间位置已经不可信。
      clearMultiSelect()
    }
  }

  /**
   * 按键 → 命令。
   *
   * 键位表 = 默认键位 + 用户覆盖（localStorage）。
   * 命中即执行，并吞掉这次按键（避免同时触发浏览器默认行为）。
   */
  function handleShortcut(event: KeyboardEvent): boolean {
    const entries = keymapEntries.value
    if (!entries.length) return false
    const keyEvent: RteKeyEvent = {
      key: event.key,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
    }
    const overrides = readOverrides()
    for (const entry of entries) {
      // 内置键位由编辑器自己的 keymap 处理，这里不能重复执行（会触发两次）。
      if (entry.builtin) continue
      const shortcut = resolveShortcut(entry.commandId, entries, overrides)
      if (!shortcut) continue
      if (!shortcutMatches(keyEvent, shortcut, isMac.value)) continue
      event.preventDefault()
      void runCommand(entry.commandId)
      return true
    }
    return false
  }

  async function runCommand(id: string) {
    const command = rteCommandBus.get(id)
    if (!command) return
    closePalette()
    await rteCommandBus.dispatch(id, { editor: ed(), editable: !!ed()?.isEditable })
  }

  // —— ProseMirror 插件：⌘ + 拖选捕获多段 ——
  let pendingStart: { x: number; y: number } | null = null
  const multiSelectPlugin = new Plugin({
    key: multiSelectPluginKey,
    props: {
      handleDOMEvents: {
        mousedown: (_view, event) => {
          if (!multiSelectOn.value) return false
          if (!(event.metaKey || event.ctrlKey)) return false
          pendingStart = { x: event.clientX, y: event.clientY }
          return false
        },
        mouseup: (_view, event) => {
          if (!multiSelectOn.value) return false
          const start = pendingStart
          pendingStart = null
          if (!start) return false
          if (!(event.metaKey || event.ctrlKey)) return false
          const moved =
            Math.abs(event.clientX - start.x) > 4 || Math.abs(event.clientY - start.y) > 4
          if (!moved) return false
          const selection = ed()?.state.selection
          if (!selection) return false
          const range = rangeFromSelection({ anchor: selection.anchor, head: selection.head })
          if (!range) return false
          addRange(range)
          return false
        },
      },
    },
  })

  let disposeBus: (() => void) | null = null

  onMounted(() => {
    const list = buildCommands()
    commands.value = list
    disposeBus = rteCommandBus.registerAll(list)
    syncKeymap()
  })

  onBeforeUnmount(() => {
    disposeBus?.()
    disposeBus = null
    clearMultiSelect()
  })

  // 编辑器就绪后注册多选插件。
  watch(
    () => editor.value,
    (instance) => {
      if (!instance) return
      const anyEditor = instance as unknown as { registerPlugin?: (plugin: Plugin) => void }
      if (typeof anyEditor.registerPlugin === 'function') {
        anyEditor.registerPlugin(multiSelectPlugin)
      }
    },
    { immediate: true },
  )

  return {
    paletteOpen,
    shortcutsOpen,
    multiSelectOn,
    ranges,
    multiSelectBar,
    commands,
    keymapEntries,
    shortcutText,
    openPalette,
    closePalette,
    openShortcuts,
    closeShortcuts,
    toggleMultiSelect,
    clearMultiSelect,
    runCommand,
    handleShortcut,
    applyToRanges: applyToRangesAction,
    removeRanges,
  }
}
