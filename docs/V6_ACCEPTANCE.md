# COFATE V6 实施与验收

2026-12-04 在本机 Windows、PostgreSQL、GoTrue、FastAPI、独立 Python Worker 和 Microsoft Edge 上运行。工作台入口为 [localhost:5173](http://localhost:5173)。从「现实推演中心」输入现实情况，从「我的世界」进入宿舍或办公室，从「模拟录像」回看已保存的世界。

## 升级前的实际缺口

原项目已使用 React、Vite、Three.js、React Three Fiber、GLTFLoader 和骨骼动画。世界卡片已进入独立路由，WorldRoom 实际挂载 WorldCanvas、场景与人物渲染器。原有宿舍、四个 GLB 人物、DOM 中文气泡、账号、数据库与独立 Worker 均已可运行。V6 的改动基于这些入口。

| 检查范围 | 升级前的缺口 | 当前实现 |
|---|---|---|
| 时间 | 行走持续时间重复计入倍率，对话退避按现实秒，事件栏混用服务器时间 | PostgreSQL 锚点、模拟时间戳、虚拟时间调度、带版本的前端时钟 |
| 录像 | 能恢复最新状态，缺少多时刻状态、事件游标、回放和分支 | 持久化首帧、周期全帧、状态差异、物理轨迹、分支、视频导出 |
| 模型 | 服务端共享的 DeepSeek 配置 | 账号密钥保险库、世界和任务路由、自定义兼容端点、使用明细 |
| 世界生成 | 手动填写宿舍数据 | 自然语言编译、Schema 校验、可编辑预览、角色实例化、来源标注、编译与编辑历史 |
| 空间与动作 | 宿舍专用路线，缺少跨场景动态避让 | 可导航平面、家具停靠、30 Hz 扫掠碰撞、避让与脚部 IK |
| 推演和资源 | 缺少可计算的多情景比较和足量可运行的模板 | 24 个场景、24 个人物预设、私人资源库、数值实验与历史对照 |

## 架构与文件索引

| 流程 | 实际代码 |
|---|---|
| 鉴权、建世界、开关与实时状态流 | `backend/main.py`、`world_api.py`、`clock.py`、`simulation.py`、`worker.py` |
| 密钥、供应商、模型用量、复杂任务 | `backend/gateway.py`、`model_api.py`、`routed_tasks.py`、`deepseek.py`、`reasoning.py` |
| 校验、编译、资产绑定、运行、自主生活 | `backend/scenarios.py`、`catalog.py`、`scene_runtime.py`、`living_world.py`、`daily.py`、`social.py`、`interactions.py`、`physics_v6.py` |
| 录像与计算 | `backend/replay.py`、`forecast.py`、`library.py` |
| 浏览器工作台与世界 | `frontend/src/workspace.tsx`、`v6.css`、`world/WorldRoom.tsx`、`WorldCanvas.tsx`、`FootContact.ts`、`clock.ts`、`Dialogue.tsx`、`VoiceLine.tsx` |
| 工作台各入口 | `frontend/src/world/` 内的 `Projects.tsx`、`Models.tsx`、`AssetLibrary.tsx`、`assetRegistry.ts`、`Labs.tsx`、`Experiments.tsx`、`Replay.tsx`、`ReplayExport.tsx`、`ForecastReport.tsx` |
| 资产构建和授权 | `scripts/build_v6_assets.mjs`、`v6_catalog.mjs`、`v6_furnishings.mjs`、`frontend/public/assets/v6/` 的注册表、GLB、缩略图与导航；[清单](V6_ASSETS.md)及[原始授权](THREEJS_ASSETS.md) |
| 部署 | `.env.example`、`requirements.txt`、`compose.worker.yaml`、`deploy/worker.Dockerfile`、`.dockerignore` |
| 验收入口 | `tests/test_*v6*.py`、`frontend/tests/`、`scripts/check_v6_assets.mjs`、`check_v6_clock_motion.mjs`、`check_foot_contact.mjs` |

API、Worker 共用业务数据库。Worker 锁定一个到期世界执行日常生活，另行领取有租期的推理任务。返回的行为经过格式、目标、当前对话和计划版本检查。浏览器接收经过鉴权的 SSE 和动作数据，自由操作摄像机。回放通过只读接口装载存档。实时位置可使用服务端在相同障碍和人物上计算的短程路径预览，预览独立于已发生的动作与录像。

### 数据迁移

当前数据库已应用至 `0007_scenario_revisions`。保留原账号表、身份关联、世界 ID、成员权限及宿舍状态。场景角色、变量、假设、记忆、关系和动作按版本保存为 JSONB，方便恢复当时的完整实例。

| Alembic 迁移 | 内容 |
|---|---|
| 0003_recording | 帧和差异、事件序号、分支父世界与分支时刻，既有世界保存起始基线 |
| 0004_models | 私有模型配置和密文、任务路由、调用用量明细 |
| 0005_projects | 原始情况描述、ScenarioSpec、数值实验结果、私有资产副本 |
| 0006_replay_cursor | 事件与状态帧的精确关联、模拟子步的时间戳、录像常见密钥和邮箱脱敏 |
| 0007_scenario_revisions | 保存编译稿与每次有变化的已验证编辑；既有方案标为升级时的基线 |

## 模型配置和本地运行

在「账号设置 → AI 模型配置」填写供应商、Base URL、模型、API Key、超时、温度和最大 Token。连接测试会真实请求该供应商。每项任务可选账号默认模型或某个世界专用模型。可轮换和删除 Key。「使用情况」展示请求 ID、延迟、用量和状态。配置每百万 Token 的输入、输出美元单价且供应商返回用量时才计算费用。

部署者需为 API 和 Worker 配置同一个 `COFATE_VAULT_KEY`。可使用 `cryptography.fernet.Fernet.generate_key()` 在部署环境生成并安全备份。前端只持有 Supabase 公开配置。自定义 HTTPS Base URL 以兼容 `/chat/completions` 的服务为目标。本地模型可由部署者用 `COFATE_LOCAL_MODEL_ORIGINS` 登记精确 Base URL。项目兼容已有服务端 `DEEPSEEK_API_KEY` 和 `DEEPSEEK_MODEL`。新安装可只用账号自己的配置。

按 [README](../README.md) 初始化数据库与前端。API 需要 `DATABASE_URL`、认证配置、`WORKER_DATABASE_URL` 和保险库密钥，后两者用于路由和独立写入用量。升级已有实例先备份数据与保险库密钥，然后执行以下命令。

```powershell
.\.venv\Scripts\python -m alembic upgrade head
.\.venv\Scripts\python -m alembic current
.\.venv\Scripts\python -m uvicorn backend.main:app --port 8010
```

另起终端运行 `.\.venv\Scripts\python -m backend.worker`。前端在 frontend 目录运行 `npm.cmd ci` 和 `npm.cmd run dev`。本机 GoTrue、收件箱与数据库的重启入口见[部署说明](DEPLOYMENT.md)。在云服务器可用 `docker compose -f compose.worker.yaml up -d --build` 运行带重启策略的 Worker，连接同一个已迁移数据库。生产入口还需要 HTTPS、SPA 路由回退、静态 GLB 文件、Supabase 的登录回调地址和 SSE 反向代理；本次未开通公网主机。

最终后端全套测试 51 项通过，1 项显式启用的 30 分钟旧版长测跳过；共用时 41.07 秒。Edge 的 5 项端到端测试全部通过，用时 56.6 秒。生产构建通过 TypeScript 检查并转换 663 个模块，包含一个约 995 kB（gzip 约 268 kB）的三维加载分块。

## 验收项目

| 编号 | 实际验证与边界 |
|---|---|
| 1–4 供应商配置与连接 | DeepSeek 使用真实凭据请求成功；还用临时独立 HTTP 服务逐字节验证 OpenAI 兼容的自定义路径、鉴权、SSE 分片、用量尾包与 401 失败。未使用另一家付费供应商的凭据。 |
| 5–7 路由和用量 | 账号/世界/任务分配、密文、轮换、删除、其他租户拒绝和用量查询均有集成测试。兼容协议样本 7 个 Token，使用明确输入输出单价算出 0.000009 美元。 |
| 8–14 描述生成与编辑 | 真实 DeepSeek 将 20 人软件公司的中文描述编译为方案；校验人数、场景容量、角色引用、资产和变量，编译稿与编辑稿分别保存。Edge 进入办公场景并确认 20 名 GLB 人物挂载；测试也实际修改变量、运行数值实验、重开同一世界。 |
| 15–18 四档倍率 | 同时启用四个世界，逐个测量开始和结束，等待约 10 秒真实时间，结果见下表。 |
| 19–24 跨模块同步 | 页面时钟及事件读同一模拟时间；需求、日程、冷却、动作和物理按模拟秒推进，慢模型在独立线程执行。真实 Edge 动画与 Worker 交谈分别验证。不同倍率下供应商延迟仍以现实毫秒计。 |
| 25–26 暂停与切速 | 集成测试连续切换 1→30→60→5→1，验证控制事件顺序、事件 ID 唯一、暂停冻结和恢复。 |
| 27–29 创建与事件记录 | 记录原文、已验证编译与编辑稿、人物、关系、场景、决策、行动和状态差异。模拟时间和实际记录时间分列。角色已完成或被打断的活动、收到的真实话语、关系和目标变化可从存档追溯。 |
| 30–35 回放与分支 | 从最近完整帧应用差异，按物理轨迹插值。同一模拟时刻的不同指令由事件游标区分。验证回看原人物位置、历史中文台词、修改规则/变量建分支、原世界保持独立、分支重新计算。真实 DeepSeek 两名人物各发言一次；重复回放前后模型用量一致。 |
| 36–39 碰撞与家具 | 宿舍可行走区、两两寻路、墙床桌的扫掠阻挡、迎面交会、占用等待、座位和床位停靠均有物理测试。可预约物品包括 approach/dock、朝向、碰撞边界与占用状态。 |
| 40–43 动作与光照 | 每个 GLB 有骨骼与动作，4 个身体动态播放各 240 帧并测量脚掌锁定。Three.js 使用环境照明、实时方向光和阴影。Edge 完成实际渲染、选人、转动相机、移动和落座。动作自然度和全视角画面瑕疵需要人工美术验收。 |
| 44–46 现实问题、参与者和变量 | 中文公司问题生成角色、目标、初始关系、变量与来源。AI 输出通过 ScenarioSpec 校验才建世界。 |
| 47–51 多情景、假设、重算、比较和来源 | 基准、乐观、悲观和自定义情景按同一组输入计算。可调初值和规则，归档输入、种子和结果，在研究实验室对照两次真实运行。闭式样例验证因果反馈、阈值启停和敏感性。 |
| 52 数值时间线 | Edge 拖动推演时间步、点击转折点、切换情景、播放到末尾，核对图表与样本；390px 宽度验收通过。 |

## 倍率、录像与资产证据

下表为一轮并行数据库实测；每档使用自己的实际计时间隔。误差按“实际秒数 × 倍率”比较。

| 倍率 | 真实间隔（秒） | 模拟推进（秒） |
|---:|---:|---:|
| 1× | 10.157 | 10.158 |
| 10× | 10.219 | 102.313 |
| 30× | 10.281 | 308.215 |
| 60× | 10.351 | 620.434 |

独立 Edge 骨骼渲染实验用同一个 10.0098 秒观察窗，四个 AnimationMixer 分别推进 10.0098、100.098、300.294、600.588 秒，共渲染 566 帧。更多数据见[物理与动作](V6_PHYSICS.md)。

Edge 的录像测试通过真实注册会话，打开四人宿舍的历史中文台词，恢复场景、修改分支规则，并下载视频。一次完整验收用 ffprobe 读出 1066×381 的 VP8 WebM 和 1066×380 的 H.264 MP4，分别为 25、38 个可解码视频帧，文件分别为 115,763 与 50,727 字节。帧数和字节数随 GPU 和机器负载变化。导出覆盖视角、三维人物、屏幕气泡、事件字幕和世界时钟。

24 个场景及 24 个人物模型逐项用 GLTFLoader 渲染；Khronos Validator 报告 48 项均为 0 错误、0 警告。真实的双账号邮件注册验收覆盖私人副本创建、编辑、收藏、刷新、删除、另一账号越权访问、将选定 GLB 和自定义资料用于世界。[资产清单](V6_ASSETS.md) · [20 人办公室实测画面](qa/v6-company-20.png)

## 限制

- 场景以模块化近似空间为主，人物来自 4 种低模基础身体。尚缺扫描级场景、真人动作捕捉、高精人脸和逐音素口型。对话朗读依赖客户端安装的本地中文语音，未验收音色保真或自动配音。
- 碰撞、脚部 IK 和导航面向单层空间；城市模板覆盖可活动街区。部署规模、长期录像增长、多人同时观看的带宽和 GPU/低端移动设备性能仍需压测。
- 录像从有数据的首个快照起可回放。老世界在升级前缺少的状态和已有项目的早期编辑无法补录。快照存档按版本压缩到顶层字段；人物密集场景仍有存储成本。常见邮箱、Bearer 和 sk 样式密钥可脱敏；任意自然语言中的个人身份信息仍可能被有权限的成员阅读。
- 光照中的云量是模拟时钟驱动的简化周期。当前渲染验收覆盖典型镜位。外部实况天气、录像语音音轨均未接入。
- 数值模型使用可追溯的参数、假设和固定随机种子。缺少外部观测数据、历史回测和生产标定，无法给出真实世界预测准确率。[计算方法及闭式算例](V6_FORECAST_METHOD.md)
- 已验证关闭网页后本机独立 Worker 推进世界并恢复人物。公网云部署与机器断电后的恢复需在目标主机验收。上一版本单独运行过 30 分钟长期实验，本次 V6 全套测试保留了该显式启用项。

## 复跑

在配置完成并运行独立 Worker、认证、邮件、业务数据库、API 和前端的测试环境执行。浏览器测试需要 Edge 与 ffprobe。真实模型测试会消耗所选供应商的用量。

```powershell
$env:COFATE_LIVE_AI_TEST='1'
.\.venv\Scripts\python -m pytest -q -s
cd frontend
$env:BROWSER_CHANNEL='msedge'
npx.cmd playwright test
npm.cmd run build
```
