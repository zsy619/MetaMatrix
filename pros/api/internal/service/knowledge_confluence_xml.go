package service

import (
	"archive/zip"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"path"
	"strings"

	"github.com/google/uuid"
)

// 条 26：Confluence 空间导出（XML 实体包 entities.xml）的页面 + 附件解析。
// 页面：取 Page / BlogPost 的 id、标题、父页面 id 与正文（storage 格式，近似 XHTML）。
// 附件：取 Attachment 的 id、文件名、所属页面 id，并尽量从 ZIP 内 attachments/ 目录带出二进制。
// 评论、宏参数不做还原。

type confluencePage struct {
	ID       string
	Title    string
	ParentID string
	Body     string
	Status   string
}

type confluenceAttachment struct {
	ID       string
	Title    string
	FileName string
	MIME     string
	PageID   string
	Status   string
}

func xmlAttr(el xml.StartElement, name string) string {
	for _, a := range el.Attr {
		if a.Name.Local == name {
			return a.Value
		}
	}
	return ""
}

func parseConfluenceEntities(data []byte) ([]confluencePage, error) {
	pages, _, err := parseConfluenceEntitiesFull(data)
	return pages, err
}

func parseConfluenceAttachments(data []byte) ([]confluenceAttachment, error) {
	_, atts, err := parseConfluenceEntitiesFull(data)
	return atts, err
}

// parseConfluenceEntitiesFull 一次扫描同时取出页面与附件元数据。
func parseConfluenceEntitiesFull(data []byte) ([]confluencePage, []confluenceAttachment, error) {
	dec := xml.NewDecoder(strings.NewReader(string(data)))
	dec.Strict = false
	var pages []confluencePage
	var atts []confluenceAttachment
	var curPage *confluencePage
	var curAtt *confluenceAttachment
	depth := 0
	objDepth := 0
	field := ""
	fieldDepth := 0
	parentDepth := 0
	containerDepth := 0
	inBodyContents := false
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			return pages, atts, err
		}
		switch t := tok.(type) {
		case xml.StartElement:
			depth++
			name := t.Name.Local
			if curPage == nil && curAtt == nil {
				if name == "object" {
					cls := xmlAttr(t, "class")
					switch cls {
					case "Page", "BlogPost":
						curPage = &confluencePage{}
						objDepth = depth
					case "Attachment":
						curAtt = &confluenceAttachment{}
						objDepth = depth
					}
				}
				continue
			}
			if curPage != nil {
				switch {
				case name == "id" && depth == objDepth+1:
					field, fieldDepth = "id", depth
				case name == "property" && depth == objDepth+1:
					switch xmlAttr(t, "name") {
					case "title":
						field, fieldDepth = "title", depth
					case "contentStatus":
						field, fieldDepth = "status", depth
					case "parent":
						parentDepth = depth
					case "body":
						field, fieldDepth = "body", depth
					}
				case name == "collection" && depth == objDepth+1 && xmlAttr(t, "name") == "bodyContents":
					inBodyContents = true
				case name == "property" && inBodyContents && xmlAttr(t, "name") == "body":
					field, fieldDepth = "body", depth
				case name == "id" && parentDepth > 0 && depth == parentDepth+1:
					field, fieldDepth = "parent", depth
				}
				continue
			}
			if curAtt != nil {
				switch {
				case name == "id" && depth == objDepth+1:
					field, fieldDepth = "id", depth
				case name == "property" && depth == objDepth+1:
					switch xmlAttr(t, "name") {
					case "title":
						field, fieldDepth = "title", depth
					case "fileName":
						field, fieldDepth = "fileName", depth
					case "contentType":
						field, fieldDepth = "mime", depth
					case "contentStatus":
						field, fieldDepth = "status", depth
					case "containerContent", "container":
						containerDepth = depth
					}
				case name == "id" && containerDepth > 0 && depth == containerDepth+1:
					field, fieldDepth = "page", depth
				}
			}
		case xml.CharData:
			if field == "" {
				continue
			}
			v := string(t)
			if curPage != nil {
				switch field {
				case "id":
					curPage.ID += v
				case "title":
					curPage.Title += v
				case "status":
					curPage.Status += v
				case "parent":
					curPage.ParentID += v
				case "body":
					curPage.Body += v
				}
			}
			if curAtt != nil {
				switch field {
				case "id":
					curAtt.ID += v
				case "title":
					curAtt.Title += v
				case "fileName":
					curAtt.FileName += v
				case "mime":
					curAtt.MIME += v
				case "status":
					curAtt.Status += v
				case "page":
					curAtt.PageID += v
				}
			}
		case xml.EndElement:
			name := t.Name.Local
			if field != "" && depth == fieldDepth {
				field = ""
			}
			if parentDepth > 0 && depth == parentDepth && name == "property" {
				parentDepth = 0
			}
			if containerDepth > 0 && depth == containerDepth && name == "property" {
				containerDepth = 0
			}
			if inBodyContents && name == "collection" {
				inBodyContents = false
			}
			if depth == objDepth && name == "object" {
				if curPage != nil {
					curPage.ID = strings.TrimSpace(curPage.ID)
					curPage.Title = strings.TrimSpace(curPage.Title)
					curPage.ParentID = strings.TrimSpace(curPage.ParentID)
					curPage.Status = strings.TrimSpace(curPage.Status)
					if curPage.Title != "" && (curPage.Status == "" || curPage.Status == "current") {
						pages = append(pages, *curPage)
					}
					curPage = nil
				}
				if curAtt != nil {
					curAtt.ID = strings.TrimSpace(curAtt.ID)
					curAtt.Title = strings.TrimSpace(curAtt.Title)
					curAtt.FileName = strings.TrimSpace(curAtt.FileName)
					curAtt.MIME = strings.TrimSpace(curAtt.MIME)
					curAtt.PageID = strings.TrimSpace(curAtt.PageID)
					curAtt.Status = strings.TrimSpace(curAtt.Status)
					if curAtt.FileName == "" {
						curAtt.FileName = curAtt.Title
					}
					if curAtt.ID != "" && curAtt.PageID != "" && curAtt.FileName != "" &&
						(curAtt.Status == "" || curAtt.Status == "current") {
						atts = append(atts, *curAtt)
					}
					curAtt = nil
				}
			}
			depth--
		}
	}
	return pages, atts, nil
}

// findConfluenceAttachmentBytes 在 ZIP 条目里找 attachments/<pageId>/<attachmentId>/… 二进制。
// Confluence 导出常见两种：末段为版本号「1」或原始文件名。
func findConfluenceAttachmentBytes(files map[string][]byte, pageID, attachmentID, fileName string) ([]byte, string) {
	pageID = strings.TrimSpace(pageID)
	attachmentID = strings.TrimSpace(attachmentID)
	fileName = strings.TrimSpace(fileName)
	if pageID == "" || attachmentID == "" {
		return nil, ""
	}
	prefix := strings.ToLower("attachments/" + pageID + "/" + attachmentID + "/")
	var fallback []byte
	var fallbackName string
	for name, raw := range files {
		norm := strings.ToLower(strings.ReplaceAll(name, "\\", "/"))
		if !strings.HasPrefix(norm, prefix) {
			continue
		}
		base := path.Base(norm)
		if fileName != "" && strings.EqualFold(base, strings.ToLower(fileName)) {
			return raw, path.Base(name)
		}
		if base == "1" || base == "2" || fallback == nil {
			fallback = raw
			if fileName != "" {
				fallbackName = fileName
			} else {
				fallbackName = path.Base(name)
			}
		}
	}
	return fallback, fallbackName
}

// importConfluenceEntities 兼容旧调用：仅 XML、不带附件二进制。
func (s *KnowledgeService) importConfluenceEntities(ownerID, projectID uuid.UUID, parentID, spaceID *uuid.UUID, raw []byte) ([]NotionImportResult, error) {
	return s.importConfluenceEntitiesWithFiles(ownerID, projectID, parentID, spaceID, raw, nil)
}

// importConfluenceEntitiesZip 从完整 ZIP 导入页面层级，并尽量带出 attachments/ 下的附件（条 26）。
func (s *KnowledgeService) importConfluenceEntitiesZip(ownerID, projectID uuid.UUID, parentID, spaceID *uuid.UUID, zr *zip.Reader) ([]NotionImportResult, error) {
	if zr == nil {
		return nil, fmt.Errorf("%w: Confluence ZIP 为空", ErrValidation)
	}
	var entities []byte
	files := map[string][]byte{}
	for _, f := range zr.File {
		name := strings.ReplaceAll(f.Name, "\\", "/")
		if f.FileInfo().IsDir() || strings.HasPrefix(path.Base(name), ".") {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			continue
		}
		limit := int64(8 << 20)
		if strings.EqualFold(path.Base(name), "entities.xml") {
			limit = 64 << 20
		}
		raw, err := io.ReadAll(io.LimitReader(rc, limit))
		_ = rc.Close()
		if err != nil {
			continue
		}
		if strings.EqualFold(path.Base(name), "entities.xml") {
			entities = raw
		}
		low := strings.ToLower(name)
		if strings.HasPrefix(low, "attachments/") {
			files[name] = raw
			files[strings.ToLower(name)] = raw
		}
	}
	if len(entities) == 0 {
		return nil, fmt.Errorf("%w: Confluence ZIP 缺少 entities.xml", ErrValidation)
	}
	return s.importConfluenceEntitiesWithFiles(ownerID, projectID, parentID, spaceID, entities, files)
}

// importConfluenceEntitiesWithFiles 把 entities.xml 里的当前页面导入为目录树，并按需挂附件节点。
func (s *KnowledgeService) importConfluenceEntitiesWithFiles(ownerID, projectID uuid.UUID, parentID, spaceID *uuid.UUID, raw []byte, zipFiles map[string][]byte) ([]NotionImportResult, error) {
	pages, atts, err := parseConfluenceEntitiesFull(raw)
	if err != nil && len(pages) == 0 {
		return nil, fmt.Errorf("%w: Confluence entities.xml 解析失败", ErrValidation)
	}
	if len(pages) == 0 {
		return nil, fmt.Errorf("%w: Confluence entities.xml 中没有可导入的当前页面", ErrValidation)
	}
	hasChild := map[string]bool{}
	known := map[string]bool{}
	for _, p := range pages {
		known[p.ID] = true
	}
	for _, p := range pages {
		if p.ParentID != "" && known[p.ParentID] {
			hasChild[p.ParentID] = true
		}
	}
	root, err := s.Create(ownerID, projectID, KnowledgeNodeInput{
		ParentID: parentID, SpaceID: spaceID, NodeType: "folder", Title: "Confluence 导入", Icon: "📁",
	})
	if err != nil {
		return nil, err
	}
	results := []NotionImportResult{}
	container := map[string]uuid.UUID{} // 页面 id → 其子页面/附件应挂载的节点
	done := map[string]bool{}
	parentOf := func(p confluencePage) *uuid.UUID {
		if p.ParentID != "" {
			if id, ok := container[p.ParentID]; ok {
				return &id
			}
		}
		id := root.ID
		return &id
	}
	for progress := true; progress; {
		progress = false
		for _, p := range pages {
			if done[p.ID] {
				continue
			}
			if p.ParentID != "" && known[p.ParentID] && !done[p.ParentID] {
				continue
			}
			done[p.ID] = true
			progress = true
			parent := parentOf(p)
			res := NotionImportResult{Title: p.Title, Format: "confluence-xml"}
			if hasChild[p.ID] {
				folder, ferr := s.Create(ownerID, projectID, KnowledgeNodeInput{
					ParentID: parent, SpaceID: spaceID, NodeType: "folder", Title: p.Title, Icon: "📁",
				})
				if ferr != nil {
					res.Error = ferr.Error()
					results = append(results, res)
					continue
				}
				container[p.ID] = folder.ID
				created, cerr := s.createImportedDoc(ownerID, projectID, &folder.ID, spaceID, p.Title, p.Body)
				if cerr != nil {
					res.Error = cerr.Error()
				} else {
					res.NodeID = created.ID.String()
				}
			} else {
				created, cerr := s.createImportedDoc(ownerID, projectID, parent, spaceID, p.Title, p.Body)
				if cerr != nil {
					res.Error = cerr.Error()
				} else {
					res.NodeID = created.ID.String()
					container[p.ID] = created.ID
				}
			}
			res.Note = "confluence-xml"
			results = append(results, res)
		}
	}

	// 附件：挂到所属页面的容器节点下；二进制能取到则写入个人附件库。
	for _, a := range atts {
		parentID, ok := container[a.PageID]
		if !ok {
			continue
		}
		res := NotionImportResult{Title: a.FileName, Format: "confluence-attachment"}
		var rawFile []byte
		var fname string
		if zipFiles != nil {
			rawFile, fname = findConfluenceAttachmentBytes(zipFiles, a.PageID, a.ID, a.FileName)
		}
		if fname == "" {
			fname = a.FileName
		}
		mediaPath := ""
		if len(rawFile) > 0 {
			if mp, merr := s.importZipAsset(ownerID, fname, rawFile); merr == nil {
				mediaPath = mp
			}
		}
		icon := "📎"
		if isImageFilename(fname) {
			icon = "🖼️"
		}
		node, cerr := s.Create(ownerID, projectID, KnowledgeNodeInput{
			ParentID: &parentID, SpaceID: spaceID, NodeType: "attachment", Title: fname, Icon: icon,
		})
		if cerr != nil {
			res.Error = cerr.Error()
			results = append(results, res)
			continue
		}
		payloadMap := map[string]any{
			"files": []map[string]any{{
				"path": mediaPath,
				"name": fname,
				"size": len(rawFile),
				"mime": firstNonEmpty(a.MIME, "application/octet-stream"),
			}},
			"source": "confluence-xml",
		}
		payload, _ := json.Marshal(payloadMap)
		if _, err := s.SaveNodeData(ownerID, projectID, node.ID, "attachment", payload); err != nil {
			res.Error = err.Error()
		} else {
			res.NodeID = node.ID.String()
			if mediaPath != "" {
				res.Note = "confluence-attachment"
			} else {
				res.Note = "confluence-attachment-meta-only"
			}
		}
		results = append(results, res)
	}
	return results, nil
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}
