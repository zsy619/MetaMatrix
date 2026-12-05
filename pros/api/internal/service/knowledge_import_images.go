package service

// 导入 HTML 时的外链图片转存（清单 v5 #78）。
//
// 导入一份带外链图片的 HTML 时，原文里的 <img src="https://..."> 会被原样存进库：
//   - 图片随时可能失效（对方删图、加防盗链、改地址），文档就变成一堆裂图；
//   - 阅读文档的人每次打开都要访问第三方，等于把读者 IP 泄露出去；
//   - 服务端在渲染/导出时可能去抓这个地址，是个可被利用的抓取点。
//
// 所以导入时把外链图片抓到个人附件库，再把 src 换成本地路径。
// 抓取必须走 netguard.SafeHTTPClient：用户可以随便填地址，
// 不做内网/元数据地址校验就等于开放 SSRF。

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"path"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"

	"metamatrix/api/internal/media"
	"metamatrix/api/internal/netguard"
)

const (
	// 一次导入最多转存的图片数。
	maxImportImages = 30
	// 单张图片的字节上限。
	maxImportImageBytes = 8 << 20
	// 抓取单张图片的超时。
	importImageTimeout = 20 * time.Second
	// 一次导入里所有图片抓取的总预算：不让导入被一串慢图拖死。
	importImageBudget = 60 * time.Second
)

var importImageSrcRe = regexp.MustCompile(`(?i)<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))`)

// importImageResult 汇报一次转存的处理结果。
type importImageResult struct {
	Localized int
	Skipped   int
}

// localizeImportImages 把 HTML 里的外链图片抓到个人附件库，并改写 src。
//
// 单张失败（地址非法、抓不到、不是图片、体积超限、附件库没就绪）都不影响导入本身：
// 保留原来的外链，文档照样能打开，只是这张图没有转存。
func (s *KnowledgeService) localizeImportImages(ctx context.Context, ownerID uuid.UUID, html string) (string, importImageResult) {
	if s.mediaLib == nil {
		// 附件库没就绪：保持原样，不冒险去调 nil。
		return html, importImageResult{}
	}
	return rewriteImportImages(ctx, html, func(ctx context.Context, rawURL string) (string, error) {
		return s.storeRemoteImage(ctx, ownerID, rawURL)
	})
}

// rewriteImportImages 是 localizeImportImages 的可测内核：抓取动作由外部注入。
//
// 注意：即使注入了自定义抓取函数，这里仍然先过一遍 netguard.ValidateURL，
// 保证「内网 / 元数据地址」在任何实现下都不会被抓。
func rewriteImportImages(ctx context.Context, html string, fetch func(context.Context, string) (string, error)) (string, importImageResult) {
	result := importImageResult{}
	if fetch == nil || !strings.Contains(html, "<img") {
		return html, result
	}
	matches := importImageSrcRe.FindAllStringSubmatchIndex(html, -1)
	if len(matches) == 0 {
		return html, result
	}
	seen := map[string]bool{}
	var out strings.Builder
	last := 0
	for _, m := range matches {
		raw := ""
		for g := 1; g <= 3; g++ {
			if m[2*g] >= 0 {
				raw = html[m[2*g]:m[2*g+1]]
				break
			}
		}
		raw = strings.TrimSpace(raw)
		if raw == "" || seen[raw] || !isRemoteImageURL(raw) {
			continue
		}
		seen[raw] = true
		if result.Localized >= maxImportImages {
			result.Skipped++
			continue
		}
		if _, err := netguard.ValidateURL(raw); err != nil {
			// 内网 / 元数据地址：连抓都不该发起。
			result.Skipped++
			continue
		}
		local, err := fetch(ctx, raw)
		if err != nil {
			result.Skipped++
			continue
		}
		result.Localized++
		out.WriteString(html[last:m[0]])
		tag := html[m[0]:m[1]]
		out.WriteString(strings.Replace(tag, raw, local, 1))
		last = m[1]
	}
	if result.Localized == 0 {
		return html, result
	}
	out.WriteString(html[last:])
	return out.String(), result
}

func isRemoteImageURL(raw string) bool {
	lower := strings.ToLower(raw)
	if !strings.HasPrefix(lower, "http://") && !strings.HasPrefix(lower, "https://") {
		return false
	}
	return true
}

// storeRemoteImage 抓一张外链图片存进个人附件库，返回本地路径。
func (s *KnowledgeService) storeRemoteImage(ctx context.Context, ownerID uuid.UUID, rawURL string) (string, error) {
	if _, err := netguard.ValidateURL(rawURL); err != nil {
		return "", err
	}
	reqCtx, cancel := context.WithTimeout(ctx, importImageTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, rawURL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "MetaMatrix-Importer/1.0")
	res, err := netguard.SafeHTTPClient(importImageTimeout).Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("图片抓取返回 %d", res.StatusCode)
	}
	contentType := strings.ToLower(strings.TrimSpace(strings.Split(res.Header.Get("Content-Type"), ";")[0]))
	if !strings.HasPrefix(contentType, "image/") {
		return "", fmt.Errorf("不是图片：%s", contentType)
	}
	if res.ContentLength > maxImportImageBytes {
		return "", fmt.Errorf("图片超过 %d MB", maxImportImageBytes>>20)
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxImportImageBytes+1))
	if err != nil {
		return "", err
	}
	if len(data) == 0 || len(data) > maxImportImageBytes {
		return "", fmt.Errorf("图片体积异常：%d 字节", len(data))
	}
	saved, err := s.mediaLib.Save(reqCtx, ownerID, media.SaveInput{
		OriginalName: importImageFilename(rawURL, contentType),
		MimeType:     contentType,
		Body:         bytes.NewReader(data),
	})
	if err != nil {
		return "", err
	}
	local := saved.InsertedPath
	if local == "" {
		local = media.StablePath(saved.ID)
	}
	return local, nil
}

// importImageFilename 给转存下来的图片起一个稳定的本地文件名。
func importImageFilename(rawURL, contentType string) string {
	name := "import-image"
	if u, err := netguard.ValidateURL(rawURL); err == nil {
		base := path.Base(u.Path)
		if base != "" && base != "." && base != "/" {
			name = base
		}
	}
	if path.Ext(name) == "" {
		switch contentType {
		case "image/png":
			name += ".png"
		case "image/gif":
			name += ".gif"
		case "image/webp":
			name += ".webp"
		case "image/svg+xml":
			name += ".svg"
		case "image/jpeg":
			name += ".jpg"
		default:
			name += ".png"
		}
	}
	return name
}
