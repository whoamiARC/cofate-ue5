import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useFrame, useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as THREE from "three";
import { CityStreetSurfaces, StreetTextureFallback } from "./CityStreetSurfaces";

const mobileModel = "/assets/v6/city/haicheng-mobile-street.glb";
export type CityQuality = "auto" | "clear" | "smooth";

export function useMobileCityPixelRatio(stage: RefObject<HTMLDivElement | null>, enabled: boolean, quality: CityQuality, near: boolean) {
  const [pixels, setPixels] = useState(0);
  useLayoutEffect(() => {
    const element = stage.current;
    if (!enabled || !element) return;
    const measure = () => {
      setPixels(element.clientWidth * element.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [stage, enabled]);
  if (!pixels) return 1;
  const max = quality === "smooth" ? 1 : quality === "clear" || near ? 1.6 : 1.12;
  const budget = quality === "smooth" ? 300_000 : quality === "clear" ? 920_000 : near ? 720_000 : 400_000;
  return Math.min(max, Math.sqrt(budget / pixels));
}

export function MobileCityScene({ onReady, onSize, detail }: {
  onReady: (ready: boolean) => void;
  onSize: (size: number) => void;
  detail: boolean;
}) {
  const asset = useLoader(GLTFLoader, mobileModel);
  const { model, materials, details } = useMemo(() => {
    const model = asset.scene.clone();
    const materials = new Map<THREE.Material, THREE.MeshLambertMaterial>();
    const details: { mesh: THREE.InstancedMesh; bounds: THREE.Box3 }[] = [];
    model.traverse((object) => {
      if (!(object instanceof THREE.InstancedMesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
      const source = object.material;
      let material = materials.get(source);
      if (!material) {
        material = new THREE.MeshLambertMaterial({ color: source.color, side: source.side });
        materials.set(source, material);
      }
      object.material = material;
      if (!object.name.startsWith("detail_")) return;
      object.computeBoundingBox();
      object.visible = false;
      if (object.boundingBox) details.push({ mesh: object, bounds: object.boundingBox });
    });
    return { model, materials, details };
  }, [asset]);
  const lastVisibilityCheck = useRef(-Infinity);
  useFrame(({ camera, clock }) => {
    const now = clock.elapsedTime;
    if (now - lastVisibilityCheck.current < 0.12) return;
    lastVisibilityCheck.current = now;
    for (const { mesh, bounds } of details) {
      mesh.visible = bounds.distanceToPoint(camera.position) < (mesh.visible ? 86 : 72);
    }
  });
  useEffect(() => {
    const bounds = asset.scene.userData.bounds as [number, number, number, number];
    onSize(Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]));
    onReady(true);
  }, [asset, onReady, onSize]);
  useEffect(() => () => materials.forEach((material) => material.dispose()), [materials]);
  return <>
    <primitive object={model} />
    {detail && <StreetTextureFallback><Suspense fallback={null}><CityStreetSurfaces model={model} mobile /></Suspense></StreetTextureFallback>}
  </>;
}
