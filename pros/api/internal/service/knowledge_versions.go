package service

// 历史版本的增量存储。
//
// 之前每次保存都整份写 HTML，一部长文档存 50 个版本就是 50 份全文。
// 现在改成「关键帧 + 行级增量」：
//   - 每 versionSnapshotEvery 条（或差异过大时）存一份完整 HTML 关键帧；
//   - 其余版本只存相对上一条版本的行级 diff（HTMLDelta）与基线 ID；
//   - 读取时沿链回溯到最近关键帧再重放 diff。
//
// 说明：Yjs 二进制包仍按原逻辑整包存（Go 侧没有 Yjs 运行时，无法安全地
// 计算协同增量）；增量优化只作用于 HTML 正文这一列。

import (
	"encoding/json"
	"errors"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// versionSnapshotEvery 每隔多少条版本强制落一个完整关键帧。
const versionSnapshotEvery = 10

// maxVersionChain 限制回溯深度，避免脏数据形成超长链。
const maxVersionChain = 200

// previousVersion 取同一文档上一条版本。
func previousVersion(tx *gorm.DB, docID uuid.UUID) (*model.KnowledgeDocVersion, error) {
	var row model.KnowledgeDocVersion
	err := tx.Where("document_id = ?", docID).
		Order("created_at DESC").Limit(1).First(&row).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &row, nil
}

// versionDelta 是紧凑的单区间增量：公共前缀 + 被替换的中段 + 公共后缀。
//
// 早期实现存行级 diff，但富文本导出的 HTML 常常整篇只有一行，
// 改一个字就会退化成"整行替换"，增量比全文还大。这里按字节做
// 前缀/后缀剥离，只存真正变化的中段；多处远距离改动导致中段过大时，
// 由 buildVersionBody 回退成关键帧，不会出现"增量比全文大"的情况。
type versionDelta struct {
	Prefix int    `json:"p"`
	Delete int    `json:"d"`
	Insert string `json:"i"`
}

// materializeVersionHTML 还原一条版本记录的完整 HTML。
func materializeVersionHTML(tx *gorm.DB, row *model.KnowledgeDocVersion) (string, error) {
	if row == nil {
		return "", nil
	}
	if !row.IsDelta || row.BaseVersionID == nil || strings.TrimSpace(row.HTMLDelta) == "" {
		return row.HTML, nil
	}
	baseHTML := ""
	current := row
	for depth := 0; depth < maxVersionChain; depth++ {
		if !current.IsDelta || current.BaseVersionID == nil || strings.TrimSpace(current.HTMLDelta) == "" {
			baseHTML = current.HTML
			break
		}
		var base model.KnowledgeDocVersion
		if err := tx.Where("id = ?", *current.BaseVersionID).First(&base).Error; err != nil {
			baseHTML = current.HTML
			break
		}
		current = &base
	}
	return applyVersionDelta(baseHTML, row.HTMLDelta), nil
}

// applyVersionDelta 把单区间增量应用到基线正文上。
//
// 增量损坏（JSON 不合法 / 下标越界）时退回基线正文，历史版本至少能打开。
func applyVersionDelta(base, raw string) string {
	var delta versionDelta
	if err := json.Unmarshal([]byte(raw), &delta); err != nil {
		return base
	}
	if delta.Prefix < 0 || delta.Delete < 0 || delta.Prefix+delta.Delete > len(base) {
		return base
	}
	return base[:delta.Prefix] + delta.Insert + base[delta.Prefix+delta.Delete:]
}

// buildVersionDelta 计算基线到新正文的单区间增量。
func buildVersionDelta(base, html string) (string, bool) {
	prefix := commonPrefixLen(base, html)
	baseRest := base[prefix:]
	htmlRest := html[prefix:]
	suffix := commonSuffixLen(baseRest, htmlRest)
	delta := versionDelta{
		Prefix: prefix,
		Delete: len(baseRest) - suffix,
		Insert: htmlRest[:len(htmlRest)-suffix],
	}
	raw, err := json.Marshal(delta)
	if err != nil {
		return "", false
	}
	return string(raw), true
}

// commonPrefixLen 返回两个字符串的公共前缀字节数。
func commonPrefixLen(a, b string) int {
	limit := len(a)
	if len(b) < limit {
		limit = len(b)
	}
	i := 0
	for i < limit && a[i] == b[i] {
		i++
	}
	return i
}

// commonSuffixLen 返回两个字符串的公共后缀字节数。
func commonSuffixLen(a, b string) int {
	limit := len(a)
	if len(b) < limit {
		limit = len(b)
	}
	i := 0
	for i < limit && a[len(a)-1-i] == b[len(b)-1-i] {
		i++
	}
	return i
}

// buildVersionBody 决定这条版本存关键帧还是增量。
//
// 返回的 HTML 在增量模式下为空（正文由 HTMLDelta 重建），
// IsSnapshot=true 时是完整正文。
func buildVersionBody(tx *gorm.DB, docID uuid.UUID, html string, seq int) (body string, delta string, baseID *uuid.UUID, isSnapshot bool) {
	prev, err := previousVersion(tx, docID)
	// 每 N 条强制关键帧；没有基线 / 基线读不出来时也只能存关键帧。
	if err != nil || prev == nil || seq%versionSnapshotEvery == 0 {
		return html, "", nil, true
	}
	prevHTML, err := materializeVersionHTML(tx, prev)
	if err != nil || prevHTML == "" && html != "" {
		return html, "", nil, true
	}
	delta, ok := buildVersionDelta(prevHTML, html)
	if !ok {
		return html, "", nil, true
	}
	// 差异太大时不值得存增量（读的时候还要回溯），直接落关键帧。
	if len(delta) >= len(html)/2 && len(html) > 512 {
		return html, "", nil, true
	}
	return "", delta, &prev.ID, false
}

// versionSequence 返回该文档已有的版本数（用于决定关键帧节奏）。
func versionSequence(tx *gorm.DB, docID uuid.UUID) int {
	var count int64
	if err := tx.Model(&model.KnowledgeDocVersion{}).Where("document_id = ?", docID).Count(&count).Error; err != nil {
		return 0
	}
	return int(count)
}
