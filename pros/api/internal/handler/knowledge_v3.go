package handler

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"

	"metamatrix/api/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"
)

// queryFlagOn 读取 1 / true / yes。用来打开「包含归档」这类默认关闭的开关。
func queryFlagOn(c *app.RequestContext, key string) bool {
	raw := strings.TrimSpace(strings.ToLower(string(c.Query(key))))
	return raw == "1" || raw == "true" || raw == "yes"
}

// 知识库 3.0 的接口：多维表格/思维导图节点数据、分享链接、历史版本对比、
// 知识图谱、作者维度检索、在线协作状态、导入（Word/Excel/Markdown/飞书）与智能检索。

// ---------------------------------------------------------------- 节点数据

func (h *KnowledgeHandler) GetNodeData(ctx context.Context, c *app.RequestContext) {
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
	row, err := h.svc.GetNodeData(uid, projectID, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

type nodeDataBody struct {
	Kind string          `json:"kind"`
	Data json.RawMessage `json:"data"`
}

func (h *KnowledgeHandler) SaveNodeData(ctx context.Context, c *app.RequestContext) {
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
	var body nodeDataBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.SaveNodeData(uid, projectID, nodeID, body.Kind, body.Data)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

// ---------------------------------------------------------------- 分享链接

type shareBody struct {
	Role      string  `json:"role"`
	ExpiresAt *string `json:"expiresAt"`
	// Password 是访问口令（明文，服务端只存摘要）。
	Password string `json:"password"`
	// AllowCopy=false 时分享页禁止复制与导出。
	AllowCopy *bool `json:"allowCopy"`
	OneTime   bool  `json:"oneTime"`
	// AllowedExports 是访客可用的导出格式白名单（pdf/md/html/docx/epub）。
	// 空数组表示不额外限制；["none"] 表示一个格式都不允许导出。
	AllowedExports []string `json:"allowedExports"`
}

func (h *KnowledgeHandler) ListShares(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "id")
	if !ok {
		return
	}
	rows, err := h.svc.ListShares(uid, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) CreateShare(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "id")
	if !ok {
		return
	}
	var body shareBody
	_ = c.BindAndValidate(&body)
	var expiresAt *time.Time
	if body.ExpiresAt != nil && *body.ExpiresAt != "" {
		t, err := time.Parse(time.RFC3339, *body.ExpiresAt)
		if err != nil {
			BadRequest(c, "invalid expiresAt")
			return
		}
		expiresAt = &t
	}
	allowCopy := true
	if body.AllowCopy != nil {
		allowCopy = *body.AllowCopy
	}
	share, err := h.svc.CreateShareWith(uid, docID, service.CreateShareInput{
		Role:           body.Role,
		ExpiresAt:      expiresAt,
		Password:       body.Password,
		AllowCopy:      allowCopy,
		OneTime:        body.OneTime,
		AllowedExports: body.AllowedExports,
	})
	if handleKnowledgeErr(c, err) {
		return
	}
	share.Embed = service.EmbedCode("/s/" + share.Token)
	c.JSON(http.StatusCreated, share)
}

func (h *KnowledgeHandler) RevokeShare(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	shareID, ok := parseID(c, "shareId")
	if !ok {
		return
	}
	if err := h.svc.RevokeShare(uid, shareID); err != nil {
		handleKnowledgeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"revoked": true})
}

// UpdateShareExportPolicy 修改分享的导出格式白名单。
func (h *KnowledgeHandler) UpdateShareExportPolicy(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	shareID, ok := parseID(c, "shareId")
	if !ok {
		return
	}
	var body struct {
		AllowedExports []string `json:"allowedExports"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	share, err := h.svc.UpdateShareExportPolicy(uid, shareID, body.AllowedExports)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, share)
}

// ShareExportAttempt 记录访客在分享页上触发的导出动作。
//
// 分享页的导出在前端完成，服务端拿不到文件本身，
// 但「谁在什么时候想导出什么格式」必须留痕：
// 命中白名单的记 share.export，被拒绝的记 share.export.blocked。
func (h *KnowledgeHandler) ShareExportAttempt(ctx context.Context, c *app.RequestContext) {
	token := string(c.Param("token"))
	var body struct {
		Format string `json:"format"`
	}
	_ = c.BindAndValidate(&body)
	viewer, _ := h.optionalOwner(c)
	allowed, err := h.svc.RecordShareExportAttempt(token, body.Format, viewer)
	if err != nil {
		// 审计写失败不阻断访客操作，但要让调用方知道这次导出不被允许。
		if allowed {
			c.JSON(http.StatusOK, map[string]any{"allowed": true})
			return
		}
		Forbidden(c, "导出不被允许")
		return
	}
	c.JSON(http.StatusOK, map[string]any{"allowed": allowed})
}

// CheckReferencePermissions 批量判断当前用户对被引用文档是否仍有读权限。
//
// 跨空间引用（同步块 / @提及 / 嵌入）拿不到权限时，
// 前端把引用降级成「无权查看」，不显示标题与快照。
func (h *KnowledgeHandler) CheckReferencePermissions(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	raw := strings.TrimSpace(string(c.Query("documentIds")))
	if raw == "" {
		c.JSON(http.StatusOK, []service.ReferencePermission{})
		return
	}
	parts := strings.Split(raw, ",")
	ids := make([]uuid.UUID, 0, len(parts))
	for _, part := range parts {
		id, err := uuid.Parse(strings.TrimSpace(part))
		if err != nil {
			continue
		}
		ids = append(ids, id)
	}
	if len(ids) > 100 {
		ids = ids[:100]
	}
	c.JSON(http.StatusOK, h.svc.CheckReferencePermissions(uid, ids))
}

// ListNodeShares 列出知识库节点的分享链接（思维导图 / 多维表格）。
func (h *KnowledgeHandler) ListNodeShares(ctx context.Context, c *app.RequestContext) {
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
	rows, err := h.svc.ListNodeShares(uid, projectID, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// CreateNodeShare 给知识库节点创建分享链接。
func (h *KnowledgeHandler) CreateNodeShare(ctx context.Context, c *app.RequestContext) {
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
	var body shareBody
	_ = c.BindAndValidate(&body)
	var expiresAt *time.Time
	if body.ExpiresAt != nil && *body.ExpiresAt != "" {
		t, err := time.Parse(time.RFC3339, *body.ExpiresAt)
		if err != nil {
			BadRequest(c, "invalid expiresAt")
			return
		}
		expiresAt = &t
	}
	allowCopy := true
	if body.AllowCopy != nil {
		allowCopy = *body.AllowCopy
	}
	share, err := h.svc.CreateShareForNode(uid, projectID, nodeID, service.CreateShareInput{
		Role:      body.Role,
		ExpiresAt: expiresAt,
		Password:  body.Password,
		AllowCopy: allowCopy,
	})
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusCreated, share)
}

// RevokeNodeShare 撤销节点分享链接。
func (h *KnowledgeHandler) RevokeNodeShare(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	shareID, ok := parseID(c, "shareId")
	if !ok {
		return
	}
	if err := h.svc.RevokeShare(uid, shareID); err != nil {
		handleKnowledgeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"revoked": true})
}

// SharedDoc 是公开分享页的数据（无需登录态）。
func (h *KnowledgeHandler) SharedDoc(ctx context.Context, c *app.RequestContext) {
	token := string(c.Param("token"))
	// 带口令时直接校验口令；没带口令时只返回「需要口令」标记，不泄露正文。
	password := string(c.Query("password"))
	viewer, _ := h.optionalOwner(c)
	doc, err := h.svc.ResolveShareWithPassword(token, password, viewer)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, doc)
}

// parseSpaceQuery 解析导入类接口上的 spaceId（目标知识库）。
// 空值表示不指定：服务端会落到父节点所在知识库或项目默认知识库。
func parseSpaceQuery(c *app.RequestContext) (*uuid.UUID, error) {
	raw := strings.TrimSpace(c.Query("spaceId"))
	if raw == "" {
		return nil, nil
	}
	id, err := uuid.Parse(raw)
	if err != nil {
		return nil, err
	}
	return &id, nil
}

// ImportFeishuDocBody 是单篇飞书文档导入的入参。
type ImportFeishuDocBody struct {
	DocToken string  `json:"docToken"`
	ParentID *string `json:"parentId"`
	SpaceID  *string `json:"spaceId"`
}

// ImportFeishuDoc 导入单篇飞书文档（粘贴链接即可）。
func (h *KnowledgeHandler) ImportFeishuDoc(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body ImportFeishuDocBody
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
	node, err := h.svc.ImportFeishuDoc(ctx, uid, projectID, body.DocToken, parentID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusCreated, node)
}

// ---------------------------------------------------------------- 历史版本

func (h *KnowledgeHandler) ListVersions(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "id")
	if !ok {
		return
	}
	limit, _, _, _ := service.NormalizeListPage(string(c.Query("limit")), "")
	rows, err := h.svc.ListDocVersions(uid, docID, limit)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) VersionDiff(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "id")
	if !ok {
		return
	}
	fromID, ok := parseID(c, "from")
	if !ok {
		return
	}
	toID, ok := parseID(c, "to")
	if !ok {
		return
	}
	diff, err := h.svc.VersionDiff(uid, docID, fromID, toID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]string{"diff": diff})
}

// ---------------------------------------------------------------- 图谱 / 检索

func (h *KnowledgeHandler) Graph(ctx context.Context, c *app.RequestContext) {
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
	graph, err := h.svc.BuildGraph(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, graph)
}

func (h *KnowledgeHandler) SearchSpace(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	limit, _, _, _ := service.NormalizeListPage(string(c.Query("limit")), "")
	filter := service.KnowledgeSearchFilter{
		Query:           string(c.Query("q")),
		AuthorID:        string(c.Query("authorId")),
		NodeType:        string(c.Query("nodeType")),
		Limit:           limit,
		IncludeArchived: queryFlagOn(c, "includeArchived"),
	}
	spaceID, ok := h.scopeSpace(c, uid, projectID)
	if !ok {
		return
	}
	filter.SpaceID = spaceID
	if raw := strings.TrimSpace(string(c.Query("folderId"))); raw != "" {
		folderID, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid folderId")
			return
		}
		filter.FolderID = &folderID
	}
	if raw := string(c.Query("from")); raw != "" {
		if t, err := time.Parse(time.RFC3339, raw); err == nil {
			filter.From = &t
		}
	}
	if raw := string(c.Query("to")); raw != "" {
		if t, err := time.Parse(time.RFC3339, raw); err == nil {
			filter.To = &t
		}
	}
	// 检索走 DSL：查询串里的 AND/OR/NOT 与字段限定（tag:/type:/author:/space:/from:/to:）
	// 会被编译成一条 SQL 布尔表达式下推到数据库，结果额外带命中句与前后文。
	hits, err := h.svc.SearchSpaceDSL(uid, projectID, filter.Query, filter)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, hits)
}

type askBody struct {
	Question string `json:"question"`
}

func (h *KnowledgeHandler) Ask(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body askBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	// 问答答案带句子级引用：quote + 字符区间，前端可以据此高亮到句。
	answers, err := h.svc.AskSpaceCited(uid, projectID, body.Question, 5)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, answers)
}

// DocRelatedDocs 推荐与某篇文档相关的其它文档（共现引用 / 同标签 / 同作者）。
func (h *KnowledgeHandler) DocRelatedDocs(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	docID, ok := parseID(c, "docId")
	if !ok {
		return
	}
	limit, _, _, _ := service.NormalizeListPage(string(c.Query("limit")), "")
	rows, err := h.svc.RelatedDocs(uid, projectID, docID, limit)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// ---------------------------------------------------------------- 在线协作状态

type presenceBody struct {
	Editing bool `json:"editing"`
	// Cursor 是当前编辑位置（标题锚点 + 字符偏移），用于「跳到 TA 的位置」。
	Cursor string `json:"cursor"`
}

func (h *KnowledgeHandler) PresenceHeartbeat(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "id")
	if !ok {
		return
	}
	var body presenceBody
	_ = c.BindAndValidate(&body)
	if err := h.svc.PresenceHeartbeat(uid, docID, body.Editing, body.Cursor); err != nil {
		handleKnowledgeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}

func (h *KnowledgeHandler) PresenceList(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "id")
	if !ok {
		return
	}
	rows, err := h.svc.PresenceList(uid, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

// ---------------------------------------------------------------- 摘要 / 标签

func (h *KnowledgeHandler) DocSummary(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "id")
	if !ok {
		return
	}
	summary, err := h.svc.SummarizeDoc(uid, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]string{"summary": summary})
}

func (h *KnowledgeHandler) DocTags(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	docID, ok := parseID(c, "id")
	if !ok {
		return
	}
	tags, err := h.svc.SuggestTags(uid, docID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, tags)
}

// ---------------------------------------------------------------- 导入

func (h *KnowledgeHandler) ImportFile(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	fh, err := c.FormFile("file")
	if err != nil {
		BadRequest(c, "file is required")
		return
	}
	rc, err := fh.Open()
	if err != nil {
		BadRequest(c, "cannot read file")
		return
	}
	defer rc.Close()
	data, err := io.ReadAll(io.LimitReader(rc, 21<<20))
	if err != nil {
		BadRequest(c, "cannot read file")
		return
	}
	rawParent := c.Query("parentId")
	parentID, err := parseOptionalUUIDField(&rawParent)
	if err != nil {
		BadRequest(c, "invalid parentId")
		return
	}
	spaceID, err := parseSpaceQuery(c)
	if err != nil {
		BadRequest(c, "invalid spaceId")
		return
	}
	node, err := h.svc.ImportFile(uid, projectID, parentID, spaceID, fh.Filename, data)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusCreated, node)
}

type feishuImportBody struct {
	SpaceToken string  `json:"spaceToken"`
	ParentID   *string `json:"parentId"`
	SpaceID    *string `json:"spaceId"`
}

func (h *KnowledgeHandler) ImportFeishuSpace(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body feishuImportBody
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
	results, err := h.svc.ImportFeishuSpace(ctx, uid, projectID, body.SpaceToken, parentID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	imported := 0
	for _, item := range results {
		if item.Error == "" && item.NodeID != "" && item.Note == "" {
			imported++
		}
	}
	c.JSON(http.StatusOK, map[string]any{"imported": imported, "results": results})
}

// feishuImportDocsBody 是批量导入飞书文档的入参。
type feishuImportDocsBody struct {
	Links    []string `json:"links"`
	ParentID *string  `json:"parentId"`
	SpaceID  *string  `json:"spaceId"`
}

// ImportFeishuDocs 批量导入飞书在线文档（可一次粘贴多个链接）。
func (h *KnowledgeHandler) ImportFeishuDocs(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body feishuImportDocsBody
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
	results, err := h.svc.ImportFeishuDocs(ctx, uid, projectID, body.Links, parentID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"results": results})
}

type feishuNotifyBody struct {
	Text string `json:"text"`
}

func (h *KnowledgeHandler) NotifyFeishu(ctx context.Context, c *app.RequestContext) {
	if _, ok := h.owner(c); !ok {
		return
	}
	var body feishuNotifyBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	if err := h.svc.NotifyFeishu(ctx, body.Text); err != nil {
		handleKnowledgeErr(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"ok": true})
}
