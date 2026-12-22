import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

/**
 * Loads `backend/.env` regardless of the current working directory
 * (e.g. running from repo root, `backend/`, or via `npm run dev:backend`)
 * without overwriting variables already provided by the host/environment.
 */
export function loadBackendEnv(): void {
  const candidates = [
    path.resolve(__dirname, '..', '..', '.env'), // backend/.env from src/config or dist/config
    path.resolve(process.cwd(), '.env'),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
      return;
    }
  }
}
