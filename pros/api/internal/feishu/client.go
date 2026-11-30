// Package feishu 提供飞书开放平台的最小客户端：租户 token、知识空间节点列表、
// 文档正文、云空间文件下载、云文档导出与群机器人通知。
//
// 只封装知识库导入需要的接口，避免引入完整 SDK。
package feishu

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Client 是飞书开放平台客户端。
type Client struct {
	AppID     string
	AppSecret string
	// BaseURL 允许指向自建网关或测试服务器；空值用官方地址。
	BaseURL string
	HTTP    *http.Client

	// PollWait 是导出任务轮询间隔；零值时按 400ms。
	PollWait time.Duration
	// MaxExportPolls 是导出任务最多查询次数；零值时按 40 次。
	MaxExportPolls int

	mu       sync.Mutex
	token    string
	tokenExp time.Time
}

// New 建一个客户端。
func New(appID, appSecret string) *Client {
	return &Client{
		AppID:     appID,
		AppSecret: appSecret,
		BaseURL:   "https://open.feishu.cn",
		HTTP:      &http.Client{Timeout: 60 * time.Second},
		PollWait:  400 * time.Millisecond,
	}
}

// Configured 返回是否配置了应用凭证。
func (c *Client) Configured() bool { return c.AppID != "" && c.AppSecret != "" }

// SpaceNode 是知识空间里的一个节点。
type SpaceNode struct {
	// NodeToken 是 wiki 节点号（用于继续列子节点）。
	NodeToken string `json:"node_token"`
	// ObjToken 是文档号（取正文用）。
	ObjToken        string `json:"obj_token"`
	ObjType         string `json:"obj_type"`
	Title           string `json:"title"`
	ParentNodeToken string `json:"parent_node_token"`
	HasChild        bool   `json:"has_child"`
}

// TenantToken 取租户访问令牌，并在有效期内复用。
func (c *Client) TenantToken(ctx context.Context) (string, error) {
	c.mu.Lock()
	if c.token != "" && time.Now().Before(c.tokenExp) {
		token := c.token
		c.mu.Unlock()
		return token, nil
	}
	c.mu.Unlock()

	body := map[string]string{"app_id": c.AppID, "app_secret": c.AppSecret}
	var resp struct {
		Code int    `json:"code"`
		Msg  string `json:"msg"`
		Data struct {
			TenantAccessToken string `json:"tenant_access_token"`
			Expire            int    `json:"expire"`
		} `json:"data"`
	}
	if err := c.do(ctx, http.MethodPost, "/open-apis/auth/v3/tenant_access_token/internal", "", body, &resp); err != nil {
		return "", err
	}
	if resp.Code != 0 || resp.Data.TenantAccessToken == "" {
		return "", fmt.Errorf("feishu auth failed: code=%d msg=%s", resp.Code, resp.Msg)
	}
	c.mu.Lock()
	c.token = resp.Data.TenantAccessToken
	expire := resp.Data.Expire
	if expire <= 0 {
		expire = 7200
	}
	c.tokenExp = time.Now().Add(time.Duration(expire-60) * time.Second)
	c.mu.Unlock()
	return resp.Data.TenantAccessToken, nil
}

// ListSpaceNodes 列出知识空间里的节点。
//
// parentNodeToken 为空时列一级节点；不为空时列该节点的子节点。
// 飞书分页用 page_token 续页，这里一次性取完，避免导入到一半断掉。
func (c *Client) ListSpaceNodes(ctx context.Context, spaceToken, parentNodeToken string) ([]SpaceNode, error) {
	token, err := c.TenantToken(ctx)
	if err != nil {
		return nil, err
	}
	items := []SpaceNode{}
	pageToken := ""
	for page := 0; page < 50; page++ {
		var resp struct {
			Code int    `json:"code"`
			Msg  string `json:"msg"`
			Data struct {
				Items     []SpaceNode `json:"items"`
				HasMore   bool        `json:"has_more"`
				PageToken string      `json:"page_token"`
			} `json:"data"`
		}
		path := fmt.Sprintf("/open-apis/wiki/v2/spaces/%s/nodes?page_size=50", spaceToken)
		if parentNodeToken != "" {
			path += "&parent_node_token=" + url.QueryEscape(parentNodeToken)
		}
		if pageToken != "" {
			path += "&page_token=" + url.QueryEscape(pageToken)
		}
		if err := c.do(ctx, http.MethodGet, path, token, nil, &resp); err != nil {
			return nil, err
		}
		if resp.Code != 0 {
			return nil, fmt.Errorf("feishu list nodes failed: code=%d msg=%s", resp.Code, resp.Msg)
		}
		items = append(items, resp.Data.Items...)
		if !resp.Data.HasMore || resp.Data.PageToken == "" {
			break
		}
		pageToken = resp.Data.PageToken
	}
	return items, nil
}

// DocContent 取文档正文（飞书返回 Markdown 风格文本）。
func (c *Client) DocContent(ctx context.Context, objToken string) (string, error) {
	token, err := c.TenantToken(ctx)
	if err != nil {
		return "", err
	}
	var resp struct {
		Code int    `json:"code"`
		Msg  string `json:"msg"`
		Data struct {
			Content string `json:"content"`
		} `json:"data"`
	}
	path := fmt.Sprintf("/open-apis/docx/v1/documents/%s/raw_content", objToken)
	if err := c.do(ctx, http.MethodGet, path, token, nil, &resp); err != nil {
		return "", err
	}
	if resp.Code != 0 {
		return "", fmt.Errorf("feishu doc content failed: code=%d msg=%s", resp.Code, resp.Msg)
	}
	return resp.Data.Content, nil
}

// DownloadedFile 是从飞书下载或导出得到的原始文件。
type DownloadedFile struct {
	Name     string
	MimeType string
	Data     []byte
}

// DownloadDriveFile 通过开放平台下载云空间文件（知识空间 file 节点的 obj_token）。
func (c *Client) DownloadDriveFile(ctx context.Context, fileToken string) (*DownloadedFile, error) {
	fileToken = strings.TrimSpace(fileToken)
	if fileToken == "" {
		return nil, fmt.Errorf("feishu file token is empty")
	}
	token, err := c.TenantToken(ctx)
	if err != nil {
		return nil, err
	}
	path := "/open-apis/drive/v1/files/" + url.PathEscape(fileToken) + "/download"
	return c.doBinary(ctx, path, token)
}

// ExportToFile 创建导出任务、轮询结果并下载产物（sheet / bitable 导出为 xlsx）。
func (c *Client) ExportToFile(ctx context.Context, objToken, typ, ext string) (*DownloadedFile, error) {
	objToken = strings.TrimSpace(objToken)
	typ = strings.TrimSpace(typ)
	ext = strings.TrimSpace(ext)
	if objToken == "" || typ == "" || ext == "" {
		return nil, fmt.Errorf("feishu export requires token, type and extension")
	}
	token, err := c.TenantToken(ctx)
	if err != nil {
		return nil, err
	}
	var created struct {
		Code int    `json:"code"`
		Msg  string `json:"msg"`
		Data struct {
			Ticket string `json:"ticket"`
		} `json:"data"`
	}
	body := map[string]string{
		"file_extension": ext,
		"token":          objToken,
		"type":           typ,
	}
	if err := c.do(ctx, http.MethodPost, "/open-apis/drive/v1/export_tasks", token, body, &created); err != nil {
		return nil, fmt.Errorf("创建飞书导出任务失败: %w", err)
	}
	if created.Code != 0 || created.Data.Ticket == "" {
		return nil, fmt.Errorf("创建飞书导出任务失败: code=%d msg=%s", created.Code, created.Msg)
	}
	ticket := created.Data.Ticket
	maxPolls := c.MaxExportPolls
	if maxPolls <= 0 {
		maxPolls = 40
	}
	var fileToken, fileName string
	for i := 0; i < maxPolls; i++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if i > 0 {
			if err := c.waitPoll(ctx); err != nil {
				return nil, err
			}
		}
		var status struct {
			Code int    `json:"code"`
			Msg  string `json:"msg"`
			Data struct {
				Result struct {
					FileToken   string `json:"file_token"`
					FileName    string `json:"file_name"`
					JobStatus   int    `json:"job_status"`
					JobErrorMsg string `json:"job_error_msg"`
				} `json:"result"`
			} `json:"data"`
		}
		path := fmt.Sprintf("/open-apis/drive/v1/export_tasks/%s?token=%s", url.PathEscape(ticket), url.QueryEscape(objToken))
		if err := c.do(ctx, http.MethodGet, path, token, nil, &status); err != nil {
			return nil, fmt.Errorf("查询飞书导出任务失败: %w", err)
		}
		if status.Code != 0 {
			return nil, fmt.Errorf("查询飞书导出任务失败: code=%d msg=%s", status.Code, status.Msg)
		}
		res := status.Data.Result
		switch res.JobStatus {
		case 0:
			if res.FileToken == "" {
				return nil, fmt.Errorf("飞书导出成功但未返回文件 token")
			}
			fileToken = res.FileToken
			fileName = res.FileName
		case 1, 2:
			continue
		default:
			msg := strings.TrimSpace(res.JobErrorMsg)
			if msg == "" {
				msg = fmt.Sprintf("job_status=%d", res.JobStatus)
			}
			return nil, fmt.Errorf("飞书导出失败: %s", msg)
		}
		break
	}
	if fileToken == "" {
		return nil, fmt.Errorf("飞书导出超时，未能在规定时间内完成")
	}
	path := "/open-apis/drive/v1/export_tasks/file/" + url.PathEscape(fileToken) + "/download"
	file, err := c.doBinary(ctx, path, token)
	if err != nil {
		return nil, fmt.Errorf("下载飞书导出文件失败: %w", err)
	}
	if fileName != "" && file.Name == "" {
		file.Name = fileName
	}
	if file.Name == "" {
		file.Name = "export." + ext
	}
	return file, nil
}

func (c *Client) waitPoll(ctx context.Context) error {
	wait := c.PollWait
	if wait <= 0 {
		wait = 400 * time.Millisecond
	}
	timer := time.NewTimer(wait)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

// SendWebhookText 往群机器人 webhook 发一条文本消息。
func SendWebhookText(ctx context.Context, webhookURL, text string) error {
	if webhookURL == "" {
		return fmt.Errorf("feishu webhook is not configured")
	}
	payload := map[string]interface{}{
		"msg_type": "text",
		"content":  map[string]string{"text": text},
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, webhookURL, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if resp.StatusCode >= 300 {
		return fmt.Errorf("feishu webhook status %d: %s", resp.StatusCode, string(body))
	}
	return nil
}

// do 统一发请求并解析 JSON。
func (c *Client) do(ctx context.Context, method, path, token string, body interface{}, out interface{}) error {
	base := c.BaseURL
	if base == "" {
		base = "https://open.feishu.cn"
	}
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, base+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json; charset=utf-8")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	client := c.HTTP
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode >= 300 {
		return fmt.Errorf("feishu status %d: %s", resp.StatusCode, string(raw))
	}
	return json.Unmarshal(raw, out)
}

const maxDownloadBytes = 20 << 20

// doBinary 下载开放平台返回的原始文件（非 JSON）。
func (c *Client) doBinary(ctx context.Context, path, token string) (*DownloadedFile, error) {
	base := c.BaseURL
	if base == "" {
		base = "https://open.feishu.cn"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+path, nil)
	if err != nil {
		return nil, err
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	client := c.HTTP
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxDownloadBytes+1))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 300 {
		msg := strings.TrimSpace(string(raw))
		if len(msg) > 512 {
			msg = msg[:512]
		}
		return nil, fmt.Errorf("feishu status %d: %s", resp.StatusCode, msg)
	}
	if len(raw) > maxDownloadBytes {
		return nil, fmt.Errorf("飞书文件超过 %d MB 限制，无法导入", maxDownloadBytes>>20)
	}
	if len(raw) == 0 {
		return nil, fmt.Errorf("飞书文件内容为空")
	}
	name := filenameFromDisposition(resp.Header.Get("Content-Disposition"))
	mimeType := resp.Header.Get("Content-Type")
	if i := strings.Index(mimeType, ";"); i >= 0 {
		mimeType = mimeType[:i]
	}
	mimeType = strings.TrimSpace(mimeType)
	if mimeType == "application/octet-stream" {
		mimeType = ""
	}
	return &DownloadedFile{Name: name, MimeType: mimeType, Data: raw}, nil
}

// filenameFromDisposition 从 Content-Disposition 里取出文件名。
func filenameFromDisposition(header string) string {
	header = strings.TrimSpace(header)
	if header == "" {
		return ""
	}
	lower := strings.ToLower(header)
	if i := strings.Index(lower, "filename*="); i >= 0 {
		rest := header[i+len("filename*="):]
		if end := strings.Index(rest, ";"); end >= 0 {
			rest = rest[:end]
		}
		rest = strings.Trim(strings.TrimSpace(rest), "\"")
		if parts := strings.SplitN(rest, "'", 3); len(parts) == 3 {
			if decoded, err := url.QueryUnescape(parts[2]); err == nil && decoded != "" {
				return filepath.Base(decoded)
			}
		}
		if decoded, err := url.QueryUnescape(strings.Trim(rest, "\"")); err == nil && decoded != "" {
			return filepath.Base(decoded)
		}
	}
	if i := strings.Index(lower, "filename="); i >= 0 {
		rest := header[i+len("filename="):]
		if end := strings.Index(rest, ";"); end >= 0 {
			rest = rest[:end]
		}
		rest = strings.TrimSpace(rest)
		rest = strings.Trim(rest, "\"")
		if rest != "" {
			return filepath.Base(rest)
		}
	}
	return ""
}
