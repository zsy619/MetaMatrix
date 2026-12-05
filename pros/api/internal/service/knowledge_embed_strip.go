package service

import (
	"encoding/json"
	"html"
	"strings"
)

// 分享链路的内嵌表格行数据剥离（清单 v5 #34 Stage 1）。
//
// 背景：正文里的「内嵌多维表格块」（databaseBlock）把**行数据**直接写进 HTML 的
// `data-sheet` 属性里，`data-synced-fp` 指纹里也含行内容。
// 分享页虽然只渲染字段结构，但任何人拿到响应体就能把行数据抠出来。
//
// 与 `stripReusableAttrs` 同一策略：只在「禁止复制 + 非可编辑角色」时剥离。
// 字段结构（fields）与标题保留，行数据（rows）与行指纹（syncedFp）去掉，
// 并打上 `data-rows-hidden="1"`，前端据此显示「数据未随分享提供」的占位。
//
// 残留风险：正文文本仍在响应体里；真正的防线是限流 + 导出拦截 + 水印。
// 行级权限本身（Stage 2）需要关联块改为渲染时实时取数，本条不覆盖。

const embeddedRowsHiddenAttr = "data-rows-hidden"

// decodeJSONObject 用 UseNumber 解析对象，保留数字字面量（避免 1000000 被写成 1e+06）。
func decodeJSONObject(raw []byte) (map[string]any, bool) {
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	dec.UseNumber()
	var obj map[string]any
	if err := dec.Decode(&obj); err != nil {
		return nil, false
	}
	return obj, true
}

// StripEmbeddedRows 剥掉正文里内嵌表格块的行数据。
//
// 返回剥离后的 HTML 与被处理的块数量。无法解析的块原样保留（宁可少剥也不破坏正文）。
func StripEmbeddedRows(input string) (string, int) {
	if !strings.Contains(input, "database-block") && !strings.Contains(input, "databaseBlock") {
		return input, 0
	}
	out := input
	count := 0
	searchFrom := 0
	// 属性值里可能带 `>`，不能用 `[^>]*` 定位标签结尾，改为逐字符扫描。
	for searchFrom < len(out) {
		idx := nextEmbeddedBlock(out[searchFrom:])
		if idx < 0 {
			break
		}
		idx += searchFrom
		start := strings.LastIndex(out[:idx], "<")
		if start < 0 {
			break
		}
		end := tagEnd(out, start)
		if end < 0 {
			break
		}
		tag := out[start:end]
		stripped, ok := stripEmbeddedTag(tag)
		if !ok {
			// 解析不了就跳过这个标签，继续找后面的块（避免死循环）。
			searchFrom = end
			continue
		}
		out = out[:start] + stripped + out[end:]
		count++
		searchFrom = start + len(stripped)
	}
	return out, count
}

// nextEmbeddedBlock 找下一个内嵌表格块标记的位置。
func nextEmbeddedBlock(htmlText string) int {
	markers := []string{`data-type="database-block"`, `data-type='database-block'`, `data-type="databaseBlock"`}
	best := -1
	for _, marker := range markers {
		idx := strings.Index(htmlText, marker)
		if idx >= 0 && (best < 0 || idx < best) {
			best = idx
		}
	}
	return best
}

// tagEnd 找标签的 `>` 位置，跳过引号里的内容。找不到返回 -1。
func tagEnd(text string, start int) int {
	var quote byte
	for i := start; i < len(text); i++ {
		c := text[i]
		switch {
		case quote != 0:
			if c == quote {
				quote = 0
			}
		case c == '"' || c == '\'':
			quote = c
		case c == '>':
			return i + 1
		}
	}
	return -1
}

// stripEmbeddedTag 处理单个内嵌表格标签：去掉行数据与行指纹，打上隐藏标记。
func stripEmbeddedTag(tag string) (string, bool) {
	value, ok := attrValue(tag, "data-sheet")
	if !ok {
		return tag, false
	}
	raw := html.UnescapeString(value)
	payload, ok := decodeJSONObject([]byte(raw))
	if !ok {
		return tag, false
	}
	sheet, ok := payload["sheet"].(map[string]any)
	if !ok {
		return tag, false
	}
	// 只删行数据，其余字段结构、视图配置一律保留。
	delete(sheet, "rows")
	encoded, err := json.Marshal(payload)
	if err != nil {
		return tag, false
	}
	next := replaceAttr(tag, "data-sheet", escapeAttr(string(encoded)))
	// 指纹里含行内容，整体去掉（同步状态会退化为「未知」，分享页不参与同步）。
	next = removeAttr(next, "data-synced-fp")
	if !strings.Contains(next, embeddedRowsHiddenAttr+"=") {
		next = strings.TrimSuffix(next, ">") + ` ` + embeddedRowsHiddenAttr + `="1">`
	}
	return next, true
}

// attrValue 取属性值（支持双引号、单引号和无引号）。
func attrValue(tag, name string) (string, bool) {
	idx := strings.Index(tag, name+"=")
	if idx < 0 {
		return "", false
	}
	rest := tag[idx+len(name)+1:]
	if rest == "" {
		return "", false
	}
	switch rest[0] {
	case '"':
		end := strings.Index(rest[1:], `"`)
		if end < 0 {
			return "", false
		}
		return rest[1 : 1+end], true
	case '\'':
		end := strings.Index(rest[1:], `'`)
		if end < 0 {
			return "", false
		}
		return rest[1 : 1+end], true
	default:
		end := strings.IndexAny(rest, " \t\n\r>")
		if end < 0 {
			return rest, true
		}
		return rest[:end], true
	}
}

// replaceAttr 替换同名属性值（属性不存在时不动）。
func replaceAttr(tag, name, value string) string {
	idx := strings.Index(tag, name+"=")
	if idx < 0 {
		return tag
	}
	rest := tag[idx+len(name)+1:]
	if rest == "" {
		return tag
	}
	switch rest[0] {
	case '"':
		end := strings.Index(rest[1:], `"`)
		if end < 0 {
			return tag
		}
		return tag[:idx] + name + `="` + value + `"` + rest[2+end:]
	case '\'':
		end := strings.Index(rest[1:], `'`)
		if end < 0 {
			return tag
		}
		return tag[:idx] + name + `='` + value + `'` + rest[2+end:]
	default:
		end := strings.IndexAny(rest, " \t\n\r>")
		if end < 0 {
			return tag[:idx] + name + `="` + value + `"`
		}
		return tag[:idx] + name + `="` + value + `"` + rest[end:]
	}
}

// removeAttr 去掉整个属性（含前导空白）。
func removeAttr(tag, name string) string {
	idx := strings.Index(tag, name+"=")
	if idx < 0 {
		return tag
	}
	start := idx
	for start > 0 && (tag[start-1] == ' ' || tag[start-1] == '\t' || tag[start-1] == '\n' || tag[start-1] == '\r') {
		start--
	}
	rest := tag[idx+len(name)+1:]
	end := idx + len(name) + 1
	if rest != "" {
		switch rest[0] {
		case '"':
			// 收尾引号的下标是 idx+len(name)+2+e，再往后一位才是属性结束位置。
			if e := strings.Index(rest[1:], `"`); e >= 0 {
				end = idx + len(name) + 3 + e
			}
		case '\'':
			if e := strings.Index(rest[1:], `'`); e >= 0 {
				end = idx + len(name) + 3 + e
			}
		default:
			if e := strings.IndexAny(rest, " \t\n\r>"); e >= 0 {
				end = idx + len(name) + 1 + e
			}
		}
	}
	return tag[:start] + tag[end:]
}

// escapeAttr 属性值转义（与浏览器序列化一致的双引号写法）。
func escapeAttr(value string) string {
	replacer := strings.NewReplacer(
		"&", "&amp;",
		"<", "&lt;",
		">", "&gt;",
		`"`, "&quot;",
	)
	return replacer.Replace(value)
}
