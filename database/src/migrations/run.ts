import { loadDatabaseEnv } from '../loadEnv';
import { connectDatabase, disconnectDatabase } from '../connection';
import { runMigrations } from './index';

loadDatabaseEnv();

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri || uri.includes('PASTE_') || uri.includes('<username>')) {
    console.error('A valid MONGODB_URI is required in database/.env to run migrations.');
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
