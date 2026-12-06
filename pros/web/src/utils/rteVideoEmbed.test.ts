import { describe, expect, it } from 'vitest'
import { detectVideoEmbed, videoEmbedHint } from './rteVideoEmbed'

describe('视频页面链接识别', () => {
  it('哔哩哔哩 BV 号换算成播放器地址', () => {
    const info = detectVideoEmbed('https://www.bilibili.com/video/BV1xx411c7mD')
    expect(info?.provider).toBe('bilibili')
    expect(info?.embedUrl).toBe(
      'https://player.bilibili.com/player.html?bvid=BV1xx411c7mD&page=1&autoplay=0&high_quality=1',
    )
    expect(info?.videoId).toBe('BV1xx411c7mD')
  })

  it('哔哩哔哩分 P 参数保留页码', () => {
    const info = detectVideoEmbed('https://www.bilibili.com/video/BV1xx411c7mD?p=3')
    expect(info?.embedUrl).toContain('page=3')
  })

  it('YouTube 三种链接形态都能认出来', () => {
    expect(detectVideoEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    )
    expect(detectVideoEmbed('https://youtu.be/dQw4w9WgXcQ')?.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    )
    expect(detectVideoEmbed('https://www.youtube.com/shorts/dQw4w9WgXcQ')?.embedUrl).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    )
  })

  it('Vimeo / 腾讯视频 / 爱奇艺 / 优酷各自的播放器地址', () => {
    expect(detectVideoEmbed('https://vimeo.com/123456789')?.embedUrl).toBe(
      'https://player.vimeo.com/video/123456789',
    )
    expect(detectVideoEmbed('https://v.qq.com/x/cover/mzc00200mp8vo9b/y0046x3abcd.html')?.embedUrl).toBe(
      'https://v.qq.com/txp/iframe/player.html?vid=y0046x3abcd&autoplay=0',
    )
    expect(detectVideoEmbed('https://www.iqiyi.com/v_19rr7depxo.html')?.embedUrl).toBe(
      'https://www.iqiyi.com/embed_19rr7depxo.html',
    )
    expect(detectVideoEmbed('https://v.youku.com/v_show/id_XNTg4NzQwNzg0.html')?.embedUrl).toBe(
      'https://player.youku.com/embed/NTg4NzQwNzg0',
    )
  })

  it('不是视频页就返回 null', () => {
    expect(detectVideoEmbed('https://example.com/article')).toBeNull()
    expect(detectVideoEmbed('https://www.bilibili.com/')).toBeNull()
    expect(detectVideoEmbed('javascript:alert(1)')).toBeNull()
    expect(detectVideoEmbed('')).toBeNull()
  })

  it('短链 b23.tv 解析不出 BV 号，不做嵌入', () => {
    expect(detectVideoEmbed('https://b23.tv/abcdef')).toBeNull()
  })

  it('提示文案带上站点名', () => {
    expect(videoEmbedHint(detectVideoEmbed('https://www.bilibili.com/video/BV1xx411c7mD'))).toContain(
      '哔哩哔哩',
    )
    expect(videoEmbedHint(null)).toBe('')
  })
})
