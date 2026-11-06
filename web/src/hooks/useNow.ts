import { useEffect, useState } from 'react';

/** 目前 epoch 秒，每 intervalMs 更新一次（顯示「n 秒前」、圖表時間範圍用）。 */
export function useNow(intervalMs = 5000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}
