package service

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

// 条 12：目录树的游标分页必须「不重不漏」：
// 每一行恰好出现一次，且顺序与全量视图一致。
func TestTreeCursorPageCoversAllRowsExactlyOnce(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	// 造 7 个节点（含子节点）。
	ids := make([]uuid.UUID, 0, 7)
	for i := 0; i < 5; i++ {
		n := &knowledgeNodeSQLite{
			ID:        uuid.New(),
			ProjectID: project.ID,
			NodeType:  "doc",
			Title:     "根节点 " + string(rune('A'+i)),
			CreatedBy: owner,
		}
		if err := db.Create(n).Error; err != nil {
			t.Fatal(err)
		}
		ids = append(ids, n.ID)
	}
	for i := 0; i < 2; i++ {
		n := &knowledgeNodeSQLite{
			ID:        uuid.New(),
			ProjectID: project.ID,
			ParentID:  &ids[0],
			NodeType:  "doc",
			Title:     "子节点 " + string(rune('A'+i)),
			CreatedBy: owner,
		}
		if err := db.Create(n).Error; err != nil {
			t.Fatal(err)
		}
		ids = append(ids, n.ID)
	}

	// 全量视图作为基准。
	full, err := svc.TreeInSpace(owner, project.ID, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(full) != 7 {
		t.Fatalf("full = %d, want 7", len(full))
	}

	// 每次取 2 条，逐页拉完。
	seen := map[uuid.UUID]int{}
	cursor := ""
	pages := 0
	for {
		page, err := svc.TreeCursorPage(owner, project.ID, nil, 2, cursor)
		if err != nil {
			t.Fatalf("page: %v", err)
		}
		pages++
		if pages > 20 {
			t.Fatal("cursor pagination did not terminate")
		}
		for _, n := range page.Items {
			seen[n.ID]++
		}
		if !page.HasMore {
			break
		}
		if page.NextCursor == "" {
			t.Fatal("hasMore but empty nextCursor")
		}
		cursor = page.NextCursor
	}
	if len(seen) != 7 {
		t.Fatalf("seen %d distinct nodes, want 7", len(seen))
	}
	for id, count := range seen {
		if count != 1 {
			t.Fatalf("node %s appeared %d times, want 1", id, count)
		}
	}
	if pages < 4 {
		t.Fatalf("pages = %d, want at least 4 (7 rows / 2 per page)", pages)
	}
}

// 条 12：非法游标必须报错，而不是静默返回全量。
func TestTreeCursorPageRejectsInvalidCursor(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	if _, err := svc.TreeCursorPage(owner, project.ID, nil, 10, "not-a-cursor"); err == nil {
		t.Fatal("want error for invalid cursor")
	}
	if _, err := svc.TreeCursorPage(owner, project.ID, nil, 10, ""); err != nil {
		t.Fatalf("empty cursor should be allowed: %v", err)
	}
}

// 条 12：增量变更集要能区分 added / updated / removed。
func TestTreeChangesSinceClassifiesAddedUpdatedRemoved(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	base := time.Now().UTC().Add(-time.Hour)

	// 一个「早就存在」的节点，作为基线。
	old := &knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
		Title: "老节点", CreatedBy: owner,
		CreatedAt: base, UpdatedAt: base,
	}
	if err := db.Create(old).Error; err != nil {
		t.Fatal(err)
	}
	// 一个水位之后新建的节点。
	fresh := &knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
		Title: "新节点", CreatedBy: owner,
		CreatedAt: base.Add(time.Minute), UpdatedAt: base.Add(time.Minute),
	}
	if err := db.Create(fresh).Error; err != nil {
		t.Fatal(err)
	}
	// 一个水位之后被移入回收站的节点。
	gone := &knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
		Title: "被删节点", CreatedBy: owner,
		CreatedAt: base, UpdatedAt: base.Add(2 * time.Minute),
	}
	if err := db.Create(gone).Error; err != nil {
		t.Fatal(err)
	}
	trashedAt := base.Add(2 * time.Minute)
	if err := db.Model(&knowledgeNodeSQLite{}).Where("id = ?", gone.ID).
		Update("trashed_at", trashedAt).Error; err != nil {
		t.Fatal(err)
	}

	// 空游标 = 冷启动：所有还在目录里的节点都算 added。
	cold, err := svc.TreeChangesSince(owner, project.ID, nil, "", 100)
	if err != nil {
		t.Fatalf("cold changes: %v", err)
	}
	coldAdded := map[uuid.UUID]bool{}
	for _, n := range cold.Added {
		coldAdded[n.ID] = true
	}
	if !coldAdded[fresh.ID] || !coldAdded[old.ID] {
		t.Fatalf("cold start should treat every live node as added, got %v", coldAdded)
	}

	// 取一个真实游标当基线，再制造「基线之后」的变更。
	basePage, err := svc.TreeCursorPage(owner, project.ID, nil, 100, "")
	if err != nil {
		t.Fatal(err)
	}
	if basePage.Cursor == "" {
		t.Fatal("page cursor should not be empty")
	}
	// 把老节点改成基线之后更新的（模拟改名 / 移动）。
	touched := base.Add(3 * time.Minute)
	if err := db.Model(&knowledgeNodeSQLite{}).Where("id = ?", old.ID).
		Updates(map[string]any{"updated_at": touched, "title": "老节点改名"}).Error; err != nil {
		t.Fatal(err)
	}

	changes, err := svc.TreeChangesSince(owner, project.ID, nil, basePage.Cursor, 100)
	if err != nil {
		t.Fatalf("changes: %v", err)
	}
	addedIDs := map[uuid.UUID]bool{}
	for _, n := range changes.Added {
		addedIDs[n.ID] = true
	}
	updatedIDs := map[uuid.UUID]bool{}
	for _, n := range changes.Updated {
		updatedIDs[n.ID] = true
	}
	removedIDs := map[uuid.UUID]bool{}
	for _, n := range changes.Removed {
		removedIDs[n.ID] = true
	}
	// 老节点在基线之前就存在、基线之后被改 → 属于 updated。
	if !updatedIDs[old.ID] {
		t.Fatalf("touched node should be in updated, got added=%v updated=%v", addedIDs, updatedIDs)
	}
	if addedIDs[old.ID] {
		t.Fatal("touched node should not be in added")
	}
	if !removedIDs[gone.ID] {
		t.Fatal("trashed node should be in removed")
	}
	if changes.Cursor == "" {
		t.Fatal("cursor should not be empty")
	}
}

// 条 12：增量变更的水位要能续拉 —— 带上返回的 cursor 再拉，不该重复返回同一批。
func TestTreeChangesCursorAdvancesWatermark(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	base := time.Now().UTC().Add(-time.Hour)
	for i := 0; i < 3; i++ {
		n := &knowledgeNodeSQLite{
			ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
			Title: "节点", CreatedBy: owner,
			// 严格晚于水位（用 base+1s 起算，避免踩到「恰好等于水位」的边界）。
			CreatedAt: base.Add(time.Duration(i+1) * time.Minute),
			UpdatedAt: base.Add(time.Duration(i+1) * time.Minute),
		}
		if err := db.Create(n).Error; err != nil {
			t.Fatal(err)
		}
	}
	first, err := svc.TreeChangesSince(owner, project.ID, nil, "", 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(first.Added) != 3 {
		t.Fatalf("first added = %d, want 3", len(first.Added))
	}
	// 用返回的游标再拉一次：不应再返回这些节点。
	second, err := svc.TreeChangesSince(owner, project.ID, nil, first.Cursor, 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(second.Added) != 0 {
		t.Fatalf("second added = %d, want 0", len(second.Added))
	}
	if len(second.Updated) != 0 {
		t.Fatalf("second updated = %d, want 0", len(second.Updated))
	}
}

// 条 12：**硬删除**的节点要出现在 removed 里。
//
// 目录树的「删除节点」走的是硬删除（行从 kb_nodes 消失），
// 所以增量接口必须靠删除墓碑才能知道它没了。
// 这个用例是浏览器实测发现「删了之后跨标签页不消失」的回归测试。
func TestTreeChangesReportsHardDeletedNodes(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	// 造一个节点并删掉它（走真正的 Delete 服务，墓碑才会被写）。
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "待删节点", "")
	if err != nil {
		t.Fatal(err)
	}
	// 先取一个基线游标（删之前的目录状态）。
	basePage, err := svc.TreeCursorPage(owner, project.ID, nil, 100, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.Delete(owner, project.ID, node.ID); err != nil {
		t.Fatalf("delete: %v", err)
	}
	// 删除后从增量接口拉，应该在 removed 里看到它。
	changes, err := svc.TreeChangesSince(owner, project.ID, nil, basePage.Cursor, 100)
	if err != nil {
		t.Fatalf("changes: %v", err)
	}
	removedIDs := map[uuid.UUID]bool{}
	for _, n := range changes.Removed {
		removedIDs[n.ID] = true
	}
	if !removedIDs[node.ID] {
		t.Fatalf("hard-deleted node should be in removed, got %+v", changes.Removed)
	}
}

// 条 12：墓碑的游标与节点侧的游标同空间 —— 删除后增量能从同一个基线续拉。
func TestTreeChangesCursorWorksAcrossTombstones(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "节点", "")
	if err != nil {
		t.Fatal(err)
	}
	basePage, err := svc.TreeCursorPage(owner, project.ID, nil, 100, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.Delete(owner, project.ID, node.ID); err != nil {
		t.Fatal(err)
	}
	changes, err := svc.TreeChangesSince(owner, project.ID, nil, basePage.Cursor, 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(changes.Removed) != 1 {
		t.Fatalf("removed = %d, want 1", len(changes.Removed))
	}
	// 用返回的游标再拉一次：不该重复返回同一条墓碑。
	second, err := svc.TreeChangesSince(owner, project.ID, nil, changes.Cursor, 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(second.Removed) != 0 {
		t.Fatalf("second removed = %d, want 0", len(second.Removed))
	}
}

// 条 12：私有节点不能通过游标分页泄露。
func TestTreeCursorPageHidesPrivateNodes(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	other := uuid.New()
	// 公开节点。
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
		Title: "公开", CreatedBy: owner, Visibility: "space",
	}).Error; err != nil {
		t.Fatal(err)
	}
	// 私有节点：名单里没有 owner。
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
		Title: "私有", CreatedBy: other, Visibility: "private",
		AllowedUsers: other.String(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	page, err := svc.TreeCursorPage(owner, project.ID, nil, 100, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Items) != 1 {
		t.Fatalf("items = %d, want 1 (private must be hidden)", len(page.Items))
	}
	if page.Items[0].Title != "公开" {
		t.Fatalf("title = %q, want 公开", page.Items[0].Title)
	}
}
