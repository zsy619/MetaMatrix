package handler

import (
	"errors"
	"os/exec"
	"context"
	"io"
	"net/http"
	"strconv"
	"strings"

	"metamatrix/api/internal/middleware"
	"metamatrix/api/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"
)

type shortcutBody struct {
	TargetNodeID string  `json:"targetNodeId"`
	ParentID     *string `json:"parentId"`
	SpaceID      *string `json:"spaceId"`
	Title        string  `json:"title"`
}

// CreateShortcut 在目录树创建快捷方式节点。
func (h *KnowledgeHandler) CreateShortcut(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body shortcutBody
	if err := c.BindAndValidate(&body); err != nil || strings.TrimSpace(body.TargetNodeID) == "" {
		BadRequest(c, "invalid body")
		return
	}
	targetID, err := uuid.Parse(body.TargetNodeID)
	if err != nil {
		BadRequest(c, "invalid targetNodeId")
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
	node, err := h.svc.CreateShortcut(uid, projectID, parentID, &targetID, spaceID, body.Title)
	if handleKnowledgeErr(c, err) {
		return
	}
	middleware.Audit(c, "create", uid.String(), "knowledge-shortcut="+node.ID.String())
	c.JSON(http.StatusOK, node)
}

type spaceGroupBody struct {
	Name string `json:"name"`
	Role string `json:"role"`
}

func (h *KnowledgeHandler) ListSpaceGroups(ctx context.Context, c *app.RequestContext) {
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
	rows, err := h.svc.ListSpaceGroups(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) CreateSpaceGroup(ctx context.Context, c *app.RequestContext) {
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
	var body spaceGroupBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.CreateSpaceGroup(uid, projectID, spaceID, service.SpaceGroupInput{Name: body.Name, Role: body.Role})
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

type spaceGroupMemberBody struct {
	UserID string `json:"userId"`
}

func (h *KnowledgeHandler) AddSpaceGroupMember(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	groupID, ok := parseID(c, "groupId")
	if !ok {
		return
	}
	var body spaceGroupMemberBody
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	userID, err := uuid.Parse(body.UserID)
	if err != nil {
		BadRequest(c, "invalid userId")
		return
	}
	if handleKnowledgeErr(c, h.svc.AddSpaceGroupMember(uid, projectID, groupID, userID)) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"ok": true})
}

func (h *KnowledgeHandler) RemoveSpaceGroupMember(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	groupID, ok := parseID(c, "groupId")
	if !ok {
		return
	}
	userID, ok := parseID(c, "userId")
	if !ok {
		return
	}
	if handleKnowledgeErr(c, h.svc.RemoveSpaceGroupMember(uid, projectID, groupID, userID)) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"ok": true})
}

func (h *KnowledgeHandler) DeleteSpaceGroup(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	groupID, ok := parseID(c, "groupId")
	if !ok {
		return
	}
	if handleKnowledgeErr(c, h.svc.DeleteSpaceGroup(uid, projectID, groupID)) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"ok": true})
}

// ImportNotionZip 导入 Notion / Markdown ZIP。
func (h *KnowledgeHandler) ImportNotionZip(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	file, err := c.FormFile("file")
	if err != nil {
		BadRequest(c, "missing file")
		return
	}
	f, err := file.Open()
	if err != nil {
		BadRequest(c, "cannot open file")
		return
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, 64<<20))
	if err != nil {
		Fail(c, http.StatusBadRequest, "read failed", "read_failed")
		return
	}
	parentRaw := c.Query("parentId")
	parentID, err := parseOptionalUUIDField(&parentRaw)
	if err != nil {
		BadRequest(c, "invalid parentId")
		return
	}
	spaceRaw := c.Query("spaceId")
	spaceID, err := parseOptionalUUIDField(&spaceRaw)
	if err != nil {
		BadRequest(c, "invalid spaceId")
		return
	}
	results, err := h.svc.ImportNotionZip(uid, projectID, parentID, spaceID, file.Filename, raw)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"results": results})
}


type exportSubtreeBody struct {
	RootID string `json:"rootId"`
}

func (h *KnowledgeHandler) ExportSubtree(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body exportSubtreeBody
	if err := c.BindAndValidate(&body); err != nil || strings.TrimSpace(body.RootID) == "" {
		BadRequest(c, "invalid body")
		return
	}
	rootID, err := uuid.Parse(body.RootID)
	if err != nil {
		BadRequest(c, "invalid rootId")
		return
	}
	md, err := h.svc.ExportSubtreeMarkdown(uid, projectID, rootID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"content": md, "filename": "子树目录.md"})
}

func (h *KnowledgeHandler) PublicSpaceTree(ctx context.Context, c *app.RequestContext) {
	spaceID, ok := parseID(c, "spaceId")
	if !ok {
		return
	}
	sp, nodes, err := h.svc.PublicSpaceSnapshot(spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"space": sp, "nodes": nodes})
}

// PublicSpaceBySlug 条 63：对外发布站点短链门户。
func (h *KnowledgeHandler) PublicSpaceBySlug(ctx context.Context, c *app.RequestContext) {
	slug := strings.TrimSpace(string(c.Param("slug")))
	sp, nodes, err := h.svc.PublicSpaceBySlug(slug)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"space": sp, "nodes": nodes})
}

// PublicSpaceByHost 条 63：按 Host / ?host= 解析自定义域名门户。
func (h *KnowledgeHandler) PublicSpaceByHost(ctx context.Context, c *app.RequestContext) {
	host := strings.TrimSpace(string(c.Query("host")))
	if host == "" {
		host = strings.TrimSpace(string(c.Request.Header.Get("X-Forwarded-Host")))
	}
	if host == "" {
		host = strings.TrimSpace(string(c.Host()))
	}
	if i := strings.IndexByte(host, ','); i >= 0 {
		host = strings.TrimSpace(host[:i])
	}
	sp, nodes, err := h.svc.PublicSpaceByHost(host)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"space": sp, "nodes": nodes})
}

// PublicSpaceNodeDoc 条 63：公开门户只读打开文档正文（slug 或 spaceId）。
func (h *KnowledgeHandler) PublicSpaceNodeDoc(ctx context.Context, c *app.RequestContext) {
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	slug := strings.TrimSpace(string(c.Param("slug")))
	if slug != "" {
		doc, err := h.svc.PublicNodeDocumentBySlug(slug, nodeID)
		if handleKnowledgeErr(c, err) {
			return
		}
		c.JSON(http.StatusOK, doc)
		return
	}
	spaceID, ok := parseID(c, "spaceId")
	if !ok {
		return
	}
	doc, err := h.svc.PublicNodeDocument(spaceID, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, doc)
}

// PublicHostNodeDoc 条 63：自定义域名门户只读正文。
func (h *KnowledgeHandler) PublicHostNodeDoc(ctx context.Context, c *app.RequestContext) {
	nodeID, ok := parseID(c, "nodeId")
	if !ok {
		return
	}
	host := strings.TrimSpace(string(c.Query("host")))
	if host == "" {
		host = strings.TrimSpace(string(c.Request.Header.Get("X-Forwarded-Host")))
	}
	if host == "" {
		host = strings.TrimSpace(string(c.Host()))
	}
	if i := strings.IndexByte(host, ','); i >= 0 {
		host = strings.TrimSpace(host[:i])
	}
	doc, err := h.svc.PublicNodeDocumentByHost(host, nodeID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, doc)
}

type replaceAttachmentBody struct {
	Path     string `json:"path"`
	Filename string `json:"filename"`
	Size     int64  `json:"size"`
	MimeType string `json:"mimeType"`
}

func (h *KnowledgeHandler) ReplaceAttachment(ctx context.Context, c *app.RequestContext) {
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
	var body replaceAttachmentBody
	if err := c.BindAndValidate(&body); err != nil || strings.TrimSpace(body.Path) == "" {
		BadRequest(c, "invalid body")
		return
	}
	node, err := h.svc.ReplaceAttachmentFile(uid, projectID, nodeID, body.Path, body.Filename, body.Size, body.MimeType)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, node)
}


func (h *KnowledgeHandler) PreviewDeleteSpace(ctx context.Context, c *app.RequestContext) {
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
	prev, err := h.svc.PreviewDeleteSpace(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, prev)
}

func (h *KnowledgeHandler) TreeChildren(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var spaceID, parentID *uuid.UUID
	if raw := strings.TrimSpace(c.Query("spaceId")); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid spaceId")
			return
		}
		spaceID = &id
	}
	if raw := strings.TrimSpace(c.Query("parentId")); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid parentId")
			return
		}
		parentID = &id
	}
	nodes, err := h.svc.TreeChildren(uid, projectID, spaceID, parentID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, nodes)
}

func (h *KnowledgeHandler) BackfillPinyin(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	n, err := h.svc.BackfillMissingPinyin(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"updated": n})
}

func (h *KnowledgeHandler) RepairDanglingRefs(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var spaceID *uuid.UUID
	if raw := strings.TrimSpace(c.Query("spaceId")); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid spaceId")
			return
		}
		spaceID = &id
	}
	n, err := h.svc.RepairDanglingReferences(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"repaired": n})
}


func (h *KnowledgeHandler) PackAttachments(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var spaceID *uuid.UUID
	if raw := strings.TrimSpace(c.Query("spaceId")); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid spaceId")
			return
		}
		spaceID = &id
	}
	tag := strings.TrimSpace(c.Query("tag"))
	raw, name, err := h.svc.PackAttachmentsZip(uid, projectID, spaceID, tag)
	if handleKnowledgeErr(c, err) {
		return
	}
	_ = h.svc.RecordAttachmentDownload(uid, projectID, nil, `{"kind":"pack","tag":"`+tag+`","name":"`+name+`"}`)
	c.Header("Content-Type", "application/zip")
	c.Header("Content-Disposition", "attachment; filename=\""+name+"\"")
	c.Data(http.StatusOK, "application/zip", raw)
}

func (h *KnowledgeHandler) PreviewOrphans(ctx context.Context, c *app.RequestContext) {
	if _, ok := h.owner(c); !ok {
		return
	}
	rep, err := h.svc.PreviewOrphanNodes()
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rep)
}

func (h *KnowledgeHandler) ListExpiredShares(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListExpiredShares(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) PurgeExpiredShares(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	n, err := h.svc.PurgeExpiredShares(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"revoked": n})
}

func (h *KnowledgeHandler) GetAttachmentHistory(ctx context.Context, c *app.RequestContext) {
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


func (h *KnowledgeHandler) RestoreAttachment(ctx context.Context, c *app.RequestContext) {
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
	var body struct {
		Index int `json:"index"`
	}
	_ = c.BindJSON(&body)
	node, err := h.svc.RestoreAttachmentVersion(uid, projectID, nodeID, body.Index)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, node)
}

func (h *KnowledgeHandler) PreviewMediaOrphans(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rep, err := h.svc.PreviewMediaOrphans(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rep)
}

func (h *KnowledgeHandler) PurgeMediaOrphans(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rep, err := h.svc.PurgeMediaOrphans(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rep)
}

func (h *KnowledgeHandler) RecordAttachmentDownload(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	var body struct {
		NodeID  string `json:"nodeId"`
		Detail  string `json:"detail"`
	}
	_ = c.BindJSON(&body)
	var nodeID *uuid.UUID
	if strings.TrimSpace(body.NodeID) != "" {
		id, err := uuid.Parse(body.NodeID)
		if err == nil {
			nodeID = &id
		}
	}
	if err := h.svc.RecordAttachmentDownload(uid, projectID, nodeID, body.Detail); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"ok": true})
}

func (h *KnowledgeHandler) ListAttachmentDownloads(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListAttachmentDownloads(uid, projectID, 50)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}


func (h *KnowledgeHandler) ListPermissionEvents(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListPermissionEvents(uid, projectID, 50)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) WatchDocument(ctx context.Context, c *app.RequestContext) {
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
	if handleKnowledgeErr(c, h.svc.WatchDocument(uid, projectID, docID)) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"watching": true})
}

func (h *KnowledgeHandler) UnwatchDocument(ctx context.Context, c *app.RequestContext) {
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
	if handleKnowledgeErr(c, h.svc.UnwatchDocument(uid, projectID, docID)) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"watching": false})
}

func (h *KnowledgeHandler) ListDocWatches(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	rows, err := h.svc.ListDocWatches(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) MySpaceRole(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	role := h.svc.SpaceRole(uid, projectID)
	c.JSON(http.StatusOK, map[string]string{"role": role})
}


// PermissionMatrix 返回内外权限对照表（静态）。
func (h *KnowledgeHandler) PermissionMatrix(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	if _, err := h.svc.ListSpaces(uid, projectID); handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"matrix": service.PermissionMatrix()})
}

// SelfCheckPermissionMatrix 对当前用户角色做一次实跑自检。
func (h *KnowledgeHandler) SelfCheckPermissionMatrix(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	role, rows, err := h.svc.SelfCheckPermissionMatrix(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, map[string]any{"role": role, "checks": rows})
}


func (h *KnowledgeHandler) GetMediaPolicy(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, ok := parseID(c, "projectId")
	if !ok {
		return
	}
	row, err := h.svc.GetMediaPolicy(uid, projectID)
	if handleKnowledgeErr(c, err) {
		return
	}
	clam := false
	if path, lookErr := exec.LookPath("clamscan"); lookErr == nil && path != "" {
		clam = true
	}
	c.JSON(http.StatusOK, map[string]any{
		"projectId":     row.ProjectID,
		"allowedExts":   row.AllowedExts,
		"virusScan":     row.VirusScan,
		"updatedAt":     row.UpdatedAt,
		"clamAvailable": clam,
	})
}

func (h *KnowledgeHandler) PutMediaPolicy(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	var body struct {
		AllowedExts string `json:"allowedExts"`
		VirusScan   *bool  `json:"virusScan"`
	}
	if err := c.BindAndValidate(&body); err != nil { BadRequest(c, "invalid body"); return }
	virusScan := true
	if body.VirusScan != nil {
		virusScan = *body.VirusScan
	}
	row, err := h.svc.PutMediaPolicy(uid, projectID, body.AllowedExts, virusScan)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) ListMediaReferenceView(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	rows, err := h.svc.ListMediaReferenceView(uid, projectID, 100)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) SearchAttachments(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	q := string(c.Query("q"))
	// 条 71：limit 与主检索默认 30 对齐；非法/缺省回落服务端 clamp。
	limit := 30
	if raw := strings.TrimSpace(string(c.Query("limit"))); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	rows, err := h.svc.SearchAttachments(uid, projectID, q, limit)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) ListUnifiedApprovals(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	rows, err := h.svc.ListUnifiedApprovals(uid, projectID)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) ListClassGrants(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	rows, err := h.svc.ListClassGrants(uid, projectID)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) PutClassGrant(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	var body struct {
		Classification string `json:"classification"`
		MinRole        string `json:"minRole"`
	}
	if err := c.BindAndValidate(&body); err != nil { BadRequest(c, "invalid body"); return }
	row, err := h.svc.PutClassGrant(uid, projectID, body.Classification, body.MinRole)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) BackupSpaceNow(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	spaceID, ok := parseID(c, "spaceId")
	if !ok { return }
	res, err := h.svc.BackupSpaceNow(uid, projectID, spaceID, "")
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, res)
}

func (h *KnowledgeHandler) ListSpaceBackups(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	spaceID, ok := parseID(c, "spaceId")
	if !ok { return }
	rows, err := h.svc.ListSpaceBackups(uid, projectID, spaceID, "", 20)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) ListKbImportJobs(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	rows, err := h.svc.ListImportJobRecords(uid, projectID, 20)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, rows)
}

func (h *KnowledgeHandler) CreateKbImportJob(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	var body struct {
		Kind   string `json:"kind"`
		Total  int    `json:"total"`
		Report any    `json:"report"`
	}
	if err := c.BindAndValidate(&body); err != nil { BadRequest(c, "invalid body"); return }
	row, err := h.svc.CreateImportJobRecord(uid, projectID, body.Kind, body.Total, body.Report)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) ResumeKbImportJob(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	jobID, ok := parseID(c, "jobId")
	if !ok { return }
	row, err := h.svc.ResumeImportJob(ctx, uid, projectID, jobID)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) CancelKbImportJob(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	jobID, ok := parseID(c, "jobId")
	if !ok { return }
	row, err := h.svc.CancelImportJobRecord(uid, projectID, jobID)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, row)
}


func (h *KnowledgeHandler) UpdateKbImportJob(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok { return }
	projectID, ok := parseID(c, "projectId")
	if !ok { return }
	jobID, ok := parseID(c, "jobId")
	if !ok { return }
	var body struct {
		Status string `json:"status"`
		Done   *int   `json:"done"`
		Failed *int   `json:"failed"`
		Report any    `json:"report"`
	}
	if err := c.BindAndValidate(&body); err != nil { BadRequest(c, "invalid body"); return }
	done, failed := -1, -1
	if body.Done != nil { done = *body.Done }
	if body.Failed != nil { failed = *body.Failed }
	row, err := h.svc.UpdateImportJobRecord(uid, projectID, jobID, body.Status, done, failed, body.Report)
	if handleKnowledgeErr(c, err) { return }
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) GetBackupSchedule(ctx context.Context, c *app.RequestContext) {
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
	row, err := h.svc.GetBackupSchedule(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) PutBackupSchedule(ctx context.Context, c *app.RequestContext) {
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
	var body struct {
		Enabled       bool `json:"enabled"`
		IntervalHours int  `json:"intervalHours"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.PutBackupSchedule(uid, projectID, spaceID, body.Enabled, body.IntervalHours)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) GetTreePrefs(ctx context.Context, c *app.RequestContext) {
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
	row, err := h.svc.GetTreePrefs(uid, projectID, spaceID)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *KnowledgeHandler) PutTreePrefs(ctx context.Context, c *app.RequestContext) {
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
	var body struct {
		CollapsedJSON string `json:"collapsedJson"`
		// SortMode / MixedOrder 是目录排序偏好（清单 007）。可选：传空则保持原值。
		SortMode   string `json:"sortMode"`
		MixedOrder *bool  `json:"mixedOrder"`
	}
	if err := c.BindAndValidate(&body); err != nil {
		BadRequest(c, "invalid body")
		return
	}
	row, err := h.svc.PutTreePrefs(uid, projectID, spaceID, body.CollapsedJSON, body.SortMode, body.MixedOrder)
	if handleKnowledgeErr(c, err) {
		return
	}
	c.JSON(http.StatusOK, row)
}

type suggestionDecideBody struct {
	Mode         string `json:"mode"`
	SuggestionID string `json:"suggestionId"`
}

// DecideDocSuggestions 条 89：审阅队列里对文档建议修订执行 accept / reject。
// suggestionId 为空处理全部；非空则只处理该条。
func (h *KnowledgeHandler) DecideDocSuggestions(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	projectID, docID, ok := h.docParam(c)
	if !ok {
		return
	}
	var body suggestionDecideBody
	if err := c.BindAndValidate(&body); err != nil || body.Mode == "" {
		BadRequest(c, "mode is required")
		return
	}
	html, n, err := h.svc.DecideDocSuggestions(uid, projectID, docID, body.Mode, body.SuggestionID)
	if errors.Is(err, service.ErrBlockPermission) || errors.Is(err, service.ErrCollabReadOnly) {
		Forbidden(c, "文档中有只读锁定的块，不能接受或拒绝修订")
		return
	}
	if handleKnowledgeErr(c, err) {
		return
	}
	remaining := len(service.ListSuggestionIDsInHTML(html))
	// 无 id 的整篇标记也算：用 open mark 计数兜底。
	if remaining == 0 && strings.Contains(html, `data-suggestion="`) {
		remaining = strings.Count(html, `data-suggestion="`)
	}
	resp := map[string]any{"html": html, "decided": n, "remaining": remaining, "mode": body.Mode}
	if body.SuggestionID != "" {
		resp["suggestionId"] = body.SuggestionID
	}
	c.JSON(http.StatusOK, resp)
}
