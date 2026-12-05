package service

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestRewriteImportImagesLocalizesRemoteSources(t *testing.T) {
	html := `<p>图</p><img src="https://cdn.example.com/a.png" alt="a"><img src='https://cdn.example.com/b.png'>`
	calls := []string{}
	out, res := rewriteImportImages(context.Background(), html, func(_ context.Context, raw string) (string, error) {
		calls = append(calls, raw)
		return "/media/asset-" + raw[len(raw)-5:], nil
	})
	if res.Localized != 2 {
		t.Fatalf("期望转存 2 张，实际 %d（结果 %+v）", res.Localized, res)
	}
	if len(calls) != 2 {
		t.Fatalf("期望抓取 2 次，实际 %d", len(calls))
	}
	if strings.Contains(out, "https://cdn.example.com") {
		t.Fatalf("外链没有被替换：%s", out)
	}
	if !strings.Contains(out, "/media/asset-") {
		t.Fatalf("本地路径没有写回：%s", out)
	}
}

func TestRewriteImportImagesKeepsLocalAndDataSources(t *testing.T) {
	html := `<img src="/media/existing"><img src="data:image/png;base64,AAA"><img src="pic.png">`
	out, res := rewriteImportImages(context.Background(), html, func(_ context.Context, _ string) (string, error) {
		t.Fatal("本地 / data URI 不该触发抓取")
		return "", nil
	})
	if res.Localized != 0 || res.Skipped != 0 {
		t.Fatalf("期望 0 转存 0 跳过，实际 %+v", res)
	}
	if out != html {
		t.Fatalf("内容被改动了：%s", out)
	}
}

func TestRewriteImportImagesBlocksPrivateAddresses(t *testing.T) {
	html := `<img src="http://127.0.0.1:3000/x.png"><img src="http://169.254.169.254/latest/meta-data/">`
	called := 0
	out, res := rewriteImportImages(context.Background(), html, func(_ context.Context, _ string) (string, error) {
		called++
		return "/media/x", nil
	})
	if called != 0 {
		t.Fatalf("内网地址不该发起抓取，实际调用 %d 次", called)
	}
	if res.Localized != 0 || res.Skipped != 2 {
		t.Fatalf("期望 0 转存 2 跳过，实际 %+v", res)
	}
	if !strings.Contains(out, "127.0.0.1") {
		t.Fatalf("抓取失败时应保留原外链：%s", out)
	}
}

func TestRewriteImportImagesKeepsSourceOnFailure(t *testing.T) {
	html := `<img src="https://cdn.example.com/a.png">`
	out, res := rewriteImportImages(context.Background(), html, func(_ context.Context, _ string) (string, error) {
		return "", errors.New("boom")
	})
	if res.Localized != 0 || res.Skipped != 1 {
		t.Fatalf("期望 0 转存 1 跳过，实际 %+v", res)
	}
	if out != html {
		t.Fatalf("抓取失败时内容不应被改写：%s", out)
	}
}

func TestImportImageFilename(t *testing.T) {
	if got := importImageFilename("https://cdn.example.com/a/b/photo.png", "image/png"); got != "photo.png" {
		t.Fatalf("文件名不对：%s", got)
	}
	if got := importImageFilename("https://cdn.example.com/photo", "image/jpeg"); got != "photo.jpg" {
		t.Fatalf("缺扩展名时没补对：%s", got)
	}
	if got := importImageFilename("https://cdn.example.com/photo", "image/webp"); got != "photo.webp" {
		t.Fatalf("缺扩展名时没补对：%s", got)
	}
}
