import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors.js';
import { env } from '../config/env.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence on top of SameSite=Lax cookies: a browser always sends Origin on
 * cross-site writes, so a write whose Origin isn't our web app is rejected.
 * Requests without an Origin (curl, server-to-server) carry no ambient cookie risk.
 */
export function originCheck(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && origin !== env.WEB_ORIGIN) {
    throw new AppError(403, 'BAD_ORIGIN', 'Request origin is not allowed.');
  }
  next();
}
