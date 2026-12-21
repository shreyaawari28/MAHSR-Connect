import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

export interface IsolatedMongoReplicaSet {
  replSet: MongoMemoryReplSet;
  uri: string;
  dbName: string;
  stop: () => Promise<void>;
}

/**
 * Resolves a local `mongod` executable when MONGOMS_SYSTEM_BINARY is provided.
 * Validates the path explicitly so tests fail clearly instead of silently falling back
 * to any external/production MongoDB cluster.
 */
export function resolveSystemMongoBinary(): string | undefined {
  const configured = (process.env.MONGOMS_SYSTEM_BINARY || '').trim();
  if (!configured) return undefined;
  if (!fs.existsSync(configured)) {
    throw new Error(
      `[MongoTestEnv] MONGOMS_SYSTEM_BINARY points to a missing file: ${configured}`
    );
  }
  return configured;
}

/**
 * Starts an isolated in-memory MongoDB single-node replica set so Mongoose ACID
 * transactions (`session.withTransaction()`) execute against real WiredTiger storage
 * without ever connecting to local/production databases.
 * Stores ephemeral test data inside `backend/.cache/mongodb-tmp-*` on the workspace drive
 * and removes it on teardown.
 */
export async function startIsolatedMongoReplSet(
  dbName = 'pravaha_infra_test'
): Promise<IsolatedMongoReplicaSet> {
  const systemBinary = resolveSystemMongoBinary();
  const dataDir = path.resolve(
    __dirname,
    '../../../.cache',
    `mongodb-tmp-${randomUUID()}`
  );
  fs.mkdirSync(dataDir, { recursive: true });

  const replSet = await MongoMemoryReplSet.create({
    instanceOpts: [{ dbPath: dataDir }],
    replSet: {
      count: 1,
      storageEngine: 'wiredTiger',
      dbName,
    },
    ...(systemBinary ? { binary: { systemBinary } } : {}),
  });

  const uri = replSet.getUri();
  return {
    replSet,
    uri,
    dbName,
    stop: async () => {
      await replSet.stop({ doCleanup: true, force: true });
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}
