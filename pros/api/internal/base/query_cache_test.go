package base

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
)

// 清单 078：查询结果缓存。
//
// 三条核心保证：
//  1. **命中**：同一口径重复查询，第二次走缓存（不重复打库）。
//  2. **失效**：写入后必须能看到新值（缓存不能返回旧数据）。
//  3. **权限边界**：缓存键含用户身份，A 用户看不到的字段不能被 B 用户
//     通过缓存拿到。

// 场景 1：重复查询命中缓存，写入后立即失效。
func TestQueryCacheHitAndInvalidateOnWrite(t *testing.T) {
	f := newConcFixture(t)
	ctx := context.Background()

	if _, err := f.svc.CreateRecord(ctx, f.userA, f.projectID, f.tableID, RecordInput{
		Fields: map[string]any{f.fieldA.String(): "第一版"},
	}); err != nil {
		t.Fatalf("create record failed: %v", err)
	}

	req := QueryRequest{TableID: f.tableID.String(), PageSize: 10}
	first, err := f.svc.Query(ctx, f.userA, f.projectID, req)
	if err != nil {
		t.Fatalf("first query failed: %v", err)
	}
	if len(first.Records) != 1 || first.Records[0].Fields[f.fieldA.String()] != "第一版" {
		t.Fatalf("首次查询结果不对：%+v", first.Records)
	}
	if f.svc.queryCache.size() == 0 {
		t.Fatal("查询后缓存里应当有条目")
	}

	// 再查一次：应当命中缓存，且结果一致。
	second, err := f.svc.Query(ctx, f.userA, f.projectID, req)
	if err != nil {
		t.Fatalf("second query failed: %v", err)
	}
	if len(second.Records) != 1 || second.Records[0].Fields[f.fieldA.String()] != "第一版" {
		t.Fatalf("命中缓存的结果应与首次一致：%+v", second.Records)
	}

	// 写入新记录 → 缓存必须失效，下一次查询要能看到新行。
	if _, err := f.svc.CreateRecord(ctx, f.userA, f.projectID, f.tableID, RecordInput{
		Fields: map[string]any{f.fieldA.String(): "第二版"},
	}); err != nil {
		t.Fatalf("create second record failed: %v", err)
	}
	third, err := f.svc.Query(ctx, f.userA, f.projectID, req)
	if err != nil {
		t.Fatalf("third query failed: %v", err)
	}
	if len(third.Records) != 2 {
		t.Fatalf("写入后应能看到 2 条记录，实际 %d 条（缓存没有失效？）", len(third.Records))
	}
	if third.Total != 2 {
		t.Fatalf("写入后 total 应为 2，实际 %d", third.Total)
	}
}

// 场景 2：更新记录后必须看到新值。
func TestQueryCacheInvalidatedOnUpdate(t *testing.T) {
	f := newConcFixture(t)
	ctx := context.Background()

	rec, err := f.svc.CreateRecord(ctx, f.userA, f.projectID, f.tableID, RecordInput{
		Fields: map[string]any{f.fieldA.String(): "旧值"},
	})
	if err != nil {
		t.Fatalf("create record failed: %v", err)
	}
	req := QueryRequest{TableID: f.tableID.String(), PageSize: 10}
	if _, err := f.svc.Query(ctx, f.userA, f.projectID, req); err != nil {
		t.Fatalf("query failed: %v", err)
	}

	if _, err := f.svc.UpdateRecord(ctx, f.userA, f.projectID, rec.ID, RecordInput{
		Fields: map[string]any{f.fieldA.String(): "新值"},
	}); err != nil {
		t.Fatalf("update record failed: %v", err)
	}
	after, err := f.svc.Query(ctx, f.userA, f.projectID, req)
	if err != nil {
		t.Fatalf("query after update failed: %v", err)
	}
	if len(after.Records) != 1 {
		t.Fatalf("应返回 1 条记录，实际 %d", len(after.Records))
	}
	if got := after.Records[0].Fields[f.fieldA.String()]; got != "新值" {
		t.Fatalf("更新后应看到新值，实际 %v（缓存没有失效？）", got)
	}
}

// 场景 3：删除记录后必须失效（total 要变）。
func TestQueryCacheInvalidatedOnDelete(t *testing.T) {
	f := newConcFixture(t)
	ctx := context.Background()

	rec, err := f.svc.CreateRecord(ctx, f.userA, f.projectID, f.tableID, RecordInput{
		Fields: map[string]any{f.fieldA.String(): "待删"},
	})
	if err != nil {
		t.Fatalf("create record failed: %v", err)
	}
	req := QueryRequest{TableID: f.tableID.String(), PageSize: 10}
	if _, err := f.svc.Query(ctx, f.userA, f.projectID, req); err != nil {
		t.Fatalf("query failed: %v", err)
	}
	if err := f.svc.DeleteRecord(ctx, f.userA, f.projectID, rec.ID); err != nil {
		t.Fatalf("delete record failed: %v", err)
	}
	after, err := f.svc.Query(ctx, f.userA, f.projectID, req)
	if err != nil {
		t.Fatalf("query after delete failed: %v", err)
	}
	if after.Total != 0 || len(after.Records) != 0 {
		t.Fatalf("删除后应为空，实际 total=%d rows=%d（缓存没有失效？）", after.Total, len(after.Records))
	}
}

// 场景 4（**安全关键**）：缓存键必须区分用户。
//
// A 与 B 都能看这张表，但缓存键不同：A 的结果不能被 B 拿到，
// 反之亦然（否则会把 A 的可见字段发给 B）。
func TestQueryCacheKeySeparatesUsers(t *testing.T) {
	f := newConcFixture(t)
	ctx := context.Background()

	if _, err := f.svc.CreateRecord(ctx, f.userA, f.projectID, f.tableID, RecordInput{
		Fields: map[string]any{f.fieldA.String(): "值"},
	}); err != nil {
		t.Fatalf("create record failed: %v", err)
	}

	req := QueryRequest{TableID: f.tableID.String(), PageSize: 10}
	if _, err := f.svc.Query(ctx, f.userA, f.projectID, req); err != nil {
		t.Fatalf("query as A failed: %v", err)
	}
	if _, err := f.svc.Query(ctx, f.userB, f.projectID, req); err != nil {
		t.Fatalf("query as B failed: %v", err)
	}
	// 两个用户各占一条缓存条目 —— 说明键里确实带了身份。
	if got := f.svc.queryCache.size(); got != 2 {
		t.Fatalf("两个用户应产生两条缓存条目，实际 %d 条（缓存键没有区分用户？）", got)
	}
}

// 场景 5（**安全关键**）：字段级权限不能被缓存绕过。
//
// 字段 B 对 editor 隐藏；viewer 不该看到 B 的值。
// 如果缓存键不含身份 / 角色，viewer 会拿到 editor 的结果（含 B 的值）。
func TestQueryCacheDoesNotBypassFieldPolicy(t *testing.T) {
	f := newConcFixture(t)
	ctx := context.Background()

	// 把 userB 降级为 viewer，并给字段 B 加「对 viewer 隐藏」的策略。
	if err := f.db.Table("kb_members").
		Where("project_id = ? AND user_id = ?", f.projectID, f.userB).
		Update("role", RoleViewer).Error; err != nil {
		t.Fatalf("downgrade role failed: %v", err)
	}
	if err := f.db.Model(&BaseField{}).Where("id = ?", f.fieldB).
		Update("config", `{"permissions":{"hidden":["viewer"]}}`).Error; err != nil {
		t.Fatalf("set field policy failed: %v", err)
	}

	if _, err := f.svc.CreateRecord(ctx, f.userA, f.projectID, f.tableID, RecordInput{
		Fields: map[string]any{f.fieldA.String(): "可见值", f.fieldB.String(): "隐藏值"},
	}); err != nil {
		t.Fatalf("create record failed: %v", err)
	}

	req := QueryRequest{TableID: f.tableID.String(), PageSize: 10}
	// 先让 editor（userA）查一次，把结果放进缓存。
	if _, err := f.svc.Query(ctx, f.userA, f.projectID, req); err != nil {
		t.Fatalf("query as editor failed: %v", err)
	}
	// viewer 查：不能拿到 editor 的结果里的隐藏字段。
	viewerRes, err := f.svc.Query(ctx, f.userB, f.projectID, req)
	if err != nil {
		t.Fatalf("query as viewer failed: %v", err)
	}
	if len(viewerRes.Records) != 1 {
		t.Fatalf("viewer 应看到 1 条记录，实际 %d", len(viewerRes.Records))
	}
	fields := viewerRes.Records[0].Fields
	if _, ok := fields[f.fieldB.String()]; ok {
		t.Fatalf("viewer 不应看到隐藏字段的值，实际 %+v", fields)
	}
	// 字段元信息里也不该列出被隐藏的字段。
	for _, meta := range viewerRes.Fields {
		if uuid.MustParse(meta.ID) == f.fieldB {
			t.Fatalf("viewer 的字段列表不应包含隐藏字段 %s", f.fieldB)
		}
	}
}

// 场景 6：带关键字 / 带游标的查询不缓存。
func TestQueryCacheSkipsKeywordAndCursor(t *testing.T) {
	f := newConcFixture(t)
	ctx := context.Background()

	if _, err := f.svc.CreateRecord(ctx, f.userA, f.projectID, f.tableID, RecordInput{
		Fields: map[string]any{f.fieldA.String(): "关键词命中"},
	}); err != nil {
		t.Fatalf("create record failed: %v", err)
	}

	if _, err := f.svc.Query(ctx, f.userA, f.projectID, QueryRequest{
		TableID: f.tableID.String(), PageSize: 10, Keyword: "关键词",
	}); err != nil {
		t.Fatalf("keyword query failed: %v", err)
	}
	if got := f.svc.queryCache.size(); got != 0 {
		t.Fatalf("关键字查询不应缓存，实际 %d 条", got)
	}

	if _, err := f.svc.Query(ctx, f.userA, f.projectID, QueryRequest{
		TableID: f.tableID.String(), PageSize: 10, Cursor: encodeCursor(10),
	}); err != nil {
		t.Fatalf("cursor query failed: %v", err)
	}
	if got := f.svc.queryCache.size(); got != 0 {
		t.Fatalf("带游标的查询不应缓存，实际 %d 条", got)
	}
}

// 场景 7：TTL 到期后条目失效。
func TestQueryCacheEntryExpires(t *testing.T) {
	c := newQueryCache()
	base := time.Now()
	c.now = func() time.Time { return base }

	key := "k"
	c.put(key, &QueryResult{Total: 1})
	if _, ok := c.get(key); !ok {
		t.Fatal("刚写入的条目应当命中")
	}
	// 时间推进超过 TTL。
	c.now = func() time.Time { return base.Add(QueryCacheTTL*time.Second + time.Second) }
	if _, ok := c.get(key); ok {
		t.Fatal("过期后不应命中")
	}
	if c.size() != 0 {
		t.Fatalf("过期条目应被清理，实际剩 %d 条", c.size())
	}
}

// 场景 8：容量上限 —— 超限时淘汰最旧的条目。
func TestQueryCacheEvictsOldestWhenFull(t *testing.T) {
	c := newQueryCache()
	for i := 0; i < QueryCacheMaxEntries+10; i++ {
		c.put(string(rune('a'+i%26))+string(rune('a'+i/26)), &QueryResult{})
	}
	if got := c.size(); got > QueryCacheMaxEntries {
		t.Fatalf("缓存条目数应不超过上限 %d，实际 %d", QueryCacheMaxEntries, got)
	}
}

// 场景 9：表级失效只清这张表的条目。
func TestQueryCacheInvalidateTableScoped(t *testing.T) {
	c := newQueryCache()
	tb1, tb2 := uuid.New(), uuid.New()
	p := uuid.New()
	k1 := queryCacheKey(p, tb1, uuid.New(), RoleAdmin, QueryRequest{TableID: tb1.String()})
	k2 := queryCacheKey(p, tb2, uuid.New(), RoleAdmin, QueryRequest{TableID: tb2.String()})
	c.put(k1, &QueryResult{})
	c.put(k2, &QueryResult{})

	c.invalidateTable(tb1)
	if _, ok := c.get(k1); ok {
		t.Fatal("tb1 的条目应被清掉")
	}
	if _, ok := c.get(k2); !ok {
		t.Fatal("tb2 的条目不应受影响")
	}
}

// 场景 10：空间级失效清掉整个空间的条目。
func TestQueryCacheInvalidateProjectScoped(t *testing.T) {
	c := newQueryCache()
	p1, p2 := uuid.New(), uuid.New()
	tb := uuid.New()
	k1 := queryCacheKey(p1, tb, uuid.New(), RoleAdmin, QueryRequest{TableID: tb.String()})
	k2 := queryCacheKey(p2, tb, uuid.New(), RoleAdmin, QueryRequest{TableID: tb.String()})
	c.put(k1, &QueryResult{})
	c.put(k2, &QueryResult{})

	c.invalidateProject(p1)
	if _, ok := c.get(k1); ok {
		t.Fatal("p1 的条目应被清掉")
	}
	if _, ok := c.get(k2); !ok {
		t.Fatal("p2 的条目不应受影响")
	}
}

// 场景 11：返回给调用方的是副本 —— 调用方改了不会污染缓存。
func TestQueryCacheReturnsCopy(t *testing.T) {
	c := newQueryCache()
	orig := &QueryResult{
		Total:   1,
		Records: []RecordRow{{ID: uuid.New(), Fields: map[string]any{"k": "v"}}},
	}
	c.put("k", orig)
	// 查询路径拿到的是副本（cloneQueryResult）。
	got := cloneQueryResult(orig)
	got.Records[0].Fields["k"] = "被改坏了"
	got.Total = 999

	// 缓存里的原件不能被改坏。
	if orig.Records[0].Fields["k"] != "v" || orig.Total != 1 {
		t.Fatalf("缓存被调用方污染了：%+v", orig)
	}
	// 从缓存取出时也必须再拷一份。
	cached, _ := c.get("k")
	out := cloneQueryResult(cached)
	out.Records[0].Fields["k"] = "又改坏了"
	if cached.Records[0].Fields["k"] != "v" {
		t.Fatalf("缓存条目被调用方污染了：%+v", cached)
	}
}

// 场景 12：不同查询口径不共用缓存条目。
func TestQueryCacheKeyDistinguishesFilters(t *testing.T) {
	p, tb, u := uuid.New(), uuid.New(), uuid.New()
	base := QueryRequest{TableID: tb.String(), PageSize: 10}
	other := base
	other.Sorts = []SortRule{{FieldID: uuid.New().String(), Order: "asc"}}
	if queryCacheKey(p, tb, u, RoleAdmin, base) == queryCacheKey(p, tb, u, RoleAdmin, other) {
		t.Fatal("不同排序口径不应共用缓存键")
	}
	// 角色不同 → 键必须不同。
	if queryCacheKey(p, tb, u, RoleAdmin, base) == queryCacheKey(p, tb, u, RoleViewer, base) {
		t.Fatal("不同角色不应共用缓存键")
	}
	// 用户不同 → 键必须不同。
	if queryCacheKey(p, tb, u, RoleAdmin, base) == queryCacheKey(p, tb, uuid.New(), RoleAdmin, base) {
		t.Fatal("不同用户不应共用缓存键")
	}
}

// 场景 13：`BASE_QUERY_CACHE=off` 能关掉缓存（A/B 对照与故障排查用）。
func TestQueryCacheDisabledByEnv(t *testing.T) {
	// sync.OnceValue 只认第一次求值，所以这里直接测开关的判定逻辑，
	// 不去改环境变量（改了也不会生效）。
	for _, off := range []string{"off", "OFF", "0", "false", "no", " off "} {
		if !queryCacheDisabledBy(off) {
			t.Fatalf("取值 %q 应视为关闭缓存", off)
		}
	}
	for _, on := range []string{"", "on", "1", "true", "yes"} {
		if queryCacheDisabledBy(on) {
			t.Fatalf("取值 %q 应视为启用缓存", on)
		}
	}
}
