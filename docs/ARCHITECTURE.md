# 系统架构

浏览器用 React、TypeScript 和 Vite 提供创作工作台。Supabase JS 管理会话。浏览器向同源 /api 发送 Bearer JWT，FastAPI 验证后通过 SQLAlchemy 2 访问独立 PostgreSQL。

后续 Three.js 与 React Three Fiber 在客户端渲染 GLB。独立 Python Worker 消费 PostgreSQL 任务并保存状态；Redis Pub/Sub 广播已提交的事件，断线客户端从数据库恢复。
