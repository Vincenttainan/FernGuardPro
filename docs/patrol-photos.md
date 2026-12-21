# 巡檢照片（手機拍照 → Flask → 網頁）

自走車到達定位點後，ESP32 透過 WiFi 叫 Android 手機拍照；手機把照片上傳到 Flask，網頁「巡檢照片」頁依
**溫室・區域** 顯示。這條流程是獨立的：不寫資料庫、不呼叫 `plant_health`，不影響 telemetry、control、
plant-assessments。

```
ESP32 ─GET /capture?plant=3→ 手機 App ─POST /api/v1/upload/3→ Flask ─→ uploads/plant_3/*.jpg
                                                                  └─ GET /api/v1/plant-photos → 網頁 /photos
```

## API

| 方法與路徑 | 說明 |
| --- | --- |
| `POST /api/v1/upload/<plant>` | 上傳照片（自走車實拍）。multipart 欄位 `photo`，JPEG、≤ 8 MiB。成功 `201 {"data": {"plant", "path", "size"}}`，檔名結尾會加 `_car` |
| `GET /api/v1/plant-photos` | 每株植物的照片（新到舊）與所屬溫室／區域；每張照片有 `source`：`car`＝手機上傳、`manual`＝手動放入 |
| `GET /api/v1/plant-photos/<plant>/<name>` | 原圖 |
| `GET /api/v1/plant-photos/<plant>/<name>/thumb` | 縮圖（最長邊 480 px，第一次請求時產生並快取） |

- 植物編號只允許英數、底線、連字號（最長 32 字元）。檔名由伺服器依時間重新命名，不信任手機傳來的檔名。
- 這幾支 API 目前**不需要登入**（課程 demo）。若要上線，在 `plant_upload.py`／`plant_photos.py` 加驗證即可。
- 照片存放在專案根目錄的 `uploads/`，可用 `.env` 的 `UPLOAD_DIR` 改位置；縮圖在 `uploads/.thumbs/`，可隨時刪除。

## 手動放照片：資料夾與檔名

```
uploads/plant_<編號>/plant_<編號>_yyyyMMdd_HHmmss.jpg
例：uploads/plant_3/plant_3_20261218_153000.jpg
```

- `uploads/` 在專案根目錄（和 `server/`、`web/` 同一層）；每株植物一個 `plant_<編號>` 資料夾。
- 檔名時間（`yyyyMMdd_HHmmss`，伺服器本地時間）就是網頁顯示的拍攝時間，也決定排序與「剛拍／超過 N 天未更新」。
- 副檔名必須是小寫 `.jpg`，內容必須是真正的 JPEG（PNG 改副檔名不行）。同一秒有兩張時，第二張加 `_1`。
- 手動放入的照片只會出現在各「溫室・區域」的清單；檔名結尾是 `_car` 的才會出現在頂端的 **Demo：自走車實拍** 區塊。
  手機上傳的照片由伺服器自動加 `_car`，不要手動加。
- 新照片約 10 秒內自動出現，不需要重啟。

## 植物與區域的對應：`server/plant_map.json`

```json
{ "1": "gh-a-01", "2": "gh-a-01", "3": "gh-a-02", "4": "gh-a-03" }
```

- 植物編號 → 節點（`device_id`）。溫室名稱、區域、苗床名稱在顯示時才從資料庫查，所以改設定頁的名稱或改這個檔案，舊照片會自動重新歸類，不必搬檔案。
- 一個區域可以有多株植物；沒有登記的植物會顯示在「未指定區域」。
- 檔案不存在或格式錯誤時，照片仍可瀏覽，只是都在「未指定區域」。
- 之後接健康辨識時，`device_id` 正好是 `plant_health` 使用的單位。

## 沒有手機也能看效果

```bash
python server/scripts/seed_patrol_photos.py          # 產生示意照片到 uploads/
python server/scripts/seed_patrol_photos.py --clean  # 先清掉再產生
python server/scripts/seed_patrol_photos.py --car    # 另外產生幾張自走車實拍（_car），預覽 Demo 區塊
```

## 手機端（OkHttp）

`onImageSaved` 之後在背景執行緒上傳；Flask 網址用電腦在熱點下的 IP（例如 `http://192.168.43.2:5001`），
並在 Manifest 的 `<application>` 加 `android:usesCleartextTraffic="true"`。

```kotlin
val body = MultipartBody.Builder().setType(MultipartBody.FORM)
    .addFormDataPart("photo", "photo.jpg", bytes.toRequestBody("image/jpeg".toMediaType()))
    .build()
client.newCall(Request.Builder().url("$serverBase/api/v1/upload/$plant").post(body).build()).execute()
```

## 測試

`pytest`（`server/tests/test_plant_upload.py`、`test_plant_photos.py`）與 `cd web && npm test`（`lib/patrol.test.ts`）。
