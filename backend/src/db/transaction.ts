import mongoose, { ClientSession } from 'mongoose';

export type MongoPostCommitHook = () => Promise<void> | void;

export interface MongoTransactionOptions {
  readConcernLevel?: 'local' | 'majority' | 'linearizable' | 'available' | 'snapshot';
  writeConcernW?: number | 'majority';
  journal?: boolean;
  readPreference?: 'primary' | 'primaryPreferred' | 'secondary' | 'secondaryPreferred' | 'nearest';
}

const postCommitHooksMap = new WeakMap<ClientSession, MongoPostCommitHook[]>();

/**
 * Registers a side effect (e.g. Socket.IO emission or notification dispatch) to run
 * strictly after the surrounding MongoDB transaction commits.
 * If `session.withTransaction()` retries due to a transient error, hooks registered on aborted
 * attempts are cleared so post-commit side effects execute at most once upon final commit.
 */
export function registerMongoPostCommitHook(
  session: ClientSession,
  hook: MongoPostCommitHook
): void {
  const existing = postCommitHooksMap.get(session) ?? [];
  existing.push(hook);
  postCommitHooksMap.set(session, existing);
}

/** Executes a typed callback inside a Mongoose ACID transaction using `session.withTransaction()`. */
export async function withMongoTransaction<T>(
  fn: (session: ClientSession) => Promise<T>,
  options: MongoTransactionOptions = {}
): Promise<T> {
  if (mongoose.connection.readyState !== 1) {
    throw new Error(
      '[MongoDB Transaction] Cannot start transaction because Mongoose is not connected'
    );
  }

  const session = await mongoose.startSession();
  let committed = false;
  let result!: T;

  try {
    await session.withTransaction(
      async (txSession) => {
        // Clear hooks accumulated during any earlier retried attempt of this transaction.
        postCommitHooksMap.set(txSession, []);
        result = await fn(txSession);
      },
      {
        readConcern: { level: options.readConcernLevel ?? 'snapshot' },
        writeConcern: {
          w: options.writeConcernW ?? 'majority',
          ...(options.journal !== undefined ? { j: options.journal } : {}),
        },
        readPreference: options.readPreference ?? 'primary',
      }
    );
    committed = true;
  } finally {
    const hooks = committed ? (postCommitHooksMap.get(session) ?? []) : [];
    postCommitHooksMap.delete(session);
    await session.endSession();

    if (committed && hooks.length > 0) {
      for (const hook of hooks) {
        try {
          await hook();
        } catch (hookErr) {
          console.error(
            '[MongoDB Transaction] Post-commit hook failed:',
            hookErr instanceof Error ? hookErr.message : String(hookErr)
          );
        }
      }
    }
  }

  return result;
}
