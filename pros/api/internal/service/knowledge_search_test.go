package service

import (
	"context"
	"strings"
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// searchDocSQLite 是 kb_documents 的 SQLite 影子模型（只保留检索用到的列）。
type searchDocSQLite struct {
	ID          uuid.UUID      `gorm:"type:uuid;primaryKey"`
	OwnerUserID uuid.UUID      `gorm:"type:uuid;not null"`
	CanvasType  string         `gorm:"type:varchar(64);not null"`
	Title       string         `gorm:"type:varchar(255);not null"`
	CurrentData datatypes.JSON `gorm:"type:jsonb;not null"`
	ContentText string         `gorm:"type:text;not null;default:''"`
	ProjectID   *uuid.UUID     `gorm:"type:uuid"`
	SaveVersion int            `gorm:"not null;default:0"`
	OwnerEpoch  int            `gorm:"not null;default:0"`
	CreatedAt   time.Time      `gorm:"not null"`
	UpdatedAt   time.Time      `gorm:"not null"`
}

func (searchDocSQLite) TableName() string { return "kb_documents" }

func openSearchSQLite(t *testing.T) (*gorm.DB, uuid.UUID, *model.Project, *KnowledgeService) {
	t.Helper()
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(
		&knowledgeNodeSQLite{},
		&searchDocSQLite{},
		&docCommentSQLite{},
	); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "检索测试", "")
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&backupUserSQLite{
		ID: owner, Email: "owner@example.com", DisplayName: "空间主人",
		PasswordHash: "x",
		CreatedAt:    time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	return db, owner, project, NewKnowledgeService(db)
}

// 检索命中正文里的词，且作者名与片段都被正确回填。
func TestSearchSpaceFillsAuthorAndSnippet(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "季度预算",
		CurrentData: datatypes.JSON(`{}`),
		ContentText: "这里记录了本季度的预算明细，总额是三百万元。",
		ProjectID:   &project.ID,
		CreatedAt:   time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
		DocumentID: &docID, Title: "季度预算", CreatedBy: owner,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}

	hits, err := svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: "预算"})
	if err != nil {
		t.Fatalf("search: %v", err)
	}
	if len(hits) != 1 {
		t.Fatalf("hits = %d, want 1", len(hits))
	}
	if hits[0].Author != "空间主人" {
		t.Fatalf("author = %q, want 空间主人", hits[0].Author)
	}
	if !strings.Contains(hits[0].Snippet, "预算") {
		t.Fatalf("snippet = %q, want 含「预算」", hits[0].Snippet)
	}
	if hits[0].Words == 0 {
		t.Fatalf("words = 0, want > 0")
	}
	if hits[0].Degraded {
		t.Fatalf("degraded = true, want false")
	}
}

// 检索超时后降级：仍返回标题命中的结果，并标记 degraded。
func TestSearchSpaceDegradesOnTimeout(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "关键词标题",
		CurrentData: datatypes.JSON(`{}`),
		ContentText: "正文里出现了另一个词：量子纠缠。",
		ProjectID:   &project.ID,
		CreatedAt:   time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
		DocumentID: &docID, Title: "关键词标题", CreatedBy: owner,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}

	// 把墙钟上限压到极小值：全量路径必然超时，走降级。
	orig := knowledgeSearchTimeout
	knowledgeSearchTimeout = time.Nanosecond
	defer func() { knowledgeSearchTimeout = orig }()

	hits, err := svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: "关键词"})
	if err != nil {
		t.Fatalf("search: %v", err)
	}
	if len(hits) != 1 {
		t.Fatalf("hits = %d, want 1（降级后标题命中仍应返回）", len(hits))
	}
	if !hits[0].Degraded {
		t.Fatalf("degraded = false, want true")
	}
	if hits[0].Title != "关键词标题" {
		t.Fatalf("title = %q", hits[0].Title)
	}
}

// 降级路径不再扫正文：只命中正文的词不该出现在结果里。
func TestSearchSpaceDegradedSkipsBodyMatch(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "无关标题",
		CurrentData: datatypes.JSON(`{}`),
		ContentText: "正文里出现了量子纠缠这个词。",
		ProjectID:   &project.ID,
		CreatedAt:   time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
		DocumentID: &docID, Title: "无关标题", CreatedBy: owner,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}

	ctx := context.Background()
	hits, err := svc.searchSpaceExtendedCtx(ctx, owner, &project.ID, KnowledgeSearchFilter{Query: "量子纠缠"}, false)
	if err != nil {
		t.Fatalf("search: %v", err)
	}
	if len(hits) != 0 {
		t.Fatalf("hits = %d, want 0（标题模式不该命中正文）", len(hits))
	}
}

// 默认检索不返回已归档节点；显式打开 IncludeArchived 后才出现。
func TestSearchSpaceHidesArchivedUnlessAsked(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	now := time.Now()
	past := now.Add(-time.Hour)
	for _, spec := range []struct {
		title    string
		archived *time.Time
	}{
		{title: "在架笔记", archived: nil},
		{title: "归档笔记", archived: &past},
	} {
		docID := uuid.New()
		if err := db.Create(&searchDocSQLite{
			ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: spec.title,
			CurrentData: datatypes.JSON(`{}`), ContentText: spec.title,
			ProjectID: &project.ID, CreatedAt: now, UpdatedAt: now,
		}).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&knowledgeNodeSQLite{
			ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
			DocumentID: &docID, Title: spec.title, CreatedBy: owner,
			ArchivedAt: spec.archived, CreatedAt: now, UpdatedAt: now,
		}).Error; err != nil {
			t.Fatal(err)
		}
	}

	hits, err := svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: "笔记"})
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) != 1 || hits[0].Title != "在架笔记" {
		t.Fatalf("default hits = %#v, want only 在架笔记", titlesOf(hits))
	}
	hits, err = svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: "笔记", IncludeArchived: true})
	if err != nil {
		t.Fatal(err)
	}
	if len(hits) != 2 {
		t.Fatalf("include archived hits = %#v, want both", titlesOf(hits))
	}
}

func titlesOf(hits []KnowledgeSearchHit) []string {
	out := make([]string, len(hits))
	for i, hit := range hits {
		out[i] = hit.Title
	}
	return out
}
