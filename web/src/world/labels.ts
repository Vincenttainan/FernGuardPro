/**
 * 3D 場景與 DOM 標籤之間的橋接。
 *
 * 不使用 drei <Html>（每個標籤各開一個 React root，與 React 19 的 commit 時序衝突）。
 * 改為：標籤留在主 React 樹，場景每個 frame 把 3D 錨點投影成螢幕座標，直接寫入標籤的 transform。
 */
import { useCallback, type RefObject } from 'react';
import type { Camera, Object3D, Vector3 } from 'three';

export interface LabelBus {
  /** key → 場景中的錨點（由 3D 元件註冊） */
  anchors: Map<string, Object3D>;
  /** key → DOM 標籤（由 HUD 註冊） */
  elements: Map<string, HTMLElement>;
}

export function createLabelBus(): LabelBus {
  return { anchors: new Map(), elements: new Map() };
}

export const ghLabelKey = (greenhouseId: string) => `gh:${greenhouseId}`;
export const zoneLabelKey = (deviceId: string) => `zone:${deviceId}`;

function useRegister<T>(
  busRef: RefObject<LabelBus | null>,
  key: string | null,
  kind: 'anchors' | 'elements',
) {
  return useCallback(
    (node: T | null) => {
      const b = busRef.current;
      if (!node || !b || !key) return;
      const map = b[kind] as Map<string, T>;
      map.set(key, node);
      return () => {
        if (map.get(key) === node) map.delete(key);
      };
    },
    [busRef, key, kind],
  );
}

/** 3D 端：把 group 註冊為錨點；key 為 null 時不註冊（例如正在離場的溫室） */
export function useLabelAnchor(busRef: RefObject<LabelBus | null>, key: string | null) {
  return useRegister<Object3D>(busRef, key, 'anchors');
}

/** DOM 端：把標籤元素註冊到 bus */
export function useLabelElement(busRef: RefObject<LabelBus | null>, key: string) {
  return useRegister<HTMLElement>(busRef, key, 'elements');
}

/** 依與鏡頭的距離縮放標籤（近大遠小，但限制範圍以保持可讀） */
export function labelScale(distance: number, base = 13): number {
  return Math.min(1.25, Math.max(0.55, base / Math.max(0.1, distance)));
}

/**
 * 把已註冊的錨點投影成螢幕座標並寫入 DOM 標籤的 transform。
 * 找不到錨點或位於鏡頭後方時隱藏。tmp 為重複使用的暫存向量。
 */
export function projectLabels(
  bus: LabelBus,
  camera: Camera,
  size: { width: number; height: number },
  tmp: Vector3,
): void {
  for (const [key, el] of bus.elements) {
    const anchor = bus.anchors.get(key);
    if (!anchor) {
      el.style.visibility = 'hidden';
      continue;
    }
    anchor.getWorldPosition(tmp);
    const scale = labelScale(tmp.distanceTo(camera.position), key.startsWith('gh:') ? 16 : 13);
    tmp.project(camera);
    if (tmp.z > 1) {
      el.style.visibility = 'hidden';
      continue;
    }
    const x = (tmp.x * 0.5 + 0.5) * size.width;
    const y = (-tmp.y * 0.5 + 0.5) * size.height;
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    el.style.visibility = 'visible';
  }
}
