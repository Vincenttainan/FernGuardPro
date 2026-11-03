
/*
  FernGuard Pro
  ESP32 Smart Plant Monitoring System

  Sensors:
  - DHT22          GPIO15
  - Grove Light    GPIO34
  - Keyes Moisture GPIO35

  OLED:
  - SDA            GPIO21
  - SCL            GPIO22

  Features:
  - Read temperature and humidity
  - Read light and soil moisture (raw ADC)
  - Display sensor data on Seeed OLED
  - Connect to Wi-Fi
  - Send JSON data to Flask every 2 seconds
*/

#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <Wire.h>
#include <SeeedOLED.h>
#include "secrets.h"

// ==================== Sensors ====================

const int DHTPIN = 15;
const int LIGHTPIN = 34;
const int SOILPIN = 35;

DHT dht(DHTPIN, DHT22);

// ==================== Settings ====================

const unsigned long SENSOR_INTERVAL = 2000;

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
                int lightRaw, int soilRaw) {

  char line[17];

  SeeedOled.clearDisplay();

  // Title
  SeeedOled.setTextXY(0, 0);
  SeeedOled.putString("FernGuard Pro");

  // Temperature
  snprintf(line, sizeof(line),
           "Temp: %.1f C", temperature);

  SeeedOled.setTextXY(2, 0);
  SeeedOled.putString(line);

  // Humidity
  snprintf(line, sizeof(line),
           "Hum : %.1f %%", humidity);

  SeeedOled.setTextXY(3, 0);
  SeeedOled.putString(line);

  // Light
  snprintf(line, sizeof(line),
           "Light: %d", lightRaw);

  SeeedOled.setTextXY(4, 0);
  SeeedOled.putString(line);

  // Soil
  snprintf(line, sizeof(line),
           "Soil : %d", soilRaw);

  SeeedOled.setTextXY(5, 0);
  SeeedOled.putString(line);

  // Wi-Fi status
  SeeedOled.setTextXY(7, 0);

  if (WiFi.status() == WL_CONNECTED) {
    SeeedOled.putString("WiFi: Connected");
  } else {
    SeeedOled.putString("WiFi: Offline");
  }
}

// ==================== HTTP POST ====================

void sendSensorData(float temperature, float humidity,
                    int lightRaw, int soilRaw) {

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
          String(soilRaw);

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

  // Sensors
  dht.begin();

  analogReadResolution(12);

  pinMode(LIGHTPIN, INPUT);
  pinMode(SOILPIN, INPUT);

  // OLED
  initOLED();

  // Wi-Fi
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

  // Read sensors
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  int lightRaw = analogRead(LIGHTPIN);
  int soilRaw = analogRead(SOILPIN);

  // Validate DHT22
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

  // OLED display
  updateOLED(
    temperature,
    humidity,
    lightRaw,
    soilRaw
  );

  // HTTP POST
  sendSensorData(
    temperature,
    humidity,
    lightRaw,
    soilRaw
  );
}
