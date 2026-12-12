// Package kbabc 放知识库 A/B 组与多维表格汇总的纯函数。
// 不访问数据库，方便单测锁住块聚焦、查询、闪卡、OPML 和透视规则。
package kbabc

import (
	"encoding/xml"
	"fmt"
	"net"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

// BlockSnap 是聚焦算法需要的块摘要。
type BlockSnap struct {
	ID        string
	ParentID  string
	BlockType string
	Depth     int
	Text      string
}

// ZoomSubtree 返回以 root 为根的一节。
// 标题块取其下直到同级或更高级标题之前的内容；其他块按父子关系收集子孙。
func ZoomSubtree(blocks []BlockSnap, rootID string) []BlockSnap {
	idx := -1
	for i, block := range blocks {
		if block.ID == rootID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return nil
	}
	root := blocks[idx]
	out := []BlockSnap{root}
	if isHeading(root.BlockType) {
		for _, block := range blocks[idx+1:] {
			if isHeading(block.BlockType) && block.Depth <= root.Depth {
				break
			}
			out = append(out, block)
		}
		return out
	}
	children := map[string][]BlockSnap{}
	for _, block := range blocks {
		if block.ParentID != "" {
			children[block.ParentID] = append(children[block.ParentID], block)
		}
	}
	var walk func(id string)
	walk = func(id string) {
		for _, child := range children[id] {
			out = append(out, child)
			walk(child.ID)
		}
	}
	walk(root.ID)
	return out
}

func isHeading(blockType string) bool {
	return blockType == "heading" || strings.HasPrefix(blockType, "heading")
}

// NodeRef 是查询和未链接提及用的目录项。
type NodeRef struct {
	ID       string
	Title    string
	Alias    string
	NodeType string
	Summary  string
}

// NodeQuery 是文档内查询块的筛选条件。空字段表示不限制。
type NodeQuery struct {
	TitleContains string `json:"titleContains"`
	NodeType      string `json:"nodeType"`
	Tag           string `json:"tag"`
}

// MatchNodes 按标题、类型、标签（别名或摘要）筛选。
func MatchNodes(nodes []NodeRef, query NodeQuery) []NodeRef {
	title := strings.ToLower(strings.TrimSpace(query.TitleContains))
	kind := strings.TrimSpace(query.NodeType)
	tag := strings.ToLower(strings.TrimSpace(query.Tag))
	out := make([]NodeRef, 0)
	for _, node := range nodes {
		if title != "" && !strings.Contains(strings.ToLower(node.Title), title) {
			continue
		}
		if kind != "" && node.NodeType != kind {
			continue
		}
		if tag != "" {
			hay := strings.ToLower(node.Alias + " " + node.Summary + " " + node.Title)
			if !strings.Contains(hay, tag) {
				continue
			}
		}
		out = append(out, node)
	}
	return out
}

// UnlinkedMentions 找出正文里出现了标题、但还没写成 [[标题]] 或节点链接的条目。
func UnlinkedMentions(text string, nodes []NodeRef) []NodeRef {
	out := make([]NodeRef, 0)
	seen := map[string]bool{}
	for _, node := range nodes {
		title := strings.TrimSpace(node.Title)
		if utf8.RuneCountInString(title) < 2 || seen[node.ID] {
			continue
		}
		if !strings.Contains(text, title) {
			continue
		}
		if strings.Contains(text, "[["+title) || strings.Contains(text, "]("+node.ID) {
			continue
		}
		seen[node.ID] = true
		out = append(out, node)
	}
	return out
}

// Card 是间隔重复的一张卡片。评分 1 重来、2 困难、3 良好、4 简单。
type Card struct {
	Stability  float64
	Difficulty float64
	Reps       int
	Lapses     int
	DueAt      time.Time
}

// ReviewCard 用精简的 FSRS 思路更新稳定性与难度。
// 这不是官方 19 参数拟合，但间隔、遗忘和难度方向与 FSRS 一致，可单测。
func ReviewCard(card Card, rating int, now time.Time) Card {
	if card.Stability < 0.3 {
		card.Stability = 0.3
	}
	if card.Difficulty <= 0 {
		card.Difficulty = 5
	}
	if rating < 1 {
		rating = 1
	}
	if rating > 4 {
		rating = 4
	}
	switch rating {
	case 1:
		card.Lapses++
		card.Reps = 0
		card.Stability *= 0.5
		if card.Stability < 0.1 {
			card.Stability = 0.1
		}
		card.Difficulty = clamp(card.Difficulty+1, 1, 10)
		card.DueAt = now.Add(10 * time.Minute)
	case 2:
		card.Reps++
		card.Stability *= 1.2
		card.Difficulty = clamp(card.Difficulty+0.2, 1, 10)
		card.DueAt = now.Add(time.Duration(card.Stability*12) * time.Hour)
	case 3:
		card.Reps++
		card.Stability *= 2.5
		card.DueAt = now.Add(time.Duration(card.Stability*24) * time.Hour)
	default:
		card.Reps++
		card.Stability *= 3.2
		card.Difficulty = clamp(card.Difficulty-0.3, 1, 10)
		card.DueAt = now.Add(time.Duration(card.Stability*24) * time.Hour)
	}
	return card
}

func clamp(v, lo, hi float64) float64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// OutlineLine 是导图与大纲互转的一行。
type OutlineLine struct {
	Depth int
	Title string
}

// ParseOutline 解析「两个空格一层」的大纲。
func ParseOutline(text string) []OutlineLine {
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	out := make([]OutlineLine, 0, len(lines))
	for _, line := range lines {
		if strings.TrimSpace(line) == "" {
			continue
		}
		spaces := 0
		for spaces < len(line) && line[spaces] == ' ' {
			spaces++
		}
		out = append(out, OutlineLine{Depth: spaces / 2, Title: strings.TrimSpace(line)})
	}
	return out
}

// FormatOutline 把大纲行写回文本。
func FormatOutline(lines []OutlineLine) string {
	var b strings.Builder
	for i, line := range lines {
		if i > 0 {
			b.WriteByte('\n')
		}
		b.WriteString(strings.Repeat("  ", line.Depth))
		b.WriteString(line.Title)
	}
	return b.String()
}

// MindmapJSON 把大纲变成导图 JSON（nodes + edges）。
func MindmapJSON(title string, lines []OutlineLine) []byte {
	if len(lines) == 0 {
		lines = []OutlineLine{{Title: title}}
	}
	type node struct {
		ID     string `json:"id"`
		Type   string `json:"type"`
		X      int    `json:"x"`
		Y      int    `json:"y"`
		Width  int    `json:"width"`
		Height int    `json:"height"`
		Title  string `json:"title"`
	}
	type edge struct {
		ID     string `json:"id"`
		Source string `json:"source"`
		Target string `json:"target"`
		Label  string `json:"label"`
	}
	nodes := make([]node, 0, len(lines))
	edges := make([]edge, 0)
	stack := make([]string, 0)
	for i, line := range lines {
		id := fmt.Sprintf("mn_%d", i+1)
		nodes = append(nodes, node{ID: id, Type: "richtext", Width: 170, Height: 44, Title: line.Title})
		depth := line.Depth
		if depth < 0 {
			depth = 0
		}
		if len(stack) > depth {
			stack = stack[:depth]
		}
		for len(stack) < depth {
			stack = append(stack, id)
		}
		if depth > 0 && len(stack) >= depth && stack[depth-1] != "" {
			edges = append(edges, edge{ID: fmt.Sprintf("e_%d", i+1), Source: stack[depth-1], Target: id})
		}
		if len(stack) == depth {
			stack = append(stack, id)
		} else {
			stack[depth] = id
		}
	}
	raw, _ := jsonMarshal(map[string]any{"title": lines[0].Title, "nodes": nodes, "edges": edges})
	return raw
}

// OutlineFromMindmap 从导图节点和边还原大纲。edges 是 source→target 的父子。
func OutlineFromMindmap(nodes []NodeRef, parentOf map[string]string) []OutlineLine {
	children := map[string][]string{}
	root := ""
	ids := map[string]NodeRef{}
	for _, node := range nodes {
		ids[node.ID] = node
		parent := parentOf[node.ID]
		if parent == "" && root == "" {
			root = node.ID
		}
		if parent != "" {
			children[parent] = append(children[parent], node.ID)
		}
	}
	if root == "" && len(nodes) > 0 {
		root = nodes[0].ID
	}
	var out []OutlineLine
	var walk func(id string, depth int)
	walk = func(id string, depth int) {
		node, ok := ids[id]
		if !ok {
			return
		}
		out = append(out, OutlineLine{Depth: depth, Title: node.Title})
		for _, child := range children[id] {
			walk(child, depth+1)
		}
	}
	if root != "" {
		walk(root, 0)
	}
	return out
}

type opmlDoc struct {
	XMLName xml.Name `xml:"opml"`
	Body    opmlBody `xml:"body"`
}

type opmlBody struct {
	Outlines []opmlOutline `xml:"outline"`
}

type opmlOutline struct {
	Text     string        `xml:"text,attr"`
	Title    string        `xml:"title,attr"`
	Children []opmlOutline `xml:"outline"`
}

// ParseOPML 读取 OPML 的 outline 树。
func ParseOPML(raw string) ([]OutlineLine, error) {
	var doc opmlDoc
	if err := xml.Unmarshal([]byte(raw), &doc); err != nil {
		return nil, err
	}
	var out []OutlineLine
	var walk func(items []opmlOutline, depth int)
	walk = func(items []opmlOutline, depth int) {
		for _, item := range items {
			title := strings.TrimSpace(item.Text)
			if title == "" {
				title = strings.TrimSpace(item.Title)
			}
			if title != "" {
				out = append(out, OutlineLine{Depth: depth, Title: title})
			}
			walk(item.Children, depth+1)
		}
	}
	walk(doc.Body.Outlines, 0)
	return out, nil
}

// FormatOPML 把大纲写成 OPML。
func FormatOPML(lines []OutlineLine) string {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?><opml version="2.0"><body>`)
	for _, line := range lines {
		b.WriteString(`<outline text="`)
		b.WriteString(xmlEscape(line.Title))
		b.WriteString(`" depth="`)
		b.WriteString(fmt.Sprint(line.Depth))
		b.WriteString(`"/>`)
	}
	b.WriteString(`</body></opml>`)
	return b.String()
}

func xmlEscape(s string) string {
	r := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", `"`, "&quot;")
	return r.Replace(s)
}

// PivotCell 是透视表的一格。
type PivotCell struct {
	Row   string  `json:"row"`
	Col   string  `json:"col"`
	Value float64 `json:"value"`
}

// Pivot 按行维、列维聚合。agg 取 count、sum、avg。
func Pivot(rows []map[string]string, rowKey, colKey, valKey, agg string) []PivotCell {
	type acc struct {
		sum float64
		n   int
	}
	bucket := map[string]*acc{}
	order := make([]string, 0)
	for _, row := range rows {
		rk := row[rowKey]
		if rk == "" {
			rk = "未分类"
		}
		ck := row[colKey]
		if ck == "" {
			ck = "全部"
		}
		key := rk + "\x00" + ck
		item := bucket[key]
		if item == nil {
			item = &acc{}
			bucket[key] = item
			order = append(order, key)
		}
		item.n++
		item.sum += parseNumber(row[valKey])
	}
	out := make([]PivotCell, 0, len(order))
	for _, key := range order {
		parts := strings.SplitN(key, "\x00", 2)
		item := bucket[key]
		value := float64(item.n)
		if agg == "sum" {
			value = item.sum
		} else if agg == "avg" && item.n > 0 {
			value = item.sum / float64(item.n)
		}
		out = append(out, PivotCell{Row: parts[0], Col: parts[1], Value: value})
	}
	return out
}

func parseNumber(raw string) float64 {
	raw = strings.TrimSpace(strings.ReplaceAll(raw, ",", ""))
	var n float64
	fmt.Sscan(raw, &n)
	return n
}

// FormBranch 是「当某字段等于某值时才显示这些字段」。
type FormBranch struct {
	WhenField string
	Equals    string
	Show      []string
}

// VisibleFormFields 计算表单当前应显示的字段。
// 被任一分支控制的字段，只有命中条件时才出现；其余字段始终显示。
func VisibleFormFields(all []string, answers map[string]string, branches []FormBranch) []string {
	controlled := map[string]bool{}
	shown := map[string]bool{}
	for _, branch := range branches {
		hit := answers[branch.WhenField] == branch.Equals
		for _, id := range branch.Show {
			controlled[id] = true
			if hit {
				shown[id] = true
			}
		}
	}
	out := make([]string, 0, len(all))
	for _, id := range all {
		if controlled[id] && !shown[id] {
			continue
		}
		out = append(out, id)
	}
	return out
}

// RejectPrivateHost 拒绝本机、保留域名和字面私网地址。
// 域名是否解析到私网由调用方在拨号前再查一次。
func RejectPrivateHost(raw string) error {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Host == "" {
		return fmt.Errorf("链接无效")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return fmt.Errorf("只允许 http 或 https")
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "" || host == "localhost" || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".internal") {
		return fmt.Errorf("不允许访问内网地址")
	}
	if ip := net.ParseIP(host); ip != nil {
		if isPrivateIP(ip) {
			return fmt.Errorf("不允许访问内网地址")
		}
	}
	return nil
}

// IsPrivateIP 判断拨号得到的地址是不是内网或链路本地。
func IsPrivateIP(ip net.IP) bool { return isPrivateIP(ip) }

func isPrivateIP(ip net.IP) bool {
	if ip == nil {
		return true
	}
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified()
}

var titleRE = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
var tagRE = regexp.MustCompile(`(?is)<script[\s\S]*?</script>|<style[\s\S]*?</style>|<[^>]+>`)

// ExtractHTML 从 HTML 取出标题和一段纯文本。
func ExtractHTML(raw string) (string, string) {
	title := ""
	if m := titleRE.FindStringSubmatch(raw); len(m) > 1 {
		title = squash(m[1])
	}
	plain := squash(tagRE.ReplaceAllString(raw, " "))
	if title == "" {
		title = clipRunes(plain, 40)
	}
	return title, clipRunes(plain, 2000)
}

func squash(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

func clipRunes(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	out := make([]rune, 0, n)
	for _, r := range s {
		if len(out) >= n {
			break
		}
		out = append(out, r)
	}
	return string(out)
}

// SameInstant 比较两段时间，精确到毫秒，避免 RFC3339 纳秒格式来回不一致。
func SameInstant(stored time.Time, raw string) bool {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return true
	}
	parsed, err := time.Parse(time.RFC3339Nano, raw)
	if err != nil {
		parsed, err = time.Parse(time.RFC3339, raw)
		if err != nil {
			return false
		}
	}
	return stored.UTC().Truncate(time.Millisecond).Equal(parsed.UTC().Truncate(time.Millisecond))
}

// SummarizeFields 把一条记录的可见文本收成一段摘要，供「填充字段」使用。
func SummarizeFields(pairs [][2]string, skip string) string {
	parts := make([]string, 0, len(pairs))
	for _, pair := range pairs {
		if pair[0] == skip || strings.TrimSpace(pair[1]) == "" {
			continue
		}
		parts = append(parts, pair[0]+"： "+strings.TrimSpace(pair[1]))
	}
	return clipRunes(strings.Join(parts, "；"), 500)
}

// jsonMarshal 隔离 encoding/json，避免本文件顶部导入在测试里循环。
func jsonMarshal(v any) ([]byte, error) {
	return jsonMarshalStd(v)
}
