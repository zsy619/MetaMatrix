/**
 * 大厂内容链接识别 → 链接卡片。
 *
 * 视频号 / 公众号文章 / 飞书文档 / 钉钉文档 / 语雀 / 腾讯文档 / 金山文档 这类站点
 * 普遍禁止第三方 iframe，做不到像哔哩哔哩那样嵌播放器。
 * 这里只负责**识别**这些链接并给出卡片上的兜底标题（站点抓不到真实标题时用），
 * 不做 iframe 换算；标题与封面仍由服务端 /knowledge/link-preview 去抓。
 *
 * 哔哩哔哩等 6 家视频站不在这里：它们继续走 rteVideoEmbed.ts 的播放器路径。
 */

export type PlatformLinkCardId =
  | 'wechat-channels'
  | 'wechat-article'
  | 'feishu'
  | 'dingtalk'
  | 'yuque'
  | 'tencent-docs'
  | 'kdocs'

export type PlatformLinkCardInfo = {
  /** 站点标识。 */
  platform: PlatformLinkCardId
  /** 站点中文名，弹窗提示与兜底标题用。 */
  label: string
  /** 规范化后的原链接（点击卡片打开它）。 */
  pageUrl: string
  /** 抓不到真实标题时卡片上显示的文字。 */
  fallbackTitle: string
}

function parseUrl(raw: string): URL | null {
  const value = (raw || '').trim()
  if (!value || /\s/.test(value)) return null
  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url
  } catch {
    return null
  }
}

type Rule = {
  platform: PlatformLinkCardId
  label: string
  match: (url: URL, host: string) => boolean
}

const RULES: Rule[] = [
  {
    // 视频号分享链接：https://weixin.qq.com/sph/ANJQP0lIWM
    // 打开后会跳到 channels.weixin.qq.com/finder-preview/pages/sph?id=…
    platform: 'wechat-channels',
    label: '微信视频号',
    match: (url, host) =>
      (host === 'weixin.qq.com' && /^\/sph\/[\w-]+/.test(url.pathname)) ||
      (host === 'channels.weixin.qq.com' &&
        (/^\/sph\/[\w-]+/.test(url.pathname) ||
          (/finder-preview/.test(url.pathname) && !!url.searchParams.get('id')))),
  },
  {
    // 公众号文章：https://mp.weixin.qq.com/s/xxxx 或 /s?__biz=…
    platform: 'wechat-article',
    label: '微信公众号文章',
    match: (url, host) => host === 'mp.weixin.qq.com' && /^\/s(\/|$)/.test(url.pathname),
  },
  {
    // 飞书 / Lark 云文档：docx、wiki、docs、sheets、base、slides、mindnotes、file
    platform: 'feishu',
    label: '飞书文档',
    match: (url, host) =>
      /(^|\.)(feishu\.cn|larksuite\.com|larkoffice\.com)$/.test(host) &&
      /^\/(docx|wiki|docs|doc|sheets|base|slides|mindnotes|file)\//.test(url.pathname),
  },
  {
    platform: 'dingtalk',
    label: '钉钉文档',
    match: (_url, host) => host === 'alidocs.dingtalk.com',
  },
  {
    platform: 'yuque',
    label: '语雀文档',
    match: (url, host) => /(^|\.)yuque\.com$/.test(host) && url.pathname.split('/').filter(Boolean).length >= 2,
  },
  {
    platform: 'tencent-docs',
    label: '腾讯文档',
    match: (_url, host) => host === 'docs.qq.com',
  },
  {
    platform: 'kdocs',
    label: '金山文档',
    match: (_url, host) => /(^|\.)kdocs\.cn$/.test(host),
  },
]

/**
 * 判断链接是不是「适合做成链接卡片」的大厂内容页。
 * 不是则返回 null，调用方按原有逻辑处理（普通链接 / 视频播放器）。
 */
export function detectPlatformLinkCard(href: string): PlatformLinkCardInfo | null {
  const url = parseUrl(href)
  if (!url) return null
  const host = url.hostname.toLowerCase()
  for (const rule of RULES) {
    if (rule.match(url, host)) {
      return {
        platform: rule.platform,
        label: rule.label,
        pageUrl: url.toString(),
        fallbackTitle: rule.label,
      }
    }
  }
  return null
}

/**
 * 从剪贴板里取出「单独一个网址」。
 * 浏览器里复制链接时，剪贴板常常同时带 text/plain（网址）和 text/html（一个 <a>）。
 * 只要 HTML 的可见文字就是这个网址本身（或没有 HTML），就认为粘的是裸网址。
 * 带别的文字 / 图片的富文本不算。
 */
export function solePastedUrl(plain: string, html: string): string | null {
  const text = (plain || '').trim()
  if (!parseUrl(text) || !/^https?:\/\//i.test(text)) return null
  const markup = (html || '').trim()
  if (!markup) return text
  if (/<(img|video|audio|table|iframe)\b/i.test(markup)) return null
  const visible = markup
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .trim()
  return visible === text ? text : null
}

/** 粘贴内容是单独一个大厂内容链接时，给出卡片信息；否则 null。 */
export function pastedPlatformLinkCard(plain: string, html: string): PlatformLinkCardInfo | null {
  const url = solePastedUrl(plain, html)
  return url ? detectPlatformLinkCard(url) : null
}
