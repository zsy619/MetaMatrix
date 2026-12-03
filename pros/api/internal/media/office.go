package media

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// Office 文档（docx / xlsx / pptx …）的 1:1 在线预览。
//
// 思路与 WPS、百度网盘一致：服务端把办公文档转成 PDF，前端按 PDF 原样渲染，
// 版式、字体、表格、图片都与原文件一致。转换用 LibreOffice 的无头模式
//（soffice --headless --convert-to pdf），结果按素材内容哈希缓存，
// 同一份文件只转换一次。
//
// 服务器没装 LibreOffice 时不报错，返回 ErrOfficeConverterMissing，
// 前端回落到浏览器端解析（简化预览）。

var (
	// ErrOfficeUnsupported：这个文件类型不走 Office 转换。
	ErrOfficeUnsupported = errors.New("unsupported office file")
	// ErrOfficeConverterMissing：服务器没有可用的转换器。
	ErrOfficeConverterMissing = errors.New("office converter missing")
	// ErrOfficeConvertFailed：转换器在，但这份文档转换失败（文件损坏、包结构异常等）。
	ErrOfficeConvertFailed = errors.New("office convert failed")
)

const (
	// officeConvertTimeout 单次转换上限。文档大、字体缺失时 LibreOffice 会慢。
	officeConvertTimeout = 120 * time.Second
	// officeMaxSourceBytes 源文件大小上限，超过就不做在线转换。
	officeMaxSourceBytes = 64 << 20
)

// officeExts 是走转换的扩展名。
var officeExts = map[string]bool{
	".docx": true, ".doc": true,
	".xlsx": true, ".xls": true,
	".pptx": true, ".ppt": true,
	".odt": true, ".ods": true, ".odp": true,
}

// officeConvertMu 串行化转换。LibreOffice 同时跑多个实例会抢用户配置目录，
// 转换又是重操作，排队比并发更稳。
var officeConvertMu sync.Mutex

// OfficePreviewResult 是转换后的 PDF 内容。
type OfficePreviewResult struct {
	Body      io.ReadCloser
	Size      int64
	FileName  string
	Converted bool // false 表示源文件本来就是 PDF
}

// officeSoffice 找转换器：显式配置优先，其次 PATH。
func (s *Service) officeSoffice() string {
	if s.OfficeSoffice != "" {
		if _, err := os.Stat(s.OfficeSoffice); err == nil {
			return s.OfficeSoffice
		}
	}
	for _, name := range []string{"soffice", "libreoffice"} {
		if path, err := exec.LookPath(name); err == nil {
			return path
		}
	}
	return ""
}

// OfficePreview 返回这份素材对应的 PDF。
//
// - 源文件就是 PDF：直接返回原件。
// - 源文件是办公文档：转换后返回，转换结果缓存在 {MEDIA_ROOT}/preview 下。
// - 其它类型：ErrOfficeUnsupported。
// - 没有转换器：ErrOfficeConverterMissing。
func (s *Service) OfficePreview(ctx context.Context, userID, id uuid.UUID) (OfficePreviewResult, error) {
	row, err := s.Store.Get(ctx, userID, id)
	if err != nil {
		return OfficePreviewResult{}, err
	}
	ext := strings.ToLower(filepath.Ext(row.OriginalName))
	if ext == ".pdf" {
		f, size, err := s.openBlob(ctx, row.StorageDisk, row.StoragePath)
		if err != nil {
			return OfficePreviewResult{}, err
		}
		return OfficePreviewResult{
			Body:     f,
			Size:     size,
			FileName: officePdfName(row.OriginalName),
		}, nil
	}
	if !officeExts[ext] {
		return OfficePreviewResult{}, ErrOfficeUnsupported
	}
	soffice := s.officeSoffice()
	if soffice == "" {
		return OfficePreviewResult{}, ErrOfficeConverterMissing
	}

	cachePath := s.officeCachePath(id, row.SHA256)
	if f, size, err := openIfExists(cachePath); err == nil {
		return OfficePreviewResult{
			Body:      f,
			Size:      size,
			FileName:  officePdfName(row.OriginalName),
			Converted: true,
		}, nil
	}

	officeConvertMu.Lock()
	defer officeConvertMu.Unlock()
	// 排队期间可能别人已经转好了，再查一次缓存。
	if f, size, err := openIfExists(cachePath); err == nil {
		return OfficePreviewResult{
			Body:      f,
			Size:      size,
			FileName:  officePdfName(row.OriginalName),
			Converted: true,
		}, nil
	}

	source, size, err := s.openBlob(ctx, row.StorageDisk, row.StoragePath)
	if err != nil {
		return OfficePreviewResult{}, err
	}
	defer source.Close()
	if size > officeMaxSourceBytes {
		return OfficePreviewResult{}, fmt.Errorf("文件过大（%.1f MB），不做在线转换", float64(size)/(1<<20))
	}

	workDir, err := os.MkdirTemp("", "office-preview-")
	if err != nil {
		return OfficePreviewResult{}, err
	}
	defer os.RemoveAll(workDir)

	srcPath := filepath.Join(workDir, "source"+ext)
	if err := writeLimited(srcPath, source, officeMaxSourceBytes); err != nil {
		return OfficePreviewResult{}, err
	}
	// Windows 生成的 docx 常见包内条目名带反斜杠，LibreOffice 会拒绝加载。
	// 转换前先修正包结构，修不了就按原样交给转换器。
	convertPath := srcPath
	normalizedDir := filepath.Join(workDir, "normalized")
	if err := os.MkdirAll(normalizedDir, 0o750); err == nil {
		normalized, err := normalizeOfficePackage(srcPath, filepath.Join(normalizedDir, filepath.Base(srcPath)))
		if err == nil && normalized != "" {
			convertPath = normalized
		}
	}
	if convertPath != srcPath {
		defer os.RemoveAll(filepath.Dir(convertPath))
	}

	outDir := filepath.Join(workDir, "out")
	if err := os.MkdirAll(outDir, 0o750); err != nil {
		return OfficePreviewResult{}, err
	}
	// 独立用户配置目录：避免和桌面版 / 其它进程抢 profile，也允许并发实例。
	profileDir := filepath.Join(workDir, "profile")
	if err := runSoffice(ctx, soffice, profileDir, convertPath, outDir); err != nil {
		return OfficePreviewResult{}, err
	}

	produced := filepath.Join(outDir, "source.pdf")
	if _, err := os.Stat(produced); err != nil {
		return OfficePreviewResult{}, fmt.Errorf("转换没有产出 PDF：%w", err)
	}
	if err := os.MkdirAll(filepath.Dir(cachePath), 0o750); err != nil {
		return OfficePreviewResult{}, err
	}
	tmpCache := cachePath + ".tmp"
	if err := copyFile(produced, tmpCache); err != nil {
		return OfficePreviewResult{}, err
	}
	if err := os.Rename(tmpCache, cachePath); err != nil {
		// 并发时可能被别人抢先写好，文件在就算成功。
		if _, statErr := os.Stat(cachePath); statErr != nil {
			return OfficePreviewResult{}, err
		}
	}
	f, cacheSize, err := openIfExists(cachePath)
	if err != nil {
		return OfficePreviewResult{}, err
	}
	return OfficePreviewResult{
		Body:      f,
		Size:      cacheSize,
		FileName:  officePdfName(row.OriginalName),
		Converted: true,
	}, nil
}

// officeCachePath 预览缓存路径。带上内容哈希，文件换了自动失效。
func (s *Service) officeCachePath(id uuid.UUID, sha string) string {
	sum := sha256.Sum256([]byte(sha))
	tag := hex.EncodeToString(sum[:])[:16]
	return filepath.Join(s.Root, "preview", fmt.Sprintf("%s-%s.pdf", id.String(), tag))
}

// officePdfName 生成预览用的 PDF 文件名。
func officePdfName(name string) string {
	base := strings.TrimSuffix(filepath.Base(name), filepath.Ext(name))
	base = strings.TrimSpace(base)
	if base == "" || base == "." || base == string(filepath.Separator) {
		base = "preview"
	}
	return base + ".pdf"
}

// runSoffice 调用 LibreOffice 无头转换。
func runSoffice(ctx context.Context, soffice, profileDir, srcPath, outDir string) error {
	profileURL := "file://" + profileDir
	args := []string{
		"--headless",
		"--norestore",
		"--invisible",
		"--nolockcheck",
		"--nodefault",
		"--nofirststartwizard",
		"-env:UserInstallation=" + profileURL,
		"--convert-to",
		"pdf",
		"--outdir",
		outDir,
		srcPath,
	}
	cmdCtx, cancel := context.WithTimeout(ctx, officeConvertTimeout)
	defer cancel()
	cmd := exec.CommandContext(cmdCtx, soffice, args...)
	cmd.Env = append(os.Environ(), "HOME="+profileDir)
	out, err := cmd.CombinedOutput()
	if err != nil {
		msg := strings.TrimSpace(string(out))
		if len(msg) > 400 {
			msg = msg[:400]
		}
		if msg != "" {
			return fmt.Errorf("%w：%s", ErrOfficeConvertFailed, msg)
		}
		return fmt.Errorf("%w：%v", ErrOfficeConvertFailed, err)
	}
	return nil
}

// writeLimited 把内容写到文件，超过上限就中断。
func writeLimited(path string, r io.Reader, limit int64) error {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	n, err := io.Copy(f, io.LimitReader(r, limit+1))
	if err != nil {
		return err
	}
	if n > limit {
		return errors.New("源文件过大")
	}
	return nil
}

// copyFile 复制文件。
func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o640)
	if err != nil {
		return err
	}
	defer out.Close()
	if _, err := io.Copy(out, in); err != nil {
		return err
	}
	return out.Sync()
}

// openIfExists 打开已存在的文件。
func openIfExists(path string) (*os.File, int64, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, 0, err
	}
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return nil, 0, err
	}
	return f, info.Size(), nil
}
