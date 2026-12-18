/** 輪詢間隔（毫秒）。即時值可用 VITE_POLL_INTERVAL_MS 調整。 */
const live = Number(import.meta.env.VITE_POLL_INTERVAL_MS) || 2000;

export const POLL = {
  live, // 即時數值
  control: 3000, // 控制狀態
  overview: 5000, // 總覽
  alerts: 5000, // 告警
  history: 30000, // 歷史曲線
  audit: 15000,
  photos: 10000, // 巡檢照片
} as const;
