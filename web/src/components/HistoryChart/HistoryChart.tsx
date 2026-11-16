import { useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { HistoryResponse, SparkPoint } from '../../api/types';
import { niceScale } from '../../lib/chart';
import { fmtDateTime, fmtFull, fmtNumber, fmtTime } from '../../lib/format';
import styles from './HistoryChart.module.css';

export interface ThresholdLine {
  value: number;
  label: string;
}

interface Props {
  data: HistoryResponse;
  unit: string;
  digits: number;
  label: string;
  thresholds: ThresholdLine[];
  now: number;
}

/**
 * 單一系列折線圖（不需圖例，標題即系列名稱）。
 * - 告警門檻：灰色虛線＋直接標籤
 * - 告警時段：淡紅底色
 * - 滑過：十字游標＋數值提示
 * - 可切換成資料表檢視（無障礙）
 */
export function HistoryChart({ data, unit, digits, label, thresholds, now }: Props) {
  const [showTable, setShowTable] = useState(false);
  const start = now - data.hours * 3600;
  const tick = data.hours <= 24 ? fmtTime : fmtDateTime;
  const values = data.points.map((p) => p.value);
  const visibleThresholds = thresholds.filter((t) => Number.isFinite(t.value));
  const all = [...values, ...visibleThresholds.map((t) => t.value)];
  const lo = all.length ? Math.min(...all) : 0;
  const hi = all.length ? Math.max(...all) : 1;
  const [yMin, yMax, yTicks] = niceScale(lo, hi);

  return (
    <div>
      <div className={styles.chart}>
        {data.points.length === 0 ? (
          <div className={styles.empty}>所選期間沒有歷史紀錄</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.points} margin={{ top: 12, right: 64, bottom: 4, left: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
              {data.alert_periods.map((p) => (
                <ReferenceArea
                  key={p.event_id}
                  x1={Math.max(p.start, start)}
                  x2={p.end ?? now}
                  fill="var(--chart-alert-band)"
                  fillOpacity={1}
                  ifOverflow="hidden"
                />
              ))}
              <XAxis
                dataKey="ts"
                type="number"
                scale="time"
                domain={[start, now]}
                tickFormatter={tick}
                stroke="var(--chart-axis)"
                tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                tickLine={false}
                minTickGap={40}
              />
              <YAxis
                domain={[yMin, yMax]}
                ticks={yTicks}
                tickFormatter={(v: number) => fmtNumber(v, digits)}
                stroke="var(--chart-axis)"
                tick={{ fill: 'var(--text-muted)', fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                width={52}
              />
              {visibleThresholds.map((t) => (
                <ReferenceLine
                  key={`${t.label}-${t.value}`}
                  y={t.value}
                  stroke="var(--chart-threshold)"
                  strokeDasharray="5 4"
                  ifOverflow="extendDomain"
                  label={{
                    value: `${t.label} ${fmtNumber(t.value, digits)}`,
                    position: 'right',
                    fill: 'var(--text-secondary)',
                    fontSize: 11,
                  }}
                />
              ))}
              <Tooltip
                cursor={{ stroke: 'var(--text-muted)', strokeWidth: 1, strokeDasharray: '3 3' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload as SparkPoint;
                  return (
                    <div className="chart-tooltip">
                      <span>{fmtFull(p.ts)}</span>
                      <strong>
                        {label}：{fmtNumber(p.value, digits)} {unit}
                      </strong>
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="value"
                stroke="var(--chart-series)"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--surface)' }}
                isAnimationActive={false}
                connectNulls={false}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className={styles.legendRow}>
        <span className={styles.key}>
          <span className={styles.swatchLine} aria-hidden /> {label}（{unit}）
        </span>
        {visibleThresholds.length > 0 && (
          <span className={styles.key}>
            <span className={styles.swatchDash} aria-hidden /> 告警門檻
          </span>
        )}
        {data.alert_periods.length > 0 && (
          <span className={styles.key}>
            <span className={styles.swatchBand} aria-hidden /> 告警時段
          </span>
        )}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowTable((v) => !v)}>
          {showTable ? '隱藏資料表' : '顯示資料表'}
        </button>
      </div>

      {showTable && (
        <div className={`table-scroll ${styles.tableWrap}`}>
          <table className="table">
            <caption className="visually-hidden">{label}歷史資料</caption>
            <thead>
              <tr>
                <th>時間</th>
                <th>平均值（{unit}）</th>
              </tr>
            </thead>
            <tbody>
              {[...data.points].reverse().map((p) => (
                <tr key={p.ts}>
                  <td className="tabular">{fmtFull(p.ts)}</td>
                  <td className="tabular">{fmtNumber(p.value, digits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
