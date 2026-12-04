/**
 * server/systemOperator.ts
 * SECURITY CORRECTION 01-A — VISTARA AI GROUP
 * Ref: HMM-OPS-NEBU-WABOTI-2.1-2026-11-12
 *
 * Independent, server-controlled authorization for platform system operations.
 *
 * DESIGN PRINCIPLES:
 *  - Completely independent of customer account types (individual, merchant, company, institution)
 *  - Completely independent of access tiers (guest, registered, phone, kyc)
 *  - Completely independent of verification status or KYC state
 *  - Never exposed to the frontend or any client response
 *  - Uses constant-time comparison to prevent timing attacks
 *  - Fails closed: if SYSTEM_OPERATOR_TOKEN is not configured, all system operations are denied
 *  - Registration, KYC, and demonstration controls never grant system operator privileges
 *
 * USAGE:
 *   The SYSTEM_OPERATOR_TOKEN env var must be set by the platform operator manually.
 *   Generate with: openssl rand -hex 32  (or equivalent high-entropy generator)
 *   Provide as: Authorization: Bearer <token>
 *   Never hardcode, log, commit, or expose the token value.
 */

import crypto from 'crypto';
import type { Request, Response } from 'express';

/**
 * Reads the configured system operator token from the environment at call time.
 * Returns null if not configured.
 */
function getConfiguredToken(): string | null {
  const raw = process.env.SYSTEM_OPERATOR_TOKEN ?? '';
  return raw.length >= 32 ? raw : null;
}

/**
 * Constant-time string comparison to prevent timing-based token oracle attacks.
 * Returns true only if both strings are equal AND non-empty.
 */
function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  // Pad to equal length before comparison (crypto.timingSafeEqual requires same Buffer length)
  const maxLen = Math.max(a.length, b.length);
  const bufA = Buffer.alloc(maxLen);
  const bufB = Buffer.alloc(maxLen);
  Buffer.from(a, 'utf8').copy(bufA);
  Buffer.from(b, 'utf8').copy(bufB);
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Extracts the Bearer token from the Authorization header.
 * Returns null if absent or malformed.
 */
function extractBearerToken(req: Request): string | null {
  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const tok = authHeader.slice(7).trim();
  return tok.length > 0 ? tok : null;
}

/**
 * requireSystemOperator — gate for platform system operation endpoints.
 *
 * Returns true if the caller presents a valid SYSTEM_OPERATOR_TOKEN.
 * Returns false and writes the appropriate error response otherwise.
 *
 * Rules enforced:
 *  - SYSTEM_OPERATOR_TOKEN must be configured (≥ 32 chars) → otherwise 503
 *  - Caller must supply the correct token via Bearer auth → otherwise 403
 *  - Customer account type (role) is never consulted
 *  - Access tier (guest / registered / phone / kyc) is never consulted
 *  - Demonstration mode never bypasses this check
 */
export function requireSystemOperator(req: Request, res: Response): boolean {
  const configured = getConfiguredToken();

  // Fail closed: if no token is configured, the operation is unavailable
  if (!configured) {
    res.status(503).json({
      error:
        'عمليات النظام غير متاحة — لم يُضبط رمز تشغيل النظام من المشغّل / System operations unavailable: SYSTEM_OPERATOR_TOKEN is not configured.',
      code: 'SYSTEM_OPS_UNAVAILABLE',
    });
    return false;
  }

  const provided = extractBearerToken(req);

  // Reject missing or invalid token
  if (!provided || !timingSafeEqual(provided, configured)) {
    res.status(403).json({
      error:
        'تم رفض الطلب — رمز تشغيل النظام غير صالح أو غير موجود / Forbidden: invalid or missing system operator token.',
      code: 'SYSTEM_OPERATOR_FORBIDDEN',
    });
    return false;
  }

  return true;
}

export function hasValidSystemOperatorToken(req: Request): boolean {
  const configured = getConfiguredToken();
  if (!configured) return false;
  const provided = extractBearerToken(req);
  return Boolean(provided && timingSafeEqual(provided, configured));
}
