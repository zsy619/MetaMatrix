package service

import (
	"archive/zip"
	"bytes"
	"testing"
)

const confluenceEntitiesSample = `<?xml version="1.0" encoding="UTF-8"?>
<hibernate-generic datetime="2026-01-01 00:00:00">
<object class="Space" package="com.atlassian.confluence.spaces"><id name="id">9</id><property name="name">Demo</property></object>
<object class="Page" package="com.atlassian.confluence.pages">
  <id name="id">100</id>
  <property name="title" type="string">首页</property>
  <property name="contentStatus" type="string">current</property>
  <collection name="bodyContents"><element class="BodyContent" package="com.atlassian.confluence.core">
    <id name="id">1</id>
    <property name="body" type="text"><![CDATA[<p>欢迎 <ac:link><ri:page ri:content-title="子页面" /></ac:link></p>]]></property>
  </element></collection>
</object>
<object class="Page" package="com.atlassian.confluence.pages">
  <id name="id">101</id>
  <property name="parent" class="Page" package="com.atlassian.confluence.pages"><id name="id">100</id></property>
  <property name="title" type="string">子页面</property>
  <property name="contentStatus" type="string">current</property>
  <collection name="bodyContents"><element class="BodyContent" package="com.atlassian.confluence.core">
    <property name="body" type="text"><![CDATA[<p>子页面正文</p>]]></property>
  </element></collection>
</object>
<object class="Page" package="com.atlassian.confluence.pages">
  <id name="id">102</id>
  <property name="title" type="string">草稿页</property>
  <property name="contentStatus" type="string">draft</property>
</object>
<object class="Attachment" package="com.atlassian.confluence.pages">
  <id name="id">201</id>
  <property name="title" type="string">说明.pdf</property>
  <property name="fileName" type="string">说明.pdf</property>
  <property name="contentType" type="string">application/pdf</property>
  <property name="contentStatus" type="string">current</property>
  <property name="containerContent" class="Page" package="com.atlassian.confluence.pages"><id name="id">101</id></property>
</object>
<object class="Comment" package="com.atlassian.confluence.pages"><id name="id">500</id><property name="title" type="string">评论</property></object>
</hibernate-generic>`

func TestParseConfluenceEntities(t *testing.T) {
	pages, err := parseConfluenceEntities([]byte(confluenceEntitiesSample))
	if err != nil {
		t.Fatal(err)
	}
	if len(pages) != 2 {
		t.Fatalf("pages = %+v, want 2 current pages", pages)
	}
	if pages[0].ID != "100" || pages[0].Title != "首页" || pages[0].ParentID != "" || pages[0].Body == "" {
		t.Fatalf("page0 = %+v", pages[0])
	}
	if pages[1].ID != "101" || pages[1].ParentID != "100" || pages[1].Body != "<p>子页面正文</p>" {
		t.Fatalf("page1 = %+v", pages[1])
	}
}

func confluenceZipForTest(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, body := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(body)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestImportConfluenceEntitiesZipBuildsHierarchy(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&knowledgeSpaceSQLite{})
	data := confluenceZipForTest(t, map[string]string{
		"entities.xml":              confluenceEntitiesSample,
		"exportDescriptor.properties": "spaceKey=DEMO",
	})
	results, err := svc.ImportNotionZip(owner, project.ID, nil, nil, "confluence.zip", data)
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	if len(results) < 2 {
		t.Fatalf("results = %+v", results)
	}
	var nodes []struct {
		ID       string
		Title    string
		NodeType string
		ParentID string
	}
	if err := db.Table("kb_nodes").Select("id, title, node_type, coalesce(parent_id, '') AS parent_id").Where("project_id = ?", project.ID).Scan(&nodes).Error; err != nil {
		t.Fatal(err)
	}
	type row = struct {
		ID       string
		Title    string
		NodeType string
		ParentID string
	}
	find := func(title, typ string) (row, bool) {
		for _, n := range nodes {
			if n.Title == title && n.NodeType == typ {
				return row(n), true
			}
		}
		return row{}, false
	}
	rootFolder, ok := find("Confluence 导入", "folder")
	if !ok {
		t.Fatalf("missing root folder: %+v", nodes)
	}
	homeFolder, ok := find("首页", "folder")
	if !ok || homeFolder.ParentID == "" || homeFolder.ParentID != rootFolder.ID {
		t.Fatalf("首页 folder = %+v, want under root; nodes=%+v", homeFolder, nodes)
	}
	homeDoc, ok := find("首页", "doc")
	if !ok || homeDoc.ParentID == "" || homeDoc.ParentID != homeFolder.ID {
		t.Fatalf("首页 doc = %+v, want under 首页 folder", homeDoc)
	}
	child, ok := find("子页面", "doc")
	if !ok || child.ParentID == "" || child.ParentID != homeFolder.ID {
		t.Fatalf("子页面 = %+v, want under 首页 folder %s; nodes=%+v", child, homeDoc.ID, nodes)
	}
	if _, ok := find("草稿页", "doc"); ok {
		t.Fatal("draft page should not be imported")
	}
}


func TestParseConfluenceAttachments(t *testing.T) {
	_, atts, err := parseConfluenceEntitiesFull([]byte(confluenceEntitiesSample))
	if err != nil {
		t.Fatal(err)
	}
	if len(atts) != 1 {
		t.Fatalf("atts = %+v, want 1", atts)
	}
	if atts[0].ID != "201" || atts[0].PageID != "101" || atts[0].FileName != "说明.pdf" {
		t.Fatalf("att0 = %+v", atts[0])
	}
}

func TestFindConfluenceAttachmentBytes(t *testing.T) {
	files := map[string][]byte{
		"attachments/101/201/1":         []byte("%PDF-demo"),
		"attachments/101/999/other.txt": []byte("nope"),
	}
	raw, name := findConfluenceAttachmentBytes(files, "101", "201", "说明.pdf")
	if string(raw) != "%PDF-demo" || name != "说明.pdf" {
		t.Fatalf("got raw=%q name=%q", raw, name)
	}
}

func TestImportConfluenceEntitiesZipImportsAttachmentNode(t *testing.T) {
	db, owner, project, svc := openKnowledgeV3SQLite(t)
	_ = db.AutoMigrate(&knowledgeSpaceSQLite{})
	data := confluenceZipForTest(t, map[string]string{
		"entities.xml":                confluenceEntitiesSample,
		"exportDescriptor.properties": "spaceKey=DEMO",
		"attachments/101/201/1":       "%PDF-fake-content",
	})
	results, err := svc.ImportNotionZip(owner, project.ID, nil, nil, "confluence.zip", data)
	if err != nil {
		t.Fatalf("import: %v", err)
	}
	foundAttResult := false
	for _, r := range results {
		if r.Note == "confluence-attachment" || r.Note == "confluence-attachment-meta-only" || r.Format == "confluence-attachment" {
			foundAttResult = true
			break
		}
	}
	if !foundAttResult {
		t.Fatalf("want attachment result, got %+v", results)
	}
	var nodes []struct {
		ID       string
		Title    string
		NodeType string
		ParentID string
	}
	if err := db.Table("kb_nodes").Select("id, title, node_type, coalesce(parent_id, '') AS parent_id").Where("project_id = ?", project.ID).Scan(&nodes).Error; err != nil {
		t.Fatal(err)
	}
	var attParent string
	var attFound bool
	for _, n := range nodes {
		if n.NodeType == "attachment" && n.Title == "说明.pdf" {
			attFound = true
			attParent = n.ParentID
			break
		}
	}
	if !attFound {
		t.Fatalf("missing attachment node: %+v", nodes)
	}
	var childPageID string
	for _, n := range nodes {
		if n.Title == "子页面" && n.NodeType == "doc" {
			childPageID = n.ID
			break
		}
	}
	if childPageID == "" {
		t.Fatalf("子页面 missing; nodes=%+v", nodes)
	}
	if attParent != childPageID {
		t.Fatalf("attachment parent=%s want %s; nodes=%+v", attParent, childPageID, nodes)
	}
}
