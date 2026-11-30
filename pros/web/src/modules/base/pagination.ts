/**
 * 游标分页的公共逻辑。
 *
 * 服务端查询返回 `page.nextCursor`，前端据此继续取下一页。
 * 在此之前前端从不传游标，所以表格永远只有第一页（200 行），
 * 导出也只会拿到已加载的那部分 —— 都会静默少数据。
 */

/** 单次导出的行数上限（避免误导出超大表把浏览器拖死）。 */
export const EXPORT_MAX_ROWS = 20000;

/** 取一页的结果（与后端 QueryResult 对齐的最小形状）。 */
export type PageResult<T> = {
  records: T[];
  nextCursor?: string;
  total?: number;
};

/** 逐页拉取的结果。 */
export type CollectResult<T> = {
  /** 拉到的全部行（已按上限截断）。 */
  rows: T[];
  /** 是否因为达到上限 / 页数上限而提前停下。 */
  truncated: boolean;
  /** 实际请求的页数。 */
  pages: number;
};

/**
 * 按游标把记录取完。
 *
 * @param fetchPage 取一页；传入游标即为翻页
 * @param first     已经拿到的第一页（通常是界面当前已加载的行）
 * @param firstCursor 第一页之后的游标
 */
export async function collectAllRows<T>(
  fetchPage: (cursor?: string) => Promise<PageResult<T>>,
  opts: {
    first: T[];
    firstCursor?: string;
    max?: number;
    maxPages?: number;
  },
): Promise<CollectResult<T>> {
  const max = opts.max ?? EXPORT_MAX_ROWS;
  const maxPages = opts.maxPages ?? 200;
  const rows: T[] = [...opts.first];
  let cursor = opts.firstCursor;
  let pages = 0;
  while (cursor && rows.length < max && pages < maxPages) {
    pages += 1;
    const page = await fetchPage(cursor);
    if (!page.records.length) {
      cursor = undefined;
      break;
    }
    rows.push(...page.records);
    cursor = page.nextCursor;
  }
  const truncated = rows.length >= max || !!cursor;
  return { rows: rows.slice(0, max), truncated, pages };
}
