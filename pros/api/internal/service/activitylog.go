package service

import (
	"log"
	"strings"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"

	"metamatrix/api/internal/model"
)

// ActivityService 记录并查询活动日志（登录、退出、写操作）。
type ActivityService struct {
	db *gorm.DB
}

func NewActivityService(db *gorm.DB) *ActivityService {
	return &ActivityService{db: db}
}

// auditWriteFailures 记录审计写入失败的次数。
//
// 审计静默丢失是"看不见的故障"：主流程照常成功，日志里也只有一行
// 容易被刷走的 log。这个计数器让 /metrics 能把失败量暴露出来。
var auditWriteFailures atomic.Int64

// AuditWriteFailures 返回审计写入失败累计次数（供 /metrics 暴露）。
func AuditWriteFailures() int64 { return auditWriteFailures.Load() }

// 审计字段的截断上限：取"历史列宽"作为兜底值。
//
// 库里的列已放宽成 text，正常写入不会触发截断；但只要写入仍失败
// （例如连的是旧库、或约束未迁移），截断到历史列宽仍能让审计落库，
// 而不是整条丢掉。
const (
	auditActionMax  = 96
	auditDetailMax  = 500
	auditUserAgent  = 255
	auditPathMax    = 255
	auditRequestMax = 64
)

// Record 写一条活动记录。
//
// 原则：审计写不进去**不能**影响主流程，但也不能悄悄丢数据。
// 现在做三件事：
//  1. 第一次失败后，用截断过的字段再写一次（历史故障多是字段超长）；
//  2. 仍然失败才放弃，并累加失败计数 + 打 error 级日志；
//  3. 计数可从 /metrics 读到，运维能发现"审计在丢"。
func (s *ActivityService) Record(entry model.ActivityLog) {
	if s == nil || s.db == nil {
		return
	}
	if entry.ID == uuid.Nil {
		entry.ID = uuid.New()
	}
	if entry.CreatedAt.IsZero() {
		entry.CreatedAt = time.Now()
	}
	if entry.Status == "" {
		entry.Status = "success"
	}
	err := s.db.Create(&entry).Error
	if err == nil {
		return
	}
	// 兜底重试：截断可能超长的字段后再写一次。
	fallback := entry
	fallback.Action = truncate(entry.Action, auditActionMax)
	fallback.Detail = truncate(entry.Detail, auditDetailMax)
	fallback.UserAgent = truncate(entry.UserAgent, auditUserAgent)
	fallback.Path = truncate(entry.Path, auditPathMax)
	fallback.RequestID = truncate(entry.RequestID, auditRequestMax)
	retryErr := s.db.Create(&fallback).Error
	auditWriteFailures.Add(1)
	if retryErr == nil {
		// 截断兜底成功：审计保住了，但仍然计数（说明原始字段超长，需要排查）。
		log.Printf("activity log write failed (recovered by truncation): %v", err)
		return
	}
	log.Printf("activity log write failed (dropped): %v / retry: %v", err, retryErr)
}

// truncate 按 rune 截断字符串，避免把多字节字符切坏。
func truncate(text string, limit int) string {
	if limit <= 0 || len(text) <= limit {
		return text
	}
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return strings.TrimSpace(string(runes[:limit]))
}

// List 列出某个用户的活动记录，最新的在前。
func (s *ActivityService) List(userID uuid.UUID, category string, limit, offset int) ([]model.ActivityLog, int64, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	q := s.db.Model(&model.ActivityLog{}).Where("user_id = ?", userID)
	if category != "" {
		q = q.Where("category = ?", category)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var items []model.ActivityLog
	if err := q.Order("created_at DESC").Limit(limit).Offset(offset).Find(&items).Error; err != nil {
		return nil, 0, err
	}
	return items, total, nil
}
