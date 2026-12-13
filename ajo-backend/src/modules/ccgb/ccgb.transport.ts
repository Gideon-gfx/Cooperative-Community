import { prisma } from '../../lib/prisma';
import { HttpError } from '../../lib/errors';
import { naira, safeSmsAndEmail } from '../../lib/notify';
import { safePush } from '../../services/push.service';
import { haversineDistanceKm } from './ccgb.logistics';

export const DELIVERY_JOB_RADIUS_KM = 50;
export const TRANSPORTER_LOCATION_MAX_AGE_MS = 2 * 60 * 1000;

export interface Coordinates {
  latitude: number;
  longitude: number;
}

const isValidCoordinates = ({ latitude, longitude }: Coordinates) =>
  Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
  && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;

async function activeDeliveryCount(userId: string) {
  return prisma.foodPool.count({ where: { driverId: userId, status: { in: ['LOCKED', 'DISPATCHED'] } } });
}

export async function transportAvailability(userId: string) {
  const [user, activeJobs] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { transporterAvailable: true, transporterLat: true, transporterLng: true, transporterLocationUpdatedAt: true },
    }),
    activeDeliveryCount(userId),
  ]);
  if (!user) throw new HttpError(404, 'Transporter not found');
  return {
    available: user.transporterAvailable,
    sharingLocation: user.transporterAvailable || activeJobs > 0,
    activeJobs,
    locationUpdatedAt: user.transporterLocationUpdatedAt,
    location: (!user.transporterAvailable && activeJobs === 0) || user.transporterLat == null || user.transporterLng == null
      ? null
      : { latitude: user.transporterLat, longitude: user.transporterLng },
  };
}

export async function setTransportAvailability(userId: string, available: boolean, coordinates?: Coordinates) {
  if (available) {
    if (await activeDeliveryCount(userId) > 0) throw new HttpError(409, 'Finish your active delivery before going online for another pickup');
    if (!coordinates || !isValidCoordinates(coordinates)) throw new HttpError(400, 'A valid GPS location is required to go online');
    await prisma.user.update({
      where: { id: userId },
      data: {
        transporterAvailable: true,
        transporterLat: coordinates.latitude,
        transporterLng: coordinates.longitude,
        transporterLocationUpdatedAt: new Date(),
      },
    });
  } else {
    const activeJobs = await activeDeliveryCount(userId);
    await prisma.user.update({
      where: { id: userId },
      data: {
        transporterAvailable: false,
        ...(activeJobs === 0 ? { transporterLat: null, transporterLng: null, transporterLocationUpdatedAt: null } : {}),
      },
    });
  }
  return transportAvailability(userId);
}

export async function updateTransportLocation(userId: string, coordinates: Coordinates) {
  if (!isValidCoordinates(coordinates)) throw new HttpError(400, 'Enter a valid GPS location');
  const [user, activeJobs] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { transporterAvailable: true } }),
    activeDeliveryCount(userId),
  ]);
  if (!user) throw new HttpError(404, 'Transporter not found');
  if (!user.transporterAvailable && activeJobs === 0) throw new HttpError(409, 'Go online before sharing your location');
  return prisma.user.update({
    where: { id: userId },
    data: {
      transporterLat: coordinates.latitude,
      transporterLng: coordinates.longitude,
      transporterLocationUpdatedAt: new Date(),
    },
    select: { transporterLocationUpdatedAt: true },
  });
}

export async function clearTransportLocationIfOffline(userId: string) {
  const [user, activeJobs] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { transporterAvailable: true } }),
    activeDeliveryCount(userId),
  ]);
  if (user && !user.transporterAvailable && activeJobs === 0) {
    await prisma.user.update({
      where: { id: userId },
      data: { transporterLat: null, transporterLng: null, transporterLocationUpdatedAt: null },
    });
  }
}

async function availableTransporter(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { transporterAvailable: true, transporterLat: true, transporterLng: true, transporterLocationUpdatedAt: true },
  });
  if (!user?.transporterAvailable || user.transporterLat == null || user.transporterLng == null
    || !user.transporterLocationUpdatedAt
    || Date.now() - user.transporterLocationUpdatedAt.getTime() > TRANSPORTER_LOCATION_MAX_AGE_MS) {
    throw new HttpError(409, 'Go online and enable fresh location updates before accepting delivery pings');
  }
  return user;
}

function distanceToJob(user: { transporterLat: number | null; transporterLng: number | null }, job: { supplierLat: number | null; supplierLng: number | null }) {
  if (user.transporterLat == null || user.transporterLng == null || job.supplierLat == null || job.supplierLng == null) return Infinity;
  return haversineDistanceKm(user.transporterLat, user.transporterLng, job.supplierLat, job.supplierLng);
}

export async function openDeliveryJobs(userId: string) {
  const transporter = await prisma.user.findUnique({
    where: { id: userId },
    select: { transporterAvailable: true, transporterLat: true, transporterLng: true, transporterLocationUpdatedAt: true },
  });
  if (!transporter?.transporterAvailable || transporter.transporterLat == null || transporter.transporterLng == null
    || !transporter.transporterLocationUpdatedAt
    || Date.now() - transporter.transporterLocationUpdatedAt.getTime() > TRANSPORTER_LOCATION_MAX_AGE_MS) return [];

  const pools = await prisma.foodPool.findMany({
    where: { status: 'LOCKED', driverId: null, communityHubLat: { not: null }, communityHubLng: { not: null } },
    include: {
      group: { select: { name: true, currency: true } },
      winningProduct: { include: { supplier: { select: { businessName: true, locationLat: true, locationLng: true } } } },
    },
    orderBy: { createdAt: 'asc' },
    take: 100,
  });

  return pools.flatMap((pool) => {
    const supplier = pool.winningProduct?.supplier;
    if (!pool.winningProduct || supplier?.locationLat == null || supplier?.locationLng == null
      || pool.communityHubLat == null || pool.communityHubLng == null) return [];
    const distanceKm = distanceToJob(transporter, { supplierLat: supplier.locationLat, supplierLng: supplier.locationLng });
    if (distanceKm > DELIVERY_JOB_RADIUS_KM) return [];
    return [{
      poolId: pool.id,
      status: pool.status,
      groupName: pool.group.name,
      currency: pool.group.currency,
      pickup: supplier.businessName,
      pickupLat: supplier.locationLat,
      pickupLng: supplier.locationLng,
      hub: pool.communityHubAddr,
      hubLat: pool.communityHubLat,
      hubLng: pool.communityHubLng,
      product: pool.winningProduct.name,
      orderUnits: pool.orderUnits,
      orderKg: pool.orderKg,
      fee: pool.transportFee,
      distanceKm: Math.round(distanceKm * 10) / 10,
    }];
  }).sort((a, b) => a.distanceKm - b.distanceKm);
}

export async function pingNearbyTransporters(input: {
  poolId: string;
  pickup: string;
  pickupLat: number;
  pickupLng: number;
  fee: number;
  currency: string;
}) {
  const drivers = await prisma.user.findMany({
    where: { role: 'TRANSPORTER', transporterAvailable: true, transporterLat: { not: null }, transporterLng: { not: null } },
    select: { id: true, transporterLat: true, transporterLng: true, transporterLocationUpdatedAt: true },
  });
  const nearby = drivers.flatMap((driver) => {
    if (driver.transporterLat == null || driver.transporterLng == null || !driver.transporterLocationUpdatedAt
      || Date.now() - driver.transporterLocationUpdatedAt.getTime() > TRANSPORTER_LOCATION_MAX_AGE_MS) return [];
    const distanceKm = haversineDistanceKm(driver.transporterLat, driver.transporterLng, input.pickupLat, input.pickupLng);
    return distanceKm <= DELIVERY_JOB_RADIUS_KM ? [{ id: driver.id, distanceKm }] : [];
  });
  await Promise.all(nearby.map(({ id, distanceKm }) => safePush(id, {
    title: 'New ÀJỌ delivery nearby',
    body: `Pickup from ${input.pickup} · about ${distanceKm.toFixed(1)} km away · fee ${naira(input.fee, input.currency)}`,
    data: { poolId: input.poolId, screen: 'delivery' },
  })));
}

export async function acceptDeliveryJob(userId: string, poolId: string) {
  const transporter = await availableTransporter(userId);
  const pool = await prisma.foodPool.findUnique({
    where: { id: poolId },
    include: {
      group: { include: { admin: true } },
      winningProduct: { include: { supplier: true } },
    },
  });
  if (!pool || pool.status !== 'LOCKED' || pool.driverId) throw new HttpError(409, 'This pickup ping is no longer available');
  const supplier = pool.winningProduct?.supplier;
  if (!supplier || supplier.locationLat == null || supplier.locationLng == null
    || pool.communityHubLat == null || pool.communityHubLng == null) {
    throw new HttpError(409, 'This delivery is missing a verified pickup or drop-off location');
  }
  const distanceKm = distanceToJob(transporter, { supplierLat: supplier.locationLat, supplierLng: supplier.locationLng });
  if (distanceKm > DELIVERY_JOB_RADIUS_KM) throw new HttpError(403, 'This pickup is outside your 50 km service area');

  await prisma.$transaction(async (tx) => {
    const wentOffline = await tx.user.updateMany({
      where: { id: userId, transporterAvailable: true, transporterLocationUpdatedAt: transporter.transporterLocationUpdatedAt },
      data: { transporterAvailable: false },
    });
    if (wentOffline.count === 0) throw new HttpError(409, 'Your online status changed. Refresh delivery pings and try again.');
    const claimed = await tx.foodPool.updateMany({
      where: { id: poolId, status: 'LOCKED', driverId: null },
      data: { driverId: userId, status: 'DISPATCHED' },
    });
    if (claimed.count === 0) throw new HttpError(409, 'Another transporter accepted this pickup first');
    const order = await tx.foodPurchaseOrder.updateMany({
      where: { poolId, driverId: null },
      data: { driverId: userId, status: 'DISPATCHED' },
    });
    if (order.count === 0) throw new HttpError(409, 'The delivery order is no longer available');
  });

  await safeSmsAndEmail(
    pool.group.admin.phoneNumber,
    pool.group.admin.email,
    'ÀJỌ transporter accepted delivery',
    `A transporter has accepted the food delivery for ${pool.group.name}.`,
  );
  return { accepted: true, poolId, status: 'DISPATCHED' };
}
