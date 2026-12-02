/**
 * 人员字段的选择器数据源（通讯录 + 通讯录分组）。
 *
 * 之前人员字段只能往 textarea 里粘贴 UUID，
 * 这里改成可搜索的选择器：输入关键字远程查通讯录，分组字段查空间内的通讯录分组。
 */
import { ref } from "vue";
import { listDirectoryUsers, type DirectoryUser } from "../../../api/directory";
import { listUserGroups, type UserGroupInfo } from "../api";

/** 人员字段的远程搜索结果。 */
const userOptions = ref<DirectoryUser[]>([]);
/** 是否正在搜索。 */
const userSearching = ref(false);
/** 已经发起过的搜索关键字（避免重复请求）。 */
const userSearched = new Map<string, DirectoryUser[]>();

/** 通讯录分组的缓存：空间 ID → 分组列表。 */
const groupCache = new Map<string, UserGroupInfo[]>();
const groupOptions = ref<UserGroupInfo[]>([]);

/**
 * 远程搜索空间成员。
 *
 * 命中缓存直接返回；否则调 `GET /directory/users?q=`。
 * 接口不可用时静默返回空列表 —— 不能让选择器把整张表卡住。
 */
export async function searchUsers(keyword: string): Promise<DirectoryUser[]> {
  const q = keyword.trim();
  const cached = userSearched.get(q);
  if (cached) {
    userOptions.value = cached;
    return cached;
  }
  userSearching.value = true;
  try {
    const users = await listDirectoryUsers({ q: q || undefined, limit: 50 });
    userSearched.set(q, users);
    userOptions.value = users;
    return users;
  } catch {
    return [];
  } finally {
    userSearching.value = false;
  }
}

/** 当前可选人员（供组件直接绑定）。 */
export function directoryUserOptions(): DirectoryUser[] {
  return userOptions.value;
}

/** 知识库成员排在前面，通讯录里同一个人不重复出现。 */
export function mergeDirectoryUsers(primary: DirectoryUser[], extra: DirectoryUser[]): DirectoryUser[] {
  const seen = new Set<string>();
  const out: DirectoryUser[] = [];
  for (const user of [...extra, ...primary]) {
    if (!user?.id || seen.has(user.id)) continue;
    seen.add(user.id);
    out.push(user);
  }
  return out;
}

/** 人员搜索中。 */
export function directoryUserSearching(): boolean {
  return userSearching.value;
}

/**
 * 载入空间内的通讯录分组（带缓存）。
 *
 * 分组是空间级的资源，按空间 ID 分桶缓存，空间切换自然隔离。
 */
export async function ensureUserGroups(projectId: string): Promise<UserGroupInfo[]> {
  if (!projectId) return [];
  const cached = groupCache.get(projectId);
  if (cached) {
    groupOptions.value = cached;
    return cached;
  }
  try {
    const groups = await listUserGroups(projectId);
    groupCache.set(projectId, groups);
    groupOptions.value = groups;
    return groups;
  } catch {
    return [];
  }
}

/** 当前空间的通讯录分组。 */
export function userGroupOptions(): UserGroupInfo[] {
  return groupOptions.value;
}

/** 分组 ID → 分组名。 */
export function resolveGroupName(id: string, fallback = ""): string {
  return groupOptions.value.find((item) => item.id === id)?.name ?? fallback;
}

/** 批量解析分组名。 */
export function resolveGroupNames(ids: string[]): string[] {
  return ids.map((id) => resolveGroupName(id, id));
}

/** 仅测试用：注入通讯录缓存。 */
export function __setUserOptionsForTest(list: DirectoryUser[]): void {
  userOptions.value = list;
  userSearched.set("", list);
}

/** 仅测试用：注入分组缓存。 */
export function __setUserGroupsForTest(projectId: string, list: UserGroupInfo[]): void {
  groupCache.set(projectId, list);
  groupOptions.value = list;
}
