import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import * as Location from 'expo-location';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errMsg, money, uploadFile } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Alert } from '../components/feedback';
import { Button, Card, Screen, Sheet, StatusBadge, s } from '../components/ui';
import { pickImage, type PickedFile } from '../components/pickers';
import { Field, SectionTitle } from '../components/widgets';
import DeliveryMap from '../components/DeliveryMap';
import type { DeliveryMapJob } from '../components/DeliveryMap.types';
import { startDeliveryLocationTracking, stopDeliveryLocationTracking } from '../services/delivery-location';

interface Job {
  poolId: string;
  status: string;
  groupName: string;
  currency: string;
  pickup: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  hub: string | null;
  hubLat: number | null;
  hubLng: number | null;
  product: string | null;
  distanceKm?: number;
  orderUnits: number | null;
  orderKg: number | null;
  fee: number;
  receivedKg: number | null;
}

interface Availability {
  available: boolean;
  sharingLocation: boolean;
  activeJobs: number;
  locationUpdatedAt: string | null;
  location: { latitude: number; longitude: number } | null;
}

const emptyLocation: { latitude: number; longitude: number } | null = null;
const emptyJobs: Job[] = [];

export default function Jobs() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [selectedPoolId, setSelectedPoolId] = useState<string | null>(null);
  const [confirmJob, setConfirmJob] = useState<Job | null>(null);
  const [photo, setPhoto] = useState<PickedFile | null>(null);
  const [kg, setKg] = useState('');
  const [busy, setBusy] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [trackedLocation, setTrackedLocation] = useState(emptyLocation);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [backgroundPermissionBlocked, setBackgroundPermissionBlocked] = useState(false);
  const locationSetupAttempted = useRef(false);
  const availability = useQuery({
    queryKey: ['delivery-availability'],
    queryFn: async () => (await api.get<Availability>('/ccgb/transport/me')).data,
    refetchInterval: 15000,
  });
  const jobs = useQuery({
    queryKey: ['jobs'],
    queryFn: async () => (await api.get<{ jobs: Job[] }>('/ccgb/jobs')).data.jobs,
    refetchInterval: 15000,
  });
  const openJobs = useQuery({
    queryKey: ['open-delivery-jobs'],
    enabled: availability.data?.available === true,
    queryFn: async () => (await api.get<{ jobs: Job[] }>('/ccgb/jobs/open')).data.jobs,
    refetchInterval: 10000,
  });

  const assignedJobs = jobs.data ?? emptyJobs;
  const activeJobs = useMemo(() => assignedJobs.filter((job) => job.status !== 'DELIVERED'), [assignedJobs]);
  const completeJobs = useMemo(() => assignedJobs.filter((job) => job.status === 'DELIVERED'), [assignedJobs]);
  const pickupPings = useMemo(
    () => availability.data?.available ? openJobs.data ?? emptyJobs : emptyJobs,
    [availability.data?.available, openJobs.data],
  );
  const sharingLocation = !!availability.data && (availability.data.available || availability.data.activeJobs > 0);
  const mapJobs = useMemo<DeliveryMapJob[]>(() => [...activeJobs, ...pickupPings].flatMap((job) => {
    if (!job.pickup || job.pickupLat == null || job.pickupLng == null || job.hubLat == null || job.hubLng == null) return [];
    return [{
      poolId: job.poolId,
      pickup: job.pickup,
      pickupLat: job.pickupLat,
      pickupLng: job.pickupLng,
      hub: job.hub,
      hubLat: job.hubLat,
      hubLng: job.hubLng,
      groupName: job.groupName,
      ...(job.distanceKm === undefined ? {} : { distanceKm: job.distanceKm }),
    }];
  }), [activeJobs, pickupPings]);
  const savedLocation = availability.data?.location ?? null;
  const currentLocation = sharingLocation ? trackedLocation ?? savedLocation : null;
  const selectedMapPoolId = mapJobs.some((job) => job.poolId === selectedPoolId)
    ? selectedPoolId
    : mapJobs[0]?.poolId ?? null;

  const activateLocation = useCallback(async (requestPermission = false) => {
    setLocationBusy(true);
    setLocationError(null);
    try {
      let permission = await Location.getForegroundPermissionsAsync();
      if (!permission.granted && permission.canAskAgain && (permission.status === 'undetermined' || requestPermission)) {
        permission = await Location.requestForegroundPermissionsAsync();
      }
      if (!permission.granted) {
        setPermissionBlocked(true);
        setLocationError(Platform.OS === 'web'
          ? 'Allow location for this site in your browser settings, then return here.'
          : 'Allow location for ÀJỌ in your device settings, then return here.');
        return;
      }
      setPermissionBlocked(false);
      setBackgroundPermissionBlocked(false);

      let backgroundGranted = false;
      if (Platform.OS !== 'web') {
        let backgroundPermission = await Location.getBackgroundPermissionsAsync();
        if (!backgroundPermission.granted && backgroundPermission.status === 'undetermined') {
          backgroundPermission = await Location.requestBackgroundPermissionsAsync();
        }
        backgroundGranted = backgroundPermission.granted;
        setBackgroundPermissionBlocked(!backgroundGranted);
      }

      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setTrackedLocation(coordinates);

      if ((availability.data?.activeJobs ?? 0) > 0 && !availability.data?.available) {
        await api.patch('/ccgb/transport/location', coordinates);
      } else {
        await api.patch('/ccgb/transport/availability', { available: true, ...coordinates });
      }

      if (Platform.OS !== 'web' && backgroundGranted) {
        try {
          await startDeliveryLocationTracking();
        } catch (error) {
          setLocationError(`Location is active while this screen is open. Background sharing could not start: ${errMsg(error)}`);
        }
      } else if (Platform.OS !== 'web' && !backgroundGranted) {
        setLocationError('Location is active while this screen is open. Allow background location to keep receiving pickups when the app is minimized.');
      }

      await Promise.all([
        qc.invalidateQueries({ queryKey: ['delivery-availability'] }),
        qc.invalidateQueries({ queryKey: ['open-delivery-jobs'] }),
      ]);
    } catch (error) {
      setLocationError(errMsg(error));
    } finally {
      setLocationBusy(false);
    }
  }, [availability.data, qc]);

  const allowLocation = useCallback(async () => {
    try {
      const permission = await Location.getForegroundPermissionsAsync();
      if (!permission.canAskAgain && Platform.OS !== 'web') {
        await Linking.openSettings();
        return;
      }
      await activateLocation(true);
    } catch (error) {
      setLocationError(errMsg(error));
    }
  }, [activateLocation]);

  useEffect(() => {
    if (user?.role !== 'TRANSPORTER' || !availability.data || locationSetupAttempted.current) return;
    locationSetupAttempted.current = true;
    void activateLocation();
  }, [user?.role, availability.data, activateLocation]);

  useEffect(() => {
    if (!sharingLocation) return undefined;
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;
    Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, timeInterval: 15000, distanceInterval: 30 },
      (position) => {
        const coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        setTrackedLocation(coordinates);
        setLocationError(null);
        void api.patch('/ccgb/transport/location', coordinates).catch((error: unknown) => {
          setLocationError(errMsg(error));
        });
      },
    ).then((watch) => {
      if (cancelled) watch.remove();
      else subscription = watch;
    }).catch((error: unknown) => {
      if (!cancelled) setLocationError(errMsg(error));
    });
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [sharingLocation]);

  useEffect(() => {
    if (!availability.data || sharingLocation || Platform.OS === 'web') return;
    stopDeliveryLocationTracking().catch((error: unknown) => {
      setLocationError(errMsg(error));
    });
  }, [availability.data, sharingLocation]);

  if (user?.role !== 'TRANSPORTER') {
    return <Screen><Card><Text style={s.h3}>Transporter account required</Text><Text style={s.muted}>Delivery jobs are available to approved transporter accounts.</Text></Card></Screen>;
  }
  const invalidateDelivery = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['delivery-availability'] }),
      qc.invalidateQueries({ queryKey: ['jobs'] }),
      qc.invalidateQueries({ queryKey: ['open-delivery-jobs'] }),
    ]);
  };

  const accept = async (job: Job) => {
    setBusy(true);
    try {
      await api.post(`/ccgb/jobs/${job.poolId}/accept`);
      setSelectedPoolId(job.poolId);
      await invalidateDelivery();
      Alert.alert('Pickup accepted', `You are assigned to deliver ${job.product} for ${job.groupName}.`);
    } catch (error) {
      Alert.alert('Could not accept pickup', errMsg(error));
      await invalidateDelivery();
    } finally {
      setBusy(false);
    }
  };

  const directions = async (job: Job) => {
    if (!job.pickup || job.pickupLat == null || job.pickupLng == null || job.hubLat == null || job.hubLng == null) {
      Alert.alert('Exact route unavailable', 'This delivery does not have complete GPS pickup and drop-off coordinates.');
      return;
    }
    const start = currentLocation ?? { latitude: job.pickupLat, longitude: job.pickupLng };
    const route = [start, { latitude: job.pickupLat, longitude: job.pickupLng }, { latitude: job.hubLat, longitude: job.hubLng }]
      .map((point) => `${point.latitude},${point.longitude}`).join(';');
    try {
      await Linking.openURL(`https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${encodeURIComponent(route)}`);
    } catch (error) {
      Alert.alert('Could not open directions', errMsg(error));
    }
  };

  const confirmDelivery = async () => {
    if (!confirmJob || !photo) return;
    setBusy(true);
    try {
      const { data } = await api.post(`/ccgb/pools/${confirmJob.poolId}/confirm-delivery`, {
        proofUrl: await uploadFile(photo),
        receivedKg: kg ? Number(kg) : undefined,
      });
      Alert.alert(data.short ? 'Delivered: short' : 'Delivered', data.short ? 'The weight is below the order. The supplier will be paid for what arrived.' : 'Thank you. The collector will pay your fee.');
      setConfirmJob(null);
      setPhoto(null);
      setKg('');
      if ((availability.data?.activeJobs ?? 0) <= 1) {
        const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        const coordinates = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        setTrackedLocation(coordinates);
        await api.patch('/ccgb/transport/availability', { available: true, ...coordinates });
      }
      await invalidateDelivery();
    } catch (error) {
      Alert.alert('Could not confirm delivery', errMsg(error));
    } finally {
      setBusy(false);
    }
  };

  const renderJob = (job: Job, open: boolean) => (
    <Card key={job.poolId} style={{ gap: 8, borderColor: selectedMapPoolId === job.poolId ? '#c2410c' : undefined }}>
      <View style={s.row}>
        <Text style={s.h3}>{job.groupName}</Text>
        <StatusBadge status={open ? 'NEW PICKUP' : job.status} />
      </View>
      <Text style={s.body}>📍 Pickup: <Text style={{ fontWeight: '700' }}>{job.pickup ?? 'Location not set'}</Text></Text>
      <Text style={s.body}>🏁 Drop-off: <Text style={{ fontWeight: '700' }}>{job.hub}</Text></Text>
      <Text style={s.body}>{job.orderUnits} × {job.product ?? 'Food'}{job.orderKg ? ` · ${job.orderKg} kg` : ''}</Text>
      <Text style={s.body}>Fee: <Text style={{ fontWeight: '800' }}>{money(job.fee, job.currency)}</Text> · paid by the collector after delivery</Text>
      {open && job.distanceKm != null && <Text style={s.muted}>About {job.distanceKm.toFixed(1)} km straight-line to pickup</Text>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button style={{ flex: 1 }} title="Show on map" variant="outline" onPress={() => setSelectedPoolId(job.poolId)} />
        <Button style={{ flex: 1 }} title="Directions" variant="outline" onPress={() => void directions(job)} disabled={job.pickupLat == null || job.hubLat == null} />
      </View>
      {open && <Button title={`Accept pickup · ${money(job.fee, job.currency)}`} loading={busy} onPress={() => void accept(job)} />}
      {!open && job.status !== 'DELIVERED' && <Button title="Confirm delivery" onPress={() => setConfirmJob(job)} />}
    </Card>
  );

  return (
    <Screen>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Text style={s.h1}>Delivery centre</Text>
          <Text style={s.muted}>Your live map and pickup activity.</Text>
        </View>
        <Button title="Refresh" icon="refresh-outline" variant="outline" onPress={() => void invalidateDelivery()} />
      </View>

      <DeliveryMap
        jobs={mapJobs}
        currentLocation={currentLocation}
        driverInfo={user ? { fullName: user.fullName, phoneNumber: user.phoneNumber, email: user.email } : null}
        selectedPoolId={selectedMapPoolId}
        onSelectJob={setSelectedPoolId}
      />

      <Card style={{ gap: 10 }}>
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Text style={s.h3}>
              {locationBusy ? 'Finding your location…' : availability.data?.activeJobs ? '🚚 Delivery in progress' : availability.data?.available ? '🟢 Finding nearby pickups' : '📍 Location needed'}
            </Text>
            <Text style={s.muted}>
              {availability.data?.activeJobs ? `${availability.data.activeJobs} delivery${availability.data.activeJobs === 1 ? '' : 'ies'} in progress` : 'Pickup matching starts when location access is available.'}
            </Text>
          </View>
        </View>
        <Text style={s.muted}>
          Entering the delivery centre enables pickup matching. Location is shared while matching or completing a delivery. {Platform.OS === 'web' ? 'Keep this screen open to receive live updates.' : 'Background sharing continues when allowed in device settings.'} Pickups are within 50 km.
        </Text>
        {permissionBlocked && (
          <Button title="Allow location" icon="location-outline" variant="accent" loading={locationBusy} onPress={() => void allowLocation()} />
        )}
        {locationError && !permissionBlocked && (
          <Button
            title={backgroundPermissionBlocked ? 'Open location settings' : 'Retry location'}
            icon={backgroundPermissionBlocked ? 'settings-outline' : 'refresh-outline'}
            variant="outline"
            loading={locationBusy}
            onPress={() => {
              if (backgroundPermissionBlocked) void Linking.openSettings().catch((error: unknown) => setLocationError(errMsg(error)));
              else void activateLocation();
            }}
          />
        )}
        {locationBusy && !availability.data?.available && <Text style={s.muted}>Waiting for location access…</Text>}
        {locationError && <Text style={{ color: '#b91c1c' }}>Location access/update: {locationError}</Text>}
      </Card>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[
          { label: 'Active', value: activeJobs.length, color: '#c2410c' },
          { label: 'Nearby', value: pickupPings.length, color: '#2563eb' },
          { label: 'Delivered', value: completeJobs.length, color: '#15803d' },
        ].map((item) => (
          <Card key={item.label} style={{ flex: 1, padding: 12, borderColor: item.color, gap: 2 }}>
            <Text style={{ fontSize: 22, fontWeight: '800', color: item.color }}>{item.value}</Text>
            <Text style={s.muted}>{item.label}</Text>
          </Card>
        ))}
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 16 }}>
        <Text style={s.muted}>🔵 You</Text>
        <Text style={s.muted}>🔴 Pickup</Text>
        <Text style={s.muted}>🟢 Drop-off</Text>
      </View>

      {(jobs.isError || availability.isError) && <Text style={s.muted}>Delivery status is temporarily unavailable. Reconnecting in the background…</Text>}
      {(availability.isLoading || jobs.isLoading) && <Text style={s.muted}>Loading your delivery activity…</Text>}

      {activeJobs.length > 0 && (
        <>
          <SectionTitle>Active deliveries</SectionTitle>
          {activeJobs.map((job) => renderJob(job, false))}
        </>
      )}

      <SectionTitle>Nearby pickup pings</SectionTitle>
      {!availability.data?.available && !availability.data?.activeJobs && <Text style={s.muted}>Allow location access to find pickups near you.</Text>}
      {availability.data?.available && openJobs.isError && <Text style={s.muted}>Nearby pickups are temporarily unavailable. Reconnecting in the background…</Text>}
      {availability.data?.available && pickupPings.length === 0 && <Text style={s.muted}>No open pickups nearby right now. New pings refresh automatically.</Text>}
      {pickupPings.map((job) => renderJob(job, true))}

      {completeJobs.length > 0 && (
        <>
          <SectionTitle>Recently delivered</SectionTitle>
          {completeJobs.slice(0, 5).map((job) => (
            <Card key={job.poolId} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={s.body}>{job.groupName} · {job.product ?? 'Food'}</Text>
              <StatusBadge status="DELIVERED" />
            </Card>
          ))}
        </>
      )}

      <Sheet title="Confirm delivery" visible={!!confirmJob} onClose={() => setConfirmJob(null)}>
        <View style={{ gap: 10 }}>
          <Text style={s.body}>Take a photo of the delivered goods at the community collection point.</Text>
          <Button title={photo ? `📷 ${photo.name}` : '📷 Choose photo'} variant="outline" onPress={async () => setPhoto(await pickImage())} />
          <Field label={`Weight received in kg (ordered ${confirmJob?.orderKg ?? ''} kg)`} value={kg} onChangeText={setKg} keyboardType="numeric" />
          <Button title="Confirm delivery" loading={busy} disabled={!photo} onPress={() => void confirmDelivery()} />
        </View>
      </Sheet>
    </Screen>
  );
}
