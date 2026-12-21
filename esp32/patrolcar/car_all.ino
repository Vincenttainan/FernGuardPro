#include <WiFi.h>
#include <HTTPClient.h>
#include <esp_system.h>

// ================= 1. Wi-Fi 與拍照設定 =================
// ssid 填你的wifi名稱 pass填wifi密碼
const char* ssid = "";
const char* pass = "";
String phoneUrl; // 連上熱點後自動由 gateway IP 組成

// ================= 2. 腳位定義 =================
// 右輪馬達 (MOTOR A)
const int PIN_A1A = 25;
const int PIN_A1B = 26;
// 左輪馬達 (MOTOR B)
const int PIN_B1A = 32;
const int PIN_B1B = 33;

// 循跡感測器 (白底=0, 黑線=1)
const int PIN_ROT = 18; // 右路循跡
const int PIN_LOT = 17; // 左路循跡

// 板上藍色 LED (狀態指示)
const int PIN_LED = 2;

// ================= 3. 巡邏與時間參數 =================
int pathLength = 2;                     // 目標行進段數（第 1 段拍照、第 2 段 Home 停車）
int currentSegment = 0;                 // 目前已完成段數

const unsigned long START_DELAY_MS           = 2000; // Wi-Fi 連上後的出發緩衝 2 秒
const unsigned long STOP_CONFIRM_MS          = 200;  // 連續雙白確認時間 (ms)
const unsigned long PHOTO_STABILIZE_MS       = 5000; // 抵達植物點後等待車身停穩 5 秒再拍照
const unsigned long LEAVE_GAP_TIMEOUT        = 2500; // 越過白線的最長安全時間 (ms)
const unsigned long ALIGN_TIMEOUT_MS         = 1000; // 碰到黑線後「雙黑對齊」的最長安全時間 (ms)
const unsigned long SEGMENT_COOLDOWN_MS      = 800;  // 越過白線後的冷卻時間
const unsigned long MIN_TURN_FOR_RECOVERY_MS = 50;   // 連續轉彎超過此時間，才視為真轉彎並啟用救回
const unsigned long TURN_RECOVERY_MS         = 250;  // 過彎甩出時的救回時間 (ms)

// ================= 4. 馬達速度參數 (0~255) =================
const int SPEED_FORWARD  = 110;   // 直行速度
const int SPEED_TURN_OUT = 120;   // 轉彎外側輪速度（前進）
const int SPEED_TURN_IN  = -100;  // 轉彎內側輪速度（反轉）

// ================= 5. 狀態變數 =================
unsigned long whiteStartTime  = 0;
unsigned long lastSegmentTime = 0;
unsigned long turnStartTime   = 0;
unsigned long lastTurnTime    = 0;
int lastTurnDir = 0;            // 0=直行, -1=剛左轉, 1=剛右轉
bool isConfirmedCorner = false; // 是否確認為真正的轉彎
bool isWhiteTiming     = false;
bool isFinished        = false;

// ================= 6. 馬達控制函式 =================
void setMotor(int leftSpeed, int rightSpeed) {
  // 左輪控制 (MOTOR B)
  if (leftSpeed >= 0) {
    analogWrite(PIN_B1A, leftSpeed);
    analogWrite(PIN_B1B, 0);
  } else {
    analogWrite(PIN_B1A, 0);
    analogWrite(PIN_B1B, -leftSpeed);
  }

  // 右輪控制 (MOTOR A)
  if (rightSpeed >= 0) {
    analogWrite(PIN_A1A, rightSpeed);
    analogWrite(PIN_A1B, 0);
  } else {
    analogWrite(PIN_A1A, 0);
    analogWrite(PIN_A1B, -rightSpeed);
  }
}

void moveForward() { setMotor(SPEED_FORWARD, SPEED_FORWARD); }
void turnRight()   { setMotor(SPEED_TURN_OUT, SPEED_TURN_IN); } // 左輪進、右輪退
void turnLeft()    { setMotor(SPEED_TURN_IN, SPEED_TURN_OUT); } // 左輪退、右輪進
void stopCar()     { setMotor(0, 0); }

// ================= 7. HTTP 拍照觸發函式 =================
bool triggerPhoto(int plantId) {
  HTTPClient http;
  String url = phoneUrl + "/capture?plant=" + String(plantId);
  Serial.printf("發送拍照請求：%s\n", url.c_str());

  http.begin(url);
  http.setTimeout(15000);
  int code = http.GET();
  String body = (code > 0) ? http.getString() : "";
  http.end();

  Serial.printf("code=%d body=%s\n", code, body.c_str());
  return code == 200 && body.startsWith("OK");
}

// ================= 8. 停穩拍照、越過白線並對齊黑線 =================
void takePhotoAndLeave(int plantIndex) {
  Serial.printf("抵達第 %d 段（植物點），停車等待 5 秒穩住車身...\n", plantIndex);
  stopCar();
  delay(PHOTO_STABILIZE_MS);

  // 觸發手機拍照，若失敗則等 1 秒重試一次
  if (!triggerPhoto(plantIndex)) {
    Serial.println("拍照失敗，1 秒後重試...");
    delay(1000);
    triggerPhoto(plantIndex);
  }

  // 階段 A：收到回應後立刻直行越過白色空白區，直到任一側感測器碰到黑線
  Serial.println("拍照流程結束，直行越過白線...");
  unsigned long leaveStart = millis();
  moveForward();
  while (digitalRead(PIN_LOT) == 0 && digitalRead(PIN_ROT) == 0) {
    if (millis() - leaveStart > LEAVE_GAP_TIMEOUT) {
      Serial.println("警告：越過白線超時");
      break;
    }
    delay(10);
  }

  // 階段 B：立刻對齊黑線，直到雙側都壓回黑線 (1, 1)
  Serial.println("已碰到黑線，開始雙黑對齊...");
  unsigned long alignStart = millis();
  int alignDir = 0;
  while (millis() - alignStart < ALIGN_TIMEOUT_MS) {
    int l = digitalRead(PIN_LOT);
    int r = digitalRead(PIN_ROT);

    if (l == 1 && r == 1) {
      Serial.println("雙黑對齊完成，恢復正常循跡");
      break;
    } else if (l == 0 && r == 1) {
      turnRight();
      alignDir = 1;
    } else if (l == 1 && r == 0) {
      turnLeft();
      alignDir = -1;
    } else {
      if (alignDir == 1) turnRight();
      else if (alignDir == -1) turnLeft();
      else moveForward();
    }
    delay(10);
  }
}

// ================= 9. 初始化 =================
void setup() {
  Serial.begin(115200);

  // 先初始化馬達腳位並確保停車，避免連 Wi-Fi 期間誤動
  pinMode(PIN_A1A, OUTPUT);
  pinMode(PIN_A1B, OUTPUT);
  pinMode(PIN_B1A, OUTPUT);
  pinMode(PIN_B1B, OUTPUT);
  pinMode(PIN_ROT, INPUT);
  pinMode(PIN_LOT, INPUT);
  stopCar();

  // 若上次是因電壓不足重開，藍燈快閃約 3 秒
  pinMode(PIN_LED, OUTPUT);
  if (esp_reset_reason() == ESP_RST_BROWNOUT) {
    Serial.println("警告：上次因電壓不足重開");
    for (int i = 0; i < 30; i++) {
      digitalWrite(PIN_LED, !digitalRead(PIN_LED));
      delay(100);
    }
  }

  // 連線至手機熱點（連線中藍燈慢閃）
  WiFi.begin(ssid, pass);
  WiFi.setTxPower(WIFI_POWER_8_5dBm); // 降低發射功率，減少耗電
  Serial.print("正在連線 Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) {
    digitalWrite(PIN_LED, !digitalRead(PIN_LED));
    delay(500);
    Serial.print(".");
  }
  digitalWrite(PIN_LED, HIGH); // 連上後恆亮

  Serial.println();
  Serial.print("ESP32 IP: "); Serial.println(WiFi.localIP());
  Serial.print("Phone IP: "); Serial.println(WiFi.gatewayIP());
  phoneUrl = "http://" + WiFi.gatewayIP().toString() + ":8080";

  Serial.println("Wi-Fi 已連線，開機靜止緩衝 2 秒...");
  delay(START_DELAY_MS);

  Serial.printf("開始巡邏！目標總段數：%d\n", pathLength);
}

// ================= 10. 主迴圈 =================
void loop() {
  if (isFinished) {
    stopCar();
    return;
  }

  int leftIR  = digitalRead(PIN_LOT); // 1=黑線, 0=白底
  int rightIR = digitalRead(PIN_ROT); // 1=黑線, 0=白底
  unsigned long now = millis();

  // 1. 雙黑 (1, 1)：直行
  if (leftIR == 1 && rightIR == 1) {
    moveForward();
    isWhiteTiming = false;
    lastTurnDir = 0;
    isConfirmedCorner = false;
  }
  // 2. 左白右黑 (0, 1)：立刻向右修正
  else if (leftIR == 0 && rightIR == 1) {
    turnRight();
    isWhiteTiming = false;
    if (lastTurnDir != 1) {
      lastTurnDir = 1;
      turnStartTime = now;
      isConfirmedCorner = false;
    }
    if (now - turnStartTime >= MIN_TURN_FOR_RECOVERY_MS) {
      isConfirmedCorner = true;
    }
    lastTurnTime = now;
  }
  // 3. 左黑右白 (1, 0)：立刻向左修正
  else if (leftIR == 1 && rightIR == 0) {
    turnLeft();
    isWhiteTiming = false;
    if (lastTurnDir != -1) {
      lastTurnDir = -1;
      turnStartTime = now;
      isConfirmedCorner = false;
    }
    if (now - turnStartTime >= MIN_TURN_FOR_RECOVERY_MS) {
      isConfirmedCorner = true;
    }
    lastTurnTime = now;
  }
  // 4. 雙白 (0, 0)：可能是白線斷點，或是剛過彎甩出
  else {
    // 情況 A：剛越過上一個白線的冷卻期內 -> 維持直行
    if (lastSegmentTime > 0 && (now - lastSegmentTime < SEGMENT_COOLDOWN_MS)) {
      moveForward();
      isWhiteTiming = false;
    }
    // 情況 B：確認是真轉彎，且剛甩出不到 250ms -> 繼續往同方向拉回黑線
    else if (isConfirmedCorner && lastTurnDir != 0 && (now - lastTurnTime < TURN_RECOVERY_MS)) {
      if (lastTurnDir == 1) {
        turnRight();
      } else {
        turnLeft();
      }
      isWhiteTiming = false;
    }
    // 情況 C：正常遇到留白區（植物點或 Home 點）-> 立刻停車
    else {
      stopCar();

      if (!isWhiteTiming) {
        whiteStartTime = now;
        isWhiteTiming = true;
      }

      if (now - whiteStartTime >= STOP_CONFIRM_MS) {
        currentSegment++;
        isWhiteTiming = false;
        lastTurnDir = 0;
        isConfirmedCorner = false;

        Serial.printf("已完成第 %d / %d 段\n", currentSegment, pathLength);

        if (currentSegment >= pathLength) {
          stopCar();
          isFinished = true;
          Serial.println("已抵達 Home 點，停止運作。");
        } else {
          takePhotoAndLeave(currentSegment);
          lastSegmentTime = millis();
        }
      }
    }
  }

  delay(10);
}