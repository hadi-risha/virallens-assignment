import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/user.js';
import { AppError, conflict, unauthorized } from '../lib/errors.js';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../middleware/auth.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { deleteAllUserData } from '../services/documents.js';

const BCRYPT_COST = 12;
// Used to keep login timing the same whether or not the email exists.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_COST);

const credentials = z.object({
  email: z.string().trim().toLowerCase().email('enter a valid email address').max(254),
  // bcrypt only looks at the first 72 bytes, so we cap there instead of silently truncating.
  password: z
    .string()
    .min(8, 'use at least 8 characters')
    .refine((p) => Buffer.byteLength(p) <= 72, 'use at most 72 bytes'),
});

export const authRouter = Router();

authRouter.post('/signup', authLimiter, async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  if (await User.exists({ email })) throw conflict('An account with this email already exists.', 'EMAIL_TAKEN');
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  try {
    const user = await User.create({ email, passwordHash });
    setSessionCookie(res, String(user._id));
    res.status(201).json({ user: { id: String(user._id), email: user.email } });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) throw conflict('An account with this email already exists.', 'EMAIL_TAKEN');
    throw err;
  }
});

authRouter.post('/login', authLimiter, async (req, res) => {
  const { email, password } = credentials.pick({ email: true }).extend({ password: z.string().min(1).max(200) }).parse(req.body);
  const user = await User.findOne({ email });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw unauthorized('Incorrect email or password.');
  setSessionCookie(res, String(user._id));
  res.json({ user: { id: String(user._id), email: user.email } });
});

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await User.findById(req.userId).lean();
  if (!user) {
    clearSessionCookie(res);
    throw unauthorized();
  }
  res.json({ user: { id: String(user._id), email: user.email } });
});

// Deleting an account removes the user, every document, chunk and conversation.
authRouter.delete('/me', requireAuth, authLimiter, async (req, res) => {
  const { password } = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
  const user = await User.findById(req.userId);
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new AppError(403, 'WRONG_PASSWORD', 'That password is not correct.');
  }
  await deleteAllUserData(req.userId);
  await User.deleteOne({ _id: req.userId });
  clearSessionCookie(res);
  res.status(204).end();
});
