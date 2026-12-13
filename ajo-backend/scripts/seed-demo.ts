// Creates or updates demo accounts for MEMBER, COLLECTOR, and TRANSPORTER roles.
// Remote databases require the explicit --confirm-production flag.
import 'dotenv/config';
import { UserRole } from '@prisma/client';
import { closeMongoConnection } from '../src/lib/mongodb';
import { createEmailUser, findUserByEmail, findUserByPhone, updateUserById } from '../src/lib/mongo-users';
import { ensureEmailUniqueIndex, prisma } from '../src/lib/prisma';
import { hashPassword, hashPin } from '../src/lib/security';

interface DemoAccount {
  role: Extract<UserRole, 'MEMBER' | 'COLLECTOR' | 'TRANSPORTER'>;
  fullName: string;
  email: string;
  phoneNumber: string;
  password: string;
  pin: string;
  collectorApproved?: boolean;
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    role: 'MEMBER',
    fullName: 'Demo Member',
    email: 'member@demo.ccajo.com',
    phoneNumber: '+2348000000011',
    password: 'DemoPass123!',
    pin: '1234',
  },
  {
    role: 'COLLECTOR',
    fullName: 'Demo Collector',
    email: 'collector@demo.ccajo.com',
    phoneNumber: '+2348000000012',
    password: 'DemoPass123!',
    pin: '1234',
    collectorApproved: true,
  },
  {
    role: 'TRANSPORTER',
    fullName: 'Demo Transporter',
    email: 'transporter@demo.ccajo.com',
    phoneNumber: '+2348000000013',
    password: 'DemoPass123!',
    pin: '1234',
  },
];

function isLocalDatabase(uri: string): boolean {
  const hostname = new URL(uri).hostname.toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

async function upsertDemoAccount(account: DemoAccount): Promise<void> {
  const passwordHash = await hashPassword(account.password);
  const pinHash = hashPin(account.pin);
  const existing = (await findUserByEmail(account.email)) ?? (await findUserByPhone(account.phoneNumber));

  if (existing) {
    await updateUserById(existing.id, {
      email: account.email,
      phoneNumber: account.phoneNumber,
      fullName: account.fullName,
      role: account.role,
      passwordHash,
      pinHash,
      isVerified: true,
      collectorApproved: account.collectorApproved ?? false,
      pinMustChange: false,
      pinFailedCount: 0,
      pinLockedUntil: null,
    });
    console.log(`[updated] ${account.role.padEnd(11)} | ${account.email}`);
    return;
  }

  const created = await createEmailUser({
    email: account.email,
    phoneNumber: account.phoneNumber,
    passwordHash,
    fullName: account.fullName,
    role: account.role,
    country: 'NG',
  });

  await updateUserById(created.id, {
    pinHash,
    isVerified: true,
    collectorApproved: account.collectorApproved ?? false,
  });

  console.log(`[created] ${account.role.padEnd(11)} | ${account.email}`);
}

(async () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  if (!isLocalDatabase(databaseUrl) && !process.argv.includes('--confirm-production')) {
    throw new Error('Refusing to overwrite demo credentials in a remote database without --confirm-production');
  }
  await ensureEmailUniqueIndex();
  console.log('Seeding CC-ÀJỌ demo accounts...\n');
  for (const account of DEMO_ACCOUNTS) {
    await upsertDemoAccount(account);
  }
  console.log('\nDone.');
})()
  .catch((error) => {
    console.error('Failed to seed demo accounts:', error);
    process.exit(1);
  })
  .finally(async () => {
    await closeMongoConnection();
    await prisma.$disconnect();
  });
