import { errorMessage } from '../../api/client';
import { StatusBadge } from '../../components/StatusBadge/StatusBadge';
import { useToast } from '../../components/Toast/ToastProvider';
import { useNotificationChannels, useTestNotification } from '../../hooks/useAdmin';
import { useNotificationPermission } from '../../hooks/useNotificationPermission';
import styles from './Settings.module.css';

const PERMISSION_TEXT: Record<string, string> = {
  granted: '已允許',
  denied: '已封鎖（請到瀏覽器網址列左側的網站設定開啟）',
  default: '尚未設定',
  unsupported: '此瀏覽器不支援',
};

export function NotificationsTab() {
  const channels = useNotificationChannels();
  const test = useTestNotification();
  const toast = useToast();
  const notifier = useNotificationPermission();

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">伺服器通知管道</h3>
            <p className="panel-hint">告警觸發、critical 未確認重複通知、恢復正常時，會透過以下管道送出。</p>
          </div>
          <button
            type="button"
            className="btn"
            disabled={test.isPending}
            onClick={() =>
              test.mutate(undefined, {
                onSuccess: (r) => {
                  const failed = r.results.filter((x) => !x.ok);
                  if (failed.length)
                    toast.error('部分管道發送失敗', failed.map((f) => `${f.channel}: ${f.error}`).join('；'));
                  else toast.success('測試通知已送出', r.results.map((x) => x.channel).join('、'));
                },
                onError: (e) => toast.error('發送失敗', errorMessage(e)),
              })
            }
          >
            發送測試通知
          </button>
        </div>
        {channels.data?.channels.map((c) => (
          <div key={c.name} className={styles.channel}>
            <span>
              <strong>{c.label}</strong> <code>{c.name}</code>
            </span>
            <StatusBadge
              size="sm"
              status={
                c.configured
                  ? { tone: 'good', icon: 'ok', label: '已啟用' }
                  : { tone: 'neutral', icon: 'unset', label: '未設定' }
              }
            />
          </div>
        ))}
      </div>

      <div className="panel">
        <h3 className="panel-title">設定 Telegram Bot</h3>
        <ol className={styles.steps}>
          <li>
            在 Telegram 搜尋 <code>@BotFather</code>，輸入 <code>/newbot</code> 建立 bot，取得 Token。
          </li>
          <li>傳任意訊息給你的 bot。</li>
          <li>
            開啟 <code>https://api.telegram.org/bot&lt;TOKEN&gt;/getUpdates</code>，找到 <code>chat.id</code>
            。
          </li>
          <li>
            在 <code>server/.env</code> 填入 <code>TELEGRAM_BOT_TOKEN</code> 與 <code>TELEGRAM_CHAT_ID</code>
            ，重新啟動伺服器。
          </li>
        </ol>
        <p className="muted small" style={{ marginTop: 8 }}>
          註：LINE Notify 已於 2025-03-31 停止服務，因此不提供。
        </p>
      </div>

      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">瀏覽器通知</h3>
            <p className="panel-hint">網頁開著時，新的告警會跳出系統通知；點擊通知會開啟該節點頁面。</p>
          </div>
          {notifier.permission === 'default' && (
            <button type="button" className="btn btn-primary" onClick={notifier.requestPermission}>
              允許瀏覽器通知
            </button>
          )}
        </div>
        <p className="small">目前狀態：{PERMISSION_TEXT[notifier.permission]}</p>
      </div>
    </div>
  );
}
