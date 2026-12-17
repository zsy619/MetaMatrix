# 检索评测（RAG eval）

给知识库检索加一道**可复跑的回归门禁**：固定一批「查询 → 期望文档」样本，跑真实检索接口，
算命中率 / MRR / precision / recall / 降级率，低于阈值即失败（退出码 1）。

## 为什么不是「跑一遍看看」

- 检索排序改动（分词语义、DSL 权重、摘要回退）很容易「看起来还能用」，但 top-3 掉到 top-8 用户就找不到。
- 有了固定夹具，改动前后各跑一次，指标掉了就是回归，不用凭印象争论。
- 夹具从**真实正文/标题**生成，不是手写假数据；模板/占位文档（无标题、测试、副本）会被跳过。

## 四步用法

```bash
cd pros/web

# 1) 生成夹具（只读数据库；默认取本地 5433）
node scripts/rag-eval/gen-fixtures.mjs --limit 20 --title-limit 30

# 2) 采集真实结果（需要你自己的登录 token，脚本不会绕过登录）
MM_TOKEN="<浏览器里登录后的 Bearer token>" \
MM_PROJECT_ID="<空间所属项目 id>" \
node scripts/rag-eval/collect.mjs

# 3) 打分 + 阈值判定
node scripts/rag-eval/run.mjs

# 4) 指标函数自身回归
node --test scripts/rag-eval/metrics.test.mjs
```

也可以直接用 npm 脚本：`npm run rag:fixtures` / `rag:collect` / `rag:eval` / `test:rag-eval`。

## 夹具格式

```json
{
  "meta": { "k": 5, "thresholds": { "hitRate": 0.8, "mrr": 0.55, "precision": 0.4, "degradedRate": 0.2 } },
  "cases": [
    { "id": "title-001", "type": "title", "query": "API 接口设计",
      "expected": [{ "nodeId": "…", "documentId": "…", "title": "API 接口设计" }] }
  ]
}
```

- `title` 型：唯一标题当查询。同名标题（如多篇「会议纪要」）会跳过，否则命中哪篇都算对，指标失真。
- `body` 型：正文里一段真实中文片段（去标点、取最长句中间 12 字）。测的是正文召回，不是标题匹配。
- `expected` 支持多条，`recall@k` 会按覆盖比例算；单条时 recall 与 hit 等价。

## 指标口径

| 指标 | 含义 | 方向 |
|---|---|---|
| `hitRate` (hit@k) | 前 k 条里出现期望文档的用例占比 | 越大越好 |
| `MRR` | 首个正确结果名次的倒数均值（第 1 名=1，第 3 名≈0.33） | 越大越好 |
| `precision@k` | 前 k 条中正确条数 / 实际返回条数 | 越大越好 |
| `recall@k` | 前 k 条覆盖的期望项比例（多期望时用） | 越大越好 |
| `degradedRate` | 返回结果里 `degraded=true` 的比例（检索超时降级） | 越小越好 |

阈值写在夹具 `meta.thresholds`，也可用 `--thresholds '{"hitRate":0.85}'` 临时覆盖。

## 注意

- `results.json` 是环境相关产物，不进仓库（已在 `.gitignore`）。
- 本工具**不做**语义改写、不调用模型；它只测现有引擎，不制造「假提升」。
- 真要做 rerank / 查询改写，先用本工具记录基线，再改代码，再对比同一批夹具。
