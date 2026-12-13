package db

import (
	"strings"
	"unicode/utf8"

	"metamatrix/api/internal/content"
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// ensureCommentAnchorState 给 kb_comments 补齐批注失效态与上下文快照列，并回填存量数据。
//
//   - anchor_state：live（引用仍在正文）/ detached（引用被删，批注保留归档）
//   - removed_by：edit（正文编辑删除）/ command（删除块或段）
//   - context_before / context_after：引用前后各约 40 字的上下文快照
func ensureCommentAnchorState(gdb *gorm.DB) error {
	if !gdb.Migrator().HasTable(&model.DocComment{}) {
		return nil
	}
	// AutoMigrate 会按 model tag 建新列；这里兜底补历史库缺列。
	for _, col := range []string{"context_before", "context_after", "anchor_state", "removed_by"} {
		if !gdb.Migrator().HasColumn(&model.DocComment{}, col) {
			if err := gdb.Migrator().AddColumn(&model.DocComment{}, col); err != nil {
				return err
			}
		}
	}
	// 存量逐行默认值不可靠（ADD COLUMN 的 default 在部分版本为空串），显式回填。
	if err := gdb.Model(&model.DocComment{}).
		Where("anchor_state = '' OR anchor_state IS NULL").
		Update("anchor_state", "live").Error; err != nil {
		return err
	}
	if err := gdb.Exec("CREATE INDEX IF NOT EXISTS idx_dc_doc_state ON kb_comments (doc_id, anchor_state)").Error; err != nil {
		return err
	}
	return backfillCommentContexts(gdb)
}

// backfillCommentContexts 为已有块锚点但缺上下文快照的批注回填前后文，
// 让「引用被删后靠上下文找回」对存量批注也有效。
func backfillCommentContexts(gdb *gorm.DB) error {
	var rows []model.DocComment
	if err := gdb.Where("block_id IS NOT NULL AND quote <> '' AND (context_before = '' AND context_after = '')").
		Find(&rows).Error; err != nil {
		return err
	}
	if len(rows) == 0 {
		return nil
	}
	byDoc := make(map[uuid.UUID][]model.DocComment)
	for _, row := range rows {
		byDoc[row.DocID] = append(byDoc[row.DocID], row)
	}
	for docID, comments := range byDoc {
		var doc model.CanvasDocument
		if err := gdb.Select("id", "current_data").Where("id = ?", docID).First(&doc).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				continue
			}
			return err
		}
		blocks := content.ExtractDocBlocks([]byte(doc.CurrentData))
		for _, row := range comments {
			if row.BlockID == nil {
				continue
			}
			quote := strings.TrimSpace(row.Quote)
			before, after := content.CommentContext(blocks, row.BlockID.String(), row.BlockOffset, utf8.RuneCountInString(quote))
			if before == "" && after == "" {
				continue
			}
			if err := gdb.Model(&model.DocComment{}).Where("id = ?", row.ID).
				Updates(map[string]interface{}{"context_before": before, "context_after": after}).Error; err != nil {
				return err
			}
		}
	}
	return nil
}
