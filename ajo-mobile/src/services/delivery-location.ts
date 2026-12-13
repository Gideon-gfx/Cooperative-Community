import { isAxiosError } from 'axios';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { api, getToken, setToken, TOKEN_KEY } from '../api/client';
import { secureStorage } from '../storage/secureStorage';

export const DELIVERY_LOCATION_TASK = 'ajo-delivery-location-updates';

if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(DELIVERY_LOCATION_TASK)) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(DELIVERY_LOCATION_TASK, async ({ data, error }) => {
    if (error) {
      console.error('[delivery-location] Background location task failed:', error.message);
      return;
    }

    const locations = data?.locations;
    if (!locations?.length) return;
    const latest = locations[locations.length - 1];

    try {
      let token = getToken();
      if (!token) {
        token = await secureStorage.getItemAsync(TOKEN_KEY);
        if (token) setToken(token);
      }
      if (!token) {
        await stopDeliveryLocationTracking();
        return;
      }
      await api.patch('/ccgb/transport/location', {
        latitude: latest.coords.latitude,
        longitude: latest.coords.longitude,
      });
    } catch (taskError) {
      console.error('[delivery-location] Could not sync transporter location:', taskError);
      if (isAxiosError(taskError) && [401, 403, 409].includes(taskError.response?.status ?? 0)) {
        try {
          await stopDeliveryLocationTracking();
        } catch (stopError) {
          console.error('[delivery-location] Could not stop inactive tracking:', stopError);
        }
      }
    }
  });
}

export async function startDeliveryLocationTracking() {
  if (Platform.OS === 'web') return;
  if (!(await TaskManager.isAvailableAsync())) throw new Error('Background location is not available in this app build.');
  const permission = await Location.getBackgroundPermissionsAsync();
  if (!permission.granted) throw new Error('Allow background location to stay available for deliveries.');
  if (await Location.hasStartedLocationUpdatesAsync(DELIVERY_LOCATION_TASK)) return;

  await Location.startLocationUpdatesAsync(DELIVERY_LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: 15000,
    distanceInterval: 30,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'ÀJỌ delivery location active',
      notificationBody: 'Location is shared while finding pickups or completing a delivery.',
      notificationColor: '#c2410c',
    },
  });
}

export async function stopDeliveryLocationTracking() {
  if (Platform.OS === 'web') return;
  if (await Location.hasStartedLocationUpdatesAsync(DELIVERY_LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(DELIVERY_LOCATION_TASK);
  }
}
