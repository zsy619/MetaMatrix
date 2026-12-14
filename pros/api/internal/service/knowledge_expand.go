package service

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"metamatrix/api/internal/middleware"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

var (
	ErrDocFrozen       = errors.New("document frozen")
	ErrDocLegalHold    = errors.New("document under legal hold")
	ErrShareClassified = errors.New("classified document cannot be shared")
	ErrReviewBlocked   = errors.New("review stage incomplete")
)

// ---- 纯规则 ---------------------------------------------------------------

var wikiLinkRe = regexp.MustCompile(`\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]`)

// WikiLink 是正文里的一处 [[标题]] 或 [[标题|显示文字]]。
type WikiLink struct {
	Title string
	Label string
	DocID string
	Red   bool
}

// ParseWikiLinks 抽出双链。标题前后的空白去掉，空标题忽略。
func ParseWikiLinks(text string) []WikiLink {
	var out []WikiLink
	for _, m := range wikiLinkRe.FindAllStringSubmatch(text, -1) {
		title := strings.TrimSpace(m[1])
		if title == "" {
			continue
		}
		out = append(out, WikiLink{Title: title, Label: strings.TrimSpace(m[2])})
	}
	return out
}

// RewriteWikiTitle 把双链里的旧标题换成新标题，显示文字保持不动。
func RewriteWikiTitle(text, from, to string) string {
	from, to = strings.TrimSpace(from), strings.TrimSpace(to)
	if from == "" || from == to {
		return text
	}
	return wikiLinkRe.ReplaceAllStringFunc(text, func(raw string) string {
		m := wikiLinkRe.FindStringSubmatch(raw)
		if m == nil || strings.TrimSpace(m[1]) != from {
			return raw
		}
		if strings.TrimSpace(m[2]) == "" {
			return "[[" + to + "]]"
		}
		return "[[" + to + "|" + m[2] + "]]"
	})
}

// SuggestTitleMentions 找出正文里出现、但还没写成双链的文档标题。
func SuggestTitleMentions(text string, titles []string) []string {
	linked := map[string]bool{}
	for _, link := range ParseWikiLinks(text) {
		linked[link.Title] = true
	}
	masked := wikiLinkRe.ReplaceAllString(text, "")
	var out []string
	seen := map[string]bool{}
	for _, title := range titles {
		title = strings.TrimSpace(title)
		if utf8.RuneCountInString(title) < 2 || linked[title] || seen[title] {
			continue
		}
		if strings.Contains(masked, title) {
			seen[title] = true
			out = append(out, title)
		}
	}
	return out
}

// DocSection 是按标题切开的一节。
type DocSection struct {
	Level   int
	Heading string
	Body    string
}

var headingLine = regexp.MustCompile(`(?m)^(#{1,6})\s+(.+?)\s*$`)

// SplitByHeadings 按 Markdown 标题把一篇切成多节。开头没有标题的文字放在 Level 0。
func SplitByHeadings(text string) []DocSection {
	idx := headingLine.FindAllStringSubmatchIndex(text, -1)
	if len(idx) == 0 {
		body := strings.TrimSpace(text)
		if body == "" {
			return nil
		}
		return []DocSection{{Body: body}}
	}
	var out []DocSection
	if idx[0][0] > 0 {
		if lead := strings.TrimSpace(text[:idx[0][0]]); lead != "" {
			out = append(out, DocSection{Body: lead})
		}
	}
	for i, m := range idx {
		end := len(text)
		if i+1 < len(idx) {
			end = idx[i+1][0]
		}
		level := m[3] - m[2]
		heading := strings.TrimSpace(text[m[4]:m[5]])
		body := strings.TrimSpace(text[m[1]:end])
		out = append(out, DocSection{Level: level, Heading: heading, Body: body})
	}
	return out
}

// MergeDocs 用空行把几篇正文连成一篇。
func MergeDocs(parts []string) string {
	var kept []string
	for _, p := range parts {
		if p = strings.TrimSpace(p); p != "" {
			kept = append(kept, p)
		}
	}
	return strings.Join(kept, "\n\n")
}

// SiblingNav 在已排好序的 id 里找上一篇和下一篇。
func SiblingNav(ids []string, current string) (prev, next string) {
	for i, id := range ids {
		if id != current {
			continue
		}
		if i > 0 {
			prev = ids[i-1]
		}
		if i+1 < len(ids) {
			next = ids[i+1]
		}
		return prev, next
	}
	return "", ""
}

// DocChange 是一条版本说明。
type DocChange struct {
	Version int
	Summary string
	Minor   bool
}

// ChangesSince 返回读者上次看到的版本之后的改动。
func ChangesSince(seen int, items []DocChange) []DocChange {
	var out []DocChange
	for _, item := range items {
		if item.Version > seen {
			out = append(out, item)
		}
	}
	return out
}

// UnreadDocs 返回当前版本比读者看过的版本新的文档。
func UnreadDocs(seen, current map[string]int) []string {
	var out []string
	for id, ver := range current {
		if seen[id] < ver {
			out = append(out, id)
		}
	}
	return out
}

var classifications = map[string]bool{"public": true, "internal": true, "secret": true}

// CanShareClass 按密级决定能不能分享。secret 不能对外也不能对空间；internal 只能给空间成员。
func CanShareClass(class string, external bool) error {
	if class == "" {
		class = "public"
	}
	if !classifications[class] {
		return ErrValidation
	}
	if class == "secret" || (class == "internal" && external) {
		return ErrShareClassified
	}
	return nil
}

// AdvanceReview 推进评审。publish 前必须有负责人和标签。
func AdvanceReview(stage, action, owner, tags string) (string, error) {
	switch action {
	case "submit":
		if stage == "draft" || stage == "write" || stage == "" {
			return "review", nil
		}
	case "approve":
		if stage == "review" || stage == "pending" {
			return "approve", nil
		}
	case "publish":
		if stage == "approve" {
			if strings.TrimSpace(owner) == "" || strings.TrimSpace(tags) == "" {
				return stage, ErrReviewBlocked
			}
			return "published", nil
		}
	case "retract":
		if stage == "published" {
			return "retracted", nil
		}
	case "back":
		if stage == "review" || stage == "approve" || stage == "retracted" {
			return "write", nil
		}
	}
	return stage, ErrReviewBlocked
}

// RetentionDue 判断从 updated 起算，保留天数是否已经到期。0 表示不启用。
func RetentionDue(updated time.Time, days int, now time.Time) bool {
	if days <= 0 || updated.IsZero() {
		return false
	}
	return !updated.Add(time.Duration(days) * 24 * time.Hour).After(now)
}

// ScheduledLive 到了发布时间才算对外可见。
func ScheduledLive(publishAt *time.Time, now time.Time) bool {
	return publishAt == nil || !publishAt.After(now)
}

var clockRe = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)

// InQuietHours 判断现在是否落在免打扰时段。结束小于开始表示跨过午夜。
func InQuietHours(now time.Time, start, end string) bool {
	if start == "" && end == "" {
		return false
	}
	if !clockRe.MatchString(start) || !clockRe.MatchString(end) || start == end {
		return false
	}
	cur := now.Format("15:04")
	if start < end {
		return cur >= start && cur < end
	}
	return cur >= start || cur < end
}

// AllowPush 决定这一条要不要立刻推送。摘要模式只放行 @。
func AllowPush(mentionsOnly, digest bool, muted bool, quiet bool, kind string) bool {
	if quiet || muted {
		return false
	}
	if mentionsOnly || digest {
		return kind == "mention"
	}
	return true
}

func splitExpandField(tok string) (key, val string, ok bool) {
	tok = strings.ReplaceAll(tok, "：", ":")
	i := strings.Index(tok, ":")
	if i <= 0 {
		return "", "", false
	}
	key = strings.ToLower(tok[:i])
	switch key {
	case "title", "tag", "from", "folder":
	default:
		return "", "", false
	}
	val = strings.Trim(tok[i+1:], "\"“”")
	if val == "" {
		return "", "", false
	}
	return key, val, true
}

// SearchAtom 是检索式里的一个条件。Groups 之间是 OR，组内是 AND。
type SearchAtom struct {
	Neg   bool
	Field string
	Value string
}

// SearchGroup 是一组 AND 条件。
type SearchGroup struct {
	Atoms []SearchAtom
}

// ParseSearchBool 解析 title/tag/from/folder、NOT、-tag: 和 OR。
func ParseSearchBool(raw string) []SearchGroup {
	var groups []SearchGroup
	var cur SearchGroup
	neg := false
	flush := func() {
		if len(cur.Atoms) > 0 {
			groups = append(groups, cur)
			cur = SearchGroup{}
		}
	}
	for _, tok := range splitSearchTokens(raw) {
		low := strings.ToLower(tok)
		if low == "or" || tok == "或" {
			flush()
			neg = false
			continue
		}
		if low == "not" || low == "and" || tok == "非" || tok == "且" {
			if low == "not" || tok == "非" {
				neg = true
			}
			continue
		}
		atom := SearchAtom{Neg: neg || strings.HasPrefix(tok, "-")}
		body := strings.TrimPrefix(tok, "-")
		if key, val, ok := splitExpandField(body); ok {
			atom.Field, atom.Value = key, val
		} else if strings.Contains(strings.ReplaceAll(body, "：", ":"), ":") {
			neg = false
			continue
		} else {
			atom.Value = strings.Trim(body, "\"“”")
		}
		if atom.Value != "" {
			cur.Atoms = append(cur.Atoms, atom)
		}
		neg = false
	}
	flush()
	return groups
}

// SearchDoc 是给检索式匹配的一篇文档。
type SearchDoc struct {
	Title  string
	Tags   []string
	Author string
	Folder string
	Text   string
}

// MatchSearch 任一 OR 组全部命中即算命中。没有条件时不命中。
func MatchSearch(groups []SearchGroup, doc SearchDoc) bool {
	if len(groups) == 0 {
		return false
	}
	hay := strings.ToLower(doc.Title + "\n" + doc.Text)
	for _, g := range groups {
		ok := true
		for _, a := range g.Atoms {
			hit := false
			val := strings.ToLower(a.Value)
			switch a.Field {
			case "title":
				hit = strings.Contains(strings.ToLower(doc.Title), val)
			case "tag":
				for _, t := range doc.Tags {
					if strings.EqualFold(t, a.Value) {
						hit = true
					}
				}
			case "from":
				hit = strings.Contains(strings.ToLower(doc.Author), val)
			case "folder":
				hit = strings.Contains(strings.ToLower(doc.Folder), val)
			default:
				hit = strings.Contains(hay, val)
			}
			if hit == a.Neg {
				ok = false
				break
			}
		}
		if ok {
			return true
		}
	}
	return false
}

// TreeNode 是目录上的一个节点，Parent 为空表示根。
type TreeNode struct {
	ID     string
	Parent string
	Title  string
	Type   string
}

// SubtreeIDs 返回根及其全部子孙。父级成环时停住。
func SubtreeIDs(nodes []TreeNode, root string) []string {
	byParent := map[string][]string{}
	for _, n := range nodes {
		byParent[n.Parent] = append(byParent[n.Parent], n.ID)
	}
	var out []string
	seen := map[string]bool{}
	var walk func(string)
	walk = func(id string) {
		if seen[id] || id == "" {
			return
		}
		seen[id] = true
		out = append(out, id)
		for _, child := range byParent[id] {
			walk(child)
		}
	}
	walk(root)
	return out
}

// ShareLockout 连续失败达到上限就锁定。
func ShareLockout(failures, max int) bool {
	return max > 0 && failures >= max
}

// NormalizeEmbedOrigins 规范化嵌入域名白名单（条 67）：只保留 http(s) origin，去重，最多 12 个。
func NormalizeEmbedOrigins(raw string) string {
	parts := strings.Split(raw, ",")
	seen := map[string]struct{}{}
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if !strings.HasPrefix(p, "http://") && !strings.HasPrefix(p, "https://") {
			continue
		}
		// 去掉 path/query，只留 scheme://host[:port]
		rest := p
		if i := strings.Index(rest, "://"); i >= 0 {
			hostPart := rest[i+3:]
			if j := strings.IndexAny(hostPart, "/?#"); j >= 0 {
				hostPart = hostPart[:j]
			}
			rest = rest[:i+3] + hostPart
		}
		if _, ok := seen[rest]; ok {
			continue
		}
		seen[rest] = struct{}{}
		out = append(out, rest)
		if len(out) >= 12 {
			break
		}
	}
	return strings.Join(out, ",")
}

// EmbedFrameAncestors 生成 CSP frame-ancestors 值；空白名单表示禁止嵌入。
func EmbedFrameAncestors(origins string) string {
	origins = NormalizeEmbedOrigins(origins)
	if origins == "" {
		return "'none'"
	}
	return strings.ReplaceAll(origins, ",", " ")
}

// EmbedCode 生成分享页的 iframe 片段（条 67：带 sandbox，收紧嵌入能力）。
func EmbedCode(url string) string {
	url = strings.ReplaceAll(url, `"`, "%22")
	return `<iframe src="` + url + `" title="分享" width="800" height="600" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"></iframe>`
}

// PublicWebOrigin 解析 SPA 前端源（用于嵌入壳内层绝对地址）。
// 优先 WEB_ORIGIN / PUBLIC_WEB_ORIGIN；否则取 CORS_ORIGINS 里非 API 主机的第一项。
func PublicWebOrigin() string {
	for _, key := range []string{"WEB_ORIGIN", "PUBLIC_WEB_ORIGIN"} {
		if v := strings.TrimSpace(os.Getenv(key)); v != "" {
			return strings.TrimRight(v, "/")
		}
	}
	origins := middleware.ParseCORSOrigins(os.Getenv("CORS_ORIGINS"))
	pick := ""
	for _, o := range origins {
		lo := strings.ToLower(o)
		if strings.Contains(lo, ".api.") || strings.Contains(lo, "://api.") {
			continue
		}
		pick = o
		break
	}
	if pick == "" && len(origins) > 0 {
		pick = origins[0]
	}
	return strings.TrimRight(pick, "/")
}

const shareEmbedProofTTL = 15 * time.Minute
const shareEmbedProofSkew = 60 * time.Second

// 公开默认 JWT 密钥：可被推算，不能用来对外签发可复用的 embed proof。
const shareEmbedDevJWTSecret = "metamatrix-dev-jwt-secret"

const ShareEmbedProofMessageType = "mm-share-embed-proof"
const ShareEmbedProofReadyType = "mm-share-embed-proof-ready"

var (
	shareEmbedEphemeral     []byte
	shareEmbedEphemeralOnce sync.Once
)

func shareEmbedSigningSecret() []byte {
	s := strings.TrimSpace(os.Getenv("JWT_SECRET"))
	if s != "" && s != shareEmbedDevJWTSecret {
		return []byte("mm-share-embed|" + s)
	}
	// 空或开发默认值：改用进程内随机密钥，外部无法推算；重启后旧 proof 失效。
	shareEmbedEphemeralOnce.Do(func() {
		b := make([]byte, 32)
		if _, err := rand.Read(b); err != nil {
			b = []byte(fmt.Sprintf("fallback-%d", time.Now().UnixNano()))
		}
		shareEmbedEphemeral = b
		log.Printf("knowledge embed: JWT_SECRET empty or default; using process-ephemeral HMAC key (proofs invalid after restart)")
	})
	out := make([]byte, 0, len("mm-share-embed|ephemeral|")+len(shareEmbedEphemeral))
	out = append(out, []byte("mm-share-embed|ephemeral|")...)
	out = append(out, shareEmbedEphemeral...)
	return out
}

// ShareEmbedUsesEphemeralSecret 表示当前未配置生产 JWT_SECRET（空或开发默认值）。
func ShareEmbedUsesEphemeralSecret() bool {
	s := strings.TrimSpace(os.Getenv("JWT_SECRET"))
	return s == "" || s == shareEmbedDevJWTSecret
}

// MakeShareEmbedProof 由嵌入壳签发短时 HMAC；内层经 postMessage 收取后再调 embed-check。
func MakeShareEmbedProof(token string, now time.Time) (proof string, exp int64) {
	token = strings.TrimSpace(token)
	exp = now.Add(shareEmbedProofTTL).Unix()
	mac := hmac.New(sha256.New, shareEmbedSigningSecret())
	_, _ = mac.Write([]byte(token + "\n" + strconv.FormatInt(exp, 10)))
	return hex.EncodeToString(mac.Sum(nil)), exp
}

// VerifyShareEmbedProof 校验壳签发的 ef/eexp；过期或篡改返回 false。
func VerifyShareEmbedProof(token, proof, expRaw string, now time.Time) bool {
	token = strings.TrimSpace(token)
	proof = strings.ToLower(strings.TrimSpace(proof))
	expRaw = strings.TrimSpace(expRaw)
	if token == "" || proof == "" || expRaw == "" {
		return false
	}
	exp, err := strconv.ParseInt(expRaw, 10, 64)
	if err != nil {
		return false
	}
	if now.After(time.Unix(exp, 0).Add(shareEmbedProofSkew)) {
		return false
	}
	mac := hmac.New(sha256.New, shareEmbedSigningSecret())
	_, _ = mac.Write([]byte(token + "\n" + expRaw))
	want := hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(proof), []byte(want))
}

// ShareEmbedInnerURL 嵌入壳内层分享页地址；只带 embedded=1，proof 不进 URL（防从壳 HTML 的 iframe src 抄走复用）。
func ShareEmbedInnerURL(token string) string {
	token = strings.TrimSpace(token)
	path := "/share/" + token + "?embedded=1"
	if base := PublicWebOrigin(); base != "" {
		return base + path
	}
	return path
}

// ShareEmbedPostMessageTarget 壳向内层 postMessage 的 targetOrigin；有前端源时锁定。
// 推不出前端源时返回空串：壳脚本改用壳自身 location.origin（内层此时为同源相对地址），不再回落 "*"，
// 避免内层被导航到其他源后壳仍把 proof 发给该窗口。
func ShareEmbedPostMessageTarget() string {
	if base := PublicWebOrigin(); base != "" {
		return base
	}
	return ""
}

// EmbedCodeIfAllowed 仅当配置了嵌入白名单时返回 iframe 片段。
// 嵌入地址走 API HTML 壳（带 CSP frame-ancestors），而不是 SPA 路由。
func EmbedCodeIfAllowed(tokenOrPath, origins string) string {
	if NormalizeEmbedOrigins(origins) == "" {
		return ""
	}
	token := strings.TrimSpace(tokenOrPath)
	token = strings.TrimPrefix(token, "/s/")
	token = strings.TrimPrefix(token, "/share/")
	if i := strings.IndexAny(token, "?#"); i >= 0 {
		token = token[:i]
	}
	if token == "" {
		return ""
	}
	// 经 nginx /api 反代到后端；HTML 响应带头 CSP，管得住父页面能否嵌入。
	return EmbedCode("/api/knowledge/shares/" + token + "/frame")
}

// OneTimeOpen 一次性链接用过之后不能再打开。
func OneTimeOpen(consumed bool) bool { return !consumed }

// CatalogLayout 只接受这四种排法。
func CatalogLayout(layout string) string {
	switch layout {
	case "gallery", "calendar", "board", "list":
		return layout
	default:
		return "list"
	}
}

// ---- 落库 -----------------------------------------------------------------

func (s *KnowledgeService) assertDocInProject(docID, projectID uuid.UUID) error {
	var n int64
	if err := s.db.Table("kb_documents").Where("id = ? AND project_id = ?", docID, projectID).Count(&n).Error; err != nil {
		return err
	}
	if n == 0 {
		return ErrDocumentNotFound
	}
	return nil
}

// PutReading 记下阅读位置。文档冻结与否不影响阅读。
func (s *KnowledgeService) PutReading(userID, projectID, docID uuid.UUID, anchor string, seen int, later bool) (*model.KnowledgeReadingState, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if err := s.assertDocInProject(docID, projectID); err != nil {
		return nil, err
	}
	if utf8.RuneCountInString(anchor) > 128 || seen < 0 {
		return nil, ErrValidation
	}
	now := time.Now().UTC()
	var row model.KnowledgeReadingState
	err := s.db.Where("user_id = ? AND doc_id = ?", userID, docID).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		row = model.KnowledgeReadingState{
			ID: uuid.New(), ProjectID: projectID, UserID: userID, DocID: docID,
			Anchor: anchor, SeenVersion: seen, ReadLater: later, UpdatedAt: now,
		}
		if err := s.db.Create(&row).Error; err != nil {
			return nil, err
		}
		return &row, nil
	}
	if err != nil {
		return nil, err
	}
	row.Anchor, row.SeenVersion, row.ReadLater, row.UpdatedAt = anchor, seen, later, now
	if err := s.db.Save(&row).Error; err != nil {
		return nil, err
	}
	return &row, nil
}

// GetReading 没有记录时返回零值，不报错。
func (s *KnowledgeService) GetReading(userID, projectID, docID uuid.UUID) (*model.KnowledgeReadingState, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var row model.KnowledgeReadingState
	err := s.db.Where("user_id = ? AND doc_id = ? AND project_id = ?", userID, docID, projectID).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return &model.KnowledgeReadingState{UserID: userID, DocID: docID, ProjectID: projectID}, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// ListReadLater 返回这个人标记为稍后读的文档。
func (s *KnowledgeService) ListReadLater(userID, projectID uuid.UUID) ([]model.KnowledgeReadingState, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []model.KnowledgeReadingState
	err := s.db.Where("user_id = ? AND project_id = ? AND read_later = ?", userID, projectID, true).
		Order("updated_at DESC").Find(&rows).Error
	return rows, err
}

// AddHighlight 加一条个人划线。同一篇最多 200 条。
func (s *KnowledgeService) AddHighlight(userID, projectID, docID uuid.UUID, quote string, start, end int) (*model.KnowledgePersonalHighlight, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if err := s.assertDocInProject(docID, projectID); err != nil {
		return nil, err
	}
	quote = strings.TrimSpace(quote)
	if quote == "" || utf8.RuneCountInString(quote) > 500 || start < 0 || end < start {
		return nil, ErrValidation
	}
	var n int64
	if err := s.db.Model(&model.KnowledgePersonalHighlight{}).Where("user_id = ? AND doc_id = ?", userID, docID).Count(&n).Error; err != nil {
		return nil, err
	}
	if n >= 200 {
		return nil, ErrValidation
	}
	row := model.KnowledgePersonalHighlight{
		ID: uuid.New(), ProjectID: projectID, UserID: userID, DocID: docID,
		Quote: quote, Start: start, End: end, CreatedAt: time.Now().UTC(),
	}
	if err := s.db.Create(&row).Error; err != nil {
		return nil, err
	}
	return &row, nil
}

// ListHighlights 只返回本人的划线。
func (s *KnowledgeService) ListHighlights(userID, projectID, docID uuid.UUID) ([]model.KnowledgePersonalHighlight, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []model.KnowledgePersonalHighlight
	err := s.db.Where("user_id = ? AND project_id = ? AND doc_id = ?", userID, projectID, docID).
		Order("start ASC").Find(&rows).Error
	return rows, err
}

// DeleteHighlight 只能删自己的。
func (s *KnowledgeService) DeleteHighlight(userID, projectID, id uuid.UUID) error {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return err
	}
	res := s.db.Where("id = ? AND user_id = ? AND project_id = ?", id, userID, projectID).Delete(&model.KnowledgePersonalHighlight{})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrDocumentNotFound
	}
	return nil
}

// PutDocPolicy 保存治理策略。冻结后仍然允许改策略本身，便于解冻。
func (s *KnowledgeService) PutDocPolicy(userID, projectID, docID uuid.UUID, in model.KnowledgeDocPolicy) (*model.KnowledgeDocPolicy, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if err := s.assertDocInProject(docID, projectID); err != nil {
		return nil, err
	}
	class := in.Classification
	if class == "" {
		class = "public"
	}
	if !classifications[class] || in.RetentionDays < 0 || in.RetentionDays > 3650 {
		return nil, ErrValidation
	}
	stage := in.ReviewStage
	if stage == "" {
		stage = "draft"
	}
	switch stage {
	case "draft", "write", "review", "approve", "published", "retracted":
	default:
		return nil, ErrValidation
	}
	now := time.Now().UTC()
	var row model.KnowledgeDocPolicy
	err := s.db.Where("doc_id = ?", docID).First(&row).Error
	fresh := false
	if errors.Is(err, gorm.ErrRecordNotFound) {
		row = model.KnowledgeDocPolicy{ID: uuid.New(), ProjectID: projectID, DocID: docID}
		fresh = true
	} else if err != nil {
		return nil, err
	}
	row.Classification = class
	row.Frozen = in.Frozen
	row.LegalHold = in.LegalHold
	row.RetentionDays = in.RetentionDays
	row.ReviewStage = stage
	row.PublishAt = in.PublishAt
	row.MinorEdit = in.MinorEdit
	row.OwnerID = in.OwnerID
	row.Tags = strings.TrimSpace(in.Tags)
	row.UpdatedAt = now
	if fresh {
		err = s.db.Create(&row).Error
	} else {
		err = s.db.Save(&row).Error
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// GetDocPolicy 没有策略时返回公开、未冻结的默认值。
func (s *KnowledgeService) GetDocPolicy(userID, projectID, docID uuid.UUID) (*model.KnowledgeDocPolicy, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if err := s.AssertDocClassificationAccess(userID, docID); err != nil {
		return nil, err
	}
	var row model.KnowledgeDocPolicy
	err := s.db.Where("doc_id = ? AND project_id = ?", docID, projectID).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return &model.KnowledgeDocPolicy{ProjectID: projectID, DocID: docID, Classification: "public", ReviewStage: "draft"}, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// CheckDocEdit 冻结中的文档拒绝覆盖保存。
func (s *KnowledgeService) CheckDocEdit(userID, projectID, docID uuid.UUID) error {
	row, err := s.GetDocPolicy(userID, projectID, docID)
	if err != nil {
		return err
	}
	if row.Frozen {
		return ErrDocFrozen
	}
	return nil
}

// ActReview 按动作推进评审阶段。
func (s *KnowledgeService) ActReview(userID, projectID, docID uuid.UUID, action string) (*model.KnowledgeDocPolicy, error) {
	row, err := s.GetDocPolicy(userID, projectID, docID)
	if err != nil {
		return nil, err
	}
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	owner := ""
	if row.OwnerID != nil {
		owner = row.OwnerID.String()
	}
	next, err := AdvanceReview(row.ReviewStage, action, owner, row.Tags)
	if err != nil {
		return nil, err
	}
	row.ReviewStage = next
	return s.PutDocPolicy(userID, projectID, docID, *row)
}

// RememberTitle 记录旧标题到文档的跳转。新旧相同则不记。
func (s *KnowledgeService) RememberTitle(userID, projectID, docID uuid.UUID, from string) (*model.KnowledgeTitleRedirect, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if err := s.assertDocInProject(docID, projectID); err != nil {
		return nil, err
	}
	from = strings.TrimSpace(from)
	if from == "" || utf8.RuneCountInString(from) > 255 {
		return nil, ErrValidation
	}
	var row model.KnowledgeTitleRedirect
	err := s.db.Where("project_id = ? AND from_title = ?", projectID, from).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		row = model.KnowledgeTitleRedirect{
			ID: uuid.New(), ProjectID: projectID, FromTitle: from, ToDocID: docID, CreatedAt: time.Now().UTC(),
		}
		if err := s.db.Create(&row).Error; err != nil {
			return nil, err
		}
		return &row, nil
	}
	if err != nil {
		return nil, err
	}
	row.ToDocID = docID
	if err := s.db.Save(&row).Error; err != nil {
		return nil, err
	}
	return &row, nil
}

// ResolveTitle 先看跳转表，再看现用标题。都没有则 Red 为 true。
func (s *KnowledgeService) ResolveTitle(userID, projectID uuid.UUID, title string) (WikiLink, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return WikiLink{}, err
	}
	title = strings.TrimSpace(title)
	if title == "" {
		return WikiLink{}, ErrValidation
	}
	var redir model.KnowledgeTitleRedirect
	err := s.db.Where("project_id = ? AND from_title = ?", projectID, title).First(&redir).Error
	if err == nil {
		return WikiLink{Title: title, DocID: redir.ToDocID.String()}, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return WikiLink{}, err
	}
	var ids []string
	err = s.db.Table("kb_nodes").
		Where("project_id = ? AND title = ? AND trashed_at IS NULL AND document_id IS NOT NULL", projectID, title).
		Limit(1).Pluck("document_id", &ids).Error
	if err != nil {
		return WikiLink{}, err
	}
	if len(ids) == 0 || ids[0] == "" {
		return WikiLink{Title: title, Red: true}, nil
	}
	return WikiLink{Title: title, DocID: ids[0]}, nil
}

// RequestAccess 对一篇文档发起访问申请。已有待处理申请时返回原来的那条。
func (s *KnowledgeService) RequestAccess(userID, projectID, docID uuid.UUID) (*model.KnowledgeAccessRequest, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if err := s.assertDocInProject(docID, projectID); err != nil {
		return nil, err
	}
	var row model.KnowledgeAccessRequest
	err := s.db.Where("doc_id = ? AND requester_id = ? AND status = ?", docID, userID, "pending").First(&row).Error
	if err == nil {
		return &row, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	now := time.Now().UTC()
	row = model.KnowledgeAccessRequest{
		ID: uuid.New(), ProjectID: projectID, DocID: docID, RequesterID: userID,
		Status: "pending", CreatedAt: now, UpdatedAt: now,
	}
	if err := s.db.Create(&row).Error; err != nil {
		return nil, err
	}
	return &row, nil
}

// DecideAccess 批准或拒绝。批准时把申请人写进节点的可见名单。
func (s *KnowledgeService) DecideAccess(userID, projectID, requestID uuid.UUID, approve bool) (*model.KnowledgeAccessRequest, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	var row model.KnowledgeAccessRequest
	if err := s.db.Where("id = ? AND project_id = ?", requestID, projectID).First(&row).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrDocumentNotFound
		}
		return nil, err
	}
	if row.Status != "pending" {
		return nil, ErrValidation
	}
	if approve {
		row.Status = "approved"
		if err := s.grantNodeReader(projectID, row.DocID, row.RequesterID); err != nil {
			return nil, err
		}
		if err := s.ensureSpaceEditor(userID, projectID, row.RequesterID); err != nil {
			return nil, err
		}
	} else {
		row.Status = "rejected"
	}
	row.UpdatedAt = time.Now().UTC()
	if err := s.db.Save(&row).Error; err != nil {
		return nil, err
	}
	return &row, nil
}

func (s *KnowledgeService) grantNodeReader(projectID, docID, userID uuid.UUID) error {
	type row struct {
		ID           uuid.UUID
		AllowedUsers string
	}
	var nodes []row
	if err := s.db.Table("kb_nodes").Select("id, allowed_users").
		Where("project_id = ? AND document_id = ?", projectID, docID).Find(&nodes).Error; err != nil {
		return err
	}
	uid := userID.String()
	for _, n := range nodes {
		parts := strings.FieldsFunc(n.AllowedUsers, func(r rune) bool { return r == ',' || r == ' ' })
		has := false
		for _, p := range parts {
			if p == uid {
				has = true
			}
		}
		if has {
			continue
		}
		next := uid
		if strings.TrimSpace(n.AllowedUsers) != "" {
			next = strings.Trim(n.AllowedUsers, ",") + "," + uid
		}
		if err := s.db.Table("kb_nodes").Where("id = ?", n.ID).Update("allowed_users", next).Error; err != nil {
			return err
		}
	}
	return nil
}

// ensureSpaceEditor 批准访问后把申请人提升为可编辑。已经是编辑或管理员时不动。
func (s *KnowledgeService) ensureSpaceEditor(actor, projectID, target uuid.UUID) error {
	if s.db == nil || !s.db.Migrator().HasTable("kb_members") || !s.db.Migrator().HasTable("core_users") {
		return nil
	}
	var n int64
	if err := s.db.Model(&model.User{}).Where("id = ?", target).Count(&n).Error; err != nil || n == 0 {
		return nil
	}
	role := lookupSpaceRole(s.db, target, projectID)
	if role == SpaceRoleAdmin || role == SpaceRoleEditor {
		return nil
	}
	now := time.Now().UTC()
	if role == "" {
		return s.db.Create(&model.KnowledgeMember{
			ID: uuid.New(), ProjectID: projectID, UserID: target, Role: SpaceRoleEditor,
			CreatedBy: actor, CreatedAt: now, UpdatedAt: now,
		}).Error
	}
	return s.db.Model(&model.KnowledgeMember{}).
		Where("project_id = ? AND user_id = ?", projectID, target).
		Updates(map[string]any{"role": SpaceRoleEditor, "updated_at": now}).Error
}

// PutCommentTask 给评论指定负责人、截止日期。解决时必须写原因。
func (s *KnowledgeService) PutCommentTask(userID, projectID, commentID uuid.UUID, assignee *uuid.UUID, due *time.Time, reason string, resolving bool) (*model.KnowledgeCommentTask, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	var n int64
	err := s.db.Table("kb_comments").
		Where("id = ? AND doc_id IN (SELECT id FROM kb_documents WHERE project_id = ?)", commentID, projectID).
		Count(&n).Error
	if err != nil {
		return nil, err
	}
	if n == 0 {
		return nil, ErrDocumentNotFound
	}
	reason = strings.TrimSpace(reason)
	if resolving && reason == "" {
		return nil, ErrValidation
	}
	if utf8.RuneCountInString(reason) > 200 {
		return nil, ErrValidation
	}
	var row model.KnowledgeCommentTask
	err = s.db.Where("comment_id = ?", commentID).First(&row).Error
	fresh := false
	if errors.Is(err, gorm.ErrRecordNotFound) {
		row = model.KnowledgeCommentTask{ID: uuid.New(), CommentID: commentID}
		fresh = true
	} else if err != nil {
		return nil, err
	}
	row.AssigneeID = assignee
	row.DueAt = due
	row.ResolveReason = reason
	row.UpdatedAt = time.Now().UTC()
	if fresh {
		err = s.db.Create(&row).Error
	} else {
		err = s.db.Save(&row).Error
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// AssignedComment 是指派给某人的未解决评论。
type AssignedComment struct {
	CommentID string     `json:"commentId"`
	DocID     string     `json:"docId"`
	Content   string     `json:"content"`
	DueAt     *time.Time `json:"dueAt,omitempty"`
}

// ListAssignedComments 返回指派给这个人、且评论尚未解决的条目。
func (s *KnowledgeService) ListAssignedComments(userID, projectID uuid.UUID) ([]AssignedComment, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	type join struct {
		CommentID uuid.UUID
		DocID     uuid.UUID
		Content   string
		DueAt     *time.Time
	}
	var rows []join
	err := s.db.Table("kb_comment_tasks AS t").
		Select("t.comment_id AS comment_id, c.doc_id AS doc_id, c.content AS content, t.due_at AS due_at").
		Joins("JOIN kb_comments c ON c.id = t.comment_id").
		Where("t.assignee_id = ? AND c.resolved = ? AND c.doc_id IN (SELECT id FROM kb_documents WHERE project_id = ?)", userID, false, projectID).
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	out := make([]AssignedComment, 0, len(rows))
	for _, r := range rows {
		out = append(out, AssignedComment{CommentID: r.CommentID.String(), DocID: r.DocID.String(), Content: r.Content, DueAt: r.DueAt})
	}
	return out, nil
}

// PutNotifyPref 保存通知偏好。
func (s *KnowledgeService) PutNotifyPref(userID, projectID uuid.UUID, in model.KnowledgeNotifyPref) (*model.KnowledgeNotifyPref, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if (in.QuietStart != "" || in.QuietEnd != "") && (!clockRe.MatchString(in.QuietStart) || !clockRe.MatchString(in.QuietEnd)) {
		return nil, ErrValidation
	}
	now := time.Now().UTC()
	var row model.KnowledgeNotifyPref
	err := s.db.Where("user_id = ? AND project_id = ?", userID, projectID).First(&row).Error
	fresh := false
	if errors.Is(err, gorm.ErrRecordNotFound) {
		row = model.KnowledgeNotifyPref{ID: uuid.New(), UserID: userID, ProjectID: projectID}
		fresh = true
	} else if err != nil {
		return nil, err
	}
	row.MentionsOnly = in.MentionsOnly
	row.QuietStart = in.QuietStart
	row.QuietEnd = in.QuietEnd
	row.MutedFolders = in.MutedFolders
	row.Digest = in.Digest
	row.UpdatedAt = now
	if fresh {
		err = s.db.Create(&row).Error
	} else {
		err = s.db.Save(&row).Error
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// GetNotifyPref 没有偏好时返回全开的默认值。
func (s *KnowledgeService) GetNotifyPref(userID, projectID uuid.UUID) (*model.KnowledgeNotifyPref, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var row model.KnowledgeNotifyPref
	err := s.db.Where("user_id = ? AND project_id = ?", userID, projectID).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return &model.KnowledgeNotifyPref{UserID: userID, ProjectID: projectID}, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// SaveCatalogView 保存一个会按检索式自动更新的视图。
func (s *KnowledgeService) SaveCatalogView(userID, projectID uuid.UUID, name, query, folder, layout string, shared bool, subscribed bool) (*model.KnowledgeCatalogView, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > 64 || utf8.RuneCountInString(query) > 255 {
		return nil, ErrValidation
	}
	now := time.Now().UTC()
	var row model.KnowledgeCatalogView
	err := s.db.Where("user_id = ? AND project_id = ? AND name = ?", userID, projectID, name).First(&row).Error
	fresh := false
	if errors.Is(err, gorm.ErrRecordNotFound) {
		row = model.KnowledgeCatalogView{ID: uuid.New(), UserID: userID, ProjectID: projectID, Name: name, CreatedAt: now}
		fresh = true
	} else if err != nil {
		return nil, err
	}
	row.Query, row.FolderID, row.Layout, row.Shared, row.Subscribed, row.UpdatedAt = query, folder, CatalogLayout(layout), shared, subscribed, now
	if fresh {
		err = s.db.Create(&row).Error
	} else {
		err = s.db.Save(&row).Error
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

// ListCatalogViews 返回这个人在空间里保存的视图。
func (s *KnowledgeService) ListCatalogViews(userID, projectID uuid.UUID) ([]model.KnowledgeCatalogView, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []model.KnowledgeCatalogView
	// 自己的视图 + 同项目他人共享的视图，其他人可直接打开使用。
	err := s.db.Where("project_id = ? AND (user_id = ? OR shared = ?)", projectID, userID, true).
		Order("shared DESC").Order("name ASC").Find(&rows).Error
	return rows, err
}

// MoveSubtree 把一棵目录连同正文搬到另一个项目（也可以仍在本项目里换父级）。
func (s *KnowledgeService) MoveSubtree(userID, fromProject, toProject, root uuid.UUID, newParent *uuid.UUID) ([]uuid.UUID, error) {
	if err := s.assertSpaceAccess(userID, fromProject, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if toProject != fromProject {
		if err := s.assertSpaceAccess(userID, toProject, SpaceRoleEditor); err != nil {
			return nil, err
		}
	}
	type nrow struct {
		ID       uuid.UUID
		ParentID *uuid.UUID
	}
	var nodes []nrow
	if err := s.db.Table("kb_nodes").Select("id, parent_id").Where("project_id = ?", fromProject).Find(&nodes).Error; err != nil {
		return nil, err
	}
	trees := make([]TreeNode, 0, len(nodes))
	for _, n := range nodes {
		parent := ""
		if n.ParentID != nil {
			parent = n.ParentID.String()
		}
		trees = append(trees, TreeNode{ID: n.ID.String(), Parent: parent})
	}
	raw := SubtreeIDs(trees, root.String())
	if len(raw) == 0 {
		return nil, ErrNodeNotFound
	}
	ids := make([]uuid.UUID, 0, len(raw))
	for _, id := range raw {
		parsed, err := uuid.Parse(id)
		if err != nil {
			return nil, err
		}
		if newParent != nil && parsed == *newParent {
			return nil, ErrNodeCycle
		}
		ids = append(ids, parsed)
	}
	if err := s.db.Table("kb_nodes").Where("id IN ?", ids).Update("project_id", toProject).Error; err != nil {
		return nil, err
	}
	if err := s.db.Table("kb_nodes").Where("id = ?", root).Update("parent_id", newParent).Error; err != nil {
		return nil, err
	}
	var docIDs []uuid.UUID
	if err := s.db.Table("kb_nodes").Where("id IN ? AND document_id IS NOT NULL", ids).Pluck("document_id", &docIDs).Error; err != nil {
		return nil, err
	}
	if len(docIDs) > 0 {
		if err := s.db.Table("kb_documents").Where("id IN ?", docIDs).Update("project_id", toProject).Error; err != nil {
			return nil, err
		}
	}
	return ids, nil
}

func (s *KnowledgeService) docMarkedMinor(docID uuid.UUID) bool {
	var flags []bool
	err := s.db.Table("kb_doc_policies").Where("doc_id = ?", docID).Limit(1).Pluck("minor_edit", &flags).Error
	return err == nil && len(flags) == 1 && flags[0]
}

// SuggestTitle 在标题列表里找和输入只差一个字、或互相包含的标题，给搜索「是不是要找」。
func SuggestTitle(query string, titles []string) string {
	query = strings.TrimSpace(query)
	if query == "" {
		return ""
	}
	for _, title := range titles {
		if title == query {
			return ""
		}
	}
	best := ""
	for _, title := range titles {
		if strings.Contains(title, query) || strings.Contains(query, title) {
			return title
		}
		if editDistance(query, title) == 1 && (best == "" || len([]rune(title)) < len([]rune(best))) {
			best = title
		}
	}
	return best
}

func editDistance(a, b string) int {
	ar, br := []rune(a), []rune(b)
	if abs(len(ar)-len(br)) > 1 {
		return 2
	}
	if len(ar) < len(br) {
		ar, br = br, ar
	}
	diff := 0
	j := 0
	for i := 0; i < len(br); i++ {
		if j < len(ar) && ar[j] == br[i] {
			j++
			continue
		}
		diff++
		if diff > 1 {
			return diff
		}
		if len(ar) == len(br) {
			j++
		}
	}
	if j < len(ar) {
		diff += len(ar) - j
	}
	return diff
}

func abs(n int) int {
	if n < 0 {
		return -n
	}
	return n
}

func missingRelation(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "no such table") || strings.Contains(msg, "does not exist")
}

// docsFrozen 判断这批节点里是否有冻结文档。策略表还没建时不拦截删除。
func (s *KnowledgeService) docsFrozen(tx *gorm.DB, nodeIDs []uuid.UUID) (bool, error) {
	if len(nodeIDs) == 0 {
		return false, nil
	}
	var n int64
	err := tx.Table("kb_doc_policies").
		Where("frozen = ? AND doc_id IN (SELECT document_id FROM kb_nodes WHERE id IN ? AND document_id IS NOT NULL)", true, nodeIDs).
		Count(&n).Error
	if missingRelation(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

// rejectClassifiedShare 密级为 secret，或 internal 的对外分享，直接拒绝。
// 策略表不存在或这篇没有策略时保持原来的分享行为。
func (s *KnowledgeService) rejectClassifiedShare(docID uuid.UUID) error {
	var classes []string
	err := s.db.Table("kb_doc_policies").Where("doc_id = ?", docID).Limit(1).Pluck("classification", &classes).Error
	if err != nil || len(classes) == 0 || strings.TrimSpace(classes[0]) == "" {
		return nil
	}
	return CanShareClass(classes[0], true)
}

// rejectBeforePublish 还没到发布时间的文档不能对外分享。
func (s *KnowledgeService) rejectBeforePublish(docID uuid.UUID) error {
	type row struct {
		PublishAt *time.Time
	}
	var rows []row
	err := s.db.Table("kb_doc_policies").Select("publish_at").Where("doc_id = ?", docID).Limit(1).Scan(&rows).Error
	if err != nil || len(rows) == 0 || rows[0].PublishAt == nil {
		return nil
	}
	if !ScheduledLive(rows[0].PublishAt, time.Now().UTC()) {
		return ErrReviewBlocked
	}
	return nil
}

// PromoteScheduled 把已到发布时间、且停在待发布阶段的文档标成已发布。
func (s *KnowledgeService) PromoteScheduled(userID, projectID uuid.UUID, now time.Time) (int, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return 0, err
	}
	type row struct {
		DocID     uuid.UUID
		PublishAt *time.Time
		Stage     string
	}
	var rows []row
	err := s.db.Table("kb_doc_policies").
		Select("doc_id, publish_at, review_stage AS stage").
		Where("project_id = ? AND review_stage = ?", projectID, "approve").
		Scan(&rows).Error
	if missingRelation(err) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	n := 0
	for _, row := range rows {
		if row.PublishAt == nil || !ScheduledLive(row.PublishAt, now) {
			continue
		}
		res := s.db.Table("kb_doc_policies").Where("doc_id = ? AND review_stage = ?", row.DocID, "approve").
			Update("review_stage", "published")
		if res.Error != nil {
			return n, res.Error
		}
		n += int(res.RowsAffected)
	}
	return n, nil
}

// SuggestSearch 用当前项目的标题给一个接近的搜索词。没有接近项时返回空串。
func (s *KnowledgeService) SuggestSearch(userID, projectID uuid.UUID, query string) (string, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return "", err
	}
	var titles []string
	if err := s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND trashed_at IS NULL", projectID).
		Limit(300).Pluck("title", &titles).Error; err != nil {
		return "", err
	}
	return SuggestTitle(query, titles), nil
}

// RememberSearch 记下一次检索。同一个人同一个词只保留最新一条。
func (s *KnowledgeService) RememberSearch(userID, projectID uuid.UUID, query string) error {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return err
	}
	query = strings.TrimSpace(query)
	if query == "" || utf8.RuneCountInString(query) > 255 {
		return ErrValidation
	}
	now := time.Now().UTC()
	res := s.db.Model(&model.KnowledgeSearchHistory{}).
		Where("user_id = ? AND project_id = ? AND query = ?", userID, projectID, query).
		Update("created_at", now)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected > 0 {
		return nil
	}
	return s.db.Create(&model.KnowledgeSearchHistory{
		ID: uuid.New(), UserID: userID, ProjectID: projectID, Query: query, CreatedAt: now,
	}).Error
}

// ListSearchHistory 返回这个人最近搜过的词，新的在前。
func (s *KnowledgeService) ListSearchHistory(userID, projectID uuid.UUID, limit int) ([]string, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	var rows []model.KnowledgeSearchHistory
	if err := s.db.Where("user_id = ? AND project_id = ?", userID, projectID).
		Order("created_at DESC").Limit(limit).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]string, 0, len(rows))
	for _, row := range rows {
		out = append(out, row.Query)
	}
	return out, nil
}

// ForgetSearch 删掉一条检索历史，其它词保留。
func (s *KnowledgeService) ForgetSearch(userID, projectID uuid.UUID, query string) error {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return err
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return ErrValidation
	}
	return s.db.Where("user_id = ? AND project_id = ? AND query = ?", userID, projectID, query).
		Delete(&model.KnowledgeSearchHistory{}).Error
}

// UnreadDoc 是读者还没看过最新版本的文档。
type UnreadDoc struct {
	DocID   uuid.UUID `json:"docId"`
	Title   string    `json:"title"`
	Seen    int       `json:"seen"`
	Current int       `json:"current"`
}

// ListUnread 比较阅读记录和文档版本。没读过的文档也算未读。
func (s *KnowledgeService) ListUnread(userID, projectID uuid.UUID) ([]UnreadDoc, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	type row struct {
		ID      uuid.UUID
		Title   string
		Version int
		Seen    int
	}
	var rows []row
	err := s.db.Table("kb_documents AS d").
		Select("d.id AS id, d.title AS title, d.save_version AS version, COALESCE(r.seen_version, 0) AS seen").
		Joins("LEFT JOIN kb_reading_states r ON r.doc_id = d.id AND r.user_id = ?", userID).
		Where("d.project_id = ? AND d.save_version > COALESCE(r.seen_version, 0)", projectID).
		Order("d.updated_at DESC").Limit(50).
		Scan(&rows).Error
	if missingRelation(err) {
		return []UnreadDoc{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := make([]UnreadDoc, 0, len(rows))
	for _, row := range rows {
		out = append(out, UnreadDoc{DocID: row.ID, Title: row.Title, Seen: row.Seen, Current: row.Version})
	}
	return out, nil
}

// CommentedDoc 是当前用户评论过的文档。
type CommentedDoc struct {
	DocID uuid.UUID `json:"docId"`
	Title string    `json:"title"`
}

// ListCommented 列出这个人评论过的文档，不按知识库拆开。
func (s *KnowledgeService) ListCommented(userID, projectID uuid.UUID) ([]CommentedDoc, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []CommentedDoc
	err := s.db.Raw(`
SELECT d.id AS doc_id, d.title AS title
FROM kb_documents d
WHERE d.project_id = ?
  AND d.id IN (SELECT doc_id FROM kb_comments WHERE author_user_id = ?)
ORDER BY d.updated_at DESC
LIMIT 50`, projectID, userID).Scan(&rows).Error
	if missingRelation(err) {
		return []CommentedDoc{}, nil
	}
	if err != nil {
		return nil, err
	}
	return rows, nil
}

// noteCommentUnread 新评论让其他已经读完的人重新变成未读。评论作者自己不算。
func (s *KnowledgeService) noteCommentUnread(docID, author uuid.UUID) {
	if s.db == nil || !s.db.Migrator().HasTable("kb_reading_states") {
		return
	}
	_ = s.db.Exec(
		`UPDATE kb_reading_states SET seen_version = seen_version - 1 WHERE doc_id = ? AND user_id <> ? AND seen_version > 0`,
		docID, author,
	).Error
}

// DigestLine 把一批事件收成一条摘要。
func DigestLine(rows []model.KnowledgeEvent) string {
	if len(rows) == 0 {
		return ""
	}
	counts := map[string]int{}
	order := make([]string, 0)
	for _, row := range rows {
		if counts[row.EventType] == 0 {
			order = append(order, row.EventType)
		}
		counts[row.EventType]++
	}
	parts := make([]string, 0, len(order))
	for _, kind := range order {
		parts = append(parts, fmt.Sprintf("%s %d", kind, counts[kind]))
	}
	return fmt.Sprintf("摘要：%d 条更新（%s）", len(rows), strings.Join(parts, "，"))
}

func (s *KnowledgeService) digestEnabled(userID, projectID uuid.UUID) bool {
	if s.db == nil || !s.db.Migrator().HasTable("kb_notify_prefs") {
		return false
	}
	var pref model.KnowledgeNotifyPref
	if err := s.db.Where("user_id = ? AND project_id = ?", userID, projectID).First(&pref).Error; err != nil {
		return false
	}
	return pref.Digest
}

// EvidenceText 把标题、评论和版本备注收成一段文字，便于取证导出。
func (s *KnowledgeService) EvidenceText(userID, projectID, docID uuid.UUID) (string, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return "", err
	}
	if err := s.assertDocInProject(docID, projectID); err != nil {
		return "", err
	}
	var title string
	_ = s.db.Table("kb_documents").Select("title").Where("id = ?", docID).Scan(&title)
	var comments []string
	_ = s.db.Table("kb_comments").Where("doc_id = ?", docID).Order("created_at ASC").Pluck("content", &comments)
	var labels []string
	_ = s.db.Table("kb_doc_versions").Where("document_id = ?", docID).Order("created_at ASC").Pluck("label", &labels)
	var b strings.Builder
	b.WriteString("# ")
	if title == "" {
		title = "未命名"
	}
	b.WriteString(title)
	b.WriteString("\n\n## 评论\n")
	if len(comments) == 0 {
		b.WriteString("（无）\n")
	}
	for _, c := range comments {
		b.WriteString("- ")
		b.WriteString(c)
		b.WriteString("\n")
	}
	b.WriteString("\n## 审计\n")
	type auditRow struct {
		Action string
		Detail string
	}
	var audits []auditRow
	if err := s.db.Table("kb_doc_audit_events").Select("action, detail").
		Where("document_id = ?", docID).Order("created_at DESC").Limit(20).Scan(&audits).Error; err == nil {
		if len(audits) == 0 {
			b.WriteString("（无）\n")
		}
		for _, row := range audits {
			b.WriteString("- ")
			b.WriteString(row.Action)
			if row.Detail != "" {
				b.WriteString(" ")
				b.WriteString(row.Detail)
			}
			b.WriteString("\n")
		}
	}
	b.WriteString("\n## 分享打开\n")
	type shareOpen struct {
		Payload string
	}
	var opens []shareOpen
	if err := s.db.Table("kb_events").Select("payload").
		Where("document_id = ? AND event_type = ?", docID, "share.access").
		Order("created_at DESC").Limit(20).Scan(&opens).Error; err == nil {
		if len(opens) == 0 {
			b.WriteString("（无）\n")
		}
		for _, row := range opens {
			b.WriteString("- ")
			if strings.TrimSpace(row.Payload) == "" {
				b.WriteString("打开")
			} else {
				b.WriteString(row.Payload)
			}
			b.WriteString("\n")
		}
	}
	b.WriteString("\n## 版本\n")
	if len(labels) == 0 {
		b.WriteString("（无）\n")
	}
	for _, label := range labels {
		if strings.TrimSpace(label) == "" {
			label = "未命名版本"
		}
		b.WriteString("- ")
		b.WriteString(label)
		b.WriteString("\n")
	}
	return b.String(), nil
}

// TransferDocument 把文档所有权交给另一个用户。只有当前所有者可以转。
func (s *KnowledgeService) TransferDocument(actor, docID, newOwner uuid.UUID) error {
	if newOwner == uuid.Nil || newOwner == actor {
		return ErrValidation
	}
	var owners []string
	err := s.db.Table("kb_documents").Where("id = ?", docID).Limit(1).Pluck("owner_user_id", &owners).Error
	if err != nil || len(owners) == 0 || strings.TrimSpace(owners[0]) == "" {
		return ErrDocumentNotFound
	}
	owner, err := uuid.Parse(owners[0])
	if err != nil {
		return ErrDocumentNotFound
	}
	if owner != actor {
		return ErrSpaceForbidden
	}
	res := s.db.Table("kb_documents").Where("id = ?", docID).Updates(map[string]any{
		"owner_user_id": newOwner,
		"owner_epoch":   gorm.Expr("COALESCE(owner_epoch, 0) + 1"),
	})
	return res.Error
}

// RecordEditSummary 把一句编辑摘要写进知识库事件流。
func (s *KnowledgeService) RecordEditSummary(userID, projectID, docID uuid.UUID, summary string) error {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return err
	}
	summary = strings.TrimSpace(summary)
	if summary == "" || utf8.RuneCountInString(summary) > 200 {
		return ErrValidation
	}
	if err := s.assertDocInProject(docID, projectID); err != nil {
		return err
	}
	return s.AppendEvent(s.db, projectID, "doc.summary", nil, &docID, userID, summary)
}

// allowInApp 按个人通知偏好决定要不要写站内通知。没有偏好或表不存在时照常发送。
func (s *KnowledgeService) allowInApp(userID, docID uuid.UUID, kind string, now time.Time) bool {
	if s.docMarkedMinor(docID) && kind != "mention" {
		return false
	}
	var projectID uuid.UUID
	if err := s.db.Table("kb_documents").Select("project_id").Where("id = ?", docID).Scan(&projectID).Error; err != nil || projectID == uuid.Nil {
		return true
	}
	var pref model.KnowledgeNotifyPref
	err := s.db.Where("user_id = ? AND project_id = ?", userID, projectID).First(&pref).Error
	if err != nil {
		return true
	}
	return AllowPush(pref.MentionsOnly, pref.Digest, false, InQuietHours(now, pref.QuietStart, pref.QuietEnd), kind)
}

func searchBoolActive(raw string) bool {
	padded := " " + strings.ToUpper(raw) + " "
	return strings.Contains(padded, " OR ") || strings.Contains(padded, " NOT ") || strings.Contains(raw, "或") || strings.Contains(raw, " -") || strings.Contains(raw, "-tag:") || strings.Contains(raw, "-标题:")
}

// filterSearchHits 只在查询含 OR / NOT / 排除语法时收紧结果，普通关键词保持原样。
func filterSearchHits(raw string, hits []KnowledgeSearchHit) []KnowledgeSearchHit {
	if !searchBoolActive(raw) || len(hits) == 0 {
		return hits
	}
	groups := ParseSearchBool(raw)
	if len(groups) == 0 {
		return hits
	}
	out := make([]KnowledgeSearchHit, 0, len(hits))
	for _, hit := range hits {
		groupsWithoutFolder := make([]SearchGroup, 0, len(groups))
		for _, g := range groups {
			ng := SearchGroup{}
			for _, atom := range g.Atoms {
				if atom.Field == "folder" {
					continue
				}
				ng.Atoms = append(ng.Atoms, atom)
			}
			if len(ng.Atoms) > 0 {
				groupsWithoutFolder = append(groupsWithoutFolder, ng)
			}
		}
		if len(groupsWithoutFolder) == 0 || MatchSearch(groupsWithoutFolder, SearchDoc{
			Title: hit.Title, Tags: strings.FieldsFunc(hit.Tags, func(r rune) bool { return r == ',' || r == ' ' }),
			Author: hit.Author, Text: hit.Snippet + "\n" + hit.Summary,
		}) {
			out = append(out, hit)
		}
	}
	return out
}

// MoveNodeToSpace 把节点和它的子孙挪到同一个项目的另一个知识库。
func (s *KnowledgeService) MoveNodeToSpace(ownerID, projectID, nodeID, spaceID uuid.UUID, parentID *uuid.UUID) (*model.KnowledgeNode, error) {
	if _, err := s.loadSpace(ownerID, projectID, spaceID); err != nil {
		return nil, err
	}
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	if parentID != nil {
		if *parentID == nodeID {
			return nil, ErrNodeCycle
		}
		parent, err := s.getWritableNode(ownerID, projectID, *parentID)
		if err != nil {
			return nil, err
		}
		if parent.SpaceID == nil || *parent.SpaceID != spaceID {
			return nil, ErrValidation
		}
		if err := s.assertParentCycle(ownerID, projectID, parentID, &nodeID); err != nil {
			return nil, err
		}
	}
	err = s.db.Transaction(func(tx *gorm.DB) error {
		descendants, err := s.collectDescendants(tx, projectID, node.ID)
		if err != nil {
			return err
		}
		ids := append(descendants, node.ID)
		now := time.Now().UTC()
		if err := tx.Model(&model.KnowledgeNode{}).Where("id IN ?", ids).
			Updates(map[string]any{"space_id": spaceID, "updated_at": now}).Error; err != nil {
			return err
		}
		return tx.Model(&model.KnowledgeNode{}).Where("id = ?", nodeID).
			Updates(map[string]any{"parent_id": parentID, "updated_at": now}).Error
	})
	if err != nil {
		return nil, err
	}
	return s.getWritableNode(ownerID, projectID, nodeID)
}

// DueRetention 是已超过保留天数的文档。
type DueRetention struct {
	DocID uuid.UUID `json:"docId"`
	Title string    `json:"title"`
	Days  int       `json:"days"`
}

// ListDueRetention 列出保留期已到的文档。天数为 0 的策略不算。
func (s *KnowledgeService) ListDueRetention(userID, projectID uuid.UUID, now time.Time) ([]DueRetention, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	type row struct {
		DocID     uuid.UUID
		Days      int
		UpdatedAt time.Time
		Title     string
	}
	var rows []row
	err := s.db.Table("kb_doc_policies AS p").
		Select("p.doc_id AS doc_id, p.retention_days AS days, d.updated_at AS updated_at, d.title AS title").
		Joins("JOIN kb_documents d ON d.id = p.doc_id").
		Where("p.project_id = ? AND p.retention_days > 0", projectID).
		Scan(&rows).Error
	if missingRelation(err) {
		return []DueRetention{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := make([]DueRetention, 0)
	for _, row := range rows {
		if RetentionDue(row.UpdatedAt, row.Days, now) {
			out = append(out, DueRetention{DocID: row.DocID, Title: row.Title, Days: row.Days})
		}
	}
	return out, nil
}

// NeighborDocs 是同一父级里按排序相邻的两篇，并附带同级列表供下拉切换。
type NeighborDocs struct {
	PrevID   string        `json:"prevId"`
	NextID   string        `json:"nextId"`
	Siblings []SiblingItem `json:"siblings,omitempty"`
}

// SiblingItem 是同级节点条目。
type SiblingItem struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	NodeType string `json:"nodeType"`
}

// Neighbors 返回同一父级、同一知识库里的上一篇和下一篇。
func (s *KnowledgeService) Neighbors(userID, projectID, nodeID uuid.UUID) (*NeighborDocs, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var node model.KnowledgeNode
	if err := s.db.Where("id = ? AND project_id = ?", nodeID, projectID).First(&node).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrNodeNotFound
		}
		return nil, err
	}
	q := s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND trashed_at IS NULL", projectID)
	if node.ParentID == nil {
		q = q.Where("parent_id IS NULL")
	} else {
		q = q.Where("parent_id = ?", *node.ParentID)
	}
	if node.SpaceID != nil {
		q = q.Where("space_id = ?", *node.SpaceID)
	}
	var rows []model.KnowledgeNode
	if err := q.Order("sort_order ASC").Order("title ASC").Find(&rows).Error; err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.ID.String())
	}
	prev, next := SiblingNav(ids, nodeID.String())
	siblings := make([]SiblingItem, 0, len(rows))
	for _, row := range rows {
		title := strings.TrimSpace(row.Title)
		if title == "" {
			title = "未命名"
		}
		siblings = append(siblings, SiblingItem{ID: row.ID.String(), Title: title, NodeType: row.NodeType})
		if len(siblings) >= 80 {
			break
		}
	}
	return &NeighborDocs{PrevID: prev, NextID: next, Siblings: siblings}, nil
}

func (s *KnowledgeService) forgetDocSideData(docID uuid.UUID) error {
	tables := []struct {
		table string
		col   string
	}{
		{"kb_reading_states", "doc_id"},
		{"kb_personal_highlights", "doc_id"},
		{"kb_doc_policies", "doc_id"},
		{"kb_title_redirects", "to_doc_id"},
		{"kb_access_requests", "doc_id"},
		{"kb_doc_audit_events", "document_id"},
	}
	for _, item := range tables {
		err := s.db.Exec("DELETE FROM "+item.table+" WHERE "+item.col+" = ?", docID).Error
		if err != nil && !missingRelation(err) {
			return err
		}
	}
	return nil
}

// forgetDocsInSpace 清掉这个知识库里文档的阅读、高亮、策略和审计。
func (s *KnowledgeService) forgetDocsInSpace(spaceID uuid.UUID) error {
	var ids []string
	err := s.db.Table("kb_nodes").Where("space_id = ? AND document_id IS NOT NULL", spaceID).Pluck("document_id", &ids).Error
	if err != nil {
		if missingRelation(err) {
			return nil
		}
		return err
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if seen[id] || strings.TrimSpace(id) == "" {
			continue
		}
		seen[id] = true
		docID, err := uuid.Parse(id)
		if err != nil {
			continue
		}
		if err := s.forgetDocSideData(docID); err != nil {
			return err
		}
	}
	return nil
}

var requiredHeadingRe = regexp.MustCompile(`(?is)<h[1-6]\b([^>]*)>(.*?)</h[1-6]>`)
var requiredAttrRe = regexp.MustCompile(`(?i)(?:^|\s)data-required(?:\s*=\s*["']1["'])?(?:\s|$)`)

// RequiredHeadings 取出模板里标了 data-required 的标题文字。
func RequiredHeadings(html string) []string {
	var out []string
	for _, match := range requiredHeadingRe.FindAllStringSubmatch(html, -1) {
		if !requiredAttrRe.MatchString(match[1]) {
			continue
		}
		text := plainText(match[2])
		if text != "" {
			out = append(out, text)
		}
	}
	return out
}

// MissingSections 返回模板要求、正文里还没有同名标题的章节。
func MissingSections(templateHTML, docHTML string) []string {
	have := map[string]bool{}
	for _, match := range requiredHeadingRe.FindAllStringSubmatch(docHTML, -1) {
		text := plainText(match[2])
		if text != "" {
			have[text] = true
		}
	}
	var missing []string
	for _, title := range RequiredHeadings(templateHTML) {
		if !have[title] {
			missing = append(missing, title)
		}
	}
	return missing
}

// shareDownloadAllowed 秘密文档的分享页不能下载或复制。没有密级时允许。
func shareDownloadAllowed(class string) bool {
	return strings.ToLower(strings.TrimSpace(class)) != "secret"
}

func (s *KnowledgeService) docShareDownloadAllowed(docID uuid.UUID) bool {
	var classes []string
	err := s.db.Table("kb_doc_policies").Where("doc_id = ?", docID).Limit(1).Pluck("classification", &classes).Error
	if err != nil || len(classes) == 0 {
		return true
	}
	return shareDownloadAllowed(classes[0])
}

// MissingTemplateSections 用文档所在库的默认模板，列出正文还缺的必填章节。
func (s *KnowledgeService) MissingTemplateSections(userID, projectID, docID uuid.UUID) ([]string, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if err := s.assertDocInProject(docID, projectID); err != nil {
		return nil, err
	}
	var spaceIDs []string
	if err := s.db.Table("kb_nodes").Where("document_id = ? AND project_id = ?", docID, projectID).Limit(1).Pluck("space_id", &spaceIDs).Error; err != nil || len(spaceIDs) == 0 || strings.TrimSpace(spaceIDs[0]) == "" {
		return []string{}, nil
	}
	var tplIDs []string
	if err := s.db.Table("kb_spaces").Where("id = ?", spaceIDs[0]).Limit(1).Pluck("default_template_id", &tplIDs).Error; err != nil || len(tplIDs) == 0 || strings.TrimSpace(tplIDs[0]) == "" {
		return []string{}, nil
	}
	var htmls []string
	if err := s.db.Table("kb_templates").Where("id = ?", strings.TrimSpace(tplIDs[0])).Limit(1).Pluck("html", &htmls).Error; err != nil || len(htmls) == 0 {
		return []string{}, nil
	}
	var raw []string
	_ = s.db.Table("kb_documents").Where("id = ?", docID).Limit(1).Pluck("current_data", &raw)
	docHTML := ""
	if len(raw) > 0 {
		var payload struct {
			HTML string `json:"html"`
		}
		if json.Unmarshal([]byte(raw[0]), &payload) == nil {
			docHTML = payload.HTML
		}
	}
	missing := MissingSections(htmls[0], docHTML)
	if missing == nil {
		missing = []string{}
	}
	return missing, nil
}

// ExtractSection 从 HTML 里取出某个标题及其后文，直到同级或更高级标题。
func ExtractSection(html, heading string) string {
	heading = strings.TrimSpace(plainText(heading))
	if heading == "" || strings.TrimSpace(html) == "" {
		return ""
	}
	matches := requiredHeadingRe.FindAllStringSubmatchIndex(html, -1)
	for i, match := range matches {
		if len(match) < 6 || match[4] < 0 {
			continue
		}
		if plainText(html[match[4]:match[5]]) != heading {
			continue
		}
		level := headingLevel(html[match[0]:match[1]])
		end := len(html)
		for _, next := range matches[i+1:] {
			if headingLevel(html[next[0]:next[1]]) <= level {
				end = next[0]
				break
			}
		}
		return strings.TrimSpace(html[match[0]:end])
	}
	return ""
}

func headingLevel(tag string) int {
	lower := strings.ToLower(tag)
	if len(lower) < 3 || lower[0] != '<' || lower[1] != 'h' || lower[2] < '1' || lower[2] > '6' {
		return 6
	}
	return int(lower[2] - '0')
}

// VersionSection 从一条历史版本里取出指定标题下的那段正文。
func (s *KnowledgeService) VersionSection(userID, docID, versionID uuid.UUID, heading string) (string, error) {
	if _, err := s.accessDocument(userID, docID, SpaceRoleViewer); err != nil {
		return "", err
	}
	var html string
	if err := s.db.Table("kb_doc_versions").Select("html").
		Where("id = ? AND document_id = ?", versionID, docID).Scan(&html).Error; err != nil {
		return "", err
	}
	section := ExtractSection(html, heading)
	if section == "" {
		return "", ErrValidation
	}
	return section, nil
}

// ReplaceSection 用一段新正文换掉同名标题下的原段落。正文里没有这个标题时接到末尾。
func ReplaceSection(docHTML, heading, section string) string {
	section = strings.TrimSpace(section)
	if section == "" {
		return docHTML
	}
	heading = strings.TrimSpace(plainText(heading))
	if heading == "" {
		if strings.TrimSpace(docHTML) == "" {
			return section
		}
		return strings.TrimSpace(docHTML) + section
	}
	matches := requiredHeadingRe.FindAllStringSubmatchIndex(docHTML, -1)
	for i, match := range matches {
		if len(match) < 6 || match[4] < 0 || plainText(docHTML[match[4]:match[5]]) != heading {
			continue
		}
		level := headingLevel(docHTML[match[0]:match[1]])
		end := len(docHTML)
		for _, next := range matches[i+1:] {
			if headingLevel(docHTML[next[0]:next[1]]) <= level {
				end = next[0]
				break
			}
		}
		return strings.TrimSpace(docHTML[:match[0]] + section + docHTML[end:])
	}
	if strings.TrimSpace(docHTML) == "" {
		return section
	}
	return strings.TrimSpace(docHTML) + section
}

// ApplyVersionSection 把历史版本里的一节写回当前正文。冻结的文档连所有者也不能改。
func (s *KnowledgeService) ApplyVersionSection(userID, docID, versionID uuid.UUID, heading string) error {
	doc, err := s.accessDocument(userID, docID, SpaceRoleEditor)
	if err != nil {
		return err
	}
	if doc.ProjectID != nil {
		if err := s.CheckDocEdit(userID, *doc.ProjectID, docID); err != nil {
			return err
		}
	} else if frozen, ferr := documentFrozen(s.db, docID); ferr != nil {
		return ferr
	} else if frozen {
		return ErrDocFrozen
	}
	section, err := s.VersionSection(userID, docID, versionID, heading)
	if err != nil {
		return err
	}
	next := ReplaceSection(documentHTML(doc), heading, section)
	payload := map[string]any{}
	if len(doc.CurrentData) > 0 {
		_ = json.Unmarshal(doc.CurrentData, &payload)
	}
	if payload == nil {
		payload = map[string]any{}
	}
	payload["html"] = next
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return s.db.Table("kb_documents").Where("id = ?", docID).Updates(map[string]any{
		"current_data": datatypes.JSON(raw),
		"content_text": plainText(next),
		"updated_at":   time.Now().UTC(),
	}).Error
}

// RestoreVersion 把某个历史版本整篇写回当前正文（清单 015：AI 改写的整体撤回）。
//
// 与 ApplyVersionSection 的区别：那个只回写一节，这里回写整篇。
// 权限、冻结、编辑策略的判定与保存正文保持一致，避免绕过只读限制。
func (s *KnowledgeService) RestoreVersion(userID, docID, versionID uuid.UUID) (*model.CanvasDocument, error) {
	doc, err := s.accessDocument(userID, docID, SpaceRoleEditor)
	if err != nil {
		return nil, err
	}
	if doc.ProjectID != nil {
		if err := s.CheckDocEdit(userID, *doc.ProjectID, docID); err != nil {
			return nil, err
		}
	} else if frozen, ferr := documentFrozen(s.db, docID); ferr != nil {
		return nil, ferr
	} else if frozen {
		return nil, ErrDocFrozen
	}
	var row model.KnowledgeDocVersion
	if err := s.db.Where("id = ? AND document_id = ?", versionID, docID).First(&row).Error; err != nil {
		return nil, ErrNodeNotFound
	}
	html, err := materializeVersionHTML(s.db, &row)
	if err != nil {
		return nil, err
	}
	payload := map[string]any{}
	if len(doc.CurrentData) > 0 {
		_ = json.Unmarshal(doc.CurrentData, &payload)
	}
	if payload == nil {
		payload = map[string]any{}
	}
	payload["html"] = html
	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}
	if err := s.db.Table("kb_documents").Where("id = ?", docID).Updates(map[string]any{
		"current_data": datatypes.JSON(raw),
		"content_text": plainText(html),
		"updated_at":   time.Now().UTC(),
	}).Error; err != nil {
		return nil, err
	}
	var fresh model.CanvasDocument
	if err := s.db.Where("id = ?", docID).First(&fresh).Error; err != nil {
		return nil, err
	}
	return &fresh, nil
}

// documentFrozen 判断这篇文档是否被冻结。策略表还没建时当作没冻结。
// 先确认表在不在：Postgres 上直接查缺表会把当前事务标成失败，后面的保存就全部作废。
func documentFrozen(tx *gorm.DB, docID uuid.UUID) (bool, error) {
	if !tx.Migrator().HasTable("kb_doc_policies") {
		return false, nil
	}
	var n int64
	err := tx.Table("kb_doc_policies").Where("doc_id = ? AND frozen = ?", docID, true).Count(&n).Error
	if missingRelation(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return n > 0, nil
}

// RetargetAsset 改素材引用路径。nodeID 为空时改当前项目里的全部引用，否则只改那一个节点。
func (s *KnowledgeService) RetargetAsset(userID, projectID, assetID uuid.UUID, nodeID *uuid.UUID, path string) (int, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return 0, err
	}
	path = strings.TrimSpace(path)
	if path == "" || utf8.RuneCountInString(path) > 255 {
		return 0, ErrValidation
	}
	var nodeIDs []string
	err := s.db.Table("kb_nodes").Where("project_id = ? AND id IS NOT NULL", projectID).Pluck("id", &nodeIDs).Error
	if err != nil {
		return 0, err
	}
	allowed := map[string]bool{}
	for _, id := range nodeIDs {
		allowed[id] = true
	}
	q := s.db.Table("media_references").Where("asset_id = ? AND ref_type = ?", assetID, kbNodeMediaRefType)
	if nodeID != nil {
		if !allowed[nodeID.String()] {
			return 0, ErrNodeNotFound
		}
		q = q.Where("ref_id = ?", nodeID.String())
	} else if len(nodeIDs) == 0 {
		return 0, nil
	} else {
		q = q.Where("ref_id IN ?", nodeIDs)
	}
	res := q.Update("inserted_path", path)
	if missingRelation(res.Error) {
		return 0, nil
	}
	if res.Error != nil {
		return 0, res.Error
	}
	return int(res.RowsAffected), nil
}

// AssetUsage 是一份素材被哪篇文档引用。
type AssetUsage struct {
	NodeID string `json:"nodeId"`
	Title  string `json:"title"`
	Path   string `json:"path"`
}

// ListAssetUsages 列出这份素材在当前项目里被哪些节点引用。
func (s *KnowledgeService) ListAssetUsages(userID, projectID, assetID uuid.UUID) ([]AssetUsage, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	type ref struct {
		RefID string
		Path  string `gorm:"column:inserted_path"`
	}
	var refs []ref
	err := s.db.Table("media_references").Select("ref_id, inserted_path").
		Where("asset_id = ? AND ref_type = ?", assetID, kbNodeMediaRefType).Scan(&refs).Error
	if missingRelation(err) {
		return []AssetUsage{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := make([]AssetUsage, 0, len(refs))
	for _, row := range refs {
		var titles []string
		if err := s.db.Table("kb_nodes").Where("id = ? AND project_id = ?", row.RefID, projectID).Limit(1).Pluck("title", &titles).Error; err != nil || len(titles) == 0 {
			continue
		}
		out = append(out, AssetUsage{NodeID: row.RefID, Title: titles[0], Path: row.Path})
	}
	return out, nil
}

// SpaceAudit 是一个知识库的粗检结果。
type SpaceAudit struct {
	Nodes           int `json:"nodes"`
	EmptyTitles     int `json:"emptyTitles"`
	Secret          int `json:"secret"`
	Frozen          int `json:"frozen"`
	MissingRequired int `json:"missingRequired"`
}

// AuditSpace 统计空标题、秘密、冻结，以及相对默认模板还缺章节的文档数。
func (s *KnowledgeService) AuditSpace(userID, projectID, spaceID uuid.UUID) (*SpaceAudit, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if _, err := s.loadSpace(userID, projectID, spaceID); err != nil {
		return nil, err
	}
	out := &SpaceAudit{}
	var n int64
	if err := s.db.Table("kb_nodes").Where("space_id = ? AND trashed_at IS NULL", spaceID).Count(&n).Error; err != nil {
		return nil, err
	}
	out.Nodes = int(n)
	n = 0
	if err := s.db.Table("kb_nodes").Where("space_id = ? AND trashed_at IS NULL AND title = ''", spaceID).Count(&n).Error; err != nil {
		return nil, err
	}
	out.EmptyTitles = int(n)
	countPolicy := func(where string, args ...any) int {
		var c int64
		err := s.db.Table("kb_doc_policies").
			Where(where, args...).
			Count(&c).Error
		if err != nil {
			return 0
		}
		return int(c)
	}
	out.Secret = countPolicy("project_id = ? AND classification = ? AND doc_id IN (SELECT document_id FROM kb_nodes WHERE space_id = ? AND document_id IS NOT NULL)", projectID, "secret", spaceID)
	out.Frozen = countPolicy("project_id = ? AND frozen = ? AND doc_id IN (SELECT document_id FROM kb_nodes WHERE space_id = ? AND document_id IS NOT NULL)", projectID, true, spaceID)
	var docIDs []string
	_ = s.db.Table("kb_nodes").Where("space_id = ? AND document_id IS NOT NULL AND trashed_at IS NULL", spaceID).Limit(40).Pluck("document_id", &docIDs)
	for _, id := range docIDs {
		docID, err := uuid.Parse(id)
		if err != nil {
			continue
		}
		missing, err := s.MissingTemplateSections(userID, projectID, docID)
		if err == nil && len(missing) > 0 {
			out.MissingRequired++
		}
	}
	return out, nil
}

// TextDiff 按行比较两段纯文本，多出来的行以 + 开头，少掉的行以 - 开头。
func TextDiff(before, after string) string {
	a := strings.Split(strings.ReplaceAll(before, "\r\n", "\n"), "\n")
	b := strings.Split(strings.ReplaceAll(after, "\r\n", "\n"), "\n")
	var out []string
	i, j := 0, 0
	for i < len(a) && j < len(b) {
		if a[i] == b[j] {
			i++
			j++
			continue
		}
		out = append(out, "- "+a[i])
		out = append(out, "+ "+b[j])
		i++
		j++
	}
	for ; i < len(a); i++ {
		out = append(out, "- "+a[i])
	}
	for ; j < len(b); j++ {
		out = append(out, "+ "+b[j])
	}
	return strings.Join(out, "\n")
}

func plainText(html string) string {
	re := regexp.MustCompile(`<[^>]+>`)
	return strings.TrimSpace(re.ReplaceAllString(html, ""))
}

// CompareVersions 比较两个历史版本的正文纯文本。
func (s *KnowledgeService) CompareVersions(userID, docID, leftID, rightID uuid.UUID) (string, error) {
	if _, err := s.accessDocument(userID, docID, SpaceRoleViewer); err != nil {
		return "", err
	}
	load := func(id uuid.UUID) (string, error) {
		var html string
		err := s.db.Table("kb_doc_versions").Select("html").
			Where("id = ? AND document_id = ?", id, docID).Scan(&html).Error
		return html, err
	}
	left, err := load(leftID)
	if err != nil {
		return "", err
	}
	right, err := load(rightID)
	if err != nil {
		return "", err
	}
	return TextDiff(plainText(left), plainText(right)), nil
}

// PinVersion 给版本备注加上「固定:」前缀，列表里可以靠它识别不能当普通版本丢掉。
func (s *KnowledgeService) PinVersion(userID, docID, versionID uuid.UUID) (*model.KnowledgeDocVersion, error) {
	var row model.KnowledgeDocVersion
	if err := s.db.Where("id = ? AND document_id = ?", versionID, docID).First(&row).Error; err != nil {
		return nil, ErrDocumentNotFound
	}
	label := strings.TrimSpace(row.Label)
	if label == "" {
		label = "版本"
	}
	if !strings.HasPrefix(label, "固定:") {
		label = "固定:" + label
	}
	return s.LabelVersion(userID, docID, versionID, label)
}

// DocPresence 是一篇文档上最近还在的人。
type DocPresence struct {
	UserID  uuid.UUID `json:"userId"`
	Name    string    `json:"name"`
	Editing bool      `json:"editing"`
}

// ListDocPresence 返回 45 秒内还有心跳的人，区分只读和正在编辑。
func (s *KnowledgeService) ListDocPresence(userID, projectID, docID uuid.UUID, now time.Time) ([]DocPresence, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []model.KnowledgePresence
	err := s.db.Where("doc_id = ? AND last_seen >= ?", docID, now.Add(-45*time.Second)).Find(&rows).Error
	if missingRelation(err) {
		return []DocPresence{}, nil
	}
	if err != nil {
		return nil, err
	}
	out := make([]DocPresence, 0, len(rows))
	for _, row := range rows {
		out = append(out, DocPresence{UserID: row.UserID, Name: row.Name, Editing: row.Editing})
	}
	return out, nil
}

func (s *KnowledgeService) markTrashed(projectID uuid.UUID, node *model.KnowledgeNode, actor uuid.UUID) error {
	parentTitle := ""
	if node.ParentID != nil {
		var title string
		_ = s.db.Table("kb_nodes").Select("title").Where("id = ?", *node.ParentID).Scan(&title)
		parentTitle = title
	}
	now := time.Now().UTC()
	var existing model.KnowledgeTrashMark
	err := s.db.Where("node_id = ?", node.ID).First(&existing).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = s.db.Create(&model.KnowledgeTrashMark{
			ID: uuid.New(), ProjectID: projectID, NodeID: node.ID,
			DeletedBy: actor, ParentTitle: parentTitle, CreatedAt: now,
		}).Error
	} else if err == nil {
		err = s.db.Model(&existing).Updates(map[string]any{
			"deleted_by": actor, "parent_title": parentTitle, "created_at": now,
		}).Error
	}
	if missingRelation(err) {
		return nil
	}
	return err
}

func (s *KnowledgeService) clearTrashMark(nodeID uuid.UUID) error {
	err := s.db.Where("node_id = ?", nodeID).Delete(&model.KnowledgeTrashMark{}).Error
	if missingRelation(err) {
		return nil
	}
	return err
}

func (s *KnowledgeService) attachTrashMarks(nodes []model.KnowledgeNode) {
	if len(nodes) == 0 {
		return
	}
	ids := make([]uuid.UUID, 0, len(nodes))
	for _, n := range nodes {
		ids = append(ids, n.ID)
	}
	var marks []model.KnowledgeTrashMark
	if err := s.db.Where("node_id IN ?", ids).Find(&marks).Error; err != nil {
		return
	}
	byNode := map[uuid.UUID]model.KnowledgeTrashMark{}
	for _, m := range marks {
		byNode[m.NodeID] = m
	}
	for i := range nodes {
		if m, ok := byNode[nodes[i].ID]; ok {
			nodes[i].TrashActor = m.DeletedBy.String()
			nodes[i].TrashParent = m.ParentTitle
		}
	}
}
