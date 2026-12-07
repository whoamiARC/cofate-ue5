export type Profile = {
  outfit?: string;
  outfit_color?: string | null;
  appearance_description?: string;
  name: string;
  personality: string;
  goal: string;
  appearance: number;
};
export type FixturePlan = {
  id: string;
  kind: "workbench" | "bench" | "bed" | "storage" | "machine" | "building" |
    "tree" | "water" | "vehicle" | "stall" | "monument" | "plant";
  label: string;
  position: [number, number];
  size: [number, number];
  heading: number;
};
export type ScenePlan = {
  name: string;
  setting: "indoor" | "outdoor";
  palette: "urban" | "industrial" | "forest" | "snow" | "ocean" | "desert" | "warm";
  width: number;
  depth: number;
  fixtures: FixturePlan[];
};
export type CityLocation = { id: string; name: string; point: [number, number]; color: string };
export type CityLayout = { bounds: [number, number, number, number]; locations: CityLocation[]; capacity: number };
export type DialoguePair = { speaker: string; listener: string };
export type BuildingKind = "house" | "workshop" | "storehouse" | "meeting_hall";
export type ConstructionBuilding = {
  plot: string;
  kind: BuildingKind;
  status: "queued" | "travelling" | "building" | "completed";
  progress: number;
  workers: string[];
};
export type ConstructionLand = {
  capacity: number;
  plots: Record<string, [number, number]>;
  materials: { wood: number; stone: number };
  buildings: Record<string, ConstructionBuilding>;
  recipes: Record<BuildingKind, { label: string; size: [number, number]; wood: number; stone: number; seconds: number }>;
};
export type WorldEvent = {
  id: string;
  text: string;
  source: string;
  at: string;
  clock_kind?: "legacy_wall" | "simulation";
  speech: string;
  speech_duration?: number | null;
  actor?: string;
  target?: string;
  conversation_id?: string;
};
export type Agent = Profile & {
  id: string;
  visual_appearance?: number;
  identity: string;
  action: string;
  emotion: string;
  plan: string;
  position: [number, number];
  heading: number;
  gaze_target?: string | null;
  travel?: {
    to: [number, number];
    points?: [number, number][];
    start?: number;
    leg?: number;
  };
  posture?: string;
  mood?: { kind: string; intensity: number; cause: string };
  gesture?: string;
  needs?: Record<string, number>;
  activity?: {
    kind: string;
    next: string;
    location?: string;
    status: string;
    ends: number;
  };
  speech: string;
  speech_duration?: number | null;
  speaker_time: string | null;
  memory: WorldEvent[];
  relations: Record<
    string,
    {
      familiarity: number;
      last_event: string;
      affinity?: number;
      trust?: number;
      respect?: number;
      tension?: number;
      closeness?: number;
    }
  >;
  action_id: string;
  voice?: string;
  model?: string;
  pose_phase?: number;
  motion_preview?: [number, number, number][];
  motion_history?: [number, number, number][];
  height?: number;
  seat?: [number, number, number];
  bed?: [number, number, number];
  wardrobe_variant?: number;
  construction_site?: string;
};
export type Runtime = {
  waiting_for_model?: boolean;
  clock?: { wall_time?: string; active_wall_seconds?: number };
  revision: number;
  world: {
    id: string;
    name: string;
    status: string;
    role: string;
    simulated_at: string;
    time_scale: number;
  };
  state: {
    scene_name?: string;
    asset_id?: string;
    scene_model?: string;
    generated_scene?: ScenePlan;
    city?: CityLayout;
    active_dialogue?: DialoguePair;
    construction?: ConstructionLand;
    agents: Agent[];
    objects?: Record<
      string,
      { resource: string; label?: string; seat?: number[]; keyboard?: [number, number, number]; posture?: string; occupancy: string | null }
    >;
    rule: string;
    ai_error: string;
    tick: number;
  };
  events: WorldEvent[];
  ai_configured: boolean;
  ai_calls_enabled: boolean;
  last_tick: string | null;
};
export const verbs: Record<string, string> = {
  idle: "站立",
  walk_to: "行走",
  sit_down: "坐下",
  lie_down: "躺到床上",
  stand_up: "起身",
  turn_to: "转身",
  talk: "说话",
  listen: "倾听",
  smile: "微笑",
  typing: "用电脑",
  drinking: "喝水",
  eating: "吃饭",
  build: "施工",
};
export const statuses: Record<string, string> = {
  CREATED: "待启动",
  RUNNING: "运行中",
  PAUSED: "已暂停",
};
export const activities: Record<string, string> = {
  working: "处理项目工作",
  coordination: "沟通项目进展",
  survey: "现场调研",
  gaming: "玩电脑游戏",
  studying: "学习",
  phone: "看手机",
  tidying: "整理",
  sleeping: "睡觉",
  resting: "休息",
  reading: "读书",
  drinking: "喝水",
  eating: "吃饭",
  washing: "洗漱",
  window: "看窗外",
  door: "到门口走动",
  social: "社交",
  typing: "用电脑",
  using_phone: "看手机",
  tidy: "整理",
  wash: "洗漱",
  lying: "躺卧",
  sit: "坐着",
};
export const needNames: Record<string, string> = {
  hunger: "饥饿",
  thirst: "口渴",
  energy: "精力",
  sleepiness: "困倦",
  social_need: "社交需求",
  stress: "压力",
  boredom: "无聊",
  hygiene: "清洁需求",
  focus: "专注",
  comfort: "舒适",
};
export const locations: Record<string, string> = {
  northwest: "西北过道",
  northeast: "东北过道",
  southwest: "西南过道",
  southeast: "东南过道",
  center: "宿舍中央",
};
