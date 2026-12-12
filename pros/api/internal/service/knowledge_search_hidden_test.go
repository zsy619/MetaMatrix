package service

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

func TestStripHiddenBlockTexts(t *testing.T) {
	body := "公开前言 机密口令ALPHA 公开结尾"
	got := stripHiddenBlockTexts(body, []string{"机密口令ALPHA"})
	if strings.Contains(got, "机密口令ALPHA") {
		t.Fatalf("still has secret: %q", got)
	}
	if !strings.Contains(got, "公开前言") || !strings.Contains(got, "公开结尾") {
		t.Fatalf("public text lost: %q", got)
	}
}

func openSearchHiddenSQLite(t *testing.T) (*gorm.DB, uuid.UUID, uuid.UUID, *KnowledgeService) {
	t.Helper()
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&docBlockSQLite{}, &knowledgeMemberSQLite{}); err != nil {
		t.Fatal(err)
	}
	return db, owner, project.ID, svc
}

func seedHiddenSearchDoc(t *testing.T, db *gorm.DB, ownerID, projectID uuid.UUID, title, publicText, secretText string) (uuid.UUID, uuid.UUID) {
	t.Helper()
	docID := uuid.New()
	blockID := uuid.New()
	content := publicText + " " + secretText
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: ownerID, CanvasType: "doc", Title: title,
		CurrentData: datatypes.JSON(`{}`),
		ContentText: content,
		ProjectID:   &projectID,
		CreatedAt:   time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: projectID, NodeType: "doc",
		DocumentID: &docID, Title: title, CreatedBy: ownerID,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if err := db.Create(&docBlockSQLite{
		ID: blockID, DocumentID: docID, BlockType: "paragraph", Ordinal: 0,
		ContentText: secretText, Permission: BlockPermHidden,
		CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&docBlockSQLite{
		ID: uuid.New(), DocumentID: docID, BlockType: "paragraph", Ordinal: 1,
		ContentText: publicText, Permission: "",
		CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	return docID, blockID
}

func addSearchMember(t *testing.T, db *gorm.DB, projectID, ownerID uuid.UUID, role, email string) uuid.UUID {
	t.Helper()
	uid := uuid.New()
	now := time.Now()
	if err := db.Create(&backupUserSQLite{
		ID: uid, Email: email, DisplayName: email,
		PasswordHash: "x", CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeMemberSQLite{
		ID: uuid.New(), ProjectID: projectID, UserID: uid, Role: role,
		CreatedBy: ownerID, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	return uid
}

func TestSearchHidesHiddenBlockSnippetFromViewer(t *testing.T) {
	db, owner, projectID, svc := openSearchHiddenSQLite(t)
	_, _ = seedHiddenSearchDoc(t, db, owner, projectID, "手册公开页", "这里是公开说明段落", "机密口令HIDDENTOKEN")
	viewer := addSearchMember(t, db, projectID, owner, SpaceRoleViewer, "viewer-hidden@example.com")
	admin := addSearchMember(t, db, projectID, owner, SpaceRoleAdmin, "admin-hidden@example.com")

	// 浏览者搜公开词：命中，但摘要不含隐藏正文。
	hits, err := svc.SearchSpace(viewer, projectID, KnowledgeSearchFilter{Query: "公开说明"})
	if err != nil {
		t.Fatalf("viewer public search: %v", err)
	}
	if len(hits) != 1 {
		t.Fatalf("viewer public hits = %d, want 1", len(hits))
	}
	if strings.Contains(hits[0].Snippet, "HIDDENTOKEN") || strings.Contains(hits[0].Snippet, "机密口令") {
		t.Fatalf("viewer snippet leaked hidden: %q", hits[0].Snippet)
	}
	if !strings.Contains(hits[0].Snippet, "公开说明") {
		t.Fatalf("viewer snippet missing public: %q", hits[0].Snippet)
	}

	// 浏览者搜仅出现在隐藏块的词：不应作为正文命中返回。
	hits, err = svc.SearchSpace(viewer, projectID, KnowledgeSearchFilter{Query: "HIDDENTOKEN"})
	if err != nil {
		t.Fatalf("viewer secret search: %v", err)
	}
	if len(hits) != 0 {
		t.Fatalf("viewer secret hits = %d (%+v), want 0", len(hits), hits)
	}

	// 所有者仍可命中隐藏词，摘要可含原文。
	hits, err = svc.SearchSpace(owner, projectID, KnowledgeSearchFilter{Query: "HIDDENTOKEN"})
	if err != nil {
		t.Fatalf("owner secret search: %v", err)
	}
	if len(hits) != 1 {
		t.Fatalf("owner secret hits = %d, want 1", len(hits))
	}
	if !strings.Contains(hits[0].Snippet, "HIDDENTOKEN") {
		t.Fatalf("owner snippet = %q, want HIDDENTOKEN", hits[0].Snippet)
	}

	// 管理员与所有者同权。
	hits, err = svc.SearchSpace(admin, projectID, KnowledgeSearchFilter{Query: "HIDDENTOKEN"})
	if err != nil {
		t.Fatalf("admin secret search: %v", err)
	}
	if len(hits) != 1 {
		t.Fatalf("admin secret hits = %d, want 1", len(hits))
	}
}

func TestSearchKeepsTitleHitEvenIfBodyOnlyHidden(t *testing.T) {
	db, owner, projectID, svc := openSearchHiddenSQLite(t)
	secret := "独有隐藏词ONLYHIDDEN"
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "独有隐藏词ONLYHIDDEN 手册",
		CurrentData: datatypes.JSON(`{}`),
		ContentText: "可见前言 " + secret,
		ProjectID:   &projectID,
		CreatedAt:   time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: projectID, NodeType: "doc",
		DocumentID: &docID, Title: "独有隐藏词ONLYHIDDEN 手册", CreatedBy: owner,
		CreatedAt: time.Now(), UpdatedAt: time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if err := db.Create(&docBlockSQLite{
		ID: uuid.New(), DocumentID: docID, BlockType: "paragraph",
		ContentText: secret, Permission: BlockPermHidden,
		CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	viewer := addSearchMember(t, db, projectID, owner, SpaceRoleViewer, "viewer-title@example.com")

	hits, err := svc.SearchSpace(viewer, projectID, KnowledgeSearchFilter{Query: "ONLYHIDDEN"})
	if err != nil {
		t.Fatalf("search: %v", err)
	}
	if len(hits) != 1 {
		t.Fatalf("title hit hits = %d, want 1", len(hits))
	}
	if strings.Contains(hits[0].Snippet, secret) {
		t.Fatalf("title-hit snippet leaked body secret: %q", hits[0].Snippet)
	}
}

func TestRedactSearchHitsForHiddenBlocksUnit(t *testing.T) {
	db, owner, projectID, svc := openSearchHiddenSQLite(t)
	docID, _ := seedHiddenSearchDoc(t, db, owner, projectID, "单元页", "公开正文BETA", "秘密正文GAMMA")
	viewer := addSearchMember(t, db, projectID, owner, SpaceRoleViewer, "viewer-unit@example.com")

	hits := []KnowledgeSearchHit{{
		DocumentID: docID.String(),
		Title:      "单元页",
		Snippet:    "秘密正文GAMMA 泄露",
		Words:      10,
	}}
	out := svc.redactSearchHitsForHiddenBlocks(viewer, hits, []string{"GAMMA"})
	if len(out) != 0 {
		t.Fatalf("should drop hidden-only hit, got %+v", out)
	}

	hits = []KnowledgeSearchHit{{
		DocumentID: docID.String(),
		Title:      "单元页",
		Snippet:    "秘密正文GAMMA 泄露",
	}}
	out = svc.redactSearchHitsForHiddenBlocks(viewer, hits, []string{"公开正文"})
	if len(out) != 1 {
		t.Fatalf("public term hits = %d, want 1", len(out))
	}
	if strings.Contains(out[0].Snippet, "GAMMA") {
		t.Fatalf("snippet still secret: %q", out[0].Snippet)
	}

	out = svc.redactSearchHitsForHiddenBlocks(owner, hits, []string{"GAMMA"})
	if len(out) != 1 {
		t.Fatalf("owner should keep, got %d", len(out))
	}
}


func TestSearchSpaceDSLHidesHiddenBlockContextFromViewer(t *testing.T) {
	db, owner, projectID, svc := openSearchHiddenSQLite(t)
	// 多句正文：公开命中句前后都有完整句子，中间夹 hidden 块，便于断言三上下文字段。
	public := "预算超支需要关注。这里是公开说明段落。会议纪要写在后面。"
	secret := "机密口令HIDDENTOKEN。"
	_, _ = seedHiddenSearchDoc(t, db, owner, projectID, "DSL公开页", public, secret)
	viewer := addSearchMember(t, db, projectID, owner, SpaceRoleViewer, "viewer-dsl@example.com")

	rows, err := svc.SearchSpaceDSL(viewer, projectID, "公开说明", KnowledgeSearchFilter{Limit: 20})
	if err != nil {
		t.Fatalf("viewer public dsl: %v", err)
	}
	if len(rows) != 1 {
		t.Fatalf("viewer public rows = %d, want 1", len(rows))
	}
	row := rows[0]
	for _, part := range []string{row.Snippet, row.ContextBefore, row.ContextAfter} {
		if strings.Contains(part, "HIDDENTOKEN") || strings.Contains(part, "机密口令") {
			t.Fatalf("viewer context leaked hidden: snippet=%q before=%q after=%q", row.Snippet, row.ContextBefore, row.ContextAfter)
		}
	}
	if !strings.Contains(row.Snippet, "公开说明") {
		t.Fatalf("viewer snippet missing public: %q", row.Snippet)
	}
	// 浏览者现在也能拿到剥离后的上下文（不再因 docBodies 仅限本人而空）。
	if !strings.Contains(row.ContextBefore, "预算超支") {
		t.Fatalf("viewer contextBefore = %q, want 预算超支", row.ContextBefore)
	}
	if !strings.Contains(row.ContextAfter, "会议纪要") {
		t.Fatalf("viewer contextAfter = %q, want 会议纪要", row.ContextAfter)
	}

	rows, err = svc.SearchSpaceDSL(viewer, projectID, "HIDDENTOKEN", KnowledgeSearchFilter{Limit: 20})
	if err != nil {
		t.Fatalf("viewer secret dsl: %v", err)
	}
	if len(rows) != 0 {
		t.Fatalf("viewer secret rows = %d (%+v), want 0", len(rows), rows)
	}

	rows, err = svc.SearchSpaceDSL(owner, projectID, "HIDDENTOKEN", KnowledgeSearchFilter{Limit: 20})
	if err != nil {
		t.Fatalf("owner secret dsl: %v", err)
	}
	if len(rows) != 1 {
		t.Fatalf("owner secret rows = %d, want 1", len(rows))
	}
	joined := rows[0].Snippet + rows[0].ContextBefore + rows[0].ContextAfter
	if !strings.Contains(joined, "HIDDENTOKEN") {
		t.Fatalf("owner context missing secret: snippet=%q before=%q after=%q", rows[0].Snippet, rows[0].ContextBefore, rows[0].ContextAfter)
	}
}
