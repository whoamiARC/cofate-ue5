# COFATE Unreal 世界帧 v1

FastAPI `GET /internal/unreal/{world_id}/frame` 为配置的私有渲染槽提供只读 JSON 投影。渲染进程以环境注入的槽密钥访问，浏览器仅持有短期串流 Cookie。数据库提交的运行状态、模拟时间和事件为权威来源，显示插值不回写数据库。

| 字段 | 形状 | 含义 |
| --- | --- | --- |
| `protocol_version` | 整数 `1` | C++ 解码器对未知版本保留上一次有效画面。 |
| `coordinate_space` | `cofate-metres-xz` | 地面位置采用米制 `[x, z]`，座位采用 `[x, y, z]`，`y` 向上。 |
| `world_id` | UUID 字符串 | 必须匹配启动参数 `-CofateWorld`。 |
| `asset_id` | 字符串 | 稳定的场景资产 ID。未记录资产 ID 的旧版宿舍使用 `university-dormitory`。正式实例要求匹配 `-CofateScene`。 |
| `scene_id` | 字符串 | 兼容已有客户端的世界场景字段。 |
| `revision` | 非负整数 | 刷新角色数据的版本。相同版本可更新时钟。 |
| `sim_time` | Unix 秒 | 和 API、Worker、录像共享的模拟时刻。 |
| `scale`、`running` | `1` 至 `60` 的数值、布尔值 | 场景时间倍率和世界运行标记。 |
| `agents` | 数组 | 渲染所需人物列表。人物 ID 唯一。 |

人物字段包含 `id`、`name`、`position`、以弧度表示的 `heading`，以及可选的 `action`、`posture`、`emotion`、`seat`、`appearance`、`gaze_target`、`outfit`、`motion_history`。Unreal 对地面位置使用 `(100 × z, 100 × x, 0)`，对座位使用 `(100 × z, 100 × x, 100 × y)`。姿态由已提交动作驱动。API 投影只含表现字段。

家具接触字段为可选扩展。`transfer` 使用地面坐标 `[x, z]` 指向家具外的站位，`bed` 和 `ladder` 使用 `[x, y, z]` 提供床面和梯子的锚点。`ladder_heading` 是朝向梯面的弧度。床位与梯子数据来自对应场景的导航资产。

`hand_contact` 使用 `[x, y, z]` 表示演员所用家具的工作点，例如笔记本键盘或书本表面。Pixel Streaming 的响应通道会独立发出 `cofate-heads-v1` 消息，携带当前世界 ID 以及各角色头部在视频帧内的归一化坐标。网页从授权的运行时记录读取对白正文。

坐标、版本或绑定世界不符时，整个更新被拒绝。场景内容通过同一个 `asset_id` 匹配打包关卡配置。
