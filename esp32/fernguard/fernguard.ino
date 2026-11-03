
/*
  FernGuard Pro
  ESP32 Plant Monitoring System

  DHT22       GPIO15
  Grove Light GPIO34
  Keyes Soil  GPIO35
  Gravity TDS GPIO32

  Seeed OLED
  SDA GPIO21
  SCL GPIO22

  Sends sensor data to Flask every 2 seconds.
*/

#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <Wire.h>
#include <SeeedOLED.h>
#include "secrets.h"

// ==================== Pins ====================

const int DHTPIN = 15;
const int LIGHTPIN = 34;
const int SOILPIN = 35;
const int TDSPIN = 32;

DHT dht(DHTPIN, DHT22);

// ==================== Settings ====================

const unsigned long SENSOR_INTERVAL = 2000;

// TDS temperature assumption (not air temperature)
const float WATER_TEMP = 25.0;

// ==================== Wi-Fi ====================

void connectWiFi() {

  if (WiFi.status() == WL_CONNECTED) return;

  Serial.print("Connecting to Wi-Fi");
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  unsigned long start = millis();

  while (WiFi.status() != WL_CONNECTED &&
         millis() - start < 10000) {

    delay(500);
    Serial.print(".");
  }

  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("ESP32 IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("Wi-Fi unavailable; will retry.");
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
  SeeedOled.putString("Starting...");
}

void updateOLED(float temperature, float humidity,
                int lightRaw, int soilRaw,
                float tdsPPM) {

  char line[17];

  SeeedOled.clearDisplay();

  SeeedOled.setTextXY(0, 0);
  SeeedOled.putString("FernGuard Pro");

  snprintf(line, sizeof(line),
           "Temp: %.1f C", temperature);
  SeeedOled.setTextXY(2, 0);
  SeeedOled.putString(line);

  snprintf(line, sizeof(line),
           "Hum : %.1f %%", humidity);
  SeeedOled.setTextXY(3, 0);
  SeeedOled.putString(line);

  snprintf(line, sizeof(line),
           "Light: %d", lightRaw);
  SeeedOled.setTextXY(4, 0);
  SeeedOled.putString(line);

  snprintf(line, sizeof(line),
           "Soil : %d", soilRaw);
  SeeedOled.setTextXY(5, 0);
  SeeedOled.putString(line);

  snprintf(line, sizeof(line),
           "TDS~ : %.0f ppm", tdsPPM);
  SeeedOled.setTextXY(6, 0);
  SeeedOled.putString(line);

  SeeedOled.setTextXY(7, 0);

  if (WiFi.status() == WL_CONNECTED) {
    SeeedOled.putString("WiFi: Connected");
  } else {
    SeeedOled.putString("WiFi: Offline");
  }
}

// ==================== TDS ====================

// Read multiple ADC samples and average them
void readTDS(int &tdsRaw,
             float &tdsVoltage,
             float &tdsPPM) {

  const int SAMPLES = 15;

  unsigned long rawSum = 0;
  unsigned long voltageSum = 0;

  for (int i = 0; i < SAMPLES; i++) {

    rawSum += analogRead(TDSPIN);
    voltageSum += analogReadMilliVolts(TDSPIN);

    delay(10);
  }

  tdsRaw = rawSum / SAMPLES;

  // Convert millivolts to volts
  tdsVoltage =
    (voltageSum / (float)SAMPLES) / 1000.0;

  // Temperature compensation (assumed water temperature)
  float compensationCoefficient =
    1.0 + 0.02 * (WATER_TEMP - 25.0);

  float compensationVoltage =
    tdsVoltage / compensationCoefficient;

  // DFRobot approximate TDS conversion
  float v = compensationVoltage;

  tdsPPM =
    (133.42 * v * v * v
     - 255.86 * v * v
     + 857.39 * v) * 0.5;

  if (tdsPPM < 0) tdsPPM = 0;
}

// ==================== HTTP POST ====================

void sendSensorData(float temperature, float humidity,
                    int lightRaw, int soilRaw,
                    int tdsRaw, float tdsVoltage,
                    float tdsPPM) {

  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
    if (WiFi.status() != WL_CONNECTED) return;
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
          String(tdsPPM, 2);

  json += "}";

  HTTPClient http;

  http.setTimeout(1500);
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");

  int status = http.POST(json);

  Serial.print("HTTP POST status: ");
  Serial.println(status);

  http.end();
}

// ==================== Setup ====================

void setup() {

  Serial.begin(115200);
  delay(1000);

  Serial.println("========== FernGuard Pro ==========");

  dht.begin();

  analogReadResolution(12);

  pinMode(LIGHTPIN, INPUT);
  pinMode(SOILPIN, INPUT);
  pinMode(TDSPIN, INPUT);

  // TDS ADC attenuation
  analogSetPinAttenuation(TDSPIN, ADC_11db);

  initOLED();

  WiFi.mode(WIFI_STA);
  connectWiFi();

  Serial.println("System initialized.");
  Serial.println("===================================");
}

// ==================== Loop ====================

void loop() {

  static unsigned long lastRead = 0;

  if (millis() - lastRead < SENSOR_INTERVAL) return;

  lastRead = millis();

  // Read DHT22
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  // Read analog sensors
  int lightRaw = analogRead(LIGHTPIN);
  int soilRaw = analogRead(SOILPIN);

  // Read TDS
  int tdsRaw = 0;
  float tdsVoltage = 0;
  float tdsPPM = 0;

  readTDS(tdsRaw, tdsVoltage, tdsPPM);

  if (isnan(humidity) || isnan(temperature)) {
    Serial.println("DHT22 read failed");
    return;
  }

  // Serial Monitor
  Serial.println("========== FernGuard Pro ==========");

  Serial.printf("Temperature : %.2f C\n", temperature);
  Serial.printf("Humidity    : %.2f %%\n", humidity);
  Serial.printf("Light (raw) : %d\n", lightRaw);
  Serial.printf("Soil (raw)  : %d\n", soilRaw);
  Serial.printf("TDS (raw)   : %d\n", tdsRaw);
  Serial.printf("TDS Voltage : %.3f V\n", tdsVoltage);
  Serial.printf("TDS (est.)  : %.2f ppm\n", tdsPPM);

  // Update OLED
  updateOLED(
    temperature,
    humidity,
    lightRaw,
    soilRaw,
    tdsPPM
  );

  // Send HTTP POST
  sendSensorData(
    temperature,
    humidity,
    lightRaw,
    soilRaw,
    tdsRaw,
    tdsVoltage,
    tdsPPM
  );
}
