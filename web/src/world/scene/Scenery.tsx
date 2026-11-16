/** 靜態環境：草地、溫室展示平台、切換用的運輸道路、背景樹林與石頭。全部使用 instancing。 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { DayPhase } from '../layout';
import { SLIDE_DISTANCE } from '../layout';
import { seededRandom } from './random';

interface Tree {
  x: number;
  z: number;
  scale: number;
  yaw: number;
  tint: number;
}

const CROWN_COLORS = ['#3d8a4a', '#2f7a43', '#4c9a52', '#5aa65a'].map((c) => new THREE.Color(c));

function useTrees(): Tree[] {
  return useMemo(() => {
    const rnd = seededRandom(20260611);
    const trees: Tree[] = [];
    // 後方樹林
    while (trees.length < 70) {
      const x = (rnd() - 0.5) * 150;
      const z = -17 - rnd() * 48;
      trees.push({ x, z, scale: 0.8 + rnd() * 1.1, yaw: rnd() * Math.PI, tint: Math.floor(rnd() * 4) });
    }
    // 兩側（避開溫室滑動的路徑）
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : -1;
      const x = side * (SLIDE_DISTANCE + 12 + rnd() * 30);
      let z = -14 + rnd() * 34;
      if (Math.abs(z) < 6) z += z < 0 ? -6 : 6;
      trees.push({ x, z, scale: 0.8 + rnd() * 0.9, yaw: rnd() * Math.PI, tint: Math.floor(rnd() * 4) });
    }
    return trees;
  }, []);
}

export function Scenery({ phase }: { phase: DayPhase }) {
  const day = phase === 'day';
  const trees = useTrees();
  const trunks = useRef<THREE.InstancedMesh>(null);
  const crownsLow = useRef<THREE.InstancedMesh>(null);
  const crownsHigh = useRef<THREE.InstancedMesh>(null);
  const rocks = useRef<THREE.InstancedMesh>(null);

  const rockSpecs = useMemo(() => {
    const rnd = seededRandom(77);
    return Array.from({ length: 50 }, () => {
      const angle = rnd() * Math.PI * 2;
      const r = 17 + rnd() * 30;
      return {
        x: Math.cos(angle) * r,
        z: Math.sin(angle) * r * 0.7 - 6,
        s: 0.15 + rnd() * 0.45,
        yaw: rnd() * 6,
      };
    }).filter((r) => Math.abs(r.z) > 5);
  }, []);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    trees.forEach((t, i) => {
      q.setFromAxisAngle(up, t.yaw);
      const s = t.scale;
      trunks.current?.setMatrixAt(
        i,
        m.compose(new THREE.Vector3(t.x, 0.6 * s, t.z), q, new THREE.Vector3(0.22 * s, 1.2 * s, 0.22 * s)),
      );
      crownsLow.current?.setMatrixAt(
        i,
        m.compose(new THREE.Vector3(t.x, 1.9 * s, t.z), q, new THREE.Vector3(1.3 * s, 1.8 * s, 1.3 * s)),
      );
      crownsHigh.current?.setMatrixAt(
        i,
        m.compose(new THREE.Vector3(t.x, 3.0 * s, t.z), q, new THREE.Vector3(0.95 * s, 1.4 * s, 0.95 * s)),
      );
      crownsLow.current?.setColorAt(i, CROWN_COLORS[t.tint]);
      crownsHigh.current?.setColorAt(i, CROWN_COLORS[(t.tint + 1) % CROWN_COLORS.length]);
    });
    rockSpecs.forEach((r, i) => {
      q.setFromAxisAngle(up, r.yaw);
      rocks.current?.setMatrixAt(
        i,
        m.compose(new THREE.Vector3(r.x, r.s * 0.3, r.z), q, new THREE.Vector3(r.s * 1.4, r.s, r.s)),
      );
    });
    for (const mesh of [trunks.current, crownsLow.current, crownsHigh.current, rocks.current]) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }, [trees, rockSpecs]);

  return (
    <group>
      {/* 草地 */}
      <mesh receiveShadow rotation-x={-Math.PI / 2} position-y={-0.01}>
        <circleGeometry args={[170, 64]} />
        <meshStandardMaterial color={day ? '#8cbf6c' : '#2a4a32'} roughness={1} />
      </mesh>
      {/* 溫室切換時經過的道路 */}
      <mesh receiveShadow rotation-x={-Math.PI / 2} position-y={-0.004}>
        <planeGeometry args={[SLIDE_DISTANCE * 4, 9]} />
        <meshStandardMaterial color={day ? '#d7c49b' : '#5a5040'} roughness={1} />
      </mesh>
      {/* 展示平台（六角形石台） */}
      <mesh receiveShadow position-y={-0.05}>
        <cylinderGeometry args={[11.5, 12, 0.12, 6]} />
        <meshStandardMaterial color={day ? '#e2ddcc' : '#5d5a52'} roughness={0.95} />
      </mesh>

      <instancedMesh ref={trunks} args={[undefined, undefined, trees.length]} castShadow>
        <cylinderGeometry args={[0.5, 0.6, 1, 6]} />
        <meshStandardMaterial color="#6b4a2f" roughness={1} flatShading />
      </instancedMesh>
      <instancedMesh ref={crownsLow} args={[undefined, undefined, trees.length]} castShadow>
        <coneGeometry args={[1, 1, 7]} />
        <meshStandardMaterial roughness={0.9} flatShading />
      </instancedMesh>
      <instancedMesh ref={crownsHigh} args={[undefined, undefined, trees.length]} castShadow>
        <coneGeometry args={[1, 1, 7]} />
        <meshStandardMaterial roughness={0.9} flatShading />
      </instancedMesh>
      <instancedMesh ref={rocks} args={[undefined, undefined, rockSpecs.length]} castShadow receiveShadow>
        <dodecahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color={day ? '#a7a99f' : '#4b4d48'} roughness={1} flatShading />
      </instancedMesh>
    </group>
  );
}
