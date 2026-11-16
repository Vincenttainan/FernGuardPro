#pragma once
// 複製成 secrets.h 後填入實際值（secrets.h 不會進版控）

#define WIFI_SSID "YOUR_WIFI_NAME"
#define WIFI_PASSWORD "YOUR_WIFI_PASSWORD"

// Flask 伺服器網址，不含路徑、結尾不要加斜線。
// 啟動 python server/run.py 時，終端機會印出建議值。
#define SERVER_BASE_URL "http://192.168.0.10:5001"

// 裝置 ID 與金鑰：執行 python server/scripts/seed_demo.py 時會印出，
// 或在網站「設定 → 裝置管理」新增裝置後取得（金鑰只顯示一次）。
#define DEVICE_ID  "gh-a-01"
#define DEVICE_KEY "PASTE_DEVICE_KEY_HERE"
