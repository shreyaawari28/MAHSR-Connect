import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { after, before, describe, it } from 'node:test';
import { validateMongoConfig } from '../config/env';
import {
  checkMongoHealth,
  connectMongoDB,
  describeMongoTarget,
  disconnectMongoDB,
  getMongoConnectionState,
  maskMongoUriCredentials,
  registerMongoPostCommitHook,
  withMongoTransaction,
} from '../db/connection';
import { sanitizeMongoErrorMessage, translateMongoError } from '../db/mongoErrors';
import { errorHandler } from '../middleware/errorHandler';
import {
  IsolatedMongoReplicaSet,
  resolveSystemMongoBinary,
  startIsolatedMongoReplSet,
} from './helpers/mongoTestEnv';

const TEMP_COLLECTION = '__phase1a_infra_tmp';

interface MockResponseState {
  statusCode: number;
  body: unknown;
}

function invokeErrorHandler(err: Error): MockResponseState {
  const state: MockResponseState = { statusCode: 200, body: null };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      state.body = payload;
      return this;
    },
  };
  errorHandler(err, {} as never, res as never, (() => undefined) as never);
  return state;
}

describe('Phase 1A — MongoDB Configuration, Masking & Error Translation (Unit)', () => {
  it('validates MongoDB config cleanly and rejects invalid URIs, DB names, and timeouts', () => {
    const valid = validateMongoConfig(
      {
        uri: 'mongodb://localhost:27017/pravaha?replicaSet=rs0',
        dbName: 'pravaha',
        serverSelectionTimeoutMs: 10000,
      },
      { requireUri: true }
    );
    assert.equal(valid.dbName, 'pravaha');
    assert.equal(valid.serverSelectionTimeoutMs, 10000);

    assert.throws(
      () =>
        validateMongoConfig(
          { uri: '', dbName: 'pravaha', serverSelectionTimeoutMs: 10000 },
          { requireUri: true }
        ),
      /MONGODB_URI is required/
    );

    assert.throws(
      () =>
        validateMongoConfig(
          { uri: 'https://not-mongo.example.com', dbName: 'pravaha', serverSelectionTimeoutMs: 10000 },
          { requireUri: true }
        ),
      /valid mongodb:\/\/ or mongodb\+srv:\/\//
    );

    assert.throws(
      () =>
        validateMongoConfig(
          { uri: 'mongodb://localhost:27017', dbName: 'bad/db', serverSelectionTimeoutMs: 10000 },
          { requireUri: true }
        ),
      /MONGODB_DB_NAME contains invalid/
    );

    assert.throws(
      () =>
        validateMongoConfig(
          { uri: 'mongodb://localhost:27017', dbName: 'pravaha', serverSelectionTimeoutMs: Number.NaN },
          { requireUri: true }
        ),
      /MONGODB_SERVER_SELECTION_TIMEOUT_MS/
    );
  });

  it('masks credentials in URI summaries and error messages', () => {
    const rawUri = 'mongodb+srv://rail_admin:SuperSecretPass99@cluster0.example.mongodb.net/pravaha';
    const masked = maskMongoUriCredentials(rawUri);
    assert.equal(masked.includes('SuperSecretPass99'), false);
    assert.ok(masked.includes('***:***@cluster0.example.mongodb.net'));

    const target = describeMongoTarget(rawUri, 'pravaha');
    assert.equal(target, 'host=cluster0.example.mongodb.net port=srv db=pravaha tls=enabled');
    assert.equal(target.includes('SuperSecretPass99'), false);
    assert.equal(target.includes('rail_admin'), false);

    const sanitizedErr = sanitizeMongoErrorMessage(
      new Error(`Authentication failed for ${rawUri}`)
    );
    assert.equal(sanitizedErr.includes('SuperSecretPass99'), false);
    assert.ok(sanitizedErr.includes('rail_admin:***@cluster0.example.mongodb.net'));
  });

  it('translates MongoDB errors and preserves PostgreSQL error contracts', () => {
    const duplicateMongo = Object.assign(new Error('E11000 duplicate key error'), {
      name: 'MongoServerError',
      code: 11000,
    });
    assert.deepEqual(translateMongoError(duplicateMongo), {
      statusCode: 409,
      message: 'Resource conflict detected on concurrent update',
      code: 'CONFLICT',
    });

    const validationErr = new mongoose.Error.ValidationError();
    validationErr.addError(
      'stationCode',
      new mongoose.Error.ValidatorError({ path: 'stationCode', message: 'stationCode is required' })
    );
    const validationRes = invokeErrorHandler(validationErr);
    assert.equal(validationRes.statusCode, 400);
    assert.deepEqual(validationRes.body, {
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: [{ path: 'stationCode', message: 'stationCode is required' }],
    });

    const castErr = new mongoose.Error.CastError('ObjectId', 'not-an-id', 'bookingId');
    const castRes = invokeErrorHandler(castErr);
    assert.equal(castRes.statusCode, 400);
    assert.equal((castRes.body as { code: string }).code, 'INVALID_IDENTIFIER');

    const conflictErr = Object.assign(new Error('WriteConflict'), {
      name: 'MongoServerError',
      code: 112,
      errorLabels: ['TransientTransactionError'],
    });
    const conflictRes = invokeErrorHandler(conflictErr);
    assert.equal(conflictRes.statusCode, 409);
    assert.equal((conflictRes.body as { code: string }).code, 'TRANSACTION_CONFLICT');

    const timeoutErr = Object.assign(new Error('Server selection timed out after 10000 ms'), {
      name: 'MongooseServerSelectionError',
    });
    const timeoutRes = invokeErrorHandler(timeoutErr);
    assert.equal(timeoutRes.statusCode, 503);
    assert.equal((timeoutRes.body as { code: string }).code, 'DATABASE_TIMEOUT');

    const networkErr = Object.assign(new Error('connect ECONNREFUSED'), {
      name: 'MongoNetworkError',
    });
    const networkRes = invokeErrorHandler(networkErr);
    assert.equal(networkRes.statusCode, 503);
    assert.equal((networkRes.body as { code: string }).code, 'DATABASE_UNAVAILABLE');

    // Preserve PostgreSQL 23505 handling during migration
    const pgDuplicate = Object.assign(new Error('duplicate key value violates unique constraint'), {
      code: '23505',
    });
    const pgRes = invokeErrorHandler(pgDuplicate);
    assert.equal(pgRes.statusCode, 409);
    assert.deepEqual(pgRes.body, {
      error: 'Resource conflict detected on concurrent update',
      code: 'CONFLICT',
    });
  });

  it('rejects missing MONGOMS_SYSTEM_BINARY paths explicitly', () => {
    const prev = process.env.MONGOMS_SYSTEM_BINARY;
    process.env.MONGOMS_SYSTEM_BINARY = 'D:/non-existent/mongod-missing.exe';
    try {
      assert.throws(() => resolveSystemMongoBinary(), /missing file/);
    } finally {
      if (prev === undefined) {
        delete process.env.MONGOMS_SYSTEM_BINARY;
      } else {
        process.env.MONGOMS_SYSTEM_BINARY = prev;
      }
    }
  });
});

describe('Phase 1A — Isolated MongoMemoryReplSet Connection & Transaction Integration', () => {
  let mongoEnv: IsolatedMongoReplicaSet;

  before(async () => {
    mongoEnv = await startIsolatedMongoReplSet('pravaha_infra_test');
  });

  after(async () => {
    await disconnectMongoDB();
    await mongoEnv?.stop();
  });

  it('fails cleanly when connectMongoDB receives invalid configuration without leaking credentials', async () => {
    await assert.rejects(
      () =>
        connectMongoDB({
          uri: 'mongodb://user:TopSecret123@127.0.0.1:1/bad',
          dbName: 'pravaha',
          serverSelectionTimeoutMs: 250,
        }),
      (err: Error) => {
        assert.equal(err.message.includes('TopSecret123'), false);
        assert.ok(err.message.includes('[MongoDB] Connection failed'));
        return true;
      }
    );
  });

  it('connects cleanly, prevents duplicate connections, and reports healthy status', async () => {
    const [conn1, conn2] = await Promise.all([
      connectMongoDB({
        uri: mongoEnv.uri,
        dbName: mongoEnv.dbName,
        serverSelectionTimeoutMs: 10000,
      }),
      connectMongoDB({
        uri: mongoEnv.uri,
        dbName: mongoEnv.dbName,
        serverSelectionTimeoutMs: 10000,
      }),
    ]);
    assert.strictEqual(conn1, conn2);

    const conn3 = await connectMongoDB({
      uri: mongoEnv.uri,
      dbName: mongoEnv.dbName,
      serverSelectionTimeoutMs: 10000,
    });
    assert.strictEqual(conn3, conn1);

    const state = getMongoConnectionState();
    assert.equal(state.isConnected, true);
    assert.equal(state.state, 'connected');
    assert.equal(state.dbName, mongoEnv.dbName);

    const health = await checkMongoHealth();
    assert.equal(health.healthy, true);
    assert.equal(health.state, 'connected');
    assert.equal(typeof health.latencyMs, 'number');
  });

  it('commits ACID transactions and executes post-commit side effects strictly once', async () => {
    const db = mongoose.connection.db!;
    const col = db.collection(TEMP_COLLECTION);
    await col.deleteMany({});

    let postCommitCount = 0;
    const txResult = await withMongoTransaction(async (session) => {
      await col.insertOne({ marker: 'committed-doc', seq: 1 }, { session });
      registerMongoPostCommitHook(session, async () => {
        postCommitCount += 1;
      });
      return 'tx-ok';
    });

    assert.equal(txResult, 'tx-ok');
    assert.equal(postCommitCount, 1);

    const persisted = await col.findOne({ marker: 'committed-doc' });
    assert.ok(persisted);
    assert.equal(persisted.seq, 1);
  });

  it('rolls back failed transactions and prevents post-commit side effects from executing', async () => {
    const db = mongoose.connection.db!;
    const col = db.collection(TEMP_COLLECTION);

    let postCommitCount = 0;
    await assert.rejects(
      () =>
        withMongoTransaction(async (session) => {
          await col.insertOne({ marker: 'rolled-back-doc', seq: 2 }, { session });
          registerMongoPostCommitHook(session, () => {
            postCommitCount += 1;
          });
          throw new Error('Intentional domain failure triggers rollback');
        }),
      /Intentional domain failure/
    );

    assert.equal(postCommitCount, 0);
    const persisted = await col.findOne({ marker: 'rolled-back-doc' });
    assert.equal(persisted, null);
  });

  it('discards hooks from aborted transient retry attempts so post-commit hooks run only once', async () => {
    const db = mongoose.connection.db!;
    const col = db.collection(TEMP_COLLECTION);
    await col.deleteMany({ marker: 'retry-doc' });

    const originalStartSession = mongoose.startSession.bind(mongoose);
    let callbackRuns = 0;
    let fakeHookInvocations = 0;

    // Verify retry hook-reset semantics with an instrumented session wrapping the real session
    const realSession = await originalStartSession();
    const originalWithTransaction = realSession.withTransaction.bind(realSession);

    mongoose.startSession = (async () => {
      return Object.assign(realSession, {
        withTransaction: async (
          fn: (s: mongoose.ClientSession) => Promise<void>,
          opts?: unknown
        ) => {
          return originalWithTransaction(async (txSession) => {
            callbackRuns += 1;
            if (callbackRuns === 1) {
              // Simulate a first attempt that registers a hook then encounters a transient abort
              registerMongoPostCommitHook(txSession, () => {
                fakeHookInvocations += 100;
              });
              // Re-invoke callback cleanly for simulated retry attempt
              await fn(txSession);
              return;
            }
            await fn(txSession);
          }, opts as never);
        },
      });
    }) as typeof mongoose.startSession;

    try {
      await withMongoTransaction(async (session) => {
        await col.insertOne({ marker: 'retry-doc' }, { session });
        registerMongoPostCommitHook(session, () => {
          fakeHookInvocations += 1;
        });
      });
    } finally {
      mongoose.startSession = originalStartSession;
    }

    assert.equal(fakeHookInvocations, 1);
    const doc = await col.findOne({ marker: 'retry-doc' });
    assert.ok(doc);
    await col.drop().catch(() => undefined);
  });

  it('disconnects cleanly and reports unhealthy readiness afterward', async () => {
    await disconnectMongoDB();
    const state = getMongoConnectionState();
    assert.equal(state.isConnected, false);
    assert.equal(state.state, 'disconnected');

    const health = await checkMongoHealth();
    assert.equal(health.healthy, false);
    assert.equal(health.latencyMs, null);
  });
});
