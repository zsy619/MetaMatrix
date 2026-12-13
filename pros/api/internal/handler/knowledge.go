package handler

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"metamatrix/api/internal/middleware"
	"metamatrix/api/internal/model"
	"metamatrix/api/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"
)

type KnowledgeHandler struct {
	svc *service.KnowledgeService
	// jwtSecret 用于分享页的可选鉴权：白名单分享需要识别访问者身份。
	jwtSecret string
}

func NewKnowledgeHandler(svc *service.KnowledgeService, jwtSecret string) *KnowledgeHandler {
	return &KnowledgeHandler{svc: svc, jwtSecret: jwtSecret}
}

// optionalOwner 尝试解析 Bearer token：分享页允许匿名访问，但白名单分享要校验身份。
func (h *KnowledgeHandler) optionalOwner(c *app.RequestContext) (*uuid.UUID, bool) {
	auth := string(c.GetHeader("Authorization"))
	if !strings.HasPrefix(auth, "Bearer ") {
		return nil, false
	}
	claims, err := middleware.ParseToken(h.jwtSecret, strings.TrimPrefix(auth, "Bearer "))
	if err != nil {
		return nil, false
	}
	uid, err := uuid.Parse(claims.UserID)
	if err != nil {
		return nil, false
	}
	return &uid, true
}

func (h *KnowledgeHandler) owner(c *app.RequestContext) (uuid.UUID, bool) {
	uid, ok := middleware.UserIDFromCtx(c)
	if !ok {
		Unauthorized(c, "unauthorized")
	}
	return uid, ok
}

func handleKnowledgeErr(c *app.RequestContext, err error) bool {
	if err == nil {
		return false
	}
	switch {
	case errors.Is(err, service.ErrNodeNotFound):
		NotFound(c, "knowledge node not found")
	case errors.Is(err, service.ErrKnowledgeSpaceNotFound):
		NotFound(c, "knowledge space not found")
	case errors.Is(err, service.ErrLastKnowledgeSpace):
		Fail(c, http.StatusConflict, "project must keep at least one knowledge space", "last_knowledge_space")
	case errors.Is(err, service.ErrProjectMissing):
		NotFound(c, "project not found")
	case errors.Is(err, service.ErrDocumentNotFound):
		NotFound(c, "document not found")
	case errors.Is(err, service.ErrDocFrozen):
		Fail(c, http.StatusForbidden, "document is frozen", "doc_frozen")
	case errors.Is(err, service.ErrDocLegalHold):
		Fail(c, http.StatusForbidden, "document under legal hold", "doc_legal_hold")
	case errors.Is(err, service.ErrNodeTitleConflict):
		Fail(c, http.StatusConflict, "sibling title conflict", "node_title_conflict")
	case errors.Is(err, service.ErrNodeVersionConflict):
		Fail(c, http.StatusConflict, "node version conflict", "node_version_conflict")
	case errors.Is(err, service.ErrShareClassified):
		Fail(c, http.StatusForbidden, "classified document cannot be shared", "share_classified")
	case errors.Is(err, service.ErrReviewBlocked):
		Fail(c, http.StatusConflict, "review stage incomplete", "review_blocked")
	case errors.Is(err, service.ErrNodeCycle):
		Conflict(c, err.Error(), nil)
	case errors.Is(err, service.ErrExportTooLarge):
		Fail(c, http.StatusBadRequest, err.Error(), "export_too_large")
	case errors.Is(err, service.ErrCommentNotReanchorable):
		Fail(c, http.StatusBadRequest, "引用原文已不在正文中，无法重新钉住", "comment_not_reanchorable")
	case errors.Is(err, service.ErrValidation):
		Fail(c, http.StatusBadRequest, "validation failed", "validation_error")
	case errors.Is(err, service.ErrFeishuNotConfigured):
		Fail(c, http.StatusBadRequest, "未配置飞书应用凭证，请先在设置里填写 AppID 与 AppSecret", "feishu_not_configured")
	case errors.Is(err, service.ErrShareForbidden):
		Forbidden(c, "share not allowed for current user")
	// 分享失效的三种原因：访客看到「为什么打不开」，而不是笼统的「链接无效」。
	case errors.Is(err, service.ErrShareRevoked):
		Fail(c, http.StatusGone, "share has been revoked", "share_revoked")
	case errors.Is(err, service.ErrShareExpired):
		Fail(c, http.StatusGone, "share has expired", "share_expired")
	case errors.Is(err, service.ErrShareConsumed):
		Fail(c, http.StatusGone, "share has already been opened", "share_consumed")
	case errors.Is(err, service.ErrSharePasswordLocked):
		Fail(c, http.StatusTooManyRequests, "share password locked by too many failures", "share_password_locked")
	case errors.Is(err, service.ErrShareMaxViews):
		Fail(c, http.StatusGone, "share max views reached", "share_max_views")
	case errors.Is(err, service.ErrSpaceQuota):
		Fail(c, http.StatusConflict, "space quota exceeded", "space_quota")
	case errors.Is(err, service.ErrSpaceForbidden):
		msg := "当前为只读权限，不能创建、拖拽或修改目录"
		if strings.Contains(err.Error(), "浏览者评论") {
			msg = "浏览者评论未开启，只读成员不能发表评论"
		}
		Forbidden(c, msg)
	case errors.Is(err, service.ErrCRDTReadOnly):
		Fail(c, http.StatusForbidden, "html crdt bypass is read-only", "crdt_read_only")
	default:
		log.Printf("knowledge error: %v", err)
		Internal(c, "request failed")
	}
	return true
}

type createNodeBody struct {
	ParentID *string `json:"parentId"`
	// SpaceID 是节点归属的知识库；不传则落到项目的首个知识库。
	SpaceID    *string `json:"spaceId"`
	NodeType   string  `json:"nodeType"`
	Title      string  `json:"title"`
	Icon       string  `json:"icon"`
	DocumentID *string `json:"documentId"`
	// Pinyin 是标题的拼音与首字母（前端 pinyin-pro 生成）：中文按拼音检索。
	Pinyin string `json:"pinyin"`
	// CreateDoc=true 时一步建文档 + 节点；忽略 DocumentID。
	CreateDoc bool `json:"createDoc"`
}

func parseOptionalUUIDField(raw *string) (*uuid.UUID, error) {
	if raw == nil || *raw == "" {
		return nil, nil
	}
	id, err := uuid.Parse(*raw)
	if err != nil {
		return nil, err
	}
	return &id, nil
}

// scopeSpace 解析并校验查询参数 spaceId，返回「当前知识库」作用域。
//
// 空串 / 缺省表示「全部知识库」（项目级口径，历史行为）；
// 传了不属于本项目的 id 时返回 404，不能拿别的项目的知识库 id 探查数据。
func (h *KnowledgeHandler) scopeSpace(c *app.RequestContext, uid, projectID uuid.UUID) (*uuid.UUID, bool) {
	raw := strings.TrimSpace(string(c.Query("spaceId")))
	if raw == "" {
		return nil, true
	}
	spaceID, err := uuid.Parse(raw)
	if err != nil {
		BadRequest(c, "invalid spaceId")
		return nil, false
	}
	resolved, err := h.svc.ResolveScopeSpace(uid, projectID, &spaceID)
	if err != nil {
		handleKnowledgeErr(c, err)
		return nil, false
	}
	return resolved, true
}

func (h *KnowledgeHandler) Tree(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	// spaceId 可选：带了就只返回该知识库的目录树，不带就是全量视图
	// （引用、嵌入、跨库检索仍然需要全量）。
	var spaceID *uuid.UUID
	if raw := string(c.Query("spaceId")); raw != "" {
		parsed, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid spaceId")
			return
		}
		spaceID = &parsed
	}
	// 条 12：带 cursor 或 keyset=1 时走游标分页，返回 {items,nextCursor,hasMore,...}；
	// 不带参数时保持旧的裸数组响应（前端与外部调用方不用改）。
	cursor := strings.TrimSpace(string(c.Query("cursor")))
	if cursor != "" || string(c.Query("keyset")) == "1" {
		limit, err := parseTreeLimit(string(c.Query("limit")))
		if err != nil {
			BadRequest(c, "invalid limit")
			return
		}
		page, err := h.svc.TreeCursorPage(uid, projectID, spaceID, limit, cursor)
		if handleKnowledgeErr(c, err) {
			return
		}
		c.Header("Cache-Control", "private, no-store")
		c.Header("X-Total-Count", strconv.FormatInt(page.Total, 10))
		c.Header("X-Has-More", strconv.FormatBool(page.HasMore))
		c.JSON(http.StatusOK, page)
		return
	}
	nodes, err := h.svc.TreeInSpace(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.JSON(http.StatusOK, nodes)
}

// parseTreeLimit 解析目录树游标分页的 limit。
// 默认 200，上限 500（树节点比文档列表重，上限给得宽一些）。
func parseTreeLimit(raw string) (int, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return 200, nil
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return 0, service.ErrValidation
	}
	if n > 500 {
		n = 500
	}
	return n, nil
}

func (h *KnowledgeHandler) Create(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body createNodeBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	parentID, err := parseOptionalUUIDField(body.ParentID)
	if err != nil {
		BadRequest(c, "invalid parentId")
		return
	}
	spaceID, err := parseOptionalUUIDField(body.SpaceID)
	if err != nil {
		BadRequest(c, "invalid spaceId")
		return
	}
	if body.CreateDoc {
		node, err := h.svc.CreateDocWithNodeInSpace(uid, projectID, parentID, spaceID, body.Title, body.Icon)
		if handleKnowledgeErr(c, err) {
			return
		}
		middleware.Audit(c, "create", uid.String(), "knowledge-doc="+node.ID.String())
		c.JSON(http.StatusCreated, node)
		return
	}
	docID, err := parseOptionalUUIDField(body.DocumentID)
	if err != nil {
		BadRequest(c, "invalid documentId")
		return
	}
	node, err := h.svc.Create(uid, projectID, service.KnowledgeNodeInput{
		ParentID:   parentID,
		SpaceID:    spaceID,
		NodeType:   body.NodeType,
		Title:      body.Title,
		Icon:       body.Icon,
		DocumentID: docID,
		Pinyin:     body.Pinyin,
	})
	if handleKnowledgeErr(c, err) {
		return
	}
	middleware.Audit(c, "create", uid.String(), "knowledge-node="+node.ID.String())
	c.JSON(http.StatusCreated, node)
}

type updateNodeBody struct {
	Title      *string `json:"title"`
	Icon       *string `json:"icon"`
	DocumentID *string `json:"documentId"`
	// Pinyin 是标题的拼音与首字母（前端 pinyin-pro 生成）。
	Pinyin *string `json:"pinyin"`
	// ExpectedUpdatedAt 非空时做目录重命名乐观锁（多人同时改树）。
	ExpectedUpdatedAt *string `json:"expectedUpdatedAt"`
}

func (h *KnowledgeHandler) Update(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	var body updateNodeBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	var docID *uuid.UUID
	if body.DocumentID != nil {
		id, err := uuid.Parse(*body.DocumentID)
		if err != nil {
			BadRequest(c, "invalid documentId")
			return
		}
		docID = &id
	}
	var node *model.KnowledgeNode
	var err error
	if body.Title != nil && body.ExpectedUpdatedAt != nil && strings.TrimSpace(*body.ExpectedUpdatedAt) != "" {
		ts, perr := time.Parse(time.RFC3339Nano, strings.TrimSpace(*body.ExpectedUpdatedAt))
		if perr != nil {
			ts, perr = time.Parse(time.RFC3339, strings.TrimSpace(*body.ExpectedUpdatedAt))
		}
		if perr != nil {
			BadRequest(c, "invalid expectedUpdatedAt")
			return
		}
		node, err = h.svc.UpdateNodeTitleIfMatch(uid, projectID, nodeID, *body.Title, &ts)
		if err == nil && (body.Icon != nil || body.Pinyin != nil || docID != nil) {
			node, err = h.svc.Update(uid, projectID, nodeID, nil, body.Icon, docID, body.Pinyin)
		}
	} else {
		node, err = h.svc.Update(uid, projectID, nodeID, body.Title, body.Icon, docID, body.Pinyin)
	}
	if handleKnowledgeErr(c, err) {
		return
	}
	middleware.Audit(c, "update", uid.String(), "knowledge-node="+nodeID.String())
	c.JSON(http.StatusOK, node)
}

type moveNodeBody struct {
	ParentID  *string `json:"parentId"`
	SortOrder *int    `json:"sortOrder"`
}

func (h *KnowledgeHandler) Move(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	var body moveNodeBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	parentID, err := parseOptionalUUIDField(body.ParentID)
	if err != nil {
		BadRequest(c, "invalid parentId")
		return
	}
	node, err := h.svc.Move(uid, projectID, nodeID, service.KnowledgeMoveInput{
		ParentID:  parentID,
		SortOrder: body.SortOrder,
	})
	if handleKnowledgeErr(c, err) {
		return
	}
	middleware.Audit(c, "move", uid.String(), "knowledge-node="+nodeID.String())
	c.JSON(http.StatusOK, node)
}

type moveSpaceBody struct {
	SpaceID  string  `json:"spaceId"`
	ParentID *string `json:"parentId"`
}

// MoveToSpace 把节点连同子孙挪到同一项目的另一个知识库。
func (h *KnowledgeHandler) MoveToSpace(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	var body moveSpaceBody
	if err := c.BindAndValidate(&body); err != nil || body.SpaceID == "" {
		BadRequest(c, "spaceId is required")
		return
	}
	spaceID, err := uuid.Parse(body.SpaceID)
	if err != nil {
		BadRequest(c, "invalid spaceId")
		return
	}
	parentID, err := parseOptionalUUIDField(body.ParentID)
	if err != nil {
		BadRequest(c, "invalid parentId")
		return
	}
	node, err := h.svc.MoveNodeToSpace(uid, projectID, nodeID, spaceID, parentID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, node)
}

type reorderBody struct {
	IDs []string `json:"ids"`
}

func (h *KnowledgeHandler) Reorder(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body reorderBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	ids := make([]uuid.UUID, 0, len(body.IDs))
	for _, raw := range body.IDs {
		id, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid id in ids")
			return
		}
		ids = append(ids, id)
	}
	if err := h.svc.Reorder(uid, projectID, ids); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]interface{}{"reordered": len(ids)})
}

func (h *KnowledgeHandler) Delete(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	// promote=1：子节点提升到父级而不是级联删除。
	promote := string(c.Query("promote")) == "1"
	if err := h.svc.DeleteWithPolicy(uid, projectID, nodeID, promote); handleKnowledgeErr(c, err) {
		return
	}
	middleware.Audit(c, "delete", uid.String(), "knowledge-node="+nodeID.String())
	c.JSON(http.StatusOK, map[string]interface{}{"deleted": true})
}

// Backrefs 返回引用了某篇文档的其他文档（@ 文档 mention / 画布嵌入块）。
// 路径挂在 /documents/:id/backrefs 下，但复用 KnowledgeService.Backrefs。
func (h *KnowledgeHandler) Backrefs(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "id")
	if !ok {
		return
	}
	refs, err := h.svc.Backrefs(uid, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, refs)
}

// ---------------------------------------------------------------------------
// 知识库（kb_spaces）：一个项目可以有多个知识库，项目页与画布并列展示。
// ---------------------------------------------------------------------------

// spaceBody 是新建 / 修改知识库的入参。
type spaceBody struct {
	Name    string `json:"name"`
	Icon    string `json:"icon"`
	Summary string `json:"summary"`
	// Pinned 是固定到项目页顶部；不传表示不改。
	Pinned             *bool   `json:"pinned"`
	DefaultTemplateID  *string `json:"defaultTemplateId"`
	IsPublic           *bool   `json:"isPublic"`
	TrashRetainDays    *int    `json:"trashRetainDays"`
	CoverURL           *string `json:"coverUrl"`
	ThemeColor         *string `json:"themeColor"`
	ViewerCanComment   *bool   `json:"viewerCanComment"`
	VersionRetainCount *int    `json:"versionRetainCount"`
	MaxDocs            *int    `json:"maxDocs"`
	MaxAttachmentBytes *int64  `json:"maxAttachmentBytes"`
	WebhookURL         *string `json:"webhookUrl"`
	HomeLayout         *string `json:"homeLayout"`
	PublicSiteSlug     *string `json:"publicSiteSlug"`
	PublicDomain       *string `json:"publicDomain"`
}

// reorderSpacesBody 是知识库拖拽排序的入参：拖拽后的完整顺序。
type reorderSpacesBody struct {
	IDs []string `json:"ids"`
}

// ListSpaces 列出项目的知识库。
func (h *KnowledgeHandler) ListSpaces(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	spaces, err := h.svc.ListSpaces(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.Header("Cache-Control", "private, no-store")
	c.JSON(http.StatusOK, spaces)
}

type archiveSpaceBody struct {
	Archived bool `json:"archived"`
}

// ArchiveSpace 归档或恢复一个知识库。
func (h *KnowledgeHandler) ArchiveSpace(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	spaceID, ok := parseID(c, "spaceId")
	if !ok {
		return
	}
	var body archiveSpaceBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	if err := h.svc.SetSpaceArchived(uid, projectID, spaceID, body.Archived); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}

// CopySpace 复制一个知识库。
func (h *KnowledgeHandler) CopySpace(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	spaceID, ok := parseID(c, "spaceId")
	if !ok {
		return
	}
	copied, err := h.svc.CopySpaceWithNotes(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, copied)
}

// CreateSpace 新建知识库。
func (h *KnowledgeHandler) CreateSpace(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body spaceBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	space, err := h.svc.CreateSpace(uid, projectID, service.KnowledgeSpaceInput{
		Name:    body.Name,
		Icon:    body.Icon,
		Summary: body.Summary,
	})
	if handleKnowledgeErr(c, err) {
		return
	}
	middleware.Audit(c, "create", uid.String(), "knowledge-space="+space.ID.String())
	c.JSON(http.StatusCreated, space)
}

// UpdateSpace 修改知识库名称 / 图标 / 简介。
func (h *KnowledgeHandler) UpdateSpace(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	spaceID, ok := parseID(c, "spaceId")
	if !ok {
		return
	}
	var body spaceBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	space, err := h.svc.UpdateSpace(uid, projectID, spaceID, service.KnowledgeSpaceInput{
		Name:               body.Name,
		Icon:               body.Icon,
		Summary:            body.Summary,
		Pinned:             body.Pinned,
		DefaultTemplateID:  body.DefaultTemplateID,
		IsPublic:           body.IsPublic,
		TrashRetainDays:    body.TrashRetainDays,
		CoverURL:           body.CoverURL,
		ThemeColor:         body.ThemeColor,
		ViewerCanComment:   body.ViewerCanComment,
		VersionRetainCount: body.VersionRetainCount,
		MaxDocs:            body.MaxDocs,
		MaxAttachmentBytes: body.MaxAttachmentBytes,
		WebhookURL:         body.WebhookURL,
		HomeLayout:         body.HomeLayout,
		PublicSiteSlug:     body.PublicSiteSlug,
		PublicDomain:       body.PublicDomain,
	})
	if handleKnowledgeErr(c, err) {
		return
	}
	middleware.Audit(c, "update", uid.String(), "knowledge-space="+space.ID.String())
	c.JSON(http.StatusOK, space)
}

// DeleteSpace 删除知识库：空间软删，节点进回收站。
func (h *KnowledgeHandler) DeleteSpace(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	spaceID, ok := parseID(c, "spaceId")
	if !ok {
		return
	}
	if err := h.svc.DeleteSpace(uid, projectID, spaceID); handleKnowledgeErr(c, err) {
		return
	}
	middleware.Audit(c, "delete", uid.String(), "knowledge-space="+spaceID.String())
	c.JSON(http.StatusOK, map[string]interface{}{"deleted": true})
}

// ReorderSpaces 按拖拽后的顺序重排项目下的知识库。
func (h *KnowledgeHandler) ReorderSpaces(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body reorderSpacesBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	ids := make([]uuid.UUID, 0, len(body.IDs))
	for _, raw := range body.IDs {
		id, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid ids")
			return
		}
		ids = append(ids, id)
	}
	if err := h.svc.ReorderSpaces(uid, projectID, ids); handleKnowledgeErr(c, err) {
		return
	}
	middleware.Audit(c, "reorder", uid.String(), "knowledge-spaces="+projectID.String())
	c.JSON(http.StatusOK, map[string]interface{}{"reordered": len(ids)})
}
