import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

/**
 * Loads `database/.env` regardless of the current working directory
 * without overwriting environment variables already injected by the shell/host.
 */
export function loadDatabaseEnv(): void {
  const candidates = [
    path.resolve(__dirname, '..', '.env'), // database/.env when running from dist/
    path.resolve(process.cwd(), '.env'),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      dotenv.config({ path: filePath, override: false });
      return;
    }
  }
}
