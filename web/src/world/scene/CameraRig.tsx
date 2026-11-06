/**
 * 遊戲式攝影機：
 * - 總覽：依溫室大小與畫面比例自動拉遠，滑鼠移動時有輕微視差
 * - 聚焦區域：平滑飛到該苗床前上方；寬螢幕時讓出右側面板空間，窄螢幕讓出下方面板空間
 * - 切換溫室：稍微拉遠，讓滑入／滑出更有層次
 */
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import type { GreenhouseLayout, ZoneSlot } from '../layout';
import { dampAlpha } from './random';

interface Props {
  layout: GreenhouseLayout;
  focus: ZoneSlot | null;
  transitioning: boolean;
  reducedMotion: boolean;
}

export function CameraRig({ layout, focus, transitioning, reducedMotion }: Props) {
  const look = useMemo(() => new THREE.Vector3(0, 0.8, 0), []);
  const goalPos = useMemo(() => new THREE.Vector3(), []);
  const goalLook = useMemo(() => new THREE.Vector3(), []);

  useFrame((state, dt) => {
    const { camera, size, pointer } = state;
    const aspect = size.width / Math.max(1, size.height);
    const wide = size.width >= 900;
    const px = reducedMotion ? 0 : pointer.x;
    const py = reducedMotion ? 0 : pointer.y;

    if (focus) {
      if (wide) {
        // 苗床放在畫面左側約 1/3，右側留給區域面板
        goalLook.set(focus.x + 1.5, 0.7, focus.z);
        goalPos.set(focus.x + 1.5 + px * 0.35, 3.7 + py * 0.2, focus.z + 4.9);
      } else {
        // 直式：由較高處俯視，苗床位於畫面上半部，下半部留給面板
        goalLook.set(focus.x, -0.2, focus.z + 1.6);
        goalPos.set(focus.x + px * 0.3, 5.6, focus.z + 5.2);
      }
    } else {
      // 依可視範圍決定距離：寬度或深度較大者為準，直式螢幕再拉遠
      const span = Math.max(layout.width, layout.depth * 1.35);
      const fit = Math.max(1, 1.45 / aspect);
      const dist = (span * 0.88 + 4.5) * fit + (transitioning ? 3 : 0);
      goalLook.set(0, 1, 0);
      goalPos.set(px * 1.4, dist * 0.6 + py * 0.7, dist * 0.92);
    }

    const a = dampAlpha(reducedMotion ? 20 : focus ? 3.2 : 2.6, dt);
    camera.position.lerp(goalPos, a);
    look.lerp(goalLook, a);
    camera.lookAt(look);
  }, -1); // 在標籤投影之前更新（見 WorldScene 的 FRAME_ORDER）

  return null;
}
