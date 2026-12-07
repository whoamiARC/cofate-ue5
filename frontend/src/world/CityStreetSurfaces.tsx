import { Component, useEffect, useMemo, type ReactNode } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import * as THREE from "three";

const surfacePath = "/assets/v6/city/surfaces/";
const finish = {
  asphalt: { meters: 2, shade: 0.8, relief: 0.38, roughness: 0.91 },
  paving: { meters: 3.1, shade: 0.8, relief: 0.58, roughness: 0.84 },
  brick: { meters: 3, shade: 0.63, relief: 0.65, roughness: 0.9 },
  grass: { meters: 2, shade: 0.83, relief: 0, roughness: 0.99 },
};
type Surface = keyof typeof finish;
const urls = ["asphalt-color", "asphalt-normal", "paving-color", "paving-normal", "brick-color", "brick-normal", "grass-color"]
  .map((name) => surfacePath + name + ".webp");
const desktopSurfaces = new Map<string, Surface>([
  ["53565a", "asphalt"], ["c8bcab", "paving"], ["8d916d", "grass"], ["81986b", "grass"], ["809075", "grass"],
  ...["ba9680", "b29f8a", "a97765", "d5bc9e", "6f8b99", "a2aba9", "c2b2a0", "8d9caa"]
    .map((color): [string, Surface] => [color, "brick"]),
]);

function exteriorMaterial(source: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial, kind: Surface,
  diffuse: THREE.Texture, normal?: THREE.Texture) {
  const settings = finish[kind];
  const material = new THREE.MeshStandardMaterial({
    color: source.color, side: source.side, map: diffuse, normalMap: normal,
    normalScale: new THREE.Vector2(settings.relief, settings.relief), roughness: settings.roughness,
  });
  material.customProgramCacheKey = () => "street-photo-" + kind;
  material.onBeforeCompile = (shader) => {
    const varying = "varying vec3 coStreetPosition; varying vec3 coStreetAxis;\n";
    shader.vertexShader = varying + shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vec4 streetLocal = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        streetLocal = instanceMatrix * streetLocal;
      #endif
      coStreetPosition = (modelMatrix * streetLocal).xyz;
      coStreetAxis = abs(normal);
    `);
    shader.fragmentShader = varying + shader.fragmentShader
      .replace("#include <map_fragment>", `
        vec2 streetUV = (coStreetAxis.y > 0.5 ? coStreetPosition.xz :
          vec2(coStreetAxis.x > 0.5 ? coStreetPosition.z : coStreetPosition.x, coStreetPosition.y)) / ${settings.meters.toFixed(2)};
        vec3 streetColor = texture2D(map, streetUV).rgb;
      `)
      .replace("#include <color_fragment>", `
        #include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, streetColor, ${settings.shade.toFixed(2)});
        ${kind === "brick" ? "diffuseColor.rgb *= mix(0.71, 1.0, smoothstep(0.08, 1.35, coStreetPosition.y));" : ""}
      `)
      .replace("#include <normal_fragment_begin>", THREE.ShaderChunk.normal_fragment_begin.replaceAll("vNormalMapUv", "streetUV"))
      .replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps.replaceAll("vNormalMapUv", "streetUV"));
  };
  return material;
}

function glazedMaterial(source: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial) {
  const material = new THREE.MeshStandardMaterial({
    color: source.color, side: source.side, roughness: 0.35, metalness: 0.12,
  });
  material.customProgramCacheKey = () => "street-window-glazing";
  material.onBeforeCompile = (shader) => {
    const varying = "varying vec2 coGlassUV;\n";
    shader.vertexShader = varying + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n coGlassUV = uv;");
    shader.fragmentShader = varying + shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      vec2 edge = min(coGlassUV, 1.0 - coGlassUV);
      float inset = min(edge.x, edge.y);
      float frame = smoothstep(0.040, 0.055, inset) * smoothstep(0.010, 0.023, abs(coGlassUV.x - 0.5));
      vec3 reflected = diffuseColor.rgb * (0.62 + coGlassUV.y * 0.43)
        + vec3(0.04, 0.065, 0.105) * smoothstep(0.14, 0.92, coGlassUV.y);
      diffuseColor.rgb = mix(vec3(0.068, 0.075, 0.078) * mix(0.68, 1.0, smoothstep(0.0, 0.04, inset)), reflected, frame);
    `);
  };
  return material;
}

export class StreetTextureFallback extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

export function CityStreetSurfaces({ model, mobile }: { model: THREE.Object3D; mobile?: boolean }) {
  const textures = useLoader(THREE.TextureLoader, urls);
  const { gl } = useThree();
  const surfaces = useMemo(() => {
    const [asphalt, asphaltNormal, paving, pavingNormal, brick, brickNormal, grass] = textures;
    const maps = { asphalt: [asphalt, asphaltNormal], paving: [paving, pavingNormal], brick: [brick, brickNormal], grass: [grass] };
    for (const [map, normal] of Object.values(maps)) {
      for (const layer of [map, normal]) {
        if (!layer) continue;
        layer.wrapS = layer.wrapT = THREE.RepeatWrapping;
        layer.anisotropy = Math.min(4, gl.capabilities.getMaxAnisotropy());
        layer.colorSpace = layer === map ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        layer.needsUpdate = true;
      }
    }
    const materials = new Map<string, THREE.MeshStandardMaterial>();
    const meshes: { mesh: THREE.Mesh; before: THREE.Material; after: THREE.Material; bounds?: THREE.Box3 }[] = [];
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const source = object.material;
      if (!(source instanceof THREE.MeshStandardMaterial || source instanceof THREE.MeshLambertMaterial)) return;
      const kind = mobile ? object.name.split("_")[2] : desktopSurfaces.get(source.color.getHexString());
      if (kind !== "glass" && (!kind || !Object.hasOwn(maps, kind))) return;
      const key = kind + source.uuid;
      let material = materials.get(key);
      if (!material) {
        const [map, normal] = kind === "glass" ? [] : maps[kind as Surface];
        material = map ? exteriorMaterial(source, kind as Surface, map, normal) : glazedMaterial(source);
        materials.set(key, material);
      }
      if (mobile && object instanceof THREE.InstancedMesh && !object.boundingBox) object.computeBoundingBox();
      meshes.push({ mesh: object, before: source, after: material,
        bounds: mobile && object instanceof THREE.InstancedMesh ? object.boundingBox ?? undefined : undefined });
    });
    return { meshes, materials };
  }, [model, textures, gl, mobile]);
  useFrame(({ camera }) => {
    for (const { mesh, before, after, bounds } of surfaces.meshes) {
      mesh.material = !bounds || bounds.distanceToPoint(camera.position) <= 66 ? after : before;
    }
  });
  useEffect(() => () => {
    for (const { mesh, before } of surfaces.meshes) mesh.material = before;
    surfaces.materials.forEach((material) => material.dispose());
  }, [surfaces]);
  return null;
}
