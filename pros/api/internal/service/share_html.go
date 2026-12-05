package service

import (
	"regexp"
	"strings"
)

// 分享「禁止复制」的服务端加固。
//
// 背景：AllowCopy=false 时分享接口仍然返回完整正文 —— 这是**必须的**，
// 否则只读查看就做不成了。真正能落地的加固是「让响应体不能被直接再导入成文档」：
// 剥掉那些承载内部结构的属性（块 ID、交叉引用 ID、书签、评论锚点、同步块 ID），
// 保留渲染必需的属性（图表 option、公式、TeX、裁剪、背景、列宽）。
//
// 残留风险：正文文本仍在响应体里，下决心抓的人仍能拿到。
// 真正的防线是限流（middleware.RateLimitByIP）+ 导出拦截 + 水印，不是这一条。

// reusableAttrValuePattern 匹配「带值」的可复用结构属性。
var reusableAttrValuePattern = regexp.MustCompile(
	`(?i)\s+data-(?:block-id|xref-id|bookmark-id|target-id|target-block-id|comment-thread|sync-[a-z0-9_-]+)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)`,
)

// reusableAttrBarePattern 匹配「无值」的可复用结构属性（布尔属性写法）。
//
// Go 的正则是 RE2，没有前瞻。这里把属性后面的分隔符（空白、>、/）收进分组，
// 替换时把分隔符放回去，避免把 `<span data-block-id>` 吃成 `<span`。
var reusableAttrBarePattern = regexp.MustCompile(
	`(?i)\s+data-(?:block-id|xref-id|bookmark-id|target-id|target-block-id|comment-thread|sync-[a-z0-9_-]+)([\s/>])`,
)

// stripReusableAttrs 剥掉 HTML 里的可复用结构属性。
//
// 故意用正则而不是 html.Parse + html.Render：重新序列化会把整篇正文
// 归一化（补 tbody、改自闭合写法、动属性顺序），分享页的渲染结果可能跟着变。
// 这里只做「删掉指定属性」这一件事，不碰结构。
func stripReusableAttrs(input string) string {
	if strings.TrimSpace(input) == "" {
		return input
	}
	out := reusableAttrValuePattern.ReplaceAllString(input, "")
	return reusableAttrBarePattern.ReplaceAllString(out, "$1")
}

// shareHTMLFor 按分享策略决定返回哪一份正文。
//
// 只在「禁止复制 + 只读角色」时剥离：可编辑分享的接收者本来就能改内容，
// 剥掉块 ID 只会让块级编辑失灵，收益为零。
func shareHTMLFor(html, role string, allowCopy bool) string {
	if allowCopy || role == "edit" {
		return html
	}
	stripped := stripReusableAttrs(html)
	// 内嵌表格块的行数据也一起剥掉：行内容写在 HTML 属性里，
	// 光剥块 ID 挡不住「打开分享链接 → 看源码」。
	out, _ := StripEmbeddedRows(stripped)
	return out
}
