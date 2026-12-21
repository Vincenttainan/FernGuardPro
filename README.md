# 🌿 FernGuard Pro Max

**智慧溫室管理、AI 植物巡檢與 Zenbo 互動導覽系統**  
Smart Greenhouse Management, AI-assisted Plant Inspection and Interactive Farm Guiding

FernGuard Pro Max 是「物聯網與社交機器人專題」的期末版本。在 FernGuard Pro 的多節點環境監測與自動控制基礎上，加入循跡自走車、植物外觀分析與 Zenbo 智慧導覽，將應用情境從高經濟價值作物的照護，拓展至智慧農場與親子農業教育。

本專案為課程展示原型，由三個可獨立操作的子系統組成；**目前並非所有子系統都已串接為全自動流程**。

## 一、產品演進

| 功能 | FernGuard | FernGuard Pro | FernGuard Pro Max |
| --- | :---: | :---: | :---: |
| 即時溫濕度監測與顯示 | ✓ | ✓ | ✓ |
| 自訂警戒、手動設備控制 | ✓ | ✓ | ✓ |
| 光照、土壤濕度與 TDS 感測 | — | ✓ | ✓ |
| 歷史資料庫、集中式監控 | — | ✓ | ✓ |
| 依門檻自動控制 | — | ✓ | ✓ |
| 自走車巡檢照片管理 | — | — | ✓ |
| 自走車紅外線循跡與自動拍照 | — | — | ✓ |
| AI 植物外觀分析 | — | — | ✓ |
| Zenbo 互動導覽、問答與植栽推薦 | — | — | ✓ |

> 版本對應專題的產品演進；本 README 描述期末程式碼。巡檢照片與 AI 分析目前有各自的資料流程，詳見下方說明。

## 二、系統整體架構

```mermaid
flowchart LR
    subgraph Env["環境管理"]
        E["ESP32 感測節點"]
        S["DHT22、光照、土壤濕度、TDS"]
        C["OLED、LED、風扇、水泵"]
        S --> E
        E --> C
    end
    subgraph Patrol["自動巡檢"]
        P["ESP32 循跡小車"]
        A["Android PlantCam"]
        P -->|"HTTP GET /capture :8080"| A
    end
    subgraph Backend["集中式伺服器"]
        F["Flask API :5001"]
        D[("SQLite")]
        U["uploads/ 巡檢照片"]
        M["MobileNetV2 外觀分析"]
        F <--> D
        F --> U
        F --> M
        M --> D
    end
    W["React / TypeScript<br/>3D 溫室、環境管理、植物辨識"]
    E -->|"HTTP POST telemetry"| F
    F -->|"輪詢回傳控制 CSV"| E
    A -->|"照片上傳（目前預設：存圖）"| F
    W <-->|"JSON API / 人工上傳辨識"| F
    subgraph Guide["Zenbo 智慧導覽（獨立運作）"]
        Z["ZenboPlant Android App + Zenbo SDK"]
        O["OpenAI API / gpt-4o-mini"]
        Z <-->|"植物介紹、追問、推薦"| O
    end
```

- **環境管理：** ESP32 每 2 秒回報感測資料、每 1 秒輪詢控制指令；Flask 管理裝置、SQLite 歷史資料、告警與網頁 API。
- **自動巡檢：** ESP32 小車根據兩個紅外線循跡感測器行駛，在留白站點停車，經由 HTTP 呼叫 Android 手機拍照；手機將照片上傳至 Flask。
- **AI 分析：** 後端以 MobileNetV2 擷取影像特徵，與正常基準照片比較；使用者可在網頁上傳巡檢照片進行分析，也有支援裝置金鑰驗證的巡檢辨識上傳 API。
- **互動導覽：** ZenboPlant 透過 Zenbo SDK 控制機器人移動、語音與肢體動作，直接呼叫 OpenAI API 生成導覽內容；目前不依賴 Flask、SQLite 或環境感測資料。

## 三、主要功能

### 3.1 環境管理系統

| 功能 | 說明 |
| --- | --- |
| 多元感測 | 空氣溫度、濕度、光照、土壤濕度、TDS，並透過 OLED 現場顯示 |
| 自動與手動控制 | AUTO／MANUAL 控制 LED、風扇與水泵，獨立設定控制門檻；ESP32 Preferences 保存控制設定 |
| 3D 溫室 | 登入後進入 3D 世界（`/world`），以苗床狀態燈、作物外觀及設備動畫顯示即時狀態，可切換溫室與日夜場景 |
| 即時總覽 | 在線節點、告警、各溫室節點卡片、24 小時趨勢 |
| 歷史資料 | SQLite 儲存感測資料、告警及操作紀錄，支援圖表與資料表 |
| 告警中心 | 依狀態、嚴重度及溫室篩選；支援確認、恢復、Telegram 與瀏覽器通知 |
| 設定管理 | 作物設定檔、告警規則、裝置管理與金鑰、溫室管理及通知測試 |

告警使用持續時間判斷與遲滯機制，預設回到解除門檻後維持 60 秒才恢復；節點超過 60 秒未回報判定為離線，未確認的 critical 告警預設每 30 分鐘重複通知。水泵另受韌體端硬性安全上限約束。

### 3.2 自走車巡檢與照片管理

- 兩路紅外線循跡，依黑線行駛、左右修正與過彎恢復。
- 連續偵測雙白區作為到站判定；整合韌體預設第 1 段執行拍照、第 2 段抵達 Home 停車，可依場地調整 `pathLength`。
- 停車等待車身穩定後，以 HTTP 觸發搭載於車上的 Android 手機拍照，失敗時重試。
- 手機 App 使用 CameraX 拍攝、NanoHTTPD 監聽請求、OkHttp 背景上傳 JPEG。
- 網頁「巡檢照片」（`/photos`）顯示最新自走車實拍、各植物歷史照片、原圖及縮圖，約每 10 秒輪詢。

目前這份韌體是**紅外線循跡與留白站點判定**，不是 BLE Beacon 定位。

### 3.3 AI 植物外觀分析

實際分析程式位於 [server/fernguard/services/plant_health.py](server/fernguard/services/plant_health.py)：

1. 驗證影像格式、大小、亮度及對比，品質不足時要求重拍。
2. 使用 TorchVision 預訓練 **MobileNetV2（IMAGENET1K_V1）** 擷取全圖特徵，計算與正常基準影像的最小餘弦距離。
3. 依基準影像距離設定判斷門檻，並以 HSV 色彩規則標示疑似黃化區域；支援手動 ROI 植株框。
4. 輸出 `similar`（與正常基準相近）、`review`（疑似異常、待人工確認）、`retake`（請重拍）。
5. 保存辨識紀錄、影像及熱區圖至 SQLite；支援人工確認健康照片後加入基準、移除基準與重新辨識巡檢紀錄。

| 使用模式 | 說明 |
| --- | --- |
| 植物辨識（`/plant-recognition`） | 批次上傳符合命名規則的巡檢 JPEG，依溫室分組顯示結果，支援加入基準與重新辨識 |
| 單張辨識與基準管理 | 在植物辨識頁選擇裝置，使用單張分析、ROI 與基準管理功能 |
| 裝置 API | 具備照片上傳與辨識的後端端點，可供有裝置金鑰的客戶端整合 |

> 這是基於正常外觀的異常篩查，不是病蟲害種類分類或確診。本 ZIP 未包含 YOLO 或完整 PatchCore 模型實作，故不將其列為已完成的功能。

### 3.4 Zenbo 智慧植物園導覽

獨立 Android 專案：[ZenboPlant/](ZenboPlant/)（詳細設定見 [ZenboPlant/README.md](ZenboPlant/README.md)）。

- 鏡頭人臉偵測迎賓與語音朗讀。
- 使用預設植物定位點與座標向量轉換，控制 Zenbo 移動至對應位置。
- 四種示範植物：龜背芋、含羞草、捕蠅草、鹿角蕨。
- 透過 OpenAI `gpt-4o-mini` 生成繁體中文植物介紹、照顧方式及趣味知識。
- 互動單選測驗，搭配輪燈、旋轉、點頭或搖頭等肢體回饋。
- 根據擺放位置與照顧經驗提供植栽推薦，引導至販售區。
- 導覽與 AI 請求期間鎖定互動按鈕，避免重複操作。

## 四、硬體與技術

### 4.1 環境管理節點

| 元件 | ESP32 GPIO | 說明 |
| --- | --- | --- |
| DHT22 | 15 | 空氣溫度、相對濕度 |
| Grove Light Sensor | 34 | 光照 ADC 原始值 |
| Keyes Moisture Sensor | 35 | 土壤濕度 ADC 原始值 |
| DFRobot Gravity TDS | 32 | 未校正的 TDS 估算值（ppm） |
| LED | 25 | 補光燈 |
| Fan Relay | 26 | 風扇 |
| Pump Relay | 27 | 水泵 |
| Seeed OLED | SDA 21 / SCL 22 | I²C 現場資訊顯示 |

### 4.2 自走車與導覽設備

| 元件／設備 | 說明 |
| --- | --- |
| ESP32 小車控制板 | Wi-Fi、循跡控制、HTTP 拍照觸發 |
| 直流馬達及馬達驅動 | 左右輪馬達控制 GPIO 25、26、32、33 |
| 紅外線循跡感測器 × 2 | 左 GPIO 17、右 GPIO 18 |
| Android 手機 | 拍照、熱點、HTTP 服務與照片上傳 |
| ASUS Zenbo | 導覽移動、語音、迎賓與互動 |
| 電腦與區域網路 | Flask、SQLite、React、AI 外觀分析 |

各硬體系統需分別供電、校正與設定。小車與 Zenbo 展示前須清空移動路徑，由人員監看。

### 4.3 軟體技術

| 子系統 | 技術 |
| --- | --- |
| 韌體 | Arduino ESP32、Wi-Fi、HTTP、Preferences、DHT、SeeedOLED |
| 後端 | Python、Flask、Flask-Login、SQLAlchemy、SQLite、Waitress |
| 網頁前端 | React、TypeScript、Vite、Three.js / React Three Fiber、Recharts |
| AI 外觀分析 | PyTorch、TorchVision、MobileNetV2、Pillow |
| 手機拍照 | Android、Kotlin、CameraX、NanoHTTPD、OkHttp |
| Zenbo 導覽 | Android、Java、Zenbo SDK、OpenAI API |

## 五、專案結構

```text
FernGuardPro/
├── README.md
├── requirements.txt             # Python 執行依賴
├── requirements-dev.txt         # 執行依賴 + pytest
├── assets/plant_health/         # 模型權重及正常基準照片
├── ZenboPlant/                  # Zenbo 導覽 Android 專案
│   ├── README.md
│   └── app/                     # Java、ZenboSDK.jar
├── android/plantcam/             # Android 拍照與上傳 App
├── esp32/
│   ├── fernguard/               # 環境監控韌體、secrets.example.h
│   └── patrolcar/               # car_all.ino、car_ir.ino、photo.ino
├── server/
│   ├── .env.example             # Flask 設定範例
│   ├── run.py                   # 後端入口
│   ├── plant_map.json            # 植物編號與節點對應
│   ├── fernguard/               # API、資料庫模型、服務與告警
│   │   ├── api/                 # 裝置、網頁、照片上傳、巡檢辨識
│   │   └── services/plant_health.py
│   ├── scripts/                 # 示範資料、照片與舊版遷移
│   └── tests/                   # 後端 pytest 測試
├── web/                         # React 前端（含 3D 世界與辨識頁面）
├── tools/simulator.py           # ESP32 多節點模擬器
└── docs/                        # API、韌體協定、設計與 Demo 文件
```

`server/instance/`、`web/dist/`、`uploads/`、`tools/sim_nodes.yaml` 為執行或建置產生的檔案，未附於原始碼 ZIP。

## 六、安裝與執行（助教／無實體硬體展示）

所有以下指令自解壓縮後、含 `requirements.txt` 的專案根目錄執行，除非另有註明。

### 6.1 環境需求

- Python 3.11（建議使用原專案所指定版本）
- Node.js 22 LTS 與 npm（前端建置；建議 22.12 以上）
- 足夠磁碟空間安裝 PyTorch、TorchVision、npm 依賴
- 實體硬體才需要 Arduino IDE、Android Studio（詳見第七節）

### 6.2 建立 Python 虛擬環境

**Windows（PowerShell）**

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements-dev.txt
Copy-Item server/.env.example server/.env
```

**macOS／Linux**

```bash
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
cp server/.env.example server/.env
```

首次執行時建立 `server/.env` 後，請設定 `ADMIN_USERNAME`、`ADMIN_PASSWORD`、`SECRET_KEY`；可用以下指令產生隨機金鑰：

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

如需 Telegram 通知，另設定 `TELEGRAM_BOT_TOKEN` 與 `TELEGRAM_CHAT_ID`。既有 `.env` 不應被覆蓋。

### 6.3 建置網頁、示範資料與啟動

先建置 React 前端（ZIP 不含 `web/dist/`）：

```bash
cd web
npm ci
npm run build
cd ..
```

回到根目錄、啟用 Python 虛擬環境後：

```bash
python server/scripts/seed_demo.py
python server/scripts/seed_patrol_photos.py --car
python server/run.py
```

> **注意：** `seed_demo.py` 會重建資料庫，僅適用於首次展示或確定可清除舊資料時。巡檢照片 seed 產生的是示意照片，不是真實巡檢紀錄。

在瀏覽器開啟 **http://127.0.0.1:5001**，使用 `server/.env` 的管理員帳密登入。Flask 同時提供 API 與 `web/dist/` 前端，不需要另啟 Vite。

草莓二號溫室（`gh-b`）中的模擬節點預設由伺服器自動產生資料。若需另外操作其他模擬節點，可在另一個終端機啟用同一個虛擬環境並執行：

```bash
python tools/simulator.py
```

可輸入 `help` 查看升溫、離線等模擬指令。以 `DEMO_GREENHOUSES=` 關閉伺服器自動 Demo 資料。

### 6.4 建議展示順序

1. **3D 溫室**（`/world`）及總覽（`/overview`）：查看環境數值、設備狀態、歷史資料。
2. **節點詳情及告警中心**（`/alerts`）：操作 AUTO／MANUAL，查看控制與異常紀錄。
3. **巡檢照片**（`/photos`）：查看預先建立的示意圖與時間軸。
4. **植物辨識**（`/plant-recognition`）：選擇單張辨識中的裝置，或批次上傳已按下節命名的 JPEG，檢查分數、熱區及辨識紀錄。
5. **Zenbo 導覽**需要實體 Zenbo、Android 專案與可用的 OpenAI API；不影響前四項 Web 展示。

### 6.5 AI 模型與基準資料

ZIP 附有 17 張正常基準照片以及 MobileNetV2 權重，預設使用如下：

| 用途 | 預設路徑 | 自訂環境變數 |
| --- | --- | --- |
| 基準照片 | `assets/plant_health/baseline/` | `PLANT_HEALTH_BASELINE` |
| 模型權重 | `assets/plant_health/mobilenet_v2_imagenet1k_v1.pth` | `PLANT_HEALTH_WEIGHTS` |
| 固定 ROI（選用） | 無 | `PLANT_HEALTH_ROI`（JSON 陣列 [left, top, right, bottom]，各值介於 0 至 1） |

替換作物時，基準目錄需包含 3–64 張同一植株正常照片，重新啟動後端以更新快取。首次辨識會在 CPU 載入模型。單張辨識接受 JPEG／PNG（最大 8 MiB、1600 萬像素），批次巡檢頁以 JPEG 為主。

權重來源：[TorchVision MobileNetV2](https://docs.pytorch.org/vision/stable/models/generated/torchvision.models.mobilenet_v2.html#torchvision.models.MobileNet_V2_Weights)。

批次巡檢照片命名：

```text
plant_<植物編號>_yyyyMMdd_HHmmss.jpg
例：plant_1_20261221_100000.jpg
```

系統以 `server/plant_map.json` 將植物編號對應至裝置。目前預設 1、2 對應 `gh-a-01`，3 對應 `gh-a-02`，4 對應 `gh-a-03`；對應裝置必須存在。

### 6.6 前端開發模式（非必要）

另開終端機，確保 Flask 正在執行，再啟動：

```bash
cd web
npm run dev
```

使用 http://localhost:5173（Vite 將 `/api` 代理至 Flask 預設的 5001 埠）。

## 七、實體硬體設定與聯調

### 7.1 環境管理 ESP32

1. 安裝 Arduino IDE、ESP32 開發板套件，以及 DHT、SeeedOLED 函式庫。
2. 複製 `esp32/fernguard/secrets.example.h` 為同目錄下的 `secrets.h`。
3. 設定 Wi-Fi、`SERVER_BASE_URL`（電腦區域網路 IP 與埠）、`DEVICE_ID`、`DEVICE_KEY`。
4. 開啟 `esp32/fernguard/fernguard.ino`，選擇實際 ESP32 開發板並燒錄。
5. 於網頁確認裝置上線、資料回報與設備控制。

詳見 [docs/firmware-protocol.md](docs/firmware-protocol.md)。舊版韌體可經由相容 API `/sensor`、`/device-control` 以設定的 legacy 裝置 ID 運作。

### 7.2 循跡小車與 Android PlantCam

| 原始碼 | 說明 |
| --- | --- |
| [esp32/patrolcar/car_all.ino](esp32/patrolcar/car_all.ino) | 整合循跡、手機拍照觸發與 Home 停車（主要使用） |
| [esp32/patrolcar/car_ir.ino](esp32/patrolcar/car_ir.ino) | 純循跡測試 |
| [esp32/patrolcar/photo.ino](esp32/patrolcar/photo.ino) | HTTP 拍照測試 |
| [android/plantcam/](android/plantcam/) | 手機拍照及上傳 Android 專案 |

這三個 `.ino` 為不同用途的獨立 sketch；使用 Arduino IDE 時將欲使用的檔案放入同名獨立資料夾（例如 `car_all/car_all.ino`），不要同時編譯三份。

1. 開啟手機 2.4 GHz 熱點，使電腦與巡檢 ESP32 連至同一網路。
2. 將巡檢韌體中的 Wi-Fi 憑證更新為自己的設定，並校正循跡感測器、馬達速度、停車段數。
3. 在 Android Studio 開啟 `android/plantcam/`。修改 [MainActivity.kt](android/plantcam/app/src/main/java/com/example/plantcam/MainActivity.kt) 的 `SERVER`，使其指向 Flask 所在電腦的區域網路網址（例如 `http://192.168.x.x:5001`）。
4. 建置、安裝 App 至 Android 手機，授予相機權限並保持 App 在前景，等待 `Server ready on port 8080`。
5. 啟動 Flask，確認手機可存取 `http://<電腦IP>:5001/api/v1/plant-photos`；必要時放行區域網路 5001 埠。
6. 可先在手機或同網路電腦測試 `http://<手機IP>:8080/capture?plant=1`，確認拍照與上傳。
7. 燒錄小車整合韌體、確認車輛路徑安全後啟動；查看 `/photos` 的最新實拍時間軸。

#### 照片上傳與 AI 整合現況

| 上傳端點 | 驗證 | 行為 |
| --- | --- | --- |
| `POST /api/v1/upload/<plant>` | 無（Demo） | 手機現行使用；JPEG 以 multipart 欄位 `photo` 上傳，存入 `uploads/car/`，不觸發 AI |
| `POST /api/v1/upload/car/<greenhouse_id>` | `X-Device-Key` | 依原始檔名解析植物編號、驗證溫室及對應裝置，進行 AI 辨識、保存 SQLite 紀錄與巡檢檔案 |
| `POST /api/v1/plant-recognition` | 網頁登入 | 上傳 `filename` 與 `photo_base64`，供植物辨識頁批次分析 |
| `POST /api/v1/devices/<device_id>/plant-assessments` | 網頁登入 | 按裝置單張分析，可另提供 `roi` |

**重要：** 目前 PlantCam 的 `uploadPhoto()` 使用第一條存圖路徑，未送出 `X-Device-Key`。因此實機自動拍照後，可將手機原始 JPEG 匯出，以原始檔名在網頁植物辨識頁批次上傳；要實現「拍照後自動 AI 分析」，需修改手機端，使其使用第二條端點與正確的裝置金鑰。此處僅紀錄目前實作，未變更程式碼。

巡檢照片存放於 `uploads/car/`、`uploads/plant_<編號>/`；縮圖快取在 `uploads/.thumbs/`。`seed_patrol_photos.py --clean --car` 可清除並重建示意照片，但會刪除既有巡檢照片及快取。

### 7.3 Zenbo 智慧導覽

1. 在 Android Studio 開啟 [ZenboPlant/](ZenboPlant/)；確認 `app/libs/ZenboSDK.jar` 存在。
2. 在 `ZenboPlant/local.properties` 加入（保留原有 Android SDK 路徑設定）：

   ```properties
   OPENAI_API_KEY="你的 API Key"
   ```

   Gradle 會將此值注入 `BuildConfig.AI_API_KEY`；需使用自己的 API 金鑰與網路。
3. 若 macOS／Linux 無法解析 `app/build.gradle.kts` 的 Windows 反斜線 JAR 路徑，可改成 `implementation(files("libs/ZenboSDK.jar"))`。
4. 依 [ZenboPlant/README.md](ZenboPlant/README.md) 調整 `MainActivity.java` 的 `initSavedLocations()` 座標，使四個植物定位點符合實際展示場地。
5. 使用相容的 Android Studio、SDK 與 Gradle/JDK 建置並安裝於 Zenbo（必要時透過 ADB）。啟動後依序測試迎賓、導航、AI 介紹、追問、小測驗及植栽推薦。

兩個 Android 專案目前均配置 compile/target SDK 37、Gradle Wrapper 9.6.0 與 daemon JDK 25；PlantCam minSdk 26、ZenboPlant minSdk 23。請按專案設定準備相應工具鏈，並確認實際裝置支援。ZIP 只含原始碼，不含已建置 APK。

> 開發金鑰經 BuildConfig 注入後仍可能被從 APK 取出，勿公開分發含私人 API Key 的 APK。正式產品應由後端保管金鑰並代理請求。

## 八、測試與維護

安裝完成後，從根目錄執行後端測試：

```bash
python -m pytest
```

前端測試：

```bash
cd web
npm run lint
npm run test
npm run build
```

若需壓力測試（先啟動 Flask 並建立測試資料，勿使用正式資料庫）：

```bash
python tools/simulator.py --stress 20 --duration 600 --admin-password "<管理員密碼>"
```

實體 ESP32、小車、手機與 Zenbo 仍需分別進行實機回歸與聯調。Android 的建置與韌體燒錄均不是執行 Web Demo 的必要條件。

若從更早期版本遷移：

```bash
python server/scripts/migrate_legacy.py --db "<舊 fernguard.db>" --settings "<舊 settings.json>" --device gh-a-01
```

## 九、常見問題與注意事項

| 現象 | 檢查項目 |
| --- | --- |
| Flask 首頁未顯示 React 網頁 | 確認完成 `npm ci` 與 `npm run build`，且 `web/dist/` 存在 |
| 登入或節點資料無法取得 | 確認 `.env` 設定、資料庫與示範資料；調整密碼時注意既有帳號不會自動重設 |
| ESP32 未上線 | 確認 2.4 GHz Wi-Fi、SERVER_BASE_URL、裝置 ID 與金鑰 |
| 手機 upload error | 檢查電腦 IP、5001 埠、防火牆及 App 的 SERVER 設定 |
| 已實拍但未出現植物辨識結果 | 目前手機端預設只存圖；請依 7.2 的說明手動上傳或串接辨識 API |
| 辨識回傳 503 | 確認 torch/torchvision、預設權重與基準影像目錄；檢查伺服器日誌 |
| 植物對應不存在 | 檢查照片命名、`server/plant_map.json`、裝置與溫室設定 |
| Zenbo 無法生成文字 | 檢查 API Key、網路、API 帳戶授權及請求錯誤 |
| Zenbo SDK 無法建置 | 確認 SDK/JDK/Gradle 相容性、ZenboSDK.jar 與路徑分隔符號 |

安全與應用限制：

- **不要直接公開 Demo 伺服器。** 預設 HTTP，普通照片上傳及照片瀏覽 API 未做登入驗證，僅適合受控區域網路；對外部署應先補齊驗證、HTTPS 與存取限制。
- 小車的 `car_all.ino`、`photo.ino` 含硬編碼 Wi-Fi 設定。公開 Repository 或 Release 前應移除真實憑證、改用本地設定檔，若已公開須更換相關憑證。
- `secrets.h`、`.env`、`local.properties`、SQLite 資料與裝置金鑰不可提交至版本控制。
- 光照、土壤濕度為 ADC 相對數值，TDS 尚未經標準溶液校正；作物門檻須依實際環境調整。
- 水泵硬性限制依 ESP32 每次開機計算，使用實際設備仍需防止乾轉及溢水。
- AI 外觀分析依賴相同植株基準照片及拍攝條件；「健康／疑似不健康」僅為外觀相似度與色彩提示，不代表生理健康或疾病診斷。

## 十、相關文件

| 文件 | 內容 |
| --- | --- |
| [docs/實作計畫.md](docs/實作計畫.md) | 產品定位、原系統設計與驗收 |
| [docs/api.md](docs/api.md) | API 與資料型別 |
| [docs/firmware-protocol.md](docs/firmware-protocol.md) | ESP32 通訊、控制與回歸檢查 |
| [docs/demo-script.md](docs/demo-script.md) | 環境管理 Demo 流程 |
| [docs/patrol-photos.md](docs/patrol-photos.md) | 巡檢照片模組設計 |
| [ZenboPlant/README.md](ZenboPlant/README.md) | Zenbo 導覽細節、座標及 API Key 設定 |

部分子文件與舊版說明可能仍沿用 FernGuard Pro 名稱；期末版的模組及整合現況以本 README 與實際程式碼為準。

---

**From smart plant care to smart farm services.**  
**從照護一株植物，到服務整座農場。**
