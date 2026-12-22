import { MigrationModel } from '../models';
import { ensureIndexes } from '../indexes';
import { seedDatabase } from '../seeds';

export interface MigrationDefinition {
  version: string;
  name: string;
  up: () => Promise<void>;
}

export const migrations: MigrationDefinition[] = [
  {
    version: '001',
    name: 'create_initial_schema_and_indexes',
    up: async () => {
      await ensureIndexes();
    },
  },
  {
    version: '002',
    name: 'seed_initial_services_and_providers',
    up: async () => {
      await seedDatabase();
    },
  },
];

export interface MigrationRunResult {
  applied: string[];
  skipped: string[];
}

export async function runMigrations(): Promise<MigrationRunResult> {
  const applied: string[] = [];
  const skipped: string[] = [];

  for (const migration of migrations) {
    const existing = await MigrationModel.findOne({ version: migration.version }).lean();
    if (existing) {
      skipped.push(`${migration.version}_${migration.name}`);
      continue;
    }

    await migration.up();
    await MigrationModel.create({
      version: migration.version,
      name: migration.name,
      appliedAt: new Date(),
    });
    applied.push(`${migration.version}_${migration.name}`);
  }

  return { applied, skipped };
}
