import mongoose, { Connection } from 'mongoose';
import { env, validateMongoConfig } from '../config/env';
import { sanitizeMongoErrorMessage } from './mongoErrors';

export type MongoReadyStateLabel =
  | 'disconnected'
  | 'connected'
  | 'connecting'
  | 'disconnecting'
  | 'uninitialized';

export interface ConnectMongoOptions {
  uri?: string;
  dbName?: string;
  serverSelectionTimeoutMs?: number;
}

export interface MongoConnectionState {
  readyState: number;
  state: MongoReadyStateLabel;
  isConnected: boolean;
  dbName: string | null;
  target: string;
}

export interface MongoHealthStatus {
  healthy: boolean;
  state: MongoReadyStateLabel;
  latencyMs: number | null;
  dbName: string | null;
  target: string;
  error?: string;
}

const READY_STATE_LABELS: Record<number, MongoReadyStateLabel> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
  99: 'uninitialized',
};

let activeTargetKey: string | null = null;
let activeTargetDescription = 'host=UNCONFIGURED';
let inFlightConnect: { key: string; promise: Promise<Connection> } | null = null;
let listenersRegistered = false;

/** Masks any embedded username/password inside a MongoDB URI. */
export function maskMongoUriCredentials(uri: string): string {
  return uri.replace(/(mongodb(?:\+srv)?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi, '$1***:***@');
}

/** Returns a safe host/db/tls summary of a MongoDB connection URI without exposing credentials. */
export function describeMongoTarget(uri: string, overrideDbName?: string): string {
  const trimmed = uri.trim();
  if (!trimmed) return 'host=UNCONFIGURED';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname || 'unknown';
    const port = parsed.port || (parsed.protocol === 'mongodb+srv:' ? 'srv' : '27017');
    const pathDb = parsed.pathname.replace(/^\//, '');
    const dbName = overrideDbName || pathDb || 'default';
    const tls =
      parsed.protocol === 'mongodb+srv:' ||
      parsed.searchParams.get('tls') === 'true' ||
      parsed.searchParams.get('ssl') === 'true'
        ? 'enabled'
        : 'auto';
    return `host=${host} port=${port} db=${dbName} tls=${tls}`;
  } catch {
    return 'host=INVALID_URL';
  }
}

function registerConnectionListeners(): void {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    console.log(`[MongoDB] Connected (${activeTargetDescription})`);
  });

  mongoose.connection.on('reconnected', () => {
    console.log(`[MongoDB] Reconnected (${activeTargetDescription})`);
  });

  mongoose.connection.on('disconnected', () => {
    console.log('[MongoDB] Disconnected');
  });

  mongoose.connection.on('error', (err) => {
    console.error('[MongoDB] Connection error:', sanitizeMongoErrorMessage(err));
  });
}

export function getMongoConnectionState(): MongoConnectionState {
  const readyState = mongoose.connection.readyState;
  return {
    readyState,
    state: READY_STATE_LABELS[readyState] ?? 'uninitialized',
    isConnected: readyState === 1,
    dbName: mongoose.connection.db?.databaseName ?? null,
    target: activeTargetDescription,
  };
}

/**
 * Connects Mongoose to MongoDB (Atlas SRV or local replica set), reusing an existing
 * healthy or in-flight connection for the same target to prevent duplicate connections.
 */
export async function connectMongoDB(
  options: ConnectMongoOptions = {}
): Promise<Connection> {
  const validated = validateMongoConfig(
    {
      uri: options.uri ?? env.mongodbUri,
      dbName: options.dbName ?? env.mongodbDbName,
      serverSelectionTimeoutMs:
        options.serverSelectionTimeoutMs ?? env.mongodbServerSelectionTimeoutMs,
    },
    { requireUri: true }
  );

  const targetKey = `${validated.uri}::${validated.dbName}`;
  const targetDescription = describeMongoTarget(validated.uri, validated.dbName);

  // Reuse active connection if already connected to the same target
  if (mongoose.connection.readyState === 1 && activeTargetKey === targetKey) {
    return mongoose.connection;
  }

  // Coalesce concurrent connectMongoDB() calls for the same target
  if (inFlightConnect && inFlightConnect.key === targetKey) {
    return inFlightConnect.promise;
  }

  // If switching targets or resetting an active connection, close cleanly first
  if (mongoose.connection.readyState !== 0) {
    await disconnectMongoDB();
  }

  registerConnectionListeners();
  activeTargetKey = targetKey;
  activeTargetDescription = targetDescription;

  const connectPromise = (async () => {
    try {
      await mongoose.connect(validated.uri, {
        dbName: validated.dbName,
        serverSelectionTimeoutMS: validated.serverSelectionTimeoutMs,
        connectTimeoutMS: validated.serverSelectionTimeoutMs,
        socketTimeoutMS: 45000,
        maxPoolSize: 20,
      });
      return mongoose.connection;
    } catch (err) {
      activeTargetKey = null;
      const safeMsg = sanitizeMongoErrorMessage(err);
      const wrapped = new Error(`[MongoDB] Connection failed (${targetDescription}): ${safeMsg}`);
      if (err instanceof Error) {
        wrapped.name = err.name;
      }
      throw wrapped;
    } finally {
      if (inFlightConnect?.key === targetKey) {
        inFlightConnect = null;
      }
    }
  })();

  inFlightConnect = { key: targetKey, promise: connectPromise };
  return connectPromise;
}

/** Gracefully closes the Mongoose connection if open or connecting. */
export async function disconnectMongoDB(): Promise<void> {
  if (inFlightConnect) {
    try {
      await inFlightConnect.promise;
    } catch {
      // Ignore failed in-flight connect during disconnect
    } finally {
      inFlightConnect = null;
    }
  }

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  activeTargetKey = null;
  activeTargetDescription = 'host=UNCONFIGURED';
}

let shutdownHandlersRegistered = false;

/** Registers opt-in SIGINT/SIGTERM hooks to close Mongoose cleanly on process exit. */
export function registerMongoGracefulShutdown(
  signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM']
): void {
  if (shutdownHandlersRegistered) return;
  shutdownHandlersRegistered = true;

  for (const signal of signals) {
    process.once(signal, () => {
      void disconnectMongoDB()
        .catch((err) => {
          console.error('[MongoDB] Error during graceful shutdown:', sanitizeMongoErrorMessage(err));
        });
    });
  }
}

/** Executes a live ping against the active MongoDB connection for readiness/health probes. */
export async function checkMongoHealth(): Promise<MongoHealthStatus> {
  const snapshot = getMongoConnectionState();
  if (!snapshot.isConnected || !mongoose.connection.db) {
    return {
      healthy: false,
      state: snapshot.state,
      latencyMs: null,
      dbName: snapshot.dbName,
      target: snapshot.target,
      error: 'MongoDB client is not connected',
    };
  }

  const start = Date.now();
  try {
    await mongoose.connection.db.admin().ping();
    return {
      healthy: true,
      state: 'connected',
      latencyMs: Date.now() - start,
      dbName: mongoose.connection.db.databaseName,
      target: snapshot.target,
    };
  } catch (err) {
    return {
      healthy: false,
      state: getMongoConnectionState().state,
      latencyMs: null,
      dbName: snapshot.dbName,
      target: snapshot.target,
      error: sanitizeMongoErrorMessage(err),
    };
  }
}

export { registerMongoPostCommitHook, withMongoTransaction } from './transaction';
export type { MongoPostCommitHook, MongoTransactionOptions } from './transaction';
