package model

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
)

// KnowledgeFlashcard 是从文档块生成的间隔重复卡片。
type KnowledgeFlashcard struct {
	ID         uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID  uuid.UUID  `gorm:"type:uuid;not null;index:idx_kb_flashcards_due,priority:1" json:"projectId"`
	UserID     uuid.UUID  `gorm:"type:uuid;not null;index:idx_kb_flashcards_due,priority:2" json:"userId"`
	DocumentID *uuid.UUID `gorm:"type:uuid;index" json:"documentId"`
	BlockID    *uuid.UUID `gorm:"type:uuid" json:"blockId"`
	Front      string     `gorm:"type:text;not null;default:''" json:"front"`
	Back       string     `gorm:"type:text;not null;default:''" json:"back"`
	Stability  float64    `gorm:"not null;default:1" json:"stability"`
	Difficulty float64    `gorm:"not null;default:5" json:"difficulty"`
	Reps       int        `gorm:"not null;default:0" json:"reps"`
	Lapses     int        `gorm:"not null;default:0" json:"lapses"`
	DueAt      time.Time  `gorm:"type:timestamptz;not null;index:idx_kb_flashcards_due,priority:3" json:"dueAt"`
	CreatedAt  time.Time  `gorm:"type:timestamptz;not null" json:"createdAt"`
	UpdatedAt  time.Time  `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeFlashcard) TableName() string { return "kb_flashcards" }

// KnowledgeFlashcardReview 是一次复习事件，便于回看评分历史。
type KnowledgeFlashcardReview struct {
	ID         uuid.UUID `gorm:"type:uuid;primaryKey" json:"id"`
	CardID     uuid.UUID `gorm:"type:uuid;not null;index:idx_kb_flashcard_reviews_card" json:"cardId"`
	UserID     uuid.UUID `gorm:"type:uuid;not null" json:"userId"`
	Rating     int       `gorm:"not null" json:"rating"`
	ReviewedAt time.Time `gorm:"type:timestamptz;not null" json:"reviewedAt"`
}

func (KnowledgeFlashcardReview) TableName() string { return "kb_flashcard_reviews" }

// KnowledgePDFAnnotation 是附件 PDF 上的批注，可回链到文档块。
type KnowledgePDFAnnotation struct {
	ID         uuid.UUID  `gorm:"type:uuid;primaryKey" json:"id"`
	ProjectID  uuid.UUID  `gorm:"type:uuid;not null;index:idx_kb_pdf_annotations_node" json:"projectId"`
	NodeID     uuid.UUID  `gorm:"type:uuid;not null;index:idx_kb_pdf_annotations_node,priority:2" json:"nodeId"`
	Page       int        `gorm:"not null;default:1" json:"page"`
	Quote      string     `gorm:"type:text;not null;default:''" json:"quote"`
	Note       string     `gorm:"type:text;not null;default:''" json:"note"`
	BlockID    *uuid.UUID `gorm:"type:uuid" json:"blockId"`
	DocumentID *uuid.UUID `gorm:"type:uuid" json:"documentId"`
	CreatedBy  uuid.UUID  `gorm:"type:uuid;not null" json:"createdBy"`
	CreatedAt  time.Time  `gorm:"type:timestamptz;not null" json:"createdAt"`
}

func (KnowledgePDFAnnotation) TableName() string { return "kb_pdf_annotations" }

// KnowledgeDocSurface 保存一篇文档的页面/白板模式和演示帧。
type KnowledgeDocSurface struct {
	DocumentID uuid.UUID      `gorm:"type:uuid;primaryKey" json:"documentId"`
	ProjectID  uuid.UUID      `gorm:"type:uuid;not null;index" json:"projectId"`
	Mode       string         `gorm:"type:varchar(16);not null;default:'page'" json:"mode"`
	Frames     datatypes.JSON `gorm:"type:jsonb;not null;default:'[]'" json:"frames"`
	Scene      datatypes.JSON `gorm:"type:jsonb;not null;default:'{}'" json:"scene"`
	UpdatedAt  time.Time      `gorm:"type:timestamptz;not null" json:"updatedAt"`
}

func (KnowledgeDocSurface) TableName() string { return "kb_doc_surfaces" }
