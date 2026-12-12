package service

import (
	"errors"
	"strings"

	"metamatrix/api/internal/content"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

const (
	BlockPermInherit  = ""
	BlockPermEdit     = "edit"
	BlockPermOwner    = "owner"
	BlockPermReadonly = "readonly"
	BlockPermHidden   = "hidden"
)

// ErrBlockPermission 表示当前用户不能改这块，或不能设置块级权限。
var ErrBlockPermission = errors.New("no permission to edit this block")

func NormalizeBlockPermission(raw string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", "inherit", "default":
		return BlockPermInherit, nil
	case "edit", "editor", "write":
		return BlockPermEdit, nil
	case "owner", "admin":
		return BlockPermOwner, nil
	case "readonly", "read", "view":
		return BlockPermReadonly, nil
	case "hidden", "hide", "confidential":
		return BlockPermHidden, nil
	default:
		return "", ErrValidation
	}
}

func CanSetBlockPermission(role string, canWrite bool) bool {
	if !canWrite {
		return false
	}
	r := strings.ToLower(strings.TrimSpace(role))
	return r == "owner" || r == SpaceRoleAdmin
}

func CanEditBlockContent(permission, role string, canWrite bool) bool {
	if !canWrite {
		return false
	}
	switch permission {
	case BlockPermInherit, BlockPermEdit:
		return true
	case BlockPermOwner:
		r := strings.ToLower(strings.TrimSpace(role))
		return r == "owner" || r == SpaceRoleAdmin
	case BlockPermReadonly:
		return false
	case BlockPermHidden:
		// 隐藏块：仅所有者/管理员可改；浏览者与普通编辑者都不可改正文。
		r := strings.ToLower(strings.TrimSpace(role))
		return r == "owner" || r == SpaceRoleAdmin
	default:
		return true
	}
}

// CanViewBlockContent 条 50：hidden 对非所有者/管理员不可见（编辑器占位 / 分享剥离）。
func CanViewBlockContent(permission, role string) bool {
	switch NormalizeBlockPermissionOrInherit(permission) {
	case BlockPermHidden:
		r := strings.ToLower(strings.TrimSpace(role))
		return r == "owner" || r == SpaceRoleAdmin
	default:
		return true
	}
}

func NormalizeBlockPermissionOrInherit(raw string) string {
	p, err := NormalizeBlockPermission(raw)
	if err != nil {
		return BlockPermInherit
	}
	return p
}

func actorDocAccess(db *gorm.DB, userID, docID uuid.UUID) (role string, canWrite bool, err error) {
	// 统一走文档权限解析：所有者最高；否则按所属空间角色。
	_, decision, err := NewKnowledgeService(db).ResolveDocAccess(userID, docID, AccessRead)
	if err != nil {
		return "", false, err
	}
	return decision.Role, decision.Level >= AccessWrite, nil
}

// GuardLockedBlockMutations 阻止无权限者改或删已设权限的块。权限以数据库已存值为准。
func GuardLockedBlockMutations(tx *gorm.DB, docID uuid.UUID, data []byte, role string, canWrite bool) error {
	if !canWrite {
		return ErrCollabReadOnly
	}
	var existing []model.DocBlock
	if err := tx.Where("document_id = ? AND deleted_at IS NULL", docID).Find(&existing).Error; err != nil {
		return err
	}
	extracted := content.ExtractDocBlocks(data)
	next := make(map[uuid.UUID]content.Block, len(extracted))
	for _, b := range extracted {
		id, err := uuid.Parse(b.ID)
		if err != nil {
			continue
		}
		next[id] = b
	}
	for _, row := range existing {
		if CanEditBlockContent(row.Permission, role, canWrite) {
			continue
		}
		got, ok := next[row.ID]
		if !ok {
			return ErrBlockPermission
		}
		if blockSnapshotChanged(row, got) {
			return ErrBlockPermission
		}
	}
	return nil
}

func blockSnapshotChanged(prev model.DocBlock, next content.Block) bool {
	if prev.ContentText != next.Text || prev.BlockType != next.Type {
		return true
	}
	return string(prev.Attrs) != string(mustJSON(next.Attrs))
}

func (s *DocBlockService) UpdatePermission(actorID, docID, blockID uuid.UUID, raw string) (*model.DocBlock, error) {
	role, canWrite, err := actorDocAccess(s.db, actorID, docID)
	if err != nil {
		return nil, err
	}
	if !CanSetBlockPermission(role, canWrite) {
		if !canWrite {
			return nil, ErrCollabReadOnly
		}
		return nil, ErrBlockPermission
	}
	permission, err := NormalizeBlockPermission(raw)
	if err != nil {
		return nil, err
	}
	row, err := s.GetBlock(actorID, docID, blockID)
	if err != nil {
		return nil, err
	}
	if err := s.db.Model(&model.DocBlock{}).
		Where("id = ? AND document_id = ?", blockID, docID).
		Update("permission", permission).Error; err != nil {
		return nil, err
	}
	row.Permission = permission
	return row, nil
}
