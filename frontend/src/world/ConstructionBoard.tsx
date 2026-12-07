import { Hammer } from "lucide-react";
import type { Agent, ConstructionLand } from "./types";

const statusNames = {
  queued: "已分工",
  travelling: "前往工地",
  building: "施工中",
  completed: "已建成",
} as const;

export function ConstructionBoard({ land, agents, paused, aiReady, focus }: {
  land: ConstructionLand;
  agents: Agent[];
  paused: boolean;
  aiReady: boolean;
  focus: (point: [number, number]) => void;
}) {
  const works = Object.values(land.buildings);
  const completed = works.filter((work) => work.status === "completed").length;
  const names = new Map(agents.map((agent) => [agent.id, agent.name]));
  return (
    <details className="construction-board">
      <summary><Hammer size={16} aria-hidden="true" />建设看板 <span>{completed}/{Object.keys(land.plots).length}</span></summary>
      <section aria-label="建设进度">
        <dl className="construction-stocks">
          <div><dt>木材</dt><dd>{land.materials.wood}</dd></div>
          <div><dt>石材</dt><dd>{land.materials.stone}</dd></div>
          <div><dt>空地</dt><dd>{Object.keys(land.plots).length - works.length}</dd></div>
        </dl>
        {agents.length < 2 ? <p>添加至少两位居民后，可以开始协商建设。</p>
          : paused ? <p>世界已暂停，施工进度已保留。</p>
          : !aiReady ? <p>启用并配置 AI 模型后，居民才能自行提出和答复建设计划。</p>
          : works.length === 0 ? <p>等待居民决定先建什么。</p>
          : null}
        <label>查看地块
          <select value="" onChange={(event) => {
            const position = land.plots[event.target.value];
            if (position) focus(position);
          }}>
            <option value="">选择地块</option>
            {Object.keys(land.plots).map((plot) => <option key={plot} value={plot}>{plot} 地块</option>)}
          </select>
        </label>
        {works.length > 0 && <ol>
          {[...works].reverse().map((work) =>
            <li key={work.plot}>
              <button type="button" onClick={() => focus(land.plots[work.plot])}>{work.plot} · {land.recipes[work.kind].label}</button>
              <span>{statusNames[work.status]} · {Math.round(work.progress * 100)}%</span>
              <small>{work.workers.map((worker) => names.get(worker)).filter(Boolean).join("、")}</small>
            </li>)}
        </ol>}
      </section>
    </details>
  );
}
