/**
 * 點擊苗床後滑入的區域面板：即時環境數值（數值條動畫）、設備狀態、進行中告警。
 * 進入後改用單一節點 API（每 2 秒），比總覽（每 5 秒）更即時；載入前先用總覽資料。
 */
import { ArrowRight, X } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import type { ActuatorKey, AlertEvent, LatestReading, OverviewDevice, SensorKey } from '../api/types';
import { useDeviceLatest } from '../hooks/useDevice';
import { useNow } from '../hooks/useNow';
import { SENSOR_META, fmtAgo, fmtNumber, soilLevel } from '../lib/format';
import { ACTUATOR_ICON, SENSOR_ICON } from '../lib/icons';
import { SEVERITY_DISPLAY, isFresh, nodeHealth, presenceDisplay } from '../lib/status';
import { StatusIcon } from '../components/StatusIcon/StatusIcon';
import { GAUGE_RANGE, TONE_COLOR, gaugeRatio } from './layout';
import styles from './WorldPage.module.css';

interface Props {
  device: OverviewDevice;
  greenhouseName: string;
  hasCritical: boolean;
  compact: boolean;
  onClose: () => void;
}

const SENSOR_VALUE: Record<SensorKey, (l: LatestReading) => number | null> = {
  temperature: (l) => l.temperature,
  humidity: (l) => l.humidity,
  light: (l) => l.light_raw,
  soil: (l) => l.soil_raw,
  tds: (l) => l.tds_ppm,
};

const ACTUATOR_META: Record<ActuatorKey, { label: string; field: keyof LatestReading }> = {
  led: { label: '補光燈', field: 'led_state' },
  fan: { label: '風扇', field: 'fan_state' },
  pump: { label: '水泵', field: 'pump_state' },
};

export function ZonePanel({ device: base, greenhouseName, hasCritical, compact, onClose }: Props) {
  const detailQuery = useDeviceLatest(base.id);
  const detail = detailQuery.data;
  const device = detail ?? base;
  const now = useNow(1000);
  const latest = device.latest;
  const fresh = isFresh(device.presence);
  const health = nodeHealth(device.presence, device.active_alerts, hasCritical);
  const activeAlerts = (detail?.alerts ?? []).filter((a) => a.status !== 'resolved');
  const severityByMetric = new Map<string, AlertEvent['severity']>();
  for (const a of activeAlerts) {
    if (severityByMetric.get(a.metric) !== 'critical') severityByMetric.set(a.metric, a.severity);
  }
  const age = device.last_seen_at ? Math.max(0, now - device.last_seen_at) : null;
  const offset = compact ? { y: 60, x: 0 } : { x: 60, y: 0 };

  return (
    <motion.aside
      className={styles.panel}
      initial={{ opacity: 0, ...offset }}
      animate={{ opacity: 1, x: 0, y: 0 }}
      exit={{ opacity: 0, ...offset }}
      transition={{ type: 'spring', stiffness: 280, damping: 30 }}
      aria-label={`${device.name} 環境數值`}
      style={{ '--tone': TONE_COLOR[health.tone] } as CSSProperties}
    >
      <header className={styles.panelHead}>
        <div>
          <div className={styles.kicker}>
            {greenhouseName}・{device.zone || device.id}
          </div>
          <h2 className={styles.panelTitle}>{device.name}</h2>
          <div className={styles.panelMeta}>
            <span className={styles.healthPill}>
              <StatusIcon name={health.icon} /> {health.label}
            </span>
            <span>
              {presenceDisplay(device.presence).label}・
              {device.presence === 'never' ? '尚未上線' : `更新於 ${fmtAgo(age)}`}
            </span>
          </div>
        </div>
        <button type="button" className={styles.close} onClick={onClose} aria-label="關閉區域面板（Esc）">
          <X aria-hidden weight="bold" size={18} />
        </button>
      </header>

      {!fresh && device.presence !== 'never' && (
        <div className={styles.staleNote} role="status">
          <StatusIcon name="stale" /> 資料可能已過期，數值僅供參考
        </div>
      )}

      <ul className={styles.metrics}>
        {device.capabilities.sensors.map((key, i) => {
          const meta = SENSOR_META[key];
          const Glyph = SENSOR_ICON[key];
          const value = latest ? SENSOR_VALUE[key](latest) : null;
          const severity = severityByMetric.get(key);
          const barColor = !fresh
            ? TONE_COLOR.neutral
            : severity === 'critical'
              ? TONE_COLOR.critical
              : severity === 'warning'
                ? TONE_COLOR.serious
                : TONE_COLOR.good;
          const soil = key === 'soil' && detail ? soilLevel(value, detail.settings.soil_dry) : null;
          return (
            <motion.li
              key={key}
              className={styles.metric}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08 + i * 0.05, duration: 0.3 }}
            >
              <span className={styles.metricIcon} aria-hidden>
                <Glyph weight="duotone" size={22} />
              </span>
              <div className={styles.metricBody}>
                <div className={styles.metricTop}>
                  <span className={styles.metricLabel}>{meta.label}</span>
                  <motion.span
                    key={fmtNumber(value, meta.digits)}
                    className={`${styles.metricValue} ${!fresh ? styles.muted : ''}`}
                    initial={{ opacity: 0.2, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35 }}
                  >
                    {fmtNumber(value, meta.digits)}
                    <small>{meta.unit}</small>
                  </motion.span>
                </div>
                <div className={styles.gauge}>
                  <motion.div
                    className={styles.gaugeFill}
                    style={{ background: barColor }}
                    initial={{ width: 0 }}
                    animate={{ width: `${gaugeRatio(value, GAUGE_RANGE[key]) * 100}%` }}
                    transition={{ type: 'spring', stiffness: 120, damping: 20 }}
                  />
                </div>
                <div className={styles.metricNote}>
                  {severity && (
                    <span className={styles.metricAlert}>
                      <StatusIcon name={SEVERITY_DISPLAY[severity].icon} /> {SEVERITY_DISPLAY[severity].label}
                    </span>
                  )}
                  {soil ? `土壤${soil.label}・` : ''}
                  {meta.note}
                </div>
              </div>
            </motion.li>
          );
        })}
      </ul>

      {device.capabilities.actuators.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>
            設備狀態
            {latest?.control_mode && <span className={styles.mode}>{latest.control_mode}</span>}
          </h3>
          <div className={styles.actuators}>
            {device.capabilities.actuators.map((key) => {
              const meta = ACTUATOR_META[key];
              const Glyph = ACTUATOR_ICON[key];
              const on = fresh && latest?.[meta.field] === true;
              return (
                <div key={key} className={`${styles.actuator} ${on ? styles.on : ''}`}>
                  <Glyph aria-hidden weight="duotone" size={22} />
                  <span>{meta.label}</span>
                  <strong>{!fresh ? '—' : on ? '運轉中' : '關閉'}</strong>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {activeAlerts.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>進行中告警</h3>
          <ul className={styles.alerts}>
            {activeAlerts.map((a) => (
              <li
                key={a.id}
                className={a.severity === 'critical' ? styles.alertCritical : styles.alertWarning}
              >
                <StatusIcon name={SEVERITY_DISPLAY[a.severity].icon} />
                <span>
                  {a.message}
                  <small>
                    {fmtAgo(now - a.started_at)}・{a.status === 'acknowledged' ? '已確認' : '待處理'}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link to={`/devices/${encodeURIComponent(device.id)}`} className={styles.cta}>
        開啟節點詳情（控制・歷史曲線） <ArrowRight aria-hidden weight="bold" />
      </Link>
    </motion.aside>
  );
}
