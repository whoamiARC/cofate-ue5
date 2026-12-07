import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ConstructionBuilding, ConstructionLand } from "./types";

function Mass({ at, size, color }: {
  at: [number, number, number];
  size: [number, number, number];
  color: string;
}) {
  return <mesh position={at} castShadow receiveShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} roughness={0.86} />
  </mesh>;
}

function Building({ project, size }: { project: ConstructionBuilding; size: [number, number] }) {
  const [w, d] = size;
  const p = project.progress;
  const house = project.kind === "house" || project.kind === "meeting_hall";
  const shell = project.kind === "storehouse" ? "#9e9d87" : project.kind === "workshop" ? "#9c7a65" : "#c2b093";
  const height = project.kind === "meeting_hall" ? 4.1 : 3.15;
  const roof = useMemo(() => {
    if (!house) return null;
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2 - .25, 0);
    shape.lineTo(w / 2 + .25, 0);
    shape.lineTo(0, w * .18);
    shape.closePath();
    return shape;
  }, [house, w]);
  if (project.status !== "building" && project.status !== "completed") return null;
  const rising = Math.min(height, Math.max(0, (p - .22) / .41) * height);
  const lintel = project.kind === "storehouse" ? 3.1 : 1.55;
  return <group>
    <Mass at={[0, .15, 0]} size={[w + .3, .3, d + .3]} color="#909088" />
    {p < .24 && [-1, 1].flatMap((x) => [-1, 1].map((z) =>
      <Mass key={`${x}/${z}`} at={[x * (w / 2 - .17), .5, z * (d / 2 - .17)]} size={[.18, .82, .18]} color="#795c3d" />))}
    {rising > .05 && <>
      <Mass at={[0, .3 + rising / 2, 0]} size={[w, rising, d]} color={shell} />
      {p >= .63 && <>
        <Mass at={[0, 1.33, d / 2 + .055]} size={[lintel, 2.05, .12]} color="#574535" />
        {[-1, 1].map((side) => <group key={side} position={[side * w * .3, 1.86, d / 2]}>
          <Mass at={[0, 0, .03]} size={[w * .18, 1.14, .11]} color="#3c4c4a" />
          <Mass at={[0, .01, .092]} size={[w * .153, .93, .021]} color="#76959c" />
          <Mass at={[0, -.57, .14]} size={[w * .21, .10, .29]} color="#aaa197" />
        </group>)}
      </>}
    </>}
    {p >= .82 && (roof ? <mesh position={[0, height + .27, -d / 2 - .24]} castShadow receiveShadow>
      <extrudeGeometry args={[roof, { depth: d + .48, bevelEnabled: false }]} />
      <meshStandardMaterial color={project.kind === "house" ? "#745849" : "#485858"} roughness={.86} />
    </mesh> : <Mass at={[0, height + .33, 0]} size={[w + .42, .29, d + .42]} color="#455555" />)}
  </group>;
}

export function ConstructionPlots({ land }: { land: ConstructionLand }) {
  const outline = useRef<THREE.InstancedMesh>(null!);
  useLayoutEffect(() => {
    const box = new THREE.Object3D();
    const color = new THREE.Color();
    let i = 0;
    for (const [plot, [x, z]] of Object.entries(land.plots)) {
      color.set(land.buildings[plot]?.status === "completed" ? "#5e7654" : "#b1ac7e");
      for (const side of [-1, 1]) {
        box.position.set(x + side * 6.4, .019, z);
        box.scale.set(.075, .034, 9.8);
        box.updateMatrix();
        outline.current.setMatrixAt(i, box.matrix);
        outline.current.setColorAt(i++, color);
        box.position.set(x, .019, z + side * 4.9);
        box.scale.set(12.8, .034, .075);
        box.updateMatrix();
        outline.current.setMatrixAt(i, box.matrix);
        outline.current.setColorAt(i++, color);
      }
    }
    outline.current.instanceMatrix.needsUpdate = true;
    if (outline.current.instanceColor) outline.current.instanceColor.needsUpdate = true;
    outline.current.computeBoundingSphere();
  }, [land]);
  return <>
    <instancedMesh ref={outline} args={[undefined, undefined, Object.keys(land.plots).length * 4]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </instancedMesh>
    {Object.values(land.buildings).map((project) => {
      const [x, z] = land.plots[project.plot];
      return <group key={project.plot} name={project.plot} position={[x, 0, z]}>
        <Building project={project} size={land.recipes[project.kind].size} />
      </group>;
    })}
  </>;
}
