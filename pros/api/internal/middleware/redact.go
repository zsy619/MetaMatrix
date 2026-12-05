package middleware

import "strings"

// 公开凭证路由：路径里带 token，拿到日志就等于拿到链接。
//
//   - /knowledge/shares/:token          文档 / 画布 / 节点分享（token = uuid + 8 位）
//   - /public/base-forms/:token         多维表格对外收集表单（token = 32 位 hex）
//
// 注意 /projects/:pid/knowledge/nodes/:nodeId/shares/:shareId 里的 shareId 是
// 分享记录的 UUID（不是凭证），审计要能看出「撤销了哪条分享」，所以不脱敏。
var credentialPathPrefixes = []string{
	"/knowledge/shares/",
	"/public/base-forms/",
}

// secretMinLen 是「看起来像随机凭证」的最小长度。
//
// 分享 token 是 44 位、公开表单 token 是 32 位，都远长于 UUID（36 位），
// 而 UUID 段要保留在日志里用于排查。40 位这个门槛只拦凭证形态。
const secretMinLen = 40

// RedactPath 把路径里的凭证段打码，供访问日志与活动日志使用。
//
// 访问日志原本只省略 query string（见 AccessLog 的注释），但分享 token 和
// 公开表单 token 都在**路径段**里，等于把可直接打开的链接写进了日志文件。
func RedactPath(path string) string {
	if path == "" {
		return path
	}
	clean := "/" + strings.Trim(path, "/")
	for _, prefix := range credentialPathPrefixes {
		if strings.HasPrefix(clean, prefix) {
			rest := clean[len(prefix):]
			seg, tail := splitFirstSegment(rest)
			if seg == "" {
				return clean
			}
			return prefix + maskSecret(seg) + tail
		}
	}
	segs := strings.Split(strings.Trim(clean, "/"), "/")
	for i, seg := range segs {
		if looksLikeSecret(seg) {
			segs[i] = maskSecret(seg)
		}
	}
	return "/" + strings.Join(segs, "/")
}

// splitFirstSegment 切出第一段与其余部分（含前导斜杠）。
func splitFirstSegment(rest string) (seg, tail string) {
	idx := strings.Index(rest, "/")
	if idx < 0 {
		return rest, ""
	}
	return rest[:idx], rest[idx:]
}

// looksLikeSecret 判断一段是否是「随机凭证」形态：够长、且只由十六进制与横线组成。
//
// UUID 是 36 位、32 位 hex 是公开表单 token，两者都短于 secretMinLen，
// 所以这里只会命中真正的长凭证。
func looksLikeSecret(seg string) bool {
	if len(seg) < secretMinLen {
		return false
	}
	for _, r := range seg {
		switch {
		case r >= '0' && r <= '9':
		case r >= 'a' && r <= 'f':
		case r >= 'A' && r <= 'F':
		case r == '-':
		default:
			return false
		}
	}
	return true
}

// maskSecret 保留前 6 位便于把日志和数据库里的记录对上，其余打码。
//
// 6 位前缀不足以反推 32~44 位的随机 token（剩余熵仍在 130 bit 以上）。
func maskSecret(seg string) string {
	if len(seg) <= 6 {
		return "***"
	}
	return seg[:6] + "***"
}
