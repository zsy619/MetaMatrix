package service

// 知识库检索 DSL：把用户输入解析成条件树，再编译成 SQL 布尔表达式。
//
// 支持的语法：
//
//	关键词                  普通词，走标题/摘要/别名/拼音（全文模式下含正文与评论）模糊匹配
//	title:周报             标题包含
//	tag:财务               标签（节点别名或文档属性标签）；逗号分隔多个表示「任一命中」
//	type:doc               类型：doc/folder/canvas/sheet/mindmap/note/attachment
//	author:张三            作者（显示名 / 邮箱 / 邮箱前缀）
//	space:产品手册          知识库（名称模糊匹配或直接写 id）
//	from:2026-01-01        更新时间下界；值不是日期时按老语义当作作者
//	to:2026-12-31          更新时间上界
//	OR / NOT / ( )         组合：同层默认 AND，OR 并联，NOT 取反，括号改优先级
//
// 三条设计约束：
//  1. 解析与编译分离 —— 解析只认语法，编译才认表结构，语法可以脱离数据库单测。
//  2. 整棵条件树编译成一条 SQL 布尔表达式，在数据库里求值；
//     不把命中集拉回内存再过滤（命中集可能上万条）。
//  3. 运算符大小写敏感：只有独立出现的 OR / NOT 才当运算符，
//     避免把正文里的 "or"、"not" 误判成语法。

import (
	"fmt"
	"strings"
	"time"

	"metamatrix/api/internal/model"

	"github.com/google/uuid"
)

// SearchOp 是条件树节点的类型。
type SearchOp string

const (
	// SearchOpAnd 是同层并列条件（默认连接方式）。
	SearchOpAnd SearchOp = "and"
	// SearchOpOr 是并联条件。
	SearchOpOr SearchOp = "or"
	// SearchOpNot 是取反条件。
	SearchOpNot SearchOp = "not"
	// SearchOpLeaf 是叶子条件（一个字段 + 一个值）。
	SearchOpLeaf SearchOp = "leaf"
)

// SearchField 是叶子条件的字段。
type SearchField string

const (
	// SearchFieldKeyword 是普通关键词。
	SearchFieldKeyword SearchField = "keyword"
	// SearchFieldTitle 是标题限定。
	SearchFieldTitle SearchField = "title"
	// SearchFieldTag 是标签限定。
	SearchFieldTag SearchField = "tag"
	// SearchFieldType 是节点类型限定。
	SearchFieldType SearchField = "type"
	// SearchFieldAuthor 是作者限定。
	SearchFieldAuthor SearchField = "author"
	// SearchFieldSpace 是知识库限定。
	SearchFieldSpace SearchField = "space"
	// SearchFieldFrom 是更新时间下界。
	SearchFieldFrom SearchField = "from"
	// SearchFieldTo 是更新时间上界。
	SearchFieldTo SearchField = "to"
	// SearchFieldActive 是「活跃区间」：在该时间窗内有过更新即命中。
	//
	// 与 from/to 的区别：from/to 编译成严格的 updated_at 区间，
	// 只能匹配「最后更新时间落在窗内」的文档；而活跃区间要的是
	// 「文档在该窗内存在过更新」，因此需要 updated_at >= 下界
	// 且 created_at <= 上界的重叠判定。
	SearchFieldActive SearchField = "active"
	// SearchFieldFolder 是目录限定（条 051）：folder:产品手册。
	//
	// 匹配该目录及其所有子孙。值可以是目录名（模糊匹配）或目录 id。
	SearchFieldFolder SearchField = "folder"
)

// SearchNode 是条件树的一个节点。
//
// 叶子节点用 Field + Value 表达；组合节点用 Op + Children 表达。
type SearchNode struct {
	Op       SearchOp
	Children []*SearchNode
	Field    SearchField
	Value    string
}

// dslTokenKind 是词法单元的类型。
type dslTokenKind int

const (
	dslTokenWord dslTokenKind = iota
	dslTokenLParen
	dslTokenRParen
	dslTokenOr
	dslTokenNot
	// dslTokenPipe 是竖线 OR（条 051）。
	// 单独一种 token 而不是复用 dslTokenOr，是因为竖线是「二元运算符」，
	// 夹在两个词之间（预算 | 费用），而 OR 是「独立成词」的助词。
	dslTokenPipe
)

// dslToken 是一个词法单元。
type dslToken struct {
	kind dslTokenKind
	text string
}

// ParseSearchDSL 解析检索串，返回条件树。
//
// 空串返回 (nil, nil)：表示「没有附加条件」，调用方按无 DSL 处理。
// 语法错误返回 ErrValidation 包装的错误，handler 会转成 400。
func ParseSearchDSL(raw string) (*SearchNode, error) {
	if strings.TrimSpace(raw) == "" {
		return nil, nil
	}
	toks, err := lexSearchDSL(raw)
	if err != nil {
		return nil, err
	}
	if len(toks) == 0 {
		// 输入里只有运算符（例如 "or"）：当作没有条件。
		return nil, nil
	}
	p := &dslParser{toks: toks}
	node, err := p.parseExpr()
	if err != nil {
		return nil, err
	}
	if p.pos < len(p.toks) {
		return nil, fmt.Errorf("%w: 多余的 %q", ErrValidation, p.toks[p.pos].text)
	}
	return node, nil
}

// lexSearchDSL 把查询串切成词法单元。
//
// 引号内的空格与括号都算字面量；括号只在引号外才是分组符。
func lexSearchDSL(raw string) ([]dslToken, error) {
	var toks []dslToken
	var cur strings.Builder
	quoted := false
	flush := func() {
		if cur.Len() == 0 {
			return
		}
		text := cur.String()
		cur.Reset()
		switch text {
		case "OR", "or", "或":
			toks = append(toks, dslToken{kind: dslTokenOr, text: text})
		case "NOT", "not", "非":
			toks = append(toks, dslToken{kind: dslTokenNot, text: text})
		case "AND", "and", "且":
			// 同层默认就是 AND，这个词直接丢掉。
		default:
			toks = append(toks, dslToken{kind: dslTokenWord, text: text})
		}
	}
	for _, r := range raw {
		switch {
		case r == '"' || r == '“' || r == '”':
			quoted = !quoted
			cur.WriteRune(r)
		case !quoted && (r == '(' || r == ')'):
			flush()
			if r == '(' {
				toks = append(toks, dslToken{kind: dslTokenLParen, text: "("})
			} else {
				toks = append(toks, dslToken{kind: dslTokenRParen, text: ")"})
			}
		case !quoted && r == '|':
			// 条 051：竖线 OR。
			// 「预算|费用」这种不带空格的写法要拆成两个词，
			// 所以先把当前词元冲掉，再记下竖线。
			flush()
			toks = append(toks, dslToken{kind: dslTokenPipe, text: "|"})
		case !quoted && (r == ' ' || r == '\t' || r == '\n' || r == '　'):
			flush()
		default:
			cur.WriteRune(r)
		}
	}
	flush()
	if quoted {
		return nil, fmt.Errorf("%w: 引号没有闭合", ErrValidation)
	}
	return trimDanglingOperators(toks), nil
}

// trimDanglingOperators 去掉首尾落单的运算符与连续的 OR。
//
// 「预算 or」这种写法在老语法里是「预算 或（空）」，等价于只搜「预算」。
// 直接报错反而会打断用户的输入，这里保持宽容。
func trimDanglingOperators(toks []dslToken) []dslToken {
	start := 0
	// 开头的 OR 是落单的（没有左操作数），开头的 NOT 不是：它就是取反。
	for start < len(toks) && toks[start].kind == dslTokenOr {
		start++
	}
	end := len(toks)
	for end > start && (toks[end-1].kind == dslTokenOr || toks[end-1].kind == dslTokenNot) {
		end--
	}
	out := make([]dslToken, 0, end-start)
	for i := start; i < end; i++ {
		if toks[i].kind == dslTokenOr && len(out) > 0 && out[len(out)-1].kind == dslTokenOr {
			continue
		}
		out = append(out, toks[i])
	}
	return out
}

// dslParser 是条件树的递归下降解析器。
type dslParser struct {
	toks []dslToken
	pos  int
}

// parseExpr 解析 OR 层：andExpr (OR andExpr)*。
func (p *dslParser) parseExpr() (*SearchNode, error) {
	left, err := p.parseAnd()
	if err != nil {
		return nil, err
	}
	for {
		switch p.peekKind() {
		case dslTokenOr:
			p.pos++
			right, err := p.parseAnd()
			if err != nil {
				return nil, err
			}
			left = &SearchNode{Op: SearchOpOr, Children: []*SearchNode{left, right}}
		case dslTokenPipe:
			// 条 051：竖线 OR。
			// 「预算 | 费用」与「预算 |费用」两种写法都要能解析。
			p.pos++
			right, err := p.parseAnd()
			if err != nil {
				return nil, err
			}
			left = &SearchNode{Op: SearchOpOr, Children: []*SearchNode{left, right}}
		default:
			return left, nil
		}
	}
}

// parseAnd 解析 AND 层：相邻条件之间默认是 AND。
func (p *dslParser) parseAnd() (*SearchNode, error) {
	var items []*SearchNode
	for {
		switch p.peekKind() {
		case dslTokenWord, dslTokenLParen, dslTokenNot:
			n, err := p.parseUnary()
			if err != nil {
				return nil, err
			}
			items = append(items, n)
		default:
			if len(items) == 0 {
				return nil, fmt.Errorf("%w: 条件不完整", ErrValidation)
			}
			if len(items) == 1 {
				return items[0], nil
			}
			return &SearchNode{Op: SearchOpAnd, Children: items}, nil
		}
	}
}

// parseUnary 解析 NOT 前缀。
func (p *dslParser) parseUnary() (*SearchNode, error) {
	if p.peekKind() == dslTokenNot {
		p.pos++
		inner, err := p.parseUnary()
		if err != nil {
			return nil, err
		}
		return &SearchNode{Op: SearchOpNot, Children: []*SearchNode{inner}}, nil
	}
	return p.parsePrimary()
}

// parsePrimary 解析括号分组或单个条件词。
func (p *dslParser) parsePrimary() (*SearchNode, error) {
	if p.peekKind() == dslTokenLParen {
		p.pos++
		inner, err := p.parseExpr()
		if err != nil {
			return nil, err
		}
		if p.peekKind() != dslTokenRParen {
			return nil, fmt.Errorf("%w: 括号没有闭合", ErrValidation)
		}
		p.pos++
		return inner, nil
	}
	if p.peekKind() != dslTokenWord {
		return nil, fmt.Errorf("%w: 缺少检索词", ErrValidation)
	}
	tok := p.toks[p.pos]
	p.pos++
	return searchLeafFromToken(tok.text)
}

// peekKind 看下一个词法单元的类型（到末尾返回 -1）。
func (p *dslParser) peekKind() dslTokenKind {
	if p.pos >= len(p.toks) {
		return -1
	}
	return p.toks[p.pos].kind
}

// searchLeafFromToken 把一个条件词变成叶子节点。
//
// 未知字段名（如 "note:xxx"）整体当普通关键词，避免用户输入被静默丢掉。
func searchLeafFromToken(text string) (*SearchNode, error) {
	raw := strings.TrimSpace(text)
	if raw == "" {
		return nil, fmt.Errorf("%w: 空的检索词", ErrValidation)
	}
	// 旧写法支持在字段名之前加 "-" 表示取反：-tag:财务。
	negate := false
	if strings.HasPrefix(raw, "-") {
		negate = true
		raw = strings.TrimPrefix(raw, "-")
	}
	normalized := strings.ReplaceAll(raw, "：", ":")
	key, val, ok := cutSearchFieldAny(normalized)
	if !ok {
		// 条 051：普通词也支持取反（"-草稿"）。
		// 修复前 negate 标志在这一分支被丢掉了 —— "-草稿" 变成了搜「草稿」，
		// 正好与用户意图相反（用户要的是「排除草稿」）。
		leaf := &SearchNode{Op: SearchOpLeaf, Field: SearchFieldKeyword, Value: unquoteSearchValue(raw)}
		if negate {
			return &SearchNode{Op: SearchOpNot, Children: []*SearchNode{leaf}}, nil
		}
		return leaf, nil
	}
	node := &SearchNode{Op: SearchOpLeaf, Field: SearchField(key), Value: val}
	if negate {
		return &SearchNode{Op: SearchOpNot, Children: []*SearchNode{node}}, nil
	}
	return node, nil
}

// cutSearchFieldAny 拆出「字段:值」。未知字段返回 ok=false。
func cutSearchFieldAny(tok string) (key, val string, ok bool) {
	i := strings.Index(tok, ":")
	if i <= 0 {
		return "", "", false
	}
	key = searchFieldAlias(strings.ToLower(strings.TrimSpace(tok[:i])))
	val = unquoteSearchValue(strings.TrimSpace(tok[i+1:]))
	if val == "" {
		return "", "", false
	}
	switch SearchField(key) {
	case SearchFieldTitle, SearchFieldTag, SearchFieldType,
		SearchFieldAuthor, SearchFieldSpace, SearchFieldFrom, SearchFieldTo,
		SearchFieldActive, SearchFieldFolder:
		return key, val, true
	}
	return "", "", false
}

// searchFieldAlias 把中文字段名映射成英文字段名。
//
// 中文输入「标签：财务」比「tag:财务」省事，两种写法都认。
func searchFieldAlias(key string) string {
	switch key {
	case "标题":
		return string(SearchFieldTitle)
	case "标签":
		return string(SearchFieldTag)
	case "类型":
		return string(SearchFieldType)
	case "作者":
		return string(SearchFieldAuthor)
	case "知识库", "空间":
		return string(SearchFieldSpace)
	case "起始时间", "开始时间", "从":
		return string(SearchFieldFrom)
	case "截止时间", "结束时间", "到":
		return string(SearchFieldTo)
	case "活跃时间", "活跃区间", "活跃":
		return string(SearchFieldActive)
	case "目录", "文件夹":
		return string(SearchFieldFolder)
	}
	return key
}

// unquoteSearchValue 去掉值两端的引号。
func unquoteSearchValue(v string) string {
	v = strings.TrimSpace(v)
	v = strings.Trim(v, "\"“”")
	return strings.TrimSpace(v)
}

// searchDSLTerms 取出条件树里的关键词，用于在正文里定位命中句。
func searchDSLTerms(node *SearchNode) []string {
	var out []string
	var walk func(*SearchNode)
	walk = func(n *SearchNode) {
		if n == nil {
			return
		}
		if n.Op == SearchOpLeaf {
			if n.Field == SearchFieldKeyword || n.Field == SearchFieldTitle {
				if n.Value != "" {
					out = append(out, n.Value)
				}
			}
			return
		}
		for _, child := range n.Children {
			walk(child)
		}
	}
	walk(node)
	return out
}

// searchTypeTargets 把用户写的类型映射成节点类型与画布类型两组值。
//
// 一个用户可见的类型会落到两套存储上：目录树节点类型（kb_nodes.node_type）
// 与文档画布类型（kb_documents.canvas_type），两套都要匹配才算命中。
func searchTypeTargets(value string) (nodeTypes []string, canvasTypes []string) {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "doc", "文档":
		return []string{"doc"}, []string{"doc"}
	case "folder", "文件夹", "目录":
		return []string{"folder"}, nil
	case "canvas", "画布":
		return []string{"canvas"}, nil
	case "sheet", "表格", "多维表格":
		return []string{"sheet"}, []string{"sheet"}
	case "mindmap", "思维导图":
		return []string{"mindmap", "canvas"}, []string{"mindmap"}
	case "note", "笔记":
		return []string{"note"}, nil
	case "attachment", "附件":
		return []string{"attachment"}, nil
	default:
		return nil, nil
	}
}

// searchCompiler 把条件树编译成 SQL 布尔表达式。
type searchCompiler struct {
	svc      *KnowledgeService
	fullText bool
	// forDocs 为真时按 kb_documents 的列编译：散落在目录树之外的文档没有节点行。
	forDocs   bool
	authorIDs map[string][]uuid.UUID
	spaceIDs  map[string][]uuid.UUID
	// projectID 是当前检索的项目。folder: 限定需要它来展开目录子树。
	projectID *uuid.UUID
}

// newSearchCompiler 建一个编译器。
//
// projectID 是当前检索的项目（可为 nil）；folder: 限定需要它来展开目录子树。
func newSearchCompiler(svc *KnowledgeService, fullText, forDocs bool, projectID *uuid.UUID) *searchCompiler {
	return &searchCompiler{
		svc:       svc,
		fullText:  fullText,
		forDocs:   forDocs,
		authorIDs: map[string][]uuid.UUID{},
		spaceIDs:  map[string][]uuid.UUID{},
		projectID: projectID,
	}
}

// compile 把条件树编译成 (SQL 片段, 参数)。
func (c *searchCompiler) compile(node *SearchNode) (string, []any) {
	if node == nil {
		return "", nil
	}
	switch node.Op {
	case SearchOpNot:
		if len(node.Children) == 0 {
			return "", nil
		}
		clause, args := c.compile(node.Children[0])
		if clause == "" {
			return "", nil
		}
		return "NOT (" + clause + ")", args
	case SearchOpAnd, SearchOpOr:
		joiner := " AND "
		if node.Op == SearchOpOr {
			joiner = " OR "
		}
		var parts []string
		var args []any
		for _, child := range node.Children {
			clause, childArgs := c.compile(child)
			if clause == "" {
				continue
			}
			parts = append(parts, clause)
			args = append(args, childArgs...)
		}
		if len(parts) == 0 {
			return "", nil
		}
		if len(parts) == 1 {
			return parts[0], args
		}
		return "(" + strings.Join(parts, joiner) + ")", args
	default:
		return c.compileLeaf(node)
	}
}

// compileLeaf 编译一个叶子条件。
func (c *searchCompiler) compileLeaf(node *SearchNode) (string, []any) {
	switch node.Field {
	case SearchFieldKeyword:
		return c.keywordClause(node.Value)
	case SearchFieldTitle:
		return c.titleClause(node.Value)
	case SearchFieldTag:
		return c.tagClause(node.Value)
	case SearchFieldType:
		return c.typeClause(node.Value)
	case SearchFieldAuthor:
		return c.authorClause(node.Value)
	case SearchFieldSpace:
		return c.spaceClause(node.Value)
	case SearchFieldFolder:
		return c.folderClause(node.Value)
	case SearchFieldFrom:
		// from 兼容两种写法：能当日期解析就是时间下界，否则按老语义当作者。
		if t, ok := parseSearchDate(node.Value); ok {
			return c.rangeClause(t, true)
		}
		return c.authorClause(node.Value)
	case SearchFieldTo:
		if t, ok := parseSearchDate(node.Value); ok {
			return c.rangeClause(t, false)
		}
		return "", nil
	case SearchFieldActive:
		start, end, ok := parseSearchRange(node.Value)
		if !ok {
			// 区间写不合法时不报错，按无此条件处理。
			return "", nil
		}
		return c.activeClause(start, end)
	}
	return "", nil
}

// keywordClause 编译普通关键词：标题/摘要/别名/拼音，全文模式再加正文与评论。
// keywordClause 编译关键词条件。
//
// 条 051：词尾带 '*' 表示前缀匹配（"知*" 命中「知识库」）。
//
// 为什么不走 tsquery：simple 配置不产生前缀词元
// （实测 to_tsquery('simple','知*') → '知'），前缀只能靠 ILIKE 的 LIKE '前缀%'。
func (c *searchCompiler) keywordClause(value string) (string, []any) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	// 条 051：词尾 '*' 是前缀匹配。
	if strings.HasSuffix(value, "*") {
		base := strings.TrimSpace(strings.TrimSuffix(value, "*"))
		if base == "" {
			// 光一个 '*' 没法匹配什么，当成普通词处理。
			return c.keywordClause("*")
		}
		return c.prefixClause(base)
	}
	like := "%" + strings.ToLower(value) + "%"
	if c.forDocs {
		parts := []string{c.svc.ilike("title") + " ?"}
		args := []any{like}
		if c.fullText {
			parts = append(parts, c.svc.ilike("content_text")+" ?")
			args = append(args, like)
		}
		return "(" + strings.Join(parts, " OR ") + ")", args
	}
	parts := []string{
		c.svc.ilike("title") + " ?",
		c.svc.ilike("summary") + " ?",
		c.svc.ilike("alias") + " ?",
		c.svc.ilike("pinyin") + " ?",
	}
	args := []any{like, like, like, like}
	if c.fullText {
		parts = append(parts,
			"document_id IN (SELECT id FROM kb_documents WHERE "+c.svc.ilike("content_text")+" ?)",
			"document_id IN (SELECT doc_id FROM kb_comments WHERE "+c.svc.ilike("content")+" ?)")
		args = append(args, like, like)
	}
	return "(" + strings.Join(parts, " OR ") + ")", args
}

// prefixClause 编译前缀匹配（"知*" 命中「知识库」）。
//
// 条 051。simple 配置的 tsquery 不产生前缀词元
// （实测 to_tsquery('simple','知*') → '知'），所以前缀只能靠 ILIKE 的 LIKE '前缀%'。
//
// 前缀匹配的是「词的开头」，所以匹配串不带前导 %。
// 中文没有词边界，所以这里用「整串以该前缀开头」而不是「任意位置出现」。
func (c *searchCompiler) prefixClause(base string) (string, []any) {
	base = strings.ToLower(strings.TrimSpace(base))
	like := base + "%"
	if c.forDocs {
		parts := []string{c.svc.ilike("title") + " ?"}
		args := []any{like}
		if c.fullText {
			parts = append(parts, c.svc.ilike("content_text")+" ?")
			args = append(args, like)
		}
		return "(" + strings.Join(parts, " OR ") + ")", args
	}
	parts := []string{
		c.svc.ilike("title") + " ?",
		c.svc.ilike("summary") + " ?",
		c.svc.ilike("alias") + " ?",
		c.svc.ilike("pinyin") + " ?",
	}
	args := []any{like, like, like, like}
	if c.fullText {
		parts = append(parts,
			"document_id IN (SELECT id FROM kb_documents WHERE "+c.svc.ilike("content_text")+" ?)",
			"document_id IN (SELECT doc_id FROM kb_comments WHERE "+c.svc.ilike("content")+" ?)")
		args = append(args, like, like)
	}
	return "(" + strings.Join(parts, " OR ") + ")", args
}

// titleClause 编译标题限定。
func (c *searchCompiler) titleClause(value string) (string, []any) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	like := "%" + strings.ToLower(value) + "%"
	return "(" + c.svc.ilike("title") + " ?)", []any{like}
}

// tagClause 编译标签限定。逗号分隔的多个标签表示「任一命中」。
func (c *searchCompiler) tagClause(value string) (string, []any) {
	values := splitSearchList(value)
	if len(values) == 0 {
		return "", nil
	}
	var parts []string
	var args []any
	for _, v := range values {
		like := "%" + strings.ToLower(v) + "%"
		if c.forDocs {
			parts = append(parts, "id IN (SELECT doc_id FROM kb_doc_properties WHERE "+c.svc.ilike("tags")+" ?)")
			args = append(args, like)
			continue
		}
		parts = append(parts, "("+c.svc.ilike("alias")+" ? OR document_id IN (SELECT doc_id FROM kb_doc_properties WHERE "+c.svc.ilike("tags")+" ?))")
		args = append(args, like, like)
	}
	return "(" + strings.Join(parts, " OR ") + ")", args
}

// typeClause 编译类型限定。
func (c *searchCompiler) typeClause(value string) (string, []any) {
	nodeTypes, canvasTypes := searchTypeTargets(value)
	if len(nodeTypes) == 0 && len(canvasTypes) == 0 {
		return "", nil
	}
	if c.forDocs {
		if len(canvasTypes) == 0 {
			return "", nil
		}
		return "(canvas_type IN ?)", []any{canvasTypes}
	}
	var parts []string
	var args []any
	if len(nodeTypes) > 0 {
		parts = append(parts, "node_type IN ?")
		args = append(args, nodeTypes)
	}
	if len(canvasTypes) > 0 {
		parts = append(parts, "document_id IN (SELECT id FROM kb_documents WHERE canvas_type IN ?)")
		args = append(args, canvasTypes)
	}
	return "(" + strings.Join(parts, " OR ") + ")", args
}

// authorClause 编译作者限定。
func (c *searchCompiler) authorClause(value string) (string, []any) {
	ids := c.resolveAuthors(value)
	if len(ids) == 0 {
		// 作者查不到人：直接判空。NOT 包裹时这里变成 NOT (1 = 0)，语义仍然正确。
		return "(1 = 0)", nil
	}
	col := "created_by"
	if c.forDocs {
		col = "owner_user_id"
	}
	return "(" + col + " IN ?)", []any{ids}
}

// spaceClause 编译知识库限定。
func (c *searchCompiler) spaceClause(value string) (string, []any) {
	ids := c.resolveSpaces(value)
	if len(ids) == 0 {
		return "(1 = 0)", nil
	}
	if c.forDocs {
		// 散落文档本身没有 space_id，通过目录节点反查归属。
		return "(id IN (SELECT document_id FROM kb_nodes WHERE space_id IN ?))", []any{ids}
	}
	return "(space_id IN ?)", []any{ids}
}

// folderClause 编译目录限定（条 051）：folder:产品手册。
//
// 语义：匹配该目录及其所有子孙目录里的节点。
// 值可以是目录 id，也可以是目录名（模糊匹配标题）。
//
// 没有项目上下文时无法展开子树，返回恒假（匹配不到）而不是忽略条件 ——
// 忽略会让「限定了目录」却搜出全库内容，比搜不到更糟。
func (c *searchCompiler) folderClause(value string) (string, []any) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", nil
	}
	if c.projectID == nil {
		return "(1 = 0)", nil
	}
	ids := c.resolveFolderIDs(value)
	if len(ids) == 0 {
		return "(1 = 0)", nil
	}
	if c.forDocs {
		// 散落文档没有节点行，只能通过挂在目录里的节点反查。
		return "(id IN (SELECT document_id FROM kb_nodes WHERE id IN ?))", []any{ids}
	}
	return "(id IN ?)", []any{ids}
}

// resolveFolderIDs 把目录名或目录 id 解析成目录 id 列表。
func (c *searchCompiler) resolveFolderIDs(value string) []uuid.UUID {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}
	// 先按 id 解析。
	if id, err := uuid.Parse(trimmed); err == nil {
		return c.svc.folderSubtreeIDs(*c.projectID, id)
	}
	// 再按标题模糊匹配目录名。
	like := "%" + strings.ToLower(trimmed) + "%"
	var rows []model.KnowledgeNode
	if err := c.svc.db.Select("id").Table("kb_nodes").
		Where("project_id = ? AND trashed_at IS NULL AND LOWER(title) LIKE ?", *c.projectID, like).
		Limit(20).Find(&rows).Error; err != nil {
		return nil
	}
	var out []uuid.UUID
	seen := map[uuid.UUID]bool{}
	for _, r := range rows {
		if seen[r.ID] {
			continue
		}
		seen[r.ID] = true
		out = append(out, c.svc.folderSubtreeIDs(*c.projectID, r.ID)...)
	}
	return out
}

// rangeClause 编译时间范围。
func (c *searchCompiler) rangeClause(t time.Time, lower bool) (string, []any) {
	if lower {
		return "(updated_at >= ?)", []any{t}
	}
	return "(updated_at <= ?)", []any{t}
}

// activeClause 编译「活跃区间」：文档在该时间窗内存在过更新即命中。
//
// 为什么不能直接用 updated_at BETWEEN：
// 系统只存「创建时间」与「最后更新时间」，没有逐次编辑历史。
// 一篇 8 个月前创建、2 个月前又被改过的文档，如果只按
// updated_at BETWEEN [4 个月前, 7 个月前] 过滤，会被静默排除 ——
// 但它在「4–7 个月前这段窗口内」确实有过更新，用户本应搜到。
//
// 因此用重叠判定：updated_at >= 下界 AND created_at <= 上界。
// 代价是可能多召回「窗口之前建、窗口之后才第一次改」的文档，
// 这是缺少编辑历史下无法消除的误差，取「宁可多召回」的方向。
func (c *searchCompiler) activeClause(start, end time.Time) (string, []any) {
	return "(updated_at >= ? AND created_at <= ?)", []any{start, end}
}

// resolveAuthors 把作者名解析成用户 ID 列表。
//
// 先精确匹配（显示名 / 邮箱 / 邮箱前缀），匹配不到再退一步做模糊匹配。
func (c *searchCompiler) resolveAuthors(value string) []uuid.UUID {
	key := strings.ToLower(strings.TrimSpace(value))
	if key == "" {
		return nil
	}
	if ids, ok := c.authorIDs[key]; ok {
		return ids
	}
	ids := c.svc.usersByName(value)
	if len(ids) == 0 {
		like := "%" + strings.ToLower(strings.TrimSpace(value)) + "%"
		var rows []model.User
		if err := c.svc.db.Select("id").
			Where("LOWER(display_name) LIKE ? OR LOWER(email) LIKE ?", like, like).
			Limit(20).Find(&rows).Error; err == nil {
			for _, u := range rows {
				ids = append(ids, u.ID)
			}
		}
	}
	c.authorIDs[key] = ids
	return ids
}

// resolveSpaces 把知识库名或 id 解析成知识库 ID 列表。
func (c *searchCompiler) resolveSpaces(value string) []uuid.UUID {
	trimmed := strings.TrimSpace(value)
	key := strings.ToLower(trimmed)
	if key == "" {
		return nil
	}
	if ids, ok := c.spaceIDs[key]; ok {
		return ids
	}
	var ids []uuid.UUID
	if id, err := uuid.Parse(trimmed); err == nil {
		ids = []uuid.UUID{id}
	} else {
		like := "%" + strings.ToLower(trimmed) + "%"
		var rows []model.KnowledgeSpace
		if err := c.svc.db.Select("id").
			Where("LOWER(name) LIKE ?", like).
			Limit(20).Find(&rows).Error; err == nil {
			for _, r := range rows {
				ids = append(ids, r.ID)
			}
		}
	}
	c.spaceIDs[key] = ids
	return ids
}

// splitSearchList 按逗号（半角与全角）拆多值字段。
func splitSearchList(value string) []string {
	parts := strings.FieldsFunc(value, func(r rune) bool {
		return r == ',' || r == '，'
	})
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

// parseSearchRange 解析「活跃区间」的值，格式为 起..止。
//
// 两种写法都认：
//
//	活跃:2026-04-01..2026-07-01
//	活跃:2026-04-01,2026-07-01
//
// 上下界的边界处理与 parseSearchDate 不同：这里下界取当天零点、
// 上界取当天最后一刻（只给到月/年时取该月/年的最后一天）。
// parseSearchDate 是给「单一时间点」用的，它把日期值一律当「当天结束」，
// 拿来做区间下界会把第一天整天漏掉。
func parseSearchRange(value string) (time.Time, time.Time, bool) {
	v := strings.TrimSpace(value)
	if v == "" {
		return time.Time{}, time.Time{}, false
	}
	sep := ".."
	if !strings.Contains(v, sep) {
		sep = ","
	}
	parts := strings.SplitN(v, sep, 2)
	if len(parts) != 2 {
		return time.Time{}, time.Time{}, false
	}
	start, ok := parseSearchRangeBound(parts[0], false)
	if !ok {
		return time.Time{}, time.Time{}, false
	}
	end, ok := parseSearchRangeBound(parts[1], true)
	if !ok {
		return time.Time{}, time.Time{}, false
	}
	if end.Before(start) {
		return time.Time{}, time.Time{}, false
	}
	return start, end, true
}

// parseSearchRangeBound 解析区间的一个端点。
//
// end=true 时把「只给日期」的值补到当天最后一刻，
// 「只给月/年」的值补到该月/年的最后一天。
func parseSearchRangeBound(value string, end bool) (time.Time, bool) {
	v := strings.TrimSpace(value)
	if v == "" {
		return time.Time{}, false
	}
	layouts := []struct {
		layout   string
		dayFirst bool
		dayLast  bool
	}{
		{"2006-01-02", true, true},
		{"2006-01-02 15:04", true, false},
		{"2006-01-02 15:04:05", true, false},
		{"2006-01", true, true},
		{"2006", true, true},
		{time.RFC3339, false, false},
	}
	for _, l := range layouts {
		t, err := time.Parse(l.layout, v)
		if err != nil {
			continue
		}
		if end {
			switch {
			case l.layout == "2006-01":
				// 月末：下个月第一天减一纳秒。
				t = t.AddDate(0, 1, 0).Add(-time.Nanosecond)
			case l.layout == "2006":
				// 年末：次年一月一日减一纳秒。
				t = t.AddDate(1, 0, 0).Add(-time.Nanosecond)
			case l.dayLast:
				t = t.Add(24*time.Hour - time.Nanosecond)
			}
		}
		return t, true
	}
	return time.Time{}, false
}

// parseSearchDate 解析日期类条件值。
//
// 支持 2026-01-01、2026-01、2026、2026-01-01 15:04 与 RFC3339；
// 只给日期时，from 取当天零点，to 取当天最后一刻。
func parseSearchDate(value string) (time.Time, bool) {
	v := strings.TrimSpace(value)
	if v == "" {
		return time.Time{}, false
	}
	layouts := []struct {
		layout string
		endDay bool
	}{
		{"2006-01-02", true},
		{"2006-01-02 15:04", true},
		{"2006-01-02 15:04:05", true},
		{"2006-01", false},
		{"2006", false},
		{time.RFC3339, false},
	}
	for _, l := range layouts {
		t, err := time.Parse(l.layout, v)
		if err != nil {
			continue
		}
		if l.endDay && strings.HasPrefix(l.layout, "2006-01-02") {
			// 到期日按「当天结束」算，否则写 to:2026-01-01 会漏掉当天内容。
			t = t.Add(24*time.Hour - time.Nanosecond)
		}
		return t, true
	}
	return time.Time{}, false
}
