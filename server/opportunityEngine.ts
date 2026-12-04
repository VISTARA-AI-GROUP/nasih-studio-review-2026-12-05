import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import {
  getCatalogVersion,
  getEngineRunsStore,
  getEngineUpdatesStore,
  getListingById,
  getPlatformSnapshot,
  getRecoveredStuckRunsOnStartup,
  getValuationsStore,
  persistPlatformState,
} from './database.ts';
import { KHABEER_BASE_URL, validateKhabeerConnection } from './nasih.ts';
import { logSafeServerError } from './security.ts';
import { extractTopicTokens, normalizeArabic } from '../src/utils/opportunityMatcher.ts';
import type {
  DoorType,
  EngineAiMode,
  EngineCircleLeg,
  EngineCostBreakdown,
  EngineProposal,
  EngineProposalKind,
  EngineRegisteredParty,
  EngineRequirementCheck,
  EngineRun,
  EngineRunCounts,
  EngineUpdateNotice,
  ExecutionMode,
  ListingItem,
  PrivateSearchContext,
  TrackType,
} from '../src/types.ts';

// ===== Scrub PII before any optional AI semantic call =====
function scrubPiiText(raw: string): string {
  return raw
    .replace(/\b(?:\+?20|0)?1[0125]\d{8}\b/g, '[PHONE]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[EMAIL]')
    .replace(/\b\d{14}\b/g, '[ID]')
    .trim();
}

// ===== Built-in Bilingual Semantic Concept Groups =====
const SEMANTIC_CONCEPT_GROUPS: string[][] = [
  ['لابتوب', 'حاسب', 'كمبيوتر', 'محمول', 'لاب', 'laptop', 'notebook', 'thinkpad', 'macbook', 'computer'],
  ['شاشه', 'مونيتور', 'monitor', 'display', 'screen'],
  ['سماعه', 'سماعات', 'صوتيات', 'مكبر', 'speaker', 'speakers', 'audio', 'soundbar'],
  ['ثلاجه', 'تلاجه', 'تبريد', 'فريزر', 'fridge', 'refrigerator', 'freezer', 'inverter'],
  ['غساله', 'غسيل', 'washer', 'washing', 'laundry', 'zanussi'],
  ['تكييف', 'مكيف', 'تبريد', 'hvac', 'air conditioner', 'cooling'],
  ['صيانه', 'اصلاح', 'تصليح', 'فني', 'عطل', 'repair', 'maintenance', 'technician', 'fix'],
  ['رياضيات', 'فيزياء', 'دروس', 'تدريس', 'معلم', 'مدرس', 'شرح', 'math', 'physics', 'tutor', 'tutoring', 'lessons', 'teaching'],
  ['انجليزي', 'انجليزيه', 'لغه', 'english', 'language', 'ielts'],
  ['كاميرا', 'تصوير', 'عدسه', 'فوتوغرافيا', 'camera', 'photography', 'lens', 'dslr', 'mirrorless'],
  ['دراجه', 'عجله', 'بسكلته', 'bicycle', 'bike', 'cycling'],
  ['طابعه', 'طباعه', 'برنتر', 'printer', 'printing'],
  ['تصميم', 'جرافيك', 'شعار', 'لوجو', 'هويه', 'design', 'graphic', 'logo', 'branding', 'ui', 'ux'],
  ['برمجه', 'تطوير', 'موقع', 'تطبيق', 'كود', 'programming', 'coding', 'developer', 'web', 'app', 'software'],
  ['تمريض', 'رعايه', 'صحيه', 'كبار', 'nursing', 'care', 'healthcare', 'elderly'],
  ['هندسه', 'معماري', 'تشطيب', 'ديكور', 'معاينه هندسيه', 'architecture', 'architect', 'engineering', 'interior', 'layout'],
  ['رحله', 'توصيل', 'مقعد', 'سياره', 'مشاركه رحله', 'commute', 'ride', 'carpool', 'seat', 'seats'],
  ['كتاب', 'كتب', 'مكتبه', 'روايه', 'مراجع', 'book', 'books', 'library', 'textbook'],
  ['مكتب', 'كرسي', 'اثاث', 'طاوله', 'ترابيزه', 'desk', 'chair', 'furniture', 'table'],
  ['ميكروفون', 'مايك', 'بودكاست', 'تسجيل', 'microphone', 'mic', 'podcast', 'recording'],
  ['قهوه', 'اسبريسو', 'ماكينه قهوه', 'coffee', 'espresso', 'machine'],
  ['ساعه', 'ساعه ذكيه', 'smartwatch', 'watch'],
  ['جيتار', 'عود', 'بيانو', 'موسيقي', 'guitar', 'oud', 'piano', 'music'],
  ['بلايستيشن', 'العاب', 'كونسول', 'playstation', 'ps5', 'xbox', 'gaming', 'console'],
  ['تابلت', 'ايباد', 'tablet', 'ipad'],
  ['موبايل', 'هاتف', 'تليفون', 'جوال', 'phone', 'smartphone', 'iphone', 'samsung'],
];

const NORMALIZED_CONCEPT_MAP: Array<{ id: string; terms: string[] }> = SEMANTIC_CONCEPT_GROUPS.map(
  (group, idx) => ({
    id: `concept_${idx}`,
    terms: group.map((t) => normalizeArabic(t)),
  })
);

function extractConceptIds(text: string): Set<string> {
  const norm = normalizeArabic(text);
  const tokens = extractTopicTokens(text);
  const hits = new Set<string>();
  for (const concept of NORMALIZED_CONCEPT_MAP) {
    const matched = concept.terms.some((term) => {
      if (term.includes(' ')) return norm.includes(term);
      return tokens.some(
        (tok) =>
          tok === term ||
          (term.length >= 4 && tok.includes(term)) ||
          (tok.length >= 4 && term.includes(tok))
      );
    });
    if (matched) hits.add(concept.id);
  }
  return hits;
}

function tokenPairMatches(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length >= 4 && b.startsWith(a)) return true;
  if (b.length >= 4 && a.startsWith(b)) return true;
  if (a.length >= 5 && b.includes(a)) return true;
  if (b.length >= 5 && a.includes(b)) return true;
  return false;
}

// ===== Side Splitting (Have vs Need) =====
export interface ListingSides {
  offerText: string;
  needText: string;
  offerLabelAr: string;
  offerLabelEn: string;
  needLabelAr: string;
  needLabelEn: string;
}

export function extractListingSides(item: ListingItem): ListingSides {
  if (item.door === 'have') {
    const offerAr =
      item.haveSummaryAr?.trim() || `${item.titleAr} ${item.descriptionAr} ${item.categoryAr}`.trim();
    const needAr = item.acceptableReturnAr?.trim() || item.needSummaryAr?.trim() || '';
    return {
      offerText: `${offerAr} ${item.haveSummaryEn || item.titleEn} ${item.descriptionEn}`.trim(),
      needText: `${needAr} ${item.acceptableReturnEn || item.needSummaryEn || ''}`.trim(),
      offerLabelAr: item.haveSummaryAr?.trim() || item.titleAr,
      offerLabelEn: item.haveSummaryEn?.trim() || item.titleEn,
      needLabelAr: item.acceptableReturnAr?.trim() || item.needSummaryAr?.trim() || '',
      needLabelEn: item.acceptableReturnEn?.trim() || item.needSummaryEn?.trim() || '',
    };
  }

  if (item.door === 'need') {
    const needAr =
      item.needSummaryAr?.trim() || `${item.titleAr} ${item.descriptionAr} ${item.categoryAr}`.trim();
    return {
      offerText: '',
      needText: `${needAr} ${item.needSummaryEn || item.titleEn} ${item.descriptionEn}`.trim(),
      offerLabelAr: '',
      offerLabelEn: '',
      needLabelAr: item.needSummaryAr?.trim() || item.titleAr,
      needLabelEn: item.needSummaryEn?.trim() || item.titleEn,
    };
  }

  // door === 'both'
  if (item.haveSummaryAr?.trim() || item.needSummaryAr?.trim()) {
    const offerAr = item.haveSummaryAr?.trim() || item.titleAr;
    const needAr = item.needSummaryAr?.trim() || item.titleAr;
    const offerEn = item.haveSummaryEn?.trim() || offerAr;
    const needEn = item.needSummaryEn?.trim() || needAr;
    return {
      offerText: `${offerAr} ${offerEn}`.trim(),
      needText: `${needAr} ${needEn}`.trim(),
      offerLabelAr: offerAr,
      offerLabelEn: offerEn,
      needLabelAr: needAr,
      needLabelEn: needEn,
    };
  }

  // Smart split for legacy 'both' records
  const splitPatterns = [/\s*↔\s*/, /\s*مقابل\s*/, /\s*ومحتاج\s*/, /\s*أبحث عن\s*/, /\s*for\s+/i, /\s*looking for\s+/i];
  let offerAr = item.titleAr;
  let needAr = item.descriptionAr;
  for (const rx of splitPatterns) {
    const titleParts = item.titleAr.split(rx);
    if (titleParts.length >= 2) {
      offerAr = titleParts[0].replace(/^عندي\s*:?\s*/, '').trim();
      needAr = titleParts.slice(1).join(' ').replace(/^محتاج\s*:?\s*/, '').trim();
      break;
    }
    const descParts = item.descriptionAr.split(rx);
    if (descParts.length >= 2) {
      offerAr = descParts[0].replace(/^عندي\s*:?\s*/, '').trim();
      needAr = descParts.slice(1).join(' ').replace(/^محتاج\s*:?\s*/, '').trim();
      break;
    }
  }
  return {
    offerText: `${offerAr} ${item.titleEn}`.trim(),
    needText: `${needAr} ${item.descriptionEn}`.trim(),
    offerLabelAr: offerAr || item.titleAr,
    offerLabelEn: item.titleEn,
    needLabelAr: needAr || item.titleAr,
    needLabelEn: item.descriptionEn,
  };
}

// ===== Mandatory Requirement Parsing & Deterministic Verification =====
function parseMaxBudgetNebu(reqs: string[]): number | null {
  for (const r of reqs) {
    const norm = normalizeArabic(r.replace(/[,،]/g, ''));
    const m =
      norm.match(
        /(?:حد\s*اقص[ىي]|اقص[ىي]|بحد\s*اقص[ىي]|لا\s*(?:يتجاوز|تتجاوز|يزيد\s*عن|تزيد\s*عن|يتعد[ىي]|تتعد[ىي])|اقل\s*من|ميزانيه|الميزانيه|max|budget|under|<=?)\s*[:\-]?\s*(\d{2,7})/i
      ) ||
      norm.match(/(\d{2,7})\s*(?:نبو|جنيه|ج\.م|nebu|egp)\s*(?:حد\s*اقص[ىي]|كحد\s*اقص[ىي]|اقص[ىي]|max)/i);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0) return val;
    }
  }
  return null;
}

function parseRequiredGovernorate(reqs: string[]): string | null {
  const govs = ['القاهرة', 'الجيزة', 'الإسكندرية', 'الاسكندرية', 'الدقهلية', 'الشرقية', 'القليوبية', 'cairo', 'giza', 'alexandria'];
  for (const r of reqs) {
    const norm = normalizeArabic(r);
    if (/فقط|داخل|only|in\b/.test(norm)) {
      for (const g of govs) {
        if (norm.includes(normalizeArabic(g))) return g;
      }
    }
  }
  return null;
}

function parseRequiresOnlineOnly(reqs: string[]): boolean {
  return reqs.some((r) => /أونلاين\s*فقط|اونلاين\s*فقط|عن\s*بعد\s*فقط|remote\s*only|online\s*only/i.test(r));
}

function parseRequiresNoDefects(reqs: string[]): boolean {
  return reqs.some((r) => /بدون\s*عيوب|سليم\s*تماما|no\s*defects|defect[\s-]*free/i.test(r));
}

function estimateTransportCostIfApplicable(a: ListingItem, b: ListingItem): {
  estimatedTransportNebu: number | null;
  sourceAr: string;
  sourceEn: string;
} {
  const modeA = a.executionMode ?? 'hybrid';
  const modeB = b.executionMode ?? 'hybrid';
  const isRemoteOrService =
    modeA === 'remote' ||
    modeB === 'remote' ||
    (!a.requiresShipping && !b.requiresShipping && a.track !== 'goods' && b.track !== 'goods');

  if (isRemoteOrService) {
    return {
      estimatedTransportNebu: null,
      sourceAr: 'لا يتطلب شحناً (خدمة / أونلاين / تنفيذ مباشر بدون نقل سلعة).',
      sourceEn: 'No shipping required (service / remote / direct non-shipped execution).',
    };
  }

  if (modeA === 'in_person' && modeB === 'in_person' && !a.requiresShipping && !b.requiresShipping) {
    return {
      estimatedTransportNebu: null,
      sourceAr: 'تسليم حضوري مباشر بدون تكلفة شحن مفروضة.',
      sourceEn: 'Direct in-person handover with no shipping fee imposed.',
    };
  }

  const sameGov = normalizeArabic(a.governorateAr) === normalizeArabic(b.governorateAr);
  const est = sameGov ? 65 : 140;
  return {
    estimatedTransportNebu: est,
    sourceAr: sameGov
      ? 'تقدير نقل مبدئي داخل نفس المحافظة للسلع المادية (قابل للتأكيد لاحقاً عبر وبوتي).'
      : 'تقدير نقل مبدئي بين محافظتين للسلع المادية (قابل للتأكيد لاحقاً عبر وبوتي).',
    sourceEn: sameGov
      ? 'Preliminary intra-governorate transport estimate for physical goods (confirmed later via Waboti).'
      : 'Preliminary inter-governorate transport estimate for physical goods (confirmed later via Waboti).',
  };
}

// ===== Engine Telemetry, Semantic Cache, Overlap Guards & Concurrency Limits =====
export interface EngineRuntimeMetrics {
  aiProviderCallsTotal: number;
  aiProviderSuccessTotal: number;
  aiProviderFailTotal: number;
  aiCacheHitsTotal: number;
  aiAbortedTimeoutsTotal: number;
  lastAiLatencyMs: number | null;
  lastAiProviderUsed: string | null;
  lastAiModelUsed: string | null;
  monitorTicksTotal: number;
  monitorEvaluatedRunsTotal: number;
  monitorSkippedUnchangedTotal: number;
  overlapGuardCoalescedTotal: number;
  catalogVersion: number;
  recoveredStuckRunsOnStartup: number;
  activeRunsCount: number;
  maxCirclePartiesSupported: number;
  aiTotalDeadlineMs: number;
}

const AI_TOTAL_DEADLINE_MS = 34_000;
const SEMANTIC_CACHE_TTL_MS = 15 * 60 * 1000;
const SEMANTIC_CACHE_MAX_ENTRIES = 200;
const MAX_CONCURRENT_EVALUATIONS = 2;
let geminiEngineCooldownUntil = 0;

const engineMetrics = {
  aiProviderCallsTotal: 0,
  aiProviderSuccessTotal: 0,
  aiProviderFailTotal: 0,
  aiCacheHitsTotal: 0,
  aiAbortedTimeoutsTotal: 0,
  lastAiLatencyMs: null as number | null,
  lastAiProviderUsed: null as string | null,
  lastAiModelUsed: null as string | null,
  monitorTicksTotal: 0,
  monitorEvaluatedRunsTotal: 0,
  monitorSkippedUnchangedTotal: 0,
  overlapGuardCoalescedTotal: 0,
};

interface CachedSemanticEntry {
  expiresAt: number;
  result: SemanticAnalysisResult;
}

const semanticAnalysisCache = new Map<string, CachedSemanticEntry>();
const runLastCatalogVersion = new Map<string, number>();
const inFlightRunEvaluations = new Map<string, Promise<EngineRun>>();
const pendingReevalFlags = new Map<string, { simulateAiFailure?: boolean; triggerReason?: string }>();
let activeConcurrentEvaluations = 0;
const evaluationWaitQueue: Array<() => void> = [];

let cachedKhabeerPrimaryModel: { model: string; expiresAt: number } | null = null;

async function acquireEvaluationSlot(): Promise<void> {
  if (activeConcurrentEvaluations < MAX_CONCURRENT_EVALUATIONS) {
    activeConcurrentEvaluations += 1;
    return;
  }
  await new Promise<void>((resolve) => {
    evaluationWaitQueue.push(() => {
      activeConcurrentEvaluations += 1;
      resolve();
    });
  });
}

function releaseEvaluationSlot(): void {
  activeConcurrentEvaluations = Math.max(0, activeConcurrentEvaluations - 1);
  const next = evaluationWaitQueue.shift();
  if (next) next();
}

export function getEngineMetrics(): EngineRuntimeMetrics {
  const activeRunsCount = getEngineRunsStore().filter(
    (r) => r.status === 'active' || r.status === 'awaiting_match' || r.status === 'matched'
  ).length;
  return {
    ...engineMetrics,
    catalogVersion: getCatalogVersion(),
    recoveredStuckRunsOnStartup: getRecoveredStuckRunsOnStartup(),
    activeRunsCount,
    maxCirclePartiesSupported: 4,
    aiTotalDeadlineMs: AI_TOTAL_DEADLINE_MS,
  };
}

// ===== AI Semantic Link Analyzer (Real AbortController Cancellation + Cache + Honest Fallback) =====
interface SemanticLink {
  fromId: string;
  toId: string;
  rationaleAr: string;
  rationaleEn: string;
}

interface SemanticAnalysisResult {
  aiMode: EngineAiMode;
  providerUsed: string | null;
  modelUsed: string | null;
  links: SemanticLink[];
  errorNoticeAr?: string;
  errorNoticeEn?: string;
  latencyMs?: number;
  cacheHit?: boolean;
}

async function runAiSemanticAnalysis(params: {
  focusSummary: {
    id: string;
    door: DoorType;
    offerText: string;
    needText: string;
    executionMode: ExecutionMode;
    governorate: string;
    version?: number;
  };
  candidates: Array<{
    id: string;
    door: DoorType;
    offerText: string;
    needText: string;
    executionMode: ExecutionMode;
    governorate: string;
    version?: number;
  }>;
  simulateAiFailure?: boolean;
  bypassCache?: boolean;
}): Promise<SemanticAnalysisResult> {
  const fallbackUnavailable = (reasonAr: string, reasonEn: string): SemanticAnalysisResult => ({
    aiMode: 'deterministic_fallback_provider_unavailable',
    providerUsed: null,
    modelUsed: null,
    links: [],
    errorNoticeAr: reasonAr,
    errorNoticeEn: reasonEn,
  });

  if (params.simulateAiFailure || process.env.ENGINE_SIMULATE_AI_FAILURE === '1') {
    return fallbackUnavailable(
      'مزود الذكاء الاصطناعي غير متاح حالياً — النتائج المعروضة تعتمد على المطابقة الأساسية بالقواعد المحلية فقط ولا تُعد تشغيلاً ناجحاً للمزود الذكي.',
      'AI semantic provider is currently unavailable — results below use basic local rule-based matching only and are not an AI provider run.'
    );
  }

  const khabeerKey = process.env.KHABEER_API_KEY?.trim() || '';
  const geminiKey = process.env.GEMINI_API_KEY?.trim() || '';

  // Honest reporting: when there are zero candidates to compare, no AI call is made -> deterministic_only
  if (params.candidates.length === 0) {
    return {
      aiMode: 'deterministic_only',
      providerUsed: null,
      modelUsed: null,
      links: [],
    };
  }

  if (!khabeerKey && !geminiKey) {
    return fallbackUnavailable(
      'مفاتيح مزود الذكاء الاصطناعي غير مهيأة على الخادم — النتائج من المطابقة الأساسية بالقواعد المحلية فقط.',
      'No AI provider API key is configured on the server — results come from local rule-based matching only.'
    );
  }

  const compactNodes = [params.focusSummary, ...params.candidates.slice(0, 14)].map((n) => ({
    id: n.id,
    door: n.door,
    offers: scrubPiiText(n.offerText).slice(0, 120),
    needs: scrubPiiText(n.needText).slice(0, 120),
  }));

  const cacheSignature = crypto
    .createHash('sha1')
    .update(
      JSON.stringify(
        [params.focusSummary, ...params.candidates.slice(0, 14)].map((n) => ({
          id: n.id,
          v: n.version ?? 1,
          o: scrubPiiText(n.offerText).slice(0, 120),
          n: scrubPiiText(n.needText).slice(0, 120),
        }))
      )
    )
    .digest('hex');

  if (!params.bypassCache) {
    const cached = semanticAnalysisCache.get(cacheSignature);
    if (cached && cached.expiresAt > Date.now()) {
      engineMetrics.aiCacheHitsTotal += 1;
      return { ...cached.result, cacheHit: true };
    }
  }

  const prompt = `Analyze these anonymized platform listings (Arabic/English) and identify ONLY genuine semantic supply-to-demand links where node A's "offers" satisfies node B's "needs" (handling synonyms, dialects, and Arabic/English equivalence).
STRICT RULES:
- Use ONLY IDs from the provided list. Never invent IDs.
- A link fromId -> toId requires fromId.offers to be non-empty and semantically satisfy toId.needs in the SAME specialty/domain.
- Do NOT link unrelated items just because they share generic words or city names.
- Return JSON object ONLY: {"links":[{"fromId":"...","toId":"...","rationaleAr":"...","rationaleEn":"..."}]}

NODES:
${JSON.stringify(compactNodes)}`;

  const systemInstruction =
    'You are a strict semantic matching analyzer for an exchange & opportunity engine. Return valid JSON only. Never fabricate IDs.';

  const attemptProvider = async (
    provider: 'khabeer' | 'gemini',
    model: string,
    timeoutMs: number
  ): Promise<{ links: SemanticLink[]; provider: string; model: string; latencyMs: number }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    const startedAt = Date.now();
    engineMetrics.aiProviderCallsTotal += 1;

    const ai =
      provider === 'khabeer'
        ? new GoogleGenAI({
            apiKey: khabeerKey,
            apiVersion: 'v1beta',
            httpOptions: {
              baseUrl: KHABEER_BASE_URL,
              timeout: timeoutMs,
              headers: {
                'x-goog-api-key': khabeerKey,
                'User-Agent': 'aistudio-build',
              },
            },
          })
        : new GoogleGenAI({
            apiKey: geminiKey,
            httpOptions: {
              timeout: timeoutMs,
              headers: { 'User-Agent': 'aistudio-build' },
            },
          });

    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config:
          provider === 'khabeer'
            ? { systemInstruction, abortSignal: controller.signal }
            : {
                systemInstruction,
                abortSignal: controller.signal,
                responseMimeType: 'application/json',
              },
      });

      const latencyMs = Date.now() - startedAt;
      const textOutput = response.text ?? '';
      const cleaned = textOutput
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '');
      const firstBrace = cleaned.indexOf('{');
      const lastBrace = cleaned.lastIndexOf('}');
      const jsonSlice =
        firstBrace !== -1 && lastBrace > firstBrace
          ? cleaned.slice(firstBrace, lastBrace + 1)
          : '{"links":[]}';
      const parsed = JSON.parse(jsonSlice) as { links?: unknown[] };
      const validIds = new Set(compactNodes.map((n) => n.id));
      const links: SemanticLink[] = [];
      if (Array.isArray(parsed.links)) {
        for (const item of parsed.links) {
          if (!item || typeof item !== 'object') continue;
          const l = item as Record<string, unknown>;
          const fromId = typeof l.fromId === 'string' ? l.fromId.trim() : '';
          const toId = typeof l.toId === 'string' ? l.toId.trim() : '';
          if (!fromId || !toId || fromId === toId || !validIds.has(fromId) || !validIds.has(toId)) {
            continue;
          }
          links.push({
            fromId,
            toId,
            rationaleAr:
              typeof l.rationaleAr === 'string' && l.rationaleAr.trim()
                ? l.rationaleAr.trim().slice(0, 160)
                : 'فهم دلالي متوافق بين العرض والاحتياج',
            rationaleEn:
              typeof l.rationaleEn === 'string' && l.rationaleEn.trim()
                ? l.rationaleEn.trim().slice(0, 160)
                : 'Semantic compatibility between offering and need',
          });
        }
      }
      engineMetrics.aiProviderSuccessTotal += 1;
      engineMetrics.lastAiLatencyMs = latencyMs;
      engineMetrics.lastAiProviderUsed = provider;
      engineMetrics.lastAiModelUsed = model;
      return { links, provider, model, latencyMs };
    } catch (err) {
      engineMetrics.aiProviderFailTotal += 1;
      if (controller.signal.aborted) {
        engineMetrics.aiAbortedTimeoutsTotal += 1;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  // Measured total server deadline (34s) calibrated to live Khabeer latency with real AbortController cancellation on timeout
  const totalDeadlineAt = Date.now() + AI_TOTAL_DEADLINE_MS;
  const remainingMs = () => Math.max(0, totalDeadlineAt - Date.now());

  if (khabeerKey && remainingMs() >= 4_000) {
    let khabeerModels = ['gemini-3-flash', 'gemini-3.8-flash'];
    if (cachedKhabeerPrimaryModel && cachedKhabeerPrimaryModel.expiresAt > Date.now()) {
      khabeerModels = [cachedKhabeerPrimaryModel.model, ...khabeerModels.filter((m) => m !== cachedKhabeerPrimaryModel!.model)];
    } else {
      try {
        const validation = await validateKhabeerConnection(Math.min(2_500, remainingMs()));
        if (validation.connected && validation.capabilities.chatModels.length > 0) {
          khabeerModels = validation.capabilities.chatModels.slice(0, 2);
          cachedKhabeerPrimaryModel = {
            model: khabeerModels[0],
            expiresAt: Date.now() + 10 * 60 * 1000,
          };
        }
      } catch {
        // Proceed with verified fast default models directly
      }
    }

    for (let idx = 0; idx < khabeerModels.length; idx += 1) {
      const modelName = khabeerModels[idx];
      if (remainingMs() < 4_000) break;
      const attemptBudget = idx === 0 ? Math.min(20_000, remainingMs()) : Math.min(12_000, remainingMs());
      try {
        const res = await attemptProvider('khabeer', modelName, attemptBudget);
        const okRes: SemanticAnalysisResult = {
          aiMode: 'ai_semantic_and_verified',
          providerUsed: res.provider,
          modelUsed: res.model,
          links: res.links,
          latencyMs: res.latencyMs,
          cacheHit: false,
        };
        if (semanticAnalysisCache.size >= SEMANTIC_CACHE_MAX_ENTRIES) {
          const oldestKey = semanticAnalysisCache.keys().next().value;
          if (oldestKey) semanticAnalysisCache.delete(oldestKey);
        }
        semanticAnalysisCache.set(cacheSignature, {
          expiresAt: Date.now() + SEMANTIC_CACHE_TTL_MS,
          result: okRes,
        });
        return okRes;
      } catch (modelErr) {
        logSafeServerError(
          'warn',
          { route: 'opportunityEngine', operation: `semantic_khabeer_${modelName}` },
          modelErr
        );
      }
    }
  }

  if (geminiKey && remainingMs() >= 4_000 && Date.now() >= geminiEngineCooldownUntil) {
    for (const geminiModel of ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']) {
      if (remainingMs() < 4_000 || Date.now() < geminiEngineCooldownUntil) break;
      try {
        const res = await attemptProvider('gemini', geminiModel, Math.min(8_000, remainingMs()));
        const okRes: SemanticAnalysisResult = {
          aiMode: 'ai_semantic_and_verified',
          providerUsed: res.provider,
          modelUsed: res.model,
          links: res.links,
          latencyMs: res.latencyMs,
          cacheHit: false,
        };
        if (semanticAnalysisCache.size >= SEMANTIC_CACHE_MAX_ENTRIES) {
          const oldestKey = semanticAnalysisCache.keys().next().value;
          if (oldestKey) semanticAnalysisCache.delete(oldestKey);
        }
        semanticAnalysisCache.set(cacheSignature, {
          expiresAt: Date.now() + SEMANTIC_CACHE_TTL_MS,
          result: okRes,
        });
        return okRes;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/429|quota|RESOURCE_EXHAUSTED/i.test(msg)) {
          geminiEngineCooldownUntil = Date.now() + 15 * 60 * 1000;
        }
        logSafeServerError(
          'warn',
          { route: 'opportunityEngine', operation: `semantic_gemini_${geminiModel}` },
          err
        );
      }
    }
  }

  return fallbackUnavailable(
    'تعذر الاتصال بمزود الذكاء الاصطناعي أو نفدت حصته المؤقتة — تم عرض نتائج المطابقة الأساسية بالقواعد المحلية فقط مع التحقق المنطقي.',
    'AI provider is unreachable or quota-limited — showing basic local rule-based matches with deterministic verification only.'
  );
}

// ===== Deterministic Directional Compatibility Verification (Supplier -> Requester) =====
interface DirectionalEvaluation {
  topicalMatch: boolean;
  satisfiedAllMandatory: boolean;
  aiAssisted: boolean;
  reasonAr: string;
  reasonEn: string;
  matchedConditions: EngineRequirementCheck[];
  missingOrFailedConditions: EngineRequirementCheck[];
  missingDataNotesAr: string[];
  missingDataNotesEn: string[];
}

// Generic non-domain filler tokens that MUST NEVER cause a match on their own
const GENERIC_NON_DOMAIN_TOKENS = new Set(
  [
    'عرض', 'طلب', 'خدمه', 'خدمات', 'متاح', 'جديد', 'جديده', 'مستعمل', 'مستعمله', 'ممتاز', 'ممتازه',
    'حاله', 'جيده', 'سعر', 'مناسب', 'جدا', 'فوري', 'سريع', 'شخصي', 'منزلي', 'خاص', 'عام',
    'القاهره', 'الجيزه', 'الاسكندريه', 'المعادي', 'التجمع', 'مدينه', 'نصر', 'مصر', 'ساعه', 'اسبوعيا', 'يوميا',
    'offer', 'need', 'needed', 'service', 'services', 'available', 'good', 'great', 'excellent', 'condition',
    'price', 'cairo', 'giza', 'alexandria', 'egypt', 'weekly', 'daily', 'fast', 'quick', 'item', 'used', 'new',
  ].map((w) => normalizeArabic(w))
);

function detectTimeSlotRestriction(text: string): 'morning_only' | 'evening_only' | 'weekend_only' | 'weekday_only' | null {
  const norm = normalizeArabic(text);
  if (/صباحا\s*فقط|الصباح\s*فقط|morning\s*only/.test(norm)) return 'morning_only';
  if (/مساء\s*فقط|مساءا\s*فقط|المساء\s*فقط|evening\s*only/.test(norm)) return 'evening_only';
  if (/(?:الجمعه|السبت|الويك\s*اند|عطله\s*نهايه\s*الاسبوع)\s*فقط|weekend\s*only/.test(norm)) return 'weekend_only';
  if (/(?:الاحد\s*(?:الى|الي|-|–)\s*الخميس|ايام\s*العمل)\s*فقط|weekday\s*only/.test(norm)) return 'weekday_only';
  return null;
}

function detectAvailableTimeSlot(text: string): 'morning' | 'evening' | 'weekend' | 'weekday' | 'flexible' {
  const norm = normalizeArabic(text);
  if (!norm || /مرن|flexible|طوال\s*اليوم|يوميا|daily/.test(norm)) return 'flexible';
  const hasMorning = /صباح|ص\b|am\b|morning/.test(norm);
  const hasEvening = /مساء|م\b|pm\b|evening/.test(norm);
  if (hasMorning && !hasEvening) return 'morning';
  if (hasEvening && !hasMorning) return 'evening';
  const hasWeekend = /الجمعه|السبت|عطله|weekend/.test(norm);
  const hasWeekday = /الاحد|الاثنين|الثلاثاء|الاربعاء|الخميس|weekday/.test(norm);
  if (hasWeekend && !hasWeekday) return 'weekend';
  if (hasWeekday && !hasWeekend) return 'weekday';
  return 'flexible';
}

function parseRequiredQuantity(requester: ListingItem, reqMandatory: string[]): number {
  const explicit = typeof requester.quantity === 'number' && requester.quantity > 1 ? requester.quantity : 1;
  for (const r of reqMandatory) {
    const norm = normalizeArabic(r);
    const m = norm.match(/(?:كميه|عدد|مطلوب|اقل\s*شيء|على\s*الاقل|min\s*qty|quantity|seats?)\s*[:\-]?\s*(\d{1,3})/i)
      || norm.match(/(\d{1,3})\s*(?:قطع|وحدات|مقاعد|اجهزه|ساعات|units|pieces|seats)/i);
    if (m) {
      const q = Number(m[1]);
      if (Number.isFinite(q) && q > explicit) return q;
    }
  }
  return explicit;
}

function evaluateDirectionalEdge(
  supplier: ListingItem,
  requester: ListingItem,
  aiLinkMap: Map<string, SemanticLink>
): DirectionalEvaluation {
  const sSides = extractListingSides(supplier);
  const rSides = extractListingSides(requester);
  const emptyFail: DirectionalEvaluation = {
    topicalMatch: false,
    satisfiedAllMandatory: false,
    aiAssisted: false,
    reasonAr: '',
    reasonEn: '',
    matchedConditions: [],
    missingOrFailedConditions: [],
    missingDataNotesAr: [],
    missingDataNotesEn: [],
  };

  if (!sSides.offerText.trim() || !rSides.needText.trim()) return emptyFail;
  if (supplier.availabilityStatus !== 'available' || requester.availabilityStatus !== 'available') {
    return emptyFail;
  }

  const aiKey = `${supplier.id}->${requester.id}`;
  const aiLink = aiLinkMap.get(aiKey);

  const sTokens = extractTopicTokens(sSides.offerText).filter((t) => !GENERIC_NON_DOMAIN_TOKENS.has(t));
  const rTokens = extractTopicTokens(rSides.needText).filter((t) => !GENERIC_NON_DOMAIN_TOKENS.has(t));
  const sharedTokens: string[] = [];
  for (const rt of rTokens) {
    if (sTokens.some((st) => tokenPairMatches(st, rt))) {
      if (!sharedTokens.includes(rt)) sharedTokens.push(rt);
    }
  }

  const sConcepts = extractConceptIds(sSides.offerText);
  const rConcepts = extractConceptIds(rSides.needText);
  const sharedConcepts = [...rConcepts].filter((c) => sConcepts.has(c));

  // Require real domain evidence (AI semantic link, concept group alignment, >=2 specific domain tokens, or a distinct >=5-char domain token)
  const topicalMatch =
    Boolean(aiLink) ||
    sharedConcepts.length > 0 ||
    sharedTokens.length >= 2 ||
    (sharedTokens.length === 1 && sharedTokens[0].length >= 5);

  if (!topicalMatch) return emptyFail;

  const matchedConditions: EngineRequirementCheck[] = [];
  const missingOrFailedConditions: EngineRequirementCheck[] = [];
  const missingDataNotesAr: string[] = [];
  const missingDataNotesEn: string[] = [];

  matchedConditions.push({
    labelAr: 'توافق العرض مع الاحتياج والتخصص',
    labelEn: 'Supply-to-demand & specialty alignment',
    kind: 'mandatory',
    satisfied: true,
    detailAr: aiLink
      ? `${aiLink.rationaleAr} (استناداً إلى السجلين ${supplier.id} ← ${requester.id})`
      : `تطابق موثق بين عرض «${sSides.offerLabelAr.slice(0, 48)}» واحتياج «${rSides.needLabelAr.slice(0, 48)}»`,
    detailEn: aiLink
      ? `${aiLink.rationaleEn} (grounded in ${supplier.id} → ${requester.id})`
      : `Verified match between offering "${sSides.offerLabelEn.slice(0, 48)}" and need "${rSides.needLabelEn.slice(0, 48)}"`,
  });

  // Check mandatory requirements declared on requester
  const reqMandatory = [
    ...(requester.mandatoryRequirementsAr ?? []),
    ...(requester.mandatoryRequirementsEn ?? []),
  ];

  // 1) Budget cap check
  const maxBudget = parseMaxBudgetNebu(reqMandatory);
  if (maxBudget !== null) {
    if (supplier.valueNebu === null) {
      missingDataNotesAr.push('القيمة التقديرية للعرض غير محددة بعد، بينما يوجد حد أقصى إلزامي للميزانية.');
      missingDataNotesEn.push('Offer value is not specified yet while a mandatory budget cap applies.');
      missingOrFailedConditions.push({
        labelAr: `الحد الأقصى للقيمة (${maxBudget.toLocaleString()} نبو)`,
        labelEn: `Maximum value (${maxBudget.toLocaleString()} Nebu)`,
        kind: 'mandatory',
        satisfied: false,
        detailAr: `لم يذكر صاحب العرض (${supplier.ownerNameAr}) قيمة تقديرية؛ يلزم تحديد القيمة أو موافقة صاحب الشرط (${requester.ownerNameAr}).`,
        detailEn: `Supplier (${supplier.ownerNameEn}) did not specify an estimated value; requires value disclosure or approval of ${requester.ownerNameEn}.`,
      });
    } else if (supplier.valueNebu <= maxBudget) {
      matchedConditions.push({
        labelAr: `الحد الأقصى للقيمة (${maxBudget.toLocaleString()} نبو)`,
        labelEn: `Maximum value (${maxBudget.toLocaleString()} Nebu)`,
        kind: 'mandatory',
        satisfied: true,
        detailAr: `قيمة العرض (${supplier.valueNebu.toLocaleString()} نبو) ضمن الحد المطلوب.`,
        detailEn: `Offer value (${supplier.valueNebu.toLocaleString()} Nebu) is within the cap.`,
      });
    } else {
      missingOrFailedConditions.push({
        labelAr: `الحد الأقصى للقيمة (${maxBudget.toLocaleString()} نبو)`,
        labelEn: `Maximum value (${maxBudget.toLocaleString()} Nebu)`,
        kind: 'mandatory',
        satisfied: false,
        detailAr: `قيمة العرض (${supplier.valueNebu.toLocaleString()} نبو) تتجاوز الحد الإلزامي (${maxBudget.toLocaleString()} نبو) — يتطلب تعديل الشرط بموافقة صاحبه (${requester.ownerNameAr}) أو تعديل السعر بموافقة (${supplier.ownerNameAr}).`,
        detailEn: `Offer value (${supplier.valueNebu.toLocaleString()} Nebu) exceeds mandatory cap (${maxBudget.toLocaleString()} Nebu) — requires explicit approval from ${requester.ownerNameEn} to raise budget or ${supplier.ownerNameEn} to adjust price.`,
      });
    }
  }

  // 2) Online/remote-only mandatory check
  const requiresOnlineOnly =
    parseRequiresOnlineOnly(reqMandatory) || requester.executionMode === 'remote';
  const supplierMode = supplier.executionMode ?? 'hybrid';
  if (requiresOnlineOnly) {
    if (supplierMode === 'remote' || supplierMode === 'hybrid') {
      matchedConditions.push({
        labelAr: 'إمكانية التنفيذ أونلاين / عن بُعد',
        labelEn: 'Remote / online execution compatibility',
        kind: 'mandatory',
        satisfied: true,
        detailAr: 'العرض يدعم التنفيذ أونلاين بدون شحن.',
        detailEn: 'Offering supports remote execution without shipping.',
      });
    } else {
      missingOrFailedConditions.push({
        labelAr: 'إمكانية التنفيذ أونلاين / عن بُعد',
        labelEn: 'Remote / online execution compatibility',
        kind: 'mandatory',
        satisfied: false,
        detailAr: `طريقة تنفيذ العرض (${supplierMode}) لا تطابق شرط الأونلاين — يتطلب موافقة صاحب الشرط (${requester.ownerNameAr}) على التعديل.`,
        detailEn: `Offer execution mode (${supplierMode}) does not match remote-only requirement — requires ${requester.ownerNameEn}'s approval to adjust.`,
      });
    }
  }

  // 3) Mandatory governorate check
  const reqGov = parseRequiredGovernorate(reqMandatory);
  if (reqGov) {
    const matchesGov =
      normalizeArabic(supplier.governorateAr).includes(normalizeArabic(reqGov)) ||
      normalizeArabic(supplier.governorateEn).includes(normalizeArabic(reqGov));
    if (matchesGov) {
      matchedConditions.push({
        labelAr: `النطاق الجغرافي (${reqGov})`,
        labelEn: `Location scope (${reqGov})`,
        kind: 'mandatory',
        satisfied: true,
        detailAr: `العرض داخل ${supplier.governorateAr}.`,
        detailEn: `Offering is located in ${supplier.governorateEn}.`,
      });
    } else {
      missingOrFailedConditions.push({
        labelAr: `النطاق الجغرافي (${reqGov})`,
        labelEn: `Location scope (${reqGov})`,
        kind: 'mandatory',
        satisfied: false,
        detailAr: `العرض في ${supplier.governorateAr} وليس ضمن ${reqGov} — يتطلب موافقة (${requester.ownerNameAr}) لتعديل شرط المكان.`,
        detailEn: `Offering is in ${supplier.governorateEn}, outside ${reqGov} — requires ${requester.ownerNameEn}'s explicit approval to relax location.`,
      });
    }
  } else if (supplierMode !== 'remote' && (requester.executionMode ?? 'hybrid') !== 'remote') {
    const sameGov =
      normalizeArabic(supplier.governorateAr) === normalizeArabic(requester.governorateAr);
    matchedConditions.push({
      labelAr: 'القرب الجغرافي',
      labelEn: 'Geographic proximity',
      kind: 'preference',
      satisfied: sameGov,
      detailAr: sameGov
        ? `الطرفان في نفس المحافظة (${supplier.governorateAr}).`
        : `الطرف الآخر في ${supplier.governorateAr} مقابل ${requester.governorateAr}.`,
      detailEn: sameGov
        ? `Both parties are in ${supplier.governorateEn}.`
        : `Counterparty is in ${supplier.governorateEn} vs ${requester.governorateEn}.`,
    });
  }

  // 4) Mandatory Time-Window Compatibility check
  const reqTimeRestriction = detectTimeSlotRestriction(
    `${requester.timeWindowAr ?? ''} ${requester.timeWindowEn ?? ''} ${reqMandatory.join(' ')}`
  );
  if (reqTimeRestriction) {
    const supplierSlot = detectAvailableTimeSlot(`${supplier.timeWindowAr ?? ''} ${supplier.timeWindowEn ?? ''}`);
    const conflict =
      (reqTimeRestriction === 'morning_only' && supplierSlot === 'evening') ||
      (reqTimeRestriction === 'evening_only' && supplierSlot === 'morning') ||
      (reqTimeRestriction === 'weekend_only' && supplierSlot === 'weekday') ||
      (reqTimeRestriction === 'weekday_only' && supplierSlot === 'weekend');
    if (conflict) {
      missingOrFailedConditions.push({
        labelAr: 'توافق الموعد والوقت',
        labelEn: 'Time-window compatibility',
        kind: 'mandatory',
        satisfied: false,
        detailAr: `موعد العرض (${supplier.timeWindowAr || 'غير محدد'}) يتعارض مع شرط وقت الاحتياج (${requester.timeWindowAr || reqMandatory.join('، ')}) — يتطلب موافقة (${requester.ownerNameAr}) أو (${supplier.ownerNameAr}) على تعديل الموعد.`,
        detailEn: `Offer schedule (${supplier.timeWindowEn || 'unspecified'}) conflicts with mandatory schedule (${requester.timeWindowEn || reqMandatory.join(', ')}) — requires owner approval to adjust.`,
      });
    } else {
      matchedConditions.push({
        labelAr: 'توافق الموعد والوقت',
        labelEn: 'Time-window compatibility',
        kind: 'mandatory',
        satisfied: true,
        detailAr: `موعد العرض (${supplier.timeWindowAr || 'مرن'}) متوافق مع الوقت المطلوب.`,
        detailEn: `Offer schedule (${supplier.timeWindowEn || 'flexible'}) is compatible.`,
      });
    }
  }

  // 5) Quantity / Capacity check
  const requiredQty = parseRequiredQuantity(requester, reqMandatory);
  const availableQty = typeof supplier.quantity === 'number' && supplier.quantity >= 1 ? supplier.quantity : 1;
  if (requiredQty > 1) {
    if (availableQty >= requiredQty) {
      matchedConditions.push({
        labelAr: `توافر الكمية (${requiredQty})`,
        labelEn: `Quantity availability (${requiredQty})`,
        kind: 'mandatory',
        satisfied: true,
        detailAr: `الكمية المتاحة (${availableQty}) تغطي المطلوب (${requiredQty}).`,
        detailEn: `Available quantity (${availableQty}) covers required quantity (${requiredQty}).`,
      });
    } else {
      missingOrFailedConditions.push({
        labelAr: `توافر الكمية (${requiredQty})`,
        labelEn: `Quantity availability (${requiredQty})`,
        kind: 'mandatory',
        satisfied: false,
        detailAr: `الكمية المتاحة لدى (${supplier.ownerNameAr}) هي ${availableQty} فقط بينما المطلوب ${requiredQty} — يتطلب موافقة (${requester.ownerNameAr}) على قبول كمية جزئية.`,
        detailEn: `${supplier.ownerNameEn} offers quantity ${availableQty}, below required ${requiredQty} — requires ${requester.ownerNameEn}'s approval for partial quantity.`,
      });
    }
  }

  // 6) Defect-free mandatory check
  if (parseRequiresNoDefects(reqMandatory)) {
    const hasDefect = Boolean(
      supplier.conditionNoteAr && /مكسور|عطل|خدش|عيب|broken|cracked|defect/i.test(supplier.conditionNoteAr)
    );
    if (hasDefect) {
      missingOrFailedConditions.push({
        labelAr: 'شرط الحالة بدون عيوب',
        labelEn: 'Defect-free condition requirement',
        kind: 'mandatory',
        satisfied: false,
        detailAr: `ملاحظة الحالة الموثقة: ${supplier.conditionNoteAr} — يتطلب موافقة (${requester.ownerNameAr}) لقبول الحالة المعلنة.`,
        detailEn: `Stated condition note: ${supplier.conditionNoteEn || supplier.conditionNoteAr} — requires ${requester.ownerNameEn}'s approval to accept stated condition.`,
      });
    } else {
      matchedConditions.push({
        labelAr: 'شرط الحالة بدون عيوب',
        labelEn: 'Defect-free condition requirement',
        kind: 'mandatory',
        satisfied: true,
        detailAr: 'لم تُذكر عيوب مؤثرة في وصف الحالة.',
        detailEn: 'No blocking defects reported in listing condition.',
      });
    }
  }

  if (supplier.valueNebu === null) {
    missingDataNotesAr.push('لم يحدد صاحب العرض قيمة تقديرية بالنبو بعد (تظل التكلفة مجهولة حتى الاتفاق عند المراجعة).');
    missingDataNotesEn.push('Supplier has not set an estimated Nebu value yet (cost remains unknown until agreed during review).');
  }

  const satisfiedAllMandatory = missingOrFailedConditions.every((c) => c.kind !== 'mandatory');

  return {
    topicalMatch: true,
    satisfiedAllMandatory,
    aiAssisted: Boolean(aiLink),
    reasonAr: aiLink
      ? aiLink.rationaleAr
      : `يغطي عرض «${sSides.offerLabelAr.slice(0, 56)}» احتياج «${rSides.needLabelAr.slice(0, 56)}»`,
    reasonEn: aiLink
      ? aiLink.rationaleEn
      : `Offering "${sSides.offerLabelEn.slice(0, 56)}" matches need "${rSides.needLabelEn.slice(0, 56)}"`,
    matchedConditions,
    missingOrFailedConditions,
    missingDataNotesAr,
    missingDataNotesEn,
  };
}

// ===== Helpers to Build Proposals, Counts, and Idempotent Notices =====
function makeRegisteredParty(item: ListingItem): EngineRegisteredParty {
  return {
    listingId: item.id,
    accountId: item.ownerAccountId || `acc-unknown-${item.id}`,
    nameAr: item.ownerNameAr,
    nameEn: item.ownerNameEn,
    neighborhoodAr: item.neighborhoodAr,
    neighborhoodEn: item.neighborhoodEn,
    governorateAr: item.governorateAr,
    governorateEn: item.governorateEn,
    isDemoData: Boolean(item.isDemoData),
    availabilityStatus: item.availabilityStatus,
    listingVersion: item.version ?? 1,
  };
}

function makeProposalId(signature: string): string {
  return `prop-${crypto.createHash('sha1').update(signature).digest('hex').slice(0, 10)}`;
}

function computeRunCounts(proposals: EngineProposal[]): EngineRunCounts {
  const actionable = proposals.filter((p) => p.status === 'proposed_unapproved');
  const direct = actionable.filter((p) => p.kind === 'direct_offer' || p.kind === 'direct_request').length;
  const mutual = actionable.filter((p) => p.kind === 'mutual_exchange').length;
  const circles = actionable.filter((p) => p.kind === 'proposed_circle').length;
  const oneWayLeads = actionable.filter((p) => p.kind === 'one_way_exchange_lead').length;
  const conditionalAlternatives = actionable.filter((p) => p.kind === 'conditional_alternative').length;
  return {
    direct,
    mutual,
    circles,
    oneWayLeads,
    conditionalAlternatives,
    totalActionable: actionable.length,
  };
}

function pushUniqueUpdateNotice(notice: Omit<EngineUpdateNotice, 'id' | 'createdAt' | 'read'>) {
  const store = getEngineUpdatesStore();
  if (store.some((u) => u.ownerAccountId === notice.ownerAccountId && u.signature === notice.signature)) {
    return;
  }
  store.unshift({
    ...notice,
    id: `upd-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
    createdAt: new Date().toISOString(),
    read: false,
  });
}

function getSavedMarketGuidanceNote(item: ListingItem): { ar: string; en: string } | null {
  const store = getValuationsStore();
  const valId = item.valuationId || item.offeringValuationId || item.neededValuationId;
  const rec =
    (valId && store[valId]) ||
    Object.values(store).find(
      (v) => !v.isPrivateDraft && v.listingId === item.id && v.range !== null
    );
  if (!rec || rec.isPrivateDraft || !rec.range) return null;
  const datePart = rec.lastSuccessAt ? rec.lastSuccessAt.slice(0, 10) : 'غير محدد';
  return {
    ar: `مؤشر سوق استرشادي غير ملزم (${rec.range.minEgp.toLocaleString()}–${rec.range.maxEgp.toLocaleString()} ج.م ${rec.range.pricingUnitAr} · تحقق ${datePart})`,
    en: `Non-binding market guidance (${rec.range.minEgp.toLocaleString()}–${rec.range.maxEgp.toLocaleString()} EGP ${rec.range.pricingUnitEn} · verified ${datePart})`,
  };
}

function buildSyntheticPrivateListing(ownerAccountId: string, ctx: PrivateSearchContext): ListingItem {
  const havePart = ctx.haveText?.trim() || (ctx.door === 'have' ? ctx.query : '');
  const needPart = ctx.needText?.trim() || (ctx.door !== 'have' ? ctx.query : '');
  const reqs = [...(ctx.mandatoryRequirementsAr ?? [])];
  if (typeof ctx.maxValueNebu === 'number' && ctx.maxValueNebu > 0) {
    reqs.push(`الحد الأقصى ${ctx.maxValueNebu} نبو`);
  }
  return {
    id: `private-focus-${ownerAccountId}`,
    door: ctx.door,
    track: ctx.track === 'all' ? 'general' : ctx.track,
    titleAr: ctx.query,
    titleEn: ctx.query,
    descriptionAr: ctx.query,
    descriptionEn: ctx.query,
    categoryAr: 'طلب بحث خاص',
    categoryEn: 'Private Search Request',
    ownerAccountId,
    ownerNameAr: 'طلبك الخاص',
    ownerNameEn: 'Your Private Request',
    ownerRole: 'individual',
    ownerTier: 'kyc',
    isDemoData: false,
    executionMode: ctx.executionMode ?? 'hybrid',
    governorateAr: ctx.governorateAr || '',
    governorateEn: ctx.governorateEn || '',
    neighborhoodAr: '',
    neighborhoodEn: '',
    lat: 30.0444,
    lng: 31.2357,
    valueNebu: ctx.maxValueNebu ?? null,
    availabilityStatus: 'available',
    version: 1,
    haveSummaryAr: havePart || undefined,
    needSummaryAr: needPart || undefined,
    timeWindowAr: 'مرن',
    timeWindowEn: 'Flexible',
    mandatoryRequirementsAr: reqs.length > 0 ? reqs : undefined,
    preferencesAr: ctx.preferencesAr,
    unlockIdeasAr: [],
    unlockIdeasEn: [],
    requiresShipping: false,
    createdAt: new Date().toISOString().slice(0, 10),
  };
}

// ===== Core Evaluation Engine (Direct, Mutual, One-Way, Conditional Alternative, 3-4 Party Cycles) =====
export async function evaluateEngineRun(
  run: EngineRun,
  options?: { simulateAiFailure?: boolean; triggerReason?: string; bypassAiCache?: boolean }
): Promise<EngineRun> {
  // Single-flight overlap protection per run: coalesce concurrent triggers cleanly instead of spawning overlapping AI calls
  const existingInFlight = inFlightRunEvaluations.get(run.id);
  if (existingInFlight) {
    engineMetrics.overlapGuardCoalescedTotal += 1;
    pendingReevalFlags.set(run.id, {
      simulateAiFailure: options?.simulateAiFailure,
      triggerReason: options?.triggerReason,
    });
    return await existingInFlight;
  }

  const execPromise = (async (): Promise<EngineRun> => {
    await acquireEvaluationSlot();
    try {
      return await evaluateEngineRunInternal(run, options);
    } finally {
      releaseEvaluationSlot();
      inFlightRunEvaluations.delete(run.id);
      const pending = pendingReevalFlags.get(run.id);
      if (pending) {
        pendingReevalFlags.delete(run.id);
        if (run.status !== 'paused' && run.status !== 'finished') {
          void evaluateEngineRun(run, pending);
        }
      }
    }
  })();

  inFlightRunEvaluations.set(run.id, execPromise);
  return await execPromise;
}

async function evaluateEngineRunInternal(
  run: EngineRun,
  options?: { simulateAiFailure?: boolean; triggerReason?: string; bypassAiCache?: boolean }
): Promise<EngineRun> {
  const nowIso = new Date().toISOString();
  const currentCatalogVer = getCatalogVersion();
  const snapshot = getPlatformSnapshot();
  const prevProposalsBySig = new Map<string, EngineProposal>();
  for (const p of run.proposals) {
    prevProposalsBySig.set(p.signature, p);
  }

  let focusItem: ListingItem | null = null;
  if (run.targetType === 'listing' && run.listingId) {
    focusItem = snapshot.listings.find((l) => l.id === run.listingId) ?? null;
    if (!focusItem) {
      run.status = 'error';
      run.lastEvaluatedAt = nowIso;
      persistPlatformState();
      return run;
    }
    if (focusItem.availabilityStatus === 'withdrawn' || focusItem.availabilityStatus === 'fulfilled') {
      run.status = 'finished';
      run.listingVersion = focusItem.version ?? 1;
      run.lastEvaluatedAt = nowIso;
      runLastCatalogVersion.set(run.id, currentCatalogVer);
      persistPlatformState();
      return run;
    }
    run.listingVersion = focusItem.version ?? 1;
  } else if (run.targetType === 'private_search' && run.privateSearchContext) {
    focusItem = buildSyntheticPrivateListing(run.ownerAccountId, run.privateSearchContext);
  }

  if (!focusItem) {
    run.status = 'error';
    run.lastEvaluatedAt = nowIso;
    persistPlatformState();
    return run;
  }

  // Filter candidate listings (available, distinct from focus & distinct account from owner)
  const availableOthers = snapshot.listings.filter((item) => {
    if (item.id === focusItem!.id) return false;
    if (item.availabilityStatus !== 'available') return false;
    if (item.ownerAccountId && item.ownerAccountId === run.ownerAccountId) return false;
    return true;
  });

  const focusSides = extractListingSides(focusItem);

  // Check if focus has enough info to evaluate meaningfully
  const focusCombinedLen = `${focusSides.offerText} ${focusSides.needText}`.trim().length;
  if (focusCombinedLen < 4) {
    run.status = 'needs_info';
    run.needsInfoQuestionsAr = [
      'يرجى إضافة وصف أوضح لما تعرضه أو تحتاجه حتى يتمكن المحرك من اكتشاف فرص قابلة للتحقق.',
    ];
    run.needsInfoQuestionsEn = [
      'Please add a clearer description of what you offer or need so the engine can discover verifiable opportunities.',
    ];
    run.lastEvaluatedAt = nowIso;
    run.evaluationCount += 1;
    runLastCatalogVersion.set(run.id, currentCatalogVer);
    persistPlatformState();
    return run;
  }

  run.needsInfoQuestionsAr = undefined;
  run.needsInfoQuestionsEn = undefined;

  // Optional AI semantic link discovery (never fabricates IDs, real AbortController cancellation, cached, honest fallback)
  const aiAnalysis = await runAiSemanticAnalysis({
    focusSummary: {
      id: focusItem.id,
      door: focusItem.door,
      offerText: focusSides.offerText,
      needText: focusSides.needText,
      executionMode: focusItem.executionMode ?? 'hybrid',
      governorate: focusItem.governorateAr,
      version: focusItem.version ?? 1,
    },
    candidates: availableOthers.map((c) => {
      const cSides = extractListingSides(c);
      return {
        id: c.id,
        door: c.door,
        offerText: cSides.offerText,
        needText: cSides.needText,
        executionMode: c.executionMode ?? 'hybrid',
        governorate: c.governorateAr,
        version: c.version ?? 1,
      };
    }),
    simulateAiFailure: options?.simulateAiFailure,
    bypassCache: options?.bypassAiCache,
  });

  run.aiMode = aiAnalysis.aiMode;
  run.aiProviderUsed = aiAnalysis.providerUsed;
  run.aiModelUsed = aiAnalysis.modelUsed;
  run.aiErrorNoticeAr = aiAnalysis.errorNoticeAr;
  run.aiErrorNoticeEn = aiAnalysis.errorNoticeEn;

  const aiLinkMap = new Map<string, SemanticLink>();
  for (const l of aiAnalysis.links) {
    aiLinkMap.set(`${l.fromId}->${l.toId}`, l);
  }

  const nextProposals: EngineProposal[] = [];
  const seenSignatures = new Set<string>();

  const registerProposal = (
    draft: Omit<
      EngineProposal,
      'id' | 'proposalVersion' | 'status' | 'requiresFreshApproval' | 'lastVerifiedAt'
    >
  ) => {
    if (seenSignatures.has(draft.signature)) return;
    seenSignatures.add(draft.signature);

    const prev = prevProposalsBySig.get(draft.signature);
    let proposalVersion = prev ? prev.proposalVersion : 1;
    let requiresFreshApproval = prev ? prev.requiresFreshApproval : false;
    let invalidationReasonAr: string | undefined = prev?.invalidationReasonAr;
    let invalidationReasonEn: string | undefined = prev?.invalidationReasonEn;

    if (prev) {
      const versionsChanged = Object.entries(draft.sourceListingVersions).some(
        ([lid, ver]) => prev.sourceListingVersions[lid] !== undefined && prev.sourceListingVersions[lid] !== ver
      );
      if (versionsChanged) {
        proposalVersion = prev.proposalVersion + 1;
        requiresFreshApproval = true;
        invalidationReasonAr =
          'تم تعديل قيمة أو شروط أحد التسجيلات المشاركة؛ تم إنشاء نسخة ترشيح جديدة تتطلب مراجعة وموافقة جديدة.';
        invalidationReasonEn =
          'A participating listing updated its value or terms; a new proposal version was generated requiring fresh review & approval.';
        pushUniqueUpdateNotice({
          signature: `changed:${run.id}:${draft.signature}:v${proposalVersion}`,
          ownerAccountId: run.ownerAccountId,
          runId: run.id,
          listingId: run.listingId,
          kind: 'source_changed',
          titleAr: 'تغيّر أحد شروط أو قيم فرصة مرشحة',
          titleEn: 'A proposed opportunity changed its value or terms',
          detailAr: `${draft.titleAr} — تتطلب النسخة v${proposalVersion} مراجعة جديدة.`,
          detailEn: `${draft.titleEn} — version v${proposalVersion} requires fresh review.`,
        });
      }
    } else if (run.evaluationCount > 0) {
      pushUniqueUpdateNotice({
        signature: `found:${run.id}:${draft.signature}`,
        ownerAccountId: run.ownerAccountId,
        runId: run.id,
        listingId: run.listingId,
        kind: draft.kind === 'proposed_circle' ? 'new_circle' : 'new_match',
        titleAr:
          draft.kind === 'proposed_circle'
            ? 'تم اكتشاف دائرة تبادل مرشحة جديدة!'
            : 'تم اكتشاف فرصة جديدة متوافقة',
        titleEn:
          draft.kind === 'proposed_circle'
            ? 'New proposed multi-party circle discovered!'
            : 'New matching opportunity discovered',
        detailAr: draft.titleAr,
        detailEn: draft.titleEn,
      });
    }

    nextProposals.push({
      ...draft,
      id: makeProposalId(draft.signature),
      proposalVersion,
      status: 'proposed_unapproved',
      invalidationReasonAr,
      invalidationReasonEn,
      requiresFreshApproval,
      lastVerifiedAt: nowIso,
    });
  };

  // ===== 1) Direct / Mutual / One-Way / Conditional Pairwise Verification =====
  for (const other of availableOthers) {
    // Direction 1: other supplies focus (other.offer -> focus.need)
    const otherSuppliesFocus =
      focusSides.needText.trim().length > 0
        ? evaluateDirectionalEdge(other, focusItem, aiLinkMap)
        : null;
    // Direction 2: focus supplies other (focus.offer -> other.need)
    const focusSuppliesOther =
      focusSides.offerText.trim().length > 0
        ? evaluateDirectionalEdge(focusItem, other, aiLinkMap)
        : null;

    const supplyMatch = Boolean(otherSuppliesFocus?.topicalMatch);
    const demandMatch = Boolean(focusSuppliesOther?.topicalMatch);
    if (!supplyMatch && !demandMatch) continue;

    const transport = estimateTransportCostIfApplicable(focusItem, other);
    const focusGuidance = getSavedMarketGuidanceNote(focusItem);
    const otherGuidance = getSavedMarketGuidanceNote(other);
    const focusVal =
      focusItem.door === 'need'
        ? focusItem.requesterBudgetNebu ?? focusItem.valueNebu
        : focusItem.ownerAskingPriceNebu ?? focusItem.valueNebu;
    const otherVal =
      other.door === 'need'
        ? other.requesterBudgetNebu ?? other.valueNebu
        : other.ownerAskingPriceNebu ?? other.valueNebu;
    const valDiff = focusVal !== null && otherVal !== null ? otherVal - focusVal : null;
    const extraAr = [focusGuidance?.ar, otherGuidance?.ar].filter(Boolean).join(' | ');
    const extraEn = [focusGuidance?.en, otherGuidance?.en].filter(Boolean).join(' | ');
    const costBreakdown: EngineCostBreakdown = {
      itemValueNebu: focusVal,
      counterpartyValueNebu: otherVal,
      valueDifferenceNebu: valDiff,
      estimatedTransportNebu: transport.estimatedTransportNebu,
      sourceAr: extraAr ? `${transport.sourceAr} · ${extraAr}` : transport.sourceAr,
      sourceEn: extraEn ? `${transport.sourceEn} · ${extraEn}` : transport.sourceEn,
    };

    const sourceListingIds =
      run.targetType === 'listing' ? [focusItem.id, other.id] : [other.id];
    const sourceListingVersions: Record<string, number> =
      run.targetType === 'listing'
        ? { [focusItem.id]: focusItem.version ?? 1, [other.id]: other.version ?? 1 }
        : { [other.id]: other.version ?? 1 };
    const registeredParties = [makeRegisteredParty(other)];

    if (supplyMatch && demandMatch && otherSuppliesFocus && focusSuppliesOther) {
      const bothMandatoryOk =
        otherSuppliesFocus.satisfiedAllMandatory && focusSuppliesOther.satisfiedAllMandatory;
      const kind: EngineProposalKind = bothMandatoryOk
        ? 'mutual_exchange'
        : 'conditional_alternative';
      registerProposal({
        signature: `${kind}:${focusItem.id}:${other.id}`,
        kind,
        titleAr: bothMandatoryOk
          ? `تبادل ثنائي مكتمل مع ${other.ownerNameAr}: ${other.titleAr}`
          : `بديل مشروط لتبادل ثنائي مع ${other.ownerNameAr}: ${other.titleAr}`,
        titleEn: bothMandatoryOk
          ? `Mutual 2-way exchange with ${other.ownerNameEn}: ${other.titleEn}`
          : `Conditional 2-way exchange alternative with ${other.ownerNameEn}: ${other.titleEn}`,
        reasonAr: `${otherSuppliesFocus.reasonAr} • وبالمقابل: ${focusSuppliesOther.reasonAr}`,
        reasonEn: `${otherSuppliesFocus.reasonEn} • In return: ${focusSuppliesOther.reasonEn}`,
        sourceListingIds,
        sourceListingVersions,
        registeredParties,
        matchedConditions: [
          ...otherSuppliesFocus.matchedConditions,
          ...focusSuppliesOther.matchedConditions,
        ],
        missingOrFailedConditions: [
          ...otherSuppliesFocus.missingOrFailedConditions,
          ...focusSuppliesOther.missingOrFailedConditions,
        ],
        missingDataNotesAr: [
          ...otherSuppliesFocus.missingDataNotesAr,
          ...focusSuppliesOther.missingDataNotesAr,
        ],
        missingDataNotesEn: [
          ...otherSuppliesFocus.missingDataNotesEn,
          ...focusSuppliesOther.missingDataNotesEn,
        ],
        costBreakdown,
        containsDemoData: Boolean(other.isDemoData),
        aiAssisted: otherSuppliesFocus.aiAssisted || focusSuppliesOther.aiAssisted,
      });
    } else if (supplyMatch && otherSuppliesFocus) {
      let kind: EngineProposalKind;
      if (!otherSuppliesFocus.satisfiedAllMandatory) {
        kind = 'conditional_alternative';
      } else if (focusItem.door === 'both' || other.door === 'both') {
        // Focus wants exchange, or counterparty wants something else -> strictly one-way lead, NOT mutual!
        kind = 'one_way_exchange_lead';
      } else {
        kind = 'direct_offer';
      }
      registerProposal({
        signature: `${kind}:${focusItem.id}:from:${other.id}`,
        kind,
        titleAr:
          kind === 'one_way_exchange_lead'
            ? `طرف محتمل باتجاه واحد (يوفّر احتياجك): ${other.titleAr}`
            : kind === 'conditional_alternative'
              ? `بديل مشروط قريب من احتياجك: ${other.titleAr}`
              : `عرض مباشر متوافق مع احتياجك: ${other.titleAr}`,
        titleEn:
          kind === 'one_way_exchange_lead'
            ? `One-way exchange lead (covers your need): ${other.titleEn}`
            : kind === 'conditional_alternative'
              ? `Conditional alternative near your need: ${other.titleEn}`
              : `Direct offer matching your need: ${other.titleEn}`,
        reasonAr:
          kind === 'one_way_exchange_lead'
            ? `${otherSuppliesFocus.reasonAr} — هذا توافق باتجاه واحد فقط (الطرف الآخر يحتاج شيئاً مختلفاً، ويمكن إكماله بدائرة متعددة الأطراف أو تسوية).`
            : otherSuppliesFocus.reasonAr,
        reasonEn:
          kind === 'one_way_exchange_lead'
            ? `${otherSuppliesFocus.reasonEn} — One-way match only (counterparty needs something else; can be completed via a multi-party circle or settlement).`
            : otherSuppliesFocus.reasonEn,
        sourceListingIds,
        sourceListingVersions,
        registeredParties,
        matchedConditions: otherSuppliesFocus.matchedConditions,
        missingOrFailedConditions: otherSuppliesFocus.missingOrFailedConditions,
        missingDataNotesAr: otherSuppliesFocus.missingDataNotesAr,
        missingDataNotesEn: otherSuppliesFocus.missingDataNotesEn,
        costBreakdown,
        containsDemoData: Boolean(other.isDemoData),
        aiAssisted: otherSuppliesFocus.aiAssisted,
      });
    } else if (demandMatch && focusSuppliesOther) {
      let kind: EngineProposalKind;
      if (!focusSuppliesOther.satisfiedAllMandatory) {
        kind = 'conditional_alternative';
      } else if (focusItem.door === 'both' || other.door === 'both') {
        kind = 'one_way_exchange_lead';
      } else {
        kind = 'direct_request';
      }
      registerProposal({
        signature: `${kind}:${focusItem.id}:to:${other.id}`,
        kind,
        titleAr:
          kind === 'one_way_exchange_lead'
            ? `طرف محتمل باتجاه واحد (يحتاج ما لديك): ${other.titleAr}`
            : kind === 'conditional_alternative'
              ? `بديل مشروط مهتم بعرضك: ${other.titleAr}`
              : `احتياج مباشر يطلب ما لديك: ${other.titleAr}`,
        titleEn:
          kind === 'one_way_exchange_lead'
            ? `One-way exchange lead (needs what you offer): ${other.titleEn}`
            : kind === 'conditional_alternative'
              ? `Conditional alternative interested in your offer: ${other.titleEn}`
              : `Direct request needing what you offer: ${other.titleEn}`,
        reasonAr:
          kind === 'one_way_exchange_lead'
            ? `${focusSuppliesOther.reasonAr} — توافق باتجاه واحد فقط؛ يمكن ربطه بطرف ثالث لتكوين دائرة متكاملة.`
            : focusSuppliesOther.reasonAr,
        reasonEn:
          kind === 'one_way_exchange_lead'
            ? `${focusSuppliesOther.reasonEn} — One-way match only; can connect with a third party to form a complete circle.`
            : focusSuppliesOther.reasonEn,
        sourceListingIds,
        sourceListingVersions,
        registeredParties,
        matchedConditions: focusSuppliesOther.matchedConditions,
        missingOrFailedConditions: focusSuppliesOther.missingOrFailedConditions,
        missingDataNotesAr: focusSuppliesOther.missingDataNotesAr,
        missingDataNotesEn: focusSuppliesOther.missingDataNotesEn,
        costBreakdown,
        containsDemoData: Boolean(other.isDemoData),
        aiAssisted: focusSuppliesOther.aiAssisted,
      });
    }
  }

  // ===== 2) Directed Multi-Party Circle Cycle Discovery (Bounded to 3–4 Distinct Accounts & Distinct Indivisible Listings) =====
  // Only possible if focus both offers something AND needs something
  if (focusSides.offerText.trim() && focusSides.needText.trim()) {
    const graphNodes: ListingItem[] = [
      focusItem,
      ...availableOthers.filter((l) => {
        const s = extractListingSides(l);
        return Boolean(s.offerText.trim() && s.needText.trim());
      }),
    ];

    const outgoingStrict = new Map<string, Array<{ to: ListingItem; evalRes: DirectionalEvaluation }>>();
    const outgoingTopical = new Map<string, Array<{ to: ListingItem; evalRes: DirectionalEvaluation }>>();

    for (const u of graphNodes) {
      const strictList: Array<{ to: ListingItem; evalRes: DirectionalEvaluation }> = [];
      const topicalList: Array<{ to: ListingItem; evalRes: DirectionalEvaluation }> = [];
      for (const v of graphNodes) {
        if (u.id === v.id) continue;
        if (u.ownerAccountId && v.ownerAccountId && u.ownerAccountId === v.ownerAccountId) continue;
        const ev = evaluateDirectionalEdge(u, v, aiLinkMap);
        if (ev.topicalMatch) {
          topicalList.push({ to: v, evalRes: ev });
          if (ev.satisfiedAllMandatory) {
            strictList.push({ to: v, evalRes: ev });
          }
        }
      }
      outgoingStrict.set(u.id, strictList);
      outgoingTopical.set(u.id, topicalList);
    }

    const foundValidCycles: Array<Array<{ from: ListingItem; to: ListingItem; evalRes: DirectionalEvaluation }>> = [];
    const foundConditionalCycles: Array<Array<{ from: ListingItem; to: ListingItem; evalRes: DirectionalEvaluation }>> = [];
    const maxCycles = 5;

    const runBoundedCycleDfs = (
      adjMap: Map<string, Array<{ to: ListingItem; evalRes: DirectionalEvaluation }>>,
      targetSink: Array<Array<{ from: ListingItem; to: ListingItem; evalRes: DirectionalEvaluation }>>,
      requireBrokenEdge: boolean
    ) => {
      const dfs = (
        current: ListingItem,
        pathEdges: Array<{ from: ListingItem; to: ListingItem; evalRes: DirectionalEvaluation }>,
        visitedAccounts: Set<string>,
        visitedListingIds: Set<string>
      ) => {
        if (targetSink.length >= maxCycles) return;
        const edges = adjMap.get(current.id) ?? [];
        for (const edge of edges) {
          // Close cycle back to focusItem with length 3 or 4 (bounded 3–4 party circles)
          if (edge.to.id === focusItem!.id && pathEdges.length >= 2 && pathEdges.length <= 3) {
            const fullCycle = [...pathEdges, { from: current, to: edge.to, evalRes: edge.evalRes }];
            const hasBrokenMandatory = fullCycle.some((e) => !e.evalRes.satisfiedAllMandatory);
            if (requireBrokenEdge === hasBrokenMandatory) {
              targetSink.push(fullCycle);
              if (targetSink.length >= maxCycles) return;
            }
            continue;
          }
          // Extend path if length < 3, distinct account, AND distinct listing (never reuse indivisible resource)
          if (pathEdges.length < 3 && edge.to.id !== focusItem!.id) {
            const nextAcc = edge.to.ownerAccountId || edge.to.id;
            if (!visitedAccounts.has(nextAcc) && !visitedListingIds.has(edge.to.id)) {
              const nextAccs = new Set(visitedAccounts);
              nextAccs.add(nextAcc);
              const nextListings = new Set(visitedListingIds);
              nextListings.add(edge.to.id);
              dfs(
                edge.to,
                [...pathEdges, { from: current, to: edge.to, evalRes: edge.evalRes }],
                nextAccs,
                nextListings
              );
            }
          }
        }
      };

      const startAcc = focusItem!.ownerAccountId || focusItem!.id;
      dfs(focusItem!, [], new Set([startAcc]), new Set([focusItem!.id]));
    };

    runBoundedCycleDfs(outgoingStrict, foundValidCycles, false);
    runBoundedCycleDfs(outgoingTopical, foundConditionalCycles, true);

    const buildCircleLegs = (
      cycleEdges: Array<{ from: ListingItem; to: ListingItem; evalRes: DirectionalEvaluation }>
    ): EngineCircleLeg[] =>
      cycleEdges.map(({ from, to, evalRes }) => {
        const fromSides = extractListingSides(from);
        return {
          fromListingId: from.id,
          fromAccountId: from.ownerAccountId || `acc-${from.id}`,
          fromNameAr: from.ownerNameAr,
          fromNameEn: from.ownerNameEn,
          fromListingVersion: from.version ?? 1,
          toListingId: to.id,
          toAccountId: to.ownerAccountId || `acc-${to.id}`,
          toNameAr: to.ownerNameAr,
          toNameEn: to.ownerNameEn,
          toListingVersion: to.version ?? 1,
          itemOfferedAr: fromSides.offerLabelAr,
          itemOfferedEn: fromSides.offerLabelEn,
          itemValueNebu: from.valueNebu,
          executionMode: from.executionMode ?? 'hybrid',
          isDemoData: Boolean(from.isDemoData),
          linkReasonAr: evalRes.reasonAr,
          linkReasonEn: evalRes.reasonEn,
        };
      });

    for (const cycleEdges of foundValidCycles) {
      const legs = buildCircleLegs(cycleEdges);
      const cycleNodes = cycleEdges.map((e) => e.from);
      const sortedIds = cycleNodes.map((n) => n.id).sort();
      const signature = `proposed_circle:${sortedIds.join('|')}`;
      const sourceListingVersions: Record<string, number> = {};
      for (const n of cycleNodes) {
        sourceListingVersions[n.id] = n.version ?? 1;
      }

      const values = cycleNodes.map((n) => n.valueNebu).filter((v): v is number => v !== null);
      const maxDiff = values.length === cycleNodes.length && values.length >= 2
        ? Math.max(...values) - Math.min(...values)
        : null;
      const shippedLegs = cycleNodes.filter(
        (n) => n.requiresShipping && n.executionMode === 'delivery' && n.track === 'goods'
      ).length;

      registerProposal({
        signature,
        kind: 'proposed_circle',
        titleAr: `دائرة تبادل مرشحة من ${cycleNodes.length} أطراف (${cycleNodes.map((n) => n.ownerNameAr).join(' ← ')})`,
        titleEn: `Proposed ${cycleNodes.length}-party circle (${cycleNodes.map((n) => n.ownerNameEn).join(' → ')})`,
        reasonAr: `تغلق هذه الحلقة احتياج كل طرف من الطرف الآخر عبر ${cycleNodes.length} مسارات مترابطة ومستوفية للشروط الإلزامية (نطاق الاكتشاف: دوائر 3–4 أطراف) — بانتظار المراجعة والموافقة المستقلة من كل طرف.`,
        reasonEn: `This closed loop fulfills every participant's need across ${cycleNodes.length} verified directed legs with all mandatory requirements satisfied (bounded 3–4 party circle discovery) — pending independent review & approval by each party.`,
        sourceListingIds: cycleNodes.map((n) => n.id),
        sourceListingVersions,
        registeredParties: cycleNodes.map(makeRegisteredParty),
        matchedConditions: cycleEdges.flatMap((e) => e.evalRes.matchedConditions).slice(0, 8),
        missingOrFailedConditions: [],
        missingDataNotesAr: values.length < cycleNodes.length ? ['بعض الأطراف لم تحدد قيمة نبو بعد؛ الفارق يظل مجهولاً حتى الاتفاق.'] : [],
        missingDataNotesEn: values.length < cycleNodes.length ? ['Some parties have not specified a Nebu value yet; difference stays unknown until agreed.'] : [],
        costBreakdown: {
          itemValueNebu: focusItem.valueNebu,
          counterpartyValueNebu: null,
          valueDifferenceNebu: maxDiff,
          estimatedTransportNebu: shippedLegs > 0 ? 95 * shippedLegs : null,
          sourceAr:
            shippedLegs > 0
              ? `تقدير نقل مبدئي لعدد ${shippedLegs} شحنة سلع مادية فقط داخل الدائرة (الخدمات عن بُعد بدون شحن).`
              : 'الدائرة لا تفرض تكلفة نقل (خدمات عن بُعد أو تنفيذ مباشر).',
          sourceEn:
            shippedLegs > 0
              ? `Preliminary transport estimate for ${shippedLegs} shipped physical goods leg(s) only (remote services incur zero transport).`
              : 'No transport cost imposed (remote services or direct handover).',
        },
        circleLegs: legs,
        containsDemoData: cycleNodes.some((n) => Boolean(n.isDemoData)),
        aiAssisted: cycleEdges.some((e) => e.evalRes.aiAssisted),
      });
    }

    // Surface near-complete 3–4 party loops with a broken mandatory edge (e.g., mid-loop B->C) STRICTLY as conditional_alternative
    for (const cycleEdges of foundConditionalCycles) {
      const cycleNodes = cycleEdges.map((e) => e.from);
      const sortedIds = cycleNodes.map((n) => n.id).sort();
      if (seenSignatures.has(`proposed_circle:${sortedIds.join('|')}`)) continue;
      const legs = buildCircleLegs(cycleEdges);
      const signature = `conditional_circle:${sortedIds.join('|')}`;
      const sourceListingVersions: Record<string, number> = {};
      for (const n of cycleNodes) {
        sourceListingVersions[n.id] = n.version ?? 1;
      }
      const failedChecks = cycleEdges.flatMap((e) =>
        e.evalRes.missingOrFailedConditions.map((c) => ({
          ...c,
          detailAr: `[الرابط ${e.from.ownerNameAr} ← ${e.to.ownerNameAr}] ${c.detailAr}`,
          detailEn: `[Leg ${e.from.ownerNameEn} → ${e.to.ownerNameEn}] ${c.detailEn}`,
        }))
      );
      const values = cycleNodes.map((n) => n.valueNebu).filter((v): v is number => v !== null);
      const maxDiff = values.length === cycleNodes.length && values.length >= 2
        ? Math.max(...values) - Math.min(...values)
        : null;
      const shippedLegs = cycleNodes.filter(
        (n) => n.requiresShipping && n.executionMode === 'delivery' && n.track === 'goods'
      ).length;

      registerProposal({
        signature,
        kind: 'conditional_alternative',
        titleAr: `بديل مشروط لدائرة من ${cycleNodes.length} أطراف (يتطلب تعديل شرط وموافقة صاحبه)`,
        titleEn: `Conditional ${cycleNodes.length}-party circle alternative (requires owner-approved condition change)`,
        reasonAr: `تكتمل الحلقة موضوعياً بين ${cycleNodes.length} أطراف لكنها غير مستوفية حالياً بسبب شرط إلزامي غير متحقق في أحد الروابط؛ يلزم تعديل الشرط الموضح بموافقة صاحبه الصريحة قبل اعتبارها دائرة صالحة.`,
        reasonEn: `Topically closed ${cycleNodes.length}-party loop, NOT currently valid because a mandatory condition failed on a leg; requires the condition owner's explicit approval to relax before forming a valid circle.`,
        sourceListingIds: cycleNodes.map((n) => n.id),
        sourceListingVersions,
        registeredParties: cycleNodes.map(makeRegisteredParty),
        matchedConditions: cycleEdges.flatMap((e) => e.evalRes.matchedConditions).slice(0, 6),
        missingOrFailedConditions: failedChecks,
        missingDataNotesAr: values.length < cycleNodes.length ? ['بعض الأطراف لم تحدد قيمة نبو بعد.'] : [],
        missingDataNotesEn: values.length < cycleNodes.length ? ['Some parties have not specified a Nebu value yet.'] : [],
        costBreakdown: {
          itemValueNebu: focusItem.valueNebu,
          counterpartyValueNebu: null,
          valueDifferenceNebu: maxDiff,
          estimatedTransportNebu: shippedLegs > 0 ? 95 * shippedLegs : null,
          sourceAr:
            shippedLegs > 0
              ? `بديل مشروط — تقدير نقل مبدئي لعدد ${shippedLegs} شحنة سلع مادية فقط.`
              : 'بديل مشروط — لا تفرض تكلفة نقل.',
          sourceEn:
            shippedLegs > 0
              ? `Conditional alternative — preliminary transport estimate for ${shippedLegs} shipped goods leg(s) only.`
              : 'Conditional alternative — no transport cost imposed.',
        },
        circleLegs: legs,
        containsDemoData: cycleNodes.some((n) => Boolean(n.isDemoData)),
        aiAssisted: cycleEdges.some((e) => e.evalRes.aiAssisted),
      });
    }
  }

  // ===== 3) Retain Previously Discovered Proposals Whose Counterparty Became Unavailable =====
  for (const [sig, prev] of prevProposalsBySig.entries()) {
    if (seenSignatures.has(sig)) continue;
    if (prev.status === 'unavailable_party') {
      nextProposals.push(prev);
      continue;
    }
    const unavailableParty = prev.sourceListingIds
      .filter((lid) => lid !== focusItem!.id)
      .map((lid) => snapshot.listings.find((l) => l.id === lid))
      .find((l) => !l || l.availabilityStatus !== 'available');

    if (unavailableParty !== undefined || prev.sourceListingIds.some((lid) => lid !== focusItem!.id && !snapshot.listings.find((l) => l.id === lid))) {
      const updatedUnavailable: EngineProposal = {
        ...prev,
        status: 'unavailable_party',
        requiresFreshApproval: true,
        invalidationReasonAr: 'لم يعد أحد الأطراف المسجلة متاحاً (تم سحب التسجيل أو تنفيذه).',
        invalidationReasonEn: 'A participating registered party is no longer available (withdrawn or fulfilled).',
        lastVerifiedAt: nowIso,
      };
      nextProposals.push(updatedUnavailable);
      pushUniqueUpdateNotice({
        signature: `unavail:${run.id}:${sig}`,
        ownerAccountId: run.ownerAccountId,
        runId: run.id,
        listingId: run.listingId,
        kind: 'party_unavailable',
        titleAr: 'توقّف توفر أحد أطراف ترشيح سابق',
        titleEn: 'A party in a previous proposal is no longer available',
        detailAr: prev.titleAr,
        detailEn: prev.titleEn,
      });
    }
  }

  // Sort proposals cleanly: proposed_circle -> mutual_exchange -> direct -> one_way -> conditional -> unavailable
  const rankKind = (p: EngineProposal): number => {
    if (p.status !== 'proposed_unapproved') return 99;
    switch (p.kind) {
      case 'proposed_circle':
        return 1;
      case 'mutual_exchange':
        return 2;
      case 'direct_offer':
      case 'direct_request':
        return 3;
      case 'one_way_exchange_lead':
        return 4;
      case 'conditional_alternative':
        return 5;
      default:
        return 10;
    }
  };
  nextProposals.sort((a, b) => rankKind(a) - rankKind(b));

  run.proposals = nextProposals;
  run.counts = computeRunCounts(nextProposals);
  run.lastEvaluatedAt = nowIso;
  run.evaluationCount += 1;
  run.runVersion += 1;
  run.status = run.counts.totalActionable > 0 ? 'matched' : 'awaiting_match';
  runLastCatalogVersion.set(run.id, currentCatalogVer);

  persistPlatformState();
  return run;
}

// ===== Public Server-Side Engine Operations (Idempotent, Owner-Scoped) =====
export function getEngineRunsForAccount(accountId: string): EngineRun[] {
  return getEngineRunsStore()
    .filter((r) => r.ownerAccountId === accountId)
    .sort((a, b) => (b.lastEvaluatedAt || b.activatedAt).localeCompare(a.lastEvaluatedAt || a.activatedAt));
}

export function getEngineRunByIdForAccount(
  runId: string,
  accountId: string
): { run?: EngineRun; error?: string; statusCode?: number } {
  const run = getEngineRunsStore().find((r) => r.id === runId);
  if (!run) {
    return { error: 'طلب تشغيل المحرك غير موجود / Engine run not found.', statusCode: 404 };
  }
  if (run.ownerAccountId !== accountId) {
    return {
      error: 'غير مصرح لك بالوصول إلى تشغيل يخص حساباً آخر / Forbidden: engine run belongs to another account.',
      statusCode: 403,
    };
  }
  return { run };
}

export function getEngineUpdatesForAccount(accountId: string): EngineUpdateNotice[] {
  return getEngineUpdatesStore()
    .filter((u) => u.ownerAccountId === accountId)
    .slice(0, 40);
}

export function markEngineUpdatesReadForAccount(accountId: string): number {
  let count = 0;
  for (const u of getEngineUpdatesStore()) {
    if (u.ownerAccountId === accountId && !u.read) {
      u.read = true;
      count += 1;
    }
  }
  if (count > 0) persistPlatformState();
  return count;
}

export async function activateEngineForListing(params: {
  callerAccountId: string;
  listingId: string;
  simulateAiFailure?: boolean;
}): Promise<{ run?: EngineRun; alreadyActive?: boolean; error?: string; statusCode?: number }> {
  const listing = getListingById(params.listingId);
  if (!listing) {
    return { error: 'التسجيل غير موجود / Listing not found.', statusCode: 404 };
  }
  if (!listing.ownerAccountId || listing.ownerAccountId !== params.callerAccountId) {
    return {
      error: 'غير مصرح لك بتفعيل المحرك لتسجيل يخص حساباً آخر / Forbidden: you do not own this listing.',
      statusCode: 403,
    };
  }
  if (listing.availabilityStatus === 'withdrawn' || listing.availabilityStatus === 'fulfilled') {
    return {
      error: 'لا يمكن تفعيل المحرك لتسجيل مسحوب أو مكتمل / Cannot activate engine for a withdrawn or fulfilled listing.',
      statusCode: 400,
    };
  }

  const runs = getEngineRunsStore();
  const existing = runs.find(
    (r) =>
      r.ownerAccountId === params.callerAccountId &&
      r.targetType === 'listing' &&
      r.listingId === listing.id &&
      r.status !== 'finished'
  );

  if (existing) {
    if (existing.status === 'paused') {
      existing.status = 'evaluating';
      await evaluateEngineRun(existing, {
        simulateAiFailure: params.simulateAiFailure,
        triggerReason: 'resume_via_activate',
      });
    }
    return { run: existing, alreadyActive: true };
  }

  const nowIso = new Date().toISOString();
  const newRun: EngineRun = {
    id: `eng-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    ownerAccountId: params.callerAccountId,
    targetType: 'listing',
    listingId: listing.id,
    listingVersion: listing.version ?? 1,
    door: listing.door,
    scopeSummaryAr: listing.titleAr,
    scopeSummaryEn: listing.titleEn,
    status: 'evaluating',
    aiMode: 'deterministic_only',
    activatedAt: nowIso,
    lastEvaluatedAt: null,
    evaluationCount: 0,
    runVersion: 1,
    proposals: [],
    counts: { direct: 0, mutual: 0, circles: 0, oneWayLeads: 0, conditionalAlternatives: 0, totalActionable: 0 },
    consentScopeAr:
      'موافقة على الترشيح والمتابعة المستمرة داخل النطاق المعروض فقط؛ لا تُعد موافقة مالية ولا اعتماد اتفاق ولا حجزاً للموارد.',
    consentScopeEn:
      'Consent for discovery and continuous monitoring within the displayed scope only; not financial approval, agreement acceptance, or resource lock.',
  };

  runs.unshift(newRun);
  pushUniqueUpdateNotice({
    signature: `activated:${newRun.id}`,
    ownerAccountId: params.callerAccountId,
    runId: newRun.id,
    listingId: listing.id,
    kind: 'engine_activated',
    titleAr: 'تم تفعيل محرك الذكاء الاصطناعي للتسجيل',
    titleEn: 'AI Opportunity Engine activated for listing',
    detailAr: `بدأ المحرك متابعة «${listing.titleAr}» واكتشاف الفرص والدوائر تلقائياً.`,
    detailEn: `Engine started monitoring "${listing.titleEn}" for opportunities and circles.`,
  });
  persistPlatformState();

  await evaluateEngineRun(newRun, {
    simulateAiFailure: params.simulateAiFailure,
    triggerReason: 'initial_activation',
  });

  return { run: newRun, alreadyActive: false };
}

export async function activateEngineForPrivateSearch(params: {
  callerAccountId: string;
  context: Omit<PrivateSearchContext, 'isPrivate'>;
  simulateAiFailure?: boolean;
}): Promise<{ run?: EngineRun; alreadyActive?: boolean; error?: string; statusCode?: number }> {
  const cleanQuery = params.context.query.trim();
  if (!cleanQuery && !params.context.haveText?.trim() && !params.context.needText?.trim()) {
    return {
      error: 'يرجى إدخال وصف الطلب أو البحث قبل تفعيل الذكاء الاصطناعي / Please enter a search query before activating the engine.',
      statusCode: 400,
    };
  }

  const normalizedKey = normalizeArabic(
    `${params.context.door}|${params.context.track}|${cleanQuery}|${params.context.haveText || ''}|${params.context.needText || ''}|${params.context.governorateAr || ''}`
  );
  const runs = getEngineRunsStore();
  const existing = runs.find(
    (r) =>
      r.ownerAccountId === params.callerAccountId &&
      r.targetType === 'private_search' &&
      r.status !== 'finished' &&
      r.privateSearchContext &&
      normalizeArabic(
        `${r.privateSearchContext.door}|${r.privateSearchContext.track}|${r.privateSearchContext.query}|${r.privateSearchContext.haveText || ''}|${r.privateSearchContext.needText || ''}|${r.privateSearchContext.governorateAr || ''}`
      ) === normalizedKey
  );

  if (existing) {
    if (existing.status === 'paused') {
      existing.status = 'evaluating';
      await evaluateEngineRun(existing, {
        simulateAiFailure: params.simulateAiFailure,
        triggerReason: 'private_search_resume',
      });
    }
    return { run: existing, alreadyActive: true };
  }

  const nowIso = new Date().toISOString();
  const displayQuery =
    cleanQuery || `${params.context.haveText || ''} ↔ ${params.context.needText || ''}`.trim();
  const newRun: EngineRun = {
    id: `eng-ps-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    ownerAccountId: params.callerAccountId,
    targetType: 'private_search',
    door: params.context.door,
    scopeSummaryAr: `بحث خاص: ${displayQuery}`,
    scopeSummaryEn: `Private search: ${displayQuery}`,
    privateSearchContext: {
      ...params.context,
      query: displayQuery,
      isPrivate: true,
    },
    status: 'evaluating',
    aiMode: 'deterministic_only',
    activatedAt: nowIso,
    lastEvaluatedAt: null,
    evaluationCount: 0,
    runVersion: 1,
    proposals: [],
    counts: { direct: 0, mutual: 0, circles: 0, oneWayLeads: 0, conditionalAlternatives: 0, totalActionable: 0 },
    consentScopeAr:
      'طلب بحث ذكي خاص بحسابك فقط — لا ينشر أي إعلان عام تلقائياً، ولا يعتمد أي اتفاق أو التزام مالي.',
    consentScopeEn:
      'Private smart search scoped to your account only — does NOT auto-publish a public listing and does not approve any agreement or financial action.',
  };

  runs.unshift(newRun);
  persistPlatformState();

  await evaluateEngineRun(newRun, {
    simulateAiFailure: params.simulateAiFailure,
    triggerReason: 'private_search_activation',
  });

  return { run: newRun, alreadyActive: false };
}

export async function controlEngineRunForAccount(params: {
  runId: string;
  callerAccountId: string;
  action: 'pause' | 'resume' | 'finish' | 'evaluate';
  simulateAiFailure?: boolean;
}): Promise<{ run?: EngineRun; error?: string; statusCode?: number }> {
  const lookup = getEngineRunByIdForAccount(params.runId, params.callerAccountId);
  if (lookup.error || !lookup.run) return lookup;

  const run = lookup.run;
  if (params.action === 'pause') {
    if (run.status === 'finished') {
      return { error: 'تم إنهاء هذا التشغيل بالفعل / This engine run is already finished.', statusCode: 400 };
    }
    run.status = 'paused';
    persistPlatformState();
    return { run };
  }

  if (params.action === 'finish') {
    run.status = 'finished';
    persistPlatformState();
    return { run };
  }

  if (params.action === 'resume') {
    if (run.status === 'finished') {
      return { error: 'لا يمكن استئناف تشغيل منتهٍ؛ يمكنك تفعيل تشغيل جديد / Cannot resume a finished run.', statusCode: 400 };
    }
    run.status = 'evaluating';
    await evaluateEngineRun(run, {
      simulateAiFailure: params.simulateAiFailure,
      triggerReason: 'manual_resume',
    });
    return { run };
  }

  // action === 'evaluate'
  if (run.status === 'paused' || run.status === 'finished') {
    return { run };
  }
  await evaluateEngineRun(run, {
    simulateAiFailure: params.simulateAiFailure,
    triggerReason: 'manual_evaluate',
  });
  return { run };
}

// ===== Server-Authoritative Proposal Version & Availability Gate (No Auto-Approval / No Financial Action) =====
export function verifyProposalFreshnessForAccount(params: {
  runId: string;
  proposalId: string;
  callerAccountId: string;
  expectedProposalVersion?: number;
  expectedSourceListingVersions?: Record<string, number>;
}): {
  fresh: boolean;
  statusCode: number;
  code: string;
  messageAr: string;
  messageEn: string;
  proposalStatus?: EngineProposal['status'];
  currentProposalVersion?: number;
  currentSourceListingVersions?: Record<string, number>;
  unavailableListingIds?: string[];
  staleListingIds?: string[];
  financialActionExecuted: false;
} {
  const lookup = getEngineRunByIdForAccount(params.runId, params.callerAccountId);
  if (lookup.error || !lookup.run) {
    return {
      fresh: false,
      statusCode: lookup.statusCode ?? 404,
      code: lookup.statusCode === 403 ? 'FORBIDDEN' : 'RUN_NOT_FOUND',
      messageAr: lookup.error || 'التشغيل غير موجود.',
      messageEn: lookup.error || 'Engine run not found.',
      financialActionExecuted: false,
    };
  }

  const proposal = lookup.run.proposals.find((p) => p.id === params.proposalId);
  if (!proposal) {
    return {
      fresh: false,
      statusCode: 404,
      code: 'PROPOSAL_NOT_FOUND',
      messageAr: 'الترشيح غير موجود ضمن هذا التشغيل.',
      messageEn: 'Proposal not found in this engine run.',
      financialActionExecuted: false,
    };
  }

  const snapshot = getPlatformSnapshot();
  const currentVersions: Record<string, number> = {};
  const unavailableListingIds: string[] = [];
  const staleListingIds: string[] = [];

  for (const lid of proposal.sourceListingIds) {
    const live = snapshot.listings.find((l) => l.id === lid);
    if (!live || live.availabilityStatus !== 'available') {
      unavailableListingIds.push(lid);
      continue;
    }
    const curVer = live.version ?? 1;
    currentVersions[lid] = curVer;
    const expectedFromReq = params.expectedSourceListingVersions?.[lid];
    const recordedOnProposal = proposal.sourceListingVersions[lid];
    if (
      (typeof expectedFromReq === 'number' && expectedFromReq !== curVer) ||
      (typeof recordedOnProposal === 'number' && recordedOnProposal !== curVer)
    ) {
      staleListingIds.push(lid);
    }
  }

  if (proposal.status !== 'proposed_unapproved' || unavailableListingIds.length > 0) {
    return {
      fresh: false,
      statusCode: 409,
      code: 'PARTY_UNAVAILABLE',
      messageAr: 'أحد الأطراف المشاركة لم يعد متاحاً (تم سحب التسجيل أو تنفيذه)؛ يُمنع المتابعة على هذه النسخة.',
      messageEn: 'A participating party is no longer available (withdrawn or fulfilled); proceeding on this proposal is blocked.',
      proposalStatus: proposal.status,
      currentProposalVersion: proposal.proposalVersion,
      currentSourceListingVersions: currentVersions,
      unavailableListingIds,
      staleListingIds,
      financialActionExecuted: false,
    };
  }

  if (
    (typeof params.expectedProposalVersion === 'number' &&
      params.expectedProposalVersion !== proposal.proposalVersion) ||
    staleListingIds.length > 0
  ) {
    return {
      fresh: false,
      statusCode: 409,
      code: 'STALE_PROPOSAL_VERSION',
      messageAr: 'تغيّر إصدار أحد التسجيلات المشاركة (قيمة أو موعد أو شرط)؛ يُمنع استخدام النسخة القديمة وتلزم مراجعة أحدث نسخة.',
      messageEn: 'A participating listing version changed (value, time, or terms); stale version rejected — fresh review of latest version required.',
      proposalStatus: proposal.status,
      currentProposalVersion: proposal.proposalVersion,
      currentSourceListingVersions: currentVersions,
      unavailableListingIds,
      staleListingIds,
      financialActionExecuted: false,
    };
  }

  return {
    fresh: true,
    statusCode: 200,
    code: 'PROPOSAL_FRESH_UNAPPROVED',
    messageAr: 'نسخة الترشيح مطابقة لأحدث إصدارات المصادر وتوفرها — تبقى في حالة ترشيح غير معتمد (لا خصم ولا حجز ولا اعتماد تلقائي).',
    messageEn: 'Proposal version matches latest source listing versions and availability — remains proposed_unapproved with zero financial or auto-approval action.',
    proposalStatus: proposal.status,
    currentProposalVersion: proposal.proposalVersion,
    currentSourceListingVersions: currentVersions,
    unavailableListingIds: [],
    staleListingIds: [],
    financialActionExecuted: false,
  };
}

// ===== Event-Driven Continuous Re-Evaluation on Any Listing Create / Update / Withdraw =====
export async function reEvaluateActiveRunsForChange(
  reason: 'listing_created' | 'listing_updated' | 'listing_withdrawn',
  _changedListingId: string,
  options?: { simulateAiFailure?: boolean }
): Promise<number> {
  const activeRuns = getEngineRunsStore().filter(
    (r) =>
      r.status !== 'paused' &&
      r.status !== 'finished' &&
      r.status !== 'error'
  );
  let evaluated = 0;
  for (const run of activeRuns) {
    await evaluateEngineRun(run, {
      simulateAiFailure: options?.simulateAiFailure,
      triggerReason: reason,
    });
    evaluated += 1;
  }
  return evaluated;
}

// ===== Periodic Background Server Monitor (Change-Aware, Zero Wasted AI Calls When Unchanged) =====
let monitorIntervalHandle: ReturnType<typeof setInterval> | null = null;
let monitorRunning = false;

export async function runMonitorTickNow(options?: { simulateAiFailure?: boolean }): Promise<{
  evaluated: number;
  skippedUnchanged: number;
  catalogVersion: number;
}> {
  const currentCatalogVer = getCatalogVersion();
  engineMetrics.monitorTicksTotal += 1;
  if (monitorRunning) {
    return { evaluated: 0, skippedUnchanged: 0, catalogVersion: currentCatalogVer };
  }
  monitorRunning = true;
  let evaluated = 0;
  let skippedUnchanged = 0;
  try {
    const activeRuns = getEngineRunsStore().filter(
      (r) =>
        r.status === 'active' ||
        r.status === 'awaiting_match' ||
        r.status === 'matched'
    );
    for (const run of activeRuns) {
      const lastVer = runLastCatalogVersion.get(run.id);
      if (lastVer !== undefined && lastVer === currentCatalogVer) {
        skippedUnchanged += 1;
        engineMetrics.monitorSkippedUnchangedTotal += 1;
        continue;
      }
      await evaluateEngineRun(run, {
        simulateAiFailure: options?.simulateAiFailure,
        triggerReason: 'periodic_monitor',
      });
      evaluated += 1;
      engineMetrics.monitorEvaluatedRunsTotal += 1;
    }
    return { evaluated, skippedUnchanged, catalogVersion: currentCatalogVer };
  } catch (err) {
    logSafeServerError('warn', { route: 'opportunityEngine', operation: 'periodic_monitor' }, err);
    return { evaluated, skippedUnchanged, catalogVersion: currentCatalogVer };
  } finally {
    monitorRunning = false;
  }
}

export function startContinuousEngineMonitor(intervalMs = 60_000): void {
  if (monitorIntervalHandle) return;
  monitorIntervalHandle = setInterval(() => {
    void runMonitorTickNow();
  }, intervalMs);
  if (typeof monitorIntervalHandle.unref === 'function') {
    monitorIntervalHandle.unref();
  }
}
