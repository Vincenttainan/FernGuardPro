/** 一座溫室：地基、鋁框架、玻璃牆與山形屋頂、門、告警警示燈，以及內部的苗床（每個節點一座）。 */
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import type { OverviewGreenhouse } from '../../api/types';
import type { Tone } from '../../lib/status';
import { ghLabelKey, useLabelAnchor, type LabelBus } from '../labels';
import { TONE_COLOR, cropAccent, deviceTone, type DayPhase, type GreenhouseLayout } from '../layout';
import { dampAlpha } from './random';
import { ZoneBed } from './ZoneBed';

interface Props {
  greenhouse: OverviewGreenhouse;
  layout: GreenhouseLayout;
  selectedId: string | null;
  hoverId: string | null;
  criticalDevices: Set<string>;
  interactive: boolean;
  phase: DayPhase;
  labelBus: RefObject<LabelBus | null>;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
}

/** 在 [-length/2, length/2] 之間平均放置，間距不超過 maxGap（含兩端） */
function spread(length: number, maxGap: number): number[] {
  const n = Math.max(1, Math.ceil(length / maxGap));
  return Array.from({ length: n + 1 }, (_, i) => -length / 2 + (i * length) / n);
}

export function Greenhouse(props: Props) {
  const {
    greenhouse,
    layout,
    selectedId,
    hoverId,
    criticalDevices,
    interactive,
    phase,
    labelBus,
    onSelect,
    onHover,
  } = props;
  const { width: W, depth: D, wallHeight: H, ridgeHeight: R } = layout;
  const half = D / 2;
  const rise = R - H;
  const slope = Math.hypot(half, rise);
  const angle = Math.atan2(rise, half);
  const postsX = useMemo(() => spread(W, 2.4), [W]);
  const postsZ = useMemo(() => spread(D, 2.4).slice(1, -1), [D]);
  const accent = cropAccent(greenhouse.crop_profile?.id);
  const focused = selectedId !== null && greenhouse.devices.some((d) => d.id === selectedId);
  const nameAnchor = useLabelAnchor(labelBus, interactive ? ghLabelKey(greenhouse.id) : null);

  const gable = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-half, 0);
    s.lineTo(half, 0);
    s.lineTo(half, H);
    s.lineTo(0, R);
    s.lineTo(-half, H);
    s.closePath();
    return s;
  }, [half, H, R]);

  // 框架與門：聚焦區域時變成半透明（X 光效果），鏡頭不會被擋住
  const frameMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#eef2ef',
        metalness: 0.55,
        roughness: 0.32,
        transparent: true,
      }),
    [],
  );
  const doorMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#2f5e46', roughness: 0.5, transparent: true }),
    [],
  );
  const glassMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#d4eef6',
        transparent: true,
        opacity: 0.17,
        roughness: 0.05,
        metalness: 0.2,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [],
  );
  // 正面玻璃較透明，聚焦區域時再淡出，視線不被擋住
  const frontGlass = useRef<THREE.MeshStandardMaterial>(null);
  // 透過使用該材質的 mesh 取得共用材質（ridge＝框架、doorTop＝門）
  const ridge = useRef<THREE.Mesh>(null);
  const doorTop = useRef<THREE.Mesh>(null);
  useEffect(
    () => () => {
      frameMat.dispose();
      doorMat.dispose();
      glassMat.dispose();
    },
    [frameMat, doorMat, glassMat],
  );

  useFrame((_, dt) => {
    const a = dampAlpha(4, dt);
    const m = frontGlass.current;
    if (m) m.opacity = THREE.MathUtils.lerp(m.opacity, focused ? 0.03 : 0.08, a);
    for (const mesh of [ridge.current, doorTop.current]) {
      const mat = mesh?.material as THREE.MeshStandardMaterial | undefined;
      if (!mat) continue;
      mat.opacity = THREE.MathUtils.lerp(mat.opacity, focused ? 0.18 : 1, a);
      // 接近不透明時恢復深度寫入，避免透明排序問題
      mat.depthWrite = mat.opacity > 0.97;
    }
  });

  const alarmTone: Tone | null = greenhouse.devices.some((d) => criticalDevices.has(d.id))
    ? 'critical'
    : greenhouse.active_alerts > 0
      ? 'serious'
      : null;

  return (
    <group>
      {/* 地基 */}
      <mesh castShadow receiveShadow position-y={0.1}>
        <boxGeometry args={[W + 0.4, 0.2, D + 0.4]} />
        <meshStandardMaterial color="#d6d8d0" roughness={0.9} />
      </mesh>

      <group position-y={0.2}>
        {/* 地面：碎石＋中央走道 */}
        <mesh receiveShadow rotation-x={-Math.PI / 2} position-y={0.003}>
          <planeGeometry args={[W, D]} />
          <meshStandardMaterial color="#c4b597" roughness={1} />
        </mesh>
        <mesh receiveShadow rotation-x={-Math.PI / 2} position={[0, 0.006, half - 0.6]}>
          <planeGeometry args={[1.2, 1.2]} />
          <meshStandardMaterial color="#a99b7d" roughness={1} />
        </mesh>

        {/* 立柱 */}
        {postsX.map((x) =>
          [-half, half].map((z) => (
            <mesh key={`p${x}${z}`} castShadow material={frameMat} position={[x, H / 2, z]}>
              <boxGeometry args={[0.07, H, 0.07]} />
            </mesh>
          )),
        )}
        {postsZ.map((z) =>
          [-W / 2, W / 2].map((x) => (
            <mesh key={`s${x}${z}`} castShadow material={frameMat} position={[x, H / 2, z]}>
              <boxGeometry args={[0.07, H, 0.07]} />
            </mesh>
          )),
        )}
        {[-W / 2, W / 2].map((x) => (
          <mesh key={`g${x}`} castShadow material={frameMat} position={[x, R / 2, 0]}>
            <boxGeometry args={[0.07, R, 0.07]} />
          </mesh>
        ))}

        {/* 橫樑、屋脊、椽 */}
        {[-half, half].map((z) => (
          <mesh key={`r${z}`} castShadow material={frameMat} position={[0, H, z]}>
            <boxGeometry args={[W, 0.07, 0.07]} />
          </mesh>
        ))}
        {[-W / 2, W / 2].map((x) => (
          <mesh key={`rs${x}`} castShadow material={frameMat} position={[x, H, 0]}>
            <boxGeometry args={[0.07, 0.07, D]} />
          </mesh>
        ))}
        <mesh ref={ridge} castShadow material={frameMat} position={[0, R, 0]}>
          <boxGeometry args={[W + 0.12, 0.09, 0.09]} />
        </mesh>
        {postsX.map((x) => (
          <group key={`rf${x}`}>
            <mesh castShadow material={frameMat} position={[x, (H + R) / 2, half / 2]} rotation-x={angle}>
              <boxGeometry args={[0.05, 0.05, slope]} />
            </mesh>
            <mesh castShadow material={frameMat} position={[x, (H + R) / 2, -half / 2]} rotation-x={-angle}>
              <boxGeometry args={[0.05, 0.05, slope]} />
            </mesh>
          </group>
        ))}

        {/* 玻璃 */}
        <mesh position={[0, H / 2, half]}>
          <planeGeometry args={[W, H]} />
          <meshStandardMaterial
            ref={frontGlass}
            color="#d4eef6"
            transparent
            opacity={0.08}
            roughness={0.05}
            metalness={0.2}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh material={glassMat} position={[0, H / 2, -half]}>
          <planeGeometry args={[W, H]} />
        </mesh>
        {[-W / 2, W / 2].map((x) => (
          <mesh key={`gl${x}`} material={glassMat} position={[x, 0, 0]} rotation-y={Math.PI / 2}>
            <shapeGeometry args={[gable]} />
          </mesh>
        ))}
        <mesh material={glassMat} position={[0, (H + R) / 2, half / 2]} rotation-x={angle - Math.PI / 2}>
          <planeGeometry args={[W, slope]} />
        </mesh>
        <mesh material={glassMat} position={[0, (H + R) / 2, -half / 2]} rotation-x={Math.PI / 2 - angle}>
          <planeGeometry args={[W, slope]} />
        </mesh>

        {/* 門框 */}
        {[-0.6, 0.6].map((x) => (
          <mesh key={`d${x}`} castShadow material={doorMat} position={[x, 1.05, half + 0.01]}>
            <boxGeometry args={[0.09, 2.1, 0.09]} />
          </mesh>
        ))}
        <mesh ref={doorTop} castShadow material={doorMat} position={[0, 2.1, half + 0.01]}>
          <boxGeometry args={[1.29, 0.09, 0.09]} />
        </mesh>

        {alarmTone && <Beacon color={TONE_COLOR[alarmTone]} y={R + 0.05} />}

        {greenhouse.devices.map((device, i) => (
          <ZoneBed
            key={device.id}
            device={device}
            slot={layout.slots[i]}
            tone={deviceTone(device, criticalDevices.has(device.id))}
            accent={accent}
            selected={device.id === selectedId}
            hovered={device.id === hoverId}
            interactive={interactive}
            phase={phase}
            labelBus={labelBus}
            onSelect={onSelect}
            onHover={onHover}
          />
        ))}

        {/* 溫室名稱標籤的錨點 */}
        <group ref={nameAnchor} position-y={R + 1.25} />
      </group>
    </group>
  );
}

/** 屋脊上的告警警示燈：閃爍＋旋轉光束 */
function Beacon({ color, y }: { color: string; y: number }) {
  const lamp = useRef<THREE.Mesh>(null);
  const beams = useRef<THREE.Group>(null);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (lamp.current) lamp.current.scale.setScalar(1 + Math.max(0, Math.sin(t * 7)) * 0.35);
    if (beams.current) beams.current.rotation.y = t * 2.6;
  });

  return (
    <group position-y={y}>
      <mesh position-y={0.08}>
        <cylinderGeometry args={[0.14, 0.16, 0.16, 14]} />
        <meshStandardMaterial color="#3a3f3c" />
      </mesh>
      <mesh ref={lamp} position-y={0.26}>
        <sphereGeometry args={[0.13, 18, 14]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={3} toneMapped={false} />
      </mesh>
      <group ref={beams} position-y={0.26}>
        {[0, Math.PI].map((r) => (
          <mesh key={r} rotation={[0, r, Math.PI / 2]} position={[Math.cos(r) * 0.7, 0, -Math.sin(r) * 0.7]}>
            <coneGeometry args={[0.28, 1.3, 16, 1, true]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={0.18}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              side={THREE.DoubleSide}
              toneMapped={false}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}
