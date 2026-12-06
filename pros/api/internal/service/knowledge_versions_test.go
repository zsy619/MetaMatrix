package service

import (
	"encoding/json"
	"strings"
	"testing"
	"unicode/utf8"

	"metamatrix/api/internal/model"

	"gorm.io/datatypes"
)

// setDocHTML 更新文档正文与保存版本号，模拟一次保存。
func setDocHTML(t *testing.T, svc *KnowledgeService, docID interface{ String() string }, html string, saveVersion int64) *model.CanvasDocument {
	t.Helper()
	raw, err := json.Marshal(map[string]interface{}{"type": "doc", "html": html})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.db.Model(&model.CanvasDocument{}).
		Where("id = ?", docID).
		Updates(map[string]interface{}{"current_data": datatypes.JSON(raw), "save_version": saveVersion}).Error; err != nil {
		t.Fatal(err)
	}
	var doc model.CanvasDocument
	if err := svc.db.Where("id = ?", docID).First(&doc).Error; err != nil {
		t.Fatal(err)
	}
	return &doc
}

// TestSnapshotStoresDeltaAfterKeyframe 第二条版本应该存增量而不是整份 HTML。
func TestSnapshotStoresDeltaAfterKeyframe(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "增量文档", "📄")
	if err != nil {
		t.Fatal(err)
	}
	docID := *node.DocumentID

	first := setDocHTML(t, svc, docID, "<p>"+strings.Repeat("第一段内容。", 40)+"</p>", 1)
	if err := SnapshotDocVersion(svc.db, first); err != nil {
		t.Fatal(err)
	}

	secondHTML := "<p>" + strings.Repeat("第一段内容。", 40) + "</p><p>新增一段</p>"
	second := setDocHTML(t, svc, docID, secondHTML, 2)
	if err := SnapshotDocVersion(svc.db, second); err != nil {
		t.Fatal(err)
	}

	var rows []model.KnowledgeDocVersion
	if err := svc.db.Where("document_id = ?", docID).Order("created_at ASC").Find(&rows).Error; err != nil {
		t.Fatal(err)
	}
	if len(rows) != 2 {
		t.Fatalf("versions = %d, want 2", len(rows))
	}
	if !!rows[0].IsDelta || rows[0].HTML == "" {
		t.Fatalf("first version should be a full keyframe: %+v", rows[0])
	}
	if !rows[1].IsDelta {
		t.Fatalf("second version should be a delta, got keyframe")
	}
	if rows[1].HTML != "" || rows[1].HTMLDelta == "" || rows[1].BaseVersionID == nil {
		t.Fatalf("delta version malformed: %+v", rows[1])
	}

	// 列表接口要把增量还原成完整正文。
	list, err := svc.ListDocVersions(owner, docID, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != 2 {
		t.Fatalf("list = %d", len(list))
	}
	for _, row := range list {
		if !strings.Contains(row.HTML, "第一段内容") {
			t.Fatalf("materialized html missing body: %q", row.HTML)
		}
	}
	if !strings.Contains(list[0].HTML, "新增一段") {
		t.Fatalf("latest version html not materialized: %q", list[0].HTML)
	}
}

// TestVersionDiffMaterializesDelta 增量版本参与 diff 时必须先还原。
func TestVersionDiffMaterializesDelta(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "对比文档", "📄")
	if err != nil {
		t.Fatal(err)
	}
	docID := *node.DocumentID

	first := setDocHTML(t, svc, docID, "<p>旧内容</p>", 1)
	if err := SnapshotDocVersion(svc.db, first); err != nil {
		t.Fatal(err)
	}
	second := setDocHTML(t, svc, docID, "<p>旧内容</p><p>新内容</p>", 2)
	if err := SnapshotDocVersion(svc.db, second); err != nil {
		t.Fatal(err)
	}

	var rows []model.KnowledgeDocVersion
	if err := svc.db.Where("document_id = ?", docID).Order("created_at ASC").Find(&rows).Error; err != nil {
		t.Fatal(err)
	}
	diff, err := svc.VersionDiff(owner, docID, rows[0].ID, rows[1].ID)
	if err != nil {
		t.Fatalf("diff: %v", err)
	}
	if !strings.Contains(diff, "新内容") {
		t.Fatalf("diff missing added line: %q", diff)
	}
}

// TestForceKeyframeEveryN 每 N 条强制关键帧（保证回溯链不会无限变长）。
func TestForceKeyframeEveryN(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "关键帧文档", "📄")
	if err != nil {
		t.Fatal(err)
	}
	docID := *node.DocumentID
	for i := int64(1); i <= versionSnapshotEvery+1; i++ {
		html := "<p>" + strings.Repeat("内容", int(i)) + "</p>"
		doc := setDocHTML(t, svc, docID, html, i)
		if err := SnapshotDocVersion(svc.db, doc); err != nil {
			t.Fatal(err)
		}
	}
	var keyframes int64
	if err := svc.db.Model(&model.KnowledgeDocVersion{}).
		Where("document_id = ? AND is_delta = ?", docID, false).Count(&keyframes).Error; err != nil {
		t.Fatal(err)
	}
	if keyframes < 2 {
		t.Fatalf("expected at least 2 keyframes, got %d", keyframes)
	}
}

// TestVersionTruncationKeepsMaterializable 旧版本被裁掉后，剩余增量仍能还原。
func TestVersionTruncationKeepsMaterializable(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	oldKeep := VersionKeep
	VersionKeep = 3
	t.Cleanup(func() { VersionKeep = oldKeep })

	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "裁剪文档", "📄")
	if err != nil {
		t.Fatal(err)
	}
	docID := *node.DocumentID
	body := "<p>起始内容</p>"
	for i := int64(1); i <= 6; i++ {
		body += "<p>追加段落" + string(rune('0'+i)) + "</p>"
		doc := setDocHTML(t, svc, docID, body, i)
		if err := SnapshotDocVersion(svc.db, doc); err != nil {
			t.Fatal(err)
		}
	}
	list, err := svc.ListDocVersions(owner, docID, 10)
	if err != nil {
		t.Fatal(err)
	}
	if len(list) != VersionKeep {
		t.Fatalf("versions kept = %d, want %d", len(list), VersionKeep)
	}
	// 最新一版必须还原到完整正文（包含所有追加段落）。
	if !strings.Contains(list[0].HTML, "追加段落6") || !strings.Contains(list[0].HTML, "起始内容") {
		t.Fatalf("latest version broke after truncation: %q", list[0].HTML)
	}
	// 保留区最旧的一条必须是关键帧，才能作为后续增量的基线。
	if !!list[len(list)-1].IsDelta {
		t.Fatalf("oldest surviving version should be promoted to keyframe")
	}
}

func TestVersionDeltaRoundTripKeepsChineseBoundaries(t *testing.T) {
	base := "<p>全局控制提示词可以拆解为三层</p>"
	next := "<p>全局控制可以拆解为三层</p>"
	raw, ok := buildVersionDelta(base, next)
	if !ok {
		t.Fatal("delta")
	}
	got := applyVersionDelta(base, raw)
	if got != next {
		t.Fatalf("round trip = %q", got)
	}
	if !utf8.ValidString(got) {
		t.Fatal("result is not valid utf-8")
	}
}

func TestVersionDeltaDoesNotSplitRune(t *testing.T) {
	base := "控制" + "提" + "示词可以拆解"
	next := "控制" + "示词可以拆解"
	raw, ok := buildVersionDelta(base, next)
	if !ok {
		t.Fatal("delta")
	}
	got := applyVersionDelta(base, raw)
	if got != next || !utf8.ValidString(got) {
		t.Fatalf("got %q valid=%v", got, utf8.ValidString(got))
	}
}

func TestApplyVersionDeltaRejectsMidRuneCut(t *testing.T) {
	base := "提示词"
	got := applyVersionDelta(base, `{"p":1,"d":2,"i":""}`)
	if got != base {
		t.Fatalf("corrupt delta should keep baseline, got %q", got)
	}
}
