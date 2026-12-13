package service

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	"gorm.io/gorm/logger"

	"metamatrix/api/internal/model"
)

// treeChildrenLegacy 是 TreeChildren 改造前的实现（假懒加载）：
// 全量拉整棵树，再在内存里按 parent_id 过滤。
//
// 留着它做**差分测试**：新实现必须与它的可见性结果完全一致，
// 否则就是泄露私有节点。
func (s *KnowledgeService) treeChildrenLegacy(ownerID, projectID uuid.UUID, spaceID, parentID *uuid.UUID) ([]model.KnowledgeNode, error) {
	nodes, err := s.TreeInSpace(ownerID, projectID, spaceID)
	if err != nil {
		return nil, err
	}
	out := make([]model.KnowledgeNode, 0)
	for _, n := range nodes {
		if parentID == nil {
			if n.ParentID == nil {
				out = append(out, n)
			}
			continue
		}
		if n.ParentID != nil && *n.ParentID == *parentID {
			out = append(out, n)
		}
	}
	return out, nil
}

// 条 12 后续：新的 TreeChildren 与旧的「全量拉 + 内存过滤」结果必须完全一致。
//
// 这是**差分测试**：旧实现是已知正确的（它就是线上跑过的逻辑），
// 新实现换了查询方式，可见性判定也换了实现（内存索引 vs 逐节点查库），
// 两者必须在任意树形 + 任意私有配置下给出同样的结果。
func TestTreeChildrenMatchesLegacyVisibility(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	other := uuid.New()

	// 造一棵有各种私有配置的树：
	//   根A（公开）
	//     ├ 根A子1（公开）
	//     │   └ 根A子1孙（公开）
	//     └ 根A子2（私有，名单里没有 owner）← 应被隐藏
	//   根B（私有，名单里没有 owner）← 应被隐藏
	//     └ 根B子（公开）← 父私有，子也该隐藏
	//   根C（私有，名单里有 owner）← 可见
	//     └ 根C子（公开）← 应可见
	rootA := mustCreateNode(t, svc, owner, project.ID, "根A", nil)
	child1 := mustCreateNode(t, svc, owner, project.ID, "根A子1", &rootA)
	mustCreateNode(t, svc, owner, project.ID, "根A子1孙", &child1)
	aChild2 := mustCreateNode(t, svc, owner, project.ID, "根A子2", &rootA)
	mustSetPrivate(t, svc, owner, project.ID, aChild2, other.String())

	rootB := mustCreateNode(t, svc, owner, project.ID, "根B", nil)
	mustSetPrivate(t, svc, owner, project.ID, rootB, other.String())
	mustCreateNode(t, svc, owner, project.ID, "根B子", &rootB)

	rootC := mustCreateNode(t, svc, owner, project.ID, "根C", nil)
	mustSetPrivate(t, svc, owner, project.ID, rootC, owner.String())
	mustCreateNode(t, svc, owner, project.ID, "根C子", &rootC)

	// 逐个父节点对比新旧实现。
	parents := []*uuid.UUID{nil, &rootA, &rootB, &rootC, &child1}
	for _, p := range parents {
		legacy, err := svc.treeChildrenLegacy(owner, project.ID, nil, p)
		if err != nil {
			t.Fatalf("legacy: %v", err)
		}
		fresh, err := svc.TreeChildren(owner, project.ID, nil, p)
		if err != nil {
			t.Fatalf("fresh: %v", err)
		}
		if len(legacy) != len(fresh) {
			t.Fatalf("parent=%v: legacy %d rows, fresh %d rows", p, len(legacy), len(fresh))
		}
		legacyIDs := map[uuid.UUID]bool{}
		for _, n := range legacy {
			legacyIDs[n.ID] = true
		}
		for _, n := range fresh {
			if !legacyIDs[n.ID] {
				t.Fatalf("parent=%v: fresh returned extra node %s (%s)", p, n.ID, n.Title)
			}
		}
	}

	// 根级：应看到 根A / 根C，不应看到 根B。
	roots, err := svc.TreeChildren(owner, project.ID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	titles := map[string]bool{}
	for _, n := range roots {
		titles[n.Title] = true
	}
	if !titles["根A"] || !titles["根C"] {
		t.Fatalf("roots = %v, want 根A and 根C", titles)
	}
	if titles["根B"] {
		t.Fatal("private root 根B must not be visible")
	}

	// 根B 的子节点：父不可见 ⇒ 子也不可见（且不泄露根B 的存在）。
	underB, err := svc.TreeChildren(owner, project.ID, nil, &rootB)
	if err != nil {
		t.Fatal(err)
	}
	if len(underB) != 0 {
		t.Fatalf("children of private parent = %d, want 0", len(underB))
	}

	// 根A 的子节点：根A子1 可见，根A子2 私有应被隐藏。
	underA, err := svc.TreeChildren(owner, project.ID, nil, &rootA)
	if err != nil {
		t.Fatal(err)
	}
	underATitles := map[string]bool{}
	for _, n := range underA {
		underATitles[n.Title] = true
	}
	if !underATitles["根A子1"] {
		t.Fatalf("under 根A = %v, want 根A子1", underATitles)
	}
	if underATitles["根A子2"] {
		t.Fatal("private child 根A子2 must not be visible")
	}

	// 根C（私有但名单里有 owner）的子节点应可见。
	underC, err := svc.TreeChildren(owner, project.ID, nil, &rootC)
	if err != nil {
		t.Fatal(err)
	}
	if len(underC) != 1 || underC[0].Title != "根C子" {
		t.Fatalf("under 根C = %v, want [根C子]", underC)
	}
}

// 条 12 后续：TreeChildren 只返回**直接**子节点，不返回整棵树。
func TestTreeChildrenReturnsOnlyDirectChildren(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	root := mustCreateNode(t, svc, owner, project.ID, "根", nil)
	child := mustCreateNode(t, svc, owner, project.ID, "子", &root)
	mustCreateNode(t, svc, owner, project.ID, "孙", &child)

	kids, err := svc.TreeChildren(owner, project.ID, nil, &root)
	if err != nil {
		t.Fatal(err)
	}
	if len(kids) != 1 || kids[0].Title != "子" {
		t.Fatalf("children of 根 = %v, want exactly [子]", kids)
	}
	roots, err := svc.TreeChildren(owner, project.ID, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(roots) != 1 || roots[0].Title != "根" {
		t.Fatalf("roots = %v, want exactly [根]", roots)
	}
}

// 条 12 后续：可见性索引的判定必须与 nodeVisible 逐节点查库一致。
func TestNodeVisibilityIndexMatchesNodeVisible(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	other := uuid.New()
	root := mustCreateNode(t, svc, owner, project.ID, "根", nil)
	child := mustCreateNode(t, svc, owner, project.ID, "子", &root)
	private := mustCreateNode(t, svc, owner, project.ID, "私有", &root)
	mustSetPrivate(t, svc, owner, project.ID, private, other.String())
	mustCreateNode(t, svc, owner, project.ID, "深", &child)

	idx, err := svc.buildNodeVisibilityIndex(project.ID, owner)
	if err != nil {
		t.Fatal(err)
	}
	for _, title := range []string{"根", "子", "私有", "深"} {
		node := mustFindNode(t, svc, project.ID, title)
		want := svc.nodeVisible(owner, node)
		got := idx.visible(node)
		if got != want {
			t.Fatalf("%s: index=%v, nodeVisible=%v", title, got, want)
		}
	}
}

// 条 12 后续：懒加载**真的**少查了 ——
// 展开一个子节点不应触发「全量拉整棵树」。
//
// 用 SQL 日志计数：改造前的 TreeChildren 会跑一条不带 parent_id 过滤的
// 全表查询；改造后应该带 `parent_id = ?` / `parent_id IS NULL`。
func TestTreeChildrenFiltersInSQL(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeTombstoneSQLite{}); err != nil {
		t.Fatal(err)
	}
	root := mustCreateNode(t, svc, owner, project.ID, "根", nil)
	mustCreateNode(t, svc, owner, project.ID, "子", &root)

	// 挂 SQL 收集器到 svc 用的那个 db 上。
	collector := &sqlCollector{}
	db.Logger = logger.New(collector, logger.Config{
		LogLevel:           logger.Info,
		ParameterizedQueries: false,
	})
	collector.sqls = nil
	if _, err := svc.TreeChildren(owner, project.ID, nil, &root); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, q := range collector.sqls {
		if strings.Contains(q, "kb_nodes") && strings.Contains(q, "parent_id =") {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected a SQL query filtering on parent_id, got:\n%s", strings.Join(collector.sqls, "\n---\n"))
	}

	// 对比：旧实现（全量拉 + 内存过滤）会跑一条**不带** parent_id 过滤的全表查询。
	collector.sqls = nil
	if _, err := svc.treeChildrenLegacy(owner, project.ID, nil, &root); err != nil {
		t.Fatal(err)
	}
	legacyHasUnfiltered := false
	for _, q := range collector.sqls {
		if strings.Contains(q, "kb_nodes") && !strings.Contains(q, "parent_id =") && !strings.Contains(q, "parent_id IS NULL") {
			legacyHasUnfiltered = true
		}
	}
	if !legacyHasUnfiltered {
		t.Fatal("legacy path should run an unfiltered full-tree query (the bug we are fixing)")
	}
}

// sqlCollector 把 SQL 收集到 slice 里。
type sqlCollector struct {
	sqls []string
}

func (c *sqlCollector) Write(p []byte) (int, error) {
	c.sqls = append(c.sqls, string(p))
	return len(p), nil
}

func (c *sqlCollector) Printf(format string, args ...interface{}) {
	c.sqls = append(c.sqls, fmt.Sprintf(format, args...))
}

// ─────────────── 测试辅助 ───────────────

func mustCreateNode(t *testing.T, svc *KnowledgeService, owner, projectID uuid.UUID, title string, parent *uuid.UUID) uuid.UUID {
	t.Helper()
	node, err := svc.Create(owner, projectID, KnowledgeNodeInput{
		NodeType: "folder",
		Title:    title,
		ParentID: parent,
	})
	if err != nil {
		t.Fatalf("create %s: %v", title, err)
	}
	return node.ID
}

func mustFindNode(t *testing.T, svc *KnowledgeService, projectID uuid.UUID, title string) model.KnowledgeNode {
	t.Helper()
	var node model.KnowledgeNode
	if err := svc.db.Where("project_id = ? AND title = ?", projectID, title).First(&node).Error; err != nil {
		t.Fatalf("find %s: %v", title, err)
	}
	return node
}

// mustSetPrivate 把节点设为私有，并把 created_by 改成**别人**。
//
// 为什么必须改 created_by：
// nodeAllowsUser 对「创建者本人」永远返回 true —— 所以创建者能看到自己建的私有节点。
// 要模拟「别人的私有节点」，必须让 created_by 不是当前用户。
func mustSetPrivate(t *testing.T, svc *KnowledgeService, owner, projectID, nodeID uuid.UUID, allowed string) {
	t.Helper()
	creator := uuid.New()
	if err := svc.db.Model(&model.KnowledgeNode{}).Where("id = ?", nodeID).
		Update("created_by", creator).Error; err != nil {
		t.Fatalf("set created_by: %v", err)
	}
	if _, err := svc.SetNodeAccess(owner, projectID, nodeID, NodeAccessInput{
		Visibility:   "private",
		AllowedUsers: allowed,
	}); err != nil {
		t.Fatalf("set private: %v", err)
	}
}
