import { useState, type FormEvent } from 'react';
import type { ControlSettings } from '../../api/types';
import { CONTROL_FIELDS, type FieldSpec } from '../../lib/controlFields';
import { validateControlSettings, type FieldError } from '../../lib/limits';
import styles from './ThresholdForm.module.css';

interface Props {
  initial: ControlSettings;
  saving: boolean;
  onSubmit: (values: ControlSettings) => void;
  /** 只顯示部分欄位（例如沒有水泵的裝置） */
  fields?: FieldSpec[];
}

type Draft = Record<keyof ControlSettings, string>;

function toDraft(values: ControlSettings): Draft {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])) as Draft;
}

/**
 * 控制門檻表單：送出前用與後端相同的規則檢查（開門檻 < 關門檻、硬限制範圍），錯誤時不送出。
 * 父元件以 key 重新掛載即可載入新的初始值。
 */
export function ThresholdForm({ initial, saving, onSubmit, fields = CONTROL_FIELDS }: Props) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [errors, setErrors] = useState<FieldError[]>([]);

  const dirty = Object.keys(draft).some(
    (k) => Number(draft[k as keyof Draft]) !== initial[k as keyof ControlSettings],
  );

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const values = Object.fromEntries(
      Object.entries(draft).map(([k, v]) => [k, v.trim() === '' ? NaN : Number(v)]),
    ) as unknown as ControlSettings;
    const found = validateControlSettings(values as unknown as Record<string, unknown>);
    setErrors(found);
    if (!found.length) onSubmit(values);
  }

  const errorFor = (key: string) => errors.find((e) => e.field === key)?.message;

  return (
    <form onSubmit={handleSubmit} noValidate>
      <div className={styles.grid}>
        {fields.map((f) => {
          const error = errorFor(f.key);
          return (
            <label key={f.key} className="field">
              {f.label}
              <input
                className="input tabular"
                type="number"
                inputMode="decimal"
                step={f.step}
                name={f.key}
                value={draft[f.key]}
                aria-invalid={!!error}
                onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
              />
              {error ? <span className="error">{error}</span> : <small>{f.hint}</small>}
            </label>
          );
        })}
      </div>
      <p className={styles.note}>
        水泵硬性限制：最長運轉 2 秒、冷卻至少 60 秒、每次開機最多 3 次。這些限制由 ESP32
        再次檢查，網頁設定無法突破。
      </p>
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={saving || !dirty}>
          {saving ? '儲存中…' : '儲存設定'}
        </button>
        {dirty && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => (setDraft(toDraft(initial)), setErrors([]))}
          >
            還原
          </button>
        )}
      </div>
    </form>
  );
}
