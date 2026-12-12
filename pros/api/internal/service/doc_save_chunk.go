package service

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	// docSavePartSize 单个分片上限。必须小于网关 8MB 请求体上限。
	docSavePartSize = 4 << 20
)

// DocSaveChunkMeta 是一次分片保存会话。
type DocSaveChunkMeta struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	DocID     string    `json:"docId"`
	SizeBytes int64     `json:"sizeBytes"`
	PartSize  int64     `json:"partSize"`
	CreatedAt time.Time `json:"createdAt"`
}

func docSaveChunkRoot() string {
	return filepath.Join(os.TempDir(), "metamatrix-doc-save")
}

func docSaveChunkDir(uploadID string) (string, error) {
	id, err := uuid.Parse(uploadID)
	if err != nil {
		return "", ErrValidation
	}
	return filepath.Join(docSaveChunkRoot(), id.String()), nil
}

func docSavePartCount(size, part int64) int {
	if size <= 0 || part <= 0 {
		return 0
	}
	return int((size + part - 1) / part)
}

func (s *DocumentsService) PrepareDocSaveChunk(ownerID, docID uuid.UUID, sizeBytes, partSize int64) (*DocSaveChunkMeta, error) {
	if _, err := s.GetOwned(ownerID, docID); err != nil {
		return nil, err
	}
	if sizeBytes <= 0 {
		return nil, ErrValidation
	}
	if partSize <= 0 {
		partSize = docSavePartSize
	}
	if partSize > docSavePartSize {
		return nil, ErrValidation
	}
	meta := &DocSaveChunkMeta{
		ID:        uuid.NewString(),
		UserID:    ownerID.String(),
		DocID:     docID.String(),
		SizeBytes: sizeBytes,
		PartSize:  partSize,
		CreatedAt: time.Now().UTC(),
	}
	dir := filepath.Join(docSaveChunkRoot(), meta.ID)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}
	raw, err := json.Marshal(meta)
	if err != nil {
		return nil, err
	}
	if err := os.WriteFile(filepath.Join(dir, "meta.json"), raw, 0o640); err != nil {
		return nil, err
	}
	return meta, nil
}

func loadDocSaveChunk(ownerID, docID uuid.UUID, uploadID string) (*DocSaveChunkMeta, string, error) {
	dir, err := docSaveChunkDir(uploadID)
	if err != nil {
		return nil, "", err
	}
	raw, err := os.ReadFile(filepath.Join(dir, "meta.json"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, "", ErrDocumentNotFound
		}
		return nil, "", err
	}
	var meta DocSaveChunkMeta
	if err := json.Unmarshal(raw, &meta); err != nil {
		return nil, "", ErrValidation
	}
	if meta.UserID != ownerID.String() || meta.DocID != docID.String() {
		return nil, "", ErrDocumentNotFound
	}
	return &meta, dir, nil
}

func (s *DocumentsService) PutDocSaveChunk(ownerID, docID uuid.UUID, uploadID string, index int, r io.Reader) error {
	meta, dir, err := loadDocSaveChunk(ownerID, docID, uploadID)
	if err != nil {
		return err
	}
	count := docSavePartCount(meta.SizeBytes, meta.PartSize)
	if index < 0 || index >= count {
		return ErrValidation
	}
	limited := io.LimitReader(r, meta.PartSize+1)
	data, err := io.ReadAll(limited)
	if err != nil {
		return err
	}
	if int64(len(data)) > meta.PartSize {
		return ErrValidation
	}
	expected := meta.PartSize
	if index == count-1 {
		expected = meta.SizeBytes - int64(index)*meta.PartSize
	}
	if int64(len(data)) != expected {
		return ErrValidation
	}
	name := filepath.Join(dir, fmt.Sprintf("part-%06d", index))
	return os.WriteFile(name, data, 0o640)
}

func (s *DocumentsService) FinishDocSaveChunk(ownerID, docID uuid.UUID, uploadID string) ([]byte, error) {
	meta, dir, err := loadDocSaveChunk(ownerID, docID, uploadID)
	if err != nil {
		return nil, err
	}
	count := docSavePartCount(meta.SizeBytes, meta.PartSize)
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	parts := make([]string, 0, count)
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), "part-") {
			parts = append(parts, e.Name())
		}
	}
	if len(parts) != count {
		return nil, ErrValidation
	}
	sort.Strings(parts)
	buf := make([]byte, 0, meta.SizeBytes)
	for i, name := range parts {
		want := fmt.Sprintf("part-%06d", i)
		if name != want {
			return nil, ErrValidation
		}
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			return nil, err
		}
		buf = append(buf, data...)
	}
	if int64(len(buf)) != meta.SizeBytes {
		return nil, ErrValidation
	}
	_ = os.RemoveAll(dir)
	return buf, nil
}

func ParseDocSaveChunkIndex(raw string) (int, error) {
	index, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil {
		return 0, ErrValidation
	}
	return index, nil
}
