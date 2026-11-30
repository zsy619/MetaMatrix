import { describe, expect, it } from "vitest";
import { collectAllRows, EXPORT_MAX_ROWS } from "./pagination";

describe("collectAllRows", () => {
  it("按游标把剩余记录取完", async () => {
    const pages: Record<string, string[]> = {
      c1: ["b", "c"],
      c2: ["d"],
    };
    const fetchPage = async (cursor?: string) => {
      const list = cursor ? (pages[cursor] ?? []) : ["a"];
      const next = cursor === "c1" ? "c2" : undefined;
      return { records: list, nextCursor: next };
    };
    const result = await collectAllRows(fetchPage, {
      first: ["a"],
      firstCursor: "c1",
    });
    expect(result.rows).toEqual(["a", "b", "c", "d"]);
    expect(result.pages).toBe(2);
    expect(result.truncated).toBe(false);
  });

  it("没有游标时只返回已有行", async () => {
    let called = 0;
    const result = await collectAllRows(
      async () => {
        called += 1;
        return { records: ["x"], nextCursor: "c" };
      },
      { first: ["a"] },
    );
    expect(called).toBe(0);
    expect(result.rows).toEqual(["a"]);
  });

  it("达到上限时截断并标记 truncated", async () => {
    const result = await collectAllRows(
      async () => ({ records: ["x", "y"], nextCursor: "more" }),
      { first: ["a"], firstCursor: "c1", max: 3 },
    );
    expect(result.rows).toEqual(["a", "x", "y"]);
    expect(result.truncated).toBe(true);
  });

  it("单次导出上限默认 20000 行", () => {
    expect(EXPORT_MAX_ROWS).toBe(20000);
  });
});
