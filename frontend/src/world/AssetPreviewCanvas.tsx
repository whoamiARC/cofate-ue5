import { Component, Suspense, useEffect, useMemo, type ReactNode } from "react";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { Bounds, OrbitControls } from "@react-three/drei";
import { AnimationMixer } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { outfitFor } from "./wardrobe";
import { dress } from "./wardrobeMesh";
import type { CatalogScene, CatalogCharacter } from "./assetRegistry";
import { performanceClips } from "./performance";

type Entry = CatalogScene | CatalogCharacter;

function PreviewModel({ asset }: { asset: Entry }) {
  const gltf = useLoader(GLTFLoader, asset.model);
  const model = useMemo(() => {
    const m = clone(gltf.scene);
    if ("role" in asset) dress(m, outfitFor(asset), asset);
    return m;
  }, [gltf, asset]);
  const mixer = useMemo(() => new AnimationMixer(model), [model]);
  useEffect(() => {
    const clip =
      "role" in asset
        ? performanceClips(gltf.animations).get("relaxed")
        : undefined;
    if (clip) mixer.clipAction(clip).play();
    return () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
    };
  }, [mixer, model, gltf]);
  useFrame((_, dt) => mixer.update(Math.min(dt, 0.1)));
  return <primitive object={model} dispose={null} />;
}
class PreviewError extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p role="alert">三维预览加载失败，请关闭后重新打开。</p>
    ) : (
      this.props.children
    );
  }
}

export default function AssetPreviewCanvas({ asset }: { asset: Entry }) {
  return (
    <PreviewError>
      <Canvas camera={{ position: [6, 4, 8], fov: 36 }} dpr={[1, 1.5]}>
        <color attach="background" args={["#233236"]} />
        <hemisphereLight
          intensity={2}
          color="#ffefdb"
          groundColor="#adc6ca"
        />
        <directionalLight position={[4, 7, 4]} intensity={2.8} />
        <Suspense fallback={null}>
          <Bounds fit clip observe margin={1.2}>
            <PreviewModel asset={asset} />
          </Bounds>
        </Suspense>
        <OrbitControls makeDefault enableDamping />
      </Canvas>
    </PreviewError>
  );
}
