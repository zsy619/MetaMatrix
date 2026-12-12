package service

import (
	"errors"
	"log"
	"strings"
	"time"
	"unicode/utf8"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

var (
	// ErrSharePasswordLocked 口令连续失败过多，暂时锁定。
	ErrSharePasswordLocked = errors.New("share password locked")
	// ErrShareMaxViews 分享达到最大访问次数。
	ErrShareMaxViews = errors.New("share max views reached")
	// ErrSpaceQuota 空间文档数或附件容量超额。
	ErrSpaceQuota = errors.New("space quota exceeded")
)

const (
	defaultSharePasswordFailLimit = 5
	sharePasswordLockMinutes      = 15
)

// SharePasswordAttempt 按分享 + 客户端键累计口令失败次数。
type SharePasswordAttempt struct {
	ID          uuid.UUID  `gorm:"type:uuid;primaryKey"`
	ShareID     uuid.UUID  `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_share_pw_attempt,priority:1"`
	ClientKey   string     `gorm:"type:varchar(128);not null;uniqueIndex:uniq_kb_share_pw_attempt,priority:2"`
	FailCount   int        `gorm:"not null;default:0"`
	LockedUntil *time.Time `gorm:""`
	UpdatedAt   time.Time  `gorm:"not null"`
}

func (SharePasswordAttempt) TableName() string { return "kb_share_password_attempts" }

// NotifyDocWatchers 文档保存后给订阅者写站内通知（kind=doc_change）。
// 调用点：DocumentsService.Update、KnowledgeService.saveDocHTML。
func NotifyDocWatchers(db *gorm.DB, actorID, docID uuid.UUID) {
	if db == nil || docID == uuid.Nil {
		return
	}
	defer func() {
		if rec := recover(); rec != nil {
			log.Printf("doc watch notify panic: %v", rec)
		}
	}()
	_ = db.AutoMigrate(&DocWatch{})
	var watches []DocWatch
	if err := db.Where("doc_id = ?", docID).Find(&watches).Error; err != nil || len(watches) == 0 {
		return
	}
	title := ""
	var doc model.CanvasDocument
	if err := db.Select("id", "title").Where("id = ?", docID).First(&doc).Error; err == nil {
		title = strings.TrimSpace(doc.Title)
	}
	if title == "" {
		title = "文档"
	}
	now := time.Now().UTC()
	for _, w := range watches {
		if w.UserID == actorID {
			continue
		}
		n := model.UserNotification{
			ID:        uuid.New(),
			UserID:    w.UserID,
			ActorID:   actorID,
			DocID:     &docID,
			Kind:      "doc_change",
			Title:     "《" + title + "》有更新",
			Body:      "你订阅的文档已保存新版本",
			CreatedAt: now,
		}
		if err := db.Create(&n).Error; err != nil {
			log.Printf("doc watch notification skipped: %v", err)
		}
	}
}

// ListAccessRequests 列出项目下待处理（或全部）访问申请，供管理员处理。
func (s *KnowledgeService) ListAccessRequests(userID, projectID uuid.UUID, status string) ([]model.KnowledgeAccessRequest, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	q := s.db.Where("project_id = ?", projectID)
	status = strings.TrimSpace(status)
	if status != "" {
		q = q.Where("status = ?", status)
	}
	var rows []model.KnowledgeAccessRequest
	if err := q.Order("created_at DESC").Limit(200).Find(&rows).Error; err != nil {
		return nil, err
	}
	return rows, nil
}

// SpaceQuota 空间配额快照。
type SpaceQuota struct {
	SpaceID            uuid.UUID `json:"spaceId"`
	MaxDocs            int       `json:"maxDocs"`
	DocCount           int64     `json:"docCount"`
	MaxAttachmentBytes int64     `json:"maxAttachmentBytes"`
	AttachmentBytes    int64     `json:"attachmentBytes"`
	DocsExceeded       bool      `json:"docsExceeded"`
	BytesExceeded      bool      `json:"bytesExceeded"`
}

// GetSpaceQuota 查看空间文档数与附件容量占用。
func (s *KnowledgeService) GetSpaceQuota(ownerID, projectID, spaceID uuid.UUID) (*SpaceQuota, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	sp, err := s.loadSpace(ownerID, projectID, spaceID)
	if err != nil {
		return nil, err
	}
	var docCount int64
	_ = s.db.Model(&model.KnowledgeNode{}).
		Where("space_id = ? AND trashed_at IS NULL AND node_type = ?", spaceID, "doc").
		Count(&docCount).Error
	type metaRow struct {
		Data []byte `gorm:"column:data"`
	}
	var metas []metaRow
	_ = s.db.Table("kb_node_data").
		Select("kb_node_data.data").
		Joins("JOIN kb_nodes n ON n.id = kb_node_data.node_id").
		Where("n.space_id = ? AND n.trashed_at IS NULL AND kb_node_data.kind = ?", spaceID, "attachment").
		Find(&metas).Error
	var attBytes int64
	for _, m := range metas {
		attBytes += sumAttachmentSizes(m.Data)
	}
	q := &SpaceQuota{
		SpaceID:            spaceID,
		MaxDocs:            sp.MaxDocs,
		DocCount:           docCount,
		MaxAttachmentBytes: sp.MaxAttachmentBytes,
		AttachmentBytes:    attBytes,
	}
	if sp.MaxDocs > 0 && docCount >= int64(sp.MaxDocs) {
		q.DocsExceeded = true
	}
	if sp.MaxAttachmentBytes > 0 && attBytes >= sp.MaxAttachmentBytes {
		q.BytesExceeded = true
	}
	return q, nil
}

// assertSpaceQuotaForNewDoc 新建文档节点前检查配额。
func (s *KnowledgeService) assertSpaceQuotaForNewDoc(spaceID *uuid.UUID) error {
	if spaceID == nil {
		return nil
	}
	var sp model.KnowledgeSpace
	if err := s.db.Where("id = ?", *spaceID).First(&sp).Error; err != nil {
		return nil
	}
	if sp.MaxDocs <= 0 {
		return nil
	}
	var docCount int64
	_ = s.db.Model(&model.KnowledgeNode{}).
		Where("space_id = ? AND trashed_at IS NULL AND node_type = ?", *spaceID, "doc").
		Count(&docCount).Error
	if docCount >= int64(sp.MaxDocs) {
		return ErrSpaceQuota
	}
	return nil
}

// assertSpaceQuotaForAttachment 上传附件前检查容量。
func (s *KnowledgeService) assertSpaceQuotaForAttachment(spaceID *uuid.UUID, addBytes int64) error {
	if spaceID == nil || addBytes <= 0 {
		return nil
	}
	var sp model.KnowledgeSpace
	if err := s.db.Where("id = ?", *spaceID).First(&sp).Error; err != nil {
		return nil
	}
	if sp.MaxAttachmentBytes <= 0 {
		return nil
	}
	type metaRow struct {
		Data []byte `gorm:"column:data"`
	}
	var metas []metaRow
	_ = s.db.Table("kb_node_data").
		Select("kb_node_data.data").
		Joins("JOIN kb_nodes n ON n.id = kb_node_data.node_id").
		Where("n.space_id = ? AND n.trashed_at IS NULL AND kb_node_data.kind = ?", sp.ID, "attachment").
		Find(&metas).Error
	var used int64
	for _, m := range metas {
		used += sumAttachmentSizes(m.Data)
	}
	if used+addBytes > sp.MaxAttachmentBytes {
		return ErrSpaceQuota
	}
	return nil
}

func sumAttachmentSizes(raw []byte) int64 {
	if len(raw) == 0 {
		return 0
	}
	// 粗解析："size":123
	var total int64
	s := string(raw)
	for {
		i := strings.Index(s, `"size"`)
		if i < 0 {
			break
		}
		s = s[i+6:]
		j := strings.IndexAny(s, "0123456789")
		if j < 0 {
			break
		}
		s = s[j:]
		var n int64
		for len(s) > 0 && s[0] >= '0' && s[0] <= '9' {
			n = n*10 + int64(s[0]-'0')
			s = s[1:]
		}
		total += n
	}
	return total
}

// recordSharePasswordFailure 口令错误时累计失败；超限返回 ErrSharePasswordLocked。
func (s *KnowledgeService) recordSharePasswordFailure(share *model.KnowledgeShare, clientKey string) error {
	if share == nil {
		return ErrValidation
	}
	key := strings.TrimSpace(clientKey)
	if key == "" {
		key = "anon"
	}
	if utf8.RuneCountInString(key) > 128 {
		key = string([]rune(key)[:128])
	}
	_ = s.db.AutoMigrate(&SharePasswordAttempt{})
	limit := share.PasswordFailLimit
	if limit <= 0 {
		limit = defaultSharePasswordFailLimit
	}
	now := time.Now().UTC()
	var row SharePasswordAttempt
	err := s.db.Where("share_id = ? AND client_key = ?", share.ID, key).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		row = SharePasswordAttempt{
			ID: uuid.New(), ShareID: share.ID, ClientKey: key,
			FailCount: 1, UpdatedAt: now,
		}
		if row.FailCount >= limit {
			until := now.Add(time.Duration(sharePasswordLockMinutes) * time.Minute)
			row.LockedUntil = &until
		}
		if cerr := s.db.Create(&row).Error; cerr != nil {
			log.Printf("share password attempt create: %v", cerr)
		}
		if row.LockedUntil != nil && row.LockedUntil.After(now) {
			return ErrSharePasswordLocked
		}
		return ErrValidation
	}
	if err != nil {
		log.Printf("share password attempt load: %v", err)
		return ErrValidation
	}
	if row.LockedUntil != nil && row.LockedUntil.After(now) {
		return ErrSharePasswordLocked
	}
	next := row.FailCount + 1
	upd := map[string]any{"fail_count": next, "updated_at": now}
	if next >= limit {
		until := now.Add(time.Duration(sharePasswordLockMinutes) * time.Minute)
		upd["locked_until"] = until
		row.LockedUntil = &until
	}
	if uerr := s.db.Model(&SharePasswordAttempt{}).Where("id = ?", row.ID).Updates(upd).Error; uerr != nil {
		log.Printf("share password attempt update: %v", uerr)
	}
	if row.LockedUntil != nil && row.LockedUntil.After(now) {
		return ErrSharePasswordLocked
	}
	return ErrValidation
}

func (s *KnowledgeService) clearSharePasswordFailure(shareID uuid.UUID, clientKey string) {
	key := strings.TrimSpace(clientKey)
	if key == "" {
		key = "anon"
	}
	_ = s.db.Where("share_id = ? AND client_key = ?", shareID, key).Delete(&SharePasswordAttempt{}).Error
}

func (s *KnowledgeService) assertSharePasswordNotLocked(share *model.KnowledgeShare, clientKey string) error {
	if share == nil {
		return nil
	}
	key := strings.TrimSpace(clientKey)
	if key == "" {
		key = "anon"
	}
	_ = s.db.AutoMigrate(&SharePasswordAttempt{})
	var row SharePasswordAttempt
	err := s.db.Where("share_id = ? AND client_key = ?", share.ID, key).First(&row).Error
	if err != nil {
		return nil
	}
	now := time.Now().UTC()
	if row.LockedUntil != nil && row.LockedUntil.After(now) {
		return ErrSharePasswordLocked
	}
	return nil
}

// bumpShareViewCount 成功打开正文后累计访问次数；达上限返回 ErrShareMaxViews。
func (s *KnowledgeService) bumpShareViewCount(share *model.KnowledgeShare) error {
	if share == nil || share.MaxViews <= 0 {
		return nil
	}
	if share.ViewCount >= share.MaxViews {
		return ErrShareMaxViews
	}
	res := s.db.Model(&model.KnowledgeShare{}).
		Where("id = ? AND (max_views <= 0 OR view_count < max_views)", share.ID).
		UpdateColumn("view_count", gorm.Expr("view_count + 1"))
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected == 0 {
		return ErrShareMaxViews
	}
	share.ViewCount++
	return nil
}
