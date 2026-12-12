package service

import (
	"encoding/json"
	"strings"
	"testing"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

func TestRedactAndRestoreHiddenBlocksHTML(t *testing.T) {
	idA := "11111111-1111-4111-8111-111111111111"
	idB := "22222222-2222-4222-8222-222222222222"
	stored := `<p data-block-id="` + idA + `">机密段落</p><p data-block-id="` + idB + `">公开段落</p>`
	hidden := map[string]struct{}{idA: {}}
	redacted := RedactHiddenBlocksHTML(stored, hidden)
	if strings.Contains(redacted, "机密段落") {
		t.Fatalf("redacted still has secret: %s", redacted)
	}
	if !strings.Contains(redacted, hiddenBlockPlaceholderText) || !strings.Contains(redacted, idA) {
		t.Fatalf("redacted missing placeholder: %s", redacted)
	}
	if !strings.Contains(redacted, "公开段落") {
		t.Fatalf("public block lost: %s", redacted)
	}
	restored := RestoreRedactedHiddenBlocksInHTML(stored, redacted, hidden)
	if restored != stored {
		t.Fatalf("restore mismatch:\n got %s\nwant %s", restored, stored)
	}
	// 真正改写 hidden 正文：不合并，交给 Guard。
	tampered := `<p data-block-id="` + idA + `">伪造机密</p><p data-block-id="` + idB + `">公开段落</p>`
	if got := RestoreRedactedHiddenBlocksInHTML(stored, tampered, hidden); got != tampered {
		t.Fatalf("tamper should not restore: %s", got)
	}
}

func TestRedactAndRestoreHiddenBlocksPayload(t *testing.T) {
	idA := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	stored := []byte(`{"type":"doc","html":"<p data-block-id="` + idA + `">秘密</p>"}`)
	// 上面 JSON 非法（未转义引号），改用 Marshal。
	stored = mustDocHTMLPayload(`<p data-block-id="` + idA + `">秘密</p>`)
	hidden := map[string]struct{}{idA: {}}
	redacted := RedactHiddenBlocksInPayload(stored, hidden)
	if strings.Contains(string(redacted), "秘密") {
		t.Fatalf("payload redacted still secret: %s", redacted)
	}
	restored := RestoreRedactedHiddenBlocksInPayload(stored, redacted, hidden)
	var st, rs struct {
		HTML string `json:"html"`
	}
	if err := json.Unmarshal(stored, &st); err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(restored, &rs); err != nil {
		t.Fatal(err)
	}
	if st.HTML != rs.HTML {
		t.Fatalf("restore html = %q want %q", rs.HTML, st.HTML)
	}
}

func mustDocHTMLPayload(html string) []byte {
	raw, err := json.Marshal(map[string]string{"type": "doc", "html": html})
	if err != nil {
		panic(err)
	}
	return raw
}

func TestOpenDocumentForMemberRedactsHiddenBlocks(t *testing.T) {
	db := openCollabSQLite(t)
	docs := NewDocumentsService(db)
	blocks := NewDocBlockService(db)
	kn := NewKnowledgeService(db)
	_, ownerID, _, _ := newCollabFixture(t, db)
	title := "隐藏块文档"
	canvasType := DocCanvasType
	idA := "11111111-1111-4111-8111-111111111111"
	idB := "22222222-2222-4222-8222-222222222222"
	html := `<p data-block-id="` + idA + `">机密正文XYZ</p><p data-block-id="` + idB + `">公开正文</p>`
	doc, err := docs.Create(ownerID, CreateDocumentInput{
		Title: &title, CanvasType: &canvasType, Data: docHTMLPayload(html),
	})
	if err != nil {
		t.Fatal(err)
	}
	projectID := attachCollabProject(t, db, ownerID, doc.ID)
	viewerID := addCollabMember(t, db, projectID, ownerID, SpaceRoleViewer, "浏览成员")
	editorID := addCollabMember(t, db, projectID, ownerID, SpaceRoleEditor, "编辑成员")
	adminID := addCollabMember(t, db, projectID, ownerID, SpaceRoleAdmin, "管理员")
	blockID, _ := uuid.Parse(idA)
	if _, err := blocks.UpdatePermission(ownerID, doc.ID, blockID, BlockPermHidden); err != nil {
		t.Fatal(err)
	}

	ownerDoc, err := kn.OpenDocumentForMember(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(ownerDoc.CurrentData), "机密正文XYZ") {
		t.Fatalf("owner should see secret: %s", ownerDoc.CurrentData)
	}

	for _, p := range []struct {
		name string
		id   uuid.UUID
		see  bool
	}{
		{"viewer", viewerID, false},
		{"editor", editorID, false},
		{"admin", adminID, true},
	} {
		got, err := kn.OpenDocumentForMember(p.id, doc.ID)
		if err != nil {
			t.Fatalf("%s open: %v", p.name, err)
		}
		has := strings.Contains(string(got.CurrentData), "机密正文XYZ")
		if has != p.see {
			t.Fatalf("%s see secret=%v want %v data=%s", p.name, has, p.see, got.CurrentData)
		}
		if !p.see && !strings.Contains(string(got.CurrentData), hiddenBlockPlaceholderText) {
			t.Fatalf("%s missing placeholder: %s", p.name, got.CurrentData)
		}
		if !strings.Contains(string(got.CurrentData), "公开正文") {
			t.Fatalf("%s lost public: %s", p.name, got.CurrentData)
		}
	}

	// ListBlocks / GetBlock：浏览者拿不到正文派生字段。
	rows, err := blocks.ListBlocks(viewerID, doc.ID)
	if err != nil || len(rows) != 2 {
		t.Fatalf("viewer list = %+v err=%v", rows, err)
	}
	for _, row := range rows {
		if row.ID.String() == idA {
			if row.Permission != BlockPermHidden {
				t.Fatalf("permission stripped: %+v", row)
			}
			if row.ContentText != "" || row.ContentJSON != nil || row.Attrs != nil {
				t.Fatalf("viewer leaked block body: %+v", row)
			}
		}
	}
	gotBlock, err := blocks.GetBlock(viewerID, doc.ID, blockID)
	if err != nil || gotBlock.ContentText != "" {
		t.Fatalf("viewer get block = %+v err=%v", gotBlock, err)
	}
	ownerBlock, err := blocks.GetBlock(ownerID, doc.ID, blockID)
	if err != nil || ownerBlock.ContentText == "" {
		t.Fatalf("owner get block = %+v err=%v", ownerBlock, err)
	}
}

func TestUpdateRestoresHiddenPlaceholders(t *testing.T) {
	db := openCollabSQLite(t)
	docs := NewDocumentsService(db)
	blocks := NewDocBlockService(db)
	_, ownerID, _, _ := newCollabFixture(t, db)
	title := "保存合并"
	canvasType := DocCanvasType
	idA := "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
	idB := "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
	html := `<p data-block-id="` + idA + `">库内机密原文</p><p data-block-id="` + idB + `">公开原文</p>`
	doc, err := docs.Create(ownerID, CreateDocumentInput{
		Title: &title, CanvasType: &canvasType, Data: docHTMLPayload(html),
	})
	if err != nil {
		t.Fatal(err)
	}
	projectID := attachCollabProject(t, db, ownerID, doc.ID)
	editorID := addCollabMember(t, db, projectID, ownerID, SpaceRoleEditor, "编辑成员")
	_ = editorID // 成员正文写入走 Collab；此处验证 DocumentsService.Update 的占位合并。
	blockID, _ := uuid.Parse(idA)
	if _, err := blocks.UpdatePermission(ownerID, doc.ID, blockID, BlockPermHidden); err != nil {
		t.Fatal(err)
	}

	// Update 仅所有者可写；用所有者回传占位，确认不会把机密覆盖成占位。
	placeholder := hiddenPlaceholderHTML("p", idA)
	incoming := placeholder + `<p data-block-id="` + idB + `">公开已改</p>`
	updated, err := docs.Update(ownerID, doc.ID, UpdateDocumentInput{CurrentData: docHTMLPayload(incoming)})
	if err != nil {
		t.Fatalf("owner save with placeholder: %v", err)
	}
	if strings.Contains(string(updated.CurrentData), "该块对当前角色隐藏") {
		t.Fatalf("placeholder persisted: %s", updated.CurrentData)
	}
	if !strings.Contains(string(updated.CurrentData), "库内机密原文") {
		t.Fatalf("secret not restored: %s", updated.CurrentData)
	}
	if !strings.Contains(string(updated.CurrentData), "公开已改") {
		t.Fatalf("public edit lost: %s", updated.CurrentData)
	}
}


func TestRedactShareOrPublicHTMLHidesSecret(t *testing.T) {
	db := openDocumentsSQLite(t)
	docs := NewDocumentsService(db)
	blocks := NewDocBlockService(db)
	_, ownerID, doc := newDocumentFixture(t, db)
	idA := "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
	html := `<p data-block-id="` + idA + `">分享机密</p><p>公开</p>`
	if _, err := docs.Update(ownerID, doc.ID, UpdateDocumentInput{CurrentData: docHTMLPayload(html)}); err != nil {
		t.Fatal(err)
	}
	blockID, _ := uuid.Parse(idA)
	if _, err := blocks.UpdatePermission(ownerID, doc.ID, blockID, BlockPermHidden); err != nil {
		t.Fatal(err)
	}
	out, err := redactShareOrPublicHTML(db, doc.ID, html)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(out, "分享机密") || !strings.Contains(out, hiddenBlockPlaceholderText) {
		t.Fatalf("share redact = %s", out)
	}
}

func TestRedactDocBlockRowForRole(t *testing.T) {
	row := &model.DocBlock{
		Permission:  BlockPermHidden,
		ContentText: "秘密",
		ContentJSON: []byte(`{"x":1}`),
		Attrs:       []byte(`{"y":2}`),
	}
	redactDocBlockRowForRole(row, SpaceRoleViewer)
	if row.ContentText != "" || row.ContentJSON != nil || row.Attrs != nil {
		t.Fatalf("viewer row = %+v", row)
	}
	if row.Permission != BlockPermHidden {
		t.Fatalf("permission cleared: %q", row.Permission)
	}
	row2 := &model.DocBlock{Permission: BlockPermHidden, ContentText: "秘密"}
	redactDocBlockRowForRole(row2, "owner")
	if row2.ContentText != "秘密" {
		t.Fatalf("owner should keep text")
	}
}

func TestCollabAppendRestoresHiddenPlaceholders(t *testing.T) {
	db := openCollabSQLite(t)
	docs := NewDocumentsService(db)
	blocks := NewDocBlockService(db)
	collab := NewCollabService(db, newHybridPresenceStore(db))
	_, ownerID, _, _ := newCollabFixture(t, db)
	title := "协同隐藏"
	canvasType := DocCanvasType
	idA := "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
	idB := "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
	html := `<p data-block-id="` + idA + `">协同机密</p><p data-block-id="` + idB + `">公开</p>`
	doc, err := docs.Create(ownerID, CreateDocumentInput{
		Title: &title, CanvasType: &canvasType, Data: docHTMLPayload(html),
	})
	if err != nil {
		t.Fatal(err)
	}
	projectID := attachCollabProject(t, db, ownerID, doc.ID)
	editorID := addCollabMember(t, db, projectID, ownerID, SpaceRoleEditor, "协同编辑")
	blockID, _ := uuid.Parse(idA)
	if _, err := blocks.UpdatePermission(ownerID, doc.ID, blockID, BlockPermHidden); err != nil {
		t.Fatal(err)
	}
	incoming := hiddenPlaceholderHTML("p", idA) + `<p data-block-id="` + idB + `">公开改</p>`
	if _, err := collab.Append(editorID, doc.ID, editorID, CollabOperationInput{
		Kind:    "update",
		Payload: []byte{0x01},
		HTML:    incoming,
	}); err != nil {
		t.Fatalf("collab append: %v", err)
	}
	fresh, err := docs.GetOwned(ownerID, doc.ID)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(fresh.CurrentData), "该块对当前角色隐藏") {
		t.Fatalf("collab persisted placeholder: %s", fresh.CurrentData)
	}
	if !strings.Contains(string(fresh.CurrentData), "协同机密") {
		t.Fatalf("collab lost secret: %s", fresh.CurrentData)
	}
	if !strings.Contains(string(fresh.CurrentData), "公开改") {
		t.Fatalf("collab lost public edit: %s", fresh.CurrentData)
	}
}
