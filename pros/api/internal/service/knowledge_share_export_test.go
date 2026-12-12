package service

import (
	"testing"

	"github.com/google/uuid"
)

// 分享的导出格式白名单。

func TestNormalizeAllowedExports(t *testing.T) {
	cases := []struct {
		name string
		in   []string
		want string
	}{
		{"空表示不限制", nil, ""},
		{"去重并小写", []string{"PDF", "pdf", "md"}, "pdf,md"},
		{"丢弃非法格式", []string{"pdf", "exe", "zip"}, "pdf"},
		{"none 表示全禁", []string{"pdf", "none"}, ShareExportNone},
		{"忽略空白", []string{"  ", "md "}, "md"},
}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := NormalizeAllowedExports(tc.in); got != tc.want {
				t.Fatalf("NormalizeAllowedExports(%v) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

func TestShareExportsAllowed(t *testing.T) {
	if !ShareExportsAllowed("", "pdf") {
		t.Fatal("空白名单应当不限制导出")
	}
	if ShareExportsAllowed(ShareExportNone, "pdf") {
		t.Fatal("none 应当禁止一切导出")
	}
	if !ShareExportsAllowed("pdf,md", "md") {
		t.Fatal("白名单内的格式应当允许")
	}
	if ShareExportsAllowed("pdf,md", "docx") {
		t.Fatal("白名单外的格式应当禁止")
	}
}

func TestParseAllowedExports(t *testing.T) {
	if got := ParseAllowedExports(""); got != nil {
		t.Fatalf("空串应当解析成 nil，得到 %v", got)
	}
	got := ParseAllowedExports("pdf, md")
	if len(got) != 2 || got[0] != "pdf" || got[1] != "md" {
		t.Fatalf("解析结果不对：%v", got)
	}
}

// 分享链接可以改导出白名单，非创建者改不了。
func TestUpdateShareExportPolicy(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "导出策略文档", "")
	if err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{Role: "view"})
	if err != nil {
		t.Fatal(err)
	}
	updated, err := svc.UpdateShareExportPolicy(owner, share.ID, []string{"pdf"})
	if err != nil {
		t.Fatalf("更新导出策略失败: %v", err)
	}
	if updated.AllowedExports != "pdf" {
		t.Fatalf("导出白名单应当是 pdf，得到 %q", updated.AllowedExports)
	}
// 非创建者不能改。
	if _, err := svc.UpdateShareExportPolicy(uuid.New(), share.ID, []string{"none"}); err == nil {
		t.Fatal("非创建者应当改不了导出策略")
	}
}

// 导出动作要留痕，并按白名单判定是否允许。
func TestRecordShareExportAttempt(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "导出审计文档", "")
	if err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{
		Role:           "view",
		AllowCopy:      true,
		AllowedExports: []string{"pdf"},
	})
	if err != nil {
		t.Fatal(err)
	}
	allowed, err := svc.RecordShareExportAttempt(share.Token, "pdf", nil)
	if err != nil {
	t.Fatalf("记录导出动作失败: %v", err)
	}
	if !allowed {
		t.Fatal("白名单内的 pdf 应当允许导出")
	}
	allowed, err = svc.RecordShareExportAttempt(share.Token, "docx", nil)
	if err != nil {
	t.Fatalf("记录导出动作失败: %v", err)
	}
	if allowed {
		t.Fatal("白名单外的 docx 应当被拒绝")
	}
}

// 分享页读到的内容要带上导出策略，前端据此禁用导出入口。
func TestSharedDocCarriesExportPolicy(t *testing.T) {
	_, owner, project, svc := openKnowledgeV3SQLite(t)
	node, err := svc.CreateDocWithNode(owner, project.ID, nil, "带策略的分享", "")
	if err != nil {
		t.Fatal(err)
	}
	share, err := svc.CreateShareWith(owner, *node.DocumentID, CreateShareInput{
		Role:           "view",
		AllowedExports: []string{"pdf", "md"},
	})
	if err != nil {
		t.Fatal(err)
	}
	doc, err := svc.ResolveShare(share.Token)
	if err != nil {
		t.Fatal(err)
	}
	if len(doc.AllowedExports) != 2 {
		t.Fatalf("分享内容应当带上导出白名单，得到 %v", doc.AllowedExports)
	}
	if doc.ExportsBlocked {
		t.Fatal("有白名单时不应是全禁")
	}
	if _, err := svc.UpdateShareExportPolicy(owner, share.ID, []string{"none"}); err != nil {
		t.Fatal(err)
	}
	doc, err = svc.ResolveShare(share.Token)
	if err != nil {
		t.Fatal(err)
	}
	if !doc.ExportsBlocked {
		t.Fatal("none 应当标记为全禁")
	}
}
