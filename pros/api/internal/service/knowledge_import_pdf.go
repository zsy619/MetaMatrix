package service

// PDF 文本抽取：纯标准库实现，不引入第三方依赖。
//
// 支持范围：未加密的文本型 PDF（FlateDecode / ASCIIHex / ASCII85 流，
// Tj / TJ / ' / " 取字，ToUnicode CMap 还原中文）。
// 扫描件（整页图片）抽不出文字，会明确报错，让人改成「按文件导入」。

import (
	"bytes"
	"compress/zlib"
	"encoding/hex"
	"io"
	"regexp"
	"strconv"
	"strings"
)

const maxPdfPages = 500

// pdfObject 是 PDF 里的一个间接对象。
type pdfObject struct {
	num    int
	dict   string
	stream []byte
}

var pdfObjRe = regexp.MustCompile(`(?s)(\d+)\s+(\d+)\s+obj\b`)

// pdfToHTML 把 PDF 抽成 HTML：按页分节，段落成 <p>。
func pdfToHTML(data []byte) (string, error) {
	if !bytes.HasPrefix(bytes.TrimSpace(data), []byte("%PDF")) {
		return "", ErrValidation
	}
	objects := parsePDFObjects(data)
	if len(objects) == 0 {
		return "", ErrValidation
	}
	pages := pdfPages(objects)
	if len(pages) == 0 {
		return "", ErrValidation
	}
	var b strings.Builder
	for i, page := range pages {
		if i >= maxPdfPages {
			break
		}
		content := pdfPageContent(objects, page)
		if len(content) == 0 {
			continue
		}
		fonts := pdfPageFonts(objects, page)
		lines := pdfExtractLines(content, fonts)
		if len(lines) == 0 {
			continue
		}
		b.WriteString("<h2>第 " + strconv.Itoa(i+1) + " 页</h2>")
		for _, para := range pdfParagraphs(lines) {
			b.WriteString("<p>" + escapeHTML(para) + "</p>")
		}
	}
	if b.Len() == 0 {
		return "", ErrValidation
	}
	return b.String(), nil
}

// parsePDFObjects 扫出所有 `N G obj ... endobj`，按对象号索引。
func parsePDFObjects(data []byte) map[int]*pdfObject {
	objects := map[int]*pdfObject{}
	locs := pdfObjRe.FindAllSubmatchIndex(data, -1)
	for i, loc := range locs {
		num, err := strconv.Atoi(string(data[loc[2]:loc[3]]))
		if err != nil {
			continue
		}
		start := loc[1]
		end := len(data)
		if i+1 < len(locs) {
			end = locs[i+1][0]
		}
		chunk := data[start:end]
		if idx := bytes.Index(chunk, []byte("endobj")); idx >= 0 {
			chunk = chunk[:idx]
		}
		obj := &pdfObject{num: num}
		if sIdx := bytes.Index(chunk, []byte("stream")); sIdx >= 0 {
			obj.dict = string(chunk[:sIdx])
			body := chunk[sIdx+len("stream"):]
			body = bytes.TrimPrefix(body, []byte("\r\n"))
			body = bytes.TrimPrefix(body, []byte("\n"))
			if eIdx := bytes.Index(body, []byte("endstream")); eIdx >= 0 {
				body = body[:eIdx]
			}
			obj.stream = body
		} else {
			obj.dict = string(chunk)
		}
		objects[num] = obj
	}
	return objects
}

// pdfPages 按对象里的 /Type /Page 找出页面（不含 /Pages 节点）。
func pdfPages(objects map[int]*pdfObject) []*pdfObject {
	pages := []*pdfObject{}
	for num := range objects {
		obj := objects[num]
		if !strings.Contains(obj.dict, "/Page") {
			continue
		}
		if strings.Contains(obj.dict, "/Pages") {
			continue
		}
		pages = append(pages, obj)
	}
	for i := 1; i < len(pages); i++ {
		for j := i; j > 0 && pages[j-1].num > pages[j].num; j-- {
			pages[j-1], pages[j] = pages[j], pages[j-1]
		}
	}
	return pages
}

// pdfPageContent 取页面内容流（/Contents 可以是单引用或引用数组）。
func pdfPageContent(objects map[int]*pdfObject, page *pdfObject) []byte {
	raw := pdfDictValue(page.dict, "/Contents")
	if raw == "" {
		return nil
	}
	var out []byte
	for _, ref := range pdfRefs(raw) {
		obj, ok := objects[ref]
		if !ok {
			continue
		}
		decoded, err := pdfDecodeStream(obj)
		if err != nil {
			continue
		}
		out = append(out, decoded...)
		out = append(out, '\n')
	}
	return out
}

// pdfPageFonts 取页面字体表：资源名 → ToUnicode 映射。
func pdfPageFonts(objects map[int]*pdfObject, page *pdfObject) map[string]map[int]rune {
	fonts := map[string]map[int]rune{}
	resRaw := pdfDictValue(page.dict, "/Resources")
	fontRaw := ""
	if strings.HasPrefix(resRaw, "<<") {
		fontRaw = pdfDictValue(resRaw, "/Font")
	} else if ref := pdfFirstRef(resRaw); ref > 0 {
		if res, ok := objects[ref]; ok {
			fontRaw = pdfDictValue(res.dict, "/Font")
		}
	}
	if fontRaw == "" {
		return fonts
	}
	for name, ref := range pdfDictEntries(fontRaw) {
		font, ok := objects[ref]
		if !ok {
			continue
		}
		tuRef := pdfFirstRef(pdfDictValue(font.dict, "/ToUnicode"))
		if tuRef <= 0 {
			continue
		}
		tu, ok := objects[tuRef]
		if !ok {
			continue
		}
		decoded, err := pdfDecodeStream(tu)
		if err != nil {
			continue
		}
		fonts[name] = pdfParseToUnicode(decoded)
	}
	return fonts
}

// pdfDecodeStream 按 /Filter 解码流数据。
func pdfDecodeStream(obj *pdfObject) ([]byte, error) {
	data := obj.stream
	filter := pdfDictValue(obj.dict, "/Filter")
	switch {
	case strings.Contains(filter, "/FlateDecode"):
		out, err := pdfInflate(data)
		if err != nil {
			return nil, ErrValidation
		}
		return out, nil
	case strings.Contains(filter, "/ASCIIHexDecode"):
		clean := strings.Map(func(r rune) rune {
			if r == '>' {
				return -1
			}
			return r
		}, string(data))
		clean = strings.TrimSpace(clean)
		if len(clean)%2 == 1 {
			clean += "0"
		}
		out, err := hex.DecodeString(clean)
		if err != nil {
			return nil, ErrValidation
		}
		return out, nil
	case strings.Contains(filter, "/ASCII85Decode"):
		out, err := io.ReadAll(newASCII85Reader(data))
		if err != nil {
			return nil, ErrValidation
		}
		return out, nil
	case filter == "":
		return data, nil
	default:
		// DCTDecode / JPXDecode / LZWDecode：图片与未知编码不解析。
		return nil, ErrValidation
	}
}

// pdfInflate 解 zlib 流；少数生成器写的是裸 deflate，兜底再试一次。
func pdfInflate(data []byte) ([]byte, error) {
	reader, err := zlib.NewReader(bytes.NewReader(data))
	if err == nil {
		defer reader.Close()
		return io.ReadAll(io.LimitReader(reader, maxImportBytes))
	}
	if len(data) > 2 {
		reader2, err2 := zlib.NewReader(bytes.NewReader(data[2:]))
		if err2 == nil {
			defer reader2.Close()
			return io.ReadAll(io.LimitReader(reader2, maxImportBytes))
		}
	}
	return nil, ErrValidation
}

// ascii85Reader 是 ASCII85 解码器（PDF 里以 ~> 结束）。
type ascii85Reader struct {
	data  []byte
	pos   int
	group [5]byte
	count int
	out   []byte
	done  bool
}

func newASCII85Reader(data []byte) *ascii85Reader {
	return &ascii85Reader{data: data}
}

func (r *ascii85Reader) Read(p []byte) (int, error) {
	for len(r.out) == 0 && !r.done {
		if r.pos >= len(r.data) {
			r.done = true
			break
		}
		ch := r.data[r.pos]
		r.pos++
		switch {
		case ch == '~':
			r.done = true
		case ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t':
			continue
		case ch == 'z' && r.count == 0:
			r.out = append(r.out, 0, 0, 0, 0)
		default:
			r.group[r.count] = ch
			r.count++
			if r.count == 5 {
				r.out = append(r.out, ascii85Group(r.group[:])...)
				r.count = 0
			}
		}
	}
	if len(r.out) == 0 {
		return 0, io.EOF
	}
	n := copy(p, r.out)
	r.out = r.out[n:]
	return n, nil
}

func ascii85Group(group []byte) []byte {
	var value uint32
	for _, ch := range group {
		value = value*85 + uint32(ch-'!')
	}
	return []byte{
		byte(value >> 24),
		byte(value >> 16),
		byte(value >> 8),
		byte(value),
	}
}

// pdfParseToUnicode 解析 ToUnicode CMap 的 bfchar / bfrange 段。
func pdfParseToUnicode(data []byte) map[int]rune {
	out := map[int]rune{}
	text := string(data)
	for _, block := range strings.Split(text, "beginbfchar") {
		if !strings.Contains(block, "endbfchar") {
			continue
		}
		for _, line := range strings.Split(strings.Split(block, "endbfchar")[0], "\n") {
			fields := strings.Fields(line)
			if len(fields) < 2 {
				continue
			}
			code, err := strconv.ParseInt(strings.TrimPrefix(fields[0], "<"), 16, 32)
			if err != nil {
				continue
			}
			value, err := parseUTF16Hex(fields[1])
			if err != nil {
				continue
			}
			out[int(code)] = value
		}
	}
	for _, block := range strings.Split(text, "beginbfrange") {
		if !strings.Contains(block, "endbfrange") {
			continue
		}
		for _, line := range strings.Split(strings.Split(block, "endbfrange")[0], "\n") {
			fields := strings.Fields(line)
			if len(fields) < 3 {
				continue
			}
			low, err := strconv.ParseInt(strings.TrimPrefix(fields[0], "<"), 16, 32)
			if err != nil {
				continue
			}
			high, err := strconv.ParseInt(strings.TrimPrefix(fields[1], "<"), 16, 32)
			if err != nil {
				continue
			}
			if high-low > 65535 {
				continue
			}
			if strings.HasPrefix(fields[2], "[") {
				items := strings.Trim(fields[2], "[]")
				for i, part := range strings.Fields(items) {
					value, err := parseUTF16Hex(part)
					if err != nil {
						continue
					}
					out[int(low)+i] = value
				}
				continue
			}
			base, err := parseUTF16Hex(fields[2])
			if err != nil {
				continue
			}
			for code := low; code <= high; code++ {
				out[int(code)] = base + rune(code-low)
			}
		}
	}
	return out
}

// parseUTF16Hex 解析 <XXXX> 或 <XXXXYYYY> 形式的 UTF-16BE 码点。
func parseUTF16Hex(field string) (rune, error) {
	raw := strings.TrimSuffix(strings.TrimPrefix(field, "<"), ">")
	if raw == "" || len(raw)%4 != 0 {
		return 0, ErrValidation
	}
	var units []uint16
	for i := 0; i+4 <= len(raw); i += 4 {
		value, err := strconv.ParseUint(raw[i:i+4], 16, 16)
		if err != nil {
			return 0, ErrValidation
		}
		units = append(units, uint16(value))
	}
	return utf16BEToRune(units), nil
}

func utf16BEToRune(units []uint16) rune {
	if len(units) == 0 {
		return 0
	}
	if len(units) == 1 {
		return rune(units[0])
	}
	high := rune(units[0])
	low := rune(units[1])
	if high >= 0xD800 && high <= 0xDBFF && low >= 0xDC00 && low <= 0xDFFF {
		return ((high - 0xD800) << 10) + (low - 0xDC00) + 0x10000
	}
	return high
}

// pdfExtractLines 从内容流里抽文本行。
func pdfExtractLines(content []byte, fonts map[string]map[int]rune) []string {
	lines := []string{}
	current := strings.Builder{}
	flush := func() {
		lines = append(lines, strings.TrimRight(current.String(), " \t"))
		current.Reset()
	}
	pos := 0
	var pending []byte
	currentFont := ""
	for pos < len(content) {
		ch := content[pos]
		switch {
		case ch == '(':
			str, next := readPDFString(content, pos)
			pending = str
			pos = next
		case ch == '<' && pos+1 < len(content) && content[pos+1] != '<':
			end := bytes.IndexByte(content[pos:], '>')
			if end < 0 {
				pos = len(content)
				continue
			}
			pending = pdfHexString(content[pos+1 : pos+end])
			pos += end + 1
		case ch == '[':
			pos++
			for pos < len(content) && content[pos] != ']' {
				if content[pos] == '(' {
					str, next := readPDFString(content, pos)
					pending = append(pending, str...)
					pos = next
					continue
				}
				if content[pos] == '<' && pos+1 < len(content) && content[pos+1] != '<' {
					end := bytes.IndexByte(content[pos:], '>')
					if end < 0 {
						pos = len(content)
						break
					}
					pending = append(pending, pdfHexString(content[pos+1:pos+end])...)
					pos += end + 1
					continue
				}
				pos++
			}
			pos++
		case ch == ']':
			pos++
		default:
			start := pos
			for pos < len(content) && !isPDFDelimiter(content[pos]) {
				pos++
			}
			token := string(content[start:pos])
			if token == "" {
				// 遇到 << 之类的分隔符，必须推进，否则会死循环。
				pos++
				continue
			}
			switch token {
			case "Tf":
				currentFont = lastPDFName(pending)
				pending = nil
			case "Tj":
				current.WriteString(decodePDFText(pending, fonts[currentFont]))
				pending = nil
			case "'", "\"\"":
				current.WriteString(decodePDFText(pending, fonts[currentFont]))
				pending = nil
				flush()
			case "TJ":
				current.WriteString(decodePDFText(pending, fonts[currentFont]))
				pending = nil
			case "Td", "TD", "T*":
				pending = nil
				flush()
			case "ET":
				pending = nil
				flush()
			case "BT":
				pending = nil
			default:
				pending = nil
			}
		}
	}
	if strings.TrimSpace(current.String()) != "" {
		flush()
	}
	out := make([]string, 0, len(lines))
	for _, line := range lines {
		if strings.TrimSpace(line) == "" {
			continue
		}
		out = append(out, line)
	}
	return out
}

// pdfHexString 解析 PDF 十六进制串（忽略空白，奇数位补 0）。
func pdfHexString(raw []byte) []byte {
	text := strings.Map(func(r rune) rune {
		if r == ' ' || r == '\n' || r == '\r' || r == '\t' {
			return -1
		}
		return r
	}, string(raw))
	if len(text)%2 == 1 {
		text += "0"
	}
	decoded, err := hex.DecodeString(text)
	if err != nil {
		return nil
	}
	return decoded
}

func isPDFDelimiter(ch byte) bool {
	switch ch {
	case ' ', '\n', '\r', '\t', '(', ')', '<', '>', '[', ']', '{', '}', '/', '%':
		return true
	}
	return false
}

// readPDFString 读一个 (…) 字符串，正确处理转义与八进制。
func readPDFString(data []byte, start int) ([]byte, int) {
	out := []byte{}
	depth := 0
	pos := start
	for pos < len(data) {
		ch := data[pos]
		switch ch {
		case '\\':
			pos++
			if pos >= len(data) {
				return out, pos
			}
			esc := data[pos]
			switch esc {
			case 'n':
				out = append(out, '\n')
			case 'r':
				out = append(out, '\r')
			case 't':
				out = append(out, '\t')
			case 'b':
				out = append(out, '\b')
			case 'f':
				out = append(out, '\f')
			case '(', ')', '\\':
				out = append(out, esc)
			case '\r':
				// 续行
			case '\n':
			case '0', '1', '2', '3', '4', '5', '6', '7':
				value := int(esc - '0')
				for i := 0; i < 2 && pos+1 < len(data) && data[pos+1] >= '0' && data[pos+1] <= '7'; i++ {
					pos++
					value = value*8 + int(data[pos]-'0')
				}
				out = append(out, byte(value))
			default:
				out = append(out, esc)
			}
			pos++
		case '(':
			depth++
			if depth > 1 {
				out = append(out, ch)
			}
			pos++
		case ')':
			depth--
			pos++
			if depth == 0 {
				return out, pos
			}
			out = append(out, ch)
		default:
			if depth > 0 {
				out = append(out, ch)
			}
			pos++
		}
	}
	return out, pos
}

// lastPDFName 取字节串末尾的 /Name（Tf 操作符的字体名）。
func lastPDFName(raw []byte) string {
	text := string(raw)
	idx := strings.LastIndex(text, "/")
	if idx < 0 {
		return ""
	}
	return text[idx+1:]
}

// decodePDFText 用字体的 ToUnicode 表把字节解码成文字；没有映射时按 Latin-1 兜底。
func decodePDFText(raw []byte, table map[int]rune) string {
	if len(raw) == 0 {
		return ""
	}
	if len(table) == 0 {
		var b strings.Builder
		for _, ch := range raw {
			b.WriteRune(rune(ch))
		}
		return b.String()
	}
	var b strings.Builder
	for i := 0; i < len(raw); {
		code := int(raw[i])
		size := 1
		if code >= 0x80 && i+1 < len(raw) {
			code = code<<8 | int(raw[i+1])
			size = 2
		}
		if r, ok := table[code]; ok {
			b.WriteRune(r)
		} else if r, ok := table[int(raw[i])]; ok {
			b.WriteRune(r)
		} else {
			b.WriteByte(raw[i])
		}
		i += size
	}
	return b.String()
}

// pdfParagraphs 把行合并成段落：上一行没有结尾标点时视为续行。
func pdfParagraphs(lines []string) []string {
	out := []string{}
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if len(out) == 0 {
			out = append(out, trimmed)
			continue
		}
		last := out[len(out)-1]
		if strings.HasSuffix(last, "。") || strings.HasSuffix(last, "！") || strings.HasSuffix(last, "？") ||
			strings.HasSuffix(last, ".") || strings.HasSuffix(last, "!") || strings.HasSuffix(last, "?") {
			out = append(out, trimmed)
			continue
		}
		out[len(out)-1] = last + " " + trimmed
	}
	return out
}

// —— 字典取值小工具 ——

// pdfDictValue 取字典里的 /Key 值（支持嵌套字典与引用）。
func pdfDictValue(dict, key string) string {
	idx := strings.Index(dict, key)
	if idx < 0 {
		return ""
	}
	rest := strings.TrimSpace(dict[idx+len(key):])
	if rest == "" {
		return ""
	}
	switch rest[0] {
	case '<':
		if strings.HasPrefix(rest, "<<") {
			return pdfBalanced(rest, '<', '>')
		}
		end := strings.Index(rest, ">")
		if end < 0 {
			return ""
		}
		return rest[:end+1]
	case '[':
		return pdfBalanced(rest, '[', ']')
	case '/':
		end := 0
		for end < len(rest) && !isPDFDelimiter(rest[end]) {
			end++
		}
		return rest[:end]
	default:
		// 引用形如 `12 0 R`，最多取三个 token。
		fields := strings.Fields(rest)
		count := 0
		for count < len(fields) && count < 3 && !strings.HasPrefix(fields[count], ">>") {
			count++
		}
		if count == 0 {
			return ""
		}
		return strings.Join(fields[:count], " ")
	}
}

// pdfBalanced 取配对括号内的内容。
func pdfBalanced(text string, open, close byte) string {
	depth := 0
	for i := 0; i < len(text); i++ {
		if text[i] == open {
			depth++
			continue
		}
		if text[i] == close {
			depth--
			if depth == 0 {
				return text[:i+1]
			}
		}
	}
	return text
}

// pdfRefs 取 `N 0 R` 形式的引用号。
func pdfRefs(raw string) []int {
	out := []int{}
	cleaned := strings.NewReplacer("[", " ", "]", " ").Replace(raw)
	fields := strings.Fields(cleaned)
	for i := 0; i+2 < len(fields); i++ {
		num, err := strconv.Atoi(fields[i])
		if err != nil {
			continue
		}
		if fields[i+2] == "R" {
			out = append(out, num)
		}
	}
	return out
}

// pdfFirstRef 取第一个引用号，没有则返回 0。
func pdfFirstRef(raw string) int {
	refs := pdfRefs(raw)
	if len(refs) == 0 {
		return 0
	}
	return refs[0]
}

// pdfDictEntries 解析 `<< /F1 12 0 R /F2 13 0 R >>` 形式的条目。
func pdfDictEntries(raw string) map[string]int {
	out := map[string]int{}
	fields := strings.Fields(raw)
	for i := 0; i+3 < len(fields); i++ {
		if !strings.HasPrefix(fields[i], "/") {
			continue
		}
		num, err := strconv.Atoi(fields[i+1])
		if err != nil {
			continue
		}
		if fields[i+3] == "R" {
			out[strings.TrimPrefix(fields[i], "/")] = num
			i += 3
		}
	}
	return out
}
