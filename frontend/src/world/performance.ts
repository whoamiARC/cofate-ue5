import * as T from "three";
import patterns from "./gestureTracks.json";
import type { Agent } from "./types";

export function individualPhase(id: string) {
  let h = 2166136261;
  for (const char of id) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967296;
}

const cache = new WeakMap<T.AnimationClip[], Map<string, T.AnimationClip>>();
export function performanceClips(source: T.AnimationClip[]) {
  const cached = cache.get(source);
  if (cached) return cached;
  const clips = new Map(source.map((c) => [c.name, c]));
  const sitDown = clips.get("sit_down");
  if (sitDown) {
    const transition = sitDown.clone();
    transition.duration = Math.min(0.78, sitDown.duration);
    clips.set("sit_down", transition);
  }
  for (const [name, pattern] of Object.entries(patterns)) {
    const base = clips.get(pattern.base);
    if (!base) continue;
    const replace = new Set(
      Object.keys(pattern.rotations).map((n) => n + ".quaternion"),
    );
    const tracks = base.tracks
      .filter((t) => !replace.has(t.name))
      .map((t) => t.clone().scale(pattern.duration / base.duration));
    for (const [bone, values] of Object.entries(pattern.rotations)) {
      tracks.push(
        new T.QuaternionKeyframeTrack(
          bone + ".quaternion",
          values.map((_, i) => (pattern.duration * i) / (values.length - 1)),
          values.flat(),
        ),
      );
    }
    clips.set(name, new T.AnimationClip(name, pattern.duration, tracks));
  }
  // Use a planted standing lower body for handheld tasks performed away from a seat.
  // The upper torso and prop are raised together from the seated reference pose.
  const standing = clips.get("idle");
  if (standing)
    for (const action of [
      "reading",
      "drinking",
      "using_phone",
      "eating",
      "typing",
    ]) {
      const task = clips.get(action);
      if (!task) continue;
      const upper = task.tracks
        .filter((t) =>
          /^(Shoulder|UpperArm|LowerArm|Palm|Finger|Thumb|Held)/.test(t.name),
        )
        .map((t) => {
          const track = t.clone();
          if (/^Held.*\.position$/.test(track.name))
            for (let i = 1; i < track.values.length; i += 3) {
              track.values[i] += 0.29;
              track.values[i + 1] += 0.09;
            }
          return track;
        });
      const keep = new Set(upper.map((t) => t.name));
      clips.set(
        "standing_" + action,
        new T.AnimationClip("standing_" + action, task.duration, [
          ...standing.tracks
            .filter((t) => !keep.has(t.name))
            .map((t) => t.clone().scale(task.duration / standing.duration)),
          ...upper,
        ]),
      );
    }
  cache.set(source, clips);
  return clips;
}

export function poseFor(a: Agent, walking: boolean, speaking = Boolean(a.speech)) {
  if (walking) return "walk";
  const sitting = a.posture === "seated",
    resting = a.posture === "reclined";
  const action = a.action,
    kind = a.activity?.kind,
    place = a.activity?.location || "";
  if (action === "build") return "shelf_reach";
  if (
    sitting &&
    ["sit", "sit_down", "lying", "sleeping", "smile", "turn_to"].includes(
      action,
    )
  )
    return "seated_rest";
  if (!resting && ["lying", "sleeping"].includes(action)) return "relaxed";
  if (action === "talk" || action === "listen") {
    if (resting) return "lying";
    if (action === "listen" || !speaking) return sitting ? "seated_listen" : "consider";
    if (sitting) return "seated_explain";
    return ["laughing", "shrugging"].includes(a.gesture || "")
      ? a.gesture!
      : "explain";
  }
  if (action === "idle" || action === "walk_to") {
    if (sitting) return "seated_rest";
    if (resting) return "lying";
    if (kind === "survey" || kind === "window") return "lookout";
    if ((kind === "social" || kind === "coordination") && a.gaze_target)
      return "consider";
    return "relaxed";
  }
  if (
    a.posture === "standing" &&
    ["reading", "drinking", "using_phone", "eating", "typing"].includes(action)
  ) {
    if (action === "typing" && place.startsWith("board")) return "board";
    return "standing_" + action;
  }
  return action;
}
export const seatedPose = (p: string) =>
  [
    "sit",
    "sit_down",
    "typing",
    "reading",
    "using_phone",
    "drinking",
    "eating",
    "seated_explain",
    "seated_listen",
    "seated_rest",
    "seated_ease",
  ].includes(p);
