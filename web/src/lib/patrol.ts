/** 巡檢照片頁的純邏輯：新鮮度、日期分組標題、依區域分組。 */
import type { PlantPhoto, PlantPhotoGroup } from '../api/types';
import { TIME_ZONE } from './format';
import type { StatusDisplay } from './status';

/** 最近一張照片距今多久 → 狀態標籤（顏色＋圖示＋文字）。 */
export function freshness(ageSeconds: number): StatusDisplay {
  if (ageSeconds < 6 * 3600) return { tone: 'good', icon: 'ok', label: '剛拍' };
  if (ageSeconds < 86400) return { tone: 'warning', icon: 'stale', label: '超過 6 小時' };
  return { tone: 'critical', icon: 'warning', label: `超過 ${Math.floor(ageSeconds / 86400)} 天未更新` };
}

const dayFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function ymd(epoch: number): [number, number, number] {
  const [y, m, d] = dayFmt
    .format(epoch * 1000)
    .split('-')
    .map(Number);
  return [y, m, d];
}

/** 時間軸的日期標題：今天、昨天、或「12 月 15 日」（以 Asia/Taipei 的日曆日計算）。 */
export function dayLabel(epoch: number, now: number): string {
  const [y, m, d] = ymd(epoch);
  const [ny, nm, nd] = ymd(now);
  const diff = Math.round((Date.UTC(ny, nm - 1, nd) - Date.UTC(y, m - 1, d)) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  return `${m} 月 ${d} 日`;
}

export interface PlantZoneGroup {
  key: string;
  title: string;
  subtitle: string;
  plants: PlantPhotoGroup[];
}

/** 依對應的節點（區域）分組，保留伺服器回傳的順序；沒有區域的植物放進「未指定區域」（排除 Demo 專用的 car）。 */
export function groupByZone(plants: PlantPhotoGroup[]): PlantZoneGroup[] {
  const groups = new Map<string, PlantZoneGroup>();
  for (const plant of plants) {
    if (plant.plant === 'car') continue;
    const device = plant.device;
    const key = device?.id ?? '';
    let group = groups.get(key);
    if (!group) {
      group = device
        ? {
            key,
            title: [device.greenhouse_name, device.zone].filter(Boolean).join('・') || device.name,
            subtitle: `${device.name}・${device.id}`,
            plants: [],
          }
        : {
            key,
            title: '未指定區域',
            subtitle: '尚未在 server/plant_map.json 設定這些植物的位置',
            plants: [],
          };
      groups.set(key, group);
    }
    group.plants.push(plant);
  }
  return [...groups.values()];
}

export interface CarCapture {
  plant: PlantPhotoGroup;
  /** 這株最新的一張自走車實拍 */
  photo: PlantPhoto;
  /** 這株的自走車實拍總張數 */
  count: number;
}

/** Demo 區塊：每株植物最新的自走車實拍（只算 source = car），保留伺服器回傳的順序。 */
export function latestCarCaptures(plants: PlantPhotoGroup[]): CarCapture[] {
  const captures: CarCapture[] = [];
  for (const plant of plants) {
    const cars = plant.photos.filter((p) => p.source === 'car');
    if (cars.length > 0) captures.push({ plant, photo: cars[0], count: cars.length });
  }
  return captures;
}
