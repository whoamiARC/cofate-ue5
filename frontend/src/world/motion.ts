import * as THREE from "three";

type Actor = { action: string; gesture?: string; emotion?: string; action_id: string };
type BoneLayer = {
  bone: THREE.Object3D;
  base: THREE.Quaternion;
  applied: THREE.Quaternion;
  active: boolean;
};
type Morph = {
  values: number[];
  index: number;
  name: string;
  base: number;
  last: number;
};
const rad = THREE.MathUtils.degToRad;

/** Additive eye, face and upper-body detail evaluated after the asset mixer. */
export class MotionLayers {
  private readonly joints = new Map<string, BoneLayer>();
  private readonly morphs: Morph[] = [];
  private readonly euler = new THREE.Euler(0, 0, 0, "YXZ");
  private readonly offset = new THREE.Quaternion();
  private readonly seed: number;
  private elapsed = 0;
  private yaw = 0;
  private pitch = 0;
  private smile = 0;
  private frown = 0;
  private surprise = 0;
  private eyeX = 0;
  private eyeY = 0;
  private gestureWeight = 0;
  private lean = 0;
  private tilt = 0;
  private prevGesture = "";
  private actionId = "";
  private actionTime = 0;
  private speechJaw = 0;
  private emphasis = 0;

  constructor(root: THREE.Object3D, phase?: number) {
    for (const name of [
      "Head",
      "Neck",
      "Torso",
      "Abdomen",
      "ShoulderL",
      "ShoulderR",
      "LowerArmL",
      "LowerArmR",
      "PalmL",
      "PalmR",
      "FingersL",
      "FingersR",
    ]) {
      const bone = root.getObjectByName(name);
      if (bone)
        this.joints.set(name, {
          bone,
          base: bone.quaternion.clone(),
          applied: bone.quaternion.clone(),
          active: false,
        });
    }
    root.traverse((node) => {
      if (
        !(node instanceof THREE.Mesh) ||
        !node.morphTargetInfluences ||
        !node.morphTargetDictionary
      )
        return;
      for (const name of [
        "Smile",
        "JawOpen",
        "Blink",
        "Frown",
        "Surprise",
        "LookRight",
        "LookLeft",
        "LookUp",
        "LookDown",
      ]) {
        const index = node.morphTargetDictionary[name];
        if (index !== undefined)
          this.morphs.push({
            name,
            values: node.morphTargetInfluences,
            index,
            base: 0,
            last: -1,
          });
      }
    });
    this.seed = phase ?? (parseInt(root.uuid.slice(0, 8), 16) % 10007) / 10007;
  }

  private rotate(name: string, x: number, y: number, z: number) {
    const layer = this.joints.get(name);
    if (!layer) return;
    const current = layer.bone.quaternion;
    // A joint with no mixer track still contains last frame's additive result.
    // Recover its base before layering; keyed joints start from the mixer output.
    if (!layer.active || !current.equals(layer.applied))
      layer.base.copy(current);
    this.offset.setFromEuler(this.euler.set(x, y, z, "YXZ"));
    current.copy(layer.base).multiply(this.offset);
    layer.applied.copy(current);
    layer.active = true;
  }

  update(
    dt: number,
    agent: Actor,
    localGaze: THREE.Vector3 | null,
    pose = agent.action,
    clipTime = 0,
    speech?: { jaw: number; emphasis: number },
  ): void {
    this.elapsed += Math.max(0, dt);
    dt = Math.min(Math.max(0, dt), 0.25);
    const t = this.elapsed + this.seed * 5;
    const sleep = /sleep/.test(agent.action);
    const reclined = pose === "lying" || pose === "sleeping";
    const faceTarget = !!localGaze && localGaze.lengthSq() > 0.001 && !reclined;
    const attentive = pose.includes("listen") || pose === "consider";
    if (agent.action_id !== this.actionId) {
      this.actionId = agent.action_id;
      this.actionTime = 0;
    }
    this.actionTime += dt;
    this.speechJaw = THREE.MathUtils.damp(this.speechJaw, speech?.jaw || 0, 28, dt);
    this.emphasis = THREE.MathUtils.damp(this.emphasis, speech?.emphasis || 0, 12, dt);
    const range =
      pose === "board"
        ? 0.12
        : pose === "lookout"
          ? 0.46
          : pose === "relaxed" || attentive
            ? 0.27
            : 0.055;
    const glance =
      Math.sin(t * 0.79 + this.seed * 3) * 0.62 + Math.sin(t * 1.41) * 0.38;
    const shift =
      reclined || pose === "walk"
        ? 0
        : Math.sin(t * 0.91 + this.seed * 2) * 0.04 +
          Math.sin(t * 0.41) * 0.018;
    const desiredYaw = faceTarget
      ? THREE.MathUtils.clamp(
          Math.atan2(localGaze!.x, localGaze!.z),
          -0.68,
          0.68,
        )
      : reclined
        ? 0
        : range * glance;
    const desiredPitch = faceTarget
      ? THREE.MathUtils.clamp(
          -Math.atan2(localGaze!.y, Math.hypot(localGaze!.x, localGaze!.z)),
          -0.36,
          0.38,
        )
      : attentive
        ? 0.075 + 0.055 * Math.sin(t * 2.4)
        : pose === "board"
          ? -0.09
          : Math.sin(t * 0.68) * 0.048;
    this.yaw = THREE.MathUtils.damp(this.yaw, desiredYaw * 0.76, 5.5, dt);
    this.pitch = THREE.MathUtils.damp(this.pitch, desiredPitch * 0.72, 5.5, dt);
    const h = faceTarget
      ? Math.atan2(localGaze!.x, localGaze!.z) - this.yaw
      : 0;
    const v = faceTarget
      ? Math.atan2(localGaze!.y, Math.hypot(localGaze!.x, localGaze!.z)) +
        this.pitch
      : 0;
    this.eyeX = THREE.MathUtils.damp(
      this.eyeX,
      THREE.MathUtils.clamp(h / rad(29), -1, 1),
      16,
      dt,
    );
    this.eyeY = THREE.MathUtils.damp(
      this.eyeY,
      THREE.MathUtils.clamp(v / rad(18), -1, 1),
      16,
      dt,
    );
    const gesture = agent.gesture || "";
    if (gesture !== this.prevGesture) {
      this.gestureWeight = 0;
      this.prevGesture = gesture;
    }
    this.gestureWeight = THREE.MathUtils.damp(
      this.gestureWeight,
      gesture && !reclined ? 1 : 0,
      5,
      dt,
    );
    const nod =
      attentive && /nod|点头/.test(gesture) && this.actionTime > 0.7 && this.actionTime < 1.35
        ? Math.sin(Math.PI * (this.actionTime - 0.7) / 0.65) ** 2 * rad(5) * this.gestureWeight
        : 0;
    const shrug =
      /shrug|耸肩/.test(gesture) && agent.action !== "shrugging"
        ? (0.5 + 0.5 * Math.sin(t * 3)) * rad(8) * this.gestureWeight
        : 0;
    const gesticulate =
      this.emphasis * rad(/gestur|wave|手势|挥手/.test(gesture) ? 12 : 5) * this.gestureWeight;
    const breathing =
      Math.sin(t * (sleep ? 1.15 : 1.6)) * rad(sleep ? 0.55 : 0.4);
    const drink = pose.endsWith("drinking");
    const eat = pose.endsWith("eating");
    const sip = drink ? THREE.MathUtils.smoothstep(clipTime, 0.95, 1.45) *
      (1 - THREE.MathUtils.smoothstep(clipTime, 1.85, 2.45)) : 0;
    const bite = eat ? THREE.MathUtils.smoothstep(clipTime, 1.02, 1.41) *
      (1 - THREE.MathUtils.smoothstep(clipTime, 1.58, 2.03)) : 0;
    const chew = eat && clipTime > 1.6
      ? 0.13 * Math.sin((clipTime - 1.6) * 13) ** 2 * (1 - THREE.MathUtils.smoothstep(clipTime, 2.4, 3))
      : 0;
    const ease = pose === "seated_ease";
    const lap = pose === "seated_rest";
    const lean = (this.lean = THREE.MathUtils.damp(
      this.lean,
      ease ? -0.12 : lap ? 0.12 : 0,
      3,
      dt,
    ));
    this.tilt = THREE.MathUtils.damp(this.tilt, ease ? 0.07 : 0, 3, dt);
    this.rotate(
      "Abdomen",
      breathing * 0.55 + lean,
      shift * 0.44,
      shift * 0.7 + this.tilt,
    );
    this.rotate(
      "Torso",
      breathing * 1.8 + (attentive ? 0.034 : 0) + lean * 0.38 + this.emphasis * 0.026,
      this.yaw * 0.23 + shift * 0.5,
      -shift * 0.42,
    );
    this.rotate("Neck", this.pitch * 0.3 - lean * 0.55, this.yaw * 0.34, 0);
    this.rotate(
      "Head",
      this.pitch * 0.7 + nod - sip * 0.11 + bite * 0.075 - this.emphasis * 0.042,
      this.yaw * 0.66,
      reclined ? 0 : Math.sin(0.74 * t) * rad(0.45),
    );
    this.rotate("ShoulderL", breathing * 0.55, 0, shrug + shift * 0.45);
    this.rotate("ShoulderR", -breathing * 0.32, 0, -shrug + shift * 0.34);
    this.rotate("LowerArmL", gesticulate * 0.6, 0, 0);
    this.rotate("LowerArmR", -gesticulate, 0, 0);
    const speaking = pose === "explain" || pose === "seated_explain";
    const handsFree =
      speaking ||
      pose === "consider" ||
      pose === "relaxed" ||
      pose === "board" ||
      pose === "lookout";
    const beat = Math.sin(t * 2.2 + this.seed * 2);
    this.rotate(
      "PalmR",
      handsFree ? 0.07 * beat : 0,
      speaking ? -0.21 - 0.09 * beat : 0,
      pose === "board" ? 0.11 * beat : 0,
    );
    this.rotate(
      "PalmL",
      handsFree ? 0.04 * Math.sin(t * 1.7) : 0,
      speaking ? 0.1 : 0,
      0,
    );
    this.rotate("FingersR", handsFree ? -0.11 - 0.08 * beat : 0, 0, 0);
    this.rotate("FingersL", handsFree ? -0.08 + 0.05 * beat : 0, 0, 0);
    const happy = /happy|joy|smil|高兴|开心|愉快|喜悦|欣喜|兴奋|微笑|轻松/.test(
      agent.emotion || "",
    );
    this.smile = THREE.MathUtils.damp(this.smile, happy ? 0.58 : 0, 3, dt);
    const emotion = agent.emotion || "";
    this.frown = THREE.MathUtils.damp(
      this.frown,
      /frown|angry|worried|sad|担忧|不安|焦虑|生气|愤怒|难过|不悦|皱眉|忧虑|烦躁/.test(
        emotion,
      )
        ? 0.75
        : 0,
      3,
      dt,
    );
    this.surprise = THREE.MathUtils.damp(
      this.surprise,
      /surpris|astonish|惊讶|吃惊|惊喜|诧异|意外/.test(emotion) ? 0.88 : 0,
      6,
      dt,
    );
    const phase = (t + this.seed * 1.7) % (3.5 + this.seed * 1.8);
    const blink = sleep ? 1 : Math.max(0, 1 - Math.abs(phase - 0.085) / 0.085);
    const additions: Record<string, number> = {
      Blink: blink,
      Smile: this.smile,
      JawOpen: Math.max(this.speechJaw, this.surprise * 0.46, 0.07 * sip, 0.27 * bite, chew),
      Frown: this.frown,
      Surprise: this.surprise,
      LookRight: Math.max(0, this.eyeX) * (1 - blink),
      LookLeft: Math.max(0, -this.eyeX) * (1 - blink),
      LookUp: Math.max(0, this.eyeY) * (1 - blink),
      LookDown: Math.max(0, -this.eyeY) * (1 - blink),
    };
    for (const m of this.morphs) {
      const current = m.values[m.index];
      if (Math.abs(current - m.last) > 1e-7) m.base = current;
      const addition = additions[m.name];
      m.last = Math.max(m.base, addition);
      m.values[m.index] = m.last;
    }
  }
}

/** Bring the authored typing motion onto the scene's measured keyboard. */
export class KeyboardContact {
  private arms: { upper: THREE.Object3D; lower: THREE.Object3D; palm: THREE.Object3D }[] = [];
  private saved = new Map<THREE.Object3D, THREE.Quaternion>();
  private origin = new THREE.Vector3();
  private elbow = new THREE.Vector3();
  private wrist = new THREE.Vector3();
  private target = new THREE.Vector3();
  private direction = new THREE.Vector3();
  private bend = new THREE.Vector3();
  private current = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private correction = new THREE.Quaternion();
  private parent = new THREE.Quaternion();
  private identity = new THREE.Quaternion();

  constructor(root: THREE.Object3D) {
    for (const side of ["L", "R"]) {
      const upper = root.getObjectByName("UpperArm" + side);
      const lower = root.getObjectByName("LowerArm" + side);
      const palm = root.getObjectByName("Palm" + side);
      if (upper && lower && palm) this.arms.push({ upper, lower, palm });
    }
  }

  restore() {
    for (const [bone, rotation] of this.saved) bone.quaternion.copy(rotation);
  }

  private aim(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3, point: THREE.Vector3, weight: number) {
    if (!bone.parent) return;
    const base = this.saved.get(bone) || new THREE.Quaternion();
    this.saved.set(bone, base.copy(bone.quaternion));
    bone.parent.getWorldQuaternion(this.parent).invert();
    this.current.subVectors(to, from).normalize().applyQuaternion(this.parent);
    this.desired.subVectors(point, from).normalize().applyQuaternion(this.parent);
    this.correction.setFromUnitVectors(this.current, this.desired);
    this.correction.slerp(this.identity, 1 - weight);
    bone.quaternion.premultiply(this.correction);
  }

  update(point: [number, number, number] | undefined, yaw: number, weight: number, time: number) {
    if (!point || weight < 0.01) return;
    this.arms.forEach(({ upper, lower, palm }, index) => {
      upper.getWorldPosition(this.origin);
      lower.getWorldPosition(this.elbow);
      palm.getWorldPosition(this.wrist);
      const side = index === 0 ? 1 : -1;
      this.target.set(side * (0.105 + 0.018 * Math.sin(time * 9 + side)), 0.041 + 0.012 * Math.sin(time * 15 + side), -0.055);
      this.target.applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
      this.target.x += point[0];
      this.target.y += point[1];
      this.target.z += point[2];
      this.direction.subVectors(this.target, this.origin);
      const upperLength = this.origin.distanceTo(this.elbow);
      const lowerLength = this.elbow.distanceTo(this.wrist);
      const reach = this.direction.length();
      if (reach < 0.001 || reach > upperLength + lowerLength + 0.18) return;
      this.direction.divideScalar(reach);
      const distance = THREE.MathUtils.clamp(reach, Math.abs(upperLength - lowerLength) + 0.006, upperLength + lowerLength - 0.006);
      const axisOffset = (upperLength ** 2 - lowerLength ** 2 + distance ** 2) / (2 * distance);
      this.bend.subVectors(this.elbow, this.origin);
      this.bend.addScaledVector(this.direction, -this.bend.dot(this.direction));
      if (this.bend.lengthSq() < 0.0001) return;
      this.bend.setLength(Math.sqrt(Math.max(0, upperLength ** 2 - axisOffset ** 2)));
      this.bend.add(this.origin).addScaledVector(this.direction, axisOffset);
      this.target.copy(this.origin).addScaledVector(this.direction, distance);
      const blend = weight * 0.9;
      this.aim(upper, this.origin, this.elbow, this.bend, blend);
      lower.getWorldPosition(this.elbow);
      palm.getWorldPosition(this.wrist);
      this.aim(lower, this.elbow, this.wrist, this.target, blend);
    });
  }
}
