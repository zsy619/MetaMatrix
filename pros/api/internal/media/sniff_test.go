package media

import (
	"bytes"
	"errors"
	"io"
	"testing"
)

// TestVerifyContentRejectsDisguisedScript 回归「声明成图片的脚本」。
//
// 上传侧原本只有扩展名黑名单（不含 html / svg / js），MimeType 又直接取
// multipart 头，攻击者可以把 HTML 声明成 image/png 上传，读取侧再按
// text/html 内联返回 → 存储型 XSS。
func TestVerifyContentRejectsDisguisedScript(t *testing.T) {
	cases := []struct {
		name string
		head []byte
		ext  string
		mt   string
		mime string
	}{
		{"html 伪装成 png", []byte("<html><body>hi</body></html>"), "png", "image", "image/png"},
		{"php 伪装成 jpg", []byte("<?php system($_GET['c']); ?>"), "jpg", "image", "image/jpeg"},
		{"shebang 伪装成 mp3", []byte("#!/bin/sh\nrm -rf /"), "mp3", "audio", "audio/mpeg"},
		{"svg 伪装成 gif", []byte("<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>"), "gif", "image", "image/gif"},
		{"js 塞进未知扩展名", []byte("<script>fetch('//evil')</script>"), "bin", "file", "application/octet-stream"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := VerifyContent(tc.head, tc.ext, tc.mt, tc.mime)
			if !errors.Is(err, ErrContentBlocked) {
				t.Fatalf("应命中 ErrContentBlocked，实际 %v", err)
			}
		})
	}
}

// TestVerifyContentRejectsExecutables 可执行文件改扩展名也要拦。
func TestVerifyContentRejectsExecutables(t *testing.T) {
	pe := make([]byte, 0x80)
	copy(pe, "MZ")
	pe[0x3c] = 0x40
	copy(pe[0x40:], "PE\x00\x00")
	cases := map[string][]byte{
		"elf":   []byte("\x7fELF\x02\x01\x01\x00"),
		"macho": {0xcf, 0xfa, 0xed, 0xfe, 0x07, 0x00, 0x00, 0x01},
		"fat":   {0xca, 0xfe, 0xba, 0xbe, 0x00, 0x00, 0x00, 0x02},
		"pe":    pe,
	}
	for name, head := range cases {
		t.Run(name, func(t *testing.T) {
			if err := VerifyContent(head, "png", "image", "image/png"); !errors.Is(err, ErrContentBlocked) {
				t.Fatalf("应命中 ErrContentBlocked，实际 %v", err)
			}
		})
	}
}

// TestVerifyContentRejectsTypeMismatch 内容与声明不是一个家族就拒。
func TestVerifyContentRejectsTypeMismatch(t *testing.T) {
	err := VerifyContent([]byte("just plain text, not an image"), "png", "image", "image/png")
	if !errors.Is(err, ErrContentMismatch) {
		t.Fatalf("应命中 ErrContentMismatch，实际 %v", err)
	}
	// mediaType 显式声明成 audio、内容是文本也要拦。
	if err := VerifyContent([]byte("hello"), "dat", "audio", ""); !errors.Is(err, ErrContentMismatch) {
		t.Fatalf("显式 audio + 文本内容应被拒，实际 %v", err)
	}
}

// TestCorrectMimeFixesLyingContentType 声明撒谎不拒上传，但存储的 MIME 必须被纠正，
// 否则读取侧会按 text/html 内联渲染真 PNG。
func TestCorrectMimeFixesLyingContentType(t *testing.T) {
	if got := CorrectMime("text/html", pngBody("x")); got != "image/png" {
		t.Fatalf("真 PNG 声明 text/html 应纠正为 image/png，实际 %s", got)
	}
	if got := CorrectMime("image/svg+xml", []byte("<svg xmlns=\"http://www.w3.org/2000/svg\"/>")); got != "image/svg+xml" {
		t.Fatalf("真 SVG 应保留声明值，实际 %s", got)
	}
	if got := CorrectMime("image/svg+xml", pngBody("x")); got != "image/png" {
		t.Fatalf("假 SVG 应纠正为 image/png，实际 %s", got)
	}
	// 非危险类型保持声明值：docx 不能被改成 application/zip，否则前端预览判定会变。
	docx := "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
	if got := CorrectMime(docx, append([]byte("PK\x03\x04"), make([]byte, 32)...)); got != docx {
		t.Fatalf("docx 的 MIME 不应被改写，实际 %s", got)
	}
	// 声明缺失 / 通用类型时用嗅探结果。
	if got := CorrectMime("", pngBody("x")); got != "image/png" {
		t.Fatalf("空声明应回落到嗅探结果，实际 %s", got)
	}
	if got := CorrectMime("application/octet-stream", pngBody("x")); got != "image/png" {
		t.Fatalf("通用类型应回落到嗅探结果，实际 %s", got)
	}
	// 危险声明 + 认不出来的内容：退到 octet-stream，绝不保留 text/html。
	if got := CorrectMime("text/html", bytes.Repeat([]byte{0x00, 0x01}, 64)); got != "application/octet-stream" {
		t.Fatalf("未知内容应退到 octet-stream，实际 %s", got)
	}
}

// TestVerifyContentAllowsLegitimateUploads 正常文件不能被误伤。
func TestVerifyContentAllowsLegitimateUploads(t *testing.T) {
	cases := []struct {
		name string
		head []byte
		ext  string
		mt   string
		mime string
	}{
		{"真 png", pngBody("body"), "png", "image", "image/png"},
		{"png 改名成 jpg", pngBody("body"), "jpg", "image", ""},
		{"真 pdf", pdfBody(), "pdf", "file", "application/pdf"},
		{"docx 是 zip", append([]byte("PK\x03\x04"), make([]byte, 32)...), "docx", "file", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
		{"纯文本", []byte("hello world"), "txt", "file", "text/plain"},
		{"markdown", []byte("# 标题\n正文"), "md", "file", "text/markdown"},
		{"csv", []byte("a,b,c\n1,2,3\n"), "csv", "file", "text/csv"},
		{"svg 本身允许", []byte("<svg xmlns=\"http://www.w3.org/2000/svg\"><rect/></svg>"), "svg", "image", "image/svg+xml"},
		{"html 本身允许", []byte("<html><body>ok</body></html>"), "html", "file", "text/html"},
		{"mp3 带 ID3", mp3Body("0123456789"), "mp3", "audio", "audio/mpeg"},
		// DetectContentType 认不出来的格式不做家族约束（只拦可执行 / 脚本）。
		{"未知格式 heic", bytes.Repeat([]byte{0x00, 0x01}, 64), "heic", "image", "image/heic"},
		{"legacy doc", append([]byte{0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1}, make([]byte, 64)...), "doc", "file", "application/msword"},
		{"空扩展名走 bin", []byte("binary-ish"), "bin", "file", "application/octet-stream"},
		{"文本里带 script 字面量", []byte("示例：<script>alert(1)</script>"), "txt", "file", "text/plain"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if err := VerifyContent(tc.head, tc.ext, tc.mt, tc.mime); err != nil {
				t.Fatalf("合法上传被误拒：%v", err)
			}
		})
	}
}

// TestVerifyContentBlocksScriptInsideMarkup 标记类文件允许上传，但带 <script> 不行。
func TestVerifyContentBlocksScriptInsideMarkup(t *testing.T) {
	if err := VerifyContent([]byte("<svg><script>alert(1)</script></svg>"), "svg", "image", "image/svg+xml"); !errors.Is(err, ErrContentBlocked) {
		t.Fatalf("带脚本的 svg 应被拒，实际 %v", err)
	}
	if err := VerifyContent([]byte("<html><script>alert(1)</script></html>"), "html", "file", "text/html"); !errors.Is(err, ErrContentBlocked) {
		t.Fatalf("带脚本的 html 应被拒，实际 %v", err)
	}
}

// TestSniffHeadKeepsBytes 嗅探不能吃掉 body：写盘哈希必须与原内容一致。
func TestSniffHeadKeepsBytes(t *testing.T) {
	original := bytes.Repeat([]byte("abcdefgh"), 200) // 1600 字节，超过 sniffLen
	head, rest, err := SniffHead(bytes.NewReader(original))
	if err != nil {
		t.Fatal(err)
	}
	if len(head) != sniffLen {
		t.Fatalf("head 长度 %d，want %d", len(head), sniffLen)
	}
	got, err := io.ReadAll(rest)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, original) {
		t.Fatalf("嗅探后字节不一致：got %d 字节，want %d 字节", len(got), len(original))
	}
}

func TestSniffHeadShortAndNil(t *testing.T) {
	head, rest, err := SniffHead(bytes.NewReader([]byte("abc")))
	if err != nil {
		t.Fatal(err)
	}
	if string(head) != "abc" {
		t.Fatalf("短文件头不对：%q", head)
	}
	got, _ := io.ReadAll(rest)
	if string(got) != "abc" {
		t.Fatalf("短文件字节丢失：%q", got)
	}
	if _, _, err := SniffHead(nil); err == nil {
		t.Fatal("nil body 应报错")
	}
}

// TestInlineSafe 读取侧白名单：只有不会执行脚本的类型才内联。
func TestInlineSafe(t *testing.T) {
	safe := []string{"image/png", "image/jpeg; charset=binary", "image/gif", "image/webp", "application/pdf", "audio/mpeg", "video/mp4"}
	for _, mt := range safe {
		if !InlineSafe(mt) {
			t.Fatalf("%s 应允许内联", mt)
		}
	}
	unsafe := []string{"text/html", "application/xhtml+xml", "text/javascript", "application/javascript", "text/plain", "application/zip", "", "image/svg+xml"}
	for _, mt := range unsafe {
		if InlineSafe(mt) {
			t.Fatalf("%s 不应内联", mt)
		}
	}
	if !NeedsSandbox("image/svg+xml") {
		t.Fatal("svg 内联时必须加沙箱")
	}
	if NeedsSandbox("image/png") {
		t.Fatal("png 不需要沙箱")
	}
}
