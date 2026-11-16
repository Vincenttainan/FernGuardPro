import { ArrowsClockwise } from '@phosphor-icons/react';
import type { Mode } from '../../api/types';
import styles from './ModeSwitch.module.css';

interface Props {
  mode: Mode;
  reportedMode: Mode | null;
  fresh: boolean;
  pending: boolean;
  canManual: boolean;
  onSelect: (mode: Mode) => void;
}

/**
 * AUTO／MANUAL 切換。
 * 「指令模式」（網頁下達）與「ESP32 實際模式」（裝置回報）分開顯示，兩者不一致代表裝置尚未同步。
 */
export function ModeSwitch({ mode, reportedMode, fresh, pending, canManual, onSelect }: Props) {
  const synced = !fresh || reportedMode === null || reportedMode === mode;
  const manualDisabledReason = !canManual
    ? '此裝置沒有可控制的設備'
    : !fresh
      ? '裝置資料過期，無法手動控制'
      : '';
  return (
    <div className={styles.wrap}>
      <div className={styles.segmented} role="radiogroup" aria-label="控制模式">
        <button
          type="button"
          role="radio"
          aria-checked={mode === 'AUTO'}
          className={mode === 'AUTO' ? styles.active : ''}
          disabled={pending}
          onClick={() => mode !== 'AUTO' && onSelect('AUTO')}
        >
          AUTO 自動
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={mode === 'MANUAL'}
          className={mode === 'MANUAL' ? styles.active : ''}
          disabled={pending || !!manualDisabledReason}
          title={manualDisabledReason || undefined}
          onClick={() => mode !== 'MANUAL' && onSelect('MANUAL')}
        >
          MANUAL 手動
        </button>
      </div>
      <div className={styles.reported}>
        ESP32 實際模式：
        <strong>{fresh ? (reportedMode ?? '—') : '資料過期'}</strong>
        {!synced && (
          <span className={styles.syncing}>
            <ArrowsClockwise aria-hidden weight="bold" className="spin" /> 等待裝置同步
          </span>
        )}
      </div>
      {manualDisabledReason && canManual && <div className={styles.hint}>{manualDisabledReason}</div>}
    </div>
  );
}
