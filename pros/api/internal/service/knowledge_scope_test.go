package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 概览看板与知识图谱的口径测试。
//
// 一个项目下有多个知识库时，概览要回答「这个知识库有多少内容」，
// 图谱要回答「这个知识库的结构长什么样」——
// 所以统计必须跟着当前知识库走，不能把项目下所有库混在一起数。

// openScopeSQLite 准备一个带知识库、节点、文档、评论、事件的库。
func openScopeSQLite(t *testing.T) (*gorm.DB, uuid.UUID, uuid.UUID, *KnowledgeService, *model.KnowledgeSpace, *model.KnowledgeSpace) {
	t.Helper()
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(
		&knowledgeSpaceSQLite{},
		&knowledgeNodeSQLite{},
		&docCommentSQLite{},
		&knowledgeEventSQLite{},
	); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "口径项目", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	first, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "产品手册"})
	if err != nil {
		t.Fatal(err)
	}
	second, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "研发笔记"})
	if err != nil {
		t.Fatal(err)
	}
	return db, owner, project.ID, svc, first, second
}

// TestSpaceSummaryScopedToCurrentSpace 概览统计只算当前知识库。
func TestSpaceSummaryScopedToCurrentSpace(t *testing.T) {
	db, owner, projectID, svc, first, second := openScopeSQLite(t)

	// 产品手册：2 个节点（1 文档 + 1 文件夹），2 条评论。
	docA, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &first.ID, "手册章节", "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Create(owner, projectID, KnowledgeNodeInput{
		SpaceID:  &first.ID,
		NodeType: "folder",
		Title:    "手册分组",
	}); err != nil {
		t.Fatal(err)
	}
	// 研发笔记：1 个节点（1 文档）。
	if _, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &second.ID, "研发记录", ""); err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		if err := db.Create(&model.DocComment{
			ID:           uuid.New(),
			DocID:        *docA.DocumentID,
			AuthorUserID: owner,
			Content:      "批注",
			Resolved:     false,
			CreatedAt:    time.Now(),
			UpdatedAt:    time.Now(),
		}).Error; err != nil {
			t.Fatal(err)
		}
	}

	// 全部知识库：项目级口径（历史行为）。
	all, err := svc.SpaceSummary(owner, projectID, nil)
	if err != nil {
		t.Fatal(err)
	}
	if all.NodeCount != 3 || all.DocCount != 2 || all.FolderCount != 1 {
		t.Fatalf("全部知识库口径不对: 节点 %d / 文档 %d / 文件夹 %d，期望 3 / 2 / 1",
			all.NodeCount, all.DocCount, all.FolderCount)
	}
	if all.CommentCount != 2 {
		t.Fatalf("全部知识库评论数 = %d，期望 2", all.CommentCount)
	}

	// 当前知识库 = 产品手册：只统计它自己。
	scoped, err := svc.SpaceSummary(owner, projectID, &first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if scoped.NodeCount != 2 {
		t.Fatalf("产品手册节点数 = %d，期望 2", scoped.NodeCount)
	}
	if scoped.DocCount != 1 {
		t.Fatalf("产品手册文档数 = %d，期望 1", scoped.DocCount)
	}
	if scoped.FolderCount != 1 {
		t.Fatalf("产品手册文件夹数 = %d，期望 1", scoped.FolderCount)
	}
	if scoped.CommentCount != 2 {
		t.Fatalf("产品手册评论数 = %d，期望 2", scoped.CommentCount)
	}
	// 最近更新也只应出现本库节点。
	for _, node := range scoped.RecentUpdates {
		if node.SpaceID == nil || *node.SpaceID != first.ID {
			t.Fatalf("最近更新混进了别的知识库节点: %s", node.Title)
		}
	}
}

// TestBuildGraphScopedToCurrentSpace 知识图谱只画当前知识库。
func TestBuildGraphScopedToCurrentSpace(t *testing.T) {
	_, owner, projectID, svc, first, second := openScopeSQLite(t)

	if _, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &first.ID, "手册章节", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &second.ID, "研发记录", ""); err != nil {
		t.Fatal(err)
	}

	all, err := svc.BuildGraph(owner, projectID, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(all.Nodes) != 2 {
		t.Fatalf("全部知识库图谱节点 = %d，期望 2", len(all.Nodes))
	}

	scoped, err := svc.BuildGraph(owner, projectID, &first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(scoped.Nodes) != 1 {
		t.Fatalf("产品手册图谱节点 = %d，期望 1", len(scoped.Nodes))
	}
	if scoped.Nodes[0].Title != "手册章节" {
		t.Fatalf("产品手册图谱节点 = %q，期望「手册章节」", scoped.Nodes[0].Title)
	}
}

// TestListEventsScopedToCurrentSpace 最近活动按知识库过滤。
func TestListEventsScopedToCurrentSpace(t *testing.T) {
	db, owner, projectID, svc, first, second := openScopeSQLite(t)

	docA, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &first.ID, "手册章节", "")
	if err != nil {
		t.Fatal(err)
	}
	docB, err := svc.CreateDocWithNodeInSpace(owner, projectID, nil, &second.ID, "研发记录", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, node := range []*model.KnowledgeNode{docA, docB} {
		if err := db.Create(&model.KnowledgeEvent{
			ID:          uuid.New(),
			ProjectID:   projectID,
			EventType:   "node.created",
			NodeID:      &node.ID,
			DocumentID:  node.DocumentID,
			ActorUserID: owner,
			CreatedAt:   time.Now(),
		}).Error; err != nil {
			t.Fatal(err)
		}
	}

	scoped, err := svc.ListEvents(owner, projectID, 50, &first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(scoped) != 1 {
		t.Fatalf("产品手册事件数 = %d，期望 1", len(scoped))
	}
	if scoped[0].NodeID == nil || *scoped[0].NodeID != docA.ID {
		t.Fatalf("产品手册事件指向了别的节点: %+v", scoped[0])
	}
}

// TestResolveScopeSpaceRejectsForeignSpace 别的项目的知识库 id 必须被拒。
func TestResolveScopeSpaceRejectsForeignSpace(t *testing.T) {
	db, owner, projectID, svc, first, _ := openScopeSQLite(t)

	otherProject, err := NewProjectsService(db).Create(owner, "别的项目", "")
	if err != nil {
		t.Fatal(err)
	}
	foreign, err := svc.CreateSpace(owner, otherProject.ID, KnowledgeSpaceInput{Name: "外部库"})
	if err != nil {
		t.Fatal(err)
	}

	// 本项目的知识库：放行。
	if _, err := svc.ResolveScopeSpace(owner, projectID, &first.ID); err != nil {
		t.Fatalf("本项目知识库被拒: %v", err)
	}
	// 别的项目的知识库：拒绝。
	if _, err := svc.ResolveScopeSpace(owner, projectID, &foreign.ID); err == nil {
		t.Fatal("跨项目知识库 id 未被拒绝")
	}
}
