package media

import (
	"strings"
	"testing"
)

func TestExtractSearchTextImageOCRPath(t *testing.T) {
	if got := ExtractSearchText("scan.png", "image/png", nil); got != "" {
		t.Fatalf("nil image want empty, got %q", got)
	}
	if got := ExtractSearchText("a.txt", "text/plain", []byte("hello-ocr-marker")); !strings.Contains(got, "hello-ocr-marker") {
		t.Fatalf("txt extract broken: %q", got)
	}
	_ = OCRAvailable()
}

func TestIsImageForOCR(t *testing.T) {
	if !isImageForOCR("a.png", "image/png") {
		t.Fatal("png")
	}
	if isImageForOCR("a.gif", "image/gif") {
		t.Fatal("gif should skip")
	}
	if isImageForOCR("a.pdf", "application/pdf") {
		t.Fatal("pdf not image ocr")
	}
}

func TestPDFTextSparse(t *testing.T) {
	if !pdfTextSparse("") {
		t.Fatal("empty should be sparse")
	}
	if !pdfTextSparse("...") {
		t.Fatal("punct only sparse")
	}
	if !pdfTextSparse("短") {
		t.Fatal("few CJK sparse")
	}
	long := strings.Repeat("文档检索能力验证ABCDEFGH", 4) // >40 alnum/CJK
	if pdfTextSparse(long) {
		t.Fatal("rich text should not be sparse")
	}
}

func TestPDFOCRMaxPagesDefault(t *testing.T) {
	t.Setenv("MM_PDF_OCR_PAGES", "")
	if n := PDFOCRMaxPages(); n != 5 {
		t.Fatalf("default want 5, got %d", n)
	}
	t.Setenv("MM_PDF_OCR_PAGES", "3")
	if n := PDFOCRMaxPages(); n != 3 {
		t.Fatalf("env 3 want 3, got %d", n)
	}
	t.Setenv("MM_PDF_OCR_PAGES", "99")
	if n := PDFOCRMaxPages(); n != 10 {
		t.Fatalf("cap want 10, got %d", n)
	}
}

func TestExtractPDFOCRSkipsWithoutToolsOrGarbage(t *testing.T) {
	// 无有效 PDF：应返回空（不 panic）。
	if got := extractPDFOCR("scan.pdf", []byte("%PDF-1.4 not-a-real-file")); got != "" {
		// 若本机 pdftoppm+tesseract 居然从垃圾里吐字，也不算失败，只记录。
		t.Logf("unexpected OCR text from garbage: %q", got)
	}
	if got := extractPDFOCR("scan.pdf", nil); got != "" {
		t.Fatalf("nil pdf want empty, got %q", got)
	}
	_ = PDFRasterAvailable()
	_ = OCRAvailable()
}

