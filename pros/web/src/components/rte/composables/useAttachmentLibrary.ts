/**
 * 选择附件（素材库：分类、上传、多选、删除、插入正文）。
 *
 * 从 `RichTextEditor.vue` 搬出来的整块（原本 5950–6284 行）。
 * 行为一个字没改，只是换了个文件住。
 *
 * 依赖注入方式与其它 composable 一致：编辑器、「更多」菜单、项目 id、
 * 统一的提示函数（rteToast）与 id 生成器（uid）都由调用方传入。
 */
import { computed, ref, type Ref } from 'vue'
import type { Editor } from '@tiptap/core'
import { getToken } from '../../../api/http'
import { uploadMediaFile } from '../../../api/mediaUpload'
import { attachmentInsertHref, rteAttachmentUploadReject } from '../../../utils/rteAttachment'
import {
  confirmLibraryDelete,
  dropLibraryAssets,
  forgetStoredMedia,
  releaseLibraryCategory,
} from '../../../utils/libraryDelete'

export type AttachCategory = { id: string; name: string }
export type StoredAttach = {
  id: string
  src: string
  name: string
  mime: string
  size: number
  categoryId: string
  createdAt: number
}

const ATTACH_CAT_LS = 'metamatrix-rte-attach-categories'
const ATTACH_ASSET_LS = 'metamatrix-rte-attach-assets'

export function useAttachmentLibrary(deps: {
  editor: Ref<Editor | undefined>
  /** 关掉「更多」工具菜单。 */
  closeMore: () => void
  /** 当前知识库项目 id。 */
  projectId: () => string
  /** 统一的轻提示。 */
  rteToast: (kind: 'success' | 'warning' | 'error' | 'info', message: string) => void
  /** id 生成器。 */
  uid: () => string
  /** 对话框打开后的焦点处理。 */
  focusOpenDialog: () => void
}) {
  const attachDialogOpen = ref(false)
  const attachSidebarKey = ref<'all' | 'uncategorized' | string>('all')
  const attachCategories = ref<AttachCategory[]>([])
  const attachAssets = ref<StoredAttach[]>([])
  const attachSelectedIds = ref<Set<string>>(new Set())
  const attachSelectAll = ref(false)
  const attachFileInputRef = ref<HTMLInputElement | null>(null)
  const attachAddingCategory = ref(false)
  const attachNewCategoryName = ref('')

  function loadAttachStore() {
    try {
      const cats = JSON.parse(localStorage.getItem(ATTACH_CAT_LS) || '[]') as AttachCategory[]
      const assets = JSON.parse(localStorage.getItem(ATTACH_ASSET_LS) || '[]') as StoredAttach[]
      attachCategories.value = Array.isArray(cats) ? cats : []
      attachAssets.value = Array.isArray(assets) ? assets : []
    } catch {
      attachCategories.value = []
      attachAssets.value = []
    }
  }

  function saveAttachStore() {
    try {
      localStorage.setItem(ATTACH_CAT_LS, JSON.stringify(attachCategories.value))
      const persistable = attachAssets.value
        .filter((a) => a.src && !String(a.src).startsWith('blob:'))
        .map((a) => ({
          ...a,
          src: a.src.startsWith('data:') && a.src.length > 200_000 ? '' : a.src,
        }))
        .filter((a) => !!a.src)
      try {
        localStorage.setItem(ATTACH_ASSET_LS, JSON.stringify(persistable))
      } catch {
        const light = persistable
          .filter((a) => /^https?:\/\//i.test(a.src) || a.src.length < 80_000)
          .slice(0, 40)
        localStorage.setItem(ATTACH_ASSET_LS, JSON.stringify(light))
      }
    } catch {
      /* quota / private mode */
    }
  }

  const filteredAttachAssets = computed(() => {
    const key = attachSidebarKey.value
    if (key === 'all') return attachAssets.value
    if (key === 'uncategorized') {
      return attachAssets.value.filter((a) => !a.categoryId || a.categoryId === 'uncategorized')
    }
    return attachAssets.value.filter((a) => a.categoryId === key)
  })

  function resetAttachDialog() {
    attachSidebarKey.value = 'all'
    attachSelectedIds.value = new Set()
    attachSelectAll.value = false
    attachAddingCategory.value = false
    attachNewCategoryName.value = ''
  }

  function openAttachDialog() {
    loadAttachStore()
    resetAttachDialog()
    attachDialogOpen.value = true
    deps.closeMore()
    deps.focusOpenDialog()
  }

  function closeAttachDialog() {
    attachDialogOpen.value = false
    resetAttachDialog()
  }

  function onAttachment() {
    openAttachDialog()
  }

  function currentAttachCategoryId() {
    const key = attachSidebarKey.value
    if (key === 'all' || key === 'uncategorized') return 'uncategorized'
    return key
  }

  function toggleAttachSelect(id: string) {
    const next = new Set(attachSelectedIds.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    attachSelectedIds.value = next
    attachSelectAll.value =
      filteredAttachAssets.value.length > 0 &&
      filteredAttachAssets.value.every((a) => next.has(a.id))
  }

  function onAttachSelectAllChange() {
    const checked = !attachSelectAll.value
    attachSelectAll.value = checked
    if (checked) {
      attachSelectedIds.value = new Set(filteredAttachAssets.value.map((a) => a.id))
    } else {
      attachSelectedIds.value = new Set()
    }
  }

  function startAddAttachCategory() {
    attachAddingCategory.value = true
    attachNewCategoryName.value = ''
  }

  function confirmAddAttachCategory() {
    const name = attachNewCategoryName.value.trim()
    if (!name) {
      attachAddingCategory.value = false
      return
    }
    if (attachCategories.value.some((c) => c.name === name)) {
      deps.rteToast('warning', '分类已存在')
      return
    }
    const cat: AttachCategory = { id: deps.uid(), name }
    attachCategories.value = [...attachCategories.value, cat]
    saveAttachStore()
    attachSidebarKey.value = cat.id
    attachAddingCategory.value = false
    attachNewCategoryName.value = ''
  }

  function syncAttachSelectAll() {
    attachSelectAll.value =
      filteredAttachAssets.value.length > 0 &&
      filteredAttachAssets.value.every((asset) => attachSelectedIds.value.has(asset.id))
  }

  async function removeAttachAssets(ids: string[], message: string) {
    if (!ids.length) return
    if (!(await confirmLibraryDelete(message, '删除素材'))) return
    const dropping = attachAssets.value.filter((asset) => ids.includes(asset.id))
    await Promise.all(dropping.map((asset) => forgetStoredMedia(asset.src)))
    attachAssets.value = dropLibraryAssets(attachAssets.value, ids)
    attachSelectedIds.value = new Set(
      [...attachSelectedIds.value].filter((id) => !ids.includes(id)),
    )
    syncAttachSelectAll()
    saveAttachStore()
    deps.rteToast('success', ids.length > 1 ? `已删除 ${ids.length} 项` : '已删除')
  }

  function deleteAttachAsset(id: string) {
    const asset = attachAssets.value.find((item) => item.id === id)
    if (!asset) return
    const name = asset.name || '这个附件'
    return removeAttachAssets([id], `删除「${name}」？素材库里不再显示。`)
  }

  function deleteSelectedAttaches() {
    const ids = [...attachSelectedIds.value]
    if (!ids.length) return
    return removeAttachAssets(ids, `删除选中的 ${ids.length} 项？素材库里不再显示。`)
  }

  async function deleteAttachCategory(id: string) {
    const cat = attachCategories.value.find((item) => item.id === id)
    if (!cat) return
    const count = attachAssets.value.filter((asset) => asset.categoryId === id).length
    const message = count
      ? `删除分类「${cat.name}」？里面的 ${count} 个素材会回到未分类。`
      : `删除分类「${cat.name}」？`
    if (!(await confirmLibraryDelete(message, '删除分类'))) return
    attachCategories.value = attachCategories.value.filter((item) => item.id !== id)
    attachAssets.value = releaseLibraryCategory(attachAssets.value, id)
    if (attachSidebarKey.value === id) attachSidebarKey.value = 'all'
    syncAttachSelectAll()
    saveAttachStore()
    deps.rteToast('success', '已删除分类')
  }

  function triggerLocalAttachPick() {
    attachFileInputRef.value?.click()
  }

  function formatAttachSize(n: number) {
    if (n < 1024) return `${n} B`
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
    return `${(n / (1024 * 1024)).toFixed(1)} MB`
  }

  function attachExtIcon(name: string) {
    const ext = (name.split('.').pop() || '').toLowerCase()
    if (['pdf'].includes(ext)) return 'PDF'
    if (['doc', 'docx'].includes(ext)) return 'DOC'
    if (['xls', 'xlsx', 'csv'].includes(ext)) return 'XLS'
    if (['ppt', 'pptx'].includes(ext)) return 'PPT'
    if (['zip', 'rar', '7z'].includes(ext)) return 'ZIP'
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'IMG'
    if (['mp4', 'webm', 'mov'].includes(ext)) return 'VID'
    if (['mp3', 'wav', 'aac'].includes(ext)) return 'AUD'
    if (['txt', 'md', 'json'].includes(ext)) return 'TXT'
    return 'FILE'
  }

  async function onLocalAttachFilesChange(event: Event) {
    const input = event.target as HTMLInputElement
    const files = Array.from(input.files || [])
    input.value = ''
    if (!files.length) {
      deps.rteToast('warning', '请选择附件文件')
      return
    }
    if (!getToken()) {
      deps.rteToast('warning', '请登录后再上传附件')
      return
    }
    const catId = currentAttachCategoryId()
    const added: StoredAttach[] = []
    const rejected: string[] = []
    for (const file of files) {
      const reason = rteAttachmentUploadReject(file.name, file.type || '', file.size)
      if (reason) {
        if (!rejected.includes(reason)) rejected.push(reason)
        continue
      }
      try {
        const src = attachmentInsertHref(
          (
            await uploadMediaFile(file, {
              mediaType: 'file',
              projectId: deps.projectId(),
            })
          ).insertedPath,
        )
        if (!src) continue
        added.push({
          id: deps.uid(),
          src,
          name: file.name,
          mime: file.type || 'application/octet-stream',
          size: file.size,
          categoryId: catId,
          createdAt: Date.now(),
        })
      } catch (error) {
        deps.rteToast('error', error instanceof Error ? error.message : '附件上传失败')
      }
    }
    if (!added.length) {
      deps.rteToast('error', rejected.join('\n') || '附件读取失败')
      return
    }
    if (rejected.length) deps.rteToast('warning', rejected.join('\n'))
    attachAssets.value = [...added, ...attachAssets.value]
    saveAttachStore()
    const next = new Set(attachSelectedIds.value)
    added.forEach((a) => next.add(a.id))
    attachSelectedIds.value = next
    const count = insertAttachItems(added)
    if (!count) return
    closeAttachDialog()
    deps.rteToast('success', `已插入 ${count} 个附件`)
  }

  const attachmentPreview = ref<{ href: string; name: string } | null>(null)

  function openAttachmentPreview(href: string, name: string) {
    const link = attachmentInsertHref(href)
    if (!link) {
      deps.rteToast('warning', '这个附件不是可打开的链接，请重新上传')
      return
    }
    attachmentPreview.value = { href: link, name: name || '附件' }
  }

  function closeAttachmentPreview() {
    attachmentPreview.value = null
  }

  function insertAttachItems(items: StoredAttach[]): number {
    const ed = deps.editor.value
    if (!ed || !items.length) return 0
    const usable = items.flatMap((item) => {
      const href = attachmentInsertHref(item.src)
      return href ? [{ ...item, href }] : []
    })
    if (!usable.length) {
      deps.rteToast('warning', '附件需要先上传成链接后再插入')
      return 0
    }
    if (usable.length < items.length) deps.rteToast('warning', '已跳过还不是链接的附件')
    const nodes: Record<string, unknown>[] = []
    usable.forEach((item, index) => {
      if (index > 0) nodes.push({ type: 'text', text: ' ' })
      nodes.push({
        type: 'text',
        text: `📎 ${item.name}`,
        marks: [
          {
            type: 'link',
            attrs: {
              href: item.href,
              target: '_blank',
              rel: 'noopener noreferrer nofollow',
              class: 'rte-attachment-link rte-link',
              title: item.name,
            },
          },
        ],
      })
    })
    ed.chain().focus().insertContent(nodes).run()
    return usable.length
  }

  function confirmInsertAttaches() {
    const selected = attachAssets.value.filter((a) => attachSelectedIds.value.has(a.id))
    if (!selected.length) {
      deps.rteToast('warning', '请选择附件，或使用「本地附件上传」')
      return
    }
    const usable = selected.filter((a) => a.src)
    if (!usable.length) {
      deps.rteToast('warning', '所选附件还不是链接，请重新上传')
      return
    }
    const count = insertAttachItems(usable)
    if (!count) return
    closeAttachDialog()
    deps.rteToast('success', `已插入 ${count} 个附件`)
  }

  return {
    attachDialogOpen,
    attachSidebarKey,
    attachCategories,
    attachAssets,
    attachSelectedIds,
    attachSelectAll,
    attachFileInputRef,
    attachAddingCategory,
    attachNewCategoryName,
    filteredAttachAssets,
    resetAttachDialog,
    openAttachDialog,
    closeAttachDialog,
    onAttachment,
    currentAttachCategoryId,
    toggleAttachSelect,
    onAttachSelectAllChange,
    startAddAttachCategory,
    confirmAddAttachCategory,
    deleteAttachAsset,
    deleteSelectedAttaches,
    deleteAttachCategory,
    triggerLocalAttachPick,
    formatAttachSize,
    attachExtIcon,
    onLocalAttachFilesChange,
    attachmentPreview,
    openAttachmentPreview,
    closeAttachmentPreview,
    insertAttachItems,
    confirmInsertAttaches,
  }
}
