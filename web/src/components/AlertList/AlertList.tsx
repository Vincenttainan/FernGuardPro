import { Link } from 'react-router';
import type { AlertEvent } from '../../api/types';
import { fmtDateTime, fmtDuration } from '../../lib/format';
import { ALERT_STATUS_DISPLAY, SEVERITY_DISPLAY } from '../../lib/status';
import { StatusIcon } from '../StatusIcon/StatusIcon';
import { StatusBadge } from '../StatusBadge/StatusBadge';
import styles from './AlertList.module.css';

interface Props {
  events: AlertEvent[];
  now: number;
  onAck?: (id: number) => void;
  ackPendingId?: number | null;
  /** 在節點頁中不需要再顯示裝置名稱 */
  showDevice?: boolean;
  /** 顯示確認／解除時間軸 */
  showTimeline?: boolean;
  emptyText?: string;
}

export function AlertList({
  events,
  now,
  onAck,
  ackPendingId,
  showDevice = true,
  showTimeline = false,
  emptyText = '目前沒有進行中的告警',
}: Props) {
  if (!events.length) {
    return (
      <div className={styles.empty}>
        <StatusIcon name="ok" /> {emptyText}
      </div>
    );
  }
  return (
    <ul className={styles.list}>
      {events.map((e) => {
        const severity = SEVERITY_DISPLAY[e.severity];
        const status = ALERT_STATUS_DISPLAY[e.status];
        const end = e.resolved_at ?? now;
        return (
          <li
            key={e.id}
            className={`${styles.item} ${styles[e.status === 'resolved' ? 'good' : severity.tone]}`}
          >
            <div className={styles.main}>
              <div className={styles.badges}>
                <StatusBadge status={severity} size="sm" />
                <StatusBadge status={status} size="sm" />
                <span className={styles.metric}>{e.metric_label}</span>
              </div>
              <div className={styles.message}>{e.message}</div>
              <div className={styles.meta}>
                {showDevice && (
                  <Link to={`/devices/${e.device_id}`}>
                    {e.greenhouse_name}／{e.device_name}
                  </Link>
                )}
                <span>開始 {fmtDateTime(e.started_at)}</span>
                <span>持續 {fmtDuration(end - e.started_at)}</span>
              </div>
              {showTimeline && (
                <ol className={styles.timeline}>
                  <li>
                    <StatusIcon name="firing" /> {fmtDateTime(e.started_at)} 觸發
                  </li>
                  {e.acknowledged_at && (
                    <li>
                      <StatusIcon name="acknowledged" /> {fmtDateTime(e.acknowledged_at)} 由{' '}
                      {e.acknowledged_by} 確認
                    </li>
                  )}
                  {e.resolved_at && (
                    <li>
                      <StatusIcon name="resolved" /> {fmtDateTime(e.resolved_at)} 恢復正常
                    </li>
                  )}
                </ol>
              )}
            </div>
            {onAck && e.status === 'firing' && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onAck(e.id)}
                disabled={ackPendingId === e.id}
              >
                確認
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
