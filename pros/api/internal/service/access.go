package service

// 统一的权限解析层。
//
// 之前权限判断散在三处：
//   - assertSpaceAccess：空间级角色（查看/编辑/管理）；
//   - nodeVisible：节点级可见范围（private + 名单 + 父级继承）；
//   - actorDocAccess / block_permission：文档与块级权限。
//
// 它们各自实现「谁能看到 / 谁能改」，读路径与写路径容易漏掉其中一层
// （例如空间编辑者能改别人的私有节点、锁定节点无人校验）。
// 这里收敛成一个解析器：调用方只描述「谁、对什么、要什么档位」，
// 由 Resolve* 统一叠加空间角色、节点可见性、锁定与块级权限。

import (
	"errors"
	"strings"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// AccessLevel 是统一的权限档位。
type AccessLevel int

const (
	// AccessNone 无权限。
	AccessNone AccessLevel = iota
	// AccessRead 可读。
	AccessRead
	// AccessWrite 可写（编辑内容 / 改节点）。
	AccessWrite
	// AccessAdmin 可管理（改权限、删除空间等）。
	AccessAdmin
)

// 把空间角色映射到统一档位。
func spaceRoleLevel(role string) AccessLevel {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case SpaceRoleAdmin:
		return AccessAdmin
	case SpaceRoleEditor:
		return AccessWrite
	case SpaceRoleViewer:
		return AccessRead
	default:
		return AccessNone
	}
}

// AccessDecision 是一次鉴权的结果：除了放行/拒绝，还给出角色与原因。
type AccessDecision struct {
	Level  AccessLevel
	Role   string
	Reason string
}

// Allowed 表示是否达到请求的档位。
func (d AccessDecision) Allowed() bool { return d.Level >= AccessRead }

// ResolveSpaceAccess 解析用户对空间的权限。
func (s *KnowledgeService) ResolveSpaceAccess(userID, projectID uuid.UUID, need AccessLevel) (AccessDecision, error) {
	role := s.SpaceRole(userID, projectID)
	decision := AccessDecision{Level: spaceRoleLevel(role), Role: role}
	if decision.Level == AccessNone {
		decision.Reason = "not a member of this space"
		return decision, ErrProjectMissing
	}
	if decision.Level < need {
		decision.Reason = "space role too low"
		return decision, ErrSpaceForbidden
	}
	return decision, nil
}

// ResolveNodeAccess 解析用户对目录节点的权限。
//
// 叠加顺序：空间角色 → 节点可见性（含父级继承）→ 编辑锁。
// read 需要空间只读；write 需要空间编辑，且节点未锁定（创建者与空间管理员除外）。
func (s *KnowledgeService) ResolveNodeAccess(userID uuid.UUID, node *model.KnowledgeNode, need AccessLevel) (AccessDecision, error) {
	if node == nil {
		return AccessDecision{Reason: "node missing"}, ErrNodeNotFound
	}
	decision, err := s.ResolveSpaceAccess(userID, node.ProjectID, AccessRead)
	if err != nil {
		return decision, err
	}
	if !s.nodeVisible(userID, *node) {
		decision.Reason = "node is private"
		return AccessDecision{Level: AccessNone, Role: decision.Role, Reason: decision.Reason}, ErrNodeNotFound
	}
	if need >= AccessWrite {
		spaceLevel := decision.Level
		if spaceLevel < AccessWrite {
			decision.Reason = "space role too low"
			return decision, ErrSpaceForbidden
		}
		if node.Locked && !nodeOwnedBy(node, userID) && spaceLevel < AccessAdmin {
			decision.Reason = "node is locked"
			return AccessDecision{Level: AccessRead, Role: decision.Role, Reason: decision.Reason}, ErrSpaceForbidden
		}
	}
	return decision, nil
}

// nodeOwnedBy 判断节点是否由该用户创建。
func nodeOwnedBy(node *model.KnowledgeNode, userID uuid.UUID) bool {
	return node.CreatedBy != nil && *node.CreatedBy == userID
}

// ResolveDocAccess 解析用户对文档的权限：所有者始终最高；否则按所属空间角色。
func (s *KnowledgeService) ResolveDocAccess(userID, docID uuid.UUID, need AccessLevel) (*model.CanvasDocument, AccessDecision, error) {
	var doc model.CanvasDocument
	if err := s.db.Where("id = ?", docID).First(&doc).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, AccessDecision{}, ErrDocumentNotFound
		}
		return nil, AccessDecision{}, err
	}
	if doc.OwnerUserID == userID {
		return &doc, AccessDecision{Level: AccessAdmin, Role: "owner"}, nil
	}
	if doc.ProjectID == nil {
		return nil, AccessDecision{Reason: "document is private"}, ErrDocumentNotFound
	}
	decision, err := s.ResolveSpaceAccess(userID, *doc.ProjectID, need)
	if err != nil {
		if errors.Is(err, ErrProjectMissing) {
			// 不泄露"文档存在但你没权限"。
			return nil, decision, ErrDocumentNotFound
		}
		return nil, decision, err
	}
	return &doc, decision, nil
}
