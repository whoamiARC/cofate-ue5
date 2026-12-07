import { useEffect, useRef, useState } from "react";
import { api } from "../identity";
import { AppLink, navigateTo } from "../navigation";
import ForecastReport, { type ForecastResult } from "./ForecastReport";

type Project = {
  id: string;
  title: string;
  description: string;
  world_id?: string;
};
export function Projects({
  initialDraft = "",
  clearDraft,
}: { initialDraft?: string; clearDraft?: () => void } = {}) {
  const [projects, listing] = useState<Project[]>([]),
    [id, select] = useState(""),
    [desc, describe] = useState(initialDraft),
    [count, number] = useState(""),
    [spec, edit] = useState<any>(null),
    [raw, advanced] = useState(""),
    [busy, wait] = useState(false),
    [msg, note] = useState(""),
    [result, report] = useState<ForecastResult | null>(null),
    [history, archive] = useState<{ id: string; created_at: string }[]>([]),
    [world, link] = useState("");
  const list = async () => listing(await api<Project[]>("/projects"));
  const requested = useRef(false);
  useEffect(() => {
    if (initialDraft && !requested.current) {
      requested.current = true;
      clearDraft?.();
      void run(generate);
      return;
    }
    list().catch((e) => note(e.message));
  }, []);
  function setSpec(s: any) {
    edit(s);
    advanced(JSON.stringify(s, null, 2));
  }
  async function run(fn: () => Promise<void>) {
    wait(true);
    note("");
    try {
      await fn();
    } catch (e) {
      note((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function choose(pid: string) {
    const p = await api<any>("/projects/" + pid);
    select(pid);
    setSpec(p.spec);
    link(p.world_id || "");
    report(null);
    archive(await api<any>("/projects/" + pid + "/runs"));
  }
  async function generate() {
    const p = await api<any>("/projects", "POST", {
      description: desc,
      ...(count ? { count: Number(count) } : {}),
    });
    await list();
    await choose(p.id);
  }
  async function instantWorld() {
    const w = await api<{ id: string }>("/projects/instant", "POST", {
      description: desc,
      ...(count ? { count: Number(count) } : {}),
    });
    navigateTo("/worlds/" + w.id);
  }
  async function save() {
    const s = JSON.parse(raw);
    const p = await api<any>("/projects/" + id, "PUT", s);
    setSpec(p.spec);
  }
  async function begin() {
    await save();
    const w = await api<any>("/projects/" + id + "/start", "POST", {});
    navigateTo("/worlds/" + w.id);
  }
  async function forecast() {
    await save();
    const r = await api<any>("/projects/" + id + "/forecast", "POST");
    report(r.result);
    archive(await api<any>("/projects/" + id + "/runs"));
  }
  return (
    <section className="v6-pane">
      <h2>描述你的情况，创建模拟世界</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(generate);
        }}
      >
        <label>
          场景、人物与想探索的问题
          <textarea
            rows={4}
            required
            minLength={5}
            maxLength={4000}
            value={desc}
            onChange={(e) => describe(e.target.value)}
            placeholder="例如：在冰川观测站，站长林舟和装备师苏禾要赶在暴风雪前修好发电机。站里有发电机、工具台、两张床和一处休息区。"
          />
        </label>
        <label>
          人物数（可选）
          <input
            type="number"
            min={1}
            max={30}
            value={count}
            onChange={(e) => number(e.target.value)}
          />
        </label>
        <button disabled={busy}>{busy ? "正在处理…" : "生成模拟方案"}</button>
        <button
          type="button"
          disabled={busy || desc.trim().length < 5}
          onClick={(event) => {
            if (event.currentTarget.form?.reportValidity()) void run(instantWorld);
          }}
        >
          一键生成并进入世界
        </button>
      </form>
      {msg && <p role="alert">{msg}</p>}
      {projects.length > 0 && (
        <label>
          已保存的项目
          <select
            value={id}
            onChange={(e) => run(() => choose(e.target.value))}
          >
            <option value="" disabled>
              选择项目
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {spec && (
        <>
          <h2>{spec.title}</h2>
          <p>{spec.description}</p>
          <p>
            {spec.environment.layout?.name || spec.environment.location || spec.environment.scene_type} ·{" "}
            {spec.actors.reduce((n: number, a: any) => n + a.count, 0)} 位人物 ·{" "}
            {spec.time_horizon.value} {spec.time_horizon.unit}
          </p>
          {spec.environment.layout?.fixtures.length > 0 && (
            <p>场景设施 · {spec.environment.layout.fixtures.map((item: { label: string }) => item.label).join("、")}</p>
          )}
          <div className="v6-grid">
            {[
              ["已知事实", spec.known_facts],
              ["假设", spec.assumptions],
              ["未知信息", spec.uncertainties],
              ["模型生成的规则", spec.rules],
            ].map(([title, items]) => (
              <article key={title}>
                <h3>{title}</h3>
                {items.length ? (
                  items.map((i: string, n: number) => <p key={n}>{i}</p>)
                ) : (
                  <p>暂无记录</p>
                )}
              </article>
            ))}
          </div>
          <details>
            <summary>人物、目标与关系</summary>
            {spec.actors.map((a: any) => (
              <p key={a.id}>
                {a.name} × {a.count} · {a.role} · {a.goal}
                {a.look?.description && <> · {a.look.description}</>}
              </p>
            ))}
            {spec.relationships.map((r: any, i: number) => (
              <p key={i}>
                {r.source} → {r.target} · {r.description}
              </p>
            ))}
          </details>
          <h3>推演变量</h3>
          {spec.variables.map((v: any, i: number) => (
            <label key={v.id}>
              {v.label}（{v.unit}）· {v.provenance}
              <input
                type="number"
                step="any"
                value={v.initial}
                onChange={(e) =>
                  setSpec({
                    ...spec,
                    variables: spec.variables.map((p: any, j: number) =>
                      i === j
                        ? {
                            ...p,
                            initial: +e.target.value,
                            provenance: "ASSUMPTION",
                            source: "用户调整",
                          }
                        : p,
                    ),
                  })
                }
              />
            </label>
          ))}
          <details>
            <summary>高级编辑 · ScenarioSpec</summary>
            <label>
              人物、关系、假设与规则 JSON
              <textarea
                rows={14}
                value={raw}
                onChange={(e) => advanced(e.target.value)}
              />
            </label>
            <button disabled={busy} onClick={() => run(save)}>
              验证并保存
            </button>
          </details>
          <div className="v6-controls">
            {world ? (
              <AppLink href={"/worlds/" + world}>进入 3D 模拟</AppLink>
            ) : (
              <button disabled={busy} onClick={() => run(begin)}>
                开始推演并进入 3D
              </button>
            )}
            <button disabled={busy} onClick={() => run(forecast)}>
              计算并比较未来情景
            </button>
          </div>
          {history.length > 0 && (
            <label>
              历史实验结果
              <select
                defaultValue=""
                onChange={(e) =>
                  run(async () =>
                    report(
                      await api<ForecastResult>(
                        "/projects/" + id + "/runs/" + e.target.value,
                      ),
                    ),
                  )
                }
              >
                <option value="" disabled>
                  选择一次实验
                </option>
                {history.map((r) => (
                  <option key={r.id} value={r.id}>
                    {new Date(r.created_at).toLocaleString()}
                  </option>
                ))}
              </select>
            </label>
          )}
          {result && (
            <>
              <ForecastReport result={result} />
              {(result as any).interpretation && (
                <p>{(result as any).interpretation}</p>
              )}
              {(result as any).interpretation_error && (
                <p>{(result as any).interpretation_error}</p>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
