import { NextFunction, Request, Response } from 'express';

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POS_INT_RE = /^[1-9]\d*$/;

/** Validates that a named URL route parameter is a positive integer ID. */
export function requireIntParam(paramName: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = String(req.params[paramName] ?? '').trim();
    if (!POS_INT_RE.test(raw) || !Number.isSafeInteger(Number(raw))) {
      res.status(400).json({
        error: `Invalid numeric route parameter: ${paramName}`,
        code: 'INVALID_PARAMETER',
      });
      return;
    }
    next();
  };
}

/** Validates that a named URL route parameter is a canonical UUID. */
export function requireUuidParam(paramName: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const raw = String(req.params[paramName] ?? '').trim();
    if (!UUID_V4_RE.test(raw)) {
      res.status(400).json({
        error: `Invalid UUID route parameter: ${paramName}`,
        code: 'INVALID_PARAMETER',
      });
      return;
    }
    next();
  };
}
