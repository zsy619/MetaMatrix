package media

import (
	"bytes"
	"compress/zlib"
	"strings"
	"testing"
)

// 构造最小 FlateDecode 内容流 PDF 片段，验证条 39 能抽出压缩流里的字面量。
func TestExtractPDFFlateDecodeStream(t *testing.T) {
	var zbuf bytes.Buffer
	zw := zlib.NewWriter(&zbuf)
	if _, err := zw.Write([]byte("(HelloFlateMarker) Tj\n")); err != nil {
		t.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	payload := zbuf.Bytes()

	var pdf bytes.Buffer
	pdf.WriteString("%PDF-1.4\n")
	pdf.WriteString("1 0 obj<< /Length ")
	pdf.WriteString(itoa(len(payload)))
	pdf.WriteString(" /Filter /FlateDecode >>\nstream\n")
	pdf.Write(payload)
	pdf.WriteString("\nendstream\nendobj\n")

	got := ExtractSearchText("sample.pdf", "application/pdf", pdf.Bytes())
	if !strings.Contains(got, "HelloFlateMarker") {
		t.Fatalf("expected flate literal in extract, got %q", got)
	}
}

func TestExtractPDFUncompressedStillWorks(t *testing.T) {
	raw := []byte("%PDF-1.4\nBT (PlainLiteralXYZ) Tj ET\n")
	got := ExtractSearchText("plain.pdf", "application/pdf", raw)
	if !strings.Contains(got, "PlainLiteralXYZ") {
		t.Fatalf("expected plain literal, got %q", got)
	}
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b [16]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	return string(b[i:])
}
