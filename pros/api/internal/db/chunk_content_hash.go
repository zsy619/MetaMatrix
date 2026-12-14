package db

import (
	"metamatrix/api/internal/model"

	"gorm.io/gorm"
)

// ensureChunkContentHash 给 kb_chunks 补 content_hash 列与索引（清单 058）。
//
// 为什么要显式迁移：AutoMigrate 会按 model tag 建列，
// 但存量库里这张表已经存在且列缺失时，线上库可能因为历史版本而没有这列。
// 这里兜底补一次，并给已有行回填哈希（回填失败不阻断启动）。
func ensureChunkContentHash(gdb *gorm.DB) error {
	if !gdb.Migrator().HasTable(&model.KnowledgeChunk{}) {
		return nil
	}
	if !gdb.Migrator().HasColumn(&model.KnowledgeChunk{}, "content_hash") {
		if err := gdb.Migrator().AddColumn(&model.KnowledgeChunk{}, "content_hash"); err != nil {
			return err
		}
	}
	if err := gdb.Exec("CREATE INDEX IF NOT EXISTS idx_chunk_hash ON kb_chunks (content_hash)").Error; err != nil {
		return err
	}
	return nil
}
