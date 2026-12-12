package service

import (
	"testing"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// 分享导出必须留痕：文档没挂项目时，分享记录的 project_id 为空，
// 事件表（project_id 非空）写不进去，导出动作会**完全没有记录**。
func TestShareExportAttemptRecordsEventWithoutProjectOnShare(t *testing.T) {
	db, owner, _, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeEventSQLite{}, &activityLogsLite{}); err != nil {
		t.Fatal(err)
	}
	// 造一个「不属于任何项目」的文档：分享记录的 project_id 会是空。
	if err := db.AutoMigrate(&backupDocumentSQLite{}); err != nil {
		t.Fatal(err)
	}
	docID := uuid.New()
	if err := db.Create(&backupDocumentSQLite{
		ID:            docID,
		OwnerUserID:   owner,
		CanvasType:    "doc",
		Title:         "导出留痕",
		SchemaVersion: 1,
		SaveVersion:   1,
		CurrentData:   []byte(`{"type":"doc","html":"<p>x</p>"}`),
		CreatedAt:     time.Now().UTC(),
		UpdatedAt:     time.Now().UTC(),
	}).Error; err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, docID, CreateShareInput{Role: "view", AllowCopy: true})
	if err != nil {
		t.Fatal(err)
	}
	// 分享记录本身没有项目（文档直接创建时也没挂项目）。
	var stored model.KnowledgeShare
	if err := db.Where("id = ?", share.ID).First(&stored).Error; err != nil {
		t.Fatal(err)
	}
	if stored.ProjectID != uuid.Nil {
		t.Skip("分享记录带了项目，跳过兜底分支")
	}

	allowed, err := svc.RecordShareExportAttempt(share.Token, "md", nil)
	if err != nil {
		t.Fatal(err)
	}
	if !allowed {
		t.Fatal("空白名单应当允许导出")
	}
	var events []knowledgeEventSQLite
	if err := db.Where("event_type = ?", "share.export").Find(&events).Error; err != nil {
		t.Fatal(err)
	}
	if len(events) != 0 {
		t.Fatal("没有项目时不该写项目事件表")
	}
	// 兜底：写活动日志，导出动作必须留痕。
	var logs []activityLogsLite
	if err := db.Where("action = ?", "share.export").Find(&logs).Error; err != nil {
		t.Fatal(err)
	}
	if len(logs) == 0 {
		t.Fatal("导出动作应当留下活动日志")
	}
	if logs[0].Detail == "" {
		t.Fatal("活动日志应当带上被遮罩的 token 与格式")
	}
}

// 文档挂在项目下时，导出动作写项目事件表（share.export）。
func TestShareExportAttemptRecordsProjectEvent(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeEventSQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "项目内导出留痕", "")
	if err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{Role: "view", AllowCopy: true})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.RecordShareExportAttempt(share.Token, "pdf", nil); err != nil {
		t.Fatal(err)
	}
	var events []knowledgeEventSQLite
	if err := db.Where("event_type = ?", "share.export").Find(&events).Error; err != nil {
		t.Fatal(err)
	}
	if len(events) == 0 {
		t.Fatal("项目内分享的导出应当写项目事件")
	}
	if events[0].ProjectID != project.ID {
		t.Fatalf("事件应当归属项目 %s，得到 %s", project.ID, events[0].ProjectID)
	}
}

// 命中白名单之外或「禁止导出」时，事件类型要能区分开。
func TestShareExportAttemptRecordsBlockedEvent(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	if err := db.AutoMigrate(&knowledgeEventSQLite{}); err != nil {
		t.Fatal(err)
	}
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "禁止导出留痕", "")
	if err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{Role: "view", AllowCopy: true})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.UpdateShareExportPolicy(owner, share.ID, []string{ShareExportNone}); err != nil {
		t.Fatal(err)
	}
	allowed, err := svc.RecordShareExportAttempt(share.Token, "pdf", nil)
	if err != nil {
		t.Fatal(err)
	}
	if allowed {
		t.Fatal("禁止导出时不应允许")
	}
	var events []knowledgeEventSQLite
	if err := db.Where("event_type = ?", "share.export.blocked").Find(&events).Error; err != nil {
		t.Fatal(err)
	}
	if len(events) == 0 {
		t.Fatal("被拦下的导出也要留痕")
	}
}

// 白名单外的访客不能拿到「允许导出」的策略反馈（否则等于一个分享策略探针）。
func TestShareExportAttemptRejectsVisitorOutsideAllowList(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "白名单导出", "")
	if err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{Role: "view", AllowCopy: true})
	if err != nil {
		t.Fatal(err)
	}
	allowed := uuid.New()
	if _, err := svc.SetShareAllowList(owner, share.ID, allowed.String()); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.RecordShareExportAttempt(share.Token, "pdf", nil); err != ErrShareForbidden {
		t.Fatalf("白名单外的匿名访客应当被拒，得到 %v", err)
	}
	other := uuid.New()
	if _, err := svc.RecordShareExportAttempt(share.Token, "pdf", &other); err != ErrShareForbidden {
		t.Fatalf("白名单外的登录访客应当被拒，得到 %v", err)
	}
	if _, err := svc.RecordShareExportAttempt(share.Token, "pdf", &allowed); err != nil {
		t.Fatalf("白名单内的访客应当放行，得到 %v", err)
	}
}
