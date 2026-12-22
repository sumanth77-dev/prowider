import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { getEnv } from './config/env';
import { requestLogger } from './middleware/requestLogger';
import { rejectMongoOperators } from './middleware/sanitize';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createApiRouter } from './routes';

export function createApp(): Express {
  const env = getEnv();
  const app = express();

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          // Allow same-origin / server-to-server / webhook / curl requests
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/$/, '');
        if (env.allowedOrigins.includes(normalized)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Token',
        'X-Prowider-Signature',
        'X-Prowider-Timestamp',
        'X-Request-Id',
      ],
    })
  );

  app.use(requestLogger);

  // Capture raw request body bytes so webhook HMAC-SHA256 verification checks the exact payload
  app.use(
    express.json({
      limit: '100kb',
      verify: (req: express.Request, _res: express.Response, buf: Buffer) => {
        req.rawBody = Buffer.from(buf);
      },
    })
  );
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));
  app.use(cookieParser());
  app.use(rejectMongoOperators);

  app.use('/api', createApiRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
