// Arduino kodunuzda sendToFirebase fonksiyonunu güncelleyin
// Bu dosya sadece referans içindir - gerçek Arduino kodunuza bu değişikliği uygulayın

void sendToFirebase(String latitude_string, String longitude_string) {
  if (WiFi.status() == WL_CONNECTED) {
    WiFiClientSecure client;  
    client.setInsecure();     

    HTTPClient http;

    String timestamp = String(millis());

    String path = String(firebaseHost) + "/coordinates/" + timestamp + ".json?auth=" + firebaseAuth;

    http.begin(client, path);
    http.addHeader("Content-Type", "application/json"); 
 
    // YAKINLIK VERİSİNİ DE EKLEYİN - Bu önemli!
    String jsonData = "{\"latitude\": \"" + latitude_string + 
                     "\", \"longitude\": \"" + longitude_string + 
                     "\", \"proximity\": " + String(distanceCm) + "}";

    int httpResponseCode = http.PUT(jsonData);

    if (httpResponseCode > 0) {
      Serial.print("HTTP Yanıt Kodu: ");
      Serial.println(httpResponseCode);
      Serial.println(http.getString());
    } else {
      Serial.print("Hata: ");
      Serial.println(http.errorToString(httpResponseCode).c_str());
    }

    http.end(); 
  } else {
    Serial.println("WiFi bağlantısı kesildi.");
  }
}

