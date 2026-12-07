import fs from "node:fs";
import assert from "node:assert/strict";
import * as THREE from "../frontend/node_modules/three/build/three.module.js";
import { GLTFLoader } from "../frontend/node_modules/three/examples/jsm/loaders/GLTFLoader.js";
import { FootContact } from "../frontend/src/world/footContact.ts";
for (let i = 0; i < 4; i++) {
  const data = fs.readFileSync("frontend/public/assets/resident-" + i + ".glb");
  const { scene, animations } = await new GLTFLoader().parseAsync(
    data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    "",
  );
  const model = new THREE.Group();
  model.add(scene);
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(animations.find((c) => c.name === "walk")).play();
  const solver = new FootContact(scene),
    sample = new THREE.Vector3();
  const foot = scene.getObjectByName("FootL"),
    ankle = scene.getObjectByName("LowerLegL_end");
  let last,
    lockedFrames = 0,
    peakCorrection = 0;
  for (let f = 0; f < 240; f++) {
    model.position.z += 1.35 / 60;
    mixer.update(1 / 60);
    const authored = foot.getWorldPosition(sample).clone();
    solver.update(true);
    const result = foot.getWorldPosition(sample).clone();
    peakCorrection = Math.max(peakCorrection, result.distanceTo(authored));
    if (last && result.y < 0.05 && result.distanceTo(last) < 0.00001)
      lockedFrames++;
    if (result.distanceTo(authored) > 0.001)
      assert(
        ankle.getWorldPosition(sample).distanceTo(result) < 0.02,
        "detached ankle",
      );
    last = result;
  }
  assert(lockedFrames > 15 && peakCorrection > 0.02);
  console.log(
    "resident",
    i,
    "locked frames",
    lockedFrames,
    "max correction (m)",
    peakCorrection.toFixed(3),
  );
}
