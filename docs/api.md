# FernGuard Pro API 規格（v1）

> 對應程式：`server/fernguard/api/`、`server/fernguard/services/views.py`、`web/src/api/types.ts`。
> 修改欄位時，三處與本文件要在同一個 commit 更新。

## 通則

| 項目 | 規定 |
|------|------|
| 基底路徑 | `/api/v1` |
| 時間 | 一律為 UTC epoch 秒（整數），前端轉成 Asia/Taipei 顯示 |
| 網頁 API 回應 | 成功 `{"data": ...}`；失敗 `{"error": {"code": "...", "message": "..."}}` |
| 網頁 API 驗證 | Session cookie（`HttpOnly`、`SameSite=Lax`），先呼叫 `POST /auth/login` |
| 寫入型請求 | `Content-Type` 必須是 `application/json`，否則回 400 |
| 裝置 API 驗證 | Header `X-Device-Key: <裝置金鑰>`；裝置不存在與金鑰錯誤都回 401 `INVALID_DEVICE_KEY` |

### 常見錯誤碼

| HTTP | code | 說明 |
|------|------|------|
| 400 | `VALIDATION_ERROR` | 欄位錯誤，`message` 說明原因 |
| 401 | `UNAUTHORIZED` | 未登入或 session 過期 |
| 401 | `INVALID_CREDENTIALS` | 帳號或密碼錯誤 |
| 401 | `INVALID_DEVICE_KEY` | 裝置 ID 或金鑰錯誤 |
| 404 | `NOT_FOUND` | 找不到溫室、裝置、告警或 API |
| 409 | `DEVICE_STALE` | 裝置資料過期（> 15 秒），不能切到或使用 MANUAL |
| 409 | `NOT_MANUAL` | 不在 MANUAL 模式時送出 LED／風扇／水泵指令 |
| 409 | `UNSUPPORTED` | 裝置沒有該致動器 |
| 409 | `DUPLICATE_ID` | 溫室或裝置 ID 已存在 |
| 409 | `ALREADY_RESOLVED` | 告警已解除，不能確認 |
| 409 | `NOT_EMPTY` | 溫室內還有裝置，不能刪除 |

---

## 1. 裝置端 API（ESP32／模擬器）

### `POST /api/v1/node/{device_id}/telemetry`

Body（與舊版 `/sensor` 相同，新增欄位皆為選填）：

```json
{
  "temperature": 25.3, "humidity": 60.1, "light_raw": 800, "soil_raw": 1200,
  "tds_raw": 300, "tds_voltage": 0.24, "tds_ppm": 120.5,
  "led_state": false, "fan_state": false, "pump_state": false,
  "control_mode": "AUTO", "pump_cycles": 0,
  "fw": "1.1.0", "uptime_s": 3600, "rssi": -61
}
```

- 數值欄位可為 `null`（感測器故障）；布林欄位必須是 `true/false`；至少要有一個可辨識欄位。
- 只送部分欄位時，未送出的欄位沿用上一次的值。
- 回應：`{"status": "ok"}`。
- 伺服器每台裝置每 `HISTORY_INTERVAL_SECONDS`（30 秒）寫入一筆歷史資料，並在每次收到資料時評估告警。

### `GET /api/v1/node/{device_id}/control`

回應 `text/plain`，12 欄 CSV（格式與舊版 `/device-control` 完全相同）：

```
MODE,LED,FAN,PUMP_ID,lightOn,lightOff,fanOn,fanOff,soilDry,pumpMs,cooldownMs,maxCycles
MANUAL,1,0,2,500,600,30.0,28.0,500,2000,60000,3
```

欄位說明見 [firmware-protocol.md](firmware-protocol.md)。

### 舊韌體相容層

`ENABLE_LEGACY_API=true`（預設）時提供，對應到 `LEGACY_DEVICE_ID`（預設 `gh-a-01`），**不檢查金鑰**：

| 舊路徑 | 等同於 |
|--------|--------|
| `POST /sensor` | `POST /api/v1/node/{LEGACY_DEVICE_ID}/telemetry` |
| `GET /device-control` | `GET /api/v1/node/{LEGACY_DEVICE_ID}/control` |

---

## 2. 登入

| Method | Path | Body | 回應 `data` |
|--------|------|------|-------------|
| `POST` | `/auth/login` | `{"username","password"}` | `{"id","username"}` |
| `POST` | `/auth/logout` | `{}` | `{"logged_out": true}` |
| `GET` | `/auth/me` | — | `{"id","username"}`；未登入回 401 |

---

## 3. 網頁端 API（需要登入）

### 總覽

`GET /overview`

```jsonc
{
  "generated_at": 1793757600,
  "kpi": { "devices_total": 6, "devices_online": 5, "alerts_active": 2,
           "alerts_critical": 1, "alerts_unacknowledged": 1 },
  "greenhouses": [ /* Greenhouse + devices: (Device + spark)[] + active_alerts */ ],
  "active_alerts": [ /* AlertEvent，最多 20 筆 */ ]
}
```

`spark`：最近 24 小時、每小時平均溫度 `[{ "ts", "value" }]`。

### 溫室

| Method | Path | 說明 |
|--------|------|------|
| `GET` | `/greenhouses` | `Greenhouse[]` |
| `POST` | `/greenhouses` | `{"id","name","location?"}` → 201 `Greenhouse` |
| `GET` | `/greenhouses/{id}` | `Greenhouse` ＋ `devices: Device[]` |
| `PATCH` | `/greenhouses/{id}` | `{"name?","location?"}` |
| `DELETE` | `/greenhouses/{id}` | 只能刪除沒有裝置的溫室 |
| `GET` | `/greenhouses/{id}/alert-rules` | `AlertRule[]` |
| `PUT` | `/greenhouses/{id}/alert-rules` | `{"rules": AlertRule[]}`：整包取代（有 `id` 的更新、沒有 `id` 的新增、未送出的刪除） |
| `POST` | `/greenhouses/{id}/apply-profile` | `{"profile_id","preview": true}` 預覽；`preview: false` 套用 → `ProfilePreview` |
| `GET` | `/crop-profiles` | `CropProfile[]`（含 `control_defaults`、`alert_defaults`） |

### 裝置

| Method | Path | 說明 |
|--------|------|------|
| `GET` | `/devices` | `Device[]` |
| `POST` | `/devices` | `{"id","greenhouse_id","name","zone?","capabilities?","is_simulated?"}` → 201 `{"device","api_key"}`（金鑰只回傳這一次） |
| `GET` | `/devices/{id}/latest` | `Device` ＋ `greenhouse_name`、`alerts: AlertEvent[]`、`settings: ControlSettings` |
| `PATCH` | `/devices/{id}` | `{"name?","zone?","capabilities?"}` |
| `DELETE` | `/devices/{id}` | 連同歷史資料與告警一併刪除 |
| `POST` | `/devices/{id}/rotate-key` | `{"device_id","api_key"}`，舊金鑰立即失效 |
| `GET` | `/devices/{id}/control` | `ControlState` |
| `POST` | `/devices/{id}/control` | `{"mode":"AUTO"\|"MANUAL"}`／`{"led":bool}`／`{"fan":bool}`／`{"pump":"trigger"}` → `ControlState` |
| `GET` | `/devices/{id}/settings` | `ControlSettings` |
| `PUT` | `/devices/{id}/settings` | 完整的 `ControlSettings`（8 個欄位都要送） |
| `GET` | `/devices/{id}/history?metric=temperature&hours=24` | `HistoryResponse`；`metric` ∈ `temperature, humidity, light_raw, soil_raw, tds_ppm`；`hours` ∈ `1, 24, 168, 720` |
| `GET` | `/devices/{id}/alert-rules` | 此裝置實際生效的規則（溫室規則＋裝置覆寫，只含啟用且裝置有該感測器者） |

**控制規則（與舊版相同）**：

- 目標模式是 MANUAL 且裝置不是 online → 409 `DEVICE_STALE`
- 有 `led`／`fan`／`pump` 但目標模式不是 MANUAL → 409 `NOT_MANUAL`
- 切回 AUTO 時 `led`、`fan` 自動設為 false
- `pump: "trigger"` 讓 `pump_request_id` +1（只增不減，重啟後保留）

### 告警

| Method | Path | 說明 |
|--------|------|------|
| `GET` | `/alerts?status=active&greenhouse=&device=&severity=&limit=100` | `status` ∈ `active`（firing＋acknowledged）、`firing`、`acknowledged`、`resolved`、`all` |
| `POST` | `/alerts/{id}/ack` | 確認告警 → `AlertEvent` |

### 操作紀錄與通知

| Method | Path | 說明 |
|--------|------|------|
| `GET` | `/audit?device=&greenhouse=&limit=50` | `AuditEntry[]`（新到舊） |
| `GET` | `/notifications` | `{"channels": [{"name","label","configured"}]}` |
| `POST` | `/notifications/test` | 立即發送測試通知 → `{"results": [{"channel","ok","error"}]}` |

---

## 4. 資料型別

```ts
type Presence = 'online' | 'stale' | 'offline' | 'never';   // ≤15 秒 / 15～60 秒 / >60 秒 / 從未回報

interface Device {
  id: string; greenhouse_id: string; name: string; zone: string;
  capabilities: { sensors: ('temperature'|'humidity'|'light'|'soil'|'tds')[]; actuators: ('led'|'fan'|'pump')[] };
  is_simulated: boolean; firmware_version: string | null;
  presence: Presence; last_seen_at: number | null; age_s: number | null;
  rssi: number | null; ip: string | null; uptime_s: number | null;
  latest: LatestReading | null;   // 最近一次回報（含 ts）
  active_alerts: number;
}

interface ControlState {
  device_id: string; mode: 'AUTO' | 'MANUAL'; led: boolean; fan: boolean;
  pump_request_id: number; updated_at: number; updated_by: string | null;
  reported_mode: 'AUTO' | 'MANUAL' | null;   // ESP32 實際回報的模式
  presence: Presence; actuators: string[];
}

interface ControlSettings {   // 範圍見 server/fernguard/domain/limits.py
  light_on: number; light_off: number; fan_on: number; fan_off: number; soil_dry: number;
  pump_duration: number /* 秒 1～2 */; pump_cooldown: number /* 秒 60～3600 */; pump_max_cycles: number /* 1～3 */;
}

interface AlertRule {
  id?: number; greenhouse_id?: string; device_id: string | null;   // null = 整座溫室
  metric: 'temperature'|'humidity'|'light'|'soil'|'tds'|'offline';
  operator: 'gt' | 'lt'; threshold: number; clear_threshold: number;   // 遲滯：gt 時 clear ≤ threshold
  duration_s: number; severity: 'warning' | 'critical'; enabled: boolean;
}

interface AlertEvent {
  id: number; rule_id: number | null; device_id: string; device_name: string;
  greenhouse_id: string | null; greenhouse_name: string | null;
  metric: string; metric_label: string; unit: string; operator: 'gt'|'lt'; threshold: number;
  severity: 'warning' | 'critical'; status: 'firing' | 'acknowledged' | 'resolved';
  started_at: number; acknowledged_at: number | null; acknowledged_by: string | null; resolved_at: number | null;
  peak_value: number | null; last_value: number | null; message: string;
}

interface HistoryResponse {
  device_id: string; metric: string; hours: number; bucket_seconds: number;
  points: { ts: number; value: number }[];            // 依時段平均，約 180 點
  stats: { minimum; maximum; average; count };         // 原始紀錄統計
  sample_interval_seconds: number; retention_days: number;
  alert_periods: { start: number; end: number | null; severity; event_id }[];
}
```

完整定義以 `web/src/api/types.ts` 為準。
