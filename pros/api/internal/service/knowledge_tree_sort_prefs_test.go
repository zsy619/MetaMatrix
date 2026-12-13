package service

import (
	"testing"

	"github.com/google/uuid"
)

// 清单 007：目录排序偏好落到服务端（跟着用户 + 项目 + 知识库走）。

func TestTreePrefsPersistSortMode(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "排序偏好项目", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "排序偏好"})
	if err != nil {
		t.Fatal(err)
	}
	mixed := true
	saved, err := svc.PutTreePrefs(owner, project.ID, space.ID, "[]", "title", &mixed)
	if err != nil {
		t.Fatal(err)
	}
	if saved.SortMode != "title" {
		t.Fatalf("sortMode=%q，期望 title", saved.SortMode)
	}
	if !saved.MixedOrder {
		t.Fatal("mixedOrder 应为 true")
	}
	got, err := svc.GetTreePrefs(owner, project.ID, space.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.SortMode != "title" || !got.MixedOrder {
		t.Fatalf("读回 sortMode=%q mixedOrder=%v", got.SortMode, got.MixedOrder)
	}
}

func TestTreePrefsInvalidSortModeFallsBack(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "排序兜底项目", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "排序兜底"})
	if err != nil {
		t.Fatal(err)
	}
	saved, err := svc.PutTreePrefs(owner, project.ID, space.ID, "[]", "乱写的档位", nil)
	if err != nil {
		t.Fatal(err)
	}
	if saved.SortMode != "tree" {
		t.Fatalf("非法 sortMode 应回落 tree，实际 %q", saved.SortMode)
	}
}

func TestTreePrefsKeepSortWhenOmitted(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "排序保留项目", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "排序保留"})
	if err != nil {
		t.Fatal(err)
	}
	mixed := true
	if _, err := svc.PutTreePrefs(owner, project.ID, space.ID, "[]", "words", &mixed); err != nil {
		t.Fatal(err)
	}
	// 只改折叠，不带排序：排序偏好必须保留。
	saved, err := svc.PutTreePrefs(owner, project.ID, space.ID, `["x"]`, "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if saved.SortMode != "words" {
		t.Fatalf("未传排序时应保留 words，实际 %q", saved.SortMode)
	}
	if !saved.MixedOrder {
		t.Fatal("未传 mixedOrder 时应保留原值")
	}
	if saved.CollapsedJSON != `["x"]` {
		t.Fatalf("collapsed=%q", saved.CollapsedJSON)
	}
}
