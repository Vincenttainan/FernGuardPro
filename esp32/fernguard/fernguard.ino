/*
  ==================================================
  FernGuard Pro - AUTO / MANUAL Control
  ==================================================

  Sensors:
  DHT22          GPIO15
  Grove Light    GPIO34
  Keyes Moisture GPIO35
  Gravity TDS    GPIO32

  Seeed OLED:
  SDA GPIO21
  SCL GPIO22

  Outputs:
  LED            GPIO25
  Fan Relay      GPIO26
  Pump Relay     GPIO27

  Features:
  - Monitor five environmental measurements
  - Display measurements and output states on OLED
  - Send sensor data to Flask via HTTP POST
  - Switch AUTO / MANUAL modes via Flask
  - Protect pump with duration and cooldown limits

  Note: MANUAL pump control is a one-shot command,
  not a continuously latched output.

  v1.1.0 (multi-device):
  - Each board has its own DEVICE_ID / DEVICE_KEY (secrets.h)
  - POST {SERVER_BASE_URL}/api/v1/node/{DEVICE_ID}/telemetry
  - GET  {SERVER_BASE_URL}/api/v1/node/{DEVICE_ID}/control
  - Every request sends header X-Device-Key
  - Sensor reading, AUTO control and pump safety logic unchanged
*/

// ==================== Libraries ====================

#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <Wire.h>
#include <SeeedOLED.h>
#include <Preferences.h>
#include "secrets.h"

// ==================== GPIO ====================

// Sensors
const int DHTPIN = 15;
const int LIGHTPIN = 34;
const int SOILPIN = 35;
const int TDSPIN = 32;

// Outputs
const int LEDPIN = 25;
const int FANPIN = 26;
const int PUMPPIN = 27;

// Relay trigger levels, tested on current modules
const int RELAY_ON = HIGH;
const int RELAY_OFF = LOW;

DHT dht(DHTPIN, DHT22);

// ==================== Settings ====================

const char *FIRMWARE_VERSION = "1.1.0";

// Built once in setup() from secrets.h
String telemetryUrl;
String controlUrl;

const unsigned long SENSOR_INTERVAL = 2000;
const unsigned long CONTROL_INTERVAL = 1000;
const unsigned long WIFI_RETRY_INTERVAL = 10000;
const unsigned long CONTROL_TIMEOUT = 15000;

// The following values are defaults; Flask may update them.
// Pump duration/cooldown/cycles always obey hard safety boundaries.
const unsigned long PUMP_STARTUP_DELAY = 10000;
const int DRY_CONFIRM_COUNT = 3;
const unsigned long HARD_MAX_PUMP_DURATION = 2000;
const unsigned long HARD_MIN_PUMP_COOLDOWN = 60000;
const int HARD_MAX_PUMP_CYCLES = 3;

struct AutoSettings {
  int lightOn;
  int lightOff;
  float fanOn;
  float fanOff;
  int soilDry;
  unsigned long pumpDuration;
  unsigned long pumpCooldown;
  int maxPumpCycles;
};

AutoSettings autoSettings = {500, 600, 30.0f, 28.0f, 500, 2000, 60000, 3};
Preferences preferences;

bool validSettings(const AutoSettings &s) {
  return s.lightOn >= 0 && s.lightOn < s.lightOff && s.lightOff <= 4095 &&
         isfinite(s.fanOn) && isfinite(s.fanOff) &&
         s.fanOff >= -40 && s.fanOn <= 80 && s.fanOff < s.fanOn &&
         s.soilDry >= 0 && s.soilDry <= 4095 &&
         s.pumpDuration >= 1000 && s.pumpDuration <= HARD_MAX_PUMP_DURATION &&
         s.pumpCooldown >= HARD_MIN_PUMP_COOLDOWN && s.pumpCooldown <= 3600000 &&
         s.maxPumpCycles >= 1 && s.maxPumpCycles <= HARD_MAX_PUMP_CYCLES;
}

void loadAutoSettings() {
  preferences.begin("fg-control", true);
  AutoSettings incoming = autoSettings;
  incoming.lightOn = preferences.getInt("lon", incoming.lightOn);
  incoming.lightOff = preferences.getInt("loff", incoming.lightOff);
  incoming.fanOn = preferences.getFloat("fon", incoming.fanOn);
  incoming.fanOff = preferences.getFloat("foff", incoming.fanOff);
  incoming.soilDry = preferences.getInt("soil", incoming.soilDry);
  incoming.pumpDuration = preferences.getULong("pdur", incoming.pumpDuration);
  incoming.pumpCooldown = preferences.getULong("pcool", incoming.pumpCooldown);
  incoming.maxPumpCycles = preferences.getInt("pmax", incoming.maxPumpCycles);
  preferences.end();
  if (validSettings(incoming)) autoSettings = incoming;
}

void saveAutoSettings() {
  preferences.begin("fg-control", false);
  preferences.putInt("lon", autoSettings.lightOn);
  preferences.putInt("loff", autoSettings.lightOff);
  preferences.putFloat("fon", autoSettings.fanOn);
  preferences.putFloat("foff", autoSettings.fanOff);
  preferences.putInt("soil", autoSettings.soilDry);
  preferences.putULong("pdur", autoSettings.pumpDuration);
  preferences.putULong("pcool", autoSettings.pumpCooldown);
  preferences.putInt("pmax", autoSettings.maxPumpCycles);
  preferences.end();
}

bool sameSettings(const AutoSettings &a, const AutoSettings &b) {
  return a.lightOn == b.lightOn && a.lightOff == b.lightOff &&
         a.fanOn == b.fanOn && a.fanOff == b.fanOff &&
         a.soilDry == b.soilDry &&
         a.pumpDuration == b.pumpDuration &&
         a.pumpCooldown == b.pumpCooldown &&
         a.maxPumpCycles == b.maxPumpCycles;
}

// TDS uses an assumed water temperature until calibrated
const float WATER_TEMP = 25.0;

// ==================== Variables ====================

// Sensor readings
float temperature = NAN;
float humidity = NAN;
int lightRaw = 0;
int soilRaw = 0;
int tdsRaw = 0;
float tdsVoltage = 0;
float tdsPPM = 0;
bool sensorValid = false;

// Outputs
bool ledState = false;
bool fanState = false;
bool pumpState = false;

// Mode and manual settings
bool manualMode = false;
bool manualLed = false;
bool manualFan = false;

// Timing
unsigned long lastSensor = 0;
unsigned long lastControl = 0;
unsigned long lastWiFiRetry = 0;
unsigned long lastControlSuccess = 0;

// Pump bookkeeping
unsigned long pumpStartTime = 0;
unsigned long pumpStopTime = 0;
bool pumpHasStopped = false;
int pumpCycles = 0;
int dryCount = 0;

// Prevent replay of older manual pump requests
unsigned long lastPumpRequestId = 0;
bool pumpRequestSynced = false;

// ==================== Output Control ====================

void setLED(bool state) {
  ledState = state;
  digitalWrite(LEDPIN, state ? HIGH : LOW);
}

void setFan(bool state) {
  fanState = state;
  digitalWrite(FANPIN, state ? RELAY_ON : RELAY_OFF);
}

void stopPump() {
  digitalWrite(PUMPPIN, RELAY_OFF);

  pumpState = false;
  pumpStopTime = millis();
  pumpHasStopped = true;

  Serial.println("Pump OFF");
}

void startPump() {
  if (pumpState ||
      pumpCycles >= autoSettings.maxPumpCycles ||
      millis() < PUMP_STARTUP_DELAY) {
    return;
  }

  if (pumpHasStopped &&
      millis() - pumpStopTime < autoSettings.pumpCooldown) {
    return;
  }

  pumpState = true;
  pumpStartTime = millis();
  ++pumpCycles;
  dryCount = 0;

  digitalWrite(PUMPPIN, RELAY_ON);
  Serial.println("Pump ON (time limited)");
}

void updatePumpTimer() {
  if (pumpState &&
      millis() - pumpStartTime >= autoSettings.pumpDuration) {
    stopPump();
  }
}

// ==================== Wi-Fi ====================

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    return;
  }

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  lastWiFiRetry = millis();

  Serial.println("WiFi connecting...");
}

void maintainWiFi() {
  if (WiFi.status() != WL_CONNECTED &&
      millis() - lastWiFiRetry >= WIFI_RETRY_INTERVAL) {
    connectWiFi();
  }
}

// ==================== OLED ====================

void initOLED() {
  Wire.begin(21, 22);

  SeeedOled.init();
  SeeedOled.deactivateScroll();
  SeeedOled.setPageMode();

  SeeedOled.clearDisplay();
  SeeedOled.setTextXY(0, 0);
  SeeedOled.putString("FernGuard Pro");
}

void updateOLED() {
  char line[17];

  SeeedOled.clearDisplay();

  // Mode
  SeeedOled.setTextXY(0, 0);
  SeeedOled.putString(
    manualMode ? "FernGuard MANUAL" : "FernGuard AUTO"
  );

  // Temperature and humidity
  if (sensorValid) {
    snprintf(line, sizeof(line), "Temp: %.1f C", temperature);
    SeeedOled.setTextXY(1, 0);
    SeeedOled.putString(line);

    snprintf(line, sizeof(line), "Hum : %.1f %%", humidity);
    SeeedOled.setTextXY(2, 0);
    SeeedOled.putString(line);
  } else {
    SeeedOled.setTextXY(1, 0);
    SeeedOled.putString("DHT ERROR");
  }

  // Light
  snprintf(line, sizeof(line), "Light: %d", lightRaw);
  SeeedOled.setTextXY(3, 0);
  SeeedOled.putString(line);

  // Soil
  snprintf(line, sizeof(line), "Soil : %d", soilRaw);
  SeeedOled.setTextXY(4, 0);
  SeeedOled.putString(line);

  // TDS estimate
  snprintf(line, sizeof(line), "TDS~ : %.0f ppm", tdsPPM);
  SeeedOled.setTextXY(5, 0);
  SeeedOled.putString(line);

  // Output states
  snprintf(line, sizeof(line), "L:%d F:%d P:%d",
           ledState, fanState, pumpState);
  SeeedOled.setTextXY(6, 0);
  SeeedOled.putString(line);

  // Device ID and Wi-Fi (several boards may be on site)
  snprintf(line, sizeof(line), "%.8s %s", DEVICE_ID,
           WiFi.status() == WL_CONNECTED ? "WiFi OK" : "OFFLINE");
  SeeedOled.setTextXY(7, 0);
  SeeedOled.putString(line);
}

// ==================== TDS ====================

void readTDS() {
  const int n = 15;
  unsigned long rawSum = 0;
  unsigned long mvSum = 0;

  for (int i = 0; i < n; i++) {
    rawSum += analogRead(TDSPIN);
    mvSum += analogReadMilliVolts(TDSPIN);
    delay(10);
  }

  tdsRaw = rawSum / n;
  tdsVoltage = (mvSum / (float)n) / 1000.0;

  // DFRobot estimate, compensated using assumed water temperature
  float v = tdsVoltage / (1.0 + 0.02 * (WATER_TEMP - 25.0));

  tdsPPM = max(
    0.0f,
    (133.42f * v * v * v - 255.86f * v * v + 857.39f * v) * 0.5f
  );
}

// ==================== Sensor Reading ====================

void readSensors() {
  humidity = dht.readHumidity();
  temperature = dht.readTemperature();

  lightRaw = analogRead(LIGHTPIN);
  soilRaw = analogRead(SOILPIN);

  readTDS();

  sensorValid = isfinite(temperature) && isfinite(humidity);
}

// ==================== AUTO Mode ====================

void controlAuto() {
  // LED light control
  if (!ledState && lightRaw < autoSettings.lightOn) {
    setLED(true);
  } else if (ledState && lightRaw > autoSettings.lightOff) {
    setLED(false);
  }

  // Fan temperature control
  if (!sensorValid) {
    setFan(false);
  } else if (!fanState && temperature >= autoSettings.fanOn) {
    setFan(true);
  } else if (fanState && temperature <= autoSettings.fanOff) {
    setFan(false);
  }

  // Pump control: startup guard, cooldown, dry confirmation
  if (pumpState) {
    return;
  }

  if (!sensorValid ||
      millis() < PUMP_STARTUP_DELAY ||
      pumpCycles >= autoSettings.maxPumpCycles ||
      (pumpHasStopped && millis() - pumpStopTime < autoSettings.pumpCooldown)) {
    dryCount = 0;
    return;
  }

  if (soilRaw < autoSettings.soilDry) {
    ++dryCount;
  } else {
    dryCount = 0;
  }

  if (dryCount >= DRY_CONFIRM_COUNT) {
    startPump();
  }
}

// ==================== MANUAL Mode ====================

void applyManual() {
  setLED(manualLed);
  setFan(manualFan);
  dryCount = 0;
}

// ==================== Flask Control Polling ====================

/*
  Flask returns: MODE,LED,FAN,PUMP_REQUEST_ID
  Example: MANUAL,1,0,2,500,600,30,28,500,2000,60000,3
  Simple text protocol avoids adding a JSON parser library.
*/

void pollControl() {
  if (WiFi.status() != WL_CONNECTED || pumpState) {
    return;
  }

  HTTPClient http;
  http.setTimeout(400);

  if (!http.begin(controlUrl)) {
    return;
  }

  http.addHeader("X-Device-Key", DEVICE_KEY);

  int code = http.GET();
  String payload = (code == 200) ? http.getString() : "";
  http.end();

  payload.trim();

  if (code != 200) {
    if (code == 401) {
      Serial.println("Control poll rejected (401): check DEVICE_ID / DEVICE_KEY");
    }
    return;
  }

  char mode[12] = {0};
  int led = 0;
  int fan = 0;
  unsigned long requestId = 0;
  AutoSettings incoming = autoSettings;

  int parsed = sscanf(payload.c_str(),
                      "%11[^,],%d,%d,%lu,%d,%d,%f,%f,%d,%lu,%lu,%d",
                      mode, &led, &fan, &requestId,
                      &incoming.lightOn, &incoming.lightOff,
                      &incoming.fanOn, &incoming.fanOff,
                      &incoming.soilDry, &incoming.pumpDuration,
                      &incoming.pumpCooldown, &incoming.maxPumpCycles);

  if (parsed != 12 || !validSettings(incoming) ||
      (strcmp(mode, "AUTO") != 0 && strcmp(mode, "MANUAL") != 0) ||
      (led != 0 && led != 1) || (fan != 0 && fan != 1)) {
    Serial.println("Invalid Flask control/settings response");
    return;
  }

  // Save to ESP32 flash only when changed, avoiding repeated writes.
  if (!sameSettings(autoSettings, incoming)) {
    autoSettings = incoming;
    saveAutoSettings();
    Serial.println("AUTO settings updated and saved");
  }

  lastControlSuccess = millis();

  bool incomingManual = strcmp(mode, "MANUAL") == 0;

  if (incomingManual != manualMode) {
    manualMode = incomingManual;
    dryCount = 0;

    // Switch off fixed outputs before applying the new mode
    setLED(false);
    setFan(false);

    Serial.println(manualMode ? "MODE: MANUAL" : "MODE: AUTO");
  }

  manualLed = (led != 0);
  manualFan = (fan != 0);

  // Synchronize request ID on first successful poll after boot
  if (!pumpRequestSynced) {
    lastPumpRequestId = requestId;
    pumpRequestSynced = true;
  }

  if (manualMode) {
    applyManual();

    if (requestId > lastPumpRequestId) {
      // Consume request even if pump cooldown prevents starting
      lastPumpRequestId = requestId;
      startPump();
    }
  } else {
    // Ignore pump requests received while in AUTO mode
    lastPumpRequestId = requestId;
  }
}

// ==================== Offline Fallback ====================

void enforceOfflineFallback() {
  if (manualMode &&
      millis() - lastControlSuccess >= CONTROL_TIMEOUT) {
    manualMode = false;
    dryCount = 0;

    setLED(false);
    setFan(false);

    Serial.println("CONTROL OFFLINE: fallback AUTO");
  }
}

// ==================== HTTP POST ====================

void postData() {
  if (WiFi.status() != WL_CONNECTED || pumpState || !sensorValid) {
    return;
  }

  String json = "{";

  json += "\"temperature\":" + String(temperature, 2) + ",";
  json += "\"humidity\":" + String(humidity, 2) + ",";
  json += "\"light_raw\":" + String(lightRaw) + ",";
  json += "\"soil_raw\":" + String(soilRaw) + ",";
  json += "\"tds_raw\":" + String(tdsRaw) + ",";
  json += "\"tds_voltage\":" + String(tdsVoltage, 3) + ",";
  json += "\"tds_ppm\":" + String(tdsPPM, 2) + ",";
  json += "\"led_state\":" + String(ledState ? "true" : "false") + ",";
  json += "\"fan_state\":" + String(fanState ? "true" : "false") + ",";
  json += "\"pump_state\":" + String(pumpState ? "true" : "false") + ",";
  json += "\"control_mode\":\"" + String(manualMode ? "MANUAL" : "AUTO") + "\",";
  json += "\"pump_cycles\":" + String(pumpCycles) + ",";
  json += "\"fw\":\"" + String(FIRMWARE_VERSION) + "\",";
  json += "\"uptime_s\":" + String(millis() / 1000) + ",";
  json += "\"rssi\":" + String(WiFi.RSSI());
  json += "}";

  HTTPClient http;
  http.setTimeout(500);

  if (!http.begin(telemetryUrl)) {
    return;
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Device-Key", DEVICE_KEY);

  int code = http.POST(json);
  Serial.printf("HTTP POST: %d\n", code);
  if (code == 401) {
    Serial.println("Telemetry rejected (401): check DEVICE_ID / DEVICE_KEY");
  }
  http.end();
}

// ==================== Setup ====================

void setup() {
  Serial.begin(115200);

  // Initialize output pins in OFF state
  digitalWrite(LEDPIN, LOW);
  digitalWrite(FANPIN, RELAY_OFF);
  digitalWrite(PUMPPIN, RELAY_OFF);

  pinMode(LEDPIN, OUTPUT);
  pinMode(FANPIN, OUTPUT);
  pinMode(PUMPPIN, OUTPUT);

  // Build per-device endpoints from secrets.h
  String base = String(SERVER_BASE_URL);
  while (base.endsWith("/")) {
    base.remove(base.length() - 1);
  }
  telemetryUrl = base + "/api/v1/node/" + DEVICE_ID + "/telemetry";
  controlUrl = base + "/api/v1/node/" + DEVICE_ID + "/control";
  Serial.println("Device: " + String(DEVICE_ID) + " -> " + base);

  // Load last valid automatic control settings from ESP32 flash
  loadAutoSettings();

  // Initialize sensors
  dht.begin();
  analogReadResolution(12);

  pinMode(LIGHTPIN, INPUT);
  pinMode(SOILPIN, INPUT);
  pinMode(TDSPIN, INPUT);
  analogSetPinAttenuation(TDSPIN, ADC_11db);

  // OLED and Wi-Fi
  initOLED();
  WiFi.mode(WIFI_STA);
  connectWiFi();

  Serial.printf("FernGuard Pro %s AUTO/MANUAL ready\n", FIRMWARE_VERSION);
}

// ==================== Loop ====================

void loop() {
  // Keep pump safety timer and network maintenance running
  updatePumpTimer();
  maintainWiFi();
  enforceOfflineFallback();

  unsigned long now = millis();

  // Poll Flask for mode and manual commands once per second
  if (now - lastControl >= CONTROL_INTERVAL) {
    lastControl = now;
    pollControl();

    // Recheck pump immediately after blocking network operation
    updatePumpTimer();
  }

  now = millis();

  if (now - lastSensor < SENSOR_INTERVAL) {
    return;
  }

  lastSensor = now;

  // Read sensors and apply selected control mode
  readSensors();

  if (manualMode) {
    applyManual();
  } else {
    controlAuto();
  }

  // Display and print current readings
  updateOLED();

  Serial.printf(
    "MODE:%s T:%.1f H:%.1f Light:%d Soil:%d TDS~:%.1f L:%d F:%d P:%d Cycle:%d\n",
    manualMode ? "MANUAL" : "AUTO",
    temperature, humidity, lightRaw, soilRaw, tdsPPM,
    ledState, fanState, pumpState, pumpCycles
  );

  // Send latest data to Flask
  postData();
}
