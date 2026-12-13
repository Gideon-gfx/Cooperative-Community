import { useCallback, useEffect, useRef } from 'react';
import { View } from 'react-native';
import WebView, { type WebViewMessageEvent } from 'react-native-webview';
import type { DeliveryMapProps } from './DeliveryMap.types';

const MAP_HTML = `<!doctype html>
<html>
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
    <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
    <style>
      html, body, #map { width: 100%; height: 100%; margin: 0; padding: 0; }
      .leaflet-control-attribution { font-size: 10px !important; }
    </style>
  </head>
  <body>
    <div id="map"></div>
    <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
    <script>
      const map = L.map('map', { zoomControl: true }).setView([0, 0], 2);
      const attribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution }).addTo(map);
      const driverIcon = L.divIcon({
        className: '',
        html: '<div style="width:42px;height:42px;border:3px solid white;border-radius:50%;background:#2563eb;box-shadow:0 2px 8px #0006;text-align:center;line-height:36px;font-size:22px">🚗</div>',
        iconSize: [42, 42],
        iconAnchor: [21, 21]
      });

      const jobLayer = L.layerGroup().addTo(map);
      let currentMarker = null;
      let previousJobKey = '';
      let previousLocationKey = '';
      let previousSelection = null;
      const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      })[char]);

      window.updateDeliveryMap = (data) => {
        jobLayer.clearLayers();
        const points = [];
        for (const job of data.jobs) {
          const pickup = [job.pickupLat, job.pickupLng];
          const dropoff = [job.hubLat, job.hubLng];
          points.push(pickup, dropoff);
          const selected = data.selectedPoolId === job.poolId;
          const pickupMarker = L.circleMarker(pickup, {
            radius: selected ? 11 : 8, color: selected ? '#c2410c' : '#991b1b',
            fillColor: selected ? '#f26b1d' : '#dc2626', fillOpacity: 0.95
          }).addTo(jobLayer);
          pickupMarker.bindPopup('<strong>Pickup</strong><br>' + escapeHtml(job.pickup) + '<br>' + escapeHtml(job.groupName));
          pickupMarker.on('click', () => window.ReactNativeWebView.postMessage(job.poolId));
          L.circleMarker(dropoff, {
            radius: 7, color: '#166534', fillColor: '#16a34a', fillOpacity: 0.95
          }).bindPopup('<strong>Drop-off</strong><br>' + escapeHtml(job.hub || 'Community collection point') + '<br>' + escapeHtml(job.groupName)).addTo(jobLayer);
        }

        if (data.currentLocation) {
          const location = [data.currentLocation.latitude, data.currentLocation.longitude];
          if (!currentMarker) {
            currentMarker = L.marker(location, { icon: driverIcon }).addTo(map);
          } else {
            currentMarker.setLatLng(location);
          }
          const driver = data.driverInfo;
          currentMarker.bindPopup(
            '<strong>🚗 Driver · ' + escapeHtml(driver?.fullName || 'Your account') + '</strong><br>' +
            'Phone: ' + escapeHtml(driver?.phoneNumber || 'Not added') + '<br>' +
            'Email: ' + escapeHtml(driver?.email || 'Not added')
          );
        } else if (currentMarker) {
          map.removeLayer(currentMarker);
          currentMarker = null;
        }

        const jobKey = JSON.stringify(data.jobs.map((job) => [job.poolId, job.pickupLat, job.pickupLng, job.hubLat, job.hubLng]));
        const locationKey = data.currentLocation ? JSON.stringify(data.currentLocation) : '';
        if (jobKey !== previousJobKey && points.length) {
          map.fitBounds(points, { padding: [32, 32], maxZoom: 14 });
        } else if (!previousLocationKey && locationKey && !points.length) {
          map.setView([data.currentLocation.latitude, data.currentLocation.longitude], 14);
        } else if (data.selectedPoolId && data.selectedPoolId !== previousSelection) {
          const selectedJob = data.jobs.find((job) => job.poolId === data.selectedPoolId);
          if (selectedJob) map.setView([selectedJob.pickupLat, selectedJob.pickupLng], 14);
        }
        previousJobKey = jobKey;
        previousLocationKey = locationKey;
        previousSelection = data.selectedPoolId;
      };
    </script>
  </body>
</html>`;

export default function DeliveryMap({ jobs, currentLocation, driverInfo, selectedPoolId, onSelectJob }: DeliveryMapProps) {
  const webView = useRef<WebView<unknown>>(null);
  const loaded = useRef(false);
  const mapData = JSON.stringify({ jobs, currentLocation, driverInfo, selectedPoolId }).replace(/</g, '\\u003c');

  const updateMap = useCallback(() => {
    webView.current?.injectJavaScript(`window.updateDeliveryMap(${mapData}); true;`);
  }, [mapData]);

  useEffect(() => {
    if (loaded.current) updateMap();
  }, [updateMap]);

  const onMessage = (event: WebViewMessageEvent) => {
    const poolId = event.nativeEvent.data;
    if (jobs.some((job) => job.poolId === poolId)) onSelectJob(poolId);
  };

  return (
    <View style={{ height: 360, width: '100%', overflow: 'hidden', borderRadius: 18, backgroundColor: '#e8e4dc' }}>
      <WebView<unknown>
        ref={webView}
        source={{ html: MAP_HTML }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        onLoadEnd={() => {
          loaded.current = true;
          updateMap();
        }}
        onMessage={onMessage}
        style={{ flex: 1, backgroundColor: '#e8e4dc' }}
      />
    </View>
  );
}
