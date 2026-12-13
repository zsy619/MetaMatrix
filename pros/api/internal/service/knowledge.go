package service

import (
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"metamatrix/api/internal/ai"
	"metamatrix/api/internal/mail"
	"metamatrix/api/internal/media"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

var (
	ErrNodeNotFound      = errors.New("knowledge node not found")
	ErrNodeTitleConflict = errors.New("sibling title conflict")
	// ErrNodeVersionConflict 是目录树重命名乐观锁冲突（多人同时改同一节点）。
	ErrNodeVersionConflict = errors.New("node version conflict")
	ErrNodeCycle         = errors.New("knowledge node would form a cycle")
	ErrProjectMissing    = errors.New("project not found")
	// ErrExportTooLarge 静态站/整库导出体积过大（条 32）。
	ErrExportTooLarge    = errors.New("export too large")
)

const (
	maxNodeTitleRunes = 200
	maxNodeIconRunes  = 16
	maxTreeDepth      = 8
)

type KnowledgeService struct {
	db *gorm.DB
	// presence 是在线协作状态存储：默认内存+kb_presence；配置 REDIS_URL 且连得上时改用 Redis（短暂状态，不是文档持久化）。
	presence PresenceStore
	// ai 是可选的外部模型客户端：没配置时所有智能化能力走本地降级。
	ai *ai.Client
	// 飞书开放平台配置：知识空间导入与群机器人通知。
	feishuAppID     string
	feishuAppSecret string
	feishuWebhook   string
	feishuBaseURL   string
	// mail 用于评论通知。未注入或 SMTP 不齐时邮件路跳过，站内通知仍写。
	mail mail.Sender
	// mailRetryWait 为负时测试跳过等待；0 表示用默认间隔。
	mailRetryWait time.Duration
	mailOnce      sync.Once
	mailLimiter   *mail.WindowLimiter
	// feishuPollWait 覆盖飞书导出任务轮询间隔；测试设为极短，避免空等。
	feishuPollWait time.Duration
	// mediaLib 是个人附件库，飞书 file / 导出文件写入这里。
	mediaLib *media.Service
}

// SetMediaLibrary 注入个人附件库，供飞书文件导入复用同一套保存通道。
func (s *KnowledgeService) SetMediaLibrary(lib *media.Service) {
	s.mediaLib = lib
}

func NewKnowledgeService(db *gorm.DB) *KnowledgeService {
	return &KnowledgeService{db: db, presence: newHybridPresenceStore(db)}
}

// SetPresenceStore 替换在线状态存储（例如启动时改用可选 Redis）。空值忽略。
func (s *KnowledgeService) SetPresenceStore(store PresenceStore) {
	if store == nil {
		return
	}
	s.presence = store
}

// PresenceStore 返回知识库正在使用的 presence 存储，供正文协同通道复用同一实例。
func (s *KnowledgeService) PresenceStore() PresenceStore {
	return s.presence
}

type KnowledgeNodeInput struct {
	ParentID *uuid.UUID
	// SpaceID 是节点归属的知识库；为空时落到项目的首个知识库。
	SpaceID    *uuid.UUID
	NodeType   string // folder | doc
	Title      string
	Icon       string
	DocumentID   *uuid.UUID
	TargetNodeID *uuid.UUID
	// Pinyin 是标题的拼音与首字母（前端用 pinyin-pro 生成）：中文按拼音检索。
	Pinyin string
}

type KnowledgeMoveInput struct {
	ParentID  *uuid.UUID
	SortOrder *int
}

func validateNodeTitle(s string) (string, error) {
	t := strings.TrimSpace(s)
	if t == "" || utf8.RuneCountInString(t) > maxNodeTitleRunes {
		return "", ErrValidation
	}
	return t, nil
}

func validateNodeType(t string) string {
	t = strings.TrimSpace(t)
	switch t {
	case "folder", "doc", "canvas", "note", "sheet", "mindmap", "attachment", "shortcut":
		return t
	default:
		return "doc"
	}
}

func defaultNodeIcon(nodeType string) string {
	switch nodeType {
	case "folder":
		return "📁"
	case "canvas":
		return "🖼️"
	case "note":
		return "📌"
	case "sheet":
		return "📊"
	case "mindmap":
		return "🧠"
	case "attachment":
		return "📎"
	case "shortcut":
		return "🔗"
	default:
		return "📄"
	}
}

// cleanNodeIcon 归一化图标：空串回落到类型默认值；超出列宽 varchar(16) 的直接拒绝，
// 否则要等落库时才以 500 的形式报出来。
func cleanNodeIcon(raw, nodeType string) (string, error) {
	icon := strings.TrimSpace(raw)
	if icon == "" {
		return defaultNodeIcon(nodeType), nil
	}
	if utf8.RuneCountInString(icon) > maxNodeIconRunes {
		return "", ErrValidation
	}
	return icon, nil
}

// Tree 返回一个项目下的全部目录节点，前端一次性构建整棵树。
// 同时把文档的基本信息（title/canvasType/updatedAt）拼到节点上，避免前端二次请求。
func (s *KnowledgeService) Tree(ownerID, projectID uuid.UUID) ([]model.KnowledgeNode, error) {
	return s.TreeInSpace(ownerID, projectID, nil)
}

// TreeInSpace 返回目录树，可按知识库过滤。
//
// spaceID 为 nil 时返回项目下全部节点（兼容旧调用方：
// 引用、嵌入、跨库检索都需要全量视图）。
func (s *KnowledgeService) TreeInSpace(ownerID, projectID uuid.UUID, spaceID *uuid.UUID) ([]model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	// 回收站里的节点不在默认目录里：软删除后仍可从回收站恢复。
	//
	// 目录树只需要节点自身 + 文档标题/类型，用一条 LEFT JOIN 一次取齐：
	// 之前是「查节点 + 再查一次文档表拼标题」两轮往返，空间越大越慢。
	var rows []treeNodeRow
	query, spaceArgs := s.treeQuery(spaceID)
	args := append([]any{ownerID, projectID}, spaceArgs...)
	err := s.db.Raw(query, args...).Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	nodes := make([]model.KnowledgeNode, 0, len(rows))
	for _, row := range rows {
		nodes = append(nodes, row.toNode())
	}
	// 私有节点对未授权用户不可见（节点级权限）。
	visible := nodes[:0]
	for _, n := range nodes {
		if s.nodeVisible(ownerID, n) {
			visible = append(visible, n)
		}
	}
	return visible, nil
}

// treeQuery 拼目录树的一次性查询。
//
// Postgres 用 NULLS FIRST、::text；SQLite（单测）没有这些语法，用 CASE / CAST 代替。
// spaceID 不为空时只返回该知识库的节点。
func (s *KnowledgeService) treeQuery(spaceID *uuid.UUID) (string, []any) {
	orderBy := "n.parent_id NULLS FIRST, n.sort_order ASC, n.id ASC"
	templateID := "COALESCE(d.template_id, '')"
	// WordCount：目录按字数排序时需要（清单 007）。
	// Postgres 用 regexp_replace 去掉 HTML 标签再数字符；
	// SQLite（单测）没有正则函数，退化为「原文字符数」——排序近似，测试不依赖精确值。
	//
	// 口径与检索命中的 Words 对齐（stripHTML）：先去标签，再解实体，最后去首尾空白。
	// 这里只做「去标签 + 去首尾空白」：实体解码在 SQL 里做不划算，
	// 而实体（&nbsp; 等）本来就是少数，差几个字符不影响排序。
	wordCount := "LENGTH(TRIM(COALESCE(d.content_text, '')))"
	if s.db != nil && !strings.EqualFold(s.db.Dialector.Name(), "postgres") {
		orderBy = "CASE WHEN n.parent_id IS NULL THEN 0 ELSE 1 END, n.sort_order ASC, n.id ASC"
	} else {
		wordCount = "LENGTH(TRIM(REGEXP_REPLACE(COALESCE(d.content_text, ''), '<[^>]*>', '', 'g')))"
	}
	spaceClause := ""
	var args []any
	if spaceID != nil {
		spaceClause = "AND n.space_id = ?"
		args = append(args, *spaceID)
	}
	query := `
SELECT n.id, n.project_id, n.parent_id, n.node_type, n.document_id, n.title,
       n.created_by, n.sort_order, n.icon, n.alias, n.pinyin, n.visibility,
       n.allowed_users, n.summary, n.favorite, n.locked,
       n.trashed_at, n.archived_at, n.created_at, n.updated_at,
       n.space_id,
       CASE WHEN d.id IS NULL THEN NULL ELSE d.title END AS doc_title,
       CASE WHEN d.id IS NULL THEN '' ELSE d.canvas_type END AS doc_canvas_type,
       CASE WHEN d.id IS NULL THEN '' ELSE ` + templateID + ` END AS doc_template_id,
       CASE WHEN d.id IS NULL THEN 0 ELSE ` + wordCount + ` END AS doc_words
FROM kb_nodes n
LEFT JOIN kb_documents d ON d.id = n.document_id AND d.owner_user_id = ?
WHERE n.project_id = ? AND n.trashed_at IS NULL AND n.archived_at IS NULL
` + spaceClause + `
ORDER BY ` + orderBy
	// 参数顺序：SQL 里先是文档 JOIN 的 owner，再是 project_id，最后才是空间过滤；
	// 调用方负责把前两个参数补在前面。
	return query, args
}

// treeNodeRow 是目录树一次查询的行结构：节点列 + 拼上来的文档信息。
type treeNodeRow struct {
	ID            uuid.UUID
	ProjectID     uuid.UUID
	SpaceID       *uuid.UUID
	ParentID      *uuid.UUID
	NodeType      string
	DocumentID    *uuid.UUID
	Title         string
	CreatedBy     *uuid.UUID
	SortOrder     int
	Icon          string
	Alias         string
	Pinyin        string
	Visibility    string
	AllowedUsers  string
	Summary       string
	Favorite      bool
	Locked        bool
	TrashedAt     *time.Time
	ArchivedAt    *time.Time
	CreatedAt     time.Time
	UpdatedAt     time.Time
	DocTitle      *string
	DocCanvasType string
	DocTemplateID string
	// DocWords 是正文去掉 HTML 标签后的字符数：目录按字数排序用。
	DocWords int
}

// toNode 把查询行转成节点：文档标题是文档的唯一事实来源，有文档就用文档标题。
func (r treeNodeRow) toNode() model.KnowledgeNode {
	title := r.Title
	if r.DocTitle != nil {
		title = *r.DocTitle
	}
	return model.KnowledgeNode{
		ID:                 r.ID,
		ProjectID:          r.ProjectID,
		SpaceID:            r.SpaceID,
		ParentID:           r.ParentID,
		NodeType:           r.NodeType,
		DocumentID:         r.DocumentID,
		Title:              title,
		CreatedBy:          r.CreatedBy,
		SortOrder:          r.SortOrder,
		Icon:               r.Icon,
		Alias:              r.Alias,
		Pinyin:             r.Pinyin,
		Visibility:         r.Visibility,
		AllowedUsers:       r.AllowedUsers,
		Summary:            r.Summary,
		Favorite:           r.Favorite,
		Locked:             r.Locked,
		TrashedAt:          r.TrashedAt,
		ArchivedAt:         r.ArchivedAt,
		CreatedAt:          r.CreatedAt,
		UpdatedAt:          r.UpdatedAt,
		DocumentCanvasType: r.DocCanvasType,
		DocumentTemplateID: r.DocTemplateID,
		WordCount:         r.DocWords,
	}
}

// overlayDocTitles 用文档标题覆盖文档节点的标题：标题只有文档这一个数据源，
// 在编辑器里改名后目录树不需要任何写时同步。
func (s *KnowledgeService) overlayDocTitles(ownerID uuid.UUID, nodes []model.KnowledgeNode) ([]model.KnowledgeNode, error) {
	docIDs := make([]uuid.UUID, 0, len(nodes))
	for _, node := range nodes {
		if node.DocumentID != nil {
			docIDs = append(docIDs, *node.DocumentID)
		}
	}
	if len(docIDs) == 0 {
		return nodes, nil
	}
	var docs []model.CanvasDocument
	if err := s.db.Select("id", "title", "canvas_type", "template_id").
		Where("id IN ? AND owner_user_id = ?", docIDs, ownerID).
		Find(&docs).Error; err != nil {
		return nil, err
	}
	titles := make(map[uuid.UUID]string, len(docs))
	canvasTypes := make(map[uuid.UUID]string, len(docs))
	templateIDs := make(map[uuid.UUID]string, len(docs))
	for _, doc := range docs {
		titles[doc.ID] = doc.Title
		canvasTypes[doc.ID] = doc.CanvasType
		if doc.TemplateID != nil {
			templateIDs[doc.ID] = *doc.TemplateID
		}
	}
	for index := range nodes {
		if nodes[index].DocumentID == nil {
			continue
		}
		if title, ok := titles[*nodes[index].DocumentID]; ok {
			nodes[index].Title = title
		}
		nodes[index].DocumentCanvasType = canvasTypes[*nodes[index].DocumentID]
		nodes[index].DocumentTemplateID = templateIDs[*nodes[index].DocumentID]
	}
	return nodes, nil
}

// Create 新建节点。doc 类型可同时带 documentId 指向一篇已有文档；
// 不带 documentId 时由调用方先建文档再建节点。
func (s *KnowledgeService) Create(ownerID, projectID uuid.UUID, in KnowledgeNodeInput) (*model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	title, err := validateNodeTitle(in.Title)
	if err != nil {
		return nil, err
	}
	nodeType := validateNodeType(in.NodeType)
	icon, err := cleanNodeIcon(in.Icon, nodeType)
	if err != nil {
		return nil, err
	}

	if in.ParentID != nil {
		if err := s.assertParentCycle(ownerID, projectID, in.ParentID, nil); err != nil {
			return nil, err
		}
	}

	// 新节点排在同级的末尾：取同级 max(sort_order)+1。
	//
	// 只统计**可见**的同级节点（清单 007）：回收站 / 归档里的节点不参与。
	// 否则一个被删掉的节点留下的巨大 sort_order 会把新节点顶到很后面，
	// 看上去就像「新节点总落末尾」而不是「落在当前可见顺序的末尾」。
	var maxOrder int
	if err := s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND parent_id IS NOT DISTINCT FROM ? AND trashed_at IS NULL AND archived_at IS NULL",
			projectID, in.ParentID).
		Select("COALESCE(MAX(sort_order), -1)").Scan(&maxOrder).Error; err != nil {
		return nil, err
	}

	now := time.Now().UTC()
	// 节点必须挂在某个知识库下：没指定就落到项目的首个知识库，
	// 免得新节点在项目页的知识库列表里「无处可见」。
	spaceID := in.SpaceID
	// 有父节点时，知识库归属一律跟父节点：
	// 目录树是按 space_id 过滤的，子节点若落在别的知识库里，
	// 在「按知识库浏览」时就整个消失（全部知识库里却看得见）。
	if in.ParentID != nil {
		var parent model.KnowledgeNode
		if err := s.db.Where("id = ? AND project_id = ?", *in.ParentID, projectID).
			First(&parent).Error; err == nil && parent.SpaceID != nil {
			spaceID = parent.SpaceID
		}
	}
	if spaceID == nil {
		spaceID = s.DefaultSpaceID(projectID)
	} else if _, err := s.loadSpace(ownerID, projectID, *spaceID); err != nil {
		return nil, err
	}
	if nodeType == "doc" {
		if err := s.assertSpaceQuotaForNewDoc(spaceID); err != nil {
			return nil, err
		}
	}
	node := &model.KnowledgeNode{
		ID:           uuid.New(),
		ProjectID:    projectID,
		SpaceID:      spaceID,
		CreatedBy:    &ownerID,
		ParentID:     in.ParentID,
		NodeType:     nodeType,
		DocumentID:   in.DocumentID,
		TargetNodeID: in.TargetNodeID,
		Title:        title,
		Pinyin:       func() string { p := strings.TrimSpace(in.Pinyin); if p == "" { return NormalizeTitlePinyin(in.Title) }; return p }(),
		SortOrder:    maxOrder + 1,
		Icon:         icon,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	if err := s.db.Create(node).Error; err != nil {
		return nil, err
	}
	if node.SpaceID != nil {
		s.FireSpaceWebhook(*node.SpaceID, "node.created", map[string]any{
			"nodeId": node.ID.String(),
			"title":  node.Title,
			"type":   node.NodeType,
		})
	}
	return node, nil
}

// Update 重命名 / 改图标 / 换文档。
func (s *KnowledgeService) Update(ownerID, projectID, nodeID uuid.UUID, title *string, icon *string, documentID *uuid.UUID, pinyin *string) (*model.KnowledgeNode, error) {
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	fields := map[string]interface{}{}
	if title != nil {
		clean, err := validateNodeTitle(*title)
		if err != nil {
			return nil, err
		}
		if err := s.assertSiblingTitleFree(projectID, node, clean); err != nil {
			return nil, err
		}
		fields["title"] = clean
		if pinyin == nil && strings.TrimSpace(node.Pinyin) == "" {
			fields["pinyin"] = NormalizeTitlePinyin(clean)
		}
	}
	if icon != nil {
		clean, err := cleanNodeIcon(*icon, node.NodeType)
		if err != nil {
			return nil, err
		}
		fields["icon"] = clean
	}
	if documentID != nil {
		fields["document_id"] = *documentID
	}
	if pinyin != nil {
		clean := strings.TrimSpace(*pinyin)
		if utf8.RuneCountInString(clean) > 255 {
			return nil, ErrValidation
		}
		fields["pinyin"] = clean
	}
	if len(fields) == 0 {
		return node, nil
	}
	now := time.Now().UTC()
	fields["updated_at"] = now
	err = s.db.Transaction(func(tx *gorm.DB) error {
		// 文档节点改名要落到文档上，否则目录树读回来的仍是文档的旧标题。
		if newTitle, renamed := fields["title"]; renamed && node.DocumentID != nil {
			if err := tx.Model(&model.CanvasDocument{}).
				Where("id = ? AND owner_user_id = ?", *node.DocumentID, ownerID).
				Updates(map[string]interface{}{"title": newTitle, "updated_at": now}).Error; err != nil {
				return err
			}
		}
		return tx.Model(&model.KnowledgeNode{}).Where("id = ?", nodeID).Updates(fields).Error
	})
	if err != nil {
		return nil, err
	}
	// 改名后保留旧标题跳转。表还没迁移时忽略错误，避免挡住改名。
	if newTitle, renamed := fields["title"]; renamed && node.DocumentID != nil && node.Title != newTitle {
		_, _ = s.RememberTitle(ownerID, projectID, *node.DocumentID, node.Title)
	}
	return s.getWritableNode(ownerID, projectID, nodeID)
}


// assertSiblingTitleFree 同级（同父、同空间）不允许重名，避免树冲突。
func (s *KnowledgeService) assertSiblingTitleFree(projectID uuid.UUID, node *model.KnowledgeNode, title string) error {
	if node == nil {
		return nil
	}
	q := s.db.Model(&model.KnowledgeNode{}).
		Where("project_id = ? AND trashed_at IS NULL AND title = ? AND id <> ?", projectID, title, node.ID)
	if node.ParentID != nil {
		q = q.Where("parent_id = ?", *node.ParentID)
	} else {
		q = q.Where("parent_id IS NULL")
	}
	if node.SpaceID != nil {
		q = q.Where("space_id = ?", *node.SpaceID)
	} else {
		q = q.Where("space_id IS NULL")
	}
	var n int64
	if err := q.Count(&n).Error; err != nil {
		return err
	}
	if n > 0 {
		return ErrNodeTitleConflict
	}
	return nil
}

// Move 移动节点 / 调整排序。parentId=nil 表示移到根级。
// 会检查环：不能把自己移到自己的子孙下面。
func (s *KnowledgeService) Move(ownerID, projectID, nodeID uuid.UUID, in KnowledgeMoveInput) (*model.KnowledgeNode, error) {
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	if in.ParentID != nil {
		if *in.ParentID == nodeID {
			return nil, ErrNodeCycle
		}
		if err := s.assertParentCycle(ownerID, projectID, in.ParentID, &nodeID); err != nil {
			return nil, err
		}
	}
	fields := map[string]interface{}{}
	if in.ParentID != nil || (in.ParentID == nil && hasParentColumn(node)) {
		// 显式传入 nil 也允许：表示移到根级。
		fields["parent_id"] = in.ParentID
	}
	if in.SortOrder != nil {
		fields["sort_order"] = *in.SortOrder
	}
	if len(fields) == 0 {
		return node, nil
	}
	fields["updated_at"] = time.Now().UTC()
	if err := s.db.Model(&model.KnowledgeNode{}).Where("id = ?", nodeID).Updates(fields).Error; err != nil {
		return nil, err
	}
	return s.getWritableNode(ownerID, projectID, nodeID)
}

func hasParentColumn(node *model.KnowledgeNode) bool {
	return node.ParentID != nil
}

// Reorder 批量更新一组同级节点的排序。
// 入参是节点 id 列表，按列表顺序赋 sort_order。
func (s *KnowledgeService) Reorder(ownerID, projectID uuid.UUID, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return err
	}
	now := time.Now().UTC()
	return s.db.Transaction(func(tx *gorm.DB) error {
		for i, id := range ids {
			if err := tx.Model(&model.KnowledgeNode{}).
				Where("id = ? AND project_id = ?", id, projectID).
				Updates(map[string]interface{}{"sort_order": i, "updated_at": now}).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// Delete 删节点并级联删它下面的全部子节点；只删节点，不删文档本身，
// 也不删除个人附件库（media_assets）里对应的附件。
// 正文要彻底清理请走回收站里的 PurgeNode（那里会连带删除没有其它节点引用的正文）。
// 文件展示节点从树上拿掉时，只解除引用，原件仍在个人附件库中统一管理。
func (s *KnowledgeService) Delete(ownerID, projectID, nodeID uuid.UUID) error {
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return err
	}
	return s.db.Transaction(func(tx *gorm.DB) error {
		// 文档下面也能挂文档，所以不分类型都要带走子孙，否则它们会变成没有入口的孤儿。
		descendants, err := s.collectDescendants(tx, projectID, node.ID)
		if err != nil {
			return err
		}
		ids := append(descendants, node.ID)
		if frozen, err := s.docsFrozen(tx, ids); err != nil {
			return err
		} else if frozen {
			return ErrDocFrozen
		}
		if err := s.detachMediaReferences(tx, ids); err != nil {
			return err
		}
		// 条 12：硬删除的行会从 kb_nodes 消失，增量客户端光扫 kb_nodes
		// 永远看不到「这个节点没了」。先写一条删除墓碑，
		// 让 /tree/changes 能把它放进 removed 数组。
		//
		// 墓碑写失败**不能**阻断删除：表可能还没建（老库 / 单测的影子模型），
		// 而「节点删不掉」比「增量少了一条 removed」严重得多。
		// 墓碑缺失的代价：别的客户端要等下次整树重拉才知道节点没了。
		if err := writeNodeTombstones(tx, projectID, ids, ownerID); err != nil {
			log.Printf("node tombstone write skipped: %v", err)
		}
		return tx.Where("id IN ? AND project_id = ?", ids, projectID).
			Delete(&model.KnowledgeNode{}).Error
	})
}

// writeNodeTombstones 写删除墓碑：记录「这些节点在什么时刻被删了」。
//
// 墓碑的 NodeID 用**节点自己的 id**，与 kb_nodes.id 同空间 ——
// 这样墓碑侧与节点侧的 keyset 谓词能共用同一个游标。
func writeNodeTombstones(tx *gorm.DB, projectID uuid.UUID, nodeIDs []uuid.UUID, actorID uuid.UUID) error {
	if len(nodeIDs) == 0 {
		return nil
	}
	now := time.Now().UTC()
	rows := make([]model.KnowledgeNodeTombstone, 0, len(nodeIDs))
	for _, id := range nodeIDs {
		rows = append(rows, model.KnowledgeNodeTombstone{
			ID:          uuid.New(),
			ProjectID:   projectID,
			NodeID:      id,
			DeletedAt:   now,
			ActorUserID: actorID,
		})
	}
	return tx.Create(&rows).Error
}

// collectDocumentIDs 取这批节点挂着的文档 id。
func (s *KnowledgeService) collectDocumentIDs(tx *gorm.DB, nodeIDs []uuid.UUID) ([]uuid.UUID, error) {
	if len(nodeIDs) == 0 {
		return nil, nil
	}
	var docIDs []uuid.UUID
	if err := tx.Model(&model.KnowledgeNode{}).
		Where("id IN ? AND document_id IS NOT NULL", nodeIDs).
		Pluck("document_id", &docIDs).Error; err != nil {
		return nil, err
	}
	return docIDs, nil
}

// deleteOrphanDocuments 删除已经没有节点引用的正文：
// 否则「彻底删除」后正文仍留在库里、仍能被搜到（loose-doc），是数据合规问题。
func (s *KnowledgeService) deleteOrphanDocuments(ownerID uuid.UUID, docIDs []uuid.UUID) error {
	for _, docID := range docIDs {
		var remaining int64
		if err := s.db.Model(&model.KnowledgeNode{}).
			Where("document_id = ?", docID).Count(&remaining).Error; err != nil {
			return err
		}
		if remaining > 0 {
			continue
		}
		if err := s.docs().Delete(ownerID, docID); err != nil && !errors.Is(err, ErrDocumentNotFound) {
			return err
		}
		_ = s.forgetDocSideData(docID)
	}
	return nil
}

// detachMediaReferences 只拆掉树上的引用关系，绝不删除 media_assets 原件。
func (s *KnowledgeService) detachMediaReferences(tx *gorm.DB, nodeIDs []uuid.UUID) error {
	if len(nodeIDs) == 0 || !tx.Migrator().HasTable(&model.MediaReference{}) {
		return nil
	}
	ids := make([]string, len(nodeIDs))
	for i, id := range nodeIDs {
		ids[i] = id.String()
	}
	return tx.Where("ref_type = ? AND ref_id IN ?", kbNodeMediaRefType, ids).
		Delete(&model.MediaReference{}).Error
}

func (s *KnowledgeService) collectDescendants(tx *gorm.DB, projectID, nodeID uuid.UUID) ([]uuid.UUID, error) {
	var out []uuid.UUID
	queue := []uuid.UUID{nodeID}
	for len(queue) > 0 {
		head := queue[0]
		queue = queue[1:]
		var kids []uuid.UUID
		if err := tx.Model(&model.KnowledgeNode{}).
			Where("project_id = ? AND parent_id = ?", projectID, head).
			Pluck("id", &kids).Error; err != nil {
			return nil, err
		}
		for _, k := range kids {
			out = append(out, k)
			queue = append(queue, k)
		}
		if len(out) > 5000 {
			return nil, errors.New("knowledge tree too deep to delete")
		}
	}
	return out, nil
}

func (s *KnowledgeService) getOwnedNode(ownerID, projectID, nodeID uuid.UUID) (*model.KnowledgeNode, error) {
	// 先做空间级鉴权，再查节点。
	// 顺序反了会泄露存在性：「节点在别的项目里」走到鉴权返回 ErrProjectMissing，
	// 而「节点根本不存在」在查询阶段就返回 ErrNodeNotFound，
	// 两者错误类型不同，外项目成员就能拿这个差异逐个探测别人的节点 ID。
	if _, err := s.ResolveSpaceAccess(ownerID, projectID, AccessRead); err != nil {
		return nil, err
	}
	var node model.KnowledgeNode
	err := s.db.Where("id = ? AND project_id = ?", nodeID, projectID).First(&node).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrNodeNotFound
		}
		return nil, err
	}
	// 读路径也走统一解析：空间角色 + 节点可见范围（私有节点对无权用户等同不存在）。
	if _, err := s.ResolveNodeAccess(ownerID, &node, AccessRead); err != nil {
		if errors.Is(err, ErrSpaceForbidden) {
			return nil, ErrSpaceForbidden
		}
		return nil, err
	}
	return &node, nil
}

// getWritableNode 取节点并要求空间编辑权限。
//
// 读路径用 getOwnedNode（空间成员可读），写路径必须走这里，
// 否则 viewer 角色就能改节点。
func (s *KnowledgeService) getWritableNode(ownerID, projectID, nodeID uuid.UUID) (*model.KnowledgeNode, error) {
	// 与 getOwnedNode 同理：写路径先判空间档位，再查节点，
	// 否则浏览者能用「节点存在 / 不存在」的差异探测目录结构。
	if _, err := s.ResolveSpaceAccess(ownerID, projectID, AccessWrite); err != nil {
		return nil, err
	}
	var node model.KnowledgeNode
	if err := s.db.Where("id = ? AND project_id = ?", nodeID, projectID).First(&node).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrNodeNotFound
		}
		return nil, err
	}
	// 写路径：空间编辑权限 + 节点可见 + 编辑锁一并校验。
	if _, err := s.ResolveNodeAccess(ownerID, &node, AccessWrite); err != nil {
		return nil, err
	}
	return &node, nil
}

func (s *KnowledgeService) assertProjectOwned(ownerID, projectID uuid.UUID) error {
	var count int64
	if err := s.db.Model(&model.Project{}).
		Where("id = ? AND owner_user_id = ?", projectID, ownerID).
		Count(&count).Error; err != nil {
		return err
	}
	if count == 0 {
		return ErrProjectMissing
	}
	return nil
}

// assertParentCycle 检查把一个节点移到 parentID 下是否会形成环：
// parentID 不能是节点自己（调用方已拦），也不能是节点的子孙。
// nodeID=nil 时只检查 parentID 本身存在于该项目内。
func (s *KnowledgeService) assertParentCycle(ownerID, projectID uuid.UUID, parentID, nodeID *uuid.UUID) error {
	var parent model.KnowledgeNode
	if err := s.db.Where("id = ? AND project_id = ?", parentID, projectID).First(&parent).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrNodeNotFound
		}
		return err
	}
	// 父节点已经进回收站或被归档时不能再挂子节点：树接口会过滤掉它，
	// 子节点就成了「接口能查、树上永远看不见」的孤儿。
	if parent.TrashedAt != nil || parent.ArchivedAt != nil {
		return fmt.Errorf("%w: 父节点已失效（已移入回收站或已归档）", ErrValidation)
	}
	if nodeID == nil {
		return nil
	}
	// 向上查祖先链，如果中途碰到 nodeID 就说明会成环。
	cursor := &parent
	depth := 0
	for cursor.ParentID != nil {
		if *cursor.ParentID == *nodeID {
			return ErrNodeCycle
		}
		var ancestor model.KnowledgeNode
		if err := s.db.Where("id = ? AND project_id = ?", *cursor.ParentID, projectID).First(&ancestor).Error; err != nil {
			break
		}
		cursor = &ancestor
		depth++
		if depth > maxTreeDepth {
			return errors.New("knowledge tree too deep")
		}
	}
	return nil
}

// CreateDocWithNode 一步建文档 + 挂节点。
// 文档 canvasType="doc"，current_data 是 TipTap 空 doc。
func (s *KnowledgeService) CreateDocWithNode(ownerID, projectID uuid.UUID, parentID *uuid.UUID, title string, icon string) (*model.KnowledgeNode, error) {
	return s.CreateDocWithNodeInSpace(ownerID, projectID, parentID, nil, title, icon)
}

// CreateDocWithNodeInSpace 在指定知识库里新建「文档 + 节点」。
// spaceID 为空时落到项目的首个知识库。
func (s *KnowledgeService) CreateDocWithNodeInSpace(ownerID, projectID uuid.UUID, parentID *uuid.UUID, spaceID *uuid.UUID, title string, icon string) (*model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	cleanTitle, err := validateNodeTitle(title)
	if err != nil {
		return nil, err
	}
	// 先校验图标再建文档：否则节点创建失败时会留下一篇没有入口的文档。
	nodeIcon, err := cleanNodeIcon(icon, "doc")
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	docID := uuid.New()
	revID := uuid.New()
	emptyDoc := datatypes.JSON([]byte(`{"type":"doc","content":[]}`))
	hash := hashPayload([]byte(`{"type":"doc","content":[]}`))

	doc := &model.CanvasDocument{
		ID:             docID,
		OwnerUserID:    ownerID,
		CanvasType:     "doc",
		Title:          cleanTitle,
		SchemaVersion:  1,
		SaveVersion:    1,
		CurrentData:    emptyDoc,
		ContentText:    "",
		HeadRevisionID: &revID,
		ProjectID:      &projectID,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	rev := &model.CanvasRevision{
		ID:           revID,
		DocumentID:   docID,
		RevisionType: "snapshot",
		Payload:      emptyDoc,
		AuthorUserID: &ownerID,
		Label:        ptrString("initial"),
		ContentHash:  &hash,
		CreatedAt:    now,
	}

	err = s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(doc).Error; err != nil {
			return err
		}
		if err := tx.Create(rev).Error; err != nil {
			return err
		}
		// 抽取层：空文档没有内容块，content_text 已是空串。
		return nil
	})
	if err != nil {
		return nil, err
	}

	return s.Create(ownerID, projectID, KnowledgeNodeInput{
		ParentID:   parentID,
		SpaceID:    spaceID,
		NodeType:   "doc",
		Title:      cleanTitle,
		Icon:       nodeIcon,
		DocumentID: &docID,
	})
}

func ptrString(s string) *string { return &s }
