# 生产发布通道（本地脚本 / GitHub Actions）

## 一、两条通道

| 通道 | 入口 | 何时用 |
| --- | --- | --- |
| 本地脚本 | `bash scripts/deploy-prod.sh`（`--skip-build` 用已有产物） | 本机出口 IP 能 SSH 到生产机 |
| CI 工作流 | `.github/workflows/deploy-prod.yml`（手动触发） | 本机被机房按出口 IP 封禁时 |

两条通道做的是同一件事，行为一致：

1. 前端：rsync 到 `/home/metamatrix/web.new/`，再原子换目录，旧目录留 `web.bak.<时间戳>` 备份；
2. 后端：`metamatrix-api.new` 上传后备份成 `metamatrix-api.bak.<时间戳>`，替换并 `./api.sh restart`；
3. 验证：**在服务器内**用 `curl --resolve <host>:443:127.0.0.1` 检查站点 `/api/health` 与首页 bundle
   （公网 443 曾被云侧阻断，本机 curl 会误报；域名未解析 / 无证书时脚本只警告，不判失败）。

不触碰服务器上的数据库与数据文件。

## 〇·域名口径（2026-12-16 起，只认 .online）

**唯一生产域名：`yy24365.online`。`.com` 已下线，不再维护。**

- 保留站点：`https://metamatrix.yy24365.online`（Web 入口 + `/api` 同域反代）、
  `https://metamatrix.api.yy24365.online`（同域 API）。
- 已下线：`metamatrix.yy24365.com`、`metamatrix.api.yy24365.com`
  （Caddy 站点块已删除，备份 `Caddyfile.bak.20260716-domain`；
  部署脚本 `DEPLOY_SITE_HOSTS` 默认值已移除 `.com`；
  `scripts/ensure-metamatrix-caddy.sh` 只校验两个 `.online` 站点；
  后端 `.env` 的 `CORS_ORIGINS` 已去掉 `.com`）。
- 前端默认 API 基址：`pros/build.sh` 的 `WEB_API_BASE` 改为
  `https://metamatrix.api.yy24365.online`；生产实际仍走同域 `/api`（`VITE_API_BASE=/api`）。
- 后续新增站点、证书、监控、第三方回调一律只加 `.online`。

## 一·补、域名与拓扑（2026-12-06 20:06 起）

- **Web 与 API 同域**：主域 `https://metamatrix.api.yy24365.online`，
  站点根路径给前端 SPA，`/api/*` 剥掉前缀后反代到 `127.0.0.1:3000`。
  前端产物以 `VITE_API_BASE=/api` 构建（`scripts/build-release.sh` 已固定），
  因此 **API 的实际基址是 `<站点>/api`**，不再需要跨域，也不再依赖独立的 API 域。
- 兼容别名（同一条 Caddy 站点块）：`metamatrix.yy24365.online`。
  `.com` 两个域名已于 2026-12-16 下线（见「〇·域名口径」）。
- Caddy 站点块（`/home/cms/cmd/caddy/Caddyfile`，改动前已备份 `Caddyfile.bak.<时间戳>`）：

  ```caddy
  # 当前形态（2026-12-16 起，只保留 .online 两个站点）
  https://metamatrix.api.yy24365.online {
  	encode zstd gzip
  	root * /home/metamatrix/web

  	handle_path /api/* {
  		reverse_proxy 127.0.0.1:3000
  	}

  	handle {
  		try_files {path} /index.html
  		file_server
  	}
  }

  https://metamatrix.yy24365.online {
  	encode zstd gzip
  	root * /home/metamatrix/web

  	handle_path /api/* {
  		reverse_proxy 127.0.0.1:3000
  	}

  	handle {
  		try_files {path} /index.html
  		file_server
  	}
  }
  ```

- 部署脚本域名可通过 `DEPLOY_SITE_HOSTS` 覆盖，默认
  `metamatrix.api.yy24365.online metamatrix.yy24365.online`（只保留 `.online`）。
- **证书已就绪**：`metamatrix.api.yy24365.online` 与 `metamatrix.yy24365.online` 的
  Let's Encrypt 正式证书已在 `2026-12-06 19:09` 签发（有效期至 `2027-03-06`，
  存于 `/root/.local/share/caddy/certificates/acme-v02.api.letsencrypt.org-directory/`）。
- **当前阻塞**：公共 DNS 现在查不到这两个域名（8.8.8.8 / 223.5.5.5 实测 `Status 3` NXDOMAIN，
  服务器本机 `gethostbyname` 也失败），因此**外部浏览器还打不开 `.online`**；
  服务器内 `--resolve …:127.0.0.1` 全部 200（`/`、`/api/health`、bundle、SPA 深链都正常）。
  需要在域名服务商处把 `metamatrix.api.yy24365.online`（建议连同 `metamatrix.yy24365.online`）
  的 A 记录指向 `101.132.237.173`；解析生效后无需再动 Caddy，证书已在位。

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
   - `curl -fsS https://metamatrix.api.yy24365.online/api/health` 返回 200；
   - `curl -fsS https://metamatrix.yy24365.online/ | grep -o 'assets/index-[A-Za-z0-9_-]*\.js'` 的文件名与构建产物一致。

## 五、风险

- 工作流用 root 账号部署，**权限很大**：建议给 `production` environment 加审批人，并优先改用只读部署账号 + 提权脚本；
- `PROD_SSH_KNOWN_HOSTS` 不填时用 `ssh-keyscan`，理论上可被中间人替换；
- 部署只替换前端目录与后端二进制，**不回滚数据库**；若本次发布带 schema 变更，必须先在本地演练（`scripts/migrate-drill.test.sh`）；
- 旧目录/旧二进制备份保留在服务器上，需要手工清理。

## 六、生产站点拓扑（2026-12-07 调整）

Caddy 配置在服务器 `/home/cms/cmd/caddy/Caddyfile`（`admin off`，改完需 `killall caddy` +
`nohup ./caddy run` 重启；改动前务必备份 Caddyfile）。

两个站点现在都是「Web + API 同域」，前端产物以 `VITE_API_BASE=/api` 构建，
因此 Caddy 只需把 `/api/*` 剥掉前缀后反代到后端（后端路由本身不带 `/api` 前缀）：

- `https://metamatrix.api.yy24365.online`（**主域：用户指定的 Web 入口**）
- `https://metamatrix.yy24365.online`

`.com` 两个站点已下线（2026-12-16），Caddyfile 中对应站点块已删除。

每个站点的写法（其余为 SPA 静态托管）：

```
https://metamatrix.api.yy24365.online {
	root * /home/metamatrix/web
	encode zstd gzip
	handle_path /api/* {
		reverse_proxy http://[::1]:3000
	}
	handle {
		try_files {path} /index.html
		file_server
	}
}
```

验证（**在服务器内直连**，公网 443 可能被云侧入方向规则阻断，本机 curl 会误报）：

```bash
for h in metamatrix.api.yy24365.online metamatrix.yy24365.online; do
  echo "$h web=$(curl -s -o /dev/null -w '%{http_code}' --resolve $h:443:127.0.0.1 https://$h/)" \
       "api=$(curl -s -o /dev/null -w '%{http_code}' --resolve $h:443:127.0.0.1 https://$h/api/health)"
done
```

注意：主域改造前 `metamatrix.api.yy24365.online` 只反代 API，访问根路径会 404，
`scripts/deploy-prod.sh` 的站点校验也会把它标为不通过；改造后四域名均为 `web=200 api=200`。

## 七、同域配置保证脚本（幂等）

`scripts/ensure-metamatrix-caddy.sh` 用来把四个站点统一改成「静态前端 + `/api/*` 剥前缀反代后端」，
并在改完后 `caddy validate` → 重启 Caddy → 在服务器内验证。服务器上执行：

```bash
bash scripts/ensure-metamatrix-caddy.sh            # 检查 + 修复 + 重启 + 验证
bash scripts/ensure-metamatrix-caddy.sh --check    # 只检查，不改
```

脚本要点：

- 只在缺失 `handle_path /api/*` 时重写站点块，**幂等**，可重复执行；
- 服务器是 Python 3.6，脚本内不能出现 `re.Pattern` 等 3.7+ 注解；
- 重启用 `setsid` 让 Caddy 脱离脚本进程组，否则脚本会一直等 Caddy 退出；
- 验证会同时看状态码与 `Content-Type`：`/api/health` 必须是 `application/json`。

## 八、为什么必须看 Content-Type（真实事故）

`https://metamatrix.yy24365.online/api/auth/captcha` 曾返回 **HTML**（200 但 Content-Type 是 text/html）：
该站点块只有静态托管，`/api/*` 被 `try_files` 回退成 `/index.html`，
前端把 HTML 当验证码 JSON 解析 → 登录页报「服务端异常」。

**只看状态码会被骗**：SPA 回退同样返回 200。此后
`scripts/deploy-prod.sh` 的站点校验已改为「状态码 + Content-Type 必须是 JSON」双条件。
