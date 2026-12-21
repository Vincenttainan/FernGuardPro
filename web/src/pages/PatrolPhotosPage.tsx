/**
 * 巡檢照片：手機拍照後上傳到 Flask 的原始照片，依「溫室・區域」分組。
 * /photos          各植物最新照片＋新鮮度
 * /photos/:plant   單株的大圖檢視與歷史時間軸
 * 區域對應來自 server/plant_map.json（植物編號 → 節點）。
 */
import { ArrowRight, CaretLeft, CaretRight, DownloadSimple } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { errorMessage } from '../api/client';
import { api } from '../api/endpoints';
import type { PlantPhotoGroup } from '../api/types';
import { PageHeader } from '../components/layout/PageHeader';
import { StatusBadge } from '../components/StatusBadge/StatusBadge';
import { usePatrolPhotos } from '../hooks/usePatrolPhotos';
import { useNow } from '../hooks/useNow';
import { fmtAgo, fmtFull, fmtTime } from '../lib/format';
import { dayLabel, freshness, groupByZone, latestCarCaptures } from '../lib/patrol';
import styles from './PatrolPhotosPage.module.css';

function PlantCard({ plant, now }: { plant: PlantPhotoGroup; now: number }) {
  const latest = plant.photos[0];
  if (!latest) {
    return (
      <div className={styles.card}>
        <div className={styles.placeholder}>尚未收到照片</div>
        <div className={styles.meta}>
          <strong>植物 {plant.plant}</strong>
          <span className="muted small">請確認手機 App 在前景，並已連上 Flask</span>
        </div>
      </div>
    );
  }
  const age = Math.max(0, now - latest.taken_at);
  return (
    <Link className={styles.card} to={`/photos/${encodeURIComponent(plant.plant)}`}>
      <img
        src={api.patrolThumbUrl(plant.plant, latest.name)}
        alt={`植物 ${plant.plant} 最新照片`}
        loading="lazy"
      />
      <div className={styles.meta}>
        <strong>植物 {plant.plant}</strong>
        <span className="muted small">{fmtAgo(age)}</span>
        <StatusBadge status={freshness(age)} size="sm" />
      </div>
    </Link>
  );
}

/** 頂端的 Demo 區塊：自走車（ESP32 → 手機）實際拍到並上傳的照片（uploads/car/），單株顯示最新一張。 */
function DemoSection({ plants, now }: { plants: PlantPhotoGroup[]; now: number }) {
  const capture = latestCarCaptures(plants)[0];
  return (
    <section className={styles.demo} aria-labelledby="demo-title">
      <div className={styles.groupHeader}>
        <h2 id="demo-title">Demo：自走車實拍</h2>
        <span className="muted small">手機收到 ESP32 指令拍照後上傳的照片，顯示最新一張</span>
      </div>
      {!capture ? (
        <div className="empty">
          尚未收到自走車實拍照片。請確認手機 App 在前景、已連上這台伺服器，並完成一次拍照上傳。
        </div>
      ) : (
        <div className={styles.grid}>
          {(() => {
            const { plant, photo, count } = capture;
            const age = Math.max(0, now - photo.taken_at);
            return (
              <Link
                className={styles.card}
                to={`/photos/${encodeURIComponent(plant.plant)}?photo=${encodeURIComponent(photo.name)}`}
              >
                <img
                  src={api.patrolThumbUrl(plant.plant, photo.name)}
                  alt="自走車實拍最新照片"
                  loading="lazy"
                />
                <div className={styles.meta}>
                  <strong>自走車實拍</strong>
                  <span className="muted small">
                    {fmtAgo(age)}・共 {count} 張實拍
                  </span>
                  <StatusBadge status={freshness(age)} size="sm" />
                </div>
              </Link>
            );
          })()}
        </div>
      )}
    </section>
  );
}

export function PatrolPhotosPage() {
  const query = usePatrolPhotos();
  const now = useNow(1000);

  if (query.isPending) return <div className="empty">載入中…</div>;
  if (query.isError || !query.data)
    return <div className="notice critical">無法載入巡檢照片：{errorMessage(query.error)}</div>;

  const plants = query.data.plants;
  const zonePlants = plants.filter((p) => p.plant !== 'car');
  const withPhotos = zonePlants.filter((p) => p.photos.length > 0);
  const stale = withPhotos.filter((p) => now - p.photos[0].taken_at >= 86400).length;

  return (
    <>
      <PageHeader
        title="巡檢照片"
        subtitle={
          <span>
            {withPhotos.length} 株有照片{stale > 0 && `，${stale} 株超過 1 天未更新`}・每 10 秒自動更新
          </span>
        }
      />
      <DemoSection plants={plants} now={now} />
      {zonePlants.length === 0 ? (
        <div className="panel empty">
          尚未收到任何照片。請確認手機 App 已連上這台伺服器，並完成一次拍照上傳。
        </div>
      ) : (
        <div className={styles.groups}>
          {groupByZone(plants).map((group) => (
            <section key={group.key || 'unassigned'} aria-labelledby={`zone-${group.key || 'unassigned'}`}>
              <div className={styles.groupHeader}>
                <h2 id={`zone-${group.key || 'unassigned'}`}>{group.title}</h2>
                <span className="muted small">{group.subtitle}</span>
              </div>
              <div className={styles.grid}>
                {group.plants.map((plant) => (
                  <PlantCard key={plant.plant} plant={plant} now={now} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function PlantViewer({ plant, now }: { plant: PlantPhotoGroup; now: number }) {
  const { photos, device } = plant;
  const isCar = plant.plant === 'car';
  const title = isCar ? '自走車實拍' : `植物 ${plant.plant}`;

  // 記住的是檔名而不是順位：輪詢帶來新照片時，正在看的那張不會被換掉；沒選過就跟著最新一張
  // 從 Demo 區塊點進來時，網址帶 ?photo=檔名，直接停在那一張
  const [params] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(params.get('photo'));
  const found = selected ? photos.findIndex((p) => p.name === selected) : 0;
  const index = found < 0 ? 0 : found;
  const photo = photos[index];
  const strip = useRef<HTMLDivElement>(null);

  const go = (next: number) => {
    if (next >= 0 && next < photos.length) setSelected(photos[next].name);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.key === 'ArrowRight') go(index + 1);
      if (event.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    strip.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [photo.name]);

  const days: { label: string; items: { index: number; name: string; takenAt: number }[] }[] = [];
  photos.forEach((p, i) => {
    const label = dayLabel(p.taken_at, now);
    if (days.at(-1)?.label !== label) days.push({ label, items: [] });
    days.at(-1)!.items.push({ index: i, name: p.name, takenAt: p.taken_at });
  });

  const age = Math.max(0, now - photo.taken_at);
  const url = api.patrolPhotoUrl(plant.plant, photo.name);

  return (
    <>
      <PageHeader
        breadcrumb={
          <>
            <Link to="/photos">巡檢照片</Link>
            {device && ` › ${[device.greenhouse_name, device.zone].filter(Boolean).join(' › ')}`}
          </>
        }
        title={title}
        subtitle={
          <span>
            {isCar
              ? 'Demo 實拍'
              : device
                ? `${device.zone ? `${device.zone}・` : ''}${device.name}（${device.id}）`
                : '未指定區域'}
            ・共 {photos.length} 張
          </span>
        }
        actions={
          device && (
            <Link to={`/devices/${encodeURIComponent(device.id)}`} className="small">
              查看{device.zone || device.name}環境數值 <ArrowRight aria-hidden weight="bold" />
            </Link>
          )
        }
      />

      <div className={styles.view}>
        <img src={url} alt={`${title} 於 ${fmtFull(photo.taken_at)} 拍攝`} />
      </div>
      <div className={styles.caption}>
        <strong className="tabular">{fmtFull(photo.taken_at)}</strong>
        <span className="muted small">{fmtAgo(age)}</span>
        {photo.source === 'car' && <span className={styles.source}>自走車實拍</span>}
        <code>{photo.name}</code>
      </div>
      <div className="row">
        <button type="button" className="btn" onClick={() => go(index - 1)} disabled={index === 0}>
          <CaretLeft aria-hidden weight="bold" /> 較新
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => go(index + 1)}
          disabled={index === photos.length - 1}
        >
          較舊 <CaretRight aria-hidden weight="bold" />
        </button>
        <a className={`btn ${styles.download}`} href={url} download={photo.name}>
          <DownloadSimple aria-hidden weight="bold" /> 下載原圖
        </a>
      </div>

      <div ref={strip} className={styles.timeline}>
        {days.map((day) => (
          <section key={day.label} aria-label={day.label}>
            <h3>{day.label}</h3>
            <div className={styles.strip}>
              {day.items.map((item) => (
                <button
                  key={item.name}
                  type="button"
                  className={styles.thumb}
                  aria-current={item.index === index}
                  aria-label={fmtFull(item.takenAt)}
                  onClick={() => setSelected(item.name)}
                >
                  <img src={api.patrolThumbUrl(plant.plant, item.name)} alt="" loading="lazy" />
                  <span className="tabular">{fmtTime(item.takenAt)}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}

export function PatrolPlantPage() {
  const { plant = '' } = useParams();
  const query = usePatrolPhotos();
  const now = useNow(1000);

  if (query.isPending) return <div className="empty">載入中…</div>;
  if (query.isError || !query.data)
    return <div className="notice critical">無法載入巡檢照片：{errorMessage(query.error)}</div>;

  const item = query.data.plants.find((p) => p.plant === plant);
  if (!item || item.photos.length === 0) {
    return (
      <>
        <PageHeader
          breadcrumb={<Link to="/photos">巡檢照片</Link>}
          title={plant === 'car' ? '自走車實拍' : `植物 ${plant}`}
        />
        <div className="panel empty">
          {item ? '尚未收到這株植物的照片。' : '找不到這株植物。'} <Link to="/photos">回到全部植物</Link>
        </div>
      </>
    );
  }
  return <PlantViewer key={plant} plant={item} now={now} />;
}
