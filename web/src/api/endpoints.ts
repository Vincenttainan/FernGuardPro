/** 每個 API 一個函式。URL 只出現在這個檔案。 */
import { apiRequest } from './client';
import type {
  AlertEvent,
  AlertRule,
  AuditEntry,
  ControlCommand,
  ControlSettings,
  ControlState,
  CreatedDevice,
  CropProfile,
  Device,
  DeviceDetail,
  Greenhouse,
  GreenhouseDetail,
  HistoryMetric,
  HistoryResponse,
  NotificationChannel,
  Overview,
  ProfilePreview,
  Severity,
  User,
} from './types';

const enc = encodeURIComponent;

export interface AlertFilters {
  status?: 'active' | 'firing' | 'acknowledged' | 'resolved' | 'all';
  greenhouse?: string;
  device?: string;
  severity?: Severity;
  limit?: number;
}

function query(params: Record<string, string | number | undefined>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  if (!entries.length) return '';
  return '?' + entries.map(([k, v]) => `${enc(k)}=${enc(String(v))}`).join('&');
}

export const api = {
  // auth
  me: () => apiRequest<User>('/auth/me'),
  login: (username: string, password: string) =>
    apiRequest<User>('/auth/login', {
      method: 'POST',
      body: { username, password },
      skipUnauthorizedRedirect: true,
    }),
  logout: () => apiRequest<{ logged_out: boolean }>('/auth/logout', { method: 'POST', body: {} }),

  // overview & greenhouses
  overview: () => apiRequest<Overview>('/overview'),
  greenhouses: () => apiRequest<Greenhouse[]>('/greenhouses'),
  greenhouse: (id: string) => apiRequest<GreenhouseDetail>(`/greenhouses/${enc(id)}`),
  createGreenhouse: (body: { id: string; name: string; location?: string }) =>
    apiRequest<Greenhouse>('/greenhouses', { method: 'POST', body }),
  alertRules: (greenhouseId: string) =>
    apiRequest<AlertRule[]>(`/greenhouses/${enc(greenhouseId)}/alert-rules`),
  saveAlertRules: (greenhouseId: string, rules: AlertRule[]) =>
    apiRequest<AlertRule[]>(`/greenhouses/${enc(greenhouseId)}/alert-rules`, {
      method: 'PUT',
      body: { rules },
    }),
  applyProfile: (greenhouseId: string, profileId: string, preview: boolean) =>
    apiRequest<ProfilePreview>(`/greenhouses/${enc(greenhouseId)}/apply-profile`, {
      method: 'POST',
      body: { profile_id: profileId, preview },
    }),
  cropProfiles: () => apiRequest<CropProfile[]>('/crop-profiles'),

  // devices
  devices: () => apiRequest<Device[]>('/devices'),
  device: (id: string) => apiRequest<DeviceDetail>(`/devices/${enc(id)}/latest`),
  createDevice: (body: {
    id: string;
    greenhouse_id: string;
    name: string;
    zone?: string;
    capabilities?: Device['capabilities'];
    is_simulated?: boolean;
  }) => apiRequest<CreatedDevice>('/devices', { method: 'POST', body }),
  updateDevice: (id: string, body: Partial<Pick<Device, 'name' | 'zone' | 'capabilities'>>) =>
    apiRequest<Device>(`/devices/${enc(id)}`, { method: 'PATCH', body }),
  deleteDevice: (id: string) => apiRequest<{ deleted: string }>(`/devices/${enc(id)}`, { method: 'DELETE' }),
  rotateKey: (id: string) =>
    apiRequest<{ device_id: string; api_key: string }>(`/devices/${enc(id)}/rotate-key`, {
      method: 'POST',
      body: {},
    }),
  control: (id: string) => apiRequest<ControlState>(`/devices/${enc(id)}/control`),
  sendControl: (id: string, command: ControlCommand) =>
    apiRequest<ControlState>(`/devices/${enc(id)}/control`, { method: 'POST', body: command }),
  settings: (id: string) => apiRequest<ControlSettings>(`/devices/${enc(id)}/settings`),
  saveSettings: (id: string, settings: ControlSettings) =>
    apiRequest<ControlSettings>(`/devices/${enc(id)}/settings`, { method: 'PUT', body: settings }),
  history: (id: string, metric: HistoryMetric, hours: number) =>
    apiRequest<HistoryResponse>(`/devices/${enc(id)}/history${query({ metric, hours })}`),
  deviceRules: (id: string) => apiRequest<AlertRule[]>(`/devices/${enc(id)}/alert-rules`),

  // alerts
  alerts: (filters: AlertFilters = {}) => apiRequest<AlertEvent[]>(`/alerts${query({ ...filters })}`),
  ackAlert: (id: number) => apiRequest<AlertEvent>(`/alerts/${id}/ack`, { method: 'POST', body: {} }),

  // audit & notifications
  audit: (params: { device?: string; greenhouse?: string; limit?: number }) =>
    apiRequest<AuditEntry[]>(`/audit${query(params)}`),
  notificationChannels: () => apiRequest<{ channels: NotificationChannel[] }>('/notifications'),
  testNotification: () =>
    apiRequest<{ results: { channel: string; ok: boolean; error: string | null }[] }>('/notifications/test', {
      method: 'POST',
      body: {},
    }),
};
