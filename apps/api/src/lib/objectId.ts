import { Types } from 'mongoose';
import { notFound } from './errors.js';

/** Parses an id from a URL. A malformed id is treated as "not found", never a 500. */
export function parseObjectId(value: unknown, what = 'Resource'): Types.ObjectId {
  if (typeof value !== 'string' || !Types.ObjectId.isValid(value) || String(new Types.ObjectId(value)) !== value) {
    throw notFound(what);
  }
  return new Types.ObjectId(value);
}
