package media

import (
	"archive/zip"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// OOXML 包名修复。
//
// 有些工具（Windows 上的生成器、部分国产 WPS 导出、脚本拼接的 zip）会把包内
// 条目名写成反斜杠，例如 `word\_rels/document.xml.rels`、`word\theme/`。
// OOXML 规范要求用正斜杠，LibreOffice 遇到反斜杠条目会直接报
// “source file could not be loaded”，于是 1:1 预览退化成浏览器简化预览。
//
// 这里在转换前把包重写一遍：条目名统一成正斜杠，重名条目只留一个。

// officeZipExts 是 zip 结构的办公文档（OOXML / ODF）。
var officeZipExts = map[string]bool{
	".docx": true, ".xlsx": true, ".pptx": true,
	".docm": true, ".xlsm": true, ".pptm": true,
	".odt": true, ".ods": true, ".odp": true,
}

// normalizeOfficePackage 修正办公文档包内的条目名，返回真正用于转换的文件路径。
//
// - 不是 zip 结构（例如 .doc 二进制）：返回空串，表示沿用原文件。
// - 条目名本来就规范：返回空串，不做无谓的重写。
// - 需要修正：写一份规范化副本到 dstPath，返回该副本路径。
//
// 副本必须保持原文件名：LibreOffice 按输入文件名决定输出 PDF 的名字。
func normalizeOfficePackage(srcPath, dstPath string) (string, error) {
	if !officeZipExts[strings.ToLower(filepath.Ext(srcPath))] {
		return "", nil
	}
	reader, err := zip.OpenReader(srcPath)
	if err != nil {
		// 不是 zip（老式二进制格式），交给转换器自己判断。
		return "", nil
	}
	defer reader.Close()

	needsFix := false
	for _, item := range reader.File {
		if strings.Contains(item.Name, `\`) {
			needsFix = true
			break
		}
	}
	if !needsFix {
		return "", nil
	}

	out, err := os.OpenFile(dstPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return "", err
	}
	defer out.Close()
	writer := zip.NewWriter(out)
	seen := make(map[string]bool, len(reader.File))
	for _, item := range reader.File {
		name := strings.ReplaceAll(item.Name, `\`, "/")
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		src, err := item.Open()
		if err != nil {
			_ = writer.Close()
			return "", err
		}
		entry, err := writer.CreateHeader(&zip.FileHeader{
			Name:   name,
			Method: zip.Deflate,
		})
		if err != nil {
			_ = src.Close()
			_ = writer.Close()
			return "", err
		}
		if _, err = io.Copy(entry, src); err != nil {
			_ = src.Close()
			_ = writer.Close()
			return "", err
		}
		_ = src.Close()
	}
	if err = writer.Close(); err != nil {
		return "", err
	}
	return dstPath, nil
}
