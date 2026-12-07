import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { SimulationClock } from "./clock";

const surfaces = new Map([
  ["#53565a", "asphalt"], ["#c8bcab", "paving"], ["#c7bca9", "stone"],
  ["#ba9680", "brick"], ["#a97765", "brick"], ["#b29f8a", "stone"], ["#d5bc9e", "stone"],
  ["#6f8b99", "stone"], ["#a2aba9", "stone"], ["#c2b2a0", "stone"], ["#8d9caa", "stone"],
]);
const grain = `
  float hash21(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7))) * 43758.5453); }
  float cityGrain(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f*f*(3.0-2.0*f);
    return mix(mix(hash21(i), hash21(i+vec2(1,0)), f.x), mix(hash21(i+vec2(0,1)), hash21(i+1.0), f.x), f.y);
  }
  float joint(vec2 uv, vec2 scale, float offset, float width) {
    vec2 grid = uv * scale;
    grid.x += mod(floor(grid.y), 2.0) * offset;
    vec2 edge = min(fract(grid),1.0-fract(grid));
    return 1.0-smoothstep(width,width+.025,min(edge.x,edge.y));
  }
`;
const details: Record<string, string> = {
  asphalt: "float shade = 0.88 + 0.16 * cityGrain(uv*0.7) + 0.10 * cityGrain(uv*18.0);",
  paving: "float shade = 0.91 + 0.14 * cityGrain(uv*3.0) - 0.17 * joint(uv, vec2(1.7,3.1), .5, .033) * detail;",
  brick: "float shade = 0.89 + 0.14 * cityGrain(uv*4.0) - 0.23 * joint(uv, vec2(4.0, 10.0), .5, .04) * detail;",
  stone: "float shade = 0.91 + 0.13 * cityGrain(uv*2.0) - 0.13 * joint(uv, vec2(0.95, 1.7), 0.0, .015) * detail;",
};

export function detailCityMaterials(scene: THREE.Object3D) {
  const materials = new Map<THREE.Material, THREE.Material>();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
    const source = object.material;
    const kind = surfaces.get("#" + source.color.getHexString());
    if (!kind) return;
    let material = materials.get(source);
    if (!material) {
      material = source.clone();
      material.customProgramCacheKey = () => "haicheng-" + kind;
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = "varying vec3 cityPosition; varying vec3 cityAxis;\n" + shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vec4 cityLocal = vec4(position,1.0);
          #ifdef USE_INSTANCING
            cityLocal = instanceMatrix * cityLocal;
          #endif
          cityPosition = (modelMatrix * cityLocal).xyz;
          cityAxis = abs(normal);`,
        );
        shader.fragmentShader = "varying vec3 cityPosition; varying vec3 cityAxis;\n" + grain +
          shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
            vec2 uv = cityAxis.y > .5 ? cityPosition.xz : vec2(cityAxis.x > .5 ? cityPosition.z : cityPosition.x, cityPosition.y);
            float detail = 1.0-smoothstep(0.025,0.30,max(length(dFdx(uv)),length(dFdy(uv))));
            ${details[kind]}
            diffuseColor.rgb *= shade;`);
      };
      materials.set(source, material);
    }
    object.material = material;
  });
  return materials.values();
}

export function CityLighting({ clock, close, shadows, lightweight = false }: {
  clock: SimulationClock;
  close: boolean;
  shadows: boolean;
  lightweight?: boolean;
}) {
  const sun = useRef<THREE.DirectionalLight>(null!);
  const ambient = useRef<THREE.HemisphereLight>(null!);
  const lastLightUpdate = useRef(-Infinity);
  const { camera, gl, scene } = useThree();
  const { direction, center, target, daylight, evening } = useMemo(() => ({
    direction: new THREE.Vector3(), center: new THREE.Vector3(), target: new THREE.Object3D(),
    daylight: new THREE.Color("#fff4de"), evening: new THREE.Color("#ffcb99"),
  }), []);
  useEffect(() => {
    if (lightweight) return;
    const width = 128, height = 64;
    const pixels = new Uint8Array(width * height * 4);
    const upper = new THREE.Color("#6992b9"), horizon = new THREE.Color("#e0e5e3");
    const ground = new THREE.Color("#726b5f"), sample = new THREE.Color();
    for (let y = 0; y < height; y++) {
      const elevation = y / (height - 1) * 2 - 1;
      sample.copy(horizon).lerp(elevation >= 0 ? upper : ground, Math.pow(Math.abs(elevation), 0.62));
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        pixels.set([sample.r * 255, sample.g * 255, sample.b * 255, 255], i);
      }
    }
    const sky = new THREE.DataTexture(pixels, width, height);
    sky.needsUpdate = true;
    const generator = new THREE.PMREMGenerator(gl);
    const environment = generator.fromEquirectangular(sky);
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.42;
    return () => {
      scene.environment = null;
      sky.dispose();
      environment.dispose();
      generator.dispose();
    };
  }, [gl, scene, lightweight]);
  useFrame(({ clock: renderClock }) => {
    if (lightweight && renderClock.elapsedTime - lastLightUpdate.current < 0.25) return;
    lastLightUpdate.current = renderClock.elapsedTime;
    const hour = (clock.now() / 3600000 + 8) % 24;
    const daylightAmount = Math.max(0, Math.sin((hour - 6) * Math.PI / 12));
    if (close && !lightweight) {
      camera.getWorldDirection(direction);
      center.copy(camera.position).addScaledVector(direction, Math.min(45, camera.position.y / Math.max(0.12, -direction.y)));
      center.y = 0;
    } else center.set(0, 0, 0);
    target.position.copy(center);
    target.updateMatrixWorld();
    sun.current.position.copy(center).addScaledVector(direction.set(-0.65, 0.55 + daylightAmount * 0.55, 0.52), 72);
    sun.current.color.copy(evening).lerp(daylight, daylightAmount);
    sun.current.intensity = 0.68 + daylightAmount * 2.15;
    ambient.current.intensity = 1.02 + daylightAmount * 0.38;
  });
  return (
    <>
      <hemisphereLight ref={ambient} args={["#d8e9f8", "#8c8274", 1.25]} />
      <primitive object={target} />
      <directionalLight ref={sun} target={target} castShadow={shadows}
        shadow-mapSize-width={1536} shadow-mapSize-height={1536}
        shadow-camera-left={-34} shadow-camera-right={34}
        shadow-camera-top={34} shadow-camera-bottom={-34} shadow-camera-far={195}
        shadow-normalBias={0.045} shadow-bias={-0.00015} shadow-radius={2.2} />
      <fogExp2 attach="fog" args={["#a0afb6", close ? 0.0038 : 0.00063]} />
    </>
  );
}
