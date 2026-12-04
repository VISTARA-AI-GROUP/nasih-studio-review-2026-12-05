import crypto from 'node:crypto';
import { canonicalJson } from '../shared/canonicalJson.ts';

export interface ListingPublication {
  keyHash: string;
  payloadHash: string;
  accountId: string;
  listingId: string;
  createdAt: string;
}

export class ListingPublicationError extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export function publicationKeyHash(accountId: string, key: string): string {
  return crypto.createHash('sha256').update(JSON.stringify([accountId, key])).digest('hex');
}

export function publicationPayloadHash(payload: unknown): string {
  return crypto.createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

export function isPublicationKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(value);
}
