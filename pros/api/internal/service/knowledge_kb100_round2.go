package service

import (
	"context"
	"io"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"metamatrix/api/internal/media"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// ---------- 43 类型白名单（项目策略 → media.SetAllowlist） ----------

// KnowledgeMediaPolicy 项目级附件扩展名策略。
type KnowledgeMediaPolicy struct {
	ProjectID   uuid.UUID `gorm:"type:uuid;primaryKey" json:"projectId"`
	AllowedExts string    `gorm:"type:varchar(1000);not null;default:''" json:"allowedExts"`
	// VirusScan 为 true 时上传走 ScanUploadBytes；false 时跳过（仍拦危险扩展名）。
	VirusScan bool      `gorm:"not null;default:true" json:"virusScan"`
	UpdatedAt time.Time `gorm:"not null" json:"updatedAt"`
}

func (KnowledgeMediaPolicy) TableName() string { return "kb_media_policies" }

func (s *KnowledgeService) GetMediaPolicy(userID, projectID uuid.UUID) (*KnowledgeMediaPolicy, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&KnowledgeMediaPolicy{})
	var row KnowledgeMediaPolicy
	err := s.db.Where("project_id = ?", projectID).First(&row).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return &KnowledgeMediaPolicy{ProjectID: projectID, AllowedExts: strings.Join(media.GetAllowlist(), ","), VirusScan: true}, nil
	}
	return &row, err
}

func (s *KnowledgeService) PutMediaPolicy(userID, projectID uuid.UUID, allowedExts string, virusScan bool) (*KnowledgeMediaPolicy, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleAdmin); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&KnowledgeMediaPolicy{})
	allowedExts = strings.TrimSpace(allowedExts)
	if utf8.RuneCountInString(allowedExts) > 1000 {
		return nil, ErrValidation
	}
	row := KnowledgeMediaPolicy{ProjectID: projectID, AllowedExts: allowedExts, VirusScan: virusScan, UpdatedAt: time.Now().UTC()}
	if err := s.db.Save(&row).Error; err != nil {
		return nil, err
	}
	parts := strings.FieldsFunc(allowedExts, func(r rune) bool { return r == ',' || r == ' ' || r == ';' })
	media.SetProjectAllowlist(projectID.String(), parts)
	media.SetProjectVirusScan(projectID.String(), virusScan)
	return &row, nil
}

// ---------- 40 附件引用视图 ----------

type MediaRefDoc struct {
	NodeID string `json:"nodeId"`
	DocID  string `json:"docId,omitempty"`
	Title  string `json:"title"`
}

type MediaRefViewRow struct {
	AssetID      string        `json:"assetId"`
	OriginalName string        `json:"originalName"`
	MimeType     string        `json:"mimeType"`
	RefCount     int64         `json:"refCount"`
	SampleRefID  string        `json:"sampleRefId"`
	SamplePath   string        `json:"samplePath"`
	Docs         []MediaRefDoc `json:"docs"`
}

func (s *KnowledgeService) ListMediaReferenceView(userID, projectID uuid.UUID, limit int) ([]MediaRefViewRow, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	if !s.db.Migrator().HasTable(&model.MediaReference{}) {
		return []MediaRefViewRow{}, nil
	}
	// 项目内节点 id 集合
	var nodeIDs []uuid.UUID
	if err := s.db.Model(&model.KnowledgeNode{}).Where("project_id = ? AND trashed_at IS NULL", projectID).Pluck("id", &nodeIDs).Error; err != nil {
		return nil, err
	}
	if len(nodeIDs) == 0 {
		return []MediaRefViewRow{}, nil
	}
	type agg struct {
		AssetID uuid.UUID
		Cnt     int64
		RefID   string
		Path    string
	}
	var rows []agg
	err := s.db.Raw(`
		SELECT asset_id as asset_id, COUNT(*) as cnt,
		       MIN(ref_id) as ref_id, MIN(inserted_path) as path
		FROM media_references
		WHERE ref_id IN ?
		GROUP BY asset_id
		ORDER BY cnt DESC
		LIMIT ?`, nodeIDs, limit).Scan(&rows).Error
	if err != nil {
		// SQLite 兼容：用 Go 聚合
		var refs []model.MediaReference
		idStrs := make([]string, 0, len(nodeIDs))
		for _, id := range nodeIDs {
			idStrs = append(idStrs, id.String())
		}
		if e2 := s.db.Where("ref_id IN ?", idStrs).Find(&refs).Error; e2 != nil {
			return nil, e2
		}
		type bucket struct {
			cnt  int64
			ref  string
			path string
		}
		m := map[uuid.UUID]*bucket{}
		for _, r := range refs {
			b := m[r.AssetID]
			if b == nil {
				b = &bucket{ref: r.RefID, path: r.InsertedPath}
				m[r.AssetID] = b
			}
			b.cnt++
		}
		out := make([]MediaRefViewRow, 0, len(m))
		for id, b := range m {
			name, mime := "", ""
			var asset model.MediaAsset
			if s.db.Where("id = ?", id).First(&asset).Error == nil {
				name, mime = asset.OriginalName, asset.MimeType
			}
			out = append(out, MediaRefViewRow{
				AssetID: id.String(), OriginalName: name, MimeType: mime,
				RefCount: b.cnt, SampleRefID: b.ref, SamplePath: b.path,
			})
		}
		if len(out) > limit {
			out = out[:limit]
		}
		return s.EnrichMediaRefDocs(out), nil
	}
	out := make([]MediaRefViewRow, 0, len(rows))
	for _, r := range rows {
		name, mime := "", ""
		var asset model.MediaAsset
		if s.db.Where("id = ?", r.AssetID).First(&asset).Error == nil {
			name, mime = asset.OriginalName, asset.MimeType
		}
		out = append(out, MediaRefViewRow{
			AssetID: r.AssetID.String(), OriginalName: name, MimeType: mime,
			RefCount: r.Cnt, SampleRefID: r.RefID, SamplePath: r.Path,
		})
	}
	return s.EnrichMediaRefDocs(out), nil
}

// ---------- 39 附件名/文本检索（最小：按文件名 + 文本类 mime） ----------

type AttachmentSearchHit struct {
	AssetID      string `json:"assetId"`
	OriginalName string `json:"originalName"`
	MimeType     string `json:"mimeType"`
	NodeID       string `json:"nodeId,omitempty"`
	Score        int    `json:"score"`
}

func (s *KnowledgeService) SearchAttachments(userID, projectID uuid.UUID, q string, limit int) ([]AttachmentSearchHit, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	q = strings.TrimSpace(q)
	if q == "" {
		return nil, nil
	}
	if limit <= 0 || limit > 50 {
		limit = 30
	}
	refs, err := s.ListMediaReferenceView(userID, projectID, 200)
	if err != nil {
		return nil, err
	}
	lq := strings.ToLower(q)
	out := make([]AttachmentSearchHit, 0)
	for _, r := range refs {
		score := 0
		name := strings.ToLower(r.OriginalName)
		if strings.Contains(name, lq) {
			score += 3
		}
		mt := strings.ToLower(r.MimeType)
		if strings.HasPrefix(mt, "text/") || strings.Contains(mt, "markdown") || strings.Contains(mt, "csv") {
			score += 1
		}
		// PDF/DOCX/文本正文抽取（尽力而为）
		if s.mediaLib != nil {
			if aid, err := uuid.Parse(r.AssetID); err == nil {
				var owner uuid.UUID
				_ = s.db.Table("media_assets").Select("user_id").Where("id = ?", aid).Scan(&owner)
				if owner != uuid.Nil {
					if rr, err := s.mediaLib.OpenOwned(context.Background(), owner, aid); err == nil {
						raw, _ := io.ReadAll(io.LimitReader(rr.Body, 2<<20))
						_ = rr.Body.Close()
						body := strings.ToLower(media.ExtractSearchText(r.OriginalName, r.MimeType, raw))
						if body != "" && strings.Contains(body, lq) {
							score += 5
						}
					}
				}
			}
		}
		if score == 0 {
			continue
		}
		out = append(out, AttachmentSearchHit{
			AssetID: r.AssetID, OriginalName: r.OriginalName, MimeType: r.MimeType,
			NodeID: r.SampleRefID, Score: score,
		})
		if len(out) >= limit {
			break
		}
	}
	return out, nil
}

// ---------- 54 统一审批 ----------

type UnifiedApprovalItem struct {
	Kind      string `json:"kind"` // access | comment_task | review
	ID        string `json:"id"`
	Title     string `json:"title"`
	Status    string `json:"status"`
	CreatedAt string `json:"createdAt,omitempty"`
	RefID     string `json:"refId,omitempty"`
}

func (s *KnowledgeService) ListUnifiedApprovals(userID, projectID uuid.UUID) ([]UnifiedApprovalItem, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	out := []UnifiedApprovalItem{}
	reqs, err := s.ListAccessRequests(userID, projectID, "pending")
	if err == nil {
		for _, r := range reqs {
			out = append(out, UnifiedApprovalItem{
				Kind: "access", ID: r.ID.String(), Title: "访问申请",
				Status: r.Status, CreatedAt: r.CreatedAt.UTC().Format(time.RFC3339),
				RefID: r.DocID.String(),
			})
		}
	}
	// 待评审文档
	type pol struct {
		DocID       uuid.UUID
		ReviewStage string
		UpdatedAt   time.Time
	}
	var pols []pol
	if s.db.Migrator().HasTable(&model.KnowledgeDocPolicy{}) {
		_ = s.db.Table("kb_doc_policies").
			Select("doc_id, review_stage, updated_at").
			Where("project_id = ? AND review_stage IN ?", projectID, []string{"review", "approve", "pending"}).
			Limit(50).Scan(&pols)
		for _, p := range pols {
			out = append(out, UnifiedApprovalItem{
				Kind: "review", ID: p.DocID.String(), Title: "文档评审 · " + p.ReviewStage,
				Status: p.ReviewStage, CreatedAt: p.UpdatedAt.UTC().Format(time.RFC3339),
				RefID: p.DocID.String(),
			})
		}
	}
	// 条 89：知识库壳审阅队列切片——扫描正文里未处理的建议模式标记。
	out = append(out, s.listSuggestionReviewItems(userID, projectID)...)
	return out, nil
}

func (s *KnowledgeService) listSuggestionReviewItems(userID, projectID uuid.UUID) []UnifiedApprovalItem {
	out := []UnifiedApprovalItem{}
	type row struct {
		NodeID    uuid.UUID
		ID        uuid.UUID
		Title     string
		UpdatedAt time.Time
		Data      []byte
	}
	var docs []row
	// 先用 SQL 缩小到「正文含建议标记」的候选（最多 240），再按 nodeVisible（含父级私有继承）过滤。
	err := s.db.Raw(`
SELECT n.id AS node_id, d.id, d.title, d.updated_at, d.current_data
FROM kb_documents d
JOIN kb_nodes n ON n.document_id = d.id AND n.trashed_at IS NULL AND n.project_id = ?
WHERE d.deleted_at IS NULL
  AND position('data-suggestion=' in coalesce(d.current_data::text, '')) > 0
ORDER BY d.updated_at DESC
LIMIT 240`, projectID).Scan(&docs).Error
	if err != nil {
		return out
	}
	if len(docs) == 0 {
		return out
	}
	nodeIDs := make([]uuid.UUID, 0, len(docs))
	for _, d := range docs {
		nodeIDs = append(nodeIDs, d.NodeID)
	}
	var nodes []model.KnowledgeNode
	if err := s.db.Where("id IN ?", nodeIDs).Find(&nodes).Error; err != nil {
		return out
	}
	byID := make(map[uuid.UUID]model.KnowledgeNode, len(nodes))
	for _, n := range nodes {
		byID[n.ID] = n
	}
	for _, d := range docs {
		node, ok := byID[d.NodeID]
		if !ok || !s.nodeVisible(userID, node) {
			continue
		}
		html := ""
		if len(d.Data) > 0 {
			var payload struct {
				HTML string `json:"html"`
			}
			if json.Unmarshal(d.Data, &payload) == nil {
				html = payload.HTML
			} else {
				html = string(d.Data)
			}
		}
		if !strings.Contains(html, `data-suggestion="`) {
			continue
		}
		ids := ListSuggestionIDsInHTML(html)
		if len(ids) == 0 {
			// 无 data-suggestion-id 时退回整篇一条，前端仍可「接受/拒绝全部」。
			out = append(out, UnifiedApprovalItem{
				Kind: "suggestion", ID: d.ID.String(),
				Title: "建议修订待处理 · " + d.Title,
				Status: "pending",
				CreatedAt: d.UpdatedAt.UTC().Format(time.RFC3339),
				RefID: d.ID.String(),
			})
		} else {
			for _, sid := range ids {
				out = append(out, UnifiedApprovalItem{
					Kind: "suggestion", ID: sid,
					Title: "建议修订 · " + d.Title + " · " + sid,
					Status: "pending",
					CreatedAt: d.UpdatedAt.UTC().Format(time.RFC3339),
					RefID: d.ID.String(),
				})
				if len(out) >= 40 {
					break
				}
			}
		}
		if len(out) >= 40 {
			break
		}
	}
	return out
}

// ---------- 59 密级授权（项目可配置最低角色） ----------

type KnowledgeClassGrant struct {
	ID             uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID      uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_class_grant,priority:1" json:"projectId"`
	Classification string    `gorm:"type:varchar(16);not null;uniqueIndex:uniq_kb_class_grant,priority:2" json:"classification"`
	MinRole        string    `gorm:"type:varchar(16);not null;default:'viewer'" json:"minRole"`
	UpdatedAt      time.Time `gorm:"not null" json:"updatedAt"`
}

func (KnowledgeClassGrant) TableName() string { return "kb_class_grants" }

func (s *KnowledgeService) ListClassGrants(userID, projectID uuid.UUID) ([]KnowledgeClassGrant, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&KnowledgeClassGrant{})
	var rows []KnowledgeClassGrant
	err := s.db.Where("project_id = ?", projectID).Order("classification ASC").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		// 默认：secret 需 admin
		return []KnowledgeClassGrant{{
			Classification: "secret", MinRole: SpaceRoleAdmin, ProjectID: projectID,
		}}, nil
	}
	return rows, nil
}

func (s *KnowledgeService) PutClassGrant(userID, projectID uuid.UUID, class, minRole string) (*KnowledgeClassGrant, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleAdmin); err != nil {
		return nil, err
	}
	class = strings.TrimSpace(strings.ToLower(class))
	minRole = strings.TrimSpace(strings.ToLower(minRole))
	if !classifications[class] {
		return nil, ErrValidation
	}
	if minRole != SpaceRoleViewer && minRole != SpaceRoleEditor && minRole != SpaceRoleAdmin {
		return nil, ErrValidation
	}
	_ = s.db.AutoMigrate(&KnowledgeClassGrant{})
	var row KnowledgeClassGrant
	err := s.db.Where("project_id = ? AND classification = ?", projectID, class).First(&row).Error
	now := time.Now().UTC()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		row = KnowledgeClassGrant{ID: uuid.New(), ProjectID: projectID, Classification: class, MinRole: minRole, UpdatedAt: now}
		if err := s.db.Create(&row).Error; err != nil {
			return nil, err
		}
		return &row, nil
	}
	if err != nil {
		return nil, err
	}
	row.MinRole, row.UpdatedAt = minRole, now
	if err := s.db.Save(&row).Error; err != nil {
		return nil, err
	}
	return &row, nil
}

// AssertClassificationAccess 按项目密级授权检查角色是否够。
func (s *KnowledgeService) AssertClassificationAccess(userID, projectID uuid.UUID, class string) error {
	class = strings.TrimSpace(strings.ToLower(class))
	if class == "" || class == "public" {
		return s.assertSpaceAccess(userID, projectID, SpaceRoleViewer)
	}
	grants, err := s.ListClassGrants(userID, projectID)
	if err != nil {
		return err
	}
	minRole := SpaceRoleViewer
	if class == "secret" {
		minRole = SpaceRoleAdmin
	}
	for _, g := range grants {
		if g.Classification == class {
			minRole = g.MinRole
			break
		}
	}
	return s.assertSpaceAccess(userID, projectID, minRole)
}

// ---------- 33 定期备份（最小：手动触发 + 间隔字段） ----------

type SpaceBackupResult struct {
	Path      string `json:"path"`
	Bytes     int    `json:"bytes"`
	CreatedAt string `json:"createdAt"`
}

func (s *KnowledgeService) BackupSpaceNow(userID, projectID, spaceID uuid.UUID, rootDir string) (*SpaceBackupResult, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	if _, err := s.loadSpace(userID, projectID, spaceID); err != nil {
		return nil, err
	}
	var roots []model.KnowledgeNode
	if err := s.db.Where("project_id = ? AND space_id = ? AND parent_id IS NULL AND trashed_at IS NULL", projectID, spaceID).
		Find(&roots).Error; err != nil {
		return nil, err
	}
	var b strings.Builder
	b.WriteString("# Knowledge backup\n\n")
	for _, r := range roots {
		md, err := s.ExportSubtreeMarkdown(userID, projectID, r.ID)
		if err != nil {
			continue
		}
		b.WriteString(md)
		b.WriteString("\n\n")
	}
	if rootDir == "" {
		rootDir = filepath.Join(os.TempDir(), "metamatrix-kb-backups")
	}
	dir := filepath.Join(rootDir, projectID.String(), spaceID.String())
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	name := time.Now().UTC().Format("20060102T150405Z") + ".md"
	path := filepath.Join(dir, name)
	data := []byte(b.String())
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return nil, err
	}
	return &SpaceBackupResult{Path: path, Bytes: len(data), CreatedAt: time.Now().UTC().Format(time.RFC3339)}, nil
}


// ListSpaceBackups 列出本地备份目录中的近期文件（非对象存储）。
func (s *KnowledgeService) ListSpaceBackups(userID, projectID, spaceID uuid.UUID, rootDir string, limit int) ([]SpaceBackupResult, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if _, err := s.loadSpace(userID, projectID, spaceID); err != nil {
		return nil, err
	}
	if rootDir == "" {
		rootDir = filepath.Join(os.TempDir(), "metamatrix-kb-backups")
	}
	dir := filepath.Join(rootDir, projectID.String(), spaceID.String())
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return []SpaceBackupResult{}, nil
		}
		return nil, err
	}
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	type item struct {
		info os.FileInfo
		path string
	}
	var files []item
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".md") {
			continue
		}
		info, err := e.Info()
		if err != nil {
			continue
		}
		files = append(files, item{info: info, path: filepath.Join(dir, e.Name())})
	}
	// 新的在前
	for i := 0; i < len(files); i++ {
		for j := i + 1; j < len(files); j++ {
			if files[j].info.ModTime().After(files[i].info.ModTime()) {
				files[i], files[j] = files[j], files[i]
			}
		}
	}
	if len(files) > limit {
		files = files[:limit]
	}
	out := make([]SpaceBackupResult, 0, len(files))
	for _, f := range files {
		out = append(out, SpaceBackupResult{
			Path: f.path, Bytes: int(f.info.Size()),
			CreatedAt: f.info.ModTime().UTC().Format(time.RFC3339),
		})
	}
	return out, nil
}

// ---------- 37 知识库导入任务（可恢复会话） ----------

type KnowledgeImportJob struct {
	ID          uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID   uuid.UUID `gorm:"type:uuid;not null;index" json:"projectId"`
	UserID      uuid.UUID `gorm:"type:uuid;not null;index" json:"userId"`
	Kind        string    `gorm:"type:varchar(32);not null" json:"kind"` // local|feishu|csv_sheet
	Status      string    `gorm:"type:varchar(16);not null;default:'pending'" json:"status"`
	Total       int       `gorm:"not null;default:0" json:"total"`
	Done        int       `gorm:"not null;default:0" json:"done"`
	Failed      int       `gorm:"not null;default:0" json:"failed"`
	ReportJSON  string    `gorm:"type:text;not null;default:''" json:"reportJson"`
	CreatedAt   time.Time `gorm:"not null" json:"createdAt"`
	UpdatedAt   time.Time `gorm:"not null" json:"updatedAt"`
}

func (KnowledgeImportJob) TableName() string { return "kb_import_jobs" }

func (s *KnowledgeService) CreateImportJobRecord(userID, projectID uuid.UUID, kind string, total int, report any) (*KnowledgeImportJob, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&KnowledgeImportJob{})
	raw, _ := json.Marshal(report)
	now := time.Now().UTC()
	status := ""
	done := -1
	failed := 0
	statusExplicit := false
	doneExplicit := false
	if m, ok := report.(map[string]any); ok {
		if s, _ := m["status"].(string); strings.TrimSpace(s) != "" {
			status = strings.TrimSpace(s)
			statusExplicit = true
		}
		if v, ok := m["done"].(float64); ok {
			done = int(v)
			doneExplicit = true
		} else if v, ok := m["done"].(int); ok {
			done = v
			doneExplicit = true
		}
		if v, ok := m["failed"].(float64); ok {
			failed = int(v)
		} else if v, ok := m["failed"].(int); ok {
			failed = v
		}
	}
	if !doneExplicit {
		if total > 0 && failed > 0 {
			done = total - failed
			if done < 0 {
				done = 0
			}
		} else {
			done = total
		}
	}
	if !statusExplicit {
		// 条 37：前端常只传 failed/done，不传 status；有失败时不能默认 succeeded，否则「继续」永远不出现。
		status = inferKbImportJobStatus(total, done, failed)
	}
	job := &KnowledgeImportJob{
		ID: uuid.New(), ProjectID: projectID, UserID: userID, Kind: kind,
		Status: status, Total: total, Done: done, Failed: failed, ReportJSON: string(raw),
		CreatedAt: now, UpdatedAt: now,
	}
	if err := s.db.Create(job).Error; err != nil {
		return nil, err
	}
	return job, nil
}

// inferKbImportJobStatus 由计数推断任务状态（条 37）。
func inferKbImportJobStatus(total, done, failed int) string {
	if failed <= 0 {
		return "succeeded"
	}
	if total > 0 && done <= 0 {
		return "failed"
	}
	if total > 0 && failed >= total {
		return "failed"
	}
	return "partial"
}

// CancelImportJobRecord 取消未完成的导入任务（条 37）；已成功的不可取消。
func (s *KnowledgeService) CancelImportJobRecord(userID, projectID, jobID uuid.UUID) (*KnowledgeImportJob, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&KnowledgeImportJob{})
	var job KnowledgeImportJob
	if err := s.db.Where("id = ? AND project_id = ? AND user_id = ?", jobID, projectID, userID).First(&job).Error; err != nil {
		return nil, err
	}
	switch job.Status {
	case "succeeded":
		return nil, ErrValidation
	case "cancelled":
		return &job, nil
	}
	job.Status = "cancelled"
	job.UpdatedAt = time.Now().UTC()
	if err := s.db.Save(&job).Error; err != nil {
		return nil, err
	}
	return &job, nil
}


// UpdateImportJobRecord 更新导入任务进度/终态（条 37：关闭弹窗后后台收尾写回）。
func (s *KnowledgeService) UpdateImportJobRecord(userID, projectID, jobID uuid.UUID, status string, done, failed int, report any) (*KnowledgeImportJob, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&KnowledgeImportJob{})
	var job KnowledgeImportJob
	if err := s.db.Where("id = ? AND project_id = ? AND user_id = ?", jobID, projectID, userID).First(&job).Error; err != nil {
		return nil, err
	}
	if job.Status == "cancelled" {
		return &job, nil
	}
	st := strings.TrimSpace(status)
	if st == "" {
		st = inferKbImportJobStatus(job.Total, done, failed)
	}
	job.Status = st
	if done >= 0 {
		job.Done = done
	}
	if failed >= 0 {
		job.Failed = failed
	}
	if report != nil {
		raw, _ := json.Marshal(report)
		job.ReportJSON = string(raw)
	}
	job.UpdatedAt = time.Now().UTC()
	if err := s.db.Save(&job).Error; err != nil {
		return nil, err
	}
	return &job, nil
}

func (s *KnowledgeService) ListImportJobRecords(userID, projectID uuid.UUID, limit int) ([]KnowledgeImportJob, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&KnowledgeImportJob{})
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	var rows []KnowledgeImportJob
	err := s.db.Where("project_id = ? AND user_id = ?", projectID, userID).
		Order("created_at DESC").Limit(limit).Find(&rows).Error
	return rows, err
}

// ResumeImportJob 继续未完成导入：飞书任务按 report 中的失败链接重试。
func (s *KnowledgeService) ResumeImportJob(ctx context.Context, userID, projectID, jobID uuid.UUID) (*KnowledgeImportJob, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	var job KnowledgeImportJob
	if err := s.db.Where("id = ? AND project_id = ? AND user_id = ?", jobID, projectID, userID).First(&job).Error; err != nil {
		return nil, err
	}
	job.Status = "running"
	job.UpdatedAt = time.Now().UTC()
	_ = s.db.Save(&job).Error

	var report map[string]any
	_ = json.Unmarshal([]byte(job.ReportJSON), &report)
	if report == nil {
		report = map[string]any{}
	}

	// csv_sheet：用报告中的 sheet 载荷重建/回写表格节点（可在关闭弹窗后由后端完成）。
	if job.Kind == "csv_sheet" {
		sheetRaw, _ := json.Marshal(report["sheet"])
		if len(sheetRaw) == 0 || string(sheetRaw) == "null" {
			job.Status = "pending"
			report["resumeError"] = "缺少 sheet 载荷，无法继续本地表格导入"
			raw, _ := json.Marshal(report)
			job.ReportJSON = string(raw)
			job.UpdatedAt = time.Now().UTC()
			_ = s.db.Save(&job).Error
			return &job, nil
		}
		title, _ := report["title"].(string)
		if title == "" {
			title = "表格"
		}
		var parentID *uuid.UUID
		if ps, _ := report["parentId"].(string); strings.TrimSpace(ps) != "" {
			if id, err := uuid.Parse(ps); err == nil {
				parentID = &id
			}
		}
		var spaceID *uuid.UUID
		if ss, _ := report["spaceId"].(string); strings.TrimSpace(ss) != "" {
			if id, err := uuid.Parse(ss); err == nil {
				spaceID = &id
			}
		}
		nodeIDStr, _ := report["nodeId"].(string)
		var node *model.KnowledgeNode
		var err error
		if nodeIDStr != "" {
			if nid, e := uuid.Parse(nodeIDStr); e == nil {
				node, err = s.getOwnedNode(userID, projectID, nid)
				if err != nil {
					node = nil
					err = nil
				}
			}
		}
		if node == nil {
			node, err = s.Create(userID, projectID, KnowledgeNodeInput{
				Title:    title,
				NodeType: "sheet",
				ParentID: parentID,
				SpaceID:  spaceID,
			})
		}
		if err != nil {
			job.Status = "failed"
			report["resumeError"] = err.Error()
			raw, _ := json.Marshal(report)
			job.ReportJSON = string(raw)
			job.UpdatedAt = time.Now().UTC()
			_ = s.db.Save(&job).Error
			return &job, err
		}
		if _, err := s.SaveNodeData(userID, projectID, node.ID, "sheet", sheetRaw); err != nil {
			job.Status = "failed"
			report["resumeError"] = err.Error()
			raw, _ := json.Marshal(report)
			job.ReportJSON = string(raw)
			job.UpdatedAt = time.Now().UTC()
			_ = s.db.Save(&job).Error
			return &job, err
		}
		report["nodeId"] = node.ID.String()
		report["resumed"] = true
		raw, _ := json.Marshal(report)
		job.ReportJSON = string(raw)
		job.Done = job.Total
		job.Failed = 0
		job.Status = "succeeded"
		job.UpdatedAt = time.Now().UTC()
		_ = s.db.Save(&job).Error
		return &job, nil
	}

	if job.Kind == "feishu" || job.Kind == "feishuDoc" {
		links := []string{}
		if rows, ok := report["rows"].([]any); ok {
			for _, raw := range rows {
				m, _ := raw.(map[string]any)
				if m == nil {
					continue
				}
				if link, _ := m["link"].(string); strings.TrimSpace(link) != "" {
					links = append(links, strings.TrimSpace(link))
				} else if token, _ := m["token"].(string); strings.TrimSpace(token) != "" {
					links = append(links, strings.TrimSpace(token))
				}
			}
		}
		if len(links) == 0 {
			job.Status = "pending"
			report["resumeError"] = "无可重试的飞书链接/token"
			raw, _ := json.Marshal(report)
			job.ReportJSON = string(raw)
			job.UpdatedAt = time.Now().UTC()
			_ = s.db.Save(&job).Error
			return &job, nil
		}
		// 后台继续：立即返回 running，关闭弹窗后仍由服务端重试。
		jobIDCopy := job.ID
		userCopy := userID
		projectCopy := projectID
		linksCopy := append([]string(nil), links...)
		go func() {
			results, err := s.ImportFeishuDocs(context.Background(), userCopy, projectCopy, linksCopy, nil, nil)
			var row KnowledgeImportJob
			if s.db.Where("id = ?", jobIDCopy).First(&row).Error != nil {
				return
			}
			retried, failed := 0, 0
			if err != nil {
				row.Status = "failed"
				raw, _ := json.Marshal(map[string]any{"retried": 0, "failed": len(linksCopy), "error": err.Error()})
				row.ReportJSON = string(raw)
			} else {
				for _, r := range results {
					retried++
					if r.Error != "" {
						failed++
					}
				}
				raw, _ := json.Marshal(map[string]any{"retried": retried, "failed": failed, "results": results, "async": true})
				row.ReportJSON = string(raw)
				row.Done = row.Total - failed
				row.Failed = failed
				if failed > 0 {
					row.Status = "partial"
				} else {
					row.Status = "succeeded"
				}
			}
			row.UpdatedAt = time.Now().UTC()
			_ = s.db.Save(&row).Error
		}()
		report["async"] = true
		report["queuedLinks"] = len(links)
		raw, _ := json.Marshal(report)
		job.ReportJSON = string(raw)
		job.UpdatedAt = time.Now().UTC()
		_ = s.db.Save(&job).Error
		return &job, nil
	}

	// 本地：若报告含 staged 素材 id，则落成附件节点（可恢复的已上传文件）。
	if job.Kind == "local" {
		staged, _ := report["staged"].([]any)
		parentID := parseOptionalUUID(report["parentId"])
		spaceID := parseOptionalUUID(report["spaceId"])
		done, failed := 0, 0
		results := []map[string]any{}
		for _, raw := range staged {
			m, _ := raw.(map[string]any)
			if m == nil {
				continue
			}
			assetID, _ := m["assetId"].(string)
			name, _ := m["name"].(string)
			if strings.TrimSpace(assetID) == "" {
				failed++
				results = append(results, map[string]any{"name": name, "error": "missing assetId"})
				continue
			}
			aid, err := uuid.Parse(assetID)
			if err != nil {
				failed++
				results = append(results, map[string]any{"name": name, "error": "bad assetId"})
				continue
			}
			title := strings.TrimSpace(name)
			if title == "" {
				title = "附件"
			}
			node, err := s.Create(userID, projectID, KnowledgeNodeInput{
				Title: title, NodeType: "attachment", ParentID: parentID, SpaceID: spaceID,
			})
			if err != nil {
				failed++
				results = append(results, map[string]any{"name": name, "error": err.Error()})
				continue
			}
			path := "/media/" + aid.String()
			payload, _ := json.Marshal(map[string]any{
				"files": []map[string]any{{"path": path, "name": title, "mime": m["mime"]}},
			})
			if _, err := s.SaveNodeData(userID, projectID, node.ID, "attachment", payload); err != nil {
				failed++
				results = append(results, map[string]any{"name": name, "error": err.Error()})
				continue
			}
			done++
			results = append(results, map[string]any{"name": name, "nodeId": node.ID.String(), "assetId": assetID})
		}
		if done+failed == 0 {
			job.Status = "pending"
			report["resumeError"] = "本地导入无可恢复的 staged 素材，请重新选择文件后导入"
			raw, _ := json.Marshal(report)
			job.ReportJSON = string(raw)
			job.UpdatedAt = time.Now().UTC()
			_ = s.db.Save(&job).Error
			return &job, nil
		}
		report["results"] = results
		report["resumedAttachments"] = done
		raw, _ := json.Marshal(report)
		job.ReportJSON = string(raw)
		job.Done = done
		job.Failed = failed
		if failed > 0 {
			job.Status = "partial"
		} else {
			job.Status = "succeeded"
		}
		job.UpdatedAt = time.Now().UTC()
		_ = s.db.Save(&job).Error
		return &job, nil
	}

	// Notion / Wiki / Confluence ZIP：服务端不保留原压缩包，只能提示重新选择。
	if job.Kind == "notion" || job.Kind == "wiki" || job.Kind == "confluence" {
		job.Status = "pending"
		report["resumeError"] = "Wiki/Notion/Confluence ZIP 需重新选择压缩包后导入（服务端不保留原 ZIP）"
		raw, _ := json.Marshal(report)
		job.ReportJSON = string(raw)
		job.UpdatedAt = time.Now().UTC()
		_ = s.db.Save(&job).Error
		return &job, nil
	}

	// 本地文件导入：服务端没有原始文件字节，不能静默标成功。
	job.Status = "pending"
	report["resumeError"] = "本地导入缺少原始文件，请重新选择文件后导入"
	raw, _ := json.Marshal(report)
	job.ReportJSON = string(raw)
	job.UpdatedAt = time.Now().UTC()
	_ = s.db.Save(&job).Error
	return &job, nil
}


// RestoreMediaPolicies 启动时从 kb_media_policies 恢复各项目白名单。
func RestoreMediaPolicies(db *gorm.DB) {
	if db == nil {
		return
	}
	_ = db.AutoMigrate(&KnowledgeMediaPolicy{})
	var rows []KnowledgeMediaPolicy
	if err := db.Find(&rows).Error; err != nil {
		return
	}
	for _, row := range rows {
		parts := strings.FieldsFunc(row.AllowedExts, func(r rune) bool { return r == ',' || r == ' ' || r == ';' })
		media.SetProjectAllowlist(row.ProjectID.String(), parts)
		media.SetProjectVirusScan(row.ProjectID.String(), row.VirusScan)
	}
}

// DocClassificationOf 读取文档密级；无策略视为 public。
func DocClassificationOf(db *gorm.DB, docID uuid.UUID) string {
	if db == nil {
		return "public"
	}
	var classes []string
	_ = db.Table("kb_doc_policies").Where("doc_id = ?", docID).Limit(1).Pluck("classification", &classes)
	if len(classes) == 0 || strings.TrimSpace(classes[0]) == "" {
		return "public"
	}
	return strings.ToLower(strings.TrimSpace(classes[0]))
}

// AssertClassificationForDoc 按项目密级授权检查；allowOwner 为 true 时文档所有者放行。
func AssertClassificationForDoc(db *gorm.DB, userID, docID uuid.UUID, allowOwner bool) error {
	if db == nil {
		return nil
	}
	class := DocClassificationOf(db, docID)
	if class == "" || class == "public" {
		return nil
	}
	var projectID uuid.UUID
	var owner uuid.UUID
	type docRow struct {
		ProjectID *uuid.UUID `gorm:"column:project_id"`
		Owner     uuid.UUID  `gorm:"column:owner_user_id"`
	}
	var r docRow
	if err := db.Table("canvas_documents").Select("project_id, owner_user_id").Where("id = ?", docID).Take(&r).Error; err != nil || r.ProjectID == nil {
		var node model.KnowledgeNode
		if db.Where("document_id = ? AND trashed_at IS NULL", docID).First(&node).Error != nil {
			return nil
		}
		projectID = node.ProjectID
	} else {
		projectID = *r.ProjectID
		owner = r.Owner
	}
	if allowOwner && owner != uuid.Nil && owner == userID {
		return nil
	}
	// 读项目密级门槛
	minRole := SpaceRoleViewer
	if class == "secret" {
		minRole = SpaceRoleAdmin
	}
	var grants []KnowledgeClassGrant
	_ = db.Where("project_id = ? AND classification = ?", projectID, class).Find(&grants)
	if len(grants) > 0 && grants[0].MinRole != "" {
		minRole = grants[0].MinRole
	}
	role := lookupSpaceRole(db, userID, projectID)
	if role == "" {
		return ErrSpaceForbidden
	}
	if spaceRoleRank(role) < spaceRoleRank(minRole) {
		return ErrSpaceForbidden
	}
	return nil
}

// AssertDocClassificationAccess 读文档前按密级拦截；文档所有者放行（GetOwned 路径）。
func (s *KnowledgeService) AssertDocClassificationAccess(userID, docID uuid.UUID) error {
	return AssertClassificationForDoc(s.db, userID, docID, true)
}

// OpenDocumentForMember 供非所有者读文档：需项目成员且满足密级门槛。
func (s *KnowledgeService) OpenDocumentForMember(userID, docID uuid.UUID) (*model.CanvasDocument, error) {
	var doc model.CanvasDocument
	if err := s.db.Where("id = ?", docID).First(&doc).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrDocumentNotFound
		}
		return nil, err
	}
	if doc.OwnerUserID == userID {
		return &doc, nil
	}
	if doc.ProjectID == nil {
		return nil, ErrDocumentNotFound
	}
	if lookupSpaceRole(s.db, userID, *doc.ProjectID) == "" {
		return nil, ErrDocumentNotFound
	}
	if err := AssertClassificationForDoc(s.db, userID, docID, false); err != nil {
		return nil, err
	}
	_, decision, err := s.ResolveDocAccess(userID, docID, AccessRead)
	if err != nil {
		return nil, err
	}
	// 条 50：非所有者/管理员读成员文档时剥掉 hidden 块正文（仅改返回副本）。
	if err := redactDocCurrentDataForRole(s.db, &doc, decision.Role); err != nil {
		return nil, err
	}
	return &doc, nil
}

// EnrichMediaRefDocs 为引用视图补齐「被哪些文档引用」。
func (s *KnowledgeService) EnrichMediaRefDocs(rows []MediaRefViewRow) []MediaRefViewRow {
	if len(rows) == 0 || !s.db.Migrator().HasTable(&model.MediaReference{}) {
		return rows
	}
	for i := range rows {
		var refs []model.MediaReference
		if err := s.db.Where("asset_id = ?", rows[i].AssetID).Limit(50).Find(&refs).Error; err != nil {
			continue
		}
		docs := make([]MediaRefDoc, 0, len(refs))
		seen := map[string]bool{}
		for _, ref := range refs {
			if seen[ref.RefID] {
				continue
			}
			seen[ref.RefID] = true
			nid, err := uuid.Parse(ref.RefID)
			title, docID := ref.RefID, ""
			if err == nil {
				var node model.KnowledgeNode
				if s.db.Where("id = ?", nid).First(&node).Error == nil {
					title = node.Title
					if node.DocumentID != nil {
						docID = node.DocumentID.String()
					}
				}
			}
			docs = append(docs, MediaRefDoc{NodeID: ref.RefID, DocID: docID, Title: title})
		}
		rows[i].Docs = docs
		rows[i].RefCount = int64(len(docs))
	}
	return rows
}


func parseOptionalUUID(v any) *uuid.UUID {
	s, _ := v.(string)
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	id, err := uuid.Parse(s)
	if err != nil {
		return nil
	}
	return &id
}
