# COFATE 场景与人物设计资料

| 场景 | 设计参考 | 落到模型里的细节 |
| --- | --- | --- |
| 学生宿舍 | [长安大学宿舍指南](https://xgb.chd.edu.cn/_upload/article/files/58/0e/3468502f4da891d9ea2b8a74e0de/e3296b96-478b-41f7-9567-b7c3df5687f2.pdf)、[上海戏剧学院宿舍照片](https://iso.sta.edu.cn/_upload/article/files/01/28/ca322e394c9eb76a994d15439de6/0cca9f6d-9d18-42b7-9579-67d14fcc9a46.pdf#page=47) | 保留上床下桌、双人平床和四人平床三类布置。增加空调、床边插座、窗帘。四人平床增加洗漱区的镜柜和共用桌。 |
| 图书馆、实验室、办公室、餐饮 | [图书馆平面与阅览区](https://legacy.wbdg.org/FFC/AF/AFDG/ARCHIVES/library.pdf#page=14)、[教学实验室](https://legacy.wbdg.org/building-types/research-facilities/academic-laboratory)、[办公室](https://legacy.wbdg.org/building-types/office-building)、[餐饮空间](https://legacy.wbdg.org/space-types/food-service) | 归还车、资料处理点、实验台与通风柜、休息区、打印点和回收设施按用途布置。 |
| 街道、站点、公共空间 | [Global Street Design Guide 人行道设计](https://globaldesigningcities.org/publication/global-street-design-guide/designing-streets-people/designing-for-pedestrians/sidewalks/design-guidance/) | 候车区、导视、自行车架、街灯、触感提示和过街线结合人流摆放。 |
| 家庭、社区诊所、体育馆、数据机房 | [家庭厨房工作区](https://www.ikea.com/th/en/rooms/kitchen/how-to/how-to-plan-and-buy-ikea-kitchen-pubce9f3d40/)、[NHS 问诊空间平面](https://www.england.nhs.uk/wp-content/uploads/2021/05/HBN_00-03_Final.pdf#page=19)、[Sport England 体育馆指南](https://www.sportengland.org/guidance-and-support/facilities-and-planning/design-and-cost-guidance/sports-halls)、[美国能源部机房设计指南](https://www.energy.gov/sites/default/files/2024-07/best-practice-guide-data-center-design.pdf#page=18) | 分开备餐、烹饪和洗涤，区分候诊和诊室设备。增加器材柜及机房桥架，封闭机房和地铁空间的外窗。 |

资料用于校对布局和设施类型。三维家具和摆放使用项目内生成的几何。建模脚本在 `scripts/v6_scene_details.mjs`、`scripts/v6_fixtures.mjs` 和 `scripts/build_dorm_assets.py`。沿用的材质来源见 [V6 资产登记](V6_ASSETS.md)。

## 社区街角

社区街角按入户、步行、临时停车和绿化组织空间，增加单元门雨棚、阳台、空调外机和雨水口。沥青和混凝土砖墙的色彩与法线贴图源自 Poly Haven，按 CC0 使用并缩小后打进 GLB。街角和其他室外地图使用有漫射天光的日间照明，封闭室内使用分布式顶灯。

[小区出入口与道路设计](https://zjj.luan.gov.cn/public/6608291/10225209.html) · [沥青](https://polyhaven.com/a/asphalt_01) · [混凝土砖墙](https://polyhaven.com/a/concrete_brick_wall_001) · [Poly Haven 许可](https://polyhaven.com/license)

## 海城近景贴图

海城近景复用沥青和混凝土砖墙贴图，并加入人行道铺砖和草地的实拍贴图。颜色和法线贴图缩至 512 像素，压缩为 WebP，随项目发布。在网页进入街道近景时加载。资源均采用 CC0 授权。

[Asphalt 01](https://polyhaven.com/a/asphalt_01) · [Concrete Brick Wall 001](https://polyhaven.com/a/concrete_brick_wall_001) · [Pavement 04](https://polyhaven.com/a/pavement_04) · [Leafy Grass](https://polyhaven.com/a/leafy_grass) · [Poly Haven 许可](https://polyhaven.com/license)

## 人物肖像

内置图像生成工具按校园、办公室、城市和居家四张排版稿制作。提示词以每个虚构人物的年龄、性别、脸型、发型、职业服装和生活环境分别描述，要求自然窗光、保留皮肤纹理、半身端正取景、无文字、每格一个人。居家排版稿另包含历史模板藏书人与行旅信使。

导出文件在 `frontend/public/assets/character-portraits`，按模板 ID 命名。角色肖像表达人物设定，Unreal 全身图由实际三维模型拍摄。两者目前使用不同的资产，脸部细节仍有差异。
