import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { env } from '../config/env.js';
import { unauthorized } from '../lib/errors.js';

export const SESSION_COOKIE = 'vl_session';
const SESSION_DAYS = 7;

declare module 'express-serve-static-core' {
  interface Request {
    userId: Types.ObjectId;
  }
}

export function signSession(userId: string): string {
  return jwt.sign({}, env.JWT_SECRET, { subject: userId, expiresIn: `${SESSION_DAYS}d`, algorithm: 'HS256' });
}

export function setSessionCookie(res: Response, userId: string): void {
  res.cookie(SESSION_COOKIE, signSession(userId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure: env.cookieSecure, path: '/' });
}

/** Every route that touches user data sits behind this. The user id only ever comes from the signed cookie. */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = req.cookies?.[SESSION_COOKIE];
  if (typeof token !== 'string') throw unauthorized();
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    const sub = typeof payload === 'string' ? undefined : payload.sub;
    if (!sub || !Types.ObjectId.isValid(sub)) throw new Error('bad subject');
    req.userId = new Types.ObjectId(sub);
    next();
  } catch {
    throw unauthorized('Your session has expired. Please sign in again.');
  }
}
