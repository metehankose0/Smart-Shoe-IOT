#include <TinyGPSPlus.h>
#include <HardwareSerial.h>
#include <WiFi.h>
#include <ESP_Mail_Client.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <esp_task_wdt.h>

#define SOUND_SPEED 0.034
#define CM_TO_INCH 0.393701
#define SMTP_HOST "smtp.gmail.com"
#define SMTP_PORT 587

const char* ssid = "SUPERONLINE_Wi-Fi_5341_plus";
const char* password = "e6PQCYcy6uEQ";

float latitude, longitude;
String latitude_string, longitude_string;

const char* emailSender = "bartudonme11@gmail.com";
const char* emailPassword = "yhur yvsc wlxt zgnx";
const char* emailRecipient = "bartudonmezz0@gmail.com";

const char* firebaseHost = "https://smart-shoe-bartu-default-rtdb.europe-west1.firebasedatabase.app"; 
const char* firebaseAuth = "MfR6c0eewgNoMVx8q7R47zaNtIa4LgudhIyxi0o8";                             

TinyGPSPlus gps;
HardwareSerial SerialGPS(2);

const int trigPin = 5;
const int echoPin = 18;
const int BuzzerPin = 22;
const int VibrationMotor = 23;

long duration;
float distanceCm;
float distanceInch;

SMTPSession smtp;
Session_Config session;
SMTP_Message message;

unsigned long previousEmailTime = 0; 
const unsigned long emailInterval = 30000; 

void setup() {
  Serial.begin(115200);

  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
  pinMode(BuzzerPin, OUTPUT);
  pinMode(VibrationMotor, OUTPUT);
  SerialGPS.begin(9600, SERIAL_8N1, 16, 17);
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(1000);
    Serial.println("Connecting to WiFi...");
  }
  MailClient.networkReconnect(true);
  Serial.println("Connected to WiFi.");

  configTime(0, 3600, "pool.ntp.org", "time.nist.gov");
  setDeviceTime();
}

void loop() {
  esp_task_wdt_reset();
  // Ultrasonic Sensor Measurement
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  duration = pulseIn(echoPin, HIGH);
  distanceCm = duration * SOUND_SPEED / 2;
  distanceInch = distanceCm * CM_TO_INCH;

  Serial.print("Distance (cm): ");
  Serial.println(distanceCm);
  Serial.print("Distance (inch): ");
  Serial.println(distanceInch);

  // Check if it's time to send email
  if (millis() - previousEmailTime >= emailInterval) {
    Serial.println("Time to send email...");
    sendEmail();
    sendToFirebase(latitude_string, longitude_string);
    previousEmailTime = millis(); // Update the last email send time
  }

  // Alert for Obstacle
  if (distanceCm < 40) {
    digitalWrite(BuzzerPin, HIGH);
    digitalWrite(VibrationMotor, HIGH);
  } else {
    digitalWrite(BuzzerPin, LOW);
    digitalWrite(VibrationMotor, LOW);
  }

  gpsData();
  delay(1000);
}

void gpsData() {
  while (SerialGPS.available() > 0) {
    if (gps.encode(SerialGPS.read())) {
      if (gps.location.isValid()) {
        latitude = gps.location.lat();
        latitude_string = String(latitude, 6);
        longitude = gps.location.lng();
        longitude_string = String(longitude, 6);
        //Serial.print("Longitude = ");
       // Serial.println(longitude_string);
       // Serial.print("Latitude = ");
       // Serial.println(latitude_string);
      } else {
        Serial.println("GPS location not valid.");
      }
    }
  }
}

void sendEmail() {
  gpsData(); // Update GPS data

  if (latitude_string.isEmpty() || longitude_string.isEmpty()) {
    Serial.println("GPS data not available. Email not sent.");
    return;
  }

  session.server.host_name = SMTP_HOST;
  session.server.port = SMTP_PORT;
  session.login.email = emailSender;
  session.login.password = emailPassword;
  session.login.user_domain = "";

  message.sender.name = "Smart Shoe for Blind";
  message.sender.email = emailSender;
  message.subject = "Alert: Location of Your Device";
  message.addRecipient("Recipient Name", emailRecipient);

  String emailBody = "Hello dear user,\n\nYour dear one is in problem. "
                     "Please check the location below:\n\n"
                     "https://www.latlong.net/c/?lat=" + latitude_string + "&long=" + longitude_string + "\n\n"
                     "Regards,\nSmart Shoe Team";
  message.text.content = emailBody.c_str();
  Serial.println("Email Body: " + emailBody); 

  smtp.callback([](SMTP_Status status) {
    Serial.println(status.info());
    if (status.success()) {
      Serial.println("Email sent successfully!");
    } else {
      Serial.println("...");
    }
  });

  if (!smtp.connect(&session)) {
    Serial.println("Could not connect to SMTP server.");
    return;
  }

  if (!MailClient.sendMail(&smtp, &message)) {
    Serial.println("Error sending email: " + smtp.errorReason());
  }

  smtp.closeSession();
}

void sendToFirebase(String latitude_string, String longitude_string) {
  if (WiFi.status() == WL_CONNECTED) {
    WiFiClientSecure client;  
    client.setInsecure();     

    HTTPClient http;

    String timestamp = String(millis());

    String path = String(firebaseHost) + "/coordinates/" + timestamp + ".json?auth=" + firebaseAuth;

    http.begin(client, path);
    http.addHeader("Content-Type", "application/json"); 
 
    String jsonData = "{\"latitude\": \"" + latitude_string + "\", \"longitude\": \"" + longitude_string + "\"}";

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
void setDeviceTime() {
  struct tm timeinfo;
  if (!getLocalTime(&timeinfo)) {
    Serial.println("Failed to obtain time");
    return;
  }
  Serial.println(&timeinfo, "Current time: %A, %B %d %Y %H:%M:%S");
}