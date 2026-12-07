import fs from "node:fs";
import assert from "node:assert/strict";
import * as THREE from "../frontend/node_modules/three/build/three.module.js";
import { GLTFLoader } from "../frontend/node_modules/three/examples/jsm/loaders/GLTFLoader.js";
import { MotionLayers } from "../frontend/src/world/motion.ts";
const fresh = (f) => {
  const b = fs.readFileSync(f);
  return new GLTFLoader().parseAsync(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
    "",
  );
};
for (let i = 0; i < 4; i++) {
  const { scene, animations } = await fresh(
    "frontend/public/assets/resident-" + i + ".glb",
  );
  const mixer = new THREE.AnimationMixer(scene);
  for (const clip of animations) {
    mixer.stopAllAction();
    const a = mixer.clipAction(clip);
    a.play();
    mixer.update(clip.duration * 0.36);
    scene.updateMatrixWorld(true);
    for (const n of scene.children)
      assert(n.matrixWorld.elements.every(Number.isFinite), clip.name);
    const prop = {
      reading: "Book",
      using_phone: "Phone",
      drinking: "Bottle",
      eating: "Snack",
      tidy: "Laundry",
    }[clip.name];
    if (prop) assert(scene.getObjectByName("Held" + prop).scale.x > 0.99);
    if (["sleeping", "lying"].includes(clip.name))
      assert(
        scene.getObjectByName("Head").getWorldPosition(new THREE.Vector3()).z >
          0.56,
      );
  }
  mixer.stopAllAction();
  mixer.clipAction(animations.find((c) => c.name === "idle")).play();
  let layer = new MotionLayers(scene),
    meshList = [];
  scene.traverse((o) => {
    if (o.morphTargetDictionary) meshList.push(o);
  });
  const initialHead = scene.getObjectByName("Head").quaternion.clone();
  let angle = 0,
    smile = 0,
    blink = 0,
    gesture = 0;
  for (let j = 0; j < 400; j++) {
    mixer.update(1 / 60);
    const head = scene.getObjectByName("Head"),
      arm = scene.getObjectByName("LowerArmL"),
      ba = arm.quaternion.clone();
    layer.update(
      1 / 60,
      { action: "idle", emotion: "开心", gesture: "gesturing" },
      new THREE.Vector3(0.9, 0.1, 1),
    );
    angle = Math.max(angle, initialHead.angleTo(head.quaternion));
    gesture = Math.max(gesture, ba.angleTo(arm.quaternion));
    for (const m of meshList) {
      smile = Math.max(
        smile,
        m.morphTargetInfluences[m.morphTargetDictionary.Smile],
      );
      blink = Math.max(
        blink,
        m.morphTargetInfluences[m.morphTargetDictionary.Blink],
      );
    }
  }
  assert(
    angle > 0.3 && gesture > 0.03 && smile > 0.5 && blink > 0.85,
    JSON.stringify({ angle, gesture, smile, blink }),
  );
  const skin = meshList[0];
  const influence = (name) =>
    skin.morphTargetInfluences[skin.morphTargetDictionary[name]];
  for (const [emotion, morph, target, gaze] of [
    ["担忧", "Frown", new THREE.Vector3(-1, 0.05, 0.8), "LookLeft"],
    ["惊讶", "Surprise", new THREE.Vector3(1, 0.06, 0.8), "LookRight"],
  ]) {
    let eyePeak = 0;
    for (let frame = 0; frame < 120; frame++) {
      mixer.update(1 / 60);
      layer.update(1 / 60, { action: "idle", emotion }, target);
      eyePeak = Math.max(eyePeak, influence(gaze));
    }
    assert(
      influence(morph) > 0.65 && eyePeak > 0.3,
      `${morph} or ${gaze} not active`,
    );
  }
  console.log(
    i,
    animations.length,
    "clips, gaze/gesture/expression/blink verified",
  );
}
