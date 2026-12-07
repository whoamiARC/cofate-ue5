import { useEffect, useId, useRef, useState } from "react";
import { useDisplayPreferences } from "../displayLocale";
import type { SimulationClock } from "./clock";
import { speechRhythm } from "./speechTiming";
import type { Agent, DialoguePair, WorldEvent } from "./types";

export type HeadPoint = { x: number; y: number; bottom?: number; radius?: number };
type Rectangle = { x: number; y: number; w: number; h: number };

function overlaps(a: Rectangle, b: Rectangle, gap = 0) {
  return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}

export function placeSpeechBubbles(
  buttons: Map<string, HTMLButtonElement>,
  points: Map<string, HeadPoint>,
  viewport: { x: number; y: number; width: number; height: number },
  links?: Map<string, SVGPathElement>,
) {
  const gap = 7;
  const left = viewport.x + gap;
  const right = viewport.x + viewport.width - gap;
  const top = viewport.y + 12;
  const bottom = viewport.y + viewport.height - 52;
  const bodies = [...points.values()].map(({ x, y, bottom, radius = 15 }) => ({
    x: x - radius, y: y - radius * 0.65, w: radius * 2,
    h: Math.max(26, (bottom ?? y + viewport.height * 0.17) - y + radius * 0.65),
  }));
  const visible = new Set<HTMLButtonElement>();
  const boxes = [...buttons].flatMap(([id, node]) => {
    const point = points.get(id);
    if (!point || node.hidden) return [];
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    if (!w || !h || w > right - left || h > bottom - top) return [];
    return [{ id, node, w, h, point, speaking: node.classList.contains("speaking") }];
  });
  const priority = (box: typeof boxes[number]) => Number(box.speaking) * 4 +
    Number(box.node.classList.contains("conversing")) * 3 +
    Number(box.node.classList.contains("chosen")) * 2 + Number(box.node.classList.contains("addressed"));
  boxes.sort((a, b) => priority(b) - priority(a) || a.point.y - b.point.y);
  const placed: Rectangle[] = [];
  const labelBoxes = new Map<string, Rectangle>();
  for (const box of boxes) {
    const { point, w, h } = box;
    const above = point.y - h - gap - (point.radius ?? 15) * 0.65;
    const center = point.x - w / 2;
    const obstructions = [...bodies, ...placed];
    const nearby = obstructions.filter((p) => Math.abs(p.x + p.w / 2 - point.x) < w && Math.abs(p.y - point.y) < h * 2).slice(0, 8);
    const xs = [center, left, right - w, ...nearby.flatMap((p) => [p.x - w - gap, p.x + p.w + gap])]
      .map((x) => Math.min(right - w, Math.max(left, x)));
    const ys = [above, top, bottom - h, point.y + gap, ...placed.flatMap((p) => [p.y - h - gap, p.y + p.h + gap])]
      .map((y) => Math.min(bottom - h, Math.max(top, y)));
    let best: Rectangle | undefined;
    let score = Infinity;
    for (const x of xs) {
      for (const y of ys) {
        const distance = Math.abs(x - center) + Math.abs(y - above);
        const candidate = { x: Math.round(x), y: Math.round(y), w, h };
        if (distance < score && !obstructions.some((p) => overlaps(candidate, p, 3))) {
          best = candidate;
          score = distance;
        }
      }
    }
    if (!best && box.speaking) {
      best = { x: Math.max(left, Math.min(right - w, center)), y: Math.max(top, Math.min(bottom - h, above)), w, h };
    }
    if (!best) continue;
    placed.push(best);
    labelBoxes.set(box.id, best);
    const transform = `translate3d(${best.x}px, ${best.y}px, 0)`;
    if (box.node.style.transform !== transform) box.node.style.transform = transform;
    visible.add(box.node);
  }
  for (const node of buttons.values()) {
    const visibility = visible.has(node) ? "visible" : "hidden";
    if (node.style.visibility !== visibility) node.style.visibility = visibility;
  }
  for (const [id, path] of links ?? []) {
    const target = path.dataset.to;
    let start = points.get(id), end = target ? points.get(target) : undefined;
    let d = "";
    if (start && end) {
      if (Math.hypot(start.x - end.x, start.y - end.y) < 28 && target) {
        const fromLabel = labelBoxes.get(id), toLabel = labelBoxes.get(target);
        if (fromLabel && toLabel) {
          const centerBottom = (box: Rectangle) => ({ x: box.x + box.w / 2, y: box.y + box.h + 2 });
          start = centerBottom(fromLabel);
          end = centerBottom(toLabel);
        }
      }
      d = `M ${Math.round(start.x)} ${Math.round(start.y)} Q ${Math.round((start.x + end.x) / 2)} ${Math.round((start.y + end.y) / 2 + 18)} ${Math.round(end.x)} ${Math.round(end.y)}`;
    }
    if (path.getAttribute("d") !== d) path.setAttribute("d", d);
  }
}

type VisibleLine = { id: string; speech: string; target?: string; at: number; seconds: number };

function useVisibleLines(events: WorldEvent[], agents: Agent[], clock: SimulationClock) {
  const [visible, setVisible] = useState(new Map<string, VisibleLine>());
  const deadlines = useRef(new Map<string, number>());
  const initial = useRef(true);
  useEffect(() => {
    const latest = new Map<string, VisibleLine>();
    const people = new Set(agents.map((a) => a.id));
    const threads = new Set<string>();
    const receipts = new Set<string>();
    for (const event of events) {
      receipts.add(event.id);
      if (!event.speech || !event.actor || !people.has(event.actor) || event.clock_kind === "legacy_wall") continue;
      const thread = event.conversation_id || event.actor;
      if (threads.has(thread) || latest.has(event.actor)) continue;
      threads.add(thread);
      const at = Date.parse(event.at);
      if (!Number.isFinite(at)) continue;
      const seconds = event.speech_duration ?? speechRhythm(event.speech).duration;
      latest.set(event.actor, { id: event.id, speech: event.speech, at, seconds, target: event.target });
    }
    for (const actor of agents) {
      if (latest.has(actor.id) || !actor.speech || actor.action !== "talk") continue;
      const at = Date.parse(actor.speaker_time || "");
      if (!Number.isFinite(at)) continue;
      receipts.add(actor.action_id);
      latest.set(actor.id, { id: actor.action_id, speech: actor.speech, at,
        seconds: actor.speech_duration ?? speechRhythm(actor.speech).duration, target: actor.gaze_target ?? undefined });
    }
    const simNow = clock.now();
    const realNow = performance.now();
    for (const line of latest.values()) {
      const age = (simNow - line.at) / 1000;
      if (!deadlines.current.has(line.id) && age >= -1 && (age <= line.seconds + 3.5 ||
          (!initial.current && clock.rate === 1 && age <= 12))) {
        const remainder = Math.max(0, line.seconds - age) / Math.max(1, clock.rate);
        deadlines.current.set(line.id, realNow + remainder * 1000 + 3500);
      }
    }
    initial.current = false;
    for (const id of deadlines.current.keys()) if (!receipts.has(id)) deadlines.current.delete(id);
    function update() {
      const wall = performance.now();
      const next = new Map<string, VisibleLine>();
      for (const [actor, line] of latest) {
        if (next.size < 3 && (deadlines.current.get(line.id) ?? 0) > wall) {
          next.set(actor, line);
        }
      }
      setVisible((old) => old.size === next.size &&
        Array.from(next).every(([id, line]) => old.get(id)?.id === line.id) ? old : next);
      return next.size > 0;
    }
    if (!update()) return;
    const timer = window.setInterval(() => {
      if (!update()) window.clearInterval(timer);
    }, 200);
    return () => window.clearInterval(timer);
  }, [events, agents, clock, clock.rate]);
  return visible;
}

export function SpeechButtons({ agents, events, activeDialogue, clock, labels, links, selected, onDialogue }: {
  agents: Agent[];
  events: WorldEvent[];
  activeDialogue?: DialoguePair;
  clock: SimulationClock;
  labels: Map<string, HTMLButtonElement>;
  links: Map<string, SVGPathElement>;
  selected: string;
  onDialogue: (id: string) => void;
}) {
  const { t } = useDisplayPreferences();
  const arrow = useId();
  const lines = useVisibleLines(events, agents, clock);
  const people = new Map(agents.map((agent) => [agent.id, agent.name]));
  const pairs = new Map<string, string>();
  for (const [speaker, line] of lines) {
    if (line.target && people.has(line.target)) pairs.set(speaker, line.target);
  }
  if (activeDialogue && people.has(activeDialogue.speaker) && people.has(activeDialogue.listener)) {
    // Keep the pair visible while the next model turn is being prepared.
    pairs.delete(activeDialogue.listener);
    pairs.set(activeDialogue.speaker, activeDialogue.listener);
  }
  const targets = new Set(pairs.values());
  const pair = activeDialogue && pairs.has(activeDialogue.speaker)
    ? [activeDialogue.speaker, activeDialogue.listener]
    : pairs.entries().next().value;
  return (
    <div className="speech-layer" aria-label={t("人物头顶对白")}>
      <svg className="conversation-links" aria-hidden="true">
        <defs><marker id={arrow} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
          <polygon points="0 0, 6 3, 0 6" />
        </marker></defs>
        {[...pairs].map(([id, listener]) =>
          <path key={id} data-from={id} data-to={listener} markerEnd={`url(#${arrow})`} ref={(element) => {
            if (element) links.set(id, element);
            else links.delete(id);
          }} />)}
      </svg>
      {pair && <div className="conversation-pair" aria-label={t("当前对话双方")}>
        {people.get(pair[0])} <i aria-hidden="true">→</i> {people.get(pair[1])}
      </div>}
      {agents.map((agent) => {
        const line = lines.get(agent.id);
        return (
        <button
          key={agent.id}
          data-agent={agent.id}
          className={`bubble${agent.id === selected ? " chosen" : ""}${line ? " speaking" : ""}${pairs.has(agent.id) ? " conversing" : ""}${targets.has(agent.id) ? " addressed" : ""}`}
          title={t(line ? "查看完整对话" : "查看对话记录")}
          aria-label={agent.name + " · " + t(line ? "查看完整对话" : "查看对话记录")}
          ref={(el) => {
            if (el) labels.set(agent.id, el);
            else labels.delete(agent.id);
          }}
          onClick={() => onDialogue(agent.id)}
        >
          <b>{agent.name}</b>
          {line && <span>{agent.emotion}</span>}
          {line && <q>{line.speech}</q>}
        </button>
      );})}
    </div>
  );
}
