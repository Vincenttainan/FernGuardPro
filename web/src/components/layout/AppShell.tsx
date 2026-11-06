import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { useAlertNotifier } from '../../hooks/useAlertNotifier';
import styles from './AppShell.module.css';

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const notifier = useAlertNotifier();
  const active = notifier.activeCount;
  // 3D 世界佔滿標題列以下的整個視窗
  const fullBleed = useLocation().pathname.startsWith('/world');

  return (
    <div className={`${styles.shell} ${fullBleed ? styles.fullBleed : ''}`}>
      <header className={styles.header}>
        <div className={styles.inner}>
          <NavLink to="/world" className={styles.brand}>
            <img src="/favicon.svg" alt="" width={32} height={32} />
            <span>
              FernGuard Pro
              <small>溫室智慧監測</small>
            </span>
          </NavLink>
          <nav className={styles.nav} aria-label="主選單">
            <NavLink to="/world" className={({ isActive }) => (isActive ? styles.active : '')}>
              3D 溫室
            </NavLink>
            <NavLink to="/overview" className={({ isActive }) => (isActive ? styles.active : '')}>
              總覽
            </NavLink>
            <NavLink to="/alerts" className={({ isActive }) => (isActive ? styles.active : '')}>
              告警中心
              {active > 0 && (
                <span className={styles.count} aria-label={`${active} 則進行中告警`}>
                  {active}
                </span>
              )}
            </NavLink>
            <NavLink to="/settings" className={({ isActive }) => (isActive ? styles.active : '')}>
              設定
            </NavLink>
          </nav>
          <div className={styles.tools}>
            {notifier.permission === 'default' && (
              <button type="button" className="btn btn-sm" onClick={notifier.requestPermission}>
                🔔 開啟瀏覽器通知
              </button>
            )}
            {notifier.connectionLost && <span className={styles.offline}>⚠ 與伺服器連線中斷</span>}
            <span className={styles.user}>{user?.username}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={async () => {
                await logout();
                navigate('/login', { replace: true });
              }}
            >
              登出
            </button>
          </div>
        </div>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
      {!fullBleed && <footer className={styles.footer}>FernGuard Pro · 高價值作物溫室智慧監測系統</footer>}
    </div>
  );
}
