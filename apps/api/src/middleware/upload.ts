import multer from 'multer';
import { env } from '../config/env.js';

// Memory storage on purpose: the original file is parsed and then discarded,
// so there is never a copy of the user's upload sitting on disk.
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 5 },
});
