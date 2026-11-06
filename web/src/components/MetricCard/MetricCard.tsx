import type { ReactNode } from 'react';
import styles from './MetricCard.module.css';

interface Props {
  icon: string;
  label: string;
  value: string;
  unit: string;
  note?: string;
  /** 資料過期時數值變灰 */
  stale?: boolean;
  /** 告警中：左側加上狀態色條 */
  alert?: 'warning' | 'critical' | null;
  extra?: ReactNode;
}

export function MetricCard({ icon, label, value, unit, note, stale, alert, extra }: Props) {
  return (
    <div
      className={`${styles.card} ${stale ? styles.stale : ''} ${alert ? styles[alert] : ''}`}
      aria-label={`${label} ${value} ${unit}`}
    >
      <div className={styles.head}>
        <span className={styles.label}>{label}</span>
        <span className={styles.icon} aria-hidden>
          {icon}
        </span>
      </div>
      <div className={styles.value}>
        {value}
        <span className={styles.unit}>{unit}</span>
      </div>
      <div className={styles.foot}>
        {note && <span className={styles.note}>{note}</span>}
        {extra}
      </div>
    </div>
  );
}
