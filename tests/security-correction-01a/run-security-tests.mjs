/**
 * tests/security-correction-01a/run-security-tests.mjs
 * SECURITY CORRECTION 01-A TEST SUITE
 * Ref: HMM-OPS-NEBU-WABOTI-2.1-2026-11-12
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:3000';

// Read token from .env
function getSystemOperatorToken() {
  const envPath = path.resolve(__dirname, '../../.env');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^SYSTEM_OPERATOR_TOKEN=(.+)$/);
      if (match) return match[1].trim();
    }
  }
  return process.env.SYSTEM_OPERATOR_TOKEN || null;
}

const OPERATOR_TOKEN = getSystemOperatorToken();

async function req(urlPath, options = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-requested-with': 'HagatiClient',
      ...options.headers,
    },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

async function createAccount(role = 'individual') {
  const res = await req('/api/session/register', {
    method: 'POST',
    body: JSON.stringify({
      provider: 'email',
      accountRole: role,
      email: `sec-test-${Date.now()}@example.com`,
      consentAccepted: true,
      dataProcessingConsent: true,
      circleParticipationConsent: true,
      aiGuidanceConsent: true,
    }),
  });
  return { token: res.body?.token, session: res.body?.session };
}

async function runSecurityTests() {
  const results = [];

  function record(id, title, passed, details) {
    results.push({
      id,
      title,
      status: passed ? 'PASSED' : 'FAILED',
      details,
      timestamp: new Date().toISOString(),
    });
    console.log(`[${passed ? 'PASS' : 'FAIL'}] ${id}: ${title}`);
    if (!passed) console.log('       Details:', details);
  }

  console.log('=== RUNNING SECURITY CORRECTION 01-A TESTS ===\n');

  // SEC-01: Valuation scheduler/run without operator token -> 403 or 503
  {
    const res = await req('/api/valuation/scheduler/run', { method: 'POST', body: '{}' });
    const passed = res.status === 403 || res.status === 503;
    record('SEC-01', 'Valuation scheduler rejects call without operator token', passed, `Status: ${res.status}`);
  }

  // SEC-02: Valuation scheduler with customer session (even institution) without token -> 403
  {
    const { token } = await createAccount('institution');
    const res = await req('/api/valuation/scheduler/run', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: '{}',
    });
    const passed = res.status === 403;
    record('SEC-02', 'Valuation scheduler rejects institution customer session', passed, `Status: ${res.status}`);
  }

  // SEC-03: Valuation scheduler with invalid operator token -> 403
  {
    const res = await req('/api/valuation/scheduler/run', {
      method: 'POST',
      headers: { Authorization: 'Bearer invalid-token-12345678901234567890123456789012' },
      body: '{}',
    });
    const passed = res.status === 403;
    record('SEC-03', 'Valuation scheduler rejects invalid operator token', passed, `Status: ${res.status}`);
  }

  // SEC-04: Valuation scheduler with VALID operator token -> 200
  {
    if (OPERATOR_TOKEN) {
      const res = await req('/api/valuation/scheduler/run', {
        method: 'POST',
        headers: { Authorization: `Bearer ${OPERATOR_TOKEN}` },
        body: JSON.stringify({ maxItems: 1 }),
      });
      const passed = res.status === 200;
      record('SEC-04', 'Valuation scheduler succeeds with valid operator token', passed, `Status: ${res.status}`);
    } else {
      results.push({ id: 'SEC-04', title: 'Valuation scheduler with valid token', status: 'BLOCKED', details: 'No token in .env' });
    }
  }

  // SEC-05: Engine monitor tick without operator token -> 403 or 503
  {
    const res = await req('/api/engine/monitor/tick', { method: 'POST', body: '{}' });
    const passed = res.status === 403 || res.status === 503;
    record('SEC-05', 'Engine monitor tick rejects call without operator token', passed, `Status: ${res.status}`);
  }

  // SEC-06: Engine monitor tick with customer session (institution) -> 403
  {
    const { token } = await createAccount('institution');
    const res = await req('/api/engine/monitor/tick', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: '{}',
    });
    const passed = res.status === 403;
    record('SEC-06', 'Engine monitor tick rejects institution customer session', passed, `Status: ${res.status}`);
  }

  // SEC-07: Engine monitor tick with VALID operator token -> 200
  {
    if (OPERATOR_TOKEN) {
      const res = await req('/api/engine/monitor/tick', {
        method: 'POST',
        headers: { Authorization: `Bearer ${OPERATOR_TOKEN}` },
        body: '{}',
      });
      const passed = res.status === 200;
      record('SEC-07', 'Engine monitor tick succeeds with valid operator token', passed, `Status: ${res.status}`);
    } else {
      results.push({ id: 'SEC-07', title: 'Engine monitor tick with valid token', status: 'BLOCKED', details: 'No token in .env' });
    }
  }

  // SEC-08: Demo switch-state cannot grant operator privileges
  {
    const res = await req('/api/demo/switch-state', {
      method: 'POST',
      body: JSON.stringify({ grantProductionPrivileges: true, role: 'institution' }),
    });
    const passed = res.status === 403;
    record('SEC-08', 'Demo control cannot grant production or operator privileges', passed, `Status: ${res.status}`);
  }

  // SEC-09: WABOTI handover QR requires Level 3 KYC (unverified rejected -> 401 or 403)
  {
    const { token } = await createAccount('individual'); // Level 1
    const res = await req('/api/waboti/shp-circle-201-1/handover-qr', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: '{}',
    });
    const passed = res.status === 401 || res.status === 403;
    record('SEC-09', 'WABOTI handover QR rejects Level 1 unverified account', passed, `Status: ${res.status}`);
  }

  // SEC-10: WABOTI handover QR rejects Level 2 phone-verified account (requires Level 3 KYC -> 401 or 403)
  {
    const { token } = await createAccount('individual');
    // Verify phone -> Level 2
    await req('/api/session/verify-phone-demo', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ phoneNumber: '+201012345678', otpCode: '123456' }),
    });
    const res = await req('/api/waboti/shp-circle-201-1/handover-qr', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: '{}',
    });
    const passed = res.status === 401 || res.status === 403;
    record('SEC-10', 'WABOTI handover QR rejects Level 2 phone-verified account (requires Level 3 KYC)', passed, `Status: ${res.status}`);
  }

  // SEC-11: WABOTI handover QR rejects non-existent shipment -> 404 or 403
  {
    // Demo session with KYC approved
    const demoRes = await req('/api/demo/switch-state', {
      method: 'POST',
      body: JSON.stringify({ role: 'individual', accessState: 'kyc_approved' }),
    });
    const demoToken = demoRes.body?.token;
    const res = await req('/api/waboti/non-existent-shipment-id/handover-qr', {
      method: 'POST',
      headers: demoToken ? { Authorization: `Bearer ${demoToken}` } : {},
      body: '{}',
    });
    const passed = res.status === 404;
    record('SEC-11', 'WABOTI handover QR returns 404 for non-existent shipment', passed, `Status: ${res.status}`);
  }

  // SEC-12: Constant-time comparison rejects short or partial token
  {
    const res = await req('/api/valuation/scheduler/run', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + (OPERATOR_TOKEN ? OPERATOR_TOKEN.slice(0, 10) : 'abc') },
      body: '{}',
    });
    const passed = res.status === 403;
    record('SEC-12', 'System operations reject truncated or prefix token', passed, `Status: ${res.status}`);
  }

  const outDir = path.resolve(__dirname);
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify(results, null, 2), 'utf8');

  const passedCount = results.filter((r) => r.status === 'PASSED').length;
  console.log(`\n=== SUMMARY: ${passedCount}/${results.length} PASSED ===`);
  return results;
}

runSecurityTests().catch((e) => {
  console.error(e);
  process.exit(1);
});
