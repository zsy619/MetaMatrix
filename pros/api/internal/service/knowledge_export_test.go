package service

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// TestTreeUsesDocumentTitleFromJoin 目录树要用文档标题（JOIN 一次取回）。
func TestTreeUsesDocumentTitleFromJoin(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID:          docID,
		OwnerUserID: owner,
		CanvasType:  "doc",
		Title:       "文档里的标题",
		CurrentData: datatypes.JSON([]byte(`{"html":"<p>正文</p>"}`)),
		ContentText: "正文",
		ProjectID:   &project.ID,
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		NodeType:   "doc",
		Title:      "节点旧标题",
		DocumentID: &docID,
	}); err != nil {
		t.Fatal(err)
	}
	nodes, err := svc.Tree(owner, project.ID)
	if err != nil {
		t.Fatalf("tree: %v", err)
	}
	if len(nodes) != 1 {
		t.Fatalf("expected 1 node, got %d", len(nodes))
	}
	if nodes[0].Title != "文档里的标题" {
		t.Fatalf("title not overlaid from document: %q", nodes[0].Title)
	}
	if nodes[0].DocumentCanvasType != "doc" {
		t.Fatalf("canvas type not overlaid: %q", nodes[0].DocumentCanvasType)
	}
}

// TestSimilarDocsDetectsSameContentDifferentTitle 内容一样、标题不同也要算重复。
func TestSimilarDocsDetectsSameContentDifferentTitle(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	body := "这是一段足够长的正文内容，用来验证内容级重复检测是否生效。"
	for _, title := range []string{"甲版本", "乙版本"} {
		docID := uuid.New()
		if err := db.Create(&searchDocSQLite{
			ID:          docID,
			OwnerUserID: owner,
			CanvasType:  "doc",
			Title:       title,
			CurrentData: datatypes.JSON([]byte(`{"html":"<p>x</p>"}`)),
			ContentText: body,
			ProjectID:   &project.ID,
			CreatedAt:   time.Now(),
			UpdatedAt:   time.Now(),
		}).Error; err != nil {
			t.Fatal(err)
		}
		if _, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
			NodeType:   "doc",
			Title:      title,
			DocumentID: &docID,
		}); err != nil {
			t.Fatal(err)
		}
	}
	groups, err := svc.SimilarDocs(owner, project.ID, nil)
	if err != nil {
		t.Fatalf("similar: %v", err)
	}
	if len(groups) != 1 || len(groups[0]) != 2 {
		t.Fatalf("expected one duplicate group of 2, got %+v", groups)
	}
}

// TestSimilarDocsDetectsSimilarTitles 标题近似也要算重复。
func TestSimilarDocsDetectsSimilarTitles(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	for _, title := range []string{"季度复盘", "季度复盘（终版）"} {
		docID := uuid.New()
		if err := db.Create(&searchDocSQLite{
			ID:          docID,
			OwnerUserID: owner,
			CanvasType:  "doc",
			Title:       title,
			CurrentData: datatypes.JSON([]byte(`{"html":"<p>x</p>"}`)),
			ContentText: "内容不同，只靠标题判断",
			ProjectID:   &project.ID,
			CreatedAt:   time.Now(),
			UpdatedAt:   time.Now(),
		}).Error; err != nil {
			t.Fatal(err)
		}
		if _, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
			NodeType:   "doc",
			Title:      title,
			DocumentID: &docID,
		}); err != nil {
			t.Fatal(err)
		}
	}
	groups, err := svc.SimilarDocs(owner, project.ID, nil)
	if err != nil {
		t.Fatalf("similar: %v", err)
	}
	if len(groups) != 1 || len(groups[0]) != 2 {
		t.Fatalf("expected one duplicate group of 2, got %+v", groups)
	}
}

// TestExportSpaceZipUsesReadableFileNames 导出文件名用标题而不是 UUID。
func TestExportSpaceZipUsesReadableFileNames(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID:          docID,
		OwnerUserID: owner,
		CanvasType:  "doc",
		Title:       "季度报告",
		CurrentData: datatypes.JSON([]byte(`{"html":"<p>正文内容</p>"}`)),
		ContentText: "正文内容",
		ProjectID:   &project.ID,
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		NodeType:   "doc",
		Title:      "季度报告",
		DocumentID: &docID,
	}); err != nil {
		t.Fatal(err)
	}
	raw, _, err := svc.ExportSpaceZip(owner, project.ID, nil)
	if err != nil {
		t.Fatalf("export: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		t.Fatalf("zip: %v", err)
	}
	names := map[string]bool{}
	for _, file := range zr.File {
		names[file.Name] = true
	}
	if !names["docs/季度报告.md"] {
		t.Fatalf("expected readable file name, got %v", names)
	}
	if !names["knowledge-tree.md"] {
		t.Fatalf("expected tree file, got %v", names)
	}
}

// TestQualityAuditFindsEmptyDocuments 体检应能查出空文档。
func TestQualityAuditFindsEmptyDocuments(t *testing.T) {
	db, owner, project, svc := openSearchSQLite(t)
	docID := uuid.New()
	if err := db.Create(&searchDocSQLite{
		ID:          docID,
		OwnerUserID: owner,
		CanvasType:  "doc",
		Title:       "空文档",
		CurrentData: datatypes.JSON([]byte(`{"html":""}`)),
		ContentText: "",
		ProjectID:   &project.ID,
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Create(owner, project.ID, KnowledgeNodeInput{
		NodeType:   "doc",
		Title:      "空文档",
		DocumentID: &docID,
	}); err != nil {
		t.Fatal(err)
	}
	items, err := svc.QualityAudit(owner, project.ID, 50, nil)
	if err != nil {
		t.Fatalf("audit: %v", err)
	}
	kinds := map[string]bool{}
	for _, item := range items {
		kinds[item.Kind] = true
	}
	if !kinds["空文档"] {
		t.Fatalf("expected 空文档 issue, got %v", items)
	}
	if !kinds["缺少摘要"] {
		t.Fatalf("expected 缺少摘要 issue, got %v", items)
	}
}

// TestExportFileNameSanitizesTitles 文件名要安全且不重名。
func TestExportFileNameSanitizesTitles(t *testing.T) {
	used := map[string]int{}
	first := exportFileName("季度/报告:2024", "fallback", used)
	second := exportFileName("季度/报告:2024", "fallback", used)
	if strings.ContainsAny(first, "/:") {
		t.Fatalf("unsafe file name: %q", first)
	}
	if first == second {
		t.Fatalf("duplicated file names not disambiguated: %q", first)
	}
}
