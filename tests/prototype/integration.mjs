import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { requestMarketValuation } from '../../server/valuationService.ts';
import { resolveExactGroundedMarketSource } from '../../server/valuationConnectors.ts';
import { classifyErrorCategory } from '../../server/security.ts';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3300';
const results = [];
async function check(id, title, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ id, title, status: 'passed', durationMs: Date.now() - started, detail });
    console.log(`[PASS] ${id}: ${title}`);
  } catch (error) {
    results.push({ id, title, status: 'failed', durationMs: Date.now() - started, error: error.message });
    console.error(`[FAIL] ${id}: ${title} -> ${error.message}`);
  }
}
function client() {
  let token;
  return async (endpoint, method = 'GET', body) => {
    const response = await fetch(base + endpoint, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(endpoint === '/api/listings' && method === 'POST' ? { 'Idempotency-Key': crypto.randomUUID() } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    if (typeof data.token === 'string') token = data.token;
    return { status: response.status, data };
  };
}
const guest = client();
const a = client(), b = client(), c = client(), d = client();
const parties = [a, b, c, d];
const listing = (offer, need, overrides = {}) => ({
  door: 'both', track: 'general',
  titleAr: `عرض اختبار: ${offer}`, titleEn: `Test offering: ${offer}`,
  descriptionAr: `بيانات اختبار تجريبية فقط: ${offer} مقابل ${need}`,
  descriptionEn: `Test data only: ${offer} in exchange for ${need}`,
  haveSummaryAr: offer, haveSummaryEn: offer, needSummaryAr: need, needSummaryEn: need,
  executionMode: 'remote', valueNebu: 1000, isDemoData: true,
  publishConsent: true, ...overrides,
});
let first, second, third, runId, initialProposal;
await check('U01', 'Production bundle and atomic persistent store are ready', async () => {
  const r = await guest('/api/ready');
  assert.equal(r.status, 200); assert.equal(r.data.checks.persistentStore, true); assert.equal(r.data.checks.clientBundle, true);
  const s = await guest('/api/session'); assert.equal(s.data.authenticated, false);
});
await check('U02', 'Guest cannot publish or forge phone/KYC privileges; registration requires explicit consents', async () => {
  assert.equal((await guest('/api/listings', 'POST', listing('bookbinding', 'calligraphy', { accessTier: 'kyc' }))).status, 401);
  assert.equal((await guest('/api/session/register', 'POST', { email: 'fixture@example.invalid', authProvider: 'email' })).status, 400);
  for (const party of parties) assert.equal((await party('/api/demo/switch-state', 'POST', { accessState: 'phone', role: 'individual' })).data.productionPrivilegesGranted, false);
});
await check('U03', 'Server rejects missing publication consent without saving; unprovided location stays unknown', async () => {
  const count = (await a('/api/data')).data.listings.length;
  const bad = await a('/api/listings', 'POST', listing('bookbinding', 'calligraphy', { publishConsent: false }));
  assert.equal(bad.status, 400); assert.equal(bad.data.code, 'EXPLICIT_PUBLISH_CONSENT_REQUIRED');
  assert.equal((await a('/api/data')).data.listings.length, count);
  const saved = await a('/api/listings', 'POST', listing('bookbinding', 'weaving'));
  assert.equal(saved.status, 201); first = saved.data.listing;
  assert.equal(first.governorateAr, ''); assert.equal(first.neighborhoodAr, '');
  assert.equal(first.lat, null); assert.equal(first.lng, null); assert.equal(first.isDemoData, true);
});
await check('U04', 'Engine activation is idempotent and is explicit about rule-based fallback', async () => {
  const one = await a('/api/engine/activate', 'POST', { listingId: first.id });
  assert.equal(one.status, 201); runId = one.data.run.id;
  const twice = await a('/api/engine/activate', 'POST', { listingId: first.id });
  assert.equal(twice.data.run.id, runId); assert.equal(twice.data.alreadyActive, true);
  assert.equal(one.data.run.aiMode, 'deterministic_fallback_provider_unavailable');
  assert.ok(one.data.run.aiErrorNoticeAr);
  assert.equal((await b(`/api/engine/runs/${runId}`)).status, 403);
});
await check('U05', 'A one-way provider is not presented as a complete mutual exchange', async () => {
  second = (await b('/api/listings', 'POST', listing('calligraphy', 'bookbinding'))).data.listing;
  const run = (await a(`/api/engine/runs/${runId}`)).data.run;
  assert.ok(run.proposals.some((p) => p.kind === 'one_way_exchange_lead' && p.sourceListingIds.includes(second.id)));
  assert.ok(!run.proposals.some((p) => p.kind === 'mutual_exchange' && p.sourceListingIds.includes(second.id)));
});
await check('U06', 'A real registered 3-party loop is proposed, with no automatic approval or shipping for remote work', async () => {
  third = (await c('/api/listings', 'POST', listing('weaving', 'calligraphy'))).data.listing;
  const run = (await a(`/api/engine/runs/${runId}`)).data.run;
  initialProposal = run.proposals.find((p) => p.kind === 'proposed_circle' && p.circleLegs?.length === 3 && [first.id, second.id, third.id].every((id) => p.sourceListingIds.includes(id)));
  assert.ok(initialProposal); assert.equal(initialProposal.status, 'proposed_unapproved');
  assert.equal(initialProposal.costBreakdown.estimatedTransportNebu, null);
  assert.equal(initialProposal.containsDemoData, true);
});
await check('U07', 'Source edits require fresh approval and withdrawal invalidates affected circles', async () => {
  const update = await b(`/api/listings/${second.id}`, 'PATCH', { valueNebu: 1200 }); assert.equal(update.status, 200);
  const edited = (await a(`/api/engine/runs/${runId}`)).data.run.proposals.find((p) => p.id === initialProposal.id);
  assert.ok(edited.proposalVersion > initialProposal.proposalVersion); assert.equal(edited.requiresFreshApproval, true);
  assert.equal((await c(`/api/listings/${third.id}/withdraw`, 'POST', {})).status, 200);
  const withdrawn = (await a(`/api/engine/runs/${runId}`)).data.run.proposals.find((p) => p.id === initialProposal.id);
  assert.equal(withdrawn.status, 'unavailable_party');
});
await check('U08', 'A 4-party loop is discovered only after its fourth registered leg exists', async () => {
  const offers = ['woodcarving', 'glassblowing', 'marquetry', 'letterpress'];
  const ids = [];
  let fourRunId;
  for (let i = 0; i < 4; i++) {
    const saved = await parties[i]('/api/listings', 'POST', listing(offers[i], offers[(i + 3) % 4]));
    assert.equal(saved.status, 201); ids.push(saved.data.listing.id);
    if (i === 0) fourRunId = (await a('/api/engine/activate', 'POST', { listingId: ids[0] })).data.run.id;
    if (i === 2) {
      const beforeFourth = (await a(`/api/engine/runs/${fourRunId}`)).data.run;
      assert.ok(!beforeFourth.proposals.some((p) => p.kind === 'proposed_circle' && p.circleLegs?.length === 4));
    }
  }
  const completed = (await a(`/api/engine/runs/${fourRunId}`)).data.run;
  const four = completed.proposals.find((p) => p.kind === 'proposed_circle' && p.circleLegs?.length === 4 && ids.every((id) => p.sourceListingIds.includes(id)));
  assert.ok(four); assert.equal(new Set(four.circleLegs.map((leg) => leg.fromAccountId)).size, 4);
  assert.equal(four.status, 'proposed_unapproved');
});
await check('U09', 'Private search does not publish a listing, and engine controls retain the original record', async () => {
  const before = (await a('/api/data')).data.listings.length;
  const privateRun = await a('/api/engine/search-activate', 'POST', { context: { query: 'specialist harpsichord restoration', door: 'need', track: 'general' } });
  assert.equal(privateRun.status, 201); assert.equal(privateRun.data.run.targetType, 'private_search');
  assert.equal((await a('/api/data')).data.listings.length, before);
  for (const action of ['pause', 'resume', 'finish']) assert.equal((await a(`/api/engine/runs/${runId}/${action}`, 'POST', {})).status, 200);
  assert.ok((await a('/api/data')).data.listings.some((item) => item.id === first.id));
});
await check('U10', 'Market source outage produces no invented range or new publication', async () => {
  const valuation = await requestMarketValuation({
    spec: { purpose: 'have', categoryFamily: 'cars', title: 'JAC S4 2024', brand: 'JAC', model: 'S4', year: 2024, mileageKm: 80000, condition: 'used', pricingUnit: 'unit', userProposedValue: 1000000, isPrivateDraft: true },
    ownerAccountId: 'fixture-market-outage', useTestConnector: true, testScenario: 'outage_503',
  });
  assert.equal(valuation.range, null); assert.equal(valuation.lastSuccessAt, null);
  assert.equal(valuation.isSimulatedTestData, true); assert.equal(valuation.specInput.userProposedValue, 1000000);
});
await check('U11', 'Comparable evidence is explicitly simulated in tests and never changes the owner asking price', async () => {
  const valuation = await requestMarketValuation({
    spec: { purpose: 'need', categoryFamily: 'cars', title: 'JAC S4 2024', brand: 'JAC', model: 'S4', year: 2024, mileageKm: 80000, condition: 'used', pricingUnit: 'unit', userProposedValue: 1000000, isPrivateDraft: true },
    ownerAccountId: 'fixture-market-range', useTestConnector: true,
  });
  assert.equal(valuation.isSimulatedTestData, true); assert.ok(valuation.range);
  assert.ok(valuation.evidence.every((record) => record.sourceUrl && record.fetchedAt));
  assert.equal(valuation.specInput.userProposedValue, 1000000);
});
await check('U12', 'A market quote cannot borrow another advert URL, and a provider abort is reported as timeout', () => {
  const source = 'https://market.example.org/listings/actual-ad';
  assert.equal(resolveExactGroundedMarketSource(source, [source]), source);
  assert.equal(resolveExactGroundedMarketSource('https://market.example.org/listings/another-ad', [source]), null);
  assert.equal(resolveExactGroundedMarketSource(undefined, [source]), null);
  const error = new Error('Operation aborted'); error.name = 'AbortError';
  assert.equal(classifyErrorCategory(error), 'timeout');
});
const report = { executedAt: new Date().toISOString(), mode: 'isolated registered test accounts and simulated market sources', liveAiProviderVerified: false, paidAiCalls: 0, passed: results.filter((r) => r.status === 'passed').length, total: results.length, results };
fs.mkdirSync(path.resolve('tests/prototype'), { recursive: true });
fs.writeFileSync(path.resolve('tests/prototype/results.json'), JSON.stringify(report, null, 2));
console.log(`Prototype integration: ${report.passed}/${report.total} passed.`);
process.exitCode = report.passed === report.total ? 0 : 1;
