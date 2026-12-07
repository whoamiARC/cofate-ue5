import { useSyncExternalStore } from "react";

export const languages = [
  ["zh-CN", "简体中文"], ["en-US", "English"], ["ja-JP", "日本語"],
] as const;
export type Language = (typeof languages)[number][0];

const words: Record<string, readonly [string, string]> = {
  "语言": ["Language", "言語"],
  "时区": ["Time zone", "タイムゾーン"],
  "语言与时区": ["Language and time zone", "言語とタイムゾーン"],
  "跟随设备": ["Use device time zone", "端末のタイムゾーン"],
  "搜索时区": ["Search time zones", "タイムゾーンを検索"],
  "世界时间": ["World time", "ワールド時刻"],
  "现实时间": ["Current local time", "現実の現在時刻"],
  "现实运行时长": ["Active run time", "実際の稼働時間"],
  "{n} 天": ["{n}d", "{n}日"],
  "运行中": ["Running", "実行中"],
  "已暂停": ["Paused", "一時停止中"],
  "待启动": ["Ready", "開始待ち"],
  "开始运行": ["Start world", "開始"],
  "暂停世界": ["Pause world", "一時停止"],
  "恢复运行": ["Resume world", "再開"],
  "运行倍率": ["Speed", "進行速度"],
  "保存快照": ["Save snapshot", "スナップショットを保存"],
  "世界模式": ["World mode", "ワールドモード"],
  "Observer": ["Observer", "観察者"],
  "Creator": ["Creator", "制作者"],
  "Participant": ["Participant", "参加者"],
  "工作台设置": ["World settings", "ワールド設定"],
  "退出世界": ["Exit world", "ワールドを退出"],
  "返回工作空间": ["Back to workspace", "ワークスペースに戻る"],
  "模拟录像": ["Replay", "リプレイ"],
  "世界成员": ["Residents", "住民"],
  "世界详情面板": ["World details", "ワールド詳細"],
  "人物": ["Residents", "人物"],
  "档案": ["Profile", "プロフィール"],
  "对话": ["Dialogue", "会話"],
  "人物档案": ["Resident profile", "人物プロフィール"],
  "事件与对话": ["Events and dialogue", "出来事と会話"],
  "世界创建后，运行和人物互动会记录在这里。": ["World events and conversations appear here.", "ワールドの出来事と会話がここに表示されます。"],
  "3D 世界场景": ["3D world", "3D ワールド"],
  "场景有新版": ["Scene update available", "シーンの更新があります"],
  "加载新版": ["Load update", "更新を読み込む"],
  "视角操作": ["Camera controls", "カメラ操作"],
  "场景全屏": ["Fullscreen scene", "シーンを全画面表示"],
  "退出全屏": ["Exit fullscreen", "全画面表示を終了"],
  "实时对白语音": ["Live dialogue audio", "会話のリアルタイム音声"],
  "旋转": ["Rotate", "回転"],
  "平移": ["Pan", "平行移動"],
  "俯视": ["Top view", "上面表示"],
  "复位": ["Reset", "リセット"],
  "复位视角": ["Reset camera", "カメラをリセット"],
  "跟随 {name}": ["Following {name}", "{name}を追尾中"],
  "停止跟随": ["Stop following", "追尾を停止"],
  "拖动环绕人物 · 滚轮或双指缩放": ["Drag to orbit · Scroll or pinch to zoom", "ドラッグで回転・スクロールまたはピンチで拡大縮小"],
  "人物头顶对白": ["Dialogue above residents", "住民の頭上の会話"],
  "当前对话双方": ["Current speaker and listener", "発話者と聞き手"],
  "海城画质": ["Haicheng graphics", "海城の画質"],
  "自动 · 近景清晰": ["Auto · Sharp close-ups", "自動・近景を高画質に"],
  "清晰优先": ["Prioritize clarity", "画質を優先"],
  "流畅优先": ["Prioritize smoothness", "滑らかさを優先"],
  "查看完整对话": ["Read full dialogue", "会話の全文を読む"],
  "查看对话记录": ["View dialogue history", "会話履歴を表示"],
  "城区地图": ["City map", "市街地マップ"],
  "城区导航": ["City navigation", "市街地ナビゲーション"],
  "街区和人物位置": ["Districts and resident locations", "地区と住民の位置"],
  "海城俯视地图": ["Haicheng overhead map", "海城の俯瞰地図"],
  "前往{name}": ["Go to {name}", "{name}へ移動"],
  "定位 {name}": ["Locate {name}", "{name}の位置を表示"],
  "老城市集": ["Old Town Market", "旧市街市場"],
  "市民广场": ["Civic Square", "市民広場"],
  "商务中心": ["Business District", "ビジネス街"],
  "梧桐社区": ["Wutong Neighborhood", "梧桐住宅街"],
  "中央公交站": ["Central Bus Station", "中央バスターミナル"],
  "滨河公园": ["Riverside Park", "リバーサイド公園"],
  "海城 · 开放城市": ["Haicheng · Open City", "海城・オープンシティ"],
  "大学四人宿舍 · 上床下桌": ["Four-person university dorm · Loft beds", "大学の4人部屋・ロフトベッド"],
  "创建世界": ["Create world", "ワールドを作成"],
  "基本信息": ["Basics", "基本情報"],
  "选择场景": ["Choose scene", "シーン選択"],
  "添加人物": ["Choose residents", "住民の選択"],
  "自定义人物": ["Customize residents", "住民のカスタマイズ"],
  "世界规则": ["World rules", "ワールドのルール"],
  "第 {step} / {total} 步 · {title}": ["Step {step} of {total} · {title}", "ステップ {step} / {total} · {title}"],
  "创建进度": ["Creation progress", "作成の進捗"],
  "关闭": ["Close", "閉じる"],
  "上一步": ["Back", "戻る"],
  "下一步": ["Next", "次へ"],
  "创建并进入世界": ["Create and enter world", "作成してワールドに入る"],
  "正在创建…": ["Creating…", "作成中…"],
  "世界名称": ["World name", "ワールド名"],
  "描述": ["Description", "説明"],
  "场景": ["Scene", "シーン"],
  "选择初始人物，也可以创建空世界。": ["Choose starting residents, or create an empty world.", "最初の住民を選択できます。空のワールドも作成できます。"],
  "空世界，可在 Creator 模式添加人物。": ["Add residents later in Creator mode.", "住民は制作者モードで後から追加できます。"],
  "人物 {n}": ["Resident {n}", "住民 {n}"],
  "人物外观": ["Appearance", "外見"],
  "人物服装": ["Outfit", "服装"],
  "按人物身份搭配": ["Match the resident's role", "役割に合った服装"],
  "男性": ["Male", "男性"],
  "女性": ["Female", "女性"],
  "名称": ["Name", "名前"],
  "性格": ["Personality", "性格"],
  "目标": ["Goal", "目標"],
  "规则": ["Rules", "ルール"],
  "私人": ["Private", "非公開"],
  "创建后开始自主生活": ["Start the simulation after creation", "作成後にシミュレーションを開始"],
  "关闭页面后模拟继续，社交决策会使用为此世界配置的模型额度。": ["The simulation continues after you close the page. Social decisions use the configured model quota.", "ページを閉じてもシミュレーションは継続します。社会的な判断には設定済みモデルの利用枠が使われます。"],
  "空世界": ["Empty world", "空のワールド"],
  "工作空间": ["Workspace", "ワークスペース"],
  "我的世界": ["My worlds", "マイワールド"],
  "人物模板库": ["Character templates", "人物テンプレート"],
  "场景资源库": ["Scene library", "シーンライブラリ"],
  "3D资产库": ["3D assets", "3D アセット"],
  "我的人物": ["My characters", "マイキャラクター"],
  "我的场景": ["My scenes", "マイシーン"],
  "生命实验室": ["Life lab", "ライフラボ"],
  "现实推演中心": ["Scenario studio", "シナリオスタジオ"],
  "研究实验室": ["Research lab", "研究ラボ"],
  "分享给我": ["Shared with me", "共有アイテム"],
  "使用情况": ["Usage", "使用状況"],
  "账号设置": ["Account settings", "アカウント設定"],
  "模拟": ["Simulation", "シミュレーション"],
  "管理": ["Account", "管理"],
  "首页": ["Home", "ホーム"],
  "世界": ["Worlds", "ワールド"],
  "创建": ["Create", "作成"],
  "资源": ["Assets", "アセット"],
  "快捷导航": ["Quick navigation", "クイックナビ"],
  "主导航": ["Main navigation", "メインナビ"],
  "切换导航": ["Toggle navigation", "ナビゲーション切替"],
  "关闭导航菜单": ["Close navigation", "ナビを閉じる"],
  "关闭侧栏": ["Close sidebar", "サイドバーを閉じる"],
  "展开导航": ["Expand navigation", "ナビを展開"],
  "折叠导航": ["Collapse navigation", "ナビを折りたたむ"],
  "退出登录": ["Sign out", "ログアウト"],
  "搜索": ["Search", "検索"],
  "搜索工作空间": ["Search workspace", "ワークスペースを検索"],
  "通知": ["Notifications", "通知"],
  "查看通知": ["Show notifications", "通知を表示"],
  "切换浅色模式": ["Switch to light mode", "ライトモードに切替"],
  "切换深色模式": ["Switch to dark mode", "ダークモードに切替"],
  "账号资料": ["Account profile", "アカウント情報"],
  "模型设置": ["Model settings", "モデル設定"],
  "AI 已暂停": ["AI paused", "AI 停止中"],
  "AI 已启用": ["AI enabled", "AI 有効"],
  "AI 调用": ["AI calls", "AI 呼び出し"],
  "暂停全部 AI 调用": ["Pause all AI calls", "すべての AI 呼び出しを停止"],
  "恢复 AI 调用": ["Resume AI calls", "AI 呼び出しを再開"],
  "{n} 个世界": ["{n} worlds", "{n}件のワールド"],
  "创建你的第一个私人世界。": ["Create your first private world.", "最初の非公開ワールドを作成しましょう。"],
  "目前没有共享给你的世界。": ["No worlds have been shared with you yet.", "共有されたワールドはまだありません。"],
  "自定义 3D 场景": ["Custom 3D scene", "カスタム 3D シーン"],
  "编辑": ["Edit", "編集"],
  "删除": ["Delete", "削除"],
  "OWNER": ["Owner", "所有者"],
  "EDITOR": ["Editor", "編集者"],
  "VIEWER": ["Viewer", "閲覧者"],
  "例如：晚上十点后保持安静": ["For example, quiet hours after 10 PM", "例：午後10時以降は静かにする"],
  "{n} 个模型": ["{n} models", "{n}件のモデル"],
  "连接模型": ["Connect a model", "モデルを接続"],
  "数字生命与现实推演": ["Digital lives and scenario simulation", "デジタルライフとシナリオシミュレーション"],
  "你想模拟什么？": ["What do you want to simulate?", "何をシミュレーションしますか？"],
  "描述你想模拟的现实情况……": ["Describe the situation you want to simulate…", "シミュレーションしたい状況を説明してください…"],
  "从模板开始": ["Start from a template", "テンプレートから始める"],
  "创建空世界": ["Create an empty world", "空のワールドを作成"],
  "生成世界": ["Generate world", "ワールドを生成"],
  "最近的世界": ["Recent worlds", "最近のワールド"],
  "查看全部": ["View all", "すべて表示"],
  "创建世界后，可在这里继续观察它。": ["Your worlds will appear here once created.", "作成したワールドがここに表示されます。"],
  "最近的模拟": ["Recent simulations", "最近のシミュレーション"],
  "推演中心": ["Scenario studio", "シナリオスタジオ"],
  "已生成的模拟项目将显示在这里。": ["Generated simulations will appear here.", "生成したシミュレーションがここに表示されます。"],
  "场景与人物": ["Scenes and characters", "シーンと人物"],
  "资源库": ["Asset library", "アセットライブラリ"],
  "浏览 {n} 个数字人物": ["Browse {n} characters", "{n}人のキャラクターを見る"],
  "正在读取账号…": ["Loading account…", "アカウントを読み込み中…"],
  "重新加载": ["Reload", "再読み込み"],
  "邮箱": ["Email", "メールアドレス"],
  "密码": ["Password", "パスワード"],
  "登录工作台": ["Sign in to workspace", "ワークスペースにログイン"],
  "登录": ["Sign in", "ログイン"],
  "创建账号": ["Create account", "アカウントを作成"],
  "设置新密码": ["Set a new password", "新しいパスワードを設定"],
  "重置密码": ["Reset password", "パスワードをリセット"],
  "注册": ["Register", "登録"],
  "忘记密码？": ["Forgot password?", "パスワードを忘れましたか？"],
  "目前仅限受邀账号登录。": ["Sign-in is currently by invitation.", "現在は招待されたアカウントのみログインできます。"],
  "处理中…": ["Working…", "処理中…"],
  "返回登录": ["Back to sign-in", "ログインに戻る"],
  "连接不稳定？打开备用入口": ["Connection problems? Open the alternate site", "接続が不安定ですか？予備サイトを開く"],
  "请求未完成，请检查网络连接后重试。": ["The request could not complete. Check your connection and try again.", "リクエストが完了しませんでした。接続を確認して再試行してください。"],
  "服务暂时不可用，请稍后重试。": ["The service is temporarily unavailable. Try again shortly.", "サービスを一時的に利用できません。しばらくして再試行してください。"],
  "请重新登录": ["Please sign in again", "もう一度ログインしてください"],
  "请检查{field}": ["Check {field}", "{field}を確認してください"],
  "第 {n} 位人物的{field}": ["resident {n}'s {field}", "{n}人目の住民の{field}"],
  "请检查提交的信息": ["Check the submitted details", "入力内容を確認してください"],
  "请求失败": ["Request failed", "リクエストに失敗しました"],
  "最多 {n} 个字符": ["maximum {n} characters", "最大{n}文字"],
  "请填写此项": ["this field is required", "必須項目です"],
  "请缩短人物列表": ["choose fewer residents", "住民数を減らしてください"],
};

export function translate(language: Language, key: string, vars: Record<string, string | number> = {}) {
  const plain = language === "zh-CN" ? key : words[key]?.[language === "en-US" ? 0 : 1] ?? key;
  return plain.replace(/\{(\w+)\}/g, (match, name) => name in vars ? String(vars[name]) : match);
}

const prefKey = "cofate-display";
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const timeZones = (Intl as typeof Intl & { supportedValuesOf?: (key: "timeZone") => string[] }).supportedValuesOf?.("timeZone") ??
  ["Asia/Shanghai", "Asia/Tokyo", "Asia/Singapore", "Asia/Kolkata", "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "America/Toronto", "Australia/Sydney", "Pacific/Auckland"];
const favorites = ["UTC", deviceZone, "Asia/Shanghai", "Asia/Tokyo", "Europe/London", "America/New_York", "America/Los_Angeles"];
export const availableZones = Array.from(new Set([...favorites, ...timeZones]));
const initial = { language: "zh-CN" as Language, zone: "" };
function readPreferences() {
  try {
    const value = JSON.parse(localStorage.getItem(prefKey) || "{}");
    const language = languages.find(([key]) => value.language === key)?.[0] ?? initial.language;
    const zone = typeof value.zone === "string" && availableZones.includes(value.zone) ? value.zone : "";
    return { language, zone };
  } catch {
    return initial;
  }
}
let preferences = typeof window === "undefined" ? initial : readPreferences();
const subscribers = new Set<() => void>();
function publish() {
  if (typeof document !== "undefined") document.documentElement.lang = preferences.language;
  for (const listener of subscribers) listener();
}
if (typeof window !== "undefined") {
  publish();
  window.addEventListener("storage", (event) => {
    if (event.key !== prefKey) return;
    preferences = readPreferences();
    publish();
  });
}
const subscribe = (listener: () => void) => {
  subscribers.add(listener);
  return () => subscribers.delete(listener);
};

export function currentLanguage() { return preferences.language; }
export function savePreferences(next: Partial<typeof initial>) {
  preferences = { ...preferences, ...next };
  try { localStorage.setItem(prefKey, JSON.stringify(preferences)); } catch { /* session-only preference */ }
  publish();
}

export function useDisplayPreferences() {
  const { language, zone } = useSyncExternalStore(subscribe, () => preferences, () => initial);
  return { language, zone, timeZone: zone || deviceZone, t: (key: string, vars?: Record<string, string | number>) => translate(language, key, vars) };
}
