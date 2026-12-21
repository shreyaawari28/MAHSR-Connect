import mongoose from 'mongoose';

export interface TranslatedMongoError {
  statusCode: number;
  message: string;
  code: string;
  details?: Array<{ path: string; message: string }>;
}

interface MongoLikeError {
  name?: string;
  code?: number | string;
  message?: string;
  path?: string;
  errors?: Record<string, { message?: string }>;
  errorResponse?: { code?: number; errmsg?: string };
  errorLabels?: string[];
  errorLabelSet?: Set<string>;
  hasErrorLabel?: (label: string) => boolean;
  reason?: unknown;
  cause?: unknown;
}

/** Redacts embedded credentials from any MongoDB URI strings in error messages before logging. */
export function sanitizeMongoErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown MongoDB error');
  return raw.replace(
    /(mongodb(?:\+srv)?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi,
    '$1$2:***@'
  );
}

function getNumericCode(err: MongoLikeError): number | undefined {
  if (typeof err.code === 'number') return err.code;
  if (typeof err.errorResponse?.code === 'number') return err.errorResponse.code;
  return undefined;
}

function hasMongoErrorLabel(err: MongoLikeError, label: string): boolean {
  if (typeof err.hasErrorLabel === 'function' && err.hasErrorLabel(label)) {
    return true;
  }
  if (Array.isArray(err.errorLabels) && err.errorLabels.includes(label)) {
    return true;
  }
  if (err.errorLabelSet instanceof Set && err.errorLabelSet.has(label)) {
    return true;
  }
  return false;
}

export function isUnknownCommitResultError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return hasMongoErrorLabel(err as MongoLikeError, 'UnknownTransactionCommitResult');
}

export function isTransientMongoError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as MongoLikeError;
  if (hasMongoErrorLabel(candidate, 'TransientTransactionError')) {
    return true;
  }
  const code = getNumericCode(candidate);
  // 112 = WriteConflict, 24 = LockTimeout
  return code === 112 || code === 24;
}

/** Translates Mongoose and MongoDB driver errors into safe HTTP responses while preserving API contracts. */
export function translateMongoError(err: unknown): TranslatedMongoError | null {
  if (!err || typeof err !== 'object') return null;
  const mongoErr = err as MongoLikeError;
  const numericCode = getNumericCode(mongoErr);
  const name = mongoErr.name || '';
  const message = mongoErr.message || '';

  // 1. Duplicate key errors (preserve 409 CONFLICT API contract)
  if (numericCode === 11000 || numericCode === 11001) {
    return {
      statusCode: 409,
      message: 'Resource conflict detected on concurrent update',
      code: 'CONFLICT',
    };
  }

  // 2. Mongoose schema validation errors (preserve { error, details } contract)
  if (
    err instanceof mongoose.Error.ValidationError ||
    name === 'ValidationError'
  ) {
    const details = Object.entries(mongoErr.errors || {}).map(([path, fieldErr]) => ({
      path,
      message: fieldErr?.message || 'Invalid value',
    }));
    return {
      statusCode: 400,
      message: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details,
    };
  }

  // 3. Invalid identifiers / Mongoose CastError
  if (err instanceof mongoose.Error.CastError || name === 'CastError') {
    const fieldName = mongoErr.path ? ` '${mongoErr.path}'` : '';
    return {
      statusCode: 400,
      message: `Invalid identifier format for field${fieldName}`,
      code: 'INVALID_IDENTIFIER',
    };
  }

  // 4. Unknown transaction commit outcome (must not be reported as a definite conflict or rollback)
  if (isUnknownCommitResultError(err)) {
    return {
      statusCode: 503,
      message: 'Transaction commit outcome is unknown; verify state before retrying',
      code: 'COMMIT_OUTCOME_UNKNOWN',
    };
  }

  // 5. Transaction write conflicts / transient transaction failures
  if (isTransientMongoError(err)) {
    return {
      statusCode: 409,
      message: 'Transaction conflict detected during concurrent operation; please retry',
      code: 'TRANSACTION_CONFLICT',
    };
  }

  // 5. Server selection timeouts
  if (
    err instanceof mongoose.Error.MongooseServerSelectionError ||
    name === 'MongooseServerSelectionError' ||
    name === 'MongoServerSelectionError'
  ) {
    if (/timed out|timeout/i.test(message)) {
      return {
        statusCode: 503,
        message: 'Database server selection timed out',
        code: 'DATABASE_TIMEOUT',
      };
    }
    return {
      statusCode: 503,
      message: 'Database connection unavailable',
      code: 'DATABASE_UNAVAILABLE',
    };
  }

  // 6. Connection & network timeouts / failures
  if (name === 'MongoNetworkTimeoutError' || name === 'MongoWaitQueueTimeoutError') {
    return {
      statusCode: 503,
      message: 'Database operation timed out',
      code: 'DATABASE_TIMEOUT',
    };
  }

  if (
    name === 'MongoNetworkError' ||
    name === 'MongoNotConnectedError' ||
    name === 'MongoTopologyClosedError' ||
    name === 'MongoConfigurationError'
  ) {
    return {
      statusCode: 503,
      message: 'Database connection unavailable',
      code: 'DATABASE_UNAVAILABLE',
    };
  }

  return null;
}
