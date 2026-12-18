// ================= 0. 測試開關 =================
// true  = 只直走 1.5 秒後停車 (檢查是否偏左)
// false = 正常巡邏
const bool TEST_MODE = false;

// ================= 1. 腳位定義 =================
// 右輪馬達 (MOTOR A)
const int PIN_A1A = 25;
const int PIN_A1B = 26;
// 左輪馬達 (MOTOR B)
const int PIN_B1A = 32;
const int PIN_B1B = 33;

// 循跡感測器 (白底=0, 黑線=1)
const int PIN_ROT = 18; // 右路循跡
const int PIN_LOT = 17; // 左路循跡

// ================= 2. 巡邏與時間參數 =================
int pathLength = 2;                     // 目標行進段數（第 1 段拍照、第 2 段 Home 停車）
int currentSegment = 0;                 // 目前已完成段數

const unsigned long START_DELAY_MS           = 2000; // 開電源後靜止緩衝 2 秒
const unsigned long STOP_CONFIRM_MS          = 200;  // 連續雙白確認時間 (ms)
const unsigned long PHOTO_WAIT_MS            = 5000; // 非 Home 點停車拍照 5 秒
const unsigned long LEAVE_GAP_TIMEOUT        = 2500; // 越過白線的最長安全時間 (ms)
const unsigned long ALIGN_TIMEOUT_MS         = 1000; // 碰到黑線後「雙黑對齊」的最長安全時間 (ms)
const unsigned long SEGMENT_COOLDOWN_MS      = 800;  // 越過白線後的冷卻時間
const unsigned long MIN_TURN_FOR_RECOVERY_MS = 50;   // 連續轉彎超過此時間，才視為真轉彎並啟用救回
const unsigned long TURN_RECOVERY_MS         = 250;  // 過彎甩出時的救回時間 (ms)

// ================= 3. 馬達速度參數 =================
const int SPEED_FORWARD_L = 115;  // 直行左輪 (往左偏就加大)
const int SPEED_FORWARD_R = 95;   // 直行右輪
const int SPEED_TURN_OUT  = 145;  // 轉彎外側輪
const int SPEED_TURN_IN   = -120; // 轉彎內側輪

// ================= 4. 狀態變數 =================
unsigned long whiteStartTime  = 0;
unsigned long lastSegmentTime = 0;
unsigned long turnStartTime   = 0;
unsigned long lastTurnTime    = 0;
int lastTurnDir = 0;            // 0=直行, -1=剛左轉, 1=剛右轉
bool isConfirmedCorner = false; // 是否確認為真正的轉彎
bool isWhiteTiming     = false;
bool isFinished        = false;

// ================= 5. 馬達控制函式 =================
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

void moveForward() { setMotor(SPEED_FORWARD_L, SPEED_FORWARD_R); }
void turnRight()   { setMotor(SPEED_TURN_OUT, SPEED_TURN_IN); } // 左輪進、右輪退
void turnLeft()    { setMotor(SPEED_TURN_IN, SPEED_TURN_OUT); } // 左輪退、右輪進
void stopCar()     { setMotor(0, 0); }


// ================= 6. 拍照、越過白線並對齊黑線 =================
void takePhotoAndLeave(int plantIndex) {
  Serial.printf("抵達第 %d 段（植物點），停車 5 秒拍照中...\n", plantIndex);
  stopCar();

  // TODO: 未來若要觸發相機拍照，可寫在這裡
  delay(PHOTO_WAIT_MS);

  // 階段 A：直行越過白色空白區，直到任一側感測器碰到黑線
  Serial.println("拍照完成，直行越過白線...");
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

// ================= 7. 初始化 =================
void setup() {
  Serial.begin(115200);

  pinMode(PIN_A1A, OUTPUT);
  pinMode(PIN_A1B, OUTPUT);
  pinMode(PIN_B1A, OUTPUT);
  pinMode(PIN_B1B, OUTPUT);
  pinMode(PIN_ROT, INPUT);
  pinMode(PIN_LOT, INPUT);

  stopCar();
  Serial.println("開機靜止緩衝 2 秒...");
  delay(START_DELAY_MS);

  if (TEST_MODE) {
    Serial.printf("測試：L=%d R=%d\n", digitalRead(PIN_LOT), digitalRead(PIN_ROT));
    moveForward();
    delay(1500);
    stopCar();
    isFinished = true;
    return;
  }

  Serial.printf("開始巡邏！目標總段數：%d\n", pathLength);
}

// ================= 8. 主迴圈 =================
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
