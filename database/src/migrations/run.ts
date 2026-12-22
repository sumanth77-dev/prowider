import 'dotenv/config';
import { connectDatabase, disconnectDatabase } from '../connection';
import { runMigrations } from './index';

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is required to run migrations.');
    process.exit(1);
  }

  await connectDatabase({ uri });
  const result = await runMigrations();
  console.log('Migrations completed:', result);
  await disconnectDatabase();
}

main().catch(async (error) => {
  console.error('Migration failed:', error);
  await disconnectDatabase();
  process.exit(1);
});
