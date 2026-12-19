import { createBrowserRouter, Navigate } from 'react-router';
import { RequireAuth } from './auth/RequireAuth';
import { AppShell } from './components/layout/AppShell';
import { AlertsPage } from './pages/AlertsPage';
import { PlantHealthPage } from './pages/PlantHealthPage';
import { DevicePage } from './pages/DevicePage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OverviewPage } from './pages/OverviewPage';
import { PatrolPhotosPage, PatrolPlantPage } from './pages/PatrolPhotosPage';
import { AlertRulesTab } from './pages/settings/AlertRulesTab';
import { DevicesTab } from './pages/settings/DevicesTab';
import { GreenhousesTab } from './pages/settings/GreenhousesTab';
import { NotificationsTab } from './pages/settings/NotificationsTab';
import { SettingsLayout } from './pages/settings/SettingsLayout';
import { WorldPage } from './world/WorldPage';

/**
 * 路由表。除了 /login 以外都需要登入。
 * 使用 BrowserRouter：Flask（server/fernguard/spa.py）對非 /api 路徑一律回傳 index.html，
 * 直接輸入網址或重新整理都不會 404。
 */
export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Navigate to="/world" replace /> },
      // 3D 溫室世界（three.js 場景在頁面內延遲載入）
      { path: 'world', element: <WorldPage /> },
      { path: 'overview', element: <OverviewPage /> },
      { path: 'plant-recognition', element: <PlantHealthPage /> },
      { path: 'photos', element: <PatrolPhotosPage /> },
      { path: 'photos/:plant', element: <PatrolPlantPage /> },
      { path: 'devices/:deviceId', element: <DevicePage /> },
      { path: 'alerts', element: <AlertsPage /> },
      {
        path: 'settings',
        element: <SettingsLayout />,
        children: [
          { index: true, element: <Navigate to="/settings/greenhouses" replace /> },
          { path: 'greenhouses', element: <GreenhousesTab /> },
          { path: 'alert-rules', element: <AlertRulesTab /> },
          { path: 'devices', element: <DevicesTab /> },
          { path: 'notifications', element: <NotificationsTab /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
