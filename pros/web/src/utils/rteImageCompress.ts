import { compressImageFile } from './rteWave21'

/**
 * 图片压缩下沉 Worker（清单 v6 #83）。
 *
 * 为什么要挪：素材库上传前的压缩（canvas 缩放 + toDataURL 编码）在主线程做，
 * 一张 4000×3000 的照片编码要几百毫秒，编辑器会明显卡顿。
 * Worker 里用 createImageBitmap + OffscreenCanvas 做同样的事，主线程只负责传输 Blob。
 *
 * 回落策略：环境不支持 Worker / OffscreenCanvas / createImageBitmap 时，
 * 退回原来的主线程压缩（rteWave21.compressImageFile），行为与数值口径一致。
 */

export interface CompressOptions {
  maxEdge?: number
  quality?: number
  mime?: string
}

export interface CompressResult {
  dataUrl: string
  width: number
  height: number
}

/** 等比缩放后的尺寸（纯函数，Worker 与主线程共用，也便于单测）。 */
export function computeScaledSize(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

function canUseWorker(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof createImageBitmap !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined'
  )
}

function compressInWorker(file: File, opts: CompressOptions): Promise<CompressResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./imageCompress.worker.ts', import.meta.url), {
      type: 'module',
    })
    const fail = (error: unknown) => {
      worker.terminate()
      reject(error instanceof Error ? error : new Error('image compress worker failed'))
    }
    worker.onerror = (event) => fail(event.error || new Error(event.message))
    worker.onmessage = (event: MessageEvent<CompressResult & { ok?: boolean }>) => {
      const data = event.data
      if (!data || data.ok === false) {
        fail(new Error('image compress worker error'))
        return
      }
      worker.terminate()
      resolve({ dataUrl: data.dataUrl, width: data.width, height: data.height })
    }
    worker.postMessage({ file, opts })
  })
}

/**
 * 压缩图片：优先走 Worker，失败或不支持时回落主线程。
 */
export async function compressImageFileFast(
  file: File,
  opts: CompressOptions = {},
): Promise<CompressResult> {
  if (!canUseWorker()) return compressImageFile(file, opts)
  try {
    return await compressInWorker(file, opts)
  } catch {
    return compressImageFile(file, opts)
  }
}
