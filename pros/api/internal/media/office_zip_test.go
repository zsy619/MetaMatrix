package media

import (
	"archive/zip"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// 包结构修复：Windows 生成的 docx 里条目名带反斜杠，修正后必须是正斜杠。
func TestNormalizeOfficePackage_FixesBackslashEntries(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "剧本.docx")
	writeZip(t, src, map[string]string{
		"[Content_Types].xml":           "<Types/>",
		"word/document.xml":             "<document/>",
		"word\\_rels/document.xml.rels": "<Relationships/>",
		"word\\theme/theme1.xml":        "<theme/>",
		"docProps/core.xml":             "<coreProperties/>",
	})

	fixed, err := normalizeOfficePackage(src, filepath.Join(dir, "fixed.docx"))
	if err != nil {
		t.Fatalf("normalize: %v", err)
	}
	if fixed == "" {
		t.Fatal("expected a normalized copy")
	}
	defer os.Remove(fixed)

	reader, err := zip.OpenReader(fixed)
	if err != nil {
		t.Fatalf("open normalized: %v", err)
	}
	defer reader.Close()
	names := map[string]bool{}
	for _, item := range reader.File {
		if strings.Contains(item.Name, `\`) {
			t.Fatalf("entry still has backslash: %q", item.Name)
		}
		names[item.Name] = true
	}
	for _, want := range []string{
		"[Content_Types].xml",
		"word/document.xml",
		"word/_rels/document.xml.rels",
		"word/theme/theme1.xml",
		"docProps/core.xml",
	} {
		if !names[want] {
			t.Fatalf("missing entry %q, got %v", want, names)
		}
	}
}

// 已经是规范包名的文件不该被重写。
func TestNormalizeOfficePackage_KeepsValidPackage(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "ok.docx")
	writeZip(t, src, map[string]string{
		"[Content_Types].xml": "<Types/>",
		"word/document.xml":   "<document/>",
	})
	fixed, err := normalizeOfficePackage(src, filepath.Join(dir, "fixed.docx"))
	if err != nil {
		t.Fatalf("normalize: %v", err)
	}
	if fixed != "" {
		t.Fatalf("expected no rewrite, got %q", fixed)
	}
}

// 非 zip 文件（例如 .doc 二进制）原样返回。
func TestNormalizeOfficePackage_NonZipUntouched(t *testing.T) {
	dir := t.TempDir()
	src := filepath.Join(dir, "old.doc")
	if err := os.WriteFile(src, []byte("\xd0\xcf\x11\xe0legacy"), 0o600); err != nil {
		t.Fatalf("write: %v", err)
	}
	fixed, err := normalizeOfficePackage(src, filepath.Join(dir, "fixed.docx"))
	if err != nil {
		t.Fatalf("normalize: %v", err)
	}
	if fixed != "" {
		t.Fatalf("expected no rewrite, got %q", fixed)
	}
}

func writeZip(t *testing.T, path string, entries map[string]string) {
	t.Helper()
	file, err := os.Create(path)
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	defer file.Close()
	writer := zip.NewWriter(file)
	for name, body := range entries {
		entry, err := writer.Create(name)
		if err != nil {
			t.Fatalf("create entry: %v", err)
		}
		if _, err := entry.Write([]byte(body)); err != nil {
			t.Fatalf("write entry: %v", err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatalf("close zip: %v", err)
	}
}
