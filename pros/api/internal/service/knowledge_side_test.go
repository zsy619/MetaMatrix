package service

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

func TestTextDiffAndForgetSideData(t *testing.T) {
	if got := TextDiff("甲\n乙", "甲\n丙"); got != "- 乙\n+ 丙" {
		t.Fatalf("diff = %q", got)
	}
	if plainText("<p>甲</p>") != "甲" {
		t.Fatal(plainText("<p>甲</p>"))
	}
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&readingStateSQLite{}, &docPolicySQLite{}); err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	docID := uuid.New()
	now := time.Now().UTC()
	if err := db.Create(&readingStateSQLite{
		ID: uuid.New(), ProjectID: uuid.New(), UserID: uuid.New(), DocID: docID, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&docPolicySQLite{
		ID: uuid.New(), ProjectID: uuid.New(), DocID: docID, Classification: "public",
		ReviewStage: "draft", UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := svc.forgetDocSideData(docID); err != nil {
		t.Fatal(err)
	}
	var n int64
	if err := db.Model(&readingStateSQLite{}).Where("doc_id = ?", docID).Count(&n).Error; err != nil || n != 0 {
		t.Fatalf("reading left = %d err=%v", n, err)
	}
}

func TestPresenceSplitsViewersAndEditors(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgePresenceSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	docID := uuid.New()
	now := time.Now().UTC()
	viewer := uuid.New()
	editor := uuid.New()
	if err := db.Create(&knowledgePresenceSQLite{
		DocID: docID, UserID: viewer, Name: "看的人", LastSeen: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgePresenceSQLite{
		DocID: docID, UserID: editor, Name: "改的人", Editing: true, LastSeen: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgePresenceSQLite{
		DocID: docID, UserID: uuid.New(), Name: "走了", LastSeen: now.Add(-2 * time.Minute),
	}).Error; err != nil {
		t.Fatal(err)
	}
	rows, err := NewKnowledgeService(db).ListDocPresence(owner, project.ID, docID, now)
	if err != nil || len(rows) != 2 {
		t.Fatalf("presence = %+v err=%v", rows, err)
	}
	editing := 0
	for _, row := range rows {
		if row.Editing {
			editing++
		}
	}
	if editing != 1 {
		t.Fatalf("editing = %d", editing)
	}
}

func TestMissingSectionsAndShareDownload(t *testing.T) {
	missing := MissingSections(
		`<h2 data-required="1">背景</h2><h2 data-required="1">结论</h2>`,
		`<h2>背景</h2><p>已写</p>`,
	)
	if len(missing) != 1 || missing[0] != "结论" {
		t.Fatalf("missing = %#v", missing)
	}
	if !shareDownloadAllowed("public") || !shareDownloadAllowed("") || shareDownloadAllowed("secret") {
		t.Fatal("download gate")
	}
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}, &searchDocSQLite{}, &knowledgeTemplateSQLite{}, &docPolicySQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "产品"})
	if err != nil {
		t.Fatal(err)
	}
	tplID := uuid.New()
	now := time.Now().UTC()
	if err := db.Create(&knowledgeTemplateSQLite{
		ID: tplID, Key: "weekly", Label: "周报", HTML: `<h2 data-required="1">背景</h2><h2 data-required="1">结论</h2>`,
		Properties: datatypes.JSON(`[]`), CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	id := tplID.String()
	if _, err := svc.UpdateSpace(owner, project.ID, space.ID, KnowledgeSpaceInput{DefaultTemplateID: &id}); err != nil {
		t.Fatal(err)
	}
	docID := uuid.New()
	pid := project.ID
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "本周",
		CurrentData: datatypes.JSON(`{"html":"<h2>背景</h2>"}`),
		ProjectID:   &pid, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, SpaceID: &space.ID, NodeType: "doc",
		DocumentID: &docID, Title: "本周", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	got, err := svc.MissingTemplateSections(owner, project.ID, docID)
	if err != nil || len(got) != 1 || got[0] != "结论" {
		t.Fatalf("sections = %#v err=%v", got, err)
	}
	if err := db.Create(&docPolicySQLite{
		ID: uuid.New(), ProjectID: project.ID, DocID: docID, Classification: "secret",
		ReviewStage: "draft", UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if svc.docShareDownloadAllowed(docID) {
		t.Fatal("secret share should not allow download")
	}
}

func TestDeleteSpaceForgetsDocSideData(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}, &readingStateSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	svc := NewKnowledgeService(db)
	keep, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "留下"})
	if err != nil {
		t.Fatal(err)
	}
	_ = keep
	drop, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "删掉"})
	if err != nil {
		t.Fatal(err)
	}
	docID := uuid.New()
	now := time.Now().UTC()
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, SpaceID: &drop.ID, NodeType: "doc",
		DocumentID: &docID, Title: "草稿", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&readingStateSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: owner, DocID: docID, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := svc.DeleteSpace(owner, project.ID, drop.ID); err != nil {
		t.Fatal(err)
	}
	var n int64
	if err := db.Model(&readingStateSQLite{}).Where("doc_id = ?", docID).Count(&n).Error; err != nil || n != 0 {
		t.Fatalf("reading left = %d err=%v", n, err)
	}
}

func TestSearchHitNamesItsSpace(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}); err != nil {
		t.Fatal(err)
	}
	space, err := svc.CreateSpace(owner, project.ID, KnowledgeSpaceInput{Name: "研发笔记"})
	if err != nil {
		t.Fatal(err)
	}
	docID := uuid.New()
	now := time.Now().UTC()
	pid := project.ID
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "季度复盘",
		CurrentData: datatypes.JSON(`{}`), ContentText: "本季度复盘",
		ProjectID: &pid, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, SpaceID: &space.ID, NodeType: "doc",
		DocumentID: &docID, Title: "季度复盘", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	hits, err := svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: "复盘"})
	if err != nil || len(hits) == 0 {
		t.Fatalf("hits = %#v err=%v", hits, err)
	}
	if hits[0].SpaceName != "研发笔记" {
		t.Fatalf("space = %q id=%s", hits[0].SpaceName, hits[0].SpaceID)
	}
}

func TestEvidenceIncludesShareOpen(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&searchDocSQLite{}, &knowledgeEventSQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "库", "")
	if err != nil {
		t.Fatal(err)
	}
	docID := uuid.New()
	now := time.Now().UTC()
	pid := project.ID
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "取证",
		CurrentData: datatypes.JSON(`{}`), ProjectID: &pid, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeEventSQLite{
		ID: uuid.New(), ProjectID: project.ID, EventType: "share.access",
		DocumentID: &docID, ActorUserID: owner, Payload: "tok_ab", CreatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	text, err := NewKnowledgeService(db).EvidenceText(owner, project.ID, docID)
	if err != nil || !strings.Contains(text, "tok_ab") || !strings.Contains(text, "分享打开") {
		t.Fatalf("evidence = %q err=%v", text, err)
	}
}
