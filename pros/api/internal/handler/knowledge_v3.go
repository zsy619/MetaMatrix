package handler

import (
	"html"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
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
	Kind              string          `json:"kind"`
	Data              json.RawMessage `json:"data"`
	ExpectedUpdatedAt string          `json:"expectedUpdatedAt"`
}


func (h *KnowledgeHandler) GetNodeDataScoped(ctx context.Context, c *app.RequestContext) {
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
	row, err := h.svc.GetNodeDataScoped(uid, projectID, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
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
	row, err := h.svc.SaveNodeDataChecked(uid, projectID, nodeID, body.Kind, body.Data, body.ExpectedUpdatedAt)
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
	MaxViews  int   `json:"maxViews"`
	PasswordFailLimit int `json:"passwordFailLimit"`
	// AllowedExports 是访客可用的导出格式白名单（pdf/md/html/docx/epub）。
	// 空数组表示不额外限制；["none"] 表示一个格式都不允许导出。
	AllowedExports []string `json:"allowedExports"`
	// Scope：internet / org / users。
	Scope string `json:"scope"`
	// AllowUsers：Scope=users 时的指定人 ID 列表。
	AllowUsers string `json:"allowUsers"`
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
		Role:              body.Role,
		ExpiresAt:         expiresAt,
		Password:          body.Password,
		AllowCopy:         allowCopy,
		OneTime:           body.OneTime,
		MaxViews:          body.MaxViews,
		PasswordFailLimit: body.PasswordFailLimit,
		AllowedExports:    body.AllowedExports,
		Scope:             body.Scope,
		AllowUsers:        body.AllowUsers,
	})
	if handleKnowledgeErr(c, err) {
		return
	}
	share.Embed = service.EmbedCodeIfAllowed("/s/"+share.Token, share.EmbedOrigins)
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
		Role:       body.Role,
		ExpiresAt:  expiresAt,
		Password:   body.Password,
		AllowCopy:  allowCopy,
		Scope:      body.Scope,
		AllowUsers: body.AllowUsers,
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

// ShareFrame 条 67：返回带 CSP frame-ancestors 的 HTML 壳，供第三方 iframe 嵌入。
// 壳内再加载同域 SPA 分享页（?embedded=1）。JSON 接口上的 CSP 管不到页面文档。
func (h *KnowledgeHandler) ShareFrame(ctx context.Context, c *app.RequestContext) {
	token := strings.TrimSpace(string(c.Param("token")))
	if token == "" {
		BadRequest(c, "missing token")
		return
	}
	share, err := h.svc.FindShareByTokenPublic(token)
	if handleKnowledgeErr(c, err) {
		return
	}
	ancestors := service.EmbedFrameAncestors(share.EmbedOrigins)
	c.Response.Header.Set("Content-Security-Policy", "frame-ancestors "+ancestors)
	if ancestors == "'none'" {
		c.Response.Header.Set("X-Frame-Options", "DENY")
		c.Data(http.StatusForbidden, "text/html; charset=utf-8", []byte(
			`<!doctype html><meta charset="utf-8"><title>禁止嵌入</title><p>此分享未允许嵌入第三方页面。</p>`))
		return
	}
	// 允许嵌入：清掉全局 SecurityHeaders 的 X-Frame-Options: DENY，改由 CSP frame-ancestors 裁决。
	c.Response.Header.Del("X-Frame-Options")
	// 内层只用 ?embedded=1（proof 不进 URL / iframe src，避免 GET 壳 HTML 抄走后嵌到未授权站点）。
	// 壳页用 postMessage 把短时 HMAC 交给内层；内层校验 event.origin 后再调 embed-check。
	inner := service.ShareEmbedInnerURL(token)
	proof, exp := service.MakeShareEmbedProof(token, time.Now())
	target := service.ShareEmbedPostMessageTarget()
	escSrc := html.EscapeString(inner)
	// proof 为 hex、exp 为数字；%q 生成 JS 字符串字面量。壳与 SPA 可能不同源：target 为 WEB_ORIGIN。
	body := `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">` +
		`<meta name="viewport" content="width=device-width,initial-scale=1">` +
		`<title>分享</title><style>html,body,iframe{margin:0;border:0;height:100%;width:100%}html,body{height:100%}</style>` +
		`</head><body><iframe id="mm-share-frame" title="分享内容" src="` + escSrc + `" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"></iframe>` +
		`<script>(function(){var ef=` + strconv.Quote(proof) + `,eexp=` + strconv.Quote(strconv.FormatInt(exp, 10)) +
		`,token=` + strconv.Quote(token) + `,target=` + strconv.Quote(target) +
		`;var f=document.getElementById("mm-share-frame");` +
		`var want=target||location.origin;` +
		`function send(){try{if(f&&f.contentWindow)f.contentWindow.postMessage({type:` +
		strconv.Quote(service.ShareEmbedProofMessageType) + `,token:token,ef:ef,eexp:eexp},want);}catch(e){}}` +
		`if(f)f.addEventListener("load",send);` +
		`window.addEventListener("message",function(ev){` +
		`if(ev.origin!==want)return;` +
		`if(ev.data&&ev.data.type===` + strconv.Quote(service.ShareEmbedProofReadyType) + `)send();});` +
		`setTimeout(send,0);setTimeout(send,400);})();</script></body></html>`
	c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(body))
}

// ShareEmbedCheck 条 67：校验嵌入壳签发的短时 HMAC；直接打开 /share?embedded=1 无有效 ef 则失败。
func (h *KnowledgeHandler) ShareEmbedCheck(ctx context.Context, c *app.RequestContext) {
	token := strings.TrimSpace(string(c.Param("token")))
	if token == "" {
		BadRequest(c, "missing token")
		return
	}
	share, err := h.svc.FindShareByTokenPublic(token)
	if handleKnowledgeErr(c, err) {
		return
	}
	if service.EmbedFrameAncestors(share.EmbedOrigins) == "'none'" {
		c.Response.Header.Set("X-Frame-Options", "DENY")
		Forbidden(c, "embed not allowed")
		return
	}
	ef := string(c.Query("ef"))
	eexp := string(c.Query("eexp"))
	if !service.VerifyShareEmbedProof(token, ef, eexp, time.Now()) {
		Forbidden(c, "invalid embed proof")
		return
	}
	c.JSON(http.StatusOK, map[string]any{"ok": true})
}


func (h *KnowledgeHandler) SharedDoc(ctx context.Context, c *app.RequestContext) {
	token := string(c.Param("token"))
	// 带口令时直接校验口令；没带口令时只返回「需要口令」标记，不泄露正文。
	password := string(c.Query("password"))
	viewer, _ := h.optionalOwner(c)
	doc, err := h.svc.ResolveShareWithPasswordClient(token, password, viewer, string(c.ClientIP()))
	if handleKnowledgeErr(c, err) {
		return
	}
	// 条 67：按嵌入白名单下发 CSP frame-ancestors（空=禁止嵌入）。
	ancestors := service.EmbedFrameAncestors(doc.EmbedOrigins)
	c.Response.Header.Set("Content-Security-Policy", "frame-ancestors "+ancestors)
	if ancestors == "'none'" {
		c.Response.Header.Set("X-Frame-Options", "DENY")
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

// ListTags 列出项目里用过的标签及文档数（条 005）。
//
// GET /projects/:projectId/knowledge/tags
func (h *KnowledgeHandler) ListTags(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	tags, err := h.svc.ListProjectTags(ctx, uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, tags)
}

// AggregateByTag 列出某个标签下的全部文档（条 005）。
//
// GET /projects/:projectId/knowledge/tags/:tag/documents
func (h *KnowledgeHandler) AggregateByTag(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	tag := strings.TrimSpace(string(c.Param("tag")))
	if tag == "" {
		BadRequest(c, "invalid tag")
		return
	}
	result, err := h.svc.AggregateByTag(ctx, uid, projectID, tag)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, result)
}

// SearchFacets 返回某次检索的分面计数（条 055）。
//
// GET /projects/:projectId/knowledge/search/facets?q=...
func (h *KnowledgeHandler) SearchFacets(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	facets, err := h.svc.SearchSpaceFacets(
		ctx,
		uid,
		&projectID,
		string(c.Query("q")),
		queryFlagOn(c, "includeArchived"),
	)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, facets)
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
