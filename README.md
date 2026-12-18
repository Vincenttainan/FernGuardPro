# 🌿 FernGuard Pro

高價值作物溫室智慧監測系統 Smart Greenhouse Monitoring for High-Value Crops

## 一、專案介紹

蘭花、草莓、香草等高價值作物對溫度、濕度、光照、介質含水量與養液濃度都很敏感，異常持續數小時就可能造成整批損失。

**FernGuard Pro** 以多台 ESP32 作為溫室感測節點，透過 Flask 後端與 React 網站，讓使用者：

* **遠端即時掌握**：一個畫面總覽多座溫室、多個節點的環境數值與連線狀態
* **異常即時告警**：持續時間判定、嚴重等級、確認／恢復流程，並推播到 Telegram 與瀏覽器
* **降低損耗**：依作物套用設定檔、AUTO 自動控制、MANUAL 遠端介入
* **可追溯**：歷史曲線（標示告警時段）、告警事件紀錄、操作紀錄
* **巡檢照片（自走車實拍）**：由自走車上的 ESP32 觸發 Android 手機拍照並自動上傳至 Flask，網頁即時展示最新實拍與各區歷史時間軸

詳細設計見 [docs/實作計畫.md](docs/%E5%AF%A6%E4%BD%9C%E8%A8%88%E7%95%AB.md) 與 [docs/patrol-photos.md](docs/patrol-photos.md)。

## 二、系統架構

```
 溫室 A／B                               ┌────────── Flask（:5001）──────────┐
┌──────────────────────┐  POST telemetry │ api/      裝置 API・網頁 API・相容層 │
│ ESP32 gh-a-01（實體） │ ───────────────▶│           巡檢照片上傳與唯讀 API    │
│ 模擬節點 × 5          │ ◀─────────────── │ services/ telemetry・control・告警   │
└──────────────────────┘  GET control CSV │ repositories/（SQLAlchemy）          │
   X-Device-Key 驗證                       │ 背景工作：離線偵測・資料清理          │
                                          └──────┬───────────────▲──────────────┘
 自走車巡檢（獨立模組，不寫資料庫）                   ▼               │ /api/v1（JSON）
┌──────────┐ GET /capture ┌──────────┐  SQLite（WAL）         React SPA（web/dist）
│ 巡檢ESP32 │ ───────────▶ │ 手機 App  │  server/instance/     總覽・節點・告警・設定・巡檢照片
└──────────┘   :8080      └────┬─────┘
                               │ POST /api/v1/upload/<plant>
                               ▼
                         uploads/car/（檔案儲存，不碰 SQLite）
```

* ESP32 只主動連線（每 1 秒輪詢指令、每 2 秒上傳資料），不需要固定 IP。多台 ESP32 燒錄同一份程式，只有 `secrets.h` 不同。
* 水泵安全限制由 ESP32 端硬性把關，網站或伺服器設定無法突破。
* **巡檢照片模組完全獨立**：照片僅存於本機 `uploads/` 資料夾，不寫入 SQLite、不呼叫既有的 `plant_health` 辨識流程，不影響協作者既有功能。
* DEMO 時只執行 Flask，它同時提供 API 與建置好的前端。

## 三、主要功能

| 頁面 | 功能 |
| --- | --- |
| 3D 溫室（登入後首頁） | 以 3D 場景逐座呈現溫室，每個節點是一座苗床：狀態燈、葉色、LED／風扇／水泵動畫反映即時狀態，告警時屋頂警示燈旋轉。點擊苗床（或數字鍵 1–9）飛近並滑出環境數值面板；右滑／滑鼠右鍵／→ 切換到下一座，左滑／← 上一座；可切換白天／夜晚 |
| 總覽 | KPI（在線節點、進行中告警、嚴重告警）、依溫室分組的節點卡片、24 小時迷你曲線、進行中告警 |
| 節點詳情 | 5 項即時數值、AUTO/MANUAL 切換、LED／風扇／水泵操作、告警、歷史曲線（門檻線＋告警時段＋資料表）、自動控制門檻、系統資訊、操作紀錄 |
| 巡檢照片（`/photos`） | 頂端「Demo：自走車實拍」單株卡片（讀取 `uploads/car/` 最新實拍）、下方依「溫室・區域」分組的植物卡片與新鮮度標籤；點擊進入詳細頁可看大圖、鍵盤左右鍵切換、日期分組縮圖時間軸、下載原圖與連結至對應節點；每 10 秒自動輪詢更新 |
| 告警中心 | 依狀態／嚴重度／溫室篩選、確認、事件時間軸 |
| 設定 | 套用作物設定檔（先預覽差異）、告警規則編輯（可針對單一節點覆寫）、裝置管理（新增、重設金鑰）、通知管道測試 |

**告警引擎**：超標持續一段時間才觸發（避免誤報）、回到解除門檻並維持 60 秒才恢復（遲滯）、裝置 60 秒未回報觸發離線告警、critical 未確認每 30 分鐘重複通知。

## 四、硬體

| 元件 | ESP32 GPIO | 說明 |
| --- | --- | --- |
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
├── android/
│   └── plantcam/    Android 拍照與上傳 App（Kotlin、NanoHTTPD :8080 + CameraX + OkHttp）
├── docs/            實作計畫、API 規格、韌體協定、DEMO 腳本、巡檢照片說明
├── esp32/
│   ├── fernguard/   溫室感測節點 ESP32 韌體（fernguard.ino、secrets.example.h）
│   └── patrolcar/  自走車巡檢 ESP32 程式（photo.ino、car_ir、car_all）
├── server/
│   ├── run.py       後端進入點
│   ├── plant_map.json  巡檢照片「植物編號 → device_id」對應表
│   ├── fernguard/   Flask 應用（api／services／repositories／domain／notifiers）
│   │   └── api/     含獨立 Blueprint：plant_upload.py、plant_photos.py
│   ├── scripts/     seed_demo.py（示範資料）、seed_patrol_photos.py（巡檢示意照片）、migrate_legacy.py
│   └── tests/       pytest（含 test_plant_upload.py、test_plant_photos.py）
├── uploads/         巡檢照片儲存目錄（執行時自動建立，已列入 .gitignore）
├── tools/simulator.py  多節點 ESP32 模擬器
└── web/             React + Vite + TypeScript 前端（3D 場景在 web/src/world，巡檢照片在 pages/PatrolPhotosPage.tsx）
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

### 6.3.2 巡檢照片與自走車實拍（ESP32 → Android → Flask）

巡檢照片是獨立附加的功能模組，用於課程 Demo 展示自走車自動拍照與網頁即時呈現。**不寫入資料庫、不需登入驗證（僅供 Demo）**，也不會動到既有的感測、控制或健康辨識流程。

#### 自走車與手機端程式位置

| 路徑 | 說明 |
| --- | --- |
| `esp32/patrol_car/photo.ino` | ESP32 觸發拍照與手機通訊（連上手機熱點後呼叫 `:8080/capture`） |
| `esp32/patrol_car/car_ir` | 自走車紅外線循跡移動程式 |
| `esp32/patrol_car/car_all` | 自走車循跡移動與觸發拍照整合版程式 |
| `android/plantcam/` | Android 手機 App 原始碼（NanoHTTPD :8080 + CameraX + OkHttp；APK 請另外由 Release 或雲端下載，不提交至 Git） |

#### 資料流程

1. **巡檢 ESP32** 連上 Android 手機的 2.4GHz 熱點，透過 `WiFi.gatewayIP()` 取得手機 IP，依序送出 `GET http://<手機IP>:8080/capture?plant=<編號>`（逾時 15 秒，失敗重試一次）。
2. **Android 手機 App（Kotlin，NanoHTTPD :8080 + CameraX）** 收到請求後拍照存檔並立即回傳 `OK`，同時在背景執行緒透過 OkHttp 以 `multipart/form-data`（欄位 `photo`）POST 至 `http://<電腦IP>:5001/api/v1/upload/<編號>`。
3. **Flask 後端** 驗證為 JPEG 且 ≤ 8 MiB 後，自動建立並存入 `uploads/car/car_yyyyMMdd_HHmmss.jpg`（同秒重複上傳自動加 `_1` 防覆蓋）。
4. **React 網頁（`/photos`）** 每 10 秒輪詢 `GET /api/v1/plant-photos`，頂端「Demo：自走車實拍」區塊自動顯示 `uploads/car/` 的最新照片，點進去（`/photos/car`）可瀏覽完整時間軸。

#### 檔案儲存結構與對應表

| 路徑 | 用途 | 說明 |
| --- | --- | --- |
| `uploads/car/` | 自走車實拍（Demo 區塊） | 手機上傳的照片統一存於此（`car_yyyyMMdd_HHmmss.jpg`），網頁頂端顯示單株最新卡片，不重複出現在下方區域清單 |
| `uploads/plant_<編號>/` | 各區域手動／歷史照片 | 檔名格式 `plant_<編號>_yyyyMMdd_HHmmss.jpg`，顯示於下方「溫室・區域」分組卡片 |
| `uploads/.thumbs/` | 縮圖快取 | 第一次請求縮圖時自動產生 480px JPEG 並快取 |
| `server/plant_map.json` | 植物編號 → 節點對應 | 預設 `{"1":"gh-a-01","2":"gh-a-01","3":"gh-a-02","4":"gh-a-03"}`；顯示時才唯讀查詢資料庫取得溫室／區域名稱，修改後重新整理網頁即生效，未登記者歸「未指定區域」 |

#### 相關 API 端點

* `POST /api/v1/upload/<plant>`：上傳巡檢照片（multipart 欄位 `photo`，限 JPEG、≤ 8 MiB），成功回傳 `201 {"data": {"plant": "car", "path": "car/...", "size": ...}}`
* `GET /api/v1/plant-photos`：取得各植物與自走車（`plant: "car"`）的照片清單（新到舊）與區域資訊
* `GET /api/v1/plant-photos/<plant>/<name>`：取得原圖
* `GET /api/v1/plant-photos/<plant>/<name>/thumb`：取得 480px 縮圖

#### 產生示意照片（無需手機即可預覽畫面）

```powershell
python server/scripts/seed_patrol_photos.py --clean --car
```

* `--clean`：清除既有的 `uploads/plant_*`、`uploads/car` 與 `.thumbs` 後重新產生
* `--car`：同時在 `uploads/car/` 產生自走車實拍示意照片，預覽頂端 Demo 區塊

#### 實機聯調步驟

1. **統一網路**：開啟手機 2.4GHz 熱點，讓**電腦**與**巡檢 ESP32** 都連上同一個手機熱點。
2. **設定伺服器 IP**：在電腦 PowerShell 執行 `ipconfig` 取得熱點下的 IPv4，填入 Android 專案 `MainActivity.kt` 的 `SERVER = "http://<電腦IP>:5001"` 後重新編譯安裝到手機（`AndroidManifest.xml` 需有 `INTERNET` 權限與 `android:usesCleartextTraffic="true"`）。
3. **驗證連線**：啟動 `python server/run.py`（確保 Windows 防火牆允許 5001 埠），用手機瀏覽器開啟 `http://<電腦IP>:5001/api/v1/plant-photos`，若能看到 JSON 即代表網路暢通。
4. **開始巡檢**：保持手機 App 在前景（畫面顯示 `Server ready on port 8080`），ESP32 上電後即可自動觸發拍照與上傳，網頁約 10 秒內會更新畫面。

#### 常見排錯

| 現象 | 可能原因與處理方式 |
| --- | --- |
| 手機顯示 `upload error` | 檢查 `SERVER` IP 是否為熱點下的 IPv4、Windows 防火牆是否放行 5001 埠、`usesCleartextTraffic="true"` 是否已設定 |
| 上傳回傳 `400` 或 `413` | 檔案不是 JPEG 格式，或大小超過 8 MiB |
| 網頁 5001 埠沒看到新畫面 | 修改前端後忘了執行 `cd web; npm run build` |
| 植物顯示「未指定區域」 | 該植物編號尚未登記於 `server/plant_map.json` |
| 實拍照片方向橫置 | 手機橫放拍照時，在 Android `ImageCapture.Builder()` 加上 `.setTargetRotation(Surface.ROTATION_90)`（或於後端存檔前旋轉 90°） |

### 6.4 ESP32

複製 `esp32/fernguard/secrets.example.h` 成 `secrets.h`，填入 Wi-Fi、`SERVER_BASE_URL`（`run.py` 啟動時會印出）、`DEVICE_ID`、`DEVICE_KEY`，再用 Arduino IDE 燒錄。詳見 [docs/firmware-protocol.md](docs/firmware-protocol.md)。

尚未更新韌體的舊版 ESP32（`SERVER_URL .../sensor`）仍可透過相容層以 `gh-a-01` 身分運作。

### 6.5 從舊版匯入資料

```powershell
python server/scripts/migrate_legacy.py --db <舊 fernguard.db> --settings <舊 settings.json> --device gh-a-01
```

## 七、測試

```powershell
pytest                                     # 後端（驗證、CSV 協定、控制規則、告警狀態機、API、巡檢照片、SPA）
cd web; npm run lint; npm run test         # 前端（格式、門檻與後端一致性、API client、控制元件、巡檢邏輯）
python tools/simulator.py --stress 20 --duration 600 --admin-password <密碼>   # 20 節點壓力測試
```

韌體需人工回歸測試，檢查表見 [docs/firmware-protocol.md](docs/firmware-protocol.md#6-%E9%9F%8C%E9%AB%94%E5%9B%9E%E6%AD%B8%E6%AA%A2%E6%9F%A5%E8%A1%A8%E6%AF%8F%E6%AC%A1%E4%BF%AE%E6%94%B9%E9%9F%8C%E9%AB%94%E9%83%BD%E8%A6%81%E8%B7%91)。

## 八、文件

| 文件 | 內容 |
| --- | --- |
| [docs/實作計畫.md](docs/%E5%AF%A6%E4%BD%9C%E8%A8%88%E7%95%AB.md) | 產品定位、架構、資料模型、階段與驗收 |
| [docs/api.md](docs/api.md) | API 規格與資料型別 |
| [docs/firmware-protocol.md](docs/firmware-protocol.md) | ESP32 設定、通訊協定、CSV 欄位、回歸檢查表 |
| [docs/demo-script.md](docs/demo-script.md) | DEMO 準備、流程與模擬器指令 |
| [docs/patrol-photos.md](docs/patrol-photos.md) | 巡檢照片功能設計、API 與使用說明 |

## 九、注意事項

1. 開放遠端存取（Cloudflare Tunnel／ngrok）前，務必修改 `server/.env` 的 `ADMIN_PASSWORD` 與 `SECRET_KEY`；目前沒有 HTTPS，正式部署需另外處理。
2. 巡檢照片上傳 API（`/api/v1/upload/<plant>`）目前無登入驗證，僅供課程 Demo 使用；若要正式上線需補上金鑰或帳號驗證。
3. TDS 未經標準溶液校正；土壤與光照為 ADC 原始值，只能做相對判斷。
4. 作物設定檔的門檻為預設參考值，請依品種與實際情況調整。
5. 水泵次數上限以「ESP32 每次開機」計算，重開機才歸零；使用實際水泵時仍須注意供電、乾轉與溢水風險。
6. `secrets.h`、`server/.env`、`server/instance/`（資料庫與裝置金鑰）、`tools/sim_nodes.yaml`、`uploads/`（巡檢照片與縮圖）以及內含熱點密碼的巡檢 ESP32 程式，都不應提交到版本控制（`uploads/` 等已列入 `.gitignore`）。