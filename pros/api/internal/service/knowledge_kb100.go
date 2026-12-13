package service

import (
	"archive/zip"
	"context"
	"encoding/json"
	"bytes"
	"errors"
	"fmt"
	"io"
	"path"
	"regexp"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"metamatrix/api/internal/media"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// NotionImportResult 是 Notion/Markdown ZIP 导入的单条结果。
type NotionImportResult struct {
	Title  string `json:"title"`
	NodeID string `json:"nodeId"`
	Error  string `json:"error"`
	Note   string `json:"note"`
	// Format 是 ZIP 来源识别：notion / outline / wikijs / confluence-html / markdown。
	Format string `json:"format,omitempty"`
}

// spaceForDocumentComment 找到文档所属知识库，用于评论权限判断。
func (s *KnowledgeService) spaceForDocumentComment(projectID, docID uuid.UUID) *model.KnowledgeSpace {
	var node model.KnowledgeNode
	if err := s.db.Where("project_id = ? AND document_id = ? AND trashed_at IS NULL", projectID, docID).
		Order("updated_at DESC").First(&node).Error; err != nil {
		return nil
	}
	if node.SpaceID == nil {
		return nil
	}
	var sp model.KnowledgeSpace
	if err := s.db.Where("id = ? AND project_id = ?", *node.SpaceID, projectID).First(&sp).Error; err != nil {
		return nil
	}
	return &sp
}

// EffectiveTrashRetainDays 返回空间回收站保留天数（0 → 默认 30）。
func EffectiveTrashRetainDays(days int) int {
	if days <= 0 {
		return 30
	}
	if days > 3650 {
		return 3650
	}
	return days
}

// CreateShortcut 在目录树挂一个指向已有节点的快捷方式（不复制正文）。
func (s *KnowledgeService) CreateShortcut(ownerID, projectID uuid.UUID, parentID, targetNodeID *uuid.UUID, spaceID *uuid.UUID, title string) (*model.KnowledgeNode, error) {
	if targetNodeID == nil {
		return nil, ErrValidation
	}
	target, err := s.getWritableNode(ownerID, projectID, *targetNodeID)
	if err != nil {
		// 只读成员也可建指向可见节点的快捷方式：降级为可读校验。
		var node model.KnowledgeNode
		if e := s.db.Where("id = ? AND project_id = ? AND trashed_at IS NULL", *targetNodeID, projectID).First(&node).Error; e != nil {
			return nil, err
		}
		if e := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); e != nil {
			return nil, e
		}
		target = &node
	}
	if target.NodeType == "shortcut" {
		return nil, fmt.Errorf("%w: 不能对快捷方式再建快捷方式", ErrValidation)
	}
	name := strings.TrimSpace(title)
	if name == "" {
		name = target.Title
	}
	if !strings.HasSuffix(name, "（快捷方式）") && !strings.Contains(name, "快捷方式") {
		name = name + "（快捷方式）"
	}
	return s.Create(ownerID, projectID, KnowledgeNodeInput{
		ParentID:     parentID,
		SpaceID:      spaceID,
		NodeType:     "shortcut",
		Title:        name,
		Icon:         "🔗",
		DocumentID:   target.DocumentID,
		TargetNodeID: &target.ID,
	})
}

// ResolveShortcutTarget 解析快捷方式最终指向的节点（一层，防环）。
func (s *KnowledgeService) ResolveShortcutTarget(ownerID, projectID, nodeID uuid.UUID) (*model.KnowledgeNode, error) {
	node, err := s.getReadableNode(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	if node.NodeType != "shortcut" || node.TargetNodeID == nil {
		return node, nil
	}
	var target model.KnowledgeNode
	if err := s.db.Where("id = ? AND project_id = ? AND trashed_at IS NULL", *node.TargetNodeID, projectID).
		First(&target).Error; err != nil {
		return nil, ErrNodeNotFound
	}
	return &target, nil
}

func (s *KnowledgeService) getReadableNode(ownerID, projectID, nodeID uuid.UUID) (*model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	var node model.KnowledgeNode
	if err := s.db.Where("id = ? AND project_id = ?", nodeID, projectID).First(&node).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			return nil, ErrNodeNotFound
		}
		return nil, err
	}
	return &node, nil
}

// ---- 空间用户组 ----

type SpaceGroupInput struct {
	Name string
	Role string
}

func cleanSpaceGroupRole(role string) string {
	switch strings.TrimSpace(role) {
	case SpaceRoleAdmin, SpaceRoleEditor, SpaceRoleViewer:
		return strings.TrimSpace(role)
	default:
		return SpaceRoleViewer
	}
}

func (s *KnowledgeService) ListSpaceGroups(ownerID, projectID, spaceID uuid.UUID) ([]model.KnowledgeSpaceGroup, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if _, err := s.loadSpace(ownerID, projectID, spaceID); err != nil {
		return nil, err
	}
	var rows []model.KnowledgeSpaceGroup
	err := s.db.Where("project_id = ? AND space_id = ?", projectID, spaceID).
		Order("created_at ASC").Find(&rows).Error
	return rows, err
}

func (s *KnowledgeService) CreateSpaceGroup(ownerID, projectID, spaceID uuid.UUID, in SpaceGroupInput) (*model.KnowledgeSpaceGroup, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleAdmin); err != nil {
		return nil, err
	}
	if _, err := s.loadSpace(ownerID, projectID, spaceID); err != nil {
		return nil, err
	}
	name := strings.TrimSpace(in.Name)
	if name == "" || utf8.RuneCountInString(name) > 120 {
		return nil, ErrValidation
	}
	now := time.Now().UTC()
	row := &model.KnowledgeSpaceGroup{
		ID:        uuid.New(),
		ProjectID: projectID,
		SpaceID:   spaceID,
		Name:      name,
		Role:      cleanSpaceGroupRole(in.Role),
		CreatedAt: now,
		UpdatedAt: now,
	}
	if err := s.db.Create(row).Error; err != nil {
		return nil, err
	}
	return row, nil
}

func (s *KnowledgeService) AddSpaceGroupMember(ownerID, projectID, groupID, userID uuid.UUID) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleAdmin); err != nil {
		return err
	}
	var g model.KnowledgeSpaceGroup
	if err := s.db.Where("id = ? AND project_id = ?", groupID, projectID).First(&g).Error; err != nil {
		return ErrValidation
	}
	now := time.Now().UTC()
	m := model.KnowledgeSpaceGroupMember{
		ID:        uuid.New(),
		GroupID:   groupID,
		UserID:    userID,
		CreatedAt: now,
	}
	var existing model.KnowledgeSpaceGroupMember
	err := s.db.Where("group_id = ? AND user_id = ?", groupID, userID).First(&existing).Error
	if err == nil {
		return nil
	}
	if err != gorm.ErrRecordNotFound {
		return err
	}
	return s.db.Create(&m).Error
}

func (s *KnowledgeService) RemoveSpaceGroupMember(ownerID, projectID, groupID, userID uuid.UUID) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleAdmin); err != nil {
		return err
	}
	return s.db.Where("group_id = ? AND user_id = ?", groupID, userID).
		Delete(&model.KnowledgeSpaceGroupMember{}).Error
}

func (s *KnowledgeService) DeleteSpaceGroup(ownerID, projectID, groupID uuid.UUID) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleAdmin); err != nil {
		return err
	}
	return s.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("group_id = ?", groupID).Delete(&model.KnowledgeSpaceGroupMember{}).Error; err != nil {
			return err
		}
		return tx.Where("id = ? AND project_id = ?", groupID, projectID).
			Delete(&model.KnowledgeSpaceGroup{}).Error
	})
}

// ---- Notion / Markdown ZIP 导入 ----


// detectWikiZipKind 识别知识库 ZIP 来源（条 26/35）：Confluence HTML、Outline、Wiki.js、Notion/通用 Markdown。
func detectWikiZipKind(names []string) string {
	has := map[string]bool{}
	for _, n := range names {
		base := strings.ToLower(path.Base(strings.ReplaceAll(n, "\\", "/")))
		has[base] = true
		low := strings.ToLower(strings.ReplaceAll(n, "\\", "/"))
		if strings.Contains(low, "entities.xml") {
			has["entities.xml"] = true
		}
		if strings.Contains(low, "exportdescriptor.properties") {
			has["exportdescriptor.properties"] = true
		}
		if strings.Contains(low, "outline.json") || strings.HasSuffix(low, ".outline") {
			has["outline"] = true
		}
		if strings.Contains(low, "pages.json") || strings.Contains(low, "wiki.js") {
			has["wikijs"] = true
		}
	}
	if has["entities.xml"] || has["exportdescriptor.properties"] {
		return "confluence"
	}
	if has["outline"] {
		return "outline"
	}
	if has["wikijs"] {
		return "wikijs"
	}
	return "markdown"
}

// ImportNotionZip 把 Notion / Obsidian / Logseq / Outline / Wiki.js / Confluence HTML 导出的 ZIP（或普通 md 目录包）导入为目录树。
// 会解析 [[wiki-link]]，并把相对路径附件（图片等）导入个人附件库后改写为 /media/{id}。
func (s *KnowledgeService) ImportNotionZip(ownerID, projectID uuid.UUID, parentID, spaceID *uuid.UUID, filename string, data []byte) ([]NotionImportResult, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, fmt.Errorf("%w: 不是有效的 ZIP", ErrValidation)
	}
	zipNames := make([]string, 0, len(zr.File))
	for _, f := range zr.File {
		zipNames = append(zipNames, f.Name)
	}
	zipKind := detectWikiZipKind(zipNames)
	type entry struct {
		path string
		data []byte
	}
	var mdFiles []entry
	assetFiles := map[string][]byte{}
	for _, f := range zr.File {
		name := strings.ReplaceAll(f.Name, "\\", "/")
		if f.FileInfo().IsDir() || strings.HasPrefix(path.Base(name), ".") {
			continue
		}
		ext := strings.ToLower(filepath.Ext(name))
		rc, err := f.Open()
		if err != nil {
			continue
		}
		raw, err := io.ReadAll(io.LimitReader(rc, 8<<20))
		_ = rc.Close()
		if err != nil {
			continue
		}
		switch ext {
		case ".md", ".markdown", ".txt", ".html", ".htm":
			mdFiles = append(mdFiles, entry{path: name, data: raw})
		case ".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".svg", ".mp3", ".mp4", ".wav", ".zip", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx":
			assetFiles[name] = raw
			// 也登记纯文件名，方便同目录相对引用
			assetFiles[path.Base(name)] = raw
		}
	}
	wikiMetaByPath := map[string]wikiMetaDoc{}
	if zipKind == "outline" || zipKind == "wikijs" {
		for _, f := range zr.File {
			base := strings.ToLower(path.Base(strings.ReplaceAll(f.Name, "\\", "/")))
			if zipKind == "outline" && base != "outline.json" && !strings.HasSuffix(base, ".outline") {
				continue
			}
			if zipKind == "wikijs" && base != "pages.json" {
				continue
			}
			rc, err := f.Open()
			if err != nil {
				continue
			}
			raw, err := io.ReadAll(io.LimitReader(rc, 8<<20))
			_ = rc.Close()
			if err != nil {
				continue
			}
			var docs []wikiMetaDoc
			if zipKind == "outline" {
				docs = parseOutlineExportJSON(raw)
			} else {
				docs = parseWikiJSPagesJSON(raw)
			}
			for _, d := range docs {
				for _, file := range mdFiles {
					if matchWikiMetaToZipPath(d, file.path) {
						wikiMetaByPath[file.path] = d
					}
				}
			}
		}
	}

		if len(mdFiles) == 0 && zipKind == "confluence" {
		hasEntities := false
		for _, f := range zr.File {
			if strings.EqualFold(path.Base(strings.ReplaceAll(f.Name, "\\", "/")), "entities.xml") {
				hasEntities = true
				break
			}
		}
		if hasEntities {
			return s.importConfluenceEntitiesZip(ownerID, projectID, parentID, spaceID, zr)
		}
	}
	if len(mdFiles) == 0 {
		if zipKind == "confluence" {
			return nil, fmt.Errorf("%w: 检测到 Confluence 空间导出，但缺少 HTML/Markdown 页面。请改用 Confluence「导出为 HTML」后再导入（XML 实体包暂不解析）", ErrValidation)
		}
		return nil, fmt.Errorf("%w: ZIP 内没有可导入的 Markdown/HTML", ErrValidation)
	}
	// 先导入附件，建立相对路径 → /media/{id}
	relToMedia := map[string]string{}
	for rel, raw := range assetFiles {
		if strings.Count(rel, "/") > 8 {
			continue
		}
		mediaPath, err := s.importZipAsset(ownerID, path.Base(rel), raw)
		if err != nil || mediaPath == "" {
			continue
		}
		relToMedia[rel] = mediaPath
		relToMedia[path.Base(rel)] = mediaPath
		// URL 解码后的 key（Obsidian 常见空格）
		relToMedia[strings.ReplaceAll(rel, "%20", " ")] = mediaPath
	}

	folderCache := map[string]uuid.UUID{}
	titleToNode := map[string]string{}
	results := make([]NotionImportResult, 0, len(mdFiles))
	type pending struct {
		nodeID uuid.UUID
		html   string
		title  string
	}
	var pendings []pending
	for _, file := range mdFiles {
		meta, hasMeta := wikiMetaByPath[file.path]
		dir := path.Dir(file.path)
		if hasMeta && meta.URLPath != "" {
			segs := wikiFolderSegments(meta.URLPath)
			if len(segs) > 1 {
				// 末段是页面本身，前面的作为文件夹
				dir = path.Join(segs[:len(segs)-1]...)
			} else {
				dir = "."
			}
		}
		parent := parentID
		if dir != "." && dir != "" {
			parts := strings.Split(dir, "/")
			curParent := parentID
			built := ""
			for _, part := range parts {
				part = strings.TrimSpace(part)
				if part == "" {
					continue
				}
				built = path.Join(built, part)
				if id, ok := folderCache[built]; ok {
					cur := id
					curParent = &cur
					continue
				}
				folder, err := s.Create(ownerID, projectID, KnowledgeNodeInput{
					ParentID: curParent,
					SpaceID:  spaceID,
					NodeType: "folder",
					Title:    stripNotionID(part),
					Icon:     "📁",
				})
				if err != nil {
					results = append(results, NotionImportResult{
			Format: zipKind,Title: part, Error: err.Error()})
					continue
				}
				folderCache[built] = folder.ID
				curParent = &folder.ID
			}
			parent = curParent
		}
		base := stripNotionID(strings.TrimSuffix(path.Base(file.path), filepath.Ext(file.path)))
		if hasMeta && strings.TrimSpace(meta.Title) != "" {
			base = strings.TrimSpace(meta.Title)
		}
		html := ""
		ext := strings.ToLower(filepath.Ext(file.path))
		if ext == ".html" || ext == ".htm" {
			html = string(file.data)
		} else {
			html = markdownToHTML(string(file.data))
		}
		html = rewriteVaultRelativeMedia(html, file.path, relToMedia)
		created, err := s.createImportedDoc(ownerID, projectID, parent, spaceID, base, html)
		res := NotionImportResult{Title: base}
		if err != nil {
			res.Error = err.Error()
		} else {
			res.NodeID = created.ID.String()
			res.Note = "vault-zip"
			res.Format = zipKind
			if hasMeta {
				res.Note = zipKind + "-meta"
			}
			titleToNode[base] = created.ID.String()
			if created.DocumentID != nil {
				pendings = append(pendings, pending{nodeID: created.ID, html: html, title: base})
			}
		}
		results = append(results, res)
	}
	// 第二遍：用完整标题表把 [[wiki-link]] 写成可点击锚点。
	for _, pdoc := range pendings {
		rewritten := rewriteWikiLinksHTML(pdoc.html, titleToNode)
		if rewritten == pdoc.html {
			continue
		}
		node, err := s.getOwnedNode(ownerID, projectID, pdoc.nodeID)
		if err != nil || node.DocumentID == nil {
			continue
		}
		_ = s.saveDocHTML(ownerID, *node.DocumentID, htmlPayload(rewritten))
	}
	return results, nil
}

// stripNotionID 去掉 Notion 导出文件名末尾的 32 位 hex id。
func stripNotionID(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return "未命名"
	}
	parts := strings.Split(name, " ")
	if len(parts) < 2 {
		return name
	}
	last := parts[len(parts)-1]
	if len(last) == 32 && isHex(last) {
		return strings.TrimSpace(strings.Join(parts[:len(parts)-1], " "))
	}
	return name
}

func isHex(s string) bool {
	for _, r := range s {
		if (r < '0' || r > '9') && (r < 'a' || r > 'f') && (r < 'A' || r > 'F') {
			return false
		}
	}
	return true
}

// BuildExportTOCMarkdown 根据节点列表生成仅目录的 Markdown。
func BuildExportTOCMarkdown(spaceName string, nodes []model.KnowledgeNode) string {
	byParent := map[string][]model.KnowledgeNode{}
	roots := make([]model.KnowledgeNode, 0)
	for _, n := range nodes {
		if n.TrashedAt != nil {
			continue
		}
		if n.ParentID == nil {
			roots = append(roots, n)
			continue
		}
		key := n.ParentID.String()
		byParent[key] = append(byParent[key], n)
	}
	var b strings.Builder
	b.WriteString("# ")
	b.WriteString(spaceName)
	b.WriteString(" · 目录\n\n")
	var walk func(list []model.KnowledgeNode, depth int)
	walk = func(list []model.KnowledgeNode, depth int) {
		for _, n := range list {
			b.WriteString(strings.Repeat("  ", depth))
			b.WriteString("- ")
			b.WriteString(n.Icon)
			b.WriteString(" ")
			b.WriteString(n.Title)
			if n.NodeType != "" {
				b.WriteString(" （")
				b.WriteString(n.NodeType)
				b.WriteString("）")
			}
			b.WriteByte('\n')
			walk(byParent[n.ID.String()], depth+1)
		}
	}
	walk(roots, 0)
	return b.String()
}


// fillFolderPaths 给检索结果补目录面包屑。
func (s *KnowledgeService) fillFolderPaths(hits []KnowledgeSearchHit) {
	if len(hits) == 0 {
		return
	}
	ids := make([]uuid.UUID, 0, len(hits))
	for _, h := range hits {
		if id, err := uuid.Parse(h.NodeID); err == nil {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return
	}
	var nodes []model.KnowledgeNode
	if err := s.db.Where("id IN ?", ids).Find(&nodes).Error; err != nil {
		return
	}
	byID := map[uuid.UUID]model.KnowledgeNode{}
	projectIDs := map[uuid.UUID]struct{}{}
	for _, n := range nodes {
		byID[n.ID] = n
		projectIDs[n.ProjectID] = struct{}{}
	}
	// 预取同项目节点，供向上走父链（限制数量避免扫全库）。
	var all []model.KnowledgeNode
	for pid := range projectIDs {
		var chunk []model.KnowledgeNode
		_ = s.db.Select("id, parent_id, title, project_id").Where("project_id = ? AND trashed_at IS NULL", pid).Find(&chunk).Error
		all = append(all, chunk...)
	}
	for _, n := range all {
		byID[n.ID] = n
	}
	for i := range hits {
		id, err := uuid.Parse(hits[i].NodeID)
		if err != nil {
			continue
		}
		node, ok := byID[id]
		if !ok {
			continue
		}
		parts := []string{}
		seen := map[uuid.UUID]struct{}{}
		cur := node.ParentID
		for cur != nil {
			if _, dup := seen[*cur]; dup {
				break
			}
			seen[*cur] = struct{}{}
			pnode, ok := byID[*cur]
			if !ok {
				break
			}
			parts = append([]string{pnode.Title}, parts...)
			cur = pnode.ParentID
			if len(parts) > 12 {
				break
			}
		}
		if len(parts) > 0 {
			hits[i].FolderPath = strings.Join(parts, " / ")
		}
	}
}

// ExportSubtreeMarkdown 只导出以 rootID 为根的子树（含根节点）。
// 按调用者可见性裁剪：TreeInSpace 已过滤不可见节点；此处再显式跳过 nodeVisible=false，
// 避免导出夹带私有子树正文目录。
func (s *KnowledgeService) ExportSubtreeMarkdown(ownerID, projectID, rootID uuid.UUID) (string, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return "", err
	}
	root, err := s.getReadableNode(ownerID, projectID, rootID)
	if err != nil {
		return "", err
	}
	nodes, err := s.TreeInSpace(ownerID, projectID, root.SpaceID)
	if err != nil {
		return "", err
	}
	byParent := map[uuid.UUID][]model.KnowledgeNode{}
	byID := map[uuid.UUID]model.KnowledgeNode{}
	for _, n := range nodes {
		if !s.nodeVisible(ownerID, n) {
			continue
		}
		byID[n.ID] = n
		if n.ParentID != nil {
			byParent[*n.ParentID] = append(byParent[*n.ParentID], n)
		}
	}
	keep := map[uuid.UUID]struct{}{root.ID: {}}
	var walkCollect func(id uuid.UUID)
	walkCollect = func(id uuid.UUID) {
		for _, child := range byParent[id] {
			keep[child.ID] = struct{}{}
			walkCollect(child.ID)
		}
	}
	walkCollect(root.ID)
	filtered := make([]model.KnowledgeNode, 0, len(keep))
	for id := range keep {
		if n, ok := byID[id]; ok {
			filtered = append(filtered, n)
		}
	}
	title := root.Title
	if root.SpaceID != nil {
		var sp model.KnowledgeSpace
		if s.db.Where("id = ?", *root.SpaceID).First(&sp).Error == nil {
			title = sp.Name + " / " + root.Title
		}
	}
	return BuildExportTOCMarkdown(title, filtered) + "\n", nil
}

// PublicSpaceSnapshot 返回公开空间的元信息与可见树（仅 IsPublic=true）。
// 私有节点及其子孙一律不出现在快照中（即使子节点自身 visibility=space）。
func (s *KnowledgeService) PublicSpaceSnapshot(spaceID uuid.UUID) (*model.KnowledgeSpace, []model.KnowledgeNode, error) {
	var sp model.KnowledgeSpace
	if err := s.db.Where("id = ?", spaceID).First(&sp).Error; err != nil {
		return nil, nil, ErrNodeNotFound
	}
	if !sp.IsPublic {
		return nil, nil, ErrSpaceForbidden
	}
	var nodes []model.KnowledgeNode
	if err := s.db.Where("project_id = ? AND space_id = ? AND trashed_at IS NULL AND archived_at IS NULL", sp.ProjectID, sp.ID).
		Order("sort_order ASC, created_at ASC").Find(&nodes).Error; err != nil {
		return nil, nil, err
	}
	hidden := map[uuid.UUID]bool{}
	for _, n := range nodes {
		if strings.EqualFold(n.Visibility, "private") {
			hidden[n.ID] = true
		}
	}
	// 多轮标记：父在 hidden 则子也 hidden（树可能无序）。
	changed := true
	for changed {
		changed = false
		for _, n := range nodes {
			if hidden[n.ID] || n.ParentID == nil {
				continue
			}
			if hidden[*n.ParentID] {
				hidden[n.ID] = true
				changed = true
			}
		}
	}
	out := make([]model.KnowledgeNode, 0, len(nodes))
	for _, n := range nodes {
		if hidden[n.ID] {
			continue
		}
		out = append(out, n)
	}
	return &sp, out, nil
}

// PublicDocView 公开门户只读正文（不暴露私有/草稿策略字段）。
type PublicDocView struct {
	NodeID   string `json:"nodeId"`
	Title    string `json:"title"`
	NodeType string `json:"nodeType"`
	Kind     string `json:"kind"`
	HTML     string `json:"html,omitempty"`
	Markdown string `json:"markdown,omitempty"`
}

// PublicNodeDocument 按公开快照取节点只读正文；不在快照内（私有或子孙）则 NotFound。
func (s *KnowledgeService) PublicNodeDocument(spaceID, nodeID uuid.UUID) (*PublicDocView, error) {
	_, nodes, err := s.PublicSpaceSnapshot(spaceID)
	if err != nil {
		return nil, err
	}
	var node *model.KnowledgeNode
	for i := range nodes {
		if nodes[i].ID == nodeID {
			node = &nodes[i]
			break
		}
	}
	if node == nil {
		return nil, ErrNodeNotFound
	}
	view := &PublicDocView{
		NodeID:   node.ID.String(),
		Title:    node.Title,
		NodeType: node.NodeType,
		Kind:     "doc",
	}
	docID := node.DocumentID
	if node.NodeType == "shortcut" {
		// 快捷方式创建时复制了目标的 DocumentID；目标不在公开快照（私有/私有父下/回收/归档/跨空间）时
		// 绝不能回落到快捷方式自身的 DocumentID，否则会把私有正文公开。
		docID = nil
		found := false
		if node.TargetNodeID != nil {
			for i := range nodes {
				if nodes[i].ID == *node.TargetNodeID {
					found = true
					docID = nodes[i].DocumentID
					view.Title = nodes[i].Title
					view.NodeType = nodes[i].NodeType
					break
				}
			}
		}
		if !found {
			return nil, ErrNodeNotFound
		}
	}
	if docID == nil {
		return view, nil
	}
	var doc model.CanvasDocument
	if err := s.db.Where("id = ?", *docID).First(&doc).Error; err != nil {
		return nil, ErrNodeNotFound
	}
	if doc.CanvasType != "" && doc.CanvasType != "doc" {
		view.Kind = "canvas"
		// 公开门户暂只提供富文本 HTML；画布不下发完整 JSON，避免误暴露。
		view.HTML = ""
		return view, nil
	}
	html := documentHTML(&doc)
	if redacted, err := redactShareOrPublicHTML(s.db, doc.ID, html); err == nil {
		html = redacted
	}
	view.HTML = html
	// 条 50：公开门户不回传可能含 hidden 块原文的 markdown 派生字段。
	if hidden, herr := loadHiddenBlockIDs(s.db, doc.ID); herr != nil {
		return nil, herr
	} else if len(hidden) > 0 {
		view.Markdown = ""
	} else {
		view.Markdown = doc.ContentMarkdown
	}
	return view, nil
}

// PublicNodeDocumentBySlug 短链空间下的公开节点正文。
func (s *KnowledgeService) PublicNodeDocumentBySlug(slug string, nodeID uuid.UUID) (*PublicDocView, error) {
	sp, _, err := s.PublicSpaceBySlug(slug)
	if err != nil {
		return nil, err
	}
	return s.PublicNodeDocument(sp.ID, nodeID)
}

// PublicNodeDocumentByHost 自定义域名空间下的公开节点正文。
func (s *KnowledgeService) PublicNodeDocumentByHost(host string, nodeID uuid.UUID) (*PublicDocView, error) {
	sp, _, err := s.PublicSpaceByHost(host)
	if err != nil {
		return nil, err
	}
	return s.PublicNodeDocument(sp.ID, nodeID)
}

// ReplaceAttachmentFile 替换附件节点文件内容，保持 nodeId / 外链不变。
func (s *KnowledgeService) ReplaceAttachmentFile(ownerID, projectID, nodeID uuid.UUID, path, filename string, size int64, mimeType string) (*model.KnowledgeNode, error) {
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	if node.NodeType != "attachment" {
		return nil, fmt.Errorf("%w: 仅附件节点可替换文件", ErrValidation)
	}
	if err := s.assertSpaceQuotaForAttachment(node.SpaceID, size); err != nil {
		return nil, err
	}
	asset, err := s.requireOwnedMediaAsset(ownerID, path)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(filename)
	if name == "" {
		name = asset.OriginalName
	}
	if name == "" {
		name = node.Title
	}
	mime := strings.TrimSpace(mimeType)
	if mime == "" {
		mime = asset.MimeType
	}
	if size <= 0 {
		size = asset.SizeBytes
	}
	// 保留上一版文件到 history，便于附件版本回看（不另建媒体版本表）。
	history := []map[string]any{}
	if prev, err := s.GetNodeData(ownerID, projectID, nodeID); err == nil && prev != nil {
		var old struct {
			Files   []map[string]any `json:"files"`
			History []map[string]any `json:"history"`
		}
		_ = json.Unmarshal(prev.Data, &old)
		history = old.History
		for _, f := range old.Files {
			f["replacedAt"] = time.Now().UTC().Format(time.RFC3339)
			history = append(history, f)
		}
		if len(history) > 20 {
			history = history[len(history)-20:]
		}
	}
	payload, _ := json.Marshal(map[string]any{
		"files": []map[string]any{{
			"path":     path,
			"filename": name,
			"size":     size,
			"mimeType": mime,
		}},
		"history": history,
	})
	if _, err := s.SaveNodeData(ownerID, projectID, nodeID, "attachment", payload); err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	updates := map[string]any{"updated_at": now, "title": name}
	if err := s.db.Model(&model.KnowledgeNode{}).Where("id = ?", nodeID).Updates(updates).Error; err != nil {
		return nil, err
	}
	node.Title = name
	node.UpdatedAt = now
	return node, nil
}


// DeleteSpacePreview 删除前预览影响面：节点、分享链接、私有节点。
type DeleteSpacePreview struct {
	SpaceID      string `json:"spaceId"`
	SpaceName    string `json:"spaceName"`
	NodeCount    int64  `json:"nodeCount"`
	ShareCount   int64  `json:"shareCount"`
	PrivateCount int64  `json:"privateCount"`
	Message      string `json:"message"`
}

func (s *KnowledgeService) PreviewDeleteSpace(ownerID, projectID, spaceID uuid.UUID) (*DeleteSpacePreview, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	sp, err := s.loadSpace(ownerID, projectID, spaceID)
	if err != nil {
		return nil, err
	}
	var nodeCount, privateCount int64
	_ = s.db.Model(&model.KnowledgeNode{}).Where("space_id = ? AND trashed_at IS NULL", sp.ID).Count(&nodeCount).Error
	_ = s.db.Model(&model.KnowledgeNode{}).Where("space_id = ? AND trashed_at IS NULL AND visibility = ?", sp.ID, "private").Count(&privateCount).Error
	var shareCount int64
	_ = s.db.Table("kb_shares AS sh").
		Joins("JOIN kb_nodes n ON n.document_id = sh.document_id").
		Where("n.space_id = ? AND n.trashed_at IS NULL", sp.ID).
		Count(&shareCount).Error
	msg := fmt.Sprintf("将把 %d 个节点移入回收站；其中私有节点 %d 个；关联分享链接约 %d 条将随文档失效。知识库卡片本身不可恢复。", nodeCount, privateCount, shareCount)
	return &DeleteSpacePreview{
		SpaceID: sp.ID.String(), SpaceName: sp.Name,
		NodeCount: nodeCount, ShareCount: shareCount, PrivateCount: privateCount, Message: msg,
	}, nil
}

// TreeChildren 懒加载：只返回某一父节点下的直接子节点（parentID 为空=根级）。
//
// 条 12 后续：这里原来是「假懒加载」—— 先 TreeInSpace 全量拉整棵树
// （带文档 JOIN + 逐行 regexp_replace 字数统计），再在内存里按 parent_id 过滤。
// 于是每次展开一个文件夹，后端都要重跑一次全表查询：懒加载只省了前端 DOM，
// 没省后端负载。
//
// 现在改成真正的服务端过滤：
//   - SQL 层按 parent_id 过滤（走 idx_kn_project_parent 复合索引）；
//   - 只查这一批节点需要的列，字数统计仍算（目录按字数排序要用），
//     但**不再扫全表**。
//
// 可见性：父节点先做一次完整校验（含 8 层祖先链），子节点只判自身 ——
// 依据见 knowledge_visibility.go 顶端的蕴含关系证明，
// 与 nodeVisible 逐节点查库的结果完全一致。
func (s *KnowledgeService) TreeChildren(ownerID, projectID uuid.UUID, spaceID, parentID *uuid.UUID) ([]model.KnowledgeNode, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	// 可见性骨架：只取 5 个轻量列，不 JOIN 文档表。
	idx, err := s.buildNodeVisibilityIndex(projectID, ownerID)
	if err != nil {
		return nil, err
	}
	// 父节点校验：根级（parentID == nil）没有父节点要校验；
	// 指定父节点时，它自己必须可见，否则整个子树都不可见。
	if parentID != nil {
		parentRow, err := s.nodeByIDForVisibility(*parentID)
		if err != nil {
			return nil, err
		}
		if !idx.visible(*parentRow) {
			// 父节点不可见 ⇒ 子节点也不可见（父链继承）。返回空，不泄露存在性。
			return []model.KnowledgeNode{}, nil
		}
	}

	// SQL 层按 parent_id 过滤，只查这一批。
	query, args := s.treeQuery(spaceID)
	// treeQuery 的参数顺序：文档 JOIN 的 owner、project_id、空间过滤。
	fullArgs := append([]any{ownerID, projectID}, args...)
	if parentID == nil {
		query = injectTreeWhere(query, " AND n.parent_id IS NULL")
	} else {
		query = injectTreeWhere(query, " AND n.parent_id = ?")
		fullArgs = append(fullArgs, *parentID)
	}

	var rows []treeNodeRow
	if err := s.db.Raw(query, fullArgs...).Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]model.KnowledgeNode, 0, len(rows))
	for _, row := range rows {
		n := row.toNode()
		// 父节点已确认可见 ⇒ 子节点只看自身。
		if !idx.visibleSelf(n) {
			continue
		}
		out = append(out, n)
	}
	return out, nil
}

// nodeByIDForVisibility 取一个节点（只取可见性判定需要的列）。
func (s *KnowledgeService) nodeByIDForVisibility(nodeID uuid.UUID) (*model.KnowledgeNode, error) {
	var node model.KnowledgeNode
	if err := s.db.Select("id", "project_id", "parent_id", "visibility", "allowed_users", "created_by").
		Where("id = ?", nodeID).First(&node).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrNodeNotFound
		}
		return nil, err
	}
	return &node, nil
}

// NormalizeTitlePinyin 服务端规范化：去空白、小写拉丁；含汉字时生成「标题原文 + 拉丁片段」可检索键。
// 完整拼音仍可由前端 pinyin-pro 覆盖写入；这里保证空拼音不会一直空。
func NormalizeTitlePinyin(title string) string {
	title = strings.TrimSpace(title)
	if title == "" {
		return ""
	}
	var b strings.Builder
	lastHan := false
	for _, r := range strings.ToLower(title) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			if lastHan {
				b.WriteByte(' ')
			}
			b.WriteRune(r)
			lastHan = false
		case r == ' ', r == '	':
			b.WriteByte(' ')
			lastHan = false
		case r >= 0x4e00 && r <= 0x9fff:
			// 连续汉字连写，便于子串命中；与拉丁片段之间空格分隔。
			b.WriteRune(r)
			lastHan = true
		default:
			lastHan = false
		}
	}
	out := strings.Join(strings.Fields(b.String()), " ")
	if utf8.RuneCountInString(out) > 255 {
		rs := []rune(out)
		out = string(rs[:255])
	}
	return out
}

// BackfillMissingPinyin 给拼音为空的节点回填规范化键，返回更新条数。
func (s *KnowledgeService) BackfillMissingPinyin(ownerID, projectID uuid.UUID) (int, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return 0, err
	}
	var nodes []model.KnowledgeNode
	if err := s.db.Where("project_id = ? AND trashed_at IS NULL AND (pinyin = '' OR pinyin IS NULL)", projectID).
		Limit(2000).Find(&nodes).Error; err != nil {
		return 0, err
	}
	n := 0
	for _, node := range nodes {
		key := NormalizeTitlePinyin(node.Title)
		if key == "" || key == node.Pinyin {
			continue
		}
		if err := s.db.Model(&model.KnowledgeNode{}).Where("id = ?", node.ID).
			Updates(map[string]any{"pinyin": key, "updated_at": time.Now().UTC()}).Error; err != nil {
			continue
		}
		n++
	}
	return n, nil
}

// RepairDanglingReferences 一键清理失效引用行（目标缺失或在回收站）。
func (s *KnowledgeService) RepairDanglingReferences(ownerID, projectID uuid.UUID, spaceID *uuid.UUID) (int, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return 0, err
	}
	refs, err := s.DanglingReferences(projectID, spaceID)
	if err != nil {
		return 0, err
	}
	if len(refs) == 0 {
		return 0, nil
	}
	ids := make([]uuid.UUID, 0, len(refs))
	seen := map[string]struct{}{}
	for _, r := range refs {
		key := r.SourceDocID.String() + ":" + r.TargetDocID.String() + ":" + r.RefType
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		// 按源+目标删引用行
		res := s.db.Where("source_doc_id = ? AND target_doc_id = ?", r.SourceDocID, r.TargetDocID).
			Delete(&model.PageReference{})
		if res.Error != nil {
			return 0, res.Error
		}
		ids = append(ids, r.TargetDocID)
	}
	return len(ids), nil
}

// EffectiveVersionKeep 空间级版本保留条数；0 表示沿用全局 VersionKeep。
func EffectiveVersionKeep(spaceKeep int) int {
	if spaceKeep <= 0 {
		return VersionKeep
	}
	if spaceKeep > 500 {
		return 500
	}
	return spaceKeep
}


// PackAttachmentsZip 按空间（可选）打包附件节点文件；tag 非空时只保留标签命中的文档旁挂附件（标题/摘要含标签）。
func (s *KnowledgeService) PackAttachmentsZip(ownerID, projectID uuid.UUID, spaceID *uuid.UUID, tag string) ([]byte, string, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, "", err
	}
	nodes, err := s.TreeInSpace(ownerID, projectID, spaceID)
	if err != nil {
		return nil, "", err
	}
	tag = strings.TrimSpace(strings.ToLower(tag))
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	used := map[string]int{}
	packed := 0
	var index strings.Builder
	index.WriteString("# 附件打包清单\n\n")
	for _, node := range nodes {
		if node.NodeType != "attachment" {
			continue
		}
		if tag != "" {
			hay := strings.ToLower(node.Title + " " + node.Summary + " " + node.Alias)
			if !strings.Contains(hay, tag) {
				continue
			}
		}
		dataRow, err := s.GetNodeData(ownerID, projectID, node.ID)
		if err != nil || dataRow == nil {
			continue
		}
		var payload struct {
			Files []struct {
				Path     string `json:"path"`
				Filename string `json:"filename"`
			} `json:"files"`
		}
		_ = json.Unmarshal(dataRow.Data, &payload)
		for _, f := range payload.Files {
			path := strings.TrimSpace(f.Path)
			if path == "" {
				continue
			}
			asset, err := s.requireOwnedMediaAsset(ownerID, path)
			if err != nil || s.mediaLib == nil {
				index.WriteString(fmt.Sprintf("- %s ：无法读取 %s（%v）\n", node.Title, path, err))
				continue
			}
			rc, err := s.mediaLib.OpenOwned(context.Background(), ownerID, asset.ID)
			if err != nil {
				index.WriteString(fmt.Sprintf("- %s ：打开失败 %s（%v）\n", node.Title, path, err))
				continue
			}
			raw, err := io.ReadAll(io.LimitReader(rc.Body, 64<<20))
			_ = rc.Body.Close()
			if err != nil {
				continue
			}
			name := f.Filename
			if name == "" {
				name = asset.OriginalName
			}
			if name == "" {
				name = node.Title
			}
			safe := exportFileName(name, asset.ID.String(), used)
			w, err := zw.Create("files/" + safe)
			if err != nil {
				continue
			}
			if _, err := w.Write(raw); err != nil {
				continue
			}
			packed++
			index.WriteString(fmt.Sprintf("- %s → files/%s\n", node.Title, safe))
		}
	}
	w, _ := zw.Create("README.md")
	_, _ = w.Write([]byte(index.String()))
	if err := zw.Close(); err != nil {
		return nil, "", err
	}
	if packed == 0 {
		return nil, "", fmt.Errorf("%w: 没有可打包的附件文件", ErrValidation)
	}
	return buf.Bytes(), "attachments.zip", nil
}

// OrphanCleanupReport 孤儿节点清理结果。
type OrphanCleanupReport struct {
	Found   int64  `json:"found"`
	Deleted int64  `json:"deleted"`
	Message string `json:"message"`
}

// PreviewOrphanNodes 预览将删除的无主项目节点数（不删除）。
func (s *KnowledgeService) PreviewOrphanNodes() (*OrphanCleanupReport, error) {
	var count int64
	err := s.db.Raw(`SELECT COUNT(1) FROM kb_nodes WHERE project_id NOT IN (SELECT id FROM core_projects)`).Scan(&count).Error
	if err != nil {
		if missingRelation(err) {
			return &OrphanCleanupReport{Message: "无可清理项"}, nil
		}
		return nil, err
	}
	return &OrphanCleanupReport{Found: count, Message: fmt.Sprintf("发现 %d 个所属项目已不存在的目录节点", count)}, nil
}

// PurgeOrphanNodesReport 执行清理并返回可观测报告。
func (s *KnowledgeService) PurgeOrphanNodesReport() (*OrphanCleanupReport, error) {
	prev, err := s.PreviewOrphanNodes()
	if err != nil {
		return nil, err
	}
	n, err := s.PurgeOrphanNodes()
	if err != nil {
		return nil, err
	}
	return &OrphanCleanupReport{Found: prev.Found, Deleted: n, Message: fmt.Sprintf("已删除 %d 个孤儿节点（预检 %d）", n, prev.Found)}, nil
}

// ExpiredShare 过期分享摘要。
type ExpiredShare struct {
	ID        string `json:"id"`
	DocumentID string `json:"documentId"`
	Role      string `json:"role"`
	ExpiresAt string `json:"expiresAt"`
}

// ListExpiredShares 列出项目内已过期、未撤销的分享链接。
func (s *KnowledgeService) ListExpiredShares(ownerID, projectID uuid.UUID) ([]ExpiredShare, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	var rows []model.KnowledgeShare
	if err := s.db.Where("project_id = ? AND expires_at IS NOT NULL AND expires_at < ? AND revoked_at IS NULL", projectID, now).
		Order("expires_at ASC").Limit(500).Find(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]ExpiredShare, 0, len(rows))
	for _, sh := range rows {
		exp := ""
		if sh.ExpiresAt != nil {
			exp = sh.ExpiresAt.Format(time.RFC3339)
		}
		docID := ""
		if sh.DocumentID != nil {
			docID = sh.DocumentID.String()
		}
		out = append(out, ExpiredShare{ID: sh.ID.String(), DocumentID: docID, Role: sh.Role, ExpiresAt: exp})
	}
	return out, nil
}

// PurgeExpiredShares 批量撤销项目内过期分享，返回撤销条数。
func (s *KnowledgeService) PurgeExpiredShares(ownerID, projectID uuid.UUID) (int, error) {
	rows, err := s.ListExpiredShares(ownerID, projectID)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, row := range rows {
		id, err := uuid.Parse(row.ID)
		if err != nil {
			continue
		}
		if err := s.RevokeShare(ownerID, id); err != nil {
			continue
		}
		n++
	}
	return n, nil
}


// RestoreAttachmentVersion 把 history 中第 index 条（0=最早）恢复为当前文件，节点 ID 不变。
// 当前 files 会压入 history；被恢复的那条从 history 移除。
func (s *KnowledgeService) RestoreAttachmentVersion(ownerID, projectID, nodeID uuid.UUID, index int) (*model.KnowledgeNode, error) {
	node, err := s.getWritableNode(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	if node.NodeType != "attachment" {
		return nil, fmt.Errorf("%w: 仅附件节点可回滚版本", ErrValidation)
	}
	prev, err := s.GetNodeData(ownerID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	var old struct {
		Files   []map[string]any `json:"files"`
		History []map[string]any `json:"history"`
	}
	if prev != nil {
		_ = json.Unmarshal(prev.Data, &old)
	}
	if index < 0 || index >= len(old.History) {
		return nil, fmt.Errorf("%w: 历史版本不存在", ErrValidation)
	}
	target := old.History[index]
	path, _ := target["path"].(string)
	path = strings.TrimSpace(path)
	if path == "" {
		return nil, fmt.Errorf("%w: 历史版本缺少文件路径", ErrValidation)
	}
	if _, err := s.requireOwnedMediaAsset(ownerID, path); err != nil {
		return nil, err
	}
	history := make([]map[string]any, 0, len(old.History)+len(old.Files))
	for i, h := range old.History {
		if i == index {
			continue
		}
		history = append(history, h)
	}
	now := time.Now().UTC().Format(time.RFC3339)
	for _, f := range old.Files {
		f["replacedAt"] = now
		history = append(history, f)
	}
	if len(history) > 20 {
		history = history[len(history)-20:]
	}
	// 规范化当前 files 字段名，兼容 name/filename、mime/mimeType。
	filename, _ := target["filename"].(string)
	if filename == "" {
		filename, _ = target["name"].(string)
	}
	mime, _ := target["mimeType"].(string)
	if mime == "" {
		mime, _ = target["mime"].(string)
	}
	var size int64
	switch v := target["size"].(type) {
	case float64:
		size = int64(v)
	case int64:
		size = v
	case int:
		size = int64(v)
	}
	payload, _ := json.Marshal(map[string]any{
		"files": []map[string]any{{
			"path":     path,
			"filename": filename,
			"size":     size,
			"mimeType": mime,
		}},
		"history": history,
	})
	if _, err := s.SaveNodeData(ownerID, projectID, nodeID, "attachment", payload); err != nil {
		return nil, err
	}
	updates := map[string]any{"updated_at": time.Now().UTC()}
	if filename != "" {
		updates["title"] = filename
		node.Title = filename
	}
	if err := s.db.Model(&model.KnowledgeNode{}).Where("id = ?", nodeID).Updates(updates).Error; err != nil {
		return nil, err
	}
	return node, nil
}

// MediaOrphanItem 是一条可清理的媒体孤儿。
type MediaOrphanItem struct {
	AssetID string `json:"assetId"`
	Name    string `json:"name"`
	Path    string `json:"path"`
	Size    int64  `json:"size"`
}

// MediaOrphanReport 是媒体孤儿预览/清理报告。
type MediaOrphanReport struct {
	Found   int              `json:"found"`
	Deleted int              `json:"deleted"`
	Items   []MediaOrphanItem `json:"items"`
	Message string           `json:"message"`
}

// collectReferencedMediaIDs 收集仍被引用的媒体 ID：媒体引用表 + 节点数据 + 文档正文。
func (s *KnowledgeService) collectReferencedMediaIDs(ownerID uuid.UUID) (map[uuid.UUID]struct{}, error) {
	out := map[uuid.UUID]struct{}{}
	var refIDs []uuid.UUID
	if err := s.db.Model(&model.MediaReference{}).Where("user_id = ?", ownerID).Distinct().Pluck("asset_id", &refIDs).Error; err != nil {
		if !missingRelation(err) {
			return nil, err
		}
	}
	for _, id := range refIDs {
		out[id] = struct{}{}
	}
	type blob struct{ Data []byte }
	var blobs []blob
	// 只扫「节点仍在」的 node_data：节点删除后残留数据不算引用，否则媒体孤儿永远清不掉。
	if err := s.db.Table("kb_node_data").Select("kb_node_data.data").
		Joins("JOIN kb_nodes ON kb_nodes.id = kb_node_data.node_id").
		Find(&blobs).Error; err != nil {
		blobs = nil
		_ = s.db.Table("kb_node_data").Select("data").Find(&blobs).Error
	}
	extractMediaIDs := func(raw []byte) {
		text := string(raw)
		for {
			i := strings.Index(text, "/media/")
			if i < 0 {
				break
			}
			rest := text[i+len("/media/"):]
			end := 0
			for end < len(rest) && ((rest[end] >= '0' && rest[end] <= '9') || (rest[end] >= 'a' && rest[end] <= 'f') || (rest[end] >= 'A' && rest[end] <= 'F') || rest[end] == '-') {
				end++
			}
			if id, err := uuid.Parse(rest[:end]); err == nil {
				out[id] = struct{}{}
			}
			if end == 0 {
				text = rest
			} else {
				text = rest[end:]
			}
		}
	}
	for _, b := range blobs {
		extractMediaIDs(b.Data)
	}
	var docs []blob
	_ = s.db.Table("canvas_documents").Select("current_data AS data").
		Where("owner_user_id = ?", ownerID).Find(&docs).Error
	for _, d := range docs {
		extractMediaIDs(d.Data)
	}
	return out, nil
}

// PreviewMediaOrphans 列出用户媒体库中未被任何引用指向的孤儿文件（预览，不删）。
func (s *KnowledgeService) PreviewMediaOrphans(ownerID, projectID uuid.UUID) (*MediaOrphanReport, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	refs, err := s.collectReferencedMediaIDs(ownerID)
	if err != nil {
		return nil, err
	}
	var assets []model.MediaAsset
	if err := s.db.Where("user_id = ?", ownerID).Order("created_at DESC").Limit(2000).Find(&assets).Error; err != nil {
		return nil, err
	}
	items := make([]MediaOrphanItem, 0)
	for _, a := range assets {
		if _, ok := refs[a.ID]; ok {
			continue
		}
		items = append(items, MediaOrphanItem{
			AssetID: a.ID.String(),
			Name:    a.OriginalName,
			Path:    "/media/" + a.ID.String(),
			Size:    a.SizeBytes,
		})
		if len(items) >= 200 {
			break
		}
	}
	msg := fmt.Sprintf("发现 %d 个未被文档/附件节点引用的媒体文件", len(items))
	if len(items) == 0 {
		msg = "没有可清理的媒体孤儿文件"
	}
	return &MediaOrphanReport{Found: len(items), Items: items, Message: msg}, nil
}

// PurgeMediaOrphans 清理预览中的媒体孤儿；仍被引用的不会删除。
func (s *KnowledgeService) PurgeMediaOrphans(ownerID, projectID uuid.UUID) (*MediaOrphanReport, error) {
	prev, err := s.PreviewMediaOrphans(ownerID, projectID)
	if err != nil {
		return nil, err
	}
	deleted := 0
	kept := make([]MediaOrphanItem, 0)
	for _, item := range prev.Items {
		id, err := uuid.Parse(item.AssetID)
		if err != nil {
			kept = append(kept, item)
			continue
		}
		// 二次确认：引用表仍为空才删。
		var n int64
		_ = s.db.Model(&model.MediaReference{}).Where("user_id = ? AND asset_id = ?", ownerID, id).Count(&n).Error
		if n > 0 {
			kept = append(kept, item)
			continue
		}
		if s.mediaLib != nil {
			if err := s.mediaLib.Delete(context.Background(), ownerID, id); err != nil {
				kept = append(kept, item)
				continue
			}
		} else {
			if err := s.db.Where("user_id = ? AND id = ?", ownerID, id).Delete(&model.MediaAsset{}).Error; err != nil {
				kept = append(kept, item)
				continue
			}
		}
		deleted++
	}
	msg := fmt.Sprintf("已清理 %d 个媒体孤儿文件", deleted)
	if deleted == 0 {
		msg = "没有删除任何媒体文件"
	}
	return &MediaOrphanReport{Found: prev.Found, Deleted: deleted, Items: kept, Message: msg}, nil
}

// RecordAttachmentDownload 记录附件下载/打包事件，供管理端下载日志入口读取。
func (s *KnowledgeService) RecordAttachmentDownload(ownerID, projectID uuid.UUID, nodeID *uuid.UUID, detail string) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return err
	}
	payload := strings.TrimSpace(detail)
	if payload == "" {
		payload = "{}"
	}
	return s.AppendEvent(s.db, projectID, "attachment.download", nodeID, nil, ownerID, payload)
}

// AttachmentDownloadLog 是一条附件下载日志。
type AttachmentDownloadLog struct {
	ID        string `json:"id"`
	NodeID    string `json:"nodeId"`
	ActorID   string `json:"actorId"`
	Payload   string `json:"payload"`
	CreatedAt string `json:"createdAt"`
}

// ListAttachmentDownloads 返回项目内最近的附件下载/打包事件。
func (s *KnowledgeService) ListAttachmentDownloads(ownerID, projectID uuid.UUID, limit int) ([]AttachmentDownloadLog, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	var rows []model.KnowledgeEvent
	err := s.db.Where("project_id = ? AND event_type = ?", projectID, "attachment.download").
		Order("created_at DESC").Limit(limit).Find(&rows).Error
	if err != nil {
		if missingRelation(err) {
			return []AttachmentDownloadLog{}, nil
		}
		return nil, err
	}
	out := make([]AttachmentDownloadLog, 0, len(rows))
	for _, r := range rows {
		nid := ""
		if r.NodeID != nil {
			nid = r.NodeID.String()
		}
		out = append(out, AttachmentDownloadLog{
			ID:        r.ID.String(),
			NodeID:    nid,
			ActorID:   r.ActorUserID.String(),
			Payload:   r.Payload,
			CreatedAt: r.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	return out, nil
}


func (s *KnowledgeService) importZipAsset(ownerID uuid.UUID, name string, raw []byte) (string, error) {
	if s.mediaLib == nil || len(raw) == 0 {
		return "", nil
	}
	mime := "application/octet-stream"
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".png":
		mime = "image/png"
	case ".jpg", ".jpeg":
		mime = "image/jpeg"
	case ".gif":
		mime = "image/gif"
	case ".webp":
		mime = "image/webp"
	case ".svg":
		mime = "image/svg+xml"
	case ".pdf":
		mime = "application/pdf"
	}
	saved, err := s.mediaLib.Save(context.Background(), ownerID, media.SaveInput{
		OriginalName: name,
		MimeType:     mime,
		Body:         bytes.NewReader(raw),
	})
	if err != nil {
		return "", err
	}
	if saved.InsertedPath != "" {
		return saved.InsertedPath, nil
	}
	return "/media/" + saved.ID, nil
}

var vaultMdImgRe = regexp.MustCompile(`!\[[^\]]*\]\(([^)]+)\)`)
var vaultHTMLImgRe = regexp.MustCompile(`(?i)<img[^>]+src=["']([^"']+)["']`)

// rewriteVaultRelativeMedia 把 Markdown/HTML 里的相对附件路径换成 /media/{id}。
func rewriteVaultRelativeMedia(html, mdPath string, relToMedia map[string]string) string {
	if len(relToMedia) == 0 {
		return html
	}
	dir := path.Dir(mdPath)
	resolve := func(ref string) string {
		ref = strings.TrimSpace(ref)
		if ref == "" || strings.HasPrefix(ref, "http://") || strings.HasPrefix(ref, "https://") || strings.HasPrefix(ref, "/media/") || strings.HasPrefix(ref, "data:") {
			return ""
		}
		ref = strings.Split(ref, "?")[0]
		ref = strings.ReplaceAll(ref, "%20", " ")
		candidates := []string{ref, path.Clean(path.Join(dir, ref)), path.Base(ref)}
		for _, c := range candidates {
			if m, ok := relToMedia[c]; ok {
				return m
			}
		}
		return ""
	}
	html = vaultHTMLImgRe.ReplaceAllStringFunc(html, func(raw string) string {
		m := vaultHTMLImgRe.FindStringSubmatch(raw)
		if len(m) < 2 {
			return raw
		}
		if media := resolve(m[1]); media != "" {
			return strings.Replace(raw, m[1], media, 1)
		}
		return raw
	})
	// 若仍是 md 源码残留的图片语法
	html = vaultMdImgRe.ReplaceAllStringFunc(html, func(raw string) string {
		m := vaultMdImgRe.FindStringSubmatch(raw)
		if len(m) < 2 {
			return raw
		}
		if media := resolve(m[1]); media != "" {
			return strings.Replace(raw, m[1], media, 1)
		}
		return raw
	})
	return html
}

var vaultWikiHTMLRe = regexp.MustCompile(`\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|([^\]]+))?\]\]`)

// rewriteWikiLinksHTML 把 [[标题]] / [[标题|显示]] 转成指向已导入文档的锚点。
func rewriteWikiLinksHTML(html string, titleToNode map[string]string) string {
	if len(titleToNode) == 0 {
		return html
	}
	return vaultWikiHTMLRe.ReplaceAllStringFunc(html, func(raw string) string {
		m := vaultWikiHTMLRe.FindStringSubmatch(raw)
		if len(m) < 2 {
			return raw
		}
		title := strings.TrimSpace(m[1])
		label := strings.TrimSpace(m[2])
		if label == "" {
			label = title
		}
		nodeID, ok := titleToNode[title]
		if !ok {
			// 未命中保留原文，前端可标红链
			return raw
		}
		return `<a href="#node:` + nodeID + `" data-wiki-node="` + nodeID + `">` + label + `</a>`
	})
}


// PermissionEvent 是权限变更安全日志条目。
type PermissionEvent struct {
	ID        string `json:"id"`
	NodeID    string `json:"nodeId"`
	ActorID   string `json:"actorId"`
	Payload   string `json:"payload"`
	CreatedAt string `json:"createdAt"`
}

// ListPermissionEvents 返回项目内权限变更事件（permission.change）。
func (s *KnowledgeService) ListPermissionEvents(ownerID, projectID uuid.UUID, limit int) ([]PermissionEvent, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	var rows []model.KnowledgeEvent
	err := s.db.Where("project_id = ? AND event_type = ?", projectID, "permission.change").
		Order("created_at DESC").Limit(limit).Find(&rows).Error
	if err != nil {
		if missingRelation(err) {
			return []PermissionEvent{}, nil
		}
		return nil, err
	}
	out := make([]PermissionEvent, 0, len(rows))
	for _, r := range rows {
		nid := ""
		if r.NodeID != nil {
			nid = r.NodeID.String()
		}
		out = append(out, PermissionEvent{
			ID: r.ID.String(), NodeID: nid, ActorID: r.ActorUserID.String(),
			Payload: r.Payload, CreatedAt: r.CreatedAt.UTC().Format(time.RFC3339),
		})
	}
	return out, nil
}

// DocWatch 是文档变更订阅。
type DocWatch struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID uuid.UUID `gorm:"type:uuid;not null;index" json:"projectId"`
	DocID     uuid.UUID `gorm:"type:uuid;not null;index" json:"docId"`
	UserID    uuid.UUID `gorm:"type:uuid;not null;index" json:"userId"`
	CreatedAt time.Time `gorm:"not null" json:"createdAt"`
}

func (DocWatch) TableName() string { return "kb_doc_watches" }

// WatchDocument 订阅文档变更。
func (s *KnowledgeService) WatchDocument(ownerID, projectID, docID uuid.UUID) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return err
	}
	if _, err := s.accessDocument(ownerID, docID, SpaceRoleViewer); err != nil {
		return err
	}
	_ = s.db.AutoMigrate(&DocWatch{})
	var n int64
	_ = s.db.Model(&DocWatch{}).Where("user_id = ? AND doc_id = ?", ownerID, docID).Count(&n).Error
	if n > 0 {
		return nil
	}
	return s.db.Create(&DocWatch{ID: uuid.New(), ProjectID: projectID, DocID: docID, UserID: ownerID, CreatedAt: time.Now().UTC()}).Error
}

// UnwatchDocument 取消订阅。
func (s *KnowledgeService) UnwatchDocument(ownerID, projectID, docID uuid.UUID) error {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return err
	}
	return s.db.Where("user_id = ? AND doc_id = ?", ownerID, docID).Delete(&DocWatch{}).Error
}

// ListDocWatches 列出我订阅的文档。
func (s *KnowledgeService) ListDocWatches(ownerID, projectID uuid.UUID) ([]DocWatch, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&DocWatch{})
	var rows []DocWatch
	err := s.db.Where("user_id = ? AND project_id = ?", ownerID, projectID).Order("created_at DESC").Find(&rows).Error
	return rows, err
}

// IsDocWatched 当前用户是否已订阅。
func (s *KnowledgeService) IsDocWatched(ownerID, docID uuid.UUID) bool {
	var n int64
	_ = s.db.Model(&DocWatch{}).Where("user_id = ? AND doc_id = ?", ownerID, docID).Count(&n).Error
	return n > 0
}


// ReadingReportRow 是阅读报表一行。
type ReadingReportRow struct {
	DocID     string `json:"docId"`
	Title     string `json:"title"`
	Readers   int64  `json:"readers"`
	LaterCount int64 `json:"laterCount"`
}

// ReadingReport 汇总空间内文档的阅读人数与稍后读。
func (s *KnowledgeService) ReadingReport(ownerID, projectID uuid.UUID, spaceID *uuid.UUID) ([]ReadingReportRow, error) {
	if err := s.assertSpaceAccess(ownerID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	q := s.db.Table("kb_nodes AS n").
		Select("n.document_id AS doc_id, COALESCE(d.title, n.title) AS title, COUNT(DISTINCT r.user_id) AS readers, SUM(CASE WHEN r.later THEN 1 ELSE 0 END) AS later_count").
		Joins("LEFT JOIN kb_documents d ON d.id = n.document_id").
		Joins("LEFT JOIN kb_reading_states r ON r.doc_id = n.document_id AND r.project_id = n.project_id").
		Where("n.project_id = ? AND n.trashed_at IS NULL AND n.document_id IS NOT NULL", projectID)
	if spaceID != nil {
		q = q.Where("n.space_id = ?", *spaceID)
	}
	type row struct {
		DocID      *uuid.UUID
		Title      string
		Readers    int64
		LaterCount int64
	}
	var rows []row
	if err := q.Group("n.document_id, d.title, n.title").Order("readers DESC").Limit(200).Scan(&rows).Error; err != nil {
		return nil, err
	}
	out := make([]ReadingReportRow, 0, len(rows))
	for _, r := range rows {
		if r.DocID == nil {
			continue
		}
		out = append(out, ReadingReportRow{DocID: r.DocID.String(), Title: r.Title, Readers: r.Readers, LaterCount: r.LaterCount})
	}
	return out, nil
}
