import { ArrowRight } from '@phosphor-icons/react';
import { CROP_ICON as CropIcon } from '../lib/icons';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../api/client';
import { AlertList } from '../components/AlertList/AlertList';
import { PageHeader } from '../components/layout/PageHeader';
import { NodeCard } from '../components/NodeCard/NodeCard';
import { StatusBadge } from '../components/StatusBadge/StatusBadge';
import { StatusIcon } from '../components/StatusIcon/StatusIcon';
import { useToast } from '../components/Toast/ToastProvider';
import { useOverview } from '../hooks/useAdmin';
import { useNow } from '../hooks/useNow';
import { useAckAlert } from '../hooks/useAlerts';
import { fmtAgo } from '../lib/format';
import styles from './OverviewPage.module.css';

export function OverviewPage() {
  const overview = useOverview();
  const ack = useAckAlert();
  const toast = useToast();
  const data = overview.data;
  const now = useNow(1000);

  const criticalDevices = useMemo(
    () =>
      new Set((data?.active_alerts ?? []).filter((e) => e.severity === 'critical').map((e) => e.device_id)),
    [data],
  );

  if (overview.isPending) return <div className="empty">載入中…</div>;
  if (overview.isError || !data)
    return <div className="notice critical">無法載入總覽：{errorMessage(overview.error)}</div>;

  const { kpi } = data;
  const updatedAgo = Math.max(0, now - data.generated_at);

  return (
    <>
      <PageHeader title="溫室總覽" subtitle={<span>每 5 秒自動更新・最後更新 {fmtAgo(updatedAgo)}</span>} />

      <section className={styles.kpis} aria-label="系統摘要">
        <div className={styles.kpi}>
          <span className={styles.kpiLabel}>在線節點</span>
          <span className={styles.kpiValue}>
            {kpi.devices_online}
            <small> / {kpi.devices_total}</small>
          </span>
          <span className={styles.kpiNote}>
            {kpi.devices_total - kpi.devices_online > 0
              ? `${kpi.devices_total - kpi.devices_online} 台未在線`
              : '全部節點正常回報'}
          </span>
        </div>
        <div className={`${styles.kpi} ${kpi.alerts_active ? styles.kpiWarn : ''}`}>
          <span className={styles.kpiLabel}>進行中告警</span>
          <span className={styles.kpiValue}>{kpi.alerts_active}</span>
          <span className={styles.kpiNote}>{kpi.alerts_unacknowledged} 則尚未確認</span>
        </div>
        <div className={`${styles.kpi} ${kpi.alerts_critical ? styles.kpiCritical : ''}`}>
          <span className={styles.kpiLabel}>嚴重告警</span>
          <span className={styles.kpiValue}>{kpi.alerts_critical}</span>
          <span className={styles.kpiNote}>
            {kpi.alerts_critical ? (
              <>
                <StatusIcon name="critical" /> 需要立即處理
              </>
            ) : (
              <>
                <StatusIcon name="ok" /> 無嚴重異常
              </>
            )}
          </span>
        </div>
        <div className={styles.kpi}>
          <span className={styles.kpiLabel}>溫室</span>
          <span className={styles.kpiValue}>{data.greenhouses.length}</span>
          <span className={styles.kpiNote}>
            {data.greenhouses
              .map((g) => g.crop_profile?.name)
              .filter(Boolean)
              .join('、') || '尚未設定作物'}
          </span>
        </div>
      </section>

      <div className={styles.layout}>
        <div className={styles.greenhouses}>
          {data.greenhouses.length === 0 && (
            <div className="panel empty">
              尚未建立任何溫室。請到 <Link to="/settings/devices">設定 → 裝置管理</Link> 新增。
            </div>
          )}
          {data.greenhouses.map((gh) => (
            <section key={gh.id} className={styles.greenhouse} aria-labelledby={`gh-${gh.id}`}>
              <div className={styles.ghHeader}>
                <div>
                  <h2 id={`gh-${gh.id}`}>{gh.name}</h2>
                  <div className="muted small">
                    {gh.crop_profile ? (
                      <>
                        <CropIcon aria-hidden weight="bold" /> {gh.crop_profile.name}
                      </>
                    ) : (
                      '未設定作物'
                    )}
                    {gh.location && `・${gh.location}`}・{gh.devices.length} 個節點
                  </div>
                </div>
                {gh.active_alerts > 0 ? (
                  <StatusBadge
                    status={{ tone: 'serious', icon: 'warning', label: `${gh.active_alerts} 則告警` }}
                  />
                ) : (
                  <StatusBadge status={{ tone: 'good', icon: 'ok', label: '狀態正常' }} />
                )}
              </div>
              {gh.devices.length === 0 ? (
                <div className="empty">此溫室尚無節點</div>
              ) : (
                <div className={styles.nodes}>
                  {gh.devices.map((d) => (
                    <NodeCard key={d.id} device={d} hasCritical={criticalDevices.has(d.id)} />
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>

        <aside className={`panel ${styles.alerts}`} aria-labelledby="active-alerts">
          <div className="panel-header">
            <div>
              <h2 id="active-alerts" className="panel-title">
                進行中告警
              </h2>
              <p className="panel-hint">依觸發時間排序</p>
            </div>
            <Link to="/alerts" className="small">
              告警中心 <ArrowRight aria-hidden weight="bold" />
            </Link>
          </div>
          <AlertList
            events={data.active_alerts}
            now={data.generated_at}
            ackPendingId={ack.isPending ? ack.variables : null}
            onAck={(id) =>
              ack.mutate(id, {
                onSuccess: () => toast.success('已確認告警'),
                onError: (e) => toast.error('確認失敗', errorMessage(e)),
              })
            }
          />
        </aside>
      </div>
    </>
  );
}
