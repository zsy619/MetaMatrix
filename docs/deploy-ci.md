# 生产发布通道（本地脚本 / GitHub Actions）

## 一、两条通道

| 通道 | 入口 | 何时用 |
| --- | --- | --- |
| 本地脚本 | `bash scripts/deploy-prod.sh`（`--skip-build` 用已有产物） | 本机出口 IP 能 SSH 到生产机 |
| CI 工作流 | `.github/workflows/deploy-prod.yml`（手动触发） | 本机被机房按出口 IP 封禁时 |

两条通道做的是同一件事，行为一致：

1. 前端：rsync 到 `/home/metamatrix/web.new/`，再原子换目录，旧目录留 `web.bak.<时间戳>` 备份；
2. 后端：`metamatrix-api.new` 上传后备份成 `metamatrix-api.bak.<时间戳>`，替换并 `./api.sh restart`；
3. 验证：`https://metamatrix.api.yy24365.com/health` 返回 200，首页引用的 bundle 与本次构建一致。

不触碰服务器上的数据库与数据文件。

## 二、当前的网络现实（2026-12-06 实测，12:12 更新）

本机出口 IP `203.10.98.186` 到生产机 `101.132.237.173`：

- TCP 22 能连上，但**收不到 SSH banner**（`kex_exchange_identification: Connection closed by remote host`），
  重试 6 次、直连 / Clash 隧道 / 各节点出口都一样；
- TCP 443 同样在 TLS ClientHello 之后被断开（`unexpected eof while reading`）；
- **只有 80 通**，能拿到 Caddy 的 `308` 跳转。

判断：机房或云厂商按出口 IP 拦了 22 / 443，**不是**代码或凭据问题。

12:12 的最新实测（本地脚本发布成功时）说明**拦截是分端口、且会自行恢复**：

- 22 端口：一段时间内 TCP 连上但收不到 SSH banner（`kex_exchange_identification`），
  随后**自行恢复**，`ssh root@101.132.237.173` 直接可用；用 `nc` / 原始 socket
  握手能拿到 `SSH-2.0-OpenSSH_7.4` banner，但 OpenSSH 客户端会被提前断开；
- 443 端口：**仍然不通**（本机直连、Clash 代理、第三方探测、GitHub runner 均失败，
  TLS 握手读到 0 字节），但服务器本机 `curl --resolve …:127.0.0.1` 返回 200，
  证书 `CN=metamatrix.yy24365.com` 校验正常，`ss -ltnp` 显示 Caddy 正常监听 80/443，
  iptables INPUT 为 ACCEPT；
- 80 端口：外部正常（308 跳转 HTTPS）。

因此判断：**443 的外部阻断在云侧（安全组 / 网络 ACL / 机房清洗），与本仓库代码无关**，
需要在云控制台核对 443 入方向规则。需要时可用 `ssh` 登录后在服务器本机自检：

```bash
curl -sk --resolve metamatrix.yy24365.com:443:127.0.0.1 https://metamatrix.yy24365.com/ | head -3
```

CI 通道（GitHub runner）当时也因 22 端口被拦而失败在预检步骤；
同一时间本地脚本通道恢复可用，所以**优先用本地脚本，CI 作为备选**。

## 三、CI 通道需要的仓库 Secrets

在仓库 `Settings → Secrets and variables → Actions → New repository secret` 添加：

| Secret | 必需 | 说明 |
| --- | --- | --- |
| `PROD_SSH_PASSWORD` | 二选一 | 生产机 root 密码（与 `pros/output/.vscode/sftp.json` 里的口令一致） |
| `PROD_SSH_PRIVATE_KEY` | 二选一 | 部署私钥全文（含 `-----BEGIN OPENSSH PRIVATE KEY-----`）；服务器 `authorized_keys` 需放公钥 |
| `PROD_SSH_KNOWN_HOSTS` | 否 | 生产机的 host key 行（如 `ssh-ed25519 AAAAC3... 101.132.237.173`）。不填则回退 `ssh-keyscan`（ susceptible to MITM，CI 里建议填） |
| `PROD_SSH_HOST` | 否 | 默认 `101.132.237.173` |
| `PROD_SSH_USER` | 否 | 默认 `root` |
| `PROD_REMOTE_ROOT` | 否 | 默认 `/home/metamatrix` |

2026-12-06 已通过 `gh secret set` 配好 `PROD_SSH_PRIVATE_KEY`（本机 `~/.ssh/id_ed25519`）、
`PROD_SSH_PASSWORD`、`PROD_SSH_KNOWN_HOSTS` 三个 Secret，
`gh secret list --repo zsy619/MetaMatrix` 可复核。

用 CLI 设置示例：

```bash
gh secret set PROD_SSH_PASSWORD --repo zsy619/MetaMatrix
gh secret set PROD_SSH_KNOWN_HOSTS --repo zsy619/MetaMatrix
```

密码不会进仓库，也不会写进工作流文件；工作流把它落到 runner 上的 `~/.ssh/passwd`（600），
用 `sshpass -f` 读取，**不进 `GITHUB_ENV`**（避免密钥落进环境快照）。

## 四、触发与验证

1. 推 `main` 后到 Actions → `deploy-prod` → `Run workflow`（手动触发，不自动发布）；
2. 工作流 `environment: production`，可在仓库设置里加审批人；
3. 成功后核对：
   - `curl -fsS https://metamatrix.api.yy24365.com/health` 返回 200；
   - `curl -fsS https://metamatrix.yy24365.com/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.js'` 的文件名与构建产物一致。

## 五、风险

- 工作流用 root 账号部署，**权限很大**：建议给 `production` environment 加审批人，并优先改用只读部署账号 + 提权脚本；
- `PROD_SSH_KNOWN_HOSTS` 不填时用 `ssh-keyscan`，理论上可被中间人替换；
- 部署只替换前端目录与后端二进制，**不回滚数据库**；若本次发布带 schema 变更，必须先在本地演练（`scripts/migrate-drill.test.sh`）；
- 旧目录/旧二进制备份保留在服务器上，需要手工清理。
