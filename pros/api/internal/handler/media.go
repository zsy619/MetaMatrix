package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"

	"metamatrix/api/internal/media"
	"metamatrix/api/internal/middleware"

	"github.com/cloudwego/hertz/pkg/app"
	"github.com/google/uuid"
)

type MediaHandler struct {
	svc *media.Service
}

func NewMediaHandler(svc *media.Service) *MediaHandler {
	return &MediaHandler{svc: svc}
}

func (h *MediaHandler) owner(c *app.RequestContext) (uuid.UUID, bool) {
	uid, ok := middleware.UserIDFromCtx(c)
	if !ok {
		Unauthorized(c, "unauthorized")
	}
	return uid, ok
}

type checkBody struct {
	SHA256    string `json:"sha256"`
	MediaType string `json:"mediaType"`
	// UserID is accepted by the decoder and ignored. Identity comes from the token.
	UserID string `json:"userId"`
}

func (h *MediaHandler) Check(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	var body checkBody
	if err := c.BindJSON(&body); err != nil {
		BadRequest(c, "invalid json")
		return
	}
	out, err := h.svc.Check(ctx, uid, media.CheckInput{SHA256: body.SHA256, MediaType: body.MediaType})
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

type prepareChunkBody struct {
	OriginalName string `json:"originalName"`
	MediaType    string `json:"mediaType"`
	MimeType     string `json:"mimeType"`
	CategoryID   string `json:"categoryId"`
	ProjectID    string `json:"projectId"`
	SizeBytes    int64  `json:"sizeBytes"`
	PartSize     int64  `json:"partSize"`
	UserID       string `json:"userId"`
}

func (h *MediaHandler) PrepareChunk(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	var body prepareChunkBody
	if err := c.BindJSON(&body); err != nil {
		BadRequest(c, "invalid json")
		return
	}
	out, err := h.svc.PrepareChunk(ctx, uid, media.PrepareInput{
		OriginalName: body.OriginalName,
		MediaType:    body.MediaType,
		MimeType:     body.MimeType,
		CategoryID:   body.CategoryID,
		ProjectID:    firstNonEmpty(body.ProjectID, string(c.Query("projectId"))),
		SizeBytes:    body.SizeBytes,
		PartSize:     body.PartSize,
	})
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, out)
}

func (h *MediaHandler) ChunkStatus(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	out, err := h.svc.ChunkStatus(ctx, uid, c.Param("id"))
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

func (h *MediaHandler) PutChunk(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	index, err := strconv.Atoi(strings.TrimSpace(string(c.Query("index"))))
	if err != nil {
		BadRequest(c, "invalid index")
		return
	}
	out, err := h.svc.PutChunk(ctx, uid, c.Param("id"), index, requestBody(c))
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

func (h *MediaHandler) FinishChunk(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	view, err := h.svc.FinishChunk(ctx, uid, c.Param("id"))
	if err != nil {
		h.fail(c, err)
		return
	}
	status := http.StatusOK
	if view.Created {
		status = http.StatusCreated
	}
	c.JSON(status, view)
}

func (h *MediaHandler) Upload(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	fh, err := c.FormFile("file")
	if err != nil {
		BadRequest(c, "file is required")
		return
	}
	// 系统统一的附件上传上限：100MB（与前端一致）。
	if fh.Size > media.MaxAttachmentUploadBytes {
		BadRequest(c, media.ErrAttachmentTooLarge.Error())
		return
	}
	f, err := fh.Open()
	if err != nil {
		Internal(c, "open upload failed")
		return
	}
	defer f.Close()
	// Form field userId is intentionally unread.
	view, err := h.svc.Save(ctx, uid, media.SaveInput{
		OriginalName: fh.Filename,
		MediaType:    string(c.PostForm("mediaType")),
		MimeType:     fh.Header.Get("Content-Type"),
		CategoryID:   string(c.PostForm("categoryId")),
		ProjectID:    firstNonEmpty(string(c.PostForm("projectId")), string(c.Query("projectId"))),
		Body:         f,
	})
	if err != nil {
		h.fail(c, err)
		return
	}
	view.Warning = media.UploadSizeWarning(fh.Size, media.MaxUploadBytes)
	status := http.StatusOK
	if view.Created {
		status = http.StatusCreated
	}
	c.JSON(status, view)
}

func (h *MediaHandler) List(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	filter := media.ListFilter{
		MediaType: strings.TrimSpace(string(c.Query("type"))),
		Limit:     atoiDefault(string(c.Query("limit")), 20),
		Offset:    atoiDefault(string(c.Query("offset")), 0),
	}
	if raw := strings.TrimSpace(string(c.Query("categoryId"))); raw != "" {
		id, err := uuid.Parse(raw)
		if err != nil {
			BadRequest(c, "invalid categoryId")
			return
		}
		filter.CategoryID = &id
	}
	out, err := h.svc.List(ctx, uid, filter)
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

func (h *MediaHandler) Get(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	if strings.TrimSpace(string(c.Query("sig"))) != "" {
		h.read(ctx, c, uid, id)
		return
	}
	view, err := h.svc.Get(ctx, uid, id)
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, view)
}

func (h *MediaHandler) read(ctx context.Context, c *app.RequestContext, uid, id uuid.UUID) {
	opened, err := h.svc.Open(ctx, uid, id, string(c.Query("exp")), string(c.Query("sig")), string(c.GetHeader("Range")))
	if err != nil {
		h.fail(c, err)
		return
	}
	defer opened.Body.Close()
	status := http.StatusOK
	c.Header("Accept-Ranges", "bytes")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Cache-Control", "private, no-store")
	// 只有白名单类型才内联：素材的 MimeType 来自上传时的 multipart 头（可控），
	// 直接内联 text/html 就是在素材域名下开一个 XSS 入口。
	switch {
	case media.InlineSafe(opened.Mime):
		c.Header("Content-Type", opened.Mime)
	case media.NeedsSandbox(opened.Mime):
		c.Header("Content-Type", opened.Mime)
		c.Header("Content-Security-Policy", media.SandboxCSP)
	default:
		c.Header("Content-Type", "application/octet-stream")
		c.Header("Content-Disposition", `attachment; filename="`+sanitizeFileName(opened.Name)+`"`)
	}
	if opened.Partial {
		status = http.StatusPartialContent
		c.Header("Content-Range", opened.Range.ContentRange(opened.Size))
	}
	c.Header("Content-Length", strconv.FormatInt(opened.Range.Length(), 10))
	c.Status(status)
	_, _ = io.Copy(c, opened.Body)
}

func (h *MediaHandler) Delete(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	if err := h.svc.Delete(ctx, uid, id); err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"deleted": true})
}

type refBody struct {
	RefType      string `json:"refType"`
	RefID        string `json:"refId"`
	InsertedPath string `json:"insertedPath"`
	UserID       string `json:"userId"`
}

func (h *MediaHandler) AddReference(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var body refBody
	if err := c.BindJSON(&body); err != nil {
		BadRequest(c, "invalid json")
		return
	}
	ref, err := h.svc.AddReference(ctx, uid, id, media.RefInput{RefType: body.RefType, RefID: body.RefID})
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, ref)
}

func (h *MediaHandler) DeleteReference(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	rid, ok := parseID(c, "rid")
	if !ok {
		return
	}
	if err := h.svc.DeleteReference(ctx, uid, id, rid); err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"deleted": true})
}

func (h *MediaHandler) SyncFeishu(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	if err := h.svc.SyncFeishu(ctx, uid, id); err != nil && !errors.Is(err, media.ErrNotFound) {
		// A failed remote call still leaves the local file. Surface the status.
		if view, gerr := h.svc.Get(ctx, uid, id); gerr == nil {
			c.JSON(http.StatusOK, view)
			return
		}
	}
	view, err := h.svc.Get(ctx, uid, id)
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, view)
}

type categoryBody struct {
	Name      string  `json:"name"`
	ParentID  *string `json:"parentId"`
	SortOrder *int    `json:"sortOrder"`
	UserID    string  `json:"userId"`
}

func (h *MediaHandler) ListCategories(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	rows, err := h.svc.ListCategories(ctx, uid)
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]interface{}{"items": rows})
}

func (h *MediaHandler) CreateCategory(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	var body categoryBody
	if err := c.BindJSON(&body); err != nil {
		BadRequest(c, "invalid json")
		return
	}
	parent, err := parseOptionalUUID(body.ParentID)
	if err != nil {
		BadRequest(c, "invalid parentId")
		return
	}
	sort := 0
	if body.SortOrder != nil {
		sort = *body.SortOrder
	}
	row, err := h.svc.CreateCategory(ctx, uid, body.Name, parent, sort)
	if err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, row)
}

func (h *MediaHandler) UpdateCategory(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	var raw map[string]json.RawMessage
	if err := c.BindJSON(&raw); err != nil {
		BadRequest(c, "invalid json")
		return
	}
	var name *string
	if v, ok := raw["name"]; ok {
		var s string
		if err := json.Unmarshal(v, &s); err != nil {
			BadRequest(c, "invalid name")
			return
		}
		name = &s
	}
	var parent *uuid.UUID
	parentSet := false
	if v, ok := raw["parentId"]; ok {
		parentSet = true
		if string(v) != "null" {
			var s string
			if err := json.Unmarshal(v, &s); err != nil {
				BadRequest(c, "invalid parentId")
				return
			}
			id, err := uuid.Parse(s)
			if err != nil {
				BadRequest(c, "invalid parentId")
				return
			}
			parent = &id
		}
	}
	var sort *int
	if v, ok := raw["sortOrder"]; ok {
		var n int
		if err := json.Unmarshal(v, &n); err != nil {
			BadRequest(c, "invalid sortOrder")
			return
		}
		sort = &n
	}
	if err := h.svc.UpdateCategory(ctx, uid, id, name, parent, parentSet, sort); err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"updated": true})
}

func (h *MediaHandler) DeleteCategory(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	if err := h.svc.DeleteCategory(ctx, uid, id); err != nil {
		h.fail(c, err)
		return
	}
	c.JSON(http.StatusOK, map[string]bool{"deleted": true})
}

func (h *MediaHandler) fail(c *app.RequestContext, err error) {
	switch {
	case errors.Is(err, media.ErrNotFound):
		NotFound(c, "media not found")
	case errors.Is(err, media.ErrReferenced):
		Conflict(c, "referenced media cannot be deleted", nil)
	case errors.Is(err, media.ErrCategoryNotEmpty):
		Conflict(c, "category still has assets or child categories", nil)
	case errors.Is(err, media.ErrSignature):
		Forbidden(c, "invalid or expired media signature")
	case errors.Is(err, media.ErrBadRange):
		c.Header("Content-Range", "bytes */0")
		Fail(c, http.StatusRequestedRangeNotSatisfiable, "bad range", "bad_range")
	case errors.Is(err, media.ErrChunkIncomplete):
		Conflict(c, "upload is missing parts", nil)
	case errors.Is(err, media.ErrContentBlocked):
		BadRequest(c, "文件内容是可执行程序或脚本，已拒绝上传")
	case errors.Is(err, media.ErrContentMismatch):
		BadRequest(c, "文件内容与声明的类型不一致，请确认文件没有损坏或被改名")
	case errors.Is(err, media.ErrAttachmentTooLarge):
		BadRequest(c, err.Error())
	case errors.Is(err, media.ErrBadMediaType), errors.Is(err, media.ErrTooLarge), errors.Is(err, media.ErrPathEscape), errors.Is(err, media.ErrCategoryCycle), errors.Is(err, media.ErrExtensionBlocked):
		BadRequest(c, err.Error())
	default:
		// 对外只给统一结构，内部留日志，方便定位素材 / 预览类失败原因。
		log.Printf("media request failed: %v", err)
		Internal(c, "media request failed")
	}
}

// Hertz buffers a normal request into Body() and BodyStream() then returns a
// non-nil empty reader. Only a real stream should be read from BodyStream.
func requestBody(c *app.RequestContext) io.Reader {
	if c.Request.IsBodyStream() {
		return c.Request.BodyStream()
	}
	return bytes.NewReader(c.Request.Body())
}

func atoiDefault(raw string, fallback int) int {
	n, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil {
		return fallback
	}
	return n
}

func parseOptionalUUID(raw *string) (*uuid.UUID, error) {
	if raw == nil || strings.TrimSpace(*raw) == "" {
		return nil, nil
	}
	id, err := uuid.Parse(strings.TrimSpace(*raw))
	if err != nil {
		return nil, err
	}
	return &id, nil
}

// OfficePreview 把办公文档转成 PDF 返回，用于 1:1 在线预览。
//
// - 源文件是 PDF：直接返回原件。
// - 源文件是 docx / xlsx / pptx 等：服务端用 LibreOffice 转成 PDF。
// - 服务器没装转换器：501 + office_preview_unavailable，前端回落到简化预览。
func (h *MediaHandler) OfficePreview(ctx context.Context, c *app.RequestContext) {
	uid, ok := h.owner(c)
	if !ok {
		return
	}
	id, ok := parseID(c, "id")
	if !ok {
		return
	}
	out, err := h.svc.OfficePreview(ctx, uid, id)
	if err != nil {
		switch {
		case errors.Is(err, media.ErrOfficeConverterMissing):
			c.JSON(http.StatusNotImplemented, map[string]string{
				"code":    "office_preview_unavailable",
				"message": "服务器未开启 Office 1:1 转换，请使用简化预览",
			})
		case errors.Is(err, media.ErrOfficeUnsupported):
			c.JSON(http.StatusUnsupportedMediaType, map[string]string{
				"code":    "office_preview_unsupported",
				"message": "该文件类型不支持 Office 预览",
			})
		case errors.Is(err, media.ErrOfficeConvertFailed):
			// 文档本身有问题（损坏、包结构异常）：前端回落到浏览器解析，
			// 不要让前端看到一个 500 错误页。
			c.JSON(http.StatusNotImplemented, map[string]string{
				"code":    "office_preview_failed",
				"message": "文档转换失败，已回落到浏览器解析",
			})
		default:
			h.fail(c, err)
		}
		return
	}
	defer out.Body.Close()
	c.Header("Content-Type", "application/pdf")
	c.Header("Content-Disposition", `inline; filename="`+sanitizeFileName(out.FileName)+`"`)
	c.Header("Content-Length", strconv.FormatInt(out.Size, 10))
	c.Header("Cache-Control", "private, max-age=600")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Status(http.StatusOK)
	_, _ = io.Copy(c, out.Body)
}

// sanitizeFileName 清掉会破坏 Content-Disposition 的字符。
func sanitizeFileName(name string) string {
	cleaned := strings.Map(func(r rune) rune {
		switch r {
		case '"', '\\', '\r', '\n':
			return '_'
		}
		if r < 0x20 {
			return -1
		}
		return r
	}, name)
	if cleaned == "" {
		return "preview.pdf"
	}
	return cleaned
}


func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}
