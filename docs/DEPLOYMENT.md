# 本地与生产环境

第一阶段需要 Node.js、Python 3.10+、PostgreSQL 和启用非对称签名密钥的 Supabase Auth。业务数据库与认证数据库独立。项目 URL 和 publishable key 可给浏览器，认证管理密钥仅给 API。

## 生产部署

`compose.deploy.yaml` 把前端、FastAPI、模拟 Worker 和数据库迁移分成独立服务。迁移使用数据库管理角色，API 使用启用行级权限的 `cofate_api` 角色，Worker 使用 `cofate_simulator` 角色。角色创建与授权方式见 [数据库说明](DATABASE.md)。业务数据库与认证库分开配置。

在生产 Supabase 项目的重定向白名单中加入正式站点地址。用项目根目录的 `.env.example` 配置服务器端连接、密钥和模型，并在同一个部署配置文件中填写前端使用的 `VITE_SUPABASE_PUBLISHABLE_KEY`。生产配置文件和本地数据库备份保存在 Git 仓库之外。

```sh
docker compose --env-file /etc/cofate/production.env -f compose.deploy.yaml up -d --build
curl -fsS http://127.0.0.1:8080/health
```

站点默认只在服务器回环地址的 8080 端口监听，可用 `COFATE_HTTP_PORT` 调整。HTTPS 由外层代理提供，应用代理关闭事件流缓冲。切换域名之前，在候选域名检查登录、世界列表、创建世界、事件流和刷新后恢复。正式域名由 DNS 和外层代理切换。

该部署使用浏览器 3D。Unreal Pixel Streaming 需要另配 Windows GPU 渲染主机、信令与访问代理，配置见 [Unreal 工程说明](../COFATE-Unreal/README.md)。

### 独立认证与邀请制

使用 `compose.selfhost.yaml` 可以在同一主机启动独立的 GoTrue 和 PostgreSQL。PostgreSQL 只连接容器内部网络。首次部署时生成配置一次，之后用同一份配置启动，以保留数据库登录和签名密钥。网站仅接收管理员开通的账号。

如果有另一个指向同一服务的 HTTPS 域名，可以在部署配置中将其设为 `VITE_FALLBACK_SITE_URL`，例如 `https://backup.example.com`。登录页会提供备用入口，两个域名均通过各自的 `/auth/v1/` 和 `/api/` 使用同一套账号与世界数据。

登录后的模型调用使用账号加密保存的密钥。已有服务器级 DeepSeek 密钥的安装，在旧版升级时应将其登记给对应的已验证账号，并清理原先的共享环境变量。账号设置中的暂停开关会停止该账号的所有模型请求，世界模拟时钟和日常活动继续推进。

```sh
python deploy/selfhost_config.py https://www.cofate.com /etc/cofate/production.env --port 8080
docker compose --env-file /etc/cofate/production.env -f compose.deploy.yaml -f compose.selfhost.yaml up -d --build
```

外层 HTTPS 代理将网站流量转给同一端口，浏览器请求通过 `/auth/v1` 使用登录和会话接口。管理员请求走容器内部的认证地址。正式配置单独备份，迁移站点时与数据库备份一起保留。

## 本机验收环境

工作台为 http://127.0.0.1:5173 ，邮件收件箱为 http://127.0.0.1:55424 ，API 健康检查为 http://127.0.0.1:8010/health 。可使用独立的测试邮箱地址注册，通过本地收件箱打开验证链接。Mailpit 捕获发往测试地址的全部邮件，仅绑定回环接口。

认证服务使用本地 Supabase Auth v2.199.0、ES256 和独立的认证数据库。业务数据库的数据目录以 `.local/pg-data-path` 为准，应放在有足够空间的磁盘上，供数据文件和 PostgreSQL WAL 一起写入。本机把数据移到 `%LOCALAPPDATA%/COFATE/cofate-business-postgres`，旧的 `.local/business-data` 路径指向新目录。认证数据库保存在 .local/auth/state.ext4。本机配置和密钥位于 Git 忽略路径中。系统代理启用时，为本地服务设置 NO_PROXY=127.0.0.1,localhost。

### 本机服务重启

在仓库根目录运行以下命令。两个认证进程各用一个终端，业务数据库启动后按 README 运行 API 和前端。完整 Windows 重启后的恢复尚待验证。

```powershell
wsl -d docker-desktop -- sh .local/auth/run.sh
```

```powershell
node .local/auth/gateway.cjs
```

```powershell
$pgDataPath = (Get-Content .local/pg-data-path -Raw).Trim()
$pgLogPath = Join-Path (Split-Path -Parent $pgDataPath) 'cofate-postgres.log'
& .local/pg/node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe -D $pgDataPath -l $pgLogPath -o "-p 55438 -h 127.0.0.1" -w start
```

### 复跑本机浏览器测试

保持工作台、API、GoTrue 和 Mailpit 运行，在 frontend 目录执行以下命令。每次运行使用新的随机邮箱，完成后注销账号。

```powershell
$env:BROWSER_CHANNEL = 'msedge'
npx.cmd playwright test
```
