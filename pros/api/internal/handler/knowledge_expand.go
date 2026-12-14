package handler

import (
	"context"
	"net/http"
	"strings"
	"time"

	"metamatrix/api/internal/model"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"
)

func (h *KnowledgeHandler) docParam(c *app.RequestContext) (uuid.UUID, uuid.UUID, bool) {
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return uuid.Nil, uuid.Nil, false
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return uuid.Nil, uuid.Nil, false
	}
	return projectID, docID, true
}

type readingBody struct {
	Anchor      string `json:"anchor"`
	SeenVersion int    `json:"seenVersion"`
	ReadLater   bool   `json:"readLater"`
}

// PutReading 记下阅读位置、已读版本和稍后读。
func (h *KnowledgeHandler) PutReading(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	var body readingBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.PutReading(uid, projectID, docID, body.Anchor, body.SeenVersion, body.ReadLater)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// GetReading 读取阅读位置。
func (h *KnowledgeHandler) GetReading(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	row, err := h.svc.GetReading(uid, projectID, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// ListReadLater 列出稍后读。
func (h *KnowledgeHandler) ListReadLater(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListReadLater(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

type highlightBody struct {
	DocID string `json:"docId"`
	Quote string `json:"quote"`
	Start int    `json:"start"`
	End   int    `json:"end"`
}

// AddHighlight 加一条个人划线。
func (h *KnowledgeHandler) AddHighlight(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body highlightBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	docID, err := uuid.Parse(body.DocID)
	if err != nil {
		BadRequest(c, "invalid docId")
		return
	}
	row, err := h.svc.AddHighlight(uid, projectID, docID, body.Quote, body.Start, body.End)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// ListHighlights 列出一篇文档上自己的划线。
func (h *KnowledgeHandler) ListHighlights(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	rows, err := h.svc.ListHighlights(uid, projectID, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// PutDocPolicy 保存密级、冻结、保留期和评审阶段。
func (h *KnowledgeHandler) PutDocPolicy(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	var body model.KnowledgeDocPolicy
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.PutDocPolicy(uid, projectID, docID, body)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// GetDocPolicy 读取文档治理策略。
func (h *KnowledgeHandler) GetDocPolicy(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	row, err := h.svc.GetDocPolicy(uid, projectID, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

type reviewBody struct {
	Action string `json:"action"`
}

// ActReview 推进或退回评审。
func (h *KnowledgeHandler) ActReview(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	var body reviewBody
	if err := c.BindAndValidate(&body); err != nil || body.Action == "" {
		BadRequest(c, "action is required")
		return
	}
	row, err := h.svc.ActReview(uid, projectID, docID, body.Action)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// CheckDocEdit 冻结时返回 403。
func (h *KnowledgeHandler) CheckDocEdit(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	if handleKnowledgeErr(c, h.svc.CheckDocEdit(uid, projectID, docID)) {
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}

type redirectBody struct {
	DocID string `json:"docId"`
	From  string `json:"from"`
}

// RememberTitle 记下旧标题跳转。
func (h *KnowledgeHandler) RememberTitle(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body redirectBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	docID, err := uuid.Parse(body.DocID)
	if err != nil {
		BadRequest(c, "invalid docId")
		return
	}
	row, err := h.svc.RememberTitle(uid, projectID, docID, body.From)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// ResolveTitle 用标题或旧标题找到文档。
func (h *KnowledgeHandler) ResolveTitle(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	row, err := h.svc.ResolveTitle(uid, projectID, string(c.Query("title")))
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

type accessBody struct {
	DocID string `json:"docId"`
}

// RequestAccess 申请访问一篇文档。
func (h *KnowledgeHandler) RequestAccess(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body accessBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	docID, err := uuid.Parse(body.DocID)
	if err != nil {
		BadRequest(c, "invalid docId")
		return
	}
	row, err := h.svc.RequestAccess(uid, projectID, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

type decisionBody struct {
	Approve bool `json:"approve"`
}

// DecideAccess 批准或拒绝访问申请。
func (h *KnowledgeHandler) DecideAccess(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	requestID, ok := parseID(c, "requestId")
	if !ok {
		return
	}
	var body decisionBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.DecideAccess(uid, projectID, requestID, body.Approve)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

type commentTaskBody struct {
	AssigneeID string `json:"assigneeId"`
	DueAt      string `json:"dueAt"`
	Reason     string `json:"reason"`
	Resolving  bool   `json:"resolving"`
}

// PutCommentTask 指派评论。解决时必须带原因。
func (h *KnowledgeHandler) PutCommentTask(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	commentID, ok := parseID(c, "commentId")
	if !ok {
		return
	}
	var body commentTaskBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	var assignee *uuid.UUID
	if body.AssigneeID != "" {
		id, err := uuid.Parse(body.AssigneeID)
		if err != nil {
			BadRequest(c, "invalid assigneeId")
			return
		}
		assignee = &id
	}
	var due *time.Time
	if body.DueAt != "" {
		t, err := time.Parse(time.RFC3339, body.DueAt)
		if err != nil {
			BadRequest(c, "invalid dueAt")
			return
		}
		due = &t
	}
	row, err := h.svc.PutCommentTask(uid, projectID, commentID, assignee, due, body.Reason, body.Resolving)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// ListAssignedComments 列出指派给我的未解决评论。
func (h *KnowledgeHandler) ListAssignedComments(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListAssignedComments(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// PutNotifyPref 保存通知偏好。
func (h *KnowledgeHandler) PutNotifyPref(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body model.KnowledgeNotifyPref
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.PutNotifyPref(uid, projectID, body)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// GetNotifyPref 读取通知偏好。
func (h *KnowledgeHandler) GetNotifyPref(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	row, err := h.svc.GetNotifyPref(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

type catalogBody struct {
	Name       string `json:"name"`
	Query      string `json:"query"`
	FolderID   string `json:"folderId"`
	Layout     string `json:"layout"`
	Shared     bool   `json:"shared"`
	Subscribed bool   `json:"subscribed"`
}

// SaveCatalogView 保存目录视图。
func (h *KnowledgeHandler) SaveCatalogView(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body catalogBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.SaveCatalogView(uid, projectID, body.Name, body.Query, body.FolderID, body.Layout, body.Shared, body.Subscribed)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// ListCatalogViews 列出目录视图。
func (h *KnowledgeHandler) ListCatalogViews(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListCatalogViews(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

type transferBody struct {
	ToProjectID string  `json:"toProjectId"`
	ParentID    *string `json:"parentId"`
}

// MoveSubtree 把目录子树搬到另一个项目或另一个父级。
func (h *KnowledgeHandler) MoveSubtree(ctx context.Context, c *app.RequestContext) {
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
	var body transferBody
	if err := c.BindAndValidate(&body); err != nil || body.ToProjectID == "" {
		BadRequest(c, "toProjectId is required")
		return
	}
	to, err := uuid.Parse(body.ToProjectID)
	if err != nil {
		BadRequest(c, "invalid toProjectId")
		return
	}
	var parent *uuid.UUID
	if body.ParentID != nil && *body.ParentID != "" {
		id, err := uuid.Parse(*body.ParentID)
		if err != nil {
			BadRequest(c, "invalid parentId")
			return
		}
		parent = &id
	}
	ids, err := h.svc.MoveSubtree(uid, projectID, to, nodeID, parent)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"ids": ids})
}

// ListDueRetention 列出保留期已到的文档。
func (h *KnowledgeHandler) ListDueRetention(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListDueRetention(uid, projectID, time.Now().UTC())
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// Neighbors 返回同一文件夹里的上一篇和下一篇。
func (h *KnowledgeHandler) Neighbors(ctx context.Context, c *app.RequestContext) {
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
	row, err := h.svc.Neighbors(uid, projectID, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// SuggestSearch 给一个接近的标题。
func (h *KnowledgeHandler) SuggestSearch(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	title, err := h.svc.SuggestSearch(uid, projectID, string(c.Query("q")))
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]string{"suggestion": title})
}

// PromoteScheduled 把已到点的待发布文档标成已发布。
func (h *KnowledgeHandler) PromoteScheduled(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	n, err := h.svc.PromoteScheduled(uid, projectID, time.Now().UTC())
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]int{"promoted": n})
}

type transferSpaceBody struct {
	ToProjectID string `json:"toProjectId"`
}

// MoveSpaceProject 把知识库搬到另一个项目。
func (h *KnowledgeHandler) MoveSpaceProject(ctx context.Context, c *app.RequestContext) {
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
	var body transferSpaceBody
	if err := c.BindAndValidate(&body); err != nil || body.ToProjectID == "" {
		BadRequest(c, "toProjectId is required")
		return
	}
	to, err := uuid.Parse(body.ToProjectID)
	if err != nil {
		BadRequest(c, "invalid toProjectId")
		return
	}
	if err := h.svc.MoveSpaceToProject(uid, projectID, spaceID, to); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}

// PurgeOrphans 删掉项目已经不存在的目录节点，并返回可观测报告。
func (h *KnowledgeHandler) PurgeOrphans(ctx context.Context, c *app.RequestContext) {
	if _, ok := h.owner(c); !ok {
		return
	}
	if _, ok := parseID(c, "projectId"); !ok {
		return
	}
	rep, err := h.svc.PurgeOrphanNodesReport()
	if err != nil {
		Internal(c, "purge orphans failed")
		return
	}
	c.JSON(http.StatusOK, rep)
}

type searchHistoryBody struct {
	Query string `json:"query"`
}

// RememberSearch 记下一次检索。
func (h *KnowledgeHandler) RememberSearch(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body searchHistoryBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	if err := h.svc.RememberSearch(uid, projectID, body.Query); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}

// ForgetSearch 删掉一条检索历史。
func (h *KnowledgeHandler) ForgetSearch(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	if err := h.svc.ForgetSearch(uid, projectID, string(c.Query("query"))); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}

// ListSearchHistory 返回最近的检索词。
func (h *KnowledgeHandler) ListSearchHistory(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListSearchHistory(uid, projectID, 20)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// ListUnread 返回还没看过最新版本的文档。
func (h *KnowledgeHandler) ListUnread(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListUnread(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// ListCommented 返回当前用户评论过的文档。
func (h *KnowledgeHandler) ListCommented(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListCommented(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// Evidence 导出一篇文档的标题、评论和版本备注。
func (h *KnowledgeHandler) Evidence(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	text, err := h.svc.EvidenceText(uid, projectID, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]string{"text": text})
}

type transferDocBody struct {
	UserID string `json:"userId"`
}

// TransferDocument 把文档所有权交给另一个用户。
func (h *KnowledgeHandler) TransferDocument(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	var body transferDocBody
	if err := c.BindAndValidate(&body); err != nil || body.UserID == "" {
		BadRequest(c, "userId is required")
		return
	}
	next, err := uuid.Parse(body.UserID)
	if err != nil {
		BadRequest(c, "invalid userId")
		return
	}
	if err := h.svc.TransferDocument(uid, docID, next); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}

type editSummaryBody struct {
	Summary string `json:"summary"`
}

// RecordEditSummary 记下一次编辑摘要。
func (h *KnowledgeHandler) RecordEditSummary(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	var body editSummaryBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	if err := h.svc.RecordEditSummary(uid, projectID, docID, body.Summary); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}

// CompareVersions 比较两个历史版本的正文。
func (h *KnowledgeHandler) CompareVersions(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	left, err := uuid.Parse(string(c.Query("left")))
	if err != nil {
		BadRequest(c, "invalid left")
		return
	}
	right, err := uuid.Parse(string(c.Query("right")))
	if err != nil {
		BadRequest(c, "invalid right")
		return
	}
	text, err := h.svc.CompareVersions(uid, docID, left, right)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]string{"diff": text})
}

// PinVersion 给版本加上固定前缀。
func (h *KnowledgeHandler) PinVersion(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	versionID, ok := parseID(c, "versionId")
	if !ok {
		return
	}
	row, err := h.svc.PinVersion(uid, docID, versionID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// ListDocPresence 返回正在看或正在改这篇文档的人。
func (h *KnowledgeHandler) ListDocPresence(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	rows, err := h.svc.ListDocPresence(uid, projectID, docID, time.Now().UTC())
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// MissingTemplateSections 列出相对默认模板还缺的必填章节。
func (h *KnowledgeHandler) MissingTemplateSections(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	missing, err := h.svc.MissingTemplateSections(uid, projectID, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string][]string{"missing": missing})
}

// VersionSection 从历史版本里取出一个标题下的正文。
func (h *KnowledgeHandler) VersionSection(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	versionID, ok := parseID(c, "versionId")
	if !ok {
		return
	}
	text, err := h.svc.VersionSection(uid, docID, versionID, string(c.Query("heading")))
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]string{"html": text})
}

type versionSectionBody struct {
	Heading string `json:"heading"`
}

// ApplyVersionSection 把历史版本里的一节写回正文。
func (h *KnowledgeHandler) ApplyVersionSection(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	versionID, ok := parseID(c, "versionId")
	if !ok {
		return
	}
	var body versionSectionBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	if err := h.svc.ApplyVersionSection(uid, docID, versionID, body.Heading); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}

// RestoreVersion 把某个历史版本整篇写回正文（清单 015：整体撤回 AI 改写）。
func (h *KnowledgeHandler) RestoreVersion(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	versionID, ok := parseID(c, "versionId")
	if !ok {
		return
	}
	doc, err := h.svc.RestoreVersion(uid, docID, versionID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, doc)
}

type retargetAssetBody struct {
	NodeID string `json:"nodeId"`
	Path   string `json:"path"`
}

// RetargetAsset 改一份素材的引用路径，可以只改一个节点或全部。
func (h *KnowledgeHandler) RetargetAsset(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	assetID, ok := parseID(c, "assetId")
	if !ok {
		return
	}
	var body retargetAssetBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	var nodeID *uuid.UUID
	if strings.TrimSpace(body.NodeID) != "" {
		id, err := uuid.Parse(body.NodeID)
		if err != nil {
			BadRequest(c, "invalid nodeId")
			return
		}
		nodeID = &id
	}
	n, err := h.svc.RetargetAsset(uid, projectID, assetID, nodeID, body.Path)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]int{"updated": n})
}

// ListAssetUsages 列出素材被哪些节点引用。
func (h *KnowledgeHandler) ListAssetUsages(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	assetID, ok := parseID(c, "assetId")
	if !ok {
		return
	}
	rows, err := h.svc.ListAssetUsages(uid, projectID, assetID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// AuditSpace 返回一个知识库的粗检数字。
func (h *KnowledgeHandler) AuditSpace(ctx context.Context, c *app.RequestContext) {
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
	row, err := h.svc.AuditSpace(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// ListAccessRequests 列出项目访问申请（管理员）。
func (h *KnowledgeHandler) ListAccessRequests(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListAccessRequests(uid, projectID, string(c.Query("status")))
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// GetSpaceQuota 查看空间配额占用。
func (h *KnowledgeHandler) GetSpaceQuota(ctx context.Context, c *app.RequestContext) {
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
	q, err := h.svc.GetSpaceQuota(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, q)
}

func (h *KnowledgeHandler) ReadingReport(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	spaceID, ok := h.scopeSpace(c, uid, projectID)
	if !ok {
		return
	}
	rows, err := h.svc.ReadingReport(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}
