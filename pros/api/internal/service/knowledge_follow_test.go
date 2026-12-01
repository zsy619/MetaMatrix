package service

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestSuggestTitle(t *testing.T) {
	titles := []string{"周报", "月报", "设计稿"}
	if SuggestTitle("周报", titles) != "" {
		t.Fatal("exact title should not suggest")
	}
	if SuggestTitle("周", titles) != "周报" {
		t.Fatalf("contains = %s", SuggestTitle("周", titles))
	}
	if SuggestTitle("月报", []string{"月报"}) != "" {
		t.Fatal("only exact")
	}
}

func TestArchiveAndCopySpace(t *testing.T) {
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
	src, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "产品"})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	root := uuid.New()
	if err := db.Create(&knowledgeNodeSQLite{
		ID: root, ProjectID: project.ID, SpaceID: &src.ID, NodeType: "folder", Title: "目录",
		CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	copied, err := svc.CopySpace(owner, project.ID, src.ID)
	if err != nil || copied.Name != "产品 副本" {
		t.Fatalf("copy = %+v err=%v", copied, err)
	}
	var n int64
	if err := db.Model(&knowledgeNodeSQLite{}).Where("space_id = ?", copied.ID).Count(&n).Error; err != nil || n != 1 {
		t.Fatalf("copied nodes = %d err=%v", n, err)
	}
	if err := svc.SetSpaceArchived(owner, project.ID, src.ID, true); err != nil {
		t.Fatal(err)
	}
	listed, err := svc.ListSpaces(owner, project.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, sp := range listed {
		if sp.ID == src.ID {
			t.Fatal("archived space still listed")
		}
	}
}
