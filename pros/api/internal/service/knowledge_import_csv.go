package service

// CSV / TSV 导入：按分隔符解析成 HTML 表格，兼容 UTF-8 与 GBK 编码。

import (
	"bytes"
	"encoding/csv"
	"strings"

	"golang.org/x/text/encoding/simplifiedchinese"
)

// csvToHTML 把 CSV / TSV 转成 HTML 表格。
func csvToHTML(data []byte, delimiter rune) (string, error) {
	text := decodeImportText(data)
	if strings.TrimSpace(text) == "" {
		return "", ErrValidation
	}
	reader := csv.NewReader(strings.NewReader(text))
	reader.FieldsPerRecord = -1
	reader.LazyQuotes = true
	reader.TrimLeadingSpace = true
	if delimiter != 0 {
		reader.Comma = delimiter
	} else {
		reader.Comma = detectCSVDelimiter(text)
	}
	records, err := reader.ReadAll()
	if err != nil {
		return "", ErrValidation
	}
	if len(records) == 0 {
		return "", ErrValidation
	}
	var b strings.Builder
	b.WriteString("<table><tbody>")
	for i, record := range records {
		if i >= maxImportRows {
			break
		}
		b.WriteString("<tr>")
		for _, cell := range record {
			tag := "td"
			if i == 0 {
				tag = "th"
			}
			b.WriteString("<" + tag + ">" + escapeHTML(strings.TrimSpace(cell)) + "</" + tag + ">")
		}
		b.WriteString("</tr>")
	}
	b.WriteString("</tbody></table>")
	return b.String(), nil
}

// detectCSVDelimiter 按出现频次猜分隔符：逗号、制表符或分号。
func detectCSVDelimiter(text string) rune {
	firstLine := text
	if idx := strings.IndexAny(firstLine, "\r\n"); idx >= 0 {
		firstLine = firstLine[:idx]
	}
	counts := map[rune]int{',': strings.Count(firstLine, ","), '\t': strings.Count(firstLine, "\t"), ';': strings.Count(firstLine, ";")}
	best := ','
	bestCount := counts[',']
	for _, delim := range []rune{'\t', ';'} {
		if counts[delim] > bestCount {
			best = delim
			bestCount = counts[delim]
		}
	}
	return best
}

// decodeImportText 文本解码：优先 UTF-8（含 BOM），否则按 GBK 读。
func decodeImportText(data []byte) string {
	trimmed := bytes.TrimPrefix(data, []byte{0xEF, 0xBB, 0xBF})
	if bytes.Contains(trimmed, []byte{0x00}) {
		// UTF-16 之类的二进制内容不按文本处理。
		return ""
	}
	utf8Text := string(trimmed)
	if !strings.ContainsRune(utf8Text, '\uFFFD') {
		return utf8Text
	}
	decoded, err := simplifiedchinese.GB18030.NewDecoder().Bytes(trimmed)
	if err != nil {
		return utf8Text
	}
	return string(decoded)
}
