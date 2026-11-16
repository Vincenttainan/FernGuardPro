import { NavLink, Outlet } from 'react-router';
import { PageHeader } from '../../components/layout/PageHeader';

const TABS = [
  { to: '/settings/greenhouses', label: '溫室與作物設定檔' },
  { to: '/settings/alert-rules', label: '告警規則' },
  { to: '/settings/devices', label: '裝置管理' },
  { to: '/settings/notifications', label: '通知設定' },
];

export function SettingsLayout() {
  return (
    <>
      <PageHeader title="設定" subtitle="各節點的自動控制門檻請到該節點頁面調整。" />
      <nav className="tabs" aria-label="設定分頁">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} className={({ isActive }) => (isActive ? 'active' : '')}>
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
