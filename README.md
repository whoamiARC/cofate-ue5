# COFATE

这里存档的是 COFATE 的前端、后端、数据库迁移和 Unreal Engine 5.7 工程。运行方式为本机开发，历史站点已下线。

- UE5 工程入口 [COFATE.uproject](COFATE-Unreal/COFATE.uproject)，含 C++ 源码、关卡、原创场景网格和资产构建脚本。
- Epic 的 MetaHuman 源资源和由其核心数据生成的运行时角色与动作由使用者在 Unreal Editor 中重建。参考 [公开版本 UE5 设置](COFATE-Unreal/README.md#公开仓库的-ue5-设置)。
- 配置示例使用占位符。用你自己的本机数据库和模型配置启动项目。


AI-driven Digital Life & Reality Simulation Platform

V9 重构的现状、备份验证、Unreal 迁移和待验收项见 [V9 重构审计](COFATE_REBUILD_AUDIT.md)。

在「现实推演中心」描述一个问题，预览生成的人物和世界，在「研究实验室」对照计算结果。世界详情支持统一时钟、状态录像和分支。V6 的运行步骤、模型配置、迁移、52 项验收与限制见 [V6 实施与验收](docs/V6_ACCEPTANCE.md)。

从工作台打开大学宿舍即可观察四位人物、控制相机、查看记忆与对话，并在 Creator / Participant 模式下交互。新世界可通过六步向导创建。开发阶段见 [实施计划](docs/IMPLEMENTATION_PLAN.md)，配置与验证见 [四人宿舍验收记录](docs/DORMITORY_ACCEPTANCE.md)。

大学宿舍支持自主生活。运行中的四名室友会根据需求、性格和作息安排活动，预订家具，也会邀请、拒绝、加入交谈或回到原计划。创建向导默认勾选「创建后开始自主生活」。已有宿舍保留自己的运行状态和时间倍率。参见 [V3 的 15 项验收与实测限制](docs/V3_LIVING_WORLD.md)。

## 本地启动

1. 安装 Python 3.10+、Node.js 22.12+ 和 PostgreSQL 16+。在 PostgreSQL 管理连接执行下方初始化语句，使用随机密码。业务数据库须独立于 Supabase 认证库。
2. 从根目录和 frontend 目录各自的 .env.example 复制 .env，填写连接信息。在 Supabase 启用 Email、邮箱确认和 ES256 或 RS256 签名，将 http://localhost:5173 加入 Site URL / Redirect URLs。
3. 在仓库根目录执行下方 PowerShell 命令启动 API。在第二个终端启动前端，通过 http://localhost:5173 访问。迁移后按宿舍验收记录创建 Worker 登录，并在第三个终端运行 `.\.venv\Scripts\python -m backend.worker`。

```sql
CREATE DATABASE cofate;
CREATE ROLE cofate_api LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD 'REPLACE_APP_PASSWORD';
```

```powershell
py -3.10 -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m alembic upgrade head
.\.venv\Scripts\python -m uvicorn backend.main:app --port 8010
```

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

## 测试

在专用测试数据库运行同一迁移，设置对应 DATABASE_URL、MIGRATION_DATABASE_URL 后执行 `.\.venv\Scripts\python -m pytest -q`。测试生成临时签名密钥和本地 JWKS 服务，使用真实数据库角色，结束时清理本次创建的数据。前端执行 `npm.cmd run build`。
