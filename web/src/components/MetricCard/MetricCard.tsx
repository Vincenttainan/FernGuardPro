import type { ReactNode } from 'react';
import type { Icon } from '../../lib/icons';
import { SEVERITY_DISPLAY } from '../../lib/status';
import { StatusIcon } from '../StatusIcon/StatusIcon';
import styles from './MetricCard.module.css';

interface Props {
  icon: Icon;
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

export function MetricCard({ icon: Glyph, label, value, unit, note, stale, alert, extra }: Props) {
  return (
    <div
      className={`${styles.card} ${stale ? styles.stale : ''} ${alert ? styles[alert] : ''}`}
      aria-label={`${label} ${value} ${unit}${alert ? `，${SEVERITY_DISPLAY[alert].label}告警中` : ''}`}
    >
      <div className={styles.head}>
        <span className={styles.label}>{label}</span>
        <span className={styles.icon} aria-hidden>
          <Glyph weight="duotone" size={22} />
        </span>
      </div>
      <div className={styles.value}>
        {value}
        <span className={styles.unit}>{unit}</span>
      </div>
      <div className={styles.foot}>
        {alert && (
          <span className={`${styles.alertTag} ${styles[`${alert}Tag`]}`}>
            <StatusIcon name={SEVERITY_DISPLAY[alert].icon} /> {SEVERITY_DISPLAY[alert].label}超標
          </span>
        )}
        {note && <span className={styles.note}>{note}</span>}
        {extra}
      </div>
    </div>
  );
}
