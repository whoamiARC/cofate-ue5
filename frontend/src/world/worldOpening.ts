import { api } from "../identity";
import type { Runtime } from "./types";

export type RendererGrant =
  | { engine: "unreal"; player: string }
  | { engine: "web" }
  | { engine: "unavailable"; reason: string };

export function loadWorldOpening(id: string, signal: AbortSignal) {
  const base = "/worlds/" + id;
  return {
    snapshot: api<Runtime>(base + "/runtime", "GET", undefined, signal).catch(() => null),
    renderer: api<RendererGrant>(base + "/renderer", "GET", undefined, signal).catch(() => null),
  };
}

export type WorldOpening = ReturnType<typeof loadWorldOpening>;
