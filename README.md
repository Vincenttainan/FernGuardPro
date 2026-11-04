
# 🌿 FernGuard Pro

智慧植物環境監測與自動控制系統  
Smart Plant Monitoring and Control System

## 📖 一、專案介紹

**FernGuard Pro** 是一套以 ESP32 為核心，結合感測器、Python Flask、SQLite 資料庫及網頁介面的智慧植物環境監測與自動控制系統。

本專案旨在透過物聯網（Internet of Things, IoT）技術，實現植物生長環境的即時監測、自動化設備控制、環境異常警報及歷史資料分析。

使用者可以透過網頁遠端查看環境資訊、調整控制門檻，以及切換自動或手動控制模式。

本專案為課程期中實作，未來預計在期末專案 **FernGuard Pro Max** 中進一步擴充功能。

---

## ✨ 二、主要功能

### 2.1 環境資料監測

系統使用四種感測器，監測五項環境數據。

| 感測器 | 監測項目 | GPIO |
|---|---|---|
| DHT22 | 空氣溫度 | 15 |
| DHT22 | 空氣濕度 | 15 |
| Grove Light Sensor | 環境光照 | 34 |
| Keyes Moisture Sensor | 土壤濕度 | 35 |
| Gravity TDS Sensor | 水質 TDS | 32 |

ESP32 約每 2 秒讀取並傳送一次感測資料。

其中：

- 光照強度以 ADC 原始數值表示。
- 土壤濕度以 ADC 原始數值表示。
- TDS 以估算的 ppm 數值表示，尚未經過標準溶液校正。

### 2.2 OLED 即時資訊顯示

使用 Seeed OLED 顯示器，即時呈現感測器資訊。

即使沒有開啟網頁，也可以直接從 OLED 查看環境數據。

### 2.3 自動控制模式（AUTO Mode）

系統根據環境數據與設定門檻，自動控制以下設備：

| 輸出設備 | GPIO | 功能 |
|---|---|---|
| 補光 LED | 25 | 光照不足時開啟 |
| 風扇 Relay | 26 | 溫度過高時啟動 |
| 水泵 Relay | 27 | 土壤乾燥時啟動 |

自動控制包含：

- 光照門檻與遲滯控制。
- 溫度門檻與遲滯控制。
- 土壤乾燥連續判斷。
- 水泵單次運轉時間限制。
- 水泵冷卻時間。
- 水泵啟動次數限制。

水泵具有額外安全限制，避免因感測異常或連續觸發而長時間運轉。

### 2.4 手動控制模式（MANUAL Mode）

使用者可以透過網頁切換 AUTO／MANUAL 模式。

在 MANUAL 模式下，可以操作：

- 補光 LED 開啟與關閉。
- 風扇 Relay 開啟與關閉。
- 水泵 Relay 單次觸發。

水泵手動控制仍受到安全限制，不提供無限制持續運轉功能。

### 2.5 自訂自動控制門檻

使用者可以透過網頁調整：

| 設定項目 | 預設值 |
|---|---|
| 補光燈開啟門檻 | ADC < 500 |
| 補光燈關閉門檻 | ADC > 600 |
| 風扇啟動溫度 | 30°C |
| 風扇關閉溫度 | 28°C |
| 土壤乾燥門檻 | ADC < 500 |
| 水泵運轉時間 | 2 秒 |
| 水泵冷卻時間 | 60 秒 |
| 水泵最大啟動次數 | 3 次／ESP32 開機週期 |

系統會驗證設定數值，避免不合理的控制參數。

### 2.6 環境異常警報

環境警報門檻與自動控制門檻分開設定。

| 監測項目 | 預設警報條件 |
|---|---|
| 空氣溫度 | 低於 15°C 或高於 35°C |
| 空氣濕度 | 低於 30% 或高於 85% |
| 環境光照 | ADC < 300 |
| 土壤濕度 | ADC < 300 |

當感測數值超出警報範圍時，網頁會顯示對應的環境警報。

環境警報在 AUTO 與 MANUAL 模式下皆可使用，且不會直接改變設備控制狀態。

TDS 目前僅用於監測與紀錄，不作為水質異常警報的判斷依據。

### 2.7 設定保存與恢復

系統支援設定持久化：

- Flask 將自動控制門檻與環境警報門檻保存至 `settings.json`。
- ESP32 使用 Preferences（NVS）保存最後一組有效的自動控制參數。
- 重新啟動 Flask 後，原本設定仍然保留。
- ESP32 重新啟動後，可以恢復已保存的控制門檻。

### 2.8 SQLite 歷史資料庫

系統使用 SQLite 保存歷史感測資料。

| 項目 | 設定 |
|---|---|
| 即時資料更新 | 約每 2 秒 |
| 歷史資料儲存 | 約每 30 秒 |
| 資料保留期限 | 最近 7 天 |
| 資料庫檔案 | `fernguard.db` |

歷史紀錄包含：

- 時間
- 空氣溫度
- 空氣濕度
- 環境光照
- 土壤濕度
- TDS
- 控制模式
- LED、風扇、水泵狀態

超過 7 天的歷史紀錄會由系統定期清除。

### 2.9 歷史資料視覺化

網頁提供五項環境數據的歷史趨勢圖。

使用者可以選擇：

- 最近 1 小時
- 最近 24 小時
- 最近 7 天

並查看所選期間的：

- 最高值（Maximum）
- 最低值（Minimum）
- 平均值（Average）

---

## 🏗️ 三、系統架構

FernGuard Pro 採用三層式架構：

```text
┌──────────────────────────────┐
│         ESP32                │
│                              │
│  DHT22 / Light / Soil / TDS  │
│              ↓               │
│       Sensor Reading         │
│              ↓               │
│     Automatic Control        │
│              ↓               │
│   LED / Fan / Water Pump     │
│                              │
│       OLED Display           │
└──────────────┬───────────────┘
               │
               │ Wi-Fi / HTTP
               │
┌──────────────▼───────────────┐
│        Python Flask          │
│                              │
│  Receive Sensor Data         │
│  Device Control API          │
│  Threshold Settings          │
│  Alert Evaluation            │
│              ↓               │
│        SQLite Database       │
│        settings.json         │
└──────────────┬───────────────┘
               │
               │ HTTP / JSON
               │
┌──────────────▼───────────────┐
│       Web Dashboard          │
│                              │
│  Real-Time Monitoring        │
│  AUTO / MANUAL Control       │
│  Threshold Configuration     │
│  Environmental Alerts        │
│  Historical Data Charts      │
│  Statistics                  │
└──────────────────────────────┘
```

ESP32 負責感測器讀取與設備控制。

Flask 負責接收資料、保存設定、存取歷史資料及提供控制介面。

HTML 網頁負責資料展示與使用者操作。

---

## 🔧 四、硬體設備

### 4.1 控制器

- ESP32 Development Board

### 4.2 感測器

- DHT22 溫濕度感測器
- Grove Light Sensor
- Keyes Moisture Sensor
- DFRobot Gravity TDS Sensor

### 4.3 輸出設備

- LED（模擬植物補光燈）
- Relay Module × 2
- Seeed OLED Display

目前部分輸出設備以 Relay 與指示燈進行功能模擬，尚未全部完成實際植物培育環境下的負載測試。

### 4.4 GPIO 接線表

| 元件 | ESP32 GPIO |
|---|---|
| DHT22 | 15 |
| Grove Light | 34 |
| Soil Moisture | 35 |
| TDS Sensor | 32 |
| LED | 25 |
| Fan Relay | 26 |
| Pump Relay | 27 |
| OLED SDA | 21 |
| OLED SCL | 22 |

---

## 💻 五、軟體技術

| 技術 | 用途 |
|---|---|
| Arduino / C++ | ESP32 韌體 |
| Wi-Fi | 區域網路連線 |
| HTTP | ESP32 與 Flask 通訊 |
| Python | 後端程式 |
| Flask | Web Server / API |
| SQLite | 歷史資料儲存 |
| HTML | 網頁結構 |
| CSS | 網頁設計 |
| JavaScript | 前端互動與圖表 |

---

## 📁 六、專案資料夾結構

```text
FernGuardPro/
│
├── README.md
├── .gitignore
│
├── esp32/
│   └── fernguard/
│       ├── fernguard.ino
│       └── secrets.h
│
└── server/
    ├── app.py
    ├── settings.json
    ├── fernguard.db
    │
    └── templates/
        └── index.html
```

其中：

- `secrets.h`：儲存 Wi-Fi 帳號、密碼及 Flask Server URL。
- `settings.json`：儲存使用者自訂門檻。
- `fernguard.db`：儲存 SQLite 歷史感測紀錄。

上述三個檔案均屬於本機設定或資料，不應上傳至公開 GitHub Repository。

---

## 🚀 七、安裝與執行

### 7.1 ESP32 韌體

使用 Arduino IDE 開啟：

```text
esp32/fernguard/fernguard.ino
```

安裝對應的 ESP32 開發板套件及感測器、OLED 所需程式庫。

在同一資料夾建立 `secrets.h`：

```cpp
#ifndef SECRETS_H
#define SECRETS_H

#define WIFI_SSID "YOUR_WIFI_SSID"
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"

#define SERVER_URL "http://YOUR_MAC_IP:5001/sensor"

#endif
```

將內容替換成實際的 Wi-Fi 資訊與 Mac 區域網路 IP。

接著選擇正確的 ESP32 開發板及連接埠，編譯並上傳程式。

### 7.2 啟動 Flask

進入伺服器資料夾：

```bash
cd server
```

安裝 Flask：

```bash
python3 -m pip install flask
```

啟動伺服器：

```bash
python3 app.py
```

成功啟動後，可在 Mac 上開啟：

```text
http://127.0.0.1:5001
```

若其他裝置位於相同的區域網路，也可以使用 Mac 的區域網路 IP 存取。

### 7.3 資料庫初始化

首次啟動 Flask 時，系統會自動建立：

```text
server/fernguard.db
```

不需要另外安裝 SQLite Server。

資料庫建立後，Flask 會依設定的間隔持續保存感測紀錄。

### 7.4 API

| API | 方法 | 功能 |
|---|---|---|
| `/` | GET | 網頁首頁 |
| `/sensor` | POST | 接收 ESP32 感測數據 |
| `/data` | GET | 取得即時監測資料 |
| `/settings` | GET / POST | 讀取與儲存門檻 |
| `/control` | GET / POST | AUTO／MANUAL 控制 |
| `/device-control` | GET | ESP32 取得控制命令 |
| `/history` | GET | 查詢歷史紀錄 |

歷史圖表使用的其他查詢介面，可參考 `server/app.py` 中的 API 路由。

---

## 🧪 八、系統測試與驗證

目前已完成主要感測、控制、資料保存與網頁功能的基本測試。

| 測試項目 | 結果 |
|---|---|
| 感測器數據讀取 | ✅ 通過 |
| OLED 即時顯示 | ✅ 通過 |
| Flask 接收 ESP32 資料 | ✅ 通過 |
| AUTO 自動控制 | ✅ 通過 |
| MANUAL 手動控制 | ✅ 通過 |
| 自訂自動控制門檻 | ✅ 通過 |
| 自訂環境警報門檻 | ✅ 通過 |
| 設定保存與重新啟動恢復 | ✅ 通過 |
| SQLite 歷史資料儲存 | ✅ 通過 |
| 歷史趨勢圖與統計 | ✅ 通過 |
| Flask 關閉與重新啟動 | ✅ 通過 |
| ESP32 重新啟動 | ✅ 通過 |
| 三組控制輸出測試 | ✅ 通過 |
| Wi-Fi 斷線與重新連線 | ⏳ 待測 |
| 24 小時連續運作 | ⏳ 待測 |

以上結果為目前原型系統的功能驗證進度，不代表已完成所有長期可靠性或實際負載測試。

---

## ⚠️ 九、注意事項

1. 本專案主要在區域網路環境下運作，Flask 服務尚未實作帳號登入及完整身分驗證，不應直接公開至網際網路。
2. TDS 數據尚未完成標準校正，不適合直接作為飲用水安全或精密水質判斷依據。
3. 土壤濕度感測器使用 ADC 原始數值，應根據實際介質及感測器特性進行校正。
4. 水泵控制設有運轉時間、冷卻時間與啟動次數限制；使用實際水泵時仍須注意供電、乾轉及溢水風險。
5. `secrets.h`、`settings.json` 與 SQLite 資料庫應留在本機，不應提交至公開版本控制。
6. SQLite 的歷史紀錄保留期限為最近 7 天。

---

## 🔮 十、未來發展方向

未來預計以 **FernGuard Pro Max** 為基礎，進一步探索：

- 更完整的感測器校正機制。
- 環境異常通知。
- 植物品種與環境參數預設。
- 更完善的設備控制與安全保護。
- 植物培育實驗與環境資料分析。
- AI 輔助環境分析及管理建議。

上述功能屬於未來規劃，尚未全部實作。

---

## 📌 專案狀態

**FernGuard Pro — 核心功能已完成，系統驗證進行中。**

目前已整合環境感測、設備控制、網頁監控、可自訂門檻、環境警報、SQLite 歷史資料庫及歷史趨勢圖。

下一階段將著重於長時間穩定性與異常情境測試。
