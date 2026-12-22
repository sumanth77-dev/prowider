import 'dotenv/config';
import { connectDatabase, disconnectDatabase } from '../connection';
import { ensureIndexes } from '../indexes';
import { seedDatabase } from './index';

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is required to run the seed script.');
    process.exit(1);
  }

  await connectDatabase({ uri });
  await ensureIndexes();

  const result = await seedDatabase({
    adminEmail: process.env.ADMIN_EMAIL,
    adminPassword: process.env.ADMIN_PASSWORD,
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
