
/*
  FernGuard Pro Max v0.2.0

  Sensors:
  DHT22          GPIO15
  Grove Light    GPIO34 (Analog)
  Keyes Moisture GPIO35 (Analog)

  Send sensor data to Flask every 2 seconds.
*/

#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include "secrets.h"

// Sensor pins
const int DHTPIN = 15;
const int LIGHTPIN = 34;
const int SOILPIN = 35;

DHT dht(DHTPIN, DHT22);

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

void setup() {
  Serial.begin(115200);

  dht.begin();

  // Analog sensor settings
  analogReadResolution(12);
  pinMode(LIGHTPIN, INPUT);
  pinMode(SOILPIN, INPUT);

  WiFi.mode(WIFI_STA);
  connectWiFi();
}

void loop() {
  static unsigned long lastRead = 0;

  if (millis() - lastRead < 2000) return;
  lastRead = millis();

  // Read sensors
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  int lightRaw = analogRead(LIGHTPIN);
  int soilRaw = analogRead(SOILPIN);

  if (isnan(humidity) || isnan(temperature)) {
    Serial.println("DHT22 read failed");
    return;
  }

  // Serial Monitor
  Serial.println("========== FernGuard Pro Max ==========");
  Serial.printf("Temperature : %.2f C\n", temperature);
  Serial.printf("Humidity    : %.2f %%\n", humidity);
  Serial.printf("Light (raw) : %d\n", lightRaw);
  Serial.printf("Soil (raw)  : %d\n", soilRaw);
  Serial.println("=======================================");

  // Wi-Fi reconnection
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
    if (WiFi.status() != WL_CONNECTED) return;
  }

  // JSON data
  String json = "{";
  json += "\"temperature\":" + String(temperature, 2) + ",";
  json += "\"humidity\":" + String(humidity, 2) + ",";
  json += "\"light_raw\":" + String(lightRaw) + ",";
  json += "\"soil_raw\":" + String(soilRaw);
  json += "}";

  // HTTP POST
  HTTPClient http;
  http.setTimeout(1500);
  http.begin(SERVER_URL);
  http.addHeader("Content-Type", "application/json");

  int status = http.POST(json);

  Serial.print("HTTP POST status: ");
  Serial.println(status);

  http.end();
}
