import { useEffect, useState } from "react";
import { api } from "../identity";
import { AppLink } from "../navigation";
type World = { id: string; name: string; parent_world?: string };
export default function Labs({
  worlds,
  recording,
}: {
  worlds: World[];
  recording: boolean;
}) {
  const [id, select] = useState(""),
    [r, show] = useState<any>(),
    [other, compare] = useState<any>(),
    [msg, note] = useState("");
  useEffect(() => {
    let active = true;
    show(null);
    compare(null);
    if (id)
      api<any>("/worlds/" + id + "/runtime")
        .then(async (v) => {
          if (!active) return;
          show(v);
          if (v.world.parent_world) {
            const parent = await api<any>(
              "/worlds/" + v.world.parent_world + "/runtime",
            );
            if (active) compare(parent);
          }
        })
        .catch((e) => {
          if (active) note(e.message);
        });
    return () => {
      active = false;
    };
  }, [id]);
  if (!worlds.length) {
    return (
      <section className="v6-pane">
        <p>
          创建世界后，可以在这里
          {recording ? "查看模拟录像" : "观察人物状态与关系"}。
        </p>
      </section>
    );
  }
  return (
    <section className="v6-pane">
      {recording ? (
        worlds.map((w) => (
          <article key={w.id}>
            <h2>{w.name}</h2>
            <AppLink href={"/worlds/" + w.id + "?replay=1"}>打开模拟录像</AppLink>
          </article>
        ))
      ) : (
        <>
          <label>
            实验世界
            <select
              aria-label="实验世界"
              value={id}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">选择世界</option>
              {worlds.map((w) => (
                <option value={w.id} key={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          {r && (
            <>
              <AppLink href={"/worlds/" + id}>观察实时世界</AppLink>
              {r.state.agents.map((a: any) => (
                <article key={a.id}>
                  <h3>{a.name}</h3>
                  <p>
                    {a.goal} · {a.emotion} · {a.plan}
                  </p>
                  <p>
                    记忆 {a.memory.length}　关系{" "}
                    {Object.keys(a.relations).length}
                  </p>
                  {a.reflection && (
                    <p>
                      最近反思 · {a.reflection.activity} ·{" "}
                      {a.reflection.outcome}
                    </p>
                  )}
                  {other && (
                    <p>
                      原世界当前计划 ·{" "}
                      {other.state.agents.find((p: any) => p.id === a.id)
                        ?.plan ?? "无对应人物"}
                    </p>
                  )}
                </article>
              ))}
            </>
          )}
        </>
      )}
      {msg && <p role="alert">{msg}</p>}
    </section>
  );
}
