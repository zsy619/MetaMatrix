package media

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// 上传校验的两类失败：
//
//   - ErrContentBlocked：文件头命中可执行 / 脚本签名，无论叫什么扩展名都拒；
//   - ErrContentMismatch：文件头与声明的类型（扩展名 / mediaType / mime）不是一个家族。
//
// 背景：Save 原本只做扩展名黑名单，而黑名单里没有 html / svg / js，
// 并且 MimeType 直接取自 multipart 头（攻击者可控）。上传一个
// Content-Type: text/html 的「图片」后，/media/:id 会用 text/html 内联返回，
// 在同源部署下就是存储型 XSS。
var (
	ErrContentBlocked  = errors.New("file content is an executable or script")
	ErrContentMismatch = errors.New("file content does not match its declared type")
)

// sniffLen 是 http.DetectContentType 需要的头部长度。
const sniffLen = 512

// SniffHead 读出文件头并返回一个**不丢字节**的 reader，后续写盘照常进行。
func SniffHead(r io.Reader) ([]byte, io.Reader, error) {
	if r == nil {
		return nil, nil, errors.New("media body is nil")
	}
	buf := make([]byte, sniffLen)
	n, err := io.ReadFull(r, buf)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return nil, nil, err
	}
	head := buf[:n]
	return head, io.MultiReader(bytes.NewReader(head), r), nil
}

// VerifyContent 校验文件头：先拦可执行 / 脚本，再做声明类型与实际内容的一致性检查。
//
// 判定只在「家族」层面（image / audio / video / pdf / archive / text），
// 不要求精确到子类型——把 .jpg 存成真实 PNG 这类无害改名不该被拒。
//
// 声明来源只有扩展名与显式 mediaType。multipart 的 Content-Type 不参与约束：
// 它是攻击者可控的，而且浏览器经常乱报（application/msword 配 OLE 内容会被
// 嗅探成文本），拿它做约束只会误伤；声明撒谎由 CorrectMime 纠正。
func VerifyContent(head []byte, ext, mediaType, mimeType string) error {
	if hasExecutableSignature(head) {
		return fmt.Errorf("%w: executable signature", ErrContentBlocked)
	}
	lower := bytes.ToLower(head)
	switch {
	case isMarkupExt(ext):
		// 标记类文件（html / svg / xml）本身允许，但内联渲染时会执行脚本的不行。
		if bytes.Contains(lower, []byte("<script")) {
			return fmt.Errorf("%w: script inside .%s", ErrContentBlocked, ext)
		}
	case !isTextExt(ext) && hasScriptSignature(lower):
		// 文本类扩展名（.txt / .md / .json…）里出现 <script> 只是代码片段，
		// 读取侧不会内联它们，不拦；其余扩展名里出现脚本内容一律拒。
		return fmt.Errorf("%w: script content in .%s", ErrContentBlocked, ext)
	}
	want := expectedFamilies(ext, mediaType)
	if len(want) == 0 {
		return nil
	}
	got := familyOfSniffed(http.DetectContentType(head))
	if got == familyUnknown || containsString(want, got) {
		return nil
	}
	return fmt.Errorf("%w: declared %s, content is %s", ErrContentMismatch, strings.Join(want, "/"), got)
}

// hasExecutableSignature 识别二进制可执行文件头。
func hasExecutableSignature(head []byte) bool {
	switch {
	case bytes.HasPrefix(head, []byte("\x7fELF")): // Linux / Android
		return true
	case bytes.HasPrefix(head, []byte{0xfe, 0xed, 0xfa, 0xce}), // Mach-O 32 BE
		bytes.HasPrefix(head, []byte{0xfe, 0xed, 0xfa, 0xcf}), // Mach-O 64 BE
		bytes.HasPrefix(head, []byte{0xce, 0xfa, 0xed, 0xfe}), // Mach-O 32 LE
		bytes.HasPrefix(head, []byte{0xcf, 0xfa, 0xed, 0xfe}), // Mach-O 64 LE
		bytes.HasPrefix(head, []byte{0xca, 0xfe, 0xba, 0xbe}): // Mach-O fat / Java class
		return true
	case isPE(head):
		return true
	}
	return false
}

// isPE 判断 Windows PE：MZ 开头且 e_lfanew 指向 "PE\0\0"。
//
// 只看 "MZ" 两个字节会误伤以 MZ 开头的文本，所以要求 PE 头确认；
// 文件太短读不到 PE 头时按「不是 PE」处理（真 PE 不可能这么短）。
func isPE(head []byte) bool {
	if len(head) < 0x40 || head[0] != 'M' || head[1] != 'Z' {
		return false
	}
	off := binary.LittleEndian.Uint32(head[0x3c:0x40])
	if uint64(off)+4 > uint64(len(head)) {
		return false
	}
	return bytes.Equal(head[off:off+4], []byte("PE\x00\x00"))
}

// hasScriptSignature 识别脚本内容（入参需已转小写）。
func hasScriptSignature(lower []byte) bool {
	trimmed := bytes.TrimLeft(lower, " \t\r\n")
	if bytes.HasPrefix(trimmed, []byte("#!")) {
		return true
	}
	for _, marker := range [][]byte{
		[]byte("<?php"),
		[]byte("<script"),
		[]byte("<html"),
		[]byte("<!doctype html"),
		[]byte("<svg"),
	} {
		if bytes.Contains(lower, marker) {
			return true
		}
	}
	return false
}

const (
	familyUnknown = ""
	familyImage   = "image"
	familyAudio   = "audio"
	familyVideo   = "video"
	familyPDF     = "pdf"
	familyArchive = "archive"
	familyText    = "text"
	familyOther   = "other"
)

// familyOfSniffed 把 MIME 归到家族；识别不出来的一律 unknown（不拦）。
func familyOfSniffed(mime string) string {
	mt := strings.ToLower(strings.TrimSpace(strings.SplitN(mime, ";", 2)[0]))
	switch {
	case mt == "" || mt == "application/octet-stream":
		return familyUnknown
	case strings.HasPrefix(mt, "image/"):
		return familyImage
	case strings.HasPrefix(mt, "audio/"), mt == "application/ogg":
		return familyAudio
	case strings.HasPrefix(mt, "video/"):
		return familyVideo
	case mt == "application/pdf":
		return familyPDF
	case mt == "application/zip", mt == "application/gzip", mt == "application/x-gzip",
		mt == "application/x-rar-compressed", mt == "application/x-7z-compressed",
		mt == "application/x-bzip2":
		return familyArchive
	case strings.HasPrefix(mt, "text/"):
		return familyText
	default:
		return familyOther
	}
}

// expectedFamilies 返回这份上传「允许」的内容家族集合；空集表示不约束。
//
// 两个来源取并集：扩展名与显式 mediaType。任何一个与实际内容冲突都会被拒，
// 改扩展名、改 mediaType 两条路同时被堵。
func expectedFamilies(ext, mediaType string) []string {
	out := map[string]bool{}
	for _, f := range extFamilies[strings.ToLower(strings.TrimPrefix(ext, "."))] {
		out[f] = true
	}
	switch strings.ToLower(strings.TrimSpace(mediaType)) {
	case "image":
		out[familyImage] = true
	case "audio":
		out[familyAudio] = true
	case "video":
		out[familyVideo] = true
	}
	if len(out) == 0 {
		return nil
	}
	list := make([]string, 0, len(out))
	for f := range out {
		list = append(list, f)
	}
	return list
}

// extFamilies 是「扩展名 → 允许的内容家族」。
//
// 没登记的扩展名不做家族约束（只做可执行 / 脚本拦截），
// 避免把冷门格式（heic / flac / mkv / doc 等 DetectContentType 认不出来的）误拒。
var extFamilies = map[string][]string{
	"png": {familyImage}, "jpg": {familyImage}, "jpeg": {familyImage},
	"gif": {familyImage}, "webp": {familyImage}, "bmp": {familyImage},
	"ico": {familyImage}, "avif": {familyImage}, "heic": {familyImage},
	"tif": {familyImage}, "tiff": {familyImage},
	// SVG 会被嗅探成 text/xml 或 text/plain，两边都放行。
	"svg": {familyImage, familyText},

	"mp3": {familyAudio}, "wav": {familyAudio}, "m4a": {familyAudio},
	"aac": {familyAudio}, "flac": {familyAudio}, "ogg": {familyAudio, familyVideo},
	"opus": {familyAudio},

	"mp4": {familyVideo}, "webm": {familyVideo}, "mov": {familyVideo}, "m4v": {familyVideo},

	"pdf": {familyPDF},

	// Office / 电子书都是 zip 容器。
	"docx": {familyArchive}, "xlsx": {familyArchive}, "pptx": {familyArchive},
	"odt": {familyArchive}, "ods": {familyArchive}, "odp": {familyArchive},
	"epub": {familyArchive}, "zip": {familyArchive},

	"txt": {familyText}, "md": {familyText}, "markdown": {familyText},
	"csv": {familyText}, "json": {familyText}, "log": {familyText},
	"yaml": {familyText}, "yml": {familyText}, "html": {familyText},
	"htm": {familyText}, "xhtml": {familyText}, "xml": {familyText},
	"css": {familyText}, "js": {familyText}, "ts": {familyText},
}

// markupExts 是「内容本身就是标记语言」的扩展名：允许上传，但不允许带 <script>。
var markupExts = map[string]bool{
	"html": true, "htm": true, "xhtml": true, "svg": true, "xml": true, "xsl": true,
}

func isMarkupExt(ext string) bool {
	return markupExts[strings.ToLower(strings.TrimPrefix(strings.TrimSpace(ext), "."))]
}

// textExts 是纯文本扩展名：内容里出现 <script> 属于正常代码片段，不拦。
var textExts = map[string]bool{
	"txt": true, "md": true, "markdown": true, "csv": true, "json": true,
	"log": true, "yaml": true, "yml": true, "css": true, "js": true, "ts": true,
}

func isTextExt(ext string) bool {
	return textExts[strings.ToLower(strings.TrimPrefix(strings.TrimSpace(ext), "."))]
}

// dangerousInlineMimes 是「一旦被内联就会执行脚本或被当文档解析」的声明类型。
var dangerousInlineMimes = map[string]bool{
	"text/html":                     true,
	"application/xhtml+xml":         true,
	"image/svg+xml":                 true,
	"text/xml":                      true,
	"application/xml":               true,
	"text/javascript":               true,
	"application/javascript":        true,
	"application/x-shockwave-flash": true,
}

// CorrectMime 把「声明与内容对不上」的 MIME 纠正成嗅探结果。
//
// 素材的 MimeType 原本直接取 multipart 头：攻击者给真 PNG 声明 text/html，
// 记录里就存下 text/html，读取侧按它内联渲染就是 XSS。这里只纠正危险类型
// （其余类型保持声明值，避免把 docx 的 openxml 类型改成 application/zip
// 而影响前端预览判定）。
func CorrectMime(declared string, head []byte) string {
	sniffed := http.DetectContentType(head)
	declaredBase := baseMime(declared)
	sniffedFamily := familyOfSniffed(sniffed)
	if declaredBase == "" || declaredBase == "application/octet-stream" {
		if sniffedFamily != familyUnknown {
			return sniffed
		}
		return declared
	}
	if !dangerousInlineMimes[declaredBase] {
		return declared
	}
	// 真 SVG 本身就是文本，嗅探成 text/* 时保留声明值。
	if declaredBase == "image/svg+xml" && sniffedFamily == familyText {
		return declared
	}
	if sniffedFamily == familyUnknown {
		return "application/octet-stream"
	}
	return sniffed
}

func containsString(list []string, want string) bool {
	for _, item := range list {
		if item == want {
			return true
		}
	}
	return false
}
