import type { AccessTier, VerificationStatus } from '../src/types.ts';

export type NasihRateLimitOperation =
  | 'chat_text'
  | 'chat_image'
  | 'tts'
  | 'transcribe'
  | 'provider_status';

export interface NasihRateLimitInput {
  callerKey: string;
  ipKey: string;
  tier: AccessTier;
  verificationStatus?: VerificationStatus;
  operation: NasihRateLimitOperation;
  imageCount?: number;
  nowMs?: number;
  speechCharacters?: number;
}

export interface NasihRateLimitDecision {
  allowed: boolean;
  tier: AccessTier;
  verificationStatus: VerificationStatus;
  operation: NasihRateLimitOperation;
  cost: number;
  limit: number;
  used: number;
  remaining: number;
  retryAfterSec: number;
  scopeBlocked: 'caller' | 'unverified_ip_ceiling' | 'ip_ceiling' | 'provider_status' | null;
}

interface WeightedUsageEntry {
  ts: number;
  cost: number;
}

const WINDOW_MS = 60_000;
const UNVERIFIED_IP_CEILING_PER_MIN = 18;
const IP_SAFETY_CEILING_PER_MIN = 64;
const PROVIDER_STATUS_LIMIT_PER_MIN = 12;

const TIER_BUDGET_PER_MIN: Record<AccessTier, number> = {
  guest: 8,
  registered: 12,
  phone: 20,
  kyc: 32,
};

const SUSPENDED_BUDGET_PER_MIN = 4;

/**
 * NOTE (Multi-Instance Caveat):
 * These sliding-window buckets live in Node.js process memory.
 * On a single instance they prevent multi-session abuse from the same IP;
 * for horizontal multi-instance deployments, move these buckets to shared Redis/Memorystore.
 */
const callerBuckets = new Map<string, WeightedUsageEntry[]>();
const unverifiedIpBuckets = new Map<string, WeightedUsageEntry[]>();
const ipCeilingBuckets = new Map<string, WeightedUsageEntry[]>();
const providerStatusBuckets = new Map<string, WeightedUsageEntry[]>();

function pruneWindow(entries: WeightedUsageEntry[], now: number): WeightedUsageEntry[] {
  const cutoff = now - WINDOW_MS;
  return entries.filter((e) => e.ts > cutoff);
}

function sumCost(entries: WeightedUsageEntry[]): number {
  let total = 0;
  for (const e of entries) total += e.cost;
  return total;
}

function computeRetryAfterSec(entries: WeightedUsageEntry[], neededToFree: number, now: number): number {
  if (entries.length === 0) return 1;
  const sorted = [...entries].sort((a, b) => a.ts - b.ts);
  let freed = 0;
  for (const entry of sorted) {
    freed += entry.cost;
    if (freed >= neededToFree) {
      return Math.max(1, Math.ceil((entry.ts + WINDOW_MS - now) / 1000));
    }
  }
  return Math.max(1, Math.ceil((sorted[sorted.length - 1].ts + WINDOW_MS - now) / 1000));
}

export function computeNasihOperationCost(
  operation: NasihRateLimitOperation,
  imageCount = 0
): number {
  if (operation === 'chat_image') {
    const count = Math.max(1, Math.min(4, Math.floor(imageCount || 1)));
    return 2 + count; // 3 units for 1 photo, up to 6 units for 4 photos
  }
  if (operation === 'transcribe') return 3;
  if (operation === 'tts') return 2;
  return 1; // chat_text or provider_status
}

export function getNasihTierBudgetPerMin(
  tier: AccessTier,
  verificationStatus: VerificationStatus = 'none'
): number {
  if (verificationStatus === 'suspended') {
    return SUSPENDED_BUDGET_PER_MIN;
  }
  return TIER_BUDGET_PER_MIN[tier] ?? TIER_BUDGET_PER_MIN.guest;
}

function isUnverifiedAccessScope(tier: AccessTier, verificationStatus: VerificationStatus): boolean {
  return tier === 'guest' || tier === 'registered' || verificationStatus === 'suspended';
}

export function checkNasihRateLimit(input: NasihRateLimitInput): NasihRateLimitDecision {
  const now = input.nowMs ?? Date.now();
  const verificationStatus: VerificationStatus = input.verificationStatus ?? 'none';
  const cost = input.operation === 'tts' && typeof input.speechCharacters === 'number'
    ? Math.max(0.2, Math.min(2, Math.ceil(input.speechCharacters / 400) * 0.2))
    : computeNasihOperationCost(input.operation, input.imageCount ?? 0);

  if (input.operation === 'provider_status') {
    const isUnverified = isUnverifiedAccessScope(input.tier, verificationStatus);
    const callerStatusKey = `ps_caller:${input.callerKey}`;
    const ipStatusKey = `ps_ip:${input.ipKey}`;
    const ipLimit = isUnverified ? PROVIDER_STATUS_LIMIT_PER_MIN : PROVIDER_STATUS_LIMIT_PER_MIN * 2;

    const existingCaller = pruneWindow(providerStatusBuckets.get(callerStatusKey) ?? [], now);
    const existingIp = pruneWindow(providerStatusBuckets.get(ipStatusKey) ?? [], now);
    const usedCaller = sumCost(existingCaller);
    const usedIp = sumCost(existingIp);

    if (usedCaller + cost > PROVIDER_STATUS_LIMIT_PER_MIN) {
      providerStatusBuckets.set(callerStatusKey, existingCaller);
      providerStatusBuckets.set(ipStatusKey, existingIp);
      return {
        allowed: false,
        tier: input.tier,
        verificationStatus,
        operation: input.operation,
        cost,
        limit: PROVIDER_STATUS_LIMIT_PER_MIN,
        used: usedCaller,
        remaining: Math.max(0, PROVIDER_STATUS_LIMIT_PER_MIN - usedCaller),
        retryAfterSec: computeRetryAfterSec(
          existingCaller,
          usedCaller + cost - PROVIDER_STATUS_LIMIT_PER_MIN,
          now
        ),
        scopeBlocked: 'provider_status',
      };
    }

    if (usedIp + cost > ipLimit) {
      providerStatusBuckets.set(callerStatusKey, existingCaller);
      providerStatusBuckets.set(ipStatusKey, existingIp);
      return {
        allowed: false,
        tier: input.tier,
        verificationStatus,
        operation: input.operation,
        cost,
        limit: ipLimit,
        used: usedIp,
        remaining: Math.max(0, ipLimit - usedIp),
        retryAfterSec: computeRetryAfterSec(existingIp, usedIp + cost - ipLimit, now),
        scopeBlocked: 'provider_status',
      };
    }

    providerStatusBuckets.set(callerStatusKey, [...existingCaller, { ts: now, cost }]);
    providerStatusBuckets.set(ipStatusKey, [...existingIp, { ts: now, cost }]);
    const nextUsed = usedCaller + cost;
    return {
      allowed: true,
      tier: input.tier,
      verificationStatus,
      operation: input.operation,
      cost,
      limit: PROVIDER_STATUS_LIMIT_PER_MIN,
      used: nextUsed,
      remaining: Math.max(0, PROVIDER_STATUS_LIMIT_PER_MIN - nextUsed),
      retryAfterSec: 0,
      scopeBlocked: null,
    };
  }

  const limit = getNasihTierBudgetPerMin(input.tier, verificationStatus);
  const callerEntries = pruneWindow(callerBuckets.get(input.callerKey) ?? [], now);
  const unverifiedIpEntries = pruneWindow(unverifiedIpBuckets.get(input.ipKey) ?? [], now);
  const ipEntries = pruneWindow(ipCeilingBuckets.get(input.ipKey) ?? [], now);

  const callerUsed = sumCost(callerEntries);
  const unverifiedIpUsed = sumCost(unverifiedIpEntries);
  const ipUsed = sumCost(ipEntries);

  if (callerUsed + cost > limit) {
    callerBuckets.set(input.callerKey, callerEntries);
    unverifiedIpBuckets.set(input.ipKey, unverifiedIpEntries);
    ipCeilingBuckets.set(input.ipKey, ipEntries);
    return {
      allowed: false,
      tier: input.tier,
      verificationStatus,
      operation: input.operation,
      cost,
      limit,
      used: callerUsed,
      remaining: Math.max(0, limit - callerUsed),
      retryAfterSec: computeRetryAfterSec(callerEntries, callerUsed + cost - limit, now),
      scopeBlocked: 'caller',
    };
  }

  const isUnverified = isUnverifiedAccessScope(input.tier, verificationStatus);
  if (isUnverified && unverifiedIpUsed + cost > UNVERIFIED_IP_CEILING_PER_MIN) {
    callerBuckets.set(input.callerKey, callerEntries);
    unverifiedIpBuckets.set(input.ipKey, unverifiedIpEntries);
    ipCeilingBuckets.set(input.ipKey, ipEntries);
    return {
      allowed: false,
      tier: input.tier,
      verificationStatus,
      operation: input.operation,
      cost,
      limit: UNVERIFIED_IP_CEILING_PER_MIN,
      used: unverifiedIpUsed,
      remaining: Math.max(0, UNVERIFIED_IP_CEILING_PER_MIN - unverifiedIpUsed),
      retryAfterSec: computeRetryAfterSec(
        unverifiedIpEntries,
        unverifiedIpUsed + cost - UNVERIFIED_IP_CEILING_PER_MIN,
        now
      ),
      scopeBlocked: 'unverified_ip_ceiling',
    };
  }

  if (ipUsed + cost > IP_SAFETY_CEILING_PER_MIN) {
    callerBuckets.set(input.callerKey, callerEntries);
    unverifiedIpBuckets.set(input.ipKey, unverifiedIpEntries);
    ipCeilingBuckets.set(input.ipKey, ipEntries);
    return {
      allowed: false,
      tier: input.tier,
      verificationStatus,
      operation: input.operation,
      cost,
      limit: IP_SAFETY_CEILING_PER_MIN,
      used: ipUsed,
      remaining: Math.max(0, IP_SAFETY_CEILING_PER_MIN - ipUsed),
      retryAfterSec: computeRetryAfterSec(ipEntries, ipUsed + cost - IP_SAFETY_CEILING_PER_MIN, now),
      scopeBlocked: 'ip_ceiling',
    };
  }

  const nextCaller = [...callerEntries, { ts: now, cost }];
  const nextIp = [...ipEntries, { ts: now, cost }];
  callerBuckets.set(input.callerKey, nextCaller);
  ipCeilingBuckets.set(input.ipKey, nextIp);
  if (isUnverified) {
    unverifiedIpBuckets.set(input.ipKey, [...unverifiedIpEntries, { ts: now, cost }]);
  }

  const nextUsed = callerUsed + cost;
  return {
    allowed: true,
    tier: input.tier,
    verificationStatus,
    operation: input.operation,
    cost,
    limit,
    used: nextUsed,
    remaining: Math.max(0, limit - nextUsed),
    retryAfterSec: 0,
    scopeBlocked: null,
  };
}

export function resetNasihRateLimiterForTests(): void {
  callerBuckets.clear();
  unverifiedIpBuckets.clear();
  ipCeilingBuckets.clear();
  providerStatusBuckets.clear();
}
