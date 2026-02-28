# Smart Shoe - Konum Takip ve Risk Analizi Sistemi

Bu proje, Arduino tabanlı Smart Shoe cihazından gelen konum verilerini görselleştiren ve makine öğrenmesi ile risk analizi yapan bir web uygulamasıdır.

## Özellikler

- 📍 **Konum Görselleştirme**: Firebase ve Gmail'den gelen konumları haritada gösterir
- 🤖 **Makine Öğrenmesi**: Scikit-learn ile yakınlık ve konum verilerinden risk tahmini yapar
- 📧 **Gmail Entegrasyonu**: Gmail'den gelen konum linklerini otomatik olarak çıkarır
- 🎯 **Risk Analizi**: Her konum için risk seviyesi hesaplar (Yüksek/Orta/Düşük)
- 📊 **İstatistikler**: Toplam konum sayısı ve risk dağılımı gösterir

## Kurulum

### 1. Gereksinimler

Python 3.8 veya üzeri gereklidir.

### 2. Bağımlılıkları Yükle

```bash
pip install -r requirements.txt
```

### 3. Gmail API Kurulumu

1. [Google Cloud Console](https://console.cloud.google.com/)'a gidin
2. Yeni bir proje oluşturun veya mevcut projeyi seçin
3. "APIs & Services" > "Credentials" bölümüne gidin
4. "Create Credentials" > "OAuth client ID" seçin
5. Application type olarak "Desktop app" seçin
6. İndirilen `credentials.json` dosyasını proje klasörüne kopyalayın

### 4. Uygulamayı Çalıştır

```bash
python app.py
```

Uygulama `http://localhost:5000` adresinde çalışacaktır.

## Kullanım

1. **Ana Sayfa**: Tarayıcıda `http://localhost:5000` adresine gidin
2. **Gmail Bağlantısı**: İlk kullanımda "Gmail Bağlantısı" butonuna tıklayarak Gmail hesabınıza bağlanın
3. **Konumları Görüntüle**: Firebase ve Gmail'den gelen tüm konumlar otomatik olarak yüklenir
4. **Model Eğitimi**: "Modeli Eğit" butonuna tıklayarak mevcut verilerle modeli eğitebilirsiniz
5. **Yenile**: "Yenile" butonu ile konumları manuel olarak güncelleyebilirsiniz

## Makine Öğrenmesi Modeli

Model, aşağıdaki özellikleri kullanarak risk tahmini yapar:
- **Enlem (Latitude)**
- **Boylam (Longitude)**
- **Yakınlık (Proximity in cm)** - Ultrasonik sensörden gelen veri

Model, Random Forest algoritması kullanır ve risk seviyesini 0-1 arasında bir değer olarak tahmin eder:
- **Yüksek Risk (>0.7)**: Kırmızı işaret
- **Orta Risk (0.4-0.7)**: Turuncu işaret
- **Düşük Risk (<0.4)**: Yeşil işaret

## API Endpoints

- `GET /api/locations`: Tüm konumları getirir
- `POST /api/train`: Modeli eğitir
- `POST /api/predict`: Belirli bir konum için risk tahmini yapar
- `GET /api/gmail-auth`: Gmail OAuth akışını başlatır

## Dosya Yapısı

```
.
├── app.py                 # Flask backend uygulaması
├── requirements.txt       # Python bağımlılıkları
├── templates/
│   └── index.html        # Ana sayfa HTML
├── static/
│   ├── style.css         # CSS stilleri
│   └── script.js         # Frontend JavaScript
├── credentials.json       # Gmail API credentials (oluşturulmalı)
├── token.json            # Gmail OAuth token (otomatik oluşturulur)
├── risk_model.pkl        # Eğitilmiş model (otomatik oluşturulur)
└── scaler.pkl            # Veri ölçekleyici (otomatik oluşturulur)
```

## Notlar

- İlk Gmail bağlantısında tarayıcıda bir OAuth penceresi açılacaktır
- Model eğitimi için en az 2 konum verisi gereklidir
- Firebase bağlantısı için `FIREBASE_AUTH` token'ının geçerli olması gerekir
- Konumlar otomatik olarak her 30 saniyede bir yenilenir

## Lisans

Bu proje eğitim amaçlıdır.

