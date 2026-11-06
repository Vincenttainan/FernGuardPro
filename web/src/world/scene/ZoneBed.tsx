/**
 * 一個區域（節點）＝一座苗床：植株、感測柱（狀態燈）、依能力顯示 LED 補光燈、風扇、水泵。
 * 設備動畫依 ESP32 最近一次回報的狀態（led_state／fan_state／pump_state）。
 */
import { Sparkles, useCursor } from '@react-three/drei';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import type { OverviewDevice } from '../../api/types';
import type { Tone } from '../../lib/status';
import { useLabelAnchor, zoneLabelKey, type LabelBus } from '../labels';
import { BED, TONE_COLOR, soilWetness, type DayPhase, type ZoneSlot } from '../layout';
import { dampAlpha, hashSeed, seededRandom } from './random';

interface Props {
  device: OverviewDevice;
  slot: ZoneSlot;
  tone: Tone;
  accent: string | null;
  selected: boolean;
  hovered: boolean;
  interactive: boolean;
  phase: DayPhase;
  labelBus: RefObject<LabelBus | null>;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
}

const SOIL_DRY = new THREE.Color('#b8925f');
const SOIL_WET = new THREE.Color('#3a2716');

export function ZoneBed(props: Props) {
  const { device, slot, tone, accent, selected, hovered, interactive, phase, labelBus, onSelect, onHover } =
    props;
  const lift = useRef<THREE.Group>(null);
  const pad = useRef<THREE.MeshBasicMaterial>(null);
  const hot = interactive && hovered;
  useCursor(hot);
  const anchorRef = useLabelAnchor(labelBus, interactive ? zoneLabelKey(device.id) : null);

  const latest = device.latest;
  const offline = device.presence === 'offline' || device.presence === 'never';
  const actuators = device.capabilities.actuators;
  const color = TONE_COLOR[tone];
  const soilRaw = latest?.soil_raw;
  const soilColor = useMemo(() => SOIL_DRY.clone().lerp(SOIL_WET, soilWetness(soilRaw)), [soilRaw]);
  const fanOn = !offline && !!latest?.fan_state;

  useFrame((state, dt) => {
    const a = dampAlpha(8, dt);
    const g = lift.current;
    if (g) {
      const s = selected ? 1.05 : hot ? 1.03 : 1;
      g.scale.setScalar(THREE.MathUtils.lerp(g.scale.x, s, a));
      g.position.y = THREE.MathUtils.lerp(g.position.y, selected ? 0.08 : 0, a);
    }
    if (pad.current) {
      const target = selected ? 0.42 + Math.sin(state.clock.elapsedTime * 3) * 0.12 : hot ? 0.32 : 0.1;
      pad.current.opacity = THREE.MathUtils.lerp(pad.current.opacity, target, a);
    }
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    // 拖曳（切換溫室）結束時不算點擊
    if (!interactive || e.delta > 8) return;
    e.stopPropagation();
    onSelect(device.id);
  };

  return (
    <group position={[slot.x, 0, slot.z]}>
      <group
        onClick={handleClick}
        onPointerOver={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          onHover(device.id);
        }}
        onPointerOut={() => onHover(null)}
      >
        {/* 選取／滑過時的光暈底座，同時加大點擊範圍 */}
        <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
          <planeGeometry args={[BED.width + 0.8, BED.depth + 0.8]} />
          <meshBasicMaterial
            ref={pad}
            color={color}
            transparent
            opacity={0.1}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>

        <group ref={lift}>
          <mesh castShadow receiveShadow position-y={BED.height / 2}>
            <boxGeometry args={[BED.width, BED.height, BED.depth]} />
            <meshStandardMaterial color="#8d5b34" roughness={0.85} />
          </mesh>
          <mesh receiveShadow rotation-x={-Math.PI / 2} position-y={BED.height + 0.004}>
            <planeGeometry args={[BED.width - 0.18, BED.depth - 0.18]} />
            <meshStandardMaterial color={soilColor} roughness={1} />
          </mesh>

          <Plants seed={device.id} tone={tone} accent={accent} offline={offline} windy={fanOn} />
          <SensorPost tone={tone} offline={offline} />
          {actuators.includes('led') && <LedBar on={!offline && !!latest?.led_state} phase={phase} />}
          {actuators.includes('fan') && <Fan on={fanOn} />}
          {actuators.includes('pump') && <Pump on={!offline && !!latest?.pump_state} />}
        </group>
      </group>

      {/* 浮動標籤的錨點（標籤本身在 HUD，見 labels.ts） */}
      <group ref={anchorRef} position-y={2.35} />
    </group>
  );
}

/* ---------------- 植株：低多邊形葉叢，隨風擺動 ---------------- */

const LEAVES_PER_PLANT = 5;
const PLANT_COLS = 5;
const PLANT_ROWS = 2;
const PALETTE = ['#2f8f4e', '#3ea75c', '#4cbb68', '#368f45'].map((c) => new THREE.Color(c));
const TINT_STRESS = new THREE.Color('#c9a640');
const TINT_OFFLINE = new THREE.Color('#7d8580');

interface PlantSpec {
  x: number;
  z: number;
  phase: number;
  scale: number;
  palette: number;
}

function Plants({
  seed,
  tone,
  accent,
  offline,
  windy,
}: {
  seed: string;
  tone: Tone;
  accent: string | null;
  offline: boolean;
  windy: boolean;
}) {
  const leaves = useRef<THREE.InstancedMesh>(null);
  const flowers = useRef<THREE.InstancedMesh>(null);
  const wind = useRef(0);

  const { plants, leafLocal, flowerLocal } = useMemo(() => {
    const rnd = seededRandom(hashSeed(seed));
    const list: PlantSpec[] = [];
    for (let r = 0; r < PLANT_ROWS; r++) {
      for (let c = 0; c < PLANT_COLS; c++) {
        list.push({
          x: -BED.width / 2 + 0.34 + (c * (BED.width - 0.68)) / (PLANT_COLS - 1) + (rnd() - 0.5) * 0.12,
          z: -BED.depth / 2 + 0.42 + (r * (BED.depth - 0.84)) / (PLANT_ROWS - 1) + (rnd() - 0.5) * 0.12,
          phase: rnd() * Math.PI * 2,
          scale: 0.8 + rnd() * 0.45,
          palette: Math.floor(rnd() * PALETTE.length),
        });
      }
    }
    // 每株的葉片相對於植株根部的矩陣（只算一次）
    const leafMats: THREE.Matrix4[] = [];
    const flowerMats: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (const p of list) {
      const yaw = rnd() * Math.PI * 2;
      for (let k = 0; k < LEAVES_PER_PLANT - 1; k++) {
        const theta = yaw + (k * Math.PI * 2) / (LEAVES_PER_PLANT - 1);
        const reach = 0.13 * p.scale;
        e.set(0, theta, 0.5 + rnd() * 0.2, 'YZX');
        q.setFromEuler(e);
        leafMats.push(
          new THREE.Matrix4().compose(
            new THREE.Vector3(Math.cos(theta) * reach, 0.07 * p.scale, -Math.sin(theta) * reach),
            q.clone(),
            new THREE.Vector3(0.2, 0.045, 0.085).multiplyScalar(p.scale),
          ),
        );
      }
      leafMats.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(0, 0.13 * p.scale, 0),
          new THREE.Quaternion(),
          new THREE.Vector3(0.08, 0.13, 0.08).multiplyScalar(p.scale),
        ),
      );
      flowerMats.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3((rnd() - 0.5) * 0.08, 0.3 * p.scale, (rnd() - 0.5) * 0.08),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1).multiplyScalar(0.055 * p.scale),
        ),
      );
    }
    return { plants: list, leafLocal: leafMats, flowerLocal: flowerMats };
  }, [seed]);

  // 葉色：依狀態偏黃（異常）或偏灰（離線）
  useLayoutEffect(() => {
    const mesh = leaves.current;
    if (!mesh) return;
    const c = new THREE.Color();
    const stress = tone === 'critical' ? 0.55 : tone === 'serious' ? 0.35 : tone === 'warning' ? 0.18 : 0;
    plants.forEach((p, i) => {
      for (let k = 0; k < LEAVES_PER_PLANT; k++) {
        c.copy(PALETTE[(p.palette + (k === LEAVES_PER_PLANT - 1 ? 1 : 0)) % PALETTE.length]);
        if (offline) c.lerp(TINT_OFFLINE, 0.6);
        else if (stress) c.lerp(TINT_STRESS, stress);
        mesh.setColorAt(i * LEAVES_PER_PLANT + k, c);
      }
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [plants, tone, offline]);

  const base = useMemo(() => new THREE.Matrix4(), []);
  const tmp = useMemo(() => new THREE.Matrix4(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const quat = useMemo(() => new THREE.Quaternion(), []);
  const euler = useMemo(() => new THREE.Euler(), []);
  const one = useMemo(() => new THREE.Vector3(1, 1, 1), []);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    wind.current = THREE.MathUtils.lerp(wind.current, windy ? 1 : 0, dampAlpha(1.5, dt));
    const amp = 0.06 + wind.current * 0.16;
    const speed = 1.3 + wind.current * 2.2;
    const leafMesh = leaves.current;
    const flowerMesh = flowers.current;
    plants.forEach((p, i) => {
      euler.set(Math.sin(t * speed * 0.7 + p.phase) * amp * 0.5, 0, Math.sin(t * speed + p.phase) * amp);
      quat.setFromEuler(euler);
      pos.set(p.x, BED.height, p.z);
      base.compose(pos, quat, one);
      if (leafMesh) {
        for (let k = 0; k < LEAVES_PER_PLANT; k++) {
          const idx = i * LEAVES_PER_PLANT + k;
          leafMesh.setMatrixAt(idx, tmp.multiplyMatrices(base, leafLocal[idx]));
        }
      }
      if (flowerMesh) flowerMesh.setMatrixAt(i, tmp.multiplyMatrices(base, flowerLocal[i]));
    });
    if (leafMesh) leafMesh.instanceMatrix.needsUpdate = true;
    if (flowerMesh) flowerMesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh ref={leaves} args={[undefined, undefined, plants.length * LEAVES_PER_PLANT]} castShadow>
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial flatShading roughness={0.7} />
      </instancedMesh>
      {accent && !offline && (
        <instancedMesh ref={flowers} args={[undefined, undefined, plants.length]}>
          <icosahedronGeometry args={[1, 1]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={0.25} flatShading />
        </instancedMesh>
      )}
    </>
  );
}

/* ---------------- 感測柱：ESP32 盒＋狀態燈 ---------------- */

function SensorPost({ tone, offline }: { tone: Tone; offline: boolean }) {
  const orb = useRef<THREE.Mesh>(null);
  const halo = useRef<THREE.Mesh>(null);
  const color = TONE_COLOR[tone];
  const alerting = tone === 'critical' || tone === 'serious' || tone === 'warning';

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const pulse = alerting
      ? 1 + Math.sin(t * (tone === 'critical' ? 8 : 5)) * 0.22
      : 1 + Math.sin(t * 2) * 0.05;
    if (orb.current) {
      orb.current.scale.setScalar(pulse);
      orb.current.position.y = 1.47 + Math.sin(t * 1.6) * 0.025;
    }
    if (halo.current) {
      halo.current.scale.setScalar(pulse * 2.1);
      halo.current.position.y = orb.current?.position.y ?? 1.47;
    }
  });

  return (
    <group position={[BED.width / 2 + 0.16, 0, -BED.depth / 2 + 0.16]}>
      <mesh castShadow position-y={0.68}>
        <cylinderGeometry args={[0.025, 0.03, 1.36, 8]} />
        <meshStandardMaterial color="#9aa4a0" metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh castShadow position-y={1.22}>
        <boxGeometry args={[0.22, 0.15, 0.1]} />
        <meshStandardMaterial color="#1d2b24" roughness={0.5} />
      </mesh>
      {/* OLED 小螢幕 */}
      <mesh position={[0, 1.225, 0.052]}>
        <planeGeometry args={[0.15, 0.08]} />
        <meshBasicMaterial color={offline ? '#2a3530' : '#58f0a6'} toneMapped={false} />
      </mesh>
      <mesh ref={orb} position-y={1.47}>
        <sphereGeometry args={[0.085, 20, 16]} />
        <meshStandardMaterial
          color={offline ? '#59615c' : color}
          emissive={offline ? '#000000' : color}
          emissiveIntensity={offline ? 0 : 2.4}
          toneMapped={false}
        />
      </mesh>
      {!offline && (
        <mesh ref={halo} position-y={1.47}>
          <sphereGeometry args={[0.085, 16, 12]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.22}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}

/* ---------------- LED 補光燈 ---------------- */

function LedBar({ on, phase }: { on: boolean; phase: DayPhase }) {
  const light = useRef<THREE.PointLight>(null);
  const beam = useRef<THREE.MeshBasicMaterial>(null);
  const panel = useRef<THREE.MeshBasicMaterial>(null);
  const top = BED.height + 1.45;
  const offColor = useMemo(() => new THREE.Color('#5c5a52'), []);
  const onColor = useMemo(() => new THREE.Color('#fff1c4'), []);
  const level = useRef(0);

  useFrame((_, dt) => {
    level.current = THREE.MathUtils.lerp(level.current, on ? 1 : 0, dampAlpha(5, dt));
    const v = level.current;
    if (light.current) light.current.intensity = v * (phase === 'night' ? 5 : 1.6);
    if (beam.current) beam.current.opacity = v * (phase === 'night' ? 0.16 : 0.09);
    if (panel.current) panel.current.color.lerpColors(offColor, onColor, v);
  });

  return (
    <group>
      {[-1, 1].map((side) => (
        <mesh key={side} castShadow position={[side * (BED.width / 2 - 0.06), BED.height + 0.725, 0]}>
          <cylinderGeometry args={[0.02, 0.02, 1.45, 6]} />
          <meshStandardMaterial color="#cfd6d2" metalness={0.6} roughness={0.3} />
        </mesh>
      ))}
      <mesh castShadow position-y={top}>
        <boxGeometry args={[BED.width, 0.05, 0.16]} />
        <meshStandardMaterial color="#dfe5e1" metalness={0.5} roughness={0.3} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position-y={top - 0.027}>
        <planeGeometry args={[BED.width - 0.1, 0.12]} />
        <meshBasicMaterial ref={panel} color="#5c5a52" toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position-y={top - 0.72} scale={[BED.width / 1.7, 1, BED.depth / 1.9]}>
        <coneGeometry args={[1, 1.4, 28, 1, true]} />
        <meshBasicMaterial
          ref={beam}
          color="#ffe6a0"
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <pointLight
        ref={light}
        position-y={top - 0.25}
        intensity={0}
        distance={3.6}
        decay={2}
        color="#ffd98a"
      />
    </group>
  );
}

/* ---------------- 風扇 ---------------- */

function Fan({ on }: { on: boolean }) {
  const blades = useRef<THREE.Group>(null);
  const speed = useRef(0);

  useFrame((_, dt) => {
    speed.current = THREE.MathUtils.lerp(speed.current, on ? 18 : 0, dampAlpha(1.8, dt));
    if (blades.current) blades.current.rotation.x += speed.current * Math.min(dt, 0.1);
  });

  return (
    <group position={[-BED.width / 2 - 0.42, 0, 0]}>
      <mesh castShadow position-y={0.32}>
        <boxGeometry args={[0.08, 0.64, 0.08]} />
        <meshStandardMaterial color="#b9c2bd" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh castShadow position-y={0.78} rotation-y={Math.PI / 2}>
        <torusGeometry args={[0.27, 0.035, 10, 32]} />
        <meshStandardMaterial color="#eef2ef" metalness={0.3} roughness={0.4} />
      </mesh>
      <mesh position-y={0.78} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.05, 0.05, 0.1, 12]} />
        <meshStandardMaterial color="#58625d" />
      </mesh>
      <group ref={blades} position-y={0.78}>
        {[0, 1, 2].map((k) => (
          <group key={k} rotation-x={(k * Math.PI * 2) / 3}>
            <mesh position-y={0.13} rotation-y={0.45}>
              <boxGeometry args={[0.015, 0.22, 0.09]} />
              <meshStandardMaterial color={on ? '#7fd6ff' : '#a2aca7'} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

/* ---------------- 水泵與澆水粒子 ---------------- */

function Pump({ on }: { on: boolean }) {
  return (
    <>
      <group position={[BED.width / 2 + 0.45, 0, BED.depth / 2 - 0.28]}>
        <mesh castShadow position-y={0.28}>
          <cylinderGeometry args={[0.17, 0.17, 0.56, 18]} />
          <meshStandardMaterial
            color="#2f6fd1"
            emissive="#2f8cff"
            emissiveIntensity={on ? 0.6 : 0}
            roughness={0.35}
          />
        </mesh>
        <mesh position-y={0.58}>
          <cylinderGeometry args={[0.1, 0.12, 0.06, 14]} />
          <meshStandardMaterial color="#1d3f78" />
        </mesh>
        <mesh position={[-0.25, 0.52, 0]} rotation-z={Math.PI / 2}>
          <cylinderGeometry args={[0.025, 0.025, 0.42, 8]} />
          <meshStandardMaterial color="#aab4af" metalness={0.5} />
        </mesh>
      </group>
      {on && (
        <Sparkles
          count={45}
          scale={[BED.width * 0.9, 0.6, BED.depth * 0.8]}
          position={[0, BED.height + 0.35, 0]}
          size={4}
          speed={1.6}
          color="#7fd3ff"
        />
      )}
    </>
  );
}
