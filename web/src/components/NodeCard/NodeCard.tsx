import { Link } from 'react-router';
import type { OverviewDevice } from '../../api/types';
import { fmtAgo, fmtNumber } from '../../lib/format';
import { isFresh, nodeHealth } from '../../lib/status';
import { Sparkline } from '../Sparkline/Sparkline';
import { StatusBadge } from '../StatusBadge/StatusBadge';
import styles from './NodeCard.module.css';

interface Props {
  device: OverviewDevice;
  hasCritical: boolean;
}

/** 總覽頁的節點卡片：整體狀態、主要數值、24 小時溫度迷你曲線。 */
export function NodeCard({ device, hasCritical }: Props) {
  const health = nodeHealth(device.presence, device.active_alerts, hasCritical);
  const latest = device.latest;
  const sensors = new Set(device.capabilities.sensors);
  const stale = !isFresh(device.presence);

  const readings = [
    sensors.has('temperature') && {
      key: 'temperature',
      icon: '🌡️',
      value: fmtNumber(latest?.temperature, 1),
      unit: '°C',
    },
    sensors.has('humidity') && {
      key: 'humidity',
      icon: '💧',
      value: fmtNumber(latest?.humidity, 0),
      unit: '%',
    },
    sensors.has('light') && { key: 'light', icon: '☀️', value: fmtNumber(latest?.light_raw, 0), unit: '' },
    sensors.has('soil') && { key: 'soil', icon: '🪴', value: fmtNumber(latest?.soil_raw, 0), unit: '' },
  ].filter(Boolean) as { key: string; icon: string; value: string; unit: string }[];

  return (
    <Link to={`/devices/${device.id}`} className={`${styles.card} ${styles[health.tone]}`}>
      <div className={styles.head}>
        <div>
          <div className={styles.name}>{device.name}</div>
          <div className={styles.meta}>
            {device.zone || device.id}
            {device.is_simulated && <span className={styles.sim}>模擬</span>}
          </div>
        </div>
        <StatusBadge status={health} size="sm" />
      </div>

      <dl className={`${styles.readings} ${stale ? styles.stale : ''}`}>
        {readings.map((r) => (
          <div key={r.key} className={styles.reading}>
            <dt aria-hidden>{r.icon}</dt>
            <dd className="tabular">
              {r.value}
              {r.unit && <span className={styles.unit}>{r.unit}</span>}
            </dd>
          </div>
        ))}
      </dl>

      {sensors.has('temperature') && (
        <Sparkline points={device.spark} unit="°C" label={`${device.name} 溫度`} />
      )}

      <div className={styles.foot}>
        <span>{device.presence === 'never' ? '尚未上線' : `更新於 ${fmtAgo(device.age_s)}`}</span>
        <span className={styles.more}>查看詳情 →</span>
      </div>
    </Link>
  );
}
