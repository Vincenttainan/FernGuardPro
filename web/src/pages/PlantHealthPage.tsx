import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { errorMessage } from '../api/client';
import { api } from '../api/endpoints';
import type { PatrolAssessment } from '../api/types';
import { PageHeader } from '../components/layout/PageHeader';
import { PlantPanel } from './DevicePage';
import styles from './PlantHealthPage.module.css';

function Photo({ item, busy, revision, onApprove }: {
  item: PatrolAssessment;
  busy: boolean;
  revision: number;
  onApprove: (item: PatrolAssessment) => void;
}) {
  const original = api.plantPhotoUrl(item.device_id, item.id);
  const review = item.status === 'review';
  const showHeatmap = review && item.has_heatmap;
  const preview = showHeatmap ? `${api.plantHeatmapUrl(item.device_id, item.id)}?v=${revision}` : original;
  return (
    <li>
      <a href={preview} target="_blank" rel="noreferrer">
        <img src={preview} alt={item.filename} loading="lazy" />
      </a>
      <strong className={review ? styles.review : item.status === 'similar' ? styles.healthy : undefined}>
        {review ? '疑似不健康' : item.status === 'similar' ? '健康' : '請重拍'}
        {item.manually_confirmed && '（人工確認）'}
      </strong>
      <span>植物 {item.plant_id} · {item.filename}</span>
      {!item.manually_confirmed && item.status !== 'retake' && (
        <button type="button" className="btn" disabled={busy} onClick={() => onApprove(item)}>
          加入基準
        </button>
      )}
      {showHeatmap && <a href={original} target="_blank" rel="noreferrer">原圖</a>}
    </li>
  );
}

export function PlantHealthPage() {
  const devices = useQuery({ queryKey: ['plant-recognition-devices'], queryFn: api.devices });
  const records = useQuery({
    queryKey: ['plant-recognition'], queryFn: api.patrolAssessments, refetchInterval: 5000,
  });
  const [deviceId, setDeviceId] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [reviewMessage, setReviewMessage] = useState('');
  const [revision, setRevision] = useState(0);
  const groups = new Map<string, PatrolAssessment[]>();
  for (const item of records.data ?? []) {
    const group = groups.get(item.greenhouse_id) ?? [];
    group.push(item);
    groups.set(item.greenhouse_id, group);
  }

  async function approve(item: PatrolAssessment) {
    if (!window.confirm(`確認 ${item.filename} 的植物外觀健康，並加入基準？`)) return;
    setReanalyzing(true);
    setReviewMessage('');
    try {
      await api.approvePlantPhoto(item.device_id, item.id);
      await records.refetch({ throwOnError: true });
      setReviewMessage(`已將 ${item.filename} 加入基準。`);
    } catch (error) {
      setReviewMessage(errorMessage(error));
    } finally {
      setReanalyzing(false);
    }
  }

  async function reanalyze(item: PatrolAssessment) {
    setReanalyzing(true);
    setReviewMessage(`正在重新辨識植物 ${item.plant_id} 的巡檢照片…`);
    try {
      const result = await api.reanalyzePatrol(item.device_id, item.plant_id);
      await records.refetch({ throwOnError: true });
      setRevision((value) => value + 1);
      setReviewMessage(`植物 ${item.plant_id} 已重新辨識 ${result.reanalyzed} 張照片。`);
    } catch (error) {
      setReviewMessage(errorMessage(error));
    } finally {
      setReanalyzing(false);
    }
  }

  async function upload() {
    if (uploading || files.length === 0) return;
    setUploading(true);
    setMessages([]);
    for (const file of files) {
      try {
        if (file.size > 8 * 1024 * 1024) throw new Error('照片超過 8 MiB');
        await api.uploadPatrolAssessment(file);
        setMessages((items) => [...items, `${file.name}：已完成`]);
      } catch (error) {
        setMessages((items) => [...items, `${file.name}：${errorMessage(error)}`]);
      }
    }
    await records.refetch();
    setUploading(false);
  }

  return (
    <>
      <PageHeader title="植物辨識" />
      <section className="panel" aria-label="批次上傳">
        <form className={styles.upload} onSubmit={(event) => { event.preventDefault(); void upload(); }}>
          <label>巡檢照片
            <input type="file" multiple accept="image/jpeg" onChange={(event) => {
              setFiles(Array.from(event.target.files ?? []));
            }} disabled={uploading} />
          </label>
          <button className="btn btn-primary" disabled={uploading || reanalyzing || !files.length}>
            {uploading ? '辨識中…' : '上傳並辨識'}
          </button>
        </form>
        <p className="muted">檔名格式為 plant_植物編號_yyyyMMdd_HHmmss.jpg</p>
        {messages.length > 0 && <ul aria-live="polite">{messages.map((message, index) => <li key={index}>{message}</li>)}</ul>}
      </section>
      {reviewMessage && <p role="status">{reviewMessage}</p>}
      {records.isPending && <p>載入中…</p>}
      {records.isError && <p role="alert">{errorMessage(records.error)}</p>}
      {records.data?.length === 0 && <p>目前沒有巡檢辨識紀錄。</p>}
      {[...groups].map(([id, items]) => (
        <section key={id} className={`panel ${styles.group}`}>
          <h2>{items[0].greenhouse_name}（{id}）</h2>
          {[...new Map(items.map((item) => [JSON.stringify([item.device_id, item.plant_id]), item]))]
            .map(([key, item]) => (
              <button key={key} type="button" className="btn" disabled={uploading || reanalyzing}
                onClick={() => void reanalyze(item)}>
                重新辨識植物 {item.plant_id}
              </button>
            ))}
          {(['review', 'similar', 'retake'] as const).map((status) => {
            const photos = items.filter((item) => item.status === status);
            return photos.length > 0 && (
              <div key={status}>
                <h3>{status === 'review' ? '疑似不健康' : status === 'similar' ? '健康' : '請重拍'}</h3>
                <ul className={status === 'review' ? styles.large : styles.small}>
                  {photos.map((item) => <Photo key={item.id} item={item} busy={uploading || reanalyzing}
                    revision={revision} onApprove={(photo) => void approve(photo)} />)}
                </ul>
              </div>
            );
          })}
        </section>
      ))}
      <details className={`panel ${styles.group}`}>
        <summary>單張辨識與基準管理</summary>
        <label>裝置
          <select value={deviceId} onChange={(event) => setDeviceId(event.target.value)}>
            <option value="">選擇裝置</option>
            {devices.data?.map((device) => <option key={device.id} value={device.id}>{device.name}（{device.id}）</option>)}
          </select>
        </label>
        {deviceId && <PlantPanel key={deviceId} deviceId={deviceId} />}
      </details>
    </>
  );
}
