from flask import Flask, render_template, jsonify, request
from flask_cors import CORS
import firebase_admin
from firebase_admin import credentials, db
import requests
import re
from datetime import datetime
import json
import pickle
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
import os
import base64
import time
import threading
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

app = Flask(__name__, template_folder='templates', static_folder='static')
CORS(app)

# Firebase configuration
FIREBASE_URL = "https://smart-shoe-bartu-default-rtdb.europe-west1.firebasedatabase.app"
FIREBASE_AUTH = "MfR6c0eewgNoMVx8q7R47zaNtIa4LgudhIyxi0o8"

# Gmail API scopes
SCOPES = ['https://www.googleapis.com/auth/gmail.readonly']

# Model file path
MODEL_FILE = 'risk_model.pkl'
SCALER_FILE = 'scaler.pkl'

# Initialize Firebase (if using admin SDK)
# For REST API, we'll use requests instead

class LocationRiskPredictor:
    def __init__(self):
        self.model = None
        self.scaler = StandardScaler()
        self.is_trained = False
        
    def train_model(self, X, y):
        """Train the risk prediction model"""
        if len(X) == 0:
            return False
            
        X_scaled = self.scaler.fit_transform(X)
        X_train, X_test, y_train, y_test = train_test_split(
            X_scaled, y, test_size=0.2, random_state=42
        )
        
        self.model = RandomForestClassifier(n_estimators=100, random_state=42)
        self.model.fit(X_train, y_train)
        
        accuracy = self.model.score(X_test, y_test)
        self.is_trained = True
        
        # Save model
        with open(MODEL_FILE, 'wb') as f:
            pickle.dump(self.model, f)
        with open(SCALER_FILE, 'wb') as f:
            pickle.dump(self.scaler, f)
            
        print(f"Model trained with accuracy: {accuracy:.2f}")
        return True
    
    def predict_risk(self, latitude, longitude, proximity_cm):
        """Predict risk level for a location"""
        if not self.is_trained or self.model is None:
            # Return default risk based on proximity
            if proximity_cm < 40:
                return 0.8  # High risk
            elif proximity_cm < 80:
                return 0.5  # Medium risk
            else:
                return 0.2  # Low risk
        
        features = np.array([[latitude, longitude, proximity_cm]])
        features_scaled = self.scaler.transform(features)
        risk_probability = self.model.predict_proba(features_scaled)[0][1]
        return float(risk_probability)
    
    def load_model(self):
        """Load trained model from file"""
        try:
            if os.path.exists(MODEL_FILE) and os.path.exists(SCALER_FILE):
                with open(MODEL_FILE, 'rb') as f:
                    self.model = pickle.load(f)
                with open(SCALER_FILE, 'rb') as f:
                    self.scaler = pickle.load(f)
                self.is_trained = True
                return True
        except Exception as e:
            print(f"Error loading model: {e}")
        return False

# Initialize predictor
predictor = LocationRiskPredictor()
predictor.load_model()

def generate_synthetic_proximity(latitude, longitude):
    """Generate synthetic proximity data based on location (simulating ultrasonic sensor)"""
    # Create deterministic but varied proximity based on coordinates
    seed = abs(int(latitude * 10000 + longitude * 10000))
    random = (seed * 9301 + 49297) % 233280 / 233280
    
    # Simulate areas with stones (low proximity) vs clear areas (high proximity)
    if random < 0.3:
        # High stone density area - many obstacles detected
        return 20 + random * 20  # 20-40cm
    elif random < 0.6:
        # Medium stone density
        return 40 + random * 30  # 40-70cm
    else:
        # Low stone density (clear path)
        return 80 + random * 70  # 80-150cm

def calculate_alert_level(proximity):
    """Calculate alert level based on proximity sensor signal (simulating buzzer/vibration motor)"""
    # Arduino kodunda: distanceCm < 40 ise buzzer ve vibrasyon motor HIGH
    if proximity < 30:
        return {
            'level': 'high',
            'intensity': 100,  # Maximum alert (100%)
            'buzzer': True,
            'vibration': True,
            'description': 'Yüksek Uyarı - Buzzer ve Titreşim Aktif'
        }
    elif proximity < 40:
        return {
            'level': 'high',
            'intensity': 85,  # High alert (85%)
            'buzzer': True,
            'vibration': True,
            'description': 'Yüksek Uyarı - Buzzer ve Titreşim Aktif'
        }
    elif proximity < 60:
        return {
            'level': 'medium',
            'intensity': 50,  # Medium alert (50%)
            'buzzer': False,
            'vibration': True,  # Only vibration
            'description': 'Orta Uyarı - Sadece Titreşim'
        }
    elif proximity < 80:
        return {
            'level': 'low',
            'intensity': 25,  # Low alert (25%)
            'buzzer': False,
            'vibration': False,
            'description': 'Düşük Uyarı - Pasif'
        }
    else:
        return {
            'level': 'none',
            'intensity': 0,  # No alert (0%)
            'buzzer': False,
            'vibration': False,
            'description': 'Uyarı Yok - Güvenli Yol'
        }

def count_stones_from_proximity(proximity):
    """Estimate stone count based on proximity reading"""
    if proximity < 30:
        return int(15 + (30 - proximity) * 0.5)  # 15-30 stones
    elif proximity < 50:
        return int(5 + (50 - proximity) * 0.3)   # 5-11 stones
    elif proximity < 70:
        return int(1 + (70 - proximity) * 0.1)   # 1-3 stones
    else:
        return 0  # No stones

def determine_risk_status_from_alert(alert_level, proximity, stone_count):
    """Determine risk status based on alert level, proximity and stone count"""
    # Risk seviyesi sinyal uyarı seviyesine göre belirlenir
    if alert_level['level'] == 'high':
        return 'yüksek_risk'
    elif alert_level['level'] == 'medium':
        return 'orta_risk'
    elif alert_level['level'] == 'low':
        return 'az_risk'
    else:
        return 'risksiz'

def send_sensor_data_to_firebase(proximity_cm, stone_count=None, risk_status=None, alert_level=None):
    """Send proximity sensor data to Firebase under sensor_data node"""
    try:
        if alert_level is None:
            alert_level = calculate_alert_level(proximity_cm)
        
        if stone_count is None:
            stone_count = count_stones_from_proximity(proximity_cm)
        
        if risk_status is None:
            risk_status = determine_risk_status_from_alert(alert_level, proximity_cm, stone_count)
        
        timestamp = str(int(time.time() * 1000))
        url = f"{FIREBASE_URL}/sensor_data/{timestamp}.json?auth={FIREBASE_AUTH}"
        
        data = {
            "proximity_cm": proximity_cm,
            "stone_count": stone_count,
            "risk_status": risk_status,
            "alert_level": alert_level['level'],
            "alert_intensity": alert_level['intensity'],
            "buzzer_active": alert_level['buzzer'],
            "vibration_active": alert_level['vibration'],
            "alert_description": alert_level['description'],
            "timestamp": timestamp,
            "sensor_type": "ultrasonic_hc_sr04"
        }
        
        response = requests.put(url, json=data, timeout=10)
        
        if response.status_code == 200:
            print(f"[OK] Sensor data: {proximity_cm:.1f}cm, alert={alert_level['level']}, risk={risk_status}, intensity={alert_level['intensity']}%")
            return True
        else:
            print(f"[ERROR] Firebase error: {response.status_code}")
            return False
    except Exception as e:
        print(f"[ERROR] Error sending sensor data: {e}")
        return False

def send_synthetic_data_to_firebase(latitude, longitude):
    """Send synthetic sensor data to Firebase"""
    try:
        proximity = generate_synthetic_proximity(latitude, longitude)
        alert_level = calculate_alert_level(proximity)
        stone_count = count_stones_from_proximity(proximity)
        risk_status = determine_risk_status_from_alert(alert_level, proximity, stone_count)
        
        timestamp = str(int(time.time() * 1000))
        url = f"{FIREBASE_URL}/coordinates/{timestamp}.json?auth={FIREBASE_AUTH}"
        
        data = {
            "latitude": str(latitude),
            "longitude": str(longitude),
            "proximity": proximity,
            "stone_count": stone_count,
            "risk_status": risk_status,
            "alert_level": alert_level['level'],
            "alert_intensity": alert_level['intensity'],
            "buzzer_active": alert_level['buzzer'],
            "vibration_active": alert_level['vibration'],
            "alert_description": alert_level['description'],
            "timestamp": timestamp
        }
        
        response = requests.put(url, json=data, timeout=10)
        
        if response.status_code == 200:
            print(f"Sent location data: {latitude}, {longitude}, proximity: {proximity:.1f}cm, alert: {alert_level['level']}, risk: {risk_status}")
            return True
        else:
            print(f"Firebase error: {response.status_code}")
            return False
    except Exception as e:
        print(f"Error sending synthetic data: {e}")
        return False

def get_firebase_data():
    """Fetch location data from Firebase coordinates node"""
    try:
        url = f"{FIREBASE_URL}/coordinates.json?auth={FIREBASE_AUTH}"
        response = requests.get(url, timeout=10)
        
        if response.status_code == 200:
            data = response.json()
            locations = []
            
            if data:
                for timestamp, coord_data in data.items():
                    if isinstance(coord_data, dict) and 'latitude' in coord_data and 'longitude' in coord_data:
                        try:
                            lat = float(coord_data['latitude'])
                            lng = float(coord_data['longitude'])
                            location_item = {
                                'latitude': lat,
                                'longitude': lng,
                                'timestamp': timestamp,
                                'source': 'firebase'
                            }
                            # Add proximity data if available
                            if 'proximity' in coord_data:
                                location_item['proximity'] = float(coord_data['proximity'])
                            # Add stone count if available
                            if 'stone_count' in coord_data:
                                location_item['stone_count'] = int(coord_data['stone_count'])
                            # Add risk status if available
                            if 'risk_status' in coord_data:
                                location_item['risk_status'] = coord_data['risk_status']
                            # Add alert level data if available
                            if 'alert_level' in coord_data:
                                location_item['alert_level'] = coord_data['alert_level']
                            if 'alert_intensity' in coord_data:
                                location_item['alert_intensity'] = float(coord_data['alert_intensity'])
                            if 'buzzer_active' in coord_data:
                                location_item['buzzer_active'] = bool(coord_data['buzzer_active'])
                            if 'vibration_active' in coord_data:
                                location_item['vibration_active'] = bool(coord_data['vibration_active'])
                            if 'alert_description' in coord_data:
                                location_item['alert_description'] = coord_data['alert_description']
                            locations.append(location_item)
                        except (ValueError, KeyError) as e:
                            print(f"Error parsing location data: {e}")
                            continue
            
            print(f"Fetched {len(locations)} locations from Firebase coordinates node")
            return locations
        else:
            print(f"Firebase error: {response.status_code}")
            return []
    except Exception as e:
        print(f"Error fetching Firebase data: {e}")
        import traceback
        traceback.print_exc()
        return []

def extract_location_from_url(url):
    """Extract latitude and longitude from latlong.net URL"""
    pattern = r'lat=([-+]?[0-9]*\.?[0-9]+)&long=([-+]?[0-9]*\.?[0-9]+)'
    match = re.search(pattern, url)
    if match:
        return float(match.group(1)), float(match.group(2))
    return None, None

def get_gmail_locations():
    """Fetch locations from Gmail emails"""
    locations = []
    
    try:
        creds = None
        if os.path.exists('token.json'):
            creds = Credentials.from_authorized_user_file('token.json', SCOPES)
        
        if not creds or not creds.valid:
            if creds and creds.expired and creds.refresh_token:
                creds.refresh(Request())
            else:
                # Return empty if not authenticated
                return locations
        
        service = build('gmail', 'v1', credentials=creds)
        
        # Search for emails from smart shoe
        query = 'from:bartudonme11@gmail.com subject:"Alert: Location of Your Device"'
        results = service.users().messages().list(userId='me', q=query, maxResults=50).execute()
        messages = results.get('messages', [])
        
        for msg in messages:
            try:
                message = service.users().messages().get(userId='me', id=msg['id']).execute()
                payload = message['payload']
                
                # Get email body
                body = ""
                if 'parts' in payload:
                    for part in payload['parts']:
                        if part['mimeType'] == 'text/plain':
                            data = part['body']['data']
                            body = base64.urlsafe_b64decode(data).decode('utf-8')
                            break
                else:
                    if payload['mimeType'] == 'text/plain':
                        data = payload['body']['data']
                        body = base64.urlsafe_b64decode(data).decode('utf-8')
                
                # Extract location URL
                url_pattern = r'https://www\.latlong\.net/c/\?lat=([-+]?[0-9]*\.?[0-9]+)&long=([-+]?[0-9]*\.?[0-9]+)'
                match = re.search(url_pattern, body)
                
                if match:
                    lat = float(match.group(1))
                    lng = float(match.group(2))
                    timestamp = datetime.fromtimestamp(int(message['internalDate']) / 1000).isoformat()
                    
                    locations.append({
                        'latitude': lat,
                        'longitude': lng,
                        'timestamp': timestamp,
                        'source': 'gmail'
                    })
            except Exception as e:
                print(f"Error processing email: {e}")
                continue
                
    except HttpError as error:
        print(f'Gmail API error: {error}')
    except Exception as e:
        print(f"Error fetching Gmail locations: {e}")
    
    return locations

@app.route('/')
def index():
    """Main page"""
    return render_template('index.html')

@app.route('/api/locations')
def get_locations():
    """Get all locations from Firebase and Gmail"""
    firebase_locations = get_firebase_data()
    gmail_locations = get_gmail_locations()
    
    # Combine locations from both sources
    all_locations = firebase_locations + gmail_locations
    
    # Add synthetic data for locations without proximity data
    for loc in all_locations:
        if 'proximity' not in loc:
            # Generate synthetic proximity data
            loc['proximity'] = generate_synthetic_proximity(loc['latitude'], loc['longitude'])
            loc['stone_count'] = count_stones_from_proximity(loc['proximity'])
            alert_level = calculate_alert_level(loc['proximity'])
            loc['risk_status'] = determine_risk_status_from_alert(alert_level, loc['proximity'], loc['stone_count'])
            loc['alert_level'] = alert_level['level']
            loc['alert_intensity'] = alert_level['intensity']
            loc['buzzer_active'] = alert_level['buzzer']
            loc['vibration_active'] = alert_level['vibration']
    
    # Add risk predictions using ML model
    for loc in all_locations:
        proximity = loc.get('proximity', 30)
        risk = predictor.predict_risk(loc['latitude'], loc['longitude'], proximity)
        loc['risk_level'] = risk
        loc['risk_category'] = 'high' if risk > 0.7 else 'medium' if risk > 0.4 else 'low'
    
    # Auto-train model if we have enough data
    if len(all_locations) >= 5:
        try:
            X = []
            y = []
            for loc in all_locations:
                proximity = loc.get('proximity', 30)
                X.append([loc['latitude'], loc['longitude'], proximity])
                # Label based on proximity and stone count
                stone_count = loc.get('stone_count', count_stones_from_proximity(proximity))
                y.append(1 if proximity < 40 or stone_count > 10 else 0)
            
            if len(X) >= 2:
                X = np.array(X)
                y = np.array(y)
                predictor.train_model(X, y)
        except Exception as e:
            print(f"Auto-training error: {e}")
    
    return jsonify(all_locations)

@app.route('/api/train', methods=['POST'])
def train_model():
    """Train the model with new data"""
    try:
        data = request.json
        locations = data.get('locations', [])
        proximity_data = data.get('proximity_data', [])
        
        if len(locations) < 2:
            return jsonify({'error': 'Need at least 2 data points'}), 400
        
        # Prepare features: [latitude, longitude, proximity_cm]
        X = []
        y = []  # Risk labels (1 = high risk, 0 = low risk)
        
        for i, loc in enumerate(locations):
            # Use proximity from location data if available, otherwise from proximity_data array
            proximity = loc.get('proximity', proximity_data[i] if i < len(proximity_data) else 30)
            X.append([loc['latitude'], loc['longitude'], proximity])
            
            # Label: high risk if proximity < 40cm
            y.append(1 if proximity < 40 else 0)
        
        X = np.array(X)
        y = np.array(y)
        
        success = predictor.train_model(X, y)
        
        if success:
            return jsonify({'message': 'Model trained successfully'})
        else:
            return jsonify({'error': 'Training failed'}), 500
            
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/predict', methods=['POST'])
def predict_risk():
    """Predict risk for a location"""
    try:
        data = request.json
        latitude = float(data['latitude'])
        longitude = float(data['longitude'])
        proximity = float(data.get('proximity', 30))
        
        risk = predictor.predict_risk(latitude, longitude, proximity)
        
        return jsonify({
            'risk_level': risk,
            'risk_category': 'high' if risk > 0.7 else 'medium' if risk > 0.4 else 'low'
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/gmail-auth')
def gmail_auth():
    """Initiate Gmail OAuth flow"""
    flow = InstalledAppFlow.from_client_secrets_file(
        'credentials.json', SCOPES)
    creds = flow.run_local_server(port=0)
    
    with open('token.json', 'w') as token:
        token.write(creds.to_json())
    
    return jsonify({'message': 'Gmail authentication successful'})

@app.route('/api/generate-synthetic', methods=['POST'])
def generate_synthetic_data():
    """Generate and send synthetic data for existing locations"""
    try:
        data = request.json
        locations = data.get('locations', [])
        
        if not locations:
            # Get existing locations from Firebase
            firebase_locations = get_firebase_data()
            gmail_locations = get_gmail_locations()
            locations = firebase_locations + gmail_locations
        
        sent_count = 0
        for loc in locations:
            lat = loc.get('latitude') if isinstance(loc, dict) else loc[0]
            lng = loc.get('longitude') if isinstance(loc, dict) else loc[1]
            
            if send_synthetic_data_to_firebase(lat, lng):
                sent_count += 1
            time.sleep(0.1)  # Small delay between requests
        
        return jsonify({
            'message': f'{sent_count} synthetic data points sent to Firebase',
            'count': sent_count
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/auto-send-synthetic', methods=['POST'])
def auto_send_synthetic():
    """Start automatic synthetic data sending"""
    try:
        data = request.json
        interval = data.get('interval', 30)  # seconds
        
        def send_loop():
            while True:
                firebase_locations = get_firebase_data()
                if firebase_locations:
                    # Send synthetic data for a random location
                    import random
                    loc = random.choice(firebase_locations)
                    send_synthetic_data_to_firebase(loc['latitude'], loc['longitude'])
                time.sleep(interval)
        
        thread = threading.Thread(target=send_loop, daemon=True)
        thread.start()
        
        return jsonify({'message': f'Auto-sending started with {interval}s interval'})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

def create_sample_sensor_data():
    """Create sample proximity sensor readings for Firebase sensor_data node"""
    # Sample sensor readings simulating HC-SR04 ultrasonic sensor
    # Risk seviyeleri sinyal uyarı seviyesine göre belirleniyor
    sensor_readings = [
        # Yüksek Risk - Yüksek Uyarı (proximity < 40cm, buzzer + vibration aktif)
        {"proximity": 22.5, "stones": 25},  # Yüksek risk
        {"proximity": 28.3, "stones": 20},  # Yüksek risk
        {"proximity": 31.7, "stones": 18},  # Yüksek risk
        {"proximity": 25.9, "stones": 23},  # Yüksek risk
        {"proximity": 29.4, "stones": 19},  # Yüksek risk
        {"proximity": 35.2, "stones": 15},  # Yüksek risk
        
        # Orta Risk - Orta Uyarı (40-60cm, sadece vibration)
        {"proximity": 42.8, "stones": 9},   # Orta risk
        {"proximity": 48.2, "stones": 7},   # Orta risk
        {"proximity": 55.6, "stones": 5},   # Orta risk
        {"proximity": 51.3, "stones": 6},   # Orta risk
        {"proximity": 46.7, "stones": 8},   # Orta risk
        
        # Az Risk - Düşük Uyarı (60-80cm, pasif)
        {"proximity": 65.4, "stones": 2},   # Az risk
        {"proximity": 72.8, "stones": 1},   # Az risk
        {"proximity": 68.3, "stones": 1},   # Az risk
        
        # Risksiz - Uyarı Yok (proximity > 80cm, pasif)
        {"proximity": 88.4, "stones": 0},   # Risksiz
        {"proximity": 95.2, "stones": 0},   # Risksiz
        {"proximity": 102.7, "stones": 0}, # Risksiz
        {"proximity": 115.3, "stones": 0}, # Risksiz
        {"proximity": 108.9, "stones": 0}, # Risksiz
        {"proximity": 92.1, "stones": 0},  # Risksiz
    ]
    
    print("\n[INFO] Creating sample proximity sensor data with alert levels...")
    sent_count = 0
    
    for reading in sensor_readings:
        if send_sensor_data_to_firebase(reading["proximity"], reading["stones"]):
            sent_count += 1
        time.sleep(0.15)  # Small delay between requests
    
    print(f"[OK] Successfully created {sent_count} sensor readings in Firebase sensor_data node!\n")
    return sent_count

def create_sample_data():
    """Create sample data with stones detection for Firebase"""
    # Sample locations in a small area (streets around sensor location)
    # Focused area: 40.76-40.78 lat, 29.95-29.98 lng (small street area)
    # Risk seviyeleri sinyal uyarı seviyesine göre otomatik belirlenecek
    
    # Base location (center of sensor area)
    base_lat = 40.769531
    base_lng = 29.966593
    
    # Generate locations in a small area (within ~500m radius)
    import random
    sample_locations = []
    
    # High risk locations (proximity < 40cm - buzzer + vibration aktif)
    for i in range(20):
        lat = base_lat + random.uniform(-0.005, 0.005)  # ~500m range
        lng = base_lng + random.uniform(-0.005, 0.005)
        proximity = random.uniform(20, 38)
        stones = int(15 + (40 - proximity) * 0.5)
        sample_locations.append({"lat": lat, "lng": lng, "proximity": proximity, "stones": stones})
    
    # Medium risk locations (40-60cm - sadece vibration)
    for i in range(15):
        lat = base_lat + random.uniform(-0.005, 0.005)
        lng = base_lng + random.uniform(-0.005, 0.005)
        proximity = random.uniform(42, 58)
        stones = int(5 + (60 - proximity) * 0.2)
        sample_locations.append({"lat": lat, "lng": lng, "proximity": proximity, "stones": stones})
    
    # Low risk locations (60-80cm - pasif)
    for i in range(10):
        lat = base_lat + random.uniform(-0.005, 0.005)
        lng = base_lng + random.uniform(-0.005, 0.005)
        proximity = random.uniform(65, 78)
        stones = random.randint(0, 2)
        sample_locations.append({"lat": lat, "lng": lng, "proximity": proximity, "stones": stones})
    
    # Safe locations (proximity > 80cm - uyarı yok)
    for i in range(15):
        lat = base_lat + random.uniform(-0.005, 0.005)
        lng = base_lng + random.uniform(-0.005, 0.005)
        proximity = random.uniform(85, 120)
        stones = 0
        sample_locations.append({"lat": lat, "lng": lng, "proximity": proximity, "stones": stones})
    
    print("Creating sample location data with alert-based risk analysis...")
    sent_count = 0
    
    for loc in sample_locations:
        alert_level = calculate_alert_level(loc["proximity"])
        risk_status = determine_risk_status_from_alert(alert_level, loc["proximity"], loc["stones"])
        
        timestamp = str(int(time.time() * 1000) + sent_count * 1000)  # Unique timestamps
        url = f"{FIREBASE_URL}/coordinates/{timestamp}.json?auth={FIREBASE_AUTH}"
        
        data = {
            "latitude": str(loc["lat"]),
            "longitude": str(loc["lng"]),
            "proximity": loc["proximity"],
            "stone_count": loc["stones"],
            "risk_status": risk_status,
            "alert_level": alert_level['level'],
            "alert_intensity": alert_level['intensity'],
            "buzzer_active": alert_level['buzzer'],
            "vibration_active": alert_level['vibration'],
            "alert_description": alert_level['description'],
            "timestamp": timestamp
        }
        
        try:
            response = requests.put(url, json=data, timeout=10)
            if response.status_code == 200:
                sent_count += 1
                print(f"[OK] Location {sent_count}: {loc['lat']:.6f}, {loc['lng']:.6f} - Alert: {alert_level['level']}, Risk: {risk_status}, Intensity: {alert_level['intensity']}%")
            else:
                print(f"[ERROR] Failed to send: {response.status_code}")
        except Exception as e:
            print(f"[ERROR] Error: {e}")
        
        time.sleep(0.2)  # Small delay between requests
    
    print(f"[OK] Successfully created {sent_count} location entries in Firebase coordinates node!")
    return sent_count

def get_sensor_data():
    """Fetch sensor data from Firebase sensor_data node"""
    try:
        url = f"{FIREBASE_URL}/sensor_data.json?auth={FIREBASE_AUTH}"
        response = requests.get(url, timeout=10)
        
        if response.status_code == 200:
            data = response.json()
            sensor_readings = []
            
            if data:
                for timestamp, sensor_data in data.items():
                    if isinstance(sensor_data, dict) and 'proximity_cm' in sensor_data:
                        try:
                            reading = {
                                'proximity_cm': float(sensor_data['proximity_cm']),
                                'timestamp': timestamp,
                                'source': 'sensor_data'
                            }
                            if 'stone_count' in sensor_data:
                                reading['stone_count'] = int(sensor_data['stone_count'])
                            if 'risk_status' in sensor_data:
                                reading['risk_status'] = sensor_data['risk_status']
                            if 'sensor_type' in sensor_data:
                                reading['sensor_type'] = sensor_data['sensor_type']
                            sensor_readings.append(reading)
                        except (ValueError, KeyError):
                            continue
            
            return sensor_readings
        else:
            print(f"Firebase sensor_data error: {response.status_code}")
            return []
    except Exception as e:
        print(f"Error fetching sensor data: {e}")
        return []

@app.route('/api/sensor-data')
def get_sensor_data_api():
    """Get sensor data from Firebase"""
    sensor_readings = get_sensor_data()
    return jsonify(sensor_readings)

if __name__ == '__main__':
    # Create sample data on startup (in background to not block server start)
    def initialize_sample_data():
        try:
            print("=" * 70)
            print("Smart Shoe - Initializing with sample data...")
            print("=" * 70)
            
            # Create location data in coordinates node
            location_count = create_sample_data()
            
            # Create sensor data in sensor_data node
            sensor_count = create_sample_sensor_data()
            
            print("=" * 70)
            print(f"[OK] Total: {location_count} locations + {sensor_count} sensor readings created!")
            print("=" * 70)
        except Exception as e:
            print(f"[ERROR] Error creating sample data: {e}")
            import traceback
            traceback.print_exc()
    
    # Start sample data creation in background thread (disabled for faster startup)
    # init_thread = threading.Thread(target=initialize_sample_data, daemon=True)
    # init_thread.start()
    print("[INFO] Sample data creation disabled for faster startup")
    
    # Start background thread to send synthetic sensor data periodically
    def background_sensor_sender():
        time.sleep(30)  # Wait 30 seconds after startup
        while True:
            try:
                # Generate random proximity reading (simulating sensor)
                import random
                proximity = random.uniform(20, 150)  # Random between 20-150 cm
                send_sensor_data_to_firebase(proximity)
            except Exception as e:
                print(f"Background sensor sender error: {e}")
            time.sleep(60)  # Send every 60 seconds
    
    thread = threading.Thread(target=background_sensor_sender, daemon=True)
    thread.start()
    
    print("\n[INFO] Flask server starting on http://0.0.0.0:5000")
    print("[INFO] Open your browser and go to: http://localhost:5000")
    print("[INFO] Sample data is being created in the background...")
    print("[INFO] Auto-sending sensor data every 60 seconds\n")
    
    app.run(debug=True, host='0.0.0.0', port=5000)

