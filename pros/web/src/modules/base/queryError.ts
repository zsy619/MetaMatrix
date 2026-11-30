/**
 * 查询失败的可归因信息。
 *
 * 服务端把筛选条件编译成 SQL 时，失败原因里带着出问题的字段
 * （`unknown field <uuid>` / `field <名称> is not filterable` / `unsupported field type <类型>`）。
 * 前端据此把错误落到**具体那一行筛选条件**上，而不是只弹一个「查询失败」。
 */

export type QueryConditionLike = {
  fieldId: string;
};

export type QueryFieldLike = {
  id: string;
  name: string;
  type?: string;
};

export type QueryErrorAttribution = {
  /** 出问题的字段 ID（能归因时才有）。 */
  fieldId?: string;
  /** 出问题的筛选条件在条件数组里的下标。 */
  conditionIndex?: number;
  /** 给用户看的原因。 */
  reason: string;
};

/** 从错误原文里找出「unknown field <uuid>」这类带字段 ID 的写法。 */
const FIELD_ID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

export function attributeQueryError(
  message: string | undefined | null,
  conditions: QueryConditionLike[] = [],
  fields: QueryFieldLike[] = [],
): QueryErrorAttribution | null {
  const text = (message ?? '').trim();
  if (!text) return null;

  // 1) 错误里直接带了字段 ID：最可靠的归因方式。
  const idMatch = text.match(FIELD_ID_RE);
  if (idMatch) {
    const fieldId = idMatch[0].toLowerCase();
    const conditionIndex = conditions.findIndex(
      (cond) => (cond.fieldId || '').toLowerCase() === fieldId,
    );
    const field = fields.find((item) => (item.id || '').toLowerCase() === fieldId);
    return {
      fieldId: field?.id ?? idMatch[0],
      conditionIndex: conditionIndex >= 0 ? conditionIndex : undefined,
      reason: text,
    };
  }

  // 2) 错误里带了字段名（服务端在部分分支用字段名而不是 ID 描述问题）。
  const named = fields.find(
    (item) => item.name && text.includes(item.name),
  );
  if (named) {
    const conditionIndex = conditions.findIndex(
      (cond) => (cond.fieldId || '').toLowerCase() === (named.id || '').toLowerCase(),
    );
    return {
      fieldId: named.id,
      conditionIndex: conditionIndex >= 0 ? conditionIndex : undefined,
      reason: text,
    };
  }

  // 3) 归因不到具体字段（例如「条件过多」）：仍然把原文带出去，但不落到某一行。
  return { reason: text };
}
