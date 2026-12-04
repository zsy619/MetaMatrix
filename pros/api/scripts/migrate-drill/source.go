package main

import (
	"fmt"
	"os"
	"regexp"
	"strings"
)

// parseTableRenames 从 internal/db/table_naming.go 解析改名清单。
//
// 直接读源码而不是复刻一份：补丁新增改名时演练自动纳入覆盖，不会漏。
func parseTableRenames(path string) ([]renamePair, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	re := regexp.MustCompile(`\{\s*old:\s*"([^"]+)"\s*,\s*new:\s*"([^"]+)"\s*\}`)
	matches := re.FindAllStringSubmatch(string(raw), -1)
	if len(matches) == 0 {
		return nil, fmt.Errorf("%s 里没解析到改名条目", path)
	}
	out := make([]renamePair, 0, len(matches))
	for _, m := range matches {
		out = append(out, renamePair{old: m[1], new: m[2]})
	}
	return out, nil
}

// extractFuncStatements 抽出某个函数体里的反引号 SQL 原文。
func extractFuncStatements(path, funcName string) ([]string, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	content := string(raw)
	start := strings.Index(content, "func "+funcName+"(")
	if start < 0 {
		return nil, fmt.Errorf("函数 %s 不在 %s 里", funcName, path)
	}
	end := strings.Index(content[start:], "\n}\n")
	if end < 0 {
		return nil, fmt.Errorf("函数 %s 的结束位置没找到", funcName)
	}
	body := content[start : start+end]
	re := regexp.MustCompile("`([^`]*)`")
	matches := re.FindAllStringSubmatch(body, -1)
	out := make([]string, 0, len(matches))
	for _, m := range matches {
		if strings.TrimSpace(m[1]) == "" {
			continue
		}
		out = append(out, m[1])
	}
	return out, nil
}

// normalize 归一化 SQL：折叠空白，便于逐字比对。
func normalize(s string) string {
	return strings.Join(strings.Fields(s), " ")
}
