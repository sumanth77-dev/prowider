import crypto from 'crypto';
import { loadDatabaseEnv } from '../loadEnv';
import { connectDatabase, disconnectDatabase } from '../connection';
import { EvaluationTokenModel } from '../models';

loadDatabaseEnv();

async function main(): Promise<void> {
  const uri = process.env.MONGODB_URI;
  if (!uri || uri.includes('PASTE_') || uri.includes('<username>')) {
    console.error('A valid MONGODB_URI is required in database/.env.');
    process.exit(1);
  }

  const label = process.argv[2]?.trim() || 'Internship Evaluation Demo';
  const daysRaw = Number(process.argv[3] ?? '30');
  const expiresInDays = Number.isFinite(daysRaw) && daysRaw > 0 && daysRaw <= 365 ? daysRaw : 30;

  const rawToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);

  await connectDatabase({ uri });
  const doc = await EvaluationTokenModel.create({
    tokenHash,
    label,
    expiresAt,
    revokedAt: null,
    usageCount: 0,
    lastUsedAt: null,
    createdBy: 'cli',
  });
  await disconnectDatabase();

  console.log('\nEvaluation access token created (save this — only its SHA-256 hash is stored):');
  console.log('Token ID:  ', String(doc._id));
  console.log('Label:     ', label);
  console.log('Expires:   ', expiresAt.toISOString());
  console.log('Token:     ', rawToken);
  console.log('Share URL: ', `https://<your-vercel-domain>/evaluate?token=${rawToken}\n`);
}

main().catch(async (error) => {
  console.error('Failed to create evaluation token:', error instanceof Error ? error.message : error);
  await disconnectDatabase();
  process.exit(1);
});
