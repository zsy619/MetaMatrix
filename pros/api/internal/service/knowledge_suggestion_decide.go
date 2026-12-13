package service

import (
	"encoding/json"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"

	"metamatrix/api/internal/model"
)

// 条 89：知识库壳审阅队列里直接「接受/拒绝全部建议」。
// 语义与前端 htmlWithoutSuggestionMarks 一致：
//   - 接受：保留插入建议的文字（去掉标记），删除删除建议的文字；
//   - 拒绝：去掉插入建议的文字，保留删除建议的文字（去掉标记）。

var (
	// 条 013：format 是第三类建议标记（格式变更）。
	suggestionOpenRe = regexp.MustCompile(`(?i)<span\b[^>]*\bdata-suggestion="(insert|delete|format)"[^>]*>`)
	spanTagRe        = regexp.MustCompile(`(?i)</?span\b[^>]*>`)
)

func suggestionSpanEnd(html string, from int) int {
	depth := 1
	for _, loc := range spanTagRe.FindAllStringIndex(html[from:], -1) {
		tag := html[from+loc[0] : from+loc[1]]
		if strings.HasPrefix(tag, "</") {
			depth--
		} else if !strings.HasSuffix(tag, "/>") {
			depth++
		}
		if depth == 0 {
			return from + loc[1]
		}
	}
	return -1
}

// HTMLWithoutSuggestionMarks 处理正文里全部建议标记。mode 为 accept 或 reject。
func HTMLWithoutSuggestionMarks(html, mode string) string {
	return htmlWithoutSuggestionMarksFiltered(html, mode, "")
}

// HTMLWithoutSuggestionMarkByID 只处理 data-suggestion-id 匹配的一条建议，其它标记原样保留。
// 返回处理后的 HTML 与实际处理的建议条数（通常为 1；找不到则为 0）。
func HTMLWithoutSuggestionMarkByID(html, mode, suggestionID string) (string, int) {
	suggestionID = strings.TrimSpace(suggestionID)
	if suggestionID == "" {
		return html, 0
	}
	return htmlWithoutSuggestionMarksFilteredCounted(html, mode, suggestionID)
}

func htmlWithoutSuggestionMarksFiltered(html, mode, onlyID string) string {
	next, _ := htmlWithoutSuggestionMarksFilteredCounted(html, mode, onlyID)
	return next
}

func htmlWithoutSuggestionMarksFilteredCounted(html, mode, onlyID string) (string, int) {
	var out strings.Builder
	cursor := 0
	search := 0
	decided := 0
	for {
		loc := suggestionOpenRe.FindStringSubmatchIndex(html[search:])
		if loc == nil {
			break
		}
		start := search + loc[0]
		openEnd := search + loc[1]
		openTag := html[start:openEnd]
		kind := strings.ToLower(html[search+loc[2] : search+loc[3]])
		end := suggestionSpanEnd(html, openEnd)
		if end < 0 {
			break
		}
		closeStart := strings.LastIndex(strings.ToLower(html[openEnd:end]), "</span>")
		inner := ""
		if closeStart >= 0 {
			inner = html[openEnd : openEnd+closeStart]
		}
		id := suggestionIDFromOpenTag(openTag)
		group := suggestionGroupFromOpenTag(openTag)
		// 条 013：onlyID 可以是单条修订 id，也可以是批处理分组 id。
		match := onlyID == "" || id == onlyID || (group != "" && group == onlyID)
		out.WriteString(html[cursor:start])
		if !match {
			// 保留整段标记；内层仍可能含其它建议，按 onlyID 继续处理。
			innerNext, n := htmlWithoutSuggestionMarksFilteredCounted(inner, mode, onlyID)
			decided += n
			out.WriteString(openTag)
			out.WriteString(innerNext)
			out.WriteString("</span>")
		} else {
			decided++
			if kind == "format" {
				// 条 013：格式变更。接受 = 去掉 span 并补上格式标签；拒绝 = 只去掉 span。
				innerNext, n := htmlWithoutSuggestionMarksFilteredCounted(inner, mode, onlyID)
				decided += n
				if mode == "accept" {
					out.WriteString(applySuggestionFormatTags(innerNext, suggestionFormatTags(openTag)))
				} else {
					out.WriteString(innerNext)
				}
				// 注意：cursor / search 必须在这里推进，否则外层 for 会原地打转。
				cursor = end
				search = end
				continue
			}
			keep := (mode == "accept" && kind == "insert") || (mode == "reject" && kind == "delete")
			if keep {
				innerNext, n := htmlWithoutSuggestionMarksFilteredCounted(inner, mode, onlyID)
				decided += n
				out.WriteString(innerNext)
			}
		}
		cursor = end
		search = end
	}
	out.WriteString(html[cursor:])
	return out.String(), decided
}

// suggestionFormatTags 从 span 开标签里读 data-suggestion-tags（逗号分隔）。
func suggestionFormatTags(openTag string) []string {
	m := regexp.MustCompile(`(?i)data-suggestion-tags="([^"]*)"`).FindStringSubmatch(openTag)
	if len(m) < 2 || m[1] == "" {
		return nil
	}
	parts := strings.Split(m[1], ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

// applySuggestionFormatTags 把文字用标签包起来（接受格式变更）。
// 已经带着同名标签就不重复包，避免 <strong><strong>。
func applySuggestionFormatTags(inner string, tags []string) string {
	out := inner
	for _, tag := range tags {
		openRe := regexp.MustCompile(`(?i)<` + regexp.QuoteMeta(tag) + `\b`)
		if openRe.MatchString(out) {
			continue
		}
		out = "<" + tag + ">" + out + "</" + tag + ">"
	}
	return out
}

func suggestionIDFromOpenTag(openTag string) string {
	lower := strings.ToLower(openTag)
	key := `data-suggestion-id="`
	i := strings.Index(lower, key)
	if i < 0 {
		key = `data-suggestion-id='`
		i = strings.Index(lower, key)
		if i < 0 {
			return ""
		}
	}
	rest := openTag[i+len(key):]
	cut := strings.IndexAny(rest, `"'`)
	if cut < 0 {
		return strings.TrimSpace(rest)
	}
	return strings.TrimSpace(rest[:cut])
}

// suggestionGroupFromOpenTag 从 span 开标签里读 data-suggestion-group（批处理分组）。
func suggestionGroupFromOpenTag(openTag string) string {
	lower := strings.ToLower(openTag)
	key := `data-suggestion-group="`
	i := strings.Index(lower, key)
	if i < 0 {
		key = `data-suggestion-group='`
		i = strings.Index(lower, key)
		if i < 0 {
			return ""
		}
	}
	rest := openTag[i+len(key):]
	cut := strings.IndexAny(rest, `"'`)
	if cut < 0 {
		return strings.TrimSpace(rest)
	}
	return strings.TrimSpace(rest[:cut])
}

// ListSuggestionIDsInHTML 提取正文里的建议 id（按出现顺序，去重）。
func ListSuggestionIDsInHTML(html string) []string {
	out := []string{}
	seen := map[string]bool{}
	search := 0
	for {
		loc := suggestionOpenRe.FindStringSubmatchIndex(html[search:])
		if loc == nil {
			break
		}
		start := search + loc[0]
		openEnd := search + loc[1]
		end := suggestionSpanEnd(html, openEnd)
		if end < 0 {
			break
		}
		id := suggestionIDFromOpenTag(html[start:openEnd])
		if id != "" && !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
		search = end
	}
	return out
}

// DecideDocSuggestions 对一篇文档的建议修订执行 accept / reject。
// suggestionID 为空时处理全部；非空时只处理对应 data-suggestion-id 的一条。
// 权限：需文档编辑权；文档冻结、法律保留之外的块级只读锁定同样生效（GuardLockedBlockMutations）。
func (s *KnowledgeService) DecideDocSuggestions(userID, projectID, docID uuid.UUID, mode, suggestionID string) (string, int, error) {
	mode = strings.ToLower(strings.TrimSpace(mode))
	suggestionID = strings.TrimSpace(suggestionID)
	if mode != "accept" && mode != "reject" {
		return "", 0, ErrValidation
	}
	if _, decision, err := s.ResolveDocAccess(userID, docID, AccessWrite); err != nil {
		return "", 0, err
	} else if decision.Level < AccessWrite {
		return "", 0, ErrSpaceForbidden
	}
	var n int64
	if err := s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND document_id = ? AND trashed_at IS NULL", projectID, docID).
		Count(&n).Error; err != nil {
		return "", 0, err
	}
	if n == 0 {
		return "", 0, ErrDocumentNotFound
	}
	var doc model.CanvasDocument
	if err := s.db.Where("id = ?", docID).First(&doc).Error; err != nil {
		return "", 0, ErrDocumentNotFound
	}
	payload := map[string]json.RawMessage{}
	html := ""
	if len(doc.CurrentData) > 0 {
		if err := json.Unmarshal(doc.CurrentData, &payload); err != nil {
			payload = map[string]json.RawMessage{}
			html = string(doc.CurrentData)
		} else if raw, ok := payload["html"]; ok {
			_ = json.Unmarshal(raw, &html)
		}
	}
	count := len(suggestionOpenRe.FindAllStringIndex(html, -1))
	if count == 0 {
		return html, 0, nil
	}
	var next string
	var decided int
	if suggestionID == "" {
		next = HTMLWithoutSuggestionMarks(html, mode)
		decided = count
	} else {
		next, decided = HTMLWithoutSuggestionMarkByID(html, mode, suggestionID)
		if decided == 0 {
			return "", 0, ErrValidation
		}
	}
	htmlRaw, _ := json.Marshal(next)
	payload["html"] = htmlRaw
	if _, ok := payload["type"]; !ok {
		t, _ := json.Marshal("doc")
		payload["type"] = t
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return "", 0, err
	}
	err = s.db.Transaction(func(tx *gorm.DB) error {
		frozen, ferr := documentFrozen(tx, docID)
		if ferr != nil {
			return ferr
		}
		if frozen {
			return ErrDocFrozen
		}
		role, canWrite, aerr := actorDocAccess(tx, userID, docID)
		if aerr != nil {
			return aerr
		}
		if tx.Migrator().HasTable(&model.DocBlock{}) {
			if err := GuardLockedBlockMutations(tx, docID, encoded, role, canWrite); err != nil {
				return err
			}
		}
		if err := bumpSaveVersion(tx, doc.OwnerUserID, docID, nil, map[string]interface{}{
			"current_data": datatypes.JSON(encoded),
			"content_text": stripHTML(next),
			"updated_at":   time.Now().UTC(),
		}); err != nil {
			return err
		}
		var saved model.CanvasDocument
		if err := tx.Where("id = ?", docID).First(&saved).Error; err != nil {
			return err
		}
		return SnapshotDocVersion(tx, &saved)
	})
	if err != nil {
		return "", 0, err
	}
	NotifyDocWatchers(s.db, userID, docID)
	return next, decided, nil
}
