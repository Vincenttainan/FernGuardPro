import { Key } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../../api/client';
import type { ActuatorKey, SensorKey } from '../../api/types';
import { StatusBadge } from '../../components/StatusBadge/StatusBadge';
import { useToast } from '../../components/Toast/ToastProvider';
import {
  useCreateDevice,
  useDeleteDevice,
  useDevices,
  useGreenhouses,
  useRotateKey,
} from '../../hooks/useAdmin';
import { fmtAgo, SENSOR_META } from '../../lib/format';
import { presenceDisplay } from '../../lib/status';
import styles from './Settings.module.css';

const SENSORS = Object.keys(SENSOR_META) as SensorKey[];
const ACTUATORS: { key: ActuatorKey; label: string }[] = [
  { key: 'led', label: '補光 LED' },
  { key: 'fan', label: '風扇' },
  { key: 'pump', label: '水泵' },
];

/** 金鑰只顯示一次：提供可直接貼到 secrets.h 的內容 */
function KeyNotice({ deviceId, apiKey, onClose }: { deviceId: string; apiKey: string; onClose: () => void }) {
  const toast = useToast();
  const snippet = `#define DEVICE_ID  "${deviceId}"\n#define DEVICE_KEY "${apiKey}"`;
  return (
    <div className={styles.keyBox} role="alert">
      <strong>
        <Key aria-hidden weight="bold" /> 裝置金鑰只會顯示這一次，請立即複製到 ESP32 的 secrets.h
      </strong>
      <pre>{snippet}</pre>
      <div className="row">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={async () => {
            await navigator.clipboard.writeText(snippet);
            toast.success('已複製到剪貼簿');
          }}
        >
          複製
        </button>
        <button type="button" className="btn btn-sm" onClick={onClose}>
          我已保存，關閉
        </button>
      </div>
    </div>
  );
}

function CreateDeviceForm({ onCreated }: { onCreated: (id: string, key: string) => void }) {
  const greenhouses = useGreenhouses();
  const create = useCreateDevice();
  const toast = useToast();
  const [form, setForm] = useState({
    id: '',
    name: '',
    zone: '',
    greenhouse_id: '',
    sensors: [...SENSORS],
    actuators: ['led', 'fan', 'pump'] as ActuatorKey[],
    is_simulated: false,
  });
  const greenhouseId = form.greenhouse_id || greenhouses.data?.[0]?.id || '';

  function toggle<T extends string>(list: T[], value: T): T[] {
    return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate(
      {
        id: form.id,
        name: form.name,
        zone: form.zone,
        greenhouse_id: greenhouseId,
        capabilities: { sensors: form.sensors, actuators: form.actuators },
        is_simulated: form.is_simulated,
      },
      {
        onSuccess: (r) => {
          toast.success(`已新增裝置「${r.device.name}」`);
          onCreated(r.device.id, r.api_key);
          setForm((f) => ({ ...f, id: '', name: '', zone: '' }));
        },
        onError: (e) => toast.error('新增失敗', errorMessage(e)),
      },
    );
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h3 className="panel-title">新增裝置</h3>
      <p className="panel-hint">新增後會產生一組裝置金鑰，燒錄到 ESP32 後即可上線。</p>
      <div className={styles.formGrid}>
        <label className="field">
          裝置 ID
          <input
            className="input"
            value={form.id}
            placeholder="gh-a-04"
            onChange={(e) => setForm({ ...form, id: e.target.value.toLowerCase() })}
            required
          />
          <small>對應韌體的 DEVICE_ID，小寫英數字與連字號</small>
        </label>
        <label className="field">
          名稱
          <input
            className="input"
            value={form.name}
            placeholder="南側苗床"
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
        </label>
        <label className="field">
          區域
          <input
            className="input"
            value={form.zone}
            placeholder="選填"
            onChange={(e) => setForm({ ...form, zone: e.target.value })}
          />
        </label>
        <label className="field">
          所屬溫室
          <select
            className="select"
            value={greenhouseId}
            onChange={(e) => setForm({ ...form, greenhouse_id: e.target.value })}
          >
            {greenhouses.data?.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.formGrid}>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend>感測器</legend>
          <div className={styles.checks}>
            {SENSORS.map((s) => (
              <label key={s}>
                <input
                  type="checkbox"
                  checked={form.sensors.includes(s)}
                  onChange={() => setForm({ ...form, sensors: toggle(form.sensors, s) })}
                />
                {SENSOR_META[s].label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend>致動器</legend>
          <div className={styles.checks}>
            {ACTUATORS.map((a) => (
              <label key={a.key}>
                <input
                  type="checkbox"
                  checked={form.actuators.includes(a.key)}
                  onChange={() => setForm({ ...form, actuators: toggle(form.actuators, a.key) })}
                />
                {a.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={styles.checks} style={{ alignSelf: 'end' }}>
          <input
            type="checkbox"
            checked={form.is_simulated}
            onChange={(e) => setForm({ ...form, is_simulated: e.target.checked })}
          />
          模擬節點（由 tools/simulator.py 驅動）
        </label>
      </div>
      <button className="btn btn-primary" type="submit" disabled={create.isPending || !greenhouseId}>
        新增裝置並產生金鑰
      </button>
    </form>
  );
}

export function DevicesTab() {
  const devices = useDevices();
  const greenhouses = useGreenhouses();
  const rotate = useRotateKey();
  const remove = useDeleteDevice();
  const toast = useToast();
  const [shownKey, setShownKey] = useState<{ id: string; key: string } | null>(null);
  const ghName = new Map(greenhouses.data?.map((g) => [g.id, g.name]));

  return (
    <div className="stack">
      {shownKey && (
        <KeyNotice deviceId={shownKey.id} apiKey={shownKey.key} onClose={() => setShownKey(null)} />
      )}
      <div className="panel">
        <h3 className="panel-title">裝置清單</h3>
        {devices.isPending ? (
          <div className="empty">載入中…</div>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>裝置</th>
                  <th>溫室</th>
                  <th>狀態</th>
                  <th>感測器／致動器</th>
                  <th>韌體</th>
                  <th>最後回報</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {devices.data?.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <Link to={`/devices/${d.id}`}>
                        <strong>{d.name}</strong>
                      </Link>
                      <div className="muted small">
                        <code>{d.id}</code> {d.is_simulated && '・模擬'}
                      </div>
                    </td>
                    <td>{ghName.get(d.greenhouse_id) ?? d.greenhouse_id}</td>
                    <td>
                      <StatusBadge status={presenceDisplay(d.presence)} size="sm" />
                    </td>
                    <td className="small">
                      {d.capabilities.sensors.length} 種感測器
                      <div className="muted">
                        {d.capabilities.actuators.length
                          ? d.capabilities.actuators
                              .map((a) => ACTUATORS.find((x) => x.key === a)?.label)
                              .join('、')
                          : '無致動器'}
                      </div>
                    </td>
                    <td className="small">{d.firmware_version ?? '—'}</td>
                    <td className="small">{fmtAgo(d.age_s)}</td>
                    <td>
                      <div className={styles.actions}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={rotate.isPending}
                          onClick={() => {
                            if (
                              !window.confirm(`重設 ${d.name} 的金鑰？舊金鑰會立即失效，需要重新燒錄 ESP32。`)
                            )
                              return;
                            rotate.mutate(d.id, {
                              onSuccess: (r) => setShownKey({ id: r.device_id, key: r.api_key }),
                              onError: (e) => toast.error('重設失敗', errorMessage(e)),
                            });
                          }}
                        >
                          重設金鑰
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          disabled={remove.isPending}
                          onClick={() => {
                            if (!window.confirm(`刪除 ${d.name}？歷史資料與告警紀錄也會一併刪除，無法復原。`))
                              return;
                            remove.mutate(d.id, {
                              onSuccess: () => toast.success(`已刪除 ${d.name}`),
                              onError: (e) => toast.error('刪除失敗', errorMessage(e)),
                            });
                          }}
                        >
                          刪除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <CreateDeviceForm onCreated={(id, key) => setShownKey({ id, key })} />
    </div>
  );
}
