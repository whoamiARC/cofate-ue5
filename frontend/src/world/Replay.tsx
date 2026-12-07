import { useEffect, useMemo, useRef, useState } from "react";
import "./room.css";
import "../v6.css";
import { api } from "../identity";
import { AppLink, navigateTo } from "../navigation";
import { SimulationClock } from "./clock";
import ReplayExport from "./ReplayExport";
import { WorldExit } from "./WorldExit";
import { WorldCanvas } from "./WorldCanvas";
import type { Agent, CityLayout, ConstructionLand, ScenePlan, WorldEvent } from "./types";
type Index = {
  start: string | null;
  end: string | null;
  frames: number;
  first_seq: number;
  last_seq: number;
  events: (WorldEvent & {
    sequence_number: number;
    frame_seq: number | null;
    sim_time: number;
    sim_timestamp?: string;
  })[];
  next: number | null;
};
type Frame = {
  state: {
    agents: Agent[];
    objects?: Record<string, unknown>;
    variables?: Record<string, number>;
    scene_model?: string;
    generated_scene?: ScenePlan;
    construction?: ConstructionLand;
    city?: CityLayout;
    project_id?: string;
    original_description?: string;
    scenario_spec?: unknown;
  };
  world: { name: string; role: string };
  at: string;
  sequence_number: number;
};
export default function Replay({ id }: { id: string }) {
  const base = "/worlds/" + id,
    [index, setIndex] = useState<Index | null>(null),
    [pos, seek] = useState(0),
    [speed, rate] = useState(1),
    [play, playing] = useState(false),
    [frame, show] = useState<Frame | null>(null),
    [selected, select] = useState(""),
    [err, fail] = useState(""),
    [rule, change] = useState("");
  const [revisions, recordVersions] = useState<
    { seq: number; kind: string; recorded_at: string; spec: unknown }[]
  >([]);
  const marker = useRef<{ iso: string; seq?: number; event?: number } | null>(
      null,
    ),
    [eventId, setEvent] = useState<number | undefined>(),
    [variableEdits, updateVariables] = useState<Record<string, number>>({});
  const clock = useMemo(() => new SimulationClock(), []),
    cursor = useRef(0),
    root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      let data = await api<Index>(base + "/recording");
      while (data.next) {
        const page = await api<Index>(base + "/recording?after=" + data.next);
        data = {
          ...data,
          events: data.events.concat(page.events),
          next: page.next,
        };
      }
      if (active) {
        setIndex(data);
        seek(Date.parse(data.start || ""));
      }
    })().catch((e) => fail(e.message));
    return () => {
      active = false;
    };
  }, [base]);
  const start = Date.parse(index?.start || ""),
    end = Date.parse(index?.end || "");
  function move(ms: number, target: typeof marker.current = null) {
    marker.current = target;
    setEvent(target?.event);
    cursor.current = Math.max(start, Math.min(end, ms));
    seek(cursor.current);
  }
  const exact = (ms: number) =>
    marker.current?.iso ||
    (ms <= start
      ? index!.start!
      : ms >= end
        ? index!.end!
        : new Date(ms).toISOString());
  useEffect(() => {
    if (!index?.start) return;
    let active = true,
      inFlight = false,
      loaded = "";
    const load = async () => {
      const ms = cursor.current || start;
      const seq = marker.current?.seq;
      const key = exact(ms) + (seq ? "&frame_seq=" + seq : "");
      if (inFlight || key === loaded) return;
      inFlight = true;
      try {
        const f = await api<Frame>(
          base +
            "/recording/frame?at=" +
            encodeURIComponent(exact(ms)) +
            (seq ? "&frame_seq=" + seq : ""),
        );
        if (active) {
          show(f);
          clock.sync(f.at, 0, false);
          loaded = key;
          fail("");
        }
      } catch (e) {
        if (active) fail((e as Error).message);
      } finally {
        inFlight = false;
      }
    };
    move(start, { iso: index.start, seq: index.first_seq });
    void load();
    const h = window.setInterval(load, 100);
    return () => {
      active = false;
      clearInterval(h);
    };
  }, [index]);
  useEffect(() => {
    if (!play) return;
    let prev = performance.now();
    const h = window.setInterval(() => {
      const t = performance.now(),
        next = cursor.current + (t - prev) * speed;
      prev = t;
      move(next);
      if (next >= end) playing(false);
    }, 50);
    return () => clearInterval(h);
  }, [play, speed, end]);
  const events = index?.events || [],
    at = (e: (typeof events)[number]) => e.sim_time * 1000;
  const previous = [...events]
      .reverse()
      .find((e) =>
        eventId != null ? e.sequence_number < eventId : at(e) < pos,
      ),
    next = events.find((e) =>
      eventId != null ? e.sequence_number > eventId : at(e) >= pos,
    );
  function mark(e: (typeof events)[number]) {
    playing(false);
    move(at(e), {
      iso: e.sim_timestamp || e.at,
      seq: e.frame_seq || undefined,
      event: e.sequence_number,
    });
  }
  const actor =
    frame?.state.agents.find((a) => a.id === selected) ||
    frame?.state.agents[0];
  async function branch() {
    try {
      const b = await api<{ id: string }>(base + "/branches", "POST", {
        name: frame!.world.name + " · 分支",
        at: exact(pos),
        frame_seq: marker.current?.seq,
        variables: variableEdits,
        rule,
      });
      navigateTo("/worlds/" + b.id);
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <main className="v6-pane" ref={root}>
      <header>
        <WorldExit />
        <AppLink href={base}>返回世界</AppLink>
        <h1>模拟录像</h1>
        {frame?.world.name}
      </header>
      {err && <p role="alert">{err}</p>}
      {index && !index.frames && <p>尚无可回放状态</p>}
      {frame && (
        <div className="replay-scene">
          <WorldCanvas
            clock={clock}
            agents={frame.state.agents}
            paused
            selected={selected}
            select={select}
            dialog={select}
            reset={0}
            sceneModel={frame.state.scene_model}
            scenePlan={frame.state.generated_scene}
            construction={frame.state.construction}
            city={!!frame.state.city}
          />
        </div>
      )}
      {index?.start && (
        <>
          <div className="v6-controls">
            <button
              onClick={() => {
                playing(false);
                move(start, { iso: index.start!, seq: index.first_seq });
              }}
            >
              开头
            </button>
            <button
              onClick={() => previous && mark(previous)}
              disabled={!previous}
            >
              上一事件
            </button>
            <button
              onClick={() => {
                if (pos >= end) move(start);
                playing(!play);
              }}
            >
              {play ? "暂停播放" : "播放"}
            </button>
            <button onClick={() => next && mark(next)} disabled={!next}>
              下一事件
            </button>
            <button
              onClick={() => {
                playing(false);
                move(end, { iso: index.end!, seq: index.last_seq });
              }}
            >
              结尾
            </button>
            <select
              aria-label="回放速度"
              value={speed}
              onChange={(e) => rate(+e.target.value)}
            >
              {[0.25, 0.5, 1, 2, 5, 30].map((k) => (
                <option key={k} value={k}>
                  {k}×
                </option>
              ))}
            </select>
          </div>
          <input
            aria-label="录像进度"
            type="range"
            min={start}
            max={end}
            step="1"
            value={pos || start}
            onChange={(e) => {
              playing(false);
              move(+e.target.value);
            }}
            list="record-marks"
          />
          <datalist id="record-marks">
            {events.map((e) => (
              <option key={e.id} value={at(e)} />
            ))}
          </datalist>
          <p>
            {new Date(pos || start).toLocaleString()} · {index.frames}{" "}
            个状态记录
          </p>
          {actor && (
            <p>
              {actor.name} · {actor.emotion} · {actor.plan} ·{" "}
              {Object.keys(actor.relations).length} 段关系
            </p>
          )}
          <details>
            <summary>历史状态与世界变量</summary>
            <pre>
              {JSON.stringify(
                {
                  objects: frame?.state.objects,
                  variables: frame?.state.variables,
                  relations: actor?.relations,
                },
                null,
                2,
              )}
            </pre>
          </details>
          {frame?.state.scenario_spec != null && (
            <details
              onToggle={(e) => {
                if (
                  e.currentTarget.open &&
                  frame.world.role === "OWNER" &&
                  frame.state.project_id &&
                  !revisions.length
                )
                  api<typeof revisions>(
                    "/projects/" + frame.state.project_id + "/revisions",
                  )
                    .then(recordVersions)
                    .catch((e) => fail(e.message));
              }}
            >
              <summary>创建过程与原始描述</summary>
              <p>{frame.state.original_description}</p>
              {revisions.map((v) => (
                <details key={v.seq}>
                  <summary>
                    {{
                      compiled: "模型生成",
                      edited: "预览编辑",
                      forked: "从分支生成",
                      existing_baseline: "升级时保存",
                    }[v.kind] || v.kind}{" "}
                    · {new Date(v.recorded_at).toLocaleString()}
                  </summary>
                  <pre>{JSON.stringify(v.spec, null, 2)}</pre>
                </details>
              ))}
              <details>
                <summary>此时世界采用的 ScenarioSpec</summary>
                <pre>{JSON.stringify(frame.state.scenario_spec, null, 2)}</pre>
              </details>
            </details>
          )}
          <ReplayExport
            root={root}
            time={pos || start}
            caption={
              [...events].reverse().find((e) => at(e) <= pos)?.text || ""
            }
            playback={play}
            onPlay={() => {
              if (pos >= end) move(start);
              playing(true);
            }}
          />
          {Object.entries(frame?.state.variables || {}).map(([key, value]) => (
            <label key={key}>
              分支变量 · {key}
              <input
                type="number"
                step="any"
                value={variableEdits[key] ?? value}
                onChange={(e) =>
                  updateVariables({
                    ...variableEdits,
                    [key]: Number(e.target.value),
                  })
                }
              />
            </label>
          ))}
          <label>
            分支条件
            <input
              value={rule}
              onChange={(e) => change(e.target.value)}
              maxLength={400}
            />
          </label>
          <button onClick={branch} disabled={!frame}>
            从此刻创建分支
          </button>
          <details>
            <summary>时间轴事件（{events.length}）</summary>
            {events.map((e) => (
              <button key={e.id} onClick={() => mark(e)}>
                {new Date(at(e)).toLocaleTimeString()}　{e.text}
              </button>
            ))}
          </details>
        </>
      )}
    </main>
  );
}
