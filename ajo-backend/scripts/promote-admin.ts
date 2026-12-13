import 'dotenv/config';
import { closeMongoConnection } from '../src/lib/mongodb';
import { findUserByEmail, updateUserById } from '../src/lib/mongo-users';
import { prisma } from '../src/lib/prisma';

const ADMIN_EMAIL = 'theccajo@gmail.com';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  const hostname = new URL(databaseUrl).hostname.toLowerCase();
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') {
    throw new Error('Refusing to promote an admin in a local database; run this on the production host');
  }
  if (!process.argv.includes('--confirm-production')) {
    throw new Error('Rerun with --confirm-production to confirm the production role change');
  }

  const user = await findUserByEmail(ADMIN_EMAIL);
  if (!user) throw new Error(`Register ${ADMIN_EMAIL} through the production app before promoting it`);
  if (user.role !== 'ADMIN') {
    await updateUserById(user.id, { role: 'ADMIN' });
  }
  console.log(`Admin role confirmed for ${ADMIN_EMAIL}.`);
}

main()
  .catch((error) => {
    console.error('Failed to promote admin:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeMongoConnection();
    await prisma.$disconnect();
  });
