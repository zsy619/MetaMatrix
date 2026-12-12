package service

import (
	"encoding/json"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 条 50：hidden 块对非所有者/管理员真正隐藏。
//
// 只靠前端 decoration class 挡不住：正文仍在 DOM 与 API 响应里。
// 这里在读取/分享路径把 hidden 块替换成占位；保存时若客户端回传占位，
// 再从库里的原文合并回去，避免把机密正文覆盖成占位。

const (
	hiddenBlockMarkerAttr     = "data-block-hidden"
	hiddenBlockPlaceholderText = "该块对当前角色隐藏"
)

// loadHiddenBlockIDs 取出文档里 permission=hidden 的块 ID。
func loadHiddenBlockIDs(db *gorm.DB, docID uuid.UUID) (map[string]struct{}, error) {
	var rows []model.DocBlock
	if err := db.Select("id", "permission").
		Where("document_id = ? AND deleted_at IS NULL", docID).
		Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make(map[string]struct{})
	for _, row := range rows {
		if NormalizeBlockPermissionOrInherit(row.Permission) == BlockPermHidden {
			out[row.ID.String()] = struct{}{}
		}
	}
	return out, nil
}

// hiddenIDsInvisibleToRole 过滤出当前角色看不到的 hidden 块。
func hiddenIDsInvisibleToRole(all map[string]struct{}, role string) map[string]struct{} {
	if CanViewBlockContent(BlockPermHidden, role) {
		return map[string]struct{}{}
	}
	out := make(map[string]struct{}, len(all))
	for id := range all {
		out[id] = struct{}{}
	}
	return out
}

func hiddenPlaceholderHTML(tagName, blockID string) string {
	tag := strings.ToLower(strings.TrimSpace(tagName))
	if tag == "" {
		tag = "p"
	}
	// 保留 data-block-id，便于保存合并与前端 permission map 对齐。
	return `<` + tag + ` data-block-id="` + blockID + `" ` + hiddenBlockMarkerAttr + `="1"><span class="kb-block-hidden-placeholder">` +
		hiddenBlockPlaceholderText + `</span></` + tag + `>`
}

// RedactHiddenBlocksHTML 把指定块替换成占位（保留块 ID）。
func RedactHiddenBlocksHTML(html string, hiddenIDs map[string]struct{}) string {
	if html == "" || len(hiddenIDs) == 0 {
		return html
	}
	type region struct {
		id         string
		start, end int
		tag        string
	}
	regions := make([]region, 0, len(hiddenIDs))
	for id := range hiddenIDs {
		start, end, ok := findBlockRegion(html, id)
		if !ok {
			continue
		}
		name, _, _, _, ok2 := scanTag(html, start)
		if !ok2 {
			name = "p"
		}
		regions = append(regions, region{id: id, start: start, end: end, tag: name})
	}
	// 从后往前替换，避免下标漂移。
	for i := 0; i < len(regions); i++ {
		for j := i + 1; j < len(regions); j++ {
			if regions[j].start > regions[i].start {
				regions[i], regions[j] = regions[j], regions[i]
			}
		}
	}
	out := html
	for _, r := range regions {
		out = out[:r.start] + hiddenPlaceholderHTML(r.tag, r.id) + out[r.end:]
	}
	return out
}

// RedactHiddenBlocksInPayload 改 current_data.html；非 doc JSON 原样返回。
func RedactHiddenBlocksInPayload(raw []byte, hiddenIDs map[string]struct{}) []byte {
	if len(raw) == 0 || len(hiddenIDs) == 0 {
		return raw
	}
	var obj map[string]json.RawMessage
	if err := json.Unmarshal(raw, &obj); err != nil {
		return raw
	}
	htmlRaw, ok := obj["html"]
	if !ok {
		return raw
	}
	var html string
	if err := json.Unmarshal(htmlRaw, &html); err != nil {
		return raw
	}
	next := RedactHiddenBlocksHTML(html, hiddenIDs)
	if next == html {
		return raw
	}
	encoded, err := json.Marshal(next)
	if err != nil {
		return raw
	}
	obj["html"] = encoded
	out, err := json.Marshal(obj)
	if err != nil {
		return raw
	}
	return out
}

// redactDocCurrentDataForRole 按角色就地改写文档 CurrentData（仅内存，不落库）。
func redactDocCurrentDataForRole(db *gorm.DB, doc *model.CanvasDocument, role string) error {
	if doc == nil {
		return nil
	}
	all, err := loadHiddenBlockIDs(db, doc.ID)
	if err != nil {
		return err
	}
	hidden := hiddenIDsInvisibleToRole(all, role)
	if len(hidden) == 0 {
		return nil
	}
	doc.CurrentData = RedactHiddenBlocksInPayload([]byte(doc.CurrentData), hidden)
	return nil
}

// fragmentLooksRedacted 判断客户端回传的块是否是「已剥离」占位。
func fragmentLooksRedacted(fragment string) bool {
	if strings.Contains(fragment, hiddenBlockMarkerAttr+`="1"`) || strings.Contains(fragment, hiddenBlockMarkerAttr+`='1'`) {
		return true
	}
	return strings.Contains(fragment, hiddenBlockPlaceholderText)
}

// RestoreRedactedHiddenBlocksInHTML 把 incoming 里的剥离占位换回 stored 原文。
// 真正改写 hidden 正文的请求不在这里合并，交给 GuardLockedBlockMutations 拒绝。
func RestoreRedactedHiddenBlocksInHTML(stored, incoming string, hiddenIDs map[string]struct{}) string {
	if incoming == "" || stored == "" || len(hiddenIDs) == 0 {
		return incoming
	}
	type swap struct {
		start, end int
		replacement string
	}
	var swaps []swap
	for id := range hiddenIDs {
		inStart, inEnd, inOK := findBlockRegion(incoming, id)
		if !inOK {
			continue
		}
		frag := incoming[inStart:inEnd]
		if !fragmentLooksRedacted(frag) {
			continue
		}
		stStart, stEnd, stOK := findBlockRegion(stored, id)
		if !stOK {
			continue
		}
		swaps = append(swaps, swap{start: inStart, end: inEnd, replacement: stored[stStart:stEnd]})
	}
	for i := 0; i < len(swaps); i++ {
		for j := i + 1; j < len(swaps); j++ {
			if swaps[j].start > swaps[i].start {
				swaps[i], swaps[j] = swaps[j], swaps[i]
			}
		}
	}
	out := incoming
	for _, s := range swaps {
		out = out[:s.start] + s.replacement + out[s.end:]
	}
	return out
}

// RestoreRedactedHiddenBlocksInPayload 对 current_data 做占位→原文合并。
func RestoreRedactedHiddenBlocksInPayload(stored, incoming []byte, hiddenIDs map[string]struct{}) []byte {
	if len(incoming) == 0 || len(hiddenIDs) == 0 {
		return incoming
	}
	var inObj map[string]json.RawMessage
	if err := json.Unmarshal(incoming, &inObj); err != nil {
		return incoming
	}
	inHTMLRaw, ok := inObj["html"]
	if !ok {
		return incoming
	}
	var inHTML string
	if err := json.Unmarshal(inHTMLRaw, &inHTML); err != nil {
		return incoming
	}
	var stHTML string
	var stObj map[string]json.RawMessage
	if err := json.Unmarshal(stored, &stObj); err == nil {
		if raw, ok := stObj["html"]; ok {
			_ = json.Unmarshal(raw, &stHTML)
		}
	}
	next := RestoreRedactedHiddenBlocksInHTML(stHTML, inHTML, hiddenIDs)
	if next == inHTML {
		return incoming
	}
	encoded, err := json.Marshal(next)
	if err != nil {
		return incoming
	}
	inObj["html"] = encoded
	out, err := json.Marshal(inObj)
	if err != nil {
		return incoming
	}
	return out
}

// redactShareOrPublicHTML 分享/公开门户：访客永不视为 owner/admin，一律剥 hidden。
func redactShareOrPublicHTML(db *gorm.DB, docID uuid.UUID, html string) (string, error) {
	all, err := loadHiddenBlockIDs(db, docID)
	if err != nil {
		return html, err
	}
	if len(all) == 0 {
		return html, nil
	}
	return RedactHiddenBlocksHTML(html, all), nil
}

// redactDocBlockRowForRole 清掉不可见块的正文派生字段（权限标记保留）。
func redactDocBlockRowForRole(row *model.DocBlock, role string) {
	if row == nil {
		return
	}
	if CanViewBlockContent(row.Permission, role) {
		return
	}
	row.ContentText = ""
	row.ContentJSON = nil
	row.Attrs = nil
}
