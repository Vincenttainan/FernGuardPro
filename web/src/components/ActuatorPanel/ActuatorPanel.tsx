import { ArrowsClockwise, CircleDashed } from '@phosphor-icons/react';
import type { ActuatorKey } from '../../api/types';
import { ACTUATOR_ICON, type Icon } from '../../lib/icons';
import { StatusIcon } from '../StatusIcon/StatusIcon';
import styles from './ActuatorPanel.module.css';

interface Props {
  actuators: ActuatorKey[];
  /** 網頁下達的指令狀態 */
  command: { led: boolean; fan: boolean };
  /** ESP32 最近一次回報的狀態 */
  reported: { led: boolean | null; fan: boolean | null; pump: boolean | null };
  manual: boolean;
  fresh: boolean;
  pending: boolean;
  pumpWaiting: boolean;
  pumpDuration: number;
  onToggle: (key: 'led' | 'fan', next: boolean) => void;
  onPump: () => void;
}

const META: Record<ActuatorKey, { icon: Icon; label: string; auto: string }> = {
  led: { icon: ACTUATOR_ICON.led, label: '補光 LED', auto: 'AUTO：依光照門檻開關' },
  fan: { icon: ACTUATOR_ICON.fan, label: '風扇 Relay', auto: 'AUTO：依溫度門檻開關' },
  pump: { icon: ACTUATOR_ICON.pump, label: '水泵 Relay', auto: 'AUTO：乾燥確認後限時運轉' },
};

function ReportedPill({ value, fresh }: { value: boolean | null; fresh: boolean }) {
  if (!fresh)
    return (
      <span className={`${styles.pill} ${styles.unknown}`}>
        <StatusIcon name="stale" /> 資料過期
      </span>
    );
  if (value === null)
    return (
      <span className={`${styles.pill} ${styles.unknown}`}>
        <CircleDashed aria-hidden weight="bold" size="1.1em" /> 尚無資料
      </span>
    );
  return value ? (
    <span className={`${styles.pill} ${styles.on}`}>
      <StatusIcon name="ok" /> 開啟
    </span>
  ) : (
    <span className={`${styles.pill} ${styles.off}`}>
      <CircleDashed aria-hidden weight="bold" size="1.1em" /> 關閉
    </span>
  );
}

/**
 * 設備操作與實際回報狀態。
 * - 非 MANUAL、資料過期、指令送出中 → 按鈕停用
 * - 水泵送出後顯示「等待裝置執行」直到下一筆回報，避免連按
 */
export function ActuatorPanel(props: Props) {
  const {
    actuators,
    command,
    reported,
    manual,
    fresh,
    pending,
    pumpWaiting,
    pumpDuration,
    onToggle,
    onPump,
  } = props;
  const disabled = !manual || !fresh || pending;
  const reason = !manual ? '切換到 MANUAL 才能手動操作' : !fresh ? '裝置資料過期' : '';

  return (
    <div className={styles.grid}>
      {actuators.map((key) => {
        const meta = META[key];
        const Glyph = meta.icon;
        return (
          <div key={key} className={styles.item}>
            <div className={styles.head}>
              <span className={styles.label}>
                <Glyph aria-hidden weight="duotone" size="1.25em" className={styles.glyph} /> {meta.label}
              </span>
              <ReportedPill value={reported[key]} fresh={fresh} />
            </div>
            <div className={styles.note}>{manual ? '實際狀態為 ESP32 最近回報，非負載回授' : meta.auto}</div>
            {key === 'pump' ? (
              <button
                type="button"
                className="btn btn-danger"
                disabled={disabled || pumpWaiting}
                title={reason || undefined}
                onClick={onPump}
              >
                {pumpWaiting ? (
                  <>
                    <ArrowsClockwise aria-hidden weight="bold" className="spin" /> 已送出，等待裝置執行
                  </>
                ) : (
                  `觸發水泵（${pumpDuration} 秒）`
                )}
              </button>
            ) : (
              <button
                type="button"
                className={`btn ${command[key] ? 'btn-primary' : ''}`}
                aria-pressed={command[key]}
                disabled={disabled}
                title={reason || undefined}
                onClick={() => onToggle(key, !command[key])}
              >
                指令：{command[key] ? 'ON（點擊關閉）' : 'OFF（點擊開啟）'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
