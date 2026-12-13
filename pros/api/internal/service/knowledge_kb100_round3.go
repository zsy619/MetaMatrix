package service

import (
	"sync"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// ---------- 33 定时备份调度 ----------

type KnowledgeBackupSchedule struct {
	ID            uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID     uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_backup_sched,priority:1" json:"projectId"`
	SpaceID       uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_backup_sched,priority:2" json:"spaceId"`
	Enabled       bool      `gorm:"not null;default:false" json:"enabled"`
	IntervalHours int       `gorm:"not null;default:24" json:"intervalHours"`
	LastRunAt     *time.Time `json:"lastRunAt,omitempty"`
	UpdatedAt     time.Time `gorm:"not null" json:"updatedAt"`
}

func (KnowledgeBackupSchedule) TableName() string { return "kb_backup_schedules" }

func (s *KnowledgeService) GetBackupSchedule(userID, projectID, spaceID uuid.UUID) (*KnowledgeBackupSchedule, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleEditor); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&KnowledgeBackupSchedule{})
	var row KnowledgeBackupSchedule
	err := s.db.Where("project_id = ? AND space_id = ?", projectID, spaceID).First(&row).Error
	if err != nil && err == gorm.ErrRecordNotFound {
		return &KnowledgeBackupSchedule{ProjectID: projectID, SpaceID: spaceID, IntervalHours: 24}, nil
	}
	if err != nil {
		return nil, err
	}
	return &row, nil
}

func (s *KnowledgeService) PutBackupSchedule(userID, projectID, spaceID uuid.UUID, enabled bool, intervalHours int) (*KnowledgeBackupSchedule, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleAdmin); err != nil {
		return nil, err
	}
	if intervalHours < 1 {
		intervalHours = 24
	}
	if intervalHours > 24*30 {
		intervalHours = 24 * 30
	}
	_ = s.db.AutoMigrate(&KnowledgeBackupSchedule{})
	var row KnowledgeBackupSchedule
	err := s.db.Where("project_id = ? AND space_id = ?", projectID, spaceID).First(&row).Error
	now := time.Now().UTC()
	if err != nil && err == gorm.ErrRecordNotFound {
		row = KnowledgeBackupSchedule{ID: uuid.New(), ProjectID: projectID, SpaceID: spaceID}
	} else if err != nil {
		return nil, err
	}
	row.Enabled = enabled
	row.IntervalHours = intervalHours
	row.UpdatedAt = now
	if err := s.db.Save(&row).Error; err != nil {
		return nil, err
	}
	return &row, nil
}

var backupSchedOnce sync.Once

// StartKBBackupScheduler 进程内定时扫描启用的备份计划并调用 BackupSpaceNow。
func StartKBBackupScheduler(db *gorm.DB, kn *KnowledgeService, rootDir string) {
	if db == nil || kn == nil {
		return
	}
	backupSchedOnce.Do(func() {
		_ = db.AutoMigrate(&KnowledgeBackupSchedule{})
		go func() {
			t := time.NewTicker(15 * time.Minute)
			defer t.Stop()
			for range t.C {
				var rows []KnowledgeBackupSchedule
				if err := db.Where("enabled = ?", true).Find(&rows).Error; err != nil {
					continue
				}
				now := time.Now().UTC()
				for _, row := range rows {
					if row.LastRunAt != nil && now.Sub(*row.LastRunAt) < time.Duration(row.IntervalHours)*time.Hour {
						continue
					}
					// 用空间创建者或任意管理员身份跑备份：取空间所属项目的一个 admin 成员。
					uid := lookupBackupActor(db, row.ProjectID)
					if uid == uuid.Nil {
						continue
					}
					if _, err := kn.BackupSpaceNow(uid, row.ProjectID, row.SpaceID, rootDir); err != nil {
						continue
					}
					_ = db.Model(&KnowledgeBackupSchedule{}).Where("id = ?", row.ID).Updates(map[string]any{
						"last_run_at": now, "updated_at": now,
					}).Error
				}
			}
		}()
	})
}

func lookupBackupActor(db *gorm.DB, projectID uuid.UUID) uuid.UUID {
	type m struct{ UserID uuid.UUID }
	var row m
	if err := db.Table("kb_members").Select("user_id").
		Where("project_id = ? AND role IN ?", projectID, []string{"admin", "owner"}).
		Limit(1).Scan(&row).Error; err == nil && row.UserID != uuid.Nil {
		return row.UserID
	}
	_ = db.Table("projects").Select("owner_user_id as user_id").Where("id = ?", projectID).Scan(&row)
	return row.UserID
}

// ---------- 9 目录折叠跨设备 ----------

type KnowledgeTreePrefs struct {
	ID            uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	UserID        uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_tree_prefs,priority:1" json:"userId"`
	ProjectID     uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_tree_prefs,priority:2" json:"projectId"`
	SpaceID       uuid.UUID `gorm:"type:uuid;not null;uniqueIndex:uniq_kb_tree_prefs,priority:3" json:"spaceId"`
	CollapsedJSON string    `gorm:"type:text;not null;default:'[]'" json:"collapsedJson"`
	// SortMode 是目录排序偏好（清单 007）：tree | updated | title | created | words。
	// 之前排序偏好只存在浏览器 localStorage，换设备就没了；
	// 这里落到服务端，跟着项目 + 知识库走。
	SortMode string `gorm:"type:varchar(16);not null;default:'tree'" json:"sortMode"`
	// MixedOrder 控制文件夹与文档是否混排（清单 007）。
	// true = 文件夹在前；false = 保持各自的手工顺序混在一起。
	MixedOrder bool `gorm:"not null;default:false" json:"mixedOrder"`
	UpdatedAt  time.Time `gorm:"not null" json:"updatedAt"`
	// Exists：库中已有记录（含空折叠）。
	Exists bool `gorm:"-" json:"exists"`
}

func (KnowledgeTreePrefs) TableName() string { return "kb_tree_prefs" }

func (s *KnowledgeService) GetTreePrefs(userID, projectID, spaceID uuid.UUID) (*KnowledgeTreePrefs, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	_ = s.db.AutoMigrate(&KnowledgeTreePrefs{})
	var row KnowledgeTreePrefs
	err := s.db.Where("user_id = ? AND project_id = ? AND space_id = ?", userID, projectID, spaceID).First(&row).Error
	if err == gorm.ErrRecordNotFound {
		return &KnowledgeTreePrefs{
			UserID: userID, ProjectID: projectID, SpaceID: spaceID,
			CollapsedJSON: "[]", SortMode: "tree", Exists: false,
		}, nil
	}
	if err != nil {
		return nil, err
	}
	row.Exists = true
	return &row, nil
}

// validTreeSortModes 是允许的排序档位（清单 007）。
var validTreeSortModes = map[string]bool{
	"tree": true, "updated": true, "title": true, "created": true, "words": true,
}

// PutTreePrefs 保存目录树偏好（折叠 + 排序 + 混排）。
// collapsedJSON 为空时按空数组处理；sortMode 非法时回落 tree。
func (s *KnowledgeService) PutTreePrefs(userID, projectID, spaceID uuid.UUID, collapsedJSON string, sortMode string, mixedOrder *bool) (*KnowledgeTreePrefs, error) {
	if err := s.assertSpaceAccess(userID, projectID, SpaceRoleViewer); err != nil {
		return nil, err
	}
	if collapsedJSON == "" {
		collapsedJSON = "[]"
	}
	// sortMode 为空表示「本次不改排序」，保留库里已有的值；
	// 传了非法值才回落 tree。
	if sortMode != "" && !validTreeSortModes[sortMode] {
		sortMode = "tree"
	}
	_ = s.db.AutoMigrate(&KnowledgeTreePrefs{})
	var row KnowledgeTreePrefs
	err := s.db.Where("user_id = ? AND project_id = ? AND space_id = ?", userID, projectID, spaceID).First(&row).Error
	now := time.Now().UTC()
	if err != nil && err == gorm.ErrRecordNotFound {
		row = KnowledgeTreePrefs{ID: uuid.New(), UserID: userID, ProjectID: projectID, SpaceID: spaceID}
	} else if err != nil {
		return nil, err
	}
	row.CollapsedJSON = collapsedJSON
	if sortMode != "" {
		row.SortMode = sortMode
	}
	if mixedOrder != nil {
		row.MixedOrder = *mixedOrder
	}
	row.UpdatedAt = now
	if err := s.db.Save(&row).Error; err != nil {
		return nil, err
	}
	row.Exists = true
	return &row, nil
}

// ---------- 91 目录重命名乐观冲突 ----------

// UpdateNodeTitleIfMatch 在 expectedUpdatedAt 非空时要求节点更新时间匹配，否则返回冲突。
func (s *KnowledgeService) UpdateNodeTitleIfMatch(userID, projectID, nodeID uuid.UUID, title string, expectedUpdatedAt *time.Time) (*model.KnowledgeNode, error) {
	node, err := s.getWritableNode(userID, projectID, nodeID)
	if err != nil {
		return nil, err
	}
	if expectedUpdatedAt != nil && !node.UpdatedAt.IsZero() {
		// 允许 1s 时钟误差
		delta := node.UpdatedAt.Sub(*expectedUpdatedAt)
		if delta > time.Second || delta < -time.Second {
			return nil, ErrNodeVersionConflict
		}
	}
	return s.Update(userID, projectID, nodeID, &title, nil, nil, nil)
}

// accessibleProjectIDs 返回用户有权访问的项目：本人拥有 + kb_members + 组员所属项目。
// 跨项目检索/问答（条 77）只用这份白名单，避免扫到无权项目。
func (s *KnowledgeService) accessibleProjectIDs(userID uuid.UUID) ([]uuid.UUID, error) {
	seen := map[uuid.UUID]struct{}{}
	out := make([]uuid.UUID, 0, 8)
	add := func(id uuid.UUID) {
		if id == uuid.Nil {
			return
		}
		if _, ok := seen[id]; ok {
			return
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	var owned []uuid.UUID
	if err := s.db.Model(&model.Project{}).Where("owner_user_id = ?", userID).Pluck("id", &owned).Error; err != nil {
		return nil, err
	}
	for _, id := range owned {
		add(id)
	}
	var memberIDs []uuid.UUID
	if err := s.db.Model(&model.KnowledgeMember{}).Where("user_id = ?", userID).Pluck("project_id", &memberIDs).Error; err != nil {
		return nil, err
	}
	for _, id := range memberIDs {
		add(id)
	}
	var groupIDs []uuid.UUID
	_ = s.db.Table("kb_space_group_members AS m").
		Joins("JOIN kb_space_groups AS g ON g.id = m.group_id").
		Where("m.user_id = ?", userID).
		Distinct().
		Pluck("g.project_id", &groupIDs).Error
	for _, id := range groupIDs {
		add(id)
	}
	return out, nil
}
