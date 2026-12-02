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

func TestReplaceSectionWritesBackAndRetargetsOne(t *testing.T) {
	doc := `<h2>背景</h2><p>旧</p><h2>结论</h2><p>留</p>`
	got := ReplaceSection(doc, "背景", `<h2>背景</h2><p>新</p>`)
	if !strings.Contains(got, "<p>新</p>") || !strings.Contains(got, "结论") || strings.Contains(got, "<p>旧</p>") {
		t.Fatalf("replaced = %q", got)
	}
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}, &mediaRefSQLite{}, &docPolicySQLite{}); err != nil {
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
	now := time.Now().UTC()
	keep := uuid.New()
	other := uuid.New()
	assetID := uuid.New()
	for _, id := range []uuid.UUID{keep, other} {
		if err := db.Create(&knowledgeNodeSQLite{
			ID: id, ProjectID: project.ID, SpaceID: &space.ID, NodeType: "doc",
			Title: "稿", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
		}).Error; err != nil {
			t.Fatal(err)
		}
		if err := db.Create(&mediaRefSQLite{
			ID: uuid.New(), UserID: owner, AssetID: assetID, RefType: kbNodeMediaRefType,
			RefID: id.String(), InsertedPath: "/old", CreatedAt: now,
		}).Error; err != nil {
			t.Fatal(err)
		}
	}
	n, err := svc.RetargetAsset(owner, project.ID, assetID, &keep, "/one")
	if err != nil || n != 1 {
		t.Fatalf("one = %d err=%v", n, err)
	}
	var paths []string
	if err := db.Model(&mediaRefSQLite{}).Where("ref_id = ?", other.String()).Pluck("inserted_path", &paths).Error; err != nil || len(paths) != 1 || paths[0] != "/old" {
		t.Fatalf("other = %#v err=%v", paths, err)
	}
	n, err = svc.RetargetAsset(owner, project.ID, assetID, nil, "/all")
	if err != nil || n != 2 {
		t.Fatalf("all = %d err=%v", n, err)
	}
	docID := uuid.New()
	if err := db.Create(&docPolicySQLite{
		ID: uuid.New(), ProjectID: project.ID, DocID: docID, Classification: "public",
		Frozen: true, ReviewStage: "draft", UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	frozen, err := documentFrozen(db, docID)
	if err != nil || !frozen {
		t.Fatalf("frozen = %v err=%v", frozen, err)
	}
}

func TestExtractSectionStopsAtSameLevel(t *testing.T) {
	html := `<h2>背景</h2><p>甲</p><h3>细节</h3><p>乙</p><h2>结论</h2><p>丙</p>`
	got := ExtractSection(html, "背景")
	if !strings.Contains(got, "细节") || strings.Contains(got, "结论") {
		t.Fatalf("section = %q", got)
	}
	if ExtractSection(html, "没有") != "" {
		t.Fatal("missing heading should be empty")
	}
}

func TestProjectDeleteForgetsReading(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&readingStateSQLite{}, &searchHistorySQLite{}); err != nil {
		t.Fatal(err)
	}
	owner := uuid.New()
	project, err := NewProjectsService(db).Create(owner, "项目", "")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	if err := db.Create(&readingStateSQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: owner, DocID: uuid.New(), UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&searchHistorySQLite{
		ID: uuid.New(), ProjectID: project.ID, UserID: owner, Query: "周报", CreatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := NewProjectsService(db).Delete(owner, project.ID); err != nil {
		t.Fatal(err)
	}
	var n int64
	if err := db.Model(&readingStateSQLite{}).Count(&n).Error; err != nil || n != 0 {
		t.Fatalf("reading left = %d err=%v", n, err)
	}
	n = 0
	if err := db.Model(&searchHistorySQLite{}).Count(&n).Error; err != nil || n != 0 {
		t.Fatalf("history left = %d err=%v", n, err)
	}
}

type mediaRefSQLite struct {
	ID           uuid.UUID `gorm:"type:uuid;primaryKey"`
	UserID       uuid.UUID `gorm:"type:uuid;not null"`
	AssetID      uuid.UUID `gorm:"type:uuid;not null"`
	RefType      string    `gorm:"type:varchar(32);not null"`
	RefID        string    `gorm:"type:varchar(128);not null"`
	InsertedPath string    `gorm:"type:varchar(255);not null"`
	CreatedAt    time.Time `gorm:"not null"`
}

func (mediaRefSQLite) TableName() string { return "media_references" }

func TestAssetUsageAndSpaceAudit(t *testing.T) {
	db := openProjectsSQLite(t)
	if err := db.AutoMigrate(&knowledgeSpaceSQLite{}, &knowledgeNodeSQLite{}, &mediaRefSQLite{}, &docPolicySQLite{}, &searchDocSQLite{}, &knowledgeTemplateSQLite{}); err != nil {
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
	now := time.Now().UTC()
	docID := uuid.New()
	nodeID := uuid.New()
	pid := project.ID
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "说明",
		CurrentData: datatypes.JSON(`{"html":"<h2>背景</h2>"}`),
		ProjectID:   &pid, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: nodeID, ProjectID: project.ID, SpaceID: &space.ID, NodeType: "doc",
		DocumentID: &docID, Title: "说明", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, SpaceID: &space.ID, NodeType: "doc",
		Title: "", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	assetID := uuid.New()
	if err := db.Create(&mediaRefSQLite{
		ID: uuid.New(), UserID: owner, AssetID: assetID, RefType: kbNodeMediaRefType,
		RefID: nodeID.String(), InsertedPath: "/media/" + assetID.String(), CreatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	usages, err := svc.ListAssetUsages(owner, project.ID, assetID)
	if err != nil || len(usages) != 1 || usages[0].Title != "说明" {
		t.Fatalf("usages = %#v err=%v", usages, err)
	}
	tplID := uuid.New()
	if err := db.Create(&knowledgeTemplateSQLite{
		ID: tplID, Key: "brief", Label: "简报", HTML: `<h2 data-required="1">背景</h2><h2 data-required="1">结论</h2>`,
		Properties: datatypes.JSON(`[]`), CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	id := tplID.String()
	if _, err := svc.UpdateSpace(owner, project.ID, space.ID, KnowledgeSpaceInput{DefaultTemplateID: &id}); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&docPolicySQLite{
		ID: uuid.New(), ProjectID: project.ID, DocID: docID, Classification: "secret",
		Frozen: true, ReviewStage: "draft", UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	audit, err := svc.AuditSpace(owner, project.ID, space.ID)
	if err != nil {
		t.Fatal(err)
	}
	if audit.Nodes != 2 || audit.EmptyTitles != 1 || audit.Secret != 1 || audit.Frozen != 1 || audit.MissingRequired != 1 {
		t.Fatalf("audit = %+v", audit)
	}
}

func TestSearchHitCarriesComment(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	docID := uuid.New()
	now := time.Now().UTC()
	pid := project.ID
	commentID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID: docID, OwnerUserID: owner, CanvasType: "doc", Title: "无标题词",
		CurrentData: datatypes.JSON(`{}`), ContentText: "正文没有那个词",
		ProjectID: &pid, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&knowledgeNodeSQLite{
		ID: uuid.New(), ProjectID: project.ID, NodeType: "doc",
		DocumentID: &docID, Title: "无标题词", CreatedBy: owner, CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&docCommentSQLite{
		ID: commentID, DocID: docID, AuthorUserID: owner, Content: "请补充预算",
		Reactions: datatypes.JSON(`{}`), CreatedAt: now, UpdatedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	hits, err := svc.SearchSpace(owner, project.ID, KnowledgeSearchFilter{Query: "预算"})
	if err != nil || len(hits) == 0 || hits[0].CommentID != commentID.String() {
		t.Fatalf("hits = %#v err=%v", hits, err)
	}
}
