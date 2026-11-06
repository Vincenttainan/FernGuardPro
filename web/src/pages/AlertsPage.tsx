import { useSearchParams } from 'react-router';
import { errorMessage } from '../api/client';
import type { AlertFilters } from '../api/endpoints';
import type { Severity } from '../api/types';
import { AlertList } from '../components/AlertList/AlertList';
import { PageHeader } from '../components/layout/PageHeader';
import { useToast } from '../components/Toast/ToastProvider';
import { useGreenhouses } from '../hooks/useAdmin';
import { useAckAlert, useAlerts } from '../hooks/useAlerts';
import { useNow } from '../hooks/useNow';
import styles from './AlertsPage.module.css';

const STATUS_OPTIONS: { value: NonNullable<AlertFilters['status']>; label: string }[] = [
  { value: 'active', label: '進行中（待處理＋已確認）' },
  { value: 'firing', label: '待處理' },
  { value: 'acknowledged', label: '已確認' },
  { value: 'resolved', label: '已恢復' },
  { value: 'all', label: '全部' },
];

export function AlertsPage() {
  const [params, setParams] = useSearchParams();
  const now = useNow(5000);
  const toast = useToast();
  const greenhouses = useGreenhouses();
  const ack = useAckAlert();

  const filters: AlertFilters = {
    status: (params.get('status') as AlertFilters['status']) || 'active',
    severity: (params.get('severity') as Severity) || undefined,
    greenhouse: params.get('greenhouse') || undefined,
    limit: 200,
  };
  const alerts = useAlerts(filters);

  function update(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  const events = alerts.data ?? [];
  const firing = events.filter((e) => e.status === 'firing').length;

  return (
    <>
      <PageHeader
        title="告警中心"
        subtitle={<span>按「確認」表示已有人處理；critical 告警未確認時，系統每 30 分鐘會再通知一次。</span>}
      />

      <div className={`panel ${styles.filters}`} role="search">
        <label className="field">
          狀態
          <select
            className="select"
            value={filters.status}
            onChange={(e) => update('status', e.target.value)}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          嚴重度
          <select
            className="select"
            value={filters.severity ?? ''}
            onChange={(e) => update('severity', e.target.value)}
          >
            <option value="">全部</option>
            <option value="critical">嚴重</option>
            <option value="warning">注意</option>
          </select>
        </label>
        <label className="field">
          溫室
          <select
            className="select"
            value={filters.greenhouse ?? ''}
            onChange={(e) => update('greenhouse', e.target.value)}
          >
            <option value="">全部溫室</option>
            {greenhouses.data?.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.summary}>
          共 <strong>{events.length}</strong> 則
          {firing > 0 && (
            <>
              ，其中 <strong>{firing}</strong> 則待處理
            </>
          )}
        </div>
      </div>

      <section className="panel" aria-label="告警清單">
        {alerts.isPending ? (
          <div className="empty">載入中…</div>
        ) : alerts.isError ? (
          <div className="notice critical">無法載入告警：{errorMessage(alerts.error)}</div>
        ) : (
          <AlertList
            events={events}
            now={now}
            showTimeline
            emptyText={
              filters.status === 'active' ? '目前沒有進行中的告警，所有溫室狀態正常' : '沒有符合條件的告警'
            }
            ackPendingId={ack.isPending ? ack.variables : null}
            onAck={(id) =>
              ack.mutate(id, {
                onSuccess: () => toast.success('已確認告警', '恢復正常後會自動解除'),
                onError: (e) => toast.error('確認失敗', errorMessage(e)),
              })
            }
          />
        )}
      </section>
    </>
  );
}
