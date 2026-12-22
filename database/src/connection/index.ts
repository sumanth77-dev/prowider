import mongoose, { ClientSession, ConnectOptions } from 'mongoose';

let isConnected = false;

export interface DatabaseConnectOptions {
  uri: string;
  maxPoolSize?: number;
  minPoolSize?: number;
  serverSelectionTimeoutMS?: number;
}

export async function connectDatabase(
  options: DatabaseConnectOptions
): Promise<typeof mongoose> {
  if (isConnected && mongoose.connection.readyState === 1) {
    return mongoose;
  }

  mongoose.set('strictQuery', true);

  const connectOpts: ConnectOptions = {
    maxPoolSize: options.maxPoolSize ?? 25,
    minPoolSize: options.minPoolSize ?? 2,
    serverSelectionTimeoutMS: options.serverSelectionTimeoutMS ?? 10000,
    autoIndex: true,
  };

  await mongoose.connect(options.uri, connectOpts);
  isConnected = true;

  mongoose.connection.on('disconnected', () => {
    isConnected = false;
  });

  mongoose.connection.on('reconnected', () => {
    isConnected = true;
  });

  return mongoose;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  isConnected = false;
}

export function getDatabaseHealth(): {
  connected: boolean;
  readyState: number;
} {
  return {
    connected: mongoose.connection.readyState === 1,
    readyState: mongoose.connection.readyState,
  };
}

export async function checkTransactionSupport(): Promise<boolean> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }

  // 1. Check live MongoDB driver topology description first (works even on restricted Atlas roles)
  try {
    const client = mongoose.connection.getClient() as unknown as {
      topology?: {
        description?: {
          type?: string;
          setName?: string | null;
          logicalSessionTimeoutMinutes?: number | null;
        };
      };
    };
    const desc = client?.topology?.description;
    if (desc) {
      const supportsTopology =
        desc.type === 'ReplicaSetWithPrimary' ||
        desc.type === 'Sharded' ||
        Boolean(desc.setName);
      if (supportsTopology && desc.logicalSessionTimeoutMinutes != null) {
        return true;
      }
    }
  } catch {
    // Fall through to explicit server command checks
  }

  // 2. Explicitly query `hello` on admin DB, falling back to connected DB
  const commands = [{ hello: 1 }, { ismaster: 1 }];
  for (const cmd of commands) {
    try {
      const res = await mongoose.connection.db.admin().command(cmd);
      if (
        (res.setName || res.msg === 'isdbgrid') &&
        res.logicalSessionTimeoutMinutes != null
      ) {
        return true;
      }
    } catch {
      try {
        const res = await mongoose.connection.db.command(cmd);
        if (
          (res.setName || res.msg === 'isdbgrid') &&
          res.logicalSessionTimeoutMinutes != null
        ) {
          return true;
        }
      } catch {
        // Try next command
      }
    }
  }

  return false;
}

export interface TransactionRetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

function isTransientMongoError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const err = error as {
    code?: number;
    hasErrorLabel?: (label: string) => boolean;
    errorLabels?: string[];
  };

  if (typeof err.hasErrorLabel === 'function') {
    if (
      err.hasErrorLabel('TransientTransactionError') ||
      err.hasErrorLabel('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }

  if (Array.isArray(err.errorLabels)) {
    if (
      err.errorLabels.includes('TransientTransactionError') ||
      err.errorLabels.includes('UnknownTransactionCommitResult')
    ) {
      return true;
    }
  }

  // 112: WriteConflict, 251: NoSuchTransaction, 246: SnapshotUnavailable
  return err.code === 112 || err.code === 251 || err.code === 246;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withTransaction<T>(
  operation: (session: ClientSession) => Promise<T>,
  options: TransactionRetryOptions = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 15;
  const baseDelayMs = options.baseDelayMs ?? 15;
  const maxDelayMs = options.maxDelayMs ?? 250;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const session = await mongoose.startSession();
    try {
      session.startTransaction({
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
        readPreference: 'primary',
      });

      const result = await operation(session);

      // Commit with UnknownTransactionCommitResult retry loop
      let commitAttempt = 0;
      while (true) {
        try {
          await session.commitTransaction();
          return result;
        } catch (commitError) {
          const err = commitError as {
            hasErrorLabel?: (label: string) => boolean;
            errorLabels?: string[];
          };
          const unknownCommit =
            err.hasErrorLabel?.('UnknownTransactionCommitResult') ||
            err.errorLabels?.includes('UnknownTransactionCommitResult');

          if (unknownCommit && commitAttempt < 3) {
            commitAttempt++;
            await sleep(Math.min(maxDelayMs, baseDelayMs * 2 ** commitAttempt));
            continue;
          }
          throw commitError;
        }
      }
    } catch (error) {
      lastError = error;
      if (session.inTransaction()) {
        try {
          await session.abortTransaction();
        } catch {
          // Ignore abort errors after failed transaction
        }
      }

      if (isTransientMongoError(error) && attempt < maxRetries) {
        const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
        const jitter = Math.floor(Math.random() * Math.max(10, expDelay * 0.5));
        await sleep(expDelay + jitter);
        continue;
      }

      throw error;
    } finally {
      await session.endSession();
    }
  }

  throw lastError;
}

export class TransientConflictError extends Error {
  public readonly code = 112;
  public readonly errorLabels = ['TransientTransactionError'];

  constructor(message: string) {
    super(message);
    this.name = 'TransientConflictError';
  }

  hasErrorLabel(label: string): boolean {
    return this.errorLabels.includes(label);
  }
}
