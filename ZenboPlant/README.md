# 智慧植物園 Zenbo 互動導覽與植栽推薦系統（`zenboplant`）

本專案以華碩 Zenbo 機器人為互動載體，結合 Android 介面、Zenbo SDK、座標向量轉換導航與 OpenAI `gpt-4o-mini`，打造一套具備商業導覽機雛形的智慧植物園互動系統。

## 專案價值與應用場景

* **減輕人力負擔與提升導覽品質**：透過自主移動與 AI 即時生成口語解說，讓機器人能取代部分重複性導覽工作，並隨時回答遊客的延伸提問。
* **寓教於樂與精準導購**：結合知識小測驗的趣味肢體回饋提高遊客參與感，並透過雙步驟植栽推薦顧問引導遊客至販售區，創造「體驗 → 學習 → 購買」的完整商業閉環。
* **高擴充性原型設計**：目前以 4 種代表性植物示範核心流程，後續場館方僅需擴充座標表與植物名稱，即可快速上線更多館內植栽。

## 主要功能

1. **鏡頭自動迎賓與定時畫面回切**
    * 透過人臉偵測觸發迎賓語音，搭配綠色輪燈提示與 `speak` 語音朗讀（冷卻時間 30 秒）。
    * 系統透過 `scheduleReturnToGuide` 搭配 `Handler.postDelayed`，在指定秒數後切回導覽頁面並解鎖互動按鈕。

2. **座標向量轉換與純平移導航**
    * 依 `savedLocations` 設定的 `[x, y, targetYaw]` 絕對座標，透過向量轉換計算出當前面向的局部區域位移 `localX`、`localY` 與旋轉角度 `deg`。
    * 四種植物統一排在右側由近到遠（純左右平移，X = 0.0 公尺），到達指定位置後輪燈切換為紅色提示，並自動呼叫 AI 生成繁體中文口語介紹。

3. **快捷追問與互動小測驗**
    * **快捷追問**：針對目前選擇的植物，可點擊追問「照顧方式」或「趣味冷知識」，由 AI 生成 60 字以內回答並朗讀。
    * **互動小測驗**：根據目前介紹的植物跳出 `AlertDialog` 單選題。
        * **答對**：亮綠燈、原地旋轉 $360^\circ$（`Body.L4`）與抬頭。
        * **答錯**：亮紅燈、執行溫和低頭與多次左右搖頭（`Head.L1`），最後緩慢平穩地抬頭回正面向使用者。
        * 動作結束後自動停止移動，並於 4.8 秒後定時切回導覽主畫面。

4. **雙分頁植栽選購顧問**
    * 單一 Activity 內切換導覽頁（`layoutGuide`）與植栽推薦頁（`layoutRecommendRoot`），確保 Zenbo SDK 連線不中斷。
    * 遊客選擇「擺放位置」與「照顧經驗」後，由 AI 從館內代表植物中推薦最適合的 1 種並引導至出口旁販售區。

5. **互動防連按機制**
    * 透過 `setInteractionEnabled` 在導航、AI 請求與測驗期間鎖定 `actionButtons` 並設為半透明，避免連續點擊導致指令覆蓋或狀態錯亂。

## 環境與 API Key 設定

1. **自行提供 OpenAI API Key（`local.properties`）**
   本專案不提供 API Key。要使用 AI 導覽與推薦功能，請自行準備有效的 OpenAI API Key，並在專案根目錄的 `local.properties` 加入（請勿將金鑰提交至版本控制）：
   ```properties
   OPENAI_API_KEY="sk-貼上你自己的金鑰"
   ```
2. **啟用 `BuildConfig` 欄位（`app/build.gradle.kts`）**
   讀取 `local.properties` 的 `OPENAI_API_KEY` 並開啟 `buildFeatures { buildConfig = true }`，注入 `BuildConfig.AI_API_KEY` 供 `MainActivity.java` 使用。
   未設定或金鑰無效時，AI API 呼叫將無法成功。此設定會將金鑰編入 App，請勿散布含有個人金鑰的 APK。
3. **匯入 Zenbo SDK**
   確認 `app/libs/ZenboSDK.jar` 存在且已於 `app/build.gradle.kts` 正確引用。

## 定位點設定方式（`app/src/main/java/com/example/zenboplant/MainActivity.java`）

* 在 `initSavedLocations()` 中設定各植物座標 `new float[]{x, y, targetYaw}`：
    * `x`：前後位移（公尺，設定為 `0.0f` 代表純左右平移）。
    * `y`：左右平移位移（公尺，負值代表右側，正值代表左側）。
    * `targetYaw`：抵達定位點後希望面對的旋轉角度（弧度）。
* 目前植物預設配置於右側由近到遠：
    * 龜背芋：`[0.0f, -0.5f, 0.0f]`（右側 0.5 公尺）
    * 含羞草：`[0.0f, -1.0f, 0.0f]`（右側 1.0 公尺）
    * 捕蠅草：`[0.0f, -1.5f, 0.0f]`（右側 1.5 公尺）
    * 鹿角蕨：`[0.0f, -2.0f, 0.0f]`（右側 2.0 公尺）

## 專案目錄結構說明

* `README.md`：本專案說明文件，放置於 **專案根目錄**（與 `app/`、`build.gradle.kts`、`local.properties` 同層）。
* `app/src/main/java/com/example/zenboplant/MainActivity.java`：核心互動、座標轉換導航、AI 呼叫與 UI 流程控制。
