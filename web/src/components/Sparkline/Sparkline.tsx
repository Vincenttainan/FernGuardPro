import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import type { SparkPoint } from '../../api/types';
import { fmtNumber, fmtTime } from '../../lib/format';

interface Props {
  points: SparkPoint[];
  unit: string;
  label: string;
  height?: number;
}

/** 24 小時迷你曲線。單一系列不需要圖例；滑過顯示時間與數值。 */
export function Sparkline({ points, unit, label, height = 44 }: Props) {
  if (points.length < 2) {
    return (
      <div style={{ height, display: 'grid', placeItems: 'center' }} className="muted small">
        尚無 24 小時資料
      </div>
    );
  }
  return (
    <div style={{ height }} aria-label={`${label} 24 小時趨勢`} role="img">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 4, right: 2, bottom: 4, left: 2 }}>
          <YAxis hide domain={['dataMin - 0.5', 'dataMax + 0.5']} />
          <Tooltip
            cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as SparkPoint;
              return (
                <div className="chart-tooltip">
                  <span>{fmtTime(p.ts)}</span>
                  <strong>
                    {fmtNumber(p.value)} {unit}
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
            activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)' }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
