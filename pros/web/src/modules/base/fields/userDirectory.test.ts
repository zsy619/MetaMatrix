// @vitest-environment happy-dom
/**
 * 人员字段的数据源：通讯录远程搜索 + 通讯录分组。
 *
 * 回归点：人员字段原先只能粘 UUID；这里锁定「能按关键字搜到人」和
 * 「分组名能解析出来」两件事。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const listDirectoryUsers = vi.fn();
const listUserGroups = vi.fn();

vi.mock("../../../api/directory", () => ({
  listDirectoryUsers: (...args: unknown[]) => listDirectoryUsers(...args),
}));
vi.mock("../api", () => ({
  listUserGroups: (...args: unknown[]) => listUserGroups(...args),
}));

import {
  __setUserGroupsForTest,
  __setUserOptionsForTest,
  resolveGroupNames,
  searchUsers,
  userGroupOptions,
} from "./userDirectory";

describe("人员字段数据源", () => {
  beforeEach(() => {
    listDirectoryUsers.mockReset();
    listUserGroups.mockReset();
  });

  it("按关键字远程搜索空间成员", async () => {
    listDirectoryUsers.mockResolvedValue([
      { id: "u1", name: "张三" },
      { id: "u2", name: "李四" },
    ]);
    const users = await searchUsers("张");
    expect(listDirectoryUsers).toHaveBeenCalledWith({ q: "张", limit: 50 });
    expect(users.map((u) => u.name)).toEqual(["张三", "李四"]);
  });

  it("通讯录不可用时静默返回空列表", async () => {
    listDirectoryUsers.mockRejectedValue(new Error("boom"));
    await expect(searchUsers("x")).resolves.toEqual([]);
  });

  it("解析通讯录分组名", () => {
    __setUserGroupsForTest("p1", [
      {
        id: "g1",
        name: "研发组",
        description: "",
        members: [],
        memberCount: 3,
        sortOrder: 0,
        createdAt: "",
      },
    ]);
    expect(userGroupOptions().length).toBe(1);
    expect(resolveGroupNames(["g1", "g2"])).toEqual(["研发组", "g2"]);
  });

  it("注入的通讯录可直接用于选择器", () => {
    __setUserOptionsForTest([{ id: "u9", name: "王五" }]);
    expect(userGroupOptions().length).toBe(1);
  });
});
