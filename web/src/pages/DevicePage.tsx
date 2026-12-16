import { ArrowRight } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError, errorMessage } from '../api/client';
import { api, type PlantRoi } from '../api/endpoints';
import type { ActuatorKey, AlertRule, DeviceDetail, HistoryMetric, PlantAssessment } from '../api/types';
import { ActuatorPanel } from '../components/ActuatorPanel/ActuatorPanel';
import { AlertList } from '../components/AlertList/AlertList';
import { HistoryChart, type ThresholdLine } from '../components/HistoryChart/HistoryChart';
import { PageHeader } from '../components/layout/PageHeader';
import { MetricCard } from '../components/MetricCard/MetricCard';
import { ModeSwitch } from '../components/ModeSwitch/ModeSwitch';
import { StatusBadge } from '../components/StatusBadge/StatusBadge';
import { ThresholdForm } from '../components/ThresholdForm/ThresholdForm';
import { CONTROL_FIELDS } from '../lib/controlFields';
import { useToast } from '../components/Toast/ToastProvider';
import { POLL } from '../hooks/intervals';
import { useAudit } from '../hooks/useAdmin';
import { useAckAlert } from '../hooks/useAlerts';
import {
  useDeviceControl,
  useDeviceLatest,
  useDeviceRules,
  useHistory,
  useSaveDeviceSettings,
  useSendControl,
} from '../hooks/useDevice';
import { useNow } from '../hooks/useNow';
import { fmtAgo, fmtDuration, fmtFull, fmtNumber, HISTORY_META, SENSOR_META, soilLevel } from '../lib/format';
import { SENSOR_ICON } from '../lib/icons';
import { isFresh, presenceDisplay } from '../lib/status';
import styles from './DevicePage.module.css';

const HOURS_OPTIONS = [
  { value: 1, label: '最近 1 小時' },
  { value: 24, label: '最近 24 小時' },
  { value: 168, label: '最近 7 天' },
  { value: 720, label: '最近 30 天' },
];

/** 依致動器決定顯示哪些控制門檻欄位 */
const FIELDS_BY_ACTUATOR: Record<ActuatorKey, string[]> = {
  led: ['light_on', 'light_off'],
  fan: ['fan_on', 'fan_off'],
  pump: ['soil_dry', 'pump_duration', 'pump_cooldown', 'pump_max_cycles'],
};

const ACTION_LABEL: Record<string, string> = {
  'control.command': '控制指令',
  'settings.control': '修改控制門檻',
  'settings.alert_rules': '修改告警規則',
  'alert.ack': '確認告警',
  'device.create': '新增裝置',
  'device.update': '修改裝置',
  'device.rotate_key': '重設金鑰',
};

function thresholdsFor(rules: AlertRule[] | undefined, metric: HistoryMetric): ThresholdLine[] {
  const alertMetric = HISTORY_META[metric].alertMetric;
  return (rules ?? [])
    .filter((r) => r.enabled && r.metric === alertMetric)
    .map((r) => ({ value: r.threshold, label: r.operator === 'gt' ? '上限' : '下限' }));
}

const PLANT_STATUS: Record<PlantAssessment['status'], string> = {
  similar: '健康',
  review: '疑似不健康',
  retake: '影像不足，請重拍',
};

function PlantStatus({
  status,
  manuallyConfirmed = false,
}: {
  status: PlantAssessment['status'];
  manuallyConfirmed?: boolean;
}) {
  const shownStatus = manuallyConfirmed ? 'similar' : status;
  const tone = shownStatus === 'similar' ? styles.plantHealthy : shownStatus === 'review' ? styles.plantReview : '';
  return (
    <span>
      <strong className={`${styles.plantStatus} ${tone}`}>{PLANT_STATUS[shownStatus]}</strong>
      {manuallyConfirmed && <span className="muted small">（人工確認）</span>}
    </span>
  );
}

function AssessmentImage({ item, alt, lazy = false }: { item: PlantAssessment; alt: string; lazy?: boolean }) {
  const photo = api.plantPhotoUrl(item.device_id, item.id);
  const heatmap = api.plantHeatmapUrl(item.device_id, item.id);
  const loading = lazy ? 'lazy' : undefined;

  return (
    <div className={styles.plantImages}>
      <figure>
        <a href={photo} target="_blank" rel="noreferrer">
          <img src={photo} alt={alt} loading={loading} />
        </a>
        {item.has_heatmap && <figcaption>原圖</figcaption>}
      </figure>
      {item.has_heatmap && (
        <figure>
          <a href={heatmap} target="_blank" rel="noreferrer">
            <img src={heatmap} alt="疑似外觀差異的熱力圖" loading={loading} />
          </a>
          <figcaption>差異熱力圖</figcaption>
        </figure>
      )}
    </div>
  );
}

function PlantRegionPreview({
  url,
  roi,
  onChange,
}: {
  url: string;
  roi: PlantRoi | null;
  onChange: (roi: PlantRoi | null) => void;
}) {
  const [drawing, setDrawing] = useState<PlantRoi | null>(null);
  const start = useRef<[number, number] | null>(null);

  function point(event: ReactPointerEvent<SVGSVGElement>): [number, number] {
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    return [clamp((event.clientX - box.left) / box.width), clamp((event.clientY - box.top) / box.height)];
  }

  function rectangle(first: [number, number], second: [number, number]): PlantRoi {
    return [Math.min(first[0], second[0]), Math.min(first[1], second[1]),
      Math.max(first[0], second[0]), Math.max(first[1], second[1])];
  }

  const box = drawing ?? roi;
  return (
    <div className={styles.plantRegion}>
      <p className="panel-hint">選填。拖曳框住整株葉片，讓熱力圖專注在植株上。</p>
      {url && (
        <div className={styles.plantRegionCanvas}>
          <img src={url} alt="待上傳的整株照片" />
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-label="植株框選區"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              start.current = point(event);
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrawing(null);
            }}
            onPointerMove={(event) => {
              if (start.current) setDrawing(rectangle(start.current, point(event)));
            }}
            onPointerUp={(event) => {
              if (!start.current) return;
              const next = rectangle(start.current, point(event));
              start.current = null;
              setDrawing(null);
              if (next[2] - next[0] >= 0.1 && next[3] - next[1] >= 0.1) onChange(next);
            }}
            onPointerCancel={() => {
              start.current = null;
              setDrawing(null);
            }}>
            {box && <rect x={box[0]} y={box[1]} width={box[2] - box[0]} height={box[3] - box[1]}
              vectorEffect="non-scaling-stroke" />}
          </svg>
        </div>
      )}
      {roi && <button className="btn btn-sm" type="button" onClick={() => onChange(null)}>清除框選</button>}
    </div>
  );
}

function PlantPanel({ deviceId }: { deviceId: string }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [photo, setPhoto] = useState<File | null>(null);
  const [roi, setRoi] = useState<PlantRoi | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);
  const fileInput = useRef<HTMLInputElement>(null);
  const approvalDialog = useRef<HTMLDialogElement>(null);
  const [reviewItem, setReviewItem] = useState<PlantAssessment | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [undoId, setUndoId] = useState<number | null>(null);
  const queryKey = ['plant-assessments', deviceId];
  const recent = useQuery({
    queryKey: [...queryKey, 'recent'],
    queryFn: () => api.plantRecent(deviceId),
    refetchInterval: POLL.live,
  });
  const approved = useQuery({
    queryKey: [...queryKey, 'approved'],
    queryFn: () => api.plantApproved(deviceId),
    refetchInterval: POLL.live,
  });
  const approvedIds = new Set(approved.data?.map((item) => item.id));
  const pending = useQuery({
    queryKey: [...queryKey, 'pending'],
    queryFn: () => api.plantPending(deviceId),
    refetchInterval: POLL.live,
  });
  const upload = useMutation({
    mutationFn: ({ file, region }: { file: File; region: PlantRoi | null }) => api.uploadPlantPhoto(deviceId, file, region),
    onSuccess: async () => {
      setPhoto(null);
      setPreviewUrl(null);
      setRoi(null);
      if (fileInput.current) fileInput.current.value = '';
      await queryClient.invalidateQueries({ queryKey });
      toast.success('已完成照片比對');
    },
  });
  const approve = useMutation({
    mutationFn: (id: number) => api.approvePlantPhoto(deviceId, id),
    onSuccess: async (_, id) => {
      approvalDialog.current?.close();
      setUndoId(id);
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.removePlantBaselinePhoto(deviceId, id),
    onSuccess: async (_, id) => {
      setUndoId((previous) => previous === id ? null : previous);
      await queryClient.invalidateQueries({ queryKey });
      toast.success('已移出基準');
    },
  });

  function confirmApproval(item: PlantAssessment) {
    approve.reset();
    setReviewItem(item);
    setConfirmed(false);
    approvalDialog.current?.showModal();
  }

  return (
    <section className={`panel ${styles.section}`} aria-labelledby="plant-panel-title">
      <div className="panel-header">
        <div>
          <h2 id="plant-panel-title" className="panel-title">植物外觀</h2>
          <p className="panel-hint">上傳這棵植物的整株照片，可使用 JPEG 或 PNG（最多 8 MiB）。</p>
        </div>
      </div>
      <form className={styles.plantUpload} onSubmit={(event) => {
        event.preventDefault();
        if (!photo || upload.isPending) return;
        if (photo.size > 8 * 1024 * 1024) {
          toast.error('照片過大', '請選擇 8 MiB 以內的 JPEG 或 PNG');
          return;
        }
        upload.mutate({ file: photo, region: roi });
      }}>
        <div>
          <label htmlFor="plant-photo">整株照片</label>
          <input id="plant-photo" ref={fileInput} type="file" accept="image/jpeg,image/png"
            disabled={upload.isPending} onChange={(event) => {
              const selected = event.target.files?.[0] ?? null;
              setPhoto(selected);
              setPreviewUrl(selected ? URL.createObjectURL(selected) : null);
              setRoi(null);
            }} />
        </div>
        <button className="btn btn-primary" type="submit" disabled={!photo || upload.isPending}>
          {upload.isPending ? '正在比對…' : '上傳並比對'}
        </button>
        {previewUrl && <PlantRegionPreview key={previewUrl} url={previewUrl} roi={roi} onChange={setRoi} />}
      </form>
      {upload.isError && <p className="notice critical" role="alert">{errorMessage(upload.error)}</p>}

      <h3>最近 3 張照片</h3>
      {recent.isPending && <p className="muted">載入中…</p>}
      {recent.isError && <p className="notice critical" role="alert">{errorMessage(recent.error)}</p>}
      {recent.data?.length === 0 && <p className="muted">還沒有比對紀錄。</p>}
      {!!recent.data?.length && (
        <ul className={styles.plantRecent} aria-live="polite">
          {recent.data.map((item) => {
            const manuallyConfirmed = approvedIds.has(item.id);
            return (
              <li key={item.id}>
                <details className={styles.plantRecentItem} name="plant-recent-photo">
                  <summary>
                    <img src={api.plantPhotoUrl(deviceId, item.id)} alt="" />
                    <span className={styles.plantRecentMeta}>
                      <PlantStatus status={item.status} manuallyConfirmed={manuallyConfirmed} />
                      <span className="muted small">{fmtFull(item.assessed_at)}</span>
                    </span>
                  </summary>
                  <div className={styles.plantRecentBody}>
                    <AssessmentImage item={item} alt={`比對照片 ${item.id}`} lazy />
                    {item.score !== null && item.threshold !== null && (
                      <span>{manuallyConfirmed ? '原始距離' : '距離'} {item.score.toFixed(3)}，門檻 {item.threshold.toFixed(3)}</span>
                    )}
                    {item.has_heatmap && (
                      <span className="muted small">
                        {manuallyConfirmed ? '熱力圖來自人工確認前的判定。' : '紅色標出建議複查的區域。'}
                      </span>
                    )}
                    {!manuallyConfirmed && item.status === 'review' && !item.has_heatmap && (
                      <span className="muted small">目前無法定位，可框住植株後重傳。</span>
                    )}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}

      {undoId !== null && (
        <div className={styles.plantUndo}>
          <span role="status">照片已加入正常基準。</span>
          <button className="btn btn-sm" type="button" disabled={remove.isPending}
            onClick={() => remove.mutate(undoId)}>復原</button>
        </div>
      )}
      <details className={styles.plantDisclosure}>
        <summary>
          待確認照片
          {pending.data && <span className={styles.plantCount}>{pending.data.length} 張</span>}
        </summary>
        <p className="panel-hint">確認是同一棵植物、影像清楚且沒有明顯異常後，再加入基準。</p>
        {pending.isPending && <p className="muted">載入中…</p>}
        {pending.isError && <p className="notice critical" role="alert">{errorMessage(pending.error)}</p>}
        {pending.data?.length === 0 && <p className="muted">目前沒有待確認照片。</p>}
        {!!pending.data?.length && (
          <ul className={styles.plantGrid}>
            {pending.data.map((item) => (
              <li key={item.id}>
                <AssessmentImage item={item} alt={`待確認照片 ${item.id}`} lazy />
                <PlantStatus status={item.status} />
                <span className="muted">{fmtFull(item.assessed_at)}</span>
                <button className="btn btn-sm" type="button" disabled={approve.isPending}
                  onClick={() => confirmApproval(item)}>加入基準</button>
              </li>
            ))}
          </ul>
        )}
      </details>
      {remove.isError && <p className="notice critical" role="alert">{errorMessage(remove.error)}</p>}
      <details className={styles.plantDisclosure}>
        <summary>
          已加入基準
          {approved.data && <span className={styles.plantCount}>{approved.data.length} 張</span>}
        </summary>
        {approved.isPending && <p className="muted">載入中…</p>}
        {approved.isError && <p className="notice critical" role="alert">{errorMessage(approved.error)}</p>}
        {approved.data?.length === 0 && <p className="muted">目前沒有手動加入的基準照片。</p>}
        {!!approved.data?.length && (
          <ul className={styles.plantGrid}>
            {approved.data.map((item) => {
              const url = api.plantPhotoUrl(deviceId, item.id);
              return (
                <li key={item.id}>
                  <a href={url} target="_blank" rel="noreferrer">
                    <img src={url} alt={`基準照片 ${item.id}`} loading="lazy" />
                  </a>
                  <PlantStatus status={item.status} manuallyConfirmed />
                  <span className="muted">{fmtFull(item.approved_at)}{item.approved_by && ` · ${item.approved_by}`}</span>
                  <button className="btn btn-sm" type="button" disabled={remove.isPending} onClick={() => {
                    if (window.confirm('確定移出基準？這張照片將回到待確認清單。')) {
                      remove.mutate(item.id);
                    }
                  }}>移出基準</button>
                </li>
              );
            })}
          </ul>
        )}
      </details>
      <dialog ref={approvalDialog} className={styles.plantDialog} aria-labelledby="plant-confirm-title"
        onCancel={(event) => { if (approve.isPending) event.preventDefault(); }}
        onClose={() => setReviewItem(null)}>
        {reviewItem && (
          <>
            <h3 id="plant-confirm-title">確認加入正常基準</h3>
            <img src={api.plantPhotoUrl(deviceId, reviewItem.id)} alt="核准前預覽原圖" />
            <p>原判定 <PlantStatus status={reviewItem.status} /></p>
            <label className={styles.plantConfirm}>
              <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
              <span>我確認是同一棵植物、照片清楚，且植株外觀正常。</span>
            </label>
            {approve.isError && <p className="notice critical" role="alert">{errorMessage(approve.error)}</p>}
            <div className={styles.plantDialogActions}>
              <button className="btn" type="button" disabled={approve.isPending}
                onClick={() => approvalDialog.current?.close()}>取消</button>
              <button className="btn btn-primary" type="button" disabled={!confirmed || approve.isPending}
                onClick={() => approve.mutate(reviewItem.id)}>確認加入</button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}

export function DevicePage() {
  const { deviceId = '' } = useParams();
  const now = useNow(1000);
  const toast = useToast();
  const latest = useDeviceLatest(deviceId);
  const control = useDeviceControl(deviceId);
  const rules = useDeviceRules(deviceId);
  const send = useSendControl(deviceId);
  const saveSettings = useSaveDeviceSettings(deviceId);
  const ack = useAckAlert();
  const audit = useAudit({ device: deviceId, limit: 10 });
  const [metric, setMetric] = useState<HistoryMetric>('temperature');
  const [hours, setHours] = useState(24);
  const [pumpSentAt, setPumpSentAt] = useState<number | null>(null);

  const device: DeviceDetail | undefined = latest.data;
  // 只提供此裝置實際有的感測項目
  const historyMetrics = (device?.capabilities.sensors ?? []).map((s) => SENSOR_META[s].field);
  const activeMetric = historyMetrics.includes(metric) ? metric : (historyMetrics[0] ?? 'temperature');
  const history = useHistory(deviceId, activeMetric, hours);
  const alertMetrics = useMemo(() => {
    const map = new Map<string, 'warning' | 'critical'>();
    for (const e of device?.alerts ?? []) {
      if (map.get(e.metric) !== 'critical') map.set(e.metric, e.severity);
    }
    return map;
  }, [device?.alerts]);

  if (latest.isPending) return <div className="empty">載入中…</div>;
  if (latest.isError) {
    if (latest.error instanceof ApiError && latest.error.status === 404) {
      return (
        <div className="panel empty">
          找不到裝置 <code>{deviceId}</code>。<Link to="/overview">回到總覽</Link>
        </div>
      );
    }
    return <div className="notice critical">無法載入裝置資料：{errorMessage(latest.error)}</div>;
  }
  if (!device) return null;

  const fresh = isFresh(device.presence);
  const reading = device.latest;
  const sensors = device.capabilities.sensors;
  const actuators = device.capabilities.actuators;
  const ctrl = control.data;
  const manual = ctrl?.mode === 'MANUAL';
  const pumpWaiting = pumpSentAt !== null && (reading?.ts ?? 0) < pumpSentAt + 4 && now - pumpSentAt < 30;
  const meta = HISTORY_META[activeMetric];
  const visibleFields = CONTROL_FIELDS.filter((f) =>
    actuators.some((a) => FIELDS_BY_ACTUATOR[a].includes(f.key)),
  );

  function command(cmd: Parameters<typeof send.mutate>[0], success: string) {
    send.mutate(cmd, {
      onSuccess: () => toast.success(success),
      onError: (e) => toast.error('指令失敗', errorMessage(e)),
    });
  }

  function triggerPump() {
    if (
      !window.confirm(`確定要觸發水泵？將運轉 ${device!.settings.pump_duration} 秒，並受冷卻時間與次數限制。`)
    )
      return;
    send.mutate(
      { pump: 'trigger' },
      {
        onSuccess: () => {
          setPumpSentAt(Math.floor(Date.now() / 1000));
          toast.success('水泵指令已送出', '實際執行受冷卻時間與次數限制');
        },
        onError: (e) => toast.error('指令失敗', errorMessage(e)),
      },
    );
  }

  const soil = soilLevel(reading?.soil_raw, device.settings.soil_dry);

  return (
    <>
      <PageHeader
        breadcrumb={
          <>
            <Link to="/overview">總覽</Link> / {device.greenhouse_name}
          </>
        }
        title={device.name}
        subtitle={
          <>
            <StatusBadge status={presenceDisplay(device.presence)} size="sm" />
            <span>{device.zone || device.id}</span>
            <span>{device.presence === 'never' ? '尚未上線' : `更新於 ${fmtAgo(device.age_s)}`}</span>
            {device.is_simulated && <span className="muted">模擬節點</span>}
          </>
        }
      />

      {!fresh && (
        <div className={`notice ${device.presence === 'offline' ? 'critical' : 'warning'} ${styles.notice}`}>
          {device.presence === 'never'
            ? '此裝置尚未回報任何資料。請確認 ESP32 的 DEVICE_ID／DEVICE_KEY 設定。'
            : device.presence === 'offline'
              ? `裝置已離線（最後回報 ${fmtAgo(device.age_s)}）。以下為最後一次的數值，手動控制暫停使用。`
              : '資料延遲中，數值可能不是最新狀態，手動控制暫停使用。'}
        </div>
      )}

      {/* ---------- 即時數值 ---------- */}
      <section className={styles.metrics} aria-label="即時數值">
        {sensors.map((s) => {
          const m = SENSOR_META[s];
          const value = reading ? (reading[m.field] as number | null) : null;
          return (
            <MetricCard
              key={s}
              icon={SENSOR_ICON[s]}
              label={m.label}
              value={fmtNumber(value, m.digits)}
              unit={m.unit}
              note={m.note}
              stale={!fresh}
              alert={alertMetrics.get(s) ?? null}
              extra={
                s === 'soil' && soil ? (
                  <StatusBadge
                    size="sm"
                    status={{
                      tone: soil.tone === 'dry' ? 'serious' : soil.tone === 'wet' ? 'info' : 'good',
                      icon: soil.tone === 'dry' ? 'low' : soil.tone === 'wet' ? 'high' : 'ok',
                      label: soil.label,
                    }}
                  />
                ) : undefined
              }
            />
          );
        })}
      </section>

      <div className={styles.columns}>
        {/* ---------- 設備控制 ---------- */}
        {actuators.length > 0 ? (
          <section className="panel" aria-labelledby="control-title">
            <div className="panel-header">
              <div>
                <h2 id="control-title" className="panel-title">
                  設備控制
                </h2>
                <p className="panel-hint">
                  AUTO：ESP32 依門檻自動控制。MANUAL：由網頁指定 LED、風扇；水泵為單次限時運轉。指令於 ESP32
                  下次輪詢（約 1 秒）時生效。
                </p>
              </div>
            </div>
            {ctrl ? (
              <div className="stack">
                <ModeSwitch
                  mode={ctrl.mode}
                  reportedMode={reading?.control_mode ?? null}
                  fresh={fresh}
                  pending={send.isPending}
                  canManual={actuators.length > 0}
                  onSelect={(mode) =>
                    command({ mode }, mode === 'MANUAL' ? '已切換到 MANUAL' : '已切換回 AUTO')
                  }
                />
                <ActuatorPanel
                  actuators={actuators}
                  command={{ led: ctrl.led, fan: ctrl.fan }}
                  reported={{
                    led: reading?.led_state ?? null,
                    fan: reading?.fan_state ?? null,
                    pump: reading?.pump_state ?? null,
                  }}
                  manual={manual}
                  fresh={fresh}
                  pending={send.isPending}
                  pumpWaiting={pumpWaiting}
                  pumpDuration={device.settings.pump_duration}
                  onToggle={(key, next) =>
                    command(
                      key === 'led' ? { led: next } : { fan: next },
                      `${key === 'led' ? '補光 LED' : '風扇'}指令已送出`,
                    )
                  }
                  onPump={triggerPump}
                />
                <p className="muted small">
                  水泵運轉期間 ESP32 會暫停上傳，短暫的 ON 狀態可能不會出現在回報中。本次開機已澆水{' '}
                  {reading?.pump_cycles ?? '—'} / {device.settings.pump_max_cycles} 次。
                </p>
              </div>
            ) : (
              <div className="empty">載入控制狀態…</div>
            )}
          </section>
        ) : (
          <section className="panel">
            <h2 className="panel-title">設備控制</h2>
            <p className="panel-hint">此節點只有感測器，沒有可控制的設備。</p>
          </section>
        )}

        {/* ---------- 告警 ---------- */}
        <section className="panel" aria-labelledby="device-alerts">
          <div className="panel-header">
            <div>
              <h2 id="device-alerts" className="panel-title">
                環境異常告警
              </h2>
              <p className="panel-hint">告警門檻與控制門檻互相獨立，告警不會改變設備開關。</p>
            </div>
            <Link to={`/settings/alert-rules?greenhouse=${device.greenhouse_id}`} className="small">
              調整告警規則 <ArrowRight aria-hidden weight="bold" />
            </Link>
          </div>
          <AlertList
            events={device.alerts}
            now={now}
            showDevice={false}
            emptyText={fresh ? '目前沒有超出告警門檻的項目' : '資料未更新，無法判定目前環境是否正常'}
            ackPendingId={ack.isPending ? ack.variables : null}
            onAck={(id) =>
              ack.mutate(id, {
                onSuccess: () => toast.success('已確認告警'),
                onError: (e) => toast.error('確認失敗', errorMessage(e)),
              })
            }
          />
        </section>
      </div>

      <PlantPanel key={device.id} deviceId={device.id} />

      {/* ---------- 歷史曲線 ---------- */}
      <section className={`panel ${styles.section}`} aria-labelledby="history-title">
        <div className="panel-header">
          <div>
            <h2 id="history-title" className="panel-title">
              歷史環境趨勢：{meta.label}
            </h2>
            <p className="panel-hint">
              每 {history.data?.sample_interval_seconds ?? 30} 秒記錄一筆，保留{' '}
              {history.data?.retention_days ?? 30} 天；曲線依時段平均，統計值使用原始紀錄。
            </p>
          </div>
          <div className={styles.filters}>
            <label className="field">
              <span className="visually-hidden">監測項目</span>
              <select
                className="select"
                value={activeMetric}
                onChange={(e) => setMetric(e.target.value as HistoryMetric)}
              >
                {historyMetrics.map((m) => (
                  <option key={m} value={m}>
                    {HISTORY_META[m].label}（{HISTORY_META[m].unit}）
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="visually-hidden">時間範圍</span>
              <select className="select" value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                {HOURS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        {history.data ? (
          <>
            <HistoryChart
              data={history.data}
              unit={meta.unit}
              digits={meta.digits === 0 ? 0 : 1}
              label={meta.label}
              thresholds={thresholdsFor(rules.data, activeMetric)}
              now={now}
            />
            <div className={styles.stats}>
              {(
                [
                  ['最低值', history.data.stats.minimum],
                  ['平均值', history.data.stats.average],
                  ['最高值', history.data.stats.maximum],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <div className="muted small">{label}</div>
                  <div className={styles.statValue}>
                    {fmtNumber(value, meta.digits === 0 ? 0 : 1)} <small>{meta.unit}</small>
                  </div>
                </div>
              ))}
              <div>
                <div className="muted small">資料筆數</div>
                <div className={styles.statValue}>{history.data.stats.count}</div>
              </div>
            </div>
          </>
        ) : history.isError ? (
          <div className="notice critical">讀取歷史資料失敗：{errorMessage(history.error)}</div>
        ) : (
          <div className="empty">載入歷史資料…</div>
        )}
      </section>

      <div className={styles.columns}>
        {/* ---------- 控制門檻 ---------- */}
        <section className="panel" aria-labelledby="settings-title">
          <div className="panel-header">
            <div>
              <h2 id="settings-title" className="panel-title">
                自動控制門檻
              </h2>
              <p className="panel-hint">儲存後 ESP32 會在下次輪詢時同步，並寫入裝置的 Flash。</p>
            </div>
          </div>
          {visibleFields.length > 0 ? (
            <ThresholdForm
              key={JSON.stringify(device.settings)}
              initial={device.settings}
              fields={visibleFields}
              saving={saveSettings.isPending}
              onSubmit={(values) =>
                saveSettings.mutate(values, {
                  onSuccess: () => toast.success('控制門檻已儲存', 'ESP32 會於下次連線時同步'),
                  onError: (e) => toast.error('儲存失敗', errorMessage(e)),
                })
              }
            />
          ) : (
            <p className="muted small">此節點沒有致動器，不需要控制門檻。</p>
          )}
        </section>

        {/* ---------- 系統資訊與操作紀錄 ---------- */}
        <section className="panel" aria-labelledby="info-title">
          <h2 id="info-title" className="panel-title">
            系統資訊
          </h2>
          <dl className={styles.info}>
            <dt>裝置 ID</dt>
            <dd>
              <code>{device.id}</code>
            </dd>
            <dt>韌體版本</dt>
            <dd>{device.firmware_version ?? '—'}</dd>
            <dt>Wi-Fi 訊號</dt>
            <dd>{device.rssi !== null ? `${device.rssi} dBm` : '—'}</dd>
            <dt>IP 位址</dt>
            <dd>{device.ip ?? '—'}</dd>
            <dt>開機時間</dt>
            <dd>{device.uptime_s !== null ? fmtDuration(device.uptime_s) : '—'}</dd>
            <dt>最後接收時間</dt>
            <dd>{fmtFull(device.last_seen_at)}</dd>
            {sensors.includes('tds') && (
              <>
                <dt>TDS 輸出電壓</dt>
                <dd>{fmtNumber(reading?.tds_voltage, 3)} V</dd>
              </>
            )}
            <dt>設備狀態性質</dt>
            <dd>最近一次回報，非實體開關回授</dd>
          </dl>
          <h3 className={styles.subTitle}>最近操作紀錄</h3>
          {audit.data && audit.data.length > 0 ? (
            <ul className={styles.audit}>
              {audit.data.map((a) => (
                <li key={a.id}>
                  <span className="muted tabular">{fmtFull(a.ts)}</span>
                  <span>
                    {a.actor}・{ACTION_LABEL[a.action] ?? a.action}
                    {a.action === 'control.command' && <code>{JSON.stringify(a.detail)}</code>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">尚無操作紀錄</p>
          )}
        </section>
      </div>
    </>
  );
}
