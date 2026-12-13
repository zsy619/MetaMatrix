package handler

import (
	"context"
	"net/http"
	"strings"

	"metamatrix/api/internal/middleware"
	"metamatrix/api/internal/service"

	"github.com/cloudwego/hertz/pkg/app"
)

// AiBuildHandler 提供 AI 构建模式的对话规划接口。
// 复用 KnowledgeService 的 ai.Client；未配置 AI_API_KEY 时前端走本地降级演示。
type AiBuildHandler struct {
	kn *service.KnowledgeService
}

func NewAiBuildHandler(kn *service.KnowledgeService) *AiBuildHandler { return &AiBuildHandler{kn: kn} }

type aiBuildPlanRequest struct {
	Prompt string `json:"prompt" binding:"required"`
}

type aiBuildEditRequest struct {
	Prompt string   `json:"prompt" binding:"required"`
	Tables []string `json:"tables"`
	Fields []string `json:"fields"`
}

type aiBuildEditOp struct {
	Op      string `json:"op"` // add | remove | rename
	Table   string `json:"table"`
	Field   string `json:"field"`
	NewName string `json:"newName"`
	Type    string `json:"type"`
}

type aiBuildEditResponse struct {
	Mode    string          `json:"mode"`
	Summary string          `json:"summary"`
	Ops     []aiBuildEditOp `json:"ops"`
}

type aiBuildPlanTable struct {
	Name   string   `json:"name"`
	Fields []string `json:"fields"`
}

type aiBuildPlanResponse struct {
	Mode    string             `json:"mode"` // ai | local
	Plan    string             `json:"plan"`
	Tables  []aiBuildPlanTable `json:"tables"`
	Thought []string           `json:"thought"`
}

// Plan POST /ai-builder/plan
// 让模型根据需求输出应用规划（方案文本 + 建议表结构 + 思考要点）。
func (h *AiBuildHandler) Plan(ctx context.Context, c *app.RequestContext) {
	var req aiBuildPlanRequest
	if err := c.BindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	uid, ok := middleware.UserIDFromCtx(c)
	if !ok {
		c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}
	_ = uid // 目前规划不需要按用户隔离；保留鉴权入口。

	if h.kn.AIEnabled() {
		prompt := "你是应用构建规划助手。用户想构建一个应用，需求是：" + req.Prompt +
			"\n请严格按以下格式输出（不要多余解释、不要 Markdown 标记）：\n" +
			"方案：<200字以内的整体方案描述>\n" +
			"表：<表英文名 中文名> | <字段1,字段2,字段3,字段4,字段5>\n" +
			"表：<表英文名 中文名> | <字段1,字段2,字段3,字段4,字段5>\n" +
			"表：<表英文名 中文名> | <字段1,字段2,字段3,字段4,字段5>\n" +
			"思考：要点1；要点2；要点3；要点4\n" +
			"共输出 3 张表。每张表的字段用英文逗号分隔，不要带类型后缀。"
		out, err := h.kn.AIClient().Complete(ctx, prompt, 700)
		if err == nil && out != "" {
			c.JSON(http.StatusOK, parsePlan(out))
			return
		}
	}
	// AI 不可用：返回本地降级规划，前端照常演示。
	c.JSON(http.StatusOK, localPlan(req.Prompt))
}

// Edit POST /ai-builder/edit
// 让模型根据一句指令改表结构（加字段 / 删字段 / 改字段类型），
// 返回结构化操作列表，前端据此在画布上落地并标绿记「AI」。
func (h *AiBuildHandler) Edit(ctx context.Context, c *app.RequestContext) {
	var req aiBuildEditRequest
	if err := c.BindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if _, ok := middleware.UserIDFromCtx(c); !ok {
		c.JSON(http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
		return
	}

	if h.kn.AIEnabled() {
		prompt := "你是应用结构调整助手。用户想修改已建好的表结构，指令是：" + req.Prompt +
			"\n当前表：" + strings.Join(req.Tables, "、") +
			"\n当前字段：" + strings.Join(req.Fields, "、") +
			"\n请严格按以下格式输出（不要多余解释、不要 Markdown 标记）：\n" +
			"摘要：<一句话说明你做了什么>\n" +
			"操作：add|表名|字段名|类型\n" +
			"操作：remove|表名|字段名\n" +
			"操作：rename|表名|旧字段名|新字段名\n" +
			"类型只能是 text / number / date / single_select / user / long_text 之一。\n" +
			"只输出必要的操作，每行一条；不要改表名。"
		out, err := h.kn.AIClient().Complete(ctx, prompt, 500)
		if err == nil && out != "" {
			resp := parseEdit(out)
			// 模型常把表名写成英文标识（contracts），回填成调用方给的完整表名。
			for i := range resp.Ops {
				if resp.Ops[i].Table == "" {
					continue
				}
				for _, want := range req.Tables {
					if resp.Ops[i].Table == want {
						break
					}
					if strings.HasPrefix(want, resp.Ops[i].Table) {
						resp.Ops[i].Table = want
						break
					}
				}
			}
			c.JSON(http.StatusOK, resp)
			return
		}
	}
	c.JSON(http.StatusOK, localEdit(req))
}

func splitLines(s string) []string         { return strings.Split(s, "\n") }
func hasPrefix(s, p string) bool           { return strings.HasPrefix(s, p) }
func contains(s, sub string) bool          { return strings.Contains(s, sub) }
func trimPrefix(s, p string) string        { return strings.TrimSpace(strings.TrimPrefix(s, p)) }
func trimSpace(s string) string            { return strings.TrimSpace(s) }
func splitN(s, sep string, n int) []string { return strings.SplitN(s, sep, n) }
func splitComma(s string) []string         { return strings.Split(s, ",") }

// after 取分隔符之后的内容；没有分隔符时返回空串。
func after(s, sep string) string {
	parts := strings.SplitN(s, sep, 2)
	if len(parts) < 2 {
		return ""
	}
	return parts[1]
}
func splitThoughts(s string) []string {
	parts := strings.Split(s, "；")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

func parsePlan(out string) aiBuildPlanResponse {
	resp := aiBuildPlanResponse{Mode: "ai", Plan: out, Tables: []aiBuildPlanTable{}, Thought: []string{}}
	var section string
	for _, line := range splitLines(out) {
		if hasPrefix(line, "方案：") {
			section = "plan"
			resp.Plan = trimPrefix(line, "方案：")
			continue
		}
		// 模型偶尔把方案正文写在「方案」标题后的多行里，或用「方案：」起头的整段。
		if hasPrefix(line, "方案") && contains(line, "：") {
			section = "plan"
			resp.Plan = trimPrefix(line, "：")
			continue
		}
		if hasPrefix(line, "思考：") {
			section = "thought"
			resp.Thought = append(resp.Thought, splitThoughts(trimPrefix(line, "思考："))...)
			continue
		}
		if hasPrefix(line, "表") && contains(line, "：") {
			section = "tables"
			t := parseTableLine(line)
			if t.Name != "" {
				resp.Tables = append(resp.Tables, t)
			}
			continue
		}
		switch section {
		case "plan":
			resp.Plan += "\n" + line
		case "thought":
			resp.Thought = append(resp.Thought, splitThoughts(line)...)
		}
	}
	return resp
}

func parseTableLine(line string) aiBuildPlanTable {
	t := aiBuildPlanTable{Fields: []string{}}
	rest := after(line, "：")
	if rest == "" {
		return t
	}
	// 剥掉「表1：」这类序号前缀。
	rest = stripTableIndex(rest)
	headAndFields := splitN(rest, "|", 2)
	name := trimSpace(headAndFields[0])
	t.Name = name
	if len(headAndFields) > 1 {
		for _, f := range splitComma(headAndFields[1]) {
			t.Fields = append(t.Fields, trimSpace(f))
		}
	}
	return t
}

// stripTableIndex 去掉表名前的序号与常见分隔符：「1：」「1.」「1 」都归一。
func stripTableIndex(s string) string {
	s = strings.TrimSpace(s)
	idx := 0
	for idx < len(s) && s[idx] >= '0' && s[idx] <= '9' {
		idx++
	}
	if idx == 0 {
		return s
	}
	rest := s[idx:]
	rest = strings.TrimLeft(rest, ".: 、）)） ")
	if rest == "" {
		return s
	}
	return rest
}

// parseEdit 解析模型输出：摘要 + 每行一个操作。
func parseEdit(out string) aiBuildEditResponse {
	resp := aiBuildEditResponse{Mode: "ai", Ops: []aiBuildEditOp{}}
	for _, line := range splitLines(out) {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if hasPrefix(line, "摘要：") {
			resp.Summary = trimPrefix(line, "摘要：")
			continue
		}
		if hasPrefix(line, "操作：") {
			op, ok := parseEditOp(trimPrefix(line, "操作："))
			if ok {
				resp.Ops = append(resp.Ops, op)
			}
		}
	}
	return resp
}

func parseEditOp(s string) (aiBuildEditOp, bool) {
	parts := strings.Split(s, "|")
	if len(parts) < 3 {
		return aiBuildEditOp{}, false
	}
	op := aiBuildEditOp{Op: strings.TrimSpace(parts[0]), Table: strings.TrimSpace(parts[1]), Field: strings.TrimSpace(parts[2])}
	switch op.Op {
	case "add":
		if len(parts) >= 4 {
			op.Type = strings.TrimSpace(parts[3])
		}
	case "remove":
	case "rename":
		if len(parts) >= 4 {
			op.NewName = strings.TrimSpace(parts[3])
		}
	default:
		return aiBuildEditOp{}, false
	}
	return op, true
}

// localEdit 本地降级：只支持「加字段」这类明确指令，其余返回空操作。
func localEdit(req aiBuildEditRequest) aiBuildEditResponse {
	resp := aiBuildEditResponse{Mode: "local", Summary: "已按你的指令调整表结构", Ops: []aiBuildEditOp{}}
	if len(req.Tables) == 0 {
		return resp
	}
	lower := strings.ToLower(req.Prompt)
	for _, kw := range []string{"添加字段", "加字段", "新增字段", "add field"} {
		if !strings.Contains(lower, kw) {
			continue
		}
		idx := strings.Index(req.Prompt, kw)
		name := strings.TrimSpace(req.Prompt[idx+len(kw):])
		if i := strings.IndexAny(name, "，,。.；;"); i > 0 {
			name = name[:i]
		}
		name = strings.TrimSpace(name)
		if name != "" {
			resp.Ops = append(resp.Ops, aiBuildEditOp{
				Op: "add", Table: req.Tables[0], Field: name, Type: "text",
			})
			resp.Summary = "已添加字段「" + name + "」"
		}
		break
	}
	return resp
}

func localPlan(prompt string) aiBuildPlanResponse {
	return aiBuildPlanResponse{
		Mode: "local",
		Plan: "我为你设计了「" + prompt + "」：\n\n核心表：contracts（合同台账）、approvals（审批记录）、audit_logs（审计日志）\n\n接下来我会在画布上把它们建出来，并连通审批关系。",
		Tables: []aiBuildPlanTable{
			{Name: "contracts 合同台账", Fields: []string{"合同编号", "合同名称", "签订日期", "金额", "状态"}},
			{Name: "approvals 审批记录", Fields: []string{"单据", "审批人", "审批结果", "审批日期"}},
			{Name: "audit_logs 审计日志", Fields: []string{"操作人", "操作类型", "操作时间", "详情"}},
		},
		Thought: []string{
			"理解需求：提取实体与业务流程…",
			"识别核心对象：合同、审批记录、审计日志",
			"设计表结构与字段类型…",
			"规划页面：列表页 / 表单页 / 审批视图",
		},
	}
}
