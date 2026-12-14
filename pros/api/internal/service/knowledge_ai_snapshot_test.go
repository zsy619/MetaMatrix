package service

import (
	"encoding/json"
	"strings"
	"testing"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 清单 015：AI 改写前落快照，插入后能整体撤回。

func aiTestDoc(t *testing.T, db *gorm.DB, svc *KnowledgeService, owner uuid.UUID, html string) *model.CanvasDocument {
	t.Helper()
	title := "AI 改写验证"
	doc, err := svc.docs().Create(owner, CreateDocumentInput{Title: &title})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.docs().Update(owner, doc.ID, UpdateDocumentInput{CurrentData: docHTMLPayload(html)}); err != nil {
		t.Fatal(err)
	}
	var fresh model.CanvasDocument
	if err := db.Where("id = ?", doc.ID).First(&fresh).Error; err != nil {
		t.Fatal(err)
	}
	return &fresh
}

func TestAISnapshotAndRestoreVersion(t *testing.T) {
	db, owner, _, svc := openKnowledgeV5SQLite(t)
	doc := aiTestDoc(t, db, svc, owner, `<p>改写前的正文</p>`)

	versionID := svc.snapshotBeforeAI(doc, "ai")
	if versionID == "" {
		t.Fatal("快照未写入")
	}
	vid, err := uuid.Parse(versionID)
	if err != nil {
		t.Fatal(err)
	}
	var row model.KnowledgeDocVersion
	if err := db.Where("id = ?", vid).First(&row).Error; err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(row.Label, aiSnapshotLabel) {
		t.Fatalf("label = %q, want prefix %q", row.Label, aiSnapshotLabel)
	}
	if row.IsDelta || !strings.Contains(row.HTML, "改写前的正文") {
		t.Fatalf("快照应是完整正文，got isDelta=%v html=%q", row.IsDelta, row.HTML)
	}

	// 模拟 AI 插入后保存。
	if _, err := svc.docs().Update(owner, doc.ID, UpdateDocumentInput{
		CurrentData: docHTMLPayload(`<p>改写前的正文 AI 续写的一句话</p>`),
	}); err != nil {
		t.Fatal(err)
	}

	restored, err := svc.RestoreVersion(owner, doc.ID, vid)
	if err != nil {
		t.Fatal(err)
	}
	var payload struct {
		HTML string `json:"html"`
	}
	if err := json.Unmarshal(restored.CurrentData, &payload); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(payload.HTML, "AI 续写的一句话") {
		t.Fatalf("撤回后仍含 AI 文字: %q", payload.HTML)
	}
	if !strings.Contains(payload.HTML, "改写前的正文") {
		t.Fatalf("撤回后正文不对: %q", payload.HTML)
	}
}

func TestRestoreVersionRejectsForeignVersion(t *testing.T) {
	db, owner, _, svc := openKnowledgeV5SQLite(t)
	docA := aiTestDoc(t, db, svc, owner, `<p>文档 A</p>`)
	docB := aiTestDoc(t, db, svc, owner, `<p>文档 B</p>`)

	versionID := svc.snapshotBeforeAI(docB, "ai")
	vid, err := uuid.Parse(versionID)
	if err != nil {
		t.Fatal(err)
	}
	// 用 B 的版本去还原 A：必须拒绝，不能把两篇文档的正文串起来。
	if _, err := svc.RestoreVersion(owner, docA.ID, vid); err == nil {
		t.Fatal("跨文档版本应被拒绝")
	}
}
