import { useEffect, useRef } from 'react';
import { ApiError } from '../api/client';
import { useToast } from '../components/Toast/ToastProvider';
import { useAlerts } from './useAlerts';
import { useNotificationPermission } from './useNotificationPermission';

const GROUP_THRESHOLD = 3;

/**
 * 偵測新的 firing 告警 → 頁面 toast ＋ 瀏覽器通知（使用者允許時）。
 * 只能在 AppShell 使用一次，否則會重複通知。
 * 第一次載入的告警視為「已看過」，避免一打開頁面就跳出一堆通知。
 */
export function useAlertNotifier() {
  const toast = useToast();
  const alerts = useAlerts({ status: 'active' });
  const seen = useRef<Set<number> | null>(null);
  const { permission, requestPermission } = useNotificationPermission();

  useEffect(() => {
    if (!alerts.data) return;
    if (seen.current === null) {
      seen.current = new Set(alerts.data.map((e) => e.id));
      return;
    }
    const fresh = alerts.data.filter((e) => !seen.current!.has(e.id));
    fresh.forEach((e) => seen.current!.add(e.id));
    const firing = fresh.filter((e) => e.status === 'firing');
    // 同時出現多則（例如整座溫室斷電）時合併成一則，避免通知洗版
    if (firing.length >= GROUP_THRESHOLD) {
      const critical = firing.some((e) => e.severity === 'critical');
      const title = `${firing.length} 則新告警`;
      const message = firing.map((e) => `${e.device_name}：${e.metric_label}`).join('、');
      toast.show({ tone: critical ? 'critical' : 'serious', title, message }, 12000);
      if (permission === 'granted') {
        new Notification(`FernGuard Pro：${title}`, {
          body: message,
          tag: 'fernguard-group',
          icon: '/favicon.svg',
        });
      }
      return;
    }
    for (const event of firing) {
      const title = `${event.severity === 'critical' ? '嚴重告警' : '注意'}：${event.greenhouse_name ?? ''}／${event.device_name}`;
      toast.show(
        { tone: event.severity === 'critical' ? 'critical' : 'serious', title, message: event.message },
        10000,
      );
      if (permission === 'granted') {
        const n = new Notification(title, {
          body: event.message,
          tag: `fernguard-${event.id}`,
          icon: '/favicon.svg',
        });
        n.onclick = () => {
          window.focus();
          window.location.assign(`/devices/${event.device_id}`);
        };
      }
    }
  }, [alerts.data, toast, permission]);

  const connectionLost =
    alerts.isError && alerts.error instanceof ApiError && alerts.error.code === 'NETWORK_ERROR';

  return {
    activeCount: alerts.data?.length ?? 0,
    permission,
    requestPermission,
    connectionLost,
  };
}
