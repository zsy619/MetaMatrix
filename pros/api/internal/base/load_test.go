package base

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
)

// 大表与并发的容量验证（清单 P1「1000+ 行 / 50 并发压测未做」）。
//
// 这里不追求吞吐数字，而是锁住三件**会随规模出错**的事：
//  1. 1000+ 行写入后，第一页查询能拿到数据、总数正确；
//  2. 1000+ 行深翻页不漏行、不重复行（keyset 游标在全表规模下成立）；
//  3. 50 个并发写者各写各的记录时，一条都不能丢、总数精确。
//
// 复用 concurrency_test.go 的 Postgres 临时 schema 夹具：
// SQLite 是单写者模型，并发写会返回 SQLITE_BUSY，测不出业务并发语义。

// TestLoadThousandRowsQueryAndDeepPaging 在 1000+ 行的表上验证查询与深翻页。
func TestLoadThousandRowsQueryAndDeepPaging(t *testing.T) {
	f := newConcFixture(t)
	ctx := context.Background()

	const total = 1200
	// 分批写入：BatchCreate 内部按 baseBatchChunk 分块，这里再粗一档，
	// 避免单次请求体过大，同时覆盖「多次批量写 → 排序位连续」这条路径。
	const batch = 200
	created := 0
	for start := 0; start < total; start += batch {
		items := make([]RecordInput, 0, batch)
		for i := start; i < start+batch && i < total; i++ {
			items = append(items, RecordInput{Fields: map[string]any{
				f.fieldA.String(): fmt.Sprintf("行-%04d", i),
				f.fieldB.String(): fmt.Sprintf("值-%04d", i),
			}})
		}
		rows, err := f.svc.BatchCreate(ctx, f.userA, f.projectID, f.tableID, items)
		if err != nil {
			t.Fatalf("批量写入第 %d 批失败：%v", start/batch, err)
		}
		created += len(rows)
	}
	if created != total {
		t.Fatalf("应写入 %d 行，实际 %d 行", total, created)
	}

	// 首页查询：总数必须精确，行数等于页大小上限。
	first, err := f.svc.Query(ctx, f.userA, f.projectID, QueryRequest{
		TableID: f.tableID.String(), PageSize: MaxPageSize,
	})
	if err != nil {
		t.Fatalf("首页查询失败：%v", err)
	}
	if first.Total != int64(total) {
		t.Fatalf("总数应为 %d，实际 %d", total, first.Total)
	}
	if len(first.Records) != MaxPageSize {
		t.Fatalf("首页应返回 %d 行，实际 %d 行", MaxPageSize, len(first.Records))
	}

	// 深翻页：把全表翻完，验证不漏行、不重复行。
	seen := make(map[uuid.UUID]struct{}, total)
	cursor := first.Page.NextCursor
	pages := 1
	for cursor != "" {
		page, err := f.svc.Query(ctx, f.userA, f.projectID, QueryRequest{
			TableID: f.tableID.String(), PageSize: MaxPageSize, Cursor: cursor,
		})
		if err != nil {
			t.Fatalf("第 %d 页查询失败：%v", pages+1, err)
		}
		for _, row := range page.Records {
			if _, dup := seen[row.ID]; dup {
				t.Fatalf("深翻页出现重复记录 %s", row.ID)
			}
			seen[row.ID] = struct{}{}
		}
		pages++
		cursor = page.Page.NextCursor
		if pages > total { // 防御：游标没终止也不能死循环
			t.Fatal("深翻页游标未终止")
		}
	}
	for _, row := range first.Records {
		seen[row.ID] = struct{}{}
	}
	if len(seen) != total {
		t.Fatalf("深翻页应覆盖 %d 行，实际覆盖 %d 行", total, len(seen))
	}
}

// TestLoadFiftyConcurrentWriters 50 个并发写者各写 5 行：一条都不能丢。
func TestLoadFiftyConcurrentWriters(t *testing.T) {
	f := newConcFixture(t)
	ctx := context.Background()

	const writers = 50
	const perWriter = 5
	const expect = writers * perWriter

	var wg sync.WaitGroup
	errs := make([]error, writers)
	wg.Add(writers)
	for w := 0; w < writers; w++ {
		go func(idx int) {
			defer wg.Done()
			for i := 0; i < perWriter; i++ {
				_, err := f.svc.CreateRecord(ctx, f.userA, f.projectID, f.tableID, RecordInput{
					Fields: map[string]any{
						f.fieldA.String(): fmt.Sprintf("写手-%02d-%02d", idx, i),
						f.fieldB.String(): fmt.Sprintf("%02d", i),
					},
				})
				if err != nil {
					errs[idx] = err
					return
				}
			}
		}(w)
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			t.Fatalf("第 %d 个写者失败：%v", i, err)
		}
	}

	res, err := f.svc.Query(ctx, f.userA, f.projectID, QueryRequest{
		TableID: f.tableID.String(), PageSize: MaxPageSize,
	})
	if err != nil {
		t.Fatalf("查询失败：%v", err)
	}
	if res.Total != int64(expect) {
		t.Fatalf("并发写入后总数应为 %d，实际 %d", expect, res.Total)
	}

	// 抽查内容：每个写者的第一行都要能查到（确认不是只写了总数）。
	values := map[string]struct{}{}
	for _, row := range res.Records {
		if v, ok := row.Fields[f.fieldA.String()].(string); ok {
			values[v] = struct{}{}
		}
	}
	for w := 0; w < writers; w++ {
		key := fmt.Sprintf("写手-%02d-00", w)
		if _, ok := values[key]; !ok {
			t.Fatalf("缺少写手 %d 的记录 %q", w, key)
		}
	}
}

// TestLoadConcurrentReadsDuringWrite 并发读不应被并发写拖垮或报错。
func TestLoadConcurrentReadsDuringWrite(t *testing.T) {
	f := newConcFixture(t)
	ctx := context.Background()

	// 先落一批基线数据，让读侧有东西可读。
	base := make([]RecordInput, 0, 100)
	for i := 0; i < 100; i++ {
		base = append(base, RecordInput{Fields: map[string]any{
			f.fieldA.String(): fmt.Sprintf("基线-%03d", i),
		}})
	}
	if _, err := f.svc.BatchCreate(ctx, f.userA, f.projectID, f.tableID, base); err != nil {
		t.Fatalf("基线写入失败：%v", err)
	}

	const readers = 20
	const writes = 20
	var wg sync.WaitGroup
	readErrs := make([]error, readers)
	writeErrs := make([]error, writes)

	wg.Add(readers + writes)
	for r := 0; r < readers; r++ {
		go func(idx int) {
			defer wg.Done()
			for i := 0; i < 10; i++ {
				if _, err := f.svc.Query(ctx, f.userA, f.projectID, QueryRequest{
					TableID: f.tableID.String(), PageSize: 50,
				}); err != nil {
					readErrs[idx] = err
					return
				}
			}
		}(r)
	}
	for w := 0; w < writes; w++ {
		go func(idx int) {
			defer wg.Done()
			for i := 0; i < 5; i++ {
				if _, err := f.svc.CreateRecord(ctx, f.userA, f.projectID, f.tableID, RecordInput{
					Fields: map[string]any{
						f.fieldA.String(): fmt.Sprintf("并发写-%02d-%02d", idx, i),
					},
				}); err != nil {
					writeErrs[idx] = err
					return
				}
			}
		}(w)
	}
	wg.Wait()
	for i, err := range readErrs {
		if err != nil {
			t.Fatalf("第 %d 个读者失败：%v", i, err)
		}
	}
	for i, err := range writeErrs {
		if err != nil {
			t.Fatalf("第 %d 个写者失败：%v", i, err)
		}
	}

	final, err := f.svc.Query(ctx, f.userA, f.projectID, QueryRequest{
		TableID: f.tableID.String(), PageSize: MaxPageSize,
	})
	if err != nil {
		t.Fatalf("最终查询失败：%v", err)
	}
	if final.Total != int64(100+writes*5) {
		t.Fatalf("最终总数应为 %d，实际 %d", 100+writes*5, final.Total)
	}
}

// TestLoadDeepPageLatencyBound 深翻页的耗时不随页数线性增长。
//
// 这是「keyset 游标在全表规模下真的生效」的守门测试：
// 若实现退回 offset 扫描，最后一页会明显慢于第一页。
func TestLoadDeepPageLatencyBound(t *testing.T) {
	if testing.Short() {
		t.Skip("压测用例，-short 下跳过")
	}
	f := newConcFixture(t)
	ctx := context.Background()

	const total = 1500
	items := make([]RecordInput, 0, total)
	for i := 0; i < total; i++ {
		items = append(items, RecordInput{Fields: map[string]any{
			f.fieldA.String(): fmt.Sprintf("深翻-%04d", i),
		}})
	}
	for start := 0; start < total; start += 300 {
		end := start + 300
		if end > total {
			end = total
		}
		if _, err := f.svc.BatchCreate(ctx, f.userA, f.projectID, f.tableID, items[start:end]); err != nil {
			t.Fatalf("批量写入失败：%v", err)
		}
	}

	// 首页耗时
	t0 := time.Now()
	first, err := f.svc.Query(ctx, f.userA, f.projectID, QueryRequest{
		TableID: f.tableID.String(), PageSize: 200,
	})
	if err != nil {
		t.Fatalf("首页查询失败：%v", err)
	}
	firstDur := time.Since(t0)

	// 翻到最后一页
	cursor := first.Page.NextCursor
	lastDur := time.Duration(0)
	pages := 1
	for cursor != "" {
		t1 := time.Now()
		page, err := f.svc.Query(ctx, f.userA, f.projectID, QueryRequest{
			TableID: f.tableID.String(), PageSize: 200, Cursor: cursor,
		})
		if err != nil {
			t.Fatalf("第 %d 页查询失败：%v", pages+1, err)
		}
		lastDur = time.Since(t1)
		pages++
		cursor = page.Page.NextCursor
		if pages > 50 {
			t.Fatal("翻页未终止")
		}
	}
	if pages < 5 {
		t.Fatalf("数据量不足，未能形成深翻页场景（pages=%d）", pages)
	}
	// 允许 5 倍余量：深翻页不应比首页慢一个数量级。
	if lastDur > firstDur*5+time.Second {
		t.Fatalf("深翻页耗时 %v 远超首页 %v，keyset 可能退化成 offset 扫描", lastDur, firstDur)
	}
	t.Logf("首页 %v，末页 %v，共 %d 页", firstDur, lastDur, pages)
}
