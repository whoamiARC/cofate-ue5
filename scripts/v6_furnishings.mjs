import * as T from "../frontend/node_modules/three/build/three.module.js";
import { mergeGeometries } from "../frontend/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js";

const palette = {
  oak: 0xcba373,
  wood: 0x98744c,
  iron: 0x35454b,
  glass: 0x88bfc4,
  signal: 0xb2dfcf,
  plaster: 0xded9c8,
  cream: 0xf2eadb,
  teal: 0x588c84,
  slate: 0x627d90,
  clay: 0xb46c53,
  green: 0x658258,
  leaf: 0x879759,
  soil: 0x805947,
  gold: 0xd5a74e,
  dark: 0x25383e,
  road: 0x859195,
  stone: 0xbdbcb2,
  water: 0x6ab6bb,
  linen: 0xc5d5c6,
  tile: 0xc2b9a7,
  paver: 0xafaaa0,
  carpet: 0x7b8481,
  concrete: 0xa8aaa5,
  garden: 0x728267,
  brass: 0xad804a,
  white: 0xece6d5,
  brickred: 0xb65042,
  brick: 0xa06f59,
  asphalt: 0x575b5c,
  mortar: 0x9b9c93,
  windowDark: 0x536a72,
};
const materials = new Map(
  Object.entries(palette).map(([k, color]) => [
    k,
    new T.MeshStandardMaterial({
      name: k,
      color,
      roughness: 0.82,
      metalness: k === "iron" ? 0.38 : 0,
    }),
  ]),
);
const box = new T.BoxGeometry(),
  cyl = new T.CylinderGeometry(0.5, 0.5, 1, 12),
  orb = new T.IcosahedronGeometry(0.5, 1),
  crown = new T.IcosahedronGeometry(0.5, 3);
export function assembly(name) {
  const group = new T.Group();
  group.name = name;
  function part(geometry, material, x, y, z, w, h, d) {
    const m = new T.Mesh(geometry, materials.get(material));
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    group.add(m);
    return m;
  }
  return {
    group,
    b: (...a) => part(box, ...a),
    c: (...a) => part(cyl, ...a),
    o: (...a) => part(orb, ...a),
    foliage: (...a) => part(crown, ...a),
  };
}
const laptop = (() => {
  const { group, b, c } = assembly("laptop");
  b("slate", 0, 0.009, 0, 0.37, 0.018, 0.25);
  b("iron", 0, 0.019, -0.033, 0.335, 0.004, 0.142);
  b("iron", 0, 0.019, 0.077, 0.126, 0.004, 0.063);
  c("dark", 0, 0.021, -0.112, 0.023, 0.318, 0.023).rotation.z = Math.PI / 2;

  const keys = [];
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 11; col++)
      keys.push(
        box.clone().scale(0.024, 0.004, 0.022)
          .translate(-0.15 + col * 0.03, 0.023, -0.087 + row * 0.027),
      );
  keys.push(box.clone().scale(0.135, 0.004, 0.02).translate(0, 0.023, 0.018));
  group.add(new T.Mesh(mergeGeometries(keys), materials.get("dark")));

  const display = assembly("display");
  display.group.position.set(0, 0.023, -0.112);
  display.group.rotation.x = -0.26;
  display.b("slate", 0, 0.117, 0, 0.37, 0.234, 0.012);
  display.b("dark", 0, 0.117, 0.007, 0.352, 0.219, 0.004);
  display.b("glass", 0, 0.116, 0.01, 0.332, 0.194, 0.003);
  display.b("cream", 0.028, 0.116, 0.012, 0.218, 0.147, 0.002);
  display.b("slate", 0.028, 0.18, 0.014, 0.218, 0.019, 0.002);
  for (const [y, width] of [[0.149, 0.11], [0.124, 0.167], [0.102, 0.144], [0.08, 0.159]])
    display.b("teal", -0.058 + width / 2, y, 0.014, width, 0.006, 0.002);
  group.add(display.group);
  return group;
})();

export function furniture(kind, id, { withLaptop = false } = {}) {
  const { group, b, c, o, foliage } = assembly(id);
  const accent = ["teal", "clay", "slate", "green"][id.charCodeAt(0) % 4];
  function placeLaptop(x, y, z) {
    const prop = laptop.clone();
    prop.name = `Laptop_${id}`;
    prop.position.set(x, y, z);
    group.add(prop);
  }
  function table(w = 1.44, d = 0.72, h = 0.76) {
    b("oak", 0, h, 0, w, 0.08, d);
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        b(
          "iron",
          x * (w / 2 - 0.09),
          h / 2,
          z * (d / 2 - 0.08),
          0.066,
          h,
          0.066,
        );
  }
  function chair(x, z) {
    b(accent, x, 0.45, z, 0.47, 0.09, 0.43);
    b(accent, x, 0.68, z + 0.18, 0.47, 0.41, 0.065);
    for (const i of [-1, 1])
      for (const j of [-1, 1])
        b("wood", x + i * 0.18, 0.21, z + j * 0.15, 0.045, 0.42, 0.045);
  }
  function casework(w = 1.4, h = 1.75, d = 0.42) {
    for (const x of [-1, 1])
      b("wood", (x * (w - 0.06)) / 2, h / 2, 0, 0.065, h, d);
    for (let i = 0; i < 4; i++)
      b("oak", 0, 0.1 + (i * (h - 0.14)) / 3, 0, w, 0.055, d);
    b("cream", 0, h / 2, -d / 2 + 0.022, w, h, 0.044);
  }
  function books(x, y, z, count, step = 0.085) {
    for (let i = 0; i < count; i++)
      b(
        ["slate", "clay", "cream", "green", "gold"][i % 5],
        x + i * step,
        y + 0.12 + (i % 3) * 0.025,
        z,
        0.063,
        0.24 + (i % 3) * 0.05,
        0.21,
      );
  }
  function plant(x = 0, z = 0, scale = 1) {
    c("clay", x, 0.2 * scale, z, 0.5 * scale, 0.4 * scale, 0.5 * scale);
    c("soil", x, 0.413 * scale, z, 0.43 * scale, 0.032, 0.43 * scale);
    for (const [a, h] of [
      [0, 0.65],
      [2.1, 0.8],
      [4.2, 0.71],
    ]) {
      const xx = x + Math.cos(a) * 0.14 * scale,
        zz = z + Math.sin(a) * 0.14 * scale;
      c("wood", xx, (h * scale) / 1.7, zz, 0.04, h * scale, 0.04);
      o("green", xx, h * scale, zz, 0.4 * scale, 0.36 * scale, 0.4 * scale);
    }
  }
  function monitor(x = 0, y = 0.8, z = -0.14) {
    b("iron", x, y + 0.045, z, 0.38, 0.05, 0.23);
    b("iron", x, y + 0.2, z, 0.075, 0.31, 0.06);
    b("dark", x, y + 0.48, z, 0.81, 0.46, 0.055);
    b("glass", x, y + 0.48, z + 0.031, 0.74, 0.385, 0.014);
  }
  switch (kind) {
    case "riser":
      for (let tier = 0; tier < 4; tier++) {
        const z = -1.2 + tier * 0.82,
          y = 0.19 + tier * 0.25;
        b("wood", 0, y / 2, z, 4.7, y, 0.81);
        for (let seat = -2; seat <= 2; seat++) {
          b("slate", seat * 0.82, y + 0.16, z, 0.64, 0.11, 0.43);
          b("slate", seat * 0.82, y + 0.39, z + 0.18, 0.64, 0.41, 0.065);
          b("iron", seat * 0.82, y + 0.08, z, 0.08, 0.16, 0.11);
        }
      }
      break;
    case "hoop": {
      b("iron", 0, 1.92, -0.4, 0.14, 3.84, 0.14);
      b("iron", 0, 3.74, -0.06, 0.12, 0.12, 0.81);
      b("cream", 0, 3.49, 0.35, 1.82, 1.04, 0.05);
      b("clay", 0, 3.13, 0.69, 0.38, 0.055, 0.39);
      const rim = new T.Mesh(
        new T.TorusGeometry(0.225, 0.024, 8, 20),
        materials.get("clay"),
      );
      rim.position.set(0, 3.18, 0.65);
      rim.rotation.x = -Math.PI / 2;
      group.add(rim);
      break;
    }
    case "gondola":
      b("iron", 0, 0.72, 0, 2.32, 1.44, 0.15);
      for (let level = 0; level < 4; level++) {
        const y = 0.18 + level * 0.35;
        b("cream", 0, y, 0, 2.36, 0.051, 0.74);
        for (const side of [-1, 1])
          for (let i = 0; i < 10; i++) {
            const colors = ["teal", "cream", "gold", "slate", "clay"];
            const h = 0.12 + (i % 3) * 0.042;
            b(
              colors[(i + level) % colors.length],
              -1.02 + i * 0.225,
              y + 0.03 + h / 2,
              side * 0.24,
              0.17,
              h,
              0.14,
            );
          }
      }
      break;
    case "gate":
      b("iron", 0, 0.49, 0, 0.43, 0.98, 1.09);
      b("stone", 0, 0.94, 0, 0.45, 0.12, 1.1);
      b("dark", 0, 1.015, 0.19, 0.22, 0.04, 0.24);
      b("signal", 0, 1.037, 0.19, 0.14, 0.025, 0.16);
      break;
    case "server":
      b("iron", 0, 1.05, 0, 0.69, 2.1, 0.98);
      b("dark", 0, 1.05, 0.5, 0.63, 2.03, 0.043);
      for (let slot = 0; slot < 15; slot++) {
        const y = 0.13 + slot * 0.126;
        b("slate", 0, y, 0.527, 0.58, 0.082, 0.021);
        for (const x of [-0.22, 0.2])
          b(slot % 5 ? "signal" : "gold", x, y, 0.545, 0.029, 0.021, 0.01);
      }
      break;
    case "loft": {
      for (const x of [-0.98, 0.98])
        for (const z of [-0.4, 0.4]) b("iron", x, 1.05, z, 0.055, 2.1, 0.055);
      b("wood", 0, 1.73, 0, 2.08, 0.12, 0.91);
      b("linen", 0, 1.837, 0, 1.99, 0.09, 0.84);
      b("cream", -0.72, 1.94, 0, 0.42, 0.13, 0.65);
      b(accent, 0.31, 1.906, 0, 1.22, 0.07, 0.84);
      for (const z of [-0.405, 0.405]) {
        b("iron", -0.21, 2.04, z, 1.52, 0.052, 0.045);
        for (const x of [-0.94, -0.52, -0.1, 0.32, 0.54])
          b("iron", x, 1.91, z, 0.033, 0.31, 0.033);
      }
      for (const x of [0.58, 0.95]) b("iron", x, 0.9, 0.425, 0.045, 1.8, 0.045);
      for (let j = 1; j < 7; j++)
        b("iron", 0.765, j * 0.25, 0.425, 0.4, 0.035, 0.063);
      b("oak", -0.28, 0.75, -0.13, 1.34, 0.047, 0.54);
      b("oak", -0.41, 1.18, -0.29, 1.08, 0.039, 0.25);
      books(-0.83, 1.2, -0.24, 7, 0.081);
      b("wood", 0.755, 0.78, -0.025, 0.445, 1.47, 0.72);
      b("oak", 0.755, 0.78, 0.35, 0.426, 1.43, 0.032);
      b("iron", 0.64, 0.85, 0.382, 0.032, 0.15, 0.025);
      placeLaptop(-0.28, 0.7735, -0.07);
      b("cream", -0.67, 0.782, -0.07, 0.25, 0.017, 0.2);
      chair(-0.28, 0.53);
      break;
    }
    case "conference":
      table(2.85, 1.15, 0.77);
      for (const x of [-0.83, 0, 0.83]) {
        chair(x, 0.84);
        const first = group.children.length;
        chair(x, -0.84);
        for (const part of group.children.slice(first))
          part.position.z = -0.84 - (part.position.z + 0.84);
      }
      for (const x of [-0.86, 0, 0.86]) {
        b("cream", x, 0.822, 0.33, 0.29, 0.018, 0.21);
        b("slate", x + 0.18, 0.82, -0.32, 0.08, 0.014, 0.24);
      }
      break;
    case "partition":
      b("glass", 0, 1.09, 0, 2.7, 2.18, 0.065);
      b("iron", 0, 0.075, 0, 2.76, 0.15, 0.1);
      b("iron", 0, 2.09, 0, 2.76, 0.055, 0.1);
      for (const x of [-1.33, 0, 1.33])
        b("iron", x, 1.1, 0, 0.045, 2.17, 0.095);
      break;
    case "lamp":
      c("iron", 0, 0.035, 0, 0.32, 0.07, 0.32);
      c("brass", 0, 0.71, 0, 0.032, 1.34, 0.032);
      c("cream", 0, 1.45, 0, 0.34, 0.26, 0.34);
      break;
    case "bollard":
      c("iron", 0, 0.34, 0, 0.13, 0.68, 0.13);
      c("white", 0, 0.61, 0, 0.137, 0.05, 0.137);
      break;
    case "work":
    case "desk":
    case "reading":
    case "drawing":
    case "lab":
    case "dining":
    case "meeting":
      table(
        kind === "meeting" ? 2 : 1.5,
        kind === "dining" || kind === "meeting" ? 1.05 : 0.76,
      );
      chair(0, 0.62);
      if (kind === "work") {
        monitor();
        b("iron", 0, 0.815, 0.16, 0.55, 0.028, 0.18);
        o("dark", 0.43, 0.83, 0.12, 0.09, 0.05, 0.14);
      }
      if (["desk", "reading", "drawing"].includes(kind)) {
        if (withLaptop) placeLaptop(0.06, 0.8, -0.04);
        else b("cream", 0, 0.812, 0.01, 0.67, 0.018, 0.37);
        books(-0.6, 0.8, -0.12, 4);
      }
      if (kind === "lab") {
        for (let i = 0; i < 4; i++) {
          c("glass", -0.48 + i * 0.25, 0.92, -0.03, 0.115, 0.24, 0.115);
          c("teal", -0.48 + i * 0.25, 1.08, -0.03, 0.055, 0.12, 0.055);
        }
      }
      if (["meeting", "dining"].includes(kind)) {
        chair(0, -0.59);
        for (const x of [-0.4, 0.36])
          c(
            kind === "meeting" ? "glass" : "cream",
            x,
            0.827,
            0.02,
            0.27,
            0.035,
            0.27,
          );
      }
      break;
    case "board":
    case "screen":
    case "easel":
      for (const x of [-0.62, 0.62]) {
        b("iron", x, 0.76, 0, 0.06, 1.52, 0.08);
        b("iron", x, 0.045, 0, 0.12, 0.09, 0.52);
      }
      b("oak", 0, 1.37, 0, 1.61, 0.94, 0.085);
      b(kind === "screen" ? "dark" : "cream", 0, 1.37, 0.05, 1.51, 0.84, 0.025);
      for (let i = 0; i < 4; i++)
        b(
          i % 2 ? "teal" : "gold",
          -0.55 + i * 0.32,
          1.24 + i * 0.07,
          0.075,
          0.16,
          0.16 + i * 0.14,
          0.018,
        );
      break;
    case "bookshelf":
    case "shelf":
    case "supply":
    case "cabinet":
    case "fridge":
      casework();
      if (["fridge", "cabinet"].includes(kind)) {
        for (let i = 0; i < 2; i++) {
          b(
            kind === "fridge" ? "cream" : "teal",
            0,
            0.45 + i * 0.84,
            0.23,
            1.33,
            0.79,
            0.045,
          );
          b("iron", 0.53, 0.51 + i * 0.84, 0.27, 0.032, 0.32, 0.038);
        }
      } else
        for (let j = 0; j < 3; j++) {
          if (kind === "bookshelf") books(-0.59, 0.129 + j * 0.538, 0.025, 14);
          else
            for (let i = 0; i < 3; i++) {
              b(
                kind === "supply" ? "slate" : "clay",
                i * 0.43 - 0.45,
                0.27 + j * 0.538,
                0,
                0.36,
                0.28,
                0.34,
              );
              b(
                "cream",
                i * 0.43 - 0.45,
                0.28 + j * 0.538,
                0.175,
                0.13,
                0.06,
                0.012,
              );
            }
        }
      break;
    case "lounge":
    case "bench":
      b("wood", 0, 0.18, 0, 1.68, 0.3, 0.74);
      for (const x of [-0.405, 0.405])
        b(kind === "bench" ? "oak" : "linen", x, 0.335, 0, 0.805, 0.11, 0.84);
      b(kind === "bench" ? "wood" : accent, 0, 0.63, -0.34, 1.74, 0.64, 0.15);
      for (const x of [-0.84, 0.84]) b("wood", x, 0.46, 0, 0.09, 0.22, 0.8);
      break;
    case "bed":
      b("wood", 0, 0.29, 0, 1.69, 0.39, 0.79);
      b(kind === "bench" ? "oak" : "linen", 0, 0.52, 0, 1.74, 0.16, 0.86);
      b("cream", -0.56, 0.65, 0, 0.43, 0.16, 0.68);
      b("teal", 0.4, 0.623, 0, 0.86, 0.067, 0.86);
      break;
    case "sink":
    case "counter":
    case "lectern":
    case "tv":
    case "coffee":
      table(
        kind === "lectern" ? 0.8 : 1.55,
        0.74,
        kind === "coffee" ? 0.39 : 0.83,
      );
      if (kind !== "coffee")
        b("teal", 0, 0.4, -0.075, kind === "lectern" ? 0.62 : 1.37, 0.74, 0.55);
      if (kind === "tv") monitor(0, 0.88, 0);
      else if (kind === "sink") {
        b("iron", 0, 0.881, 0, 0.73, 0.045, 0.45);
        b("dark", 0, 0.912, 0, 0.62, 0.019, 0.34);
        c("iron", 0.43, 1.03, -0.14, 0.055, 0.35, 0.055);
        b("iron", 0.34, 1.2, -0.14, 0.23, 0.045, 0.045);
      } else if (kind === "counter") {
        b("iron", 0.42, 1, 0.02, 0.46, 0.27, 0.34);
        c("cream", -0.43, 0.98, 0, 0.15, 0.2, 0.15);
      } else
        b("cream", 0, kind === "coffee" ? 0.447 : 0.89, 0, 0.46, 0.04, 0.29);
      break;
    case "camera":
      c("iron", 0, 0.67, 0, 0.07, 1.32, 0.07);
      for (let i = 0; i < 3; i++) {
        const leg = b(
          "iron",
          Math.sin(i * 2.094) * 0.22,
          0.34,
          Math.cos(i * 2.094) * 0.22,
          0.055,
          0.8,
          0.055,
        );
        leg.rotation.set(
          Math.cos(i * 2.094) * -0.48,
          0,
          Math.sin(i * 2.094) * 0.48,
        );
      }
      b("dark", 0, 1.41, 0, 0.38, 0.29, 0.34);
      b("slate", 0, 1.41, 0.25, 0.2, 0.18, 0.2);
      break;
    case "street-tree": {
      c("wood", 0, 1.25, 0, .20, 2.50, .19);
      for (let branch = 0; branch < 9; branch++) {
        const angle = branch * 2.399;
        const spread = .49 + (branch % 3) * .16;
        const x = Math.cos(angle) * spread, z = Math.sin(angle) * spread;
        const base = new T.Vector3(0, 1.81 + branch * .055, 0);
        const tip = new T.Vector3(x, 2.58 + branch * .094, z);
        const center = base.clone().lerp(tip, .5);
        const stem = c("wood", center.x, center.y, center.z, .064, base.distanceTo(tip), .064);
        stem.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), tip.clone().sub(base).normalize());
        foliage(branch % 3 ? "green" : "garden", x, tip.y + .21, z, 1.14, .93, 1.09);
        foliage(branch % 2 ? "leaf" : "green", x * 1.26, tip.y + .39, z * 1.06, .58, .59, .65);
      }
      break;
    }
    case "tree":
    case "plant":
      plant(0, 0, kind === "tree" ? 2.6 : 1);
      break;
    case "planter":
      for (const x of [-0.43, 0, 0.43]) plant(x, 0, 0.92);
      break;
    case "fountain":
      c("stone", 0, 0.18, 0, 1.7, 0.36, 1.7);
      c("water", 0, 0.367, 0, 1.49, 0.025, 1.49);
      c("stone", 0, 0.61, 0, 0.23, 0.5, 0.23);
      c("water", 0, 0.94, 0, 0.06, 0.51, 0.06);
      break;
    case "sign":
      c("iron", 0, 0.8, 0, 0.11, 1.6, 0.11);
      b("teal", 0, 1.69, 0, 1.14, 0.57, 0.08);
      for (let i = 0; i < 3; i++)
        b("cream", -0.22 + i * 0.2, 1.7, 0.05, 0.075, 0.24, 0.014);
      break;
    case "rug":
      b("teal", 0, 0.012, 0, 1.62, 0.024, 0.95);
      for (let j = 0; j < 5; j++)
        b("cream", -0.6 + 0.3 * j, 0.03, 0, 0.028, 0.012, 0.9);
      break;
    case "pergola":
    case "stall":
    case "shelter":
      for (const x of [-0.85, 0.85])
        for (const z of [-0.47, 0.47])
          b("wood", x, 0.99, z, 0.095, 1.98, 0.095);
      for (let i = 0; i < 9; i++)
        b(
          kind === "stall" ? (i % 2 ? "cream" : "clay") : "oak",
          -0.86 + i * 0.214,
          2.03,
          0,
          kind === "pergola" ? 0.1 : 0.217,
          0.12,
          1.25,
        );
      if (kind === "stall") {
        table(1.67, 0.84, 0.84);
        for (let i = 0; i < 7; i++)
          o(
            i % 2 ? "gold" : "green",
            -0.59 + i * 0.19,
            0.975,
            0,
            0.2,
            0.19,
            0.24,
          );
      } else b("wood", 0, 0.5, -0.22, 1.68, 0.15, 0.39);
      break;
    case "housing": {
      const warm = id.endsWith("1");
      const wall = warm ? "cream" : "plaster";
      const masonry = warm ? "brick" : "stone";
      b(wall, 0, 1.46, 0, 1.9, 2.92, 1.23);
      b(masonry, 0, .42, .012, 1.92, .84, 1.26);
      for (const y of [.85, 1.79, 2.73]) b("stone", 0, y, .005, 1.96, .056, 1.32);
      b("stone", 0, 2.94, 0, 2.02, .09, 1.35);
      for (const x of [-.94, .94]) b(masonry, x, 1.54, .63, .088, 2.87, .038);
      for (const [storey, y] of [1.38, 2.30].entries()) {
        for (const [bay, x] of [-.63, -.11, .49].entries()) {
          const glass = (storey + bay + Number(warm)) % 2 ? "windowDark" : "glass";
          b("iron", x, y, .625, .353, .50, .049);
          b(glass, x, y, .652, .309, .452, .012);
          for (const jamb of [-.171, 0, .171]) b("linen", x + jamb, y, .664, .021, .496, .018);
          b("linen", x, y + .09, .665, .342, .021, .02);
          b("stone", x, y - .251, .67, .388, .034, .10);
          if (bay === 2 || (warm && bay === 0)) {
            b("stone", x, y - .302, .727, .47, .06, .25);
            b("iron", x, y - .096, .85, .45, .022, .023);
            for (let i = -3; i <= 3; i++)
              b("iron", x + i * .07, y - .192, .85, .014, .202, .017);
          }
        }
        for (const z of [-.35, .24]) {
          b("iron", -.962, y, z, .028, .49, .31);
          b("windowDark", -.980, y, z, .01, .43, .26);
          b("cream", -.989, y, z, .015, .48, .026);
        }
        b("cream", .812, y - .268, .658, .174, .123, .09);
        for (let fin = 0; fin < 3; fin++) b("iron", .812, y - .301 + fin * .029, .708, .137, .009, .016);
      }
      const door = warm ? -.17 : .18;
      b("iron", door, .386, .655, .416, .77, .049);
      for (const x of [door - .097, door + .097]) b("windowDark", x, .496, .684, .171, .418, .018);
      b("slate", door, .05, .688, .498, .10, .15);
      b("stone", door, .806, .692, .712, .062, .36);
      b("iron", door, .757, .818, .65, .02, .028);
      b("cream", door + .326, .494, .647, .106, .17, .021);
      c("iron", .839, 1.52, .697, .041, 2.89, .038);
      break;
    }
    default: {
      const h = {
        tower: 3.7,
        store: 1.95,
        civic: 2.68,
        plantbuilding: 2.3,
      }[kind];
      if (!h) throw Error("Unregistered furnishing " + kind);
      b(kind === "civic" ? "stone" : "plaster", 0, h / 2, 0, 2, h, 1.23);
      b("iron", 0, h + 0.07, 0, 2.1, 0.14, 1.32);
      for (let y = 0.59; y < h - 0.2; y += 0.63)
        for (let i = 0; i < 4; i++)
          b("glass", -0.74 + i * 0.49, y, 0.624, 0.31, 0.34, 0.038);
      b("teal", 0.18, 0.48, 0.661, 0.41, 0.94, 0.055);
      if (kind === "store") b("clay", 0, 1.25, 0.75, 2.07, 0.14, 0.45);
      if (kind === "plantbuilding") {
        c("clay", 0.57, h + 0.59, -0.24, 0.28, 1.21, 0.28);
      }
    }
  }
  return group;
}
