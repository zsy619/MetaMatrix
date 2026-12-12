package service

import (
	"encoding/json"
	"path"
	"strings"
)

// wikiMetaDoc 是 Outline / Wiki.js 导出元数据里的一篇文档（条 35）。
type wikiMetaDoc struct {
	ID       string
	Title    string
	ParentID string
	// RelPath 是 ZIP 内相对路径（用于匹配 md/html 文件）；可空。
	RelPath string
	// URLPath 是 Wiki.js 的页面 path（用 / 分段建文件夹）。
	URLPath string
}

// parseOutlineExportJSON 解析 Outline 备份/导出里的 outline.json（或同结构文档数组）。
// 只取 id/title/parentDocumentId/url/text 等常见字段；解析失败返回空切片。
func parseOutlineExportJSON(raw []byte) []wikiMetaDoc {
	raw = bytesTrimSpace(raw)
	if len(raw) == 0 {
		return nil
	}
	var root any
	if err := json.Unmarshal(raw, &root); err != nil {
		return nil
	}
	var docs []any
	switch v := root.(type) {
	case map[string]any:
		for _, key := range []string{"documents", "data", "items"} {
			if arr, ok := v[key].([]any); ok {
				docs = arr
				break
			}
		}
		if docs == nil {
			// 单篇对象
			docs = []any{v}
		}
	case []any:
		docs = v
	default:
		return nil
	}
	out := make([]wikiMetaDoc, 0, len(docs))
	for _, item := range docs {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		id := wikiString(m, "id", "documentId", "uuid")
		title := wikiString(m, "title", "name")
		parent := wikiString(m, "parentDocumentId", "parentId", "parent")
		rel := wikiString(m, "url", "urlId", "slug", "path")
		if title == "" && rel == "" {
			continue
		}
		if title == "" {
			title = rel
		}
		out = append(out, wikiMetaDoc{ID: id, Title: title, ParentID: parent, RelPath: rel})
	}
	return out
}

// parseWikiJSPagesJSON 解析 Wiki.js pages.json：支持数组或 {pages:[...]}。
func parseWikiJSPagesJSON(raw []byte) []wikiMetaDoc {
	raw = bytesTrimSpace(raw)
	if len(raw) == 0 {
		return nil
	}
	var root any
	if err := json.Unmarshal(raw, &root); err != nil {
		return nil
	}
	var docs []any
	switch v := root.(type) {
	case map[string]any:
		for _, key := range []string{"pages", "data", "results"} {
			if arr, ok := v[key].([]any); ok {
				docs = arr
				break
			}
		}
	case []any:
		docs = v
	}
	if docs == nil {
		return nil
	}
	out := make([]wikiMetaDoc, 0, len(docs))
	for _, item := range docs {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		title := wikiString(m, "title", "name")
		urlPath := wikiString(m, "path", "localePath", "url")
		rel := wikiString(m, "contentPath", "file", "filename")
		id := wikiString(m, "id", "hash", "pageId")
		if title == "" && urlPath == "" {
			continue
		}
		if title == "" {
			title = urlPath
		}
		out = append(out, wikiMetaDoc{ID: id, Title: title, URLPath: strings.Trim(urlPath, "/"), RelPath: rel})
	}
	return out
}

func wikiString(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if v, ok := m[k]; ok && v != nil {
			switch t := v.(type) {
			case string:
				if s := strings.TrimSpace(t); s != "" && s != "null" {
					return s
				}
			case float64:
				// json numbers as id — ignore
			}
		}
	}
	return ""
}

func bytesTrimSpace(b []byte) []byte {
	return []byte(strings.TrimSpace(string(b)))
}

// wikiFolderPathFromURL 把 Wiki.js path（a/b/c）转成文件夹段（不含末级页面名时由调用方决定）。
func wikiFolderSegments(urlPath string) []string {
	urlPath = strings.Trim(strings.ReplaceAll(urlPath, "\\", "/"), "/")
	if urlPath == "" {
		return nil
	}
	parts := strings.Split(urlPath, "/")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" || p == "." || p == ".." {
			continue
		}
		out = append(out, p)
	}
	return out
}

// matchWikiMetaToZipPath 用元数据里的 rel/url 去对齐 ZIP 内的 md/html 路径。
func matchWikiMetaToZipPath(meta wikiMetaDoc, zipPath string) bool {
	base := strings.ToLower(path.Base(zipPath))
	stem := strings.TrimSuffix(base, path.Ext(base))
	cands := []string{
		strings.ToLower(strings.TrimSpace(meta.RelPath)),
		strings.ToLower(path.Base(strings.TrimSpace(meta.RelPath))),
		strings.ToLower(strings.TrimSpace(meta.URLPath)),
		strings.ToLower(path.Base(strings.TrimSpace(meta.URLPath))),
		strings.ToLower(strings.TrimSpace(meta.Title)),
	}
	for _, c := range cands {
		if c == "" {
			continue
		}
		c = strings.TrimSuffix(c, path.Ext(c))
		if c == stem || strings.Contains(strings.ToLower(zipPath), c) {
			return true
		}
	}
	return false
}
