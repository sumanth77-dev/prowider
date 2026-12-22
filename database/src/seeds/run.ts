import { loadDatabaseEnv } from '../loadEnv';
import { connectDatabase, disconnectDatabase } from '../connection';
import { ensureIndexes } from '../indexes';
import { seedDatabase } from './index';

loadDatabaseEnv();

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri || uri.includes('PASTE_') || uri.includes('<username>')) {
    console.error('A valid MONGODB_URI is required in database/.env to run the seed script.');
    process.exit(1);
  }

  await connectDatabase({ uri });
  await ensureIndexes();

  const rawPassword = process.env.ADMIN_PASSWORD;
  const hasRealAdminPassword =
    Boolean(rawPassword) &&
    !rawPassword!.includes('PASTE_') &&
    !rawPassword!.includes('replace-with') &&
    !rawPassword!.includes('change-this');

  if (!hasRealAdminPassword && process.env.ADMIN_EMAIL) {
    console.warn(
      'ADMIN_PASSWORD is not set to a real value; skipping admin user seed (services/providers still seeded).'
    );
  }

  const result = await seedDatabase({
    adminEmail: hasRealAdminPassword ? process.env.ADMIN_EMAIL : undefined,
    adminPassword: hasRealAdminPassword ? rawPassword : undefined,
    adminName: process.env.ADMIN_NAME,
  });

  console.log('Seed completed (idempotent):', result);
  await disconnectDatabase();
}

main().catch(async (error) => {
  console.error('Seed failed:', error);
  await disconnectDatabase();
  process.exit(1);
});
