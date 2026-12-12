package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// 知识库 2.0：属性、模板、评论、回收站、收藏、空间看板、事件与导出。
//
// 这些能力都挂在既有 kb_documents / kb_nodes 之上：
// 不新增内容表，只新增「围绕目录与文档的元数据」，与飞书知识库的
// 「目录 + 页面属性 + 评论 + 模板 + 回收站」一一对应。

const (
	maxTemplateLabelRunes = 64
	maxTemplateHTMLBytes  = 64 * 1024
	maxCommentRunes       = 2000
	maxSummaryRunes       = 255
)

// KnowledgeTemplateInput 是新建模板的入参。
type KnowledgeTemplateInput struct {
	Key      string
	Label    string
	Icon     string
	Category string
	HTML     string
	// Scope 是模板作用域：personal（仅自己）| team（团队共享）| project（仅本项目）。
	Scope string
}

// NodeMetaInput 是节点元数据的增量更新。
// 指针为 nil 表示「不改」，避免把 false 误当成「置否」。
type NodeMetaInput struct {
	Alias    *string
	Summary  *string
	Favorite *bool
	Locked   *bool
	Archived *bool
	Trashed  *bool
}

// KnowledgeSummary 是空间看板数据。
type KnowledgeSummary struct {
	NodeCount     int64                  `json:"nodeCount"`
	DocCount      int64                  `json:"docCount"`
	FolderCount   int64                  `json:"folderCount"`
	CommentCount  int64                  `json:"commentCount"`
	OpenComments  int64                  `json:"openComments"`
	TagCount      int                    `json:"tagCount"`
	RecentUpdates []model.KnowledgeNode  `json:"recentUpdates"`
	Contributors  []KnowledgeContributor `json:"contributors"`
	Health        []KnowledgeHealthItem  `json:"health"`
}

// KnowledgeContributor 是贡献人统计。
type KnowledgeContributor struct {
	OwnerUserID uuid.UUID `json:"ownerUserId"`
	Documents   int64     `json:"documents"`
}

// KnowledgeHealthItem 是一条知识健康度提示。
type KnowledgeHealthItem struct {
	Kind    string `json:"kind"` // no_title | empty_doc | stale | no_summary
	DocID   string `json:"docId"`
	Title   string `json:"title"`
	Message string `json:"message"`
}

// ---------------------------------------------------------------- 模板

// builtinTemplates 是内置模板种子：飞书模板中心的最小可用集。
var builtinTemplates = buildBuiltinTemplates()

// SeedBuiltinTemplates 幂等写入内置模板。
// 按 key 去重：重复启动不会产生第二份同名模板。
// 同 key 的内置模板如果正文与当前生成的骨架不一致（内置模板是系统生成内容，
// 用户不能在界面上改），就地更新正文，保证升级后模板结构同步到最新版本。
func SeedBuiltinTemplates(db *gorm.DB) error {
	now := time.Now().UTC()
	for i := range builtinTemplates {
		tpl := builtinTemplates[i]
		var exist model.KnowledgeTemplate
		err := db.Model(&model.KnowledgeTemplate{}).
			Where("key = ? AND builtin = true", tpl.Key).First(&exist).Error
		if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		if err == nil {
			// 已存在：只有正文/标题/图标/分类变化时才更新，避免无谓写库。
			if exist.HTML == tpl.HTML && exist.Label == tpl.Label &&
				exist.Icon == tpl.Icon && exist.Category == tpl.Category {
				continue
			}
			if err := db.Model(&model.KnowledgeTemplate{}).
				Where("id = ?", exist.ID).
				Updates(map[string]any{
					"label":      tpl.Label,
					"icon":       tpl.Icon,
					"category":   tpl.Category,
					"html":       tpl.HTML,
					"updated_at": now,
				}).Error; err != nil {
				return err
			}
			continue
		}
		tpl.ID = uuid.New()
		tpl.Builtin = true
		tpl.SortOrder = i
		tpl.CreatedAt = now
		tpl.UpdatedAt = now
		if err := db.Create(&tpl).Error; err != nil {
			return err
		}
	}
	return nil
}

// ListTemplates 返回内置模板 + 当前用户的个人模板 + 项目模板。
func (s *KnowledgeService) ListTemplates(ownerID, projectID uuid.UUID) ([]model.KnowledgeTemplate, error) {
	var rows []model.KnowledgeTemplate
	// 团队模板只有发布后才对空间成员可见（清单 026）；作者本人始终可见。
	err := s.db.Where("builtin = true OR owner_user_id = ? OR (scope = 'team' AND published = true)", ownerID).
		Where("project_id IS NULL OR project_id = ?", projectID).
		Order("builtin DESC").Order("sort_order ASC").Order("created_at ASC").
		Find(&rows).Error
	if err != nil {
		return nil, err
	}
	return rows, nil
}

// CreateTemplate 存一份个人模板（可跨项目复用）。
func (s *KnowledgeService) CreateTemplate(ownerID, projectID uuid.UUID, in KnowledgeTemplateInput) (*model.KnowledgeTemplate, error) {
	label := strings.TrimSpace(in.Label)
	if label == "" || utf8.RuneCountInString(label) > maxTemplateLabelRunes {
		return nil, ErrValidation
	}
	if len(in.HTML) > maxTemplateHTMLBytes {
		return nil, ErrValidation
	}
	key := strings.TrimSpace(in.Key)
	if key == "" {
		key = "user-" + uuid.NewString()[:8]
	}
	icon, err := cleanNodeIcon(in.Icon, "doc")
	if err != nil {
		return nil, err
	}
	category := strings.TrimSpace(in.Category)
	if category == "" {
		category = "我的模板"
	}
	scope := strings.TrimSpace(in.Scope)
	switch scope {
	case "", "personal", "team", "project":
	default:
		return nil, ErrValidation
	}
	if scope == "" {
		scope = "personal"
	}
	// 项目级模板会落进 kb_templates.project_id，必须是该项目成员才能写；
	// 个人模板是用户自己的资源，不受项目权限约束。
	if scope == "project" {
		if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
			return nil, err
		}
	}
	now := time.Now().UTC()
	tpl := &model.KnowledgeTemplate{
		ID:          uuid.New(),
		OwnerUserID: &ownerID,
		Key:         key,
		Label:       label,
		Icon:        icon,
		Category:    category,
		Scope:       scope,
		HTML:        in.HTML,
		SortOrder:   100,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if scope == "project" {
		tpl.ProjectID = &projectID
	}
	if err := s.db.Create(tpl).Error; err != nil {
		return nil, err
	}
	return tpl, nil
}

// DeleteTemplate 只允许删自己的模板。
func (s *KnowledgeService) DeleteTemplate(ownerID, id uuid.UUID) error {
	return s.db.Where("id = ? AND owner_user_id = ? AND builtin = false", id, ownerID).
		Delete(&model.KnowledgeTemplate{}).Error
}

// ---------------------------------------------------------------- 节点元数据 / 回收站

// UpdateNodeMeta 更新节点的别名、摘要、收藏、锁定、归档与回收站状态。
func (s *KnowledgeService) UpdateNodeMeta(ownerID, projectID, nodeID uuid.UUID, in NodeMetaInput) (*model.KnowledgeNode, error) {
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	fields := map[string]interface{}{}
	if in.Alias != nil {
		alias := strings.TrimSpace(*in.Alias)
		if utf8.RuneCountInString(alias) > 64 {
			return nil, ErrValidation
		}
		if err := s.EnsureAliasUnique(projectID, nodeID, alias); err != nil {
			return nil, err
		}
		fields["alias"] = alias
	}
	if in.Summary != nil {
		summary := strings.TrimSpace(*in.Summary)
		if utf8.RuneCountInString(summary) > maxSummaryRunes {
			return nil, ErrValidation
		}
		fields["summary"] = summary
	}
	if in.Favorite != nil {
		fields["favorite"] = *in.Favorite
	}
	if in.Locked != nil {
		fields["locked"] = *in.Locked
	}
	if in.Archived != nil {
		if *in.Archived {
			now := time.Now().UTC()
			fields["archived_at"] = now
		} else {
			fields["archived_at"] = nil
		}
	}
	if in.Trashed != nil {
		if *in.Trashed {
			now := time.Now().UTC()
			fields["trashed_at"] = now
		} else {
			fields["trashed_at"] = nil
		}
	}
	// 恢复时父级可能已经不在（被彻底删除，或父级仍在回收站/归档里）。
	// 这时把节点提升到根，否则它恢复后依旧在树上无处可见。
	if in.Trashed != nil && !*in.Trashed {
		if promoted, err := s.promoteIfParentInvisible(projectID, *node); err != nil {
			return nil, err
		} else if promoted {
			fields["parent_id"] = nil
		}
	}
	if len(fields) == 0 {
		return node, nil
	}
	fields["updated_at"] = time.Now().UTC()
	if err := s.db.Model(&model.KnowledgeNode{}).Where("id = ?", nodeID).Updates(fields).Error; err != nil {
		return nil, err
	}
	// 软删 / 归档 / 恢复都要级联到子孙：父节点不可见时，子节点留在库里
	// 就成了「接口能查、树上永远看不见」的幽灵数据。
	if in.Trashed != nil || in.Archived != nil {
		if err := s.cascadeNodeState(projectID, nodeID, fields); err != nil {
			return nil, err
		}
	}
	if in.Trashed != nil && *in.Trashed {
		_ = s.markTrashed(projectID, node, ownerID)
	}
	if in.Trashed != nil && !*in.Trashed {
		_ = s.clearTrashMark(nodeID)
	}
	_ = s.AppendEvent(s.db, projectID, "node.meta", &nodeID, node.DocumentID, ownerID, "")
	return s.getWritableNode(ownerID, projectID, nodeID)
}

// promoteIfParentInvisible 判断节点的父链是否已经失效（不存在 / 在回收站 / 已归档）。
// 失效时调用方应把节点提升到根级。
func (s *KnowledgeService) promoteIfParentInvisible(projectID uuid.UUID, node model.KnowledgeNode) (bool, error) {
	parentID := node.ParentID
	depth := 0
	for parentID != nil && depth < maxTreeDepth {
		var parent model.KnowledgeNode
		err := s.db.Where("id = ? AND project_id = ?", *parentID, projectID).First(&parent).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return true, nil
		}
		if err != nil {
			return false, err
		}
		if parent.TrashedAt != nil || parent.ArchivedAt != nil {
			return true, nil
		}
		parentID = parent.ParentID
		depth++
	}
	return false, nil
}

// cascadeNodeState 把回收站 / 归档状态同步给整棵子树。
// 只处理仍然处于「未删除未归档」的子孙，避免把历史上已单独处理的节点覆盖掉。
func (s *KnowledgeService) cascadeNodeState(projectID, nodeID uuid.UUID, fields map[string]interface{}) error {
	descendants, err := s.collectDescendants(s.db, projectID, nodeID)
	if err != nil {
		return err
	}
	if len(descendants) == 0 {
		return nil
	}
	cascade := map[string]interface{}{}
	if v, ok := fields["trashed_at"]; ok {
		cascade["trashed_at"] = v
	}
	if v, ok := fields["archived_at"]; ok {
		cascade["archived_at"] = v
	}
	if len(cascade) == 0 {
		return nil
	}
	return s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND id IN ?", projectID, descendants).
		Updates(cascade).Error
}

// ListTrash 返回回收站里的节点。spaceID 非空时只返回该知识库的节点。
func (s *KnowledgeService) ListTrash(ownerID, projectID uuid.UUID, spaceID *uuid.UUID) ([]model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	q := s.db.Where("project_id = ? AND trashed_at IS NOT NULL", projectID)
	if spaceID != nil {
		q = q.Where("space_id = ?", *spaceID)
	}
	var rows []model.KnowledgeNode
	if err := q.Order("trashed_at DESC").Find(&rows).Error; err != nil {
		return nil, err
	}
	rows, err := s.overlayDocTitles(ownerID, rows)
	if err != nil {
		return nil, err
	}
	s.attachTrashMarks(rows)
	return rows, nil
}

// PurgeNode 彻底删除回收站里的节点（连带子孙）。
func (s *KnowledgeService) PurgeNode(ownerID, projectID, nodeID uuid.UUID) error {
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return err
	}
	if node.TrashedAt == nil {
		return ErrValidation
	}
	var docIDs []uuid.UUID
	err = s.db.Transaction(func(tx *gorm.DB) error {
		descendants, err := s.collectDescendants(tx, projectID, nodeID)
		if err != nil {
			return err
		}
		ids := append(descendants, nodeID)
		if err := s.assertNoLegalHold(tx, ids); err != nil {
			return err
		}
		if err := s.detachMediaReferences(tx, ids); err != nil {
			return err
		}
		docIDs, err = s.collectDocumentIDs(tx, ids)
		if err != nil {
			return err
		}
		// 只删节点，不删个人附件库里的原件。
		return tx.Unscoped().Where("id IN ?", ids).Delete(&model.KnowledgeNode{}).Error
	})
	if err != nil {
		return err
	}
	// 彻底删除时连带清理没有其它节点引用的正文，避免正文残留仍被搜到。
	return s.deleteOrphanDocuments(ownerID, docIDs)
}

// CopyNode 复制一个节点（文档节点连正文一起复制），落到目标父级下。
func (s *KnowledgeService) CopyNode(ownerID, projectID, nodeID uuid.UUID, newParentID *uuid.UUID) (*model.KnowledgeNode, error) {
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	if newParentID != nil {
		if err := s.assertParentCycle(ownerID, projectID, newParentID, &nodeID); err != nil {
			return nil, err
		}
	}
	var newDocID *uuid.UUID
	if node.DocumentID != nil {
		copied, err := s.copyDocument(ownerID, *node.DocumentID, node.Title+"（副本）")
		if err != nil {
			return nil, err
		}
		newDocID = &copied
	}
	input := KnowledgeNodeInput{
		ParentID:   newParentID,
		NodeType:   node.NodeType,
		Title:      node.Title + "（副本）",
		Icon:       node.Icon,
		DocumentID: newDocID,
	}
	copied, err := s.Create(ownerID, projectID, input)
	if err != nil {
		return nil, err
	}
	return copied, nil
}

// copyDocument 复制一篇文档的正文，产出新的 kb_documents 行。
// 复制的是「内容快照」：不复制修订历史（飞书复制页面同理，版本独立）。
func (s *KnowledgeService) copyDocument(ownerID, docID uuid.UUID, title string) (uuid.UUID, error) {
	var src model.CanvasDocument
	if err := s.db.Where("id = ? AND owner_user_id = ?", docID, ownerID).First(&src).Error; err != nil {
		return uuid.Nil, err
	}
	now := time.Now().UTC()
	dst := model.CanvasDocument{
		ID:            uuid.New(),
		OwnerUserID:   ownerID,
		CanvasType:    src.CanvasType,
		Title:         title,
		Notes:         src.Notes,
		TemplateID:    src.TemplateID,
		ProjectID:     src.ProjectID,
		SchemaVersion: src.SchemaVersion,
		SaveVersion:   1,
		CurrentData:   src.CurrentData,
		ContentText:   src.ContentText,
		CreatedAt:     now,
		UpdatedAt:     now,
	}
	if err := s.db.Create(&dst).Error; err != nil {
		return uuid.Nil, err
	}
	// 复制文档属性：状态、标签、摘要一起带过去。
	var props model.DocProperty
	if err := s.db.Where("doc_id = ?", src.ID).First(&props).Error; err == nil {
		props.DocID = dst.ID
		props.CreatedAt = now
		props.UpdatedAt = now
		if err := s.db.Create(&props).Error; err != nil {
			return uuid.Nil, err
		}
	}
	return dst.ID, nil
}

// BatchNodeOp 是批量操作类型。
const (
	BatchTrash    = "trash"
	BatchFavorite = "favorite"
	BatchArchive  = "archive"
	BatchMove     = "move"
	BatchIcon     = "icon"
)

// BatchNodes 对一批节点做同一个操作（飞书批量移动/删除）。
func (s *KnowledgeService) BatchNodes(ownerID, projectID uuid.UUID, ids []uuid.UUID, op string, parentID *uuid.UUID, value string) (int, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	// 批量操作统一按空间编辑档位把关。
	// 之前只有「改类型」这一支是裸 SQL 更新，完全绕过了鉴权：
	// 任何登录用户都能改任意项目里任意节点的 node_type。
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return 0, err
	}
	count := 0
	for _, id := range ids {
		switch op {
		case BatchTrash:
			if _, err := s.UpdateNodeMeta(ownerID, projectID, id, NodeMetaInput{Trashed: boolPtr(true)}); err != nil {
				return count, err
			}
		case BatchFavorite:
			if _, err := s.UpdateNodeMeta(ownerID, projectID, id, NodeMetaInput{Favorite: boolPtr(value == "on")}); err != nil {
				return count, err
			}
		case BatchArchive:
			if _, err := s.UpdateNodeMeta(ownerID, projectID, id, NodeMetaInput{Archived: boolPtr(value == "on")}); err != nil {
				return count, err
			}
		case BatchMove:
			if _, err := s.Move(ownerID, projectID, id, KnowledgeMoveInput{ParentID: parentID}); err != nil {
				return count, err
			}
		case "type":
			nodeType := validateNodeType(value)
			// 这一支以前直接 UPDATE，没有节点级可见性与编辑锁校验，
			// 现在统一走 getWritableNode：与其它批量分支保持同一把锁。
			node, err := s.getWritableNode(ownerID, projectID, id)
			if err != nil {
				return count, err
			}
			if err := s.db.Model(&model.KnowledgeNode{}).
				Where("id = ? AND project_id = ?", node.ID, projectID).
				Update("node_type", nodeType).Error; err != nil {
				return count, err
			}
		case BatchIcon:
			icon, err := cleanNodeIcon(value, "doc")
			if err != nil {
				return count, err
			}
			if _, err := s.Update(ownerID, projectID, id, nil, &icon, nil, nil); err != nil {
				return count, err
			}
		default:
			return count, ErrValidation
		}
		count++
	}
	return count, nil
}

// ---------------------------------------------------------------- 文档属性

// GetDocProps 读文档属性；没有记录时返回默认值（draft）。
func (s *KnowledgeService) GetDocProps(ownerID, docID uuid.UUID) (*model.DocProperty, error) {
	doc, err := s.accessDocument(ownerID, docID, SpaceRoleViewer)
	if err != nil {
		return nil, err
	}
	var props model.DocProperty
	err = s.db.Where("doc_id = ?", docID).First(&props).Error
	if err == gorm.ErrRecordNotFound {
		blank := &model.DocProperty{
			DocID:       docID,
			OwnerUserID: doc.OwnerUserID,
			Status:      "draft",
			CreatedAt:   time.Now().UTC(),
			UpdatedAt:   time.Now().UTC(),
		}
		decorateDocProps(blank)
		return blank, nil
	}
	if err != nil {
		return nil, err
	}
	decorateDocProps(&props)
	return &props, nil
}

// decorateDocProps 计算公式字段，并把内置数值（预算、截止日期）并入公式上下文。
func decorateDocProps(props *model.DocProperty) {
	defs := fieldDefsFromJSON(props.Fields)
	values := fieldValuesFromJSON(props.FieldValues)
	base := map[string]float64{"number": props.Number, "today": todayDays()}
	for _, f := range defs {
		if v, ok := valueToNumber(values[f.Key]); ok {
			base[f.Key] = v
		}
	}
	if props.DueAt != nil {
		base["dueAt"] = daysFromTime(*props.DueAt)
	}
	props.Computed = computeFields(defs, values, base)
}

// DocPropsInput 是文档属性的增量更新。
type DocPropsInput struct {
	Status         *string
	ReviewerUserID *uuid.UUID
	DueAt          *time.Time
	ClearDueAt     bool
	Tags           *string
	Summary        *string
	CoverColor     *string
	CoverURL       *string
	// Members 是参与人（逗号分隔的用户 ID）。
	Members *string
	// Priority 是优先级：low | normal | high | urgent。
	Priority *string
	// Milestone 是里程碑，Sprint 是迭代周期。
	Milestone *string
	Sprint    *string
	// Number 是自定义数值（预算 / 工时 / 评分）。
	Number *float64
	// Fields 是自定义字段定义（覆盖式写入）。
	Fields *[]FieldDef
	// FieldValues 是自定义字段取值（按 key 合并）。
	FieldValues *map[string]any
}

// UpsertDocProps 写文档属性。
func (s *KnowledgeService) UpsertDocProps(ownerID, docID uuid.UUID, in DocPropsInput) (*model.DocProperty, error) {
	if _, err := s.accessDocument(ownerID, docID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	props, err := s.GetDocProps(ownerID, docID)
	if err != nil {
		return nil, err
	}
	if in.Status != nil {
		status := strings.TrimSpace(*in.Status)
		if status != "draft" && status != "published" && status != "archived" {
			return nil, ErrValidation
		}
		props.Status = status
	}
	if in.ReviewerUserID != nil {
		props.ReviewerUserID = in.ReviewerUserID
	}
	if in.ClearDueAt {
		props.DueAt = nil
	} else if in.DueAt != nil {
		props.DueAt = in.DueAt
	}
	if in.Tags != nil {
		tags := strings.TrimSpace(*in.Tags)
		if utf8.RuneCountInString(tags) > 255 {
			return nil, ErrValidation
		}
		props.Tags = tags
	}
	if in.Summary != nil {
		summary := strings.TrimSpace(*in.Summary)
		if utf8.RuneCountInString(summary) > maxSummaryRunes {
			return nil, ErrValidation
		}
		props.Summary = summary
	}
	if in.CoverColor != nil {
		props.CoverColor = strings.TrimSpace(*in.CoverColor)
	}
	if in.CoverURL != nil {
		props.CoverURL = strings.TrimSpace(*in.CoverURL)
	}
	if in.Members != nil {
		members := strings.TrimSpace(*in.Members)
		if utf8.RuneCountInString(members) > 512 {
			return nil, ErrValidation
		}
		props.Members = members
	}
	if in.Priority != nil {
		priority := strings.TrimSpace(*in.Priority)
		switch priority {
		case "low", "normal", "high", "urgent":
		default:
			return nil, ErrValidation
		}
		props.Priority = priority
	}
	if in.Milestone != nil {
		props.Milestone = strings.TrimSpace(*in.Milestone)
	}
	if in.Sprint != nil {
		props.Sprint = strings.TrimSpace(*in.Sprint)
	}
	if in.Number != nil {
		props.Number = *in.Number
	}
	if in.Fields != nil {
		clean, err := normalizeFieldDefs(*in.Fields)
		if err != nil {
			return nil, err
		}
		raw, err := json.Marshal(clean)
		if err != nil {
			return nil, err
		}
		props.Fields = datatypes.JSON(raw)
	}
	if in.FieldValues != nil {
		merged := fieldValuesFromJSON(props.FieldValues)
		for k, v := range *in.FieldValues {
			merged[k] = v
		}
		raw, err := json.Marshal(merged)
		if err != nil {
			return nil, err
		}
		props.FieldValues = datatypes.JSON(raw)
	}
	// 发布态必须有摘要：否则目录卡片与搜索结果显示不出这篇讲了什么。
	if props.Status == "published" && strings.TrimSpace(props.Summary) == "" {
		return nil, ErrValidation
	}
	// 必填字段：定义了必填项却没填值时拒绝保存。
	if err := validateRequiredFields(props); err != nil {
		return nil, err
	}
	props.UpdatedAt = time.Now().UTC()
	if err := s.db.Save(props).Error; err != nil {
		return nil, err
	}
	decorateDocProps(props)
	return props, nil
}

// validateRequiredFields 校验必填自定义字段。
func validateRequiredFields(props *model.DocProperty) error {
	defs := fieldDefsFromJSON(props.Fields)
	if len(defs) == 0 {
		return nil
	}
	values := fieldValuesFromJSON(props.FieldValues)
	for _, f := range defs {
		if !f.Required {
			continue
		}
		switch v := values[f.Key].(type) {
		case nil:
			return ErrValidation
		case string:
			if strings.TrimSpace(v) == "" {
				return ErrValidation
			}
		}
	}
	return nil
}

// ---------------------------------------------------------------- 评论

// ListComments 返回一篇文档的评论（未解决的在前）。
func (s *KnowledgeService) ListComments(ownerID, docID uuid.UUID) ([]model.DocComment, error) {
	if _, err := s.accessDocument(ownerID, docID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []model.DocComment
	err := s.db.Where("doc_id = ?", docID).
		Order("resolved ASC").Order("created_at ASC").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	return rows, nil
}

// AddComment 加一条评论。
// 默认需要编辑者；空间开启 ViewerCanComment 时浏览者也可评论。
func (s *KnowledgeService) AddComment(ownerID, docID uuid.UUID, parentID *uuid.UUID, quote, content string) (*model.DocComment, error) {
	doc, err := s.accessDocument(ownerID, docID, SpaceRoleViewer)
	if err != nil {
		return nil, err
	}
	need := SpaceRoleEditor
	if doc.ProjectID != nil {
		if sp := s.spaceForDocumentComment(*doc.ProjectID, docID); sp != nil && sp.ViewerCanComment {
			need = SpaceRoleViewer
		}
	}
	if need == SpaceRoleEditor {
		if _, err := s.accessDocument(ownerID, docID, SpaceRoleEditor); err != nil {
			return nil, err
		}
	}
	content = strings.TrimSpace(content)
	if content == "" || utf8.RuneCountInString(content) > maxCommentRunes {
		return nil, ErrValidation
	}
	now := time.Now().UTC()
	comment := &model.DocComment{
		ID:           uuid.New(),
		DocID:        docID,
		AuthorUserID: ownerID,
		ParentID:     parentID,
		Quote:        quote,
		Content:      content,
		BlockOffset:  -1,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	if err := s.db.Create(comment).Error; err != nil {
		return nil, err
	}
	s.noteCommentUnread(docID, ownerID)
	s.notifyNewComment(comment)
	return comment, nil
}

// UpdateComment 改评论内容或标记已解决。
func (s *KnowledgeService) UpdateComment(ownerID, commentID uuid.UUID, content *string, resolved *bool) (*model.DocComment, error) {
	var comment model.DocComment
	if err := s.db.Where("id = ? AND author_user_id = ?", commentID, ownerID).First(&comment).Error; err != nil {
		return nil, ErrNodeNotFound
	}
	if content != nil {
		clean := strings.TrimSpace(*content)
		if clean == "" || utf8.RuneCountInString(clean) > maxCommentRunes {
			return nil, ErrValidation
		}
		comment.Content = clean
	}
	if resolved != nil {
		comment.Resolved = *resolved
	}
	comment.UpdatedAt = time.Now().UTC()
	if err := s.db.Save(&comment).Error; err != nil {
		return nil, err
	}
	return &comment, nil
}

// DeleteComment 删自己的评论。
func (s *KnowledgeService) DeleteComment(ownerID, commentID uuid.UUID) error {
	return s.db.Where("id = ? AND author_user_id = ?", commentID, ownerID).
		Delete(&model.DocComment{}).Error
}

// ---------------------------------------------------------------- 最近浏览

// TouchView 记录一次文档访问。
func (s *KnowledgeService) TouchView(ownerID, docID uuid.UUID) error {
	now := time.Now().UTC()
	return s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("user_id = ? AND doc_id = ?", ownerID, docID).
			Delete(&model.KnowledgeView{}).Error; err != nil {
			return err
		}
		return tx.Create(&model.KnowledgeView{
			ID:       uuid.New(),
			UserID:   ownerID,
			DocID:    docID,
			ViewedAt: now,
		}).Error
	})
}

// RecentView 是最近浏览的一条记录。
type RecentView struct {
	DocID    uuid.UUID `json:"docId"`
	Title    string    `json:"title"`
	ViewedAt time.Time `json:"viewedAt"`
}

// ListRecentViews 返回最近浏览的文档。
func (s *KnowledgeService) ListRecentViews(ownerID uuid.UUID, limit int) ([]RecentView, error) {
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	var rows []model.KnowledgeView
	if err := s.db.Where("user_id = ?", ownerID).
		Order("viewed_at DESC").Limit(limit).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := []RecentView{}
	if len(rows) == 0 {
		return out, nil
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		ids = append(ids, row.DocID)
	}
	var docs []model.CanvasDocument
	if err := s.db.Select("id", "title").Where("id IN ? AND owner_user_id = ?", ids, ownerID).
		Find(&docs).Error; err != nil {
		return nil, err
	}
	titles := map[uuid.UUID]string{}
	for _, doc := range docs {
		titles[doc.ID] = doc.Title
	}
	for _, row := range rows {
		out = append(out, RecentView{DocID: row.DocID, Title: titles[row.DocID], ViewedAt: row.ViewedAt})
	}
	return out, nil
}

// ---------------------------------------------------------------- 事件

// AppendEvent 追加一条知识变更事件（outbox）。
//
// 配置了飞书机器人 webhook 时，变更会自动推送到群里（096）：
// 推送是尽力而为，失败只记日志，不影响事件落库。
func (s *KnowledgeService) AppendEvent(db *gorm.DB, projectID uuid.UUID, eventType string, nodeID, docID *uuid.UUID, actorID uuid.UUID, payload string) error {
	err := db.Create(&model.KnowledgeEvent{
		ID:          uuid.New(),
		ProjectID:   projectID,
		EventType:   eventType,
		NodeID:      nodeID,
		DocumentID:  docID,
		ActorUserID: actorID,
		Payload:     payload,
		CreatedAt:   time.Now().UTC(),
	}).Error
	// 文档标成小改动时仍记事件，但不推飞书。表还没建或没有策略时照常推送。
	minor := false
	if err == nil && docID != nil {
		var flags []bool
		if qerr := db.Table("kb_doc_policies").Where("doc_id = ?", *docID).Limit(1).Pluck("minor_edit", &flags).Error; qerr == nil && len(flags) == 1 {
			minor = flags[0]
		}
	}
	if err == nil && s.feishuWebhook != "" && !minor {
		text := fmt.Sprintf("知识库变更：%s（项目 %s）", eventType, projectID.String()[:8])
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			if notifyErr := s.NotifyFeishu(ctx, text); notifyErr != nil {
				log.Printf("knowledge feishu notify failed: %v", notifyErr)
			}
		}()
	}
	return err
}

// ListEvents 返回项目最近的知识变更事件。
// ListEvents 列出知识库事件流。
//
// spaceID 非 nil 时只返回该知识库的事件：事件本身没有 space_id 列，
// 归属靠它引用的 node_id / document_id 是否落在该知识库内。
func (s *KnowledgeService) ListEvents(ownerID, projectID uuid.UUID, limit int, spaceID *uuid.UUID) ([]model.KnowledgeEvent, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	q := s.db.Where("project_id = ?", projectID)
	if spaceID != nil {
		nodeIDs := s.scopeNodeIDs(projectID, spaceID)
		docIDs := s.scopeDocIDs(projectID, spaceID)
		if len(nodeIDs) == 0 && len(docIDs) == 0 {
			return []model.KnowledgeEvent{}, nil
		}
		q = q.Where("node_id IN ? OR document_id IN ?", nodeIDs, docIDs)
	}
	var rows []model.KnowledgeEvent
	if err := q.Order("created_at DESC").Limit(limit).Find(&rows).Error; err != nil {
		return nil, err
	}
	if s.digestEnabled(ownerID, projectID) && len(rows) > 1 {
		summary := rows[0]
		summary.EventType = "digest"
		summary.Payload = DigestLine(rows)
		summary.NodeID = nil
		summary.DocumentID = nil
		return []model.KnowledgeEvent{summary}, nil
	}
	return rows, nil
}

// ---------------------------------------------------------------- 看板

// SpaceSummary 汇总空间看板数据。
//
// spaceID 决定统计口径：非 nil 时只统计该知识库（目录节点 / 文档 / 评论 / 标签 /
// 健康度 / 贡献人 / 最近更新都按知识库过滤）；nil 表示「全部知识库」，等同项目级口径。
func (s *KnowledgeService) SpaceSummary(ownerID, projectID uuid.UUID, spaceID *uuid.UUID) (*KnowledgeSummary, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	summary := &KnowledgeSummary{
		RecentUpdates: []model.KnowledgeNode{},
		Contributors:  []KnowledgeContributor{},
		Health:        []KnowledgeHealthItem{},
	}
	if err := s.scopeNodes(projectID, spaceID).
		Count(&summary.NodeCount).Error; err != nil {
		return nil, err
	}
	if err := s.scopeNodes(projectID, spaceID).
		Where("node_type = 'folder'").
		Count(&summary.FolderCount).Error; err != nil {
		return nil, err
	}
	if err := s.scopeDocs(projectID, spaceID).
		Count(&summary.DocCount).Error; err != nil {
		return nil, err
	}
	if err := s.db.Model(&model.DocComment{}).
		Where("doc_id IN (?)", s.scopeDocIDs(projectID, spaceID)).
		Count(&summary.CommentCount).Error; err != nil {
		return nil, err
	}
	if err := s.db.Model(&model.DocComment{}).
		Where("doc_id IN (?) AND resolved = false", s.scopeDocIDs(projectID, spaceID)).
		Count(&summary.OpenComments).Error; err != nil {
		return nil, err
	}

	// 最近更新：按节点 updated_at 倒序取 8 条。
	var recent []model.KnowledgeNode
	if err := s.scopeNodes(projectID, spaceID).
		Order("updated_at DESC").Limit(8).Find(&recent).Error; err != nil {
		return nil, err
	}
	titled, err := s.overlayDocTitles(ownerID, recent)
	if err != nil {
		return nil, err
	}
	summary.RecentUpdates = titled

	// 贡献人：按文档属主统计。
	type row struct {
		OwnerUserID uuid.UUID
		Count       int64
	}
	var rows []row
	if err := s.scopeDocs(projectID, spaceID).
		Select("owner_user_id, COUNT(*) as count").
		Group("owner_user_id").Scan(&rows).Error; err != nil {
		return nil, err
	}
	for _, r := range rows {
		summary.Contributors = append(summary.Contributors,
			KnowledgeContributor{OwnerUserID: r.OwnerUserID, Documents: r.Count})
	}

	// 健康度：无标题、正文为空、久未更新、缺摘要。
	var docs []model.CanvasDocument
	if err := s.scopeDocs(projectID, spaceID).Find(&docs).Error; err != nil {
		return nil, err
	}
	staleBefore := time.Now().UTC().Add(-30 * 24 * time.Hour)
	tags := map[string]bool{}
	for _, doc := range docs {
		if strings.TrimSpace(doc.Title) == "" {
			summary.Health = append(summary.Health, KnowledgeHealthItem{
				Kind: "no_title", DocID: doc.ID.String(), Title: doc.Title,
				Message: "文档没有标题，目录里几乎认不出来",
			})
		}
		if strings.TrimSpace(doc.ContentText) == "" {
			summary.Health = append(summary.Health, KnowledgeHealthItem{
				Kind: "empty_doc", DocID: doc.ID.String(), Title: doc.Title,
				Message: "正文为空，补一句背景也算数",
			})
		}
		if doc.UpdatedAt.Before(staleBefore) {
			summary.Health = append(summary.Health, KnowledgeHealthItem{
				Kind: "stale", DocID: doc.ID.String(), Title: doc.Title,
				Message: "超过 30 天没更新，确认是否已过期",
			})
		}
		var props model.DocProperty
		if err := s.db.Where("doc_id = ?", doc.ID).First(&props).Error; err == nil {
			if strings.TrimSpace(props.Summary) == "" {
				summary.Health = append(summary.Health, KnowledgeHealthItem{
					Kind: "no_summary", DocID: doc.ID.String(), Title: doc.Title,
					Message: "缺少摘要，搜索结果里只能看到标题",
				})
			}
			for _, tag := range strings.Split(props.Tags, ",") {
				tag = strings.TrimSpace(tag)
				if tag != "" {
					tags[tag] = true
				}
			}
		}
	}
	summary.TagCount = len(tags)
	// 失效引用：正文里 @ 提到 / 嵌入的文档已被删除，链接打不开。
	dangling, err := s.DanglingReferences(projectID, spaceID)
	if err != nil {
		return nil, err
	}
	summary.Health = append(summary.Health, danglingHealthItems(dangling)...)
	return summary, nil
}

// projectDocIDs 返回项目下的文档 id 列表，供子查询使用。
func (s *KnowledgeService) projectDocIDs(projectID uuid.UUID) []uuid.UUID {
	var ids []uuid.UUID
	s.db.Model(&model.CanvasDocument{}).
		Where("project_id = ? AND canvas_type = ?", projectID, DocCanvasType).
		Pluck("id", &ids)
	return ids
}

// ---------------------------------------------------------------- 导出

// ExportTreeMarkdown 把知识库导出成保留层级的 Markdown。
//
// spaceID 非 nil 时只导出该知识库的目录树：
// 导出的是「我在看的这个库」，全库导出会把别的库的内容一起打包走。
func (s *KnowledgeService) ExportTreeMarkdown(ownerID, projectID uuid.UUID, spaceID *uuid.UUID) (string, error) {
	nodes, err := s.TreeInSpace(ownerID, projectID, spaceID)
	if err != nil {
		return "", err
	}
	type entry struct {
		node     model.KnowledgeNode
		document string
	}
	entries := map[uuid.UUID]*entry{}
	order := []uuid.UUID{}
	for _, node := range nodes {
		entries[node.ID] = &entry{node: node}
		order = append(order, node.ID)
	}
	var docs []model.CanvasDocument
	docIDs := []uuid.UUID{}
	for _, node := range nodes {
		if node.DocumentID != nil {
			docIDs = append(docIDs, *node.DocumentID)
		}
	}
	if len(docIDs) > 0 {
		if err := s.db.Where("id IN ? AND owner_user_id = ?", docIDs, ownerID).Find(&docs).Error; err != nil {
			return "", err
		}
	}
	byDoc := map[uuid.UUID]model.CanvasDocument{}
	for _, doc := range docs {
		byDoc[doc.ID] = doc
	}
	for _, node := range nodes {
		if node.DocumentID != nil {
			if doc, ok := byDoc[*node.DocumentID]; ok {
				entries[node.ID].document = docToMarkdown(doc)
			}
		}
	}

	children := map[uuid.UUID][]uuid.UUID{}
	roots := []uuid.UUID{}
	for _, id := range order {
		node := entries[id].node
		if node.ParentID == nil {
			roots = append(roots, id)
			continue
		}
		if _, ok := entries[*node.ParentID]; !ok {
			roots = append(roots, id)
			continue
		}
		children[*node.ParentID] = append(children[*node.ParentID], id)
	}
	var out strings.Builder
	var walk func(id uuid.UUID, depth int)
	walk = func(id uuid.UUID, depth int) {
		node := entries[id].node
		out.WriteString(strings.Repeat("  ", depth) + "- [" + node.Title + "]")
		if node.Alias != "" {
			out.WriteString(" (@" + node.Alias + ")")
		}
		out.WriteString("\n")
		if body := strings.TrimSpace(entries[id].document); body != "" {
			for _, line := range strings.Split(body, "\n") {
				out.WriteString(strings.Repeat("  ", depth+1) + line + "\n")
			}
		}
		kids := children[id]
		sort.Slice(kids, func(a, b int) bool {
			return entries[kids[a]].node.SortOrder < entries[kids[b]].node.SortOrder
		})
		for _, kid := range kids {
			walk(kid, depth+1)
		}
	}
	for _, root := range roots {
		walk(root, 0)
	}
	return out.String(), nil
}

// docToMarkdown 把一篇文档的正文转成 Markdown 文本。
func docToMarkdown(doc model.CanvasDocument) string {
	html := extractDocHTML(doc.CurrentData)
	if html == "" {
		return doc.ContentText
	}
	return htmlToMarkdown(html)
}

var (
	headingRe = regexp.MustCompile(`(?is)<h([1-6])[^>]*>(.*?)</h[1-6]>`)
	paraRe    = regexp.MustCompile(`(?is)<p[^>]*>(.*?)</p>`)
	listRe    = regexp.MustCompile(`(?is)<li[^>]*>(.*?)</li>`)
	strongRe  = regexp.MustCompile(`(?is)<(?:strong|b)[^>]*>(.*?)</(?:strong|b)>`)
	emRe      = regexp.MustCompile(`(?is)<(?:em|i)[^>]*>(.*?)</(?:em|i)>`)
	codeRe    = regexp.MustCompile(`(?is)<code[^>]*>(.*?)</code>`)
	tagRe     = regexp.MustCompile(`(?is)<[^>]+>`)
)

// htmlToMarkdown 把富文本 HTML 转成 Markdown。
//
// 知识库正文是 TipTap 的 HTML 片段，只需要标题、列表、段落和行内样式，
// 不引入完整的 HTML 解析器：正则够用且不新增依赖。
func htmlToMarkdown(html string) string {
	out := headingRe.ReplaceAllStringFunc(html, func(m string) string {
		parts := headingRe.FindStringSubmatch(m)
		if len(parts) < 3 {
			return m
		}
		level := parts[1]
		text := strings.TrimSpace(stripTags(parts[2]))
		if text == "" {
			return ""
		}
		return "\n" + strings.Repeat("#", int(level[0]-'0')) + " " + text + "\n\n"
	})
	// 行内样式先转成 Markdown 标记，再抽段落/列表文本：
	// 反过来做的话 stripTags 会把 <strong> 连同加粗语义一起抹掉。
	out = strongRe.ReplaceAllString(out, "**$1**")
	out = emRe.ReplaceAllString(out, "*$1*")
	out = codeRe.ReplaceAllString(out, "`$1`")
	out = listRe.ReplaceAllStringFunc(out, func(m string) string {
		parts := listRe.FindStringSubmatch(m)
		if len(parts) < 2 {
			return m
		}
		text := strings.TrimSpace(stripTags(parts[1]))
		if text == "" {
			return ""
		}
		return "\n- " + text
	})
	out = paraRe.ReplaceAllStringFunc(out, func(m string) string {
		parts := paraRe.FindStringSubmatch(m)
		if len(parts) < 2 {
			return m
		}
		text := strings.TrimSpace(stripTags(parts[1]))
		if text == "" {
			return ""
		}
		return "\n" + text + "\n"
	})
	out = tagRe.ReplaceAllString(out, "")
	out = strings.ReplaceAll(out, "&nbsp;", " ")
	out = strings.ReplaceAll(out, "&amp;", "&")
	out = strings.ReplaceAll(out, "&lt;", "<")
	out = strings.ReplaceAll(out, "&gt;", ">")
	lines := []string{}
	for _, line := range strings.Split(out, "\n") {
		trimmed := strings.TrimRight(line, " \t")
		if strings.TrimSpace(trimmed) == "" {
			if len(lines) > 0 && lines[len(lines)-1] == "" {
				continue
			}
			lines = append(lines, "")
			continue
		}
		lines = append(lines, trimmed)
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}

// ExportFile 是导出结果。
type ExportFile struct {
	Filename string
	Format   string
	Content  string
}

// ExportDocumentFormat 导出一篇文档为指定格式。
//
// 支持 markdown / html / text / json：Word 与 PDF 由前端用 HTML 二次转换，
// 服务端不引第三方转换依赖。
func (s *KnowledgeService) ExportDocumentFormat(ownerID, docID uuid.UUID, format string) (*ExportFile, error) {
	var doc model.CanvasDocument
	if err := s.db.Where("id = ? AND owner_user_id = ?", docID, ownerID).First(&doc).Error; err != nil {
		return nil, ErrDocumentNotFound
	}
	name := strings.TrimSpace(doc.Title)
	if name == "" {
		name = "document"
	}
	html := extractDocHTML(doc.CurrentData)
	switch format {
	case "markdown", "md":
		return &ExportFile{
			Filename: name + ".md",
			Format:   "markdown",
			Content:  htmlToMarkdown(html),
		}, nil
	case "html":
		return &ExportFile{
			Filename: name + ".html",
			Format:   "html",
			Content:  "<!doctype html><meta charset=\"utf-8\"><title>" + name + "</title>" + html,
		}, nil
	case "text", "txt":
		return &ExportFile{
			Filename: name + ".txt",
			Format:   "text",
			Content:  stripTags(html),
		}, nil
	default:
		return &ExportFile{Filename: name + ".json", Format: "json", Content: string(doc.CurrentData)}, nil
	}
}

func boolPtr(v bool) *bool { return &v }


// assertNoLegalHold 法律保留文档禁止彻底删除。
func (s *KnowledgeService) assertNoLegalHold(tx *gorm.DB, nodeIDs []uuid.UUID) error {
	if len(nodeIDs) == 0 {
		return nil
	}
	var docIDs []uuid.UUID
	if err := tx.Model(&model.KnowledgeNode{}).Where("id IN ? AND document_id IS NOT NULL", nodeIDs).
		Pluck("document_id", &docIDs).Error; err != nil {
		return err
	}
	if len(docIDs) == 0 {
		return nil
	}
	var n int64
	if err := tx.Model(&model.KnowledgeDocPolicy{}).
		Where("doc_id IN ? AND legal_hold = ?", docIDs, true).Count(&n).Error; err != nil {
		return err
	}
	if n > 0 {
		return ErrDocLegalHold
	}
	return nil
}
