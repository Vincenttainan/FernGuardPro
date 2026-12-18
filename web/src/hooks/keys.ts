/** 所有 query key 集中定義；mutation 成功後用這些 key 讓相關資料重新取得。 */
import type { AlertFilters } from '../api/endpoints';
import type { HistoryMetric } from '../api/types';

export const keys = {
  me: ['auth', 'me'] as const,
  overview: ['overview'] as const,
  greenhouses: ['greenhouses'] as const,
  greenhouse: (id: string) => ['greenhouses', id] as const,
  alertRules: (greenhouseId: string) => ['greenhouses', greenhouseId, 'alert-rules'] as const,
  cropProfiles: ['crop-profiles'] as const,
  devices: ['devices'] as const,
  device: (id: string) => ['device', id] as const,
  deviceLatest: (id: string) => ['device', id, 'latest'] as const,
  deviceControl: (id: string) => ['device', id, 'control'] as const,
  deviceSettings: (id: string) => ['device', id, 'settings'] as const,
  deviceRules: (id: string) => ['device', id, 'alert-rules'] as const,
  history: (id: string, metric: HistoryMetric, hours: number) =>
    ['device', id, 'history', metric, hours] as const,
  alerts: (filters: AlertFilters) => ['alerts', filters] as const,
  allAlerts: ['alerts'] as const,
  audit: (params: Record<string, unknown>) => ['audit', params] as const,
  notifications: ['notifications'] as const,
  patrolPhotos: ['patrol-photos'] as const,
};
