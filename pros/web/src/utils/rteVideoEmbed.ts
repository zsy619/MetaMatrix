/**
 * 视频页面链接识别 + 播放器嵌入地址换算。
 *
 * 用户粘进来的是「播放页」地址（哔哩哔哩 / YouTube / 腾讯视频 …），
 * 直接塞进 iframe 会被站点的 X-Frame-Options 挡掉，必须换算成官方播放器地址。
 * 这里只做**纯解析与换算**，不联网；真正能不能播由浏览器说了算。
 */

export type VideoProviderId =
  | 'bilibili'
  | 'youtube'
  | 'vimeo'
  | 'tencent'
  | 'iqiyi'
  | 'youku'

export type VideoEmbedInfo = {
  /** 站点标识。 */
  provider: VideoProviderId
  /** 站点中文名，弹窗里给用户看。 */
  providerLabel: string
  /** 播放页地址：对外展示、「打开」按钮用这个。 */
  pageUrl: string
  /** 播放器 iframe 地址：真正嵌进正文的 src。 */
  embedUrl: string
  /** 视频标识（BVID / vid / id），用于标题与排错。 */
  videoId: string
}

const PROVIDER_LABEL: Record<VideoProviderId, string> = {
  bilibili: '哔哩哔哩',
  youtube: 'YouTube',
  vimeo: 'Vimeo',
  tencent: '腾讯视频',
  iqiyi: '爱奇艺',
  youku: '优酷',
}

function parseUrl(raw: string): URL | null {
  const value = (raw || '').trim()
  if (!value) return null
  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url
  } catch {
    return null
  }
}

function bilibili(url: URL): VideoEmbedInfo | null {
  if (!/(^|\.)bilibili\.com$/.test(url.hostname.toLowerCase())) return null
  const bvid = /\/video\/(BV[0-9A-Za-z]+)/i.exec(url.pathname)?.[1]
  const aid = /\/video\/av(\d+)/i.exec(url.pathname)?.[1]
  if (!bvid && !aid) return null
  const page = Number(url.searchParams.get('p') || '1') || 1
  const embedUrl = bvid
    ? `https://player.bilibili.com/player.html?bvid=${bvid}&page=${page}&autoplay=0&high_quality=1`
    : `https://player.bilibili.com/player.html?aid=${aid}&page=${page}&autoplay=0`
  return {
    provider: 'bilibili',
    providerLabel: PROVIDER_LABEL.bilibili,
    pageUrl: url.toString(),
    embedUrl,
    videoId: bvid || `av${aid}`,
  }
}

function youtube(url: URL): VideoEmbedInfo | null {
  const hostname = url.hostname.toLowerCase()
  let id = ''
  if (hostname === 'youtu.be') {
    id = url.pathname.split('/').filter(Boolean)[0] || ''
  } else if (/^(www\.|m\.)?youtube(-nocookie)?\.com$/.test(hostname)) {
    id =
      url.searchParams.get('v') ||
      /\/shorts\/([\w-]+)/.exec(url.pathname)?.[1] ||
      /\/embed\/([\w-]+)/.exec(url.pathname)?.[1] ||
      ''
  }
  if (!/^[\w-]{6,}$/.test(id)) return null
  return {
    provider: 'youtube',
    providerLabel: PROVIDER_LABEL.youtube,
    pageUrl: url.toString(),
    embedUrl: `https://www.youtube-nocookie.com/embed/${id}`,
    videoId: id,
  }
}

function vimeo(url: URL): VideoEmbedInfo | null {
  const hostname = url.hostname.toLowerCase()
  const id =
    hostname === 'player.vimeo.com'
      ? /\/video\/(\d+)/.exec(url.pathname)?.[1]
      : /^\/(\d+)$/.exec(url.pathname)?.[1]
  if (!id) return null
  return {
    provider: 'vimeo',
    providerLabel: PROVIDER_LABEL.vimeo,
    pageUrl: url.toString(),
    embedUrl: `https://player.vimeo.com/video/${id}`,
    videoId: id,
  }
}

function tencent(url: URL): VideoEmbedInfo | null {
  if (url.hostname.toLowerCase() !== 'v.qq.com') return null
  const vid = /\/x\/cover\/[^/]+\/([\w]+)\.html/.exec(url.pathname)?.[1]
  if (!vid) return null
  return {
    provider: 'tencent',
    providerLabel: PROVIDER_LABEL.tencent,
    pageUrl: url.toString(),
    embedUrl: `https://v.qq.com/txp/iframe/player.html?vid=${vid}&autoplay=0`,
    videoId: vid,
  }
}

function iqiyi(url: URL): VideoEmbedInfo | null {
  if (url.hostname.toLowerCase() !== 'www.iqiyi.com') return null
  const id = /\/v_([\w]+)\.html/.exec(url.pathname)?.[1]
  if (!id) return null
  return {
    provider: 'iqiyi',
    providerLabel: PROVIDER_LABEL.iqiyi,
    pageUrl: url.toString(),
    embedUrl: `https://www.iqiyi.com/embed_${id}.html`,
    videoId: id,
  }
}

function youku(url: URL): VideoEmbedInfo | null {
  if (url.hostname.toLowerCase() !== 'v.youku.com') return null
  const raw = /\/v_show\/id_([\w=]+)\.html/.exec(url.pathname)?.[1]
  if (!raw) return null
  // 优酷的 id 形如 XNTg4NzQwNzg0，播放器地址里要的是 X 之后的部分。
  const id = raw.replace(/^X/i, '')
  if (!id) return null
  return {
    provider: 'youku',
    providerLabel: PROVIDER_LABEL.youku,
    pageUrl: url.toString(),
    embedUrl: `https://player.youku.com/embed/${id}`,
    videoId: id,
  }
}

/**
 * 判断一个链接是不是视频播放页，是则给出播放器嵌入地址。
 * 不是视频页（或认不出来的站点）返回 null，调用方按普通链接处理。
 */
export function detectVideoEmbed(href: string): VideoEmbedInfo | null {
  const url = parseUrl(href)
  if (!url) return null
  const detectors = [bilibili, youtube, vimeo, tencent, iqiyi, youku]
  for (const detect of detectors) {
    const info = detect(url)
    if (info) return info
  }
  return null
}

/** 弹窗里给用户看的一行说明。 */
export function videoEmbedHint(info: VideoEmbedInfo | null): string {
  if (!info) return ''
  return `检测到${info.providerLabel}视频，可直接嵌入播放器`
}
