package base

import (
	"errors"
	"path"
	"strings"
)

// 可执行和脚本扩展名不允许作为附件。真正的病毒扫描要接外部杀毒服务；
// 没接扫描器时，用这份白名单外的黑名单拦住明显危险的文件。
var blockedAttachmentExt = map[string]bool{
	".exe": true, ".bat": true, ".cmd": true, ".com": true, ".scr": true,
	".js": true, ".mjs": true, ".vbs": true, ".ps1": true, ".sh": true,
	".html": true, ".htm": true, ".svg": true, ".dll": true,
}

func attachmentBlocked(name string) bool {
	ext := strings.ToLower(path.Ext(strings.TrimSpace(name)))
	return ext != "" && blockedAttachmentExt[ext]
}

func rejectBlockedAttachments(value any) error {
	for _, name := range attachmentNames(value) {
		if attachmentBlocked(name) {
			return errors.New("这个附件类型不允许上传")
		}
	}
	return nil
}

func attachmentNames(value any) []string {
	var names []string
	switch list := value.(type) {
	case []any:
		for _, item := range list {
			names = append(names, attachmentItemName(item))
		}
	case []string:
		names = append(names, list...)
	}
	return names
}

func attachmentItemName(item any) string {
	switch v := item.(type) {
	case string:
		return v
	case map[string]any:
		if name, ok := v["name"].(string); ok && name != "" {
			return name
		}
		if url, ok := v["url"].(string); ok {
			return url
		}
	}
	return ""
}
