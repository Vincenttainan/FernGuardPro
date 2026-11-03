
/*
  =================================================
  FernGuard Pro - Automatic Control System
  =================================================

  Sensors:
  DHT22          GPIO15
  Grove Light    GPIO34
  Keyes Moisture GPIO35
  Gravity TDS    GPIO32

  OLED:
  SDA GPIO21
  SCL GPIO22

  Outputs:
  LED            GPIO25
  Fan Relay      GPIO26
  Pump Relay     GPIO27

  Functions:
  - Sensor monitoring
  - OLED display
  - Wi-Fi / HTTP POST
  - Automatic lighting
  - Automatic fan control
  - Automatic watering
*/

// ==================== Libraries ====================

#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <Wire.h>
#include <SeeedOLED.h>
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

// Relay trigger
const int RELAY_ON = HIGH;
const int RELAY_OFF = LOW;

// DHT22
DHT dht(DHTPIN, DHT22);

// ==================== Settings ====================

// Sensor interval
const unsigned long SENSOR_INTERVAL = 2000;

// Wi-Fi retry interval
const unsigned long WIFI_RETRY_INTERVAL = 10000;

// Light thresholds
const int LIGHT_ON_THRESHOLD = 500;
const int LIGHT_OFF_THRESHOLD = 600;

// Fan thresholds
const float FAN_ON_TEMP = 30.0;
const float FAN_OFF_TEMP = 28.0;

// Soil threshold
const int SOIL_DRY_THRESHOLD = 500;

// Pump protection
const unsigned long PUMP_DURATION = 2000;
const unsigned long PUMP_COOLDOWN = 60000;
const unsigned long PUMP_STARTUP_DELAY = 10000;

const int DRY_CONFIRM_COUNT = 3;
const int MAX_PUMP_CYCLES = 3;

// TDS water temperature assumption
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

// Output states
bool ledState = false;
bool fanState = false;
bool pumpState = false;

// Sensor validity
bool sensorValid = false;

// Pump protection variables
int dryCount = 0;
int pumpCycles = 0;

unsigned long pumpStartTime = 0;
unsigned long pumpStopTime = 0;

bool pumpHasStopped = false;

// Timers
unsigned long lastRead = 0;
unsigned long lastWiFiRetry = 0;

// ==================== Wi-Fi ====================

void connectWiFi() {

  if (WiFi.status() == WL_CONNECTED) return;

  Serial.println("Connecting to Wi-Fi...");

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  lastWiFiRetry = millis();
}

void maintainWiFi() {

  if (WiFi.status() == WL_CONNECTED) return;

  if (millis() - lastWiFiRetry >=
      WIFI_RETRY_INTERVAL) {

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

  SeeedOled.setTextXY(2, 0);
  SeeedOled.putString("AUTO Starting");
}

void updateOLED() {

  char line[17];

  SeeedOled.clearDisplay();

  // Title
  SeeedOled.setTextXY(0, 0);
  SeeedOled.putString("FernGuard Pro");

  // Temperature
  snprintf(line, sizeof(line),
           "Temp: %.1f C", temperature);

  SeeedOled.setTextXY(1, 0);
  SeeedOled.putString(line);

  // Humidity
  snprintf(line, sizeof(line),
           "Hum : %.1f %%", humidity);

  SeeedOled.setTextXY(2, 0);
  SeeedOled.putString(line);

  // Light
  snprintf(line, sizeof(line),
           "Light: %d", lightRaw);

  SeeedOled.setTextXY(3, 0);
  SeeedOled.putString(line);

  // Soil
  snprintf(line, sizeof(line),
           "Soil : %d", soilRaw);

  SeeedOled.setTextXY(4, 0);
  SeeedOled.putString(line);

  // TDS
  snprintf(line, sizeof(line),
           "TDS~ : %.0f ppm", tdsPPM);

  SeeedOled.setTextXY(5, 0);
  SeeedOled.putString(line);

  // Output states
  snprintf(line, sizeof(line),
           "L:%d F:%d P:%d",
           ledState,
           fanState,
           pumpState);

  SeeedOled.setTextXY(6, 0);
  SeeedOled.putString(line);

  // Wi-Fi status
  SeeedOled.setTextXY(7, 0);

  if (WiFi.status() == WL_CONNECTED) {
    SeeedOled.putString("WiFi: Connected");
  } else {
    SeeedOled.putString("WiFi: Offline");
  }
}

// ==================== TDS ====================

void readTDS() {

  const int SAMPLES = 15;

  unsigned long rawSum = 0;
  unsigned long voltageSum = 0;

  for (int i = 0; i < SAMPLES; i++) {

    rawSum += analogRead(TDSPIN);
    voltageSum += analogReadMilliVolts(TDSPIN);

    delay(10);
  }

  tdsRaw = rawSum / SAMPLES;

  tdsVoltage =
    (voltageSum / (float)SAMPLES) / 1000.0;

  float coefficient =
    1.0 + 0.02 * (WATER_TEMP - 25.0);

  float v = tdsVoltage / coefficient;

  tdsPPM =
    (133.42 * v * v * v
     - 255.86 * v * v
     + 857.39 * v) * 0.5;

  if (tdsPPM < 0) {
    tdsPPM = 0;
  }
}

// ==================== Read Sensors ====================

void readSensors() {

  humidity = dht.readHumidity();
  temperature = dht.readTemperature();

  lightRaw = analogRead(LIGHTPIN);
  soilRaw = analogRead(SOILPIN);

  readTDS();

  sensorValid =
    !isnan(temperature) &&
    !isnan(humidity);

  if (!sensorValid) {
    Serial.println("DHT22 read failed");
  }
}

// ==================== LED Control ====================

void controlLED() {

  if (!ledState &&
      lightRaw < LIGHT_ON_THRESHOLD) {

    ledState = true;
  }

  else if (ledState &&
           lightRaw > LIGHT_OFF_THRESHOLD) {

    ledState = false;
  }

  digitalWrite(
    LEDPIN,
    ledState ? HIGH : LOW
  );
}

// ==================== Fan Control ====================

void controlFan() {

  if (!sensorValid) {
    fanState = false;
  }

  else if (!fanState &&
           temperature >= FAN_ON_TEMP) {

    fanState = true;
  }

  else if (fanState &&
           temperature <= FAN_OFF_TEMP) {

    fanState = false;
  }

  digitalWrite(
    FANPIN,
    fanState ? RELAY_ON : RELAY_OFF
  );
}

// ==================== Pump Control ====================

void stopPump() {

  digitalWrite(PUMPPIN, RELAY_OFF);

  pumpState = false;
  pumpStopTime = millis();
  pumpHasStopped = true;

  Serial.println("Pump OFF");
}

void startPump() {

  if (pumpState) return;

  pumpState = true;
  pumpStartTime = millis();

  pumpCycles++;
  dryCount = 0;

  digitalWrite(PUMPPIN, RELAY_ON);

  Serial.println("Pump ON");
}

// Called every loop to enforce time limit
void updatePumpTimer() {

  if (!pumpState) return;

  if (millis() - pumpStartTime >=
      PUMP_DURATION) {

    stopPump();
  }
}

// Called after each new sensor reading
void controlPump() {

  // Do not start while pump is running
  if (pumpState) return;

  // Sensor validation
  if (!sensorValid) {
    dryCount = 0;
    return;
  }

  // Startup protection
  if (millis() < PUMP_STARTUP_DELAY) {
    dryCount = 0;
    return;
  }

  // Maximum watering cycles per boot
  if (pumpCycles >= MAX_PUMP_CYCLES) {
    return;
  }

  // Cooling period after previous watering
  if (pumpHasStopped &&
      millis() - pumpStopTime < PUMP_COOLDOWN) {
    dryCount = 0;
    return;
  }

  // Dry soil confirmation
  if (soilRaw < SOIL_DRY_THRESHOLD) {

    if (dryCount < DRY_CONFIRM_COUNT) {
      dryCount++;
    }

  } else {
    dryCount = 0;
  }

  // Start pump after 3 dry readings
  if (dryCount >= DRY_CONFIRM_COUNT) {

    startPump();
  }
}

// ==================== Serial Monitor ====================

void printSensorData() {

  Serial.println();
  Serial.println("========== FernGuard Pro ==========");

  Serial.printf("Temperature : %.2f C\n", temperature);
  Serial.printf("Humidity    : %.2f %%\n", humidity);

  Serial.printf("Light (raw) : %d\n", lightRaw);
  Serial.printf("Soil (raw)  : %d\n", soilRaw);

  Serial.printf("TDS (raw)   : %d\n", tdsRaw);
  Serial.printf("TDS Voltage : %.3f V\n", tdsVoltage);
  Serial.printf("TDS (est.)  : %.2f ppm\n", tdsPPM);

  Serial.println("---------- AUTO Mode ----------");

  Serial.printf("LED  : %s\n",
                ledState ? "ON" : "OFF");

  Serial.printf("Fan  : %s\n",
                fanState ? "ON" : "OFF");

  Serial.printf("Pump : %s\n",
                pumpState ? "ON" : "OFF");

  Serial.printf("Pump cycles: %d/%d\n",
                pumpCycles,
                MAX_PUMP_CYCLES);

  Serial.println("=================================");
}

// ==================== HTTP POST ====================

void sendSensorData() {

  if (WiFi.status() != WL_CONNECTED) {
    return;
  }

  // Do not perform network operations while
  // the pump is running.
  if (pumpState) {
    return;
  }

  // Skip invalid DHT22 readings
  if (!sensorValid) {
    return;
  }

  String json = "{";

  json += "\"temperature\":" +
          String(temperature, 2) + ",";

  json += "\"humidity\":" +
          String(humidity, 2) + ",";

  json += "\"light_raw\":" +
          String(lightRaw) + ",";

  json += "\"soil_raw\":" +
          String(soilRaw) + ",";

  json += "\"tds_raw\":" +
          String(tdsRaw) + ",";

  json += "\"tds_voltage\":" +
          String(tdsVoltage, 3) + ",";

  json += "\"tds_ppm\":" +
          String(tdsPPM, 2) + ",";

  json += "\"led_state\":" +
          String(ledState ? "true" : "false") + ",";

  json += "\"fan_state\":" +
          String(fanState ? "true" : "false") + ",";

  json += "\"pump_state\":" +
          String(pumpState ? "true" : "false");

  json += "}";

  HTTPClient http;

  http.setTimeout(500);

  http.begin(SERVER_URL);

  http.addHeader(
    "Content-Type",
    "application/json"
  );

  int status = http.POST(json);

  Serial.print("HTTP POST status: ");
  Serial.println(status);

  http.end();
}

// ==================== Setup ====================

void setup() {

  Serial.begin(115200);

  // Initialize outputs to OFF
  digitalWrite(LEDPIN, LOW);
  digitalWrite(FANPIN, RELAY_OFF);
  digitalWrite(PUMPPIN, RELAY_OFF);

  pinMode(LEDPIN, OUTPUT);
  pinMode(FANPIN, OUTPUT);
  pinMode(PUMPPIN, OUTPUT);

  // Initialize sensors
  dht.begin();

  analogReadResolution(12);

  pinMode(LIGHTPIN, INPUT);
  pinMode(SOILPIN, INPUT);
  pinMode(TDSPIN, INPUT);

  analogSetPinAttenuation(
    TDSPIN,
    ADC_11db
  );

  // Initialize OLED
  initOLED();

  // Initialize Wi-Fi
  WiFi.mode(WIFI_STA);
  connectWiFi();

  Serial.println("FernGuard Pro AUTO Mode Started");
}

// ==================== Loop ====================

void loop() {

  // Pump timer has priority
  updatePumpTimer();

  // Wi-Fi maintenance
  maintainWiFi();

  unsigned long now = millis();

  if (now - lastRead < SENSOR_INTERVAL) {
    return;
  }

  lastRead = now;

  // Read all sensors
  readSensors();

  // Automatic control
  controlLED();
  controlFan();
  controlPump();

  // OLED display
  updateOLED();

  // Serial Monitor
  printSensorData();

  // Send data to Flask
  sendSensorData();
}
