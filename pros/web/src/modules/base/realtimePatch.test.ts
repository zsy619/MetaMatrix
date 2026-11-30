import { describe, expect, it } from "vitest";
import { changedFieldIds, decideRealtimeAction } from "./realtimePatch";

const TABLE = "table-1";

describe("decideRealtimeAction", () => {
  it("别的表的事件直接忽略", () => {
    expect(
      decideRealtimeAction(
        { eventType: "record.updated", tableId: "other", recordId: "r1" },
        { activeTableId: TABLE },
      ),
    ).toBe("ignore");
  });

  it("改动与筛选 / 排序无关时，记录更新只刷新那一行", () => {
    expect(
      decideRealtimeAction(
        {
          eventType: "record.updated",
          tableId: TABLE,
          recordId: "r1",
          payload: { fieldIds: ["f-other"] },
        },
        { activeTableId: TABLE, queryFieldIds: ["f-filter"] },
      ),
    ).toBe("patch");
  });

  it("改动了参与筛选 / 排序的字段时仍整表重查", () => {
    expect(
      decideRealtimeAction(
        {
          eventType: "record.updated",
          tableId: TABLE,
          recordId: "r1",
          payload: { fieldIds: ["f-filter"] },
        },
        { activeTableId: TABLE, queryFieldIds: ["f-filter"] },
      ),
    ).toBe("refresh");
  });

  it("事件没带改动字段时保守整表重查", () => {
    expect(
      decideRealtimeAction(
        { eventType: "record.updated", tableId: TABLE, recordId: "r1" },
        { activeTableId: TABLE, queryFieldIds: [] },
      ),
    ).toBe("refresh");
  });

  it("有关键字搜索时整表重查", () => {
    expect(
      decideRealtimeAction(
        {
          eventType: "record.updated",
          tableId: TABLE,
          recordId: "r1",
          payload: { fieldIds: ["f-other"] },
        },
        { activeTableId: TABLE, queryFieldIds: [], hasKeyword: true },
      ),
    ).toBe("refresh");
  });

  it("权限变更必须整表重查（可见列会变）", () => {
    expect(
      decideRealtimeAction(
        { eventType: "permission.changed", tableId: TABLE },
        { activeTableId: TABLE },
      ),
    ).toBe("refresh");
  });

  it("新建记录与批量更新整表重查", () => {
    expect(
      decideRealtimeAction(
        { eventType: "record.created", tableId: TABLE, recordId: "r2" },
        { activeTableId: TABLE },
      ),
    ).toBe("refresh");
    expect(
      decideRealtimeAction(
        { eventType: "record.batch_updated", tableId: TABLE, recordId: "r3" },
        { activeTableId: TABLE },
      ),
    ).toBe("refresh");
  });
});

describe("changedFieldIds", () => {
  it("读出事件里的字段 ID 列表", () => {
    expect(changedFieldIds({ fieldIds: ["a", "b"] })).toEqual(["a", "b"]);
  });

  it("没有或不是数组时返回空", () => {
    expect(changedFieldIds(undefined)).toEqual([]);
    expect(changedFieldIds({ fieldIds: "a" })).toEqual([]);
  });
});
