import { useEffect, useState } from "react";
import { api } from "../identity";
import ForecastReport, { type ForecastResult } from "./ForecastReport";
type Run = { id: string; created_at: string };
export default function Experiments() {
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]),
    [pid, choose] = useState(""),
    [runs, setRuns] = useState<Run[]>([]),
    [left, a] = useState(""),
    [right, b] = useState(""),
    [pair, show] = useState<ForecastResult[]>([]),
    [msg, note] = useState("");
  useEffect(() => {
    api<typeof projects>("/projects")
      .then(setProjects)
      .catch((e) => note(e.message));
  }, []);
  useEffect(() => {
    let active = true;
    setRuns([]);
    a("");
    b("");
    show([]);
    if (pid)
      api<Run[]>("/projects/" + pid + "/runs")
        .then((r) => {
          if (active) {
            setRuns(r);
            a(r[0]?.id || "");
            b(r[1]?.id || "");
          }
        })
        .catch((e) => {
          if (active) note(e.message);
        });
    return () => {
      active = false;
    };
  }, [pid]);
  useEffect(() => {
    let active = true;
    show([]);
    if (left)
      Promise.all(
        [left, right]
          .filter(Boolean)
          .map((id) => api<ForecastResult>("/projects/" + pid + "/runs/" + id)),
      )
        .then((p) => {
          if (active) {
            show(p);
            note("");
          }
        })
        .catch((e) => {
          if (active) note(e.message);
        });
    return () => {
      active = false;
    };
  }, [left, right, pid]);
  const options = runs.map((r) => (
    <option key={r.id} value={r.id}>
      {new Date(r.created_at).toLocaleString()} · {r.id.slice(0, 8)}
    </option>
  ));
  return (
    <section className="v6-pane">
      <h2>研究实验室</h2>
      <label>
        推演项目
        <select value={pid} onChange={(e) => choose(e.target.value)}>
          <option value="">选择项目</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
      </label>
      {msg && <p role="alert">{msg}</p>}
      {pid &&
        (runs.length ? (
          <>
            <label>
              实验记录
              <select value={left} onChange={(e) => a(e.target.value)}>
                {options}
              </select>
            </label>
            <label>
              对照记录
              <select value={right} onChange={(e) => b(e.target.value)}>
                <option value="">仅查看一次实验</option>
                {options}
              </select>
            </label>
          </>
        ) : (
          <p>在现实推演中心运行数值推演后，可在此对照历次结果。</p>
        ))}
      {pair.length === 2 && (
        <article>
          <h3>基准情景期末对照</h3>
          {pair[0].inputs.variables.map((v) => {
            const end = (r: ForecastResult) =>
              r.scenarios
                .find((s) => s.id === "baseline")
                ?.series[v.id]?.slice(-1)[0]?.value;
            return (
              <p key={v.id}>
                {v.label}（{v.unit}）　
                {end(pair[0])?.toLocaleString() ?? "无记录"} /{" "}
                {end(pair[1])?.toLocaleString() ?? "无记录"}
              </p>
            );
          })}
        </article>
      )}
      {pair[0] && <ForecastReport result={pair[0]} />}
    </section>
  );
}
