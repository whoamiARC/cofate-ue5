# COFATE 场景与人物资产

资产库包含 37 个网页 3D 场景和 26 个人物预设。每张资产卡使用实际 GLB 渲染图，场景详情包含可旋转预览和俯视布局。场景和模型元数据保存在 [资产清单](../frontend/public/assets/v6/registry.json)。

## 空间参照

- 四人宿舍按两侧各两组床位、中央走道的结构制作。空间选用 3.8 × 5.6 米，床外廓和书桌按高校公开的家具尺寸取近似值。双人宿舍用 3.7 × 4.8 米，床与书桌分开。旧的独立平床四人间仍可加载。[长安大学四人间](https://xgb.chd.edu.cn/_upload/article/files/58/0e/3468502f4da891d9ea2b8a74e0de/e3296b96-478b-41f7-9567-b7c3df5687f2.pdf#page=13) [港中大（深圳）家具规格](https://diligentia.cuhk.edu.cn/page/958) [University of Evansville 平面](https://www.evansville.edu/residencelife/downloads/move-in-guides/hale-hall-move-in-guide.pdf)
- 开放办公室采用 19 × 13 米，配置不同朝向的工位组、会议区和休息区。图书馆将阅览位、书架和服务台分开。广场采用 25 × 20 米，留出公共通路，把部分座位放在边缘。[GSA 工作场所平面](https://content.govdelivery.com/attachments/USGSAIN/2023/07/26/file_attachments/2565597/Space%20Utilization%20%26%20Workplace%20Offerings%20Overview%20-%20PBS%20Customer%20Forum%20%281%29.pdf#page=16) [CUNY 建筑图书馆平面](https://library.ccny.cuny.edu/architecturelibrary/floorplan) [纽约市公共空间步行与座位参考](https://www.nyc.gov/assets/doh/downloads/pdf/environmental/active-design-guidelines-2025.pdf#page=131)
- 场景是项目原创的风格化设计。高校平面和规格作为建模参照。木地板和灰泥沿用 Poly Haven CC0 贴图，原始来源见 [基础资产授权](THREEJS_ASSETS.md)。场景的运行导航采用单一地面标高。宿舍上铺和阶梯教室高排属于建模区域，攀梯和多楼层行动仍需额外的导航与动画。

## 人物造型和授权

13 个男性模板与 13 个女性模板分别使用 Animated Men Pack 与 Animated Women Pack 的蒙皮网格。女性有独立体型、头部和发型，部分模板保留裙装和短裤的原始剪裁。每个模板绑定独立的面料配色和款式组合，场景中的同角色实例可变化剪裁与配色。工作台使用同一个模型和服装规则预览。两套古风服装采用项目原创剪裁。[Quaternius Animated Women Pack](https://quaternius.com/packs/animatedwomen.html) [CC0 女性模型 GLB 来源](https://poly.pizza/bundle/Animated-Women-Pack-HHSKxnk1mY)

## 构建与兼容

`scripts/v6_plans.mjs` 保存实际米制布局。GLB 与导航共用家具位置、旋转、障碍、走近点和座位。新版在 `/assets/v6/plans/`，原路径及旧导航仍供已有世界与回放读取。

```powershell
python scripts/build_dorm_assets.py --residents-only
node scripts/build_v6_assets.mjs
node scripts/check_v6_assets.mjs
node scripts/check_character_performance.mjs --bake-portraits
```

运行渲染检查时启动 Vite 5173，并安装 Microsoft Edge。新版 GLB 与缩略图供浏览器预览。Unreal 的原生场景、角色装配与串流配置见 [UE 工程说明](../COFATE-Unreal/README.md)。
