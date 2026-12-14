package ai

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

// CompleteStream 走 /chat/completions 的 stream 模式，边收边回调。
//
// 与 Complete 的区别只在传输方式：同一个 OpenAI 兼容协议，把 `stream:true` 打开，
// 逐行解析 `data: {...}` 里的 `choices[0].delta.content`。
// 回调返回错误时立刻中断（调用方通常在客户端断开时这样退出）。
//
// 网关不支持 stream（直接返回整包 JSON）时退化成一次回调整段文本，行为仍正确。
func (c *Client) CompleteStream(ctx context.Context, prompt string, maxTokens int, onDelta func(string) error) error {
	if !c.Enabled() {
		return fmt.Errorf("ai: not configured")
	}
	if maxTokens <= 0 {
		maxTokens = 512
	}
	body := map[string]interface{}{
		"model": c.cfg.Model,
		"messages": []map[string]string{
			{"role": "system", "content": "你是知识库写作助手，只输出正文内容，不要解释。"},
			{"role": "user", "content": prompt},
		},
		"max_tokens":  maxTokens,
		"temperature": 0.3,
		"stream":      true,
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.cfg.BaseURL+"/chat/completions", bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.cfg.APIKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		buf := make([]byte, 0, 1024)
		tmp := make([]byte, 1024)
		for len(buf) < 300<<10 {
			n, rerr := resp.Body.Read(tmp)
			if n > 0 {
				buf = append(buf, tmp[:n]...)
			}
			if rerr != nil {
				break
			}
		}
		return fmt.Errorf("ai: status %d: %s", resp.StatusCode, truncate(string(buf), 300))
	}

	ct := resp.Header.Get("Content-Type")
	if !strings.Contains(ct, "event-stream") {
		// 网关忽略了 stream：整包返回，一次回调即可。
		var out struct {
			Choices []struct {
				Message struct {
					Content string `json:"content"`
				} `json:"message"`
			} `json:"choices"`
		}
		dec := json.NewDecoder(resp.Body)
		if err := dec.Decode(&out); err != nil {
			return err
		}
		if len(out.Choices) == 0 {
			return fmt.Errorf("ai: empty choices")
		}
		if text := out.Choices[0].Message.Content; text != "" {
			return onDelta(text)
		}
		return nil
	}

	scanner := bufio.NewScanner(resp.Body)
	// 单行 delta 可能较长（一次吐一大段），放宽到 1MB。
	scanner.Buffer(make([]byte, 0, 64<<10), 1<<20)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, ":") {
			continue
		}
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "[DONE]" {
			return nil
		}
		var chunk struct {
			Choices []struct {
				Delta struct {
					Content string `json:"content"`
				} `json:"delta"`
			} `json:"choices"`
		}
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			// 单个分片坏掉不该毁掉整次生成，跳过继续读。
			continue
		}
		if len(chunk.Choices) == 0 {
			continue
		}
		if delta := chunk.Choices[0].Delta.Content; delta != "" {
			if err := onDelta(delta); err != nil {
				return err
			}
		}
	}
	return scanner.Err()
}
