import { useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';
import { divIcon } from 'leaflet';
import { CircleMarker, MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import type { DeliveryMapProps } from './DeliveryMap.types';

type Point = [number, number];
const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function FitPoints({ points, pointKey, hasLocation, location }: { points: Point[]; pointKey: string; hasLocation: boolean; location: Point | null }) {
  const map = useMap();
  const hadLocation = useRef(false);
  const previousJobKey = useRef<string | null>(null);
  const locationRef = useRef(location);
  useEffect(() => {
    locationRef.current = location;
  }, [location]);
  useEffect(() => {
    if (previousJobKey.current !== pointKey) {
      previousJobKey.current = pointKey;
      if (points.length === 1) map.setView(points[0], 14);
      else if (points.length > 1) map.fitBounds(points, { padding: [36, 36], maxZoom: 14 });
    } else if (hasLocation && !hadLocation.current && locationRef.current) {
      map.setView(locationRef.current, 14);
    }
    hadLocation.current = hasLocation;
  }, [map, pointKey, points, hasLocation, location]);
  return null;
}

export default function DeliveryMap({ jobs, currentLocation, driverInfo, selectedPoolId, onSelectJob }: DeliveryMapProps) {
  const jobPoints = useMemo<Point[]>(() => jobs.flatMap((job) => [
    [job.pickupLat, job.pickupLng] as Point,
    [job.hubLat, job.hubLng] as Point,
  ]), [jobs]);
  const location = useMemo<Point | null>(() => currentLocation
    ? [currentLocation.latitude, currentLocation.longitude]
    : null, [currentLocation]);
  const center: Point = currentLocation
    ? [currentLocation.latitude, currentLocation.longitude]
    : jobPoints[0] ?? [0, 0];
  const pointKey = jobPoints.map(([lat, lng]) => `${lat},${lng}`).join('|');
  const driverIcon = useMemo(() => divIcon({
    className: '',
    html: '<div style="width:42px;height:42px;border:3px solid white;border-radius:50%;background:#2563eb;box-shadow:0 2px 8px #0006;text-align:center;line-height:36px;font-size:22px">🚗</div>',
    iconSize: [42, 42],
    iconAnchor: [21, 21],
  }), []);

  return (
    <View style={{ height: 360, width: '100%', overflow: 'hidden', borderRadius: 18 }}>
      <MapContainer center={center} zoom={currentLocation || jobPoints.length ? 13 : 2} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
          url={OSM_TILES}
          maxZoom={19}
        />
        <FitPoints points={jobPoints} pointKey={pointKey} hasLocation={!!location} location={location} />
        {currentLocation && (
          <Marker position={[currentLocation.latitude, currentLocation.longitude]} icon={driverIcon} title={`Driver · ${driverInfo?.fullName ?? 'Your account'}`}>
            <Popup>
              <div>
                <strong>🚗 Driver · {driverInfo?.fullName ?? 'Your account'}</strong><br />
                Phone: {driverInfo?.phoneNumber || 'Not added'}<br />
                Email: {driverInfo?.email || 'Not added'}
              </div>
            </Popup>
          </Marker>
        )}
        {jobs.map((job) => (
          <CircleMarker
            key={`${job.poolId}-pickup`}
            center={[job.pickupLat, job.pickupLng]}
            radius={selectedPoolId === job.poolId ? 12 : 9}
            pathOptions={{ color: '#991b1b', fillColor: selectedPoolId === job.poolId ? '#c2410c' : '#dc2626', fillOpacity: 0.9 }}
            eventHandlers={{ click: () => onSelectJob(job.poolId) }}
          >
            <Popup>
              <div><strong>Pickup · {job.pickup}</strong><br />{job.groupName} · {job.distanceKm?.toFixed(1) ?? '—'} km away</div>
            </Popup>
          </CircleMarker>
        ))}
        {jobs.map((job) => (
          <CircleMarker
            key={`${job.poolId}-dropoff`}
            center={[job.hubLat, job.hubLng]}
            radius={8}
            pathOptions={{ color: '#166534', fillColor: '#16a34a', fillOpacity: 0.9 }}
            eventHandlers={{ click: () => onSelectJob(job.poolId) }}
          >
            <Popup><div><strong>Drop-off · {job.groupName}</strong><br />{job.hub ?? 'Community collection point'}</div></Popup>
          </CircleMarker>
        ))}
      </MapContainer>
    </View>
  );
}
