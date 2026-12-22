import { getEnv } from '../config/env';
import { logger } from '../config/logger';
import { processDueNotifications } from '../services/notificationService';

let timer: NodeJS.Timeout | null = null;
let running = false;

export function startNotificationWorker(): void {
  const env = getEnv();
  if (!env.NOTIFICATION_WORKER_ENABLED || env.isTest || timer) {
    return;
  }

  timer = setInterval(async () => {
    if (running) {
      return;
    }
    running = true;
    try {
      const result = await processDueNotifications(10);
      if (result.processed > 0 || result.recovered > 0) {
        logger.info('notification_worker_tick', result);
      }
    } catch (err) {
      logger.error('notification_worker_error', {
        error: err instanceof Error ? err : { message: String(err) },
      });
    } finally {
      running = false;
    }
  }, env.NOTIFICATION_POLL_INTERVAL_MS);

  timer.unref();
  logger.info('notification_worker_started', {
    pollIntervalMs: env.NOTIFICATION_POLL_INTERVAL_MS,
  });
}

export function stopNotificationWorker(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
