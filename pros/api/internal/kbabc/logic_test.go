package kbabc

import (
	"strings"
	"testing"
	"time"
)

func TestZoomSubtreeStopsAtSiblingHeading(t *testing.T) {
	blocks := []BlockSnap{
		{ID: "h1", BlockType: "heading", Depth: 1, Text: "甲"},
		{ID: "p1", BlockType: "paragraph", Depth: 2, Text: "内容"},
		{ID: "h2", BlockType: "heading", Depth: 1, Text: "乙"},
	}
	got := ZoomSubtree(blocks, "h1")
	if len(got) != 2 || got[1].ID != "p1" {
		t.Fatalf("zoom = %#v", got)
	}
}

func TestUnlinkedAndQuery(t *testing.T) {
	nodes := []NodeRef{
		{ID: "1", Title: "发布计划", NodeType: "doc", Alias: "release"},
		{ID: "2", Title: "已链接", NodeType: "doc"},
	}
	text := "本周对齐发布计划，见[[已链接]]。"
	got := UnlinkedMentions(text, nodes)
	if len(got) != 1 || got[0].ID != "1" {
		t.Fatalf("unlinked = %#v", got)
	}
	matched := MatchNodes(nodes, NodeQuery{Tag: "release", NodeType: "doc"})
	if len(matched) != 1 || matched[0].ID != "1" {
		t.Fatalf("query = %#v", matched)
	}
}

func TestReviewCardAgainIsSoonerThanGood(t *testing.T) {
	now := time.Date(2026, 12, 12, 0, 0, 0, 0, time.UTC)
	start := Card{Stability: 1, Difficulty: 5}
	again := ReviewCard(start, 1, now)
	good := ReviewCard(start, 3, now)
	if !again.DueAt.Before(good.DueAt) {
		t.Fatalf("again %s should be before good %s", again.DueAt, good.DueAt)
	}
	if again.Lapses != 1 || good.Reps != 1 {
		t.Fatalf("again=%+v good=%+v", again, good)
	}
}

func TestOPMLRoundTripOutline(t *testing.T) {
	lines := ParseOutline("中心\n  分支\n    叶子")
	if len(lines) != 3 || lines[2].Depth != 2 {
		t.Fatalf("outline %#v", lines)
	}
	raw := FormatOPML(lines)
	back, err := ParseOPML(raw)
	if err != nil || len(back) != 3 || back[1].Title != "分支" {
		t.Fatalf("opml %v %#v", err, back)
	}
	js := string(MindmapJSON("中心", lines))
	if !strings.Contains(js, "叶子") || !strings.Contains(js, `"edges"`) {
		t.Fatalf("mindmap json %s", js)
	}
}

func TestPivotAndFormBranch(t *testing.T) {
	rows := []map[string]string{
		{"status": "做", "owner": "甲", "n": "2"},
		{"status": "做", "owner": "乙", "n": "4"},
		{"status": "完", "owner": "甲", "n": "1"},
	}
	cells := Pivot(rows, "status", "owner", "n", "sum")
	if len(cells) != 3 {
		t.Fatalf("cells %#v", cells)
	}
	fields := []string{"a", "b", "c"}
	visible := VisibleFormFields(fields, map[string]string{"a": "是"}, []FormBranch{{
		WhenField: "a", Equals: "是", Show: []string{"b"},
	}})
	if strings.Join(visible, ",") != "a,b,c" {
		t.Fatalf("visible %v", visible)
	}
	hidden := VisibleFormFields(fields, map[string]string{"a": "否"}, []FormBranch{{
		WhenField: "a", Equals: "是", Show: []string{"b"},
	}})
	if strings.Join(hidden, ",") != "a,c" {
		t.Fatalf("hidden %v", hidden)
	}
}

func TestRejectPrivateHost(t *testing.T) {
	if err := RejectPrivateHost("http://127.0.0.1/a"); err == nil {
		t.Fatal("loopback should be rejected")
	}
	if err := RejectPrivateHost("https://example.com/a"); err != nil {
		t.Fatal(err)
	}
	title, text := ExtractHTML("<title>你好</title><p>正文</p>")
	if title != "你好" || !strings.Contains(text, "正文") {
		t.Fatalf("extract %q %q", title, text)
	}
}
