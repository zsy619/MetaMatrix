/**
 * 大纲右键菜单。
 *
 * 从 `RichTextEditor.vue` 搬出来的纯 UI 状态块（原本 591–679 行）。
 * 行为一个字没改，只是换了个文件住。
 *
 * 依赖注入方式与其它 composable 一致：编辑器与大纲数据由调用方传入，
 * 本模块不直接持有编辑器实例。
 */
import { ref, type Ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { Editor } from '@tiptap/core'
import { cascadeHeadingAt, moveHeadingAt } from '../../../utils/rteHeadingSection'
import {
  applyHeadingLevelFixes,
  describeHeadingJumps,
  detectHeadingLevelJumps,
  planHeadingLevelFix,
} from '../../../utils/rteHeadingOutline'

/** 大纲里的一项（与 `useDocChrome` 的 `OutlineHeading` 同构）。 */
export type OutlineHeadingItem = {
  id: string
  level: number
  text: string
  pos: number
  empty?: boolean
}

export function useOutlineMenu(deps: {
  editor: Ref<Editor | undefined>
  /** 大纲条目列表（由调用方提供，通常来自大纲扫描结果）。 */
  outlineHeadings: Ref<OutlineHeadingItem[]>
  /** 跳到某个标题（由调用方提供）。 */
  jumpToOutlineHeading: (item: OutlineHeadingItem) => void
  /** 生成可分享的标题链接（由调用方提供，它知道文档 id 与面板 id）。 */
  buildHeadingLink: (item: OutlineHeadingItem) => string
}) {
  const outlineMenuOpen = ref(false)
  const outlineMenuIndex = ref(-1)
  const outlineMenuStyle = ref<Record<string, string>>({ position: 'fixed', left: '0px', top: '0px' })

  /** 点别处时收起大纲右键菜单 */
  function onDocPointerDownOutlineMenu(event: PointerEvent) {
    if (!outlineMenuOpen.value) return
    const t = event.target as HTMLElement | null
    if (t?.closest?.('.rte-outline-item')) return
    if (t?.closest?.('.rte-outline-menu')) return
    closeOutlineMenu()
  }

  function openOutlineMenu(index: number, event: MouseEvent) {
    outlineMenuIndex.value = index
    outlineMenuOpen.value = true
    outlineMenuStyle.value = {
      position: 'fixed',
      left: `${Math.max(8, event.clientX)}px`,
      top: `${Math.max(8, event.clientY)}px`,
    }
  }

  function closeOutlineMenu() {
    outlineMenuOpen.value = false
    outlineMenuIndex.value = -1
  }

  /** 大纲里当前右键的那一项 */
  function outlineMenuItem() {
    const idx = outlineMenuIndex.value
    if (idx < 0) return null
    return deps.outlineHeadings.value[idx] || null
  }

  function outlineMenuJump() {
    const item = outlineMenuItem()
    closeOutlineMenu()
    if (item) deps.jumpToOutlineHeading(item)
  }

  function outlineMenuCascade(delta: 1 | -1) {
    const item = outlineMenuItem()
    closeOutlineMenu()
    const ed = deps.editor.value
    if (!item || !ed) return
    if (!cascadeHeadingAt(ed, item.pos, delta)) ElMessage.info('这一级不能再调')
  }

  function outlineMenuMove(dir: -1 | 1) {
    const item = outlineMenuItem()
    closeOutlineMenu()
    const ed = deps.editor.value
    if (!item || !ed) return
    if (!moveHeadingAt(ed, item.pos, dir)) {
      ElMessage.info(dir < 0 ? '这一节已经在最上面' : '这一节已经在最下面')
    }
  }

  async function outlineMenuCopyTitle() {
    const item = outlineMenuItem()
    closeOutlineMenu()
    if (!item) return
    try {
      await navigator.clipboard.writeText(item.text)
      ElMessage.success('已复制标题')
    } catch {
      ElMessage.error('复制失败，请手动复制')
    }
  }

  async function outlineMenuCopyLink() {
    const item = outlineMenuItem()
    closeOutlineMenu()
    if (!item) return
    const href = deps.buildHeadingLink(item)
    try {
      await navigator.clipboard.writeText(href)
      ElMessage.success('已复制标题链接')
    } catch {
      ElMessage.error('复制失败，请手动复制')
    }
  }

  /**
   * 检查标题层级是否连续（H1 → H3 这类跳级）。
   * 有跳级就问用户要不要一键修正。
   */
  async function outlineMenuCheckLevels() {
    const items = deps.outlineHeadings.value
    closeOutlineMenu()
    const jumps = detectHeadingLevelJumps(items)
    if (!jumps.length) {
      ElMessage.success('标题层级连续，没有跳级')
      return
    }
    try {
      await ElMessageBox.confirm(
        `发现 ${jumps.length} 处标题跳级：\n${describeHeadingJumps(jumps)}\n\n是否一键修正为连续层级？`,
        '标题层级检查',
        { confirmButtonText: '一键修正', cancelButtonText: '先不改', type: 'warning' },
      )
    } catch {
      return
    }
    const ed = deps.editor.value
    if (!ed) return
    const applied = applyHeadingLevelFixes(ed, planHeadingLevelFix(jumps), items)
    if (applied) ElMessage.success(`已修正 ${applied} 处标题层级`)
    else ElMessage.warning('没有可修正的标题')
  }

  return {
    outlineMenuOpen,
    outlineMenuIndex,
    outlineMenuStyle,
    onDocPointerDownOutlineMenu,
    openOutlineMenu,
    closeOutlineMenu,
    outlineMenuJump,
    outlineMenuMove,
    outlineMenuCascade,
    outlineMenuCopyTitle,
    outlineMenuCopyLink,
    outlineMenuCheckLevels,
  }
}
