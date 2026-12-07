import { useEffect, useState } from "react";

export class SimulationClock {
  private serverMs = 0;
  private wallMs = Date.now();
  private activeMs: number | null = null;
  private received = performance.now();
  private syncedWall = false;
  rate = 0;
  sync(iso: string, scale: number, running: boolean, wall?: {
    wall_time?: string;
    active_wall_seconds?: number;
  }) {
    const local = performance.now();
    const anchored = Date.parse(iso);
    // Suppress brief backward jitter from variable transport latency during playback.
    this.serverMs =
      running && this.rate === scale
        ? Math.max(this.now(), anchored)
        : anchored;
    const wallSample = Date.parse(wall?.wall_time ?? "");
    this.wallMs = Number.isFinite(wallSample) ? (this.syncedWall ? Math.max(this.wallNow(), wallSample) : wallSample) : Date.now();
    this.syncedWall = Number.isFinite(wallSample);
    if (typeof wall?.active_wall_seconds === "number" && Number.isFinite(wall.active_wall_seconds)) {
      const measured = Math.max(0, wall.active_wall_seconds * 1000);
      this.activeMs = running && this.rate > 0 ? Math.max(this.activeNow() ?? 0, measured) : measured;
    } else this.activeMs = null;
    this.received = local;
    this.rate = running ? scale : 0;
  }
  now() {
    return (
      this.serverMs + Math.max(0, performance.now() - this.received) * this.rate
    );
  }
  seconds(wallDelta: number) {
    return Math.max(0, wallDelta) * this.rate;
  }
  wallNow() {
    return this.wallMs + Math.max(0, performance.now() - this.received);
  }
  activeNow() {
    return this.activeMs == null ? null : this.activeMs + (this.rate > 0 ? Math.max(0, performance.now() - this.received) : 0);
  }
}
export function useClockDisplay(clock: SimulationClock) {
  const [readings, set] = useState(() => ({ world: clock.now(), wall: clock.wallNow(), active: clock.activeNow() }));
  useEffect(() => {
    let last = "";
    function paint() {
      const world = clock.now(), wall = clock.wallNow(), active = clock.activeNow();
      const seconds = [world, wall, active].map((value) => value == null ? "" : Math.floor(value / 1000)).join(":");
      if (seconds !== last) {
        last = seconds;
        set({ world, wall, active });
      }
    }
    paint();
    const timer = window.setInterval(paint, 200);
    return () => window.clearInterval(timer);
  }, [clock]);
  return readings;
}
