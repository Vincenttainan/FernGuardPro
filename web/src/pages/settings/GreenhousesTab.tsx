import { useState, type FormEvent } from 'react';
import { errorMessage } from '../../api/client';
import type { ControlSettings, Greenhouse, ProfilePreview } from '../../api/types';
import { CONTROL_FIELDS } from '../../lib/controlFields';
import { useToast } from '../../components/Toast/ToastProvider';
import { useApplyProfile, useCreateGreenhouse, useCropProfiles, useGreenhouses } from '../../hooks/useAdmin';
import { ALERT_METRIC_META, fmtDuration } from '../../lib/format';
import { SEVERITY_DISPLAY } from '../../lib/status';
import styles from './Settings.module.css';

function ruleText(r: ProfilePreview['alert_rules']['after'][number]) {
  const meta = ALERT_METRIC_META[r.metric];
  if (r.metric === 'offline') return `超過 ${r.threshold} 秒未回報`;
  return `${r.operator === 'gt' ? '高於' : '低於'} ${r.threshold}${meta.unit}（解除 ${r.clear_threshold}${meta.unit}）・持續 ${fmtDuration(r.duration_s)}`;
}

function ProfileCard({ greenhouse }: { greenhouse: Greenhouse }) {
  const profiles = useCropProfiles();
  const apply = useApplyProfile(greenhouse.id);
  const toast = useToast();
  const [selected, setSelected] = useState(greenhouse.crop_profile?.id ?? '');
  const [preview, setPreview] = useState<ProfilePreview | null>(null);

  function doPreview() {
    if (!selected) return;
    apply.mutate(
      { profileId: selected, preview: true },
      { onSuccess: setPreview, onError: (e) => toast.error('無法預覽', errorMessage(e)) },
    );
  }

  function doApply() {
    apply.mutate(
      { profileId: selected, preview: false },
      {
        onSuccess: (r) => {
          setPreview(null);
          toast.success(`已套用「${r.profile.name}」`, '告警規則與控制門檻已更新，ESP32 會於下次輪詢時同步');
        },
        onError: (e) => toast.error('套用失敗', errorMessage(e)),
      },
    );
  }

  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h3 className="panel-title">{greenhouse.name}</h3>
          <p className="panel-hint">
            <code>{greenhouse.id}</code>
            {greenhouse.location && `・${greenhouse.location}`}・{greenhouse.device_ids.length}{' '}
            個節點・目前作物：
            <strong>{greenhouse.crop_profile?.name ?? '未設定'}</strong>
          </p>
        </div>
      </div>
      <div className="row">
        <select
          className="select"
          style={{ maxWidth: 260 }}
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value);
            setPreview(null);
          }}
          aria-label="作物設定檔"
        >
          <option value="">選擇作物設定檔…</option>
          {profiles.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button type="button" className="btn" disabled={!selected || apply.isPending} onClick={doPreview}>
          預覽變更
        </button>
      </div>
      {selected && (
        <p className="muted small" style={{ marginTop: 8 }}>
          {profiles.data?.find((p) => p.id === selected)?.description}
        </p>
      )}

      {preview && (
        <div className={styles.preview}>
          <div className="notice warning">
            套用後會<strong>取代此溫室的告警規則</strong>（裝置個別覆寫的規則會保留），並更新溫室內{' '}
            {preview.control.length} 個節點的控制門檻。數值為預設參考值，請依品種與實際情況調整。
          </div>
          <h4>告警規則（套用後）</h4>
          <ul className={styles.ruleList}>
            {preview.alert_rules.after.map((r, i) => (
              <li key={i} className={r.enabled ? '' : styles.disabled}>
                <span>
                  {SEVERITY_DISPLAY[r.severity].icon} {ALERT_METRIC_META[r.metric].label}
                </span>
                <span>{ruleText(r)}</span>
                {!r.enabled && <span className="muted">（預設停用）</span>}
              </li>
            ))}
          </ul>
          <h4>控制門檻變更</h4>
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th>節點</th>
                  <th>變更項目</th>
                </tr>
              </thead>
              <tbody>
                {preview.control.map((c) => {
                  const changed = CONTROL_FIELDS.filter(
                    (f) =>
                      c.before[f.key as keyof ControlSettings] !== c.after[f.key as keyof ControlSettings],
                  );
                  return (
                    <tr key={c.device_id}>
                      <td>{c.device_name}</td>
                      <td>
                        {changed.length === 0
                          ? '無變更'
                          : changed
                              .map((f) => `${f.label} ${c.before[f.key]} → ${c.after[f.key]}`)
                              .join('；')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="row">
            <button type="button" className="btn btn-primary" disabled={apply.isPending} onClick={doApply}>
              確認套用「{preview.profile.name}」
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setPreview(null)}>
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function CreateGreenhouse() {
  const create = useCreateGreenhouse();
  const toast = useToast();
  const [form, setForm] = useState({ id: '', name: '', location: '' });

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate(form, {
      onSuccess: (g) => {
        toast.success(`已新增溫室「${g.name}」`);
        setForm({ id: '', name: '', location: '' });
      },
      onError: (e) => toast.error('新增失敗', errorMessage(e)),
    });
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h3 className="panel-title">新增溫室</h3>
      <div className={styles.formGrid}>
        <label className="field">
          溫室 ID
          <input
            className="input"
            value={form.id}
            onChange={(e) => setForm({ ...form, id: e.target.value.toLowerCase() })}
            placeholder="gh-c"
            required
          />
          <small>小寫英數字與連字號，建立後不可修改</small>
        </label>
        <label className="field">
          名稱
          <input
            className="input"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="香草三號溫室"
            required
          />
        </label>
        <label className="field">
          地點
          <input
            className="input"
            value={form.location}
            onChange={(e) => setForm({ ...form, location: e.target.value })}
            placeholder="選填"
          />
        </label>
      </div>
      <button className="btn btn-primary" type="submit" disabled={create.isPending}>
        新增溫室
      </button>
    </form>
  );
}

export function GreenhousesTab() {
  const greenhouses = useGreenhouses();
  if (greenhouses.isPending) return <div className="empty">載入中…</div>;
  if (greenhouses.isError) return <div className="notice critical">{errorMessage(greenhouses.error)}</div>;
  return (
    <div className="stack">
      {greenhouses.data.map((g) => (
        <ProfileCard key={g.id} greenhouse={g} />
      ))}
      <CreateGreenhouse />
    </div>
  );
}
