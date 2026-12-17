import { ref, type ShallowRef } from 'vue'
import type { Editor } from '@tiptap/core'
import { listDirectoryUsers, DIRECTORY_LOAD_ERROR, type DirectoryUser } from '../../../api/directory'
import {
  filterDirectoryUsers,
  type DirectoryPermission,
} from '../../../utils/rteDirectory'
import type { RteMentionItem } from '../../rteMentionItems'

/**
 * 组织通讯录里的真人。
 *
 * - 数据来源：api/directory.listDirectoryUsers（后端 /directory/users，真实用户）。
 * - 失败：接口挂了就不再有候选人，并给出友好提示（通讯录加载失败，请稍后重试）。
 * - 权限：文档侧的 DirectoryPermission 决定谁能被提到。权限钩子由宿主传入。
 * - 缓存在本组合式内，避免每次打开 @ 菜单都打一次接口。
 */

/** 通讯录每页上限 200。按偏移继续取，直到不足一页，避免超过 200 人时后面的人 @ 不到。 */
async function loadAllDirectoryUsers(): Promise<DirectoryUser[]> {
  const pageSize = 200
  const maxPages = 20
  const all: DirectoryUser[] = []
  const seen = new Set<string>()
  for (let page = 0; page < maxPages; page += 1) {
    const batch = await listDirectoryUsers({ limit: pageSize, offset: page * pageSize })
    for (const user of batch) {
      const id = String(user.id || '')
      if (!id || seen.has(id)) continue
      seen.add(id)
      all.push(user)
    }
    if (batch.length < pageSize) break
  }
  return all
}

export function useDirectoryPeople(deps: {
  editor: () => ShallowRef<Editor | undefined>
  permission: () => DirectoryPermission | null | undefined
}) {
  const directoryUsers = ref<DirectoryUser[]>([])
  const directoryLoading = ref(false)
  const directoryLoaded = ref(false)
  const directoryError = ref('')
  let pending: Promise<DirectoryUser[]> | null = null

  async function loadDirectoryUsers(force = false): Promise<DirectoryUser[]> {
    if (directoryLoaded.value && !force) return directoryUsers.value
    if (pending) return pending
    directoryLoading.value = true
    directoryError.value = ''
    pending = loadAllDirectoryUsers()
      .then((users) => {
        directoryUsers.value = users
        directoryLoaded.value = true
        return users
      })
      .catch((err) => {
        directoryError.value =
          err instanceof Error && err.message ? err.message : DIRECTORY_LOAD_ERROR
        directoryUsers.value = []
        return directoryUsers.value
      })
      .finally(() => {
        directoryLoading.value = false
        pending = null
      })
    return pending
  }

  /** 当前文档允许 @ 的人。 */
  function permittedUsers(): DirectoryUser[] {
    return filterDirectoryUsers(directoryUsers.value, deps.permission())
  }

  /** 通讯录用户转成 @ 菜单候选。 */
  function toMentionItems(users: readonly DirectoryUser[]): RteMentionItem[] {
    return users.map((u) => ({
      id: u.id,
      label: u.name,
      role: u.department || u.role,
      kind: 'person' as const,
    }))
  }

  /** 给 @ 菜单用：拉取通讯录并按权限过滤。 */
  async function mentionPeople(): Promise<RteMentionItem[]> {
    const users = await loadDirectoryUsers()
    return toMentionItems(filterDirectoryUsers(users, deps.permission()))
  }

  return {
    directoryUsers,
    directoryLoading,
    directoryLoaded,
    directoryError,
    loadDirectoryUsers,
    permittedUsers,
    toMentionItems,
    mentionPeople,
  }
}
