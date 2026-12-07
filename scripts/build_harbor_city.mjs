import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as T from "../frontend/node_modules/three/build/three.module.js";
import { GLTFExporter } from "../frontend/node_modules/three/examples/jsm/exporters/GLTFExporter.js";

const output = fileURLToPath(new URL("../frontend/public/assets/v6/city/", import.meta.url));
const bounds = [-284, -230, 316, 230];
const floor = [-258, -208, 260, 216];
const url = "/assets/v6/city/haicheng";
export const harborCity = {
  id: "haicheng",
  name: "海城 · 开放城市",
  category: "city",
  model: url + ".glb",
  size: [600, 460],
  description: "一座由 20 个街区组成的沿河城市。老城市集、住宅院落、市民广场、商务街和滨河公园由人行道和斑马线连通。",
  thumbnail: url + ".png",
  plan: url + "-map.png",
  navigation: url + ".nav.json",
  license: "COFATE 原创三维场景",
  approximate: true,
  capacity: 16,
  defaultResidents: 12,
  web: true,
};

const locations = [
  { id: "market", name: "老城市集", point: [-196, -146], color: "#bc7157" },
  { id: "civic", name: "市民广场", point: [4, -46], color: "#d3b37a" },
  { id: "business", name: "商务中心", point: [104, -146], color: "#73a7bd" },
  { id: "homes", name: "梧桐社区", point: [-196, 54], color: "#bf9777" },
  { id: "station", name: "中央公交站", point: [4, 54], color: "#c0a6d7" },
  { id: "river", name: "滨河公园", point: [204, 154], color: "#84ab8c" },
];

const streetX = [-246, -146, -46, 54, 154, 254];
const streetZ = [-196, -96, 4, 104, 204];
const districts = [
  ["market", "market", "civic", "business", "business"],
  ["market", "market", "civic", "business", "business"],
  ["homes", "homes", "station", "river", "river"],
  ["homes", "homes", "civic", "river", "river"],
];

function mobileCity(batches, geometries, windowColors, surfaceColors) {
  const city = new T.Scene();
  city.name = harborCity.name;
  city.userData.bounds = bounds;
  city.userData.districts = locations;
  const palette = new Map();
  const position = new T.Vector3(), scale = new T.Vector3(), orientation = new T.Quaternion();
  const sideWindow = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 2);
  const frontWindow = new T.Quaternion();
  const groups = new Map();
  for (const { type, material, matrices } of batches.values()) {
    const color = palette.get(material) ?? new T.Color(material);
    palette.set(material, color);
    for (const matrix of matrices) {
      matrix.decompose(position, orientation, scale);
      const window = type === "box" && windowColors.has(material) && position.y > 2
        && Math.min(scale.x, scale.z) < .14 && scale.y > .9;
      const detail = !window && type === "box" && position.y < 6 && scale.y > .036
        && Math.max(scale.x, scale.y, scale.z) < 4.8;
      const tile = detail ? 72 : 192;
      const variant = window ? "window" : type;
      const surface = window ? "glass" : type === "box" ? surfaceColors.get(material) ?? "plain" : "plain";
      const key = [detail ? "detail" : "base", variant, surface, Math.floor(position.x / tile), Math.floor(position.z / tile)].join("_");
      if (!groups.has(key)) groups.set(key, { variant, instances: [] });
      const mobileMatrix = window ? new T.Matrix4().compose(position,
        scale.x < scale.z ? sideWindow : frontWindow,
        new T.Vector3(Math.max(scale.x, scale.z), scale.y, 1)) : matrix;
      groups.get(key).instances.push({ matrix: mobileMatrix, color });
    }
  }
  const shapes = {
    ...geometries,
    window: new T.PlaneGeometry(1, 1),
    crown: new T.IcosahedronGeometry(.5, 0),
    cylinder: new T.CylinderGeometry(.5, .5, 1, 12),
    wheel: new T.CylinderGeometry(.5, .5, 1, 8).rotateX(Math.PI / 2),
    arch: new T.TorusGeometry(.5, .033, 5, 16),
  };
  const solid = new T.MeshStandardMaterial({ roughness: .92 });
  const panes = new T.MeshStandardMaterial({ roughness: .68, side: T.DoubleSide });
  for (const [key, { variant, instances }] of groups) {
    const mesh = new T.InstancedMesh(shapes[variant], variant === "window" ? panes : solid, instances.length);
    const colors = new Uint8Array(instances.length * 3);
    instances.forEach(({ matrix, color }, i) => {
      mesh.setMatrixAt(i, matrix);
      colors[i * 3] = Math.round(color.r * 255);
      colors[i * 3 + 1] = Math.round(color.g * 255);
      colors[i * 3 + 2] = Math.round(color.b * 255);
    });
    mesh.instanceColor = new T.InstancedBufferAttribute(colors, 3, true);
    mesh.name = key;
    city.add(mesh);
  }
  return city;
}

export async function buildHarborCity() {
  const scene = new T.Scene();
  scene.name = harborCity.name;
  scene.userData.bounds = bounds;
  scene.userData.districts = locations;
  const obstacles = {};
  const interactions = {};
  const walkable = [];
  const spawns = [];
  const batches = new Map();
  const materials = new Map();
  const geometries = {
    box: new T.BoxGeometry(1, 1, 1),
    trunk: new T.CylinderGeometry(0.34, 0.5, 1, 8),
    crown: new T.IcosahedronGeometry(0.5, 2),
    cylinder: new T.CylinderGeometry(0.5, 0.5, 1, 18),
    wheel: new T.CylinderGeometry(0.5, 0.5, 1, 14).rotateX(Math.PI / 2),
    arch: new T.TorusGeometry(.5, .033, 8, 28),
    roof: new T.CylinderGeometry(0, 0.66, 1, 4, 1),
  };
  const matrix = new T.Matrix4(), object = new T.Object3D();
  let section = "streets";
  const solid = (name, x, z, width, depth) => {
    obstacles[name] = [x - width / 2, z - depth / 2, x + width / 2, z + depth / 2];
  };
  function shape(type, material, at, size, yaw = 0) {
    const key = [section, type, material].join("/");
    if (!batches.has(key)) batches.set(key, { type, material, matrices: [] });
    object.position.fromArray(at);
    object.scale.fromArray(size);
    object.rotation.set(0, yaw, 0);
    object.updateMatrix();
    batches.get(key).matrices.push(matrix.copy(object.matrix).clone());
  }
  const box = (material, x, y, z, w, h, d) => shape("box", material, [x, y, z], [w, h, d]);
  const towerColors = ["#6f8b99", "#a2aba9", "#c2b2a0", "#8d9caa"];
  const houseColors = ["#ba9680", "#b29f8a", "#a97765", "#d5bc9e"];
  const roofColors = ["#766b60", "#826159", "#44575b"];
  const glass = "#435f6a", lightGlass = "#779da8", stone = "#c7bca9", dark = "#3a4848";
  const greens = ["#54704f", "#6e884e", "#82935d"];
  const asphalt = "#53565a", marking = "#e1d7bb", paving = "#c8bcab", soil = "#8d916d";
  let rng = 320991;
  const noise = () => {
    rng = (Math.imul(1664525, rng) + 1013904223) >>> 0;
    return rng / 0x100000000;
  };
  const pick = (arr) => arr[Math.floor(noise() * arr.length)];

  function building(id, x, z, w, d, h, style) {
    const business = style === "business";
    const housing = style === "homes";
    const low = style === "market";
    const wall = pick(business ? towerColors : houseColors);
    const roof = pick(roofColors);
    box(stone, x, .28, z, w + 1.25, .5, d + 1.25);
    box(wall, x, h / 2, z, w, h, d);
    if (business) {
      box(dark, x, 3.9, z, w + .8, .68, d + .8);
      box("#9ca9aa", x, h + .55, z, w * .91, 1.1, d * .91);
      box(roof, x, h + 1.8, z, w * .46, 2.6, d * .40);
    } else if (low) {
      shape("roof", roof, [x, h + 1.65, z], [w * .88, 3.4, d * .88], Math.PI / 4);
    } else {
      box(roof, x, h + .42, z, w + .36, .85, d + .36);
      box(stone, x - w * .19, h + 1.1, z + d * .18, 3, 1.4, 2.4);
    }
    const rows = Math.max(2, Math.floor((h - 2.6) / (business ? 3.25 : 3.0)));
    const across = Math.floor(w / (business ? 3.0 : 4.05));
    const along = Math.floor(d / 4);
    for (let f = 0; f < rows; f++) {
      const y = 2.55 + f * (business ? 3.25 : 3.0);
      for (const side of [-1, 1]) {
        for (let i = 0; i < across; i++) {
          const off = (i - (across - 1) / 2) * (w - 2) / across;
          const pane = business && (i + f) % 4 !== 0 ? lightGlass : (f + i) % 7 === 0 ? "#aa976c" : glass;
          const surface = z + side * (d / 2 + .05);
          box(pane, x + off, y, surface, business ? 1.7 : 1.4, business ? 1.8 : 1.36, .12);
          if (housing && f % 2 === 0 && side === 1) {
            box(stone, x + off, y - .87, z + d / 2 + .58, 1.9, .17, 1.23);
            box(dark, x + off, y - .49, z + d / 2 + 1.12, 1.9, .70, .08);
          }
        }
        for (let i = 0; i < along; i++) {
          const off = (i - (along - 1) / 2) * (d - 2) / along;
          box(f % 3 === 1 ? lightGlass : glass, x + side * (w / 2 + .05), y, z + off, .12, 1.45, 1.45);
        }
      }
    }
    box(dark, x, 1.33, z + d / 2 + .08, low ? 3.8 : 2.25, 2.65, .17);
    box(lightGlass, x, 1.40, z + d / 2 + .18, low ? 3.32 : 1.95, 2.39, .07);
    box(stone, x, 2.80, z + d / 2 + .22, low ? 5 : 3.25, .25, 1.5);
    if (low) {
      const canopy = pick(["#b56a54", "#50766c", "#bca164"]);
      for (let i = -2; i <= 2; i++)
        box(i % 2 ? "#e9ddbd" : canopy, x + i, 2.87, z + d / 2 + .85, 1.02, .2, 2.1);
    }
    solid(id, x, z, w + .35, d + .35);
  }

  function tree(x, z, size = 1) {
    shape("trunk", "#78634c", [x, 1.65 * size, z], [.39 * size, 3.3 * size, .39 * size]);
    for (let i = -1; i <= 1; i++) {
      shape("crown", greens[i + 1], [x + i * size * .78, (4.37 - Math.abs(i) * .48) * size, z + i * .35],
        [2.7 * size, 3.0 * size, 2.53 * size], i);
    }
  }

  function lamp(x, z, side) {
    box(dark, x, 2.3, z, .12, 4.6, .12);
    box(dark, x + side * .42, 4.57, z, .95, .14, .15);
    box("#e1cb91", x + side * .84, 4.46, z, .32, .09, .24);
  }

  function waypoint(id, label, x, z, actions = ["social", "observe"]) {
    interactions[id] = { label, resource: id, position: [x, z], dock: [x, z], approach: [x, z],
      posture: "standing", heading: 0, height: 0, actions };
    walkable.push([x, z]);
  }

  function bench(id, x, z) {
    for (const side of [-1, 1])
      box(dark, x + side * .73, .22, z, .11, .44, .45);
    box("#9d7958", x, .415, z, 1.94, .08, .47);
    box("#886749", x, .67, z - .21, 1.94, .36, .10);
    solid(id, x, z, 1.95, .52);
    interactions[id] = { label: "街区长椅", resource: id, position: [x, z], dock: [x, z + .21], approach: [x, z + .91],
      seat: [x, .455, z], posture: "seated", heading: 0, height: .455,
      actions: ["resting", "social", "phone", "reading"] };
  }

  function table(id, x, z, withLaptop) {
    box("#957b61", x, .755, z, 1.27, .07, .72);
    box(dark, x, .36, z, .13, .72, .13);
    box(dark, x, .035, z, .66, .07, .46);
    box("#6c786b", x, .44, z + .77, .51, .07, .52);
    box("#59675c", x, .755, z + 1.00, .51, .45, .07);
    for (const side of [-1,1]) box(dark, x + side * .20, .23, z + .77, .05, .45, .4);
    shape("cylinder", "#d8e4da", [x - .40, .90, z + .07], [.075, .23, .075]);
    if (withLaptop) {
      box("#454e52", x, .817, z, .38, .04, .29);
      box("#9bbdc5", x, .989, z - .137, .38, .28, .025);
    }
    solid(id, x, z, 1.27, .72);
    interactions[id] = { label: withLaptop ? "室外工作桌" : "露天桌位", resource: id, position: [x, z], dock: [x, z + .77],
      approach: [x + .72, z + .77], seat: [x, .475, z + .77], heading: Math.PI, height: .475,
      posture: "seated", actions: ["eating", "drinking", "social", ...(withLaptop ? ["typing"] : [])],
      ...(withLaptop ? { keyboard: [x, .837, z + .02] } : {}) };
  }

  function fountain(id, x, z, width) {
    shape("cylinder", stone, [x, .20, z], [width, .4, width]);
    shape("cylinder", "#729a9f", [x, .415, z], [width - .6, .04, width - .6]);
    shape("cylinder", stone, [x, .7, z], [1.1, 1.4, 1.1]);
    shape("cylinder", "#b7d5ce", [x, 1.3, z], [1.75, .16, 1.75]);
    solid(id, x, z, width, width);
  }

  function marketStall(id, x, z, fabric) {
    for (const dx of [-1.23, 1.23])
      for (const dz of [-.76, .76]) box(dark, x + dx, 1.21, z + dz, .09, 2.42, .09);
    box("#ab855f", x, .86, z, 2.32, .19, 1.2);
    for (let column = -2; column <= 2; column++) {
      box(column % 2 ? "#e1d5b8" : fabric, x + column * .58, 2.51, z, .585, .15, 1.88);
      box(column % 2 ? "#d09e57" : "#9d7755", x + column * .4, 1.02, z, .32, .14, .33);
    }
    solid(id, x, z, 2.45, 1.54);
  }

  function parkPavilion(x, z) {
    box("#a89171", x, .09, z, 10, .17, 7.6);
    for (const dx of [-4.1, 4.1])
      for (const dz of [-3.1, 3.1]) box("#76684f", x + dx, 1.53, z + dz, .28, 3.06, .28);
    shape("roof", "#586c61", [x, 3.8, z], [10.8, 1.55, 8.9], Math.PI / 4);
    box("#a89171", x, 3.06, z, 10.25, .24, 7.95);
  }

  function shelter(x, z) {
    box(stone, x, .12, z, 9.8, .23, 3.6);
    for (const edge of [-1,1])
      box(dark, x + edge * 4.65, 1.45, z + .95, .15, 2.9, .15);
    box(lightGlass, x, 1.35, z + 1.02, 9.4, 2.25, .10);
    box("#4d6d67", x, 2.93, z, 10, .24, 3.5);
    box("#bfc56f", x - 3.24, 2.46, z - 1.76, 3.1, .5, .08);
    solid("station_shelter", x, z + 1.02, 9.4, .14);
  }

  function bus(x, z) {
    box("#639381", x, 1.54, z, 10.9, 2.22, 2.55);
    box("#eee8d3", x, 2.62, z, 10.8, .33, 2.46);
    box(dark, x + 5.48, 2.03, z, .14, 1.12, 2.23);
    for (const side of [-1, 1]) {
      for (let i = -3; i <= 3; i++)
        box(glass, x + i * 1.37, 2.08, z + side * 1.29, 1.18, .87, .06);
      for (const ax of [-3.4, 3.1])
        shape("wheel", dark, [x + ax, .49, z + side * 1.08], [.96, .96, .35]);
    }
    solid("parked_bus", x, z, 11.04, 2.57);
  }

  box("#809075", 13, -.25, 0, 610, .42, 466);
  box("#68939b", 292, -.075, 0, 54, .11, 459);
  for (let z = -190; z <= 194; z += 16) {
    box(lightGlass, 292 + (noise() - .5) * 20, -.016, z, 9 + noise() * 12, .006, .09);
    box(stone, 267.2, .04, z, .55, .08, 16.02);
    box(dark, 266.9, .47, z, .07, .10, 16.02);
    box(dark, 266.9, .52, z, .09, 1.06, .09);
  }
  for (const x of streetX) box(asphalt, x, -.016, 4, 14, .03, 418);
  for (const z of streetZ) box(asphalt, 4, -.012, z, 515, .027, 14);
  for (const [xIndex, x] of streetX.entries()) {
    for (let i = 0; i < streetZ.length - 1; i++) {
      const z = (streetZ[i] + streetZ[i + 1]) / 2;
      solid("vertical_" + xIndex + "_" + i, x, z, 11, 78);
      for (let d = -32; d <= 32; d += 8) box(marking, x, .009, z + d, .12, .012, 3.2);
    }
  }
  for (const [zIndex, z] of streetZ.entries()) {
    for (let i = 0; i < streetX.length - 1; i++) {
      const x = (streetX[i] + streetX[i + 1]) / 2;
      solid("horizontal_" + zIndex + "_" + i, x, z, 78, 11);
      for (let d = -32; d <= 32; d += 8) box(marking, x + d, .01, z, 3.2, .014, .12);
    }
  }
  for (const x of streetX) {
    for (const z of streetZ) {
      for (const side of [-1, 1]) {
        for (let stripe = -5; stripe <= 5; stripe += 1.0) {
          box(marking, x + stripe, .013, z + side * 8.45, .49, .01, 2.95);
          box(marking, x + side * 8.45, .014, z + stripe, 2.95, .01, .49);
        }
      }
      walkable.push([x, z]);
    }
  }

  districts.forEach((row, j) => row.forEach((style, i) => {
    const x = (streetX[i] + streetX[i + 1]) / 2;
    const z = (streetZ[j] + streetZ[j + 1]) / 2;
    const block = [i, j].join("_");
    section = style;
    const park = style === "river";
    box(paving, x, -.01, z, 85.5, .045, 85.5);
    box(park ? "#81986b" : soil, x, .009, z, 68, .018, 68);
    box(paving, x, .025, z, 84.3, .015, 4.8);
    box(paving, x, .026, z, 4.8, .016, 84.3);
    for (const side of [-1, 1]) {
      for (const offset of [-34,-18,18,34]) {
        tree(x + offset, z + side * 38.1, .76 + noise() * .24);
        tree(x + side * 38.1, z + offset, .7 + noise() * .27);
      }
      lamp(x + side * 44, z - 17, side);
      lamp(x + side * 44, z + 24, side);
    }
    if (park) {
      for (const off of [-24, 24]) {
        box(paving, x + off, .027, z, 2.5, .022, 62);
        for (const depth of [-29,-20,20,29]) tree(x + off + 3.4, z + depth, 1.25);
      }
      if (i === 3) fountain("fountain_" + block, x - 15, z - 15, 8.0);
      else {
        box(stone, x + 15, .35, z - 17, 18, .66, 13);
        box("#75979b", x + 15, .69, z - 17, 17.2, .035, 12.2);
        solid("pond_" + block, x + 15, z - 17, 18, 13);
      }
      if (i === 4 && j === 3) parkPavilion(x - 18, z + 20);
    } else {
      const pitches = style === "market" ? [11, 16] : style === "business" ? [30, 62] : [17, 29];
      for (const [n, [dx, dz]] of [[-21,-21],[21,-21],[-21,21],[21,21]].entries()) {
        if ((style === "civic" || style === "station") && n >= 2) continue;
        if (style === "homes" && i === 0 && j === 2 && n === 2) continue;
        const h = Math.round(pitches[0] + noise() * (pitches[1] - pitches[0]));
        building("building_" + block + "_" + n, x + dx, z + dz,
          23 + Math.round(noise() * 7), 24 + Math.round(noise() * 7), h, style);
      }
      if (style === "civic") fountain("fountain_" + block, x + 16, z + 20, 8);
      if (style === "market" && j === 0 && i === 0) {
        for (const [n, color] of ["#b86c58", "#759280", "#c8a76c"].entries()) {
          marketStall("market_tent_" + n, x + 4.4, z + 12 + 4.3 * n, color);
          marketStall("market_tent_west_" + n, x - 4.4, z + 14 + 4.3 * n, color);
        }
      }
      if (style === "civic" && j === 1) {
        shape("cylinder", stone, [x - 16, .18, z + 21], [10.2, .36, 10.2]);
        shape("arch", "#a77d4f", [x - 16, 5, z + 21], [8.8, 8.8, 8.8], -.43);
        box("#7b817c", x - 16, .51, z + 21, 5.5, .7, 1.55);
        solid("civic_sculpture", x - 16, z + 21, 5.5, 1.55);
      }
      if (style === "homes" && i === 0 && j === 2) {
        box("#a58470", x - 22, .035, z + 21, 24, .026, 22);
        for (const dx of [-2.2, 2.2]) box("#d1aa55", x - 22 + dx, 1.3, z + 21, .15, 2.6, .15);
        box("#d1aa55", x - 22, 2.59, z + 21, 4.6, .16, .18);
        for (const dx of [-1, 1]) box(dark, x - 22 + dx * .7, 1.63, z + 21, .055, 1.82, .055);
        box("#6a9b91", x - 22, .74, z + 21, 1.46, .13, .41);
        solid("community_playground", x - 22, z + 21, 4.7, 1.45);
      }
      if (style === "station") {
        shelter(x + 13, z + 18);
        bus(x + 13, z + 27.5);
      }
    }
    bench("bench_" + block + "_left", x - 8.8, z + 3.3);
    bench("bench_" + block + "_right", x + 8.8, z + 3.3);
    table("table_" + block + "_left", x - 7.8, z - 5.0, style === "business" || style === "civic");
    table("table_" + block + "_right", x + 7.8, z - 5.0, style === "business" || style === "civic");
    waypoint("walk_" + block, "街区步行广场", x, z + 1);
  }));

  for (const district of locations) {
    waypoint("district_" + district.id, district.name, ...district.point, ["social", "observe", "door"]);
    for (const [dx, dz] of [[-1.5,0],[1.5,0],[0,-1.5],[0,1.5]])
      walkable.push([district.point[0] + dx, district.point[1] + dz]);
  }
  for (const [dx, dz] of [[-2.4,0],[2.4,0],[0,3.5]]) {
    for (const district of locations)
      spawns.push([district.point[0] + dx, district.point[1] + dz]);
  }

  for (const { type, material, matrices } of batches.values()) {
    if (!materials.has(material)) materials.set(material, new T.MeshStandardMaterial({
      color: material,
      roughness: material === glass || material === lightGlass ? .38 : .89,
      metalness: material === glass || material === lightGlass ? .10 : 0,
    }));
    const mesh = new T.InstancedMesh(geometries[type], materials.get(material), matrices.length);
    for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]);
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    mesh.name = "城市场景_" + type;
    scene.add(mesh);
  }

  globalThis.FileReader ??= class {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer();
      this.onloadend?.();
    }
  };
  await fs.mkdir(output, { recursive: true });
  const binary = await new GLTFExporter().parseAsync(scene, { binary: true });
  const surfaceColors = new Map([
    [asphalt, "asphalt"], [paving, "paving"], [soil, "grass"], ["#81986b", "grass"], ["#809075", "grass"],
    ...[...houseColors, ...towerColors].map((color) => [color, "brick"]),
  ]);
  const mobile = mobileCity(batches, geometries, new Set([glass, lightGlass, "#aa976c"]), surfaceColors);
  const mobileBinary = await new GLTFExporter().parseAsync(mobile, { binary: true });
  await fs.writeFile(path.join(output, "haicheng.glb"), Buffer.from(binary));
  await fs.writeFile(path.join(output, "haicheng-mobile-street.glb"), Buffer.from(mobileBinary));
  await fs.writeFile(path.join(output, "haicheng.nav.json"), JSON.stringify({
    floor, bounds, actorRadius: .23, obstacles, interactions, spawns, walkable, locations,
  }, null, 2) + "\n");
  console.log("Built HaiCheng:", districts.flat().length, "blocks,", batches.size, "batches,", binary.byteLength, "GLB bytes");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildHarborCity();
  const file = path.join(output, "..", "registry.json");
  const registry = JSON.parse(await fs.readFile(file, "utf8"));
  registry.scenes = [harborCity, ...registry.scenes.filter(({ id }) => id !== harborCity.id)];
  await fs.writeFile(file, JSON.stringify(registry, null, 2) + "\n");
}
