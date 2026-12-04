package main

import (
	"fmt"
	"strings"

	"metamatrix/api/internal/model"
)

// buildCases 组装演练用例。
func buildCases(d dialect, renames []renamePair) ([]*drillCase, error) {
	// 改名清单里的新表名必须符合全局表命名规则（与守卫测试同一条规则）。
	for _, r := range renames {
		if err := model.ValidateTableName(r.new); err != nil {
			return nil, fmt.Errorf("改名目标 %s 不符合全局表命名规则: %w", r.new, err)
		}
	}

	return []*drillCase{
		renameCase(d, renames),
		renameConflictCase(d, renames),
		markdownCase(d),
		ownerEpochCase(d),
		orderingCase(d),
	}, nil
}

// quote 把字符串转成 SQL 字面量。
func quote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}

// tableExistsQuery 探测表是否存在。
func tableExistsQuery(d dialect, table string) string {
	if d == dialectPostgres {
		return fmt.Sprintf(
			`SELECT count(*) FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = %s`,
			quote(table))
	}
	return fmt.Sprintf(`SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = %s`, quote(table))
}

// columnExistsQuery 探测列是否存在。
func columnExistsQuery(d dialect, table, column string) string {
	if d == dialectPostgres {
		return fmt.Sprintf(
			`SELECT count(*) FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = %s AND column_name = %s`,
			quote(table), quote(column))
	}
	return fmt.Sprintf(`SELECT count(*) FROM pragma_table_info(%s) WHERE name = %s`, quote(table), quote(column))
}

// indexExistsQuery 探测索引是否存在。
func indexExistsQuery(d dialect, index string) string {
	if d == dialectPostgres {
		return fmt.Sprintf(
			`SELECT count(*) FROM pg_indexes WHERE schemaname = current_schema() AND indexname = %s`,
			quote(index))
	}
	return fmt.Sprintf(`SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = %s`, quote(index))
}

// renameCase 演练「全库表改名」补丁。
//
// 旧结构：按 internal/db/table_naming.go 的改名清单逐张建旧表（清单从源码解析，
// 补丁新增改名时演练自动纳入覆盖）。每张表写两行存量数据：中文内容 + NULL + int64 边界值。
// 升级：ALTER TABLE … RENAME TO。回滚：改名回退。
func renameCase(d dialect, renames []renamePair) *drillCase {
	c := &drillCase{
		ID:         "rename",
		Title:      fmt.Sprintf("表改名补丁（ensureTableNamingSchema，%d 张表）", len(renames)),
		SourceFile: "internal/db/table_naming.go",
		SourceFunc: "ensureTableNamingSchema",
		Adapted: map[string]string{
			"ALTER TABLE %q RENAME TO %q": "补丁里是带占位符的模板语句，演练按改名清单逐条展开为具体表名执行",
			"information_schema.tables":   "补丁用 information_schema 探测表是否存在；演练在 SQLite 上用 sqlite_master 等价探测",
		},
	}

	for _, r := range renames {
		c.CleanupTables = append(c.CleanupTables, r.old, r.new)
		c.OldSchema = append(c.OldSchema, stmt{
			Text: fmt.Sprintf(`CREATE TABLE %q (id text PRIMARY KEY, payload text, num bigint)`, r.old),
		})
		c.Seed = append(c.Seed,
			stmt{Text: fmt.Sprintf(`INSERT INTO %q (id, payload, num) VALUES (%s, %s, 0)`,
				r.old, quote(r.old+"-r1"), quote("中文内容-"+r.old))},
			stmt{Text: fmt.Sprintf(`INSERT INTO %q (id, payload, num) VALUES (%s, NULL, 9223372036854775807)`,
				r.old, quote(r.old+"-r2"))},
		)
		c.Upgrade = append(c.Upgrade, stmt{
			Text: fmt.Sprintf(`ALTER TABLE %q RENAME TO %q`, r.old, r.new),
		})
		c.Rollback = append(c.Rollback, stmt{
			Text: fmt.Sprintf(`ALTER TABLE %q RENAME TO %q`, r.new, r.old),
		})
		c.Checks = append(c.Checks,
			check{Name: "新表存在 " + r.new, Query: tableExistsQuery(d, r.new), Expect: "1"},
			check{Name: "旧表消失 " + r.old, Query: tableExistsQuery(d, r.old), Expect: "0"},
			check{Name: "行数不变 " + r.new, Query: fmt.Sprintf(`SELECT count(*) FROM %q`, r.new), Expect: "2"},
			check{Name: "中文内容保留 " + r.new, Query: fmt.Sprintf(`SELECT payload FROM %q WHERE id = %s`, r.new, quote(r.old+"-r1")), Expect: "中文内容-" + r.old},
			check{Name: "NULL 保留 " + r.new, Query: fmt.Sprintf(`SELECT count(*) FROM %q WHERE payload IS NULL`, r.new), Expect: "1"},
			check{Name: "int64 边界值保留 " + r.new, Query: fmt.Sprintf(`SELECT num FROM %q WHERE id = %s`, r.new, quote(r.old+"-r2")), Expect: "9223372036854775807"},
		)
		c.RollbackChecks = append(c.RollbackChecks,
			check{Name: "旧表恢复 " + r.old, Query: tableExistsQuery(d, r.old), Expect: "1"},
			check{Name: "新表消失 " + r.new, Query: tableExistsQuery(d, r.new), Expect: "0"},
			check{Name: "回滚后行数不变 " + r.old, Query: fmt.Sprintf(`SELECT count(*) FROM %q`, r.old), Expect: "2"},
			check{Name: "回滚后中文内容保留 " + r.old, Query: fmt.Sprintf(`SELECT payload FROM %q WHERE id = %s`, r.old, quote(r.old+"-r1")), Expect: "中文内容-" + r.old},
		)
	}
	return c
}

// renameConflictCase 演练改名补丁的「新旧表并存只告警」分支。
//
// 补丁逻辑：目标表已存在时跳过改名（只打日志），不动任何数据。
func renameConflictCase(d dialect, renames []renamePair) *drillCase {
	pair := renames[0]
	c := &drillCase{
		ID:            "rename-conflict",
		Title:         fmt.Sprintf("新旧表并存分支（ensureTableNamingSchema：%s 与 %s 同时存在）", pair.old, pair.new),
		SourceFile:    "internal/db/table_naming.go",
		SourceFunc:    "ensureTableNamingSchema",
		SkipUpgrade:   fmt.Sprintf("目标表 %s 已存在，补丁只告警不改名", pair.new),
		CleanupTables: []string{pair.old, pair.new},
		Adapted: map[string]string{
			"ALTER TABLE %q RENAME TO %q": "补丁里是带占位符的模板语句，演练按改名清单逐条展开为具体表名执行",
			"information_schema.tables":   "补丁用 information_schema 探测表是否存在；演练在 SQLite 上用 sqlite_master 等价探测",
		},
	}
	c.OldSchema = []stmt{
		{Text: fmt.Sprintf(`CREATE TABLE %q (id text PRIMARY KEY, payload text, num bigint)`, pair.old)},
		{Text: fmt.Sprintf(`CREATE TABLE %q (id text PRIMARY KEY, payload text, num bigint)`, pair.new)},
	}
	c.Seed = []stmt{
		{Text: fmt.Sprintf(`INSERT INTO %q (id, payload, num) VALUES (%s, %s, 1)`, pair.old, quote(pair.old+"-r1"), quote("旧表数据"))},
		{Text: fmt.Sprintf(`INSERT INTO %q (id, payload, num) VALUES (%s, %s, 2)`, pair.new, quote(pair.new+"-r1"), quote("新表数据"))},
	}
	c.Checks = []check{
		{Name: "旧表仍在 " + pair.old, Query: tableExistsQuery(d, pair.old), Expect: "1"},
		{Name: "新表仍在 " + pair.new, Query: tableExistsQuery(d, pair.new), Expect: "1"},
		{Name: "旧表数据未被搬走 " + pair.old, Query: fmt.Sprintf(`SELECT count(*) FROM %q`, pair.old), Expect: "1"},
		{Name: "新表数据未被覆盖 " + pair.new, Query: fmt.Sprintf(`SELECT count(*) FROM %q`, pair.new), Expect: "1"},
		{Name: "新表内容原样 " + pair.new, Query: fmt.Sprintf(`SELECT payload FROM %q WHERE id = %s`, pair.new, quote(pair.new+"-r1")), Expect: "新表数据"},
	}
	// 回滚＝把「并存」状态拆回「只有旧表」。
	c.Rollback = []stmt{
		{Text: fmt.Sprintf(`DROP TABLE %q`, pair.new)},
	}
	c.RollbackChecks = []check{
		{Name: "回滚后旧表仍在 " + pair.old, Query: tableExistsQuery(d, pair.old), Expect: "1"},
		{Name: "回滚后新表已删 " + pair.new, Query: tableExistsQuery(d, pair.new), Expect: "0"},
		{Name: "回滚后旧表数据完好 " + pair.old, Query: fmt.Sprintf(`SELECT count(*) FROM %q`, pair.old), Expect: "1"},
	}
	return c
}

// markdownCase 演练「文档表补 Markdown 源码列」补丁（ensureMarkdownSchema）。
//
// 旧结构：kb_documents 没有 content_markdown 列。
// 升级：ADD COLUMN NOT NULL DEFAULT 空串。
// 回滚：DROP COLUMN（存量行必须原样留下）。
func markdownCase(d dialect) *drillCase {
	const addColumn = `ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS content_markdown text NOT NULL DEFAULT ''`
	c := &drillCase{
		ID:            "markdown-column",
		Title:         "文档表补 Markdown 列（ensureMarkdownSchema）",
		SourceFile:    "internal/db/db.go",
		SourceFunc:    "ensureMarkdownSchema",
		CleanupTables: []string{"kb_documents"},
		Adapted: map[string]string{
			"ADD COLUMN IF NOT EXISTS content_markdown": "SQLite 不支持 ADD COLUMN IF NOT EXISTS；演练先确认列不存在再 ADD COLUMN，语义等价",
		},
	}
	c.OldSchema = []stmt{
		{Text: `CREATE TABLE kb_documents (id uuid PRIMARY KEY, title text NOT NULL, content_html text)`},
	}
	c.Seed = []stmt{
		{Text: `INSERT INTO kb_documents (id, title, content_html) VALUES ('00000000-0000-0000-0000-0000000000b1', '中文标题：元矩阵', NULL)`},
		{Text: `INSERT INTO kb_documents (id, title, content_html) VALUES ('00000000-0000-0000-0000-0000000000b2', '', '')`},
		{Text: `INSERT INTO kb_documents (id, title, content_html) VALUES ('00000000-0000-0000-0000-0000000000b3', '边界值用例', '长正文填充内容')`},
		{Text: `INSERT INTO kb_documents (id, title, content_html) VALUES ('00000000-0000-0000-0000-0000000000b4', '边界值用例', '长正文填充内容')`},
	}
	c.Upgrade = []stmt{
		{
			Source: addColumn,
			Text:   addColumn,
			SQLite: `ALTER TABLE kb_documents ADD COLUMN content_markdown text NOT NULL DEFAULT ''`,
		},
	}
	c.Checks = []check{
		{Name: "行数不变", Query: `SELECT count(*) FROM kb_documents`, Expect: "4"},
		{Name: "新列已存在", Query: columnExistsQuery(d, "kb_documents", "content_markdown"), Expect: "1"},
		{Name: "新列取默认空串", Query: `SELECT count(*) FROM kb_documents WHERE content_markdown = ''`, Expect: "4"},
		{Name: "原列 NULL 仍在", Query: `SELECT count(*) FROM kb_documents WHERE content_html IS NULL`, Expect: "1"},
		{Name: "中文标题保留", Query: `SELECT count(*) FROM kb_documents WHERE title = '中文标题：元矩阵'`, Expect: "1"},
		{Name: "长正文保留", Query: `SELECT count(*) FROM kb_documents WHERE content_html = '长正文填充内容'`, Expect: "2"},
	}
	c.Rollback = []stmt{
		{Text: `ALTER TABLE kb_documents DROP COLUMN content_markdown`},
	}
	c.RollbackChecks = []check{
		{Name: "新列已删除", Query: columnExistsQuery(d, "kb_documents", "content_markdown"), Expect: "0"},
		{Name: "回滚后行数不变", Query: `SELECT count(*) FROM kb_documents`, Expect: "4"},
		{Name: "回滚后中文标题仍在", Query: `SELECT count(*) FROM kb_documents WHERE title = '中文标题：元矩阵'`, Expect: "1"},
		{Name: "回滚后原列 NULL 仍在", Query: `SELECT count(*) FROM kb_documents WHERE content_html IS NULL`, Expect: "1"},
	}
	return c
}

// ownerEpochCase 演练「文档表补所有权代数」补丁（ensureDocumentOwnerEpochSchema）。
//
// 旧结构：kb_documents 没有 owner_epoch 列。
// 升级：ADD COLUMN NOT NULL DEFAULT 0，存量行保持原值。
// 回滚：DROP COLUMN。
func ownerEpochCase(d dialect) *drillCase {
	const addColumn = `ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS owner_epoch integer NOT NULL DEFAULT 0`
	c := &drillCase{
		ID:            "document-owner-epoch",
		Title:         "文档表补所有权代数（ensureDocumentOwnerEpochSchema）",
		SourceFile:    "internal/db/db.go",
		SourceFunc:    "ensureDocumentOwnerEpochSchema",
		CleanupTables: []string{"kb_documents"},
		Adapted: map[string]string{
			"ADD COLUMN IF NOT EXISTS owner_epoch": "SQLite 不支持 ADD COLUMN IF NOT EXISTS；演练先确认列不存在再 ADD COLUMN，语义等价",
		},
	}
	c.OldSchema = []stmt{
		{Text: `CREATE TABLE kb_documents (id uuid PRIMARY KEY, title text NOT NULL)`},
	}
	c.Seed = []stmt{
		{Text: `INSERT INTO kb_documents (id, title) VALUES ('00000000-0000-0000-0000-0000000000c1', '中文标题：元矩阵')`},
		{Text: `INSERT INTO kb_documents (id, title) VALUES ('00000000-0000-0000-0000-0000000000c2', '')`},
	}
	c.Upgrade = []stmt{
		{
			Source: addColumn,
			Text:   addColumn,
			SQLite: `ALTER TABLE kb_documents ADD COLUMN owner_epoch integer NOT NULL DEFAULT 0`,
		},
	}
	c.Checks = []check{
		{Name: "行数不变", Query: `SELECT count(*) FROM kb_documents`, Expect: "2"},
		{Name: "新列已存在", Query: columnExistsQuery(d, "kb_documents", "owner_epoch"), Expect: "1"},
		{Name: "存量行默认是 0", Query: `SELECT count(*) FROM kb_documents WHERE owner_epoch = 0`, Expect: "2"},
		{Name: "中文标题保留", Query: `SELECT count(*) FROM kb_documents WHERE title = '中文标题：元矩阵'`, Expect: "1"},
	}
	c.Rollback = []stmt{
		{Text: `ALTER TABLE kb_documents DROP COLUMN owner_epoch`},
	}
	c.RollbackChecks = []check{
		{Name: "新列已删除", Query: columnExistsQuery(d, "kb_documents", "owner_epoch"), Expect: "0"},
		{Name: "回滚后行数不变", Query: `SELECT count(*) FROM kb_documents`, Expect: "2"},
		{Name: "回滚后中文标题仍在", Query: `SELECT count(*) FROM kb_documents WHERE title = '中文标题：元矩阵'`, Expect: "1"},
	}
	return c
}

// orderingCase 演练「项目页条目补排序位与固定标记」补丁（ensureProjectItemsOrderingSchema）。
//
// 旧结构：kb_documents 没有 sort_order / pinned；kb_spaces 有 sort_order、没有 pinned。
// 升级：补列 + 建索引 + 按窗口函数回填连续顺序位。
// 回滚：先删索引再删列（SQLite 不允许删掉被索引引用的列）。
func orderingCase(d dialect) *drillCase {
	c := &drillCase{
		ID:            "project-items-ordering",
		Title:         "项目页条目排序位与固定标记（ensureProjectItemsOrderingSchema）",
		SourceFile:    "internal/db/db.go",
		SourceFunc:    "ensureProjectItemsOrderingSchema",
		CleanupTables: []string{"kb_documents", "kb_spaces"},
		Adapted: map[string]string{
			"ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0": "SQLite 不支持 ADD COLUMN IF NOT EXISTS；演练先确认列不存在再 ADD COLUMN，语义等价",
			"ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false": "SQLite 不支持 ADD COLUMN IF NOT EXISTS；演练先确认列不存在再 ADD COLUMN，语义等价",
			"UPDATE kb_documents d": "SQLite 的 UPDATE…FROM 子查询可能逐行重算；演练改用 CTE 物化窗口结果，别名写成 UPDATE 表 AS 别名",
			"UPDATE kb_spaces s":    "SQLite 的 UPDATE…FROM 子查询可能逐行重算；演练改用 CTE 物化窗口结果，别名写成 UPDATE 表 AS 别名",
		},
	}
	c.OldSchema = []stmt{
		{Text: `CREATE TABLE kb_documents (id uuid PRIMARY KEY, project_id uuid, title text, updated_at timestamptz)`},
		{Text: `CREATE TABLE kb_spaces (id uuid PRIMARY KEY, project_id uuid, name text, created_at timestamptz, sort_order integer NOT NULL DEFAULT 0)`},
	}
	c.Seed = []stmt{
		{Text: `INSERT INTO kb_documents (id, project_id, title, updated_at) VALUES ('00000000-0000-0000-0000-0000000000d1', '11111111-1111-1111-1111-111111111111', '排序回填用例-最新', '2026-01-03 10:00:00')`},
		{Text: `INSERT INTO kb_documents (id, project_id, title, updated_at) VALUES ('00000000-0000-0000-0000-0000000000d2', '11111111-1111-1111-1111-111111111111', '排序回填用例-最旧', '2026-01-01 10:00:00')`},
		{Text: `INSERT INTO kb_documents (id, project_id, title, updated_at) VALUES ('00000000-0000-0000-0000-0000000000d3', '11111111-1111-1111-1111-111111111111', '排序回填用例-居中', '2026-01-02 10:00:00')`},
		{Text: `INSERT INTO kb_documents (id, project_id, title, updated_at) VALUES ('00000000-0000-0000-0000-0000000000d4', '22222222-2222-2222-2222-222222222222', '另一个项目', '2026-01-04 10:00:00')`},
		{Text: `INSERT INTO kb_spaces (id, project_id, name, created_at, sort_order) VALUES ('00000000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111', '默认知识库', '2026-01-01 10:00:00', 0)`},
		{Text: `INSERT INTO kb_spaces (id, project_id, name, created_at, sort_order) VALUES ('00000000-0000-0000-0000-0000000000a2', '22222222-2222-2222-2222-222222222222', '产品手册', '2026-01-02 10:00:00', 0)`},
		{Text: `INSERT INTO kb_spaces (id, project_id, name, created_at, sort_order) VALUES ('00000000-0000-0000-0000-0000000000a3', '11111111-1111-1111-1111-111111111111', '研发笔记', '2026-01-03 10:00:00', 0)`},
	}
	c.Upgrade = orderingUpgrade()
	c.Checks = []check{
		{Name: "文档行数不变", Query: `SELECT count(*) FROM kb_documents`, Expect: "4"},
		{Name: "知识库行数不变", Query: `SELECT count(*) FROM kb_spaces`, Expect: "3"},
		{Name: "文档补出 sort_order 列", Query: columnExistsQuery(d, "kb_documents", "sort_order"), Expect: "1"},
		{Name: "文档补出 pinned 列", Query: columnExistsQuery(d, "kb_documents", "pinned"), Expect: "1"},
		{Name: "知识库补出 pinned 列", Query: columnExistsQuery(d, "kb_spaces", "pinned"), Expect: "1"},
		{Name: "最新文档顺序位为 0", Query: `SELECT sort_order FROM kb_documents WHERE id = '00000000-0000-0000-0000-0000000000d1'`, Expect: "0"},
		{Name: "居中文档顺序位为 1", Query: `SELECT sort_order FROM kb_documents WHERE id = '00000000-0000-0000-0000-0000000000d3'`, Expect: "1"},
		{Name: "最旧文档顺序位为 2", Query: `SELECT sort_order FROM kb_documents WHERE id = '00000000-0000-0000-0000-0000000000d2'`, Expect: "2"},
		{Name: "另一个项目顺序位为 0", Query: `SELECT sort_order FROM kb_documents WHERE id = '00000000-0000-0000-0000-0000000000d4'`, Expect: "0"},
		{Name: "首个知识库顺序位为 0", Query: `SELECT sort_order FROM kb_spaces WHERE id = '00000000-0000-0000-0000-0000000000a1'`, Expect: "0"},
		{Name: "第二个知识库顺序位为 1", Query: `SELECT sort_order FROM kb_spaces WHERE id = '00000000-0000-0000-0000-0000000000a3'`, Expect: "1"},
		{Name: "别的项目知识库顺序位为 0", Query: `SELECT sort_order FROM kb_spaces WHERE id = '00000000-0000-0000-0000-0000000000a2'`, Expect: "0"},
		{Name: "文档默认未固定", Query: `SELECT count(*) FROM kb_documents WHERE pinned = false`, Expect: "4"},
		{Name: "知识库默认未固定", Query: `SELECT count(*) FROM kb_spaces WHERE pinned = false`, Expect: "3"},
		{Name: "文档排序索引已建", Query: indexExistsQuery(d, "idx_docs_project_pinned_sort"), Expect: "1"},
		{Name: "知识库排序索引已建", Query: indexExistsQuery(d, "idx_kb_spaces_project_pinned_sort"), Expect: "1"},
		{Name: "中文标题保留", Query: `SELECT count(*) FROM kb_documents WHERE title = '排序回填用例-最新'`, Expect: "1"},
	}
	c.Rollback = []stmt{
		{Text: `DROP INDEX IF EXISTS idx_docs_project_pinned_sort`},
		{Text: `DROP INDEX IF EXISTS idx_kb_spaces_project_pinned_sort`},
		{Text: `ALTER TABLE kb_documents DROP COLUMN sort_order`},
		{Text: `ALTER TABLE kb_documents DROP COLUMN pinned`},
		{Text: `ALTER TABLE kb_spaces DROP COLUMN pinned`},
	}
	c.RollbackChecks = []check{
		{Name: "sort_order 列已回滚", Query: columnExistsQuery(d, "kb_documents", "sort_order"), Expect: "0"},
		{Name: "文档 pinned 列已回滚", Query: columnExistsQuery(d, "kb_documents", "pinned"), Expect: "0"},
		{Name: "知识库 pinned 列已回滚", Query: columnExistsQuery(d, "kb_spaces", "pinned"), Expect: "0"},
		{Name: "回滚后文档行数不变", Query: `SELECT count(*) FROM kb_documents`, Expect: "4"},
		{Name: "回滚后知识库行数不变", Query: `SELECT count(*) FROM kb_spaces`, Expect: "3"},
		{Name: "回滚后中文标题仍在", Query: `SELECT count(*) FROM kb_documents WHERE title = '排序回填用例-最新'`, Expect: "1"},
		{Name: "回滚后索引已清理", Query: indexExistsQuery(d, "idx_docs_project_pinned_sort"), Expect: "0"},
	}
	return c
}

// orderingUpgrade 返回 ensureProjectItemsOrderingSchema 的等价升级步骤。
func orderingUpgrade() []stmt {
	return []stmt{
		{
			Source: `ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0`,
			Text:   `ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0`,
			SQLite: `ALTER TABLE kb_documents ADD COLUMN sort_order integer NOT NULL DEFAULT 0`,
		},
		{
			Source: `ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false`,
			Text:   `ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false`,
			SQLite: `ALTER TABLE kb_documents ADD COLUMN pinned boolean NOT NULL DEFAULT false`,
		},
		{
			Source: `CREATE INDEX IF NOT EXISTS idx_docs_project_pinned_sort ON kb_documents (project_id, pinned DESC, sort_order ASC, updated_at DESC)`,
			Text:   `CREATE INDEX IF NOT EXISTS idx_docs_project_pinned_sort ON kb_documents (project_id, pinned DESC, sort_order ASC, updated_at DESC)`,
		},
		{
			Source: `ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false`,
			Text:   `ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false`,
			SQLite: `ALTER TABLE kb_spaces ADD COLUMN pinned boolean NOT NULL DEFAULT false`,
		},
		{
			Source: `CREATE INDEX IF NOT EXISTS idx_kb_spaces_project_pinned_sort ON kb_spaces (project_id, pinned DESC, sort_order ASC)`,
			Text:   `CREATE INDEX IF NOT EXISTS idx_kb_spaces_project_pinned_sort ON kb_spaces (project_id, pinned DESC, sort_order ASC)`,
		},
		{
			Postgres: `UPDATE kb_documents d
  SET sort_order = sub.pos
  FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY updated_at DESC, id ASC) - 1 AS pos
    FROM kb_documents
    WHERE project_id IS NOT NULL AND sort_order = 0
  ) sub
  WHERE d.id = sub.id AND d.sort_order = 0`,
			SQLite: `WITH pos AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY updated_at DESC, id ASC) - 1 AS pos
  FROM kb_documents
  WHERE project_id IS NOT NULL AND sort_order = 0
)
UPDATE kb_documents AS d SET sort_order = pos.pos FROM pos WHERE d.id = pos.id AND d.sort_order = 0`,
		},
		{
			Postgres: `UPDATE kb_spaces s
  SET sort_order = sub.pos
  FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at ASC, id ASC) - 1 AS pos
    FROM kb_spaces
    WHERE sort_order = 0
  ) sub
  WHERE s.id = sub.id AND sort_order = 0`,
			SQLite: `WITH pos AS (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at ASC, id ASC) - 1 AS pos
  FROM kb_spaces
  WHERE sort_order = 0
)
UPDATE kb_spaces AS d SET sort_order = pos.pos FROM pos WHERE d.id = pos.id AND d.sort_order = 0`,
		},
	}
}
