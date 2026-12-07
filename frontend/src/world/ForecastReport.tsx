import { useEffect, useState } from "react";
import "./forecastReport.css";

type Variable = {
  id: string;
  label: string;
  unit: string;
  source: string;
  provenance: string;
  rate_source: string;
};
type Point = {
  step: number;
  value: number;
  p10: number;
  p50: number;
  p90: number;
};
type Outcome = {
  id: string;
  label: string;
  source: string;
  series: Record<string, Point[]>;
  distribution: Record<string, number[]>;
  sensitivity: {
    variable: string;
    drift_change: number;
    final_changes: Record<string, number>;
  }[];
  events: {
    step: number;
    kind: string;
    text: string;
    source: string;
    target: string;
  }[];
  difference_from_baseline: Record<string, number>;
};
export type ForecastResult = {
  version: "stock-flow-v1";
  inputs: {
    variables: Variable[];
    step_unit: string;
    steps: number;
    samples: number;
    seed: number;
  };
  scenarios: Outcome[];
  sources: string[];
  method: string[];
};
const units: Record<string, string> = {
  hour: "小时",
  day: "天",
  week: "周",
  month: "个月",
  year: "年",
};
const origins: Record<string, string> = {
  FACT: "已知事实",
  ASSUMPTION: "假设",
  "MODEL GENERATED": "模型设定",
};
const palette = [
  "#9dd9c5",
  "#f4c57c",
  "#b9a7ea",
  "#65c8ec",
  "#ed9389",
  "#c5d58e",
  "#e99dc6",
  "#a6b8ff",
  "#e3ac7e",
];
const fmt = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 6 });
const number = (n: number) => fmt.format(n);
const signed = (n: number) => (n > 0 ? "+" : "") + number(n);

function Trend({
  choices,
  selected,
  variable,
  step,
  steps,
}: {
  choices: Outcome[];
  selected: Outcome;
  variable: Variable;
  step: number;
  steps: number;
}) {
  const values = choices.flatMap((s) =>
    s.series[variable.id].map((p) => p.value),
  );
  const band = selected.series[variable.id];
  const low = Math.min(...values, ...band.map((p) => p.p10)),
    high = Math.max(...values, ...band.map((p) => p.p90));
  const padding =
    high === low ? Math.abs(low) * 0.05 || 1 : (high - low) * 0.08;
  const min = low - padding,
    max = high + padding;
  const x = (t: number) => 64 + (474 * t) / steps;
  const y = (v: number) => 12 + (134 * (max - v)) / (max - min);
  const path = (rows: Point[], attr: "value" | "p10" | "p90") =>
    rows.map((p) => x(p.step) + "," + y(p[attr])).join(" ");
  const fill = path(band, "p90") + " " + path([...band].reverse(), "p10");
  const index = choices.indexOf(selected);
  return (
    <svg
      className="forecast-trend"
      viewBox="0 0 554 172"
      role="img"
      aria-label={variable.label + "的情景趋势和所选情景 P10 至 P90 分位带"}
    >
      {[0, 0.5, 1].map((f) => {
        const v = min + (max - min) * f;
        return (
          <g key={f}>
            <line
              x1="64"
              x2="538"
              y1={y(v)}
              y2={y(v)}
              stroke="var(--app-field-border)"
            />
            <text x="59" y={y(v) + 4} textAnchor="end">
              {number(v)}
            </text>
          </g>
        );
      })}
      <polygon points={fill} fill={palette[index]} opacity=".19" />
      {choices.map((s, i) => (
        <polyline
          key={s.id}
          points={path(s.series[variable.id], "value")}
          fill="none"
          stroke={palette[i]}
          strokeWidth={s === selected ? 2.8 : 1.6}
          strokeDasharray={s === selected ? undefined : "5 3"}
        />
      ))}
      <line
        x1={x(step)}
        x2={x(step)}
        y1="10"
        y2="147"
        stroke="var(--app-muted)"
        strokeDasharray="2 4"
      />
      <circle
        cx={x(step)}
        cy={y(band[step].value)}
        r="4.3"
        fill={palette[index]}
        stroke="var(--app-panel)"
      />
      <text x="64" y="165">
        0
      </text>
      <text x="538" y="165" textAnchor="end">
        {steps}
      </text>
    </svg>
  );
}

function Distribution({ values, unit }: { values: number[]; unit: string }) {
  const low = Math.min(...values),
    high = Math.max(...values);
  const bins = Array.from(
    {
      length:
        low === high ? 1 : Math.min(12, Math.ceil(Math.sqrt(values.length))),
    },
    () => 0,
  );
  for (const value of values) {
    const bin =
      high === low
        ? 0
        : Math.min(
            bins.length - 1,
            Math.floor(((value - low) / (high - low)) * bins.length),
          );
    bins[bin]++;
  }
  const peak = Math.max(...bins);
  return (
    <figure className="forecast-hist">
      <svg
        role="img"
        aria-label={"终点样本直方图，共 " + values.length + " 次抽样"}
        viewBox="0 0 480 62"
      >
        {bins.map((count, i) => {
          const width = 480 / bins.length;
          const h = (54 * count) / peak;
          return (
            <rect
              key={i}
              x={i * width + 1}
              y={56 - h}
              width={width - 2}
              height={h}
              fill="#8cc7bc"
            >
              <title>
                {number(low + ((high - low) * i) / bins.length)} 至{" "}
                {number(low + ((high - low) * (i + 1)) / bins.length)} {unit} ·{" "}
                {count} 个样本
              </title>
            </rect>
          );
        })}
      </svg>
      <figcaption>
        <span>
          {number(low)} {unit}
        </span>
        <span>{values.length} 个样本</span>
        <span>
          {number(high)} {unit}
        </span>
      </figcaption>
    </figure>
  );
}

export function ForecastReport({ result }: { result: ForecastResult }) {
  const [metric, chooseMetric] = useState(result.inputs.variables[0].id);
  const [caseId, chooseCase] = useState("baseline");
  const [cursor, seek] = useState(0),
    [playing, play] = useState(false);
  const { steps, variables } = result.inputs;
  const variable = variables.find((v) => v.id === metric) || variables[0];
  const scenario =
    result.scenarios.find((s) => s.id === caseId) || result.scenarios[0];
  const step = Math.min(cursor, steps),
    unit = units[result.inputs.step_unit] || result.inputs.step_unit;

  useEffect(() => {
    seek(0);
    play(false);
  }, [result]);
  useEffect(() => {
    if (!playing) return;
    if (step >= steps) {
      play(false);
      return;
    }
    const timer = window.setTimeout(() => seek(step + 1), 400);
    return () => window.clearTimeout(timer);
  }, [step, steps, playing]);
  function jump(at: number) {
    play(false);
    seek(at);
  }
  return (
    <section className="forecast-report" aria-label="推演结果">
      <header>
        <h2>推演结果</h2>
        <label>
          观察变量{" "}
          <select
            value={variable.id}
            onChange={(e) => chooseMetric(e.target.value)}
          >
            {variables.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}（{v.unit}）
              </option>
            ))}
          </select>
        </label>
      </header>
      <div className="forecast-cases" aria-label="查看情景">
        {result.scenarios.map((s, i) => (
          <button
            type="button"
            aria-pressed={s === scenario}
            key={s.id}
            onClick={() => chooseCase(s.id)}
          >
            <i style={{ background: palette[i] }} />
            {s.label}
          </button>
        ))}
      </div>
      <h3>
        {variable.label} <small>单位 · {variable.unit}</small>
      </h3>
      <Trend
        choices={result.scenarios}
        selected={scenario}
        variable={variable}
        step={step}
        steps={steps}
      />
      <p>实线为{scenario.label}的中心路径，色带为该情景样本的 P10–P90。</p>
      <div className="forecast-player">
        <button
          type="button"
          onClick={() => {
            if (step === steps) seek(0);
            play(!playing);
          }}
        >
          {playing ? "暂停回放" : "播放回放"}
        </button>
        <input
          aria-label="推演回放时间步"
          type="range"
          min="0"
          max={steps}
          value={step}
          onChange={(e) => jump(+e.target.value)}
        />
        <output>
          第 {step} / {steps} {unit}
        </output>
      </div>
      <div className="forecast-scroll">
        <table>
          <caption>
            第 {step} {unit}的情景比较
          </caption>
          <thead>
            <tr>
              <th>情景</th>
              <th>中心值</th>
              <th>样本中位数</th>
              <th>P10–P90</th>
              <th>终点相对基准</th>
            </tr>
          </thead>
          <tbody>
            {result.scenarios.map((s) => {
              const p = s.series[variable.id][step];
              return (
                <tr key={s.id}>
                  <th>{s.label}</th>
                  <td>{number(p.value)}</td>
                  <td>{number(p.p50)}</td>
                  <td>
                    {number(p.p10)} 至 {number(p.p90)}
                  </td>
                  <td>{signed(s.difference_from_baseline[variable.id])}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h3>{scenario.label}的终点分布</h3>
      <Distribution
        values={scenario.distribution[variable.id]}
        unit={variable.unit}
      />
      <details>
        <summary>敏感性分析</summary>
        <p>
          逐项调整每步净流量，观察{variable.label}在第 {steps} {unit}
          的中心值变化。
        </p>
        <div className="forecast-scroll">
          <table>
            <thead>
              <tr>
                <th>调整项</th>
                <th>每步增量</th>
                <th>终点变化</th>
              </tr>
            </thead>
            <tbody>
              {scenario.sensitivity.map((s) => {
                const v = variables.find((item) => item.id === s.variable)!;
                return (
                  <tr key={s.variable}>
                    <th>{v.label}</th>
                    <td>
                      {signed(s.drift_change)} {v.unit}
                    </td>
                    <td>
                      {signed(s.final_changes[variable.id])} {variable.unit}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
      <details>
        <summary>事件与转折（{scenario.events.length}）</summary>
        {scenario.events.length ? (
          <ol>
            {scenario.events.map((e, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => {
                    jump(e.step);
                    chooseMetric(e.target);
                  }}
                >
                  第 {e.step} {unit}
                </button>{" "}
                {e.text}
                <small>{e.source}</small>
              </li>
            ))}
          </ol>
        ) : (
          <p>此情景的中心路径未触发干预、约束边界或趋势反转。</p>
        )}
      </details>
      <details>
        <summary>假设、来源与方法</summary>
        <p>
          {variable.label}初值 ·{" "}
          {origins[variable.provenance] || variable.provenance} ·{" "}
          {variable.source}
        </p>
        <p>净流量 · {variable.rate_source}</p>
        <p>{scenario.source}</p>
        <ul>
          {result.sources.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
        <p>
          {result.method.join(" · ")}。随机种子 {result.inputs.seed}
          。样本范围由输入假设决定。
        </p>
      </details>
    </section>
  );
}

export default ForecastReport;
