package service

import (
	"strings"
	"testing"
)

const embedSample = `<div data-type="database-block" data-title="任务表" data-sheet-node-id="n1" ` +
	`data-sheet="{&quot;sheet&quot;:{&quot;fields&quot;:[{&quot;id&quot;:&quot;f1&quot;,&quot;type&quot;:&quot;text&quot;,&quot;name&quot;:&quot;名称&quot;}],` +
	`&quot;rows&quot;:[{&quot;id&quot;:&quot;r1&quot;,&quot;cells&quot;:{&quot;f1&quot;:&quot;机密行内容&quot;}}],` +
	`&quot;views&quot;:[{&quot;id&quot;:&quot;v1&quot;,&quot;type&quot;:&quot;grid&quot;}]},&quot;activeViewId&quot;:&quot;v1&quot;}" ` +
	`data-synced-fp="{&quot;rows&quot;:[{&quot;cells&quot;:{&quot;f1&quot;:&quot;机密行内容&quot;}}]}" data-view-type="grid"></div>`

func TestStripEmbeddedRowsRemovesRows(t *testing.T) {
	out, count := StripEmbeddedRows(embedSample)
	if count != 1 {
		t.Fatalf("expected 1 block stripped, got %d", count)
	}
	if strings.Contains(out, "机密行内容") {
		t.Fatalf("row content leaked: %s", out)
	}
	if !strings.Contains(out, `data-rows-hidden="1"`) {
		t.Fatalf("missing rows-hidden marker: %s", out)
	}
	if !strings.Contains(out, "名称") {
		t.Fatalf("dropped field definition: %s", out)
	}
	if !strings.Contains(out, `data-title="任务表"`) {
		t.Fatalf("dropped block title: %s", out)
	}
	if strings.Contains(out, "data-synced-fp") {
		t.Fatalf("fingerprint still present: %s", out)
	}
	if !strings.Contains(out, "&quot;views&quot;") {
		t.Fatalf("dropped view config: %s", out)
	}
	if strings.Contains(out, `""`) {
		t.Fatalf("stray quote left in tag: %s", out)
	}
}

func TestStripEmbeddedRowsKeepsNonEmbeddedHTML(t *testing.T) {
	in := `<p data-block-id="b1">普通正文</p><img data-option="{&quot;a&quot;:1}">`
	out, count := StripEmbeddedRows(in)
	if count != 0 || out != in {
		t.Fatalf("unexpected change: %s", out)
	}
}

func TestStripEmbeddedRowsLeavesBrokenPayload(t *testing.T) {
	in := `<div data-type="database-block" data-sheet="not-json"></div>`
	out, count := StripEmbeddedRows(in)
	if count != 0 {
		t.Fatalf("broken payload should not be counted: %d", count)
	}
	if !strings.Contains(out, `data-sheet="not-json"`) {
		t.Fatalf("broken payload was modified: %s", out)
	}
}

func TestStripEmbeddedRowsHandlesMultipleBlocks(t *testing.T) {
	in := embedSample + `<p>中间</p>` + embedSample
	out, count := StripEmbeddedRows(in)
	if count != 2 {
		t.Fatalf("expected 2 blocks, got %d", count)
	}
	if strings.Contains(out, "机密行内容") {
		t.Fatalf("row content leaked: %s", out)
	}
	if !strings.Contains(out, "中间") {
		t.Fatalf("dropped unrelated content: %s", out)
	}
}

func TestShareHTMLForStripsEmbeddedRowsOnlyWhenCopyForbidden(t *testing.T) {
	if got := shareHTMLFor(embedSample, "view", true); strings.Contains(got, "机密行内容") != true {
		t.Fatalf("allow copy must keep rows: %s", got)
	}
	if got := shareHTMLFor(embedSample, "edit", false); strings.Contains(got, "机密行内容") != true {
		t.Fatalf("edit role must keep rows: %s", got)
	}
	got := shareHTMLFor(embedSample, "view", false)
	if strings.Contains(got, "机密行内容") {
		t.Fatalf("view + no copy leaked rows: %s", got)
	}
	if !strings.Contains(got, `data-rows-hidden="1"`) {
		t.Fatalf("missing placeholder marker: %s", got)
	}
}
