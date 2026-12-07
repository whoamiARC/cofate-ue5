import * as T from "../frontend/node_modules/three/build/three.module.js";
import { assembly, furniture } from "./v6_furnishings.mjs";
import { fixture } from "./v6_fixtures.mjs";
import { enclosed, sceneDetails } from "./v6_scene_details.mjs";

const round = (n) => Math.round(n * 10000) / 10000;

function architecture(width, depth, surface, exterior, id) {
  const { group, b } = assembly("Architecture");
  const floor = b(surface, 0, -0.108, 0, width, 0.216, depth);
  if (surface === "oak") {
    floor.material = floor.material.clone();
    floor.material.name = "textured-floor";
    floor.material.color.setHex(0xe1d2c2);
  }
  if (exterior) {
    const path = (x, z, w, d, m = "stone") => b(m, x, 0.008, z, w, 0.016, d);
    if (id === "housing-block") {
      path(0, 5.24, width, 3.10, "asphalt");
      path(0, 7.34, width, 1.08, "stone");
      path(0, -2.72, width, 1.22, "stone");
      path(0, 2.82, width, 1.68, "stone");
      path(-9.04, -.08, 1.2, 4.60, "stone");
      path(8.74, -.08, 1.2, 4.60, "stone");
      for (const x of [-10.0, -7.6, -5.2, 4.0, 6.4, 8.8]) {
        b("linen", x - 1.1, .020, 5.86, .043, .009, 1.94);
        b("linen", x, .020, 6.81, 2.2, .009, .038);
      }
      for (const x of [-7.14, 5.91]) {
        path(x, -3.51, 1.09, 1.02, "concrete");
        path(x, -3.05, .67, .32, "mortar");
      }
      for (let i = 0; i < 12; i++) {
        const x = -10.62 + i * 1.9;
        b("stone", x, .042, 3.64, 1.84, .045, .112);
        b("dark", x + .52, .021, 3.75, .22, .01, .118);
        for (const z of [-2.15, 2.05, 6.91]) path(x, z, .009, 1.01, "mortar");
      }
      path(-6.8, -.9, 2.14, 1.16, "garden");
      path(6.0, .63, 1.86, 1.40, "garden");
    } else if (id === "transit-stop") {
      path(0, -2.55, width, 3.8);
      path(0, 3.65, width, 2.7);
      for (let x = -8; x <= 8; x += 2) path(x, 1.05, 0.96, 0.06, "cream");
      for (let i = 0; i < 6; i++)
        path(-7.2, -0.72 + i * 0.53, 0.5, 0.25, "cream");
    } else if (surface === "garden") {
      path(0, 1, width, 1.7);
      path(-3, 0, 1.65, depth);
      path(3.5, 0, 3.65, 4.5);
    } else {
      for (let i = 1; i < depth; i++)
        path(0, i - depth / 2, width, 0.015, "wood");
      path(0, depth / 2 - 0.24, width, 0.43, "stone");
      if (id === "industrial-park")
        for (const x of [-7.6, -5.9, 5.9, 7.6])
          path(x, 0.3, 0.045, 4.2, "gold");
    }
    return group;
  }
  const h = id === "compact-loft-dorm" ? 2.85 : depth > 9 ? 3.45 : 2.8;
  const x0 = -width / 2,
    z0 = -depth / 2;
  const count = enclosed.has(id) ? 0 : Math.max(1, Math.round(width / 3.5)),
    spacing = width / Math.max(1, count);
  const windowW = Math.min(2.28, spacing * 0.65),
    sill = 0.98,
    head = h - 0.38;
  b("plaster", x0, h / 2, 0, 0.12, h, depth);
  b("wood", x0 + 0.068, 0.085, 0, 0.03, 0.17, depth);
  b("plaster", 0, sill / 2, z0, width, sill, 0.12);
  b("plaster", 0, (head + h) / 2, z0, width, h - head, 0.12);
  if (!count) b("plaster", 0, (sill + head) / 2, z0, width, head - sill, .12);
  for (let i = 0; i < count; i++) {
    const x = x0 + spacing * (i + 0.5);
    const rail = (spacing - windowW) / 2;
    for (const side of [-1, 1])
      b(
        "plaster",
        x + (side * (windowW + rail)) / 2,
        (sill + head) / 2,
        z0,
        rail,
        head - sill,
        0.12,
      );
    b("glass", x, (sill + head) / 2, z0 + 0.005, windowW, head - sill, 0.035);
    b("white", x, sill, z0 + 0.085, windowW + 0.1, 0.055, 0.2);
    b("white", x, head, z0 + 0.06, windowW, 0.063, 0.07);
    for (const j of [-0.5, 0, 0.5])
      b(
        "white",
        x + windowW * j,
        (sill + head) / 2,
        z0 + 0.04,
        0.05,
        head - sill,
        0.07,
      );
  }
  // Low cutaway walls keep furniture readable while retaining the actual entry.
  const doorX = width * 0.24,
    doorW = Math.min(0.91, width * 0.26);
  const left = doorX - doorW / 2,
    right = doorX + doorW / 2;
  b("plaster", (x0 + left) / 2, 0.16, depth / 2, left - x0, 0.32, 0.105);
  b(
    "plaster",
    (width / 2 + right) / 2,
    0.16,
    depth / 2,
    width / 2 - right,
    0.32,
    0.105,
  );
  b("wood", doorX, 0.027, depth / 2, doorW, 0.054, 0.18);
  const jamb = b("oak", right, 0.9, depth / 2 - 0.35, 0.042, 1.8, 0.72);
  jamb.rotation.y = 0.12;
  const grooves = surface === "tile" ? 0.6 : surface === "oak" ? 0.25 : 1.9;
  if (surface !== "carpet") {
    for (let z = z0 + grooves; z < depth / 2; z += grooves)
      b("wood", 0, 0.001, z, width, 0.002, 0.005);
    if (surface === "tile")
      for (let x = x0 + grooves; x < width / 2; x += grooves)
        b("concrete", x, 0.002, 0, 0.006, 0.003, depth);
  }
  if (id === "sports-hall") {
    for (const side of [-1, 1]) {
      b("white", side * 14, 0.012, 0, 0.045, 0.012, 15);
      b("white", 0, 0.012, side * 7.5, 28, 0.012, 0.045);
      b("slate", side * 11.2, 0.009, 0, 5.48, 0.011, 4.9);
      b("white", side * 8.5, 0.016, 0, 0.045, 0.013, 4.92);
    }
    b("white", 0, 0.014, 0, 0.047, 0.015, 15);
    const paint = group.children.at(-1).material;
    const ring = new T.Mesh(new T.RingGeometry(1.76, 1.8, 40), paint);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.018;
    group.add(ring);
  }
  return group;
}

export function buildPlan(id, plan, actions) {
  const [width, depth, surface, , placements] = plan;
  const exterior =
    surface === "paver" ||
    surface === "road" ||
    surface === "garden" ||
    id === "industrial-park";
  const bounds = [-width / 2, -depth / 2, width / 2, depth / 2];
  const scene = new T.Scene();
  scene.add(architecture(width, depth, surface, exterior, id));
  const obstacles = {},
    interactions = {};
  const specs = [];
  placements.forEach(([kind, x, z, turn = 0, scale = 1], i) => {
    const key = kind + "_" + (i + 1);
    const prop = furniture(kind, key, {
      withLaptop: id === "twin-dorm" && kind === "desk",
    });
    prop.position.set(x, 0.01, z);
    prop.rotation.y = (turn * Math.PI) / 2;
    prop.scale.setScalar(scale);
    scene.add(prop);
    prop.updateMatrixWorld(true);
    const bb = new T.Box3().setFromObject(prop);
    if (kind === "street-tree")
      obstacles[key] = [x - .12, z - .12, x + .12, z + .12].map(round);
    else if (kind !== "rug")
      obstacles[key] = [bb.min.x, bb.min.z, bb.max.x, bb.max.z].map(round);
    if (!actions[kind] || !obstacles[key]) return;
    const world = (x, y, z) =>
      prop
        .localToWorld(new T.Vector3(x, y, z))
        .toArray()
        .map(round);
    const pick = (x, z) => {
      const [X, , Z] = world(x, 0, z);
      return [X, Z];
    };
    const collision_shape = {
      type: "aabb",
      min: bb.min.toArray().map(round),
      max: bb.max.toArray().map(round),
    };
    const standingHeading = prop.rotation.y + Math.PI;
    const signature = { collision_shape, actions: actions[kind] };
    const bench = ["lounge", "bench"].includes(kind);
    const table = [
      "work",
      "reading",
      "desk",
      "drawing",
      "lab",
      "dining",
      "meeting",
      "loft",
      "conference",
    ].includes(kind);
    if (bench || table) {
      const seatX = bench
        ? [-0.405, 0.405]
        : kind === "conference"
          ? [-0.83, 0, 0.83]
          : [kind === "loft" ? -0.28 : 0];
      const seatZ = bench
        ? 0.25
        : kind === "loft"
          ? 0.53
          : kind === "conference"
            ? 0.84
            : 0.62;
      const seatY = bench ? 0.39 : 0.495;
      seatX.forEach((sx, num) => {
        const resource = key + (num === 1 ? "_right" : num === 2 ? "_end" : "");
        const dock = bench ? pick(sx, 0.7) : pick(sx, seatZ + 0.47);
        specs.push([
          resource,
          {
            ...signature,
            approach: dock,
            dock,
            seat: world(sx, seatY, seatZ),
            ...(kind === "loft"
              ? {
                  keyboard: world(-0.28, 0.805, -0.015),
                  book: world(-0.67, 0.797, -0.07),
                }
              : {}),
            heading: bench ? prop.rotation.y : standingHeading,
            resource,
            height: 0,
            posture: "seated",
          },
        ]);
      });
      if (kind === "loft") {
        const ladder = pick(0.765, 1);
        const resource = key + "_bed";
        specs.push([resource, {
          ...signature,
          actions: ["resting", "sleeping"],
          approach: ladder,
          dock: ladder,
          bed: world(0.02, 1.882, 0),
          ladder: world(0.765, 0, 0.47),
          ladder_heading: standingHeading,
          height: 1.892,
          heading: prop.rotation.y + Math.PI / 2,
          posture: "reclined",
          resource,
        }]);
      }
    } else if (kind === "bed") {
      const dock = pick(0, 0),
        approach = pick(0, 0.75);
      specs.push([
        key,
        {
          ...signature,
          approach,
          dock,
          height: 0.61,
          heading: prop.rotation.y + Math.PI / 2,
          posture: "reclined",
          resource: key,
        },
      ]);
    } else {
      const gap =
        kind === "bookshelf"
          ? 0.76
          : kind === "sink"
            ? 0.73
            : kind === "board" || kind === "screen"
              ? 0.65
              : 0.8;
      const dock = pick(0, gap);
      specs.push([
        key,
        {
          ...signature,
          approach: dock,
          dock,
          height: 0,
          heading: standingHeading,
          posture: "standing",
          resource: key,
        },
      ]);
    }
  });
  for (const [index, [kind, x, z, turn = 0, y = 0]] of (sceneDetails[id] ?? []).entries()) {
    const key = `facility_${kind}_${index + 1}`;
    const { group, footprint } = fixture(kind, key);
    if (footprint) {
      const [w, d] = Math.abs(turn) % 2 === 1 ? [...footprint].reverse() : footprint;
      const box = [x - w / 2, z - d / 2, x + w / 2, z + d / 2].map(round);
      if (box[0] < bounds[0] || box[1] < bounds[1] || box[2] > bounds[2] || box[3] > bounds[3])
        throw Error(`${id} has an out-of-bounds floor fixture ${kind}`);
      const overlap = Object.entries(obstacles).find(([, [a, b, c, d]]) =>
        Math.min(c, box[2]) - Math.max(a, box[0]) > .04 &&
        Math.min(d, box[3]) - Math.max(b, box[1]) > .04);
      if (overlap) throw Error(`${id} fixture ${kind} intersects ${overlap[0]}`);
      obstacles[key] = box;
      if (kind === "bottle-filler") {
        const heading = turn * Math.PI / 2;
        const dock = [x + Math.sin(heading) * .52, z + Math.cos(heading) * .52].map(round);
        specs.push([key, {
          collision_shape: { type: "aabb", min: [box[0], 0, box[1]], max: [box[2], 1.5, box[3]] },
          actions: ["drinking"], approach: dock, dock, height: 0,
          heading: heading + Math.PI, posture: "standing", resource: key,
        }]);
      }
    }
    group.position.set(x, y, z);
    group.rotation.y = turn * Math.PI / 2;
    scene.add(group);
  }
  const clear = ([x, z]) =>
    x > bounds[0] + 0.23 &&
    x < bounds[2] - 0.23 &&
    z > bounds[1] + 0.23 &&
    z < bounds[3] - 0.23 &&
    Object.values(obstacles).every(
      ([a, b, c, d]) =>
        Math.hypot(Math.max(a - x, 0, x - c), Math.max(b - z, 0, z - d)) >=
        0.23,
    );
  // Tight furniture can intentionally be decorative when there is no usable approach.
  for (const [key, spec] of specs)
    if (clear(spec.approach)) interactions[key] = spec;
  return { scene, bounds, obstacles, interactions };
}
