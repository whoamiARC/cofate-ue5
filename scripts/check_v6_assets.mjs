import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";

const assets = new URL("../frontend/public/assets/", import.meta.url);
const catalog = JSON.parse(
  await fs.readFile(new URL("v6/registry.json", assets)),
);
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  await page.route("**/__catalog-check", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>COFATE asset validation</title>",
    }),
  );
  await page.goto((process.env.COFATE_PREVIEW_URL || "http://127.0.0.1:5173") + "/__catalog-check");
  await page.evaluate(async () => {
    const entry = await (await fetch("/src/world/WorldCanvas.tsx")).text();
    const modulePath = (name) =>
      entry.match(new RegExp('from "([^"]*/' + name + '\\.js[^"]*)"'))[1];
    const T = await import(modulePath("three"));
    const { GLTFLoader } = await import(
      modulePath("three_addons_loaders_GLTFLoader__js")
    );
    const { dress, outfitFor } = await import("/src/world/wardrobe.ts");
    const { performanceClips } = await import("/src/world/performance.ts");
    const renderer = new T.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    });
    renderer.setClearColor("#35464a");
    const loader = new GLTFLoader();
    const world = new T.Scene();
    world.add(new T.HemisphereLight(0xfdf2e2, 0x8ea4a9, 1.82));
    const key = new T.DirectionalLight(0xffe6c9, 2.45);
    key.position.set(2.5, 6, 4.2);
    world.add(key);
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.05, 180);
    function render(w, h, half, pos, target, up) {
      renderer.setSize(w, h);
      Object.assign(camera, {
        top: half,
        bottom: -half,
        left: (-half * w) / h,
        right: (half * w) / h,
      });
      camera.position.set(...pos);
      camera.up.set(...up);
      camera.lookAt(...target);
      camera.updateProjectionMatrix();
      renderer.render(world, camera);
      return renderer.domElement.toDataURL("image/png").split(",")[1];
    }
    window.drawAsset = async (asset) => {
      const { scene, animations } = await loader.loadAsync(asset.model);
      world.add(scene);
      let bones = 0,
        shapes = 0;
      scene.traverse((n) => {
        if (!n.isSkinnedMesh) return;
        bones = Math.max(bones, n.skeleton.bones.length);
        shapes = Math.max(shapes, n.morphTargetInfluences?.length || 0);
      });
      const actor = !!asset.role;
      if (actor) {
        dress(scene, outfitFor(asset), asset);
        const mixer = new T.AnimationMixer(scene);
        mixer.clipAction(performanceClips(animations).get("relaxed")).play();
        mixer.update(0.44);
      }
      const span = actor ? 1 : Math.max(...asset.size);
      const isCity = asset.web && !!scene.userData.bounds;
      camera.far = isCity ? span * 4 : 180;
      const bounds = isCity ? scene.userData.bounds : [0, 0, 0, 0];
      const x = (bounds[0] + bounds[2]) / 2;
      const z = (bounds[1] + bounds[3]) / 2;
      const image = actor
        ? render(360, 420, 0.98, [1.65, 1.23, 5], [0, 0.87, 0], [0, 1, 0])
        : isCity
        ? render(960, 580, span * 0.46, [x + span * .66, span * .74, z + span * .76], [x, 12, z], [0, 1, 0])
        : render(
            600,
            390,
            span * 0.56,
            [span * 0.69, span * 0.68, span],
            [0, 0.78, 0],
            [0, 1, 0],
          );
      const triangles = renderer.info.render.triangles;
      const alternate = actor
        ? render(144, 168, 0.36, [0.6, 1.41, 4.1], [0, 1.41, 0], [0, 1, 0])
        : isCity
        ? render(asset.size[0], asset.size[1], asset.size[1] / 2, [x, span * 1.6, z], [x, 0, z], [0, 0, -1])
        : render(
            600,
            470,
            Math.max(asset.size[1] * 0.52, asset.size[0] * 0.42),
            [0, span * 1.6, 0],
            [0, 0, 0],
            [0, 0, -1],
          );
      world.remove(scene);
      return {
        image,
        alternate,
        triangles,
        bones,
        shapes,
        clips: animations.length,
      };
    };
  });
  const entries = [...catalog.scenes, ...catalog.characters];
  const only = process.env.COFATE_ASSET_ONLY;
  if (only) assert(entries.some(({ id }) => id === only), "Unknown asset " + only);
  assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
  const save = (url, data) =>
    fs.writeFile(new URL(url.slice(8), assets), Buffer.from(data, "base64"));
  for (const e of only ? entries.filter(({ id }) => id === only) : entries) {
    const result = await page.evaluate((entry) => window.drawAsset(entry), e);
    assert(result.triangles > 50 && result.image.length > 2500, e.id);
    await save(e.thumbnail, result.image);
    await save(
      e.plan || e.thumbnail.replace(/\.png$/, "-portrait.png"),
      result.alternate,
    );
    if (e.role) {
      assert(
        result.bones >= 31 && result.shapes >= 3 && result.clips === 22,
        e.id,
      );
    } else {
      const nav = JSON.parse(
        await fs.readFile(
          fileURLToPath(new URL(e.navigation.slice(8), assets)),
        ),
      );
      assert(
        nav.spawns.length >= e.capacity && (e.web ? nav.locations.length > 1 && nav.walkable.length > 1 : nav.navmesh.triangles.length > 0),
        e.id,
      );
      const rects = Object.values(nav.obstacles);
      const isFree = ([x, z]) =>
        rects.every(
          ([a, b, c, d]) =>
            Math.hypot(Math.max(0, a - x, x - c), Math.max(0, b - z, z - d)) >=
            0.229,
        );
      assert(nav.spawns.every(isFree), e.id + " blocked spawn");
      assert(
        Object.values(nav.interactions).every(
          (i) => i.actions.length && isFree(i.approach),
        ),
        e.id + " unreachable approach",
      );
      if (nav.navmesh) assert(nav.navmesh.vertices.every(isFree), e.id + " clipped walk mesh");
    }
    console.log(e.id, result.triangles, result.bones, result.shapes);
  }
} finally {
  await browser.close();
}
