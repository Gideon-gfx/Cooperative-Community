export interface DeliveryMapJob {
  poolId: string;
  pickup: string;
  pickupLat: number;
  pickupLng: number;
  hub: string | null;
  hubLat: number;
  hubLng: number;
  groupName: string;
  distanceKm?: number;
}

export interface DeliveryMapProps {
  jobs: DeliveryMapJob[];
  currentLocation: { latitude: number; longitude: number } | null;
  driverInfo: { fullName: string; phoneNumber: string | null; email: string | null } | null;
  selectedPoolId: string | null;
  onSelectJob: (poolId: string) => void;
}
