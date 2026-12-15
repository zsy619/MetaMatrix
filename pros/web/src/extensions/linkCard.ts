import { Node, mergeAttributes, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { EditorView } from '@tiptap/pm/view'
import { fetchLinkPreview } from '../api/knowledge'
import { embedIframeSrc } from '../utils/rteRound6'

export type LinkCardMode = 'card' | 'iframe'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    linkCard: {
      insertLinkCard: (attrs: {
        href: string
        title?: string
        mode?: LinkCardMode
        /** 播放器 iframe 地址；缺省时用 href（仅白名单站点可直嵌）。 */
        embedSrc?: string
      }) => ReturnType
    }
  }
}

function safeHref(href: string): string | null {
  const h = (href || '').trim()
  if (!h) return null
  try {
    const u = new URL(h.includes('://') ? h : `https://${h}`)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return u.toString()
  } catch {
    return null
  }
}

/** 安全链接卡片：默认卡片；可选同源外 iframe（sandbox） */
export const LinkCard = Node.create({
  name: 'linkCard',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      href: {
        default: null,
        parseHTML: (el: HTMLElement) => el.getAttribute('data-href') || el.getAttribute('href'),
        renderHTML: (attrs: { href?: string | null }) =>
          attrs.href ? { 'data-href': attrs.href } : {},
      },
      title: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-title') || '',
        renderHTML: (attrs: { title?: string }) =>
          attrs.title ? { 'data-title': attrs.title } : {},
      },
      mode: {
        default: 'card' as LinkCardMode,
        parseHTML: (el: HTMLElement) =>
          el.getAttribute('data-mode') === 'iframe' ? 'iframe' : 'card',
        renderHTML: (attrs: { mode?: LinkCardMode }) => ({
          'data-mode': attrs.mode === 'iframe' ? 'iframe' : 'card',
        }),
      },
      status: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-status') || '',
        renderHTML: (attrs: { status?: string }) =>
          attrs.status ? { 'data-status': attrs.status } : {},
      },
      image: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-image') || '',
        renderHTML: (attrs: { image?: string }) =>
          attrs.image ? { 'data-image': attrs.image } : {},
      },
      embedSrc: {
        default: '',
        parseHTML: (el: HTMLElement) => el.getAttribute('data-embed-src') || '',
        renderHTML: (attrs: { embedSrc?: string }) =>
          attrs.embedSrc ? { 'data-embed-src': attrs.embedSrc } : {},
      },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-type="link-card"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    const href = String(HTMLAttributes['data-href'] || '')
    const title = String(HTMLAttributes['data-title'] || href || '链接')
    const mode = HTMLAttributes['data-mode'] === 'iframe' ? 'iframe' : 'card'
    // 播放器地址与播放页地址不同：iframe 用 embedSrc，顶栏链接仍指向播放页。
    const embedSrc = String(HTMLAttributes['data-embed-src'] || '')
    const failed = HTMLAttributes['data-status'] === 'failed' || (!HTMLAttributes['data-title'] && !!href)
    const root = mergeAttributes(HTMLAttributes, {
      'data-type': 'link-card',
      class: `rte-link-card rte-link-card--${mode}`,
    })
    if (mode === 'iframe' && href) {
      return [
        'div',
        root,
        [
          'div',
          { class: 'rte-link-card-bar' },
          ['a', { href, target: '_blank', rel: 'noopener noreferrer', class: 'rte-link' }, title],
        ],
        [
          'iframe',
          {
            src: embedSrc || href,
            class: 'rte-link-card-frame',
            sandbox:
              'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms',
            allow:
              'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen',
            allowfullscreen: 'true',
            referrerpolicy: 'no-referrer',
            loading: 'lazy',
            title,
          },
        ],
      ]
    }
    return [
      'div',
      root,
      [
        'a',
        {
          href: href || '#',
          target: '_blank',
          rel: 'noopener noreferrer',
          class: 'rte-link-card-anchor',
        },
        ...(HTMLAttributes['data-image']
          ? [
              [
                'img',
                {
                  src: String(HTMLAttributes['data-image']),
                  class: 'rte-link-card-cover',
                  alt: '',
                  loading: 'lazy',
                  referrerpolicy: 'no-referrer',
                },
              ] as const,
            ]
          : []),
        ['span', { class: 'rte-link-card-title' }, title || '链接卡片'],
        ['span', { class: 'rte-link-card-url' }, href],
      ],
      // 按钮放在链接外面：点按钮不会跟着 <a> 打开链接。
      ...(failed
        ? [
            [
              'button',
              { type: 'button', class: 'rte-link-card-retry', 'data-link-retry': '1', contenteditable: 'false' },
              '重新获取',
            ] as const,
          ]
        : []),
    ]
  },

  addProseMirrorPlugins() {
    return [createLinkCardRetryPlugin()]
  },

  addCommands() {
    return {
      insertLinkCard:
        (attrs) =>
        ({ commands }) => {
          const href = safeHref(attrs.href)
          if (!href) return false
          const mode: LinkCardMode = attrs.mode === 'iframe' ? 'iframe' : 'card'
          const embedSrc = (attrs.embedSrc || '').trim()
          // iframe 只放行白名单里的官方播放器地址，其余一律退回卡片。
          if (mode === 'iframe' && !embedIframeSrc(embedSrc || href)) return false
          return commands.insertContent({
            type: this.name,
            attrs: {
              href,
              title: (attrs.title || href).slice(0, 120),
              mode,
              embedSrc,
            },
          })
        },
    }
  },
})

export { safeHref as safeLinkCardHref }

/**
 * 再向网页要一次预览信息。
 *
 * 抓取在服务端完成（走 netguard，拒绝内网 / 元数据地址），
 * 封面图会被转存到附件库再回传本地路径——文档里不留第三方外链，
 * 读者的浏览器也不会去访问第三方。
 */
export async function readLinkCardPreview(
  href: string,
): Promise<{ title: string; image: string }> {
  const preview = await fetchLinkPreview(href)
  const title = (preview.title || '').trim()
  return { title, image: preview.image || '' }
}

/** 兼容旧调用：只要标题。跨域、超时或抓不到都记为失败，卡片上可以再点一次。 */
export async function readLinkCardTitle(href: string): Promise<string> {
  const preview = await readLinkCardPreview(href)
  if (!preview.title) throw new Error('empty')
  return preview.title
}

/**
 * 重新抓取链接卡片的标题。
 * @param at 指定要刷新的卡片位置（点了哪张就刷哪张）；不传时按 href 找第一张，保持旧调用不变。
 */
export async function refreshLinkCard(
  editor: Editor,
  href: string,
  at?: number,
): Promise<'ok' | 'failed'> {
  const targeted = typeof at === 'number' && at >= 0
  // 抓取期间文档可能变化，用插件状态跟着事务映射这张卡片的位置。
  const retryId = targeted ? beginLinkCardRetry(editor, at as number) : null
  try {
    return await runRefreshLinkCard(editor, href, targeted, retryId)
  } finally {
    if (retryId != null) endLinkCardRetry(editor, retryId)
  }
}

async function runRefreshLinkCard(
  editor: Editor,
  href: string,
  targeted: boolean,
  retryId: number | null,
): Promise<'ok' | 'failed'> {
  let title = href
  let image = ''
  let status: 'ok' | 'failed' = 'failed'
  try {
    const preview = await readLinkCardPreview(href)
    title = preview.title || href
    image = preview.image
    status = 'ok'
  } catch {
    status = 'failed'
  }
  let found = -1
  let mode: 'card' | 'iframe' = 'card'
  // 重新抓标题时不能把播放器地址丢了。
  let embedSrc = ''
  let previousTitle = ''
  if (editor.isDestroyed) return status
  if (targeted) {
    const pos = retryId != null ? linkCardRetryPos(editor, retryId) : -1
    const node = pos >= 0 ? editor.state.doc.nodeAt(pos) : null
    // 指定的卡片已被删除或换成了别的链接时，不去改别的卡片。
    if (node && node.type.name === 'linkCard' && String(node.attrs.href || '') === href) {
      found = pos
      mode = node.attrs.mode === 'iframe' ? 'iframe' : 'card'
      embedSrc = String(node.attrs.embedSrc || '')
      previousTitle = String(node.attrs.title || '')
    }
  } else editor.state.doc.descendants((node, at) => {
    if (found >= 0) return false
    if (node.type.name === 'linkCard' && String(node.attrs.href || '') === href) {
      found = at
      mode = node.attrs.mode === 'iframe' ? 'iframe' : 'card'
      embedSrc = String(node.attrs.embedSrc || '')
      previousTitle = String(node.attrs.title || '')
      return false
    }
  })
  if (found < 0) return status
  // 没抓到标题时，保留插入时写好的标题（如「飞书文档」），不要退化成一串网址。
  if ((!title || title === href) && previousTitle && previousTitle !== href) {
    title = previousTitle
  }
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup(found, undefined, {
      href,
      title,
      mode,
      status,
      image,
      embedSrc,
    }),
  )
  return status
}

/*
 * 「获取中」状态。
 *
 * 只放在插件状态里，用节点装饰（class）表现出来，不写进文档属性：
 * 不会被保存，也不会进入撤销历史；节点因协作或其它改动重绘时，装饰会重新套上。
 * 位置会随事务映射，抓取期间前面插入内容也不会指错卡片。
 */
type LinkCardRetryEntry = { id: number; pos: number }

export const linkCardRetryKey = new PluginKey<LinkCardRetryEntry[]>('linkCardRetry')

let retrySeq = 0

function createLinkCardRetryPlugin() {
  return new Plugin<LinkCardRetryEntry[]>({
    key: linkCardRetryKey,
    state: {
      init: () => [],
      apply(tr, prev) {
        let next = prev
        if (tr.docChanged && next.length) {
          next = next
            .map((e) => ({ id: e.id, pos: tr.mapping.map(e.pos, 1) }))
            .filter((e) => tr.doc.nodeAt(e.pos)?.type.name === 'linkCard')
        }
        const meta = tr.getMeta(linkCardRetryKey) as
          | { type: 'begin'; id: number; pos: number }
          | { type: 'end'; id: number }
          | undefined
        if (meta?.type === 'begin') {
          next = [...next.filter((e) => e.id !== meta.id), { id: meta.id, pos: meta.pos }]
        } else if (meta?.type === 'end') {
          next = next.filter((e) => e.id !== meta.id)
        }
        return next
      },
    },
    props: {
      decorations(state) {
        const entries = linkCardRetryKey.getState(state) || []
        if (!entries.length) return null
        const decos: Decoration[] = []
        for (const e of entries) {
          const node = state.doc.nodeAt(e.pos)
          if (!node || node.type.name !== 'linkCard') continue
          decos.push(
            Decoration.node(e.pos, e.pos + node.nodeSize, {
              class: 'rte-link-card--retrying',
              'aria-busy': 'true',
            }),
          )
        }
        return DecorationSet.create(state.doc, decos)
      },
    },
    // 按钮文字直接改成「获取中」。这是我们自己改的 DOM，不让 ProseMirror 因此重绘节点。
    ignoreMutation(mutation: { type: string; target: EventTarget | Node }) {
      if (mutation.type !== 'selection') {
        const t = mutation.target as unknown as { parentElement?: HTMLElement | null } | null
        const el = t instanceof HTMLElement ? t : t?.parentElement
        if (el?.closest?.('[data-link-retry]')) return true
      }
      return false
    },
    view() {
      let hadBusy = false
      return {
        update(view) {
          const entries = linkCardRetryKey.getState(view.state) || []
          if (!entries.length && !hadBusy) return
          syncLinkCardRetryButtons(view)
          hadBusy = entries.length > 0
        },
      }
    },
  })
}

/** 把正在获取的卡片按钮文字改成「获取中」并禁用；结束后恢复「重新获取」。 */
function syncLinkCardRetryButtons(view: EditorView) {
  const entries = linkCardRetryKey.getState(view.state) || []
  const busy = new Set<Element>()
  for (const e of entries) {
    const dom = view.nodeDOM(e.pos)
    const el = dom instanceof HTMLElement ? dom : null
    const btn = el?.matches?.('[data-type="link-card"]')
      ? el.querySelector('[data-link-retry]')
      : el?.querySelector?.('[data-type="link-card"] [data-link-retry]')
    if (btn) busy.add(btn)
  }
  view.dom.querySelectorAll('[data-link-retry]').forEach((btn) => {
    const b = btn as HTMLButtonElement
    if (busy.has(b)) {
      if (b.textContent !== '获取中') b.textContent = '获取中'
      if (!b.disabled) b.disabled = true
    } else {
      if (b.textContent !== '重新获取') b.textContent = '重新获取'
      if (b.disabled) b.disabled = false
    }
  })
}

function beginLinkCardRetry(editor: Editor, pos: number): number | null {
  if (editor.isDestroyed) return null
  if (editor.state.doc.nodeAt(pos)?.type.name !== 'linkCard') return null
  const id = ++retrySeq
  const tr = editor.state.tr.setMeta(linkCardRetryKey, { type: 'begin', id, pos })
  tr.setMeta('addToHistory', false)
  editor.view.dispatch(tr)
  return id
}

function endLinkCardRetry(editor: Editor, id: number) {
  if (editor.isDestroyed) return
  const tr = editor.state.tr.setMeta(linkCardRetryKey, { type: 'end', id })
  tr.setMeta('addToHistory', false)
  editor.view.dispatch(tr)
}

function linkCardRetryPos(editor: Editor, id: number): number {
  const entries = linkCardRetryKey.getState(editor.state) || []
  return entries.find((e) => e.id === id)?.pos ?? -1
}

/** 这张卡片是否正在重新获取。 */
export function isLinkCardRetrying(editor: Editor, pos: number): boolean {
  const entries = linkCardRetryKey.getState(editor.state) || []
  return entries.some((e) => e.pos === pos)
}

/** 由卡片 DOM 找到它在文档中的位置；找不到返回 -1。 */
export function linkCardPosFromDom(view: EditorView, card: HTMLElement): number {
  let pos = -1
  try {
    pos = view.posAtDOM(card, 0)
  } catch {
    return -1
  }
  const doc = view.state.doc
  if (pos >= 0 && pos <= doc.content.size && doc.nodeAt(pos)?.type.name === 'linkCard') return pos
  if (pos > 0 && doc.nodeAt(pos - 1)?.type.name === 'linkCard') return pos - 1
  try {
    const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)))
    for (let d = $pos.depth; d > 0; d--) {
      if ($pos.node(d).type.name === 'linkCard') return $pos.before(d)
    }
    if ($pos.nodeBefore?.type.name === 'linkCard') return $pos.pos - $pos.nodeBefore.nodeSize
    if ($pos.nodeAfter?.type.name === 'linkCard') return $pos.pos
  } catch {
    return -1
  }
  return -1
}
