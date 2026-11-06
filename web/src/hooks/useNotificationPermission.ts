import { useSyncExternalStore } from 'react';

export type Permission = NotificationPermission | 'unsupported';

const listeners = new Set<() => void>();

function read(): Permission {
  return typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function requestNotificationPermission(): Promise<void> {
  if (read() === 'unsupported') return;
  await Notification.requestPermission();
  listeners.forEach((l) => l());
}

/** 瀏覽器通知權限（多個元件共用同一份狀態）。 */
export function useNotificationPermission() {
  const permission = useSyncExternalStore(subscribe, read, () => 'unsupported' as Permission);
  return { permission, requestPermission: requestNotificationPermission };
}
