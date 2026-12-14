package db

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

func Connect(databaseURL string) (*gorm.DB, error) {
	return ConnectWithPool(databaseURL, PoolOptions{})
}

// PoolOptions 是连接池参数（来自分层配置）。
type PoolOptions struct {
	MaxOpenConns       int
	MaxIdleConns       int
	ConnMaxLifetimeMin int
	ConnMaxIdleMin     int
}

// ConnectWithPool 建立连接并按配置设置连接池。
func ConnectWithPool(databaseURL string, opts PoolOptions) (*gorm.DB, error) {
	gdb, err := gorm.Open(postgres.Open(databaseURL), &gorm.Config{
		// 走脱敏日志器：默认日志器会把「按 token 查不到记录」的完整 SQL 打出来，
		// 分享 token 就这样进了日志文件（见 logger.go）。
		Logger: NewLogger(logger.Warn),
	})
	if err != nil {
		return nil, fmt.Errorf("connect postgres: %w", err)
	}
	// 显式配置连接池。
	//
	// 不配置时 GORM 默认「连接数无上限、空闲连接仅 2 条」，
	// 压测或并发高峰下会瞬间打满 Postgres 的 max_connections（默认 100），
	// 新连接被服务端拒绝，报 `tls error: EOF` / `too many clients`，
	// 表现出来就是随机 404 / 500 —— 这类「假 404」最难排查。
	pool, err := gdb.DB()
	if err != nil {
		return nil, fmt.Errorf("get sql.DB: %w", err)
	}
	// 50 / 10 是技术文档 §16.3 给出的建议值：
	// 30 条连接在「多维表格并发查询 + 压测」场景下会成为瓶颈
	// （连接池打满 → 等待 → P95 抖动）。Postgres 默认 max_connections=100，
	// 50 条留有余量且不会顶满。
	pool.SetMaxOpenConns(intEnv("DB_MAX_OPEN_CONNS", pickInt(opts.MaxOpenConns, 50)))
	pool.SetMaxIdleConns(intEnv("DB_MAX_IDLE_CONNS", pickInt(opts.MaxIdleConns, 10)))
	pool.SetConnMaxLifetime(time.Duration(intEnv("DB_CONN_MAX_LIFETIME_MIN", pickInt(opts.ConnMaxLifetimeMin, 30))) * time.Minute)
	pool.SetConnMaxIdleTime(time.Duration(intEnv("DB_CONN_MAX_IDLE_MIN", pickInt(opts.ConnMaxIdleMin, 5))) * time.Minute)
	return gdb, nil
}

// pickInt 返回配置值；<=0 时用缺省值。
func pickInt(v, def int) int {
	if v <= 0 {
		return def
	}
	return v
}

// intEnv 读取整数型环境变量，缺省或非法时返回默认值。
func intEnv(key string, def int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return def
	}
	v, err := strconv.Atoi(raw)
	if err != nil || v <= 0 {
		return def
	}
	return v
}

func AutoMigrate(gdb *gorm.DB) error {
	// 改名必须排在 AutoMigrate 前面：先建表再改名会把旧数据留在旧表里。
	if err := ensureTableNamingSchema(gdb); err != nil {
		return fmt.Errorf("table naming schema: %w", err)
	}
	if err := gdb.AutoMigrate(
		&model.User{},
		&model.Project{},
		&model.CanvasDocument{},
		&model.CanvasRevision{},
		&model.CanvasContentBlock{},
		// 保存与备份的幂等记录必须随服务一起迁移；唯一约束是并发重试的最终防线。
		&model.DocumentSaveOperation{},
		&model.BackupImport{},
		&model.MediaCategory{},
		&model.MediaAsset{},
		&model.MediaReference{},
		&model.PasswordResetToken{},
		// 活动日志：登录、退出与写操作的留痕。
		&model.ActivityLog{},
		// 知识库目录树节点。
		&model.KnowledgeNode{},
		// 目录节点的删除墓碑：硬删除后增量客户端才知道哪个节点没了（条 12）。
		&model.KnowledgeNodeTombstone{},
		// 知识库（项目下的知识空间）：一个项目可以有多个，目录树按它分组。
		&model.KnowledgeSpace{},
		&model.KnowledgeSpaceGroup{},
		&model.KnowledgeSpaceGroupMember{},
		// 知识库反向引用：@ 文档 mention / 画布嵌入块的出向索引。
		&model.PageReference{},
		// 知识库 2.0：模板、页面属性、评论、变更事件、最近浏览。
		&model.KnowledgeTemplate{},
		&model.DocProperty{},
		&model.DocComment{},
		&model.UserNotification{},
		&model.KnowledgeEvent{},
		&model.KnowledgeView{},
		// 个人工作台状态：按用户+空间落库，替代浏览器本机存储。
		&model.KnowledgeWorkspaceState{},
		// 阅读位置、个人划线、文档治理、标题跳转、访问申请、评论指派、通知偏好、目录视图。
		&model.KnowledgeReadingState{},
		&model.KnowledgePersonalHighlight{},
		&model.KnowledgeDocPolicy{},
		&model.KnowledgeTitleRedirect{},
		&model.KnowledgeAccessRequest{},
		&model.KnowledgeCommentTask{},
		&model.KnowledgeNotifyPref{},
		&model.KnowledgeCatalogView{},
		&model.KnowledgeSearchHistory{},
		&model.KnowledgeTrashMark{},
		// 知识库 6.0：空间成员、presence 共享存储、协同增量、向量切片。
		&model.KnowledgeMember{},
		&model.KnowledgePresence{},
		&model.DocCRDTUpdate{},
		// 正文协同操作日志（与文档保存版本对齐），独立于旧 HTML 级 doc_crdt_updates。
		&model.DocOperation{},
		// 用户+文档级审计骨架（A3）；块类型/父子等到 B2。
		&model.DocAuditEvent{},
		// B2：派生块表、块修订与块引用。
		&model.DocBlock{},
		&model.DocBlockRevision{},
		&model.DocBlockRef{},
		&model.KnowledgeDocSurface{},
		&model.KnowledgeFlashcard{},
		&model.KnowledgeFlashcardReview{},
		&model.KnowledgePDFAnnotation{},
		&model.KnowledgeChunk{},
		// 知识库 5.0：评论已读位与业务标签词库。
		&model.DocCommentRead{},
		&model.KnowledgeTagDict{},
		// 知识库 3.0：节点结构化数据、分享链接、历史版本快照。
		&model.KnowledgeNodeData{},
		&model.KnowledgeShare{},
		&model.KnowledgeDocVersion{},
		// 多维表格 Base Engine：Base/表/字段/记录/投影/视图/关联/公式/审计/事件。
		&model.BaseApp{},
		&model.BaseTable{},
		&model.BaseField{},
		&model.BaseFieldPolicy{},
		&model.BaseRecord{},
		&model.BaseRecordGrant{},
		&model.BaseRecordComment{},
		&model.BaseRecordShare{},
		&model.BaseStatusSpan{},
		&model.BaseExternalSource{},
		&model.BaseCellPresence{},
		&model.BaseRecordValue{},
		&model.BaseView{},
		&model.BaseViewPref{},
		&model.BaseRecordLink{},
		&model.BaseRecordReverseLink{},
		&model.BaseFieldFormula{},
		&model.BaseFormulaDependency{},
		&model.BaseOperationLog{},
		&model.BaseEventOutbox{},
		// 大批量导入的后台任务（技术文档 §16.2：超大导入不在单次请求内处理）。
		&model.BaseImportJob{},
		// 通讯录分组：人员字段可以引用一个组而不是一个人。
		&model.BaseUserGroup{},
		// 幂等键：批量创建 / 导入 / 重试去重（共享方案 §10.9）。
		&model.IdempotencyKey{},
	); err != nil {
		return fmt.Errorf("automigrate: %w", err)
	}
	if err := gdb.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS uniq_media_user_sha ON media_assets (user_id, sha256)`).Error; err != nil {
		return fmt.Errorf("media unique index: %w", err)
	}
	if err := ensureSearchSchema(gdb); err != nil {
		log.Printf("ensureSearchSchema warning: %v", err)
	}
	if err := ensureKnowledgeSearchIndexes(gdb); err != nil {
		log.Printf("ensureKnowledgeSearchIndexes warning: %v", err)
	}
	if err := ensureQueryIndexes(gdb); err != nil {
		log.Printf("ensureQueryIndexes warning: %v", err)
	}
	if err := ensureResetIndexes(gdb); err != nil {
		log.Printf("ensureResetIndexes warning: %v", err)
	}
	// 项目列表的「固定 + 手工排序」列与索引（必须在 AutoMigrate 之后，
	// 这样新库也能建出列；旧库靠 ALTER 补列 + 回填顺序位）。
	if err := ensureProjectOrderingSchema(gdb); err != nil {
		log.Printf("ensureProjectOrderingSchema warning: %v", err)
	}
	if err := backfillKnowledgeAuthors(gdb); err != nil {
		log.Printf("backfillKnowledgeAuthors warning: %v", err)
	}
	if err := ensureShareSchema(gdb); err != nil {
		log.Printf("ensureShareSchema warning: %v", err)
	}
	if err := ensureChunkContentHash(gdb); err != nil {
		log.Printf("ensureChunkContentHash warning: %v", err)
	}
	if err := ensureCommentAnchorState(gdb); err != nil {
		log.Printf("ensureCommentAnchorState warning: %v", err)
	}
	if err := ensureCommentBlockAnchors(gdb); err != nil {
		log.Printf("ensureCommentBlockAnchors warning: %v", err)
	}
	if err := ensureAuditLogSchema(gdb); err != nil {
		log.Printf("ensureAuditLogSchema warning: %v", err)
	}
	if err := ensureVersionSnapshotSchema(gdb); err != nil {
		log.Printf("ensureVersionSnapshotSchema warning: %v", err)
	}
	if err := ensureMarkdownSchema(gdb); err != nil {
		log.Printf("ensureMarkdownSchema warning: %v", err)
	}
	if err := ensureDocumentOwnerEpochSchema(gdb); err != nil {
		log.Printf("ensureDocumentOwnerEpochSchema warning: %v", err)
	}
	if err := ensureBaseEngineIndexes(gdb); err != nil {
		log.Printf("ensureBaseEngineIndexes warning: %v", err)
	}
	// 关键字检索索引：装不上 pg_trgm 时静默跳过（只影响速度）。
	if err := ensureBaseSearchIndex(gdb); err != nil {
		log.Printf("ensureBaseSearchIndex warning: %v", err)
	}
	// 清理重复索引（表改名残留）：幂等，失败只记日志不阻断启动。
	if err := ensureBaseDedupeIndexes(gdb); err != nil {
		log.Printf("ensureBaseDedupeIndexes warning: %v", err)
	}
	// 投影表 (record_id, field_id) 唯一：排序 JOIN 与窗口计数都依赖 1:1。
	if err := ensureBaseValueUniqueIndex(gdb); err != nil {
		log.Printf("ensureBaseValueUniqueIndex warning: %v", err)
	}
	// 跨表依赖的反查索引：谁依赖这张表。
	if err := ensureBaseDependencyIndex(gdb); err != nil {
		log.Printf("ensureBaseDependencyIndex warning: %v", err)
	}
	// 审计的字段级变更集列。
	if err := ensureBaseAuditChangeSet(gdb); err != nil {
		log.Printf("ensureBaseAuditChangeSet warning: %v", err)
	}
	// JSON 型投影补可搜文本：让附件 / 成员 / 关联记录也能走索引检索。
	if err := ensureBaseSearchableText(gdb); err != nil {
		log.Printf("ensureBaseSearchableText warning: %v", err)
	}
	if err := ensureBaseRecordSortOrder(gdb); err != nil {
		log.Printf("ensureBaseRecordSortOrder warning: %v", err)
	}
	if err := ensureBaseRecordVisibility(gdb); err != nil {
		log.Printf("ensureBaseRecordVisibility warning: %v", err)
	}
	if err := ensureBaseRecordGrants(gdb); err != nil {
		log.Printf("ensureBaseRecordGrants warning: %v", err)
	}
	if err := ensureBaseViewScope(gdb); err != nil {
		log.Printf("ensureBaseViewScope warning: %v", err)
	}
	if err := ensureBaseFormToken(gdb); err != nil {
		log.Printf("ensureBaseFormToken warning: %v", err)
	}
	if err := ensureBaseViewPrefsSchema(gdb); err != nil {
		log.Printf("ensureBaseViewPrefsSchema warning: %v", err)
	}
	if err := ensureBaseFieldNames(gdb); err != nil {
		log.Printf("ensureBaseFieldNames warning: %v", err)
	}
	if err := ensureIdempotencySchema(gdb); err != nil {
		log.Printf("ensureIdempotencySchema warning: %v", err)
	}
	if err := ensureBaseFieldPolicies(gdb); err != nil {
		log.Printf("ensureBaseFieldPolicies warning: %v", err)
	}
	if err := ensureBaseReverseLinks(gdb); err != nil {
		log.Printf("ensureBaseReverseLinks warning: %v", err)
	}
	if err := ensureBaseTenantID(gdb); err != nil {
		log.Printf("ensureBaseTenantID warning: %v", err)
	}
	if err := ensureKnowledgeSpaceSchema(gdb); err != nil {
		log.Printf("ensureKnowledgeSpaceSchema warning: %v", err)
	}
	if err := ensureProjectItemsOrderingSchema(gdb); err != nil {
		log.Printf("ensureProjectItemsOrderingSchema warning: %v", err)
	}
	if err := ensureNodeTombstoneSchema(gdb); err != nil {
		log.Printf("node tombstone schema skip/warn: %v", err)
	}
	if err := ensureTreeSortPrefsSchema(gdb); err != nil {
		log.Printf("ensureTreeSortPrefsSchema warning: %v", err)
	}
	log.Println("AutoMigrate OK: core_users, core_projects, kb_documents, kb_revisions, kb_content_blocks, kb_save_operations, core_backup_imports, media_categories, media_assets, media_references, core_password_reset_tokens")
	return nil
}

// ensureTreeSortPrefsSchema 给目录树偏好表补「排序偏好」两列（清单 007）。
//
// 背景：排序偏好之前只存在浏览器 localStorage，换设备就没了；
// 现在落到 kb_tree_prefs，跟着「用户 + 项目 + 知识库」走。
//
// 幂等：重复执行不会重复加列。
// ensureNodeTombstoneSchema 补齐删除墓碑表的索引。
//
// 为什么显式迁移而不只靠 AutoMigrate：
//   - AutoMigrate 会按 model tag 建索引，但存量库里这张表是新建的，
//     索引名可能与既有约定冲突，显式 CREATE INDEX IF NOT EXISTS 更可控；
//   - 墓碑表只服务增量同步，超过保留期的行可以安全清理（见 cleanupNodeTombstones）。
func ensureNodeTombstoneSchema(gdb *gorm.DB) error {
	stmts := []string{
		`CREATE INDEX IF NOT EXISTS idx_kb_tombstone_project
			ON kb_node_tombstones (project_id, deleted_at, node_id)`,
		`CREATE INDEX IF NOT EXISTS idx_kb_tombstone_node
			ON kb_node_tombstones (node_id)`,
		`CREATE INDEX IF NOT EXISTS idx_kb_tombstone_deleted
			ON kb_node_tombstones (deleted_at)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			log.Printf("node tombstone schema skip/warn: %v (%s)", err, stmt)
		}
	}
	return nil
}

func ensureTreeSortPrefsSchema(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE kb_tree_prefs ADD COLUMN IF NOT EXISTS sort_mode varchar(16) NOT NULL DEFAULT 'tree'`,
		`ALTER TABLE kb_tree_prefs ADD COLUMN IF NOT EXISTS mixed_order boolean NOT NULL DEFAULT false`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			log.Printf("tree sort prefs schema skip/warn: %v (%s)", err, stmt)
		}
	}
	return nil
}

// ensureProjectItemsOrderingSchema 给「项目页的两类条目」补排序位与固定标记：
// 画布（kb_documents 里的 node-graph 文档）与知识库（kb_spaces）。
//
// 为什么显式迁移而不靠 AutoMigrate：
//   - 存量行默认 sort_order = 0，需要按「最近更新」回填成连续顺序位，
//     否则全部为 0 时排序退化成按 updated_at 排，拖拽后顺序会跳；
//   - 项目页列表固定走 (pinned DESC, sort_order ASC)，索引必须一起建。
func ensureProjectItemsOrderingSchema(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0`,
		`ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false`,
		`CREATE INDEX IF NOT EXISTS idx_docs_project_pinned_sort
			ON kb_documents (project_id, pinned DESC, sort_order ASC, updated_at DESC)`,
		`ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false`,
		`CREATE INDEX IF NOT EXISTS idx_kb_spaces_project_pinned_sort
			ON kb_spaces (project_id, pinned DESC, sort_order ASC)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			log.Printf("project items ordering schema skip/warn: %v (%s)", err, stmt)
		}
	}
	// 回填：只处理 sort_order 仍为 0 的行，按最近更新倒序给连续顺序位。
	// 已经排过序的（sort_order != 0）不动。
	if err := gdb.Exec(`UPDATE kb_documents d
  SET sort_order = sub.pos
  FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY updated_at DESC, id ASC) - 1 AS pos
    FROM kb_documents
    WHERE project_id IS NOT NULL AND sort_order = 0
  ) sub
  WHERE d.id = sub.id AND d.sort_order = 0`).Error; err != nil {
		log.Printf("document sort_order backfill warning: %v", err)
	}
	if err := gdb.Exec(`UPDATE kb_spaces s
  SET sort_order = sub.pos
  FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY created_at ASC, id ASC) - 1 AS pos
    FROM kb_spaces
    WHERE sort_order = 0
  ) sub
  WHERE s.id = sub.id AND s.sort_order = 0`).Error; err != nil {
		log.Printf("knowledge space sort_order backfill warning: %v", err)
	}
	return nil
}

// ensureKnowledgeSpaceSchema 让「一个项目多个知识库」这件事在旧库上也能成立。
//
// 背景：以前一个项目只有一棵目录树，「知识库」是项目的别名。
// 现在项目下可以有多个知识库（kb_spaces），目录树节点用 kb_nodes.space_id 归属。
//
// 这里做两件事：
//  1. 给 kb_nodes 补 space_id 列与索引；
//  2. 给每个还没有知识库的项目建一条「默认知识库」，
//     并把它名下 space_id 为空的存量节点回填进去。
//
// 幂等：重复执行不会重复建库，也不会动已经归类好的节点。
func ensureKnowledgeSpaceSchema(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS archived_at timestamptz`,
		`ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS default_template_id varchar(64) NOT NULL DEFAULT ''`,
		`ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false`,
		`ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS trash_retain_days integer NOT NULL DEFAULT 0`,
		`ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS cover_url varchar(512) NOT NULL DEFAULT ''`,
		`ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS theme_color varchar(32) NOT NULL DEFAULT ''`,
		`ALTER TABLE kb_spaces ADD COLUMN IF NOT EXISTS viewer_can_comment boolean NOT NULL DEFAULT false`,
		`ALTER TABLE kb_nodes ADD COLUMN IF NOT EXISTS target_node_id uuid`,
		`CREATE INDEX IF NOT EXISTS idx_kb_nodes_target ON kb_nodes (target_node_id)`,
		`ALTER TABLE kb_shares ADD COLUMN IF NOT EXISTS one_time boolean NOT NULL DEFAULT false`,
		`ALTER TABLE kb_shares ADD COLUMN IF NOT EXISTS consumed boolean NOT NULL DEFAULT false`,
		`ALTER TABLE kb_nodes ADD COLUMN IF NOT EXISTS space_id uuid`,
		`CREATE INDEX IF NOT EXISTS idx_kb_nodes_space ON kb_nodes (space_id, sort_order)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			// 单测用的 SQLite 影子模型可能没有这些表，失败只记日志。
			log.Printf("knowledge space schema skip/warn: %v (%s)", err, stmt)
		}
	}

	// 项目清单：没有知识库的项目要补一条默认知识库。
	var projects []struct {
		ID uuid.UUID `gorm:"column:id"`
	}
	if err := gdb.Model(&model.Project{}).Select("id").Find(&projects).Error; err != nil {
		return err
	}
	if len(projects) == 0 {
		return nil
	}

	var spaces []model.KnowledgeSpace
	if err := gdb.Model(&model.KnowledgeSpace{}).Find(&spaces).Error; err != nil {
		return err
	}
	// 项目 → 它的知识库（按创建顺序，第一个即默认知识库）。
	byProject := map[uuid.UUID][]model.KnowledgeSpace{}
	for _, sp := range spaces {
		byProject[sp.ProjectID] = append(byProject[sp.ProjectID], sp)
	}

	now := time.Now()
	for _, p := range projects {
		list := byProject[p.ID]
		if len(list) == 0 {
			sp := model.KnowledgeSpace{
				ID:        uuid.New(),
				ProjectID: p.ID,
				Name:      "默认知识库",
				Icon:      "📚",
				SortOrder: 0,
				CreatedAt: now,
				UpdatedAt: now,
			}
			if err := gdb.Create(&sp).Error; err != nil {
				log.Printf("knowledge space create warning: %v", err)
				continue
			}
			list = []model.KnowledgeSpace{sp}
			byProject[p.ID] = list
		}
		// 存量节点归到该项目的第一个知识库。
		defaultSpace := list[0]
		if err := gdb.Model(&model.KnowledgeNode{}).
			Where("project_id = ? AND space_id IS NULL", p.ID).
			Update("space_id", defaultSpace.ID).Error; err != nil {
			log.Printf("knowledge node backfill warning: %v", err)
		}
	}
	// 子节点的知识库归属跟父节点保持一致。
	//
	// 为什么需要：目录树按 kb_nodes.space_id 过滤，
	// 子节点若落在父节点之外的知识库里，
	// 「按知识库浏览」时整棵子树看不见，而「全部知识库」里却看得见。
	// 这里按祖先链把子节点回填到根节点所在的知识库，幂等。
	if err := backfillNodeSpaceByAncestor(gdb); err != nil {
		log.Printf("knowledge node space inherit warning: %v", err)
	}
	return nil
}

// backfillNodeSpaceByAncestor 把每个节点的知识库改成它最近祖先（有 space_id 的那个）的知识库。
//
// 幂等：已经是父节点知识库的节点不会被改动。
// 只处理知识库归属不一致的节点，不新增/删除任何行。
func backfillNodeSpaceByAncestor(gdb *gorm.DB) error {
	type nodeRow struct {
		ID       uuid.UUID
		ParentID *uuid.UUID
		SpaceID  *uuid.UUID
	}
	var nodes []nodeRow
	// 只取三列：既避开不同方言的时间列扫描差异，也让回填足够轻。
	if err := gdb.Raw("SELECT id, parent_id, space_id FROM kb_nodes").Scan(&nodes).Error; err != nil {
		return err
	}
	if len(nodes) == 0 {
		return nil
	}
	byID := make(map[uuid.UUID]nodeRow, len(nodes))
	for _, n := range nodes {
		byID[n.ID] = n
	}
	// 自顶向下算每个节点的「应属知识库」：有父节点就完全跟父节点，
	// 没有父节点（根）才用自己的。
	resolved := make(map[uuid.UUID]*uuid.UUID, len(nodes))
	var resolve func(id uuid.UUID, seen map[uuid.UUID]bool) *uuid.UUID
	resolve = func(id uuid.UUID, seen map[uuid.UUID]bool) *uuid.UUID {
		if v, ok := resolved[id]; ok {
			return v
		}
		cur, ok := byID[id]
		if !ok {
			return nil
		}
		if seen[id] {
			return cur.SpaceID
		}
		seen[id] = true
		var space *uuid.UUID
		if cur.ParentID != nil {
			space = resolve(*cur.ParentID, seen)
		}
		if space == nil {
			space = cur.SpaceID
		}
		resolved[id] = space
		return space
	}
	updates := make(map[uuid.UUID]uuid.UUID, len(nodes))
	for _, n := range nodes {
		want := resolve(n.ID, map[uuid.UUID]bool{})
		if want == nil {
			continue
		}
		if n.SpaceID != nil && *n.SpaceID == *want {
			continue
		}
		updates[n.ID] = *want
	}
	if len(updates) == 0 {
		return nil
	}
	for id, spaceID := range updates {
		// 不动 updated_at：这是历史数据纠正，不是用户编辑。
		if err := gdb.Exec("UPDATE kb_nodes SET space_id = ? WHERE id = ?", spaceID, id).Error; err != nil {
			return err
		}
	}
	return nil
}

// ensureMarkdownSchema 给文档表补 Markdown 源码列。
//
// AutoMigrate 会加列，但线上库可能存在历史版本，这里显式补一次，
// 保证「库里存的不只是 HTML，还有 Markdown 源码」。
func ensureMarkdownSchema(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS content_markdown text NOT NULL DEFAULT ''`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return nil
}

// ensureDocumentOwnerEpochSchema 给文档表补所有权代数。
//
// 转移所有权时这个数加一。旧所有者本机还攒着的协同离线更新对不上它，进房时丢掉。
func ensureDocumentOwnerEpochSchema(gdb *gorm.DB) error {
	return gdb.Exec(`ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS owner_epoch integer NOT NULL DEFAULT 0`).Error
}

// ensureShareSchema 让分享链接同时支持「文档」与「知识库节点」两种对象。
//
// GORM 的 AutoMigrate 会补新列，但不会把已有的 NOT NULL 约束放开，
// 所以 document_id 变可空必须显式 ALTER。
func ensureShareSchema(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE kb_shares ALTER COLUMN document_id DROP NOT NULL`,
		`ALTER TABLE kb_shares ADD COLUMN IF NOT EXISTS node_id uuid`,
		`ALTER TABLE kb_shares ADD COLUMN IF NOT EXISTS kind varchar(16) NOT NULL DEFAULT 'doc'`,
		`ALTER TABLE kb_shares ADD COLUMN IF NOT EXISTS allowed_exports varchar(64) NOT NULL DEFAULT ''`,
		// 软撤销：保留 token 行，让分享页能区分「已撤销 / 已过期 / 不存在」。
		`ALTER TABLE kb_shares ADD COLUMN IF NOT EXISTS revoked_at timestamptz`,
		`CREATE INDEX IF NOT EXISTS idx_shares_node ON kb_shares (node_id)`,
		`CREATE INDEX IF NOT EXISTS idx_kb_shares_revoked_at ON kb_shares (revoked_at)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			log.Printf("share schema step skip/warn: %v (%s)", err, stmt)
		}
	}
	// 存量分享链接补类型：画布文档按画布渲染，其余按富文本。
	if err := gdb.Exec(`UPDATE kb_shares s SET kind = 'canvas'
  FROM kb_documents d
  WHERE d.id = s.document_id AND d.canvas_type <> '' AND d.canvas_type <> 'doc'`).Error; err != nil {
		log.Printf("share kind backfill warning: %v", err)
	}
	return nil
}

// ensureResetIndexes adds the indexes the reset code rate limit relies on.
//
// The service counts issued codes per address and per IP inside a time
// window. Without these indexes every rate limit check would scan the whole
// table, which is exactly the kind of query an attacker can hammer.
func ensureResetIndexes(gdb *gorm.DB) error {
	stmts := []string{
		`CREATE INDEX IF NOT EXISTS idx_reset_email_created ON core_password_reset_tokens (email, created_at DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_reset_ip_created ON core_password_reset_tokens (request_ip, created_at DESC)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return nil
}

// ensureProjectOrderingSchema 给项目表补「固定 + 手工排序」两列。
//
// 为什么要显式迁移而不靠 AutoMigrate：
//   - 存量项目的 sort_order 默认 0，需要按「最近更新」回填成连续顺序，
//     否则所有项目 sort_order=0 时列表退化成按 updated_at 排；
//   - 列表查询固定走 (owner_user_id, pinned DESC, sort_order ASC)，
//     索引必须一起建，否则项目一多就退化成全表排序。
func ensureProjectOrderingSchema(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE core_projects ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0`,
		`ALTER TABLE core_projects ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false`,
		`CREATE INDEX IF NOT EXISTS idx_projects_owner_pinned_sort
			ON core_projects (owner_user_id, pinned DESC, sort_order ASC, updated_at DESC)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			log.Printf("project ordering schema skip/warn: %v (%s)", err, stmt)
		}
	}
	// 回填：只处理 sort_order 仍为 0 的项目，按最近更新倒序给连续顺序位。
	// 已经排过序的项目（sort_order != 0）不动。
	return gdb.Exec(`UPDATE core_projects p
  SET sort_order = sub.pos
  FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY owner_user_id ORDER BY updated_at DESC, id ASC) - 1 AS pos
    FROM core_projects
    WHERE sort_order = 0
  ) sub
  WHERE p.id = sub.id AND p.sort_order = 0`).Error
}

// ensureAuditLogSchema 放宽审计表的文本列。
//
// 历史问题：core_activity_logs.action 是 varchar(96)，详情是 varchar(500)，
// 遇到长路径 / 长详情会写不进去，而写入侧只打一行日志 → 审计静默丢失。
// 这里把这两列放宽成 text，并加索引方便按用户/时间查。
func ensureAuditLogSchema(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE core_activity_logs ALTER COLUMN action TYPE text`,
		`ALTER TABLE core_activity_logs ALTER COLUMN detail TYPE text`,
		`ALTER TABLE core_activity_logs ALTER COLUMN path TYPE text`,
		`ALTER TABLE core_activity_logs ALTER COLUMN user_agent TYPE text`,
		`ALTER TABLE core_activity_logs ALTER COLUMN request_id TYPE text`,
		`CREATE INDEX IF NOT EXISTS idx_activity_user_created ON core_activity_logs (user_id, created_at DESC)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			log.Printf("audit schema step skip/warn: %v (%s)", err, stmt)
		}
	}
	return nil
}

// ensureSearchSchema adds content_tsv GENERATED column, GIN indexes, pg_trgm when available.
func ensureSearchSchema(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS content_text TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE kb_documents ADD COLUMN IF NOT EXISTS notes TEXT`,
		`CREATE EXTENSION IF NOT EXISTS pg_trgm`,
	}
	for _, s := range stmts {
		if err := gdb.Exec(s).Error; err != nil {
			log.Printf("schema step skip/warn: %v (%s)", err, s[:min(40, len(s))])
		}
	}
	// Add generated tsvector if missing
	var hasTSV bool
	_ = gdb.Raw(`
SELECT EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_name = 'kb_documents' AND column_name = 'content_tsv'
)`).Scan(&hasTSV).Error
	if !hasTSV {
		if err := gdb.Exec(`
ALTER TABLE kb_documents
  ADD COLUMN content_tsv tsvector
  GENERATED ALWAYS AS (to_tsvector('simple', coalesce(content_text, ''))) STORED
`).Error; err != nil {
			return err
		}
	}
	indexStmts := []string{
		`CREATE INDEX IF NOT EXISTS idx_docs_content_tsv ON kb_documents USING GIN (content_tsv)`,
		`CREATE INDEX IF NOT EXISTS idx_docs_content_trgm ON kb_documents USING GIN (content_text gin_trgm_ops)`,
		`CREATE INDEX IF NOT EXISTS idx_blocks_document_panel ON kb_content_blocks (document_id, panel_id)`,
		`CREATE INDEX IF NOT EXISTS idx_blocks_text_trgm ON kb_content_blocks USING GIN (text_content gin_trgm_ops)`,
	}
	for _, s := range indexStmts {
		if err := gdb.Exec(s).Error; err != nil {
			log.Printf("index step skip/warn: %v", err)
		}
	}
	return nil
}

// ensureVersionSnapshotSchema 给历史版本补增量快照列。
//
// 旧实现每次保存都整份存 HTML；改成「关键帧 + 增量」后，需要记录
// 基线版本、增量内容与是否为增量。已存在的行按关键帧处理（is_delta=false）。
func ensureVersionSnapshotSchema(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE kb_doc_versions ADD COLUMN IF NOT EXISTS is_delta boolean NOT NULL DEFAULT false`,
		`ALTER TABLE kb_doc_versions ADD COLUMN IF NOT EXISTS base_version_id uuid`,
		`ALTER TABLE kb_doc_versions ADD COLUMN IF NOT EXISTS html_delta text NOT NULL DEFAULT ''`,
		// 早期草案用过 is_snapshot（语义与 is_delta 相反），已被 is_delta 取代。
		`ALTER TABLE kb_doc_versions DROP COLUMN IF EXISTS is_snapshot`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			log.Printf("version snapshot schema skip/warn: %v (%s)", err, stmt)
		}
	}
	return nil
}

// ensureKnowledgeSearchIndexes 给知识库检索列补 pg_trgm 索引。
//
// 检索条件用的是 `col ILIKE '%kw%'`，只有在对应列上有 GIN(trgm) 索引时
// 才能避免全表扫描。没有索引时，大空间检索会退化成顺序扫描（十几秒）。
// 装不上 pg_trgm 时静默跳过：只是慢，不影响正确性。
func ensureKnowledgeSearchIndexes(gdb *gorm.DB) error {
	if err := gdb.Exec(`CREATE EXTENSION IF NOT EXISTS pg_trgm`).Error; err != nil {
		log.Printf("ensureKnowledgeSearchIndexes: pg_trgm unavailable: %v", err)
		return nil
	}
	stmts := []string{
		`CREATE INDEX IF NOT EXISTS idx_nodes_title_trgm ON kb_nodes USING GIN (title gin_trgm_ops)`,
		`CREATE INDEX IF NOT EXISTS idx_nodes_summary_trgm ON kb_nodes USING GIN (summary gin_trgm_ops)`,
		`CREATE INDEX IF NOT EXISTS idx_nodes_alias_trgm ON kb_nodes USING GIN (alias gin_trgm_ops)`,
		`CREATE INDEX IF NOT EXISTS idx_nodes_pinyin_trgm ON kb_nodes USING GIN (pinyin gin_trgm_ops)`,
		`CREATE INDEX IF NOT EXISTS idx_comments_content_trgm ON kb_comments USING GIN (content gin_trgm_ops)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			log.Printf("ensureKnowledgeSearchIndexes skip/warn: %v (%s)", err, stmt)
		}
	}
	return nil
}

// ensureQueryIndexes covers owner lists and revision history.
// Partial indexes keep archived rows out of the common updated_at ordering.
func ensureQueryIndexes(gdb *gorm.DB) error {
	stmts := []string{
		`CREATE INDEX IF NOT EXISTS idx_docs_owner_updated ON kb_documents (owner_user_id, updated_at DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_docs_owner_active_updated ON kb_documents (owner_user_id, updated_at DESC) WHERE deleted_at IS NULL`,
		`CREATE INDEX IF NOT EXISTS idx_docs_owner_archived ON kb_documents (owner_user_id, updated_at DESC) WHERE deleted_at IS NOT NULL`,
		// keyset 排序包含 id 决胜键；索引保持完全同序，深页翻页不需要额外排序或 offset 扫描。
		`CREATE INDEX IF NOT EXISTS idx_docs_owner_keyset ON kb_documents (owner_user_id, updated_at DESC, id ASC)`,
		`CREATE INDEX IF NOT EXISTS idx_revisions_doc_created ON kb_revisions (document_id, created_at DESC)`,
		`CREATE INDEX IF NOT EXISTS idx_revisions_doc_keyset ON kb_revisions (document_id, created_at DESC, id ASC)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return nil
}

// backfillKnowledgeAuthors 回填存量目录节点的作者：旧数据没有 created_by，
// 作者维度检索与图谱归属会失效。
func backfillKnowledgeAuthors(gdb *gorm.DB) error {
	return gdb.Exec(`UPDATE kb_nodes n
  SET created_by = p.owner_user_id
  FROM core_projects p
  WHERE n.project_id = p.id AND n.created_by IS NULL`).Error
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// ensureBaseRecordSortOrder 给记录表补「手动排序位」列。
//
// AutoMigrate 会加列，但存量记录的 sort_order 全是 0（顺序随机），
// 这里按创建时间回填一次，保证默认排序稳定。
func ensureBaseRecordSortOrder(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE base_records ADD COLUMN IF NOT EXISTS sort_order bigint NOT NULL DEFAULT 0`,
		`CREATE INDEX IF NOT EXISTS idx_base_record_table_sort ON base_records (table_id, sort_order)`,
		// 早期版本建过单列索引，被复合索引取代后清理掉。
		`DROP INDEX IF EXISTS idx_base_record_sort`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	// 存量回填：只处理 sort_order 仍为 0 的记录（避免覆盖用户已经排好的顺序）。
	return gdb.Exec(`UPDATE base_records r
  SET sort_order = sub.pos
  FROM (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY table_id ORDER BY created_at ASC, id ASC) - 1 AS pos
    FROM base_records
    WHERE sort_order = 0
  ) sub
  WHERE r.id = sub.id AND r.sort_order = 0`).Error
}

// ensureBaseRecordVisibility 给记录表补「记录级可见范围」列。
//
// space     —— 空间内可见（默认，与旧行为一致）；
// restricted —— 仅创建者与空间管理者可见。
func ensureBaseRecordVisibility(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE base_records ADD COLUMN IF NOT EXISTS visibility varchar(16) NOT NULL DEFAULT 'space'`,
		`CREATE INDEX IF NOT EXISTS idx_base_record_scope ON base_records (table_id, visibility)`,
		`UPDATE base_records SET visibility = 'space' WHERE visibility IS NULL OR visibility = ''`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return nil
}

// ensureBaseAuditChangeSet 给操作审计补「字段级变更集」列（A-05）。
//
// 审计行原本只有 before / after 两份完整快照：能看出「现在是什么样」，
// 看不出「到底改了哪几个字段」。新增 change_set 列只记真正变化的字段，
// 审计才能当变更历史回放。
//
// 列可空：存量审计行没有变更集，补 NULL 即可，不用回填。
func ensureBaseAuditChangeSet(gdb *gorm.DB) error {
	if !gdb.Migrator().HasTable("base_operation_logs") {
		return nil
	}
	return gdb.Exec(
		`ALTER TABLE base_operation_logs ADD COLUMN IF NOT EXISTS change_set jsonb`,
	).Error
}

// ensureBaseEngineIndexes 给 Base Engine 补查询投影与事件表的索引。
//
// 记录主数据在 JSONB，筛选与排序走类型化投影表（base_record_values），
// 因此这里为投影表的「字段 + 值」建复合索引，让动态字段的排序与范围筛选可控。
func ensureBaseEngineIndexes(gdb *gorm.DB) error {
	stmts := []string{
		`CREATE INDEX IF NOT EXISTS idx_base_record_table ON base_records (table_id, id) WHERE deleted_at IS NULL`,
		`CREATE INDEX IF NOT EXISTS idx_base_record_data_gin ON base_records USING GIN (data jsonb_path_ops)`,
		`CREATE INDEX IF NOT EXISTS idx_base_record_updated ON base_records (table_id, updated_at DESC) WHERE deleted_at IS NULL`,
		`CREATE INDEX IF NOT EXISTS idx_base_value_number ON base_record_values (table_id, field_id, value_number, record_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_value_text ON base_record_values (table_id, field_id, value_text, record_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_value_date ON base_record_values (table_id, field_id, value_date, record_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_value_record ON base_record_values (record_id, field_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_outbox_pending ON base_event_outboxes (status, created_at)`,
		`CREATE INDEX IF NOT EXISTS idx_base_audit_base ON base_operation_logs (base_id, created_at DESC)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return nil
}

// ensureBaseSearchIndex 建关键字检索用的三值组（pg_trgm）索引。
//
// 为什么需要：关键字搜索是「value_text ILIKE '%kw%'」这种**子串**匹配，
// B-tree 索引用不上（只有前缀才能走索引）。没有三值组索引时，
// 每次搜索都要扫一遍本表全部投影行 —— 实测 5 万行的表里
// 「搜不到任何结果」也要 41ms，而搜索本身毫无产出。
//
// 装不上 pg_trgm（精简镜像 / 没有超级用户权限）时**静默跳过**：
// 检索会退回顺序扫描，功能不受影响，只是慢一点 —— 不能因为一个索引
// 让整个服务起不来。
func ensureBaseSearchIndex(gdb *gorm.DB) error {
	if !gdb.Migrator().HasTable(&model.BaseRecordValue{}) {
		return nil
	}
	if err := gdb.Exec("CREATE EXTENSION IF NOT EXISTS pg_trgm").Error; err != nil {
		return nil
	}
	var installed bool
	if err := gdb.Raw("SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm')").Scan(&installed).Error; err != nil || !installed {
		return nil
	}
	// CONCURRENTLY：线上库投影表可能很大，不能拿建索引锁住写入。
	// gorm 的 Exec 走自动提交，不在事务里，满足 CONCURRENTLY 的要求。
	if err := gdb.Exec(
		"CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_base_value_text_trgm ON base_record_values USING gin (value_text gin_trgm_ops)",
	).Error; err != nil {
		return err
	}
	return nil
}

// ensureBaseViewPrefsSchema 建「视图个人偏好」表，并把历史写在
// base_views.config.personal 里的个人偏好迁过来。
//
// 不做这一步的话：老视图里的 personal 段会继续被所有人读到，
// 而且它和新的 base_view_prefs 会各写一份，两边打架。
func ensureBaseViewPrefsSchema(gdb *gorm.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS base_view_prefs (
			id uuid PRIMARY KEY,
			view_id uuid NOT NULL,
			user_id uuid NOT NULL,
			project_id uuid NOT NULL,
			config jsonb NOT NULL DEFAULT '{}'::jsonb,
			created_at timestamptz NOT NULL DEFAULT now(),
			updated_at timestamptz NOT NULL DEFAULT now()
		)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS uniq_base_view_pref_view_user ON base_view_prefs (view_id, user_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_view_pref_user ON base_view_prefs (user_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_view_pref_project ON base_view_prefs (project_id)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return migrateLegacyViewPersonal(gdb)
}

// migrateLegacyViewPersonal 把 base_views.config.personal 迁到 base_view_prefs。
//
// 链路：base_views → base_tables → base_apps → project_id。
func migrateLegacyViewPersonal(gdb *gorm.DB) error {
	type legacyView struct {
		ID       uuid.UUID
		Config   datatypes.JSON
		ProjectI uuid.UUID
	}
	var rows []legacyView
	err := gdb.Table("base_views AS v").
		Select("v.id AS id, v.config AS config, a.project_id AS project_i").
		Joins("JOIN base_tables t ON t.id = v.table_id").
		Joins("JOIN base_apps a ON a.id = t.base_id").
		Where("v.config ? 'personal' AND v.status = 1").
		Find(&rows).Error
	if err != nil {
		return err
	}
	for _, row := range rows {
		cfg := map[string]any{}
		if len(row.Config) > 0 {
			_ = json.Unmarshal(row.Config, &cfg)
		}
		personal, ok := cfg["personal"].(map[string]any)
		if !ok {
			continue
		}
		for uid, pref := range personal {
			userID, perr := uuid.Parse(uid)
			if perr != nil {
				continue
			}
			raw, merr := json.Marshal(pref)
			if merr != nil {
				continue
			}
			// 已有记录不覆盖（新的写入路径优先）。
			gdb.Exec(`INSERT INTO base_view_prefs (id, view_id, user_id, project_id, config, created_at, updated_at)
				VALUES (gen_random_uuid(), ?, ?, ?, ?::jsonb, now(), now())
				ON CONFLICT (view_id, user_id) DO NOTHING`,
				row.ID, userID, row.ProjectI, string(raw))
		}
	}
	return nil
}

// ensureBaseRecordGrants 建「记录级授权名单」表。
//
// 记录可见范围为 custom（指定成员可见）时，谁能看到这条记录记在这里。
func ensureBaseRecordGrants(gdb *gorm.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS base_record_grants (
			id uuid PRIMARY KEY,
			record_id uuid NOT NULL,
			user_id uuid NOT NULL,
			project_id uuid NOT NULL,
			created_by uuid NOT NULL,
			created_at timestamptz NOT NULL DEFAULT now()
		)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS uniq_base_record_grant ON base_record_grants (record_id, user_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_record_grant_record ON base_record_grants (record_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_record_grant_user ON base_record_grants (user_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_record_grant_project ON base_record_grants (project_id)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	// 授权对象类型 / 有效期（2026-11-27 补齐「记录级授权有效期 + 按部门授权」）。
	alter := []string{
		`ALTER TABLE base_record_grants ADD COLUMN IF NOT EXISTS subject_type varchar(16) NOT NULL DEFAULT 'user'`,
		`ALTER TABLE base_record_grants ADD COLUMN IF NOT EXISTS subject_id varchar(128) NOT NULL DEFAULT ''`,
		`ALTER TABLE base_record_grants ADD COLUMN IF NOT EXISTS expires_at timestamptz`,
		// 存量数据回填：原来是「按用户授权」。
		`UPDATE base_record_grants SET subject_id = user_id::text WHERE subject_id = ''`,
		`UPDATE base_record_grants SET subject_type = 'user' WHERE subject_type IS NULL OR subject_type = ''`,
		`CREATE INDEX IF NOT EXISTS idx_base_record_grant_subject ON base_record_grants (subject_type, subject_id)`,
	}
	for _, stmt := range alter {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return nil
}

// ensureBaseViewScope 给视图表补「可见范围」列。
//
// shared —— 空间内共享；personal —— 仅创建者可见。
func ensureBaseFormToken(gdb *gorm.DB) error {
	if err := gdb.Exec(`ALTER TABLE base_views ADD COLUMN IF NOT EXISTS form_token varchar(64) NOT NULL DEFAULT ''`).Error; err != nil {
		return err
	}
	return gdb.Exec(`CREATE UNIQUE INDEX IF NOT EXISTS uniq_base_views_form_token ON base_views (form_token) WHERE form_token <> ''`).Error
}

func ensureBaseViewScope(gdb *gorm.DB) error {
	stmts := []string{
		`ALTER TABLE base_views ADD COLUMN IF NOT EXISTS scope varchar(16) NOT NULL DEFAULT 'shared'`,
		`UPDATE base_views SET scope = 'shared' WHERE scope IS NULL OR scope = ''`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return nil
}

// ensureBaseFieldNames 给「空名字段」补名。
//
// 历史成因：旧版表格允许空列名，迁移时直接搬过来，
// 于是新表表头只剩一个类型图标、看不到标题。
// 这里按 sort_order 补成「字段 N」（同表内不重名），不改任何数据行。
func ensureBaseFieldNames(gdb *gorm.DB) error {
	type row struct {
		ID        uuid.UUID
		TableID   uuid.UUID
		SortOrder int
	}
	var empty []row
	if err := gdb.Raw(`SELECT id, table_id, sort_order FROM base_fields WHERE name IS NULL OR TRIM(name) = ''`).Scan(&empty).Error; err != nil {
		return err
	}
	if len(empty) == 0 {
		return nil
	}
	byTable := map[uuid.UUID][]row{}
	for _, r := range empty {
		byTable[r.TableID] = append(byTable[r.TableID], r)
	}
	for tableID, rows := range byTable {
		used := map[string]bool{}
		var existing []row
		if err := gdb.Raw(`SELECT id, table_id, sort_order FROM base_fields WHERE table_id = ?`, tableID).Scan(&existing).Error; err != nil {
			return err
		}
		for _, r := range existing {
			var name string
			if err := gdb.Raw(`SELECT name FROM base_fields WHERE id = ?`, r.ID).Scan(&name).Error; err != nil {
				return err
			}
			if strings.TrimSpace(name) != "" {
				used[strings.TrimSpace(name)] = true
			}
		}
		sort.Slice(rows, func(i, j int) bool { return rows[i].SortOrder < rows[j].SortOrder })
		for i, r := range rows {
			name := fmt.Sprintf("字段 %d", i+1)
			base := name
			for seq := 2; used[name]; seq++ {
				name = fmt.Sprintf("%s %d", base, seq)
			}
			used[name] = true
			if err := gdb.Exec(`UPDATE base_fields SET name = ? WHERE id = ?`, name, r.ID).Error; err != nil {
				return err
			}
		}
	}
	return nil
}

// ensureIdempotencySchema 补幂等键表的唯一索引与清理策略。
//
// 唯一索引是并发重试的最终防线：两个请求同时带着同一个幂等键进来时，
// 只有一个能插入成功，另一个回放首次结果。
func ensureIdempotencySchema(gdb *gorm.DB) error {
	stmts := []string{
		`CREATE UNIQUE INDEX IF NOT EXISTS uniq_core_idem_user_endpoint_key
			ON core_idempotency_keys (user_id, endpoint, key)`,
		`CREATE INDEX IF NOT EXISTS idx_core_idem_project ON core_idempotency_keys (project_id)`,
		`CREATE INDEX IF NOT EXISTS idx_core_idem_user ON core_idempotency_keys (user_id)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	// 清理 7 天前的幂等记录，避免表无限增长。
	if err := gdb.Exec(`DELETE FROM core_idempotency_keys WHERE created_at < now() - interval '7 days'`).Error; err != nil {
		return err
	}
	return nil
}

// ensureBaseFieldPolicies 建「字段级权限策略」独立表，并把存量策略从
// base_fields.config.permissions 回填进来（双写期以本表为准）。
func ensureBaseFieldPolicies(gdb *gorm.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS base_field_policies (
			id uuid PRIMARY KEY,
			project_id uuid NOT NULL,
			table_id uuid NOT NULL,
			field_id uuid NOT NULL,
			policy jsonb NOT NULL DEFAULT '{}'::jsonb,
			created_at timestamptz NOT NULL DEFAULT now(),
			updated_at timestamptz NOT NULL DEFAULT now()
		)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS uniq_base_field_policy_field ON base_field_policies (field_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_field_policy_project ON base_field_policies (project_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_field_policy_table ON base_field_policies (table_id)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	// 回填：把字段配置里的 permissions 抽到独立表（只回填还没有记录的字段）。
	backfill := `
		INSERT INTO base_field_policies (id, project_id, table_id, field_id, policy, created_at, updated_at)
		SELECT gen_random_uuid(), COALESCE(a.project_id, uuid_nil()), f.table_id, f.id,
		       (f.config->'permissions')::jsonb, now(), now()
		FROM base_fields f
		LEFT JOIN base_tables t ON t.id = f.table_id
		LEFT JOIN base_apps a ON a.id = t.base_id
		WHERE f.config ? 'permissions'
		  AND NOT EXISTS (SELECT 1 FROM base_field_policies p WHERE p.field_id = f.id)`
	if err := gdb.Exec(backfill).Error; err != nil {
		// 回填失败不影响主流程（下次启动会再试）。
		log.Printf("ensureBaseFieldPolicies backfill warning: %v", err)
	}
	return nil
}

// ensureBaseReverseLinks 建「反向关系」独立表（与 base_record_links 双写）。
func ensureBaseReverseLinks(gdb *gorm.DB) error {
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS base_record_reverse_links (
			id uuid PRIMARY KEY,
			project_id uuid NOT NULL,
			source_table_id uuid NOT NULL,
			source_record_id uuid NOT NULL,
			field_id uuid NOT NULL,
			target_table_id uuid NOT NULL,
			target_record_id uuid NOT NULL,
			sort_order integer NOT NULL DEFAULT 0,
			created_at timestamptz NOT NULL DEFAULT now()
		)`,
		`CREATE INDEX IF NOT EXISTS idx_base_reverse_link_target_record ON base_record_reverse_links (target_record_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_reverse_link_source_record ON base_record_reverse_links (source_record_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_reverse_link_field ON base_record_reverse_links (field_id)`,
		`CREATE INDEX IF NOT EXISTS idx_base_reverse_link_project ON base_record_reverse_links (project_id)`,
	}
	for _, stmt := range stmts {
		if err := gdb.Exec(stmt).Error; err != nil {
			return err
		}
	}
	return nil
}

// ensureBaseTenantID 给多维表格各表补「显式租户列」tenant_id。
//
// 为什么要有这一列：
//   - 本系统的租户边界是「知识库空间」= project_id，早期所有查询都靠
//     JOIN base_apps 才能拿到租户，跨空间过滤成本高、容易漏；
//   - 租户级限流、租户级审计、租户级索引都需要一个「可以直接过滤」的列；
//   - 将来若把空间拆成独立租户（多租户 SaaS 形态），列已经在，迁移成本最低。
//
// 口径：tenant_id 与 project_id 同值（当前实现里空间即租户）。
// 存量数据按「表 → Base → 空间」链路回填，回填不到的行保持零值 UUID，
// 由应用层按「零值 = 未标注」处理，不影响既有查询。
func ensureBaseTenantID(gdb *gorm.DB) error {
	// 零值 UUID = 「尚未标注租户」。列是 NOT NULL DEFAULT 零值，
	// 所以回填条件必须同时覆盖 IS NULL 与零值两种情况，只判 IS NULL 会静默失效。
	// unassigned 返回「该行尚未标注租户」的判定条件（必须带目标表别名，
	// UPDATE ... FROM 场景下同名列不限定会报 column reference is ambiguous）。
	unassigned := func(alias string) string {
		return fmt.Sprintf(`(%s.tenant_id IS NULL OR %s.tenant_id = '00000000-0000-0000-0000-000000000000')`, alias, alias)
	}

	// 直接持有 project_id 的表：直接回填。
	direct := []string{
		"base_apps",
		"base_operation_logs",
		"base_event_outboxes",
		"base_field_policies",
		"base_record_grants",
		"base_record_reverse_links",
		"base_view_prefs",
		"base_import_jobs",
		"base_user_groups",
	}
	for _, table := range direct {
		if err := addTenantColumn(gdb, table); err != nil {
			return err
		}
	}
	// 派生表：沿链路回填。顺序必须满足依赖（表 → 字段/记录 → 值/公式）。
	derived := []struct {
		table string
		sql   string
	}{
		{
			table: "base_tables",
			sql:   `UPDATE base_tables t SET tenant_id = a.tenant_id FROM base_apps a WHERE a.id = t.base_id AND ` + unassigned("t"),
		},
		{
			table: "base_fields",
			sql:   `UPDATE base_fields f SET tenant_id = t.tenant_id FROM base_tables t WHERE t.id = f.table_id AND ` + unassigned("f"),
		},
		{
			table: "base_records",
			sql:   `UPDATE base_records r SET tenant_id = t.tenant_id FROM base_tables t WHERE t.id = r.table_id AND ` + unassigned("r"),
		},
		{
			table: "base_record_values",
			sql:   `UPDATE base_record_values v SET tenant_id = r.tenant_id FROM base_records r WHERE r.id = v.record_id AND ` + unassigned("v"),
		},
		{
			table: "base_views",
			sql:   `UPDATE base_views v SET tenant_id = t.tenant_id FROM base_tables t WHERE t.id = v.table_id AND ` + unassigned("v"),
		},
		{
			table: "base_record_links",
			sql:   `UPDATE base_record_links l SET tenant_id = t.tenant_id FROM base_tables t WHERE t.id = l.source_table_id AND ` + unassigned("l"),
		},
		{
			table: "base_field_formulas",
			sql:   `UPDATE base_field_formulas f SET tenant_id = b.tenant_id FROM base_fields b WHERE b.id = f.field_id AND ` + unassigned("f"),
		},
		{
			table: "base_formula_dependencies",
			sql:   `UPDATE base_formula_dependencies d SET tenant_id = t.tenant_id FROM base_tables t WHERE t.id = d.table_id AND ` + unassigned("d"),
		},
		{
			// 反向关系：project_id 可能是历史脏数据（零值），因此优先走「源记录 → 表 → 空间」链路。
			table: "base_record_reverse_links",
			sql:   `UPDATE base_record_reverse_links l SET tenant_id = r.tenant_id FROM base_records r WHERE r.id = l.source_record_id AND ` + unassigned("l"),
		},
	}
	for _, item := range derived {
		if err := addTenantColumn(gdb, item.table); err != nil {
			return err
		}
	}
	// 回填按依赖顺序执行：先 base_apps，再表，再字段/记录，最后值/公式。
	for _, item := range derived {
		if err := gdb.Exec(item.sql).Error; err != nil {
			return fmt.Errorf("backfill tenant_id for %s: %w", item.table, err)
		}
	}
	// base_apps 自身：tenant_id = project_id。
	if err := gdb.Exec(fmt.Sprintf(
		`UPDATE base_apps SET tenant_id = project_id WHERE %s`, unassigned("base_apps"),
	)).Error; err != nil {
		return fmt.Errorf("backfill tenant_id for base_apps: %w", err)
	}
	// 其余直接持 project_id 的表：经 base_apps 关联取租户。
	// 不能直接写 tenant_id = project_id —— 历史脏数据里 project_id 本身可能是零值，
	// 那样回填后 tenant_id 仍是零值，等于没回填。
	for _, table := range direct {
		if table == "base_apps" {
			continue
		}
		stmt := fmt.Sprintf(
			`UPDATE %s t SET tenant_id = a.tenant_id FROM base_apps a WHERE a.project_id = t.project_id AND %s`,
			table, unassigned("t"),
		)
		if err := gdb.Exec(stmt).Error; err != nil {
			return fmt.Errorf("backfill tenant_id for %s: %w", table, err)
		}
	}
	// 租户级索引：租户过滤（限流 / 审计 / 清理）走索引而不是全表扫。
	for _, table := range []string{
		"base_apps", "base_tables", "base_fields", "base_records", "base_record_values",
		"base_views", "base_operation_logs", "base_event_outboxes", "base_import_jobs",
		"base_field_policies", "base_record_grants", "base_record_reverse_links",
		"base_view_prefs", "base_record_links", "base_field_formulas", "base_formula_dependencies",
		"base_user_groups",
	} {
		idx := "idx_" + table + "_tenant"
		stmt := fmt.Sprintf(`CREATE INDEX IF NOT EXISTS %s ON %s (tenant_id)`, idx, table)
		if err := gdb.Exec(stmt).Error; err != nil {
			return fmt.Errorf("create %s: %w", idx, err)
		}
	}
	return nil
}

// addTenantColumn 给表补 tenant_id 列（已存在则跳过）。
func addTenantColumn(gdb *gorm.DB, table string) error {
	stmt := fmt.Sprintf(`ALTER TABLE %s ADD COLUMN IF NOT EXISTS tenant_id uuid`, table)
	if err := gdb.Exec(stmt).Error; err != nil {
		return fmt.Errorf("add tenant_id to %s: %w", table, err)
	}
	return nil
}
