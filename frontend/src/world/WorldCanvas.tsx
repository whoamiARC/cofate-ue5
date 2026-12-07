import { SimulationClock } from "./clock";
import { FootContact } from "./footContact";
import {
  SeatContact,
  seatFor,
  type SeatMap,
  type SeatSpec,
} from "./seatContact";
import { outfitFor, type Outfit } from "./wardrobe";
import { dress } from "./wardrobeMesh";
import {
  performanceClips,
  poseFor,
  seatedPose,
  individualPhase,
} from "./performance";
import { MotionLayers, KeyboardContact } from "./motion";
import { speechExpression, speechRhythm, speechTimeAt } from "./speechTiming";
import type { LiveLine } from "./useLiveDialogue";
import {
  Component,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ComponentRef, ReactNode } from "react";
import { Canvas, useFrame, useLoader, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { Agent, ConstructionLand, DialoguePair, Runtime, ScenePlan, WorldEvent } from "./types";
import { GeneratedScene } from "./GeneratedScene";
import { SceneLoading } from "./SceneLoading";
import { placeSpeechBubbles, SpeechButtons, type HeadPoint } from "./speechBubbles";
import { CityLighting, detailCityMaterials } from "./cityLighting";
import { MobileCityScene, useMobileCityPixelRatio, type CityQuality } from "./MobileCityScene";
import { CityStreetSurfaces, StreetTextureFallback } from "./CityStreetSurfaces";

type Anchors = Map<string, THREE.Object3D>;
type Labels = Map<string, HTMLButtonElement>;
type Links = Map<string, SVGPathElement>;
const noEvents: WorldEvent[] = [];
const contactGeometry = new THREE.PlaneGeometry(1.45, 1.15);
const contactMaterial = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: "varying vec2 localUV; void main() { localUV = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: "varying vec2 localUV; void main() { float opacity = pow(max(0.0, 1.0 - length(localUV - .5) * 2.0), 2.25) * .47; gl_FragColor = vec4(.052, .043, .036, opacity); }",
});

const dormitoryModel = "/assets/dormitory.glb";
const characterPath = (index: number, path?: string) =>
  path || "/assets/resident-" + index + ".glb";

function residentMotion(agent: Agent, simulationSeconds: number, paused: boolean) {
  const trail = agent.motion_preview?.length ? agent.motion_preview : agent.motion_history;
  if (paused || !agent.travel || !trail?.length) {
    return { x: agent.position[0], z: agent.position[1], yaw: agent.heading, speed: 0 };
  }
  // Follow the worker's collision-checked path.
  const index = trail.findIndex((point) => point[0] > simulationSeconds);
  const [start, x, z] = trail[index < 0 ? trail.length - 1 : Math.max(0, index - 1)];
  if (index <= 0) return { x, z, yaw: agent.heading, speed: 0 };
  const [end, nextX, nextZ] = trail[index];
  const dx = nextX - x, dz = nextZ - z;
  const ratio = (simulationSeconds - start) / (end - start);
  const speed = Math.hypot(dx, dz) / (end - start);
  return { x: x + ratio * dx, z: z + ratio * dz, yaw: speed > 0.025 ? Math.atan2(dx, dz) : agent.heading, speed };
}

export function SceneRenderer({
  onReady,
  model,
  onSeats,
  onSize,
  city,
  streetDetail,
}: {
  model?: string;
  onReady: (ready: boolean) => void;
  onSeats?: (seats: SeatMap) => void;
  onSize?: (size: number) => void;
  city?: boolean;
  streetDetail?: boolean;
}) {
  const asset = useLoader(GLTFLoader, model || dormitoryModel);
  useEffect(() => {
    onSeats?.(asset.scene.userData.seats || {});
    const bounds = asset.scene.userData.bounds;
    onSize?.(
      bounds ? Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) : 10,
    );
    onReady(true);
  }, [asset, onReady, onSeats, onSize]);
  const { scene, detailed } = useMemo(() => {
    const obj = asset.scene.clone();
    obj.traverse((m) => {
      if (m instanceof THREE.Mesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    return { scene: obj, detailed: city ? Array.from(detailCityMaterials(obj)) : [] };
  }, [asset, city]);
  useEffect(() => () => detailed.forEach((material) => material.dispose()), [detailed]);
  return <>
    <primitive object={scene} />
    {streetDetail && <StreetTextureFallback><Suspense fallback={null}><CityStreetSurfaces model={scene} /></Suspense></StreetTextureFallback>}
  </>;
}
export function useCharacterAssetLoader(
  index: number,
  path?: string,
  outfit?: Outfit,
  wearer?: Agent,
) {
  const asset = useLoader(
    GLTFLoader,
    characterPath(index, path),
  );
  const model = useMemo(() => {
    const obj = clone(asset.scene);
    if (outfit) dress(obj, outfit, wearer);
    obj.traverse((m) => {
      if (m instanceof THREE.Mesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    return obj;
  }, [asset, outfit, wearer?.model, wearer?.wardrobe_variant, wearer?.outfit_color]);
  return { model, clips: asset.animations };
}
export class CharacterAnimationController {
  mixer: THREE.AnimationMixer;
  actions: Map<string, THREE.AnimationAction>;
  current?: THREE.AnimationAction;
  after = "";
  constructor(
    root: THREE.Object3D,
    clips: THREE.AnimationClip[],
    private phase = 0,
  ) {
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = new Map(
      Array.from(performanceClips(clips), ([name, clip]) => [
        name,
        this.mixer.clipAction(clip),
      ]),
    );
    this.mixer.addEventListener("finished", (e) => {
      if (e.action === this.current) this.play(this.after || "relaxed");
    });
  }
  play(name: string) {
    const action = this.actions.get(name) || this.actions.get("idle");
    if (!action) return;
    if (action !== this.current) this.current?.fadeOut(0.22);
    this.after = name === "sit_down" ? "sit" : "relaxed";
    const once = ["sit_down", "stand_up", "turn_to", "smile"].includes(name);
    action
      .reset()
      .setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    action.clampWhenFinished = once;
    if (!once && name !== "shelf_reach" && !/(drinking|eating)$/.test(name))
      action.time = this.phase * action.getClip().duration;
    this.current = (this.current ? action.fadeIn(0.22) : action).play();
  }
}
export function CharacterRenderer({
  agent,
  paused,
  clock,
  anchors,
  select,
  seats = {},
  keyboard,
  liveSpeech,
  city = false,
  contact = false,
}: {
  agent: Agent;
  paused: boolean;
  clock: SimulationClock;
  anchors: Anchors;
  select: (id: string) => void;
  seats?: SeatMap;
  keyboard?: [number, number, number];
  liveSpeech?: { current: LiveLine | null };
  city?: boolean;
  contact?: boolean;
}) {
  const { model, clips } = useCharacterAssetLoader(
    agent.appearance,
    agent.model,
    outfitFor(agent),
    agent,
  );
  const phase = useMemo(() => individualPhase(agent.id), [agent.id]);
  const controller = useMemo(
    () => new CharacterAnimationController(model, clips, phase),
    [model, clips, phase],
  );
  const feet = useMemo(() => new FootContact(model), [model]);
  const seatContact = useMemo(() => new SeatContact(model), [model]);
  const seatOffset = useRef<THREE.Group>(null!);
  const lastSeat = useRef<Pick<SeatSpec, "seat" | "heading"> | undefined>(
    undefined,
  );
  const stance = useRef(0);
  const footShift = useMemo(() => new THREE.Vector3(), []);
  const idleTime = useRef(phase * 31);
  const reading = useRef({ key: "", time: 0 });
  const rhythm = useRef<{ key: string; value: ReturnType<typeof speechRhythm> } | undefined>(undefined);
  const atSeat = seatFor(agent, seats);
  const layers = useMemo(() => new MotionLayers(model, phase), [model, phase]);
  const hands = useMemo(() => new KeyboardContact(model), [model]);
  const group = useRef<THREE.Group>(null!);
  const groundContact = useRef<THREE.Mesh>(null);
  const initial = useRef<[number, number, number]>([
    agent.position[0],
    0,
    agent.position[1],
  ]);
  const fallback = useRef<THREE.Object3D>(null!);
  useEffect(() => {
    lastPose.current = "";
    displayedSnapshot.current = "";
    const head = model.getObjectByName("Head") || fallback.current;
    anchors.set(agent.id, head);
    return () => {
      if (anchors.get(agent.id) === head) anchors.delete(agent.id);
      controller.mixer.stopAllAction();
      controller.mixer.uncacheRoot(model);
    };
  }, [model, anchors, controller, agent.id]);
  const strideSpeed = useRef(0);
  const lastPose = useRef("");
  const gaze = useMemo(() => new THREE.Vector3(), []);
  const eyeOrigin = useMemo(() => new THREE.Vector3(), []);
  const displayedSnapshot = useRef("");
  useFrame(({ camera }, delta) => {
    const snapshotKey = [
      paused,
      agent.pose_phase,
      agent.action_id,
      agent.action,
      agent.position[0],
      agent.position[1],
      agent.posture,
      agent.heading,
      atSeat?.seat.join(","),
    ].join("|");
    if (paused && displayedSnapshot.current === snapshotKey) return;
    const dt = Math.min(delta, 0.08);
    const obj = group.current;
    const voice = liveSpeech?.current?.actor === agent.id ? liveSpeech.current : null;
    const line = voice?.text ?? agent.speech ?? "";
    const duration = voice?.duration ?? agent.speech_duration;
    const key = `${voice?.id || agent.action_id}:${line}:${duration}`;
    if (rhythm.current?.key !== key) rhythm.current = { key, value: speechRhythm(line, duration) };
    const elapsed = voice?.boundary
      ? speechTimeAt(rhythm.current.value, voice.boundary.character) + (performance.now() - voice.boundary.at) / 1000
      : voice?.startedAt != null
      ? (performance.now() - voice.startedAt) / 1000
      : (clock.now() - Date.parse(agent.speaker_time || "")) / 1000;
    const talking = !paused && !!line && elapsed >= 0 && elapsed < rhythm.current.value.duration;
    const expression = talking ? speechExpression(rhythm.current.value, elapsed) : undefined;
    const { x, z, speed, yaw: heading } = residentMotion(agent, clock.now() / 1000, paused);
    let yaw = heading;
    const correction = Math.hypot(x - obj.position.x, z - obj.position.z);
    if (paused || !lastPose.current || correction > 0.35) {
      obj.position.set(x, obj.position.y, z);
    } else {
      obj.position.x = THREE.MathUtils.damp(obj.position.x, x, 25, dt);
      obj.position.z = THREE.MathUtils.damp(obj.position.z, z, 25, dt);
    }
    strideSpeed.current = paused ? 0 : THREE.MathUtils.damp(strideSpeed.current, speed, 12, dt);
    const walking = !!agent.travel && strideSpeed.current > 0.17,
      basePose = agent.travel && !walking ? "relaxed" : poseFor(agent, walking, talking);
    // Quiet periods and gestures have separate durations so residents can
    // finish a thought, lower their hands and look around between gestures.
    if (!paused) idleTime.current += delta;
    const cycle =
      (paused && agent.pose_phase != null
        ? agent.pose_phase + phase * 31
        : idleTime.current) % (23 + phase * 8);
    let pose = basePose;
    if (basePose === "seated_rest" && cycle < 13) pose = "seated_ease";
    if (
      basePose === "standing_reading" &&
      agent.activity?.location?.startsWith("bookshelf")
    ) {
      const key = agent.action_id + agent.activity.location;
      if (reading.current.key !== key) reading.current = { key, time: 0 };
      if (!paused && (reading.current.time += dt) < 3.5)
        pose = "shelf_reach";
    } else reading.current.key = "";
    if (basePose === "relaxed" && cycle >= 10 && cycle < 15.2)
      pose = "adjust_sleeve";
    if (basePose === "consider" && cycle < 15) pose = "relaxed";
    if (
      atSeat &&
      seatedPose(pose) &&
      !paused &&
      lastPose.current &&
      !seatedPose(lastPose.current)
    ) {
      yaw = atSeat.heading;
      const turn = Math.atan2(
        Math.sin(yaw - obj.rotation.y),
        Math.cos(yaw - obj.rotation.y),
      );
      if (Math.abs(turn) > 0.22) pose = "walk";
    }
    const seated = seatedPose(pose);
    const firstPose = !lastPose.current;
    if (lastPose.current !== pose) {
      const previousSeated = seatedPose(lastPose.current);
      lastPose.current = pose;
      if (paused || firstPose) controller.play(pose);
      else if (
        controller.current?.isRunning() &&
        ((controller.current === controller.actions.get("stand_up") &&
          !seated) ||
          (controller.current === controller.actions.get("sit_down") && seated))
      )
        controller.after = pose;
      else if (!walking && seated && !previousSeated && pose !== "sit_down") {
        controller.play("sit_down");
        controller.after = pose;
      } else if (!seated && previousSeated) {
        controller.play("stand_up");
        controller.after = pose;
      } else controller.play(pose);
    }
    const rising =
      controller.current === controller.actions.get("stand_up") &&
      controller.current?.isRunning();
    if (seated && atSeat) lastSeat.current = atSeat;
    const support = seated ? atSeat : rising ? lastSeat.current : undefined;
    if (support) yaw = support.heading;
    else if (
      !walking &&
      agent.posture === "standing" &&
      agent.gaze_target &&
      ["talk", "listen", "turn_to"].includes(agent.action)
    ) {
      const partner = anchors.get(agent.gaze_target);
      if (partner) {
        partner.getWorldPosition(gaze);
        if (Math.hypot(gaze.x - obj.position.x, gaze.z - obj.position.z) > 0.15)
          yaw = Math.atan2(gaze.x - obj.position.x, gaze.z - obj.position.z);
      }
    }
    obj.rotation.y +=
      Math.atan2(
        Math.sin(yaw - obj.rotation.y),
        Math.cos(yaw - obj.rotation.y),
      ) * Math.min(1, dt * 6);
    const bed = !walking && agent.posture === "reclined" ? agent.bed : undefined;
    if (bed) {
      obj.position.x = paused ? bed[0] : THREE.MathUtils.damp(obj.position.x, bed[0], 9, dt);
      obj.position.z = paused ? bed[2] : THREE.MathUtils.damp(obj.position.z, bed[2], 9, dt);
    }
    const height =
      !walking && ["lying", "sleeping"].includes(pose)
        ? (bed?.[1] ?? agent.height ?? 0.66)
        : 0;
    obj.position.y = paused
      ? height
      : THREE.MathUtils.damp(obj.position.y, height, 5, dt);
    if (groundContact.current) groundContact.current.position.y = 0.056 - obj.position.y;
    if (paused || firstPose) obj.rotation.y = yaw;
    if (city && obj.position.distanceToSquared(camera.position) > 135 ** 2) return;
    displayedSnapshot.current = snapshotKey;
    const motionDt = paused ? 0.22 : dt;
    feet.restore();
    hands.restore();
    controller.actions.get("walk")?.setEffectiveTimeScale(
      THREE.MathUtils.clamp(strideSpeed.current / 1.35, 0.65, 1.55),
    );
    controller.mixer.update(motionDt);
    if (paused && agent.pose_phase != null && controller.current) {
      const c = controller.current;
      c.time = agent.pose_phase % Math.max(c.getClip().duration, 0.001);
      controller.mixer.update(0);
    }
    const other = agent.gaze_target && anchors.get(agent.gaze_target);
    const head = anchors.get(agent.id);
    if (other && head) {
      other.getWorldPosition(gaze);
      head.getWorldPosition(eyeOrigin);
      obj.worldToLocal(gaze).sub(obj.worldToLocal(eyeOrigin));
    } else if (keyboard && head && pose === "typing") {
      gaze.fromArray(keyboard);
      gaze.y += 0.16;
      head.getWorldPosition(eyeOrigin);
      obj.worldToLocal(gaze).sub(obj.worldToLocal(eyeOrigin));
    }
    layers.update(
      motionDt,
      agent,
      head && (other || (keyboard && pose === "typing")) ? gaze : null,
      pose,
      controller.current?.time,
      expression,
    );
    const contact = seatContact.apply(seatOffset.current, support);
    const standing =
      !support &&
      !walking &&
      !agent.travel &&
      !seated &&
      !["lying", "sleeping"].includes(pose);
    const t = idleTime.current;
    stance.current = THREE.MathUtils.damp(
      stance.current,
      standing
        ? 0.038 * Math.tanh(2.6 * Math.sin(t * 0.62 + Math.sin(t * 0.27)))
        : 0,
      4,
      motionDt,
    );
    footShift.set(0, 0, 0);
    if (standing) {
      seatOffset.current.position.x += stance.current;
      footShift
        .set(stance.current, 0, 0)
        .applyAxisAngle(THREE.Object3D.DEFAULT_UP, obj.rotation.y);
    }
    const stagger = support ? Math.sin(t * 0.23 + phase * 4) * 0.065 : 0;
    feet.update(
      pose === "walk" && !paused,
      0,
      contact,
      standing ? footShift : undefined,
      stagger,
      obj.rotation.y,
    );
    hands.update(keyboard, obj.rotation.y, pose === "typing" ? contact : 0, controller.current?.time || 0);
  }, -0.25);
  return (
    <group
      ref={group}
      name={agent.id}
      position={initial.current}
      onClick={(e) => {
        e.stopPropagation();
        select(agent.id);
      }}
    >
      <group ref={seatOffset}>
        <primitive object={model} dispose={null} />
      </group>
      {contact && <mesh ref={groundContact} geometry={contactGeometry} material={contactMaterial}
        rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.056, 0]} dispose={null} />}
      <object3D ref={fallback} position={[0, 1.75, 0]} />
    </group>
  );
}

const distantGeometry = new THREE.SphereGeometry(0.24, 6, 4);
const distantMaterial = new THREE.MeshBasicMaterial({ color: "#287056" });

function DistantResident({ agent, anchors, paused, clock, select }: {
  agent: Agent;
  anchors: Anchors;
  paused: boolean;
  clock: SimulationClock;
  select: (id: string) => void;
}) {
  const group = useRef<THREE.Group>(null!);
  const marker = useRef<THREE.Mesh>(null!);
  useEffect(() => {
    const head = marker.current;
    anchors.set(agent.id, head);
    return () => { if (anchors.get(agent.id) === head) anchors.delete(agent.id); };
  }, [agent.id, anchors]);
  useFrame(() => {
    const { x, z } = residentMotion(agent, clock.now() / 1000, paused);
    group.current.position.set(x, 0, z);
  }, -0.25);
  const height = agent.posture === "seated" ? 1.23 : agent.posture === "reclined" ? 0.84 : 1.67;
  return <group ref={group} position={[agent.position[0], 0, agent.position[1]]}>
    <mesh ref={marker} geometry={distantGeometry} material={distantMaterial} dispose={null} position={[0, height, 0]}
      onClick={(event) => { event.stopPropagation(); select(agent.id); }} />
  </group>;
}

function MobileResidents({ agents, anchors, paused, clock, select, seats, objects, liveSpeech, followId, streetDetail, framed }: {
  agents: Agent[];
  anchors: Anchors;
  paused: boolean;
  clock: SimulationClock;
  select: (id: string) => void;
  seats: SeatMap;
  objects?: Runtime["state"]["objects"];
  liveSpeech?: { current: LiveLine | null };
  followId?: string;
  streetDetail: boolean;
  framed: boolean;
}) {
  const [nearby, setNearby] = useState(new Set<string>());
  const last = useRef({ time: -Infinity, followId });
  useFrame(({ camera, clock: renderClock }) => {
    if (!framed) return;
    const now = renderClock.elapsedTime;
    if (now - last.current.time < 0.18 && last.current.followId === followId) return;
    last.current = { time: now, followId };
    const next = new Set(agents.map((agent) => ({
      id: agent.id,
      distance: (camera.position.x - agent.position[0]) ** 2 + camera.position.y ** 2 +
        (camera.position.z - agent.position[1]) ** 2,
    })).filter(({ id, distance }) => id === followId || distance < (nearby.has(id) ? 48 : 36) ** 2)
      .sort((a, b) => (a.id === followId ? -1 : b.id === followId ? 1 : a.distance - b.distance))
      .slice(0, 6).map(({ id }) => id));
    if (nearby.size !== next.size || [...next].some((id) => !nearby.has(id))) setNearby(next);
  });
  return agents.map((agent) => {
    const marker = <DistantResident key={agent.id} agent={agent} anchors={anchors} paused={paused} clock={clock} select={select} />;
    if (!framed || !nearby.has(agent.id)) return marker;
    return <Suspense key={agent.id} fallback={marker}>
      <CharacterRenderer agent={agent} anchors={anchors} paused={paused} clock={clock} select={select}
        seats={seats} keyboard={objects?.[agent.activity?.location || ""]?.keyboard} liveSpeech={liveSpeech} city contact={streetDetail} />
    </Suspense>;
  });
}

const point = new THREE.Vector3();
function SpeechBubbleLayer({
  anchors,
  labels,
  links,
  compact = false,
}: {
  anchors: Anchors;
  labels: Labels;
  links: Links;
  compact?: boolean;
}) {
  const projectedBody = useMemo(() => new THREE.Vector3(), []);
  const previous = useRef(-Infinity);
  useFrame(({ camera, size, gl, clock }) => {
    if (compact && clock.elapsedTime - previous.current < 0.056) return;
    previous.current = clock.elapsedTime;
    const points = new Map<string, HeadPoint>();
    for (const id of labels.keys()) {
      const anchor = anchors.get(id);
      if (!anchor) continue;
      anchor.getWorldPosition(point);
      projectedBody.copy(point);
      projectedBody.y -= 1.08;
      projectedBody.project(camera);
      point.y += 0.04;
      point.project(camera);
      if (Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 1) {
        const x = (point.x + 1) * size.width / 2;
        const y = (1 - point.y) * size.height / 2;
        const bottom = (1 - projectedBody.y) * size.height / 2;
        points.set(id, { x, y, bottom, radius: THREE.MathUtils.clamp((bottom - y) * 0.28, 4, 95) });
      }
    }
    placeSpeechBubbles(labels, points, { x: 0, y: 0, width: size.width, height: size.height }, links);
    gl.domElement.dataset.residents = String(anchors.size);
  }, 0);
  return null;
}
function Lighting({ clock, range = 8, shadowSize }: { clock: SimulationClock; range?: number; shadowSize: number }) {
  const sun = useRef<THREE.DirectionalLight>(null!);
  useFrame(() => {
    const hour = (clock.now() / 3600000 + 8) % 24,
      daylight = Math.max(0, Math.sin(((hour - 6) * Math.PI) / 12));
    const cloud = 0.92 + 0.08 * Math.sin(clock.now() / 14400000);
    sun.current.intensity = (1.25 + 1.75 * daylight) * cloud;
    sun.current.position.x = 4 * Math.sin(((hour - 12) * Math.PI) / 12);
  });
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl),
      room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    scene.environment = target.texture;
    scene.environmentIntensity = 0.5;
    return () => {
      scene.environment = null;
      target.dispose();
      pmrem.dispose();
      room.dispose();
    };
  }, [gl, scene]);
  return (
    <>
      <hemisphereLight args={["#f0f4ff", "#9e8065", 1.1]} />
      <directionalLight
        ref={sun}
        position={[1, 8, -2]}
        color="#ffdfaf"
        intensity={3}
        castShadow
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-camera-left={-range}
        shadow-camera-right={range}
        shadow-camera-top={range}
        shadow-camera-bottom={-range}
        shadow-normalBias={0.025}
      />
      <directionalLight position={[4, 4, 6]} color="#cbdcf5" intensity={1} />
    </>
  );
}
class CanvasError extends Component<
  { children: ReactNode },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <p role="alert">
        三维资源或 WebGL 加载失败，请检查浏览器硬件加速后刷新。
      </p>
    ) : (
      this.props.children
    );
  }
}
function CameraRig({ reset, span, mode, view, focus, city, followed, anchors, walls, onNearChange }: {
  reset: number; span: number; mode: "orbit" | "pan"; view: "overview" | "top" | "street";
  focus?: { point: [number, number]; span: number };
  city: boolean;
  followed?: Agent;
  anchors: Anchors;
  walls: THREE.Box3[];
  onNearChange: (near: boolean) => void;
}) {
  const { camera, gl, size } = useThree();
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const framing = useRef("");
  const followedPoint = useMemo(() => new THREE.Vector3(), []);
  const translation = useMemo(() => new THREE.Vector3(), []);
  const ray = useMemo(() => new THREE.Ray(), []);
  const hit = useMemo(() => new THREE.Vector3(), []);
  const followKey = useRef("");
  const wasNear = useRef(false);
  useLayoutEffect(() => {
    const orbit = controls.current;
    const key = `${reset}:${span}:${view}`;
    if (!orbit || followed || !size.width || !size.height || framing.current === key) return;
    framing.current = key;
    const aspect = size.width / size.height;
    const factor = ((focus?.span ?? span) / 10) * Math.max(1, 1.25 / aspect);
    const [x, z] = focus?.point ?? [0, 0];
    orbit.target.set(x, city ? (focus ? 1.15 : 3) : 0.6, z);
    if (view === "top") camera.position.set(x, 13.4 * factor, z + 0.65 * factor);
    else if (view === "street") camera.position.set(x + 0.85, 3.4, z + 19);
    else if (city) camera.position.set(x + 5.2 * factor, 7.0 * factor, z + 9.6 * factor);
    else camera.position.set(x + 9 * factor, 8 * factor, z + 12 * factor);
    orbit.update();
  }, [camera, reset, span, view, focus, city, followed, size.width, size.height]);
  useFrame((_, delta) => {
    const orbit = controls.current;
    if (!orbit) return;
    if (city && span > 100) {
      const near = camera.position.distanceToSquared(orbit.target) < (wasNear.current ? 62 : 45) ** 2;
      if (near !== wasNear.current) {
        wasNear.current = near;
        onNearChange(near);
      }
    }
    if (!followed) { followKey.current = ""; return; }
    const head = anchors.get(followed.id);
    if (head) head.getWorldPosition(followedPoint);
    else followedPoint.set(followed.position[0], 1.65, followed.position[1]);
    followedPoint.y = Math.max(0.55, followedPoint.y - 0.43);
    const key = followed.id + ":" + reset;
    if (followKey.current !== key) {
      followKey.current = key;
      orbit.target.copy(followedPoint);
      const radius = size.width < size.height ? 4.5 : 3.8;
      const initial = followed.heading + 0.65;
      for (let turn = 0; turn < 8; turn++) {
        const angle = initial + turn * Math.PI / 4;
        translation.set(Math.sin(angle) * radius, 1.25, Math.cos(angle) * radius);
        camera.position.copy(followedPoint).add(translation);
        ray.set(followedPoint, translation.normalize());
        if (!walls.some((wall) => ray.intersectBox(wall, hit) && hit.distanceToSquared(followedPoint) < radius ** 2 + 1.56)) break;
      }
    } else {
      translation.subVectors(followedPoint, orbit.target).multiplyScalar(1 - Math.exp(-10 * Math.min(delta, 0.1)));
      orbit.target.add(translation);
      camera.position.add(translation);
    }
    translation.subVectors(camera.position, orbit.target);
    let distance = translation.length();
    ray.set(orbit.target, translation.normalize());
    for (const wall of walls) {
      if (ray.intersectBox(wall, hit)) distance = Math.min(distance, Math.max(0.65, hit.distanceTo(orbit.target) - 0.35));
    }
    camera.position.copy(orbit.target).addScaledVector(translation, distance);
    orbit.update();
  });
  useEffect(() => {
    const orbit = controls.current;
    if (!orbit) return;
    orbit.listenToKeyEvents(gl.domElement);
    return () => orbit.stopListenToKeyEvents();
  }, [gl]);
  return (
    <OrbitControls
      ref={controls}
      domElement={gl.domElement}
      makeDefault
      enableDamping
      dampingFactor={0.15}
      screenSpacePanning
      enablePan={!followed}
      panSpeed={1.1}
      rotateSpeed={0.7}
      minDistance={0.65}
      maxDistance={followed ? 12 : Math.max(45, span * 4.5)}
      maxPolarAngle={Math.PI * (city ? 0.499 : 0.53)}
      mouseButtons={{ LEFT: mode === "pan" ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
      touches={{ ONE: mode === "pan" ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
      onChange={() => {
        gl.domElement.dataset.camera = camera.position
          .toArray()
          .map((n) => n.toFixed(2))
          .join(",");
        gl.domElement.dataset.cameraTarget = controls.current?.target.toArray().map((n) => n.toFixed(2)).join(",");
      }}
    />
  );
}
export function WorldCanvas({
  agents,
  events = noEvents,
  activeDialogue,
  paused,
  clock,
  selected,
  select,
  dialog,
  sceneModel,
  scenePlan,
  sceneCover,
  objects,
  reset,
  cameraMode = "orbit",
  cameraView = "overview",
  liveSpeech,
  city = false,
  cameraFocus,
  followId,
  cityQuality = "auto",
  construction,
}: {
  agents: Agent[];
  events?: WorldEvent[];
  activeDialogue?: DialoguePair;
  paused: boolean;
  clock: SimulationClock;
  selected: string;
  select: (id: string) => void;
  dialog: (id: string) => void;
  sceneModel?: string;
  scenePlan?: ScenePlan;
  sceneCover?: string;
  objects?: Runtime["state"]["objects"];
  reset: number;
  cameraMode?: "orbit" | "pan";
  cameraView?: "overview" | "top" | "street";
  liveSpeech?: { current: LiveLine | null };
  city?: boolean;
  cameraFocus?: { point: [number, number]; span: number };
  followId?: string;
  cityQuality?: CityQuality;
  construction?: ConstructionLand;
}) {
  const anchors = useMemo<Anchors>(() => new Map(), []),
    labels = useMemo<Labels>(() => new Map(), []),
    links = useMemo<Links>(() => new Map(), []);
  const followed = agents.find((actor) => actor.id === followId);
  const [ready, setReady] = useState(false);
  const [span, setSpan] = useState(10);
  const farClip = city ? 3200 : scenePlan ? Math.max(360, Math.max(scenePlan.width, scenePlan.depth) * 6) : 120;
  const [seats, setSeats] = useState<SeatMap>({});
  const [compactGraphics] = useState(() => window.matchMedia("(any-pointer: coarse), (max-width: 740px)").matches);
  const mobileCity = city && compactGraphics && sceneModel?.split("?")[0] === "/assets/v6/city/haicheng.glb";
  const stage = useRef<HTMLDivElement>(null);
  const [walls, setWalls] = useState<THREE.Box3[]>([]);
  const [cameraNear, setCameraNear] = useState(false);
  const nearCity = city && (!!followed || cameraView === "street" || cameraNear);
  const streetDetail = nearCity && cityQuality !== "smooth";
  const mobilePixelRatio = useMobileCityPixelRatio(stage, mobileCity, cityQuality, nearCity);
  const shadows = !city || (streetDetail && !compactGraphics);
  const desktopDpr: number | [number, number] = city && cityQuality === "clear"
    ? Math.min(1.8, Math.max(1.25, window.devicePixelRatio))
    : city && cityQuality === "smooth" ? 1 : [1, 1.5];
  useEffect(() => {
    if (!city || !sceneModel) return;
    const controller = new AbortController();
    void fetch(sceneModel.replace(/\.glb(?:\?.*)?$/, ".nav.json"), { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((manifest: { obstacles?: Record<string, [number, number, number, number]> } | null) => {
        if (!manifest?.obstacles) return;
        setWalls(Object.entries(manifest.obstacles).filter(([key]) => key.startsWith("building_"))
          .map(([, [x, z, maxX, maxZ]]) => new THREE.Box3(new THREE.Vector3(x, 0, z), new THREE.Vector3(maxX, 65, maxZ))));
      }).catch(() => {});
    return () => controller.abort();
  }, [city, sceneModel]);
  useEffect(() => {
    if (mobileCity) return;
    if (!scenePlan) useLoader.preload(GLTFLoader, sceneModel || dormitoryModel);
    for (const a of agents) useLoader.preload(GLTFLoader, characterPath(a.appearance, a.model));
  }, [agents, sceneModel, scenePlan, mobileCity]);
  return (
    <div className="stage" ref={stage}>
      <CanvasError>
        {!ready && <SceneLoading cover={sceneCover} />}
        <Canvas
          shadows={shadows}
          dpr={mobileCity ? mobilePixelRatio : compactGraphics ? 1 : desktopDpr}
          camera={{ position: [9, 8, 12], fov: 39, near: city ? 0.2 : 0.05, far: farClip }}
          gl={{
            antialias: !compactGraphics,
            alpha: false,
            preserveDrawingBuffer: location.search.includes("replay=1"),
          }}
          onCreated={({ gl }) => {
            gl.domElement.tabIndex = 0;
            gl.domElement.setAttribute("aria-label", "3D 场景，方向键平移视角");
          }}
        >
          <color attach="background" args={[city ? "#a0afb6" : "#192426"]} />
          {city ? <CityLighting clock={clock} close={nearCity} shadows={shadows} lightweight={mobileCity && !streetDetail} /> : <>
            <fog attach="fog" args={["#192426", Math.max(25, span * 2.4), Math.max(55, span * 4)]} />
            <Lighting clock={clock} range={scenePlan ? span * .62 : undefined} shadowSize={compactGraphics ? 1024 : 1536} />
          </>}
          <CameraRig reset={reset} span={span} mode={cameraMode} view={cameraView} focus={cameraFocus} city={city}
            followed={followed} anchors={anchors} walls={walls} onNearChange={setCameraNear} />
          <Suspense fallback={null}>
            {mobileCity ? (
              <MobileCityScene onReady={setReady} onSize={setSpan} detail={streetDetail} />
            ) : scenePlan ? (
              <GeneratedScene plan={scenePlan} onReady={setReady} onSize={setSpan} construction={construction} />
            ) : (
              <SceneRenderer
                model={sceneModel}
                city={city}
                streetDetail={streetDetail}
                onReady={setReady}
                onSeats={setSeats}
                onSize={setSpan}
              />
            )}
          </Suspense>
          {mobileCity ? <MobileResidents agents={agents} anchors={anchors} paused={paused} clock={clock}
            select={select} seats={seats} objects={objects} liveSpeech={liveSpeech} followId={followId}
            streetDetail={streetDetail} framed={ready && span > 100} /> : agents.map((a) => (
            <Suspense key={a.id} fallback={null}>
              <CharacterRenderer
                paused={paused}
                clock={clock}
                agent={a}
                seats={seats}
                keyboard={objects?.[a.activity?.location || ""]?.keyboard}
                liveSpeech={liveSpeech}
                city={city}
                anchors={anchors}
                select={select}
              />
            </Suspense>
          ))}
          {!city && !construction && <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            position={[0, -0.24, 0]}
            receiveShadow
          >
            <planeGeometry args={scenePlan ? [320, 320] : [120, 120]} />
            <meshStandardMaterial color="#283637" roughness={0.96} />
          </mesh>}
          <SpeechBubbleLayer anchors={anchors} labels={labels} links={links} compact={mobileCity} />
        </Canvas>
      </CanvasError>
      <SpeechButtons agents={agents} events={events} activeDialogue={activeDialogue} clock={clock} labels={labels} links={links} selected={selected} onDialogue={dialog} />
    </div>
  );
}
