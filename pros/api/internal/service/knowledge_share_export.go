package service

import (
	"errors"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 分享的导出格式白名单。
//
// 分享页的「导出」是从页面内容在前端生成的（Markdown / HTML / Word / PDF / EPUB），
// 所以真正的管控点有两个：
//  1. 结构化内容（画布 / 导图 / 表格的 JSON）一旦下发，访客就能自己存下来，
//     因此**禁止导出时服务端就不下发结构化数据**——这是唯一挡得住的口子。
//  2. 富文本分享必须下发 HTML 才能显示，只能靠前端隐藏导出入口 + 访问审计兜底。
//
// 约定：allowed_exports 为空串 = 不额外限制（存量分享保持原行为）；
// 非空时只有名单内的格式允许导出；显式写成 "none" 表示一个都不允许。

// 允许的导出格式。
const (
	ShareExportPDF  = "pdf"
	ShareExportMD   = "md"
	ShareExportHTML = "html"
	ShareExportDocx = "docx"
	ShareExportEpub = "epub"
)

// ShareExportNone 表示「一个格式都不允许导出」。
const ShareExportNone = "none"

var shareExportFormats = map[string]bool{
	ShareExportPDF:  true,
	ShareExportMD:   true,
	ShareExportHTML: true,
	ShareExportDocx: true,
	ShareExportEpub: true,
}

// NormalizeAllowedExports 把格式列表归一成逗号分隔的小写串。
// 非法格式直接丢弃；列表里出现 none 时按「全部禁止」处理。
func NormalizeAllowedExports(formats []string) string {
	out := make([]string, 0, len(formats))
	seen := map[string]bool{}
	for _, raw := range formats {
		f := strings.ToLower(strings.TrimSpace(raw))
		if f == "" {
			continue
		}
		if f == ShareExportNone {
			return ShareExportNone
		}
		if !shareExportFormats[f] || seen[f] {
			continue
		}
		seen[f] = true
		out = append(out, f)
	}
	return strings.Join(out, ",")
}

// ParseAllowedExports 把库里存的串解析回格式列表。
func ParseAllowedExports(raw string) []string {
	v := strings.ToLower(strings.TrimSpace(raw))
	if v == "" {
		return nil
	}
	if v == ShareExportNone {
		return []string{ShareExportNone}
	}
	out := []string{}
	for _, part := range strings.Split(v, ",") {
		f := strings.TrimSpace(part)
		if shareExportFormats[f] {
			out = append(out, f)
		}
	}
	return out
}

// ShareExportsAllowed 判断某个格式是否被允许导出。
//
// 空白名单 = 不限制；none = 全禁。
func ShareExportsAllowed(raw string, format string) bool {
	v := strings.ToLower(strings.TrimSpace(raw))
	if v == "" {
		return true
	}
	if v == ShareExportNone {
		return false
	}
	f := strings.ToLower(strings.TrimSpace(format))
	for _, part := range strings.Split(v, ",") {
		if strings.TrimSpace(part) == f {
			return true
		}
	}
	return false
}

// ShareExportBlocked 判断这份分享是否**完全禁止导出**。
func ShareExportBlocked(raw string) bool {
	v := strings.ToLower(strings.TrimSpace(raw))
	return v == ShareExportNone
}

// UpdateShareExportPolicy 修改分享的导出格式白名单。
func (s *KnowledgeService) UpdateShareExportPolicy(ownerID, shareID uuid.UUID, formats []string) (*model.KnowledgeShare, error) {
	var share model.KnowledgeShare
	if err := s.db.Where("id = ? AND created_by = ?", shareID, ownerID).First(&share).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrDocumentNotFound
		}
		return nil, err
	}
	share.AllowedExports = NormalizeAllowedExports(formats)
	if err := s.db.Model(&model.KnowledgeShare{}).Where("id = ?", share.ID).
		Update("allowed_exports", share.AllowedExports).Error; err != nil {
		return nil, err
	}
	return &share, nil
}

// RecordShareExportAttempt 记录访客在分享页上的导出动作。
//
// 返回值表示这次导出是否被白名单允许。
// 审计写失败不改变返回值：导出是否允许是策略问题，审计只是留痕。
func (s *KnowledgeService) RecordShareExportAttempt(token, format string, viewer *uuid.UUID) (bool, error) {
	share, err := s.findShareByToken(token)
	if err != nil {
		return false, err
	}
	// 白名单先校验：不在名单里的访客既不该看到正文，也不该拿到
	// 「allowed=true」这种策略反馈（否则等于一个分享策略探针）。
	if !s.shareAllowed(share, viewer) {
		return false, ErrShareForbidden
	}
	// AllowCopy=false 时服务端强制禁止导出（与分享页禁复制策略对齐）。
	if !share.AllowCopy {
		format = strings.ToLower(strings.TrimSpace(format))
		eventType := "share.export.blocked"
		detail := maskShareToken(share.Token) + " " + format + " allowCopy=false"
		if projectID := s.shareEventProjectID(share); projectID != uuid.Nil {
			_ = s.AppendEvent(s.db, projectID, eventType, nil, share.DocumentID, share.CreatedBy, detail)
		}
		return false, nil
	}
	format = strings.ToLower(strings.TrimSpace(format))
	allowed := ShareExportsAllowed(share.AllowedExports, format)
	eventType := "share.export"
	if !allowed {
		eventType = "share.export.blocked"
	}
	detail := maskShareToken(share.Token) + " " + format
	if projectID := s.shareEventProjectID(share); projectID != uuid.Nil {
		// 审计里不写 token：分享链接本身就是访问凭证，事件表会被导出。
		_ = s.AppendEvent(s.db, projectID, eventType, nil, share.DocumentID, share.CreatedBy, detail)
		return allowed, nil
	}
	// 文档与分享都不属于任何项目：事件表（project_id 非空）写不进去，
	// 改写活动日志——**导出动作必须留痕**，哪怕只能记在分享创建者名下。
	status := "success"
	if !allowed {
		status = "failure"
	}
	NewActivityService(s.db).Record(model.ActivityLog{
		UserID:   share.CreatedBy,
		Category: "operation",
		Action:   eventType,
		Status:   status,
		Method:   "POST",
		Path:     "/knowledge/shares/:token/export-attempt",
		Detail:   detail,
	})
	return allowed, nil
}

// shareEventProjectID 找分享事件应该归属的项目。
//
// 分享记录上的 project_id 可能是空的（文档没挂在项目下时创建分享），
// 这时事件表（project_id 非空 + 外键）写不进去，导出动作就**没有任何留痕**。
// 兜底：回查文档所属项目。
func (s *KnowledgeService) shareEventProjectID(share *model.KnowledgeShare) uuid.UUID {
	if share == nil {
		return uuid.Nil
	}
	if share.ProjectID != uuid.Nil {
		return share.ProjectID
	}
	if share.DocumentID == nil {
		return uuid.Nil
	}
	var doc model.CanvasDocument
	if err := s.db.Select("id, project_id").Where("id = ?", *share.DocumentID).First(&doc).Error; err != nil {
		return uuid.Nil
	}
	if doc.ProjectID == nil {
		return uuid.Nil
	}
	return *doc.ProjectID
}
