# COFATE V9 重构审计

审计日期为 2026 年 12 月 5 日。仓库已有 UE 5.7 原型和正在运行的旧版工作台。V9 保留原有数据库与账号，以现有 UE 工程为原生运行入口，逐步替换正式世界的渲染链路。此文保留迁移起点，验收状态记录后续实测。

## 重构起点

| 领域 | 代码与数据 | 已有能力与缺口 |
| --- | --- | --- |
| 网页 | `frontend/`，React 19、TypeScript、Vite、React Three Fiber、Three.js | 账号、工作台、创建向导、人物与场景库、世界控制台、推演和录像均有页面入口。正式渲染须由 UE 接管，现有网页模型用于旧录像和显式预览。 |
| 原生引擎 | `COFATE-Unreal/`，UE 5.7 C++，启用 Pixel Streaming 2、Control Rig、IK Rig、Interchange | 有轨道相机、胶囊与碰撞扫掠、快照轮询和 Blueprint 表现回调。默认加载 `/Engine/Maps/Entry`，基础角色和室内地板用于诊断。当前没有独立 MetaHuman 装配、动画蓝图或宿舍关卡，无法验收写实画面、脚部接触和家具交互。 |
| 后端 | `backend/`，FastAPI、Pydantic、SQLAlchemy、psycopg | 已有世界操作、事件、资源与模型配置 API。UE 接口提供世界范围内的只读快照，现有部署脚本只管理一个本机串流槽位。 |
| 数据库与权限 | `migrations/`，在线 PostgreSQL 19.0，基线迁移 `0008_unreal_bridge`，14 张业务表 | 保留用户、世界、成员角色、运行状态、事件、录像帧、分支、库资源、推演记录与模型配置。账号访问由 Supabase Auth JWT 和业务数据库行级安全约束。 |
| 模型与 API 配置 | `gateway.py`、`model_api.py`、`deepseek.py`、`routed_tasks.py`、`reasoning.py` | 有 DeepSeek 与 OpenAI 兼容请求、按世界及任务选择模型、服务端密钥加密和使用统计。对话推理通过 Worker 的独立任务提交。此次审计未使用用户密钥调用外部模型。 |
| 数字生命 | `worker.py`、`living_world.py`、`daily.py`、`social.py`、`experience.py` | 自主活动、需求、情绪、关系、记忆、对话与活动邀请已有实现。年龄推进、重伤与死亡后果、自愿亲密关系、生育与儿童成长需要完整生命周期规则和独立测试。 |
| 场景和移动 | `frontend/public/assets/`、`catalog.py`、`scene_runtime.py`、`physics_v6.py` | 浏览器资产清单包含 37 个场景和 26 个人物模板，附家具锚点和可走区域。这些资产用于网页预览。UE 需要各自的关卡包、碰撞、导航与资产授权清单。 |
| 时钟 | `clock.py`、`worker.py`、`frontend/src/world/clock.ts` | PostgreSQL 保存模拟时钟锚点，Worker 处理逻辑时间，回放读取保存时间。UE 原型插值时间与视觉，现有高倍率表现仍需在引擎内验证。 |
| 录像 | `replay.py`、迁移 `0003` 和 `0006`、`Replay.tsx` | 已有事件、状态帧、时间轴和分支入口。数据回放可复用，UE 录制、视频导出和原生分支画面需要独立验收。 |
| 现实推演 | `scenarios.py`、`forecast.py`、`frontend/src/world/Projects.tsx` | 已有自然语言编译及结构化场景、基准轨迹和比较入口。正式 UE 关卡仍须匹配已发布的资产，所有事实、假设与生成项须保留来源。 |
| 部署 | `compose.worker.yaml`、`deploy/` | 已有 Worker 容器、Nginx 串流代理和单世界渲染脚本。此次检查见到本机开发服务，没有可用的云 GPU 或生产账户接入。 |

## 备份与还原

备份位于当前 Windows 用户的 `%LOCALAPPDATA%/COFATE/backups/20261205-010620`。仓库没有基线提交，因此以源代码归档固定迁移起点。

- `source.zip` 收录基线代码、迁移和现有公开资产，已通过 ZIP 完整性检查。
- `business/` 是可重复读事务内导出的全部 14 张业务表，包含迁移版本和 3 个序列。已在独立临时数据库执行迁移，并逐表核对恢复后的行数。
- `auth.dump` 是独立 Supabase Auth PostgreSQL 的逻辑备份，已在独立临时数据库完成还原并查询 `auth.users`。现用认证库继续运行。
- `settings-dpapi.json` 用当前 Windows 用户的 DPAPI 加密本机配置，已验证原用户可解密且内容校验一致。异机恢复时需从原用户安全转移认证签名材料、业务连接和模型密钥保险库的主密钥。
- `sha256.json` 保存文件校验和。冲突与生育的前期实验另存为草稿，未进入当前运行系统。

## 迁移决策

| 保留 | 重建 | 数据策略 |
| --- | --- | --- |
| 账号、租户权限和模型密钥服务 | Web 世界工作台的串流接入与状态反馈 | 复用原账号 UUID 和 Supabase `auth_subject`。密钥保持后端加密存储。 |
| 世界 UUID、共享权限、角色记忆、事件和历史帧 | 原生资产映射、动画表现、实体交互、生命周期 | 在现有快照数据上增加可选字段，由版本化只读投影提供给 UE。旧快照保留原始事件顺序及时间。 |
| 场景模板 ID、旧导航数据和世界配置 | UE 关卡、家具物理、角色 Blueprint、授权登记 | 用同一场景 ID 绑定网页预览和 UE 内容。未制作的 UE 关卡标为待制作。后续资产迁移逐世界验收。 |
| PostgreSQL 模拟时钟和 Worker 调度 | 原生画面同步、物理运行模式、多人角色控制、渲染调度 | 后端提交语义状态与既有记录，渲染进程消费投影。多人权威物理在独立 Dedicated Server 方案完成后接入事件提交。 |

上线时先在独立环境从备份验证新投影，再对一个四人宿舍世界开放 UE 串流。用同一世界 ID 比对账号权限、角色状态、时钟、事件序号和回放。确认后按世界逐步启用。串流服务或素材异常时继续保存模拟状态，客户端提供明确的连接状态和可选网页预览。

## 引擎、素材与服务器

- 审计起点未找到本机 UE 编辑器与构建工具。后续已下载 UE 5.7.4 并配置 Visual Studio 2022 Build Tools，完成原生编辑器构建和无窗口测试。项目文件锁定 `5.7`。本机有 RTX 5060 Laptop GPU，驱动报告 8151 MiB 显存，约 16 GiB 系统内存，低于 Epic 对 MetaHuman Creator 工作站建议的 32 GB。[Epic MetaHuman 5.7](https://www.metahuman.com/releases/metahuman-5-7-is-now-available?lang=en-US) · [Epic MetaHuman 硬件要求](https://dev.epicgames.com/documentation/metahuman/metahuman-hardware-requirements-in-unreal-engine?lang=en-US)
- 首批原生资产包含一个可打包的宿舍关卡、四套独立 MetaHuman、服装与发型、走坐起和表情动作、口型、家具锚点、墙体及家具碰撞、NavMesh 与 PBR 材质。逐项记录来源、版本、授权和可部署范围。`Content/COFATE/Characters` 已有首个由 UE 5.7.4 MetaHuman Creator 原生工厂生成的基础角色资产。[Epic MetaHuman 授权](https://www.metahuman.com/license?lang=en-US)
- 云上分开部署 API 与 CPU Worker、PostgreSQL 与对象存储、支持硬件视频编码的 GPU 渲染节点、HTTPS 信令服务及按公网拓扑配置的 TURN。以首个原生宿舍实测 1080p 帧率、编码负载、每实例显存和并发容量，之后再定生产规格。[Epic Pixel Streaming 硬件与网络](https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-pixel-streaming-reference?application_version=5.7) · [Epic Pixel Streaming 基础设施 UE5.7](https://github.com/EpicGamesExt/PixelStreamingInfrastructure/tree/UE5.7)

首批已制作四人宿舍的原生版。正式写实宿舍素材和其余 23 项场景待制作。下表给出可用的原有网页模板映射和待新增场景。

| 类别 | 可沿用的模板映射 | 待新增的模板 |
| --- | --- | --- |
| 校园 7 项 | 四人宿舍 `compact-loft-dorm`、教室 `lecture-room`、图书馆 `library`、食堂 `campus-canteen`、广场 `campus-square`、实验室 `science-lab` | 单人宿舍 |
| 商业办公 5 项 | 现代办公室 `open-office`、创业办公室 `startup-studio`、会议室 `meeting-room`、咖啡厅 `student-cafe` | 餐厅 |
| 家庭 4 项 | 客厅 `family-living-room`、厨房 `family-kitchen`、卧室 `home-bedroom`、书房 `home-study` | |
| 城市 6 项 | 便利店 `convenience-store`、超市 `supermarket`、街道 `market-street`、公园 `urban-garden`、地铁站 `metro-station`、公交站 `transit-stop` | |
| 科研 2 项 | 研发实验室 `engineering-lab`、数据中心 `data-center` | |

人物资源库的 26 个网页模板可提供身份、背景和个性迁移参考。首批四套 MetaHuman 已装配并在原生宿舍加载。后续仍需补齐服装、动作和其他原生人物模板。

## 验收状态

续建完成了首个原生关卡 `/Game/COFATE/Maps/Dormitory`，其场景编号与创建向导的 `compact-loft-dorm` 一致。四套 Creator 角色均已完成 Epic 面部绑定、纹理下载和 UE 运行时装配。Win64 Development 包独立启动后验证了角色加载、家具与墙体碰撞、中央通道导航、走动和暂停。真实 API 通过隔离数据库提供四人帧，浏览器经本机 Pixel Streaming 2 收到实际渲染画面。场景沿用项目原创四人宿舍布局，服装仍使用引擎默认资产。自然坐下、起身、完整动作蓝图、换装、口型和生产串流仍待验收。

动作续建将 Epic 待机和行走片段落到四位 MetaHuman 共用的项目骨架。新版 Windows 包通过姿态变化、步态、平地接触、撞墙停步和暂停定格测试。本机串流中还通过 Shift 点击地面触发实际转向与寻路。上铺攀爬、家具坐姿、脚部 IK、差异化服装和口型仍待制作。

本轮完成 `0009_renderer_protocol`、UE 只读帧解析源码、正式串流状态与预览切换、带场景 ID 的 UE 启动配置。独立数据库的 17 项后端测试通过，覆盖权限、渲染投影、Worker、时间与回放。回退并重新应用迁移后，渲染投影回归再次通过。现用数据库已应用 `0009`。前端构建通过，两项浏览器测试通过，正式模式串流不可用的状态与手动预览均调用独立启动的真实 API 验证。原开发端口继续提供网页预览。

| V9 验收编号 | 当前可核实状态 |
| --- | --- |
| 1、20 | 工作台授权、API 投影和本机 Unreal WebRTC 分别进行了实测。串流验证使用隔离数据库和回环地址。现有工作台的生产渲染槽待部署。 |
| 2 | `COFATEEditor Win64 Development` 与 `COFATE Win64 Development` 均已在 UE 5.7.4 上编译成功。原生世界帧测试通过，Win64 宿舍内容已打包，独立包通过关卡运行测试。 |
| 3 | Epic 已校验 MetaHuman Creator Core Data，四份独立 MetaHuman 通过装配与运行时加载。 |
| 4–11 | 首个宿舍完成地板、墙体、家具碰撞和导航验证。已验证角色位移与暂停。正式写实环境、动作及家具坐姿仍待实测。 |
| 12–13 | 既有 Worker、角色活动和记忆代码可迁移，V9 人物及 UE 表现待集成。 |
| 14 | 有本机与容器 Worker 方案，云端持续运行待部署实测。 |
| 15 | 统一时钟有既有自动化覆盖，V9 原生端倍率待实测。 |
| 16–18 | 有旧版状态录像、时间轴和分支，V9 原生录像与恢复待实测。 |
| 19 | 有用户模型配置和任务路由，沿用现有后端。此次未用用户密钥做外部实时调用。 |
| 21 | 现有工作台可运行，完整 V9 前端重做待原生场景验收。 |
| 22 | 已校验代码备份，并在独立数据库恢复业务表与序列。已检查认证备份目录。 |
| 23 | 有初步生产分层与运行脚本，多租户 GPU 分配和公网压测待完成。 |
| 24 | 旧资产可核对原许可记录。MetaHuman、宿舍素材和动画逐项待登记。 |
