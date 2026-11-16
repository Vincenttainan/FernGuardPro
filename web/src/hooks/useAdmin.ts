/** 總覽與設定頁使用的資料：溫室、裝置、作物設定檔、操作紀錄、通知管道。 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/endpoints';
import { POLL } from './intervals';
import { keys } from './keys';

export function useOverview() {
  return useQuery({ queryKey: keys.overview, queryFn: api.overview, refetchInterval: POLL.overview });
}

export function useGreenhouses() {
  return useQuery({ queryKey: keys.greenhouses, queryFn: api.greenhouses });
}

export function useGreenhouse(id: string | undefined) {
  return useQuery({
    queryKey: keys.greenhouse(id ?? ''),
    queryFn: () => api.greenhouse(id as string),
    enabled: !!id,
  });
}

export function useDevices() {
  return useQuery({ queryKey: keys.devices, queryFn: api.devices, refetchInterval: POLL.overview });
}

export function useCropProfiles() {
  return useQuery({ queryKey: keys.cropProfiles, queryFn: api.cropProfiles, staleTime: Infinity });
}

export function useAudit(params: { device?: string; greenhouse?: string; limit?: number }) {
  return useQuery({
    queryKey: keys.audit(params),
    queryFn: () => api.audit(params),
    refetchInterval: POLL.audit,
  });
}

export function useNotificationChannels() {
  return useQuery({ queryKey: keys.notifications, queryFn: api.notificationChannels });
}

/** 新增／修改／刪除後，讓總覽、溫室、裝置清單全部重新取得。 */
function useInvalidateInventory() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: keys.greenhouses });
    void qc.invalidateQueries({ queryKey: keys.devices });
    void qc.invalidateQueries({ queryKey: keys.overview });
    void qc.invalidateQueries({ queryKey: ['audit'] });
  };
}

export function useCreateGreenhouse() {
  const invalidate = useInvalidateInventory();
  return useMutation({ mutationFn: api.createGreenhouse, onSuccess: invalidate });
}

export function useCreateDevice() {
  const invalidate = useInvalidateInventory();
  return useMutation({ mutationFn: api.createDevice, onSuccess: invalidate });
}

export function useDeleteDevice() {
  const invalidate = useInvalidateInventory();
  return useMutation({ mutationFn: api.deleteDevice, onSuccess: invalidate });
}

export function useRotateKey() {
  const invalidate = useInvalidateInventory();
  return useMutation({ mutationFn: api.rotateKey, onSuccess: invalidate });
}

export function useApplyProfile(greenhouseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ profileId, preview }: { profileId: string; preview: boolean }) =>
      api.applyProfile(greenhouseId, profileId, preview),
    onSuccess: (result) => {
      if (!result.applied) return;
      void qc.invalidateQueries({ queryKey: keys.greenhouses });
      void qc.invalidateQueries({ queryKey: keys.alertRules(greenhouseId) });
      void qc.invalidateQueries({ queryKey: keys.overview });
      void qc.invalidateQueries({ queryKey: ['device'] });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}

export function useTestNotification() {
  return useMutation({ mutationFn: api.testNotification });
}
