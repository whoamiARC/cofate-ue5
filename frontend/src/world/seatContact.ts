import { Group, MathUtils, Object3D, Vector3 } from "three";
import type { Agent } from "./types";

export type SeatSpec = {
  seat: [number, number, number];
  heading: number;
  dock: [number, number];
  legacy_dock?: [number, number];
};
export type SeatMap = Record<string, SeatSpec>;

export function seatFor(agent: Agent, seats: SeatMap) {
  if (agent.posture !== "seated" || agent.travel) return undefined;
  if (agent.seat) return { seat: agent.seat, heading: agent.heading };
  // Replays recorded before the furniture update contain only the old dock.
  const matches = (spec: SeatSpec) =>
    [spec?.dock, spec?.legacy_dock].some(
      (p) =>
        p &&
        Math.hypot(p[0] - agent.position[0], p[1] - agent.position[1]) < 0.045,
    );
  const assigned = seats[agent.activity?.location || ""];
  return assigned && matches(assigned)
    ? assigned
    : Object.values(seats).find(matches);
}

export class SeatContact {
  private hips: Object3D | undefined;
  private point = new Vector3();
  constructor(model: Object3D) {
    this.hips = model.getObjectByName("Hips");
  }
  apply(offset: Group, seat?: Pick<SeatSpec, "seat">) {
    offset.position.set(0, 0, 0);
    if (!this.hips || !seat || !offset.parent) return 0;
    const base = offset.parent;
    this.hips.getWorldPosition(this.point);
    // These rigs descend from 0.68 m to 0.39 m. The pants at rest touch
    // the cushion 12 mm below the pelvis. Use the actual blended hip pose.
    const contact = MathUtils.smoothstep(
      0.68 - (this.point.y - base.position.y),
      0.01,
      0.28,
    );
    const [x, y, z] = seat.seat;
    this.point.set(x - this.point.x, y - 0.378, z - this.point.z);
    this.point.applyAxisAngle(Object3D.DEFAULT_UP, -base.rotation.y);
    offset.position.copy(this.point).multiplyScalar(contact);
    return contact;
  }
}
