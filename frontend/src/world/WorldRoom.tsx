import { SimulationClock, useClockDisplay } from "./clock";
import { outfits, outfitFor, costumeImage } from "./wardrobe";
import { Dialogue } from "./Dialogue";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Crosshair, Maximize, Minimize, Move, PanelLeft, PanelRight, Rotate3D, RotateCcw, Scan, Settings2, Volume2, VolumeX } from "lucide-react";
import { AICallSwitch } from "../AICallSwitch";
import { DisplaySettings } from "../DisplaySettings";
import { useDisplayPreferences } from "../displayLocale";
import { api, apiResponse, setAICalls } from "../identity";
import { followRuntime } from "./runtimeFeed";
import { AppLink } from "../navigation";
import { unrealSceneImage } from "./unrealPreviews";
import { WorldExit } from "./WorldExit";
import { SceneLoading } from "./SceneLoading";
import { useSceneFullscreen } from "./useSceneFullscreen";
import { useLiveDialogue } from "./useLiveDialogue";
import { CityMap } from "./CityMap";
import { ConstructionBoard } from "./ConstructionBoard";
import type { CityQuality } from "./MobileCityScene";
import type { RendererGrant, WorldOpening } from "./worldOpening";
import { activities, needNames } from "./types";
import type { Profile, Runtime } from "./types";
import { locations, statuses, verbs } from "./types";
import "./room.css";
const WorldCanvas = lazy(() => import("./WorldCanvas").then((m) => ({ default: m.WorldCanvas })));
const UnrealPlayer = lazy(() => import("./UnrealPlayer").then((m) => ({ default: m.UnrealPlayer })));
const modes = ["Observer", "Creator", "Participant"] as const;
type ClockChange = {
  revision: number;
  clock: NonNullable<Runtime["clock"]> & {
    sim_time: string;
    time_scale: number;
    simulation_status: string;
  };
};
function runDuration(ms: number, dayLabel: (days: number) => string) {
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  const clock = [hours, minutes, seconds % 60].map((part) => String(part).padStart(2, "0")).join(":");
  return days ? `${dayLabel(days)} ${clock}` : clock;
}
function clockFormatter(language: string, timeZone: string) {
  return new Intl.DateTimeFormat(language, { timeZone, hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
function WorldTime({ clock, scale, status }: { clock: SimulationClock; scale: number; status: string }) {
  const { world, wall, active } = useClockDisplay(clock);
  const { language, timeZone, t } = useDisplayPreferences();
  const timeOfDay = useMemo(() => clockFormatter(language, timeZone), [language, timeZone]);
  const date = useMemo(() => new Intl.DateTimeFormat(language, { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }), [language, timeZone]);
  return (
    <dl className="world-clock-readout" aria-label={`${t("世界时间")} · ${t("现实时间")}`}>
      <div>
        <dt>{t("世界时间")} · {scale}×</dt>
        <dd><time dateTime={new Date(world).toISOString()}>{timeOfDay.format(world)}</time><small>{date.format(world)}</small></dd>
      </div>
      <div>
        <dt>{t("现实时间")}</dt>
        <dd><time dateTime={new Date(wall).toISOString()}>{timeOfDay.format(wall)}</time><small>{date.format(wall)} <bdi>{timeZone.replaceAll("_", " ")}</bdi></small></dd>
      </div>
      <div className="world-clock-duration">
        <dt>{t("现实运行时长")} <small>{t(statuses[status] || status)}</small></dt>
        <dd>{active == null ? "—" : <time dateTime={`PT${Math.floor(active / 1000)}S`}>{runDuration(active, (n) => t("{n} 天", { n }))}</time>}</dd>
      </div>
    </dl>
  );
}

function SceneReleaseNotice({ busy }: { busy: boolean }) {
  const { t } = useDisplayPreferences();
  const [updated, setUpdated] = useState(false);
  useEffect(() => {
    const selector = 'script[type="module"][src^="/assets/index-"]';
    const current = document.querySelector(selector)?.getAttribute("src");
    if (!current || updated) return;
    const stop = new AbortController();
    let lastCheck = -Infinity;
    async function check() {
      const now = performance.now();
      if (document.visibilityState !== "visible" || now - lastCheck < 3000) return;
      lastCheck = now;
      try {
        const response = await fetch(import.meta.env.BASE_URL, { cache: "no-store", signal: stop.signal });
        if (!response.ok) return;
        const shell = new DOMParser().parseFromString(await response.text(), "text/html");
        const available = shell.querySelector(selector)?.getAttribute("src");
        if (available && available !== current && !stop.signal.aborted) setUpdated(true);
      } catch {
        // Keep running while offline; retry when the scene is visible again.
      }
    }
    void check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    const timer = window.setInterval(check, 60000);
    return () => {
      stop.abort();
      window.clearInterval(timer);
      window.removeEventListener("pageshow", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [updated]);
  if (!updated) return null;
  return <div className="scene-release-notice">
    <span role="status">{t("场景有新版")}</span>
    <button type="button" disabled={busy} onClick={() => window.location.reload()}>{t("加载新版")}</button>
  </div>;
}

export default function WorldRoom({ id, opening }: { id: string; opening: WorldOpening }) {
  const { language, timeZone, t } = useDisplayPreferences();
  const timeOfDay = useMemo(() => clockFormatter(language, timeZone), [language, timeZone]);
  const base = "/worlds/" + id;
  const [runtime, setRuntime] = useState<Runtime | null>(null),
    [selected, select] = useState(""),
    [mode, setMode] = useState<(typeof modes)[number]>("Observer");
  const [error, fail] = useState(""),
    [loadingError, offline] = useState(""),
    [busy, wait] = useState(false),
    [reset, home] = useState(0),
    [dialog, open] = useState(false);
  const [renderer, setRenderer] = useState<RendererGrant | null>(null);
  const [cameraMode, setCameraMode] = useState<"orbit" | "pan">("orbit");
  const [cameraView, setCameraView] = useState<"overview" | "top" | "street">("overview");
  const [cameraFocus, setCameraFocus] = useState<{ point: [number, number]; span: number }>();
  const [followId, setFollowId] = useState<string>();
  const [cityQuality, setCityQuality] = useState<CityQuality>(() => {
    const saved = localStorage.getItem("cofate-city-quality");
    return saved === "clear" || saved === "smooth" ? saved : "auto";
  });
  const fullscreen = useSceneFullscreen();
  const [rendererAttempt, setRendererAttempt] = useState(0);
  const [webPreview, setWebPreview] = useState(false);
  const [hideMembers, setHideMembers] = useState(false);
  const [hideInspector, setHideInspector] = useState(false);
  const [compactPanel, setCompactPanel] = useState<"members" | "inspector" | "timeline">("members");
  const [membersWidth, setMembersWidth] = useState(198);
  const [inspectorWidth, setInspectorWidth] = useState(290);
  const [action, act] = useState("walk_to"),
    [spot, place] = useState("center"),
    [seat, pickSeat] = useState(""),
    [to, target] = useState(""),
    [message, say] = useState(""),
    [defaults, setDefaults] = useState<Profile[]>([]);
  const seq = useRef(0);
  const [clock] = useState(() => new SimulationClock());
  const liveDialogue = useLiveDialogue(id, runtime?.events, runtime?.state.agents,
    runtime?.world.status === "RUNNING" && runtime.world.time_scale === 1 && !dialog, clock);
  const latestRevision = useRef(-1);
  function display(data: Runtime) {
    if (data.revision < latestRevision.current) return;
    latestRevision.current = data.revision;
    clock.sync(
      data.world.simulated_at,
      data.world.time_scale,
      data.world.status === "RUNNING",
      data.clock,
    );
    setRuntime((old) =>
      old && old.world.id === data.world.id && old.revision > data.revision
        ? old
        : data,
    );
    offline("");
    select((old) =>
      data.state.agents.some((a) => a.id === old)
        ? old
        : data.state.agents[0]?.id || "",
    );
  }
  async function refresh(signal?: AbortSignal) {
    const n = ++seq.current;
    try {
      const response = await apiResponse(base + "/runtime", "GET", undefined, signal);
      const data = await response.json() as Runtime;
      if (n === seq.current) {
        display(data);
      }
    } catch (e) {
      if (n === seq.current && !signal?.aborted && latestRevision.current < 0)
        offline((e as Error).message);
    }
  }
  useEffect(() => {
    setWebPreview(false);
    setRenderer(null);
  }, [id]);
  useEffect(() => {
    const controller = new AbortController();
    const renderGrant = (cached?: WorldOpening["renderer"]) =>
      (cached ?? api<RendererGrant>(base + "/renderer", "GET", undefined, controller.signal))
        .then((data) => {
          if (controller.signal.aborted) return;
          if (!data) throw new Error("无法读取 Unreal 串流状态");
          if (
            data.engine === "unreal" &&
            !/^\/unreal-player\/(?:[0-9a-f-]{36}\/)?$/.test(data.player)
          )
            throw new Error("无效的 Unreal 串流地址");
          setRenderer(data);
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setRenderer({ engine: "unavailable", reason: "无法读取 Unreal 串流状态" });
        });
    void renderGrant(rendererAttempt === 0 ? opening.renderer : undefined);
    const grantTimer = window.setInterval(() => void renderGrant(), 600000);
    return () => {
      controller.abort();
      clearInterval(grantTimer);
    };
  }, [base, opening, rendererAttempt]);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    void opening.snapshot.then((data) => {
      if (controller.signal.aborted) return;
      if (data) display(data);
      else if (latestRevision.current < 0) void refresh(controller.signal);
    });
    async function watch() {
      let retry = 250;
      try {
        await followRuntime(base, controller.signal, display);
      } catch {
        if (controller.signal.aborted) return;
        await refresh(controller.signal);
        retry = 2000;
      }
      if (!controller.signal.aborted) timer = window.setTimeout(watch, retry);
    }
    void watch();
    return () => {
      controller.abort();
      seq.current++;
      clearTimeout(timer);
    };
  }, [id, opening]);
  const cityPreset = runtime?.state.city ? runtime.state.asset_id : undefined;
  useEffect(() => {
    const controller = new AbortController();
    api<Profile[]>("/worlds/defaults/residents" + (cityPreset ? "?asset_id=" + encodeURIComponent(cityPreset) : ""),
      "GET", undefined, controller.signal)
      .then((profiles) => { if (!controller.signal.aborted) setDefaults(profiles); })
      .catch(() => {});
    return () => controller.abort();
  }, [cityPreset]);
  async function send(path: string, data?: unknown, method = "POST", clockCommand = false) {
    wait(true);
    fail("");
    try {
      const result = await api<ClockChange | undefined>(base + "/" + path, method, data);
      if (clockCommand && result?.clock) {
        const { clock: next, revision } = result;
        if (revision >= latestRevision.current) {
          latestRevision.current = revision;
          clock.sync(next.sim_time, next.time_scale, next.simulation_status === "RUNNING", next);
          setRuntime((current) => current && current.revision <= revision ? {
            ...current,
            revision,
            clock: next,
            world: { ...current.world, simulated_at: next.sim_time, time_scale: next.time_scale, status: next.simulation_status },
          } : current);
        }
        void refresh();
      } else {
        await refresh();
      }
      return true;
    } catch (e) {
      fail((e as Error).message);
      return false;
    } finally {
      wait(false);
    }
  }
  if (!runtime)
    return (
      <main className="room loadingroom">
        <WorldExit />
        <p role="status">{loadingError || "正在读取世界快照…"}</p>
      </main>
    );
  const { world, state, events } = runtime;
  const city = state.city;
  const destinations = city ? city.locations.map(({ id, name }) => [id, name]) : Object.entries(locations);
  const walkTo = destinations.some(([id]) => id === spot) ? spot : destinations[0][0];
  const capacity = city?.capacity ?? state.construction?.capacity ?? 4;
  const showPreview = !!state.generated_scene || webPreview || renderer?.engine === "web" ||
    (!!followId && renderer?.engine === "unreal");
  const sceneCover = city ? "/assets/v6/city/haicheng.png" : unrealSceneImage(state.asset_id);
  const actor = state.agents.find((a) => a.id === selected);
  const canEdit = ["OWNER", "EDITOR"].includes(world.role),
    canChat = canEdit || world.role === "PARTICIPANT";
  const others = state.agents.filter((a) => a.id !== selected);
  const recipient = others.find((a) => a.id === to)?.id || others[0]?.id || "";
  const seats = new Map<string, string | null>();
  const beds = new Map<string, string | null>();
  for (const obj of Object.values(state.objects || {})) {
    if (obj.seat)
      seats.set(obj.resource, obj.occupancy || seats.get(obj.resource) || null);
    if (obj.posture === "reclined")
      beds.set(obj.resource, obj.occupancy || beds.get(obj.resource) || null);
  }
  const benches = [
    ...new Set(
      [...seats.keys()]
        .filter((k) => /^(lounge|bench)_/.test(k))
        .map((k) => k.replace(/_right$/, "")),
    ),
  ].sort();
  const chairKeys = [...seats.keys()]
    .filter((k) => !/^(lounge|bench)_/.test(k))
    .sort();
  function seatName(key: string) {
    const index = benches.indexOf(key.replace(/_right$/, ""));
    if (index < 0) return "椅子 " + (chairKeys.indexOf(key) + 1);
    return (
      (key.startsWith("lounge") ? "沙发 " : "长椅 ") +
      (index + 1) +
      (key.endsWith("_right") ? " · 右座" : " · 左座")
    );
  }
  const control =
    world.status === "RUNNING"
      ? "pause"
      : world.status === "PAUSED"
        ? "resume"
        : "start";
  const ai = !runtime.ai_calls_enabled
    ? "所有 AI 调用已暂停"
    : runtime.ai_configured
    ? state.ai_error ||
      (runtime.waiting_for_model ? "等待模型计算" : "AI 模型已配置")
    : "尚未配置模型，请在账号设置中添加";
  const stale =
    world.status === "RUNNING" &&
    (!runtime.last_tick || Date.now() - Date.parse(runtime.last_tick) > 45000);
  function choose(who: string) {
    select(who);
    pickSeat("");
    target("");
    say("");
  }
  function followPerson(who: string) {
    choose(who);
    setFollowId(who);
    setCameraMode("orbit");
    home((n) => n + 1);
    if (window.matchMedia("(max-width: 1200px)").matches) {
      fullscreen.viewport.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }
  function resetView(view: "overview" | "top" = "overview") {
    setFollowId(undefined);
    setCameraFocus(undefined);
    setCameraView(view);
    home((n) => n + 1);
  }
  async function toggleAI() {
    if (!runtime) return;
    wait(true);
    fail("");
    try {
      const result = await setAICalls(!runtime.ai_calls_enabled);
      setRuntime((current) => current && { ...current, ai_calls_enabled: result.calls_enabled });
      await refresh();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <main className="room studio-v7" data-compact-panel={compactPanel}>
      <header className="room-head">
        <WorldExit />
        <AppLink className="room-home" href="/" title={t("返回工作空间")}>
          ◉ COFATE
        </AppLink>
        <AppLink className="room-replay" href={base + "?replay=1"}>{t("模拟录像")}</AppLink>
        <div className="room-title">
          <h1 title={world.name}>{world.name}</h1>
          <span className={"world-status " + world.status}>
            {t(statuses[world.status] || world.status)}
          </span>
        </div>
        {world.role === "OWNER" && (
          <AICallSwitch enabled={runtime.ai_calls_enabled} busy={busy} onToggle={() => void toggleAI()} />
        )}
        <nav aria-label={t("世界模式")}>
          {modes.map((m) => (
            <button
              key={m}
              disabled={
                (m === "Creator" && !canEdit) ||
                (m === "Participant" && !canChat)
              }
              aria-pressed={mode === m}
              onClick={() => {
                setMode(m);
                fail("");
              }}
            >
              {t(m)}
            </button>
          ))}
        </nav>
        <button
          className="desktop-panel-toggle"
          title="人物列表"
          aria-label="显示或隐藏人物列表"
          aria-pressed={!hideMembers}
          onClick={() => setHideMembers(!hideMembers)}
        >
          <PanelLeft size={17} />
        </button>
        <button
          className="desktop-panel-toggle"
          title="人物档案"
          aria-label="显示或隐藏人物档案"
          aria-pressed={!hideInspector}
          onClick={() => setHideInspector(!hideInspector)}
        >
          <PanelRight size={17} />
        </button>
        <details className="studio-options">
          <summary aria-label={t("工作台设置")} title={t("工作台设置")}>
            <Settings2 size={17} />
          </summary>
          <div>
            <AppLink className="compact-replay" href={base + "?replay=1"}>{t("模拟录像")}</AppLink>
            <DisplaySettings />
            {city && showPreview && <label>
              {t("海城画质")}
              <select aria-label={t("海城画质")} value={cityQuality} onChange={(event) => {
                const quality = event.target.value as CityQuality;
                setCityQuality(quality);
                localStorage.setItem("cofate-city-quality", quality);
              }}>
                <option value="auto">{t("自动 · 近景清晰")}</option>
                <option value="clear">{t("清晰优先")}</option>
                <option value="smooth">{t("流畅优先")}</option>
              </select>
            </label>}
            <label className="desktop-panel-width">
              人物列表宽度{" "}
              <input
                type="range"
                min={145}
                max={250}
                value={membersWidth}
                onChange={(e) => setMembersWidth(+e.target.value)}
              />
            </label>
            <label className="desktop-panel-width">
              档案面板宽度{" "}
              <input
                type="range"
                min={215}
                max={365}
                value={inspectorWidth}
                onChange={(e) => setInspectorWidth(+e.target.value)}
              />
            </label>
            {(renderer?.engine === "unreal" || webPreview) && (
              <button onClick={() => setWebPreview(!webPreview)}>
                {webPreview ? "返回 Unreal 串流" : "打开网页预览"}
              </button>
            )}
          </div>
        </details>
      </header>
      <div
        className={
          "studio" +
          (hideMembers ? " members-hidden" : "") +
          (hideInspector ? " inspector-hidden" : "")
        }
        style={
          {
            "--members": membersWidth + "px",
            "--inspector": inspectorWidth + "px",
          } as CSSProperties
        }
      >
        <nav className="compact-room-navigation" aria-label={t("世界详情面板")}>
          {([
            ["members", "人物", "world-members"],
            ["inspector", "档案", "world-inspector"],
            ["timeline", "对话", "world-timeline"],
          ] as const).map(([id, label, target]) => (
            <button type="button" key={id} aria-pressed={id === compactPanel}
              aria-controls={target} onClick={() => setCompactPanel(id)}>{t(label)}</button>
          ))}
        </nav>
        <aside className="roster" id="world-members">
          <div className="panel-label">
            {t("世界成员")}{" "}
            <span>
              {state.agents.length}
              {city || state.construction || !state.asset_id ? " / " + capacity : ""}
            </span>
          </div>
          {state.agents.map((a) => (
            <button
              className={"resident " + (selected === a.id ? "active" : "")}
              key={a.id}
              onClick={() => followPerson(a.id)}
            >
              <img src={costumeImage(a)} alt="" />
              <span>
                <b>{a.name}</b>
                <small>
                  {verbs[a.action] || activities[a.action] || a.action}
                </small>
              </span>
            </button>
          ))}
          {mode === "Creator" && state.agents.length < capacity && (
            <button
              disabled={busy || !defaults.length}
              onClick={() =>
                void send(
                  "residents",
                  defaults.find(
                    (p) =>
                      !state.agents.some((a) => city ? a.name === p.name : a.appearance === p.appearance),
                  ) || defaults[0],
                )
              }
            >
              ＋ {city ? "添加城市居民" : "添加入住人物"}
            </button>
          )}
          {mode === "Creator" && (
            <details className="rules">
              <summary>世界规则</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = new FormData(e.currentTarget);
                  void send(
                    "rules",
                    { rule: d.get("rule"), time_scale: Number(d.get("scale")) },
                    "PATCH",
                  );
                }}
              >
                <label>
                  规则
                  <textarea
                    name="rule"
                    defaultValue={state.rule}
                    maxLength={400}
                  />
                </label>
                <label>
                  时间倍率
                  <input
                    name="scale"
                    type="number"
                    min={1}
                    max={60}
                    required
                    defaultValue={world.time_scale}
                  />
                </label>
                <button disabled={busy}>保存规则</button>
              </form>
            </details>
          )}
        </aside>
        <section className="viewport" ref={fullscreen.viewport} data-expanded={fullscreen.expanded}
          data-fullscreen-fallback={fullscreen.fallback} aria-label={t("3D 世界场景")}>
          <SceneReleaseNotice busy={busy} />
          <div className="scene-label">
            <small>
              {state.generated_scene ? "程序化 3D 场景" : state.asset_id
                ? state.asset_id.replaceAll("-", " ").toUpperCase()
                : "UNIVERSITY DORMITORY"}
            </small>
            <h2>{t(state.scene_name || "大学宿舍")}</h2>
          </div>
          {(showPreview || renderer?.engine === "unreal") && (
            <>
              <button type="button" className="scene-fullscreen" onClick={() => void fullscreen.toggle()}
                aria-pressed={fullscreen.expanded} aria-label={t(fullscreen.expanded ? "退出全屏" : "场景全屏")}
                title={t(fullscreen.expanded ? "退出全屏" : "场景全屏")}>
                {fullscreen.expanded ? <Minimize size={18} /> : <Maximize size={18} />}
              </button>
              <button type="button" className="scene-fullscreen scene-voice" onClick={liveDialogue.toggle}
                aria-pressed={liveDialogue.enabled} aria-label={t("实时对白语音")}
                title={liveDialogue.enabled ? "关闭实时对白语音" : "开启实时对白语音（1×）"}>
                {liveDialogue.enabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
              </button>
              {(liveDialogue.error || (liveDialogue.enabled && world.time_scale !== 1)) && (
                <span className="scene-voice-status" role="status">{liveDialogue.error || "实时语音在 1× 时播放"}</span>
              )}
            </>
          )}
          <Suspense fallback={<SceneLoading cover={sceneCover} />}>
          {showPreview ? (
            <>
              {city && <CityMap city={city} agents={state.agents} selected={actor}
                visit={(district) => { setFollowId(undefined); setCameraFocus({ point: district.point, span: 54 }); setCameraView("street"); home((n) => n + 1); }}
                locate={(agent) => followPerson(agent.id)} />}
              {state.construction && <ConstructionBoard land={state.construction} agents={state.agents}
                paused={world.status !== "RUNNING"} aiReady={runtime.ai_configured && runtime.ai_calls_enabled}
                focus={(point) => { setFollowId(undefined); setCameraFocus({ point, span: 18 }); setCameraView("street"); home((n) => n + 1); }} />}
              <WorldCanvas
                sceneModel={state.scene_model}
                scenePlan={state.generated_scene}
                construction={state.construction}
                sceneCover={sceneCover}
                clock={clock}
                liveSpeech={liveDialogue.active}
                paused={world.status !== "RUNNING"}
                agents={state.agents}
                events={events}
                activeDialogue={state.active_dialogue}
                objects={state.objects}
                selected={selected}
                select={choose}
                dialog={(id) => {
                  choose(id);
                  open(true);
                }}
                reset={reset}
                cameraMode={cameraMode}
                cameraView={cameraView}
                cameraFocus={cameraFocus}
                city={!!city}
                followId={followId}
                cityQuality={cityQuality}
              />
              <div className="camera-bar">
                <span className="camera-hint">{followId ? t("拖动环绕人物 · 滚轮或双指缩放") : cameraMode === "orbit" ? "拖动旋转 · 右键拖动平移 · 滚轮缩放" : "拖动可上下左右平移 · 双指缩放"}</span>
                <div className="camera-tools" role="group" aria-label={t("视角操作")}>
                  {followId ? <button type="button" className="follow-indicator" aria-label={t("停止跟随")} onClick={() => resetView()}>
                    <Crosshair size={16} aria-hidden="true" />{t("跟随 {name}", { name: state.agents.find((a) => a.id === followId)?.name || "" })}
                  </button> : <button type="button" aria-pressed={cameraMode === "orbit"} onClick={() => setCameraMode("orbit")}>
                    <Rotate3D size={16} aria-hidden="true" />{t("旋转")}
                  </button>}
                  <button type="button" aria-pressed={cameraMode === "pan"} onClick={() => {
                    setFollowId(undefined); setCameraMode("pan");
                    if (followId && renderer?.engine === "unreal") setWebPreview(true);
                  }}>
                    <Move size={16} aria-hidden="true" />{t("平移")}
                  </button>
                  <button type="button" onClick={() => {
                    if (followId && renderer?.engine === "unreal") setWebPreview(true);
                    resetView("top");
                  }}>
                    <Scan size={16} aria-hidden="true" />{t("俯视")}
                  </button>
                  <button type="button" aria-label={t("复位视角")} onClick={() => resetView()}>
                    <RotateCcw size={16} aria-hidden="true" />{t("复位")}
                  </button>
                </div>
              </div>
            </>
          ) : renderer?.engine === "unreal" ? (
            <UnrealPlayer
              player={renderer.player}
              world={id}
              agents={state.agents}
              events={events}
              activeDialogue={state.active_dialogue}
              clock={clock}
              selected={selected}
              sceneCover={sceneCover}
              onDialogue={(actorId) => {
                choose(actorId);
                open(true);
              }}
              onReconnect={() => setRendererAttempt((attempt) => attempt + 1)}
            />
          ) : !renderer ? <SceneLoading cover={sceneCover} /> : (
            <div className="renderer-notice">
              <section>
                <h3>Unreal 世界画面</h3>
                <p role="status">
                  {renderer?.engine === "unavailable" ? renderer.reason : "正在读取串流状态…"}
                </p>
                {renderer?.engine === "unavailable" && (
                  <div>
                    <button onClick={() => {
                      setRenderer(null);
                      setRendererAttempt((attempt) => attempt + 1);
                    }}>重试连接</button>
                    <button onClick={() => setWebPreview(true)}>打开网页预览</button>
                  </div>
                )}
              </section>
            </div>
          )}
          </Suspense>
        </section>
        <section className="inspector" id="world-inspector">
          <div className="panel-label">{t("人物档案")}</div>
          {actor ? (
            <>
              <div className="profile-title">
                <img src={costumeImage(actor)} alt="" />
                <div>
                  <h2>{actor.name}</h2>
                  <small>{actor.identity}</small>
                </div>
              </div>
              <dl>
                {[
                  [
                    renderer?.engine === "unreal" && !showPreview
                      ? "服装设定"
                      : "服装",
                    outfits[outfitFor(actor)],
                  ],
                  ...(actor.appearance_description ? [["外观设定", actor.appearance_description]] : []),
                  ["性格", actor.personality],
                  ["情绪", actor.emotion],
                  ["目标", actor.goal],
                  [
                    "当前行动",
                    verbs[actor.action] ||
                      activities[actor.action] ||
                      actor.action,
                  ],
                  ["当前计划", actor.plan],
                  ...(actor.activity
                    ? [
                        ["日常活动", activities[actor.activity.kind]],
                        ...(actor.activity.location && state.objects?.[actor.activity.location]?.label
                          ? [["活动地点", state.objects[actor.activity.location].label]] : []),
                        [
                          "预计结束",
                          new Date(
                            actor.activity.ends * 1000,
                          ).toLocaleTimeString("zh-CN", {
                            timeZone,
                            hour: "2-digit",
                            minute: "2-digit",
                          }),
                        ],
                        ["下项计划", activities[actor.activity.next]],
                      ]
                    : []),
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {actor.needs && (
                <details>
                  <summary>生活需求</summary>
                  <dl>
                    {Object.entries(actor.needs).map(([k, v]) => (
                      <div key={k}>
                        <dt>{needNames[k]}</dt>
                        <dd>{Math.round(v)} / 100</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
              <h3>人物关系</h3>
              {Object.entries(actor.relations).length ? (
                Object.entries(actor.relations).map(([id, r]) => (
                  <details key={id}>
                    <summary>
                      {state.agents.find((a) => a.id === id)?.name} · 熟悉度{" "}
                      {Math.round(r.familiarity)}
                    </summary>
                    <dl>
                      {(
                        [
                          ["好感", r.affinity],
                          ["信任", r.trust],
                          ["尊重", r.respect],
                          ["紧张", r.tension],
                          ["亲近", r.closeness],
                        ] as const
                      ).map(
                        ([label, v]) =>
                          v !== undefined && (
                            <div key={label}>
                              <dt>{label}</dt>
                              <dd>{v.toFixed(1)}</dd>
                            </div>
                          ),
                      )}
                    </dl>
                  </details>
                ))
              ) : (
                <p>尚无互动记录</p>
              )}
              <h3>最近记忆</h3>
              {actor.memory.length ? (
                actor.memory
                  .slice(-3)
                  .reverse()
                  .map((e) => <p key={e.id}>{e.text}</p>)
              ) : (
                <p>尚无个人经历</p>
              )}
              {mode === "Creator" && (
                <details key={actor.id}>
                  <summary>编辑人物设定</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const d = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      void send(
                        "residents/" + actor.id,
                        { ...d, appearance: actor.appearance },
                        "PATCH",
                      );
                    }}
                  >
                    {(["name", "personality", "goal"] as const).map((k, i) => (
                      <label key={k}>
                        {["姓名", "性格", "目标"][i]}
                        <input
                          name={k}
                          defaultValue={actor[k]}
                          required
                          maxLength={i ? 300 : 30}
                        />
                      </label>
                    ))}
                    <label>
                      人物服装
                      <select
                        aria-label="人物服装"
                        name="outfit"
                        defaultValue={actor.outfit || "auto"}
                      >
                        <option value="auto">按人物身份搭配</option>
                        {Object.entries(outfits).map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button disabled={busy}>保存人物</button>
                  </form>
                </details>
              )}
              {mode === "Creator" && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send("actions", {
                      agent_id: actor.id,
                      intent: {
                        action,
                        target:
                          action === "walk_to"
                            ? walkTo
                            : action === "sit_down" || action === "lie_down"
                              ? seat
                              : ["turn_to", "listen", "talk"].includes(action)
                                ? recipient
                                : "",
                        speech: action === "talk" ? message : "",
                        emotion: action === "smile" ? "愉快" : actor.emotion,
                        plan: "创作者指定：" + verbs[action],
                      },
                    });
                  }}
                >
                  <h3>人物动作</h3>
                  <label>
                    动作
                    <select
                      aria-label="动作"
                      value={action}
                      onChange={(e) => {
                        act(e.target.value);
                        pickSeat("");
                      }}
                    >
                      {Object.entries(verbs).filter(([v]) => v !== "lie_down" || beds.size > 0).map(([v, n]) => (
                        <option key={v} value={v}>
                          {t(n)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {action === "walk_to" && (
                    <label>
                      目的地
                      <select
                        aria-label="目的地"
                        value={walkTo}
                        onChange={(e) => place(e.target.value)}
                      >
                        {destinations.map(([v, n]) => (
                          <option key={v} value={v}>
                            {n}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {action === "sit_down" && (
                    <label>
                      座位
                      <select
                        aria-label="座位"
                        value={seat}
                        onChange={(e) => pickSeat(e.target.value)}
                      >
                        <option value="">最近的空位</option>
                        {[...seats]
                          .sort(([a], [b]) => a.localeCompare(b))
                          .map(([key, occupant]) => (
                            <option
                              key={key}
                              value={key}
                              disabled={!!occupant && occupant !== selected}
                            >
                              {seatName(key)}
                              {occupant && occupant !== selected
                                ? "（已占用）"
                                : ""}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  {action === "lie_down" && (
                    <label>
                      床位
                      <select aria-label="床位" value={seat} onChange={(e) => pickSeat(e.target.value)}>
                        <option value="">最近的空床</option>
                        {[...beds].map(([key, occupant], index) => (
                          <option key={key} value={key} disabled={!!occupant && occupant !== selected}>
                            床位 {index + 1}{occupant && occupant !== selected ? "（已占用）" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {["talk", "turn_to", "listen"].includes(action) && (
                    <label>
                      对象
                      <select
                        required
                        value={recipient}
                        onChange={(e) => target(e.target.value)}
                      >
                        {others.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {action === "talk" && (
                    <label>
                      创作者台词
                      <input
                        required
                        maxLength={360}
                        value={message}
                        onChange={(e) => say(e.target.value)}
                      />
                    </label>
                  )}
                  <button disabled={busy}>执行动作</button>
                </form>
              )}
              {mode === "Participant" && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (
                      await send("messages", {
                        agent_id: actor.id,
                        text: message,
                      })
                    )
                      say("");
                  }}
                >
                  <label>
                    给{actor.name}留言
                    <textarea
                      maxLength={360}
                      required
                      value={message}
                      onChange={(e) => say(e.target.value)}
                    />
                  </label>
                  <button disabled={busy}>发送消息</button>
                </form>
              )}
            </>
          ) : (
            <p>宿舍尚无人物。拥有编辑权限的成员可在 Creator 模式安排入住。</p>
          )}
        </section>
      </div>
      <footer className="activity">
        <section className="clock-panel">
          <WorldTime clock={clock} scale={world.time_scale} status={world.status} />
          {canEdit && <div className="world-clock-actions">
            <label>
              {t("运行倍率")}
              <select
                aria-label={t("运行倍率")}
                disabled={busy}
                value={world.time_scale}
                onChange={(e) =>
                  void send(
                    "rules",
                    { rule: state.rule, time_scale: +e.target.value },
                    "PATCH",
                    true,
                  )
                }
              >
                {[...new Set([1, 2, 5, 10, 20, 30, 40, 60, world.time_scale])]
                  .sort((a, b) => a - b)
                  .map((k) => (
                    <option key={k} value={k}>
                      {k}×
                    </option>
                  ))}
              </select>
            </label>
            <button
              disabled={busy}
              onClick={() => void send("recording/snapshot")}
            >
              {t("保存快照")}
            </button>
            <button disabled={busy} onClick={() => void send(control, undefined, "POST", true)}>
              {t(control === "start"
                ? "开始运行"
                : control === "pause"
                  ? "暂停世界"
                  : "恢复运行")}
            </button>
          </div>}
        </section>
        <section className="timeline" id="world-timeline">
          <div className="panel-label">{t("事件与对话")}</div>
          {events.length ? (
            events.map((e) => (
              <div className="event" key={e.id}>
                <time>
                  {e.clock_kind === "legacy_wall" ? "历史实时时刻 " : ""}
                  {timeOfDay.format(new Date(e.at))}
                </time>
                <b>{e.source}</b>
                <span>{e.text}</span>
              </div>
            ))
          ) : (
            <p>{t("世界创建后，运行和人物互动会记录在这里。")}</p>
          )}
        </section>
      </footer>
      <div className="statusbar">
        <span>
          {state.generated_scene
            ? "程序化 3D · 实时模拟"
            : showPreview
            ? "网页预览 · 风格化资产"
            : renderer?.engine === "unreal"
              ? "Unreal Engine 5 · 串流模式"
              : "Unreal 串流未连接"}
        </span>
        <span>{ai}</span>
        {stale && <span>等待 Worker 检查点</span>}
      </div>
      {(error || loadingError) && (
        <p role="alert" className="room-error">
          {error || loadingError}
        </p>
      )}
      {dialog && actor && (
        <Dialogue base={base} actor={actor} close={() => open(false)}
          container={fullscreen.expanded ? fullscreen.viewport.current : null} />
      )}
    </main>
  );
}
