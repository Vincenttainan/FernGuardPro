# ESP32 韌體與通訊協定

> 對應程式：`esp32/fernguard/fernguard.ino`（v1.1.0）、`server/fernguard/api/device_api.py`、`tools/simulator.py`

## 1. 設定 `secrets.h`

複製 `esp32/fernguard/secrets.example.h` 成 `secrets.h`（不會進版控），填入：

```cpp
#define WIFI_SSID       "手機熱點名稱"
#define WIFI_PASSWORD   "熱點密碼"
#define SERVER_BASE_URL "http://192.168.43.10:5001"   // 不含路徑、結尾不要斜線
#define DEVICE_ID       "gh-a-01"
#define DEVICE_KEY      "seed_demo.py 或網站「裝置管理」產生的金鑰"
```

- `SERVER_BASE_URL`：啟動 `python server/run.py` 時終端機會印出建議值。
- `DEVICE_ID`／`DEVICE_KEY`：執行 `python server/scripts/seed_demo.py` 會印出 `gh-a-01` 的金鑰；新增其他裝置請在網站「設定 → 裝置管理」建立，金鑰只會顯示一次。
- 多台 ESP32 燒錄同一份程式，只有 `secrets.h` 不同。

## 2. 通訊流程

ESP32 只主動連線，Flask 不會連到 ESP32：

```
每 1 秒  GET  {SERVER_BASE_URL}/api/v1/node/{DEVICE_ID}/control     → 12 欄 CSV（模式、手動指令、控制門檻）
每 2 秒  POST {SERVER_BASE_URL}/api/v1/node/{DEVICE_ID}/telemetry   → JSON 感測資料
兩者都帶 Header：X-Device-Key: {DEVICE_KEY}
```

- 水泵運轉期間暫停所有 HTTP（避免網路阻塞延誤關泵）。
- MANUAL 模式下 15 秒沒有成功輪詢 → 自動退回 AUTO，關閉 LED 與風扇。
- 金鑰錯誤時伺服器回 401，Serial 會印出 `rejected (401): check DEVICE_ID / DEVICE_KEY`。

## 3. 上行：telemetry JSON

| 欄位 | 型別 | 說明 |
|------|------|------|
| `temperature` | float | DHT22 溫度 °C |
| `humidity` | float | DHT22 相對濕度 % |
| `light_raw` | int | Grove Light ADC（0～4095） |
| `soil_raw` | int | Keyes Moisture ADC，**數值越低越乾** |
| `tds_raw`／`tds_voltage`／`tds_ppm` | int／float／float | Gravity TDS（水溫固定假設 25°C，未校正） |
| `led_state`／`fan_state`／`pump_state` | bool | 輸出狀態（最近一次寫入的值，非負載回授） |
| `control_mode` | `"AUTO"`／`"MANUAL"` | ESP32 實際模式 |
| `pump_cycles` | int | 本次開機已澆水次數 |
| `fw` | string | 韌體版本（v1.1.0 新增） |
| `uptime_s` | int | 開機秒數（v1.1.0 新增） |
| `rssi` | int | Wi-Fi 訊號 dBm（v1.1.0 新增） |

DHT 讀取失敗時（`sensorValid == false`）韌體不會上傳，伺服器會在 60 秒後判定裝置離線。

## 4. 下行：control CSV（12 欄，順序不可變）

韌體以 `sscanf("%11[^,],%d,%d,%lu,%d,%d,%f,%f,%d,%lu,%lu,%d")` 解析：

| # | 欄位 | 單位 | 範圍（韌體 `validSettings()` 硬限制） |
|---|------|------|------|
| 1 | MODE | — | `AUTO`／`MANUAL` |
| 2 | LED | — | 0／1（MANUAL 時的 LED 指令） |
| 3 | FAN | — | 0／1（MANUAL 時的風扇指令） |
| 4 | PUMP_ID | — | 遞增整數；比上次大時觸發一次水泵 |
| 5 | lightOn | ADC | 0 ≤ lightOn < lightOff |
| 6 | lightOff | ADC | ≤ 4095 |
| 7 | fanOn | °C | ≤ 80 |
| 8 | fanOff | °C | ≥ -40，且 < fanOn |
| 9 | soilDry | ADC | 0～4095 |
| 10 | pumpMs | 毫秒 | 1000～**2000** |
| 11 | cooldownMs | 毫秒 | **60000**～3600000 |
| 12 | maxCycles | 次 | 1～**3** |

任何一欄不合法 → 整筆忽略，保留原設定（伺服器即使被改壞，也無法突破水泵安全限制）。
設定有變更時才寫入 NVS Flash，避免反覆寫入。

### pump_request_id 單次觸發

1. 網頁按「觸發水泵」→ 伺服器 `pump_request_id + 1`（存在資料庫，重啟不會倒退）。
2. ESP32 只有在 `requestId > lastPumpRequestId` 且為 MANUAL 時啟動一次。
3. 開機後第一次輪詢只同步 ID、不啟動，避免重播舊指令。AUTO 模式下收到的 ID 直接標為已處理。

## 5. 水泵安全限制（未變更）

| 限制 | 值 |
|------|----|
| 開機後延遲 | 10 秒內不啟動 |
| 單次運轉上限 | ≤ 2 秒 |
| 冷卻時間 | ≥ 60 秒 |
| 次數上限 | 每次開機 ≤ 3 次（重開機才歸零，見實作計畫第 14 節） |
| 乾燥確認 | 連續 3 次（約 6 秒）判定乾燥才啟動 |

## 6. 韌體回歸檢查表（每次修改韌體都要跑）

- [ ] 開機瞬間 Relay 不會動作
- [ ] 開機 10 秒內不會啟動水泵
- [ ] 水泵運轉不超過 2 秒；冷卻 60 秒內不會再啟動；達到次數上限後不再啟動
- [ ] 水泵運轉期間暫停 HTTP（Serial 不會出現 HTTP POST）
- [ ] MANUAL 模式下停掉 Flask，15 秒後退回 AUTO，LED 與風扇關閉
- [ ] 重開機後的第一次輪詢不會重播舊的水泵指令
- [ ] 送出超出硬限制的設定時，ESP32 拒絕並保留原設定（Serial：`Invalid Flask control/settings response`）
- [ ] 金鑰錯誤時 Serial 顯示 401 訊息，網站上該節點維持「未曾上線／離線」
- [ ] OLED 第 8 行顯示裝置 ID 與 Wi-Fi 狀態

## 7. 從 v1.0 韌體升級

舊韌體使用 `SERVER_URL "http://IP:5001/sensor"`，透過相容層對應到 `gh-a-01`（不需金鑰）。
升級步驟：更新 `secrets.h`（改用 `SERVER_BASE_URL`，加上 `DEVICE_ID`、`DEVICE_KEY`）→ 重新燒錄。
所有 ESP32 都升級後，在 `server/.env` 設定 `ENABLE_LEGACY_API=false` 關閉相容層。
