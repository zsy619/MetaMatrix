package service

// 导入 Office 原件：为「1:1 原样预览」保留原件。
//
// 背景：
//   - docx / xlsx / pptx 导入后是一篇「可编辑的在线文档」，正文由解析器还原，
//     版式（字体、分页、图表、合并单元格）无法 100% 还原。
//   - 左侧目录树里点开这类节点时，需要一份与原文件完全一致的视图。
//   - 做法：导入时把原件另存一份到个人素材库（content hash 去重），把路径写进
//     文档 data 的 sourceFile；前端用服务端转出的 PDF 渲染，版式与原文件一致。

import (
	"bytes"
	"context"
	"path/filepath"
	"strings"

	"github.com/google/uuid"

	"metamatrix/api/internal/media"
)

// officeSourceMime 是「需要保留原件」的扩展名 → MIME。
// PDF 原件本身就能原样预览，一并保留。
var officeSourceMime = map[string]string{
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	".pdf":  "application/pdf",
}

// IsOfficeSourceExt 判断扩展名是否需要保留原件。
func IsOfficeSourceExt(filename string) bool {
	_, ok := officeSourceMime[strings.ToLower(filepath.Ext(filename))]
	return ok
}

// saveOfficeSource 把原件存进个人素材库，返回写进文档 data 的描述。
// 失败不阻断导入：在线文档正文已经可用，原样预览降级即可。
func (s *KnowledgeService) saveOfficeSource(ownerID uuid.UUID, filename string, data []byte) (map[string]any, error) {
	if s.mediaLib == nil || len(data) == 0 {
		return nil, nil
	}
	ext := strings.ToLower(filepath.Ext(filename))
	mime, ok := officeSourceMime[ext]
	if !ok {
		return nil, nil
	}
	asset, err := s.mediaLib.Save(context.Background(), ownerID, media.SaveInput{
		OriginalName: filepath.Base(filename),
		MediaType:    "file",
		MimeType:     mime,
		Body:         bytes.NewReader(data),
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"path": asset.InsertedPath,
		"name": filepath.Base(filename),
		"size": len(data),
		"mime": mime,
	}, nil
}
