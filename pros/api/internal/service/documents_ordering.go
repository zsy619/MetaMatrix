package service

import (
	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// 项目页的「画布」条目排序与固定。
//
// 画布就是 kb_documents 里 canvas_type='node-graph' 的文档，
// 所以排序位与固定标记直接挂在文档行上：
//   - sort_order：项目内手工顺序位，越小越靠前；
//   - pinned：固定到项目页顶部。
//
// 权限沿用文档所有权（owner_user_id），再叠加「必须属于该项目」，
// 避免拿别的项目的文档 id 串改顺序。

// ReorderProjectItems 按给定顺序重排项目下的画布。
//
// ids 是前端拖拽后的完整顺序（固定的在前）。服务端按位置写 sort_order，
// 只接受本人且属于该项目的文档：别人的 id 直接跳过，不报错。
func (s *DocumentsService) ReorderProjectItems(ownerID, projectID uuid.UUID, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	return s.db.Transaction(func(tx *gorm.DB) error {
		for i, id := range ids {
			if err := tx.Model(&model.CanvasDocument{}).
				Where("id = ? AND owner_user_id = ? AND project_id = ?", id, ownerID, projectID).
				Update("sort_order", i).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

// SetProjectItemPin 设置画布的固定状态。
func (s *DocumentsService) SetProjectItemPin(ownerID, docID uuid.UUID, pinned bool) error {
	res := s.db.Model(&model.CanvasDocument{}).
		Where("id = ? AND owner_user_id = ?", docID, ownerID).
		Update("pinned", pinned).Error
	if res != nil {
		return res
	}
	// 文档不存在或不属于调用者：与其它接口一样回 404，而不是静默成功。
	var count int64
	if err := s.db.Model(&model.CanvasDocument{}).
		Where("id = ? AND owner_user_id = ?", docID, ownerID).
		Count(&count).Error; err != nil {
		return err
	}
	if count == 0 {
		return ErrDocumentNotFound
	}
	return nil
}

// nextProjectItemOrder 返回新画布在项目页的顺序位：接在现有画布之后。
//
// 不接在末尾的话，新画布会带着 sort_order = 0 挤到列表最前面，
// 相当于「新建」变成了「插队」。项目外的画布返回 0（不参与项目页排序）。
func (s *DocumentsService) nextProjectItemOrder(ownerID uuid.UUID, projectID *uuid.UUID) int {
	if projectID == nil {
		return 0
	}
	var maxOrder *int
	if err := s.db.Model(&model.CanvasDocument{}).
		Where("owner_user_id = ? AND project_id = ?", ownerID, *projectID).
		Select("MAX(sort_order)").Scan(&maxOrder).Error; err != nil {
		// 查不到顺序位就退回 0：排序退化到「最近更新倒序」，不影响功能。
		return 0
	}
	if maxOrder == nil {
		return 0
	}
	return *maxOrder + 1
}
