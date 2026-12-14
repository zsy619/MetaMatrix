package base

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

// 清单 078：查询结果缓存。
//
// 为什么需要缓存：
//   - 大表上「筛选 + 排序 + 分组 + 总数」是最贵的查询口径。同一张表的
//     同一个视图会被反复查询（切换标签页、滚回顶部、另一个客户端同时在看）。
//   - 这些查询的**结果只取决于数据本身**，不取决于「谁在看」——除了字段级
//     权限与记录级可见范围会改变返回的列和行。
//
// 安全的核心：**缓存键必须包含身份**。
//
// 只按 (viewId, filterHash, sortHash) 做键会把 A 用户的可见字段发给 B 用户，
// 这就是字段级权限绕过。因此键里必须带：
//   - 空间角色（admin / editor / viewer）——决定字段可见性与记录可见范围；
//   - 用户 ID——决定「按人」粒度的字段策略（HiddenUsers / ReadOnlyUsers）
//     与记录级授权名单（base_record_grants）。
//
// 失效策略：
//   - **写入即失效**（精确）：任何记录 / 字段 / 视图 / 成员的写入都会
//     清掉该表（或该空间）的缓存条目；
//   - **TTL 兜底**（30s）：即便有漏网的写入路径，最长 30 秒后也会自然过期；
//   - **容量上限**：条目数有上限，超出时按插入顺序淘汰最旧的（LRU 近似）。
//
// 为什么不缓存「关键字搜索」的结果：
// 关键字搜索走的是全文扫描 + 窗口计数，代价高但输入组合几乎不重复，
// 命中率低，且每次搜索的 keyword 不同 —— 缓存收益低、内存占用高。
// 同理不缓存带自定义排序的 keyset 深翻页（游标锚点几乎不重复）。

const (
	// QueryCacheTTL 是缓存条目的存活时间（秒）。
	QueryCacheTTL = 30
	// QueryCacheMaxEntries 是缓存条目上限。
	//
	// 取 512：一个空间里活跃的「视图 × 筛选 × 排序」组合通常不超过几十个，
	// 512 足够覆盖，同时把内存占用钉在可预期范围内。
	QueryCacheMaxEntries = 512
)

// queryCacheEntry 是缓存里的一条查询结果。
type queryCacheEntry struct {
	// result 是查询结果本体。
	result *QueryResult
	// expiresAt 是过期时刻。
	expiresAt time.Time
	// seq 是插入序号（用于近似 LRU 淘汰）。
	seq uint64
}

// queryCache 是进程内的查询结果缓存。
//
// 单实例部署：缓存随进程存在，进程重启即清空。
// 多实例部署时各实例各有一份缓存 —— 写入方只会失效自己的那份，
// 所以别的实例最多多展示 30 秒的旧数据（TTL 兜底）。
// 这是刻意的取舍：跨实例失效需要引入 Redis 或数据库通知，
// 而本项目当前不引入新中间件（见 metrics.go 的说明）。
type queryCache struct {
	mu      sync.Mutex
	entries map[string]*queryCacheEntry
	seq     uint64
	// now 可注入，便于测试。
	now func() time.Time
}

func newQueryCache() *queryCache {
	return &queryCache{
		entries: map[string]*queryCacheEntry{},
		now:     time.Now,
	}
}

// get 取一条缓存。命中且未过期时返回结果。
//
// **返回的是副本**：调用方拿到后可以随意改字段，不会污染缓存。
func (c *queryCache) get(key string) (*QueryResult, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.entries[key]
	if !ok {
		return nil, false
	}
	if c.now().After(entry.expiresAt) {
		delete(c.entries, key)
		return nil, false
	}
	return cloneQueryResult(entry.result), true
}

// put 写入一条缓存。容量超限时淘汰最旧的条目。
func (c *queryCache) put(key string, result *QueryResult) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.entries) >= QueryCacheMaxEntries {
		c.evictOldestLocked()
	}
	c.seq++
	c.entries[key] = &queryCacheEntry{
		result:    result,
		expiresAt: c.now().Add(QueryCacheTTL * time.Second),
		seq:       c.seq,
	}
}

// evictOldestLocked 淘汰序号最小（最早写入）的一条。调用方必须持有锁。
func (c *queryCache) evictOldestLocked() {
	oldestKey := ""
	var oldestSeq uint64
	first := true
	for k, v := range c.entries {
		if first || v.seq < oldestSeq {
			oldestKey = k
			oldestSeq = v.seq
			first = false
		}
	}
	if oldestKey != "" {
		delete(c.entries, oldestKey)
	}
}

// invalidateTable 清掉某张表的全部缓存条目。
//
// 表级失效的理由：一次写入可能改变**任何**筛选 / 排序 / 分组下的结果
// （新增一条记录会改变 total、改变排序位次、可能命中某个筛选条件），
// 精确到「哪些组合受影响」需要重放所有过滤逻辑，成本高于直接清空。
// 表级清空的代价是「这张表的缓存全没了」，但下一次查询会重新填充 ——
// 对写多读少的场景这笔账划算。
func (c *queryCache) invalidateTable(tableID uuid.UUID) {
	c.invalidateWhere(func(key string) bool {
		return strings.Contains(key, "|t:"+tableID.String())
	})
}

// invalidateProject 清掉某个空间（项目）的全部缓存条目。
//
// 用于成员 / 角色变更：一个人的角色变了，他能看到的字段与记录就变了。
// 其余人的可见性也可能变（比如有人被移出空间），所以按空间整体失效。
func (c *queryCache) invalidateProject(projectID uuid.UUID) {
	c.invalidateWhere(func(key string) bool {
		return strings.Contains(key, "|p:"+projectID.String())
	})
}

// invalidateWhere 按谓词清除条目。
func (c *queryCache) invalidateWhere(pred func(string) bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for k := range c.entries {
		if pred(k) {
			delete(c.entries, k)
		}
	}
}

// purge 清空全部缓存（维护任务用）。
func (c *queryCache) purge() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.entries = map[string]*queryCacheEntry{}
}

// size 返回当前条目数（测试与指标用）。
func (c *queryCache) size() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.entries)
}

// queryCacheKey 拼出缓存键。
//
// 格式：`|p:<projectId>|t:<tableId>|u:<userId>|r:<role>|<queryHash>`
//
// 各段的作用：
//   - p / t：项目与表（表级失效按 t 匹配，空间级失效按 p 匹配）；
//   - u / r：用户与角色（**权限边界**，防止把 A 的可见列发给 B）；
//   - queryHash：筛选 / 排序 / 分组 / 关键字 / 游标的摘要。
//
// **注意**：游标（cursor）也参与哈希 —— 翻页的结果集不同，不能共用一条缓存。
func queryCacheKey(projectID, tableID, userID uuid.UUID, role string, req QueryRequest) string {
	return "|p:" + projectID.String() +
		"|t:" + tableID.String() +
		"|u:" + userID.String() +
		"|r:" + role +
		"|" + hashQueryRequest(req)
}

// hashQueryRequest 对查询条件求摘要。
//
// 用 JSON 序列化后取 SHA-256：结构稳定（Go 的 map 序列化按 key 排序），
// 不同条件组合几乎不可能碰撞。
func hashQueryRequest(req QueryRequest) string {
	payload := struct {
		Filters  FilterGroup `json:"f"`
		Sorts    []SortRule   `json:"s"`
		Groups   []GroupRule  `json:"g"`
		PageSize int          `json:"p"`
		Cursor   string       `json:"c"`
		Keyword  string       `json:"k"`
		ViewID   string       `json:"v"`
	}{
		Filters:  req.Filters,
		Sorts:    req.Sorts,
		Groups:   req.Groups,
		PageSize: req.PageSize,
		Cursor:   req.Cursor,
		Keyword:  req.Keyword,
		ViewID:   req.ViewID,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		// 序列化失败（理论上不会发生）：退化成「不可缓存」。
		return "uncacheable"
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

// shouldCacheQuery 判断这次查询是否值得缓存。
func shouldCacheQuery(req QueryRequest) bool {
	// 关键字搜索：输入组合几乎不重复，命中率低、收益低，不缓存。
	if strings.TrimSpace(req.Keyword) != "" {
		return false
	}
	// 带游标的翻页：锚点唯一，缓存几乎不会二次命中。
	if strings.TrimSpace(req.Cursor) != "" {
		return false
	}
	return true
}

// queryCacheEnabled 读取 BASE_QUERY_CACHE 开关。
//
// 取值：
//   - "" / "on" / "1" / "true" —— 启用（默认）。
//   - "off" / "0" / "false" —— 关闭。
//
// 用途：A/B 对照与故障排查 —— 关掉缓存后如果行为变了，
// 说明问题出在缓存这一层。压测基线也靠它拿到「无缓存」对照数据。
var queryCacheEnabled = sync.OnceValue(func() bool {
	return !queryCacheDisabledBy(os.Getenv("BASE_QUERY_CACHE"))
})

// queryCacheDisabledBy 判断一个开关取值是否表示「关闭缓存」。
func queryCacheDisabledBy(raw string) bool {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "off", "0", "false", "no":
		return true
	default:
		return false
	}
}

// cloneQueryResult 复制一份结果，避免调用方改到缓存里的对象。
//
// 为什么要复制：QueryResult 里 Records 是切片，调用方（或后续代码）如果
// 原地修改，会把缓存污染成「下一次返回脏数据」。
func cloneQueryResult(src *QueryResult) *QueryResult {
	if src == nil {
		return nil
	}
	out := *src
	if src.Records != nil {
		out.Records = make([]RecordRow, len(src.Records))
		for i, row := range src.Records {
			cp := row
			if row.Fields != nil {
				cp.Fields = make(map[string]any, len(row.Fields))
				for k, v := range row.Fields {
					cp.Fields[k] = v
				}
			}
			if row.ConditionalHidden != nil {
				cp.ConditionalHidden = make([]string, len(row.ConditionalHidden))
				copy(cp.ConditionalHidden, row.ConditionalHidden)
			}
			out.Records[i] = cp
		}
	}
	if src.Fields != nil {
		out.Fields = make([]FieldMeta, len(src.Fields))
		copy(out.Fields, src.Fields)
	}
	if src.ComputedFields != nil {
		out.ComputedFields = make([]string, len(src.ComputedFields))
		copy(out.ComputedFields, src.ComputedFields)
	}
	return &out
}
