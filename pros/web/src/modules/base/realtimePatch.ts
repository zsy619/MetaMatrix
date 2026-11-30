/**
 * 实时事件该做什么。
 *
 * 之前**任何**事件都会触发一次全表重查：大表上每来一个事件就重拉整页，
 * 表现为周期性闪烁与重复拉取。记录级事件其实只需要刷新那一行。
 *
 * 只有在「就地替换这一行」不会破坏结果时才走快路径：
 * 表上有筛选 / 排序 / 分组时，改动可能让这一行不再匹配条件、或让顺序错乱，
 * 那就老老实实整表重查。
 */

export type RealtimeEventLike = {
  eventType?: string;
  tableId?: string;
  recordId?: string;
  payload?: Record<string, unknown>;
};

export type RealtimeAction = 'ignore' | 'patch' | 'refresh';

export function decideRealtimeAction(
  event: RealtimeEventLike,
  opts: {
    /** 当前打开的表。 */
    activeTableId: string;
    /** 参与筛选 / 排序 / 分组的字段 ID。 */
    queryFieldIds?: string[];
    /** 是否有关键字搜索（命中与否取决于所有字段）。 */
    hasKeyword?: boolean;
  },
): RealtimeAction {
  // 不是当前表的事件：与当前视图无关，忽略。
  if (event.tableId && event.tableId !== opts.activeTableId) return 'ignore';

  // 权限变更会改变「哪些列、哪些行可见」，必须连字段元信息一起重拉。
  if (event.eventType === 'permission.changed') return 'refresh';

  // 单条记录更新：只有「改动的字段与筛选 / 排序 / 分组无关」时才可就地替换那一行。
  if (event.eventType === 'record.updated' && event.recordId) {
    // 关键字搜索的命中与否取决于所有字段，改动就可能让这一进出 / 出结果 → 整表重查。
    if (opts.hasKeyword) return 'refresh';
    const changed = changedFieldIds(event.payload);
    // 不知道改了哪些字段 → 保守起见整表重查。
    if (!changed.length) return 'refresh';
    const queryFields = new Set(opts.queryFieldIds ?? []);
    if (changed.some((id) => queryFields.has(id))) return 'refresh';
    return 'patch';
  }

  // 其余（新建记录、批量更新、字段 / 视图变化）一律整表重查。
  return 'refresh';
}

/**
 * 事件里带了「哪些字段改了」（只带字段 ID，不带字段值）。
 *
 * 服务端刻意不广播字段值：字段值可能落在被隐藏 / 只读字段上，
 * 广播出去会绕过字段级权限策略。字段 ID 不敏感，可以放心用来做判断。
 */
export function changedFieldIds(
  payload: Record<string, unknown> | undefined,
): string[] {
  const raw = payload?.fieldIds;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string' && !!item);
}
