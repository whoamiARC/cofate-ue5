# COFATE Unreal 运行环境

此工程面向 UE 5.7，使用 C++ 游戏模式、世界快照组件、角色胶囊碰撞和轨道摄影机。React 工作台通过 Epic 的 Pixel Streaming 2 浏览器库接入 WebRTC。Python Worker 维护生活模拟、模拟时钟与历史记录。网页预览和已有记录继续读取浏览器端资产。

V9 原生运行使用[世界帧 v1](../shared/protocols/unreal-frame-v1.md)。后端先升级到迁移 `0009_renderer_protocol`。新部署使用 `COFATE_RENDER_MODE=unreal`，串流不可用时，用户可从世界工作台手动打开网页预览。


## 公开仓库的 UE5 设置

此处包含项目自己的 C++ 工程、原生关卡、场景网格、服装材质和编辑器工具。依赖 Epic 原始资源的角色、装配和移动动画在本机重建。公开快照中的关卡引用这些可选资源，原来的角色外观和动作需要先完成重建。

1. 安装 Unreal Engine 5.7 及 Epic Games Launcher 中的 MetaHuman Creator Core Data。
2. 在 Unreal Editor 的项目内容下创建或导入有权使用的 MetaHuman。在 `/Game/COFATE/Characters` 保存第一个源角色 `MH_Resident01`。其余槽位可使用装配脚本中指定的 Epic 预设。
3. 运行 `Tools/assemble_resident.py`。按下面的本机流程设置角色槽，并用 `Tools/build_locomotion.py` 从当前 UE 安装中可用的动画源生成运行时资产。按需要运行 `Tools/build_resident_hair.py` 和 `Tools/build_scene_library.py`。
4. 在编辑器里重新保存角色绑定后打开 `/Game/COFATE/Maps/Dormitory`。使用浏览器渲染路径时，项目已经包含网页版本的资产。

[MetaHuman 安装](https://www.metahuman.com/download) · [Unreal Engine 许可](https://www.unrealengine.com/eula/unreal) · [Epic 内容许可](https://www.unrealengine.com/eula/content)

## 安装与编译

1. 使用 Epic Games Launcher 安装 Unreal Engine 5.7。在 Windows 上使用 Visual Studio 2022 Build Tools，启用 MSVC x64/x86、Windows SDK 和 .NET Framework 4.8 SDK。MetaHuman Creator 需要在 Epic 启动器的引擎选项中另外安装 Core Data。[Epic UE 5.7 编译环境](https://dev.epicgames.com/documentation/en-us/unreal-engine/setting-up-visual-studio-development-environment-for-cplusplus-projects-in-unreal-engine?application_version=5.7)
2. 在仓库根目录先执行 `python -m alembic upgrade head`，再启动已有 COFATE API 和 Worker。
3. 打开 `COFATE.uproject` 以编译编辑器模块。也可用安装目录内的工具从命令行编译。

```powershell
& '<UE_5.7>\Engine\Build\BatchFiles\Build.bat' COFATEEditor Win64 Development -Project='<仓库>\COFATE-Unreal\COFATE.uproject' -WaitMutex
```

本机工作区包含中文路径，MSVC 无法通过原路径打开预编译头。已建立 `%LOCALAPPDATA%\COFATE\UEProject` 目录联接，指向同一份原始工程。通过联接使用绝对 `.uproject` 路径，切换路径后首次构建加 `-NoUBTMakefiles` 重新生成构建描述。本机以 `-NoUBA` 和 `-MaxParallelActions=4` 完成编译。

本机的 `Intermediate` 通过目录联接写入 `%LOCALAPPDATA%\COFATE\NativeBuildCache\Intermediate`，用于预编译头、着色器中间文件与资产注册缓存。

## 原生四人宿舍

`/Game/COFATE/Maps/Dormitory` 对应工作台场景 `compact-loft-dorm`。关卡保存了 3.8 × 5.6 米的四组上床下桌、四台笔记本、中央通道、碰撞、Recast 导航区域、光源和出生点。室内网格来自 COFATE 原创布局，材质来源见 V6 资产登记。当前采用剖切观察布局和风格化室内模型。正式写实家具、门窗交互和上铺攀爬仍在制作范围内。[场景来源与授权](../docs/V6_ASSETS.md)

关卡内的 `ACofateEnvironment` 按世界帧的外观编号绑定八套运行时 Blueprint。创建向导默认宿舍人物使用编号 0、4、2、5，依次绑定 Creator 工厂角色以及 Epic 随引擎提供的 Mateo、Aoi 和 Zuri 预设。编号 1、3、6、7 使用 Bo、Kelvin、Aera、Vivian。装配采用 UE Optimized Medium，角色使用随骨骼变形的 COFATE 裁片。重新生成布料材质时运行 `Tools/build_wardrobe_material.py`。项目打包排除 Creator 源资产。[MetaHuman 许可](https://www.metahuman.com/license?lang=en-US)

在现有引擎环境启动本机预览时使用以下参数。左键拖动旋转，右键拖动平移，滚轮缩放。按住 Shift 点击过道地面，离目的地最近的人物使用 Recast 路径行走。

```powershell
& 'D:\UE_5.7\Engine\Binaries\Win64\UnrealEditor.exe' "$env:LOCALAPPDATA\COFATE\UEProject\COFATE.uproject" '/Game/COFATE/Maps/Dormitory' -game -CofateScene=compact-loft-dorm -CofateLocalPreview
```

从源文件重建时，给 D3D12 编辑器传入 `-ExecutePythonScript=<工具绝对路径>`。使用 `COFATE_RESIDENT_SLOTS=0,1,2,3,4,5,6,7` 执行 `Tools/assemble_resident.py` 装配角色。现有宿舍关卡可由场景库工具更新人物绑定。新工程需要先运行 `Tools/build_dormitory.py` 创建宿舍，并设置 `COFATE_DORM_SOURCE` 指向同名 GLB 和旁边的 `.nav.json`。Epic 面部绑定和纹理下载使用 Creator 的账号授权流程。本机已保存装配及导入生成的 Unreal 资产于 `%LOCALAPPDATA%/COFATE/NativeGameBuild`。

原生动作使用 Epic 随 UE 5.7 MetaHuman Core Data 提供的 `AS_MH_Neutral_Stand_Idle_Loop` 和 `AS_MH_Neutral_Walk_Loop_F`。`Tools/build_locomotion.py` 将两段动作采样到 COFATE 的运行时骨架。烘焙结果保存在 `/Game/COFATE/Locomotion`。动作控制器根据胶囊扫掠后的实际移动速度混合待机和步态。座椅通过椅面和站位锚点驱动坐下及起身，床位通过床垫坐标驱动躺下，上铺使用梯子锚点进行上下床。打字、阅读、看手机和交谈使用不同的手臂及头部动作。世界暂停或连接超时会停止人物位移并定格骨骼。[MetaHuman 许可](https://www.metahuman.com/license?lang=en-US)

## 通过 5173 启动场景库串流

重建网页网格时先运行 `python scripts/build_dorm_assets.py --dorm-only`，再运行 `node scripts/build_v6_assets.mjs`。用 D3D12 编辑器执行 `Tools/build_scene_library.py`，设置 `COFATE_PUBLIC_ASSETS` 和输出 `COFATE_SCENE_MANIFEST` 的绝对路径。工具更新上床下桌宿舍的网格，保留实测碰撞与灯光，并导入其他布局。打包时使用清单里的 37 个关卡。[新版场景设计资料](../docs/SCENE_DESIGN_REFERENCES.md)

本机运行时，在 API 的 `.env` 配置 `COFATE_UNREAL_LOCAL_PLAYER=1`、`COFATE_UNREAL_ALLOW_HTTP=1`、`COFATE_UNREAL_LOCAL_CATALOG`（已打包关卡的清单）、`COFATE_UNREAL_LOCAL_EXE`（内层 Win64 的 COFATE.exe）和 `COFATE_UNREAL_LOCAL_INFRA`（已构建的 UE5.7 PixelStreamingInfrastructure）。Vite 在 5173 提供工作台，API 继续监听 8010。API 给当前世界启动独立的回环信令，释放空闲的 GPU 槽后可打开另一个世界。此模式面向单机和一个同时渲染的世界。

列表用的原生封面和人物预览可通过 `scripts/capture_unreal_previews.py <临时目录> --catalogue <关卡清单>` 生成拍摄计划。用打包游戏启动 `/Game/COFATE/Maps/Dormitory`，传入 `-CofateCapture=<临时目录>/shots.json -RenderOffscreen -ForceRes -ResX=1000 -ResY=840`。拍摄完成后再次运行脚本，仅传入临时目录即可检查并发布 WebP 和预览索引。发布步骤使用 Pillow。

## 启动部署时指定的单世界串流

1. 为现有世界配置 `COFATE_UNREAL_WORLD_ID` 与一个长度至少 32 字节的随机 `COFATE_UNREAL_BRIDGE_TOKEN`。UE 进程和 FastAPI 进程注入同一密钥。浏览器通过账号权限取得短期 HttpOnly 凭证。
2. 获取 Epic 的 `UE5.7` PixelStreamingInfrastructure。启动 Wilbur，使浏览器侧监听 `127.0.0.1:8880`，UE 侧监听 `127.0.0.1:8888`。将 [反向代理配置](../deploy/unreal-player.nginx.conf) 按标注加入站点 HTTPS 配置。浏览器 WebRTC 需要转发媒体路径，跨公网环境按拓扑配置 STUN/TURN。[Epic Pixel Streaming 接入步骤](https://dev.epicgames.com/documentation/unreal-engine/getting-started-with-pixel-streaming-in-unreal-engine)
3. 启动打包后的运行程序，填入部署时指定的世界 ID。宿舍关卡自带环境和人物资产映射。

```powershell
& '<打包目录>\COFATE.exe' '/Game/COFATE/Maps/Dormitory' -RenderOffscreen -ForceRes -ResX=1600 -ResY=900 -AudioMixer '-PixelStreamingConnectionURL=ws://127.0.0.1:8888' '-CofateBackend=http://127.0.0.1:8010' '-CofateWorld=<世界UUID>' '-CofateScene=compact-loft-dorm'
```

4. 以世界所有者或编辑者打开世界。UE 串流可以在设置里切回网页预览。查询实际 WebRTC 帧率与 RTT，并验证声音、键鼠、触屏和断线重连。Python Worker 在无浏览器观看时继续推进逻辑状态。使用 Windows 系统代理且 API 和信令都在本机时，可向测试进程加 `-ini:Engine:[HTTP]:HttpProxyAddress=`，让 Unreal 的回环连接直接访问本机。
5. 单机按需启动可配置 `COFATE_UNREAL_LEASE_FILE` 为 API 和进程监督脚本共享的本机文件，父目录必须已存在。用脚本替代第 3 步手工启动，页面心跳使 UE 保持启动，空闲 45 秒后监督器结束 UE 进程。当前调度范围是一个世界的一个私有槽位。

```powershell
python deploy/run_unreal_renderer.py '<打包目录>\COFATE.exe' --scene compact-loft-dorm --map '/Game/COFATE/Maps/Dormitory'
```

## 验收边界

在本机 UE 5.7.4、MSVC 14.44.35230 及 Windows SDK 10.0.22621.0 下，`COFATEEditor Win64 Development` 和 `COFATE Win64 Development` 均实际编译通过。无窗口编辑器完成 Entry 地图检查和 `COFATE.Protocol.RenderFrame` 自动化测试，验证快照版本、世界匹配及坐标转换。

Epic 已校验本机 MetaHuman Creator Core Data。原生关卡使用 GPU 编辑器导入和保存。独立游戏进程及新版 Win64 Development 可执行文件均通过 `COFATE.World.Dormitory`，覆盖四套骨骼角色、待机姿态变化、行走步幅、平地接触、墙体与家具阻挡、门口、Recast 路径以及暂停定格。本机打包目录中的 `OpenDormitory.cmd` 提供直接预览入口。新版包通过 D3D12 启动复验，宿舍材质完成 Nanite 用途标记。

隔离数据库测试使用真实 API 创建默认四人宿舍，并验证床位占用、释放和投影数据。原生宿舍自动化测试覆盖座椅定位、起身、经过梯子到床垫、平躺姿态及服装几何换装。本机工作台另验证了上床下桌宿舍、平床宿舍和家庭客厅使用各自的原生关卡与实时画面。生产串流部署需要有权限的世界渲染槽和私有信令端点。口型同步、写实材质与定制服装布料模拟待接入。
