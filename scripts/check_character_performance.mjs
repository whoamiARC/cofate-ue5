/** Render the live app's rig, garment and motion code using its Vite service. */
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { chromium } from "../frontend/node_modules/playwright/index.mjs";
const browser = await chromium.launch({
  channel: "msedge",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 480 },
    deviceScaleFactor: 1,
  });
  await page.route("**/__character-check", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;background:#263035;color:#fbeddc;font:15px system-ui}main{display:flex}figure{margin:0;text-align:center}canvas{display:block}figcaption{padding:.7rem}</style><main></main>',
    }),
  );
  await page.goto("http://127.0.0.1:5173/__character-check");
  const result = await page.evaluate(async (bake) => {
    const entry = "/src/world/WorldCanvas.tsx",
      code = await (await fetch(entry)).text();
    const modulePath = (name) =>
      code.match(new RegExp('from "([^"]*/' + name + '\\.js[^"]*)"'))[1];
    const T = await import(modulePath("three")),
      { GLTFLoader } = await import(
        modulePath("three_addons_loaders_GLTFLoader__js")
      );
    const { clone } = await import(
      modulePath("three_addons_utils_SkeletonUtils__js")
    );
    const { dress, outfits } = await import("/src/world/wardrobe.ts"),
      { performanceClips, poseFor } = await import("/src/world/performance.ts");
    const { MotionLayers } = await import("/src/world/motion.ts");
    const bodies = await Promise.all(
      Array.from({ length: 8 }, (_, i) => i).map((i) =>
        new GLTFLoader().loadAsync("/assets/resident-" + i + ".glb"),
      ),
    );
    const nav = await (
      await fetch("/assets/v6/family-living-room.nav.json")
    ).json();
    const shelf = nav.interactions.bookshelf_1;
    const clearance = shelf.dock[1] - shelf.collision_shape.max[2];
    for (const body of bodies) {
      const rig = clone(body.scene);
      const mixer = new T.AnimationMixer(rig);
      const fingers = ["FingersL_end", "FingersR_end"].map((n) =>
        rig.getObjectByName(n),
      );
      const point = new T.Vector3();
      for (const pose of ["shelf_reach", "standing_reading"]) {
        const action = mixer
          .clipAction(performanceClips(body.animations).get(pose))
          .play();
        for (let i = 0; i < 120; i++) {
          mixer.update(1 / 30);
          for (const tip of fingers)
            if (tip.getWorldPosition(point).z > clearance)
              throw Error(pose + ": fingertips penetrate the shelf");
        }
        action.stop();
      }
    }
    const render = new T.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
    });
    render.setSize(200, 430);
    render.setClearColor("#384447");
    const camera = new T.OrthographicCamera(-0.49, 0.49, 1.05, -1.05, 0.01, 15);
    camera.position.set(0.66, 0.99, 4.8);
    camera.lookAt(0, 0.9, 0);
    const actions = [
      "explain",
      "relaxed",
      "board",
      "consider",
      "relaxed",
      "lookout",
      "relaxed",
    ];
    const output = [],
      live = [],
      portraits = {};
    for (const [i, [style, label]] of Object.entries(outfits).entries()) {
      const data = bodies[i % 4],
        clips = performanceClips(data.animations);
      const world = new T.Scene(),
        model = clone(data.scene);
      dress(model, style);
      world.add(model);
      const light = new T.DirectionalLight(0xffe3c5, 2.5);
      light.position.set(-2, 4, 5);
      world.add(light, new T.HemisphereLight(0xf3faff, 0xdac6b1, 1.6));
      const garment = model.getObjectByName("Garment_" + style);
      if (!garment) throw Error("Missing garment " + style);
      const clip = clips.get(actions[i]),
        m = new T.AnimationMixer(model),
        layers = new MotionLayers(model, i / 6);
      m.clipAction(clip).play();
      const palm = model.getObjectByName("PalmR"),
        foot = model.getObjectByName("FootL");
      let first = null,
        max = 0,
        minHead = 2;
      const p = new T.Vector3();
      for (let t = 0; t < 145; t++) {
        m.update(1 / 60);
        layers.update(1 / 60, { action: actions[i] }, null, actions[i]);
        palm.getWorldPosition(p);
        if (!first) first = p.clone();
        max = Math.max(max, p.distanceTo(first));
        minHead = Math.min(
          minHead,
          model.getObjectByName("Head").getWorldPosition(p).y,
        );
      }
      render.render(world, camera);
      const fig = document.createElement("figure"),
        cv = document.createElement("canvas");
      cv.width = 200;
      cv.height = 430;
      cv.getContext("2d").drawImage(render.domElement, 0, 0);
      const caption = document.createElement("figcaption");
      caption.textContent = label;
      fig.append(cv, caption);
      document.querySelector("main").append(fig);
      const fit = clone(data.scene);
      dress(fit, style);
      const skin = fit.getObjectByName("Garment_" + style),
        gm = new T.AnimationMixer(fit);
      for (const task of [
        "walk",
        "sit_down",
        "typing",
        "seated_explain",
        "stand_up",
      ]) {
        const act = gm.clipAction(clips.get(task)).reset().play();
        let ymin = Infinity,
          ymax = -Infinity;
        for (let frame = 0; frame < 40; frame++) {
          gm.update(1 / 30);
          fit.updateMatrixWorld(true);
          skin.skeleton.update();
          for (let j = 0; j < skin.geometry.attributes.position.count; j += 7) {
            const v = new T.Vector3().fromBufferAttribute(
              skin.geometry.attributes.position,
              j,
            );
            skin.applyBoneTransform(j, v);
            skin.localToWorld(v);
            if (
              ![v.x, v.y, v.z].every(Number.isFinite) ||
              Math.abs(v.x) > 1 ||
              Math.abs(v.z) > 1.1
            )
              throw Error(style + " on " + task + " invalid deformation");
            ymin = Math.min(ymin, v.y);
            ymax = Math.max(ymax, v.y);
          }
        }
        if (ymin < -0.13 || ymax > 2.05)
          throw Error(
            style + " on " + task + " outside body " + ymin + " " + ymax,
          );
        act.stop();
      }
      live.push({ world, model, m, layers, action: actions[i], label });
      output.push({
        style,
        minHead,
        palmTravel: +max.toFixed(3),
        footY: +foot.getWorldPosition(p).y.toFixed(3),
        triangles: garment.geometry.index.count / 3,
        draws: render.info.render.calls,
      });
    }
    if (bake) {
      for (const [i, data] of bodies.entries())
        for (const style of Object.keys(outfits)) {
          const model = clone(data.scene);
          dress(model, style);
          const world = live[0].world.clone(false);
          world.add(
            ...live[0].world.children
              .filter((n) => n.isLight)
              .map((n) => n.clone()),
            model,
          );
          const m = new T.AnimationMixer(model);
          m.clipAction(performanceClips(data.animations).get("relaxed")).play();
          m.update(0.7);
          for (const [name, w, h, half, y] of [
            ["portrait", 128, 152, 0.38, 1.4],
            ["look", 200, 220, 1.02, 0.89],
          ]) {
            const cam = new T.OrthographicCamera(
              (-half * w) / h,
              (half * w) / h,
              half,
              -half,
              0.01,
              10,
            );
            cam.position.set(0.65, y + 0.04, 4.3);
            cam.lookAt(0, y, 0);
            render.setSize(w, h);
            render.render(world, cam);
            portraits[name + "-" + i + "-" + style + ".webp"] =
              render.domElement.toDataURL("image/webp", 0.88).split(",")[1];
          }
        }
    }
    window.sampleCast = () => {
      const stage = document.createElement("canvas");
      stage.width = 180 * live.length;
      stage.height = 396;
      const ctx = stage.getContext("2d");
      const frames = [];
      const dt = 1 / 24;
      render.setSize(180, 360);
      for (let frame = 0; frame < 120; frame++) {
        ctx.fillStyle = "#263035";
        ctx.fillRect(0, 0, stage.width, stage.height);
        live.forEach(({ world, m, layers, action, label }, i) => {
          m.update(dt);
          layers.update(
            dt,
            { action: action === "explain" ? "talk" : action },
            null,
            action,
          );
          render.render(world, camera);
          ctx.drawImage(render.domElement, i * 180, 0);
          ctx.fillStyle = "#f3eadb";
          ctx.font = "14px Microsoft YaHei";
          ctx.textAlign = "center";
          ctx.fillText(label, i * 180 + 90, 382);
        });
        frames.push(stage.toDataURL("image/jpeg", 0.92).split(",")[1]);
      }
      return frames;
    };
    return {
      output,
      portraits,
      board: poseFor(
        {
          action: "typing",
          posture: "standing",
          activity: { location: "board_1" },
        },
        false,
      ),
      seat: poseFor({ action: "typing", posture: "seated" }, false),
    };
  }, process.argv.includes("--bake-portraits"));
  if (Object.keys(result.portraits).length) {
    const dir = "frontend/public/assets/wardrobe";
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, base64] of Object.entries(result.portraits))
      fs.writeFileSync(dir + "/" + name, Buffer.from(base64, "base64"));
  }
  assert.equal(result.board, "board");
  assert.equal(result.seat, "typing");
  for (const s of result.output) {
    assert(
      s.minHead > 1.34 &&
        s.palmTravel > 0.025 &&
        s.triangles > 40 &&
        s.draws > 5,
      JSON.stringify(s),
    );
  }
  await page.screenshot({ path: "docs/qa/character-wardrobe.png" });
  console.table(result.output);
  if (process.argv.includes("--video")) {
    const frames = await page.evaluate(() => window.sampleCast());
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-y",
        "-f",
        "image2pipe",
        "-framerate",
        "24",
        "-vcodec",
        "mjpeg",
        "-i",
        "pipe:0",
        "-c:v",
        "libvpx-vp9",
        "-crf",
        "24",
        "-b:v",
        "0",
        "-pix_fmt",
        "yuv420p",
        "docs/qa/character-motion.webm",
      ],
      {
        input: Buffer.concat(
          frames.map((frame) => Buffer.from(frame, "base64")),
        ),
      },
    );
  }
} finally {
  await browser.close();
}
