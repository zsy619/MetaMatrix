/**
 * 字数统计的 Worker 客户端。
 *
 * 约束：
 * - 环境不支持 Worker（SSR / 测试）时自动回落到主线程同步计算，行为一致。
 * - 只认最后一次请求的结果（序号守卫），避免长文档下旧结果覆盖新结果。
 */
import { countTextStats } from './rteWordStatsCount'

export interface WordStatsExtra {
  paragraphs: number
  lines: number
  cjk: number
  asciiWords: number
  headings: number
}

export interface WordStatsClient {
  request(text: string, paragraphs: number, headings: number): Promise<WordStatsExtra>
  dispose(): void
}

function syncResult(text: string, paragraphs: number, headings: number): WordStatsExtra {
  const stats = countTextStats(text)
  return { paragraphs, headings, ...stats }
}

export function createWordStatsClient(): WordStatsClient {
  let worker: Worker | null = null
  let seq = 0
  let disposed = false

  function ensureWorker(): Worker | null {
    if (worker) return worker
    if (typeof Worker === 'undefined') return null
    try {
      worker = new Worker(new URL('./wordStats.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      worker = null
    }
    return worker
  }

  function request(
    text: string,
    paragraphs: number,
    headings: number,
  ): Promise<WordStatsExtra> {
    if (disposed) return Promise.resolve(syncResult(text, paragraphs, headings))
    const w = ensureWorker()
    if (!w) return Promise.resolve(syncResult(text, paragraphs, headings))
    const mySeq = ++seq
    return new Promise<WordStatsExtra>((resolve) => {
      const onMessage = (event: MessageEvent<Record<string, number>>) => {
        if (mySeq !== seq) return
        cleanup()
        resolve({
          paragraphs: event.data?.paragraphs ?? paragraphs,
          headings: event.data?.headings ?? headings,
          lines: event.data?.lines ?? 0,
          cjk: event.data?.cjk ?? 0,
          asciiWords: event.data?.asciiWords ?? 0,
        })
      }
      const onError = () => {
        cleanup()
        resolve(syncResult(text, paragraphs, headings))
      }
      const cleanup = () => {
        w.removeEventListener('message', onMessage)
        w.removeEventListener('error', onError)
      }
      w.addEventListener('message', onMessage)
      w.addEventListener('error', onError)
      w.postMessage({ text, paragraphs, headings })
    })
  }

  function dispose() {
    disposed = true
    worker?.terminate()
    worker = null
  }

  return { request, dispose }
}
