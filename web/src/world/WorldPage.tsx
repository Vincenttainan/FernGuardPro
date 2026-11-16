/**
 * 3D 溫室世界：一次顯示一座溫室，點擊苗床（區域）查看該區環境數值。
 *
 * 操作：
 * - 右滑／左滑（滑鼠拖曳或觸控）：下一座／上一座
 * - 滑鼠右鍵、→、畫面右側箭頭：下一座；←、左側箭頭：上一座
 * - 點擊苗床或下方區域按鈕：聚焦該區域；Esc 或點空白處返回
 * - 數字鍵 1–9：直接選取第 n 個區域
 *
 * 目前溫室與區域記錄在網址（?gh=…&zone=…），重新整理或分享連結都會回到同一個畫面。
 */
import { CaretLeft, CaretRight, ClockClockwise, List, Moon, Sun, type Icon } from '@phosphor-icons/react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Link, useSearchParams } from 'react-router';
import { errorMessage } from '../api/client';
import { useOverview } from '../hooks/useAdmin';
import { useNow } from '../hooks/useNow';
import { StatusIcon } from '../components/StatusIcon/StatusIcon';
import { CROP_ICON as CropIcon, type StatusIconName } from '../lib/icons';
import { fmtNumber } from '../lib/format';
import type { Tone } from '../lib/status';
import { createLabelBus, type LabelBus } from './labels';
import { TONE_COLOR, dayPhaseAt, deviceTone, swipeIntent, wrapIndex, type DayPhase } from './layout';
import type { DragState, SceneEntry } from './scene/WorldScene';
import { SceneErrorBoundary } from './SceneErrorBoundary';
import { useMediaQuery } from './useMediaQuery';
import { WorldLabels } from './WorldLabels';
import styles from './WorldPage.module.css';
import { ZonePanel } from './ZonePanel';

const WorldScene = lazy(() => import('./scene/WorldScene'));

type PhaseMode = 'auto' | DayPhase;
const PHASE_NEXT: Record<PhaseMode, PhaseMode> = { auto: 'day', day: 'night', night: 'auto' };
const PHASE_LABEL: Record<PhaseMode, { label: string; icon: Icon }> = {
  auto: { label: '依時間', icon: ClockClockwise },
  day: { label: '白天', icon: Sun },
  night: { label: '夜晚', icon: Moon },
};
/** 區域按鈕上的狀態圖示（不只靠顏色區分） */
const TONE_ICON: Record<Tone, StatusIconName> = {
  good: 'ok',
  info: 'ok',
  warning: 'stale',
  serious: 'warning',
  critical: 'critical',
  neutral: 'never',
};

interface Leaving {
  id: string;
  dir: 1 | -1;
}

export function WorldPage() {
  const overview = useOverview();
  const data = overview.data;
  const [params, setParams] = useSearchParams();
  const reducedMotion = useReducedMotion() ?? false;
  const compact = useMediaQuery('(max-width: 899px)');
  const touch = useMediaQuery('(pointer: coarse)');
  const now = useNow(60_000);

  const greenhouses = useMemo(() => data?.greenhouses ?? [], [data]);
  const count = greenhouses.length;
  const found = greenhouses.findIndex((g) => g.id === params.get('gh'));
  const activeIndex = found >= 0 ? found : 0;
  const active = greenhouses[activeIndex];
  const selected = active?.devices.find((d) => d.id === params.get('zone')) ?? null;

  const [leaving, setLeaving] = useState<Leaving[]>([]);
  const [enterFrom, setEnterFrom] = useState<-1 | 0 | 1>(0);
  const [banner, setBanner] = useState<{ id: string; seq: number } | null>(null);
  const [introDone, setIntroDone] = useState(false);
  const [phaseMode, setPhaseMode] = useState<PhaseMode>('auto');
  const phase: DayPhase = phaseMode === 'auto' ? dayPhaseAt(new Date(now * 1000)) : phaseMode;
  const dragRef = useRef<DragState>({ dx: 0, dragging: false, moved: false });
  const labelBus = useRef<LabelBus>(createLabelBus());
  // 苗床與下方區域按鈕互相連動的 hover
  const [hoverId, setHoverId] = useState<string | null>(null);
  const onHover = useCallback(
    (id: string | null) => setHoverId((cur) => (id === null ? null : id === cur ? cur : id)),
    [],
  );

  const criticalDevices = useMemo(
    () =>
      new Set((data?.active_alerts ?? []).filter((e) => e.severity === 'critical').map((e) => e.device_id)),
    [data],
  );

  const setView = useCallback(
    (greenhouseId: string | null, zoneId: string | null) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (greenhouseId) next.set('gh', greenhouseId);
          else next.delete('gh');
          if (zoneId) next.set('zone', zoneId);
          else next.delete('zone');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  /** 切換到第 target 座；exitDir 為目前這座離開的方向（+1 往右、-1 往左） */
  const goTo = (target: number, exitDir: 1 | -1) => {
    if (!active || count < 2) return;
    const next = greenhouses[wrapIndex(target, count)];
    if (next.id === active.id) return;
    setLeaving((list) => [
      ...list.filter((l) => l.id !== next.id && l.id !== active.id),
      { id: active.id, dir: exitDir },
    ]);
    setEnterFrom(exitDir === 1 ? -1 : 1);
    setBanner((b) => ({ id: next.id, seq: (b?.seq ?? 0) + 1 }));
    setIntroDone(true);
    setHoverId(null);
    setView(next.id, null);
  };
  // 依需求：右滑＝下一座（目前溫室往右離開），按鈕／右鍵／方向鍵為一般輪播方向
  const swipeNext = () => goTo(activeIndex + 1, 1);
  const swipePrev = () => goTo(activeIndex - 1, -1);
  const next = () => goTo(activeIndex + 1, -1);
  const prev = () => goTo(activeIndex - 1, 1);
  const selectZone = (id: string | null) => active && setView(active.id, id);

  const onLeft = useCallback((id: string) => setLeaving((list) => list.filter((l) => l.id !== id)), []);
  const activeId = active?.id ?? null;
  const onSelect = useCallback((id: string | null) => setView(activeId, id), [setView, activeId]);

  // 第一次載入：溫室從地面升起並顯示名稱
  useEffect(() => {
    if (!active || introDone) return;
    const t = window.setTimeout(() => setIntroDone(true), 2000);
    return () => window.clearTimeout(t);
  }, [active, introDone]);
  useEffect(() => {
    if (!banner) return;
    const t = window.setTimeout(() => setBanner(null), 1700);
    return () => window.clearTimeout(t);
  }, [banner]);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const el = e.target as HTMLElement | null;
    if (e.altKey || e.ctrlKey || e.metaKey || el?.closest('input, textarea, select, [contenteditable]'))
      return;
    if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') prev();
    else if (e.key === 'Escape') selectZone(null);
    else if (/^[1-9]$/.test(e.key) && active) {
      const device = active.devices[Number(e.key) - 1];
      if (device) selectZone(device.id);
    } else return;
    e.preventDefault();
  });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const drag = dragRef.current;
    const sx = e.clientX;
    const sy = e.clientY;
    const t0 = performance.now();
    let horizontal: boolean | null = null;
    drag.dx = 0;
    drag.moved = false;
    drag.dragging = true;

    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!drag.moved && Math.hypot(dx, dy) > 8) {
        drag.moved = true;
        horizontal = Math.abs(dx) > Math.abs(dy);
      }
      // 只有一座溫室時加阻尼，讓使用者知道拉不動
      if (horizontal) drag.dx = count > 1 ? dx : dx * 0.2;
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const intent = horizontal
        ? swipeIntent(ev.clientX - sx, ev.clientY - sy, performance.now() - t0)
        : null;
      drag.dragging = false;
      drag.dx = 0;
      if (intent === 'next') swipeNext();
      else if (intent === 'prev') swipePrev();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const entries = useMemo<SceneEntry[]>(() => {
    if (!active) return [];
    const list: SceneEntry[] = [{ greenhouse: active, role: 'active', exitDir: 1 }];
    for (const l of leaving) {
      const gh = greenhouses.find((g) => g.id === l.id);
      if (gh && gh.id !== active.id) list.push({ greenhouse: gh, role: 'leaving', exitDir: l.dir });
    }
    return list;
  }, [active, leaving, greenhouses]);

  if (overview.isPending)
    return (
      <div className={styles.world}>
        <FullMessage spinner>載入溫室資料…</FullMessage>
      </div>
    );
  if (overview.isError || !data)
    return (
      <div className={styles.world}>
        <FullMessage>無法載入溫室資料：{errorMessage(overview.error)}</FullMessage>
      </div>
    );
  if (!active)
    return (
      <div className={styles.world}>
        <FullMessage>
          尚未建立任何溫室。請到 <Link to="/settings/greenhouses">設定 → 溫室</Link> 新增。
        </FullMessage>
      </div>
    );

  const bannerId = banner?.id ?? (!introDone ? active.id : null);
  const bannerGh = greenhouses.find((g) => g.id === bannerId);
  const bannerIndex = bannerGh ? greenhouses.indexOf(bannerGh) : -1;
  const ghCritical = active.devices.some((d) => criticalDevices.has(d.id));
  const PhaseIcon = PHASE_LABEL[phaseMode].icon;

  return (
    <div className={`${styles.world} ${phase === 'night' ? styles.night : ''}`}>
      <div
        className={styles.stage}
        onPointerDown={onPointerDown}
        role="img"
        aria-label={`${active.name} 的 3D 場景，共 ${active.devices.length} 個區域${
          active.active_alerts ? `，${active.active_alerts} 則進行中告警` : ''
        }。可用下方區域按鈕或數字鍵查看各區數值。`}
        onContextMenu={(e) => {
          e.preventDefault();
          next();
        }}
      >
        <SceneErrorBoundary
          fallback={
            <FullMessage>
              此瀏覽器無法顯示 3D 場景（需要 WebGL）。請改用 <Link to="/overview">列表總覽</Link>。
            </FullMessage>
          }
        >
          <Suspense fallback={<FullMessage spinner>建立 3D 場景…</FullMessage>}>
            <WorldScene
              entries={entries}
              enterFrom={enterFrom}
              selectedId={selected?.id ?? null}
              hoverId={hoverId}
              criticalDevices={criticalDevices}
              phase={phase}
              reducedMotion={reducedMotion}
              dragRef={dragRef}
              labelBus={labelBus}
              onSelect={onSelect}
              onHover={onHover}
              onLeft={onLeft}
            />
          </Suspense>
        </SceneErrorBoundary>
      </div>

      <WorldLabels
        greenhouse={active}
        selectedId={selected?.id ?? null}
        hoverId={hoverId}
        criticalDevices={criticalDevices}
        bus={labelBus}
      />

      {/* ---------- HUD ---------- */}
      <div className={`${styles.hud} ${selected ? styles.focused : ''}`}>
        <div className={styles.topLeft}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.section
              key={active.id}
              className={`${styles.card} ${styles.ghCard}`}
              initial={{ opacity: 0, y: -14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 10 }}
              transition={{ duration: 0.22 }}
              aria-live="polite"
            >
              <div className={styles.kicker}>
                溫室 {activeIndex + 1} / {count}
              </div>
              <h1 className={styles.ghName}>{active.name}</h1>
              <div className={styles.ghMeta}>
                {active.crop_profile ? (
                  <>
                    <CropIcon aria-hidden weight="bold" /> {active.crop_profile.name}
                  </>
                ) : (
                  '未設定作物'
                )}
                {active.location && `・${active.location}`}・{active.devices.length} 個區域
              </div>
              <div
                className={styles.ghStatus}
                style={
                  {
                    '--tone':
                      TONE_COLOR[active.active_alerts ? (ghCritical ? 'critical' : 'serious') : 'good'],
                  } as CSSProperties
                }
              >
                <StatusIcon name={active.active_alerts > 0 ? (ghCritical ? 'critical' : 'warning') : 'ok'} />
                {active.active_alerts > 0 ? `${active.active_alerts} 則進行中告警` : '狀態正常'}
              </div>
            </motion.section>
          </AnimatePresence>
          {count > 1 && (
            <div className={styles.dots} role="tablist" aria-label="選擇溫室">
              {greenhouses.map((g, i) => (
                <button
                  key={g.id}
                  type="button"
                  role="tab"
                  aria-selected={i === activeIndex}
                  aria-label={g.name}
                  title={g.name}
                  className={`${styles.dot} ${i === activeIndex ? styles.dotActive : ''}`}
                  onClick={() => goTo(i, i > activeIndex ? -1 : 1)}
                />
              ))}
            </div>
          )}
        </div>

        <div className={styles.topRight}>
          <div className={`${styles.card} ${styles.kpi}`}>
            <span>
              <b>{data.kpi.devices_online}</b>/{data.kpi.devices_total} 在線
            </span>
            <span className={data.kpi.alerts_critical ? styles.kpiCritical : ''}>
              <b>{data.kpi.alerts_active}</b> 告警
            </span>
          </div>
          <button
            type="button"
            className={`${styles.card} ${styles.tool}`}
            onClick={() => setPhaseMode((m) => PHASE_NEXT[m])}
            title="切換場景時段"
            aria-label={`場景時段：${PHASE_LABEL[phaseMode].label}（點擊切換）`}
          >
            <PhaseIcon aria-hidden weight="bold" size={18} />
            <span className={styles.toolText}>{PHASE_LABEL[phaseMode].label}</span>
          </button>
          <Link
            to="/overview"
            className={`${styles.card} ${styles.tool}`}
            aria-label="切換到列表檢視"
            title="列表檢視"
          >
            <List aria-hidden weight="bold" size={18} />
            <span className={styles.toolText}>列表檢視</span>
          </Link>
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              className={`${styles.arrow} ${styles.arrowLeft}`}
              onClick={prev}
              aria-label="上一座溫室（←）"
            >
              <CaretLeft aria-hidden weight="bold" />
            </button>
            <button
              type="button"
              className={`${styles.arrow} ${styles.arrowRight}`}
              onClick={next}
              aria-label="下一座溫室（→ 或滑鼠右鍵）"
            >
              <CaretRight aria-hidden weight="bold" />
            </button>
          </>
        )}

        <div className={`${styles.bottom} ${selected && compact ? styles.hidden : ''}`}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={active.id}
              className={styles.zones}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ duration: 0.22 }}
              role="toolbar"
              aria-label="區域"
            >
              {active.devices.length === 0 && <span className={styles.hint}>此溫室尚無節點</span>}
              {active.devices.map((d, i) => {
                const tone = deviceTone(d, criticalDevices.has(d.id));
                const on = d.id === selected?.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={`${styles.card} ${styles.zoneChip} ${on ? styles.zoneChipOn : ''} ${
                      hoverId === d.id ? styles.zoneChipHot : ''
                    }`}
                    style={{ '--tone': TONE_COLOR[tone] } as CSSProperties}
                    aria-pressed={on}
                    onClick={() => selectZone(on ? null : d.id)}
                    onPointerEnter={() => setHoverId(d.id)}
                    onPointerLeave={() => setHoverId(null)}
                  >
                    <kbd>{i + 1}</kbd>
                    <StatusIcon name={TONE_ICON[tone]} className={styles.zoneIcon} />
                    <span className={styles.zoneName}>
                      {d.zone || d.id}
                      <small>{d.name}</small>
                    </span>
                    <span className={styles.zoneTemp}>
                      {d.presence === 'offline' || d.presence === 'never'
                        ? '離線'
                        : `${fmtNumber(d.latest?.temperature, 1)}°`}
                    </span>
                  </button>
                );
              })}
            </motion.div>
          </AnimatePresence>
          <p className={styles.hint}>
            {touch
              ? `${count > 1 ? '左右滑動切換溫室・' : ''}點苗床或下方按鈕查看數值`
              : `${count > 1 ? '右滑／右鍵／→ 下一座・左滑／← 上一座・' : ''}點擊苗床查看環境數值・Esc 返回`}
          </p>
        </div>

        <AnimatePresence>
          {selected && (
            <ZonePanel
              key={selected.id}
              device={selected}
              greenhouseName={active.name}
              hasCritical={criticalDevices.has(selected.id)}
              compact={compact}
              onClose={() => selectZone(null)}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {bannerGh && (
            <motion.div
              key={`${bannerGh.id}-${banner?.seq ?? 0}`}
              className={styles.banner}
              initial={{ opacity: 0, scale: 0.85, filter: 'blur(8px)' }}
              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 1.08, filter: 'blur(6px)' }}
              transition={{ duration: reducedMotion ? 0 : 0.45, ease: [0.2, 0.9, 0.3, 1] }}
              aria-hidden
            >
              <span className={styles.bannerKicker}>
                GREENHOUSE {String(bannerIndex + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
              </span>
              <span className={styles.bannerTitle}>{bannerGh.name}</span>
              {bannerGh.crop_profile && (
                <span className={styles.bannerSub}>
                  <CropIcon aria-hidden weight="bold" /> {bannerGh.crop_profile.name}
                </span>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function FullMessage({ children, spinner }: { children: ReactNode; spinner?: boolean }) {
  return (
    <div className={styles.message}>
      {spinner && <span className={styles.spinner} aria-hidden />}
      <div>{children}</div>
    </div>
  );
}
