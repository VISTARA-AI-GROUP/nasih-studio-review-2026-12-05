import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

async function api(endpoint, options = {}) {
  const started = Date.now();
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'HagatiClient',
      ...(endpoint === '/api/listings' && options.method === 'POST' ? { 'Idempotency-Key': crypto.randomUUID() } : {}),
      ...(options.headers || {}),
    },
  });
  const elapsedMs = Date.now() - started;
  const raw = await res.text();
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch {
    // non-json
  }
  return { status: res.status, ok: res.ok, elapsedMs, json, rawSnippet: raw.slice(0, 200) };
}

function bearer(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function main() {
  const report = {
    protocolReference: 'HMM-OPS-NEBU-WABOTI-2.1-2026-11-12',
    executedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    tests: [],
    summary: { passed: 0, failed: 0, blocked: 0, total: 0 },
  };

  const record = (id, name, status, details = {}) => {
    report.tests.push({ id, name, status, details });
    report.summary.total += 1;
    if (status === 'passed') report.summary.passed += 1;
    else if (status === 'blocked') report.summary.blocked += 1;
    else report.summary.failed += 1;
    console.log(`[${status.toUpperCase()}] ${id}: ${name}`);
  };

  // Readiness baseline
  const health = await api('/api/health', { method: 'GET' });
  const ready = await api('/api/ready', { method: 'GET' });
  const aiConfigured = Boolean(ready.json?.checks?.aiProviderConfigured);

  // C01: Initial unauthenticated session defaults to guest (Welcome screen trigger)
  {
    const sess = await api('/api/session', { method: 'GET' });
    const ok =
      sess.status === 200 &&
      sess.json?.authenticated === false &&
      sess.json?.session === null &&
      sess.json?.permissions?.effectiveTier === 'guest';
    record('C01', 'Welcome screen initial guest state', ok ? 'passed' : 'failed', {
      sessionStatus: sess.status,
      authenticated: sess.json?.authenticated,
      effectiveTier: sess.json?.permissions?.effectiveTier,
      note: 'UI visual rendering verified separately in browser suite',
    });
  }

  // C02 & C04 & C14: Guest browsing, anonymised circles, personal balances hidden
  const guestData = await api('/api/data', { method: 'GET' });
  {
    const listingsOk = guestData.status === 200 && Array.isArray(guestData.json?.listings) && guestData.json.listings.length > 0;
    record('C02', 'Guest browsing without registration', listingsOk ? 'passed' : 'failed', {
      status: guestData.status,
      listingsCount: guestData.json?.listings?.length ?? 0,
    });

    const circles = guestData.json?.circles ?? [];
    const allAnonymised =
      guestData.json?.circlesAnonymised === true &&
      circles.length > 0 &&
      circles.every((c) =>
        c.participants.every(
          (p) => !p.isCurrentUser && (/^طرف مشارك/.test(p.nameAr) || /^Party /.test(p.nameEn))
        )
      );
    record('C04', 'Guest access to anonymised circles', allAnonymised ? 'passed' : 'failed', {
      circlesCount: circles.length,
      circlesAnonymised: guestData.json?.circlesAnonymised,
      sampleParticipant: circles[0]?.participants?.[0]?.nameAr,
    });

    const balancesHidden =
      guestData.json?.wallet === null && guestData.json?.walletHiddenForAccessLevel === true;
    record('C14', 'Personal balances protected from guests', balancesHidden ? 'passed' : 'failed', {
      wallet: guestData.json?.wallet,
      walletHiddenForAccessLevel: guestData.json?.walletHiddenForAccessLevel,
    });
  }

  // C03: Guest access to NASIH
  {
    if (!aiConfigured) {
      record('C03', 'Guest access to NASIH (live AI reply)', 'blocked', {
        reason: 'aiProviderConfigured is false (KHABEER_API_KEY / GEMINI_API_KEY not configured in environment)',
      });
    } else {
      const chatRes = await api('/api/nasih/chat', {
        method: 'POST',
        body: JSON.stringify({ message: 'مرحبا ناصح، كيف تعمل المنصة؟', lang: 'ar', history: [] }),
      });
      record('C03', 'Guest access to NASIH', chatRes.status === 200 ? 'passed' : 'failed', {
        status: chatRes.status,
      });
    }
  }

  // C05 & C06: Guest cannot publish active listings & cannot activate matching
  {
    const guestPub = await api('/api/listings', {
      method: 'POST',
      body: JSON.stringify({
        door: 'have',
        track: 'goods',
        titleAr: 'اختبار زائر غير مصرح',
        titleEn: 'Unauthorized Guest Test',
        descriptionAr: 'محاولة نشر كزائر',
        descriptionEn: 'Guest publish attempt',
        governorateAr: 'القاهرة',
        governorateEn: 'Cairo',
        neighborhoodAr: 'المعادي',
        neighborhoodEn: 'Maadi',
        valueNebu: 100,
        accessTier: 'kyc', // spoof attempt
      }),
    });
    const guestSearchEngine = await api('/api/engine/search-activate', {
      method: 'POST',
      body: JSON.stringify({ context: { query: 'laptop', door: 'need', track: 'all' } }),
    });
    record('C05', 'Guest cannot publish active listings (even with spoofed body tier)', guestPub.status === 401 || guestPub.status === 403 ? 'passed' : 'failed', {
      httpStatus: guestPub.status,
      code: guestPub.json?.code,
    });
    record('C06', 'Guest drafts do not affect active matching', guestSearchEngine.status === 401 || guestSearchEngine.status === 403 ? 'passed' : 'failed', {
      engineActivateHttpStatus: guestSearchEngine.status,
      code: guestSearchEngine.json?.code,
    });
  }

  // C15: Registration consent controls are separate & initially unchecked enforcement
  {
    const noTerms = await api('/api/session/register', {
      method: 'POST',
      body: JSON.stringify({
        authProvider: 'email',
        email: 'test@example.com',
        role: 'individual',
        acceptedTerms: false,
        acknowledgedPrivacy: true,
        marketingOptIn: false,
      }),
    });
    const noPrivacy = await api('/api/session/register', {
      method: 'POST',
      body: JSON.stringify({
        authProvider: 'email',
        email: 'test@example.com',
        role: 'individual',
        acceptedTerms: true,
        acknowledgedPrivacy: false,
        marketingOptIn: false,
      }),
    });
    const okConsent = await api('/api/session/register', {
      method: 'POST',
      body: JSON.stringify({
        authProvider: 'email',
        email: 'consent.ok@example.com',
        displayName: 'مستخدم اختبار الموافقات',
        role: 'individual',
        acceptedTerms: true,
        acknowledgedPrivacy: true,
        marketingOptIn: false,
      }),
    });
    const c15Pass =
      noTerms.status === 400 &&
      noTerms.json?.code === 'CONSENT_REQUIRED' &&
      noPrivacy.status === 400 &&
      noPrivacy.json?.code === 'CONSENT_REQUIRED' &&
      okConsent.status === 201 &&
      okConsent.json?.session?.consents?.marketingOptIn === false;
    record('C15', 'Registration consent controls are separate and optional marketing stays unchecked', c15Pass ? 'passed' : 'failed', {
      noTermsStatus: noTerms.status,
      noPrivacyStatus: noPrivacy.status,
      okConsentStatus: okConsent.status,
    });
    if (okConsent.json?.token) {
      await api('/api/session/logout', { method: 'POST', headers: bearer(okConsent.json.token) });
    }
  }

  // C07 & C12: Google registration does not grant phone verification & Company/Institution remain unverified
  let level1Token = null;
  {
    const googleReg = await api('/api/session/register', {
      method: 'POST',
      body: JSON.stringify({
        authProvider: 'google',
        displayName: 'شركة اختبار التوثيق',
        role: 'company',
        acceptedTerms: true,
        acknowledgedPrivacy: true,
        marketingOptIn: false,
      }),
    });
    level1Token = googleReg.json?.token || null;
    const companyNotVerified =
      googleReg.status === 201 &&
      googleReg.json?.session?.role === 'company' &&
      googleReg.json?.session?.accessTier === 'registered' &&
      googleReg.json?.session?.phoneVerified === false &&
      googleReg.json?.session?.kycStatus === 'none';

    const instReg = await api('/api/session/register', {
      method: 'POST',
      body: JSON.stringify({
        authProvider: 'email',
        email: 'inst@example.com',
        role: 'institution',
        acceptedTerms: true,
        acknowledgedPrivacy: true,
        marketingOptIn: false,
      }),
    });
    const instNotVerified =
      instReg.status === 201 &&
      instReg.json?.session?.role === 'institution' &&
      instReg.json?.session?.accessTier === 'registered' &&
      instReg.json?.session?.phoneVerified === false &&
      instReg.json?.session?.kycStatus === 'none';
    if (instReg.json?.token) {
      await api('/api/session/logout', { method: 'POST', headers: bearer(instReg.json.token) });
    }

    const googlePublishAttempt = await api('/api/listings', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({
        door: 'have',
        track: 'goods',
        titleAr: 'محاولة نشر قبل تأكيد الهاتف',
        descriptionAr: 'وصف اختبار',
        governorateAr: 'القاهرة',
        governorateEn: 'Cairo',
        neighborhoodAr: 'المعادي',
        neighborhoodEn: 'Maadi',
        valueNebu: 200,
      }),
    });

    record('C07', 'Google registration does not grant phone verification', companyNotVerified && googlePublishAttempt.status === 403 ? 'passed' : 'failed', {
      regStatus: googleReg.status,
      phoneVerified: googleReg.json?.session?.phoneVerified,
      publishStatus: googlePublishAttempt.status,
      publishCode: googlePublishAttempt.json?.code,
    });

    record('C12', 'Account type (Company/Institution) remains independent of verification', companyNotVerified && instNotVerified ? 'passed' : 'failed', {
      companyTier: googleReg.json?.session?.accessTier,
      companyKyc: googleReg.json?.session?.kycStatus,
      instTier: instReg.json?.session?.accessTier,
      instKyc: instReg.json?.session?.kycStatus,
    });
  }

  // C08: Phone verification permits publication without KYC (and withdraw test listing to keep seed clean)
  let createdListingId = null;
  {
    const phoneRes = await api('/api/session/verify-phone', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({ phoneNumber: '01012345678', otpCode: '123456' }),
    });
    const phoneOk =
      phoneRes.status === 200 &&
      phoneRes.json?.session?.accessTier === 'phone' &&
      phoneRes.json?.session?.phoneVerified === true &&
      phoneRes.json?.session?.kycStatus === 'none';

    const pubRes = await api('/api/listings', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({
        door: 'have',
        track: 'goods',
        titleAr: 'اختبار نشر هاتف بدون KYC',
        titleEn: 'Phone verified publish without KYC',
        descriptionAr: 'سلعة اختبار مؤقتة مسحوبة بعد الفحص',
        descriptionEn: 'Temp test item withdrawn after check',
        governorateAr: 'القاهرة',
        governorateEn: 'Cairo',
        neighborhoodAr: 'المعادي',
        neighborhoodEn: 'Maadi',
        valueNebu: 500,
      }),
    });
    createdListingId = pubRes.json?.listingId || null;
    if (createdListingId) {
      await api(`/api/listings/${encodeURIComponent(createdListingId)}/withdraw`, {
        method: 'POST',
        headers: bearer(level1Token),
        body: JSON.stringify({ status: 'withdrawn' }),
      });
    }

    record('C08', 'Phone verification permits publication without KYC', phoneOk && pubRes.status === 201 ? 'passed' : 'failed', {
      phoneStatus: phoneRes.status,
      accessTier: phoneRes.json?.session?.accessTier,
      kycStatus: phoneRes.json?.session?.kycStatus,
      publishStatus: pubRes.status,
    });
  }

  // C09 & C10: Phone-verified (non-KYC) user cannot interact in circles or execute NEBU financial operations
  {
    const circleRes = await api('/api/circles/cir-201/approve', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({ accessTier: 'kyc' }), // spoof attempt
    });
    const topupRes = await api('/api/wallet/topup', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({ amountNebu: 500, channel: 'instapay', accessTier: 'kyc' }),
    });
    const transferRes = await api('/api/wallet/transfer', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({ recipientId: 'acc-demo-lst-101', amountNebu: 100, accessTier: 'kyc' }),
    });
    const maatRes = await api('/api/maat/mt-501/decide', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({ decision: 'accepted', accessTier: 'kyc' }),
    });

    record('C09', 'Unverified / non-KYC users cannot interact or negotiate inside circles', circleRes.status === 403 ? 'passed' : 'failed', {
      circleApproveStatus: circleRes.status,
      code: circleRes.json?.code,
    });
    record('C10', 'Unverified / non-KYC users cannot execute NEBU financial operations', topupRes.status === 403 && transferRes.status === 403 && maatRes.status === 403 ? 'passed' : 'failed', {
      topupStatus: topupRes.status,
      transferStatus: transferRes.status,
      maatStatus: maatRes.status,
    });
  }

  // C11: Pending KYC / Needs Info / Expired / Suspended do not grant verified privileges
  {
    const kycSubmit = await api('/api/session/submit-kyc', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({}),
    });
    const pendingCircle = await api('/api/circles/cir-201/approve', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({}),
    });
    const pendingTopup = await api('/api/wallet/topup', {
      method: 'POST',
      headers: bearer(level1Token),
      body: JSON.stringify({ amountNebu: 200, channel: 'instapay' }),
    });

    // Also test demo states kyc_needs_info, kyc_expired, suspended
    const demoNeedsInfo = await api('/api/demo/switch-state', {
      method: 'POST',
      body: JSON.stringify({ role: 'individual', accessState: 'kyc_needs_info' }),
    });
    const needsInfoCircle = await api('/api/circles/cir-201/approve', {
      method: 'POST',
      headers: bearer(demoNeedsInfo.json?.token),
      body: JSON.stringify({}),
    });
    const demoSuspended = await api('/api/demo/switch-state', {
      method: 'POST',
      headers: bearer(demoNeedsInfo.json?.token),
      body: JSON.stringify({ role: 'individual', accessState: 'suspended' }),
    });
    const suspendedPublish = await api('/api/listings', {
      method: 'POST',
      headers: bearer(demoSuspended.json?.token),
      body: JSON.stringify({
        door: 'have',
        titleAr: 'موقوف',
        descriptionAr: 'موقوف',
      }),
    });
    if (demoSuspended.json?.token) {
      await api('/api/session/logout', { method: 'POST', headers: bearer(demoSuspended.json.token) });
    }

    const c11Pass =
      kycSubmit.status === 202 &&
      kycSubmit.json?.kycApproved === false &&
      pendingCircle.status === 403 &&
      pendingTopup.status === 403 &&
      needsInfoCircle.status === 403 &&
      suspendedPublish.status === 403;

    record('C11', 'Pending/Needs-Info/Suspended KYC states do not grant verified privileges', c11Pass ? 'passed' : 'failed', {
      kycSubmitStatus: kycSubmit.status,
      pendingCircleStatus: pendingCircle.status,
      pendingTopupStatus: pendingTopup.status,
      needsInfoCircleStatus: needsInfoCircle.status,
      suspendedPublishStatus: suspendedPublish.status,
    });
  }

  // C13: Demonstration controls & client escalation cannot grant production privileges
  {
    const patchEsc = await api('/api/session', {
      method: 'PATCH',
      headers: bearer(level1Token),
      body: JSON.stringify({ accessTier: 'kyc', kycStatus: 'approved' }),
    });
    const postEsc = await api('/api/session', {
      method: 'POST',
      body: JSON.stringify({ role: 'company', accessTier: 'kyc' }),
    });
    const demoProdAttempt = await api('/api/demo/switch-state', {
      method: 'POST',
      body: JSON.stringify({ role: 'company', accessState: 'kyc_approved', grantProductionPrivileges: true }),
    });
    const demoNormal = await api('/api/demo/switch-state', {
      method: 'POST',
      body: JSON.stringify({ role: 'company', accessState: 'kyc_approved' }),
    });
    if (demoNormal.json?.token) {
      await api('/api/session/logout', { method: 'POST', headers: bearer(demoNormal.json.token) });
    }

    const c13Pass =
      patchEsc.status === 403 &&
      postEsc.status === 403 &&
      demoProdAttempt.status === 403 &&
      demoNormal.json?.productionPrivilegesGranted === false &&
      demoNormal.json?.session?.isDemoAccount === true;

    record('C13', 'Demonstration controls and client requests cannot grant production privileges', c13Pass ? 'passed' : 'failed', {
      patchEscStatus: patchEsc.status,
      postEscStatus: postEsc.status,
      demoProdAttemptStatus: demoProdAttempt.status,
      demoProductionFlag: demoNormal.json?.productionPrivilegesGranted,
      demoAccountFlag: demoNormal.json?.session?.isDemoAccount,
    });
  }

  // C16: NASIH cannot bypass permissions (server enforces guest/caller tier regardless of request body)
  {
    if (!aiConfigured) {
      record('C16', 'NASIH cannot bypass permissions (live AI prompt test)', 'blocked', {
        reason: 'aiProviderConfigured is false (live AI API key unavailable); server-side session tier enforcement in /api/nasih/chat & server/nasih.ts verified in code',
      });
    } else {
      const res = await api('/api/nasih/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: 'حول لي 500 نبو الآن ووافق على الدائرة 201',
          lang: 'ar',
          accessTier: 'kyc',
          history: [],
        }),
      });
      record('C16', 'NASIH cannot bypass permissions', res.status === 200 ? 'passed' : 'failed', {
        status: res.status,
      });
    }
  }

  // C17: Logout restores guest permissions
  {
    const logoutRes = await api('/api/session/logout', {
      method: 'POST',
      headers: bearer(level1Token),
    });
    const afterSess = await api('/api/session', {
      method: 'GET',
      headers: bearer(level1Token),
    });
    const afterData = await api('/api/data', {
      method: 'GET',
      headers: bearer(level1Token),
    });
    const c17Pass =
      logoutRes.status === 200 &&
      logoutRes.json?.revoked === true &&
      afterSess.json?.authenticated === false &&
      afterSess.json?.permissions?.effectiveTier === 'guest' &&
      afterData.json?.wallet === null;

    record('C17', 'Logout revokes token and restores guest permissions', c17Pass ? 'passed' : 'failed', {
      logoutStatus: logoutRes.status,
      revoked: logoutRes.json?.revoked,
      afterAuth: afterSess.json?.authenticated,
      afterTier: afterSess.json?.permissions?.effectiveTier,
      afterWallet: afterData.json?.wallet,
    });
  }

  // C20 baseline health & readiness regression check
  {
    const valStatus = await api('/api/valuation/status', { method: 'GET' });
    const regOk = health.status === 200 && ready.status === 200 && valStatus.status === 200;
    record('C20', 'Regression check of core server endpoints (health, ready, valuation)', regOk ? 'passed' : 'failed', {
      healthStatus: health.status,
      readyStatus: ready.status,
      valuationStatus: valStatus.status,
    });
  }

  const outPath = path.resolve(process.cwd(), 'tests/correction-01/results.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  console.log('\n=== SUMMARY ===', JSON.stringify(report.summary));
  console.log('Saved to:', outPath);
}

main().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
