"""Floor-plane kinematics for capsule footprints on a static, rectangular navigation mesh."""

import heapq
import itertools
import json
import math
from functools import lru_cache

from .interactions import navigation

STEP = 1 / 30
SPEED = 1.7
EPS = 1e-8


def _crosses(a, b, box):
    """Clip a segment against a Minkowski-expanded solid, including its interior."""
    lo, hi = 0.0, 1.0
    for i in range(2):
        d = b[i] - a[i]
        if abs(d) < EPS:
            if not box[i] < a[i] < box[i + 2]:
                return False
        else:
            t1, t2 = (box[i] - a[i]) / d, (box[i + 2] - a[i]) / d
            lo, hi = max(lo, min(t1, t2)), min(hi, max(t1, t2))
            if hi <= lo:
                return False
    return True


class NavigationMesh:
    def __init__(self, manifest):
        self.radius = r = manifest["actorRadius"]
        x0, z0, x1, z1 = manifest["floor"]
        self.floor = (x0 + r, z0 + r, x1 - r, z1 - r)
        self.boxes = {
            k: (x - r, z - r, X + r, Z + r)
            for k, (x, z, X, Z) in manifest["obstacles"].items()
        }
        self.buckets = None
        if len(self.boxes) >= 64:
            self.buckets = {}
            for box in self.boxes.values():
                for cell in self.bucket_cells(box):
                    self.buckets.setdefault(cell, []).append(box)
        self.docks = {}
        for entry in manifest.get("interactions", {}).values():
            dock, approach = tuple(entry["dock"]), tuple(entry["approach"])
            if dock != approach:
                self.docks[dock] = approach
        # Decompose the exact walkable footprint at every expanded obstacle edge.
        xs = sorted(
            {self.floor[0], self.floor[2]}
            | {
                v
                for b in self.boxes.values()
                for v in (b[0], b[2])
                if self.floor[0] < v < self.floor[2]
            }
        )
        zs = sorted(
            {self.floor[1], self.floor[3]}
            | {
                v
                for b in self.boxes.values()
                for v in (b[1], b[3])
                if self.floor[1] < v < self.floor[3]
            }
        )
        self.cells = {}
        for i, (x, X) in enumerate(itertools.pairwise(xs)):
            for j, (z, Z) in enumerate(itertools.pairwise(zs)):
                mid = ((x + X) / 2, (z + Z) / 2)
                if self.clear(mid, mid):
                    self.cells[i, j] = (mid, (x, z, X, Z))

    @staticmethod
    def bucket_cells(bounds):
        x, z, X, Z = (math.floor(value / 32) for value in bounds)
        return itertools.product(range(x, X + 1), range(z, Z + 1))

    def clear(self, a, b):
        x, z, X, Z = self.floor
        if not all(x <= p[0] <= X and z <= p[1] <= Z for p in (a, b)):
            return False
        if self.buckets is None:
            boxes = self.boxes.values()
        else:
            span = (min(a[0], b[0]), min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1]))
            boxes = itertools.chain.from_iterable(self.buckets.get(cell, ()) for cell in self.bucket_cells(span))
        return not any(_crosses(a, b, box) for box in boxes)

    def _cell(self, p):
        return next(
            (
                idx
                for idx, (_, b) in self.cells.items()
                if b[0] <= p[0] <= b[2] and b[1] <= p[1] <= b[3]
            ),
            None,
        )

    def route(self, start, end):
        start, end = tuple(start), tuple(end)
        a, b = self.docks.get(start, start), self.docks.get(end, end)
        if self.clear(a, b):
            mid = [a, b]
        else:
            source, target = self._cell(a), self._cell(b)
            if source is None or target is None:
                return []
            parents, dist, queue = {source: None}, {source: 0}, [(0, 0, source)]
            while queue:
                _, g, idx = heapq.heappop(queue)
                if idx == target:
                    break
                if dist[idx] != g:
                    continue
                i, j = idx
                for nxt in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                    if nxt not in self.cells:
                        continue
                    center = self.cells[nxt][0]
                    cost = g + math.dist(self.cells[idx][0], center)
                    if cost >= dist.get(nxt, math.inf):
                        continue
                    dist[nxt], parents[nxt] = cost, idx
                    heapq.heappush(
                        queue,
                        (cost + math.dist(center, self.cells[target][0]), cost, nxt),
                    )
            if target not in parents:
                return []
            path = [b]
            while target is not None:
                path.append(self.cells[target][0])
                target = parents[target]
            path = [a, *reversed(path)]
            mid = [a]
            for i in range(1, len(path) - 1):
                if not self.clear(mid[-1], path[i + 1]):
                    mid.append(path[i])
            mid.append(b)
        points = [start, *mid, end]
        return [list(p) for i, p in enumerate(points) if i == 0 or p != points[i - 1]]


@lru_cache(maxsize=32)
def _mesh(source):
    return NavigationMesh(json.loads(source) if source else navigation())


def navigation_mesh(nav=None):
    source = json.dumps({k: nav[k] for k in ("floor", "actorRadius", "obstacles", "interactions")}, sort_keys=True) if nav is not None else None
    return _mesh(source)


def _safe(actor, proposed, others, mesh, docking):
    start = actor["position"]
    if not docking and not mesh.clear(start, proposed):
        return False
    for other in others:
        if other is actor:
            continue
        origin = other["position"]
        # New overlap is forbidden; externally supplied overlapping spawns may separate.
        spacing = 2 * mesh.radius + 0.005
        if math.dist(origin, proposed) < min(math.dist(start, origin) + EPS, spacing):
            return False
    return True


def _step(actor, others, mesh):
    t = actor["travel"]
    start = actor["position"]
    end = t["points"][t["leg"]]
    length = math.dist(start, end)
    stride = min(length, SPEED * STEP)
    dx, dz = ((end[i] - start[i]) / length if length else 0 for i in range(2))
    dock = t.get("dock_leg") == t["leg"] or tuple(end) in mesh.docks
    candidates = [(dx, dz)]
    if not dock:
        # Both walkers pass on their own right. Turn farther only when blocked.
        for degrees in (38, 70, 90, -38, -70, -90):
            angle = math.radians(degrees)
            candidates.append(
                (
                    dx * math.cos(angle) - dz * math.sin(angle),
                    dx * math.sin(angle) + dz * math.cos(angle),
                )
            )
    for x, z in candidates:
        p = [start[0] + x * stride, start[1] + z * stride]
        if not _safe(actor, p, others, mesh, dock):
            continue
        actor.update(position=p, heading=math.atan2(x, z))
        if math.dist(p, end) < EPS:
            actor["position"] = end.copy()
            t["leg"] += 1
            if t["leg"] == len(t["points"]):
                actor.pop("travel")
        return True
    return False


def _check_progress(actor, mesh, now):
    travel = actor["travel"]
    leg = travel["leg"]
    distance = math.dist(actor["position"], travel["points"][leg])
    progress = travel.get("progress")
    if not progress or progress["leg"] != leg or distance < progress["distance"] - 0.06:
        travel["progress"] = {"leg": leg, "distance": distance, "at": now}
        return
    if now - progress["at"] < 4:
        return
    # Try an alternative path from the actual position once. Repeated failure
    # releases the reservation so the resident can choose another activity.
    points = mesh.route(actor["position"], travel["to"]) if not travel.get("rerouted") else []
    if len(points) < 2:
        travel["blocked"] = "no_route"
        return
    travel.update(points=points, leg=1, rerouted=True)
    travel.pop("progress", None)
    travel.pop("dock_leg", None)
    if tuple(points[0]) in mesh.docks:
        travel["dock_leg"] = 1


def advance_agents(agents, sim_now, nav=None):
    """Advance all currently travelling agents in shared fixed simulated steps.

    Position, heading and pending route progress persist in the world snapshot.
    travel_trace is a list of [simulation_seconds, x, z] over the most recent update.
    """
    movers = sorted(
        (a for a in agents if a.get("travel") and not a["travel"].get("blocked")),
        key=lambda a: a["id"],
    )
    if not movers:return
    mesh = navigation_mesh(nav)
    for a in movers:
        t = a["travel"]
        if "physics_at" not in t:
            points = mesh.route(a["position"], t["to"])
            if not points:
                # Leave the caller's interaction uncompleted. Replanning may be triggered.
                t["blocked"] = "no_route"
                continue
            if len(points) == 1:
                a.pop("travel")
                continue
            t.update(points=points, leg=1, physics_at=t["start"])
            t["duration"] = sum(math.dist(a, b) for a, b in itertools.pairwise(points)) / SPEED
            if tuple(points[0]) in mesh.docks:
                t["dock_leg"] = 1
        a["travel_trace"] = [[t["physics_at"], *a["position"]]]
    active = [a for a in movers if a.get("travel", {}).get("physics_at") is not None]
    if not active:
        return
    start = min(a["travel"]["physics_at"] for a in active)
    # Dorm walks are short. After a long offline span, a blocked actor can wait
    # for the next decision without replaying millions of identical contact steps.
    count = min(1800, max(0, int((sim_now - start + 1e-7) / STEP)))
    for index in range(count):
        if not active:
            break
        step_time = start + (index + 1) * STEP
        for a in active.copy():
            t = a["travel"]
            if t["physics_at"] + STEP > step_time + 1e-6:
                continue
            _step(a, agents, mesh)
            t["physics_at"] = step_time
            if "travel" in a:
                _check_progress(a, mesh, step_time)
            trace = a["travel_trace"]
            sample = [step_time, *a["position"]]
            if len(trace) >= 2:
                previous, last = trace[-2:]
                # Preserve bends and stops; coalesce only constant velocity.
                period = max(EPS, last[0] - previous[0])
                if all(
                    abs(
                        (last[i] - previous[i]) * (step_time - last[0]) / period
                        - (sample[i] - last[i])
                    )
                    < 1e-6
                    for i in (1, 2)
                ):
                    trace.pop()
            trace.append(sample)
            if "travel" not in a or t.get("blocked"):
                active.remove(a)
    if count == 1800:
        for a in active:
            a["travel"]["physics_at"] = sim_now
