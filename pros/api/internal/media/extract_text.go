package media

import (
	"archive/zip"
	"bytes"
	"compress/flate"
	"compress/zlib"
	"context"
	"encoding/binary"
	"encoding/hex"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

var xmlTagRe = regexp.MustCompile(`<[^>]+>`)

// ExtractSearchText 从常见办公附件中抽出可检索纯文本（尽力而为，失败返回空串）。
func ExtractSearchText(name, mime string, raw []byte) string {
	lowerName := strings.ToLower(name)
	mt := strings.ToLower(mime)
	switch {
	case strings.HasSuffix(lowerName, ".txt") || strings.HasSuffix(lowerName, ".md") || strings.HasSuffix(lowerName, ".csv") || strings.HasSuffix(lowerName, ".tsv") || strings.HasPrefix(mt, "text/"):
		return clipText(string(raw), 8000)
	case strings.HasSuffix(lowerName, ".docx") || strings.Contains(mt, "wordprocessingml"):
		return clipText(extractDOCX(raw), 8000)
	case strings.HasSuffix(lowerName, ".xlsx") || strings.Contains(mt, "spreadsheetml"):
		return clipText(extractXLSX(raw), 8000)
	case strings.HasSuffix(lowerName, ".pptx") || strings.Contains(mt, "presentationml"):
		return clipText(extractPPTX(raw), 8000)
	case strings.HasSuffix(lowerName, ".pdf") || mt == "application/pdf":
		// 先抽内嵌文字；几乎为空时再试 pdftotext / 扫描件 OCR（条 39/73）。
		txt := extractPDFRough(raw)
		if pdfTextSparse(txt) {
			if ext := extractPDFViaPdftotext(raw); ext != "" {
				if strings.TrimSpace(txt) == "" {
					txt = ext
				} else {
					txt = txt + " " + ext
				}
			}
		}
		if pdfTextSparse(txt) {
			if ocr := extractPDFOCR(name, raw); ocr != "" {
				if strings.TrimSpace(txt) == "" {
					txt = ocr
				} else {
					txt = txt + " " + ocr
				}
			}
		}
		return clipText(txt, 8000)
	case isImageForOCR(lowerName, mt):
		// 条 73：可选 tesseract OCR（有二进制才跑）；扫描件/截图检索的最小能力。
		return clipText(extractImageOCR(name, raw), 8000)
	default:
		return ""
	}
}

func clipText(s string, n int) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return ""
	}
	if !utf8.ValidString(s) {
		s = strings.ToValidUTF8(s, " ")
	}
	if len(s) > n {
		return s[:n]
	}
	return s
}

func extractDOCX(raw []byte) string {
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return ""
	}
	for _, f := range zr.File {
		if f.Name != "word/document.xml" {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return ""
		}
		b, _ := io.ReadAll(io.LimitReader(rc, 2<<20))
		_ = rc.Close()
		// 简单去标签；把 </w:p> 换成换行。
		txt := string(b)
		txt = strings.ReplaceAll(txt, "</w:p>", "\n")
		txt = xmlTagRe.ReplaceAllString(txt, " ")
		return txt
	}
	return ""
}

// extractPDFRough 抽取 PDF 可检索文本。
// 1) 括号串字面量（含 UTF-16BE BOM）；
// 2) 十六进制字符串 <...>；
// 3) 条 39：解压 /FlateDecode 的 stream…endstream 后再抽。
// 仍非完整 PDF 解析器；加密/CID/ToUnicode 映射可能抽不全。
func extractPDFRough(raw []byte) string {
	if len(raw) > 4<<20 {
		raw = raw[:4<<20]
	}
	var b strings.Builder
	b.WriteString(extractPDFLiterals(raw))
	b.WriteByte(' ')
	b.WriteString(extractPDFHexStrings(raw))
	b.WriteByte(' ')
	b.WriteString(extractPDFFlateStreams(raw))
	return b.String()
}

// extractPDFLiterals 扫括号串。遇到 UTF-16BE BOM（FE FF）按双字节解码。
func extractPDFLiterals(raw []byte) string {
	var b strings.Builder
	i := 0
	for i < len(raw) {
		if raw[i] == '(' {
			i++
			var lit []byte
			for i < len(raw) && raw[i] != ')' {
				if raw[i] == '\\' && i+1 < len(raw) {
					i++
					lit = append(lit, raw[i])
					i++
					continue
				}
				lit = append(lit, raw[i])
				i++
			}
			b.WriteString(decodePDFLiteralBytes(lit))
			b.WriteByte(' ')
		}
		i++
	}
	return b.String()
}

func decodePDFLiteralBytes(lit []byte) string {
	if len(lit) >= 2 && lit[0] == 0xfe && lit[1] == 0xff {
		u := lit[2:]
		if len(u)%2 == 1 {
			u = u[:len(u)-1]
		}
		codes := make([]uint16, 0, len(u)/2)
		for j := 0; j+1 < len(u); j += 2 {
			codes = append(codes, binary.BigEndian.Uint16(u[j:j+2]))
		}
		return string(utf16CodesToRunes(codes))
	}
	if looksLikeUTF16BE(lit) {
		u := lit
		if len(u)%2 == 1 {
			u = u[:len(u)-1]
		}
		codes := make([]uint16, 0, len(u)/2)
		for j := 0; j+1 < len(u); j += 2 {
			codes = append(codes, binary.BigEndian.Uint16(u[j:j+2]))
		}
		return string(utf16CodesToRunes(codes))
	}
	var b strings.Builder
	for _, c := range lit {
		if c >= 32 && c < 127 {
			b.WriteByte(c)
		} else if c == '\n' || c == '\r' {
			b.WriteByte(' ')
		}
	}
	return b.String()
}

func looksLikeUTF16BE(lit []byte) bool {
	if len(lit) < 4 || len(lit)%2 != 0 {
		return false
	}
	zeros := 0
	for i := 0; i < len(lit); i += 2 {
		if lit[i] == 0 {
			zeros++
		}
	}
	return zeros*2 >= len(lit)/2
}

func utf16CodesToRunes(codes []uint16) []rune {
	// 简易 UTF-16：基本多文种平面；忽略残缺代理对。
	out := make([]rune, 0, len(codes))
	for i := 0; i < len(codes); i++ {
		c := codes[i]
		if c >= 0xd800 && c <= 0xdbff && i+1 < len(codes) {
			low := codes[i+1]
			if low >= 0xdc00 && low <= 0xdfff {
				r := (rune(c-0xd800) << 10) + rune(low-0xdc00) + 0x10000
				out = append(out, r)
				i++
				continue
			}
		}
		if c >= 0xd800 && c <= 0xdfff {
			continue
		}
		if c == 0 {
			continue
		}
		out = append(out, rune(c))
	}
	return out
}

// extractPDFHexStrings 抽取 <48656C6C6F> 形式的十六进制字符串（可含空白）。
func extractPDFHexStrings(raw []byte) string {
	var b strings.Builder
	i := 0
	for i < len(raw) {
		if raw[i] == '<' {
			// 跳过字典 <<
			if i+1 < len(raw) && raw[i+1] == '<' {
				i += 2
				continue
			}
			j := i + 1
			hexDigits := make([]byte, 0, 64)
			ok := true
			for j < len(raw) && raw[j] != '>' {
				c := raw[j]
				if c == ' ' || c == '\n' || c == '\r' || c == '\t' {
					j++
					continue
				}
				if (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F') {
					hexDigits = append(hexDigits, c)
					j++
					continue
				}
				ok = false
				break
			}
			if ok && j < len(raw) && raw[j] == '>' && len(hexDigits) >= 2 {
				if len(hexDigits)%2 == 1 {
					hexDigits = append(hexDigits, '0')
				}
				decoded, err := hex.DecodeString(string(hexDigits))
				if err == nil && len(decoded) > 0 {
					b.WriteString(decodePDFLiteralBytes(decoded))
					b.WriteByte(' ')
				}
				i = j + 1
				continue
			}
		}
		i++
	}
	return b.String()
}

// extractPDFFlateStreams 解压带 /FlateDecode 的内容流后再抽字面量（条 39）。
func extractPDFFlateStreams(raw []byte) string {
	var out strings.Builder
	lower := bytes.ToLower(raw)
	searchFrom := 0
	for searchFrom < len(raw) {
		streamAt := bytes.Index(lower[searchFrom:], []byte("stream"))
		if streamAt < 0 {
			break
		}
		streamAt += searchFrom
		// 字典窗口：stream 前最多 512 字节
		dictStart := streamAt - 512
		if dictStart < 0 {
			dictStart = 0
		}
		dict := lower[dictStart:streamAt]
		if !bytes.Contains(dict, []byte("/flatedecode")) {
			searchFrom = streamAt + 6
			continue
		}
		dataStart := streamAt + len("stream")
		if dataStart < len(raw) && (raw[dataStart] == '\n' || raw[dataStart] == '\r') {
			dataStart++
			if dataStart < len(raw) && raw[dataStart-1] == '\r' && raw[dataStart] == '\n' {
				dataStart++
			}
		}
		endAt := bytes.Index(lower[dataStart:], []byte("endstream"))
		if endAt < 0 {
			break
		}
		payload := raw[dataStart : dataStart+endAt]
		// 去掉尾部空白
		payload = bytes.TrimRight(payload, "\r\n\t ")
		plain, err := inflatePDFFlate(payload)
		if err == nil && len(plain) > 0 {
			out.WriteString(extractPDFLiterals(plain))
			out.WriteByte(' ')
			out.WriteString(extractPDFHexStrings(plain))
			out.WriteByte(' ')
		}
		searchFrom = dataStart + endAt + len("endstream")
	}
	return out.String()
}

func inflatePDFFlate(payload []byte) ([]byte, error) {
	// PDF Flate 通常是 zlib 包装；失败再试裸 flate。
	zr, err := zlib.NewReader(bytes.NewReader(payload))
	if err == nil {
		defer zr.Close()
		return io.ReadAll(io.LimitReader(zr, 2<<20))
	}
	fr := flate.NewReader(bytes.NewReader(payload))
	defer fr.Close()
	return io.ReadAll(io.LimitReader(fr, 2<<20))
}


// extractXLSX 从 xlsx（zip）抽出 sharedStrings 与工作表内联文本（条 39）。
func extractXLSX(raw []byte) string {
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return ""
	}
	var b strings.Builder
	for _, f := range zr.File {
		name := strings.ToLower(f.Name)
		if name != "xl/sharedstrings.xml" && !strings.HasPrefix(name, "xl/worksheets/sheet") {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			continue
		}
		data, _ := io.ReadAll(io.LimitReader(rc, 2<<20))
		_ = rc.Close()
		txt := string(data)
		txt = strings.ReplaceAll(txt, "</t>", " ")
		txt = strings.ReplaceAll(txt, "</v>", " ")
		txt = xmlTagRe.ReplaceAllString(txt, " ")
		b.WriteString(txt)
		b.WriteByte(' ')
	}
	return b.String()
}

// extractPPTX 从 pptx（zip）抽出幻灯片 a:t 文本（条 39）。
func extractPPTX(raw []byte) string {
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return ""
	}
	var b strings.Builder
	for _, f := range zr.File {
		name := strings.ToLower(f.Name)
		if !strings.HasPrefix(name, "ppt/slides/slide") || !strings.HasSuffix(name, ".xml") {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			continue
		}
		data, _ := io.ReadAll(io.LimitReader(rc, 2<<20))
		_ = rc.Close()
		txt := string(data)
		txt = strings.ReplaceAll(txt, "</a:t>", " ")
		txt = xmlTagRe.ReplaceAllString(txt, " ")
		b.WriteString(txt)
		b.WriteByte(' ')
	}
	return b.String()
}

var (
	pdfToTextOnce sync.Once
	pdfToTextBin  string
)

func ensurePDFToText() {
	pdfToTextOnce.Do(func() {
		for _, name := range []string{"pdftotext"} {
			if p, err := exec.LookPath(name); err == nil && p != "" {
				pdfToTextBin = p
				return
			}
		}
		// 常见 Homebrew 路径兜底（PATH 未含时）。
		for _, p := range []string{"/opt/homebrew/bin/pdftotext", "/usr/local/bin/pdftotext"} {
			if st, err := os.Stat(p); err == nil && !st.IsDir() {
				pdfToTextBin = p
				return
			}
		}
	})
}

// PDFToTextAvailable 本机是否找到 pdftotext（条 39 可选兜底）。
func PDFToTextAvailable() bool {
	ensurePDFToText()
	return pdfToTextBin != ""
}

// extractPDFViaPdftotext 有 pdftotext 时用其抽取；没有或失败返回空（行为不变）。
func extractPDFViaPdftotext(raw []byte) string {
	ensurePDFToText()
	if pdfToTextBin == "" || len(raw) == 0 {
		return ""
	}
	if len(raw) > 8<<20 {
		return ""
	}
	dir, err := os.MkdirTemp("", "mm-pdftotext-*")
	if err != nil {
		return ""
	}
	defer os.RemoveAll(dir)
	in := filepath.Join(dir, "in.pdf")
	out := filepath.Join(dir, "out.txt")
	if err := os.WriteFile(in, raw, 0o600); err != nil {
		return ""
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, pdfToTextBin, "-layout", "-enc", "UTF-8", in, out)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		return ""
	}
	b, err := os.ReadFile(out)
	if err != nil {
		return ""
	}
	return string(b)
}

