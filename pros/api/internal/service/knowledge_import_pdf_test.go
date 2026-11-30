package service

import (
	"strings"
	"testing"
)

// buildTestPDF 造一个最小的文本型 PDF（未压缩，Helvetica 字体）。
func buildTestPDF(content string) []byte {
	stream := "BT /F1 24 Tf 72 720 Td (" + content + ") Tj ET"
	objs := []string{
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
		"<< /Length " + itoa(len(stream)) + " >>\nstream\n" + stream + "\nendstream",
		"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
	}
	var b strings.Builder
	b.WriteString("%PDF-1.4\n")
	for i, obj := range objs {
		b.WriteString(itoa(i+1) + " 0 obj\n" + obj + "\nendobj\n")
	}
	b.WriteString("trailer << /Root 1 0 R >>\n%%EOF")
	return []byte(b.String())
}

func itoa(v int) string {
	if v == 0 {
		return "0"
	}
	digits := ""
	for v > 0 {
		digits = string(rune('0'+v%10)) + digits
		v /= 10
	}
	return digits
}

func TestPDFToHTMLExtractsText(t *testing.T) {
	html, err := pdfToHTML(buildTestPDF("Hello PDF"))
	if err != nil {
		t.Fatalf("pdf parse failed: %v", err)
	}
	if !strings.Contains(html, "Hello PDF") {
		t.Fatalf("expected text in html, got %q", html)
	}
	if !strings.Contains(html, "<h2>第 1 页</h2>") {
		t.Fatalf("expected page heading, got %q", html)
	}
}

func TestPDFToHTMLRejectsNonPDF(t *testing.T) {
	if _, err := pdfToHTML([]byte("not a pdf")); err == nil {
		t.Fatal("expected validation error")
	}
}

func TestParseImportFileSupportsPDFAndCSV(t *testing.T) {
	_, html, err := parseImportFile("a.pdf", buildTestPDF("PDF"))
	if err != nil {
		t.Fatalf("pdf import failed: %v", err)
	}
	if !strings.Contains(html, "PDF") {
		t.Fatalf("unexpected pdf html: %q", html)
	}
	_, html, err = parseImportFile("a.csv", []byte("name,amount\nA,1\nB,2\n"))
	if err != nil {
		t.Fatalf("csv import failed: %v", err)
	}
	if !strings.Contains(html, "<th>name</th>") || !strings.Contains(html, "<td>B</td>") {
		t.Fatalf("unexpected csv html: %q", html)
	}
}

func TestCSVToHTMLDecodesGBK(t *testing.T) {
	// “中文” 的 GBK 编码
	gbk := []byte{0xD6, 0xD0, 0xCE, 0xC4}
	html, err := csvToHTML(gbk, 0)
	if err != nil {
		t.Fatalf("csv parse failed: %v", err)
	}
	if !strings.Contains(html, "中文") {
		t.Fatalf("expected GBK text, got %q", html)
	}
}

func TestCanImportAsDocument(t *testing.T) {
	for _, name := range []string{"a.md", "a.pdf", "a.docx", "a.xlsx", "a.csv", "a.txt"} {
		if !CanImportAsDocument(name) {
			t.Fatalf("%s should be importable", name)
		}
	}
	if CanImportAsDocument("a.zip") {
		t.Fatal("zip should not be importable as document")
	}
}
