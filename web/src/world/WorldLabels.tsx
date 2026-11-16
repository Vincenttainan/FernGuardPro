/**
 * 浮在 3D 場景上的標籤（溫室名稱、各區域溫度）。位置由場景中的 LabelProjector 每個 frame 寫入，
 * 這裡只負責內容與狀態樣式。內容與下方區域按鈕重複，因此對輔助科技隱藏。
 * 聚焦某個區域時全部淡出（數值改由區域面板呈現，近距離的大標籤只會擋住畫面）。
 */
import { Warning } from '@phosphor-icons/react';
import { CROP_ICON as CropIcon } from '../lib/icons';
import type { CSSProperties, ReactNode, RefObject } from 'react';
import type { OverviewGreenhouse } from '../api/types';
import { fmtNumber } from '../lib/format';
import { ghLabelKey, useLabelElement, zoneLabelKey, type LabelBus } from './labels';
import styles from './labels.module.css';
import { TONE_COLOR, deviceTone } from './layout';

interface Props {
  greenhouse: OverviewGreenhouse;
  selectedId: string | null;
  hoverId: string | null;
  criticalDevices: Set<string>;
  bus: RefObject<LabelBus | null>;
}

export function WorldLabels({ greenhouse, selectedId, hoverId, criticalDevices, bus }: Props) {
  const focused = selectedId !== null;
  return (
    <div className={styles.layer} aria-hidden>
      <LabelSlot bus={bus} labelKey={ghLabelKey(greenhouse.id)} hidden={focused}>
        <div className={styles.ghTag}>
          {greenhouse.crop_profile && <CropIcon aria-hidden weight="bold" />}
          {greenhouse.name}
        </div>
      </LabelSlot>
      {greenhouse.devices.map((d) => {
        const offline = d.presence === 'offline' || d.presence === 'never';
        const tone = deviceTone(d, criticalDevices.has(d.id));
        return (
          <LabelSlot key={d.id} bus={bus} labelKey={zoneLabelKey(d.id)} hidden={focused}>
            <div
              className={`${styles.tag} ${hoverId === d.id ? styles.hot : ''}`}
              style={{ '--tone': TONE_COLOR[tone] } as CSSProperties}
            >
              <span className={styles.dot} />
              <span className={styles.zone}>{d.zone || d.id}</span>
              <span className={styles.value}>
                {offline ? '離線' : `${fmtNumber(d.latest?.temperature, 1)}°C`}
              </span>
              {d.active_alerts > 0 && (
                <span className={styles.alert}>
                  <Warning aria-hidden weight="bold" /> {d.active_alerts}
                </span>
              )}
            </div>
          </LabelSlot>
        );
      })}
    </div>
  );
}

function LabelSlot({
  bus,
  labelKey,
  hidden,
  children,
}: {
  bus: RefObject<LabelBus | null>;
  labelKey: string;
  hidden: boolean;
  children: ReactNode;
}) {
  const ref = useLabelElement(bus, labelKey);
  return (
    <div ref={ref} className={`${styles.slot} ${hidden ? styles.hidden : ''}`}>
      {children}
    </div>
  );
}
