package service

// 链接卡片预览（清单 v5 #81 收口）。
//
// 链接卡片要显示网页标题（以及一张封面图）。这段能力原先放在**浏览器端**：
// 前端直接 fetch 用户填的地址。问题有三个：
//
//  1. 浏览器会去访问内网地址（http://192.168.1.1/、http://127.0.0.1:3000/），
//     相当于用阅读者的机器探测他所在的内网；
//  2. 读者 IP 暴露给第三方站点；
//  3. 服务端没有统一的抓取守卫（netguard），一旦以后把抓取搬到服务端就会直接
//     变成 SSRF 入口。
//
// 所以改成：服务端抓（走 netguard.SafeHTTPClient，内网 / 元数据地址一律拒绝），
// 标题回传前端，封面图则**转存**到附件库再回传本地路径——文档里不留第三方外链。

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"

	"metamatrix/api/internal/netguard"
)

const (
	// 抓网页的超时。
	linkPreviewTimeout = 8 * time.Second
	// 页面正文读取上限：只取 head 附近的信息，512 KB 足够覆盖常见页面。
	maxLinkPreviewBytes = 512 << 10
)

// LinkPreview 是链接卡片的预览信息。
type LinkPreview struct {
	URL string `json:"url"`
	// Title 是网页标题；抓不到时为空。
	Title string `json:"title"`
	// Image 是封面图的**本地路径**（已转存到附件库）；没有或转存失败时为空。
	Image string `json:"image"`
}

var (
	linkTitleRe   = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
	linkOGImageRe = regexp.MustCompile(
		`(?is)<meta[^>]+(?:property|name)\s*=\s*["'](?:og:image(?::secure_url)?|twitter:image(?::src)?)["'][^>]*>`)
	linkMetaContentRe = regexp.MustCompile(`(?is)content\s*=\s*["']([^"']*)["']`)
)

// FetchLinkPreview 抓取网页预览信息。
//
// 失败一律返回错误（前端据此提示「没有取到网页标题」），不返回半成品。
func (s *KnowledgeService) FetchLinkPreview(ctx context.Context, ownerID uuid.UUID, rawURL string) (*LinkPreview, error) {
	u, err := netguard.ValidateURL(rawURL)
	if err != nil {
		// 内网 / 元数据地址 / 非法协议：连抓都不该发起。
		return nil, ErrValidation
	}
	reqCtx, cancel := context.WithTimeout(ctx, linkPreviewTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "MetaMatrix-LinkPreview/1.0")
	req.Header.Set("Accept", "text/html,application/xhtml+xml")
	res, err := netguard.SafeHTTPClient(linkPreviewTimeout).Do(req)
	if err != nil {
		return nil, fmt.Errorf("抓取网页失败：%w", err)
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("抓取网页返回 %d", res.StatusCode)
	}
	contentType := strings.ToLower(strings.TrimSpace(strings.Split(res.Header.Get("Content-Type"), ";")[0]))
	if contentType != "" &&
		contentType != "text/html" &&
		contentType != "application/xhtml+xml" {
		return nil, fmt.Errorf("不是网页：%s", contentType)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxLinkPreviewBytes+1))
	if err != nil {
		return nil, fmt.Errorf("读取网页失败：%w", err)
	}
	if len(data) > maxLinkPreviewBytes {
		data = data[:maxLinkPreviewBytes]
	}
	preview := &LinkPreview{URL: u.String()}
	title, rawImage := parseLinkPreview(string(data), u)
	preview.Title = title
	if rawImage != "" && s.mediaLib != nil {
		// 封面图转存到附件库：文档里不留第三方外链。
		if local, err := s.storeRemoteImage(reqCtx, ownerID, rawImage); err == nil {
			preview.Image = local
		}
	}
	return preview, nil
}

// parseLinkPreview 从 HTML 里取标题与封面图地址（纯函数，便于单测）。
//
// 封面图地址会按 base 解析成绝对地址；解析不出来就当没有。
func parseLinkPreview(html string, base *url.URL) (title string, image string) {
	if m := linkTitleRe.FindStringSubmatch(html); len(m) == 2 {
		title = strings.TrimSpace(decodeHTMLEntities(stripTags(m[1])))
		title = strings.Join(strings.Fields(title), " ")
		if len(title) > 120 {
			title = title[:120]
		}
	}
	for _, tag := range linkOGImageRe.FindAllString(html, -1) {
		m := linkMetaContentRe.FindStringSubmatch(tag)
		if len(m) != 2 {
			continue
		}
		raw := strings.TrimSpace(decodeHTMLEntities(m[1]))
		if raw == "" {
			continue
		}
		if abs, err := resolveURL(base, raw); err == nil {
			return title, abs
		}
	}
	return title, ""
}

// resolveURL 把页面里的相对地址解析成绝对地址。
func resolveURL(base *url.URL, raw string) (string, error) {
	parsed, err := url.Parse(raw)
	if err != nil {
		return "", err
	}
	if !parsed.IsAbs() {
		if base == nil {
			return "", errors.New("相对地址缺少 base")
		}
		parsed = base.ResolveReference(parsed)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return "", errors.New("非 http(s) 地址")
	}
	return parsed.String(), nil
}

// decodeHTMLEntities 解掉常见的 HTML 实体，避免标题里出现 &amp; 之类。
func decodeHTMLEntities(s string) string {
	replacer := strings.NewReplacer(
		"&amp;", "&",
		"&lt;", "<",
		"&gt;", ">",
		"&quot;", `"`,
		"&#39;", "'",
		"&apos;", "'",
		"&nbsp;", " ",
	)
	return replacer.Replace(s)
}
