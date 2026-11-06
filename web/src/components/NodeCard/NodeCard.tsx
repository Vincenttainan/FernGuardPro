import { ArrowRight } from '@phosphor-icons/react';
import { Link } from 'react-router';
import type { LatestReading, OverviewDevice, SensorKey } from '../../api/types';
import { SENSOR_META, fmtAgo, fmtNumber } from '../../lib/format';
import { SENSOR_ICON } from '../../lib/icons';
import { isFresh, nodeHealth } from '../../lib/status';
import { Sparkline } from '../Sparkline/Sparkline';
import { StatusBadge } from '../StatusBadge/StatusBadge';
import { StatusIcon } from '../StatusIcon/StatusIcon';
import styles from './NodeCard.module.css';

interface Props {
  device: OverviewDevice;
  hasCritical: boolean;
}

/** 卡片上的簡稱（完整名稱見 SENSOR_META） */
const SHORT_LABEL: Record<SensorKey, string> = {
  temperature: '溫度',
  humidity: '濕度',
  light: '光照',
  soil: '土壤',
  tds: 'TDS',
};

const VALUE: Record<SensorKey, (l: LatestReading) => number | null> = {
  temperature: (l) => l.temperature,
  humidity: (l) => l.humidity,
  light: (l) => l.light_raw,
  soil: (l) => l.soil_raw,
  tds: (l) => l.tds_ppm,
};

/**
 * 總覽頁的節點卡片：整體狀態、各感測值（圖示＋文字標籤＋單位，不只靠圖示辨識）、24 小時溫度迷你曲線。
 */
export function NodeCard({ device, hasCritical }: Props) {
  const health = nodeHealth(device.presence, device.active_alerts, hasCritical);
  const latest = device.latest;
  const stale = !isFresh(device.presence);
  const hasTemp = device.capabilities.sensors.includes('temperature');
  const sparkValues = device.spark.map((p) => p.value);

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

      {!latest ? (
        <p className={styles.noData}>
          <StatusIcon name="never" /> 尚未收到任何資料，請確認裝置已開機並連上 Wi-Fi
        </p>
      ) : (
        <dl className={`${styles.readings} ${stale ? styles.stale : ''}`}>
          {device.capabilities.sensors.map((key) => {
            const Glyph = SENSOR_ICON[key];
            const meta = SENSOR_META[key];
            return (
              <div key={key} className={styles.reading}>
                <dt>
                  <Glyph aria-hidden weight="bold" className={styles.glyph} />
                  {SHORT_LABEL[key]}
                </dt>
                <dd className="tabular">
                  {fmtNumber(VALUE[key](latest), meta.digits)}
                  <span className={styles.unit}>{meta.unit}</span>
                </dd>
              </div>
            );
          })}
        </dl>
      )}

      {hasTemp && latest && (
        <div className={styles.trend}>
          <div className={styles.trendHead}>
            <span>24 小時溫度</span>
            {sparkValues.length > 1 && (
              <span className="tabular">
                {fmtNumber(Math.min(...sparkValues), 1)}–{fmtNumber(Math.max(...sparkValues), 1)} °C
              </span>
            )}
          </div>
          <Sparkline points={device.spark} unit="°C" label={`${device.name} 溫度`} />
        </div>
      )}

      <div className={styles.foot}>
        <span>{device.presence === 'never' ? '尚未上線' : `更新於 ${fmtAgo(device.age_s)}`}</span>
        <span className={styles.more}>
          查看詳情 <ArrowRight aria-hidden weight="bold" />
        </span>
      </div>
    </Link>
  );
}
