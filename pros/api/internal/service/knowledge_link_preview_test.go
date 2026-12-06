package service

import (
	"context"
	"net/url"
	"testing"

	"github.com/google/uuid"
)

// 链接卡片预览：解析与抓取守卫。

func TestParseLinkPreviewExtractsTitleAndImage(t *testing.T) {
	base, err := url.Parse("https://example.com/posts/1")
	if err != nil {
		t.Fatal(err)
	}
	html := `<!doctype html><html><head>
<title>  示例 &amp; 标题  </title>
<meta property="og:image" content="/cover.png">
</head><body>hi</body></html>`
	title, image := parseLinkPreview(html, base)
	if title != "示例 & 标题" {
		t.Fatalf("标题解析错误：%q", title)
	}
	if image != "https://example.com/cover.png" {
		t.Fatalf("相对地址应当解析成绝对地址：%q", image)
	}
}

func TestParseLinkPreviewPrefersAbsoluteImage(t *testing.T) {
	base, _ := url.Parse("https://example.com/")
	html := `<html><head><meta name="twitter:image" content="https://cdn.example.com/a.jpg"></head></html>`
	_, image := parseLinkPreview(html, base)
	if image != "https://cdn.example.com/a.jpg" {
		t.Fatalf("twitter:image 未被识别：%q", image)
	}
}

func TestParseLinkPreviewWithoutHead(t *testing.T) {
	base, _ := url.Parse("https://example.com/")
	title, image := parseLinkPreview("<p>没有 head</p>", base)
	if title != "" || image != "" {
		t.Fatalf("无 head 时应当取不到：%q %q", title, image)
	}
}

func TestFetchLinkPreviewRejectsPrivateAddress(t *testing.T) {
	_, _, _, svc := openKnowledgeV3SQLite(t)
	for _, raw := range []string{
		"http://127.0.0.1:3000/health",
		"http://169.254.169.254/latest/meta-data/",
		"http://10.0.0.5/",
		"file:///etc/passwd",
	} {
		if _, err := svc.FetchLinkPreview(context.Background(), uuid.New(), raw); err != ErrValidation {
			t.Fatalf("地址 %q 应当被拒，得到 %v", raw, err)
		}
	}
}

func TestResolveURLRejectsNonHTTP(t *testing.T) {
	base, _ := url.Parse("https://example.com/")
	if _, err := resolveURL(base, "javascript:alert(1)"); err == nil {
		t.Fatal("javascript: 地址应当被拒")
	}
	if _, err := resolveURL(base, "data:text/html,<b>x</b>"); err == nil {
		t.Fatal("data: 地址应当被拒")
	}
}
