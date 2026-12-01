package service

import (
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

func TestFilterSearchHitsKeepsPlainQueriesAndAppliesOrNot(t *testing.T) {
	hits := []KnowledgeSearchHit{{Title: "周报", Snippet: "本周计划"}, {Title: "废弃草案", Snippet: "不要"}}
	if got := filterSearchHits("计划", hits); len(got) != 2 {
		t.Fatalf("plain query should not drop hits: %+v", got)
	}
	got := filterSearchHits("周报 OR 不存在", hits)
	if len(got) != 1 || got[0].Title != "周报" {
		t.Fatalf("or = %+v", got)
	}
	excluded := filterSearchHits("NOT 废弃", hits)
	if len(excluded) != 1 || excluded[0].Title != "周报" {
		t.Fatalf("not = %+v", excluded)
	}
}

func TestTrashAndArchivedStayInsideSpace(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	a, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "甲"})
	if err != nil {
		t.Fatal(err)
	}
	b, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "乙"})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	na, nb := uuid.New(), uuid.New()
	if err := db.Create(&knowledgeNodeSQLite{
		ID: na, ProjectID: project.ID, SpaceID: &a.ID, NodeType: "folder", Title: "甲稿",
		CreatedBy: owner, TrashedAt: &now, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: nb, ProjectID: project.ID, SpaceID: &b.ID, NodeType: "folder", Title: "乙稿",
		CreatedBy: owner, TrashedAt: &now, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	rows, err := svc.ListTrash(owner, project.ID, &a.ID)
	if err != nil || len(rows) != 1 || rows[0].ID != na {
		t.Fatalf("trash = %+v err=%v", rows, err)
	}
	all, err := svc.ListTrash(owner, project.ID, nil)
	if err != nil || len(all) != 2 {
		t.Fatalf("all trash = %d err=%v", len(all), err)
	}
}

func TestFrozenNodeCannotBeDeleted(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeNodeSQLite{}, &searchDocSQLite{}, &docPolicySQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	docID := uuid.New()
	nodeID := uuid.New()
	now := time.Now().UTC()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "冻结稿",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &project.ID, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: nodeID, ProjectID: project.ID, NodeType: "doc", DocumentID: &docID, Title: "冻结稿",
		CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&docPolicySQLite{
		ID: uuid.New(), ProjectID: project.ID, DocID: docID, Classification: "internal",
		Frozen: true, ReviewStage: "draft", UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := svc.Delete(owner, project.ID, nodeID); !errors.Is(err, ErrDocFrozen) {
		t.Fatalf("delete frozen = %v", err)
	}
}

func TestMoveNodeToAnotherSpace(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	from, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "来源"})
	if err != nil {
		t.Fatal(err)
	}
	to, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "目标"})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	root := uuid.New()
	child := uuid.New()
	if err := db.Create(&knowledgeNodeSQLite{
		ID: root, ProjectID: project.ID, SpaceID: &from.ID, NodeType: "folder", Title: "目录",
		CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: child, ProjectID: project.ID, SpaceID: &from.ID, ParentID: &root, NodeType: "folder", Title: "子",
		CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	moved, err := svc.MoveNodeToSpace(owner, project.ID, root, to.ID, nil)
	if err != nil || moved.SpaceID == nil || *moved.SpaceID != to.ID {
		t.Fatalf("moved = %+v err=%v", moved, err)
	}
	var kid knowledgeNodeSQLite
	if err := db.First(&kid, "id = ?", child).Error; err != nil {
		t.Fatal(err)
	}
	if kid.SpaceID == nil || *kid.SpaceID != to.ID {
		t.Fatalf("child space = %v", kid.SpaceID)
	}
}
