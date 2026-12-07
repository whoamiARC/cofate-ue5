import * as T from "three";
import { preset, type Outfit, type Wearer } from "./wardrobe";

// Garment patterns are expressed in metres, in the CC0 body's neutral pose.
// All panels share the body skin, including leg weights along the split robe hem.
type Point = [number, number, number];
const palette: Record<Outfit, [string, string, string, string]> = {
  cardigan: ["#945f68", "#693f50", "#e9dbc5", "#44434a"],
  blazer: ["#293c50", "#c2baaa", "#e2e2d7", "#323943"],
  hoodie: ["#b25e40", "#764331", "#eee2be", "#414b57"],
  field: ["#697864", "#525d50", "#d5ceb5", "#374857"],
  apron: ["#b89260", "#805c3c", "#527575", "#373f45"],
  scholar: ["#528a89", "#ede1bf", "#425c69", "#44576a"],
  rider: ["#65445a", "#332e40", "#bb904e", "#33323b"],
};

type Fabric = [string, string, string, string];
function tailor(sources: T.SkinnedMesh[], style: Outfit, fabric: Fabric) {
  const [cloth, trim, accent] = fabric;
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    weights: number[] = [],
    joints: number[] = [];
  const nearest = sources.flatMap((mesh) => {
    const p = mesh.geometry.getAttribute("position"),
      w = mesh.geometry.getAttribute("skinWeight"),
      j = mesh.geometry.getAttribute("skinIndex");
    return Array.from({ length: p.count }, (_, i) => ({
      x: p.getX(i) * 36,
      y: p.getZ(i) * 36,
      z: -p.getY(i) * 36,
      w: [w.getX(i), w.getY(i), w.getZ(i), w.getW(i)],
      j: [j.getX(i), j.getY(i), j.getZ(i), j.getW(i)],
    }));
  });
  const skeleton = sources[0].skeleton;
  const bones = skeleton.bones.map((b) => b.name);
  const bind = (name: string) =>
    new T.Vector3()
      .setFromMatrixPosition(
        skeleton.boneInverses[bones.indexOf(name)].clone().invert(),
      )
      .multiplyScalar(36);
  function vertex(
    [x, y, z]: Point,
    c: T.Color,
    arm?: (p: Point) => [number, number, number],
  ) {
    const id = vertices.length / 3;
    vertices.push(x / 36, -z / 36, y / 36);
    colors.push(c.r, c.g, c.b);
    let shortest = Infinity,
      match = nearest[0];
    for (const n of nearest) {
      const d = (x - n.x) ** 2 + (y - n.y) ** 2 + (z - n.z) ** 2;
      if (d < shortest) {
        shortest = d;
        match = n;
      }
    }
    // Collar, lapels and waistband stay on the torso; binding a collar vertex to the
    // nearest raised arm would pull the neckline apart as soon as the actor gestures.
    if (arm) {
      const [upper, lower, blend] = arm([x, y, z]);
      joints.push(upper, lower, 0, 0);
      weights.push(1 - blend, blend, 0, 0);
    } else if (y > 1.64) {
      joints.push(bones.indexOf("Head"), 0, 0, 0);
      weights.push(1, 0, 0, 0);
    } else if (y >= 0.925 && Math.abs(x) < 0.228) {
      const levels: [[number, string], [number, string], [number, string]] = [
        [0.935, "Hips"],
        [1.08, "Abdomen"],
        [1.28, "Torso"],
      ];
      const k = y < 1.08 ? 0 : 1,
        blend = T.MathUtils.smoothstep(y, levels[k][0], levels[k + 1][0]);
      joints.push(
        bones.indexOf(levels[k][1]),
        bones.indexOf(levels[k + 1][1]),
        0,
        0,
      );
      weights.push(1 - blend, blend, 0, 0);
    } else {
      weights.push(...match.w);
      joints.push(...match.j);
    }
    return id;
  }
  function grid(
    rows: Point[][],
    color: string,
    arm?: (p: Point) => [number, number, number],
  ) {
    const c = new T.Color(color),
      ids = rows.map((r) => r.map((v) => vertex(v, c, arm)));
    for (let i = 1; i < ids.length; i++)
      for (let k = 1; k < ids[i].length; k++) {
        const a = ids[i - 1][k - 1],
          b = ids[i - 1][k],
          d = ids[i][k - 1],
          e = ids[i][k];
        indices.push(a, b, d, b, e, d);
      }
  }
  const long = style === "scholar" || style === "rider";
  // Height, half-width and front/back depth. Shoulder seams taper into the collar.
  const profile = [
    [0.31, 0.27, 0.196],
    [0.56, 0.247, 0.185],
    [0.74, 0.221, 0.182],
    [0.87, 0.204, 0.195],
    [0.96, 0.188, 0.178],
    [1.06, 0.17, 0.153],
    [1.18, 0.168, 0.147],
    [1.29, 0.184, 0.146],
    [1.37, 0.217, 0.147],
    [1.418, 0.202, 0.142],
    [1.455, 0.094, 0.105],
    [1.476, 0.081, 0.091],
  ];
  function surface(y: number, angle: number, lift = 0): Point {
    let i = 1;
    while (i < profile.length - 1 && y > profile[i][0]) i++;
    const a = profile[i - 1],
      b = profile[i],
      t = T.MathUtils.clamp((y - a[0]) / (b[0] - a[0]), 0, 1);
    const fold =
      style === "scholar"
        ? Math.max(0, 1 - y) * 0.027 * Math.cos(12 * angle)
        : 0;
    const width = T.MathUtils.lerp(a[1], b[1], t) + lift + fold,
      depth = T.MathUtils.lerp(a[2], b[2], t) + lift + fold;
    return [Math.sin(angle) * width, y, Math.cos(angle) * depth - 0.023];
  }
  function panel(
    heights: number[],
    start: number,
    end: number,
    c: string,
    lift = 0,
    segments = 24,
  ) {
    grid(
      heights.map((y) =>
        Array.from({ length: segments + 1 }, (_, i) =>
          surface(y, start + ((end - start) * i) / segments, lift),
        ),
      ),
      c,
    );
  }
  function stripe(
    points: [number, number][],
    width: number,
    c: string,
    lift = 0.006,
  ) {
    grid(
      points.map(([y, angle]) => [
        surface(y, angle - width, lift),
        surface(y, angle + width, lift),
      ]),
      c,
    );
  }
  const base =
    style === "scholar"
      ? 0.33
      : style === "rider"
        ? 0.61
        : style === "apron"
          ? 0.65
          : style === "hoodie"
            ? 0.88
            : 0.81;
  const levels = [base, ...profile.map((p) => p[0]).filter((y) => y > base)];
  if (style === "apron") {
    panel([base, 0.76, 0.88, 0.99, 1.07], -1.28, 1.28, cloth);
    panel([1.05, 1.2, 1.34], -0.64, 0.64, cloth);
    for (const sign of [-1, 1])
      stripe(
        [
          [1.3, sign * 0.61],
          [1.41, sign * 0.73],
          [1.456, sign * 1.18],
        ],
        0.1,
        trim,
      );
    panel([1.02, 1.055], -Math.PI, Math.PI, trim, 0.008);
    panel([0.84, 0.94], -0.62, 0.62, trim, 0.008, 8);
  } else {
    const gap = style === "blazer" ? 0.34 : style === "cardigan" ? 0.1 : 0;
    panel(levels, gap, Math.PI * 2 - gap, cloth);
    if (style === "blazer") {
      panel(
        [0.827, 0.96, 1.08, 1.23, 1.36, 1.419, 1.454],
        -0.37,
        0.37,
        accent,
        0.001,
        8,
      );
      for (const s of [-1, 1]) {
        grid(
          [
            [surface(1.447, s * 0.86, 0.012), surface(1.418, s * 1.04, 0.012)],
            [surface(1.33, s * 0.34, 0.014), surface(1.34, s * 0.82, 0.014)],
            [surface(1.105, s * 0.32, 0.012), surface(1.23, s * 0.53, 0.014)],
          ],
          "#486073",
        );
        panel([0.99, 1.012], s * 0.75 - 0.28, s * 0.75 + 0.28, trim, 0.012, 5);
      }
      stripe(
        [
          [1.425, 0],
          [1.37, 0],
          [1.24, 0],
          [1.16, 0],
        ],
        0.115,
        "#973f3c",
        0.008,
      );
    } else if (style === "cardigan") {
      panel(
        [0.822, 0.89, 1.04, 1.23, 1.4, 1.455],
        -0.12,
        0.12,
        accent,
        0.001,
        6,
      );
      for (const s of [-1, 1])
        stripe(
          [
            [1.46, 0.87 * s],
            [1.4, 0.72 * s],
            [1.31, 0.44 * s],
            [1.17, 0.15 * s],
            [0.83, 0.14 * s],
          ],
          0.08,
          trim,
          0.011,
        );
      panel([0.808, 0.857], 0.12, 2 * Math.PI - 0.12, trim, 0.008);
      for (const y of [0.91, 1.025, 1.145])
        panel([y, y + 0.013], 0.04, 0.135, accent, 0.017, 3);
    } else if (style === "hoodie") {
      panel([0.88, 0.925], -Math.PI, Math.PI, trim, 0.004);
      grid(
        Array.from({ length: 5 }, (_, i) =>
          Array.from({ length: 21 }, (_, j) => {
            const theta = -Math.PI + (j * Math.PI) / 10,
              back = (1 - Math.cos(theta)) * 0.5,
              t = i / 4;
            const y = 1.433 + t * 0.052 - back * (1 - t) * 0.174;
            return surface(
              y,
              theta,
              0.016 + 0.027 * Math.sin(t * Math.PI) + back * 0.016,
            );
          }),
        ),
        trim,
      );
      for (const s of [-1, 1])
        stripe(
          [
            [1.43, s * 0.3],
            [1.36, s * 0.32],
            [1.29, s * 0.36],
          ],
          0.029,
          accent,
          0.026,
        );
      grid(
        [
          [-0.1, 0.955, 0.124],
          [0.1, 0.955, 0.124],
        ].map(([x, y, z]) => [
          [x, y, z],
          [x * 0.78, 1.045, z + 0.014],
        ]),
        trim,
      );
    } else if (style === "field") {
      stripe(
        [
          [1.43, 0],
          [1.29, 0],
          [1.13, 0],
          [0.82, 0],
        ],
        0.035,
        accent,
      );
      for (const s of [-1, 1])
        for (const [y, h] of [
          [0.89, 0.11],
          [1.22, 0.095],
        ]) {
          panel([y, y + h], s * 0.87 - 0.39, s * 0.87 + 0.39, trim, 0.01, 5);
          panel(
            [y + h - 0.023, y + h + 0.007],
            s * 0.87 - 0.41,
            s * 0.87 + 0.41,
            accent,
            0.014,
            5,
          );
        }
    } else if (long) {
      panel([base, base + 0.035], -Math.PI, Math.PI, trim, 0.005);
      stripe(
        [
          [1.46, -0.85],
          [1.4, -0.64],
          [1.32, -0.27],
          [1.22, 0.18],
          [1.11, 0.7],
          [1.04, 1.02],
        ],
        0.16,
        trim,
        0.009,
      );
      stripe(
        [
          [1.46, 0.85],
          [1.4, 0.64],
          [1.32, 0.28],
          [1.26, 0.02],
        ],
        0.13,
        trim,
        0.008,
      );
      panel(
        [1.02, 1.11],
        -Math.PI,
        Math.PI,
        style === "scholar" ? accent : trim,
        0.015,
      );
      stripe(
        [
          [1.06, 0.77],
          [0.94, 0.81],
          [0.78, 0.91],
          [base + 0.075, 1.03],
        ],
        0.12,
        accent,
        0.014,
      );
      if (style === "scholar")
        stripe(
          [
            [1.02, 1.07],
            [0.88, 1.0],
            [0.74, 0.85],
            [0.56, 0.71],
            [base + 0.04, 0.57],
          ],
          0.041,
          trim,
          0.01,
        );
      if (style === "rider") panel([1.046, 1.071], -0.2, 0.2, accent, 0.023, 4);
    }
  }
  function sleeve(
    side: number,
    sections: [number, number, number][],
    color: string,
  ) {
    const suffix = side > 0 ? "L" : "R";
    const elbow = bind("LowerArm" + suffix);
    const cuff = bind("Palm" + suffix);
    const upper = bones.indexOf("UpperArm" + suffix),
      lower = bones.indexOf("LowerArm" + suffix);
    grid(
      sections.map(([x, r, drop]) =>
        Array.from({ length: 15 }, (_, i) => {
          const t = (i * Math.PI) / 7;
          return [
            side * Math.min(x, Math.abs(cuff.x) - 0.012),
            elbow.z + Math.sin(t) * r - drop,
            Math.cos(t) * r - elbow.y,
          ] as Point;
        }),
      ),
      color,
      ([x]) => [
        upper,
        lower,
        T.MathUtils.smoothstep(
          Math.abs(x),
          Math.abs(elbow.x) - 0.068,
          Math.abs(elbow.x) + 0.07,
        ),
      ],
    );
  }
  for (const side of [-1, 1]) {
    if (style === "scholar") {
      sleeve(
        side,
        [
          [0.24, 0.079, 0],
          [0.39, 0.082, 0.005],
          [0.52, 0.094, 0.012],
          [0.65, 0.119, 0.022],
          [0.69, 0.129, 0.026],
        ],
        cloth,
      );
      sleeve(
        side,
        [
          [0.662, 0.125, 0.024],
          [0.693, 0.132, 0.026],
        ],
        trim,
      );
    } else if (style === "rider") {
      sleeve(
        side,
        [
          [0.25, 0.075, 0],
          [0.38, 0.065, 0.003],
          [0.49, 0.061, 0],
        ],
        cloth,
      );
      sleeve(
        side,
        [
          [0.49, 0.061, 0],
          [0.61, 0.053, 0],
          [0.705, 0.05, 0],
        ],
        trim,
      );
      for (const x of [0.52, 0.59, 0.66])
        sleeve(
          side,
          [
            [x, 0.061 - (x - 0.52) * 0.06, 0],
            [x + 0.012, 0.0605 - (x - 0.52) * 0.06, 0],
          ],
          accent,
        );
    } else if (
      style === "blazer" ||
      style === "hoodie" ||
      style === "cardigan"
    ) {
      sleeve(
        side,
        [
          [0.24, 0.07, 0],
          [0.39, 0.059, 0],
          [0.51, 0.06, 0],
          [0.686, 0.054, 0],
        ],
        cloth,
      );
      sleeve(
        side,
        [
          [0.684, 0.054, 0],
          [0.715, 0.051, 0],
        ],
        style === "blazer" ? accent : trim,
      );
    }
  }
  if (long) {
    // A tied topknot with a band, attached to the head joint.
    const cap = (cy: number, rx: number, ry: number, rz: number, c: string) =>
      grid(
        Array.from({ length: 9 }, (_, i) =>
          Array.from({ length: 17 }, (_, j) => {
            const a = (Math.PI * i) / 8,
              b = (2 * Math.PI * j) / 16;
            return [
              rx * Math.sin(a) * Math.cos(b),
              cy + ry * Math.cos(a),
              -0.075 + rz * Math.sin(a) * Math.sin(b),
            ] as Point;
          }),
        ),
        c,
      );
    cap(1.729, 0.064, 0.057, 0.06, "#332a27");
    cap(1.755, 0.048, 0.012, 0.05, style === "scholar" ? trim : accent);
    cap(1.782, 0.046, 0.039, 0.046, "#332a27");
  }
  const g = new T.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  g.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  g.setAttribute("skinWeight", new T.Float32BufferAttribute(weights, 4));
  g.setAttribute("skinIndex", new T.Uint16BufferAttribute(joints, 4));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

const garments = new WeakMap<T.BufferGeometry, Map<string, T.BufferGeometry>>();
const textile = new T.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.93,
  side: T.DoubleSide,
});
const dyed = new WeakMap<
  T.MeshStandardMaterial,
  Map<string, T.MeshStandardMaterial>
>();
function dye(mat: T.MeshStandardMaterial, color: string) {
  let values = dyed.get(mat);
  if (!values) {
    values = new Map();
    dyed.set(mat, values);
  }
  if (!values.has(color)) {
    const m = mat.clone();
    m.color.set(color);
    values.set(color, m);
  }
  return values.get(color)!;
}

export function dress(root: T.Object3D, style: Outfit, wearer?: Wearer) {
  const skins: T.SkinnedMesh[] = [];
  root.traverse((o) => {
    if (o instanceof T.SkinnedMesh && !Array.isArray(o.material)) skins.push(o);
  });
  const find = (name: string) =>
    skins.find((o) => (o.material as T.Material).name === name);
  const shirt = find("Shirt") || find("Dress"),
    pants = find("Pants") || shirt;
  if (!shirt || !pants) return;
  const original = wearer && preset(wearer);
  const [cloth, trim, accent, slacks] = palette[style];
  const fabrics: Fabric =
    original && style === original.outfit
      ? [original.cloth, trim, original.accent, original.pants]
      : [cloth, trim, accent, slacks];
  const variation = wearer?.wardrobe_variant || 0;
  const materials =
    variation > 0
      ? (fabrics.map(
          (tone, part) =>
            "#" +
            new T.Color(tone)
              .offsetHSL(
                (variation * 0.117 + part * 0.012) % 1,
                part === 0 ? -0.04 : 0,
                0,
              )
              .getHexString(),
        ) as Fabric)
      : fabrics;
  if (wearer?.outfit_color && /^#[0-9a-f]{6}$/i.test(wearer.outfit_color))
    materials[0] = wearer.outfit_color;
  shirt.material = dye(
    shirt.material as T.MeshStandardMaterial,
    ["hoodie", "blazer", "rider", "scholar", "cardigan"].includes(style)
      ? materials[0]
      : materials[2],
  );
  if (pants !== shirt)
    pants.material = dye(
      pants.material as T.MeshStandardMaterial,
      materials[3],
    );
  let cuts = garments.get(shirt.geometry);
  if (!cuts) {
    cuts = new Map();
    garments.set(shirt.geometry, cuts);
  }
  const pattern = [style, ...materials].join("/");
  const skin = find("Skin");
  const parts = [...new Set([shirt, pants, ...(skin ? [skin] : [])])];
  if (!cuts.has(pattern)) cuts.set(pattern, tailor(parts, style, materials));
  const mesh = new T.SkinnedMesh(cuts.get(pattern), textile);
  mesh.name = "Garment_" + style;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.copy(shirt.position);
  mesh.quaternion.copy(shirt.quaternion);
  mesh.scale.copy(shirt.scale);
  mesh.bindMode = shirt.bindMode;
  mesh.bind(shirt.skeleton, shirt.bindMatrix);
  shirt.parent!.add(mesh);
}
