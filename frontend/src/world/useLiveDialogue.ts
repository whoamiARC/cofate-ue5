import { useEffect, useRef, useState } from "react";
import type { SimulationClock } from "./clock";
import type { Agent, WorldEvent } from "./types";
import { speechRhythm } from "./speechTiming";
import { localUtterance } from "./voice";

export type LiveLine = {
  id: string;
  actor: string;
  text: string;
  duration?: number | null;
  startedAt: number | null;
  boundary?: { character: number; at: number };
};

export function useLiveDialogue(world: string, events: WorldEvent[] | undefined, agents: Agent[] | undefined,
  realtime: boolean, clock: SimulationClock) {
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<LiveLine | null>(null);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const next = useRef<WorldEvent | undefined>(undefined);
  const seen = useRef("");
  const latest = events?.find((event) => event.speech && event.actor && event.clock_kind !== "legacy_wall");

  function stop() {
    const wasSpeaking = !!utterance.current;
    utterance.current = null;
    active.current = null;
    next.current = undefined;
    if (wasSpeaking) window.speechSynthesis.cancel();
  }

  function speak(event?: WorldEvent) {
    if (!event?.actor || document.hidden) return;
    const age = (clock.now() - Date.parse(event.at)) / 1000;
    const duration = event.speech_duration ?? speechRhythm(event.speech).duration;
    if (!Number.isFinite(age) || age > duration + 0.75) return;
    const actor = agents?.find((person) => person.id === event.actor);
    const line = localUtterance(event.speech, actor?.voice, actor?.visual_appearance ?? actor?.appearance);
    if (!line) {
      setError("此设备没有可用的本地中文语音");
      setEnabled(false);
      return;
    }
    const live: LiveLine = { id: event.id, actor: event.actor, text: event.speech, duration, startedAt: null };
    utterance.current = line;
    active.current = live;
    line.onstart = () => {
      if (utterance.current === line) live.startedAt = performance.now();
    };
    line.onboundary = (event) => {
      if (utterance.current === line && event.name === "word" && event.charIndex > 0) {
        live.boundary = { character: event.charIndex, at: performance.now() };
      }
    };
    line.onend = () => {
      if (utterance.current !== line) return;
      const pending = next.current;
      next.current = undefined;
      active.current = null;
      utterance.current = null;
      speak(pending);
    };
    line.onerror = () => {
      if (utterance.current !== line) return;
      stop();
      setError("无法播放实时对白");
      setEnabled(false);
    };
    window.speechSynthesis.speak(line);
  }

  useEffect(() => {
    if (!enabled || !realtime) {
      stop();
      return;
    }
    if (!latest || latest.id === seen.current) return;
    seen.current = latest.id;
    if (utterance.current) next.current = latest;
    else speak(latest);
  }, [enabled, realtime, latest]);

  useEffect(() => {
    function visibility() {
      if (document.hidden) stop();
    }
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      stop();
      seen.current = "";
    };
  }, [world]);

  function toggle() {
    if (enabled) {
      stop();
      setEnabled(false);
      return;
    }
    if (!localUtterance("嗯")) {
      setError("此设备没有可用的本地中文语音");
      return;
    }
    setError("");
    setEnabled(true);
    if (realtime && latest) {
      seen.current = latest.id;
      speak(latest);
    }
  }
  return { active, enabled, error, toggle };
}
