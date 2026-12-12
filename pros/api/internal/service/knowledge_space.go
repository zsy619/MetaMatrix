package service

import (
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 知识库（知识空间）的业务规则：
//
//   - 一个项目可以有多个知识库，与画布并列展示在项目页；
//   - 知识库是项目的子资源，权限沿用项目级角色（assertSpaceAccess）；
//   - 每个项目至少保留一个知识库：删掉最后一个会被拒绝，
//     否则项目页会出现「没有知识库」的空洞态，与「项目 = 知识空间」的历史语义冲突。

var (
	// ErrKnowledgeSpaceNotFound 表示知识库不存在或不属于该项目。
	ErrKnowledgeSpaceNotFound = errors.New("knowledge space not found")
	// ErrLastKnowledgeSpace 表示这是项目里最后一个知识库，不能删。
	ErrLastKnowledgeSpace = errors.New("project must keep at least one knowledge space")
)

const (
	maxSpaceNameRunes   = 120
	maxSpaceSummaryRune = 200
	defaultSpaceIcon    = "📚"
	defaultSpaceName    = "默认知识库"
)

// KnowledgeSpaceSummary 是项目页知识库卡片用的摘要。
type KnowledgeSpaceSummary struct {
	ID                uuid.UUID `json:"id"`
	ProjectID         uuid.UUID `json:"projectId"`
	Name              string    `json:"name"`
	Icon              string    `json:"icon"`
	Summary           string    `json:"summary"`
	SortOrder         int       `json:"sortOrder"`
	Pinned            bool      `json:"pinned"`
	NodeCount         int64     `json:"nodeCount"`
	DefaultTemplateID string    `json:"defaultTemplateId"`
	IsPublic          bool      `json:"isPublic"`
	PublicSiteSlug    string    `json:"publicSiteSlug"`
	PublicDomain      string    `json:"publicDomain"`
	TrashRetainDays   int       `json:"trashRetainDays"`
	CoverURL          string    `json:"coverUrl"`
	ThemeColor        string    `json:"themeColor"`
	ViewerCanComment  bool      `json:"viewerCanComment"`
	VersionRetainCount int     `json:"versionRetainCount"`
	MaxDocs            int     `json:"maxDocs"`
	MaxAttachmentBytes int64   `json:"maxAttachmentBytes"`
	WebhookURL         string  `json:"webhookUrl"`
	HomeLayout         string  `json:"homeLayout"`
	CreatedAt         time.Time `json:"createdAt"`
	UpdatedAt         time.Time `json:"updatedAt"`
}

// KnowledgeSpaceInput 是新建 / 修改知识库的入参。
type KnowledgeSpaceInput struct {
	Name    string
	Icon    string
	Summary string
	// Pinned 是固定到项目页顶部；nil 表示不改。
	Pinned *bool
	// DefaultTemplateID 非 nil 时更新新建文档用的模板。
	DefaultTemplateID *string
	IsPublic         *bool
	TrashRetainDays  *int
	CoverURL         *string
	ThemeColor       *string
	ViewerCanComment *bool
	VersionRetainCount *int
	MaxDocs            *int
	MaxAttachmentBytes *int64
	WebhookURL         *string
	HomeLayout         *string
	PublicSiteSlug     *string
	PublicDomain       *string
}

// ListSpaces 列出项目的知识库：固定优先 → 手工顺序位 → 创建时间。
func (s *KnowledgeService) ListSpaces(ownerID, projectID uuid.UUID) ([]KnowledgeSpaceSummary, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var rows []model.KnowledgeSpace
	if err := s.db.Model(&model.KnowledgeSpace{}).
		Where("project_id = ? AND archived_at IS NULL", projectID).
		Order("pinned DESC").
		Order("sort_order ASC").
		Order("created_at ASC").
		Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]KnowledgeSpaceSummary, 0, len(rows))
	for _, sp := range rows {
		var count int64
		if err := s.db.Model(&model.KnowledgeNode{}).
			Where("space_id = ? AND trashed_at IS NULL", sp.ID).
			Count(&count).Error; err != nil {
			return nil, err
		}
		out = append(out, KnowledgeSpaceSummary{
			ID:                sp.ID,
			ProjectID:         sp.ProjectID,
			Name:              sp.Name,
			Icon:              sp.Icon,
			Summary:           sp.Summary,
			SortOrder:         sp.SortOrder,
			Pinned:            sp.Pinned,
			NodeCount:         count,
			DefaultTemplateID: sp.DefaultTemplateID,
			IsPublic:          sp.IsPublic,
			PublicSiteSlug:    sp.PublicSiteSlug,
			PublicDomain:      sp.PublicDomain,
			TrashRetainDays:   sp.TrashRetainDays,
			CoverURL:          sp.CoverURL,
			ThemeColor:        sp.ThemeColor,
			ViewerCanComment:  sp.ViewerCanComment,
			VersionRetainCount: sp.VersionRetainCount,
			MaxDocs:            sp.MaxDocs,
			MaxAttachmentBytes: sp.MaxAttachmentBytes,
			WebhookURL:         sp.WebhookURL,
			HomeLayout:         sp.HomeLayout,
			CreatedAt:         sp.CreatedAt,
			UpdatedAt:         sp.UpdatedAt,
		})
	}
	return out, nil
}

// CreateSpace 在项目下新建一个知识库，顺序位接在已有知识库之后。
func (s *KnowledgeService) CreateSpace(ownerID, projectID uuid.UUID, in KnowledgeSpaceInput) (*model.KnowledgeSpace, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	name, err := validateSpaceName(in.Name)
	if err != nil {
		return nil, err
	}
	icon := cleanSpaceIcon(in.Icon)
	summary := strings.TrimSpace(in.Summary)
	if utf8.RuneCountInString(summary) > maxSpaceSummaryRune {
		return nil, ErrValidation
	}

	var maxOrder *int
	if err := s.db.Model(&model.KnowledgeSpace{}).
		Where("project_id = ?", projectID).
		Select("MAX(sort_order)").Scan(&maxOrder).Error; err != nil {
		return nil, err
	}
	next := 0
	if maxOrder != nil {
		next = *maxOrder + 1
	}
	now := time.Now()
	sp := model.KnowledgeSpace{
		ID:        uuid.New(),
		ProjectID: projectID,
		Name:      name,
		Icon:      icon,
		Summary:   summary,
		SortOrder: next,
		CreatedAt: now,
		UpdatedAt: now,
	}
	if err := s.db.Create(&sp).Error; err != nil {
		return nil, err
	}
	return &sp, nil
}

// UpdateSpace 修改知识库名称 / 图标 / 简介。
func (s *KnowledgeService) UpdateSpace(ownerID, projectID, spaceID uuid.UUID, in KnowledgeSpaceInput) (*model.KnowledgeSpace, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	sp, err := s.loadSpace(ownerID, projectID, spaceID)
	if err != nil {
		return nil, err
	}
	if name := strings.TrimSpace(in.Name); name != "" {
		validated, err := validateSpaceName(name)
		if err != nil {
			return nil, err
		}
		sp.Name = validated
	}
	if in.Icon != "" {
		sp.Icon = cleanSpaceIcon(in.Icon)
	}
	if in.Summary != "" {
		summary := strings.TrimSpace(in.Summary)
		if utf8.RuneCountInString(summary) > maxSpaceSummaryRune {
			return nil, ErrValidation
		}
		sp.Summary = summary
	}
	if in.Pinned != nil {
		sp.Pinned = *in.Pinned
	}
	if in.DefaultTemplateID != nil {
		sp.DefaultTemplateID = strings.TrimSpace(*in.DefaultTemplateID)
		if utf8.RuneCountInString(sp.DefaultTemplateID) > 64 {
			return nil, ErrValidation
		}
	}
	if in.IsPublic != nil {
		sp.IsPublic = *in.IsPublic
	}
	if in.TrashRetainDays != nil {
		days := *in.TrashRetainDays
		if days < 0 {
			days = 0
		}
		if days > 3650 {
			days = 3650
		}
		sp.TrashRetainDays = days
	}
	if in.CoverURL != nil {
		cover := strings.TrimSpace(*in.CoverURL)
		if utf8.RuneCountInString(cover) > 512 {
			return nil, ErrValidation
		}
		sp.CoverURL = cover
	}
	if in.ThemeColor != nil {
		color := strings.TrimSpace(*in.ThemeColor)
		if utf8.RuneCountInString(color) > 32 {
			return nil, ErrValidation
		}
		sp.ThemeColor = color
	}
	if in.ViewerCanComment != nil {
		sp.ViewerCanComment = *in.ViewerCanComment
	}
	if in.VersionRetainCount != nil {
		v := *in.VersionRetainCount
		if v < 0 {
			v = 0
		}
		if v > 500 {
			v = 500
		}
		sp.VersionRetainCount = v
	}
	if in.MaxDocs != nil {
		v := *in.MaxDocs
		if v < 0 {
			v = 0
		}
		sp.MaxDocs = v
	}
	if in.MaxAttachmentBytes != nil {
		v := *in.MaxAttachmentBytes
		if v < 0 {
			v = 0
		}
		sp.MaxAttachmentBytes = v
	}
	if in.WebhookURL != nil {
		url := strings.TrimSpace(*in.WebhookURL)
		if utf8.RuneCountInString(url) > 512 {
			return nil, ErrValidation
		}
		sp.WebhookURL = url
	}
	if in.HomeLayout != nil {
		layout := strings.TrimSpace(*in.HomeLayout)
		if len(layout) > 4000 {
			return nil, ErrValidation
		}
		sp.HomeLayout = layout
	}
	if in.PublicSiteSlug != nil {
		slug, err := NormalizePublicSiteSlug(*in.PublicSiteSlug)
		if err != nil {
			return nil, err
		}
		if err := s.assertPublicSiteSlugFree(slug, sp.ID); err != nil {
			return nil, err
		}
		sp.PublicSiteSlug = slug
	}
	if in.PublicDomain != nil {
		domain, err := NormalizePublicDomain(*in.PublicDomain)
		if err != nil {
			return nil, err
		}
		if err := s.assertPublicDomainFree(domain, sp.ID); err != nil {
			return nil, err
		}
		sp.PublicDomain = domain
	}
	sp.UpdatedAt = time.Now()
	if err := s.db.Model(&model.KnowledgeSpace{}).
		Where("id = ? AND project_id = ?", sp.ID, projectID).
		Updates(map[string]any{
			"name":                sp.Name,
			"icon":                sp.Icon,
			"summary":             sp.Summary,
			"pinned":              sp.Pinned,
			"default_template_id": sp.DefaultTemplateID,
			"is_public":           sp.IsPublic,
			"trash_retain_days":   sp.TrashRetainDays,
			"cover_url":           sp.CoverURL,
			"theme_color":         sp.ThemeColor,
			"viewer_can_comment":  sp.ViewerCanComment,
			"version_retain_count": sp.VersionRetainCount,
			"max_docs":             sp.MaxDocs,
			"max_attachment_bytes": sp.MaxAttachmentBytes,
			"webhook_url":          sp.WebhookURL,
			"home_layout":          sp.HomeLayout,
			"public_site_slug":     sp.PublicSiteSlug,
			"public_domain":        sp.PublicDomain,
			"updated_at":          sp.UpdatedAt,
		}).Error; err != nil {
		return nil, err
	}
	return sp, nil
}

// ReorderSpaces 按给定顺序重排项目下的知识库。
//
// ids 是前端拖拽后的完整顺序（固定的在前）。服务端按位置写 sort_order，
// 只接受本项目的知识库：别的项目的 id 直接跳过，不报错。
// 调用者对项目的编辑权限由上面的 assertSpaceAccess 把关。
func (s *KnowledgeService) ReorderSpaces(ownerID, projectID uuid.UUID, ids []uuid.UUID) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return err
	}
	if len(ids) == 0 {
		return nil
	}
	return s.db.Transaction(func(tx *gorm.DB) error {
		for i, id := range ids {
			if err := tx.Model(&model.KnowledgeSpace{}).
				Where("id = ? AND project_id = ?", id, projectID).
				Update("sort_order", i).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// DeleteSpace 删除知识库：空间软删，它下面的节点进回收站（可恢复）。
//
// 最后一个知识库不允许删：项目页会因此出现空洞态，
// 而历史上「知识库」就等于项目本身。
func (s *KnowledgeService) DeleteSpace(ownerID, projectID, spaceID uuid.UUID) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return err
	}
	sp, err := s.loadSpace(ownerID, projectID, spaceID)
	if err != nil {
		return err
	}
	var remaining int64
	if err := s.db.Model(&model.KnowledgeSpace{}).
		Where("project_id = ?", projectID).
		Count(&remaining).Error; err != nil {
		return err
	}
	if remaining <= 1 {
		return ErrLastKnowledgeSpace
	}
	now := time.Now()
	if err := s.db.Transaction(func(tx *gorm.DB) error {
		// 节点进回收站而不是直接删：内容还能在知识库回收站里找回。
		if err := tx.Model(&model.KnowledgeNode{}).
			Where("space_id = ? AND trashed_at IS NULL", sp.ID).
			Updates(map[string]any{"trashed_at": now, "updated_at": now}).Error; err != nil {
			return err
		}
		return tx.Delete(&model.KnowledgeSpace{}, "id = ? AND project_id = ?", sp.ID, projectID).Error
	}); err != nil {
		return err
	}
	return s.forgetDocsInSpace(sp.ID)
}

// loadSpace 取一个知识库，并校验它属于该项目、调用者有查看权。
func (s *KnowledgeService) loadSpace(ownerID, projectID, spaceID uuid.UUID) (*model.KnowledgeSpace, error) {
	var sp model.KnowledgeSpace
	if err := s.db.Model(&model.KnowledgeSpace{}).
		Where("id = ? AND project_id = ?", spaceID, projectID).
		First(&sp).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrKnowledgeSpaceNotFound
		}
		return nil, err
	}
	return &sp, nil
}

// DefaultSpaceID 返回项目的首个知识库 id；项目还没有知识库时返回 nil。
//
// 新建节点没指定知识库时用它兜底，保证节点不会落成「无归属」。
func (s *KnowledgeService) DefaultSpaceID(projectID uuid.UUID) *uuid.UUID {
	var sp model.KnowledgeSpace
	if err := s.db.Model(&model.KnowledgeSpace{}).
		Where("project_id = ? AND archived_at IS NULL", projectID).
		Order("sort_order ASC").
		Order("created_at ASC").
		First(&sp).Error; err != nil {
		return nil
	}
	return &sp.ID
}

func validateSpaceName(name string) (string, error) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" || utf8.RuneCountInString(trimmed) > maxSpaceNameRunes {
		return "", ErrValidation
	}
	return trimmed, nil
}

// cleanSpaceIcon 归一化图标：空值给默认 📚，超长丢弃。
func cleanSpaceIcon(icon string) string {
	trimmed := strings.TrimSpace(icon)
	if trimmed == "" {
		return defaultSpaceIcon
	}
	if utf8.RuneCountInString(trimmed) > 16 {
		return defaultSpaceIcon
	}
	return trimmed
}

// SetSpaceArchived 归档或恢复知识库。归档后默认列表不再出现，节点仍保留。
func (s *KnowledgeService) SetSpaceArchived(ownerID, projectID, spaceID uuid.UUID, archived bool) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return err
	}
	if _, err := s.loadSpace(ownerID, projectID, spaceID); err != nil {
		return err
	}
	var at *time.Time
	if archived {
		now := time.Now().UTC()
		at = &now
	}
	return s.db.Model(&model.KnowledgeSpace{}).Where("id = ? AND project_id = ?", spaceID, projectID).
		Update("archived_at", at).Error
}

// CopySpace 复制知识库的目录。文件夹原样复制；带文档的节点复制正文快照。
func (s *KnowledgeService) CopySpace(ownerID, projectID, spaceID uuid.UUID) (*model.KnowledgeSpace, error) {
	src, err := s.loadSpace(ownerID, projectID, spaceID)
	if err != nil {
		return nil, err
	}
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	var nodes []model.KnowledgeNode
	if err := s.db.Where("project_id = ? AND space_id = ? AND trashed_at IS NULL", projectID, spaceID).
		Find(&nodes).Error; err != nil {
		return nil, err
	}
	dst, err := s.CreateSpace(ownerID, projectID, KnowledgeSpaceInput{
		Name: src.Name + " 副本", Icon: src.Icon, Summary: src.Summary,
	})
	if err != nil {
		return nil, err
	}
	order := topoNodes(nodes)
	mapped := map[uuid.UUID]uuid.UUID{}
	for _, node := range order {
		var parent *uuid.UUID
		if node.ParentID != nil {
			id := mapped[*node.ParentID]
			parent = &id
		}
		var docID *uuid.UUID
		if node.DocumentID != nil {
			copied, err := s.copyDocument(ownerID, *node.DocumentID, node.Title)
			if err != nil {
				return nil, err
			}
			docID = &copied
		}
		created, err := s.Create(ownerID, projectID, KnowledgeNodeInput{
			ParentID: parent, SpaceID: &dst.ID, NodeType: node.NodeType,
			Title: node.Title, Icon: node.Icon, DocumentID: docID,
		})
		if err != nil {
			return nil, err
		}
		mapped[node.ID] = created.ID
		// 深拷贝结构化节点数据（附件 meta / 导图 / 多维表），避免副本只剩空壳。
		if err := s.copyNodeData(ownerID, projectID, node.ID, created.ID); err != nil {
			return nil, err
		}
		// 复制素材引用关系：仍指向同一 content-addressed 资产，不另存物理文件。
		if err := s.copyMediaRefsForNode(ownerID, node.ID, created.ID); err != nil {
			return nil, err
		}
	}
	return dst, nil
}

// copyNodeData 把源节点已落库的 kb_node_data 原样落到目标节点。
// 没有真实记录时跳过（GetNodeData 会返回空骨架，不能当「有内容」复制）。
func (s *KnowledgeService) copyNodeData(ownerID, projectID, srcID, dstID uuid.UUID) error {
	var row model.KnowledgeNodeData
	err := s.db.Where("node_id = ?", srcID).First(&row).Error
	if err != nil {
		return nil
	}
	if len(row.Data) == 0 || string(row.Data) == "null" {
		return nil
	}
	_, err = s.SaveNodeData(ownerID, projectID, dstID, row.Kind, json.RawMessage(row.Data))
	return err
}


// copyMediaRefsForNode 把源节点的 media_references 复制到目标节点（同一 asset，新 refId）。
func (s *KnowledgeService) copyMediaRefsForNode(ownerID, srcNodeID, dstNodeID uuid.UUID) error {
	if !s.db.Migrator().HasTable(&model.MediaReference{}) {
		return nil
	}
	var refs []model.MediaReference
	if err := s.db.Where("user_id = ? AND ref_id = ?", ownerID, srcNodeID.String()).Find(&refs).Error; err != nil {
		return err
	}
	now := time.Now().UTC()
	for _, ref := range refs {
		dup := model.MediaReference{
			ID: uuid.New(), UserID: ownerID, AssetID: ref.AssetID,
			RefType: ref.RefType, RefID: dstNodeID.String(),
			InsertedPath: ref.InsertedPath, CreatedAt: now,
		}
		if err := s.db.Create(&dup).Error; err != nil {
			return err
		}
	}
	return nil
}

// SpaceCopyNotes 说明复制知识库时哪些东西会跟着走。
func SpaceCopyNotes() []string {
	return []string{
		"会复制目录、图标、文档正文，以及附件/导图/多维表的节点数据",
		"附件媒体按内容寻址（user+sha256）共享同一素材，并复制 media_references 指向新节点；不另存物理副本",
		"不会复制评论、冻结策略、阅读进度和分享链接",
	}
}

// CopiedSpace 是复制结果，附带一份没有被复制的清单。
type CopiedSpace struct {
	*model.KnowledgeSpace
	CopyNotes []string `json:"copyNotes"`
}

func (s *KnowledgeService) CopySpaceWithNotes(ownerID, projectID, spaceID uuid.UUID) (*CopiedSpace, error) {
	space, err := s.CopySpace(ownerID, projectID, spaceID)
	if err != nil {
		return nil, err
	}
	return &CopiedSpace{KnowledgeSpace: space, CopyNotes: SpaceCopyNotes()}, nil
}

func topoNodes(nodes []model.KnowledgeNode) []model.KnowledgeNode {
	byParent := map[string][]model.KnowledgeNode{}
	for _, n := range nodes {
		key := ""
		if n.ParentID != nil {
			key = n.ParentID.String()
		}
		byParent[key] = append(byParent[key], n)
	}
	var out []model.KnowledgeNode
	var walk func(string)
	seen := map[uuid.UUID]bool{}
	walk = func(parent string) {
		for _, n := range byParent[parent] {
			if seen[n.ID] {
				continue
			}
			seen[n.ID] = true
			out = append(out, n)
			walk(n.ID.String())
		}
	}
	walk("")
	for _, n := range nodes {
		if !seen[n.ID] {
			out = append(out, n)
		}
	}
	return out
}

var (
	spaceMoveMu  sync.Mutex
	movingSpaces = map[uuid.UUID]int{}
)

// lockSpaceMove 标记知识库正在搬迁。搬完之前，这个库里的文档保存要拒绝。
func lockSpaceMove(spaceID uuid.UUID) func() {
	spaceMoveMu.Lock()
	movingSpaces[spaceID]++
	spaceMoveMu.Unlock()
	return func() {
		spaceMoveMu.Lock()
		if movingSpaces[spaceID] <= 1 {
			delete(movingSpaces, spaceID)
		} else {
			movingSpaces[spaceID]--
		}
		spaceMoveMu.Unlock()
	}
}

func spaceIsMoving(spaceID uuid.UUID) bool {
	spaceMoveMu.Lock()
	defer spaceMoveMu.Unlock()
	return movingSpaces[spaceID] > 0
}

// documentSpaceMoving 表示这篇文档所在的知识库正在搬迁。
func documentSpaceMoving(db *gorm.DB, docID uuid.UUID) bool {
	if db == nil || docID == uuid.Nil {
		return false
	}
	var ids []string
	err := db.Table("kb_nodes").Where("document_id = ?", docID).Pluck("space_id", &ids).Error
	if err != nil {
		return false
	}
	for _, raw := range ids {
		id, parseErr := uuid.Parse(strings.TrimSpace(raw))
		if parseErr == nil && spaceIsMoving(id) {
			return true
		}
	}
	return false
}

// MoveSpaceToProject 把知识库连同目录和正文挪到另一个项目。
// 来源项目如果只剩这一个库，拒绝搬走，避免来源变成没有知识库。
// 搬迁过程中拒绝这个库的文档保存，避免写进已经迁走的项目。
func (s *KnowledgeService) MoveSpaceToProject(userID, fromProject, spaceID, toProject uuid.UUID) error {
	if fromProject == toProject {
		return nil
	}
	unlock := lockSpaceMove(spaceID)
	defer unlock()
	if err := s.assertSpaceAccess(userID, fromProject, SpaceRoleEditor); err != nil {
		return err
	}
	if err := s.assertSpaceAccess(userID, toProject, SpaceRoleEditor); err != nil {
		return err
	}
	if _, err := s.loadSpace(userID, fromProject, spaceID); err != nil {
		return err
	}
	var n int64
	if err := s.db.Model(&model.KnowledgeSpace{}).Where("project_id = ? AND archived_at IS NULL", fromProject).Count(&n).Error; err != nil {
		return err
	}
	if n <= 1 {
		return ErrLastKnowledgeSpace
	}
	return s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&model.KnowledgeSpace{}).Where("id = ?", spaceID).Update("project_id", toProject).Error; err != nil {
			return err
		}
		var docIDs []uuid.UUID
		if err := tx.Model(&model.KnowledgeNode{}).Where("space_id = ? AND document_id IS NOT NULL", spaceID).
			Pluck("document_id", &docIDs).Error; err != nil {
			return err
		}
		if err := tx.Model(&model.KnowledgeNode{}).Where("space_id = ?", spaceID).Update("project_id", toProject).Error; err != nil {
			return err
		}
		if len(docIDs) > 0 {
			if err := tx.Table("kb_documents").Where("id IN ?", docIDs).Update("project_id", toProject).Error; err != nil {
				return err
			}
		}
		if tx.Migrator().HasTable("kb_shares") {
			if len(docIDs) > 0 {
				if err := tx.Table("kb_shares").Where("document_id IN ?", docIDs).Update("project_id", toProject).Error; err != nil {
					return err
				}
			}
			if err := tx.Table("kb_shares").
				Where("node_id IN (SELECT id FROM kb_nodes WHERE space_id = ?)", spaceID).
				Update("project_id", toProject).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// PurgeOrphanNodes 删掉所属项目已经不存在的目录节点，返回删除条数。
func (s *KnowledgeService) PurgeOrphanNodes() (int64, error) {
	res := s.db.Exec(`DELETE FROM kb_nodes WHERE project_id NOT IN (SELECT id FROM core_projects)`)
	if res.Error != nil && missingRelation(res.Error) {
		return 0, nil
	}
	return res.RowsAffected, res.Error
}
