import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  acceptWabotiInspection,
  addListing,
  approveCircle,
  completeWabotiDelivery,
  createServerAccountSession,
  decideMaatOffer,
  getCatalogVersion,
  getPlatformSnapshot,
  getPublishedListingForRequest,
  getRecoveredStuckRunsOnStartup,
  getScopedPlatformSnapshot,
  getSessionByToken,
  getStateFilePath,
  isPersistentStoreHealthy,
  issueWabotiHandoverQr,
  revokeSessionToken,
  simulateBrokenLinkAndReplace,
  submitCircleObjection,
  topUpNebuWallet,
  transferNebuBalance,
  updateListingByOwner,
  updateServerAccountSession,
  withdrawListingByOwner,
} from './server/database.ts';
import {
  activateEngineForListing,
  activateEngineForPrivateSearch,
  controlEngineRunForAccount,
  getEngineMetrics,
  getEngineRunByIdForAccount,
  getEngineRunsForAccount,
  getEngineUpdatesForAccount,
  markEngineUpdatesReadForAccount,
  reEvaluateActiveRunsForChange,
  runMonitorTickNow,
  startContinuousEngineMonitor,
  verifyProposalFreshnessForAccount,
} from './server/opportunityEngine.ts';
import {
  benchmarkKhabeerChatModels,
  getCachedKhabeerValidation,
  runNasihChat,
  runNasihChatStream,
  runNasihTranscribe,
  runNasihTTS,
  validateAndNormalizeAudioInput,
  validateKhabeerConnection,
  verifyProviderSearchCapabilities,
} from './server/nasih.ts';
import {
  checkNasihRateLimit,
  type NasihRateLimitOperation,
} from './server/nasihRateLimit.ts';
import { isPublicationKey, publicationPayloadHash, ListingPublicationError } from './server/listingPublication.ts';
import {
  acquireNasihRequest,
  completeNasihRequest,
  configureNasihReceiptStore,
  computeNasihPayloadHash,
  normalizeNasihRequestId,
  releaseNasihRequest,
} from './server/nasihRequestDedup.ts';
import {
  buildSpecFromListing,
  checkValuationRateLimit,
  getBatchListingValuationSummaries,
  getValuationByIdForCaller,
  getValuationServiceStatus,
  linkValuationToPublishedListing,
  requestDualSideValuation,
  requestMarketValuation,
  runDailyValuationRefreshNow,
  startDailyValuationScheduler,
} from './server/valuationService.ts';
import { createTraceId, logSafeNasihOutcome, logSafeServerError, type SafeErrorLogEntry } from './server/security.ts';
import { hasValidSystemOperatorToken, requireSystemOperator } from './server/systemOperator.ts';
import {
  getEffectivePermissions,
  getRestrictionGuidance,
  normalizeVerificationStatus,
  type RestrictedActionKind,
} from './shared/accessControl.ts';
import type { AccessTier, ServerAccountSession, UserRole, ValuationSpecInput } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_STARTED_AT = Date.now();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // F10: Always return structured JSON (never Express HTML error pages) for body-parser errors on /api/*
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.path.startsWith('/api/')) {
      next(err);
      return;
    }
    const errObj = err && typeof err === 'object' ? (err as { type?: string; status?: number; statusCode?: number }) : null;
    if (errObj?.type === 'entity.too.large' || errObj?.status === 413 || errObj?.statusCode === 413) {
      res.status(413).json({
        error:
          'حجم الصورة أو التسجيل المرفق كبير جداً. يرجى اختيار صورة أصغر أو تسجيل صوتي أقصر / The attached image or voice payload is too large. Please try a smaller photo or shorter recording.',
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }
    if (errObj?.type === 'entity.parse.failed') {
      res.status(400).json({
        error: 'تنسيق JSON في الطلب غير صالح / Invalid JSON request body.',
        code: 'INVALID_JSON_BODY',
      });
      return;
    }
    if (errObj && ((errObj.status && errObj.status >= 400 && errObj.status < 500) || errObj.type)) {
      const status = errObj.status && errObj.status >= 400 && errObj.status < 500 ? errObj.status : 400;
      res.status(status).json({
        error: 'تعذر قراءة بيانات الطلب المرسلة. يرجى إعادة المحاولة / Could not read the request payload. Please try again.',
        code: 'INVALID_REQUEST_PAYLOAD',
      });
      return;
    }
    next(err);
  });

  // Security Confinement: Deny public HTTP access to private runtime data, checkpoints, backups, server source, and tests
  app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
    const rawPath = decodeURIComponent(req.path || '').toLowerCase();
    if (
      rawPath.startsWith('/.backups') ||
      rawPath.startsWith('/.aistudio') ||
      rawPath.startsWith('/data') ||
      rawPath.startsWith('/server') ||
      rawPath.startsWith('/tests') ||
      rawPath.startsWith('/.env') ||
      /(?:^|\/)guest-session-secret(?:$|\?)/.test(rawPath) ||
      /(?:^|\/)nasih-receipts\.json(?:$|\?)/.test(rawPath) ||
      rawPath === '/server.ts' ||
      rawPath === '/package.json' ||
      rawPath === '/package-lock.json' ||
      rawPath === '/bun.lock' ||
      rawPath === '/tsconfig.json'
    ) {
      res.status(403).type('text/plain').send('403 Forbidden: Access to internal resource is prohibited.');
      return;
    }
    next();
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');
  const SESSION_COOKIE_NAME = 'hm_sid';
  const GUEST_SID_COOKIE_NAME = 'hm_gsid';
  const nasihStateDir = path.dirname(getStateFilePath());
  configureNasihReceiptStore(path.join(nasihStateDir, 'nasih-receipts.json'));
  const guestSecretFile = path.join(nasihStateDir, 'guest-session-secret');
  // A process restart must not invalidate the identity of a recovering guest.
  if (!process.env.SESSION_HMAC_SECRET?.trim() && !process.env.SYSTEM_OPERATOR_TOKEN?.trim() && !fs.existsSync(guestSecretFile)) {
    fs.mkdirSync(nasihStateDir, { recursive: true });
    fs.writeFileSync(guestSecretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  }
  const GUEST_SID_HMAC_SECRET =
    process.env.SESSION_HMAC_SECRET?.trim() ||
    process.env.SYSTEM_OPERATOR_TOKEN?.trim() ||
    fs.readFileSync(guestSecretFile, 'utf8').trim();

  const parseCookies = (cookieHeader: string | undefined): Record<string, string> => {
    const out: Record<string, string> = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) out[k] = decodeURIComponent(v);
    }
    return out;
  };

  const setSessionCookie = (req: express.Request, res: express.Response, token: string) => {
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
    const attrs = [
      `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
      'Path=/',
      'HttpOnly',
      isHttps ? 'SameSite=None' : 'SameSite=Lax',
      ...(isHttps ? ['Secure'] : []),
      'Max-Age=2592000',
    ];
    res.append('Set-Cookie', attrs.join('; '));
  };

  const clearSessionCookie = (req: express.Request, res: express.Response) => {
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
    const attrs = [
      `${SESSION_COOKIE_NAME}=`,
      'Path=/',
      'HttpOnly',
      isHttps ? 'SameSite=None' : 'SameSite=Lax',
      ...(isHttps ? ['Secure'] : []),
      'Max-Age=0',
    ];
    res.append('Set-Cookie', attrs.join('; '));
  };

  const signGuestSid = (gsid: string): string => {
    const sig = crypto
      .createHmac('sha256', GUEST_SID_HMAC_SECRET)
      .update(gsid)
      .digest('base64url');
    return `${gsid}.${sig}`;
  };

  const verifyGuestSid = (rawToken: string | undefined): string | null => {
    if (!rawToken) return null;
    const dotIdx = rawToken.indexOf('.');
    if (dotIdx <= 0) return null;
    const gsid = rawToken.slice(0, dotIdx);
    const sig = rawToken.slice(dotIdx + 1);
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(gsid) || !sig) return null;
    const expectedSig = crypto
      .createHmac('sha256', GUEST_SID_HMAC_SECRET)
      .update(gsid)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length) return null;
    return crypto.timingSafeEqual(a, b) ? gsid : null;
  };

  const ensureGuestSid = (req: express.Request, res: express.Response): string => {
    const reqAny = req as express.Request & { _resolvedGuestSid?: string };
    if (reqAny._resolvedGuestSid) return reqAny._resolvedGuestSid;
    const cookies = parseCookies(req.headers.cookie);
    const existing = verifyGuestSid(cookies[GUEST_SID_COOKIE_NAME]);
    if (existing) {
      reqAny._resolvedGuestSid = existing;
      return existing;
    }
    const fresh = crypto.randomBytes(16).toString('hex');
    const signed = signGuestSid(fresh);
    const isHttps =
      req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
    const attrs = [
      `${GUEST_SID_COOKIE_NAME}=${encodeURIComponent(signed)}`,
      'Path=/',
      'HttpOnly',
      isHttps ? 'SameSite=None' : 'SameSite=Lax',
      ...(isHttps ? ['Secure'] : []),
      'Max-Age=2592000',
    ];
    res.append('Set-Cookie', attrs.join('; '));
    reqAny._resolvedGuestSid = fresh;
    return fresh;
  };

  const extractSessionToken = (req: express.Request): { token: string | null; viaBearer: boolean } => {
    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      const tok = authHeader.slice(7).trim();
      if (tok) return { token: tok, viaBearer: true };
    }
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      return { token: cookies[SESSION_COOKIE_NAME], viaBearer: false };
    }
    return { token: null, viaBearer: false };
  };

  const verifyMutationCsrf = (req: express.Request, viaBearer: boolean): boolean => {
    if (viaBearer) return true;
    const xReq = String(req.headers['x-requested-with'] || '').trim();
    if (xReq === 'HagatiClient') return true;
    const origin = String(req.headers.origin || '').trim();
    if (!origin) return true;
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      return Boolean(reqHost && originHost === reqHost);
    } catch {
      return false;
    }
  };

  const resolveCallerSession = (
    req: express.Request,
    res: express.Response,
    options?: { autoCreate?: boolean; requireCsrf?: boolean }
  ): { session: ServerAccountSession; token: string; viaBearer: boolean } | null => {
    const { token, viaBearer } = extractSessionToken(req);
    if (options?.requireCsrf && !verifyMutationCsrf(req, viaBearer)) {
      res.status(403).json({
        error: 'تم رفض الطلب لأسباب أمنية (تحقق من مصدر الطلب) / Forbidden: invalid request origin.',
        code: 'CSRF_ORIGIN_MISMATCH',
      });
      return null;
    }

    if (token) {
      const existing = getSessionByToken(token);
      if (existing) {
        return { session: existing, token, viaBearer };
      }
    }

    if (options?.autoCreate) {
      const created = createServerAccountSession();
      setSessionCookie(req, res, created.token);
      return { session: created.session, token: created.token, viaBearer: false };
    }

    res.status(401).json({
      error: 'يرجى بدء جلسة حساب صالحة أولاً / Authentication session required.',
      code: 'SESSION_REQUIRED',
    });
    return null;
  };

  const shouldSimulateAiFailure = (req: express.Request): boolean =>
    !isProd && String(req.headers['x-engine-simulate-ai-failure'] || '') === '1';

  // Health & Readiness probes (D0) — structured JSON; never exposes secrets
  const handleHealth = (_req: express.Request, res: express.Response) => {
    res.status(200).json({
      status: 'ok',
      service: 'hagati-mehtagati',
      mode: isProd ? 'production-prototype' : 'development-prototype',
      storage: 'persistent-json-file',
      uptimeSec: Math.floor((Date.now() - SERVER_STARTED_AT) / 1000),
      timestamp: new Date().toISOString(),
      modelConfigured: Boolean(process.env.KHABEER_API_KEY || process.env.GEMINI_API_KEY),
      ttsConfigured: Boolean(process.env.KHABEER_API_KEY || process.env.GEMINI_API_KEY),
      mapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_SERVER_API_KEY || process.env.PLACES_API_KEY || process.env.GOOGLE_PLACES_API_KEY),
    });
  };

  const handleReady = (_req: express.Request, res: express.Response) => {
    const snapshot = getPlatformSnapshot();
    const persistentStoreReady =
      isPersistentStoreHealthy() &&
      Array.isArray(snapshot.listings) &&
      Array.isArray(snapshot.circles) &&
      typeof snapshot.wallet?.available === 'number';
    const clientBundleReady = isProd
      ? fs.existsSync(path.join(distDir, 'index.html'))
      : true;
    const isReady = persistentStoreReady && clientBundleReady;

    res.status(isReady ? 200 : 503).json({
      status: isReady ? 'ready' : 'not_ready',
      release: 'NASIH-PUBLICATION-FIX-2026-12-02',
      checks: {
        persistentStore: persistentStoreReady,
        clientBundle: clientBundleReady,
        aiProviderConfigured: Boolean(process.env.KHABEER_API_KEY || process.env.GEMINI_API_KEY),
        ttsConfigured: Boolean(process.env.KHABEER_API_KEY || process.env.GEMINI_API_KEY),
        mapsConfigured: Boolean(process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_SERVER_API_KEY || process.env.PLACES_API_KEY || process.env.GOOGLE_PLACES_API_KEY),
      },
      timestamp: new Date().toISOString(),
    });
  };

  app.get('/api/health', handleHealth);
  app.get('/healthz', handleHealth);
  app.get('/api/ready', handleReady);
  app.get('/readyz', handleReady);

  // Server-authoritative session bootstrap (defaults to unauthenticated Level 0 Guest; never auto-grants KYC)
  app.get('/api/session', (req, res) => {
    const { token } = extractSessionToken(req);
    const session = token ? getSessionByToken(token) : null;
    res.setHeader('Cache-Control', 'no-store');
    if (!session) {
      res.json({
        authenticated: false,
        authModel: 'guest_level_0',
        session: null,
        permissions: getEffectivePermissions(null),
      });
      return;
    }
    res.json({
      authenticated: session.accessTier !== 'guest',
      authModel: session.isDemoAccount ? 'championship_demo_session' : 'prototype_server_session',
      session,
      token,
      permissions: getEffectivePermissions(session),
    });
  });

  const ALLOWED_ACCOUNT_ROLES = new Set<UserRole>(['individual', 'merchant', 'company', 'institution']);

  // Protocol T20 & A03 & A06: Explicit Registration (Google or Email demo integration -> Level 1 Registered ONLY)
  app.post('/api/session/register', (req, res) => {
    if (!verifyMutationCsrf(req, extractSessionToken(req).viaBearer)) {
      res.status(403).json({
        error: 'تم رفض الطلب لأسباب أمنية / Forbidden: invalid request origin.',
        code: 'CSRF_ORIGIN_MISMATCH',
      });
      return;
    }
    const body = req.body ?? {};
    const acceptedTerms = body.acceptedTerms === true;
    const acknowledgedPrivacy = body.acknowledgedPrivacy === true;
    const marketingOptIn = body.marketingOptIn === true;
    if (!acceptedTerms || !acknowledgedPrivacy) {
      res.status(400).json({
        error:
          'يجب الموافقة الصريحة على شروط الاستخدام والإقرار بقراءة إشعار الخصوصية بشكل منفصل قبل التسجيل / Separate acceptance of User Terms and acknowledgement of Privacy Notice are required.',
        code: 'CONSENT_REQUIRED',
      });
      return;
    }
    const authProvider: 'google' | 'email' = body.authProvider === 'google' ? 'google' : 'email';
    const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
    if (authProvider === 'email' && (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail))) {
      res.status(400).json({
        error: 'يرجى إدخال بريد إلكتروني صحيح للتسجيل / Please enter a valid email address.',
        code: 'INVALID_EMAIL',
      });
      return;
    }
    const role: UserRole = ALLOWED_ACCOUNT_ROLES.has(body.role) ? body.role : 'individual';
    const rawName = typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 60) : '';
    const emailPrefix = rawEmail ? rawEmail.split('@')[0] : '';
    const displayNameAr =
      rawName ||
      (authProvider === 'google' ? 'حساب Google مسجل' : emailPrefix || 'مستخدم مسجل بالبريد');
    const displayNameEn =
      rawName ||
      (authProvider === 'google' ? 'Google Registered User' : emailPrefix || 'Email Registered User');

    const maskedEmail = rawEmail
      ? rawEmail.replace(/^(.{1,2})[^@]*(@.*)$/, '$1***$2')
      : undefined;

    // Protocol A03 & A06: Company / Institution / Merchant NEVER receive automatic phone or KYC privileges!
    const created = createServerAccountSession({
      displayNameAr,
      displayNameEn,
      role,
      accessTier: 'registered',
      verificationStatus: 'registered_unverified',
      authProvider,
      emailMasked: maskedEmail,
      phoneVerified: false,
      kycStatus: 'none',
      accountSuspended: false,
      consents: {
        acceptedTerms: true,
        acknowledgedPrivacy: true,
        marketingOptIn,
        consentedAt: new Date().toISOString(),
      },
      isDemoAccount: false,
    });
    setSessionCookie(req, res, created.token);
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({
      authenticated: true,
      authModel: 'demo_auth_simulation',
      missingIntegrations: [
        'Production Google OAuth 2.0 / Email Verification Provider',
        'SMS OTP Phone Verification Gateway',
        'Official National ID / Commercial Registry KYC Provider',
      ],
      session: created.session,
      token: created.token,
      permissions: getEffectivePermissions(created.session),
    });
  });

  // Protocol A06 Level 2: Demo Phone Verification (requires Level 1 session; never grants KYC)
  app.post('/api/session/verify-phone', (req, res) => {
    const resolved = resolveCallerSession(req, res, { autoCreate: false, requireCsrf: true });
    if (!resolved) return;
    if (resolved.session.accountSuspended || resolved.session.verificationStatus === 'suspended') {
      res.status(403).json({
        error: 'هذا الحساب موقوف مؤقتاً ولا يمكن تعديل حالة التحقق / Account is suspended.',
        code: 'ACCOUNT_SUSPENDED',
      });
      return;
    }
    if (resolved.session.accessTier === 'guest') {
      res.status(403).json({
        error: 'يلزم تسجيل الدخول أو إنشاء حساب أولاً قبل تأكيد رقم الهاتف / Registration is required before phone verification.',
        code: 'REGISTRATION_REQUIRED',
      });
      return;
    }
    const phone = String(req.body?.phoneNumber ?? '').replace(/\s+/g, '');
    const otp = String(req.body?.otpCode ?? '').trim();
    if (!/^(\+?20)?0?1[0125][0-9]{8}$/.test(phone)) {
      res.status(400).json({
        error: 'يرجى إدخال رقم هاتف مصري صحيح (مثال: 01012345678) / Please enter a valid Egyptian mobile number.',
        code: 'INVALID_PHONE',
      });
      return;
    }
    if (otp !== '123456') {
      res.status(400).json({
        error: 'رمز التحقق التجريبي المطلوب هو 123456 (محاكاة بوابة OTP غير متصلة) / Demo OTP code is 123456 (real SMS gateway not integrated).',
        code: 'INVALID_DEMO_OTP',
      });
      return;
    }
    const updated = updateServerAccountSession(resolved.token, {
      phoneVerified: true,
      accessTier: resolved.session.kycStatus === 'approved' ? 'kyc' : 'phone',
      verificationStatus:
        resolved.session.kycStatus === 'approved'
          ? 'kyc_approved'
          : resolved.session.kycStatus === 'pending'
            ? 'kyc_pending'
            : resolved.session.kycStatus === 'needs_info'
              ? 'kyc_needs_info'
              : resolved.session.kycStatus === 'expired'
                ? 'kyc_expired'
                : 'phone_verified',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      authModel: 'demo_phone_otp_simulation',
      missingIntegration: 'Real SMS OTP Gateway',
      session: updated ?? resolved.session,
      permissions: getEffectivePermissions(updated ?? resolved.session),
    });
  });

  // Protocol A06 Level 3 & Section 12: Production KYC integration is unavailable -> honest pending submission only
  app.post('/api/session/submit-kyc', (req, res) => {
    const resolved = resolveCallerSession(req, res, { autoCreate: false, requireCsrf: true });
    if (!resolved) return;
    if (resolved.session.accountSuspended || resolved.session.verificationStatus === 'suspended') {
      res.status(403).json({
        error: 'الحساب موقوف مؤقتاً / Account is suspended.',
        code: 'ACCOUNT_SUSPENDED',
      });
      return;
    }
    if (!resolved.session.phoneVerified) {
      res.status(403).json({
        error: 'يلزم تأكيد رقم الهاتف أولاً قبل طلب توثيق الهوية (KYC) / Phone verification is required before submitting KYC.',
        code: 'PHONE_VERIFICATION_REQUIRED',
      });
      return;
    }
    // Section 12: Do NOT simulate successful production KYC approval on user submission
    const updated = updateServerAccountSession(resolved.token, {
      kycStatus: 'pending',
      accessTier: 'phone',
      verificationStatus: 'kyc_pending',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(202).json({
      authModel: 'demo_kyc_submission_pending',
      kycApproved: false,
      missingIntegration: 'Official KYC / National ID / Commercial Registry Verification Provider',
      messageAr:
        'تم تسجيل طلب توثيق الهوية بحالة «قيد المراجعة». نظراً لعدم ربط مزود تحقق هوية رسمي في هذه النسخة، لا يتم اعتماد صلاحيات KYC تلقائياً.',
      messageEn:
        'KYC request recorded as Pending Review. Because no live official KYC integration is connected in this release, approved KYC privileges are never granted automatically.',
      session: updated ?? resolved.session,
      permissions: getEffectivePermissions(updated ?? resolved.session),
    });
  });

  // Create a distinct server-verified session (blocks client-supplied accountId impersonation AND blocks non-demo privilege escalation)
  app.post('/api/session', (req, res) => {
    const body = req.body ?? {};
    if (
      (typeof body.accountId === 'string' && body.accountId.trim().length > 0) ||
      (typeof body.ownerAccountId === 'string' && body.ownerAccountId.trim().length > 0)
    ) {
      res.status(403).json({
        error:
          'لا يُسمح بتحديد أو انتحال معرّف حساب من الواجهة؛ يُصدر الخادم معرّف الحساب تلقائياً / Forbidden: client-supplied accountId or ownerAccountId is not permitted.',
        code: 'SESSION_IMPERSONATION_BLOCKED',
      });
      return;
    }
    if (
      body.accessTier === 'kyc' ||
      body.accessTier === 'phone' ||
      body.kycStatus === 'approved' ||
      body.phoneVerified === true
    ) {
      res.status(403).json({
        error:
          'لا يُسمح برفع مستوى التحقق أو انتحال صلاحيات الهاتف/KYC من العميل مباشرة / Forbidden: client-side privilege escalation is blocked.',
        code: 'PRIVILEGE_ESCALATION_BLOCKED',
      });
      return;
    }
    const role: UserRole = ALLOWED_ACCOUNT_ROLES.has(body.role) ? body.role : 'individual';
    const requestedTtlMs =
      !isProd && typeof body.ttlMs === 'number' && Number.isFinite(body.ttlMs) && body.ttlMs >= 500
        ? body.ttlMs
        : undefined;
    const requestedTier: AccessTier = body.accessTier === 'registered' ? 'registered' : 'guest';
    const created = createServerAccountSession({
      displayNameAr: typeof body.displayNameAr === 'string' ? body.displayNameAr.slice(0, 80) : undefined,
      displayNameEn: typeof body.displayNameEn === 'string' ? body.displayNameEn.slice(0, 80) : undefined,
      role,
      accessTier: requestedTier,
      verificationStatus: requestedTier === 'registered' ? 'registered_unverified' : 'none',
      phoneVerified: false,
      kycStatus: 'none',
      accountSuspended: false,
      isDemoAccount: false,
      ttlMs: requestedTtlMs,
    });
    setSessionCookie(req, res, created.token);
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({
      authModel: 'prototype_server_session',
      expiresAt: created.expiresAt,
      session: created.session,
      token: created.token,
      permissions: getEffectivePermissions(created.session),
    });
  });

  // Server-side session logout / token revocation (C17: idempotent; restores Guest Level 0 permissions)
  app.post('/api/session/logout', (req, res) => {
    const { token, viaBearer } = extractSessionToken(req);
    if (!verifyMutationCsrf(req, viaBearer)) {
      res.status(403).json({
        error: 'تم رفض الطلب لأسباب أمنية / Forbidden: invalid request origin.',
        code: 'CSRF_ORIGIN_MISMATCH',
      });
      return;
    }
    const revoked = token ? revokeSessionToken(token) : false;
    clearSessionCookie(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      revoked,
      authenticated: false,
      session: null,
      permissions: getEffectivePermissions(null),
    });
  });

  // Update non-privilege profile fields only; strictly rejects client-side manipulation of verification/accessTier
  app.patch('/api/session', (req, res) => {
    const resolved = resolveCallerSession(req, res, { autoCreate: false, requireCsrf: true });
    if (!resolved) return;
    const body = req.body ?? {};
    if (
      body.accessTier !== undefined ||
      body.verificationStatus !== undefined ||
      body.phoneVerified !== undefined ||
      body.kycStatus !== undefined ||
      body.accountSuspended !== undefined ||
      body.isDemoAccount !== undefined
    ) {
      res.status(403).json({
        error:
          'لا يُسمح بتعديل حالة التحقق أو مستوى الوصول من الواجهة / Forbidden: client-side manipulation of verification status is blocked.',
        code: 'PRIVILEGE_ESCALATION_BLOCKED',
      });
      return;
    }
    const updated = updateServerAccountSession(resolved.token, {
      role: ALLOWED_ACCOUNT_ROLES.has(body.role) ? body.role : undefined,
      displayNameAr: typeof body.displayNameAr === 'string' ? body.displayNameAr.slice(0, 80) : undefined,
      displayNameEn: typeof body.displayNameEn === 'string' ? body.displayNameEn.slice(0, 80) : undefined,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      session: updated ?? resolved.session,
      permissions: getEffectivePermissions(updated ?? resolved.session),
    });
  });

  // Section 10: Isolated Championship Demonstration Mode Control Endpoint
  // Strictly isolated: ONLY operates on demo sessions (isDemoAccount: true), NEVER upgrades real accounts or grants production privileges.
  app.post('/api/demo/switch-state', (req, res) => {
    if (!verifyMutationCsrf(req, extractSessionToken(req).viaBearer)) {
      res.status(403).json({
        error: 'تم رفض الطلب لأسباب أمنية / Forbidden: invalid request origin.',
        code: 'CSRF_ORIGIN_MISMATCH',
      });
      return;
    }
    const body = req.body ?? {};
    if (body.grantProductionPrivileges === true || body.targetAccountId) {
      res.status(403).json({
        error:
          'أدوات التحكيم التجريبية معزولة ولا تمنح أي صلاحيات إنتاجية أو تتحكم بحسابات أخرى / Championship demo controls cannot grant production privileges.',
        code: 'DEMO_PRIVILEGE_ESCALATION_BLOCKED',
      });
      return;
    }
    const role: UserRole = ALLOWED_ACCOUNT_ROLES.has(body.role) ? body.role : 'individual';
    const rawState = String(body.accessState || 'guest');

    let accessTier: AccessTier = 'guest';
    let phoneVerified = false;
    let kycStatus: ServerAccountSession['kycStatus'] = 'none';
    let accountSuspended = false;

    if (rawState === 'registered') {
      accessTier = 'registered';
    } else if (rawState === 'phone') {
      accessTier = 'phone';
      phoneVerified = true;
    } else if (rawState === 'kyc_approved' || rawState === 'kyc') {
      accessTier = 'kyc';
      phoneVerified = true;
      kycStatus = 'approved';
    } else if (rawState === 'kyc_pending') {
      accessTier = 'phone';
      phoneVerified = true;
      kycStatus = 'pending';
    } else if (rawState === 'kyc_needs_info') {
      accessTier = 'phone';
      phoneVerified = true;
      kycStatus = 'needs_info';
    } else if (rawState === 'kyc_expired') {
      accessTier = 'phone';
      phoneVerified = true;
      kycStatus = 'expired';
    } else if (rawState === 'suspended') {
      accessTier = 'phone';
      phoneVerified = true;
      kycStatus = 'none';
      accountSuspended = true;
    }

    const verificationStatus = normalizeVerificationStatus({
      accessTier,
      phoneVerified,
      kycStatus,
      accountSuspended,
    });

    const demoNames: Record<UserRole, { ar: string; en: string }> = {
      individual: { ar: 'حساب عرض تجريبي — فرد', en: 'Demo Account — Individual' },
      merchant: { ar: 'حساب عرض تجريبي — تاجر', en: 'Demo Account — Merchant' },
      company: { ar: 'حساب عرض تجريبي — شركة', en: 'Demo Account — Company' },
      institution: { ar: 'حساب عرض تجريبي — مؤسسة', en: 'Demo Account — Institution' },
    };

    const { token: currentTok } = extractSessionToken(req);
    const existing = currentTok ? getSessionByToken(currentTok) : null;

    if (existing && existing.isDemoAccount && currentTok) {
      const updated = updateServerAccountSession(currentTok, {
        role,
        accessTier,
        verificationStatus,
        phoneVerified,
        kycStatus,
        accountSuspended,
        displayNameAr: demoNames[role].ar,
        displayNameEn: demoNames[role].en,
        demoNoticeAr: 'بيانات وحالة عرض تجريبية للتحكيم — لا تمنح صلاحيات إنتاجية حقيقية.',
        demoNoticeEn: 'Simulated championship demo state — grants zero real production privileges.',
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        isDemoMode: true,
        productionPrivilegesGranted: false,
        session: updated ?? existing,
        token: currentTok,
        permissions: getEffectivePermissions(updated ?? existing),
      });
      return;
    }

    const created = createServerAccountSession({
      displayNameAr: demoNames[role].ar,
      displayNameEn: demoNames[role].en,
      role,
      accessTier,
      verificationStatus,
      authProvider: 'demo',
      phoneVerified,
      kycStatus,
      accountSuspended,
      isDemoAccount: true,
      demoNoticeAr: 'بيانات وحالة عرض تجريبية للتحكيم — لا تمنح صلاحيات إنتاجية حقيقية.',
      demoNoticeEn: 'Simulated championship demo state — grants zero real production privileges.',
    });
    setSessionCookie(req, res, created.token);
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json({
      isDemoMode: true,
      productionPrivilegesGranted: false,
      session: created.session,
      token: created.token,
      permissions: getEffectivePermissions(created.session),
    });
  });

  const getNasihClientIp = (req: express.Request): string => {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return forwarded || req.ip || req.socket?.remoteAddress || 'unknown';
  };

  const resolveNasihCallerScope = (
    req: express.Request,
    res: express.Response,
    callerSession: ServerAccountSession | null
  ): string => {
    const perms = getEffectivePermissions(callerSession);
    if (callerSession?.accountId && perms.effectiveTier !== 'guest') {
      return `acct:${callerSession.accountId}`;
    }
    return `gsid:${ensureGuestSid(req, res)}`;
  };

  app.get('/api/nasih/context', (req, res) => {
    const { token } = extractSessionToken(req);
    const session = token ? getSessionByToken(token) : null;
    const scope = resolveNasihCallerScope(req, res, session);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ scope: crypto.createHash('sha256').update(`nasih-recovery:${scope}`).digest('hex') });
  });

  const extractSafeRetryAfterSeconds = (err: unknown): number | undefined => {
    if (!err || typeof err !== 'object') return undefined;
    const raw =
      (err as { retryAfterSeconds?: unknown; retryAfter?: unknown }).retryAfterSeconds ??
      (err as { retryAfter?: unknown }).retryAfter;
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) {
      return Math.min(3600, Math.ceil(n));
    }
    return undefined;
  };

  const mapNasihErrorToHttpResponse = (
    err: unknown,
    isEn: boolean,
    logged: SafeErrorLogEntry,
    operation: 'chat' | 'transcribe' = 'chat'
  ): { httpStatus: number; code: string; message: string; retryAfterSec?: number } => {
    const retryAfterSec = extractSafeRetryAfterSeconds(err);
    const errCode = err && typeof err === 'object' ? String((err as { code?: unknown }).code ?? '') : '';

    if (errCode === 'MISSING_API_KEY' || logged.errorCode === 'MISSING_API_KEY') {
      return {
        httpStatus: 503,
        code: 'MISSING_API_KEY',
        message: isEn
          ? 'AI provider API key is missing on the server. Please configure KHABEER_API_KEY in Settings > Secrets.'
          : 'مفتاح مزود الذكاء الاصطناعي غير مضبوط على الخادم حالياً. يرجى ضبط KHABEER_API_KEY من Settings > Secrets.',
      };
    }

    if (logged.category === 'payload_too_large') {
      return {
        httpStatus: 413,
        code: 'PAYLOAD_TOO_LARGE',
        message:
          operation === 'transcribe'
            ? isEn
              ? 'Voice clip is too long. Please keep voice messages under 60 seconds.'
              : 'المقطع الصوتي طويل جداً. يرجى إبقاء التسجيل أقل من 60 ثانية.'
            : isEn
              ? 'The attached image is too large to process. Please try a smaller photo.'
              : 'حجم الصورة المرفقة كبير جداً للمعالجة. يرجى تجربة صورة أصغر.',
      };
    }

    if (logged.category === 'invalid_input') {
      return {
        httpStatus: 400,
        code: operation === 'transcribe' ? 'UNSUPPORTED_AUDIO_FORMAT' : 'INVALID_INPUT',
        message:
          operation === 'transcribe'
            ? isEn
              ? 'Unsupported or invalid audio format.'
              : 'صيغة المقطع الصوتي غير مدعومة أو غير صالحة.'
            : isEn
              ? 'Could not process the attached image or message format. Please check and retry.'
              : 'تعذر قراءة صيغة الصورة أو الرسالة المرفقة. يرجى المراجعة والمحاولة مرة أخرى.',
      };
    }

    if (logged.category === 'quota_exceeded' || logged.category === 'rate_limited') {
      return {
        httpStatus: 429,
        code: logged.category === 'quota_exceeded' ? 'PROVIDER_QUOTA_EXCEEDED' : 'PROVIDER_RATE_LIMITED',
        retryAfterSec,
        message: isEn
          ? 'AI provider quota or rate limit was temporarily reached (429). Please wait briefly before tapping Retry.'
          : 'تم بلوغ حد أو حصة مزود الذكاء الاصطناعي مؤقتاً (429). يرجى الانتظار قليلاً ثم الضغط على «إعادة المحاولة».',
      };
    }

    if (logged.httpStatus === 401 || errCode === 'PROVIDER_UNAUTHORIZED' || logged.errorCode === 'PROVIDER_UNAUTHORIZED') {
      return {
        httpStatus: 401,
        code: 'PROVIDER_UNAUTHORIZED',
        message: isEn
          ? 'AI provider rejected authentication credentials (401). Please check Settings > Secrets.'
          : 'رفض مزود الذكاء الاصطناعي بيانات التحقق (401). يرجى مراجعة المفتاح في Settings > Secrets.',
      };
    }

    if (logged.httpStatus === 403 || errCode === 'PROVIDER_FORBIDDEN' || logged.errorCode === 'PROVIDER_FORBIDDEN') {
      return {
        httpStatus: 403,
        code: 'PROVIDER_FORBIDDEN',
        message: isEn
          ? 'Access denied by the AI provider (403). Please verify API key permissions or model access.'
          : 'ممنوع الوصول لدى مزود الذكاء الاصطناعي (403). يرجى التحقق من صلاحيات المفتاح أو النموذج.',
      };
    }

    if (logged.category === 'auth_config') {
      return {
        httpStatus: 503,
        code: logged.errorCode || 'AUTH_CONFIG_ERROR',
        message: isEn
          ? 'AI service API key is missing or invalid on the server. Please check Settings > Secrets.'
          : 'مفتاح خدمة الذكاء الاصطناعي غير مضبوط أو غير صالح على الخادم. يرجى مراجعة Settings > Secrets.',
      };
    }

    if (
      logged.category === 'not_found' ||
      logged.httpStatus === 404 ||
      errCode === 'PROVIDER_NOT_FOUND' ||
      logged.errorCode === 'PROVIDER_NOT_FOUND'
    ) {
      return {
        httpStatus: 404,
        code: 'PROVIDER_NOT_FOUND',
        message: isEn
          ? 'The requested AI model or provider endpoint was not found (404). Please try again shortly.'
          : 'النموذج أو مسار الخدمة المطلوب غير موجود لدى المزود (404). يرجى المحاولة بعد قليل.',
      };
    }

    if (logged.category === 'timeout') {
      return {
        httpStatus: 504,
        code: 'DEADLINE_EXCEEDED',
        message:
          operation === 'transcribe'
            ? isEn
              ? 'Voice transcription timed out. Please tap Retry or record a shorter clip.'
              : 'انتهت مهلة تحويل الصوت إلى نص. يرجى المحاولة مجدداً أو إرسال تسجيل أقصر.'
            : isEn
              ? 'The AI service took too long to respond and timed out. Please tap Retry.'
              : 'انتهت مهلة انتظار رد الخدمة الذكية. يرجى الضغط على «إعادة المحاولة».',
      };
    }

    if (logged.category === 'network_error') {
      return {
        httpStatus: 502,
        code: 'UPSTREAM_NETWORK_ERROR',
        message: isEn
          ? 'Could not reach the AI provider due to a network or gateway error. Please tap Retry.'
          : 'تعذر الاتصال بمزود الذكاء الاصطناعي بسبب عطل شبكة مؤقت. يرجى الضغط على «إعادة المحاولة».',
      };
    }

    if (logged.category === 'empty_model_reply') {
      return {
        httpStatus: 502,
        code: 'EMPTY_MODEL_REPLY',
        message:
          operation === 'transcribe'
            ? isEn
              ? 'No clear speech could be extracted from the audio clip. Please try speaking closer to the microphone.'
              : 'لم يتم استخراج كلام واضح من المقطع الصوتي. يرجى التحدث قرب الميكروفون.'
            : isEn
              ? 'Nasih returned an empty reply. Please tap Retry.'
              : 'أعاد ناصح رداً فارغاً. يرجى الضغط على «إعادة المحاولة».',
      };
    }

    if (logged.category === 'service_unavailable') {
      return {
        httpStatus: 503,
        code: 'PROVIDER_UNAVAILABLE',
        message:
          operation === 'transcribe'
            ? isEn
              ? 'Voice transcription service is temporarily unavailable (503). Please retry shortly.'
              : 'خدمة تحويل الصوت غير متاحة مؤقتاً (503). يرجى المحاولة بعد لحظات.'
            : isEn
              ? 'The AI service is temporarily unavailable (503). Please tap Retry in a moment.'
              : 'خدمة الذكاء الاصطناعي غير متاحة مؤقتاً (503). يرجى الضغط على «إعادة المحاولة» بعد لحظات.',
      };
    }

    if (logged.category === 'upstream_provider_error') {
      const upstreamStatus =
        logged.httpStatus && logged.httpStatus >= 500 && logged.httpStatus < 600
          ? logged.httpStatus
          : 502;
      return {
        httpStatus: upstreamStatus,
        code: logged.errorCode || 'UPSTREAM_PROVIDER_ERROR',
        message:
          operation === 'transcribe'
            ? isEn
              ? `Voice transcription provider returned an upstream error (${upstreamStatus}). Please tap Retry.`
              : `أعاد مزود تحويل الصوت خطأ مؤقتاً (${upstreamStatus}). يرجى إعادة المحاولة.`
            : isEn
              ? `The AI provider returned a temporary server error (${upstreamStatus}). Please tap Retry.`
              : `أعاد مزود الذكاء الاصطناعي خطأ خادم مؤقتاً (${upstreamStatus}). يرجى الضغط على «إعادة المحاولة».`,
      };
    }

    return {
      httpStatus: 500,
      code: logged.errorCode || (operation === 'transcribe' ? 'TRANSCRIBE_FAILED' : 'NASIH_CHAT_FAILED'),
      message:
        operation === 'transcribe'
          ? isEn
            ? 'Failed to transcribe voice message right now. Please tap Retry.'
            : 'تعذر تحويل المقطع الصوتي حالياً. يرجى المحاولة مرة أخرى.'
          : isEn
            ? 'Could not complete your request with Nasih right now. Please tap Retry.'
            : 'تعذر إتمام الطلب مع ناصح حالياً. يرجى الضغط على «إعادة المحاولة».',
    };
  };

  const enforceNasihRateLimit = (
    req: express.Request,
    res: express.Response,
    callerSession: ServerAccountSession | null,
    operation: NasihRateLimitOperation,
    imageCount = 0,
    isEn = false
  ): boolean => {
    const perms = getEffectivePermissions(callerSession);
    const ip = getNasihClientIp(req);
    const callerKey = resolveNasihCallerScope(req, res, callerSession);
    const decision = checkNasihRateLimit({
      callerKey,
      ipKey: `ip:${ip}`,
      tier: perms.effectiveTier,
      verificationStatus: perms.verificationStatus,
      operation,
      imageCount,
    });
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSec));
      res.status(429).json({
        error: isEn
          ? `Rate limit reached for this operation (${decision.tier} tier). Please wait ${decision.retryAfterSec}s before trying again.`
          : `تم تجاوز حد الطلبات المسموح حالياً لهذه العملية (المستوى: ${decision.tier}). يرجى الانتظار ${decision.retryAfterSec} ثانية ثم المحاولة مجدداً.`,
        code: 'NASIH_RATE_LIMITED',
        retryAfterSec: decision.retryAfterSec,
        tier: decision.tier,
        operation: decision.operation,
        limit: decision.limit,
        used: decision.used,
      });
      return false;
    }
    return true;
  };

  // AI provider status endpoint: guests/users receive sanitized cached readiness only; live probes & benchmarks require SYSTEM_OPERATOR_TOKEN
  app.get('/api/nasih/provider-status', async (req, res) => {
    const wantsSearchProbe =
      String(req.query.verifySearch || '') === '1' || String(req.query.refresh || '') === '1';
    const benchParam = String(req.query.bench || '');
    const wantsBench = benchParam === '1' || benchParam === 'vision' || benchParam === 'all';

    if (wantsSearchProbe || wantsBench) {
      if (!requireSystemOperator(req, res)) return;
    }

    const { token } = extractSessionToken(req);
    const callerSession = token ? getSessionByToken(token) : null;
    if (!enforceNasihRateLimit(req, res, callerSession, 'provider_status', 0, false)) {
      return;
    }

    const isOperator = hasValidSystemOperatorToken(req);
    res.setHeader('Cache-Control', 'no-store');

    if (!isOperator) {
      const cached = await getCachedKhabeerValidation();
      res.status(200).json({
        connected: cached.connected,
        khabeerConfigured: cached.khabeerConfigured,
        geminiConfigured: cached.geminiConfigured,
        googlePlacesServerConfigured: Boolean(cached.googlePlacesServerConfigured),
        activeRouting: {
          chatText: { configured: cached.activeRouting.chatText.provider !== 'none' },
          chatAndImage: { configured: cached.activeRouting.chatAndImage.provider !== 'none' },
          webResearch: { configured: cached.activeRouting.webResearch.provider !== 'none' },
          mapsGrounding: {
            configured: cached.activeRouting.mapsGrounding.provider !== 'none',
            activeInRuntime: false,
            runtimeProvider: cached.activeRouting.localPlaces?.configured ? 'google_places_new' : 'none',
          },
          localPlaces: { configured: Boolean(cached.activeRouting.localPlaces?.configured) },
          tts: { configured: cached.activeRouting.tts.provider !== 'none' },
          transcribe: { configured: cached.activeRouting.transcribe.provider !== 'none' },
        },
      });
      return;
    }

    const result = await validateKhabeerConnection();
    if (String(req.query.verifySearch || '') === '1') {
      const searchVerification = await verifyProviderSearchCapabilities(String(req.query.refresh || '') === '1');
      result.searchVerification = searchVerification;
      result.activeRouting.webResearch = searchVerification.khabeerGoogleSearchSupported
        ? { provider: 'khabeer', model: result.capabilities.imageModels[0] || result.capabilities.chatModels[0] || null }
        : searchVerification.geminiGoogleSearchSupported
          ? { provider: 'gemini', model: searchVerification.geminiGoogleSearchModel }
          : searchVerification.liveExternalWebSearchSupported && result.connected
            ? {
                provider: 'khabeer',
                model: `${result.capabilities.chatModels[0] || 'gemini-3-flash'} + live_external_web_research`,
              }
            : { provider: 'none', model: null };
    }
    if (wantsBench) {
      const benchMode = benchParam === 'vision' ? 'vision' : benchParam === 'all' ? 'all' : 'text';
      const bench = await benchmarkKhabeerChatModels(benchMode);
      res.status(200).json({ ...result, bench });
      return;
    }
    res.status(200).json(result);
  });

  // Caller-scoped platform data snapshot (redacts personal balances for guests/Level 1 and anonymises circles for non-KYC)
  app.get('/api/data', (req, res) => {
    const { token } = extractSessionToken(req);
    const session = token ? getSessionByToken(token) : null;
    if (!session) {
      ensureGuestSid(req, res);
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(getScopedPlatformSnapshot(session));
  });

  const requirePermission = (
    req: express.Request,
    res: express.Response,
    action: RestrictedActionKind
  ): { session: ServerAccountSession; token: string; viaBearer: boolean } | null => {
    const resolved = resolveCallerSession(req, res, { autoCreate: false, requireCsrf: true });
    if (!resolved) return null;
    const perms = getEffectivePermissions(resolved.session);
    const allowed =
      action === 'publish_listing'
        ? perms.canPublishListing
        : action === 'save_activity'
          ? perms.canSaveAccountActivity
          : action === 'circle_interaction'
            ? perms.canInteractCircles
            : action === 'nebu_transaction'
              ? perms.canTransactNebu
              : perms.canViewPersonalBalances;
    if (!allowed) {
      const guidanceAr = getRestrictionGuidance(action, resolved.session, 'ar');
      const guidanceEn = getRestrictionGuidance(action, resolved.session, 'en');
      res.status(403).json({
        error: `${guidanceAr.message} / ${guidanceEn.message}`,
        code:
          perms.verificationStatus === 'suspended'
            ? 'ACCOUNT_SUSPENDED'
            : action === 'publish_listing' || action === 'save_activity'
              ? 'PHONE_VERIFICATION_REQUIRED'
              : 'KYC_VERIFICATION_REQUIRED',
        verificationStatus: perms.verificationStatus,
        nextStep: guidanceAr.nextStep,
      });
      return null;
    }
    return resolved;
  };

  // Publish a new listing (strictly enforces server-derived Level 2+ Phone/KYC permission; ignores client accessTier)
  app.post('/api/listings', async (req, res) => {
    try {
      const resolved = requirePermission(req, res, 'publish_listing');
      if (!resolved) return;
      const perms = getEffectivePermissions(resolved.session);
      if (req.body?.publishConsent !== true) {
        res.status(400).json({
          code: 'EXPLICIT_PUBLISH_CONSENT_REQUIRED',
          error: 'راجع البيانات والصور ووافق صراحةً على النشر أولاً / Review the details and photos and explicitly consent before publishing.',
        });
        return;
      }

      const {
        accessTier: _ignoredClientTier,
        ownerAccountId: _ignoredClientOwnerId,
        publishConsent: _publishConsent,
        ...payload
      } = req.body ?? {};
      const effectiveTier: 'phone' | 'kyc' = perms.effectiveTier === 'kyc' ? 'kyc' : 'phone';
      if (!payload.titleAr || !payload.descriptionAr) {
        res.status(400).json({ error: 'Title and description are required.' });
        return;
      }

      const publicationKey = req.get('Idempotency-Key');
      if (!isPublicationKey(publicationKey)) {
        res.status(400).json({
          code: 'PUBLICATION_KEY_REQUIRED',
          error: 'تعذر تحديد طلب النشر. حدّث الصفحة ثم حاول مجدداً / A valid Idempotency-Key is required for publication.',
        });
        return;
      }
      const payloadHash = publicationPayloadHash(payload);
      const previous = getPublishedListingForRequest(resolved.session.accountId, publicationKey, payloadHash);
      if (previous) {
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(200).json({
          listing: previous, listingId: previous.id, version: previous.version ?? 1,
          deduplicated: true, snapshot: getScopedPlatformSnapshot(resolved.session),
        });
        return;
      }

      const created = addListing({
        ...payload,
        ownerAccountId: resolved.session.accountId,
        ownerNameAr: resolved.session.displayNameAr,
        ownerNameEn: resolved.session.displayNameEn,
        ownerRole: resolved.session.role,
        ownerTier: effectiveTier,
        isDemoData: Boolean(resolved.session.isDemoAccount || payload.isDemoData),
      }, { key: publicationKey, payloadHash });

      let followUpStatus: 'complete' | 'pending' = 'complete';
      try {
        // Promote explicitly referenced valuations from private draft to public listing linkage
        if (created.valuationId) {
          linkValuationToPublishedListing({
            valuationId: created.valuationId,
            listingId: created.id,
            listingVersion: created.version ?? 1,
            side: 'single',
            ownerAccountId: resolved.session.accountId,
          });
        }
        if (created.offeringValuationId) {
          linkValuationToPublishedListing({
            valuationId: created.offeringValuationId,
            listingId: created.id,
            listingVersion: created.version ?? 1,
            side: 'offering',
            ownerAccountId: resolved.session.accountId,
          });
        }
        if (created.neededValuationId) {
          linkValuationToPublishedListing({
            valuationId: created.neededValuationId,
            listingId: created.id,
            listingVersion: created.version ?? 1,
            side: 'needed',
            ownerAccountId: resolved.session.accountId,
          });
        }

        // Trigger event-driven continuous re-evaluation for active engine runs on the server
        await reEvaluateActiveRunsForChange('listing_created', created.id, {
          simulateAiFailure: shouldSimulateAiFailure(req),
        });
      } catch (err) {
        // The publication and its receipt are already committed. A failed
        // downstream refresh must not turn that fact into a failed publication.
        followUpStatus = 'pending';
        logSafeServerError('warn', { route: '/api/listings', operation: 'publication_follow_up' }, err);
      }

      res.status(201).json({
        listing: created,
        listingId: created.id,
        version: created.version ?? 1,
        followUpStatus,
        snapshot: getScopedPlatformSnapshot(resolved.session),
      });
    } catch (err) {
      if (err instanceof ListingPublicationError) {
        res.status(err.status).json({
          code: err.code,
          error: err.status === 409
            ? 'محتوى إعادة المحاولة مختلف عن طلب النشر الأصلي. راجع التسجيل السابق أولاً / Retry payload differs from the original publication.'
            : 'تعذر تأكيد الحفظ الدائم. احتفظ بالطلب وأعد المحاولة بنفس البيانات / Durable storage is unavailable. Retry with the same publication request.',
        });
        return;
      }
      const logged = logSafeServerError(
        'error',
        { route: '/api/listings', operation: 'create_listing' },
        err
      );
      res.status(500).json({
        error: 'تعذر حفظ العرض حالياً. يرجى المحاولة مجدداً / Failed to save listing. Please try again.',
        traceId: logged.traceId,
      });
    }
  });

  // Owner-only listing update (increments version & re-evaluates active engine runs)
  app.patch('/api/listings/:id', async (req, res) => {
    try {
      const resolved = requirePermission(req, res, 'save_activity');
      if (!resolved) return;

      const patch = req.body ?? {};
      const result = updateListingByOwner(req.params.id, resolved.session.accountId, {
        titleAr: typeof patch.titleAr === 'string' ? patch.titleAr : undefined,
        titleEn: typeof patch.titleEn === 'string' ? patch.titleEn : undefined,
        descriptionAr: typeof patch.descriptionAr === 'string' ? patch.descriptionAr : undefined,
        descriptionEn: typeof patch.descriptionEn === 'string' ? patch.descriptionEn : undefined,
        valueNebu:
          patch.valueNebu === null
            ? null
            : typeof patch.valueNebu === 'number' && Number.isFinite(patch.valueNebu) && patch.valueNebu >= 0
              ? patch.valueNebu
              : undefined,
        ownerAskingPriceNebu:
          patch.ownerAskingPriceNebu === null
            ? null
            : typeof patch.ownerAskingPriceNebu === 'number' &&
                Number.isFinite(patch.ownerAskingPriceNebu) &&
                patch.ownerAskingPriceNebu >= 0
              ? patch.ownerAskingPriceNebu
              : undefined,
        requesterBudgetNebu:
          patch.requesterBudgetNebu === null
            ? null
            : typeof patch.requesterBudgetNebu === 'number' &&
                Number.isFinite(patch.requesterBudgetNebu) &&
                patch.requesterBudgetNebu >= 0
              ? patch.requesterBudgetNebu
              : undefined,
        valuationId: typeof patch.valuationId === 'string' ? patch.valuationId.trim() : undefined,
        offeringValuationId:
          typeof patch.offeringValuationId === 'string' ? patch.offeringValuationId.trim() : undefined,
        neededValuationId:
          typeof patch.neededValuationId === 'string' ? patch.neededValuationId.trim() : undefined,
        valuationSpecSummary:
          typeof patch.valuationSpecSummary === 'string' ? patch.valuationSpecSummary.trim() : undefined,
        availabilityStatus:
          patch.availabilityStatus === 'available' ||
          patch.availabilityStatus === 'withdrawn' ||
          patch.availabilityStatus === 'fulfilled'
            ? patch.availabilityStatus
            : undefined,
        timeWindowAr: typeof patch.timeWindowAr === 'string' ? patch.timeWindowAr : undefined,
        timeWindowEn: typeof patch.timeWindowEn === 'string' ? patch.timeWindowEn : undefined,
        executionMode:
          patch.executionMode === 'remote' || patch.executionMode === 'online'
            ? 'remote'
            : patch.executionMode === 'in_person' ||
                patch.executionMode === 'delivery' ||
                patch.executionMode === 'hybrid'
              ? patch.executionMode
              : undefined,
        mandatoryRequirementsAr: Array.isArray(patch.mandatoryRequirementsAr)
          ? patch.mandatoryRequirementsAr.filter((x: unknown): x is string => typeof x === 'string')
          : undefined,
        mandatoryRequirementsEn: Array.isArray(patch.mandatoryRequirementsEn)
          ? patch.mandatoryRequirementsEn.filter((x: unknown): x is string => typeof x === 'string')
          : undefined,
        preferencesAr: Array.isArray(patch.preferencesAr)
          ? patch.preferencesAr.filter((x: unknown): x is string => typeof x === 'string')
          : undefined,
        preferencesEn: Array.isArray(patch.preferencesEn)
          ? patch.preferencesEn.filter((x: unknown): x is string => typeof x === 'string')
          : undefined,
        haveSummaryAr: typeof patch.haveSummaryAr === 'string' ? patch.haveSummaryAr : undefined,
        haveSummaryEn: typeof patch.haveSummaryEn === 'string' ? patch.haveSummaryEn : undefined,
        needSummaryAr: typeof patch.needSummaryAr === 'string' ? patch.needSummaryAr : undefined,
        needSummaryEn: typeof patch.needSummaryEn === 'string' ? patch.needSummaryEn : undefined,
        acceptableReturnAr: typeof patch.acceptableReturnAr === 'string' ? patch.acceptableReturnAr : undefined,
        acceptableReturnEn: typeof patch.acceptableReturnEn === 'string' ? patch.acceptableReturnEn : undefined,
        quantity: typeof patch.quantity === 'number' ? patch.quantity : undefined,
      });

      if (result.error || !result.listing) {
        res.status(result.statusCode ?? 400).json({ error: result.error || 'Could not update listing.' });
        return;
      }

      await reEvaluateActiveRunsForChange('listing_updated', result.listing.id, {
        simulateAiFailure: shouldSimulateAiFailure(req),
      });

      res.json({
        listing: result.listing,
        changedFields: result.changedFields ?? [],
        snapshot: getScopedPlatformSnapshot(resolved.session),
      });
    } catch (err) {
      const logged = logSafeServerError(
        'error',
        { route: '/api/listings/:id', operation: 'update_listing' },
        err
      );
      res.status(err instanceof ListingPublicationError ? err.status : 500).json({
        ...(err instanceof ListingPublicationError ? { code: err.code } : {}),
        error: 'تعذر تحديث التسجيل حالياً / Failed to update listing right now.',
        traceId: logged.traceId,
      });
    }
  });

  // Owner-only listing withdrawal / fulfillment
  app.post('/api/listings/:id/withdraw', async (req, res) => {
    try {
      const resolved = requirePermission(req, res, 'save_activity');
      if (!resolved) return;

      const nextStatus = req.body?.status === 'fulfilled' ? 'fulfilled' : 'withdrawn';
      const result = withdrawListingByOwner(req.params.id, resolved.session.accountId, nextStatus);
      if (result.error || !result.listing) {
        res.status(result.statusCode ?? 400).json({ error: result.error || 'Could not withdraw listing.' });
        return;
      }

      await reEvaluateActiveRunsForChange('listing_withdrawn', result.listing.id, {
        simulateAiFailure: shouldSimulateAiFailure(req),
      });

      res.json({
        listing: result.listing,
        snapshot: getScopedPlatformSnapshot(resolved.session),
      });
    } catch (err) {
      const logged = logSafeServerError(
        'error',
        { route: '/api/listings/:id/withdraw', operation: 'withdraw_listing' },
        err
      );
      res.status(err instanceof ListingPublicationError ? err.status : 500).json({
        ...(err instanceof ListingPublicationError ? { code: err.code } : {}),
        error: 'تعذر سحب التسجيل حالياً / Failed to withdraw listing right now.',
        traceId: logged.traceId,
      });
    }
  });

  // ===== Discover Value («اكتشف القيمة») Market Guidance Endpoints =====
  const useValuationTestConnector = (req: express.Request): { enabled: boolean; scenario?: string } => {
    if (isProd) return { enabled: false };
    const flag = String(req.headers['x-valuation-test-connector'] || '').trim();
    if (flag !== '1' && flag.toLowerCase() !== 'true') return { enabled: false };
    const scenario = String(req.headers['x-valuation-test-scenario'] || '').trim() || undefined;
    return { enabled: true, scenario };
  };

  app.get('/api/valuation/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getValuationServiceStatus());
  });

  // Batch fetch saved public listing valuation summaries (ZERO external searches; never leaks private drafts)
  app.get('/api/valuation/summaries', (req, res) => {
    const rawIds = String(req.query.listingIds || '').trim();
    const ids = rawIds ? rawIds.split(',').map((s) => s.trim()).filter(Boolean) : [];
    const summaries = getBatchListingValuationSummaries(ids);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ summaries });
  });

  app.post('/api/valuation/estimate', async (req, res) => {
    const traceId = createTraceId();
    try {
      const resolved = resolveCallerSession(req, res, { autoCreate: true, requireCsrf: true });
      if (!resolved) return;

      const testCfg = useValuationTestConnector(req);
      if (!testCfg.enabled) {
        const rateKey = `${resolved.session.accountId}:${req.ip || 'local'}`;
        const rate = checkValuationRateLimit(rateKey);
        if (!rate.allowed) {
          res.status(429).json({
            error:
              'تم تجاوز الحد المؤقت لطلبات اكتشاف القيمة. يرجى الانتظار قليلاً ثم المحاولة مجدداً / Rate limit reached for Discover Value requests. Please retry shortly.',
            code: 'VALUATION_RATE_LIMITED',
            retryAfterSec: rate.retryAfterSec,
          });
          return;
        }
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      let specInput: ValuationSpecInput | null = null;

      if (typeof body.listingId === 'string' && body.listingId.trim() && !body.title) {
        const side =
          body.listingSide === 'offering' || body.listingSide === 'needed' ? body.listingSide : 'single';
        specInput = buildSpecFromListing(body.listingId.trim(), side);
        if (!specInput) {
          res.status(404).json({
            error: 'التسجيل غير موجود للمقارنة / Listing not found for market comparison.',
            code: 'LISTING_NOT_FOUND',
          });
          return;
        }
      } else {
        specInput = {
          purpose: body.purpose === 'need' ? 'need' : 'have',
          categoryFamily:
            typeof body.categoryFamily === 'string'
              ? (body.categoryFamily as ValuationSpecInput['categoryFamily'])
              : 'open',
          title: typeof body.title === 'string' ? body.title : '',
          description: typeof body.description === 'string' ? body.description : undefined,
          brand: typeof body.brand === 'string' ? body.brand : undefined,
          model: typeof body.model === 'string' ? body.model : undefined,
          trim: typeof body.trim === 'string' ? body.trim : undefined,
          year:
            typeof body.year === 'number' || typeof body.year === 'string' ? body.year : undefined,
          mileageKm:
            typeof body.mileageKm === 'number' || typeof body.mileageKm === 'string'
              ? body.mileageKm
              : undefined,
          condition:
            typeof body.condition === 'string'
              ? (body.condition as ValuationSpecInput['condition'])
              : undefined,
          defectsOrConditionNote:
            typeof body.defectsOrConditionNote === 'string' ? body.defectsOrConditionNote : undefined,
          warranty:
            body.warranty === 'yes' || body.warranty === 'no' ? body.warranty : 'unspecified',
          specsCapacity: typeof body.specsCapacity === 'string' ? body.specsCapacity : undefined,
          quantity:
            typeof body.quantity === 'number' && Number.isFinite(body.quantity) && body.quantity > 0
              ? body.quantity
              : 1,
          pricingUnit:
            typeof body.pricingUnit === 'string'
              ? (body.pricingUnit as ValuationSpecInput['pricingUnit'])
              : 'unit',
          deliveryOrMode:
            typeof body.deliveryOrMode === 'string'
              ? (body.deliveryOrMode as ValuationSpecInput['deliveryOrMode'])
              : 'unspecified',
          groupFormat:
            body.groupFormat === 'individual' || body.groupFormat === 'group'
              ? body.groupFormat
              : 'unspecified',
          educationSubject:
            typeof body.educationSubject === 'string' ? body.educationSubject : undefined,
          educationLevel:
            typeof body.educationLevel === 'string' ? body.educationLevel : undefined,
          qualifications:
            typeof body.qualifications === 'string' ? body.qualifications : undefined,
          includesSpareParts:
            body.includesSpareParts === 'included' || body.includesSpareParts === 'excluded'
              ? body.includesSpareParts
              : 'unspecified',
          includesVisitFee:
            body.includesVisitFee === 'included' || body.includesVisitFee === 'excluded'
              ? body.includesVisitFee
              : 'unspecified',
          carOrigin:
            body.carOrigin === 'local' || body.carOrigin === 'imported'
              ? body.carOrigin
              : 'unspecified',
          governorate: typeof body.governorate === 'string' ? body.governorate : undefined,
          neighborhood: typeof body.neighborhood === 'string' ? body.neighborhood : undefined,
          currency: typeof body.currency === 'string' ? body.currency : 'EGP',
          userProposedValue:
            typeof body.userProposedValue === 'number' && Number.isFinite(body.userProposedValue)
              ? body.userProposedValue
              : null,
          listingId: typeof body.listingId === 'string' ? body.listingId.trim() : undefined,
          listingVersion:
            typeof body.listingVersion === 'number' ? body.listingVersion : undefined,
          listingSide:
            body.listingSide === 'offering' || body.listingSide === 'needed'
              ? body.listingSide
              : 'single',
          isPrivateDraft:
            typeof body.isPrivateDraft === 'boolean' ? body.isPrivateDraft : !body.listingId,
        };
      }

      const valuation = await requestMarketValuation({
        spec: specInput,
        ownerAccountId: resolved.session.accountId,
        forceRefresh: Boolean(body.forceRefresh),
        useTestConnector: testCfg.enabled,
        testScenario: testCfg.scenario,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ valuation });
    } catch (err) {
      const logged = logSafeServerError(
        'error',
        { route: '/api/valuation/estimate', operation: 'estimate_valuation', traceId },
        err
      );
      res.status(500).json({
        error:
          'تعذر إتمام التحقق من مقارنات السوق حالياً / Failed to complete market valuation right now.',
        code: 'VALUATION_INTERNAL_ERROR',
        traceId: logged.traceId,
      });
    }
  });

  app.post('/api/valuation/estimate-both', async (req, res) => {
    const traceId = createTraceId();
    try {
      const resolved = resolveCallerSession(req, res, { autoCreate: true, requireCsrf: true });
      if (!resolved) return;

      const testCfg = useValuationTestConnector(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const offeringSpec =
        body.offering && typeof body.offering === 'object'
          ? (body.offering as ValuationSpecInput)
          : null;
      const neededSpec =
        body.needed && typeof body.needed === 'object'
          ? (body.needed as ValuationSpecInput)
          : null;

      if (!offeringSpec && !neededSpec) {
        res.status(400).json({
          error: 'يرجى إرسال تفاصيل طرف واحد على الأقل للتقييم / Provide at least one side to evaluate.',
          code: 'MISSING_DUAL_SPECS',
        });
        return;
      }

      const offeringScenario =
        !isProd && typeof req.headers['x-valuation-test-scenario-offering'] === 'string'
          ? req.headers['x-valuation-test-scenario-offering']
          : testCfg.scenario;
      const neededScenario =
        !isProd && typeof req.headers['x-valuation-test-scenario-needed'] === 'string'
          ? req.headers['x-valuation-test-scenario-needed']
          : testCfg.scenario;

      const result = await requestDualSideValuation({
        offeringSpec,
        neededSpec,
        ownerAccountId: resolved.session.accountId,
        forceRefresh: Boolean(body.forceRefresh),
        useTestConnector: testCfg.enabled,
        offeringTestScenario: offeringScenario,
        neededTestScenario: neededScenario,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(result);
    } catch (err) {
      const logged = logSafeServerError(
        'error',
        { route: '/api/valuation/estimate-both', operation: 'estimate_both', traceId },
        err
      );
      res.status(500).json({
        error: 'تعذر تقييم طرفي التبادل حالياً / Failed to evaluate dual-side valuation.',
        code: 'VALUATION_BOTH_ERROR',
        traceId: logged.traceId,
      });
    }
  });

  app.post('/api/valuation/scheduler/run', async (req, res) => {
    if (!requireSystemOperator(req, res)) return;
    const testCfg = useValuationTestConnector(req);
    const maxItems =
      typeof req.body?.maxItems === 'number' && Number.isFinite(req.body.maxItems)
        ? req.body.maxItems
        : 10;
    const result = await runDailyValuationRefreshNow({
      useTestConnector: testCfg.enabled,
      testScenario: testCfg.scenario,
      maxItems,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  app.get('/api/valuation/:id', (req, res) => {
    const { token } = extractSessionToken(req);
    const session = token ? getSessionByToken(token) : null;
    const lookup = getValuationByIdForCaller(req.params.id, session?.accountId);
    if (lookup.error || !lookup.record) {
      res.status(lookup.statusCode ?? 404).json({ error: lookup.error || 'Valuation not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ valuation: lookup.record });
  });

  app.post('/api/valuation/:id/refresh', async (req, res) => {
    const resolved = resolveCallerSession(req, res, { autoCreate: true, requireCsrf: true });
    if (!resolved) return;
    const lookup = getValuationByIdForCaller(req.params.id, resolved.session.accountId);
    if (lookup.error || !lookup.record) {
      res.status(lookup.statusCode ?? 404).json({ error: lookup.error || 'Valuation not found.' });
      return;
    }
    const testCfg = useValuationTestConnector(req);
    const updated = await requestMarketValuation({
      spec: lookup.record.specInput,
      ownerAccountId: resolved.session.accountId,
      forceRefresh: true,
      priorRecordId: lookup.record.id,
      useTestConnector: testCfg.enabled,
      testScenario: testCfg.scenario,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ valuation: updated });
  });

  // ===== AI Opportunity & Circle Engine Endpoints (Server-Authoritative, Owner-Scoped, Idempotent) =====
  app.get('/api/engine/runs', (req, res) => {
    const resolved = resolveCallerSession(req, res, { autoCreate: false });
    if (!resolved) return;
    const runs = getEngineRunsForAccount(resolved.session.accountId);
    const updates = getEngineUpdatesForAccount(resolved.session.accountId);
    const unreadCount = updates.filter((u) => !u.read).length;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      accountId: resolved.session.accountId,
      runs,
      updates,
      unreadCount,
      notificationsChannelNote: {
        ar: 'التحديثات متاحة داخل التطبيق فقط؛ إشعارات الدفع الخارجية (Push / SMS / البريد) غير مفعّلة في هذه النسخة.',
        en: 'Updates appear in-app only; external push, SMS, or email notifications are not configured in this release.',
      },
    });
  });

  app.get('/api/engine/runs/:id', (req, res) => {
    const resolved = resolveCallerSession(req, res, { autoCreate: false });
    if (!resolved) return;
    const lookup = getEngineRunByIdForAccount(req.params.id, resolved.session.accountId);
    if (lookup.error || !lookup.run) {
      res.status(lookup.statusCode ?? 404).json({ error: lookup.error || 'Engine run not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ run: lookup.run });
  });

  app.post('/api/engine/activate', async (req, res) => {
    try {
      const resolved = requirePermission(req, res, 'save_activity');
      if (!resolved) return;
      const listingId = typeof req.body?.listingId === 'string' ? req.body.listingId.trim() : '';
      if (!listingId) {
        res.status(400).json({
          error: 'معرّف التسجيل مطلوب لتفعيل محرك الذكاء الاصطناعي / listingId is required to activate the engine.',
          code: 'MISSING_LISTING_ID',
        });
        return;
      }
      const result = await activateEngineForListing({
        callerAccountId: resolved.session.accountId,
        listingId,
        simulateAiFailure: shouldSimulateAiFailure(req),
      });
      if (result.error || !result.run) {
        res.status(result.statusCode ?? 400).json({ error: result.error || 'Could not activate engine.' });
        return;
      }
      res.status(result.alreadyActive ? 200 : 201).json({
        run: result.run,
        alreadyActive: Boolean(result.alreadyActive),
      });
    } catch (err) {
      const logged = logSafeServerError(
        'error',
        { route: '/api/engine/activate', operation: 'activate_listing_engine' },
        err
      );
      res.status(500).json({
        error: 'تعذر تفعيل محرك الذكاء الاصطناعي حالياً / Failed to activate AI Opportunity Engine.',
        traceId: logged.traceId,
      });
    }
  });

  app.post('/api/engine/search-activate', async (req, res) => {
    try {
      const resolved = requirePermission(req, res, 'save_activity');
      if (!resolved) return;
      const rawCtx = req.body?.context ?? req.body ?? {};
      const result = await activateEngineForPrivateSearch({
        callerAccountId: resolved.session.accountId,
        context: {
          query: typeof rawCtx.query === 'string' ? rawCtx.query.trim().slice(0, 300) : '',
          door: rawCtx.door === 'have' || rawCtx.door === 'need' || rawCtx.door === 'both' ? rawCtx.door : 'need',
          track: typeof rawCtx.track === 'string' ? rawCtx.track : 'all',
          governorateAr: typeof rawCtx.governorateAr === 'string' ? rawCtx.governorateAr.trim().slice(0, 60) : undefined,
          haveText: typeof rawCtx.haveText === 'string' ? rawCtx.haveText.trim().slice(0, 300) : undefined,
          needText: typeof rawCtx.needText === 'string' ? rawCtx.needText.trim().slice(0, 300) : undefined,
          executionMode:
            rawCtx.executionMode === 'remote' || rawCtx.executionMode === 'online'
              ? 'remote'
              : rawCtx.executionMode === 'in_person' ||
                  rawCtx.executionMode === 'delivery' ||
                  rawCtx.executionMode === 'hybrid'
                ? rawCtx.executionMode
                : undefined,
          mandatoryRequirementsAr: Array.isArray(rawCtx.mandatoryRequirementsAr)
            ? rawCtx.mandatoryRequirementsAr.filter((x: unknown): x is string => typeof x === 'string').slice(0, 6)
            : undefined,
          preferencesAr: Array.isArray(rawCtx.preferencesAr)
            ? rawCtx.preferencesAr.filter((x: unknown): x is string => typeof x === 'string').slice(0, 6)
            : undefined,
          maxValueNebu:
            typeof rawCtx.maxValueNebu === 'number' && Number.isFinite(rawCtx.maxValueNebu) && rawCtx.maxValueNebu >= 0
              ? rawCtx.maxValueNebu
              : null,
        },
        simulateAiFailure: shouldSimulateAiFailure(req),
      });
      if (result.error || !result.run) {
        res.status(result.statusCode ?? 400).json({ error: result.error || 'Could not activate private search engine.' });
        return;
      }
      res.status(result.alreadyActive ? 200 : 201).json({
        run: result.run,
        alreadyActive: Boolean(result.alreadyActive),
      });
    } catch (err) {
      const logged = logSafeServerError(
        'error',
        { route: '/api/engine/search-activate', operation: 'activate_private_search_engine' },
        err
      );
      res.status(500).json({
        error: 'تعذر تفعيل محرك الذكاء الاصطناعي لهذا الطلب حالياً / Failed to activate engine for this search.',
        traceId: logged.traceId,
      });
    }
  });

  const handleEngineControl = (action: 'pause' | 'resume' | 'finish' | 'evaluate') => {
    return async (req: express.Request, res: express.Response) => {
      try {
        const resolved = resolveCallerSession(req, res, { autoCreate: false, requireCsrf: true });
        if (!resolved) return;
        const result = await controlEngineRunForAccount({
          runId: req.params.id,
          callerAccountId: resolved.session.accountId,
          action,
          simulateAiFailure: shouldSimulateAiFailure(req),
        });
        if (result.error || !result.run) {
          res.status(result.statusCode ?? 400).json({ error: result.error || 'Engine control failed.' });
          return;
        }
        res.json({ run: result.run });
      } catch (err) {
        const logged = logSafeServerError(
          'error',
          { route: `/api/engine/runs/:id/${action}`, operation: `engine_${action}` },
          err
        );
        res.status(500).json({
          error: 'تعذر تنفيذ إجراء التحكم في محرك الفرص / Failed to control engine run.',
          traceId: logged.traceId,
        });
      }
    };
  };

  app.post('/api/engine/runs/:id/pause', handleEngineControl('pause'));
  app.post('/api/engine/runs/:id/resume', handleEngineControl('resume'));
  app.post('/api/engine/runs/:id/finish', handleEngineControl('finish'));
  app.post('/api/engine/runs/:id/evaluate', handleEngineControl('evaluate'));

  app.post('/api/engine/updates/mark-read', (req, res) => {
    const resolved = resolveCallerSession(req, res, { autoCreate: false, requireCsrf: true });
    if (!resolved) return;
    const markedCount = markEngineUpdatesReadForAccount(resolved.session.accountId);
    res.json({ ok: true, markedCount });
  });

  // Engine runtime metrics & honest storage/deployment metadata (authenticated, never exposes secrets)
  app.get('/api/engine/metrics', (req, res) => {
    const resolved = resolveCallerSession(req, res, { autoCreate: false });
    if (!resolved) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      metrics: getEngineMetrics(),
      catalogVersion: getCatalogVersion(),
      recoveredStuckRunsOnStartup: getRecoveredStuckRunsOnStartup(),
      maxCirclePartiesSupported: 4,
      storageInfo: {
        kind: 'local_container_json_file',
        stateFileRelative: path.relative(process.cwd(), getStateFilePath()),
        persistentAcrossSingleContainerRestart: true,
        persistentAcrossCloudRunRedeployOrScaleToZero: false,
        multiInstanceSafe: false,
      },
    });
  });

  // Explicit change-aware monitor tick trigger (strictly authorized for system operator only)
  app.post('/api/engine/monitor/tick', async (req, res) => {
    if (!requireSystemOperator(req, res)) return;
    const tick = await runMonitorTickNow({
      simulateAiFailure: shouldSimulateAiFailure(req),
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ tick, metrics: getEngineMetrics() });
  });

  // Server-side version & availability freshness gate before reviewing/proceeding on an engine proposal
  // Always returns financialActionExecuted: false (proposals stay proposed_unapproved with zero wallet mutations)
  app.post('/api/engine/runs/:runId/proposals/:proposalId/verify-version', (req, res) => {
    const resolved = resolveCallerSession(req, res, { autoCreate: false, requireCsrf: true });
    if (!resolved) return;
    const body = req.body ?? {};
    const expectedProposalVersion =
      typeof body.expectedProposalVersion === 'number' && Number.isFinite(body.expectedProposalVersion)
        ? body.expectedProposalVersion
        : undefined;
    const expectedSourceListingVersions =
      body.expectedSourceListingVersions &&
      typeof body.expectedSourceListingVersions === 'object' &&
      !Array.isArray(body.expectedSourceListingVersions)
        ? (body.expectedSourceListingVersions as Record<string, number>)
        : undefined;
    const result = verifyProposalFreshnessForAccount({
      runId: req.params.runId,
      proposalId: req.params.proposalId,
      callerAccountId: resolved.session.accountId,
      expectedProposalVersion,
      expectedSourceListingVersions,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.statusCode).json(result);
  });

  // Explicit Circle Agreement Approval (strictly enforces server-derived KYC + optional version freshness gate)
  app.post('/api/circles/:id/approve', (req, res) => {
    const resolved = requirePermission(req, res, 'circle_interaction');
    if (!resolved) return;
    const { expectedAgreementVersion } = req.body ?? {};
    const existing = getPlatformSnapshot().circles.find((c) => c.id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Circle not found' });
      return;
    }
    if (
      typeof expectedAgreementVersion === 'number' &&
      Number.isFinite(expectedAgreementVersion) &&
      existing.version !== expectedAgreementVersion
    ) {
      res.status(409).json({
        error:
          'إصدار الاتفاق المرسل قديم؛ تم تحديث شروط الدائرة ويلزم مراجعة أحدث نسخة قبل الاعتماد / Stale agreement version; circle terms changed and latest version must be reviewed before approval.',
        code: 'STALE_AGREEMENT_VERSION',
        expectedAgreementVersion,
        currentAgreementVersion: existing.version,
      });
      return;
    }
    const updated = approveCircle(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Circle not found' });
      return;
    }
    res.json({ circle: updated, snapshot: getScopedPlatformSnapshot(resolved.session) });
  });

  // Simulate broken link & automatic opportunity engine replacement (requires server-verified KYC/Demo session)
  app.post('/api/circles/:id/replace-link', (req, res) => {
    const resolved = requirePermission(req, res, 'circle_interaction');
    if (!resolved) return;
    const updated = simulateBrokenLinkAndReplace(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Circle not found' });
      return;
    }
    res.json({ circle: updated, snapshot: getScopedPlatformSnapshot(resolved.session) });
  });

  // Submit reasoned objection with evidence (requires server-verified KYC)
  app.post('/api/circles/:id/object', (req, res) => {
    const resolved = requirePermission(req, res, 'circle_interaction');
    if (!resolved) return;
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) {
      res.status(400).json({ error: 'Objection reason is required.' });
      return;
    }
    const updated = submitCircleObjection(req.params.id, reason);
    if (!updated) {
      res.status(404).json({ error: 'Circle not found' });
      return;
    }
    res.json({ circle: updated, snapshot: getScopedPlatformSnapshot(resolved.session) });
  });

  // Waboti explicit inspection acceptance (requires server-verified KYC)
  app.post('/api/waboti/:id/accept-inspection', (req, res) => {
    const resolved = requirePermission(req, res, 'circle_interaction');
    if (!resolved) return;
    const updated = acceptWabotiInspection(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Shipment not found' });
      return;
    }
    res.json({ shipment: updated, snapshot: getScopedPlatformSnapshot(resolved.session) });
  });

  // Waboti contactless handover QR issuance (requires Level 3 KYC & verified circle membership)
  app.post('/api/waboti/:id/handover-qr', (req, res) => {
    const resolved = requirePermission(req, res, 'circle_interaction');
    if (!resolved) return;
    const snapshot = getPlatformSnapshot();
    const targetShipment = snapshot.shipments.find((s) => s.id === req.params.id);
    if (!targetShipment) {
      res.status(404).json({ error: 'الشحنة غير موجودة / Shipment not found.', code: 'SHIPMENT_NOT_FOUND' });
      return;
    }
    const parentCircle = snapshot.circles.find((c) => c.id === targetShipment.circleId);
    if (!parentCircle) {
      res.status(404).json({ error: 'الدائرة المرتبطة بالشحنة غير موجودة / Circle not found for shipment.', code: 'CIRCLE_NOT_FOUND' });
      return;
    }
    const isAuthorizedParticipant =
      resolved.session.isDemoAccount ||
      parentCircle.participants.some(
        (p) => p.isCurrentUser || p.id === resolved.session.accountId
      );
    if (!isAuthorizedParticipant) {
      res.status(403).json({
        error: 'غير مصرح لك بإصدار رمز التسليم لهذه الشحنة (لست طرفاً في الدائرة) / Forbidden: caller is not an authorized participant in this shipment circle.',
        code: 'FORBIDDEN_SHIPMENT_PARTICIPANT',
      });
      return;
    }
    const issued = issueWabotiHandoverQr(req.params.id);
    if (issued.error || !issued.qrPayload) {
      res.status(issued.statusCode || 400).json({ error: issued.error || 'Unable to issue handover QR.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      qrPayload: issued.qrPayload,
      shipmentId: issued.shipmentId,
      circleId: issued.circleId,
      expiresAt: issued.expiresAt,
      ttlSeconds: issued.ttlSeconds,
    });
  });

  // Waboti contactless QR or private delivery handover code confirmation (requires server-verified KYC)
  app.post('/api/waboti/:id/confirm-delivery', (req, res) => {
    const resolved = requirePermission(req, res, 'circle_interaction');
    if (!resolved) return;
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const qrPayload = typeof req.body?.qrPayload === 'string' ? req.body.qrPayload : '';
    const result = completeWabotiDelivery(req.params.id, { code, qrPayload });
    if (result.error) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ shipment: result.shipment, method: result.method, snapshot: getScopedPlatformSnapshot(resolved.session) });
  });

  // Maat direct buyout offer decision (strictly server-derived KYC)
  app.post('/api/maat/:id/decide', (req, res) => {
    const resolved = requirePermission(req, res, 'nebu_transaction');
    if (!resolved) return;
    const { decision } = req.body ?? {};
    if (decision !== 'accepted' && decision !== 'declined') {
      res.status(400).json({ error: 'Decision must be accepted or declined.' });
      return;
    }
    const updated = decideMaatOffer(req.params.id, decision);
    if (!updated) {
      res.status(404).json({ error: 'Offer not found' });
      return;
    }
    res.json({ offer: updated, snapshot: getScopedPlatformSnapshot(resolved.session) });
  });

  // Nebu Wallet Top-Up (Prototype simulation — strictly enforces server-derived KYC; ignores client accessTier)
  app.post('/api/wallet/topup', (req, res) => {
    const resolved = requirePermission(req, res, 'nebu_transaction');
    if (!resolved) return;
    const { amountNebu, channel } = req.body ?? {};
    const parsed = Number(amountNebu);
    if (!Number.isFinite(parsed) || parsed < 50 || parsed > 250000) {
      res.status(400).json({
        error:
          'يرجى إدخال مبلغ صحيح بين 50 و 250,000 جنيه / Please enter a valid amount between 50 and 250,000 EGP.',
      });
      return;
    }
    const channelMap: Record<string, { ar: string; en: string }> = {
      instapay: { ar: 'إنستاباي / تحويل بنكي', en: 'InstaPay / Bank Transfer' },
      card: { ar: 'بطاقة بنكية مفعلة', en: 'Verified Bank Card' },
      wallet: { ar: 'محفظة إلكترونية', en: 'Mobile Wallet' },
    };
    const ch = channelMap[String(channel)] ?? channelMap.instapay;
    const wallet = topUpNebuWallet(parsed, ch.ar, ch.en);
    res.json({ wallet, snapshot: getScopedPlatformSnapshot(resolved.session) });
  });

  // Nebu Wallet Transfer (Prototype simulation — strictly enforces server-derived KYC, recipient ID format, and available balance)
  app.post('/api/wallet/transfer', (req, res) => {
    const resolved = requirePermission(req, res, 'nebu_transaction');
    if (!resolved) return;
    const { recipientId, amountNebu } = req.body ?? {};
    if (typeof recipientId !== 'string') {
      res.status(400).json({
        error: 'يرجى إدخال معرف المستلم / Recipient ID is required.',
        code: 'INVALID_RECIPIENT',
      });
      return;
    }
    const parsed = Number(amountNebu);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 250000) {
      res.status(400).json({
        error:
          'يرجى إدخال مبلغ تحويل صحيح بين 1 و 250,000 نبو / Please enter a valid transfer amount between 1 and 250,000 Nebu.',
        code: 'INVALID_AMOUNT',
      });
      return;
    }
    const result = transferNebuBalance(recipientId, parsed);
    if (result.error || !result.wallet) {
      res.status(result.statusCode ?? 400).json({
        error: result.error ?? 'Could not complete Nebu transfer.',
        code: result.code ?? 'TRANSFER_FAILED',
      });
      return;
    }
    res.json({ wallet: result.wallet, snapshot: getScopedPlatformSnapshot(resolved.session) });
  });

  const ALLOWED_NASIH_IMAGE_MIMES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
  ]);
  const BASE64_PAYLOAD_RE = /^[A-Za-z0-9+/=]+$/;

  const validateAndNormalizeNasihImages = (
    body: Record<string, unknown>,
    isEn: boolean
  ):
    | { ok: true; images: Array<{ base64: string; mimeType: string }> }
    | { ok: false; status: number; code: string; error: string } => {
    const { images, imageBase64, imageMimeType } = body;

    if (images !== undefined && !Array.isArray(images)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_IMAGE_FORMAT',
        error: isEn ? 'Invalid images payload format.' : 'تنسيق قائمة الصور المرفقة غير صالح.',
      };
    }

    const validateImageEntry = (
      rawBase64: unknown,
      rawMimeType: unknown
    ):
      | { ok: true; base64: string; mimeType: string }
      | { ok: false; status: number; code: string; error: string } => {
      if (typeof rawBase64 !== 'string') {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_IMAGE_FORMAT',
          error: isEn ? 'Invalid image payload format.' : 'تنسيق بيانات الصورة المرفقة غير صالح.',
        };
      }
      const trimmedRaw = rawBase64.trim();
      let dataUrlMime: string | null = null;
      let stripped = trimmedRaw;
      if (trimmedRaw.startsWith('data:')) {
        const commaIdx = trimmedRaw.indexOf(',');
        if (commaIdx === -1) {
          return {
            ok: false,
            status: 400,
            code: 'INVALID_IMAGE_FORMAT',
            error: isEn ? 'Malformed image data URL.' : 'تنسيق رابط بيانات الصورة غير صالح.',
          };
        }
        const header = trimmedRaw.slice(5, commaIdx);
        dataUrlMime = header.split(';')[0].trim().toLowerCase() || null;
        stripped = trimmedRaw.slice(commaIdx + 1);
      } else if (trimmedRaw.includes(',')) {
        stripped = trimmedRaw.slice(trimmedRaw.indexOf(',') + 1);
      }
      stripped = stripped.replace(/\s+/g, '');
      if (!stripped) {
        return {
          ok: false,
          status: 400,
          code: 'EMPTY_IMAGE_DATA',
          error: isEn ? 'Attached image data is empty.' : 'بيانات الصورة المرفقة فارغة.',
        };
      }
      if (stripped.length > 8_500_000) {
        return {
          ok: false,
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          error: isEn
            ? 'Attached image is too large. Please choose a smaller photo.'
            : 'حجم الصورة المرفقة كبير جداً. يرجى اختيار صورة أصغر.',
        };
      }
      if (!BASE64_PAYLOAD_RE.test(stripped)) {
        return {
          ok: false,
          status: 400,
          code: 'INVALID_IMAGE_FORMAT',
          error: isEn ? 'Corrupt or invalid base64 image payload.' : 'بيانات الصورة المشفرة غير صالحة.',
        };
      }
      const rawMime =
        typeof rawMimeType === 'string' && rawMimeType.trim()
          ? rawMimeType.split(';')[0].trim().toLowerCase()
          : dataUrlMime || 'image/jpeg';
      const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!ALLOWED_NASIH_IMAGE_MIMES.has(normalizedMime)) {
        return {
          ok: false,
          status: 400,
          code: 'UNSUPPORTED_IMAGE_MIME',
          error: isEn
            ? 'Unsupported image format. Please use JPEG, PNG, or WebP.'
            : 'صيغة الصورة غير مدعومة. يرجى استخدام صورة بصيغة JPEG أو PNG أو WebP.',
        };
      }
      return { ok: true, base64: stripped, mimeType: normalizedMime };
    };

    const validatedImages: Array<{ base64: string; mimeType: string }> = [];
    let totalBase64Len = 0;

    if (Array.isArray(images) && images.length > 0) {
      for (const entry of (images as Array<{ base64?: unknown; mimeType?: unknown }>).slice(0, 4)) {
        const v = validateImageEntry(entry?.base64, entry?.mimeType);
        if (!v.ok) return v;
        totalBase64Len += v.base64.length;
        validatedImages.push({ base64: v.base64, mimeType: v.mimeType });
      }
    } else if (imageBase64 !== undefined && imageBase64 !== null && imageBase64 !== '') {
      const v = validateImageEntry(imageBase64, imageMimeType);
      if (!v.ok) return v;
      totalBase64Len += v.base64.length;
      validatedImages.push({ base64: v.base64, mimeType: v.mimeType });
    }

    if (totalBase64Len > 16_000_000) {
      return {
        ok: false,
        status: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: isEn
          ? 'Combined attached images are too large. Please attach fewer or smaller photos.'
          : 'إجمالي حجم الصور المرفقة كبير جداً. يرجى تقليل عدد الصور أو حجمها.',
      };
    }

    return { ok: true, images: validatedImages };
  };

  // Nasih AI Chat (Live Google Search Grounding + Google Maps Grounding + Multi-Image Multimodal + Platform Semantic DB Context)
  app.post('/api/nasih/chat', async (req, res) => {
    const traceId = createTraceId();
    let dedupKey: string | null = null;
    const ac = new AbortController();
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        ac.abort();
      }
    });

    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const { message, history, lang, userLatLng, imageBase64, images } = body;
      const isEn = lang === 'en';
      const requestId = normalizeNasihRequestId(body.requestId ?? req.headers['x-nasih-request-id']);
      const hasImagesArray = Array.isArray(images) && images.length > 0;
      if (!message && !imageBase64 && !hasImagesArray && !Array.isArray(images)) {
        res.status(400).json({
          error: isEn ? 'Message or image is required.' : 'يرجى كتابة رسالة أو إرفاق صورة أولاً.',
          code: 'MISSING_INPUT',
        });
        return;
      }

      const imageCheck = validateAndNormalizeNasihImages(body, isEn);
      if (!imageCheck.ok) {
        res.status(imageCheck.status).json({ error: imageCheck.error, code: imageCheck.code });
        return;
      }
      const validatedImages = imageCheck.images;
      if (!message && validatedImages.length === 0) {
        res.status(400).json({
          error: isEn ? 'Message or image is required.' : 'يرجى كتابة رسالة أو إرفاق صورة أولاً.',
          code: 'MISSING_INPUT',
        });
        return;
      }

      const { token } = extractSessionToken(req);
      const callerSession = token ? getSessionByToken(token) : null;
      const callerScopeKey = resolveNasihCallerScope(req, res, callerSession);
      const payloadHash = computeNasihPayloadHash({
        message: String(message ?? ''),
        history: Array.isArray(history) ? history : [],
        lang: isEn ? 'en' : 'ar',
        userLatLng,
        images: validatedImages,
      });
      const dedup = acquireNasihRequest(callerScopeKey, requestId, payloadHash);

      if (dedup.status === 'payload_mismatch') {
        res.status(409).json({
          error: isEn
            ? 'This requestId was already used for a different request payload.'
            : 'معرّف الطلب requestId مستخدم مسبقاً لمحتوى مختلف.',
          code: 'REQUEST_ID_PAYLOAD_MISMATCH',
          requestId,
        });
        return;
      }

      if (dedup.status === 'in_flight') {
        res.setHeader('Retry-After', '2');
        res.status(409).json({
          error: isEn
            ? 'This request is already being processed. Please wait for the current reply.'
            : 'هذا الطلب قيد التنفيذ بالفعل حالياً. يرجى انتظار الرد الحالي.',
          code: 'DUPLICATE_REQUEST_IN_FLIGHT',
          retryAfterSec: 2,
          requestId,
        });
        return;
      }

      if (dedup.status === 'completed') {
        res.setHeader('X-Nasih-Deduplicated', 'true');
        res.json({
          ...dedup.response,
          deduplicated: true,
          traceId: dedup.response.traceId || traceId,
          requestId: requestId ?? dedup.response.requestId,
        });
        return;
      }

      dedupKey = dedup.key;

      if (
        !enforceNasihRateLimit(
          req,
          res,
          callerSession,
          validatedImages.length > 0 ? 'chat_image' : 'chat_text',
          validatedImages.length,
          isEn
        )
      ) {
        releaseNasihRequest(dedupKey);
        dedupKey = null;
        return;
      }

      const simulateSearchFailure =
        !isProd && String(req.headers['x-nasih-simulate-search-failure'] || '') === '1';
      const rawSimPlaces = !isProd ? String(req.headers['x-nasih-simulate-places-status'] || '').trim() : '';
      const simulatePlacesStatus =
        rawSimPlaces === 'unconfigured' || rawSimPlaces === 'quota_exceeded' || rawSimPlaces === 'unavailable'
          ? rawSimPlaces
          : undefined;

      const result = await runNasihChat({
        message: String(message ?? ''),
        history: Array.isArray(history) ? history : [],
        lang: isEn ? 'en' : 'ar',
        callerSession,
        userLatLng: userLatLng as { lat: number; lng: number } | null | undefined,
        imageBase64: validatedImages[0]?.base64,
        imageMimeType: validatedImages[0]?.mimeType,
        images: validatedImages.length > 0 ? validatedImages : undefined,
        traceId,
        requestId: requestId ?? undefined,
        abortSignal: ac.signal,
        simulateSearchFailure,
        simulatePlacesStatus,
      });

      if (ac.signal.aborted || clientClosed) {
        releaseNasihRequest(dedupKey);
        dedupKey = null;
        if (!res.headersSent) {
          res.status(499).json({
            error: isEn ? 'Request cancelled by client.' : 'تم إلغاء الطلب من جهة العميل.',
            code: 'CLIENT_ABORTED',
            traceId,
            requestId: requestId ?? undefined,
          });
        } else if (!res.writableEnded) {
          res.end();
        }
        return;
      }

      const finalPayload = {
        ...result,
        traceId,
        requestId: requestId ?? undefined,
      };
      completeNasihRequest(dedupKey, finalPayload);
      dedupKey = null;
      logSafeNasihOutcome({
        route: '/api/nasih/chat',
        operation: 'nasih_chat',
        outcome: 'ok',
        httpStatus: 200,
        traceId,
        requestId,
        provider: result.providerUsed,
        model: result.modelUsed,
        stageTimings: result.timings,
      });
      res.json(finalPayload);
    } catch (err) {
      releaseNasihRequest(dedupKey);
      dedupKey = null;
      const bodyObj = (req.body ?? {}) as Record<string, unknown>;
      const reqIdSafe = normalizeNasihRequestId(bodyObj.requestId ?? req.headers['x-nasih-request-id']);
      const isEn = bodyObj.lang === 'en';

      const isAborted =
        ac.signal.aborted ||
        clientClosed ||
        (err as { code?: string })?.code === 'CLIENT_ABORTED';

      if (isAborted) {
        logSafeServerError(
          'warn',
          { route: '/api/nasih/chat', operation: 'nasih_client_aborted', traceId, requestId: reqIdSafe ?? undefined },
          err
        );
        if (!res.headersSent) {
          res.status(499).json({
            error: isEn ? 'Request cancelled by client.' : 'تم إلغاء الطلب من جهة العميل.',
            code: 'CLIENT_ABORTED',
            traceId,
            requestId: reqIdSafe ?? undefined,
          });
        } else if (!res.writableEnded) {
          res.end();
        }
        return;
      }

      const logged = logSafeServerError(
        'error',
        { route: '/api/nasih/chat', operation: 'nasih_chat', traceId, requestId: reqIdSafe ?? undefined },
        err
      );
      const mapped = mapNasihErrorToHttpResponse(err, isEn, logged, 'chat');
      if (mapped.retryAfterSec) {
        res.setHeader('Retry-After', String(mapped.retryAfterSec));
      }

      res.status(mapped.httpStatus).json({
        error: mapped.message,
        code: mapped.code,
        traceId: logged.traceId,
        requestId: reqIdSafe ?? undefined,
        retryAfterSec: mapped.retryAfterSec,
      });
    }
  });

  // Nasih AI Streaming Chat (SSE — enforces dedup, unified image validation & rate limits BEFORE opening SSE headers)
  app.post('/api/nasih/chat/stream', async (req, res) => {
    const traceId = createTraceId();
    const body = (req.body ?? {}) as Record<string, unknown>;
    const { message, history, lang, userLatLng, imageBase64, images } = body;
    const isEn = lang === 'en';
    const requestId = normalizeNasihRequestId(body.requestId ?? req.headers['x-nasih-request-id']);
    const hasImagesArray = Array.isArray(images) && images.length > 0;
    if (!message && !imageBase64 && !hasImagesArray && !Array.isArray(images)) {
      res.status(400).json({
        error: isEn ? 'Message or image is required.' : 'يرجى كتابة رسالة أو إرفاق صورة أولاً.',
        code: 'MISSING_INPUT',
      });
      return;
    }

    const imageCheck = validateAndNormalizeNasihImages(body, isEn);
    if (!imageCheck.ok) {
      res.status(imageCheck.status).json({ error: imageCheck.error, code: imageCheck.code });
      return;
    }
    const validatedImages = imageCheck.images;
    if (!message && validatedImages.length === 0) {
      res.status(400).json({
        error: isEn ? 'Message or image is required.' : 'يرجى كتابة رسالة أو إرفاق صورة أولاً.',
        code: 'MISSING_INPUT',
      });
      return;
    }

    const { token } = extractSessionToken(req);
    const callerSession = token ? getSessionByToken(token) : null;
    const callerScopeKey = resolveNasihCallerScope(req, res, callerSession);
    const payloadHash = computeNasihPayloadHash({
      message: String(message ?? ''),
      history: Array.isArray(history) ? history : [],
      lang: isEn ? 'en' : 'ar',
      userLatLng,
      images: validatedImages,
    });
    const dedup = acquireNasihRequest(callerScopeKey, requestId, payloadHash);

    if (dedup.status === 'payload_mismatch') {
      res.status(409).json({
        error: isEn
          ? 'This requestId was already used for a different request payload.'
          : 'معرّف الطلب requestId مستخدم مسبقاً لمحتوى مختلف.',
        code: 'REQUEST_ID_PAYLOAD_MISMATCH',
        requestId,
      });
      return;
    }

    if (dedup.status === 'in_flight') {
      res.setHeader('Retry-After', '2');
      res.status(409).json({
        error: isEn
          ? 'This request is already being processed. Please wait for the active stream.'
          : 'هذا الطلب قيد البث والتنفيذ بالفعل حالياً. يرجى انتظار الرد الجاري.',
        code: 'DUPLICATE_REQUEST_IN_FLIGHT',
        retryAfterSec: 2,
        requestId,
      });
      return;
    }

    if (dedup.status === 'completed') {
      res.setHeader('X-Nasih-Deduplicated', 'true');
      res.status(409).json({
        error: isEn
          ? 'This request has already completed.'
          : 'تم إتمام هذا الطلب مسبقاً.',
        code: 'DUPLICATE_REQUEST_COMPLETED',
        deduplicated: true,
        requestId,
      });
      return;
    }

    let dedupKey: string | null = dedup.key;

    if (
      !enforceNasihRateLimit(
        req,
        res,
        callerSession,
        validatedImages.length > 0 ? 'chat_image' : 'chat_text',
        validatedImages.length,
        isEn
      )
    ) {
      releaseNasihRequest(dedupKey);
      dedupKey = null;
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const ac = new AbortController();
    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
        ac.abort();
      }
    });

    const emitSse = (event: string, data: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const heartbeatTimer = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 10_000);

    try {
      const simulateSearchFailure =
        !isProd && String(req.headers['x-nasih-simulate-search-failure'] || '') === '1';
      const rawSimPlaces = !isProd ? String(req.headers['x-nasih-simulate-places-status'] || '').trim() : '';
      const simulatePlacesStatus =
        rawSimPlaces === 'unconfigured' || rawSimPlaces === 'quota_exceeded' || rawSimPlaces === 'unavailable'
          ? rawSimPlaces
          : undefined;

      await runNasihChatStream(
        {
          message: String(message ?? ''),
          history: Array.isArray(history) ? history : [],
          lang: isEn ? 'en' : 'ar',
          callerSession,
          userLatLng: userLatLng as { lat: number; lng: number } | null | undefined,
          imageBase64: validatedImages[0]?.base64,
          imageMimeType: validatedImages[0]?.mimeType,
          images: validatedImages.length > 0 ? validatedImages : undefined,
          traceId,
          requestId: requestId ?? undefined,
          abortSignal: ac.signal,
          simulateSearchFailure,
          simulatePlacesStatus,
        },
        {
          onMeta: (payload) =>
            emitSse('meta', {
              ...payload,
              traceId,
              requestId: requestId ?? undefined,
            }),
          onPlaces: (payload) => emitSse('places', payload),
          onDelta: (textChunk) => emitSse('delta', { textChunk }),
          onDone: (finalPayload) => {
            const donePayload = {
              ...finalPayload,
              traceId,
              requestId: requestId ?? undefined,
            };
            completeNasihRequest(dedupKey, donePayload);
            emitSse('done', donePayload);
            logSafeNasihOutcome({
              route: '/api/nasih/chat/stream',
              operation: 'nasih_chat_stream',
              outcome: 'ok',
              httpStatus: 200,
              traceId,
              requestId,
              provider: finalPayload.providerUsed,
              model: finalPayload.modelUsed,
              stageTimings: finalPayload.timings,
            });
          },
        }
      );

      if (ac.signal.aborted || closed) {
        releaseNasihRequest(dedupKey);
        dedupKey = null;
      } else {
        // onDone durably records the reply before sending it to the browser.
        dedupKey = null;
      }
      if (!res.writableEnded) res.end();
    } catch (err) {
      releaseNasihRequest(dedupKey);
      dedupKey = null;

      const isAborted =
        ac.signal.aborted ||
        closed ||
        (err as { code?: string })?.code === 'CLIENT_ABORTED';

      if (isAborted) {
        logSafeServerError(
          'warn',
          {
            route: '/api/nasih/chat/stream',
            operation: 'nasih_client_aborted',
            traceId,
            requestId: requestId ?? undefined,
          },
          err
        );
        if (!res.writableEnded) res.end();
        return;
      }

      const logged = logSafeServerError(
        'error',
        {
          route: '/api/nasih/chat/stream',
          operation: 'nasih_chat_stream',
          traceId,
          requestId: requestId ?? undefined,
        },
        err
      );
      const mapped = mapNasihErrorToHttpResponse(err, isEn, logged, 'chat');

      emitSse('error', {
        error: mapped.message,
        traceId: logged.traceId,
        requestId: requestId ?? undefined,
        status: mapped.httpStatus,
        code: mapped.code,
        retryAfterSec: mapped.retryAfterSec,
      });
      if (!res.writableEnded) res.end();
    } finally {
      clearInterval(heartbeatTimer);
    }
  });

  // Nasih Warm Male TTS (Gemini TTS with client Web Speech API fallback)
  app.post('/api/nasih/tts', async (req, res) => {
    const traceId = createTraceId();
    const bodyObj = (req.body ?? {}) as Record<string, unknown>;
    const requestId = normalizeNasihRequestId(bodyObj.requestId ?? req.headers['x-nasih-request-id']);
    try {
      const { text, lang } = bodyObj;
      const isEn = lang === 'en';
      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({
          error: isEn ? 'Text is required for speech generation.' : 'النص مطلوب لتحويله إلى صوت.',
          code: 'MISSING_TEXT',
          traceId,
          requestId: requestId ?? undefined,
        });
        return;
      }
      const { token } = extractSessionToken(req);
      const callerSession = token ? getSessionByToken(token) : null;
      if (!enforceNasihRateLimit(req, res, callerSession, 'tts', 0, isEn)) {
        return;
      }
      const audioBase64 = await runNasihTTS(text, isEn ? 'en' : 'ar');
      if (!audioBase64) {
        res.json({
          audioBase64: null,
          fallbackToBrowserSpeech: true,
          useBrowserSpeech: true,
          code: 'TTS_PROVIDER_UNCONFIGURED',
          traceId,
          requestId: requestId ?? undefined,
        });
        return;
      }
      res.json({ audioBase64, mimeType: 'audio/wav', traceId, requestId: requestId ?? undefined });
    } catch (err) {
      const logged = logSafeServerError(
        'warn',
        { route: '/api/nasih/tts', operation: 'nasih_tts', traceId, requestId: requestId ?? undefined },
        err
      );
      const isEn = bodyObj.lang === 'en';
      const isQuota =
        logged.category === 'quota_exceeded' || logged.category === 'rate_limited';

      if (isQuota) {
        res.status(429).json({
          error: isEn
            ? 'Primary voice quota reached; switching to device voice.'
            : 'تم الوصول للحد اليومي للصوت الأساسي؛ جارٍ التشغيل بصوت الجهاز.',
          fallbackToBrowserSpeech: true,
          traceId: logged.traceId,
          requestId: requestId ?? undefined,
        });
        return;
      }

      res.status(logged.httpStatus && logged.httpStatus >= 400 && logged.httpStatus < 600 ? logged.httpStatus : 500).json({
        error: isEn
          ? 'Primary voice is temporarily unavailable; switching to device voice.'
          : 'تعذر توليد الصوت الأساسي مؤقتاً؛ جارٍ التشغيل بصوت الجهاز.',
        fallbackToBrowserSpeech: true,
        traceId: logged.traceId,
        requestId: requestId ?? undefined,
      });
    }
  });

  // Nasih Voice Transcription (Gemini Transcribe)
  app.post('/api/nasih/transcribe', async (req, res) => {
    const traceId = createTraceId();
    const bodyObj = (req.body ?? {}) as Record<string, unknown>;
    const isEn = bodyObj.lang === 'en';
    const requestId = normalizeNasihRequestId(bodyObj.requestId ?? req.headers['x-nasih-request-id']);
    const recognitionLang =
      bodyObj.recognitionLang === 'ar' || bodyObj.recognitionLang === 'en'
        ? bodyObj.recognitionLang
        : 'auto';

    try {
      const { audioBase64, mimeType } = bodyObj;
      const validatedAudio = validateAndNormalizeAudioInput(audioBase64, mimeType);
      const { token } = extractSessionToken(req);
      const callerSession = token ? getSessionByToken(token) : null;
      if (!enforceNasihRateLimit(req, res, callerSession, 'transcribe', 0, isEn)) {
        return;
      }
      const result = await runNasihTranscribe(validatedAudio.base64, validatedAudio.mimeType, {
        uiLang: isEn ? 'en' : 'ar',
        recognitionLang,
        requestId: requestId ?? undefined,
        traceId,
      });
      const transcribeTimings = {
        transcribeMs: result.transcribeMs,
        ...(typeof result.modelDiscoveryMs === 'number' ? { modelDiscoveryMs: result.modelDiscoveryMs } : {}),
        ...(typeof result.attemptsCount === 'number'
          ? { fallbackAttempts: Math.max(0, result.attemptsCount - 1) }
          : {}),
      };
      logSafeNasihOutcome({
        route: '/api/nasih/transcribe',
        operation: 'nasih_transcribe',
        outcome: 'ok',
        httpStatus: 200,
        traceId,
        requestId,
        provider: result.providerUsed,
        model: result.modelUsed,
        stageTimings: transcribeTimings,
      });
      res.json({
        ...result,
        traceId,
        requestId: requestId ?? undefined,
        timings: transcribeTimings,
      });
    } catch (err) {
      const errWithMeta = err as { status?: number; code?: string };
      if (errWithMeta?.status === 400 || errWithMeta?.code === 'UNSUPPORTED_AUDIO_FORMAT') {
        res.status(400).json({
          error: isEn
            ? 'Unsupported or missing audio format.'
            : 'صيغة المقطع الصوتي غير مدعومة أو مفقودة.',
          code: errWithMeta.code || 'UNSUPPORTED_AUDIO_FORMAT',
          traceId,
          requestId: requestId ?? undefined,
        });
        return;
      }
      if (errWithMeta?.status === 413 || errWithMeta?.code === 'PAYLOAD_TOO_LARGE') {
        res.status(413).json({
          error: isEn
            ? 'Voice clip is too long. Please keep voice messages under 60 seconds.'
            : 'المقطع الصوتي طويل جداً. يرجى إبقاء التسجيل أقل من 60 ثانية.',
          code: 'PAYLOAD_TOO_LARGE',
          traceId,
          requestId: requestId ?? undefined,
        });
        return;
      }
      const logged = logSafeServerError(
        'error',
        {
          route: '/api/nasih/transcribe',
          operation: 'nasih_transcribe',
          traceId,
          requestId: requestId ?? undefined,
        },
        err
      );
      const mapped = mapNasihErrorToHttpResponse(err, isEn, logged, 'transcribe');
      if (mapped.retryAfterSec) {
        res.setHeader('Retry-After', String(mapped.retryAfterSec));
      }
      res.status(mapped.httpStatus).json({
        error: mapped.message,
        code: mapped.code,
        traceId: logged.traceId,
        requestId: requestId ?? undefined,
        retryAfterSec: mapped.retryAfterSec,
      });
    }
  });

  // F10: Strict JSON 404 contract for any unknown /api/* route (never fall through to SPA HTML)
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.path}`,
      code: 'API_NOT_FOUND',
    });
  });

  // Catch-all JSON error handler for all /api/* routes (prevents Express from ever emitting an HTML error page)
  app.use('/api', (err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return;
    const logged = logSafeServerError(
      'error',
      { route: req.path, operation: 'api_unhandled_error' },
      err
    );
    const status =
      logged.category === 'payload_too_large'
        ? 413
        : logged.category === 'invalid_input'
          ? 400
          : logged.category === 'timeout'
            ? 504
            : logged.httpStatus && logged.httpStatus >= 400 && logged.httpStatus < 600
              ? logged.httpStatus
              : 500;
    res.status(status).json({
      error:
        status === 413
          ? 'حجم الملف المرفق يتجاوز الحد المسموح. يرجى اختيار صورة أصغر أو تسجيل أقصر / Payload exceeds size limit.'
          : 'حدث خطأ غير متوقع في الخادم أثناء معالجة الطلب / An unexpected server error occurred.',
      code: logged.errorCode || (status === 413 ? 'PAYLOAD_TOO_LARGE' : 'API_INTERNAL_ERROR'),
      traceId: logged.traceId,
    });
  });

  // Mount Vite middleware in dev or static dist in production
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Start continuous periodic server monitor for active engine runs & daily market valuation refresh scheduler
  startContinuousEngineMonitor(60_000);
  startDailyValuationScheduler(24 * 60 * 60 * 1000);

  // Pre-warm AI provider discovery cache in background so first Nasih call avoids cold latency
  void validateKhabeerConnection(5_000).catch(() => undefined);

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Hagati & Mehtagati server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
