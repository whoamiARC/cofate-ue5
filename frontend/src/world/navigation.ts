export type FloorPoint = [number, number];

// A reopened room can receive an actor halfway along the Worker's persisted route.
export function remainingRoute(
  from: FloorPoint,
  points: FloorPoint[],
): FloorPoint[] {
  if (points.length <= 1) return points.slice();
  let bestDistance = Infinity,
    next = 1;
  for (let i = 1; i < points.length; i++) {
    const [x, z] = points[i - 1],
      dx = points[i][0] - x,
      dz = points[i][1] - z;
    const length2 = dx * dx + dz * dz;
    const t = length2
      ? Math.min(
          1,
          Math.max(0, ((from[0] - x) * dx + (from[1] - z) * dz) / length2),
        )
      : 1;
    const distance = Math.hypot(x + t * dx - from[0], z + t * dz - from[1]);
    if (distance <= bestDistance) {
      bestDistance = distance;
      next = i;
    }
  }
  return points.slice(next);
}
// Bed and desk bays open towards the central aisle. Moving between two bays
// always passes through the aisle, including when a previous route is interrupted.
export function dormRoute(from: FloorPoint, to: FloorPoint): FloorPoint[] {
  if (Math.hypot(from[0] - to[0], from[1] - to[1]) < 0.025) return [];
  const lane = (x: number) => Math.max(-1.86, Math.min(1.86, x));
  return [
    [lane(from[0]), from[1]],
    [lane(to[0]), to[1]],
    [to[0], to[1]],
  ];
}
