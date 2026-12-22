import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { mongoose } from '@prowider/database';

export interface TestMongoHandle {
  uri: string;
  stop: () => Promise<void>;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error('Could not allocate free port')));
      }
    });
    server.on('error', reject);
  });
}

function findLocalMongod(): string | null {
  const candidates = [
    process.env.MONGOD_BINARY,
    'C:\\Program Files\\MongoDB\\Server\\9.0\\bin\\mongod.exe',
    'C:\\Program Files\\MongoDB\\Server\\8.0\\bin\\mongod.exe',
    'C:\\Program Files\\MongoDB\\Server\\7.0\\bin\\mongod.exe',
    '/usr/bin/mongod',
    '/usr/local/bin/mongod',
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function waitForPort(port: number, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ok = await new Promise<boolean>((resolve) => {
      const socket = net.connect(port, '127.0.0.1');
      socket.once('connect', () => {
        socket.end();
        resolve(true);
      });
      socket.once('error', () => {
        socket.destroy();
        resolve(false);
      });
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for MongoDB on port ${port}`);
}

/**
 * Starts an isolated single-node MongoDB replica set (transaction-capable)
 * for automated tests. Uses TEST_MONGODB_URI when provided (e.g. CI / Atlas test DB).
 */
export async function startTestReplicaSet(): Promise<TestMongoHandle> {
  if (process.env.TEST_MONGODB_URI) {
    return {
      uri: process.env.TEST_MONGODB_URI,
      stop: async () => {},
    };
  }

  const mongodPath = findLocalMongod();
  if (!mongodPath) {
    throw new Error(
      'No local mongod binary found and TEST_MONGODB_URI is not set. Set TEST_MONGODB_URI to a transaction-capable MongoDB deployment.'
    );
  }

  const port = await getFreePort();
  const dbPath = fs.mkdtempSync(path.join(os.tmpdir(), 'prowider-test-mongo-'));
  const replSetName = 'rs0';

  const proc: ChildProcess = spawn(
    mongodPath,
    [
      '--port',
      String(port),
      '--bind_ip',
      '127.0.0.1',
      '--dbpath',
      dbPath,
      '--replSet',
      replSetName,
      '--noauth',
      '--quiet',
    ],
    { stdio: 'ignore' }
  );

  await waitForPort(port);

  const directUri = `mongodb://127.0.0.1:${port}/admin?directConnection=true`;
  const initConn = await mongoose.createConnection(directUri).asPromise();

  try {
    await initConn.db!.admin().command({
      replSetInitiate: {
        _id: replSetName,
        members: [{ _id: 0, host: `127.0.0.1:${port}` }],
      },
    });

    // Wait until PRIMARY state is elected
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const hello = await initConn.db!.admin().command({ hello: 1 });
      if (hello.isWritablePrimary) {
        break;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  } finally {
    await initConn.close();
  }

  const testUri = `mongodb://127.0.0.1:${port}/prowider_test?replicaSet=${replSetName}&directConnection=true`;

  return {
    uri: testUri,
    stop: async () => {
      try {
        proc.kill('SIGTERM');
      } catch {
        // Ignore
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            proc.kill('SIGKILL');
          } catch {
            // Ignore
          }
          resolve();
        }, 5000);
        proc.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      // Give Windows a brief moment to release file handles before cleaning temp dir
      await new Promise((r) => setTimeout(r, 200));
      try {
        fs.rmSync(dbPath, { recursive: true, force: true });
      } catch {
        // Ignore transient OS cleanup lock
      }
    },
  };
}
