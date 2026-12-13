package service

import (
	"testing"

	"github.com/google/uuid"
)

func TestTreePrefsEmptyCollapseStillExists(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "折叠同步项目", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "折叠同步"})
	if err != nil {
		t.Fatal(err)
	}
	got, err := svc.GetTreePrefs(owner, project.ID, space.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Exists {
		t.Fatal("未保存时应 Exists=false")
	}
	saved, err := svc.PutTreePrefs(owner, project.ID, space.ID, "[]", "tree", nil)
	if err != nil {
		t.Fatal(err)
	}
	if !saved.Exists {
		t.Fatal("保存后 Exists 应为 true")
	}
	again, err := svc.GetTreePrefs(owner, project.ID, space.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !again.Exists {
		t.Fatal("全展开记录必须 Exists=true，前端才不会回落本机旧折叠")
	}
	if again.CollapsedJSON != "[]" {
		t.Fatalf("collapsed=%q", again.CollapsedJSON)
	}
	if again.ID == uuid.Nil {
		t.Fatal("应有持久化 id")
	}
}
