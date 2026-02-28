let map;
let markers = [];
let locations = [];
let sensorData = [];
let routeLayer = null;
let startMarker = null;
let endMarker = null;
let isSelectingStart = false;
let isSelectingEnd = false;

// Define the area of interest (small region around sensor locations)
const AREA_BOUNDS = {
    north: 40.78,   // Kuzey sınırı
    south: 40.76,   // Güney sınırı
    east: 29.98,    // Doğu sınırı
    west: 29.95     // Batı sınırı
};

// Check if location is within the area of interest
function isLocationInArea(lat, lng) {
    return lat >= AREA_BOUNDS.south && 
           lat <= AREA_BOUNDS.north && 
           lng >= AREA_BOUNDS.west && 
           lng <= AREA_BOUNDS.east;
}

// Initialize map with standard theme - focused on sensor area
function initMap() {
    // Center map on the sensor area
    const centerLat = (AREA_BOUNDS.north + AREA_BOUNDS.south) / 2;
    const centerLng = (AREA_BOUNDS.east + AREA_BOUNDS.west) / 2;
    
    map = L.map('map').setView([centerLat, centerLng], 15); // Zoom level 15 for street detail
    
    // Standard OpenStreetMap tile layer - clear and visible
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors',
        maxZoom: 19
    }).addTo(map);
    
    // Add area boundary rectangle
    const areaBounds = [
        [AREA_BOUNDS.south, AREA_BOUNDS.west],
        [AREA_BOUNDS.north, AREA_BOUNDS.east]
    ];
    
    L.rectangle(areaBounds, {
        color: "#ff7800",
        weight: 2,
        fill: false,
        dashArray: "5, 5"
    }).addTo(map).bindPopup('Sensör Veri Alanı');
    
    // Set map bounds to area of interest
    map.setMaxBounds(areaBounds);
    
    // Map click handler for route selection
    map.on('click', (e) => {
        if (isSelectingStart) {
            setStartLocation(e.latlng.lat, e.latlng.lng);
            isSelectingStart = false;
        } else if (isSelectingEnd) {
            setEndLocation(e.latlng.lat, e.latlng.lng);
            isSelectingEnd = false;
        }
    });
}

// Generate virtual proximity data based on location (simulating stones)
function generateVirtualProximity(latitude, longitude) {
    // Use proximity from backend if available, otherwise generate
    // This function is kept for compatibility but data should come from backend
    const seed = Math.abs(latitude * 1000 + longitude * 1000);
    const random = (seed * 9301 + 49297) % 233280 / 233280;
    
    if (random < 0.3) {
        return 20 + random * 20; // 20-40cm
    } else if (random < 0.6) {
        return 40 + random * 30; // 40-70cm
    } else {
        return 80 + random * 70; // 80-150cm
    }
}

// Calculate risk based on proximity (stones)
function calculateRiskFromProximity(proximity) {
    if (proximity < 30) {
        return 0.9; // Very high risk - many stones very close
    } else if (proximity < 50) {
        return 0.75; // High risk - stones nearby
    } else if (proximity < 70) {
        return 0.5; // Medium risk - some stones
    } else {
        return 0.2; // Low risk - clear path
    }
}

// Load locations from API
async function loadLocations() {
    try {
        const response = await fetch('/api/locations');
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const data = await response.json();
        
        if (!Array.isArray(data)) {
            console.error('Invalid data format:', data);
            alert('Konum verileri beklenen formatta değil.');
            return;
        }
        
        // Filter locations to only show those in the sensor area
        const filteredData = data.filter(loc => 
            isLocationInArea(loc.latitude, loc.longitude)
        );
        
        // Use proximity data from backend (already includes synthetic data)
        locations = filteredData.map(loc => {
            // Backend already provides proximity, stone_count, and risk_status
            const proximity = loc.proximity || generateVirtualProximity(loc.latitude, loc.longitude);
            const risk = loc.risk_level || calculateRiskFromProximity(proximity);
            return {
                ...loc,
                proximity: proximity,
                risk_level: risk,
                stone_count: loc.stone_count || 0,
                risk_status: loc.risk_status || 'unknown',
                alert_level: loc.alert_level || 'none',
                alert_intensity: loc.alert_intensity || 0,
                buzzer_active: loc.buzzer_active || false,
                vibration_active: loc.vibration_active || false
            };
        });
        
        console.log(`Loaded ${locations.length} locations from sensor area (filtered from ${data.length} total)`);
        
        updateMap();
        updateLocationList();
        updateStats();
    } catch (error) {
        console.error('Error loading locations:', error);
        alert('Konumlar yüklenirken hata oluştu: ' + error.message);
    }
}

// Load sensor data from API
async function loadSensorData() {
    try {
        const response = await fetch('/api/sensor-data');
        const data = await response.json();
        
        sensorData = data.map(sensor => {
            const proximity = sensor.proximity_cm || 30;
            const risk = calculateRiskFromProximity(proximity);
            return {
                ...sensor,
                proximity: proximity,
                risk_level: risk,
                stone_count: sensor.stone_count || countStonesFromProximity(proximity),
                risk_status: sensor.risk_status || 'unknown'
            };
        });
        
        updateSensorList();
    } catch (error) {
        console.error('Error loading sensor data:', error);
    }
}

function countStonesFromProximity(proximity) {
    if (proximity < 30) return Math.floor(15 + (30 - proximity) * 0.5);
    if (proximity < 50) return Math.floor(5 + (50 - proximity) * 0.3);
    if (proximity < 70) return Math.floor(1 + (70 - proximity) * 0.1);
    return 0;
}

// Update map with markers
function updateMap() {
    // Clear existing markers
    markers.forEach(marker => map.removeLayer(marker));
    markers = [];
    
    locations.forEach(location => {
        const riskColor = getRiskColor(location.risk_level);
        const riskIcon = L.divIcon({
            className: 'custom-marker',
            html: `<div style="background-color: ${riskColor}; width: 22px; height: 22px; border-radius: 50%; border: 3px solid #1a1a1a; box-shadow: 0 2px 8px rgba(0,0,0,0.5);"></div>`,
            iconSize: [22, 22],
            iconAnchor: [11, 11]
        });
        
        const marker = L.marker([location.latitude, location.longitude], {
            icon: riskIcon
        }).addTo(map);
        
        const riskText = location.risk_level > 0.7 ? 'Yüksek Risk (Çok Taşlı)' : 
                        location.risk_level > 0.4 ? 'Orta Risk (Az Taşlı)' : 'Düşük Risk (Temiz)';
        
        const stoneCount = location.stone_count || 0;
        const riskStatus = location.risk_status || 'unknown';
        const alertLevel = location.alert_level || 'none';
        const alertIntensity = location.alert_intensity || 0;
        const buzzerActive = location.buzzer_active || false;
        const vibrationActive = location.vibration_active || false;
        
        let riskStatusText = '';
        if (riskStatus === 'yüksek_risk') {
            riskStatusText = 'Yüksek Risk ⚠️⚠️⚠️';
        } else if (riskStatus === 'orta_risk') {
            riskStatusText = 'Orta Risk ⚡⚡';
        } else if (riskStatus === 'az_risk') {
            riskStatusText = 'Az Risk ⚡';
        } else if (riskStatus === 'risksiz') {
            riskStatusText = 'Risksiz ✅';
        } else {
            riskStatusText = 'Bilinmiyor';
        }
        
        const alertText = alertLevel === 'high' ? 'Yüksek Uyarı (Buzzer + Titreşim)' :
                         alertLevel === 'medium' ? 'Orta Uyarı (Sadece Titreşim)' :
                         alertLevel === 'low' ? 'Düşük Uyarı' : 'Uyarı Yok';
        
        const popupContent = `
            <div style="padding: 10px; color: #e0e0e0; background: #1a1a1a;">
                <h4 style="margin: 0 0 10px 0; color: #fff;">Konum Detayları</h4>
                <p><strong>Enlem:</strong> ${location.latitude.toFixed(6)}</p>
                <p><strong>Boylam:</strong> ${location.longitude.toFixed(6)}</p>
                <p><strong>Yakınlık Sensörü:</strong> ${location.proximity.toFixed(1)} cm</p>
                <p><strong>Tespit Edilen Taş:</strong> ${stoneCount} adet</p>
                <p><strong>Uyarı Seviyesi:</strong> <span style="color: ${riskColor};">${alertText}</span></p>
                <p><strong>Uyarı Yoğunluğu:</strong> ${alertIntensity}%</p>
                <p><strong>Buzzer:</strong> ${buzzerActive ? 'Aktif 🔊' : 'Pasif'}</p>
                <p><strong>Titreşim:</strong> ${vibrationActive ? 'Aktif 📳' : 'Pasif'}</p>
                <p><strong>Risk Durumu:</strong> <span style="color: ${riskColor};">${riskStatusText}</span></p>
                <p><strong>Risk Seviyesi:</strong> ${(location.risk_level * 100).toFixed(1)}%</p>
                <p><strong>Kaynak:</strong> ${location.source === 'firebase' ? 'Firebase' : 'Gmail'}</p>
            </div>
        `;
        
        marker.bindPopup(popupContent);
        markers.push(marker);
    });
    
    // Fit map to show all markers within the area bounds
    if (markers.length > 0) {
        const group = new L.featureGroup(markers);
        const bounds = group.getBounds();
        
        // Ensure bounds are within the area of interest
        const areaBounds = [
            [AREA_BOUNDS.south, AREA_BOUNDS.west],
            [AREA_BOUNDS.north, AREA_BOUNDS.east]
        ];
        
        map.fitBounds(areaBounds, { padding: [20, 20] });
    } else {
        // If no markers, show the area bounds
        const areaBounds = [
            [AREA_BOUNDS.south, AREA_BOUNDS.west],
            [AREA_BOUNDS.north, AREA_BOUNDS.east]
        ];
        map.fitBounds(areaBounds, { padding: [20, 20] });
    }
}

// Get risk color based on risk level
function getRiskColor(riskLevel) {
    if (riskLevel > 0.7) return '#f44336'; // High risk - Red
    if (riskLevel > 0.4) return '#ff9800'; // Medium risk - Orange
    return '#4CAF50'; // Low risk - Green
}

// Get risk category
function getRiskCategory(riskLevel) {
    if (riskLevel > 0.7) return 'high';
    if (riskLevel > 0.4) return 'medium';
    return 'low';
}

// Update sensor data list
function updateSensorList() {
    const listContainer = document.getElementById('sensorList');
    listContainer.innerHTML = '';
    
    if (sensorData.length === 0) {
        listContainer.innerHTML = '<p style="text-align: center; color: #999; padding: 20px;">Henüz sensör verisi bulunmuyor.</p>';
        return;
    }
    
    // Sort by timestamp (newest first)
    const sortedSensors = [...sensorData].sort((a, b) => {
        return parseInt(b.timestamp) - parseInt(a.timestamp);
    });
    
    sortedSensors.forEach((sensor, index) => {
        const item = document.createElement('div');
        item.className = `location-item ${getRiskCategory(sensor.risk_level)}-risk`;
        
        const riskPercentage = (sensor.risk_level * 100).toFixed(1);
        const riskBadgeClass = getRiskCategory(sensor.risk_level);
        const riskText = riskBadgeClass === 'high' ? 'Yüksek Risk (Çok Taşlı)' : 
                        riskBadgeClass === 'medium' ? 'Orta Risk (Az Taşlı)' : 'Düşük Risk (Temiz)';
        
        const riskStatus = sensor.risk_status || 'unknown';
        const alertLevel = sensor.alert_level || 'none';
        const alertIntensity = sensor.alert_intensity || 0;
        const buzzerActive = sensor.buzzer_active || false;
        const vibrationActive = sensor.vibration_active || false;
        
        let riskStatusText = '';
        if (riskStatus === 'yüksek_risk') {
            riskStatusText = 'Yüksek Risk ⚠️⚠️⚠️';
        } else if (riskStatus === 'orta_risk') {
            riskStatusText = 'Orta Risk ⚡⚡';
        } else if (riskStatus === 'az_risk') {
            riskStatusText = 'Az Risk ⚡';
        } else if (riskStatus === 'risksiz') {
            riskStatusText = 'Risksiz ✅';
        } else {
            riskStatusText = '';
        }
        
        const alertText = alertLevel === 'high' ? 'Yüksek Uyarı (Buzzer + Titreşim)' :
                         alertLevel === 'medium' ? 'Orta Uyarı (Sadece Titreşim)' :
                         alertLevel === 'low' ? 'Düşük Uyarı' : 'Uyarı Yok';
        
        const sensorType = sensor.sensor_type || 'HC-SR04';
        const date = new Date(parseInt(sensor.timestamp));
        
        item.innerHTML = `
            <h4>Sensör Okuma #${sortedSensors.length - index}</h4>
            <p><strong>Sensör Tipi:</strong> ${sensorType}</p>
            <p><strong>Yakınlık:</strong> ${sensor.proximity.toFixed(1)} cm</p>
            <p><strong>Taş Sayısı:</strong> ${sensor.stone_count || 0} adet</p>
            <p><strong>Uyarı Seviyesi:</strong> ${alertText}</p>
            <p><strong>Uyarı Yoğunluğu:</strong> ${alertIntensity}%</p>
            <p><strong>Buzzer:</strong> ${buzzerActive ? 'Aktif 🔊' : 'Pasif'}</p>
            <p><strong>Titreşim:</strong> ${vibrationActive ? 'Aktif 📳' : 'Pasif'}</p>
            <p><strong>Durum:</strong> ${riskStatusText}</p>
            <p><strong>Tarih:</strong> ${date.toLocaleString('tr-TR')}</p>
            <span class="risk-badge ${riskBadgeClass}">${riskText} (${riskPercentage}%)</span>
        `;
        
        listContainer.appendChild(item);
    });
}

// Tab switching
function showTab(tabName) {
    // Hide all tabs
    document.querySelectorAll('.tab-content').forEach(tab => {
        tab.classList.remove('active');
    });
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    
    // Show selected tab
    if (tabName === 'locations') {
        document.getElementById('locationsTab').classList.add('active');
        document.querySelectorAll('.tab-btn')[0].classList.add('active');
    } else if (tabName === 'sensors') {
        document.getElementById('sensorsTab').classList.add('active');
        document.querySelectorAll('.tab-btn')[1].classList.add('active');
        loadSensorData(); // Load sensor data when tab is opened
    }
}

// Update location list in sidebar
function updateLocationList() {
    const listContainer = document.getElementById('locationList');
    listContainer.innerHTML = '';
    
    if (locations.length === 0) {
        listContainer.innerHTML = '<p style="text-align: center; color: #999; padding: 20px;">Henüz konum bulunmuyor.</p>';
        return;
    }
    
    // Sort by timestamp (newest first)
    const sortedLocations = [...locations].sort((a, b) => {
        return new Date(b.timestamp) - new Date(a.timestamp);
    });
    
    sortedLocations.forEach((location, index) => {
        const item = document.createElement('div');
        item.className = `location-item ${getRiskCategory(location.risk_level)}-risk`;
        item.onclick = () => {
            map.setView([location.latitude, location.longitude], 15);
            const markerIndex = markers.findIndex(m => 
                m.getLatLng().lat === location.latitude && 
                m.getLatLng().lng === location.longitude
            );
            if (markerIndex !== -1) {
                markers[markerIndex].openPopup();
            }
        };
        
        const riskPercentage = (location.risk_level * 100).toFixed(1);
        const riskBadgeClass = getRiskCategory(location.risk_level);
        const riskText = riskBadgeClass === 'high' ? 'Yüksek Risk (Çok Taşlı)' : 
                        riskBadgeClass === 'medium' ? 'Orta Risk (Az Taşlı)' : 'Düşük Risk (Temiz)';
        
        const stoneCount = location.stone_count || 0;
        const riskStatus = location.risk_status || 'unknown';
        const alertLevel = location.alert_level || 'none';
        const alertIntensity = location.alert_intensity || 0;
        
        let riskStatusText = '';
        if (riskStatus === 'yüksek_risk') {
            riskStatusText = 'Yüksek Risk ⚠️⚠️⚠️';
        } else if (riskStatus === 'orta_risk') {
            riskStatusText = 'Orta Risk ⚡⚡';
        } else if (riskStatus === 'az_risk') {
            riskStatusText = 'Az Risk ⚡';
        } else if (riskStatus === 'risksiz') {
            riskStatusText = 'Risksiz ✅';
        } else {
            riskStatusText = '';
        }
        
        const alertText = alertLevel === 'high' ? 'Yüksek Uyarı' :
                         alertLevel === 'medium' ? 'Orta Uyarı' :
                         alertLevel === 'low' ? 'Düşük Uyarı' : 'Uyarı Yok';
        
        item.innerHTML = `
            <h4>Konum #${sortedLocations.length - index}</h4>
            <p><strong>Yakınlık:</strong> ${location.proximity.toFixed(1)} cm</p>
            <p><strong>Taş Sayısı:</strong> ${stoneCount} adet</p>
            <p><strong>Uyarı:</strong> ${alertText} (${alertIntensity}%)</p>
            <p><strong>Durum:</strong> ${riskStatusText}</p>
            <p><strong>Kaynak:</strong> ${location.source === 'firebase' ? 'Firebase' : 'Gmail'}</p>
            <span class="risk-badge ${riskBadgeClass}">${riskText} (${riskPercentage}%)</span>
        `;
        
        listContainer.appendChild(item);
    });
}

// Update statistics
function updateStats() {
    document.getElementById('totalLocations').textContent = locations.length;
    
    const highRisk = locations.filter(l => l.risk_level > 0.7).length;
    const mediumRisk = locations.filter(l => l.risk_level > 0.4 && l.risk_level <= 0.7).length;
    const lowRisk = locations.filter(l => l.risk_level <= 0.4).length;
    
    document.getElementById('highRiskCount').textContent = highRisk;
    document.getElementById('mediumRiskCount').textContent = mediumRisk;
    document.getElementById('lowRiskCount').textContent = lowRisk;
}

// Route planning functions
function openRouteModal() {
    document.getElementById('routeModal').style.display = 'block';
}

function closeRouteModal() {
    document.getElementById('routeModal').style.display = 'none';
    isSelectingStart = false;
    isSelectingEnd = false;
}

function setStartLocation(lat, lng) {
    document.getElementById('startLocation').value = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    if (startMarker) {
        map.removeLayer(startMarker);
    }
    startMarker = L.marker([lat, lng], {
        icon: L.divIcon({
            className: 'route-marker',
            html: '<div style="background-color: #4CAF50; width: 20px; height: 20px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 5px rgba(0,0,0,0.5);"></div>',
            iconSize: [20, 20],
            iconAnchor: [10, 10]
        })
    }).addTo(map).bindPopup('Başlangıç Noktası').openPopup();
}

function setEndLocation(lat, lng) {
    document.getElementById('endLocation').value = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    if (endMarker) {
        map.removeLayer(endMarker);
    }
    endMarker = L.marker([lat, lng], {
        icon: L.divIcon({
            className: 'route-marker',
            html: '<div style="background-color: #f44336; width: 20px; height: 20px; border-radius: 50%; border: 3px solid white; box-shadow: 0 2px 5px rgba(0,0,0,0.5);"></div>',
            iconSize: [20, 20],
            iconAnchor: [10, 10]
        })
    }).addTo(map).bindPopup('Hedef Nokta').openPopup();
}

function selectStartFromMap() {
    isSelectingStart = true;
    isSelectingEnd = false;
    alert('Haritada başlangıç noktasını seçin');
}

function selectEndFromMap() {
    isSelectingEnd = true;
    isSelectingStart = false;
    alert('Haritada hedef noktayı seçin');
}

// Calculate route with risk analysis
function calculateRoute() {
    const startInput = document.getElementById('startLocation').value.trim();
    const endInput = document.getElementById('endLocation').value.trim();
    
    if (!startInput || !endInput) {
        alert('Lütfen başlangıç ve hedef noktalarını girin');
        return;
    }
    
    // Parse coordinates
    let startLat, startLng, endLat, endLng;
    
    try {
        const startCoords = startInput.split(',').map(s => parseFloat(s.trim()));
        const endCoords = endInput.split(',').map(s => parseFloat(s.trim()));
        
        if (startCoords.length !== 2 || endCoords.length !== 2 || 
            isNaN(startCoords[0]) || isNaN(startCoords[1]) || 
            isNaN(endCoords[0]) || isNaN(endCoords[1])) {
            throw new Error('Geçersiz koordinat formatı');
        }
        
        startLat = startCoords[0];
        startLng = startCoords[1];
        endLat = endCoords[0];
        endLng = endCoords[1];
    } catch (e) {
        alert('Koordinat formatı hatalı. Format: enlem, boylam');
        return;
    }
    
    // Set markers
    setStartLocation(startLat, startLng);
    setEndLocation(endLat, endLng);
    
    // Calculate direct route
    const directRoute = [[startLat, startLng], [endLat, endLng]];
    
    // Analyze route for risks
    const routeRisks = analyzeRouteForRisks(directRoute);
    const hasHighRisk = routeRisks.some(r => r.risk > 0.7);
    
    // Draw direct route
    if (routeLayer) {
        map.removeLayer(routeLayer);
    }
    
    const routePolyline = L.polyline(directRoute, {
        color: hasHighRisk ? '#f44336' : '#4CAF50',
        weight: 4,
        opacity: 0.7
    }).addTo(map);
    
    routeLayer = routePolyline;
    map.fitBounds(routePolyline.getBounds());
    
    // Calculate alternative route if high risk
    let alternativeRoute = null;
    if (hasHighRisk) {
        alternativeRoute = calculateAlternativeRoute(startLat, startLng, endLat, endLng);
    }
    
    // Display results
    displayRouteResult(routeRisks, hasHighRisk, alternativeRoute);
}

// Analyze route for risks
function analyzeRouteForRisks(route) {
    const risks = [];
    const steps = 20; // Number of points to check along route
    
    for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const lat = route[0][0] + (route[1][0] - route[0][0]) * t;
        const lng = route[0][1] + (route[1][1] - route[0][1]) * t;
        
        const proximity = generateVirtualProximity(lat, lng);
        const risk = calculateRiskFromProximity(proximity);
        
        risks.push({
            lat, lng, proximity, risk,
            distance: t * calculateDistance(route[0][0], route[0][1], route[1][0], route[1][1])
        });
    }
    
    return risks;
}

// Calculate alternative route avoiding high-risk areas
function calculateAlternativeRoute(startLat, startLng, endLat, endLng) {
    // Create a waypoint that avoids high-risk areas
    // Simple approach: offset the midpoint
    const midLat = (startLat + endLat) / 2;
    const midLng = (startLng + endLng) / 2;
    
    // Try different offsets to find a safer path
    const offsets = [
        [0.001, 0.001],   // Northeast
        [-0.001, 0.001],  // Northwest
        [0.001, -0.001],  // Southeast
        [-0.001, -0.001]  // Southwest
    ];
    
    let bestWaypoint = null;
    let bestRisk = Infinity;
    
    for (const [latOffset, lngOffset] of offsets) {
        const waypointLat = midLat + latOffset;
        const waypointLng = midLng + lngOffset;
        
        const route1 = [[startLat, startLng], [waypointLat, waypointLng], [endLat, endLng]];
        const risks1 = analyzeRouteForRisks([[startLat, startLng], [waypointLat, waypointLng]]);
        const risks2 = analyzeRouteForRisks([[waypointLat, waypointLng], [endLat, endLng]]);
        
        const avgRisk = [...risks1, ...risks2].reduce((sum, r) => sum + r.risk, 0) / (risks1.length + risks2.length);
        
        if (avgRisk < bestRisk) {
            bestRisk = avgRisk;
            bestWaypoint = [waypointLat, waypointLng];
        }
    }
    
    if (bestWaypoint && bestRisk < 0.7) {
        return [[startLat, startLng], bestWaypoint, [endLat, endLng]];
    }
    
    return null;
}

// Calculate distance between two points (Haversine formula)
function calculateDistance(lat1, lng1, lat2, lng2) {
    const R = 6371; // Earth radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLng/2) * Math.sin(dLng/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

// Display route calculation results
function displayRouteResult(routeRisks, hasHighRisk, alternativeRoute) {
    const resultDiv = document.getElementById('routeResult');
    
    const avgRisk = routeRisks.reduce((sum, r) => sum + r.risk, 0) / routeRisks.length;
    const highRiskPoints = routeRisks.filter(r => r.risk > 0.7).length;
    const totalDistance = calculateDistance(
        routeRisks[0].lat, routeRisks[0].lng,
        routeRisks[routeRisks.length - 1].lat, routeRisks[routeRisks.length - 1].lng
    );
    
    let html = `
        <h3>Rota Analizi</h3>
        <p><strong>Toplam Mesafe:</strong> ${totalDistance.toFixed(2)} km</p>
        <p><strong>Ortalama Risk:</strong> <span class="${avgRisk > 0.7 ? 'route-warning' : ''}">${(avgRisk * 100).toFixed(1)}%</span></p>
        <p><strong>Yüksek Riskli Nokta Sayısı:</strong> ${highRiskPoints}</p>
    `;
    
    if (hasHighRisk) {
        html += `
            <div class="route-warning" style="margin-top: 15px; padding: 10px; background: rgba(244, 67, 54, 0.1); border-left: 3px solid #f44336; border-radius: 4px;">
                <strong>⚠️ Uyarı:</strong> Bu rota üzerinde yüksek riskli (çok taşlı) bölgeler bulunmaktadır!
            </div>
        `;
        
        if (alternativeRoute) {
            const altRisks = [
                ...analyzeRouteForRisks([alternativeRoute[0], alternativeRoute[1]]),
                ...analyzeRouteForRisks([alternativeRoute[1], alternativeRoute[2]])
            ];
            const altAvgRisk = altRisks.reduce((sum, r) => sum + r.risk, 0) / altRisks.length;
            const altDistance = calculateDistance(
                alternativeRoute[0][0], alternativeRoute[0][1],
                alternativeRoute[1][0], alternativeRoute[1][1]
            ) + calculateDistance(
                alternativeRoute[1][0], alternativeRoute[1][1],
                alternativeRoute[2][0], alternativeRoute[2][1]
            );
            
            html += `
                <div class="route-alternative">
                    <h4>🔄 Alternatif Rota Önerisi</h4>
                    <p><strong>Mesafe:</strong> ${altDistance.toFixed(2)} km</p>
                    <p><strong>Ortalama Risk:</strong> ${(altAvgRisk * 100).toFixed(1)}%</p>
                    <button class="btn btn-primary" style="margin-top: 10px;" onclick="showAlternativeRoute(${JSON.stringify(alternativeRoute).replace(/"/g, '&quot;')})">Alternatif Rotayı Göster</button>
                </div>
            `;
        }
    } else {
        html += `
            <div style="margin-top: 15px; padding: 10px; background: rgba(76, 175, 80, 0.1); border-left: 3px solid #4CAF50; border-radius: 4px;">
                <strong>✅ Güvenli:</strong> Bu rota genel olarak güvenli görünüyor.
            </div>
        `;
    }
    
    resultDiv.innerHTML = html;
}

// Show alternative route on map
function showAlternativeRoute(route) {
    if (routeLayer) {
        map.removeLayer(routeLayer);
    }
    
    const altPolyline = L.polyline(route, {
        color: '#9C27B0',
        weight: 4,
        opacity: 0.8,
        dashArray: '10, 5'
    }).addTo(map);
    
    routeLayer = altPolyline;
    map.fitBounds(altPolyline.getBounds());
    
    // Add waypoint marker
    if (route.length > 2) {
        L.marker([route[1][0], route[1][1]], {
            icon: L.divIcon({
                className: 'route-marker',
                html: '<div style="background-color: #9C27B0; width: 18px; height: 18px; border-radius: 50%; border: 2px solid white; box-shadow: 0 2px 5px rgba(0,0,0,0.5);"></div>',
                iconSize: [18, 18],
                iconAnchor: [9, 9]
            })
        }).addTo(map).bindPopup('Alternatif Rota Waypoint');
    }
}

// Gmail authentication
async function gmailAuth() {
    try {
        const response = await fetch('/api/gmail-auth');
        if (response.ok) {
            alert('Gmail bağlantısı başarılı! Konumlar yükleniyor...');
            loadLocations();
        } else {
            alert('Gmail bağlantısı başarısız. Lütfen credentials.json dosyasının mevcut olduğundan emin olun.');
        }
    } catch (error) {
        console.error('Error with Gmail auth:', error);
        alert('Gmail bağlantısı sırasında hata oluştu.');
    }
}

// Generate synthetic data
async function generateSyntheticData() {
    try {
        const response = await fetch('/api/generate-synthetic', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ locations: locations })
        });
        
        const data = await response.json();
        
        if (response.ok) {
            alert(`Başarılı! ${data.count} sentetik veri Firebase'e gönderildi.`);
            loadLocations();
        } else {
            alert('Hata: ' + data.error);
        }
    } catch (error) {
        console.error('Error generating synthetic data:', error);
        alert('Sentetik veri oluşturulurken hata oluştu.');
    }
}

// Event listeners
document.addEventListener('DOMContentLoaded', () => {
    initMap();
    loadLocations();
    
    document.getElementById('refreshBtn').addEventListener('click', loadLocations);
    document.getElementById('routeBtn').addEventListener('click', openRouteModal);
    
    document.getElementById('selectStartBtn').addEventListener('click', selectStartFromMap);
    document.getElementById('selectEndBtn').addEventListener('click', selectEndFromMap);
    document.getElementById('calculateRouteBtn').addEventListener('click', calculateRoute);
    
    document.querySelector('.close').addEventListener('click', closeRouteModal);
    
    // Close modal when clicking outside
    window.onclick = (event) => {
        const modal = document.getElementById('routeModal');
        if (event.target === modal) {
            closeRouteModal();
        }
    };
    
    // Auto-refresh every 30 seconds
    setInterval(() => {
        loadLocations();
        // Only load sensor data if sensors tab is active
        if (document.getElementById('sensorsTab').classList.contains('active')) {
            loadSensorData();
        }
    }, 30000);
    
    // Load sensor data initially
    loadSensorData();
});
