package media

import (
	"bytes"
	"fmt"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	ocrOnce  sync.Once
	ocrBin   string
	ocrLangs string
)

// OCRAvailable 本机是否找到 tesseract（与 clamscan 同模式：有则用，无则静默跳过）。
func OCRAvailable() bool {
	ensureOCR()
	return ocrBin != ""
}

func ensureOCR() {
	ocrOnce.Do(func() {
		if p, err := exec.LookPath("tesseract"); err == nil && p != "" {
			ocrBin = p
		}
		// 优先中英；训练数据缺失时 tesseract 会报错，调用方再降级 eng。
		ocrLangs = "chi_sim+eng"
		if v := strings.TrimSpace(os.Getenv("MM_OCR_LANGS")); v != "" {
			ocrLangs = v
		}
	})
}

func isImageForOCR(name, mime string) bool {
	lower := strings.ToLower(name)
	mt := strings.ToLower(mime)
	if strings.HasPrefix(mt, "image/") {
		if strings.Contains(mt, "svg") || strings.Contains(mt, "gif") {
			return false
		}
		return true
	}
	for _, ext := range []string{".png", ".jpg", ".jpeg", ".webp", ".tif", ".tiff", ".bmp"} {
		if strings.HasSuffix(lower, ext) {
			return true
		}
	}
	return false
}

// extractImageOCR 对图片附件跑 tesseract；失败返回空串（不阻断上传/检索）。
func extractImageOCR(name string, raw []byte) string {
	ensureOCR()
	if ocrBin == "" || len(raw) == 0 {
		return ""
	}
	if len(raw) > 8<<20 {
		return ""
	}
	ext := filepath.Ext(strings.ToLower(name))
	if ext == "" {
		ext = ".png"
	}
	dir, err := os.MkdirTemp("", "mm-ocr-*")
	if err != nil {
		return ""
	}
	defer os.RemoveAll(dir)
	in := filepath.Join(dir, "in"+ext)
	if err := os.WriteFile(in, raw, 0o600); err != nil {
		return ""
	}
	outBase := filepath.Join(dir, "out")
	txt := runTesseract(in, outBase, ocrLangs)
	if txt == "" && ocrLangs != "eng" {
		txt = runTesseract(in, outBase, "eng")
	}
	return strings.TrimSpace(txt)
}

func runTesseract(in, outBase, langs string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, ocrBin, in, outBase, "-l", langs, "--psm", "3")
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return ""
	}
	b, err := os.ReadFile(outBase + ".txt")
	if err != nil {
		return ""
	}
	return string(b)
}

var (
	pdfRasterOnce sync.Once
	pdfRasterBin  string
)

func ensurePDFRaster() {
	pdfRasterOnce.Do(func() {
		for _, name := range []string{"pdftoppm", "pdftocairo"} {
			if p, err := exec.LookPath(name); err == nil && p != "" {
				pdfRasterBin = p
				return
			}
		}
	})
}

// PDFRasterAvailable 本机是否找到 pdftoppm/pdftocairo（扫描件 PDF → 图 → OCR）。
func PDFRasterAvailable() bool {
	ensurePDFRaster()
	return pdfRasterBin != ""
}


// PDFOCRMaxPages 扫描件 PDF 最多 OCR 页数（可用 MM_PDF_OCR_PAGES 覆盖，范围 1–10）。
func PDFOCRMaxPages() int {
	n := 5
	if v := strings.TrimSpace(os.Getenv("MM_PDF_OCR_PAGES")); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil {
			n = parsed
		}
	}
	if n < 1 {
		n = 1
	}
	if n > 10 {
		n = 10
	}
	return n
}

// extractPDFOCR 条 73：当 PDF 几乎抽不出文字时，把前几页栅格化再 OCR。
// 无 tesseract / pdftoppm、文件过大或超时则返回空串。
func extractPDFOCR(name string, raw []byte) string {
	ensureOCR()
	ensurePDFRaster()
	if ocrBin == "" || pdfRasterBin == "" || len(raw) == 0 {
		return ""
	}
	// 扫描件 PDF 往往更大；限制 12MB 以免拖垮上传链路。
	if len(raw) > 12<<20 {
		return ""
	}
	dir, err := os.MkdirTemp("", "mm-pdf-ocr-*")
	if err != nil {
		return ""
	}
	defer os.RemoveAll(dir)
	in := filepath.Join(dir, "in.pdf")
	if err := os.WriteFile(in, raw, 0o600); err != nil {
		return ""
	}
	prefix := filepath.Join(dir, "page")
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	// 条 73：扫描件前 PDFOCRMaxPages 页栅格化再 OCR（默认 5）。
	maxPages := PDFOCRMaxPages()
	cmd := exec.CommandContext(ctx, pdfRasterBin, "-png", "-f", "1", "-l", fmt.Sprintf("%d", maxPages), "-r", "150", in, prefix)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return ""
	}
	var parts []string
	pageNames := make([]string, 0, maxPages*2)
	for i := 1; i <= maxPages; i++ {
		pageNames = append(pageNames, fmt.Sprintf("page-%d.png", i), fmt.Sprintf("page-%02d.png", i))
	}
	for _, n := range pageNames {
		p := filepath.Join(dir, n)
		b, err := os.ReadFile(p)
		if err != nil || len(b) == 0 {
			continue
		}
		txt := extractImageOCR(n, b)
		if txt != "" {
			parts = append(parts, txt)
		}
	}
	return strings.TrimSpace(strings.Join(parts, "\n"))
}

// pdfTextSparse 判断抽字结果是否“几乎是空的”（扫描件常见）。
func pdfTextSparse(s string) bool {
	n := 0
	for _, r := range s {
		if (r >= 'A' && r <= 'Z') || (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r >= 0x4e00 {
			n++
			if n >= 40 {
				return false
			}
		}
	}
	return true
}

