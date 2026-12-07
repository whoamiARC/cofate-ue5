import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as T from "../frontend/node_modules/three/build/three.module.js";
import { GLTFExporter } from "../frontend/node_modules/three/examples/jsm/exporters/GLTFExporter.js";
import { buildPlan } from "./v6_plan_builder.mjs";
import { plans } from "./v6_plans.mjs";
import { cast } from "./v6_cast.mjs";
import { applyRoomSurfaces, roomSurfaces } from "./v6_surfaces.mjs";
import { scenes, characters } from "./v6_catalog.mjs";
import { buildHarborCity, harborCity } from "./build_harbor_city.mjs";

const assets = fileURLToPath(
  new URL("../frontend/public/assets/", import.meta.url),
);
const out = path.join(assets, "v6");
await fs.mkdir(out, { recursive: true });
await fs.mkdir(path.join(out, "plans"), { recursive: true });
const url = (f) => "/assets/v6/" + f;
const json = (f, v) =>
  fs.writeFile(path.join(out, f), JSON.stringify(v, null, 2) + "\n");
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};
const surfaces = roomSurfaces(
  await fs.readFile(path.join(assets, "dormitory.glb")),
);
async function streetSurfaces(width) {
  const maps = [];
  for (const [material, source, repeat, tint] of [
    ["asphalt", "asphalt_01", [width / 2.1, 3.10 / 2.1], [.73, .75, .77, 1]],
    ["brick", "concrete_brick_wall_001", [2.1, .66], [.91, .77, .68, 1]],
  ]) {
    for (const [suffix, channel] of [["diffuse", "color"], ["nor_gl", "normal"]]) {
      const name = `${source}-${suffix}.jpg`;
      const bytes = await fs.readFile(new URL(`./scene-materials/${name}`, import.meta.url));
      maps.push([material, {name, bytes, mimeType: "image/jpeg"}, repeat, channel, tint]);
    }
  }
  return maps;
}
const registry = { version: 1, unit: "metre", scenes: [], characters: [] };
const previousRegistry = JSON.parse(await fs.readFile(path.join(out, "registry.json"), "utf8"));
const selectedScene = process.env.COFATE_SCENE_ONLY;
if (selectedScene === harborCity.id) {
  await buildHarborCity();
  const previous = JSON.parse(await fs.readFile(path.join(out, "registry.json"), "utf8"));
  previous.scenes = [harborCity, ...previous.scenes.filter(({ id }) => id !== harborCity.id)];
  await json("registry.json", previous);
  process.exit(0);
}
if (selectedScene && !scenes.some(([, id]) => id === selectedScene))
  throw Error(`Unknown scene ${selectedScene}`);
const actions = {
  work: ["typing", "meeting"],
  desk: ["studying"],
  dining: ["eating"],
  reading: ["reading"],
  bed: ["sleeping", "resting"],
  lounge: ["resting", "social", "phone", "reading"],
  sink: ["washing", "drinking"],
  lab: ["studying"],
  drawing: ["studying"],
  shelf: ["tidying"],
  cabinet: ["tidying"],
  bookshelf: ["reading"],
  board: ["studying"],
  bench: ["resting"],
  meeting: ["social"],
  loft: ["studying", "reading", "phone", "resting"],
  conference: ["social", "meeting"],
  counter: ["observe"],
  tv: ["observe"],
  screen: ["observe"],
  easel: ["studying"],
};
const round = (n) => Math.round(n * 10000) / 10000;
function clearance(x, z, obstacles) {
  return Math.min(
    ...Object.values(obstacles).map(([a, b, c, d]) =>
      Math.hypot(Math.max(a - x, 0, x - c), Math.max(b - z, 0, z - d)),
    ),
  );
}
function navigation(obstacles, interactions, bounds) {
  const [x0, z0, x1, z1] = bounds;
  const step = Math.min(x1 - x0, z1 - z0) < 6 ? 0.25 : 0.5,
    half = step / 2,
    walkable = [];
  for (let z = Math.ceil((z0 + step) / step) * step; z <= z1 - step; z += step)
    for (
      let x = Math.ceil((x0 + step) / step) * step;
      x <= x1 - step;
      x += step
    ) {
      if (clearance(x, z, obstacles) > 0.23 + (step * Math.SQRT2) / 2)
        walkable.push([x, z]);
    }
  const byKey = new Set(walkable.map((p) => p.join(","))),
    vertices = [],
    triangles = [],
    index = new Map();
  for (const [x, z] of walkable) {
    const points = [
      [x - half, z - half],
      [x - half, z + half],
      [x + half, z + half],
      [x + half, z - half],
    ].map((p) => {
      const k = p.join(",");
      if (!index.has(k)) {
        index.set(k, vertices.length);
        vertices.push(p);
      }
      return index.get(k);
    });
    triangles.push(
      [points[0], points[1], points[2]],
      [points[0], points[2], points[3]],
    );
  }
  const reached = new Set(),
    q = [
      walkable.reduce((a, b) => (Math.hypot(...a) < Math.hypot(...b) ? a : b)),
    ];
  while (q.length) {
    const [x, z] = q.pop(),
      key = [x, z].join(",");
    if (reached.has(key) || !byKey.has(key)) continue;
    reached.add(key);
    q.push([x + step, z], [x - step, z], [x, z + step], [x, z - step]);
  }
  const spawns = walkable
    .filter((p) => reached.has(p.join(",")))
    .sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    .reduce((pts, p) => {
      if (pts.every((v) => Math.hypot(p[0] - v[0], p[1] - v[1]) >= 0.79))
        pts.push(p);
      return pts;
    }, []);
  return {
    bounds,
    floor: bounds,
    actorRadius: 0.23,
    obstacles,
    interactions,
    spawns: spawns.slice(0, 80),
    walkable,
    navmesh: { vertices, triangles, cellSize: step },
  };
}
for (const [category, id, legacyName, layout] of scenes) {
  if (selectedScene && selectedScene !== id) continue;
  const plan = plans[id];
  const name = legacyName;
  const prefix = plan ? "plans/" : "";
  let model, nav, description, size;
  if (plan) {
    const { scene, bounds, obstacles, interactions } = buildPlan(
      id,
      plan,
      actions,
    );
    scene.userData.seats = Object.fromEntries(
      Object.entries(interactions)
        .filter(([, spec]) => spec.seat)
        .map(([key, { seat, heading, dock }]) => [
          key,
          { seat, heading, dock },
        ]),
    );
    scene.userData.bounds = bounds;
    model = url(prefix + id + ".glb");
    const bytes = await new GLTFExporter().parseAsync(scene, { binary: true });
    const detail = id === "housing-block" ? await streetSurfaces(plan[0]) : [];
    await fs.writeFile(
      path.join(out, prefix, id + ".glb"),
      applyRoomSurfaces(Buffer.from(bytes), plan[0], plan[1], surfaces, detail),
    );
    nav = navigation(obstacles, interactions, bounds);
    size = plan.slice(0, 2);
    description = plan[3];
  } else {
    model = "/assets/dormitory.glb";
    const original = JSON.parse(
      await fs.readFile(path.join(assets, "dormitory-navigation.json")),
    );
    for (const [key, v] of Object.entries(original.interactions)) {
      v.actions = actions[key.split("_")[0].toLowerCase()] || ["observe"];
      if (v.resource.startsWith("seat")) {
        v.seat = [v.dock[0], 0.505, v.dock[1]];
        v.posture = "seated";
      } else if (v.resource.startsWith("bed")) v.posture = "reclined";
    }
    nav = navigation(original.obstacles, original.interactions, original.floor);
    size = [10, 8];
    description = "独立单人床与书桌沿墙布置，保留旧世界使用的宽敞宿舍。";
  }
  await json(prefix + id + ".nav.json", nav);
  registry.scenes.push({
    id,
    name,
    category,
    model,
    size,
    description,
    thumbnail: url(prefix + id + ".png"),
    plan: url(prefix + id + "-plan.png"),
    navigation: url(prefix + id + ".nav.json"),
    ...(plan && layout.length
      ? { legacyNavigation: url(id + ".nav.json") }
      : {}),
    license:
      plan && !["tile", "oak", "carpet", "concrete"].includes(plan[2])
        ? "COFATE 原创空间"
        : "COFATE 原创 + Poly Haven CC0",
    approximate: true,
    capacity: Math.min(
      nav.spawns.length,
      { "twin-dorm": 2, "compact-loft-dorm": 4 }[id] ?? Infinity,
    ),
  });
}
if (selectedScene) {
  const existing = JSON.parse(await fs.readFile(path.join(out, "registry.json"), "utf8"));
  existing.scenes = existing.scenes.map((scene) => scene.id === selectedScene ? registry.scenes[0] : scene);
  await json("registry.json", existing);
  console.log(`Built ${selectedScene}`);
  process.exit(0);
}
const looks = {};
for (const [
  category,
  id,
  name,
  role,
  personality,
  goal,
  background,
] of characters) {
  const [appearance, outfit, cloth, pants, accent] = cast[id];
  looks[id] = { appearance, outfit, cloth, pants, accent };
  const src = await fs.readFile(
    path.join(assets, "resident-" + appearance + ".glb"),
  );
  const end = 20 + src.readUInt32LE(12),
    g = JSON.parse(src.subarray(20, end));
  for (const material of g.materials) {
    const color = {
      Shirt: cloth,
      Dress: cloth,
      Pants: pants,
      Jacket: cloth,
      LightJacket: accent,
      Socks: accent,
    }[material.name];
    if (color)
      material.pbrMetallicRoughness.baseColorFactor = [
        ...new T.Color(color).toArray(),
        1,
      ];
  }
  const presentation = appearance < 4 ? "male" : "female";
  const source = appearance < 4 ? "Animated Men Pack" : "Animated Women Pack";
  g.asset.extras = {
    template: id,
    source: "Quaternius " + source + " / CC0; COFATE derivative",
  };
  const raw = Buffer.from(JSON.stringify(g)),
    chunk = Buffer.alloc(Math.ceil(raw.length / 4) * 4, 0x20);
  raw.copy(chunk);
  const head = Buffer.from(src.subarray(0, 20)),
    bin = src.subarray(end);
  head.writeUInt32LE(20 + chunk.length + bin.length, 8);
  head.writeUInt32LE(chunk.length, 12);
  await fs.writeFile(
    path.join(out, id + ".glb"),
    Buffer.concat([head, chunk, bin]),
  );
  registry.characters.push({
    id,
    name,
    role,
    identity: role,
    category,
    model: url(id + ".glb"),
    appearance,
    presentation,
    outfit,
    thumbnail: url(id + ".png"),
    personality,
    goal,
    background,
    initial_memory: [background],
    voice: "未绑定音色",
    license: "Quaternius " + source + " · CC0 + COFATE 改编",
    approximate: true,
  });
}
await buildHarborCity();
registry.scenes.unshift(...previousRegistry.scenes.filter(({ id }) => id === "empty-valley"), harborCity);
await json("registry.json", registry);
await fs.writeFile(
  new URL("../frontend/src/world/templateLooks.json", import.meta.url),
  JSON.stringify(looks, null, 2) + "\n",
);
console.log(
  "Built",
  registry.scenes.length,
  "scenes and",
  registry.characters.length,
  "resident presets.",
);
