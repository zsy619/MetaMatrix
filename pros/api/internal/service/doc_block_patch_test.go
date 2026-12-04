package service

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

func TestApplyBlockPatchesReplaceKeepsSurroundingHTML(t *testing.T) {
	html := `<p data-block-id="b1">一</p><p data-block-id="b2">二</p>`
	next, err := ApplyBlockPatches(html, []BlockPatchOp{
		{Op: "replace", BlockID: "b2", HTML: `<p data-block-id="b2">改过</p>`},
	})
	if err != nil {
		t.Fatal(err)
	}
	if next != `<p data-block-id="b1">一</p><p data-block-id="b2">改过</p>` {
		t.Fatalf("replace result = %s", next)
	}
}

func TestApplyBlockPatchesDeleteAndInsert(t *testing.T) {
	html := `<p data-block-id="b1">一</p><p data-block-id="b2">二</p>`
	deleted, err := ApplyBlockPatches(html, []BlockPatchOp{{Op: "delete", BlockID: "b1"}})
	if err != nil {
		t.Fatal(err)
	}
	if deleted != `<p data-block-id="b2">二</p>` {
		t.Fatalf("delete result = %s", deleted)
	}
	inserted, err := ApplyBlockPatches(html, []BlockPatchOp{
		{Op: "insert", AnchorID: "b1", HTML: `<p data-block-id="b1-5">插进来的</p>`},
	})
	if err != nil {
		t.Fatal(err)
	}
	if inserted != `<p data-block-id="b1">一</p><p data-block-id="b1-5">插进来的</p><p data-block-id="b2">二</p>` {
		t.Fatalf("insert result = %s", inserted)
	}
}

func TestApplyBlockPatchesNestedTagKeepsTail(t *testing.T) {
	html := `<div data-block-id="b1"><p>内层</p><p>内层2</p></div><p data-block-id="b2">后</p>`
	next, err := ApplyBlockPatches(html, []BlockPatchOp{
		{Op: "replace", BlockID: "b1", HTML: `<div data-block-id="b1"><p>换掉</p></div>`},
	})
	if err != nil {
		t.Fatal(err)
	}
	if next != `<div data-block-id="b1"><p>换掉</p></div><p data-block-id="b2">后</p>` {
		t.Fatalf("nested replace result = %s", next)
	}
}

func TestApplyBlockPatchesMissingTarget(t *testing.T) {
	html := `<p data-block-id="b1">一</p>`
	if _, err := ApplyBlockPatches(html, []BlockPatchOp{{Op: "replace", BlockID: "nope", HTML: "<p>x</p>"}}); !errors.Is(err, ErrBlockPatchTargetNotFound) {
		t.Fatalf("missing target error = %v", err)
	}
	if _, err := ApplyBlockPatches(html, []BlockPatchOp{{Op: "unknown"}}); !errors.Is(err, ErrValidation) {
		t.Fatalf("unknown op error = %v", err)
	}
}

func TestPatchBlocksUpdatesOnlyChangedBlock(t *testing.T) {
	db := openDocumentsSQLite(t)
	svc, ownerID, doc := newDocumentFixture(t, db)

	html := `<p data-block-id="b1">一</p><p data-block-id="b2">二</p>`
	payload, err := json.Marshal(map[string]interface{}{"type": "doc", "html": html})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{CurrentData: payload}); err != nil {
		t.Fatal(err)
	}

	expected := doc.SaveVersion + 1
	updated, err := svc.PatchBlocks(ownerID, doc.ID, PatchDocumentBlocksInput{
		Patches: []BlockPatchOp{
			{Op: "replace", BlockID: "b2", HTML: `<p data-block-id="b2">改过</p>`},
		},
		ExpectedSaveVersion: &expected,
	})
	if err != nil {
		t.Fatal(err)
	}
	if updated.SaveVersion != expected+1 {
		t.Fatalf("save version = %d, want %d", updated.SaveVersion, expected+1)
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(updated.CurrentData, &fields); err != nil {
		t.Fatal(err)
	}
	var got string
	if err := json.Unmarshal(fields["html"], &got); err != nil {
		t.Fatal(err)
	}
	if got != `<p data-block-id="b1">一</p><p data-block-id="b2">改过</p>` {
		t.Fatalf("patched html = %s", got)
	}
	// 抽取层要跟着更新：content_text 必须是改后的正文。
	fresh := &model.CanvasDocument{}
	if err := db.Where("id = ?", doc.ID).First(fresh).Error; err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(fresh.ContentText, "改过") {
		t.Fatalf("content text = %q", fresh.ContentText)
	}
}

func TestPatchBlocksRejectsStaleVersion(t *testing.T) {
	db := openDocumentsSQLite(t)
	svc, ownerID, doc := newDocumentFixture(t, db)

	html := `<p data-block-id="b1">一</p>`
	payload, err := json.Marshal(map[string]interface{}{"type": "doc", "html": html})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{CurrentData: payload}); err != nil {
		t.Fatal(err)
	}
	stale := doc.SaveVersion
	if _, err := svc.PatchBlocks(ownerID, doc.ID, PatchDocumentBlocksInput{
		Patches:             []BlockPatchOp{{Op: "replace", BlockID: "b1", HTML: `<p data-block-id="b1">x</p>`}},
		ExpectedSaveVersion: &stale,
	}); !errors.Is(err, ErrSaveConflict) {
		t.Fatalf("stale patch error = %v, want ErrSaveConflict", err)
	}
}

func TestPatchBlocksUnknownTargetDoesNotWrite(t *testing.T) {
	db := openDocumentsSQLite(t)
	svc, ownerID, doc := newDocumentFixture(t, db)

	html := `<p data-block-id="b1">一</p>`
	payload, err := json.Marshal(map[string]interface{}{"type": "doc", "html": html})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Update(ownerID, doc.ID, UpdateDocumentInput{CurrentData: payload}); err != nil {
		t.Fatal(err)
	}
	before := doc.SaveVersion + 1
	if _, err := svc.PatchBlocks(ownerID, doc.ID, PatchDocumentBlocksInput{
		Patches: []BlockPatchOp{{Op: "replace", BlockID: "ghost", HTML: `<p>x</p>`}},
	}); !errors.Is(err, ErrBlockPatchTargetNotFound) {
		t.Fatalf("unknown target error = %v", err)
	}
	fresh := &model.CanvasDocument{}
	if err := db.Where("id = ?", doc.ID).First(fresh).Error; err != nil {
		t.Fatal(err)
	}
	if fresh.SaveVersion != before {
		t.Fatalf("save version moved on failed patch: %d != %d", fresh.SaveVersion, before)
	}
	if fresh.CurrentData == nil || !strings.Contains(string(fresh.CurrentData), "一") {
		t.Fatalf("content changed on failed patch: %s", string(fresh.CurrentData))
	}
	_ = datatypes.JSON{}
	_ = uuid.Nil
}
