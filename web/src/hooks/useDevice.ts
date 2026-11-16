/** 單一節點：最新資料、控制、門檻、歷史曲線、生效中的告警規則。 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/endpoints';
import type { ControlCommand, ControlSettings, HistoryMetric } from '../api/types';
import { POLL } from './intervals';
import { keys } from './keys';

/** 最新數值、在線狀態、進行中告警、控制門檻（每 2 秒）。 */
export function useDeviceLatest(deviceId: string) {
  return useQuery({
    queryKey: keys.deviceLatest(deviceId),
    queryFn: () => api.device(deviceId),
    refetchInterval: POLL.live,
  });
}

export function useDeviceControl(deviceId: string) {
  return useQuery({
    queryKey: keys.deviceControl(deviceId),
    queryFn: () => api.control(deviceId),
    refetchInterval: POLL.control,
  });
}

/** 送出 AUTO/MANUAL、LED、風扇、水泵指令；成功後更新控制狀態並重新取得最新資料。 */
export function useSendControl(deviceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (command: ControlCommand) => api.sendControl(deviceId, command),
    onSuccess: (state) => {
      qc.setQueryData(keys.deviceControl(deviceId), state);
      void qc.invalidateQueries({ queryKey: keys.deviceLatest(deviceId) });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useSaveDeviceSettings(deviceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: ControlSettings) => api.saveSettings(deviceId, settings),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.device(deviceId) });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useHistory(deviceId: string, metric: HistoryMetric, hours: number) {
  return useQuery({
    queryKey: keys.history(deviceId, metric, hours),
    queryFn: () => api.history(deviceId, metric, hours),
    refetchInterval: POLL.history,
    placeholderData: keepPreviousData, // 切換項目時保留舊圖，避免閃爍
  });
}

/** 此裝置實際生效的告警規則（畫門檻線用） */
export function useDeviceRules(deviceId: string) {
  return useQuery({ queryKey: keys.deviceRules(deviceId), queryFn: () => api.deviceRules(deviceId) });
}
