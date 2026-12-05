package media

import "strings"

// 读取侧的渲染策略。
//
// /media/:id 会用素材记录的 MimeType 直接内联返回（见 handler 的 read）。
// MimeType 来自上传时的 multipart 头，是攻击者可控的：上传一个
// Content-Type: text/html 的文件，就能在素材域名下执行任意脚本。
// 上传侧已经做了内容校验（见 sniff.go），这里再按「白名单才内联」兜一层，
// 覆盖校验上线之前就已经入库的历史数据。

// inlineSafeMimes 是允许内联渲染的类型：浏览器不会把它们当脚本执行。
var inlineSafeMimes = map[string]bool{
	"image/png":                true,
	"image/jpeg":               true,
	"image/jpg":                true,
	"image/gif":                true,
	"image/webp":               true,
	"image/bmp":                true,
	"image/avif":               true,
	"image/x-icon":             true,
	"image/vnd.microsoft.icon": true,
	"application/pdf":          true,
}

// InlineSafe 判断一个 MIME 是否可以内联返回。
func InlineSafe(mimeType string) bool {
	mt := baseMime(mimeType)
	if inlineSafeMimes[mt] {
		return true
	}
	return strings.HasPrefix(mt, "audio/") || strings.HasPrefix(mt, "video/")
}

// SandboxCSP 是给「必须内联但能执行脚本」的类型（目前只有 SVG）加的沙箱。
//
// <img src=svg> 本来就不执行脚本，风险只在直接打开 URL；sandbox 去掉
// allow-scripts 与 allow-same-origin 后，脚本与同源访问都被禁掉，
// 而图片渲染与内联样式不受影响。
const SandboxCSP = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox"

// NeedsSandbox 判断是否要加沙箱响应头。
func NeedsSandbox(mimeType string) bool {
	return baseMime(mimeType) == "image/svg+xml"
}

func baseMime(mimeType string) string {
	return strings.ToLower(strings.TrimSpace(strings.SplitN(mimeType, ";", 2)[0]))
}
