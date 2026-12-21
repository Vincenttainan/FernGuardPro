import {
  Bell,
  BellRinging,
  Camera,
  Cube,
  Gear,
  SignOut,
  SquaresFour,
  WifiSlash,
  type Icon,
} from '@phosphor-icons/react';
import { useEffect, useRef } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { useAlertNotifier } from '../../hooks/useAlertNotifier';
import styles from './AppShell.module.css';

const NAV: { to: string; label: string; icon: Icon }[] = [
  { to: '/world', label: '3D 溫室', icon: Cube },
  { to: '/overview', label: '總覽', icon: SquaresFour },
  { to: '/photos', label: '巡檢照片', icon: Camera },
  { to: '/plant-recognition', label: '植物辨識', icon: Camera },
  { to: '/alerts', label: '告警中心', icon: Bell },
  { to: '/settings', label: '設定', icon: Gear },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const notifier = useAlertNotifier();
  const active = notifier.activeCount;
  const { pathname } = useLocation();
  // 3D 世界佔滿標題列以下的整個視窗
  const fullBleed = pathname.startsWith('/world');

  // 換頁後把焦點移到主內容，鍵盤與螢幕閱讀器使用者不必從頁首重新開始（第一次載入不移動）
  const main = useRef<HTMLElement>(null);
  const firstPath = useRef(pathname);
  useEffect(() => {
    if (pathname === firstPath.current) return;
    firstPath.current = '';
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className={`${styles.shell} ${fullBleed ? styles.fullBleed : ''}`}>
      <a href="#main" className="skip-link">
        跳到主要內容
      </a>
      <header className={styles.header}>
        <div className={styles.inner}>
          <NavLink to="/world" className={styles.brand} aria-label="FernGuard Pro 首頁">
            <img src="/favicon.svg" alt="" width={32} height={32} />
            <span>
              FernGuard Pro
              <small>溫室智慧監測</small>
            </span>
          </NavLink>
          <nav className={styles.nav} aria-label="主選單">
            {NAV.map(({ to, label, icon: Glyph }) => (
              <NavLink key={to} to={to} className={({ isActive }) => (isActive ? styles.active : '')}>
                <Glyph aria-hidden weight="bold" size={18} />
                <span>{label}</span>
                {to === '/alerts' && active > 0 && (
                  <span className={styles.count} aria-label={`，${active} 則進行中告警`}>
                    {active}
                  </span>
                )}
              </NavLink>
            ))}
          </nav>
          <div className={styles.tools}>
            {notifier.connectionLost && (
              <span className={styles.offline} role="status">
                <WifiSlash aria-hidden weight="bold" /> <span className={styles.toolText}>與伺服器</span>
                連線中斷
              </span>
            )}
            {notifier.permission === 'default' && (
              <button
                type="button"
                className={`btn btn-sm ${styles.toolButton}`}
                onClick={notifier.requestPermission}
                aria-label="開啟瀏覽器通知"
                title="開啟瀏覽器通知"
              >
                <BellRinging aria-hidden weight="bold" size={16} />
                <span className={styles.toolText}>開啟瀏覽器通知</span>
              </button>
            )}
            <span className={styles.user}>{user?.username}</span>
            <button
              type="button"
              className={`btn btn-ghost btn-sm ${styles.toolButton}`}
              aria-label="登出"
              title="登出"
              onClick={async () => {
                await logout();
                navigate('/login', { replace: true });
              }}
            >
              <SignOut aria-hidden weight="bold" size={16} />
              <span className={styles.toolText}>登出</span>
            </button>
          </div>
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1} className={styles.main}>
        <Outlet />
      </main>
      {!fullBleed && <footer className={styles.footer}>FernGuard Pro · 高價值作物溫室智慧監測系統</footer>}
    </div>
  );
}
