import { useEffect, useState } from "react";
import { Html } from "@react-three/drei";
import type { ConstructionLand, FixturePlan, ScenePlan } from "./types";
import { ConstructionPlots } from "./ConstructionPlots";

const palettes = {
  urban: ["#a5a49a", "#e3e0d2", "#58787e", "#9b7960"],
  industrial: ["#67767c", "#c2ccd0", "#447582", "#d29a50"],
  forest: ["#738369", "#b3b99c", "#556949", "#958368"],
  snow: ["#ccd9df", "#e5e7e4", "#467185", "#a6afba"],
  ocean: ["#507180", "#afcbd2", "#428087", "#bd9b75"],
  desert: ["#bd9d70", "#ddc6a4", "#567474", "#9e6548"],
  warm: ["#ad8a69", "#e4d3b8", "#82714e", "#9a684d"],
} as const;

type XYZ = [number, number, number];
type Colors = (typeof palettes)[keyof typeof palettes];
const metal = "#414c51";
const glass = "#7faabe";

function Box({ at, size, color }: { at: XYZ; size: XYZ; color: string }) {
  return (
    <mesh position={at} castShadow receiveShadow>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={0.82} />
    </mesh>
  );
}

function Legs({ w, d, h }: { w: number; d: number; h: number }) {
  return [-1, 1].flatMap((x) => [-1, 1].map((z) => (
    <Box key={`${x}/${z}`} at={[x * (w / 2 - .08), h / 2, z * (d / 2 - .08)]}
      size={[.07, h, .07]} color={metal} />
  )));
}

function FixtureMesh({ fixture, colors }: { fixture: FixturePlan; colors: Colors }) {
  const [w, d] = fixture.size;
  const [, wall, accent, wood] = colors;
  switch (fixture.kind) {
    case "bench":
      return <>
        <Legs w={w} d={d} h={.37} />
        <Box at={[0, .415, 0]} size={[w, .09, d]} color={wood} />
        <Box at={[0, .67, -d / 2 + .048]} size={[w, .46, .095]} color={accent} />
      </>;
    case "bed":
      return <>
        <Legs w={w} d={d} h={.32} />
        <Box at={[0, .325, 0]} size={[w, .09, d]} color={wood} />
        <Box at={[0, .456, 0]} size={[w * .97, .17, d * .97]} color="#e5dfd2" />
        <Box at={[-.27, .548, 0]} size={[w * .72, .058, d * .96]} color={accent} />
        <Box at={[w * .33, .569, 0]} size={[.34, .085, d * .73]} color="#f0e9de" />
        <Box at={[w / 2 - .03, .53, 0]} size={[.065, .62, d]} color={wood} />
      </>;
    case "workbench":
      return <>
        <Legs w={w} d={d} h={.76} />
        <Box at={[0, .76, 0]} size={[w, .08, d]} color={wood} />
        <Box at={[0, .82, -.1]} size={[.46, .035, .26]} color={metal} />
        <Box at={[0, .98, -.22]} size={[.46, .29, .035]} color={metal} />
        <Box at={[0, .98, -.20]} size={[.405, .24, .012]} color={glass} />
        <Box at={[-w * .33, .834, .12]} size={[.25, .06, .18]} color={accent} />
      </>;
    case "storage":
      return <>
        <Box at={[0, .91, 0]} size={[w, 1.82, d]} color={wood} />
        {[-1, 1].map((x) => <group key={x}>
          <Box at={[x * w * .24, .96, d * .501]} size={[w * .47, 1.51, .035]} color={wall} />
          <Box at={[x * .068, 1, d * .55]} size={[.024, .22, .058]} color={metal} />
        </group>)}
      </>;
    case "machine":
      return <>
        <Box at={[0, .11, 0]} size={[w, .22, d]} color={metal} />
        <Box at={[0, .82, -.06]} size={[w * .89, 1.45, d * .82]} color={accent} />
        <Box at={[0, 1.07, d * .38]} size={[w * .59, .59, .075]} color={metal} />
        <Box at={[0, 1.12, d * .425]} size={[w * .45, .32, .026]} color={glass} />
        {[0, 1, 2].map((i) => <Box key={i} at={[i * .18 - .18, .84, d * .432]}
          size={[.10, .045, .04]} color={i === 0 ? "#d79863" : "#b0c4b6"} />)}
      </>;
    case "building":
      return <>
        <Box at={[0, 1.49, 0]} size={[w, 2.98, d]} color={wall} />
        <Box at={[0, 2.99, 0]} size={[w, .14, d]} color={metal} />
        <Box at={[0, .85, d / 2]} size={[.73, 1.7, .065]} color={wood} />
        <Box at={[0, 1.77, d / 2 - .04]} size={[1.02, .14, .22]} color={accent} />
        {[-.98, 0, .98].map((x) => <group key={x}>
          <Box at={[x, 2.29, d / 2]} size={[.62, .67, .085]} color={metal} />
          <Box at={[x, 2.29, d / 2 + .045]} size={[.51, .55, .026]} color={glass} />
          <Box at={[x, 1.94, d / 2 + .038]} size={[.69, .075, .13]} color={wood} />
        </group>)}
      </>;
    case "stall":
      return <>
        <Box at={[0, .43, .05]} size={[w, .86, d * .85]} color={wood} />
        <Box at={[0, .89, .04]} size={[w, .075, d]} color={wall} />
        {[-1, 1].map((x) => <Box key={x} at={[x * (w / 2 - .065), 1.53, -.21]}
          size={[.08, 1.34, .08]} color={metal} />)}
        {[-2, -1, 0, 1, 2].map((x) => <Box key={x} at={[x * w / 5, 2.2, 0]}
          size={[w / 5, .12, d]} color={x % 2 ? wall : accent} />)}
      </>;
    case "water":
      return <>
        <Box at={[0, .11, 0]} size={[w, .22, d]} color={wall} />
        <Box at={[0, .222, 0]} size={[w - .24, .035, d - .24]} color={glass} />
        <Box at={[0, .28, 0]} size={[.48, .18, .48]} color={wall} />
      </>;
    case "vehicle":
      return <>
        <Box at={[0, .57, 0]} size={[w, .45, d]} color={accent} />
        <Box at={[.1, .95, 0]} size={[w * .56, .39, d * .96]} color={glass} />
        <Box at={[.1, 1.17, 0]} size={[w * .6, .075, d]} color={accent} />
        {[-1, 1].flatMap((x) => [-1, 1].map((z) => (
          <mesh key={`${x}/${z}`} castShadow
            position={[x * w * .31, .26, z * (d / 2 - .10)]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[.26, .26, .20, 18]} />
            <meshStandardMaterial color={metal} />
          </mesh>
        )))}
      </>;
    case "tree":
    case "plant": {
      const tree = fixture.kind === "tree";
      return <>
        <mesh castShadow position={[0, tree ? .67 : .20, 0]}>
          <cylinderGeometry args={tree ? [.085, .15, 1.33, 12] : [.30, .24, .40, 14]} />
          <meshStandardMaterial color={wood} />
        </mesh>
        {[-1, 0, 1].map((i) => (
          <mesh key={i} castShadow position={[i * (tree ? .42 : .15), (tree ? 1.95 : .64) - Math.abs(i) * .19, i * .10]}
            scale={[1, 1.14, .86]}>
            <icosahedronGeometry args={[tree ? .69 : .28, 2]} />
            <meshStandardMaterial color={i < 0 ? "#596b54" : "#6d8a58"} roughness={.93} />
          </mesh>
        ))}
      </>;
    }
    case "monument":
      return <>
        <Box at={[0, .16, 0]} size={[w, .32, d]} color={wood} />
        <mesh castShadow position={[0, 1.03, 0]}>
          <cylinderGeometry args={[.22, .46, 1.42, 6]} />
          <meshStandardMaterial color={wall} roughness={.75} />
        </mesh>
        <mesh castShadow position={[0, 1.92, 0]} rotation={[0, .36, .23]}>
          <octahedronGeometry args={[.43]} />
          <meshStandardMaterial color={accent} metalness={.35} roughness={.54} />
        </mesh>
      </>;
  }
}

export function GeneratedScene({ plan, onReady, onSize, construction }: {
  plan: ScenePlan;
  onReady: (ready: boolean) => void;
  onSize: (size: number) => void;
  construction?: ConstructionLand;
}) {
  const { width, depth, fixtures } = plan;
  const colors = palettes[plan.palette];
  const [floor, wall, accent] = colors;
  const [active, select] = useState<string | null>(null);
  useEffect(() => {
    onSize(Math.max(width, depth));
    onReady(true);
  }, [width, depth, onReady, onSize]);
  return (
    <group name={plan.name}>
      <mesh position={construction ? undefined : [0, -.13, 0]}
        rotation={construction ? [-Math.PI / 2, 0, 0] : undefined}
        receiveShadow onClick={() => select(null)}>
        {construction ? <planeGeometry args={[width, depth]} /> : <boxGeometry args={[width, .26, depth]} />}
        <meshStandardMaterial color={floor} roughness={.91} />
      </mesh>
      {!construction && (plan.setting === "indoor" ? <>
        <Box at={[0, 1.45, -depth / 2]} size={[width, 2.9, .16]} color={wall} />
        <Box at={[-width / 2, 1.45, 0]} size={[.16, 2.9, depth]} color={wall} />
        <Box at={[0, .12, -depth / 2 + .1]} size={[width, .24, .065]} color={accent} />
        <Box at={[-width / 2 + .1, .12, 0]} size={[.065, .24, depth]} color={accent} />
        {[-1, 1].map((i) => <group key={i}>
          <Box at={[i * width * .28, 1.97, -depth / 2 + .13]} size={[1.7, .94, .10]} color={accent} />
          <Box at={[i * width * .28, 1.97, -depth / 2 + .195]} size={[1.58, .81, .026]} color={glass} />
          <Box at={[i * width * .28, 1.97, -depth / 2 + .215]} size={[.044, .81, .024]} color={wall} />
        </group>)}
      </> : (
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <planeGeometry args={[width * .96, Math.min(2.4, depth * .27)]} />
          <meshStandardMaterial color={wall} roughness={.91} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
        </mesh>
      ))}
      {fixtures.map((fixture) => (
        <group key={fixture.id} name={fixture.label} rotation={[0, fixture.heading, 0]}
          position={[fixture.position[0], 0, fixture.position[1]]}
          onClick={(event) => {
            event.stopPropagation();
            select(active === fixture.id ? null : fixture.id);
          }}>
          <FixtureMesh fixture={fixture} colors={colors} />
          {active === fixture.id && (
            <Html center position={[0, 3.15, 0]} style={{ pointerEvents: "none" }}>
              <span className="generated-fixture-label">{fixture.label}</span>
            </Html>
          )}
        </group>
      ))}
      {construction && <ConstructionPlots land={construction} />}
    </group>
  );
}
