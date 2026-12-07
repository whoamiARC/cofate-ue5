import * as THREE from "three";

type Leg = {
  hip: THREE.Object3D;
  knee: THREE.Object3D;
  ankle: THREE.Object3D;
  foot: THREE.Object3D;
  planted: THREE.Vector3 | null;
  released: boolean;
  saved: boolean;
  hipRotation: THREE.Quaternion;
  kneeRotation: THREE.Quaternion;
  footPosition: THREE.Vector3;
};

/** The authored CC0 rig has separate foot controls and a two-joint leg chain. */
export class FootContact {
  private legs: Leg[] = [];
  private hip = new THREE.Vector3();
  private knee = new THREE.Vector3();
  private ankle = new THREE.Vector3();
  private foot = new THREE.Vector3();
  private target = new THREE.Vector3();
  private axis = new THREE.Vector3();
  private bend = new THREE.Vector3();
  private goalKnee = new THREE.Vector3();
  private origin = new THREE.Vector3();
  private oldDirection = new THREE.Vector3();
  private newDirection = new THREE.Vector3();
  private rotation = new THREE.Quaternion();
  private parentRotation = new THREE.Quaternion();

  constructor(model: THREE.Object3D) {
    for (const side of ["L", "R"]) {
      const hip = model.getObjectByName("UpperLeg" + side);
      const knee = model.getObjectByName("LowerLeg" + side);
      const ankle = model.getObjectByName("LowerLeg" + side + "_end");
      const foot = model.getObjectByName("Foot" + side);
      if (hip && knee && ankle && foot)
        this.legs.push({
          hip,
          knee,
          ankle,
          foot,
          planted: null,
          released: false,
          saved: false,
          hipRotation: new THREE.Quaternion(),
          kneeRotation: new THREE.Quaternion(),
          footPosition: new THREE.Vector3(),
        });
    }
  }

  private aim(joint: THREE.Object3D, tip: THREE.Vector3, point: THREE.Vector3) {
    joint.getWorldPosition(this.origin);
    this.oldDirection.subVectors(tip, this.origin).normalize();
    this.newDirection.subVectors(point, this.origin).normalize();
    this.rotation.setFromUnitVectors(this.oldDirection, this.newDirection);
    joint.getWorldQuaternion(this.parentRotation);
    this.rotation.multiply(this.parentRotation);
    joint.parent!.getWorldQuaternion(this.parentRotation);
    joint.quaternion
      .copy(this.parentRotation.invert().multiply(this.rotation))
      .normalize();
    joint.updateWorldMatrix(false, true);
  }

  restore() {
    for (const leg of this.legs)
      if (leg.saved) {
        leg.hip.quaternion.copy(leg.hipRotation);
        leg.knee.quaternion.copy(leg.kneeRotation);
        leg.foot.position.copy(leg.footPosition);
        leg.saved = false;
      }
  }

  /** Run after AnimationMixer and body layers. Release the constraint during fast seeks. */
  update(
    walking: boolean,
    floorY = 0,
    seatedContact = 0,
    shift?: THREE.Vector3,
    stagger = 0,
    heading = 0,
  ) {
    for (const leg of this.legs) {
      leg.foot.getWorldPosition(this.foot);
      if (seatedContact > 0.01 || shift) {
        if (!leg.planted) leg.planted = new THREE.Vector3();
        leg.planted.copy(this.foot);
        if (shift) leg.planted.sub(shift);
        const step = stagger * seatedContact * (leg === this.legs[0] ? 1 : -1);
        leg.planted.x += Math.sin(heading) * step;
        leg.planted.z += Math.cos(heading) * step;
        leg.planted.y = THREE.MathUtils.lerp(
          this.foot.y,
          floorY + 0.019,
          seatedContact,
        );
        leg.released = false;
      } else if (!walking || this.foot.y - floorY > 0.06) {
        leg.planted = null;
        leg.released = false;
        continue;
      }
      if (leg.released) continue;
      if (!leg.planted) {
        if (this.foot.y - floorY < 0.034) leg.planted = this.foot.clone();
        continue;
      }
      if (!seatedContact && this.foot.distanceTo(leg.planted) > 0.17) {
        leg.released = true;
        leg.planted = null;
        continue;
      }
      leg.hip.getWorldPosition(this.hip);
      leg.knee.getWorldPosition(this.knee);
      leg.ankle.getWorldPosition(this.ankle);
      this.target.copy(leg.planted).sub(this.foot).add(this.ankle);
      const thigh = this.hip.distanceTo(this.knee),
        shin = this.knee.distanceTo(this.ankle);
      this.axis.subVectors(this.target, this.hip);
      const span = this.axis.length();
      if (span < 1e-5 || span > thigh + shin + 0.002) continue;
      this.axis.normalize();
      this.bend.subVectors(this.knee, this.hip);
      this.bend.addScaledVector(this.axis, -this.bend.dot(this.axis));
      if (this.bend.lengthSq() < 1e-8) continue;
      this.bend.normalize();
      const along = (thigh * thigh - shin * shin + span * span) / (2 * span);
      const away = Math.sqrt(Math.max(0, thigh * thigh - along * along));
      this.goalKnee
        .copy(this.hip)
        .addScaledVector(this.axis, along)
        .addScaledVector(this.bend, away);
      leg.saved = true;
      leg.hipRotation.copy(leg.hip.quaternion);
      leg.kneeRotation.copy(leg.knee.quaternion);
      leg.footPosition.copy(leg.foot.position);
      this.aim(leg.hip, this.knee, this.goalKnee);
      leg.ankle.getWorldPosition(this.ankle);
      this.aim(leg.knee, this.ankle, this.target);
      leg.foot.position.copy(
        leg.foot.parent!.worldToLocal(this.foot.copy(leg.planted)),
      );
    }
  }
}
