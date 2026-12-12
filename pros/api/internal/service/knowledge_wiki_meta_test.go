package service

import "testing"

func TestParseOutlineExportJSON(t *testing.T) {
	raw := []byte(`{"documents":[{"id":"a","title":"根","parentDocumentId":null},{"id":"b","title":"子","parentDocumentId":"a","url":"child-page"}]}`)
	docs := parseOutlineExportJSON(raw)
	if len(docs) != 2 {
		t.Fatalf("len=%d", len(docs))
	}
	if docs[0].Title != "根" || docs[1].ParentID != "a" || docs[1].RelPath != "child-page" {
		t.Fatalf("unexpected %#v", docs)
	}
}

func TestParseWikiJSPagesJSON(t *testing.T) {
	raw := []byte(`[{"id":"1","title":"Home","path":"home"},{"id":"2","title":"Guide","path":"docs/guide","contentPath":"guide.md"}]`)
	docs := parseWikiJSPagesJSON(raw)
	if len(docs) != 2 {
		t.Fatalf("len=%d", len(docs))
	}
	if docs[1].URLPath != "docs/guide" || docs[1].RelPath != "guide.md" {
		t.Fatalf("unexpected %#v", docs[1])
	}
	segs := wikiFolderSegments(docs[1].URLPath)
	if len(segs) != 2 || segs[0] != "docs" || segs[1] != "guide" {
		t.Fatalf("segs=%v", segs)
	}
}

func TestMatchWikiMetaToZipPath(t *testing.T) {
	meta := wikiMetaDoc{Title: "Guide", RelPath: "guide.md", URLPath: "docs/guide"}
	if !matchWikiMetaToZipPath(meta, "docs/guide.md") {
		t.Fatal("expected match")
	}
	if matchWikiMetaToZipPath(meta, "other/page.md") {
		t.Fatal("should not match unrelated")
	}
}
