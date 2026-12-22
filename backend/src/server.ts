import { loadBackendEnv } from './config/loadEnv';
loadBackendEnv();

import {
  checkTransactionSupport,
  connectDatabase,
  disconnectDatabase,
  ensureIndexes,
  seedDatabase,
} from '@prowider/database';
import { getEnv } from './config/env';
import { logger } from './config/logger';
import { createApp } from './app';
import { startNotificationWorker, stopNotificationWorker } from './jobs/notificationWorker';

async function bootstrap(): Promise<void> {
  const env = getEnv();

  await connectDatabase({ uri: env.MONGODB_URI });
  const txSupported = await checkTransactionSupport();

  if (!txSupported) {
    logger.warn('mongodb_transactions_unavailable', {
      message:
        'Connected MongoDB instance is not a replica set/sharded cluster. Multi-document transactions require MongoDB Atlas or a local replica set.',
    });
  }

  await ensureIndexes();

  // Idempotently ensure base services, providers, and optional configured admin exist
  if (!env.ADMIN_PASSWORD) {
    logger.warn('admin_password_not_configured', {
      message:
        'ADMIN_PASSWORD is not configured (or is still a placeholder). Set ADMIN_PASSWORD in backend/.env to seed the evaluator login account.',
    });
  }

  await seedDatabase({
    adminEmail: env.ADMIN_PASSWORD ? env.ADMIN_EMAIL : undefined,
    adminPassword: env.ADMIN_PASSWORD,
    adminName: env.ADMIN_NAME,
  });

  const app = createApp();
  const server = app.listen(env.PORT, env.HOST, () => {
    logger.info('server_started', {
      host: env.HOST,
      port: env.PORT,
      environment: env.NODE_ENV,
      transactionsSupported: txSupported,
    });
  });

  startNotificationWorker();

  const shutdown = async (signal: string) => {
    logger.info('server_shutdown_initiated', { signal });
    stopNotificationWorker();
    server.close(async () => {
      await disconnectDatabase();
      logger.info('server_shutdown_complete');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  logger.error('server_bootstrap_failed', {
    error: error instanceof Error ? error : { message: String(error) },
  });
  process.exit(1);
});
