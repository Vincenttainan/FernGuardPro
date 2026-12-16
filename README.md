# 🌿 FernGuard Pro

高價值作物溫室智慧監測系統
Smart Greenhouse Monitoring for High-Value Crops

## 一、專案介紹

蘭花、草莓、香草等高價值作物對溫度、濕度、光照、介質含水量與養液濃度都很敏感，異常持續數小時就可能造成整批損失。

**FernGuard Pro** 以多台 ESP32 作為溫室感測節點，透過 Flask 後端與 React 網站，讓使用者：

- **遠端即時掌握**：一個畫面總覽多座溫室、多個節點的環境數值與連線狀態
- **異常即時告警**：持續時間判定、嚴重等級、確認／恢復流程，並推播到 Telegram 與瀏覽器
- **降低損耗**：依作物套用設定檔、AUTO 自動控制、MANUAL 遠端介入
- **可追溯**：歷史曲線（標示告警時段）、告警事件紀錄、操作紀錄

詳細設計見 [docs/實作計畫.md](docs/實作計畫.md)。

## 二、系統架構

```
 溫室 A／B                               ┌────────── Flask（:5001）──────────┐
┌──────────────────────┐  POST telemetry │ api/      裝置 API・網頁 API・相容層 │
│ ESP32 gh-a-01（實體） │ ───────────────▶│ services/ telemetry・control・告警   │
│ 模擬節點 × 5          │ ◀─────────────── │ repositories/（SQLAlchemy）          │
└──────────────────────┘  GET control CSV │ 背景工作：離線偵測・資料清理          │
   X-Device-Key 驗證                       └──────┬───────────────▲──────────────┘
                                                  ▼               │ /api/v1（JSON）
                                     SQLite（WAL）            React SPA（web/dist）
                                     server/instance/         總覽・節點・告警・設定
```

- ESP32 只主動連線（每 1 秒輪詢指令、每 2 秒上傳資料），不需要固定 IP。多台 ESP32 燒錄同一份程式，只有 `secrets.h` 不同。
- 水泵安全限制由 ESP32 端硬性把關，網站或伺服器設定無法突破。
- DEMO 時只執行 Flask，它同時提供 API 與建置好的前端。

## 三、主要功能

| 頁面 | 功能 |
|------|------|
| 3D 溫室（登入後首頁） | 以 3D 場景逐座呈現溫室，每個節點是一座苗床：狀態燈、葉色、LED／風扇／水泵動畫反映即時狀態，告警時屋頂警示燈旋轉。點擊苗床（或數字鍵 1–9）飛近並滑出環境數值面板；右滑／滑鼠右鍵／→ 切換到下一座，左滑／← 上一座；可切換白天／夜晚 |
| 總覽 | KPI（在線節點、進行中告警、嚴重告警）、依溫室分組的節點卡片、24 小時迷你曲線、進行中告警 |
| 節點詳情 | 5 項即時數值、AUTO/MANUAL 切換、LED／風扇／水泵操作、告警、歷史曲線（門檻線＋告警時段＋資料表）、自動控制門檻、系統資訊、操作紀錄 |
| 告警中心 | 依狀態／嚴重度／溫室篩選、確認、事件時間軸 |
| 設定 | 套用作物設定檔（先預覽差異）、告警規則編輯（可針對單一節點覆寫）、裝置管理（新增、重設金鑰）、通知管道測試 |

**告警引擎**：超標持續一段時間才觸發（避免誤報）、回到解除門檻並維持 60 秒才恢復（遲滯）、裝置 60 秒未回報觸發離線告警、critical 未確認每 30 分鐘重複通知。

## 四、硬體

| 元件 | ESP32 GPIO | 說明 |
|------|-----------|------|
| DHT22 | 15 | 空氣溫度、濕度 |
| Grove Light Sensor | 34 | 環境光照（ADC 原始值） |
| Keyes Moisture Sensor | 35 | 土壤濕度（ADC 原始值，越低越乾） |
| DFRobot Gravity TDS | 32 | 水質 TDS（估算 ppm，未校正） |
| LED | 25 | 補光燈 |
| Fan Relay | 26 | 風扇 |
| Pump Relay | 27 | 水泵 |
| Seeed OLED SDA／SCL | 21／22 | 現場顯示（第 8 行顯示裝置 ID） |

## 五、專案結構

```
FernGuardPro/
├── requirements.txt / requirements-dev.txt   Python 套件（安裝在根目錄 .venv）
├── docs/            實作計畫、API 規格、韌體協定、DEMO 腳本
├── esp32/fernguard/ ESP32 韌體（fernguard.ino、secrets.example.h）
├── server/
│   ├── run.py       後端進入點
│   ├── fernguard/   Flask 應用（api／services／repositories／domain／notifiers）
│   ├── scripts/     seed_demo.py（示範資料）、migrate_legacy.py（匯入舊版資料）
│   └── tests/       pytest
├── tools/simulator.py  多節點 ESP32 模擬器
└── web/             React + Vite + TypeScript 前端（3D 場景在 web/src/world，使用 three.js + React Three Fiber）
```

## 六、安裝與執行

需求：Python 3.11、Node.js 22 LTS（只在開發與建置前端時需要）、Arduino IDE（ESP32 開發板套件、DHT、SeeedOLED 程式庫）。

### 6.1 Python 虛擬環境（所有 Python 指令都在 `.venv` 中執行）

```powershell
py -3.11 -m venv .venv                  # 已存在可略過
.\.venv\Scripts\Activate.ps1            # 若被擋：Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
pip install -r requirements-dev.txt
copy server\.env.example server\.env    # 修改 ADMIN_PASSWORD、SECRET_KEY 等
```

### 6.2 建立示範資料並啟動

```powershell
python server/scripts/seed_demo.py      # ⚠️ 會重建資料庫；印出 gh-a-01 的裝置金鑰
python server/run.py                    # http://127.0.0.1:5001（帳號 admin，密碼見 server/.env）
python tools/simulator.py               # 另開終端機：5 個模擬節點，可輸入 heat／offline 等指令
```

草莓二號溫室（gh-b）是 DEMO 溫室：伺服器啟動後會自動替其中的模擬節點產生資料並補齊歷史曲線，不開模擬器也會顯示「在線」。可用 `server/.env` 的 `DEMO_GREENHOUSES` 調整（空字串＝關閉）。

### 6.3 前端

```powershell
cd web
npm ci
npm run build      # 產生 web/dist，之後由 Flask 提供（DEMO 用）
npm run dev        # 開發模式：http://localhost:5173（/api 自動轉給 Flask）
```

### 6.3.1 使用植物外觀分析

完成 Python 依賴安裝並建置或啟動前端後，以 `python server/run.py` 啟動 Flask。登入後前往任一裝置的「植物外觀」，即可上傳照片。新資料庫可以先依 6.2 建立示範裝置。

專案附有 MobileNetV2 的 TorchVision `IMAGENET1K_V2` 官方預訓練權重和這棵植物的 17 張初始正常基準照片。後端啟動後會使用下列專案相對路徑，第一次分析時從磁碟載入模型。

| 用途 | 預設路徑 | 自訂環境變數 |
| --- | --- | --- |
| 正常基準照片 | `assets/plant_health/baseline/` | `PLANT_HEALTH_BASELINE` |
| MobileNetV2 權重 | `assets/plant_health/mobilenet_v2_imagenet1k_v2.pth` | `PLANT_HEALTH_WEIGHTS` |

若要分析另一棵植物，請將 `PLANT_HEALTH_BASELINE` 指向存有 3 到 64 張該植株正常照片的資料夾。權重來源為 [TorchVision MobileNetV2](https://docs.pytorch.org/vision/stable/models/generated/torchvision.models.mobilenet_v2.html#torchvision.models.MobileNet_V2_Weights)。

### 6.4 ESP32

複製 `esp32/fernguard/secrets.example.h` 成 `secrets.h`，填入 Wi-Fi、`SERVER_BASE_URL`（`run.py` 啟動時會印出）、`DEVICE_ID`、`DEVICE_KEY`，再用 Arduino IDE 燒錄。詳見 [docs/firmware-protocol.md](docs/firmware-protocol.md)。

尚未更新韌體的舊版 ESP32（`SERVER_URL .../sensor`）仍可透過相容層以 `gh-a-01` 身分運作。

### 6.5 從舊版匯入資料

```powershell
python server/scripts/migrate_legacy.py --db <舊 fernguard.db> --settings <舊 settings.json> --device gh-a-01
```

## 七、測試

```powershell
pytest                                     # 後端（驗證、CSV 協定、控制規則、告警狀態機、API、SPA）
cd web; npm run lint; npm run test         # 前端（格式、門檻與後端一致性、API client、控制元件）
python tools/simulator.py --stress 20 --duration 600 --admin-password <密碼>   # 20 節點壓力測試
```

韌體需人工回歸測試，檢查表見 [docs/firmware-protocol.md](docs/firmware-protocol.md#6-韌體回歸檢查表每次修改韌體都要跑)。

## 八、文件

| 文件 | 內容 |
|------|------|
| [docs/實作計畫.md](docs/實作計畫.md) | 產品定位、架構、資料模型、階段與驗收 |
| [docs/api.md](docs/api.md) | API 規格與資料型別 |
| [docs/firmware-protocol.md](docs/firmware-protocol.md) | ESP32 設定、通訊協定、CSV 欄位、回歸檢查表 |
| [docs/demo-script.md](docs/demo-script.md) | DEMO 準備、流程與模擬器指令 |

## 九、注意事項

1. 開放遠端存取（Cloudflare Tunnel／ngrok）前，務必修改 `server/.env` 的 `ADMIN_PASSWORD` 與 `SECRET_KEY`；目前沒有 HTTPS，正式部署需另外處理。
2. TDS 未經標準溶液校正；土壤與光照為 ADC 原始值，只能做相對判斷。
3. 作物設定檔的門檻為預設參考值，請依品種與實際情況調整。
4. 水泵次數上限以「ESP32 每次開機」計算，重開機才歸零；使用實際水泵時仍須注意供電、乾轉與溢水風險。
5. `secrets.h`、`server/.env`、`server/instance/`（資料庫與裝置金鑰）、`tools/sim_nodes.yaml` 都不應提交到版本控制（已列入 `.gitignore`）。
