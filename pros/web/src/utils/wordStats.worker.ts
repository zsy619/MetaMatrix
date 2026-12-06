/**
 * 字数统计 Worker：把中英分计的重活从主线程挪走。
 * 消息：{ text, paragraphs, headings } → 回 { lines, cjk, asciiWords, paragraphs, headings }。
 */
import { countTextStats } from './rteWordStatsCount'

export interface WordStatsWorkerRequest {
  text: string
  paragraphs: number
  headings: number
}

export interface WordStatsWorkerResponse extends WordStatsWorkerRequest {
  lines: number
  cjk: number
  asciiWords: number
}

self.onmessage = (event: MessageEvent<WordStatsWorkerRequest>) => {
  const { text, paragraphs, headings } = event.data ?? { text: '', paragraphs: 0, headings: 0 }
  const stats = countTextStats(text ?? '')
  const payload: WordStatsWorkerResponse = {
    text: '',
    paragraphs: paragraphs ?? 0,
    headings: headings ?? 0,
    lines: stats.lines,
    cjk: stats.cjk,
    asciiWords: stats.asciiWords,
  }
  ;(self as unknown as Worker).postMessage(payload)
}
