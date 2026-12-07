# 三维资产与授权记录

## 大学宿舍

`frontend/public/assets/dormitory.glb` 是本项目按 1 单位 = 1 米建立的开发用室内剖面场景，约 10 米 × 8 米。网格包含四套床铺、床品、书桌、椅子、台灯、电脑、键盘，以及两个衣柜、门、三组窗、百叶、书架和绿植。木地板和灰泥材质使用本地嵌入的扫描颜色贴图。照明由客户端布置。房间的东、南侧采用剖切设计。

| 文件或材质 | 来源及许可 |
|---|---|
| dormitory.glb 中的建筑和家具网格 | COFATE 资产生成脚本原创。无外部家具模型。 |
| 地板颜色贴图 | Poly Haven《Plank Flooring 03》，CC0。底图经缩放、压缩并嵌入 GLB。[原资产](https://polyhaven.com/a/plank_flooring_03) |
| 墙面颜色贴图 | Poly Haven《Painted Plaster Wall》，CC0。底图经缩放、压缩并嵌入 GLB。[原资产](https://polyhaven.com/a/painted_plaster_wall) |
| resident-0.glb、resident-1.glb、resident-2.glb、resident-3.glb | Quaternius《Animated Men Pack》，CC0，可用于商业项目。四个变体共享原始人物网格和骨架，分别调整肤色、发色、服装颜色与身高。新增表情、头像与动作编排。[原作者资产页](https://quaternius.com/packs/animatedmen.html) |
| portrait-0.png 至 portrait-3.png | 从各自 GLB 使用正交投影渲染的 128 × 128 像素半身照；继承上述模型来源。 |

原始输入来自固定提交的 GLB 与纹理转换副本，保留 SHA-256 校验值。所有运行时资源随项目分发。[转换副本与授权标注](https://github.com/druboni/find-the-cat/blob/0ee6eb153807ebff3c50cdff5778830b74e36b5a/CREDITS.md) · [Poly Haven 商用与再分发说明](https://polyhaven.com/license)

## 人物与动画

四个开发占位人物采用可复用的低面数风格。高写实数字人仍需另行选定与授权。每个模型有 31 个蒙皮关节，包含名为 Head 的头部关节。脚底在原点附近，初始朝向 +Z。人物网格提供 九个形态键，依次为 Smile、JawOpen、Blink、Frown、Surprise、LookRight、LookLeft、LookUp 和 LookDown。有限的下颌动作适于对话提示，音素级同步待接入语音。

| 片段 | 行为 |
|---|---|
| idle / walk | 待机与原地步行动画，场景控制器决定世界坐标 |
| sit_down / sit / stand_up | 坐下、保持座姿与起身 |
| turn_to | 头部转向，朝向目标的整体旋转由场景控制器完成 |
| talk / listen / smile | 说话头部及下颌动作、倾听点头、微笑 |

## 宿舍日常动作与物件

每人共 22 个骨骼动画片段。原资产提供待机、走路、落座和起身基础片段。坐姿循环取自落座片段的中段。V3 新增 13 段项目自制的关键帧动作，双手活动以原骨骼的长度和物体的位置计算反向运动学，再将结果烘焙为 GLB 旋转轨道。床上姿势结合根节点卧姿、待机骨骼和呼吸位移。当前素材为开发占位质量；动捕和音素级口型待补充。

| 交互 | 新增片段 | 资产表现 |
|---|---|---|
| 椅座与桌面 | typing、reading、using_phone、drinking、eating | 坐姿下手指附近的键盘节奏、书页、手机、抬瓶和送食动作。双臂接触使用近似手腕目标。 |
| 床位 | lying、sleeping | 面朝上、头朝本地 +Z。人物组抬高到床面 y=0.66，并按床头方向绕 Y 轴旋转。睡眠闭眼。 |
| 衣柜与台盆 | tidy、wash | 双手托起叠好的衣物，或在盆沿上方搓洗。柜侧拉出隔板可见叠衣，台盆带有水龙头。 |
| 社交 | nodding、gesturing、shrugging、laughing | 头颈点动、手臂示意、摊手与头身笑动。 |
 
房间的书、手机、水瓶、食物和叠衣均有独立几何。人物模型中的 HeldBook、HeldPhone、HeldBottle、HeldSnack、HeldLaundry 取自对应家具上的网格，以片段轨道控制显示与姿态。环境内的台面陈设是静态网格；手持动作使用同款道具副本。

MotionLayers 在混合器之后叠加头、颈目标朝向，躯干呼吸，表情和手势。Blink 收缩眼睛轮廓，Smile 和 JawOpen 控制面颊与下颌形变。现有低面数眼球网格形成巩膜，虹膜和瞳孔沿球面独立转动。闭合时眼裂收窄并显出眼睑线。Frown 驱动内侧眉角下压、唇角下拉，Surprise 驱动抬眉、眼裂加宽与圆唇。完整眼睑解剖和逐音素口型需要升级人物资产。

### 几何与交互坐标

dormitory-navigation.json 含 16 个从实际网格测量的 XZ 包围盒、角色半径 0.23 米、32 个交互位置，坐标顺序为 [x,z]，heading 单位为弧度。approach 是走近点，dock 是进入交互姿态的点。生成脚本检查全部走近点与各障碍的净距。整间房采用平面移动。

床的左右两侧以各自床头确定朝向。桌、椅、书、手机、食物和水瓶共用对应椅位的独占资源编号。床、柜和台盆使用各自的占用编号。前排椅走近点为 (±2.70, 1.77)，后排为 (±2.70, -0.87)。床的走近点为 (±1.98, 床心 z)。这些定位数据描述静态场景；运行时路径、占用状态与权限由服务端管理。

## 生成与验证

`scripts/build_dorm_assets.py` 使用 Python、NumPy 和 Pillow 生成全部资产。首次执行会从固定的来源下载三份输入并验证哈希，后续可以使用本地缓存。API 或 Worker 无需这些生成依赖。

五个 GLB 均已通过 Khronos glTF Validator，错误和警告为零。已使用 Three.js GLTFLoader 加载并用 AnimationMixer 播放各片段，另在 Edge 的 WebGL 画布渲染完整房间及四名人物。资产独立渲染检查与工作台端到端测试分别记录。

V3 五份 GLB 全部通过 glTF Validator，零错误、零警告。Edge 的 WebGL 检查加载四人，并核对打字、阅读、洗手与仰卧姿势。以下检查在 Node.js 24 下使用真实 Three.js 混合器逐人播放 22 段动画，检查手持道具、卧姿方向以及叠加层产生的头部与手臂角度和面部权重。

```powershell
node scripts/check_dorm_assets.mjs
```

暂存并重建资产可执行 `python scripts/build_dorm_assets.py --output .local/v3-assets`。完整运行时测试另见宿舍验收记录。

### 面部对照

使用 Node.js 24 和本机 Edge 执行以下命令会渲染八个固定机位的表情。测试锁定头部世界矩阵，测量每幅图与中性姿势的像素差异。在 320 × 256 单格中，虹膜向左、右、上、下独立运动分别改变 817、830、722、842 个像素，闭眼改变 1,015 个像素。皱眉和惊讶分别改变 5,350 和 7,557 个像素。这些动作对应实际网格形变，画面未转动摄像机或头骨。

```powershell
node scripts/check_face_render.mjs frontend/public/assets/resident-0.glb docs/qa/v3-facial-controls.png
```

[查看八种状态的实际渲染](qa/v3-facial-controls.png)
