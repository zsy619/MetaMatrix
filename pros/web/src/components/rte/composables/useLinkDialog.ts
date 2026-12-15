/**
 * 插入链接（弹窗、定位、视频嵌入、平台链接卡片、确认插入）。
 *
 * 从 `RichTextEditor.vue` 搬出来的整块（原本 5699–5928 行）。
 * 行为一个字没改，只是换了个文件住。
 *
 * 依赖注入方式与其它 composable 一致：
 * 编辑器、打开外链、记录外链、关闭「更多」菜单都由调用方传入。
 */
import { computed, nextTick, ref, watch, type Ref } from 'vue'
import { ElMessage } from 'element-plus'
import type { Editor } from '@tiptap/core'
import { escapeHtml } from '../../../utils/itemsHtml'
import { normalizeLinkHref } from '../../../utils/rteLinkHref'
import { detectVideoEmbed } from '../../../utils/rteVideoEmbed'
import { detectPlatformLinkCard } from '../../../utils/rtePlatformLinkCard'
import { refreshLinkCard } from '../../../extensions/linkCard'

export function useLinkDialog(deps: {
  editor: Ref<Editor | undefined>
  /** 打开外链（由调用方提供，带安全的 scheme 白名单）。 */
  requestOpenHref: (href: string) => void
  /** 记录一次外链访问（由调用方提供）。 */
  noteExternalLink: (href: string) => void
  /** 关掉「更多」工具菜单。 */
  closeMore: () => void
}) {
  const linkDialogOpen = ref(false)
  const linkText = ref('')
  const linkHref = ref('')
  const linkHrefInputRef = ref<HTMLInputElement | null>(null)
  const linkPopoverStyle = ref<Record<string, string>>({})
  /** 当前是否在编辑已有链接（影响标题与「取消链接」按钮） */
  const linkDialogEditing = ref(false)
  /**
   * 链接弹窗里的「嵌入播放器」开关。
   * 粘的是视频播放页（哔哩哔哩 / YouTube …）时，识别出来并允许直接嵌播放器。
   */
  const linkEmbedMode = ref<'link' | 'embed'>('link')
  /** 当前地址是不是视频播放页；不是则为 null。 */
  const linkVideoInfo = computed(() => detectVideoEmbed(normalizeLinkHref(linkHref.value)))

  /**
   * 链接弹窗里的「插入链接卡片」。
   * 视频号 / 公众号文章 / 钉钉文档 / 语雀 / 腾讯文档 / 金山文档等内容页禁止第三方 iframe，
   * 识别出来后默认插成链接卡片（标题 + 能抓到的封面，点击打开原站）。
   * 视频播放页不走这里，仍是播放器。
   *
   * 飞书 / Lark 链接**不在此列**：按用户要求不做任何特殊处理，直接插入原始链接地址。
   */
  const linkPlatformInfo = computed(() =>
    linkVideoInfo.value ? null : detectPlatformLinkCard(normalizeLinkHref(linkHref.value)),
  )
  /** 用户是否手动切换过；null = 没切换，按默认（新插入默认卡片，编辑已有链接默认普通链接）。 */
  const linkPlatformCardChoice = ref<boolean | null>(null)
  const linkPlatformCardOn = computed(() => {
    if (!linkPlatformInfo.value) return false
    if (linkPlatformCardChoice.value != null) return linkPlatformCardChoice.value
    return !linkDialogEditing.value
  })

  function toggleLinkPlatformCard() {
    if (!linkPlatformInfo.value) return
    linkPlatformCardChoice.value = !linkPlatformCardOn.value
  }

  /** 在「普通链接」与「嵌入播放器」之间切换。 */
  function toggleLinkEmbedMode() {
    if (!linkVideoInfo.value) return
    linkEmbedMode.value = linkEmbedMode.value === 'embed' ? 'link' : 'embed'
  }

  // 地址不是视频页时，嵌入模式自动退回普通链接。
  watch(linkHref, () => {
    if (!linkVideoInfo.value && linkEmbedMode.value === 'embed') linkEmbedMode.value = 'link'
  })

  function positionLinkPopover() {
    const ed = deps.editor.value
    const margin = 8
    const width = 360
    const height = 252
    let left = 24
    let top = 72
    if (ed && !ed.isDestroyed) {
      try {
        const coords = ed.view.coordsAtPos(ed.state.selection.from)
        left = coords.left
        top = coords.bottom + margin
      } catch {
        /* 选区失效时用默认位置 */
      }
    }
    const maxLeft = Math.max(margin, window.innerWidth - width - margin)
    const maxTop = Math.max(margin, window.innerHeight - height - margin)
    if (top > maxTop) top = Math.max(margin, top - height - 28)
    linkPopoverStyle.value = {
      top: `${Math.min(Math.max(margin, top), maxTop)}px`,
      left: `${Math.min(Math.max(margin, left), maxLeft)}px`,
    }
  }

  function resetLinkDialog() {
    linkText.value = ''
    linkHref.value = ''
    linkDialogEditing.value = false
    linkEmbedMode.value = 'link'
    linkPlatformCardChoice.value = null
  }

  function openLinkDialog() {
    const ed = deps.editor.value
    resetLinkDialog()
    if (ed) {
      const { from, to, empty } = ed.state.selection
      const prev = ed.getAttributes('link').href as string | undefined
      const inLink = ed.isActive('link') && !!prev
      linkDialogEditing.value = inLink
      if (inLink) {
        // 扩展到整段链接文本，便于编辑显示文字
        const attrs = ed.getAttributes('link')
        try {
          ed.chain().focus().extendMarkRange('link').run()
        } catch {
          /* ignore */
        }
        const sel = ed.state.selection
        linkText.value = ed.state.doc.textBetween(sel.from, sel.to, ' ')
        linkHref.value = (attrs.href as string) || prev || ''
      } else if (!empty) {
        linkText.value = ed.state.doc.textBetween(from, to, ' ')
      }
    }
    linkDialogOpen.value = true
    deps.closeMore()
    void nextTick(() => {
      positionLinkPopover()
      linkHrefInputRef.value?.focus()
      if (linkDialogEditing.value) linkHrefInputRef.value?.select()
    })
  }

  function closeLinkDialog() {
    linkDialogOpen.value = false
    resetLinkDialog()
  }

  function insertLink() {
    openLinkDialog()
  }

  function unlinkSelection() {
    const ed = deps.editor.value
    if (!ed) return
    ed.chain().focus().extendMarkRange('link').unsetLink().run()
    closeLinkDialog()
  }

  function openCurrentLink() {
    const ed = deps.editor.value
    const href =
      (linkDialogOpen.value ? normalizeLinkHref(linkHref.value) : '') ||
      (ed?.getAttributes('link').href as string | undefined) ||
      ''
    if (!href) {
      ElMessage.warning('没有可打开的链接')
      return
    }
    deps.requestOpenHref(href)
  }

  function confirmInsertLink() {
    const ed = deps.editor.value
    if (!ed) return
    // 规范化：去掉末尾粘连的标点、裸域名补 https://
    const href = normalizeLinkHref(linkHref.value)
    const text = linkText.value.trim()
    if (!href) {
      ElMessage.warning('请输入链接地址')
      return
    }
    if (
      !/^https?:\/\//i.test(href) &&
      !href.startsWith('/') &&
      !href.startsWith('#') &&
      !href.startsWith('mailto:')
    ) {
      ElMessage.warning('请输入有效的链接地址（http/https）')
      return
    }
    // 视频播放页：允许直接嵌播放器（走官方播放器地址，不嵌播放页本身）。
    const video = linkVideoInfo.value
    if (linkEmbedMode.value === 'embed' && video) {
      const title = text || `${video.providerLabel}视频 ${video.videoId}`
      const ok = ed
        .chain()
        .focus()
        .insertLinkCard({
          href: video.pageUrl,
          mode: 'iframe',
          embedSrc: video.embedUrl,
          title,
        })
        .run()
      if (ok) {
        ElMessage.success(`已嵌入${video.providerLabel}播放器`)
        closeLinkDialog()
        return
      }
      // 播放器地址没过白名单：退回普通链接，不丢内容。
      ElMessage.warning('该视频地址无法嵌入，已按普通链接插入')
      linkEmbedMode.value = 'link'
    }
    // 大厂内容链接：插成链接卡片，随后异步抓标题与封面。
    const platform = linkPlatformInfo.value
    if (linkPlatformCardOn.value && platform) {
      const ok = ed
        .chain()
        .focus()
        .insertLinkCard({
          href: platform.pageUrl,
          mode: 'card',
          title: text || platform.fallbackTitle,
        })
        .run()
      if (ok) {
        ElMessage.success(`已插入${platform.label}链接卡片`)
        void refreshLinkCard(ed, platform.pageUrl)
        closeLinkDialog()
        return
      }
    }
    const { empty } = ed.state.selection
    if (!empty) {
      // 有选区：更新链接；若填写了不同文本则替换选区文本并加链接
      if (
        text &&
        text !== ed.state.doc.textBetween(ed.state.selection.from, ed.state.selection.to, ' ')
      ) {
        ed.chain()
          .focus()
          .insertContent(
            `<a href="${href.replace(/"/g, '&quot;')}" class="rte-link">${escapeHtml(text)}</a>`,
          )
          .run()
      } else {
        ed.chain().focus().extendMarkRange('link').setLink({ href }).run()
      }
    } else if (text) {
      ed.chain()
        .focus()
        .insertContent(
          `<a href="${href.replace(/"/g, '&quot;')}" class="rte-link">${escapeHtml(text)}</a>`,
        )
        .run()
    } else {
      // 无选区、也没填显示文字：直接以原始链接地址作为可见文字插入。
      // 之前只调 setLink，空选区上不产生任何可见内容 —— 用户粘贴一个网址
      // 到链接框、不填文字，结果什么都没出现。飞书等链接不做卡片后也走这里，
      // 正好满足「显示原始链接地址」。
      ed.chain()
        .focus()
        .insertContent(
          `<a href="${href.replace(/"/g, '&quot;')}" class="rte-link">${escapeHtml(href)}</a>`,
        )
        .run()
    }
    deps.noteExternalLink(href)
    closeLinkDialog()
  }

  /** 复制当前链接地址（弹窗优先，其次选区所在的链接）。 */
  async function copyCurrentLinkUrl() {
    const ed = deps.editor.value
    const hrefFromDialog = linkDialogOpen.value ? linkHref.value.trim() : ''
    if (!hrefFromDialog && (!ed || !ed.isActive('link'))) return
    const href = hrefFromDialog || ((ed?.getAttributes('link').href as string) || '')
    if (!href) {
      ElMessage.warning('当前链接无地址')
      return
    }
    try {
      await navigator.clipboard.writeText(href)
      ElMessage.success('已复制链接地址')
    } catch {
      ElMessage.error('复制失败')
    }
  }

  return {
    linkDialogOpen,
    linkText,
    linkHref,
    linkHrefInputRef,
    linkPopoverStyle,
    linkDialogEditing,
    linkEmbedMode,
    linkVideoInfo,
    linkPlatformInfo,
    linkPlatformCardChoice,
    linkPlatformCardOn,
    toggleLinkPlatformCard,
    toggleLinkEmbedMode,
    positionLinkPopover,
    resetLinkDialog,
    openLinkDialog,
    closeLinkDialog,
    insertLink,
    unlinkSelection,
    openCurrentLink,
    confirmInsertLink,
    copyCurrentLinkUrl,
  }
}
