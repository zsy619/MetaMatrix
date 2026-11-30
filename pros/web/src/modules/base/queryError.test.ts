import { describe, expect, it } from "vitest";
import { attributeQueryError } from "./queryError";

const FIELD_A = "11111111-1111-4111-8111-111111111111";
const FIELD_B = "22222222-2222-4222-8222-222222222222";

describe("attributeQueryError", () => {
  it("错误里带字段 ID 时归因到那一条条件", () => {
    const result = attributeQueryError(
      `invalid query: unknown field ${FIELD_A}`,
      [{ fieldId: FIELD_A }, { fieldId: FIELD_B }],
      [{ id: FIELD_A, name: "姓名" }],
    );
    expect(result?.fieldId).toBe(FIELD_A);
    expect(result?.conditionIndex).toBe(0);
  });

  it("错误里带字段名时也能归因", () => {
    const result = attributeQueryError(
      "invalid query: field 状态 is not filterable",
      [{ fieldId: FIELD_B }],
      [{ id: FIELD_B, name: "状态" }],
    );
    expect(result?.fieldId).toBe(FIELD_B);
    expect(result?.conditionIndex).toBe(0);
  });

  it("归因不到字段时只给原因，不落到某一行", () => {
    const result = attributeQueryError("query too large: too many conditions", [
      { fieldId: FIELD_A },
    ]);
    expect(result?.fieldId).toBeUndefined();
    expect(result?.conditionIndex).toBeUndefined();
    expect(result?.reason).toContain("too many conditions");
  });

  it("空消息返回 null", () => {
    expect(attributeQueryError("", [{ fieldId: FIELD_A }])).toBeNull();
    expect(attributeQueryError(undefined, [{ fieldId: FIELD_A }])).toBeNull();
  });

  it("字段不在条件列表里时仍能指出字段", () => {
    const result = attributeQueryError(
      `invalid query: unknown field ${FIELD_B}`,
      [{ fieldId: FIELD_A }],
      [],
    );
    expect(result?.fieldId).toBe(FIELD_B);
    expect(result?.conditionIndex).toBeUndefined();
  });
});
