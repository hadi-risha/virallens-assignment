import { rateLimit } from 'express-rate-limit';
import type { Request } from 'express';

const json = (message: string) => ({ error: { code: 'RATE_LIMITED', message } });

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: json('Too many attempts. Please wait a few minutes and try again.'),
});

const byUser = (req: Request) => String(req.userId ?? req.ip);

export const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  keyGenerator: byUser,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  message: json('You are asking questions too quickly. Please slow down a little.'),
});

export const uploadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  keyGenerator: byUser,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { keyGeneratorIpFallback: false },
  message: json('Too many uploads in a short time. Please try again shortly.'),
});
