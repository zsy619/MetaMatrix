// 迁移演练（migration drill）。
//
// 目的：证明 internal/db 里的 ensure*Schema 补丁在「旧结构库」上执行时
// 既不会丢数据，也能安全回滚——每条补丁都在影子库上跑一遍
// 「旧结构 → 存量数据 → 升级 → 校验 → 回滚 → 回滚校验」。
//
// 关键约束：
//   - 绝不连接生产库。SQLite 走临时目录下的影子文件；Postgres 走一次性演练库
//     （库名必须含 drill，否则直接拒绝启动）。
//   - 不引入新依赖：用仓库已有的 glebarez/sqlite 与 gorm.io/driver/postgres。
//   - 覆盖度自动校验：补丁源码里新增了语句而演练没跟上，演练直接失败。
//
// 用法：
//
//	go run ./scripts/migrate-drill
//	go run ./scripts/migrate-drill --driver=postgres --dsn=postgresql://u:p@host:5432/xxx_drill
//
// 退出码：0 全部通过；1 有用例失败；2 参数或环境不满足。
package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/glebarez/sqlite"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// dialect 是演练支持的两条影子库方言。
type dialect string

const (
	dialectSQLite   dialect = "sqlite"
	dialectPostgres dialect = "postgres"
)

// stmt 是一条要在影子库上执行的 SQL。
//
// Source 是补丁源码里的原句（用于覆盖度校验），Text 是默认执行文本，
// SQLite / Postgres 是方言覆盖（两者语法不同时使用）。
type stmt struct {
	Source   string
	Text     string
	SQLite   string
	Postgres string
	Note     string
}

func (s stmt) text(d dialect) string {
	switch d {
	case dialectSQLite:
		if s.SQLite != "" {
			return s.SQLite
		}
	case dialectPostgres:
		if s.Postgres != "" {
			return s.Postgres
		}
	}
	return s.Text
}

// check 是一条断言：查询结果必须等于 Expect。
type check struct {
	Name     string
	Query    string
	Expect   string
	SQLite   string
	Postgres string
}

func (c check) query(d dialect) string {
	switch d {
	case dialectSQLite:
		if c.SQLite != "" {
			return c.SQLite
		}
	case dialectPostgres:
		if c.Postgres != "" {
			return c.Postgres
		}
	}
	return c.Query
}

// drillCase 是一个演练用例。
type drillCase struct {
	ID             string
	Title          string
	SourceFile     string
	SourceFunc     string
	CleanupTables  []string
	OldSchema      []stmt
	Seed           []stmt
	Upgrade        []stmt
	Checks         []check
	Rollback       []stmt
	RollbackChecks []check
	// SkipUpgrade 非空表示「按补丁逻辑跳过升级」，用于演练「新旧表并存只告警」分支。
	SkipUpgrade string
	// Adapted：key 是补丁源码语句的归一化子串，value 是方言差异说明。
	// 覆盖度校验时，源码语句若没被原样覆盖，必须在这里给出等价改写说明。
	Adapted map[string]string
}

// renamePair 是一次表改名（与 internal/db/table_naming.go 的 tableRenames 对应）。
type renamePair struct {
	old string
	new string
}

// apiRoot 是 pros/api 根目录，覆盖度校验时用来定位补丁源码。
var apiRoot string

func main() {
	driver := flag.String("driver", "sqlite", "影子库方言：sqlite | postgres")
	dsn := flag.String("dsn", "", "Postgres 影子库连接串（--driver=postgres 时必填，库名须含 drill）")
	dir := flag.String("api-dir", "", "pros/api 目录（默认按当前工作目录向上查找）")
	flag.Parse()

	d := dialect(*driver)
	switch d {
	case dialectSQLite, dialectPostgres:
	default:
		fail(2, fmt.Sprintf("不支持的 --driver=%s（可选 sqlite | postgres）", *driver))
	}

	apiRoot = *dir
	if apiRoot == "" {
		apiRoot = findAPIDir()
	}
	if apiRoot == "" {
		fail(2, "找不到 pros/api 目录（需要能读到 internal/db/db.go），请用 --api-dir 指定")
	}

	gdb, cleanup, err := openShadowDB(d, *dsn)
	if err != nil {
		fail(2, fmt.Sprintf("打开影子库失败: %v", err))
	}
	defer cleanup()

	fmt.Printf("迁移演练 · 方言=%s · 影子库=%s\n", d, shadowLabel(d, *dsn))
	fmt.Printf("补丁源码目录：%s\n\n", apiRoot)

	renames, err := parseTableRenames(filepath.Join(apiRoot, "internal", "db", "table_naming.go"))
	if err != nil {
		fail(2, fmt.Sprintf("解析改名清单失败: %v", err))
	}

	cases, err := buildCases(d, renames)
	if err != nil {
		fail(2, fmt.Sprintf("组装演练用例失败: %v", err))
	}
	failed := 0
	for i, c := range cases {
		fmt.Printf("── [%d/%d] %s\n", i+1, len(cases), c.Title)
		if err := runCase(gdb, d, c); err != nil {
			failed++
			fmt.Printf("   ✘ FAIL: %v\n\n", err)
			continue
		}
		fmt.Printf("   ✔ PASS\n\n")
	}

	if failed > 0 {
		fmt.Printf("演练结果：%d 个用例通过，%d 个用例失败\n", len(cases)-failed, failed)
		os.Exit(1)
	}
	fmt.Printf("演练结果：%d 个用例全部通过\n", len(cases))
}

// openShadowDB 打开影子库。
func openShadowDB(d dialect, dsn string) (*gorm.DB, func(), error) {
	cfg := &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)}
	switch d {
	case dialectSQLite:
		dir, err := os.MkdirTemp("", "metamatrix-migrate-drill-")
		if err != nil {
			return nil, nil, err
		}
		path := filepath.Join(dir, "shadow.db")
		gdb, err := gorm.Open(sqlite.Open(path), cfg)
		if err != nil {
			os.RemoveAll(dir)
			return nil, nil, err
		}
		return gdb, func() { os.RemoveAll(dir) }, nil
	case dialectPostgres:
		if dsn == "" {
			return nil, nil, fmt.Errorf("Postgres 演练必须提供 --dsn")
		}
		name := dsnDatabaseName(dsn)
		if !strings.Contains(strings.ToLower(name), "drill") {
			return nil, nil, fmt.Errorf("拒绝连接库 %q：演练库名必须包含 drill，杜绝误连生产库", name)
		}
		gdb, err := gorm.Open(postgres.Open(dsn), cfg)
		if err != nil {
			return nil, nil, err
		}
		return gdb, func() {}, nil
	}
	return nil, nil, fmt.Errorf("未知方言 %s", d)
}

// shadowLabel 给出影子库的可读标识（不打印密码）。
func shadowLabel(d dialect, dsn string) string {
	if d == dialectSQLite {
		return "临时目录下的 SQLite 文件"
	}
	return "postgres://***/" + dsnDatabaseName(dsn)
}

// dsnDatabaseName 从 Postgres 连接串里取库名。
func dsnDatabaseName(dsn string) string {
	trimmed := dsn
	if i := strings.Index(trimmed, "?"); i >= 0 {
		trimmed = trimmed[:i]
	}
	trimmed = strings.TrimSuffix(trimmed, "/")
	if i := strings.LastIndex(trimmed, "/"); i >= 0 {
		return trimmed[i+1:]
	}
	return trimmed
}

// findAPIDir 从当前目录向上找能读到 internal/db/db.go 的目录。
func findAPIDir() string {
	dir, err := os.Getwd()
	if err != nil {
		return ""
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "internal", "db", "db.go")); err == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return ""
		}
		dir = parent
	}
}

func fail(code int, msg string) {
	fmt.Fprintf(os.Stderr, "[FAIL] %s\n", msg)
	os.Exit(code)
}
