#include <WiFi.h>
#include <HTTPClient.h>

// ssid 填你的wifi名稱 pass填wifi密碼
const char* ssid = "";
const char* pass = "";

String phoneUrl;   // 連上後用 gateway IP 自動組出

bool triggerPhoto(int plantId) {
  HTTPClient http;
  http.begin(phoneUrl + "/capture?plant=" + String(plantId));
  http.setTimeout(15000);
  int code = http.GET();
  String body = (code > 0) ? http.getString() : "";
  http.end();
  Serial.printf("code=%d body=%s\n", code, body.c_str());
  return code == 200 && body.startsWith("OK");
}

void setup() {
  Serial.begin(115200);
  WiFi.begin(ssid, pass);
  Serial.print("Connecting");
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.println();
  Serial.print("ESP32 IP: ");  Serial.println(WiFi.localIP());
  Serial.print("Phone IP: ");  Serial.println(WiFi.gatewayIP());
  phoneUrl = "http://" + WiFi.gatewayIP().toString() + ":8080";
}

int plants[] = {1, 2, 3};

void loop() {
  for (int id : plants) {
    Serial.printf("移動到植物 %d ...\n", id);
    delay(3000);                    // 模擬自走車移動
    if (!triggerPhoto(id)) {        // 失敗重試一次
      delay(1000);
      triggerPhoto(id);
    }
  }
  delay(30000);                     // 一輪結束後等待
}