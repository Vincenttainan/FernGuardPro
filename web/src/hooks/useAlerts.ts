import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AlertFilters } from '../api/endpoints';
import { api } from '../api/endpoints';
import type { AlertRule } from '../api/types';
import { POLL } from './intervals';
import { keys } from './keys';

export function useAlerts(filters: AlertFilters = { status: 'active' }) {
  return useQuery({
    queryKey: keys.alerts(filters),
    queryFn: () => api.alerts(filters),
    refetchInterval: POLL.alerts,
  });
}

export function useAckAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.ackAlert(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.allAlerts });
      void qc.invalidateQueries({ queryKey: keys.overview });
      void qc.invalidateQueries({ queryKey: ['device'] });
    },
  });
}

export function useAlertRules(greenhouseId: string | undefined) {
  return useQuery({
    queryKey: keys.alertRules(greenhouseId ?? ''),
    queryFn: () => api.alertRules(greenhouseId as string),
    enabled: !!greenhouseId,
  });
}

export function useSaveAlertRules(greenhouseId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rules: AlertRule[]) => api.saveAlertRules(greenhouseId, rules),
    onSuccess: (rules) => {
      qc.setQueryData(keys.alertRules(greenhouseId), rules);
      void qc.invalidateQueries({ queryKey: ['device'] });
      void qc.invalidateQueries({ queryKey: ['audit'] });
    },
  });
}
