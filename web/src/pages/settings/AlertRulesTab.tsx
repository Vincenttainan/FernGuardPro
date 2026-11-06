import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { errorMessage } from '../../api/client';
import type { AlertMetric, AlertRule, GreenhouseDetail } from '../../api/types';
import { useToast } from '../../components/Toast/ToastProvider';
import { useGreenhouse, useGreenhouses } from '../../hooks/useAdmin';
import { useAlertRules, useSaveAlertRules } from '../../hooks/useAlerts';
import { ALERT_METRIC_META } from '../../lib/format';
import { validateRule } from '../../lib/limits';
import styles from './Settings.module.css';

const METRICS = Object.keys(ALERT_METRIC_META) as AlertMetric[];

function RulesEditor({ greenhouse, initial }: { greenhouse: GreenhouseDetail; initial: AlertRule[] }) {
  const save = useSaveAlertRules(greenhouse.id);
  const toast = useToast();
  const [rules, setRules] = useState<AlertRule[]>(initial);
  const errors = rules.map(validateRule);
  const dirty = JSON.stringify(rules) !== JSON.stringify(initial);

  function patch(index: number, change: Partial<AlertRule>) {
    setRules((list) =>
      list.map((r, i) => {
        if (i !== index) return r;
        const next = { ...r, ...change };
        if (change.metric === 'offline') {
          next.operator = 'gt';
          next.threshold = 60;
          next.clear_threshold = 60;
          next.duration_s = 0;
        }
        if (change.threshold !== undefined && next.metric === 'offline')
          next.clear_threshold = change.threshold;
        return next;
      }),
    );
  }

  function addRule() {
    setRules((list) => [
      ...list,
      {
        device_id: null,
        metric: 'temperature',
        operator: 'gt',
        threshold: 30,
        clear_threshold: 29,
        duration_s: 120,
        severity: 'warning',
        enabled: true,
      },
    ]);
  }

  function submit() {
    if (errors.some(Boolean)) {
      toast.error('請先修正標示錯誤的規則');
      return;
    }
    save.mutate(rules, {
      onSuccess: (saved) => {
        setRules(saved);
        toast.success('告警規則已儲存', '新規則會在下一筆資料進來時生效');
      },
      onError: (e) => toast.error('儲存失敗', errorMessage(e)),
    });
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3 className="panel-title">{greenhouse.name} 的告警規則</h3>
          <p className="panel-hint">
            「對象」選擇單一節點時，會覆寫溫室規則中相同指標與方向的規則。告警規則只影響通知，不會改變設備開關。
          </p>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={addRule}>
            ＋ 新增規則
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={submit}
            disabled={!dirty || save.isPending}
          >
            {save.isPending ? '儲存中…' : '儲存規則'}
          </button>
        </div>
      </div>
      <div className="table-scroll">
        <table className={`table ${styles.rulesTable}`}>
          <thead>
            <tr>
              <th>啟用</th>
              <th>對象</th>
              <th>指標</th>
              <th>條件</th>
              <th>觸發門檻</th>
              <th>解除門檻</th>
              <th>持續（秒）</th>
              <th>嚴重度</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rules.map((r, i) => {
              const unit = ALERT_METRIC_META[r.metric].unit;
              const offline = r.metric === 'offline';
              return (
                <tr key={r.id ?? `new-${i}`}>
                  <td>
                    <input
                      type="checkbox"
                      checked={r.enabled}
                      onChange={(e) => patch(i, { enabled: e.target.checked })}
                      aria-label="啟用"
                    />
                  </td>
                  <td>
                    <select
                      className="select"
                      value={r.device_id ?? ''}
                      onChange={(e) => patch(i, { device_id: e.target.value || null })}
                    >
                      <option value="">整座溫室</option>
                      {greenhouse.devices.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      className="select"
                      value={r.metric}
                      onChange={(e) => patch(i, { metric: e.target.value as AlertMetric })}
                    >
                      {METRICS.map((m) => (
                        <option key={m} value={m}>
                          {ALERT_METRIC_META[m].label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {offline ? (
                      '超過'
                    ) : (
                      <select
                        className="select"
                        value={r.operator}
                        onChange={(e) => patch(i, { operator: e.target.value as 'gt' | 'lt' })}
                      >
                        <option value="gt">高於</option>
                        <option value="lt">低於</option>
                      </select>
                    )}
                  </td>
                  <td>
                    <input
                      className="input tabular"
                      type="number"
                      step="any"
                      value={Number.isFinite(r.threshold) ? r.threshold : ''}
                      onChange={(e) =>
                        patch(i, { threshold: e.target.value === '' ? NaN : Number(e.target.value) })
                      }
                      aria-invalid={!!errors[i]}
                    />{' '}
                    <span className="muted small">{unit}</span>
                  </td>
                  <td>
                    {offline ? (
                      <span className="muted small">收到資料即解除</span>
                    ) : (
                      <>
                        <input
                          className="input tabular"
                          type="number"
                          step="any"
                          value={Number.isFinite(r.clear_threshold) ? r.clear_threshold : ''}
                          onChange={(e) =>
                            patch(i, {
                              clear_threshold: e.target.value === '' ? NaN : Number(e.target.value),
                            })
                          }
                          aria-invalid={!!errors[i]}
                        />{' '}
                        <span className="muted small">{unit}</span>
                      </>
                    )}
                  </td>
                  <td>
                    {offline ? (
                      <span className="muted small">—</span>
                    ) : (
                      <input
                        className="input tabular"
                        type="number"
                        step={10}
                        min={0}
                        max={3600}
                        value={r.duration_s}
                        onChange={(e) => patch(i, { duration_s: Number(e.target.value) })}
                      />
                    )}
                  </td>
                  <td>
                    <select
                      className="select"
                      value={r.severity}
                      onChange={(e) => patch(i, { severity: e.target.value as AlertRule['severity'] })}
                    >
                      <option value="warning">⚠ 注意</option>
                      <option value="critical">⛔ 嚴重</option>
                    </select>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setRules((list) => list.filter((_, j) => j !== i))}
                      aria-label="刪除規則"
                    >
                      刪除
                    </button>
                    {errors[i] && (
                      <div className="small" style={{ color: 'var(--status-critical-text)' }}>
                        {errors[i]}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rules.length === 0 && <div className="empty">此溫室沒有告警規則</div>}
    </div>
  );
}

export function AlertRulesTab() {
  const [params, setParams] = useSearchParams();
  const greenhouses = useGreenhouses();
  const selectedId = params.get('greenhouse') || greenhouses.data?.[0]?.id;
  const detail = useGreenhouse(selectedId);
  const rules = useAlertRules(selectedId);

  if (greenhouses.isPending) return <div className="empty">載入中…</div>;
  if (!greenhouses.data?.length) return <div className="panel empty">尚未建立溫室</div>;

  return (
    <div className="stack">
      <label className="field" style={{ maxWidth: 320 }}>
        溫室
        <select
          className="select"
          value={selectedId}
          onChange={(e) => setParams({ greenhouse: e.target.value }, { replace: true })}
        >
          {greenhouses.data.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      {detail.data && rules.data ? (
        <RulesEditor
          key={`${selectedId}-${JSON.stringify(rules.data)}`}
          greenhouse={detail.data}
          initial={rules.data}
        />
      ) : (
        <div className="empty">載入規則…</div>
      )}
    </div>
  );
}
