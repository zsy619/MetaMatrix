package service

import (
	"regexp"
)

// 条 32：静态站导出时改写正文里的 /media/{uuid}（src/href 与 CSS url()）。
var (
	staticSiteMediaAttrRe = regexp.MustCompile(`(?i)((?:src|href)=["'])(/media/([0-9a-fA-F-]{36})(?:\?[^"']*)?)(["'])`)
	staticSiteMediaURLRe  = regexp.MustCompile(`(?i)(url\(\s*["']?)(/media/([0-9a-fA-F-]{36})(?:\?[^"')\s]*)?)(["']?\s*\))`)
)

// rewriteStaticSiteMediaRefs 把 HTML 中的 /media/{id} 换成 resolve(id) 返回的相对路径。
// resolve 返回 ("", false) 时保留原链接。
func rewriteStaticSiteMediaRefs(html string, resolve func(assetID string) (rel string, ok bool)) string {
	if html == "" || resolve == nil {
		return html
	}
	rewrite := func(re *regexp.Regexp, s string) string {
		return re.ReplaceAllStringFunc(s, func(m string) string {
			sub := re.FindStringSubmatch(m)
			if len(sub) < 5 {
				return m
			}
			rel, ok := resolve(sub[3])
			if !ok || rel == "" {
				return m
			}
			return sub[1] + rel + sub[4]
		})
	}
	out := rewrite(staticSiteMediaAttrRe, html)
	out = rewrite(staticSiteMediaURLRe, out)
	return out
}

// collectStaticSiteMediaIDs 收集正文里出现的 media uuid（src/href 与 url()）。
func collectStaticSiteMediaIDs(html string) []string {
	seen := map[string]struct{}{}
	var out []string
	add := func(re *regexp.Regexp) {
		for _, sub := range re.FindAllStringSubmatch(html, -1) {
			if len(sub) < 4 {
				continue
			}
			id := sub[3]
			if _, ok := seen[id]; ok {
				continue
			}
			seen[id] = struct{}{}
			out = append(out, id)
		}
	}
	add(staticSiteMediaAttrRe)
	add(staticSiteMediaURLRe)
	return out
}
