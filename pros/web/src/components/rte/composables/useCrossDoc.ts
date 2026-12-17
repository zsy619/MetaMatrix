import { ref, type ShallowRef } from 'vue'
import { ElMessage } from 'element-plus'
import type { Editor } from '@tiptap/core'
import { fetchDocumentTextSnapshot, getDocument, getDocumentBlock, listDocumentBlocks, searchDocuments } from '../../../api/documents'
import {
  crossDocJumpHref,
  normalizeCrossDocHits,
  syncBlockSummary,
  type CrossDocHit,
} from '../../../utils/rteCrossDoc'
import { documentSourceHref, formatSyncTime } from '../../../utils/rteSyncBlock'

/**
 * 跨文档：搜索跳转 + 同步块。
 *
 * - 搜索走服务端 /documents/search（已有接口）。
 * - 同步块把来源文档的正文快照存进节点，点来源可以跳到原文。
 *   同步是快照 + 手动刷新，不是后台实时同步。
 */
export function useCrossDoc(deps: {
  editor: () => ShallowRef<Editor | undefined>
  announce: (message: string) => void
}) {
  const crossDocOpen = ref(false)
  const crossDocQuery = ref('')
  const crossDocHits = ref<CrossDocHit[]>([])
  const crossDocBusy = ref(false)
  const crossDocError = ref('')
  const crossDocSyncing = ref(false)
  const crossDocBlockDocId = ref('')
  const crossDocBlocks = ref<Array<{ id: string; blockType: string; contentText?: string }>>([])
  const crossDocBlocksBusy = ref(false)

  function openCrossDoc() {
    crossDocOpen.value = true
    crossDocError.value = ''
    if (!crossDocHits.value.length) void searchCrossDoc()
  }

  function closeCrossDoc() {
    crossDocOpen.value = false
  }

  /** 搜索其它文档。 */
  async function searchCrossDoc() {
    const q = crossDocQuery.value.trim()
    if (!q) {
      crossDocHits.value = []
      crossDocError.value = '输入关键词再搜'
      return
    }
    crossDocBusy.value = true
    crossDocError.value = ''
    try {
      const res = await searchDocuments({ q, limit: 20 })
      const list = Array.isArray(res) ? res : []
      crossDocHits.value = normalizeCrossDocHits(
        list.map((hit) => ({
          documentId: hit.id,
          title: hit.title || '未命名文档',
          panelId: hit.panelId || undefined,
          panelTitle: hit.panelTitle || undefined,
          snippet: hit.snippet || undefined,
        })),
        20,
      )
      if (!crossDocHits.value.length) crossDocError.value = '没有搜到相关文档'
    } catch (err) {
      crossDocError.value = err instanceof Error ? err.message : '跨文档搜索失败'
      crossDocHits.value = []
    } finally {
      crossDocBusy.value = false
    }
  }

  /** 跳到来源文档。 */
  function jumpToCrossDoc(hit: CrossDocHit) {
    const fallback = crossDocJumpHref(hit)
    deps.announce('跳转到：' + (hit.title || '文档'))
    void getDocument(hit.documentId)
      .then((doc) => {
        window.location.assign(documentSourceHref({
          documentId: hit.documentId,
          panelId: hit.panelId,
          canvasType: doc.canvasType,
          projectId: doc.projectId,
        }))
      })
      .catch(() => {
        window.location.assign(fallback)
      })
  }

  /** 取来源文档的面板正文快照。 */
  async function fetchSyncSnapshot(
    documentId: string,
    panelId?: string,
  ): Promise<{ text: string; panelId?: string }> {
    return fetchDocumentTextSnapshot(documentId, panelId)
  }

  /** 插入一个同步块：存来源与快照。 */
  async function insertSyncBlock(hit: CrossDocHit) {
    const ed = deps.editor().value
    if (!ed) return
    crossDocSyncing.value = true
    try {
      const snapshot = await fetchSyncSnapshot(hit.documentId, hit.panelId)
      const syncedAt = formatSyncTime()
      ed.chain()
        .focus()
        .insertContent({
          type: 'syncBlock',
          attrs: {
            documentId: hit.documentId,
            documentTitle: hit.title || '',
            panelId: hit.panelId || snapshot.panelId || '',
            text: snapshot.text || hit.snippet || '',
            syncedAt,
            status: 'synced',
            errorMessage: '',
          },
        })
        .run()
      crossDocOpen.value = false
      deps.announce('已插入同步块')
      ElMessage.success('已插入同步块')
    } catch (err) {
      crossDocError.value = err instanceof Error ? err.message : '同步块插入失败'
    } finally {
      crossDocSyncing.value = false
    }
  }

  async function loadCrossDocBlocks(hit: CrossDocHit) {
    crossDocBlockDocId.value = hit.documentId
    crossDocBlocks.value = []
    crossDocBlocksBusy.value = true
    crossDocError.value = ''
    try {
      const rows = await listDocumentBlocks(hit.documentId)
      if (crossDocBlockDocId.value !== hit.documentId) return
      crossDocBlocks.value = (rows || []).filter((row) => row && row.id)
    } catch (err) {
      crossDocError.value = err instanceof Error ? err.message : '来源块读取失败'
    } finally {
      crossDocBlocksBusy.value = false
    }
  }

  async function insertSyncBlockFromBlock(hit: CrossDocHit, blockId: string) {
    const ed = deps.editor().value
    if (!ed || !blockId) return
    crossDocSyncing.value = true
    try {
      const row = await getDocumentBlock(hit.documentId, blockId)
      const text = String(row.contentText || '').trim()
      if (!text) {
        crossDocError.value = '这个来源块没有可同步的正文。'
        return
      }
      ed.chain()
        .focus()
        .insertContent({
          type: 'syncBlock',
          attrs: {
            documentId: hit.documentId,
            documentTitle: hit.title || '',
            panelId: hit.panelId || '',
            blockId,
            text,
            syncedAt: formatSyncTime(),
            status: 'synced',
            errorMessage: '',
          },
        })
        .run()
      crossDocOpen.value = false
      crossDocBlockDocId.value = ''
      crossDocBlocks.value = []
      deps.announce('已插入来源块的同步块')
      ElMessage.success('已插入来源块的同步块')
    } catch (err) {
      crossDocError.value = err instanceof Error ? err.message : '来源块同步失败'
    } finally {
      crossDocSyncing.value = false
    }
  }

  /** 同步块摘要，用于列表展示。 */
  function syncBlockPreview(text: string) {
    return syncBlockSummary(text, 80)
  }

  return {
    crossDocOpen,
    crossDocQuery,
    crossDocHits,
    crossDocBusy,
    crossDocError,
    crossDocSyncing,
    openCrossDoc,
    closeCrossDoc,
    searchCrossDoc,
    jumpToCrossDoc,
    insertSyncBlock,
    syncBlockPreview,
    crossDocBlockDocId,
    crossDocBlocks,
    crossDocBlocksBusy,
    loadCrossDocBlocks,
    insertSyncBlockFromBlock,
  }
}
