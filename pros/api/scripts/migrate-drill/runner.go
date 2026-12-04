package main

import (
	"fmt"
	"path/filepath"
	"strconv"
	"strings"

	"gorm.io/gorm"
)

// runCase 跑完一个用例的六个阶段：
// ① 旧结构 → ② 存量数据 → ③ 升级 → ④ 升级后校验 → ⑤ 回滚 → ⑥ 回滚后校验。
func runCase(gdb *gorm.DB, d dialect, c *drillCase) error {
	// ① 旧结构
	if err := dropTables(gdb, d, c.CleanupTables); err != nil {
		return fmt.Errorf("① 清理旧表失败: %w", err)
	}
	for _, s := range c.OldSchema {
		if err := execStmt(gdb, d, s); err != nil {
			return fmt.Errorf("① 建旧结构失败: %w", err)
		}
	}
	fmt.Printf("   ① 旧结构：%d 条建表语句\n", len(c.OldSchema))

	// ② 存量数据
	for _, s := range c.Seed {
		if err := execStmt(gdb, d, s); err != nil {
			return fmt.Errorf("② 写入存量数据失败: %w", err)
		}
	}
	fmt.Printf("   ② 存量数据：%d 条写入（含中文 / NULL / 边界值）\n", len(c.Seed))

	// 覆盖度校验：补丁源码新增了语句而演练没跟上，直接失败。
	if err := verifyCoverage(c); err != nil {
		return fmt.Errorf("覆盖度校验失败: %w", err)
	}

	// ③ 升级
	if c.SkipUpgrade != "" {
		fmt.Printf("   ③ 升级：按补丁逻辑跳过（%s）\n", c.SkipUpgrade)
	} else {
		for _, s := range c.Upgrade {
			if err := execStmt(gdb, d, s); err != nil {
				return fmt.Errorf("③ 升级失败（%s）: %w", firstLine(s.text(d)), err)
			}
		}
		fmt.Printf("   ③ 升级：%d 条补丁语句（来源 %s）\n", len(c.Upgrade), c.SourceFunc)
	}

	// ④ 校验
	if err := runChecks(gdb, d, c.Checks, "④ 升级后校验"); err != nil {
		return err
	}

	// ⑤ 回滚
	for _, s := range c.Rollback {
		if err := execStmt(gdb, d, s); err != nil {
			return fmt.Errorf("⑤ 回滚失败（%s）: %w", firstLine(s.text(d)), err)
		}
	}
	fmt.Printf("   ⑤ 回滚：%d 条回滚语句\n", len(c.Rollback))

	// ⑥ 回滚校验
	if err := runChecks(gdb, d, c.RollbackChecks, "⑥ 回滚后校验"); err != nil {
		return err
	}
	return nil
}

// verifyCoverage 把补丁源码里的 SQL 与演练声明逐条比对。
//
// 这是演练的核心价值：补丁里新增了语句而演练没跟上时，演练会立刻失败，
// 避免「演练通过但补丁早已改过」的假绿。
func verifyCoverage(c *drillCase) error {
	if c.SourceFile == "" || c.SourceFunc == "" {
		return nil
	}
	srcStmts, err := extractFuncStatements(filepath.Join(apiRoot, c.SourceFile), c.SourceFunc)
	if err != nil {
		return fmt.Errorf("读取 %s 的 %s 失败: %w", c.SourceFile, c.SourceFunc, err)
	}
	covered := map[string]stmt{}
	for _, s := range c.Upgrade {
		if s.Source != "" {
			covered[normalize(s.Source)] = s
		}
	}
	for _, s := range c.Rollback {
		if s.Source != "" {
			covered[normalize(s.Source)] = s
		}
	}
	for _, src := range srcStmts {
		n := normalize(src)
		if s, ok := covered[n]; ok {
			// 逐字覆盖，但若执行文本与源码不同（方言改写），必须写明差异。
			if s.SQLite != "" || s.Postgres != "" {
				reason, ok := adaptReason(c, n)
				if !ok {
					return fmt.Errorf("补丁 %s 的语句被方言改写但没有说明差异: %s", c.SourceFunc, n)
				}
				fmt.Printf("   ⓘ 方言适配：%s\n", reason)
			}
			continue
		}
		reason, ok := adaptReason(c, n)
		if !ok {
			return fmt.Errorf("补丁 %s 新增了语句，演练未覆盖: %s", c.SourceFunc, n)
		}
		fmt.Printf("   ⓘ 方言适配：%s\n", reason)
	}
	return nil
}

// adaptReason 找一条源码语句的方言差异说明（先精确匹配，再子串匹配）。
func adaptReason(c *drillCase, normalizedSource string) (string, bool) {
	if reason, ok := c.Adapted[normalizedSource]; ok {
		return reason, true
	}
	for key, reason := range c.Adapted {
		if strings.Contains(normalizedSource, normalize(key)) {
			return reason, true
		}
	}
	return "", false
}

// runChecks 跑断言集。
func runChecks(gdb *gorm.DB, d dialect, checks []check, phase string) error {
	for _, c := range checks {
		got, err := queryScalar(gdb, c.query(d))
		if err != nil {
			return fmt.Errorf("%s 失败（%s）: %w", phase, c.Name, err)
		}
		if !valuesEqual(got, c.Expect) {
			return fmt.Errorf("%s 失败（%s）: 期望 %s，实际 %s", phase, c.Name, c.Expect, got)
		}
	}
	fmt.Printf("   %s：%d 项断言全部通过\n", phase, len(checks))
	return nil
}

func execStmt(gdb *gorm.DB, d dialect, s stmt) error {
	return gdb.Exec(s.text(d)).Error
}

func dropTables(gdb *gorm.DB, d dialect, tables []string) error {
	for _, t := range tables {
		q := fmt.Sprintf(`DROP TABLE IF EXISTS %q`, t)
		if d == dialectPostgres {
			q += " CASCADE"
		}
		if err := gdb.Exec(q).Error; err != nil {
			return fmt.Errorf("drop %s: %w", t, err)
		}
	}
	return nil
}

// queryScalar 执行单值查询，返回字符串形式（NULL → "NULL"）。
func queryScalar(gdb *gorm.DB, query string) (string, error) {
	var v any
	if err := gdb.Raw(query).Row().Scan(&v); err != nil {
		return "", err
	}
	switch t := v.(type) {
	case nil:
		return "NULL", nil
	case []byte:
		return string(t), nil
	case int64:
		return strconv.FormatInt(t, 10), nil
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64), nil
	case bool:
		return strconv.FormatBool(t), nil
	default:
		return fmt.Sprint(v), nil
	}
}

// valuesEqual 比较实际值与期望值：两边都能解析成整数时按数值比，否则按字符串比。
func valuesEqual(got, expect string) bool {
	g, gerr := strconv.ParseInt(strings.TrimSpace(got), 10, 64)
	e, eerr := strconv.ParseInt(strings.TrimSpace(expect), 10, 64)
	if gerr == nil && eerr == nil {
		return g == e
	}
	return strings.TrimSpace(got) == strings.TrimSpace(expect)
}

func firstLine(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.Index(s, "\n"); i >= 0 {
		return s[:i] + " …"
	}
	return s
}
