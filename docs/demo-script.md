# DEMO 腳本（約 7 分鐘）

## 1. 事前準備（DEMO 前一天）

在專案根目錄、已啟用 `.venv` 的 PowerShell 中執行：

```powershell
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
pytest                                   # 後端測試全部通過

cd web
npm ci
npm run lint; npm run test; npm run build   # 產生 web/dist，現場不需要 Node 與網路
cd ..

python server/scripts/seed_demo.py       # 重建示範資料（3 天歷史資料、2 座溫室、6 個節點）
Copy-Item server/instance/fernguard.db server/instance/fernguard.demo-backup.db
```

`seed_demo.py` 會印出 `gh-a-01` 的 `DEVICE_KEY`，填入 `esp32/fernguard/secrets.h` 後燒錄。金鑰存在 `server/instance/demo_device_keys.json`，之後重跑 seed 會沿用，不必重新燒錄。

### 環境檢查表

- [ ] 筆電連上手機熱點（避免學校 Wi-Fi 的 client isolation 擋住 ESP32）
- [ ] `server/.env` 已設定 `ADMIN_PASSWORD`、`SECRET_KEY`；若要展示 Telegram，已填 `TELEGRAM_*`
- [ ] 啟動伺服器後，終端機印出的 `SERVER_BASE_URL` 與 ESP32 `secrets.h` 一致
- [ ] 網站「設定 → 通知設定 → 發送測試通知」手機有收到
- [ ] 瀏覽器已允許通知（頁首「🔔 開啟瀏覽器通知」）
- [ ] 實體 ESP32 在總覽頁顯示「在線」，OLED 第 8 行顯示 `gh-a-01 WiFi OK`
- [ ] 備援：預先錄好 DEMO 影片

## 2. 現場啟動

開兩個終端機（都要先 `.\.venv\Scripts\Activate.ps1`）：

```powershell
# 終端機 1：後端＋網站（http://<筆電 IP>:5001）
python server/run.py

# 終端機 2：5 個模擬節點（可輸入指令）
python tools/simulator.py
```

> **草莓二號溫室（gh-b）是 DEMO 溫室**：只要啟動伺服器，gh-b 的模擬節點就會由伺服器自動產生資料並顯示「在線」，
> 啟動時也會補齊停機期間的歷史曲線，不必開終端機 2。終端機 2 的模擬器用來讓一號溫室的模擬節點上線，
> 以及下 `heat`／`humid` 等情境指令：模擬器替 gh-b 節點上傳時，內建資料會自動讓位，模擬器停止約 10 秒後再接手。
> 要關閉此功能，在 `server/.env` 設定 `DEMO_GREENHOUSES=`（空字串）。

> 實體 ESP32 故障時，改用 `python tools/simulator.py --standby`，由模擬器代替 `gh-a-01`。

## 3. 流程

| 時間 | 步驟 | 操作 | 觀眾看到 |
|------|------|------|----------|
| 0:00 | 痛點 | 口述：蘭花、草莓等高價值作物對溫濕度敏感，人不在現場就無法掌握，異常數小時就可能整批損失 | — |
| 0:30 | 埋下異常 | **在模擬器終端機輸入 `heat gh-b-01 34 30`**（草莓溫室高架床 1 在 30 秒內升溫到 34°C）。告警規則需持續 2 分鐘才觸發，先埋下，步驟 4 時剛好觸發 | — |
| 0:40 | 總覽 | 開啟總覽頁：2 座溫室、6 個節點、KPI、24 小時迷你曲線 | 所有節點「正常」 |
| 1:40 | 實體節點 | 點「東側苗床」（gh-a-01）：即時數值、歷史曲線與告警門檻線。用手遮住光感測器 → LED 在 AUTO 下自動亮起 | 現場 LED 亮、網頁「補光 LED：開啟」 |
| 2:30 | 遠端控制 | 切換 MANUAL → 開啟風扇 → 現場風扇轉動；切回 AUTO | 約 1 秒內生效；ESP32 實際模式同步顯示 |
| 3:10 | 異常告警 | 回到總覽：高架床 1 卡片變紅、KPI「嚴重告警 1」、頁面跳出通知；手機收到 Telegram | 🔴 [嚴重] 草莓二號溫室／高架床 1：空氣溫度 3x°C（高於 28°C，已持續 2 分鐘） |
| 3:50 | 處理告警 | 在告警中心按「確認」→ 模擬器輸入 `cool gh-b-01` → 約 1～2 分鐘後恢復，收到「✅ 已恢復」 | 時間軸：觸發 → 確認 → 恢復 |
| 4:50 | 離線偵測 | 拔掉實體 ESP32 電源 → 15 秒後卡片顯示「資料延遲」、60 秒後「離線」並發出 critical 告警 | 離線告警；插回電源後自動解除 |
| 6:00 | 追溯與設定 | 節點頁切換「最近 7 天」看歷史曲線（紅底為告警時段）；設定頁示範「套用作物設定檔」的預覽 | 門檻變更差異表 |
| 6:40 | 總結 | 多節點、遠端即時、異常推播、可追溯；水泵安全由 ESP32 端硬限制把關 | — |

### 模擬器常用指令

```
heat <id> <目標°C> [秒數]   升溫          cool <id>              解除升溫
humid <id> <目標%> [秒數]   改變濕度      dry <id>               土壤持續變乾
offline <id> <秒數>         停止回報      fault <id> <秒數>      溫濕度感測器故障
reset <id|all>             清除情境       status                 顯示所有節點
```

### 時間不夠時

- 告警持續時間可在「設定 → 告警規則」暫時把草莓溫室的溫度規則改成 30 秒，DEMO 後改回 120 秒。
- 也可以略過「離線偵測」，改用 `offline gh-a-02 90` 讓模擬節點離線（gh-b 是 DEMO 溫室，停止回報後會由內建資料接手，無法展示離線）。

## 4. 遠端存取（選做）

**必須先確認已修改 `ADMIN_PASSWORD`**，再執行：

```powershell
cloudflared tunnel --url http://localhost:5001
```

把產生的網址設定到 `server/.env` 的 `PUBLIC_BASE_URL`（通知連結才會正確），DEMO 結束後關閉 tunnel。

## 5. DEMO 後還原

```powershell
Copy-Item server/instance/fernguard.demo-backup.db server/instance/fernguard.db   # 先停止伺服器
```
