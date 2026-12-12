package media

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

var allowedTypes = map[string]bool{"image": true, "audio": true, "video": true, "file": true}

// Service owns hashing, isolation, and signing. userID is always an argument
// supplied by the authenticated handler.
type Service struct {
	Store Store
	// Blobs 是附件对象存储。空则回退本地磁盘（Root）。
	Blobs   BlobBackend
	Root    string
	Secret  string
	Feishu  FeishuCreds
	Now     func() time.Time
	SyncNow bool // tests run Feishu inline; production schedules it
	// OfficeSoffice 指定 LibreOffice 的 soffice 可执行文件；留空则从 PATH 找。
	// 找不到时 Office 预览返回 ErrOfficeConverterMissing，前端回落到简化预览。
	OfficeSoffice string
}

func (s *Service) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

type CheckInput struct {
	SHA256    string
	MediaType string
}

type CheckResult struct {
	Exists       bool   `json:"exists"`
	ID           string `json:"id,omitempty"`
	InsertedPath string `json:"insertedPath,omitempty"`
	SHA256       string `json:"sha256"`
}

func (s *Service) Check(ctx context.Context, userID uuid.UUID, in CheckInput) (CheckResult, error) {
	sha, err := normalizeSHA(in.SHA256)
	if err != nil {
		return CheckResult{}, err
	}
	row, err := s.Store.FindByHash(ctx, userID, sha)
	if err == ErrNotFound {
		return CheckResult{Exists: false, SHA256: sha}, nil
	}
	if err != nil {
		return CheckResult{}, err
	}
	return CheckResult{Exists: true, ID: row.ID.String(), InsertedPath: StablePath(row.ID.String()), SHA256: row.SHA256}, nil
}

type SaveInput struct {
	OriginalName string
	MediaType    string
	MimeType     string
	CategoryID   string
	// ProjectID 非空时按该项目白名单校验扩展名。
	ProjectID    string
	Body         io.Reader
}

type AssetView struct {
	ID               string    `json:"id"`
	MediaType        string    `json:"mediaType"`
	OriginalName     string    `json:"originalName"`
	MimeType         string    `json:"mimeType"`
	SizeBytes        int64     `json:"sizeBytes"`
	SHA256           string    `json:"sha256"`
	CategoryID       string    `json:"categoryId,omitempty"`
	Status           string    `json:"status"`
	FeishuMediaToken string    `json:"feishuMediaToken,omitempty"`
	FeishuParentType string    `json:"feishuParentType,omitempty"`
	FeishuParentNode string    `json:"feishuParentNode,omitempty"`
	FeishuSyncStatus string    `json:"feishuSyncStatus"`
	InsertedPath     string    `json:"insertedPath"`
	PreviewURL       string    `json:"previewUrl"`
	Created          bool      `json:"created"`
	CreatedAt        time.Time `json:"createdAt"`
	// Warning 在文件接近单文件上限时提醒，不阻止这次上传。
	Warning string `json:"warning,omitempty"`
}

// UploadSizeWarning 在文件达到上限的八成时给出提醒。超过上限的拒绝由写入层负责。
func UploadSizeWarning(size, limit int64) string {
	if size <= 0 || limit <= 0 || size > limit {
		return ""
	}
	if size*10 >= limit*8 {
		return "这份文件已经接近单文件上限"
	}
	return ""
}

func (s *Service) Save(ctx context.Context, userID uuid.UUID, in SaveInput) (AssetView, error) {
	mediaType, err := normalizeType(in.MediaType, in.MimeType, in.OriginalName)
	if err != nil {
		return AssetView{}, err
	}
	var categoryID *uuid.UUID
	if strings.TrimSpace(in.CategoryID) != "" {
		id, err := uuid.Parse(in.CategoryID)
		if err != nil {
			return AssetView{}, err
		}
		cats, err := s.Store.ListCategories(ctx, userID)
		if err != nil {
			return AssetView{}, err
		}
		owned := false
		for _, c := range cats {
			if c.ID == id {
				owned = true
				break
			}
		}
		if !owned {
			return AssetView{}, ErrNotFound
		}
		categoryID = &id
	}
	ext := SanitizeExt(in.OriginalName)
	// 危险扩展名拦截（共享方案 §15.4 安全验收：上传文件必须进行类型限制）。
	// 媒体分类只区分 image/audio/video/file，这里再补一层「可执行脚本」黑名单。
	if err := CheckExtensionAllowedForProject(in.ProjectID, ext); err != nil {
		return AssetView{}, err
	}
	// 扩展名黑名单挡不住「改名的可执行文件」和「声明成 text/html 的假图片」：
	// 读取侧会用存储的 MimeType 内联返回，声明什么就按什么渲染。
	// 这里读文件头做一次内容校验，并把头部字节原样接回去，不影响写盘与哈希。
	head, body, err := SniffHead(in.Body)
	if err != nil {
		return AssetView{}, err
	}
	if err := VerifyContent(head, ext, mediaType, in.MimeType); err != nil {
		return AssetView{}, err
	}
	if ProjectVirusScanEnabled(in.ProjectID) {
		if err := ScanUploadBytes(in.OriginalName, head, nil); err != nil {
			return AssetView{}, err
		}
	}
	rel, sha, size, err := s.writeHashed(userID.String(), mediaType, ext, body)
	if err != nil {
		return AssetView{}, err
	}
	plan := PlanFeishu(mediaType, size, s.Feishu)
	mimeType := strings.TrimSpace(in.MimeType)
	if mimeType == "" {
		mimeType = mime.TypeByExtension("." + ext)
	}
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}
	// 声明的 MIME 来自 multipart 头（可控）：给真 PNG 声明 text/html 就能让
	// 读取侧按 HTML 内联渲染。这里按文件头纠正危险类型。
	mimeType = CorrectMime(mimeType, head)
	asset := &model.MediaAsset{
		ID:               uuid.New(),
		UserID:           userID,
		CategoryID:       categoryID,
		MediaType:        mediaType,
		OriginalName:     cleanName(in.OriginalName),
		StoragePath:      rel,
		StorageDisk:      s.blobs().Name(),
		MimeType:         mimeType,
		SizeBytes:        size,
		SHA256:           sha,
		FeishuParentType: plan.ParentType,
		FeishuParentNode: plan.ParentNode,
		FeishuSyncStatus: plan.Status,
		Status:           "ready",
		CreatedAt:        s.now(),
	}
	created, err := s.Store.InsertOrGet(ctx, asset)
	if err != nil {
		return AssetView{}, err
	}
	if created && plan.Mode != "skip" {
		if s.SyncNow {
			_ = s.SyncFeishu(ctx, userID, asset.ID)
			reloaded, gerr := s.Store.Get(ctx, userID, asset.ID)
			if gerr == nil {
				asset = reloaded
			}
		} else {
			go func(uid, id uuid.UUID) {
				_ = s.SyncFeishu(context.Background(), uid, id)
			}(userID, asset.ID)
		}
	}
	return s.view(asset, created), nil
}

func (s *Service) SyncFeishu(ctx context.Context, userID, id uuid.UUID) error {
	row, err := s.Store.Get(ctx, userID, id)
	if err != nil {
		return err
	}
	plan := PlanFeishu(row.MediaType, row.SizeBytes, s.Feishu)
	if plan.Mode == "skip" {
		return s.Store.UpdateFeishu(ctx, userID, id, "", "", "", FeishuStatusNotConfigured)
	}
	f, _, err := s.openBlob(ctx, row.StorageDisk, row.StoragePath)
	if err != nil {
		_ = s.Store.UpdateFeishu(ctx, userID, id, "", plan.ParentType, plan.ParentNode, FeishuStatusFailed)
		return err
	}
	defer f.Close()
	body, err := io.ReadAll(io.LimitReader(f, MaxUploadBytes))
	if err != nil {
		_ = s.Store.UpdateFeishu(ctx, userID, id, "", plan.ParentType, plan.ParentNode, FeishuStatusFailed)
		return err
	}
	token, err := (FeishuClient{Creds: s.Feishu}).Upload(ctx, plan, row.OriginalName, row.MimeType, body)
	if err != nil {
		_ = s.Store.UpdateFeishu(ctx, userID, id, "", plan.ParentType, plan.ParentNode, FeishuStatusFailed)
		return err
	}
	return s.Store.UpdateFeishu(ctx, userID, id, token, plan.ParentType, plan.ParentNode, FeishuStatusSynced)
}

func (s *Service) Get(ctx context.Context, userID, id uuid.UUID) (AssetView, error) {
	row, err := s.Store.Get(ctx, userID, id)
	if err != nil {
		return AssetView{}, err
	}
	return s.view(row, false), nil
}

type ListResult struct {
	Items  []AssetView `json:"items"`
	Total  int64       `json:"total"`
	Limit  int         `json:"limit"`
	Offset int         `json:"offset"`
}

func (s *Service) List(ctx context.Context, userID uuid.UUID, filter ListFilter) (ListResult, error) {
	if filter.MediaType != "" {
		if _, err := normalizeType(filter.MediaType, "", ""); err != nil {
			return ListResult{}, err
		}
	}
	if filter.Limit <= 0 {
		filter.Limit = 20
	}
	if filter.Limit > 100 {
		filter.Limit = 100
	}
	if filter.Offset < 0 {
		filter.Offset = 0
	}
	rows, total, err := s.Store.List(ctx, userID, filter)
	if err != nil {
		return ListResult{}, err
	}
	items := make([]AssetView, 0, len(rows))
	for i := range rows {
		items = append(items, s.view(&rows[i], false))
	}
	return ListResult{Items: items, Total: total, Limit: filter.Limit, Offset: filter.Offset}, nil
}

func (s *Service) Delete(ctx context.Context, userID, id uuid.UUID) error {
	row, err := s.Store.Get(ctx, userID, id)
	if err != nil {
		return err
	}
	if err := s.Store.DeleteAsset(ctx, userID, id); err != nil {
		return err
	}
	return s.removeBlob(ctx, row.StorageDisk, row.StoragePath)
}

type ReadResult struct {
	Mime    string
	Name    string
	Size    int64
	Range   ByteRange
	Partial bool
	Body    io.ReadCloser
}

// OpenOwned 供知识库等可信内部调用：已鉴权到具体用户后直接打开对象，不验下载签名。
func (s *Service) OpenOwned(ctx context.Context, userID, id uuid.UUID) (ReadResult, error) {
	row, err := s.Store.Get(ctx, userID, id)
	if err != nil {
		return ReadResult{}, err
	}
	f, size, err := s.openBlob(ctx, row.StorageDisk, row.StoragePath)
	if err != nil {
		return ReadResult{}, err
	}
	return ReadResult{Mime: row.MimeType, Name: row.OriginalName, Size: size, Body: f}, nil
}

func (s *Service) Open(ctx context.Context, userID, id uuid.UUID, expRaw, sig, rangeHeader string) (ReadResult, error) {
	if err := Verify(s.Secret, userID.String(), id.String(), expRaw, sig, s.now()); err != nil {
		return ReadResult{}, err
	}
	row, err := s.Store.Get(ctx, userID, id)
	if err != nil {
		return ReadResult{}, err
	}
	f, size, err := s.openBlob(ctx, row.StorageDisk, row.StoragePath)
	if err != nil {
		return ReadResult{}, err
	}
	br, partial, err := ParseRange(rangeHeader, size)
	if err != nil {
		f.Close()
		return ReadResult{}, err
	}
	body, err := seekOrSkip(f, br.Start)
	if err != nil {
		f.Close()
		return ReadResult{}, err
	}
	return ReadResult{
		Mime:    row.MimeType,
		Name:    row.OriginalName,
		Size:    size,
		Range:   br,
		Partial: partial,
		Body:    &limitedBody{r: body, remain: br.Length()},
	}, nil
}

func seekOrSkip(r io.ReadCloser, start int64) (io.ReadCloser, error) {
	if start <= 0 {
		return r, nil
	}
	if s, ok := r.(io.Seeker); ok {
		if _, err := s.Seek(start, io.SeekStart); err != nil {
			return r, err
		}
		return r, nil
	}
	if _, err := io.CopyN(io.Discard, r, start); err != nil {
		return r, err
	}
	return r, nil
}

// limitedBody 不把底层类型嵌入进来，避免 WriteTo 绕过 remain 限制。
type limitedBody struct {
	r      io.ReadCloser
	remain int64
}

func (l *limitedBody) Read(p []byte) (int, error) {
	if l.remain <= 0 {
		return 0, io.EOF
	}
	if int64(len(p)) > l.remain {
		p = p[:l.remain]
	}
	n, err := l.r.Read(p)
	l.remain -= int64(n)
	return n, err
}

func (l *limitedBody) Close() error { return l.r.Close() }

type RefInput struct {
	RefType string
	RefID   string
}

func (s *Service) AddReference(ctx context.Context, userID, assetID uuid.UUID, in RefInput) (*model.MediaReference, error) {
	refType := strings.TrimSpace(in.RefType)
	if refType != "document" && refType != "chart" && refType != "other" {
		return nil, ErrBadMediaType
	}
	refID := strings.TrimSpace(in.RefID)
	if refID == "" || len(refID) > 128 || strings.Contains(refID, "..") {
		return nil, ErrBadMediaType
	}
	ref := &model.MediaReference{
		ID:           uuid.New(),
		UserID:       userID,
		AssetID:      assetID,
		RefType:      refType,
		RefID:        refID,
		InsertedPath: StablePath(assetID.String()),
		CreatedAt:    s.now(),
	}
	if err := s.Store.AddReference(ctx, ref); err != nil {
		return nil, err
	}
	return ref, nil
}

func (s *Service) DeleteReference(ctx context.Context, userID, assetID, refID uuid.UUID) error {
	return s.Store.DeleteReference(ctx, userID, assetID, refID)
}

func (s *Service) ListCategories(ctx context.Context, userID uuid.UUID) ([]model.MediaCategory, error) {
	return s.Store.ListCategories(ctx, userID)
}

func (s *Service) CreateCategory(ctx context.Context, userID uuid.UUID, name string, parentID *uuid.UUID, sort int) (*model.MediaCategory, error) {
	name = strings.TrimSpace(name)
	if name == "" || utf8.RuneCountInString(name) > 128 {
		return nil, ErrBadMediaType
	}
	cat := &model.MediaCategory{
		ID:        uuid.New(),
		UserID:    userID,
		Name:      name,
		ParentID:  parentID,
		SortOrder: sort,
		CreatedAt: s.now(),
	}
	if err := s.Store.CreateCategory(ctx, cat); err != nil {
		return nil, err
	}
	return cat, nil
}

func (s *Service) UpdateCategory(ctx context.Context, userID, id uuid.UUID, name *string, parentID *uuid.UUID, parentSet bool, sort *int) error {
	if name != nil {
		trimmed := strings.TrimSpace(*name)
		if trimmed == "" || utf8.RuneCountInString(trimmed) > 128 {
			return ErrBadMediaType
		}
		name = &trimmed
	}
	return s.Store.UpdateCategory(ctx, userID, id, name, parentID, parentSet, sort)
}

func (s *Service) DeleteCategory(ctx context.Context, userID, id uuid.UUID) error {
	return s.Store.DeleteCategory(ctx, userID, id)
}

func (s *Service) view(row *model.MediaAsset, created bool) AssetView {
	preview, _ := SignedPath(s.Secret, row.UserID.String(), row.ID.String(), s.now())
	cat := ""
	if row.CategoryID != nil {
		cat = row.CategoryID.String()
	}
	return AssetView{
		ID:               row.ID.String(),
		MediaType:        row.MediaType,
		OriginalName:     row.OriginalName,
		MimeType:         row.MimeType,
		SizeBytes:        row.SizeBytes,
		SHA256:           row.SHA256,
		CategoryID:       cat,
		Status:           row.Status,
		FeishuMediaToken: row.FeishuMediaToken,
		FeishuParentType: row.FeishuParentType,
		FeishuParentNode: row.FeishuParentNode,
		FeishuSyncStatus: row.FeishuSyncStatus,
		InsertedPath:     StablePath(row.ID.String()),
		PreviewURL:       preview,
		Created:          created,
		CreatedAt:        row.CreatedAt,
	}
}

func normalizeSHA(raw string) (string, error) {
	sha := strings.ToLower(strings.TrimSpace(raw))
	if len(sha) != 64 {
		return "", ErrBadMediaType
	}
	if _, err := hex.DecodeString(sha); err != nil {
		return "", ErrBadMediaType
	}
	return sha, nil
}

func normalizeType(explicit, mimeType, name string) (string, error) {
	t := strings.ToLower(strings.TrimSpace(explicit))
	if t == "" {
		mt := strings.ToLower(mimeType)
		switch {
		case strings.HasPrefix(mt, "image/"):
			t = "image"
		case strings.HasPrefix(mt, "audio/"):
			t = "audio"
		case strings.HasPrefix(mt, "video/"):
			t = "video"
		default:
			ext := SanitizeExt(name)
			switch ext {
			case "png", "jpg", "jpeg", "gif", "webp", "bmp":
				t = "image"
			case "mp3", "wav", "m4a", "aac", "flac", "ogg":
				t = "audio"
			case "mp4", "webm", "mov", "m4v":
				t = "video"
			default:
				t = "file"
			}
		}
	}
	if !allowedTypes[t] {
		return "", ErrBadMediaType
	}
	return t, nil
}

func cleanName(name string) string {
	base := filepath.Base(strings.ReplaceAll(name, "\\", "/"))
	base = strings.TrimSpace(base)
	if base == "" || base == "." || base == ".." {
		return "file"
	}
	if utf8.RuneCountInString(base) > 255 {
		rs := []rune(base)
		base = string(rs[:255])
	}
	return base
}


var (
	mediaAllowMu       sync.RWMutex
	mediaAllowlist     map[string]bool            // 全局兜底（兼容旧调用）
	projectAllowlists  map[string]map[string]bool // projectID -> ext set；优先于全局
	projectVirusScanOff map[string]bool            // projectID -> 跳过病毒扫描
)

func normalizeExtList(exts []string) map[string]bool {
	if len(exts) == 0 {
		return nil
	}
	out := map[string]bool{}
	for _, e := range exts {
		e = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(e), "."))
		if e != "" {
			out[e] = true
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// SetAllowlist 设置全局扩展名白名单；空=仅黑名单模式。
func SetAllowlist(exts []string) {
	mediaAllowMu.Lock()
	defer mediaAllowMu.Unlock()
	mediaAllowlist = normalizeExtList(exts)
}

// SetProjectAllowlist 设置某项目的白名单；空切片=该项目关闭白名单。
func SetProjectAllowlist(projectID string, exts []string) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return
	}
	mediaAllowMu.Lock()
	defer mediaAllowMu.Unlock()
	if projectAllowlists == nil {
		projectAllowlists = map[string]map[string]bool{}
	}
	list := normalizeExtList(exts)
	if list == nil {
		delete(projectAllowlists, projectID)
		return
	}
	projectAllowlists[projectID] = list
}

// SetProjectVirusScan 控制项目是否在上传时跑 ScanUploadBytes；enabled=false 时跳过。
func SetProjectVirusScan(projectID string, enabled bool) {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return
	}
	mediaAllowMu.Lock()
	defer mediaAllowMu.Unlock()
	if projectVirusScanOff == nil {
		projectVirusScanOff = map[string]bool{}
	}
	if enabled {
		delete(projectVirusScanOff, projectID)
		return
	}
	projectVirusScanOff[projectID] = true
}

// ProjectVirusScanEnabled 默认 true；显式关闭的项目返回 false。
func ProjectVirusScanEnabled(projectID string) bool {
	projectID = strings.TrimSpace(projectID)
	if projectID == "" {
		return true
	}
	mediaAllowMu.RLock()
	defer mediaAllowMu.RUnlock()
	if projectVirusScanOff == nil {
		return true
	}
	return !projectVirusScanOff[projectID]
}

// GetAllowlist 返回全局白名单副本；nil 表示未启用。
func GetAllowlist() []string {
	mediaAllowMu.RLock()
	defer mediaAllowMu.RUnlock()
	if mediaAllowlist == nil {
		return nil
	}
	out := make([]string, 0, len(mediaAllowlist))
	for e := range mediaAllowlist {
		out = append(out, e)
	}
	return out
}

// GetProjectAllowlist 返回项目白名单；无项目策略时回落全局。
func GetProjectAllowlist(projectID string) []string {
	mediaAllowMu.RLock()
	defer mediaAllowMu.RUnlock()
	var src map[string]bool
	if projectID != "" && projectAllowlists != nil {
		src = projectAllowlists[projectID]
	}
	if src == nil {
		src = mediaAllowlist
	}
	if src == nil {
		return nil
	}
	out := make([]string, 0, len(src))
	for e := range src {
		out = append(out, e)
	}
	return out
}

// blockedExtensions 是禁止上传的可执行 / 脚本类扩展名。
//
// 依据共享技术方案 §15.4「上传文件必须进行权限验证和文件类型限制」。
// 命中即拒绝，不做「改后缀放行」——那等于没限制。
var blockedExtensions = map[string]bool{
	"exe": true, "bat": true, "cmd": true, "com": true, "scr": true,
	"msi": true, "msp": true, "jar": true, "sh": true, "bash": true,
	"zsh": true, "ps1": true, "psm1": true, "vbs": true, "vbe": true,
	"jse": true, "wsf": true, "wsh": true, "hta": true, "cpl": true,
	"reg": true, "apk": true, "dll": true, "so": true, "dylib": true,
	"app": true, "pkg": true, "deb": true, "rpm": true,
}

// ErrExtensionBlocked 表示上传文件的扩展名在黑名单里。
var ErrExtensionBlocked = errors.New("file extension is not allowed")

// CheckExtensionAllowed 检查扩展名（全局白名单）。
func CheckExtensionAllowed(ext string) error {
	return CheckExtensionAllowedForProject("", ext)
}

// CheckExtensionAllowedForProject 按项目白名单检查；无项目策略时用全局。
func CheckExtensionAllowedForProject(projectID, ext string) error {
	ext = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(ext), "."))
	if ext == "" || ext == "bin" {
		return nil
	}
	if blockedExtensions[ext] {
		return fmt.Errorf("%w: .%s", ErrExtensionBlocked, ext)
	}
	mediaAllowMu.RLock()
	defer mediaAllowMu.RUnlock()
	var list map[string]bool
	if projectID != "" && projectAllowlists != nil {
		list = projectAllowlists[projectID]
	}
	if list == nil {
		list = mediaAllowlist
	}
	if list != nil && !list[ext] {
		return fmt.Errorf("%w: .%s not in allowlist", ErrExtensionBlocked, ext)
	}
	return nil
}

func checkExtensionAllowed(ext string) error { return CheckExtensionAllowed(ext) }

