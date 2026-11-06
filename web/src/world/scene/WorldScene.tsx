/**
 * 3D 場景進入點（由 WorldPage 延遲載入，three.js 不會進入其他頁面的 bundle）。
 *
 * 切換溫室的動畫：目前溫室與正在離開的溫室同時存在，各自以指數平滑移動到目標位置；
 * 移動時依速度傾斜、沿弧線抬起並縮小，像卡牌被拿起來換位。拖曳中目前溫室跟著手指走。
 */
import { Sky, Sparkles, Stars } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import type { OverviewGreenhouse } from '../../api/types';
import { projectLabels, type LabelBus } from '../labels';
import { SLIDE_DISTANCE, layoutGreenhouse, type DayPhase } from '../layout';
import { CameraRig } from './CameraRig';
import { Greenhouse } from './Greenhouse';
import { dampAlpha } from './random';
import { Scenery } from './Scenery';

export interface DragState {
  /** 目前水平拖曳量（px），放開後歸零 */
  dx: number;
  dragging: boolean;
  /** 這次按下後是否移動超過點擊容許範圍 */
  moved: boolean;
}

export interface SceneEntry {
  greenhouse: OverviewGreenhouse;
  role: 'active' | 'leaving';
  /** 離開方向：+1 往右、-1 往左 */
  exitDir: 1 | -1;
}

export interface WorldSceneProps {
  entries: SceneEntry[];
  /** 新溫室從哪一側進場（-1 左、+1 右、0 第一次載入：從地面升起） */
  enterFrom: -1 | 0 | 1;
  selectedId: string | null;
  hoverId: string | null;
  criticalDevices: Set<string>;
  phase: DayPhase;
  reducedMotion: boolean;
  dragRef: RefObject<DragState>;
  labelBus: RefObject<LabelBus | null>;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onLeft: (greenhouseId: string) => void;
}

const SKY_SUN: [number, number, number] = [14, 22, 10];

export default function WorldScene(props: WorldSceneProps) {
  const { dragRef, onSelect } = props;
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 16, 26], fov: 40, near: 0.1, far: 600 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onPointerMissed={(e) => {
        // 點空白處返回總覽；拖曳結束不算
        if (e.button === 0 && !dragRef.current.moved) onSelect(null);
      }}
    >
      <SceneContent {...props} />
    </Canvas>
  );
}

function SceneContent(props: WorldSceneProps) {
  const {
    entries,
    enterFrom,
    selectedId,
    hoverId,
    criticalDevices,
    phase,
    reducedMotion,
    dragRef,
    labelBus,
    onSelect,
    onHover,
    onLeft,
  } = props;
  const day = phase === 'day';
  const active = entries.find((e) => e.role === 'active')?.greenhouse;
  const activeLayout = useMemo(() => layoutGreenhouse(active?.devices.length ?? 0), [active?.devices.length]);
  const focusIndex = active && selectedId ? active.devices.findIndex((d) => d.id === selectedId) : -1;
  const focus = focusIndex >= 0 ? activeLayout.slots[focusIndex] : null;
  const fogColor = day ? '#d3e6ef' : '#0a1224';

  return (
    <>
      <fog attach="fog" args={[fogColor, 45, 150]} />
      {day ? (
        <Sky
          distance={450000}
          sunPosition={SKY_SUN}
          turbidity={5}
          rayleigh={1.3}
          mieCoefficient={0.005}
          mieDirectionalG={0.85}
        />
      ) : (
        <>
          <color attach="background" args={['#0a1224']} />
          <Stars radius={140} depth={60} count={4000} factor={4} saturation={0} fade speed={0.5} />
        </>
      )}

      <hemisphereLight args={[day ? '#e3f2ff' : '#5a6f9e', day ? '#6b8a45' : '#1a2618', day ? 1.05 : 0.38]} />
      <ambientLight intensity={day ? 0.25 : 0.12} />
      <directionalLight
        castShadow
        position={day ? SKY_SUN : [-12, 18, 6]}
        intensity={day ? 2.4 : 0.7}
        color={day ? '#fff4e0' : '#a9bcff'}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-24}
        shadow-camera-right={24}
        shadow-camera-top={24}
        shadow-camera-bottom={-24}
        shadow-camera-near={1}
        shadow-camera-far={80}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      />

      <Scenery phase={phase} />
      <Sparkles
        count={day ? 50 : 90}
        scale={[36, 7, 22]}
        position={[0, 3.5, 0]}
        size={day ? 2.5 : 5}
        speed={day ? 0.25 : 0.4}
        opacity={day ? 0.45 : 0.9}
        color={day ? '#fffbe0' : '#d8ff6a'}
      />

      {entries.map((entry) => (
        <SlideGroup
          key={entry.greenhouse.id}
          role={entry.role}
          exitDir={entry.exitDir}
          enterFrom={enterFrom}
          dragRef={dragRef}
          reducedMotion={reducedMotion}
          onDone={() => onLeft(entry.greenhouse.id)}
        >
          <Greenhouse
            greenhouse={entry.greenhouse}
            layout={
              entry.role === 'active' ? activeLayout : layoutGreenhouse(entry.greenhouse.devices.length)
            }
            selectedId={entry.role === 'active' ? selectedId : null}
            hoverId={entry.role === 'active' ? hoverId : null}
            criticalDevices={criticalDevices}
            interactive={entry.role === 'active'}
            phase={phase}
            labelBus={labelBus}
            onSelect={onSelect}
            onHover={onHover}
          />
        </SlideGroup>
      ))}

      <CameraRig
        layout={activeLayout}
        focus={focus}
        transitioning={entries.length > 1}
        reducedMotion={reducedMotion}
      />
      {/* 必須在 CameraRig 之後訂閱 useFrame，才會用到本 frame 更新後的鏡頭 */}
      <LabelProjector busRef={labelBus} />
    </>
  );
}

/** 每個 frame 把已註冊的錨點投影成螢幕座標，寫入對應 DOM 標籤（不觸發 React render）。 */
function LabelProjector({ busRef }: { busRef: RefObject<LabelBus | null> }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    if (busRef.current) projectLabels(busRef.current, camera, size, v);
  });
  return null;
}

interface SlideProps {
  role: SceneEntry['role'];
  exitDir: 1 | -1;
  enterFrom: -1 | 0 | 1;
  dragRef: RefObject<DragState>;
  reducedMotion: boolean;
  onDone: () => void;
  children: ReactNode;
}

/**
 * useFrame 執行順序（數字小的先執行；負值不會關閉自動繪製）：
 * 溫室位移 → 鏡頭 → 標籤投影（預設 0），確保標籤用的是本 frame 最終的位置。
 */
const FRAME_ORDER = { slide: -2, camera: -1 } as const;

/** 拖曳時每 px 對應的場景位移 */
const DRAG_UNITS_PER_PX = 0.022;

function SlideGroup({ role, exitDir, enterFrom, dragRef, reducedMotion, onDone, children }: SlideProps) {
  const ref = useRef<THREE.Group>(null);
  const finished = useRef(false);
  // 只在掛載時決定進場位置
  const [start] = useState(() => ({ x: enterFrom * SLIDE_DISTANCE, rise: enterFrom === 0 }));

  useLayoutEffect(() => {
    const g = ref.current;
    if (!g) return;
    g.position.set(start.x, start.rise ? -5 : 0, 0);
    g.scale.setScalar(start.rise ? 0.55 : 0.82);
  }, [start]);

  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    const drag = dragRef.current;
    const dragging = role === 'active' && drag.dragging;
    const targetX = role === 'active' ? drag.dx * DRAG_UNITS_PER_PX : exitDir * SLIDE_DISTANCE;
    const lambda = reducedMotion ? 30 : dragging ? 16 : role === 'active' ? 4 : 3.4;

    const prevX = g.position.x;
    g.position.x = THREE.MathUtils.lerp(prevX, targetX, dampAlpha(lambda, dt));
    const velocity = (g.position.x - prevX) / Math.max(dt, 1e-3);

    // 離中心越遠：沿弧線抬起、縮小；並依速度傾斜
    const far = Math.min(1, Math.abs(g.position.x) / SLIDE_DISTANCE);
    const a = dampAlpha(reducedMotion ? 30 : 5, dt);
    g.position.y = THREE.MathUtils.lerp(g.position.y, Math.sin(far * Math.PI) * 1.6, a);
    g.scale.setScalar(THREE.MathUtils.lerp(g.scale.x, 1 - far * 0.2, a));
    const tilt = reducedMotion ? 0 : THREE.MathUtils.clamp(velocity * 0.01, -0.32, 0.32);
    g.rotation.y = THREE.MathUtils.lerp(g.rotation.y, tilt, dampAlpha(6, dt));
    g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, -tilt * 0.15, dampAlpha(6, dt));

    if (role === 'active') {
      finished.current = false;
    } else if (!finished.current && Math.abs(g.position.x - targetX) < 0.5) {
      finished.current = true;
      onDone();
    }
  }, FRAME_ORDER.slide);

  return <group ref={ref}>{children}</group>;
}
