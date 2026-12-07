# 四人宿舍运行验收

## 修复前检查

| 检查项 | 原项目实际情况 |
|---|---|
| Three.js、React Three Fiber | 两个依赖均缺失 |
| WorldCanvas、SceneRenderer、CharacterRenderer | 均缺失。登录页的 Orb 画布用于品牌图案 |
| GLTFLoader 与真实 GLB | 无加载器使用点，无模型文件 |
| 贴图、环境贴图、动画 | 静态目录中均无这些资源 |
| 场景保存 | 创建接口确实写入 worlds.scene_id，大学宿舍是默认值 |
| 世界详情 | 卡片只显示名称及编辑、删除按钮，没有详情路由 |
| AI、持续模拟 | 没有 DeepSeek 适配器、任务循环或模拟快照 |

## 运行路径

从“我的世界”点击名称或卡片进入 /worlds/:worldId。旧宿舍在 Alembic 0002_runtime 迁移时分配四位独立住户。其他旧世界保留原场景选择，详情页显示资产尚未接入。新建流程可修改人物姓名、性格、目标、规则和时间倍率，或取消全部住户并在 Creator 模式逐个入住。

WorldRoom 实际挂载 WorldCanvas，R3F 通过 GLTFLoader 加载一份宿舍和四份人物 GLB，骨骼动画由 AnimationMixer 播放。房间包括床、桌、椅、电脑、衣柜、窗、门和扫描材质。光照由方向光、半球光和程序化环境反射生成。每个人物使用独立骨骼与头部 DOM 投影。Observer 可选择、旋转、缩放、平移和查看历史；Creator 可添加住户和指定动作、台词；Participant 可向选定人物发送消息。成员角色在服务端检查。

## 数据与 Worker

PostgreSQL world_runtime 保存人物快照、版本、模拟时钟锚点、下次唤醒和租约。world_events 保存已提交的世界事件；界面按最近 80 条展示。单个住户保留最近 32 条亲历记忆，模型每次读取其中最近 8 条。新的对话给接收者一次优先回复机会。DeepSeek 通过 JSON 模式给出意图，服务端校验动作、目标人物、移动地点及字段长度，然后原子写入快照与事件。Creator 和 Participant 在日志中分别标记来源。

独立 Worker 用 FOR UPDATE SKIP LOCKED 领取到期世界。调用模型时释放事务锁，提交时核对租约，暂停或用户干预会使旧意图失效。进程中断后 90 秒租约到期可重新领取。缺少密钥时仍运行时钟和检查点；模型错误退避 60 秒。单次停机补算上限为 6 小时。浏览器每 2 秒读取当前快照。

## 配置与启动

从仓库根目录载入同一份 .env，执行迁移。迁移账号需要创建组角色权限。用数据库管理连接创建专用 Worker 登录，使用随机密码。

```sql
CREATE ROLE cofate_simulator LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD 'REPLACE_WORKER_PASSWORD' IN ROLE cofate_worker;
```

```powershell
.\.venv\Scripts\python -m alembic upgrade head
.\.venv\Scripts\python -m backend.worker
```

WORKER_DATABASE_URL 使用上述登录连接同一业务数据库。密钥仅放入服务端 DEEPSEEK_API_KEY，默认模型 deepseek-flash 可通过 DEEPSEEK_MODEL 修改。更新配置后重启 API 和 Worker。前端启动与认证配置沿用 README。服务器上的独立 Worker 可运行 `docker compose -f compose.worker.yaml up -d --build`，数据库连接需使用容器可达地址。该部署模板尚未在远程主机验收。

## 已执行与待验收

- PostgreSQL 迁移已运行。接口测试覆盖原账号隔离、世界快照隔离、角色、四个独立人物、空房间、行为验证、定向记忆和关系。
- Edge + Playwright 经邮箱注册、六步创建、列表点击进入详情。渲染一间宿舍和四名骨骼人物，操作相机、移动、中文气泡与对话弹层。关闭唯一世界页面后，独立本机 Worker 的检查点和世界时间继续递增。重新打开详情后从数据库恢复动作和位置。暂停、恢复、注销及旧令牌拒绝均经过测试。
- 首次验收时 DeepSeek 尚未配置，后续联调结果见下文。界面中的创作者台词来源明确。云服务器持续运行、生产域名与高写实数字人均未验收。

最终运行结果为 pytest 12 项通过，1 项真实 DeepSeek 测试因缺少配置跳过；Edge 端到端用例通过，含 390 像素移动视口、参与者留言和重开恢复。TypeScript 与 Vite 构建通过。三维模块延迟加载，生产构建的三维 JS 块约 275 KB gzip；Vite 给出未压缩块超过 500 KB 的体积提示。点击气泡的对话弹层可按每页 40 条继续读取早期对话。

完整资产来源、许可及验证记录见 [资产记录](THREEJS_ASSETS.md)。

## DeepSeek 实际服务复验

2026-12-04，独立测试宿舍的后台 Worker 使用 deepseek-flash 生成两次通过服务端校验的 talk 动作。张明向李阳问候，李阳收到该事件后主动回复。两条事件已从 PostgreSQL 读回，并核对李阳的记忆包含首条事件。测试结束后已清理该测试世界。模型输出违反结构协议时，Provider 要求模型修正一次，两次均不合规则交由 Worker 退避。
