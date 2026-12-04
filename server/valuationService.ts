import crypto from 'crypto';
import {
  getListingById,
  getPlatformSnapshot,
  getValuationSchedulerStore,
  getValuationsStore,
  persistPlatformState,
} from './database.ts';
import {
  controlledTestConnector,
  liveGeminiSearchConnector,
  sanitizeUntrustedExternalText,
  validateExternalHttpUrl,
  type MarketConnector,
  type RawMarketComparable,
} from './valuationConnectors.ts';
import { normalizeArabic } from '../src/utils/opportunityMatcher.ts';
import type {
  DualSideValuationResult,
  MarketEvidenceRecord,
  MarketEvidenceType,
  ValuationCategoryFamily,
  ValuationCondition,
  ValuationFreshness,
  ValuationListingSummary,
  ValuationPricingUnit,
  ValuationRangeResult,
  ValuationRecord,
  ValuationSchedulerState,
  ValuationSpecInput,
  ValuationStatus,
  ValuationUserComparison,
} from '../src/types.ts';

export const VALUATION_METHOD_VERSION = 'v1.0-iqr-median';
const FRESH_WINDOW_DAYS = 7;
const STALE_AFTER_DAYS = 14;
const MIN_INDEPENDENT_COMPARABLES = 3;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12h warm cache before live re-check

// ===== Single-Flight Lock & Per-Caller Rate Limiter =====
const inflightRequests = new Map<string, Promise<ValuationRecord>>();
const callerRateBuckets = new Map<string, number[]>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_PER_MIN = 20;

export function checkValuationRateLimit(callerKey: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const existing = (callerRateBuckets.get(callerKey) ?? []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (existing.length >= RATE_LIMIT_MAX_PER_MIN) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
    callerRateBuckets.set(callerKey, existing);
    return { allowed: false, retryAfterSec };
  }
  existing.push(now);
  callerRateBuckets.set(callerKey, existing);
  return { allowed: true };
}

// ===== Pricing Unit & Category Labels =====
const PRICING_UNIT_LABELS: Record<ValuationPricingUnit, { ar: string; en: string }> = {
  unit: { ar: 'للوحدة / القطعة', en: 'per unit / item' },
  hour_60m: { ar: 'للساعة (60 دقيقة)', en: 'per hour (60 min)' },
  session_90m: { ar: 'للحصة (90 دقيقة)', en: 'per session (90 min)' },
  session: { ar: 'للحصة / الجلسة', en: 'per session' },
  month: { ar: 'شهرياً', en: 'per month' },
  visit: { ar: 'للزيارة / الكشف', en: 'per visit' },
  day: { ar: 'لليوم', en: 'per day' },
  task: { ar: 'للمهمة / العمل', en: 'per task / job' },
};

export function inferCategoryFamily(input: Partial<ValuationSpecInput>): ValuationCategoryFamily {
  if (
    input.categoryFamily &&
    ['goods', 'car', 'education', 'repair', 'service', 'rental_time', 'open'].includes(input.categoryFamily)
  ) {
    return input.categoryFamily;
  }
  const combined = normalizeArabic(
    `${input.title ?? ''} ${input.description ?? ''} ${input.educationSubject ?? ''} ${input.brand ?? ''} ${input.model ?? ''}`
  );
  if (/(سياره|عربيه|موتوسيكل|جاك|هيونداي|تويوتا|نيسان|كيا|شيفروليه|فيات|بيجو|car|sedan|suv|jac\s*s4|js4)/i.test(combined)) {
    return 'car';
  }
  if (/(درس|دروس|مدرس|معلم|تدريس|شرح|رياضيات|فيزياء|كيمياء|انجليزي|كورس|حصه|tutor|lesson|teaching|course)/i.test(combined)) {
    return 'education';
  }
  if (/(صيانه|اصلاح|تصليح|فني|سباكه|كهرباء|تكييف|شحن فريون|كشف عطل|قطع غيار|repair|fix|technician|maintenance)/i.test(combined)) {
    return 'repair';
  }
  if (/(ايجار|تاجير|يومي|بالساعه|وقت|توصيل|مقعد|قاعه|مخزن|rent|rental|hourly|daily)/i.test(combined)) {
    return 'rental_time';
  }
  if (/(تصميم|برمجه|ترجمه|استشاره|تصوير|مونتاج|محاسبه|هندسه|خدمه|design|service|consulting)/i.test(combined)) {
    return 'service';
  }
  if (/(لابتوب|موبايل|هاتف|ايفون|سامسونج|ثلاجه|غساله|تلفزيون|شاشه|كاميرا|اثاث|جهاز|laptop|phone|iphone|fridge|tv|camera)/i.test(combined)) {
    return 'goods';
  }
  return 'open';
}

// ===== Category-Aware Specification Validation (Never Rejects Open-Domain Items) =====
function validateValuationSpecs(spec: ValuationSpecInput): {
  sufficient: boolean;
  missingAr: string[];
  missingEn: string[];
} {
  const missingAr: string[] = [];
  const missingEn: string[] = [];
  const cleanTitle = (spec.title || '').trim();
  const cleanDesc = (spec.description || '').trim();

  if (cleanTitle.length < 3 && cleanDesc.length < 4) {
    missingAr.push('اذكر اسم السلعة أو الخدمة أو الاحتياج بوضوح (ولو في بضع كلمات).');
    missingEn.push('Describe the item, service, or need clearly (even in a few words).');
    return { sufficient: false, missingAr, missingEn };
  }

  // Broad vague single-word queries (e.g. just "سيارة", "لابتوب", "درس", "صيانة", "موبايل")
  const normTitle = normalizeArabic(cleanTitle);
  const wordCount = normTitle.split(/\s+/).filter(Boolean).length;
  const hasAnyExtraSpec = Boolean(
    spec.brand?.trim() ||
      spec.model?.trim() ||
      spec.specsCapacity?.trim() ||
      spec.year ||
      spec.educationSubject?.trim() ||
      (cleanDesc.length >= 10)
  );

  if (spec.categoryFamily === 'car') {
    if (!spec.brand?.trim() && !spec.model?.trim() && wordCount <= 2 && !hasAnyExtraSpec) {
      missingAr.push('حدد الماركة والموديل والفئة الدقيقة للسيارة (مثل: جاك S4 أم JS4).');
      missingEn.push('Specify the car make, exact model, and trim (e.g., JAC S4 vs JS4).');
    }
    if (!spec.year && !/\b(19\d{2}|20[0-2]\d)\b/.test(`${cleanTitle} ${cleanDesc}`)) {
      missingAr.push('اذكر سنة الموديل للسيارة لأن السعر يختلف جوهرياً حسب السنة.');
      missingEn.push('Provide the model year, as vehicle prices vary substantially by year.');
    }
  } else if (spec.categoryFamily === 'goods') {
    const isGenericSingleWord =
      wordCount <= 1 &&
      !spec.brand?.trim() &&
      !spec.model?.trim() &&
      !spec.specsCapacity?.trim() &&
      cleanDesc.length < 8;
    if (isGenericSingleWord) {
      missingAr.push('اذكر الماركة أو الموديل أو السعة/المواصفات الأساسية للمقارنة الدقيقة.');
      missingEn.push('Add the brand, model, or key specs/capacity for accurate comparisons.');
    }
    if (!spec.condition || spec.condition === 'unspecified') {
      const mentionsCond = /(جديد|مستعمل|كسر زيرو|محتاج صيانه|عطل|new|used|broken)/i.test(
        `${cleanTitle} ${cleanDesc} ${spec.defectsOrConditionNote ?? ''}`
      );
      if (!mentionsCond) {
        missingAr.push('حدّد هل السلعة جديدة أم مستعملة (وما حالتها أو أي عيوب مؤثرة) حتى لا تُخلط أسعار الجديد بالمستعمل.');
        missingEn.push('Specify whether the item is new or used (and condition/defects) so new and used prices are not mixed.');
      }
    }
  } else if (spec.categoryFamily === 'education') {
    if (!spec.educationSubject?.trim() && wordCount <= 1 && cleanDesc.length < 8) {
      missingAr.push('حدّد المادة أو المهارة والمرحلة الدراسية/المستوى.');
      missingEn.push('Specify the subject/skill and grade or level.');
    }
    if (!spec.pricingUnit) {
      missingAr.push('حدّد وحدة التسعير (ساعة 60 دقيقة أم حصة 90 دقيقة أم شهري) وهل فردي أم مجموعة، وحضوري أم أونلاين.');
      missingEn.push('Specify the pricing unit (60-min hour, 90-min session, or monthly), individual vs group, and in-person vs online.');
    }
  } else if (spec.categoryFamily === 'repair') {
    if (wordCount <= 1 && cleanDesc.length < 8) {
      missingAr.push('وضّح نوع الجهاز أو العطل المطلوب صيانته.');
      missingEn.push('Clarify the device or repair issue needed.');
    }
  } else if (wordCount <= 1 && cleanDesc.length < 6 && !hasAnyExtraSpec) {
    missingAr.push('أضف تفصيلة أو اثنتين (مثل النوع أو المدة أو المنطقة أو الحالة) لنتمكن من إيجاد مقارنات سوق دقيقة.');
    missingEn.push('Add one or two details (type, duration, area, or condition) so we can find accurate market comparisons.');
  }

  return {
    sufficient: missingAr.length === 0,
    missingAr,
    missingEn,
  };
}

// ===== Deterministic Cache Key Generation =====
export function computeValuationCacheKey(
  spec: ValuationSpecInput,
  connectorKey: string
): string {
  const normalized = {
    c: connectorKey,
    m: VALUATION_METHOD_VERSION,
    p: spec.purpose,
    cat: spec.categoryFamily,
    t: normalizeArabic(spec.title || ''),
    b: normalizeArabic(spec.brand || ''),
    md: normalizeArabic(spec.model || ''),
    tr: normalizeArabic(spec.trim || ''),
    yr: String(spec.year ?? '').trim(),
    km: String(spec.mileageKm ?? '').trim(),
    cond: spec.condition || 'unspecified',
    war: spec.warranty || 'unspecified',
    cap: normalizeArabic(spec.specsCapacity || ''),
    qty: spec.quantity ?? 1,
    unit: spec.pricingUnit || 'unit',
    mode: spec.deliveryOrMode || 'unspecified',
    grp: spec.groupFormat || 'unspecified',
    subj: normalizeArabic(spec.educationSubject || ''),
    lvl: normalizeArabic(spec.educationLevel || ''),
    parts: spec.includesSpareParts || 'unspecified',
    visit: spec.includesVisitFee || 'unspecified',
    orig: spec.carOrigin || 'unspecified',
    gov: normalizeArabic(spec.governorate || ''),
    cur: (spec.currency || 'EGP').toUpperCase(),
  };
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex').slice(0, 24);
}

// ===== Evidence Cleansing, Deduplication & Classification =====
const PLACEHOLDER_PRICES = new Set([1, 2, 5, 10, 11, 111, 1111, 11111, 111111, 1111111, 123, 1234, 12345, 999999, 9999999]);
const DOWNPAYMENT_REGEX = /(مقدم|تقسيط|قسط|دفعه اولي|استلم بمقدم|down\s*payment|installment|monthly\s*payment)/i;

function normalizeConditionBucket(raw: string | undefined): 'new' | 'used' | 'needs_repair' | 'unspecified' {
  const txt = normalizeArabic(raw || '');
  if (!txt) return 'unspecified';
  if (/(كسر شاشه|عطل|لا يعمل|تالف|محتاج صيانه|قطع غيار|needs_repair|broken|faulty|damaged)/i.test(txt)) {
    return 'needs_repair';
  }
  if (/(جديد|زيرو|برشام|بالضمان|new|brand new|sealed)/i.test(txt) && !/(مستعمل|كسر زيرو|used)/i.test(txt)) {
    return 'new';
  }
  if (/(مستعمل|استعمال|كسر زيرو|بحاله جيده|used|second hand|pre-owned)/i.test(txt)) {
    return 'used';
  }
  return 'unspecified';
}

function detectTrimFromText(text: string): string | null {
  const match = text.toUpperCase().match(/\b(JS4|S4|X70|X70S|T5|T5\s*EVO|GT|PRO|MAX|ULTRA|PLUS|FE|SE)\b/);
  return match ? match[1].replace(/\s+/g, ' ') : null;
}

function isPlaceholderPrice(price: number, cat: ValuationCategoryFamily): boolean {
  if (PLACEHOLDER_PRICES.has(Math.round(price))) return true;
  if (cat === 'car' && price < 35000) return true; // unrealistically low car price / down payment
  if (cat === 'goods' && price < 25) return true;
  if (price <= 0) return true;
  return false;
}

function daysBetween(isoDate: string | null | undefined, nowMs: number): number | null {
  if (!isoDate) return null;
  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, (nowMs - parsed) / (24 * 60 * 60 * 1000));
}

function classifyAndCleanseEvidence(
  spec: ValuationSpecInput,
  rawList: RawMarketComparable[],
  fetchedAt: string
): {
  exact: MarketEvidenceRecord[];
  alternatives: MarketEvidenceRecord[];
  excluded: MarketEvidenceRecord[];
} {
  const seenUrls = new Set<string>();
  const seenFingerprints = new Set<string>();
  const exact: MarketEvidenceRecord[] = [];
  const alternatives: MarketEvidenceRecord[] = [];
  const excluded: MarketEvidenceRecord[] = [];

  const requestedConditionBucket =
    spec.condition === 'new'
      ? 'new'
      : spec.condition === 'needs_repair'
        ? 'needs_repair'
        : spec.condition && spec.condition !== 'unspecified'
          ? 'used'
          : 'unspecified';

  const requestedTrim = (
    spec.trim?.trim() ||
    detectTrimFromText(`${spec.title} ${spec.model ?? ''}`) ||
    ''
  ).toUpperCase();
  const requestedYear = Number(spec.year) || null;
  const requestedUnit = spec.pricingUnit || 'unit';

  for (let i = 0; i < rawList.length; i++) {
    const raw = rawList[i];
    const safeUrl = validateExternalHttpUrl(raw.sourceUrl);
    const cleanTitle = sanitizeUntrustedExternalText(raw.title, 150);
    const cleanSnippet = raw.snippet ? sanitizeUntrustedExternalText(raw.snippet, 180) : undefined;
    const cleanSourceName = sanitizeUntrustedExternalText(raw.sourceName, 60) || 'market-source';
    const currency = (raw.currencyOriginal || 'EGP').toUpperCase();
    const recId = `ev-${crypto.createHash('md5').update(`${safeUrl || raw.sourceUrl}-${i}`).digest('hex').slice(0, 10)}`;

    const baseRecord: MarketEvidenceRecord = {
      id: recId,
      sourceName: cleanSourceName,
      sourceUrl: safeUrl || '',
      title: cleanTitle,
      snippet: cleanSnippet,
      priceOriginal: raw.priceOriginal,
      currencyOriginal: currency,
      priceEgpNormalized: null,
      fxRateApplied: raw.fxRateProvided,
      evidenceType: raw.evidenceType || 'listed_ad',
      pricingUnit: raw.pricingUnit,
      conditionLabel: raw.conditionLabel,
      locationLabel: raw.locationLabel,
      publishedAt: raw.publishedAt ?? null,
      fetchedAt,
      isActive: raw.isActive !== false,
      includedInCalculation: false,
      classification: 'excluded',
      isSimulatedTestData: Boolean(raw.isSimulatedTestData),
    };

    const reject = (code: string, ar: string, en: string) => {
      excluded.push({
        ...baseRecord,
        classification: 'excluded',
        includedInCalculation: false,
        exclusionReasonCode: code,
        exclusionReasonAr: ar,
        exclusionReasonEn: en,
      });
    };

    // 1. SSRF & valid external URL check
    if (!safeUrl) {
      reject('INVALID_OR_UNSAFE_URL', 'تم استبعاد رابط غير صالح أو داخلي لأسباب أمنية.', 'Excluded invalid or unsafe internal URL.');
      continue;
    }

    // 2. Duplicate canonical URL check
    if (seenUrls.has(safeUrl)) {
      reject('DUPLICATE_URL', 'إعلان مكرر بنفس الرابط.', 'Duplicate listing with identical URL.');
      continue;
    }
    seenUrls.add(safeUrl);

    // 3. Expired / deleted ad check
    if (raw.isActive === false) {
      reject('EXPIRED_OR_DELETED', 'إعلان محذوف أو منتهي الصلاحية.', 'Expired or deleted listing.');
      continue;
    }

    // 4. Missing or invalid price check
    if (raw.priceOriginal === null || !Number.isFinite(raw.priceOriginal) || raw.priceOriginal <= 0) {
      reject('MISSING_PRICE', 'لا يحتوي على سعر رقمي واضح.', 'Missing valid numeric price.');
      continue;
    }

    // 5. Currency normalization (never silently mix foreign currency without verified FX rate & date)
    let priceEgp: number | null = null;
    if (currency === 'EGP' || currency === 'LE' || currency === 'جنيه') {
      priceEgp = Math.round(raw.priceOriginal);
    } else if (
      raw.fxRateProvided &&
      raw.fxRateProvided.to === 'EGP' &&
      Number.isFinite(raw.fxRateProvided.rate) &&
      raw.fxRateProvided.rate > 0 &&
      raw.fxRateProvided.rateDate
    ) {
      priceEgp = Math.round(raw.priceOriginal * raw.fxRateProvided.rate);
    } else {
      reject(
        'FOREIGN_CURRENCY_NO_FX',
        `السعر بعملة (${currency}) بدون سعر صرف موثّق بتاريخه؛ تم استبعاده لمنع الخلط.`,
        `Listed in ${currency} without a documented exchange rate and date; excluded to prevent mixing.`
      );
      continue;
    }
    baseRecord.priceEgpNormalized = priceEgp;

    // 6. Down payment / installment check
    if (raw.isDownPaymentOrInstallment || DOWNPAYMENT_REGEX.test(`${cleanTitle} ${cleanSnippet ?? ''}`)) {
      reject(
        'DOWNPAYMENT_OR_INSTALLMENT',
        'سعر مقدم أو قسط وليس السعر الكامل.',
        'Down payment or installment amount rather than full price.'
      );
      continue;
    }

    // 7. Placeholder / dummy price check
    if (isPlaceholderPrice(priceEgp, spec.categoryFamily)) {
      reject('PLACEHOLDER_PRICE', 'سعر غير حقيقي أو رمزي للتواصل.', 'Placeholder or dummy contact price.');
      continue;
    }

    // 8. Cross-site duplicate listing fingerprint (same normalized title stem + same price)
    const fp = `${normalizeArabic(cleanTitle).slice(0, 42)}|${priceEgp}`;
    if (seenFingerprints.has(fp)) {
      reject('CROSS_POSTED_DUPLICATE', 'إعلان مكرر بنفس التفاصيل والسعر.', 'Cross-posted duplicate with identical details and price.');
      continue;
    }
    seenFingerprints.add(fp);

    // 9. Condition match (NEVER mix New with Used or Needs Repair)
    const compCond = normalizeConditionBucket(`${raw.conditionLabel ?? ''} ${cleanTitle}`);
    if (requestedConditionBucket !== 'unspecified' && compCond !== 'unspecified' && compCond !== requestedConditionBucket) {
      reject(
        'CONDITION_MISMATCH',
        'حالة مختلفة (عدم خلط الجديد بالمستعمل أو المعطّل).',
        'Condition mismatch (never mixing new with used or faulty items).'
      );
      continue;
    }

    // 10. Car trim & year strict separation (e.g. S4 vs JS4)
    if (spec.categoryFamily === 'car') {
      const compTrim = (raw.carTrimDetected || detectTrimFromText(cleanTitle) || '').toUpperCase();
      if (requestedTrim && compTrim && compTrim !== requestedTrim) {
        reject(
          'CAR_TRIM_MISMATCH',
          `فئة/موديل مختلف (${compTrim} بدلاً من ${requestedTrim}).`,
          `Different car trim/model (${compTrim} vs ${requestedTrim}).`
        );
        continue;
      }
      if (requestedYear && raw.carYearDetected && Math.abs(raw.carYearDetected - requestedYear) >= 1) {
        alternatives.push({
          ...baseRecord,
          classification: 'less_similar_alternative',
          includedInCalculation: false,
          exclusionReasonCode: 'CAR_YEAR_DIFFERENCE',
          exclusionReasonAr: `بديل أقل تشابهاً: سنة موديل ${raw.carYearDetected} بدلاً من ${requestedYear}.`,
          exclusionReasonEn: `Less-similar alternative: model year ${raw.carYearDetected} vs ${requestedYear}.`,
        });
        continue;
      }
    }

    // 11. Education pricing unit, individual vs group, and in-person vs remote separation
    if (spec.categoryFamily === 'education') {
      if (raw.pricingUnit && raw.pricingUnit !== requestedUnit) {
        reject(
          'UNIT_MISMATCH',
          `وحدة تسعير مختلفة (${raw.pricingUnit} بدلاً من ${requestedUnit}).`,
          `Pricing unit mismatch (${raw.pricingUnit} vs ${requestedUnit}).`
        );
        continue;
      }
      if (
        spec.groupFormat &&
        spec.groupFormat !== 'unspecified' &&
        raw.groupFormatDetected &&
        raw.groupFormatDetected !== 'unspecified' &&
        raw.groupFormatDetected !== spec.groupFormat
      ) {
        reject(
          'GROUP_FORMAT_MISMATCH',
          'اختلاف بين الدرس الفردي والمجموعة.',
          'Mismatch between individual and group format.'
        );
        continue;
      }
      if (
        spec.deliveryOrMode &&
        spec.deliveryOrMode !== 'unspecified' &&
        spec.deliveryOrMode !== 'hybrid' &&
        raw.deliveryModeDetected &&
        raw.deliveryModeDetected !== 'unspecified' &&
        raw.deliveryModeDetected !== 'hybrid' &&
        raw.deliveryModeDetected !== spec.deliveryOrMode
      ) {
        reject(
          'DELIVERY_MODE_MISMATCH',
          'اختلاف بين الحضور الفعلي والأونلاين.',
          'Mismatch between in-person and online delivery.'
        );
        continue;
      }
    }

    // 12. Repair spare parts & visit fee separation
    if (spec.categoryFamily === 'repair') {
      if (
        spec.includesSpareParts &&
        spec.includesSpareParts !== 'unspecified' &&
        raw.includesSparePartsDetected &&
        raw.includesSparePartsDetected !== 'unspecified' &&
        raw.includesSparePartsDetected !== spec.includesSpareParts
      ) {
        reject(
          'SPARE_PARTS_MISMATCH',
          'اختلاف في شمول قطع الغيار (مصنعية فقط مقابل شامل القطع).',
          'Mismatch in spare parts inclusion (labor only vs parts included).'
        );
        continue;
      }
    }

    // Passed all comparability checks!
    exact.push({
      ...baseRecord,
      classification: 'exact_comparable',
      includedInCalculation: true,
    });
  }

  return { exact, alternatives, excluded };
}

// ===== IQR / Trimmed Outlier-Resistant Statistical Engine =====
function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function computeRangeWithOutlierFilter(
  exactItems: MarketEvidenceRecord[],
  spec: ValuationSpecInput
): {
  kept: MarketEvidenceRecord[];
  outliers: MarketEvidenceRecord[];
  range: ValuationRangeResult | null;
} {
  const priced = exactItems
    .filter((e) => typeof e.priceEgpNormalized === 'number' && e.priceEgpNormalized > 0)
    .sort((a, b) => (a.priceEgpNormalized ?? 0) - (b.priceEgpNormalized ?? 0));

  if (priced.length < MIN_INDEPENDENT_COMPARABLES) {
    return { kept: priced, outliers: [], range: null };
  }

  const values = priced.map((p) => p.priceEgpNormalized as number);
  const q1 = percentile(values, 0.25);
  const q3 = percentile(values, 0.75);
  const iqr = q3 - q1;
  const medianRaw = percentile(values, 0.5);

  // Use both IQR fence and relative median fence so small-N extreme spikes (e.g. 95,000 among 11.5k–12.8k) are filtered cleanly
  const lowerFence = Math.max(0, Math.min(q1 - 1.5 * iqr, medianRaw * 0.45));
  const upperFence =
    iqr > 0 ? Math.min(q3 + 1.5 * iqr, medianRaw * 2.2) : medianRaw * 2.2;

  const kept: MarketEvidenceRecord[] = [];
  const outliers: MarketEvidenceRecord[] = [];

  for (const item of priced) {
    const val = item.priceEgpNormalized as number;
    if (priced.length >= 4 && (val < lowerFence || val > upperFence)) {
      outliers.push({
        ...item,
        includedInCalculation: false,
        classification: 'excluded',
        exclusionReasonCode: 'STATISTICAL_OUTLIER',
        exclusionReasonAr: 'سعر شاذ بعيد عن متوسط المقارنات (تم استبعاده لحماية النطاق).',
        exclusionReasonEn: 'Statistical outlier far from central market comparables (filtered).',
      });
    } else {
      kept.push(item);
    }
  }

  if (kept.length < MIN_INDEPENDENT_COMPARABLES) {
    return { kept, outliers, range: null };
  }

  const keptValues = kept.map((k) => k.priceEgpNormalized as number).sort((a, b) => a - b);
  const minEgp = Math.round(keptValues.length >= 5 ? percentile(keptValues, 0.15) : keptValues[0]);
  const medianEgp = Math.round(percentile(keptValues, 0.5));
  const maxEgp = Math.round(
    keptValues.length >= 5 ? percentile(keptValues, 0.85) : keptValues[keptValues.length - 1]
  );

  const unit = spec.pricingUnit || 'unit';
  const unitLabel = PRICING_UNIT_LABELS[unit] || PRICING_UNIT_LABELS.unit;
  const evidenceTypesPresent = Array.from(new Set(kept.map((k) => k.evidenceType))) as MarketEvidenceType[];

  let repairBreakdownNoteAr: string | undefined;
  let repairBreakdownNoteEn: string | undefined;
  if (spec.categoryFamily === 'repair') {
    const partsTxtAr =
      spec.includesSpareParts === 'included'
        ? 'المقارنة شاملة قطع الغيار'
        : spec.includesSpareParts === 'excluded'
          ? 'المقارنة للمصنعية فقط (قطع الغيار تُحسب منفصلة)'
          : 'شمول قطع الغيار غير محدد (لا يُفترض أنه صفر)';
    const visitTxtAr =
      spec.includesVisitFee === 'included'
        ? 'شاملة رسوم الزيارة/الكشف'
        : spec.includesVisitFee === 'excluded'
          ? 'رسوم الزيارة/الكشف والانتقال تُحسب منفصلة'
          : 'رسوم الزيارة والانتقال غير محددة (لا تُفترض صفراً)';
    repairBreakdownNoteAr = `${partsTxtAr} · ${visitTxtAr}.`;

    const partsTxtEn =
      spec.includesSpareParts === 'included'
        ? 'Includes spare parts'
        : spec.includesSpareParts === 'excluded'
          ? 'Labor only (spare parts billed separately)'
          : 'Spare parts inclusion unspecified (not assumed zero)';
    const visitTxtEn =
      spec.includesVisitFee === 'included'
        ? 'includes visit/inspection fee'
        : spec.includesVisitFee === 'excluded'
          ? 'visit/transport fee billed separately'
          : 'visit/transport fee unspecified (not assumed zero)';
    repairBreakdownNoteEn = `${partsTxtEn} · ${visitTxtEn}.`;
  }

  return {
    kept,
    outliers,
    range: {
      minEgp,
      medianEgp,
      maxEgp,
      currency: 'EGP',
      pricingUnit: unit,
      pricingUnitAr: unitLabel.ar,
      pricingUnitEn: unitLabel.en,
      methodVersion: VALUATION_METHOD_VERSION,
      comparableCount: kept.length,
      excludedCount: outliers.length,
      alternativeCount: 0,
      outliersFilteredCount: outliers.length,
      evidenceTypesPresent,
      repairBreakdownNoteAr,
      repairBreakdownNoteEn,
    },
  };
}

// ===== Neutral User Comparison (Asking Price or Budget) =====
export function buildNeutralUserComparison(
  userValue: number | null | undefined,
  purpose: 'have' | 'need',
  range: ValuationRangeResult | null
): ValuationUserComparison | undefined {
  if (userValue === null || userValue === undefined || !Number.isFinite(userValue) || userValue <= 0 || !range) {
    return undefined;
  }
  const cleanVal = Math.round(userValue);
  const labelKind = purpose === 'have' ? 'asking_price' : 'budget';

  if (cleanVal < range.minEgp) {
    if (purpose === 'need') {
      return {
        userValue: cleanVal,
        labelKind,
        relation: 'below_range',
        noteAr: `ميزانيتك (${cleanVal.toLocaleString()} ج.م) أقل من نطاق المقارنات المتاحة (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} ج.م). احتياجك محفوظ كما هو، ويمكنك الاستفادة من بدائل عملية.`,
        noteEn: `Your budget (${cleanVal.toLocaleString()} EGP) is below available market comparables (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} EGP). Your need stays preserved, and practical adjustments can help.`,
        budgetAdjustmentTipsAr: [
          'توسيع المواصفات المقبولة (مثل موديل أقدم بدرجة أو حالة مستعملة بحالة جيدة).',
          'إضافة مقابل لديك للتبادل في «عندي ومحتاج» لتقليل الفارق النقدي أو الاستغناء عنه.',
          'توسيع النطاق الجغرافي أو قبول التنفيذ أونلاين/المرونة في الموعد إن أمكن.',
        ],
        budgetAdjustmentTipsEn: [
          'Consider slightly broader specs (e.g., an earlier model or good used condition).',
          'Pair your need with something you offer in "Have & Need" to reduce any difference.',
          'Expand the geographic area or allow flexible timing/online delivery where possible.',
        ],
      };
    }
    return {
      userValue: cleanVal,
      labelKind,
      relation: 'below_range',
      noteAr: `القيمة التي أدخلتها (${cleanVal.toLocaleString()} ج.م) أقل من نطاق المقارنات المتاحة (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} ج.م)؛ قد يسرّع ذلك التوافق، والقرار دائماً لك.`,
      noteEn: `Your entered value (${cleanVal.toLocaleString()} EGP) is below available market comparables (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} EGP); this may speed up matching, and the choice is always yours.`,
    };
  }

  if (cleanVal > range.maxEgp) {
    return {
      userValue: cleanVal,
      labelKind,
      relation: 'above_range',
      noteAr:
        purpose === 'have'
          ? `السعر الذي حددته (${cleanVal.toLocaleString()} ج.م) أعلى من نطاق المقارنات المتاحة (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} ج.م). لك كامل الحرية في الإبقاء عليه، خاصة إذا كانت حالته أو ملحقاته أفضل.`
          : `ميزانيتك (${cleanVal.toLocaleString()} ج.م) أعلى من نطاق المقارنات المتاحة (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} ج.م)، ما يمنحك خيارات أوسع.`,
      noteEn:
        purpose === 'have'
          ? `Your asking price (${cleanVal.toLocaleString()} EGP) is above available market comparables (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} EGP). You are free to keep it, especially if condition or extras justify it.`
          : `Your budget (${cleanVal.toLocaleString()} EGP) is above available market comparables (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} EGP), giving you broader options.`,
    };
  }

  return {
    userValue: cleanVal,
    labelKind,
    relation: 'within_range',
    noteAr:
      purpose === 'have'
        ? `القيمة التي حددتها (${cleanVal.toLocaleString()} ج.م) تقع ضمن نطاق المقارنات المتاحة (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} ج.م).`
        : `ميزانيتك (${cleanVal.toLocaleString()} ج.م) متوافقة مع نطاق المقارنات المتاحة (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} ج.م).`,
    noteEn:
      purpose === 'have'
        ? `Your asking price (${cleanVal.toLocaleString()} EGP) falls within available market comparables (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} EGP).`
        : `Your budget (${cleanVal.toLocaleString()} EGP) aligns with available market comparables (${range.minEgp.toLocaleString()} – ${range.maxEgp.toLocaleString()} EGP).`,
  };
}

// ===== Freshness & Honest Headline Evaluation =====
function evaluateFreshnessAndStatus(params: {
  range: ValuationRangeResult | null;
  evidence: MarketEvidenceRecord[];
  lastSuccessAt: string | null;
  nowMs: number;
}): {
  status: ValuationStatus;
  freshness: ValuationFreshness;
  headlineStatusAr: string;
  headlineStatusEn: string;
  oldestSourceDate: string | null;
  newestSourceDate: string | null;
  quality: ValuationRecord['quality'];
  qualityReasonsAr: string[];
  qualityReasonsEn: string[];
} {
  const datedEvidence = params.evidence
    .map((e) => e.publishedAt)
    .filter((d): d is string => Boolean(d && /^\d{4}-\d{2}-\d{2}/.test(d)))
    .sort();
  const oldestSourceDate = datedEvidence.length > 0 ? datedEvidence[0] : null;
  const newestSourceDate = datedEvidence.length > 0 ? datedEvidence[datedEvidence.length - 1] : null;

  const qualityReasonsAr: string[] = [];
  const qualityReasonsEn: string[] = [];

  if (!params.range) {
    if (params.evidence.length > 0) {
      qualityReasonsAr.push(
        `توفر ${params.evidence.length} مقارنة موثّقة فقط، وهو أقل من الحد الأدنى (${MIN_INDEPENDENT_COMPARABLES} مقارنات مستقلة) لإظهار نطاق سعري موثوق.`
      );
      qualityReasonsEn.push(
        `Only ${params.evidence.length} verified comparable(s) found — below the minimum (${MIN_INDEPENDENT_COMPARABLES} independent comparables) needed for a reliable range.`
      );
    } else {
      qualityReasonsAr.push('لم تتوفر مقارنات سوق كافية مطابقة لنفس المواصفات والحالة والوحدة.');
      qualityReasonsEn.push('Not enough comparable market listings matching the exact specs, condition, and unit.');
    }
    return {
      status: 'insufficient_data',
      freshness: 'unavailable',
      headlineStatusAr: 'لا تتوفر مقارنات كافية لهذا التقدير — يمكنك تحديد القيمة المناسبة لك بنفسك',
      headlineStatusEn: 'Not enough comparable market data — you can freely set your own value',
      oldestSourceDate,
      newestSourceDate,
      quality: 'insufficient',
      qualityReasonsAr,
      qualityReasonsEn,
    };
  }

  const verifyAgeDays = daysBetween(params.lastSuccessAt, params.nowMs);
  const sourceAgeDays = daysBetween(newestSourceDate, params.nowMs);
  const effectiveAgeDays =
    sourceAgeDays !== null && verifyAgeDays !== null
      ? Math.max(verifyAgeDays, sourceAgeDays)
      : sourceAgeDays ?? verifyAgeDays;

  if (!newestSourceDate) {
    qualityReasonsAr.push('بعض أو كل المصادر لم تتضمن تاريخ نشر صريح؛ يُعرض تاريخ آخر تحقق فقط.');
    qualityReasonsEn.push('Source publish dates were not explicitly provided; only the verification date is shown.');
  }

  if (effectiveAgeDays !== null && effectiveAgeDays > STALE_AFTER_DAYS) {
    qualityReasonsAr.push(`أحدث مقارنة متاحة عمرها أكثر من ${STALE_AFTER_DAYS} يوماً، لذا تُصنّف البيانات كقديمة.`);
    qualityReasonsEn.push(`Newest available comparable is older than ${STALE_AFTER_DAYS} days, so guidance is marked stale.`);
    return {
      status: 'stale',
      freshness: 'stale',
      headlineStatusAr: 'بيانات السوق المتاحة قديمة — استرشادية وغير ملزمة',
      headlineStatusEn: 'Available market data is stale — non-binding guidance only',
      oldestSourceDate,
      newestSourceDate,
      quality: 'low',
      qualityReasonsAr,
      qualityReasonsEn,
    };
  }

  const isFresh =
    verifyAgeDays !== null &&
    verifyAgeDays <= FRESH_WINDOW_DAYS &&
    (sourceAgeDays === null || sourceAgeDays <= FRESH_WINDOW_DAYS) &&
    newestSourceDate !== null;

  const spreadRatio =
    params.range.medianEgp > 0 ? (params.range.maxEgp - params.range.minEgp) / params.range.medianEgp : 0;

  let quality: ValuationRecord['quality'] = 'medium';
  if (params.range.comparableCount >= 5 && spreadRatio <= 0.35 && isFresh) {
    quality = 'high';
    qualityReasonsAr.push(`تستند إلى ${params.range.comparableCount} مقارنات مستقلة حديثة بتشتت سعري منخفض.`);
    qualityReasonsEn.push(`Based on ${params.range.comparableCount} recent independent comparables with tight spread.`);
  } else if (params.range.comparableCount >= MIN_INDEPENDENT_COMPARABLES) {
    quality = spreadRatio > 0.55 || !newestSourceDate ? 'low' : 'medium';
    qualityReasonsAr.push(
      `تستند إلى ${params.range.comparableCount} مقارنات مستقلة (${
        params.range.evidenceTypesPresent.includes('listed_ad') ? 'أسعار معروضة وليست بالضرورة أسعار بيع فعلي' : 'عروض أسعار منشورة'
      }).`
    );
    qualityReasonsEn.push(
      `Based on ${params.range.comparableCount} independent comparables (${
        params.range.evidenceTypesPresent.includes('listed_ad') ? 'listed asking prices, not necessarily completed sales' : 'published service/store offers'
      }).`
    );
    if (spreadRatio > 0.55) {
      qualityReasonsAr.push('التفاوت بين الأسعار المعروضة واسع؛ راجع حالة القطعة أو التفاصيل الدقيقة.');
      qualityReasonsEn.push('Wide price dispersion across listings; double-check exact condition and specs.');
    }
  }

  return {
    status: 'available',
    freshness: isFresh ? 'fresh_updated' : 'available_dated',
    headlineStatusAr: isFresh
      ? 'أسعار استرشادية محدثة من السوق — غير ملزمة'
      : 'أسعار استرشادية للسوق — غير ملزمة',
    headlineStatusEn: isFresh
      ? 'Updated market price guidance — non-binding'
      : 'Market price guidance — non-binding',
    oldestSourceDate,
    newestSourceDate,
    quality,
    qualityReasonsAr,
    qualityReasonsEn,
  };
}

function buildSubjectSummary(spec: ValuationSpecInput): { ar: string; en: string } {
  const parts: string[] = [];
  if (spec.brand?.trim()) parts.push(spec.brand.trim());
  if (spec.model?.trim()) parts.push(spec.model.trim());
  if (spec.trim?.trim()) parts.push(spec.trim.trim());
  if (spec.title?.trim()) {
    const t = spec.title.trim();
    if (!parts.some((p) => t.toLowerCase().includes(p.toLowerCase()))) {
      parts.unshift(t);
    } else if (parts.length === 0) {
      parts.push(t);
    } else if (!parts.join(' ').toLowerCase().includes(t.toLowerCase())) {
      parts.push(t);
    }
  }
  if (spec.year) parts.push(String(spec.year));
  if (spec.specsCapacity?.trim()) parts.push(spec.specsCapacity.trim());
  if (spec.educationSubject?.trim() && !parts.join(' ').includes(spec.educationSubject.trim())) {
    parts.push(spec.educationSubject.trim());
  }
  const base = parts.filter(Boolean).join(' · ') || spec.title || 'عنصر بدون عنوان';
  const condAr =
    spec.condition === 'new'
      ? 'جديد'
      : spec.condition === 'needs_repair'
        ? 'يحتاج صيانة'
        : spec.condition && spec.condition !== 'unspecified'
          ? 'مستعمل'
          : '';
  const condEn =
    spec.condition === 'new'
      ? 'New'
      : spec.condition === 'needs_repair'
        ? 'Needs Repair'
        : spec.condition && spec.condition !== 'unspecified'
          ? 'Used'
          : '';
  return {
    ar: [base, condAr, spec.governorate?.trim()].filter(Boolean).join(' · '),
    en: [base, condEn, spec.governorate?.trim()].filter(Boolean).join(' · '),
  };
}

// ===== Resolve Active Connector =====
function resolveConnector(options?: { useTestConnector?: boolean }): MarketConnector {
  if (options?.useTestConnector && process.env.NODE_ENV !== 'production') {
    return controlledTestConnector;
  }
  return liveGeminiSearchConnector;
}

// ===== Main Entry: Request Market Valuation (Cache + Single-Flight + Persistence) =====
export async function requestMarketValuation(params: {
  spec: ValuationSpecInput;
  ownerAccountId?: string;
  forceRefresh?: boolean;
  priorRecordId?: string;
  useTestConnector?: boolean;
  testScenario?: string;
}): Promise<ValuationRecord> {
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const categoryFamily = inferCategoryFamily(params.spec);
  const spec: ValuationSpecInput = {
    ...params.spec,
    categoryFamily,
    purpose: params.spec.purpose === 'need' ? 'need' : 'have',
    title: sanitizeUntrustedExternalText(params.spec.title || '', 140),
    description: params.spec.description
      ? sanitizeUntrustedExternalText(params.spec.description, 400)
      : undefined,
    currency: (params.spec.currency || 'EGP').toUpperCase(),
    pricingUnit: params.spec.pricingUnit || 'unit',
    isPrivateDraft: Boolean(params.spec.isPrivateDraft || !params.spec.listingId),
  };

  const subject = buildSubjectSummary(spec);
  const connector = resolveConnector({ useTestConnector: params.useTestConnector });
  const connectorKey = connector.isSimulated
    ? `test:${params.testScenario || 'default'}`
    : 'live:google-search';
  const cacheKey = computeValuationCacheKey(spec, connectorKey);

  // 1. Validate category-aware specs (never rejects open-domain items; asks clarifying details instead)
  const validation = validateValuationSpecs(spec);
  if (!validation.sufficient) {
    return {
      id: `val-need-${crypto.randomBytes(4).toString('hex')}`,
      cacheKey,
      ownerAccountId: params.ownerAccountId,
      isPrivateDraft: Boolean(spec.isPrivateDraft),
      listingId: spec.listingId,
      listingVersion: spec.listingVersion,
      listingSide: spec.listingSide,
      purpose: spec.purpose,
      categoryFamily: spec.categoryFamily,
      specInput: spec,
      subjectSummaryAr: subject.ar,
      subjectSummaryEn: subject.en,
      status: 'needs_details',
      freshness: 'unavailable',
      headlineStatusAr: 'نحتاج تفاصيل إضافية لإيجاد مقارنات سوق دقيقة',
      headlineStatusEn: 'Additional details are needed for accurate market comparisons',
      range: null,
      quality: 'insufficient',
      qualityReasonsAr: validation.missingAr,
      qualityReasonsEn: validation.missingEn,
      missingDetailQuestionsAr: validation.missingAr,
      missingDetailQuestionsEn: validation.missingEn,
      evidence: [],
      alternatives: [],
      excludedSamples: [],
      lastSuccessAt: null,
      lastAttemptAt: nowIso,
      lastAttemptErrorAt: null,
      oldestSourceDate: null,
      newestSourceDate: null,
      sourceConnectorName: connector.name,
      isSimulatedTestData: connector.isSimulated,
      methodVersion: VALUATION_METHOD_VERSION,
      cacheHit: false,
    };
  }

  const store = getValuationsStore();

  // 2. Check warm cache or explicitly refreshed prior record
  const explicitPrior =
    params.priorRecordId && store[params.priorRecordId]
      ? store[params.priorRecordId]
      : undefined;
  const cachedExisting =
    (explicitPrior &&
    explicitPrior.isSimulatedTestData === connector.isSimulated &&
    (!explicitPrior.isPrivateDraft || explicitPrior.ownerAccountId === params.ownerAccountId) &&
    (explicitPrior.status === 'available' || explicitPrior.status === 'stale') &&
    explicitPrior.lastSuccessAt
      ? explicitPrior
      : undefined) ||
    Object.values(store).find(
      (v) =>
        v.cacheKey === cacheKey &&
        v.isSimulatedTestData === connector.isSimulated &&
        (!v.isPrivateDraft || v.ownerAccountId === params.ownerAccountId) &&
        (v.status === 'available' || v.status === 'stale') &&
        v.lastSuccessAt
    );

  if (
    !params.forceRefresh &&
    cachedExisting &&
    cachedExisting.lastSuccessAt &&
    nowMs - Date.parse(cachedExisting.lastSuccessAt) < CACHE_TTL_MS
  ) {
    const refreshedFreshness = evaluateFreshnessAndStatus({
      range: cachedExisting.range,
      evidence: cachedExisting.evidence,
      lastSuccessAt: cachedExisting.lastSuccessAt,
      nowMs,
    });
    const cachedReturn: ValuationRecord = {
      ...cachedExisting,
      purpose: spec.purpose,
      specInput: { ...cachedExisting.specInput, userProposedValue: spec.userProposedValue },
      status: refreshedFreshness.status,
      freshness: refreshedFreshness.freshness,
      headlineStatusAr: refreshedFreshness.headlineStatusAr,
      headlineStatusEn: refreshedFreshness.headlineStatusEn,
      userComparison: buildNeutralUserComparison(
        spec.userProposedValue,
        spec.purpose,
        cachedExisting.range
      ),
      cacheHit: true,
    };
    return cachedReturn;
  }

  // 3. Single-flight deduplication for concurrent identical queries
  const flightKey = `${cacheKey}|${spec.listingId || ''}|${params.ownerAccountId || ''}|${params.forceRefresh ? 'rf' : 'std'}`;
  const existingFlight = inflightRequests.get(flightKey);
  if (existingFlight) {
    const result = await existingFlight;
    return {
      ...result,
      userComparison: buildNeutralUserComparison(spec.userProposedValue, spec.purpose, result.range),
      cacheHit: true,
    };
  }

  const runPromise = (async (): Promise<ValuationRecord> => {
    const fetchRes = await connector.fetchComparables(spec, {
      scenario: params.testScenario,
      timeoutMs: 18_000,
    });

    // Failure path: NEVER fabricate prices; NEVER overwrite prior lastSuccessAt with today's date!
    if (!fetchRes.ok) {
      const priorGood = cachedExisting;
      if (priorGood && priorGood.range && priorGood.lastSuccessAt) {
        const preserved: ValuationRecord = {
          ...priorGood,
          status: 'stale',
          freshness: 'stale',
          headlineStatusAr: 'بيانات قديمة محفوظة — تعذر التحديث من المصدر الآن (غير ملزمة)',
          headlineStatusEn: 'Saved prior data — live source unavailable right now (non-binding)',
          lastAttemptAt: nowIso,
          lastAttemptErrorAt: nowIso,
          lastAttemptErrorAr: fetchRes.errorMessageAr,
          lastAttemptErrorEn: fetchRes.errorMessageEn,
          userComparison: buildNeutralUserComparison(
            spec.userProposedValue,
            spec.purpose,
            priorGood.range
          ),
          cacheHit: true,
        };
        store[preserved.id] = preserved;
        persistPlatformState();
        return preserved;
      }

      const failedStatus: ValuationStatus =
        fetchRes.errorCode === 'UNCONFIGURED' ? 'service_unconfigured' : 'source_unavailable';

      const failedRecord: ValuationRecord = {
        id: `val-${crypto.randomBytes(5).toString('hex')}`,
        cacheKey,
        ownerAccountId: params.ownerAccountId,
        isPrivateDraft: Boolean(spec.isPrivateDraft),
        listingId: spec.listingId,
        listingVersion: spec.listingVersion,
        listingSide: spec.listingSide,
        purpose: spec.purpose,
        categoryFamily: spec.categoryFamily,
        specInput: spec,
        subjectSummaryAr: subject.ar,
        subjectSummaryEn: subject.en,
        status: failedStatus,
        freshness: 'unavailable',
        headlineStatusAr:
          failedStatus === 'service_unconfigured'
            ? 'خدمة التحقق من السوق غير مُعدّة حالياً'
            : 'تعذر الوصول لمصدر مقارنات السوق حالياً',
        headlineStatusEn:
          failedStatus === 'service_unconfigured'
            ? 'Market verification service is not configured right now'
            : 'Market comparison source is currently unavailable',
        range: null,
        quality: 'insufficient',
        qualityReasonsAr: [
          fetchRes.errorMessageAr || 'تعذر الوصول لمصدر السوق الخارجي؛ لم نولّد أسعاراً من الذاكرة.',
        ],
        qualityReasonsEn: [
          fetchRes.errorMessageEn || 'External market source unavailable; no prices were fabricated.',
        ],
        missingDetailQuestionsAr: [],
        missingDetailQuestionsEn: [],
        evidence: [],
        alternatives: [],
        excludedSamples: [],
        lastSuccessAt: null,
        lastAttemptAt: nowIso,
        lastAttemptErrorAt: nowIso,
        lastAttemptErrorAr: fetchRes.errorMessageAr,
        lastAttemptErrorEn: fetchRes.errorMessageEn,
        oldestSourceDate: null,
        newestSourceDate: null,
        sourceConnectorName: fetchRes.connectorName,
        isSimulatedTestData: fetchRes.isSimulatedTestData,
        methodVersion: VALUATION_METHOD_VERSION,
        cacheHit: false,
      };
      store[failedRecord.id] = failedRecord;
      persistPlatformState();
      return failedRecord;
    }

    // Success path: Cleanse, dedupe, filter outliers, calculate range
    const cleansed = classifyAndCleanseEvidence(spec, fetchRes.comparables, fetchRes.fetchedAt);
    const stats = computeRangeWithOutlierFilter(cleansed.exact, spec);

    const allExcluded = [...cleansed.excluded, ...stats.outliers];
    if (stats.range) {
      stats.range.excludedCount = allExcluded.length;
      stats.range.alternativeCount = cleansed.alternatives.length;
    }

    const evalMeta = evaluateFreshnessAndStatus({
      range: stats.range,
      evidence: stats.kept,
      lastSuccessAt: fetchRes.fetchedAt,
      nowMs,
    });

    const recordId =
      cachedExisting && cachedExisting.listingId === spec.listingId && cachedExisting.listingSide === spec.listingSide
        ? cachedExisting.id
        : `val-${crypto.randomBytes(5).toString('hex')}`;

    const record: ValuationRecord = {
      id: recordId,
      cacheKey,
      ownerAccountId: params.ownerAccountId,
      isPrivateDraft: Boolean(spec.isPrivateDraft),
      listingId: spec.listingId,
      listingVersion: spec.listingVersion,
      listingSide: spec.listingSide,
      purpose: spec.purpose,
      categoryFamily: spec.categoryFamily,
      specInput: spec,
      subjectSummaryAr: subject.ar,
      subjectSummaryEn: subject.en,
      status: evalMeta.status,
      freshness: evalMeta.freshness,
      headlineStatusAr: evalMeta.headlineStatusAr,
      headlineStatusEn: evalMeta.headlineStatusEn,
      range: stats.range,
      quality: evalMeta.quality,
      qualityReasonsAr: evalMeta.qualityReasonsAr,
      qualityReasonsEn: evalMeta.qualityReasonsEn,
      missingDetailQuestionsAr: [],
      missingDetailQuestionsEn: [],
      userComparison: buildNeutralUserComparison(spec.userProposedValue, spec.purpose, stats.range),
      evidence: stats.kept,
      alternatives: cleansed.alternatives,
      excludedSamples: allExcluded.slice(0, 12),
      lastSuccessAt: stats.range || stats.kept.length > 0 ? fetchRes.fetchedAt : null,
      lastAttemptAt: nowIso,
      lastAttemptErrorAt: null,
      oldestSourceDate: evalMeta.oldestSourceDate,
      newestSourceDate: evalMeta.newestSourceDate,
      sourceConnectorName: fetchRes.connectorName,
      isSimulatedTestData: fetchRes.isSimulatedTestData,
      methodVersion: VALUATION_METHOD_VERSION,
      cacheHit: false,
    };

    store[record.id] = record;

    // If explicitly linked to a public listing (non-private), keep store bounded & persist atomically
    const keys = Object.keys(store);
    if (keys.length > 350) {
      const oldestDraftKey = keys
        .filter((k) => store[k]?.isPrivateDraft)
        .sort((a, b) => Date.parse(store[a]?.lastAttemptAt || '') - Date.parse(store[b]?.lastAttemptAt || ''))[0];
      if (oldestDraftKey) delete store[oldestDraftKey];
    }

    persistPlatformState();
    return record;
  })();

  inflightRequests.set(flightKey, runPromise);
  try {
    return await runPromise;
  } finally {
    inflightRequests.delete(flightKey);
  }
}

// ===== Dual-Side Independent Valuation for «عندي ومحتاج» (Both) =====
export async function requestDualSideValuation(params: {
  offeringSpec?: ValuationSpecInput | null;
  neededSpec?: ValuationSpecInput | null;
  ownerAccountId?: string;
  forceRefresh?: boolean;
  useTestConnector?: boolean;
  offeringTestScenario?: string;
  neededTestScenario?: string;
}): Promise<DualSideValuationResult> {
  const [offering, needed] = await Promise.all([
    params.offeringSpec
      ? requestMarketValuation({
          spec: { ...params.offeringSpec, purpose: 'have', listingSide: 'offering' },
          ownerAccountId: params.ownerAccountId,
          forceRefresh: params.forceRefresh,
          useTestConnector: params.useTestConnector,
          testScenario: params.offeringTestScenario,
        })
      : Promise.resolve(null),
    params.neededSpec
      ? requestMarketValuation({
          spec: { ...params.neededSpec, purpose: 'need', listingSide: 'needed' },
          ownerAccountId: params.ownerAccountId,
          forceRefresh: params.forceRefresh,
          useTestConnector: params.useTestConnector,
          testScenario: params.neededTestScenario,
        })
      : Promise.resolve(null),
  ]);

  // Compute non-binding indicative difference ONLY when both have valid comparable ranges, same currency & unit
  if (
    offering?.range &&
    needed?.range &&
    offering.range.currency === needed.range.currency &&
    offering.range.pricingUnit === needed.range.pricingUnit &&
    (offering.specInput.quantity ?? 1) === (needed.specInput.quantity ?? 1)
  ) {
    const diff = offering.range.medianEgp - needed.range.medianEgp;
    const absDiff = Math.abs(diff);
    return {
      offering,
      needed,
      indicativeDifference: {
        comparable: true,
        differenceMedianEgp: diff,
        noteAr:
          diff === 0
            ? 'الفارق الاسترشادي التقريبي بين متوسطَي الطرفين قريب من التعادل (تقدير غير ملزم ويعتمد على اتفاق الطرفين).'
            : diff > 0
              ? `فارق استرشادي تقريبي (غير ملزم): متوسط ما لديك أعلى بنحو ${absDiff.toLocaleString()} ج.م من متوسط ما تحتاجه. هذا مؤشر فقط وليس تسوية مطلوبة — الاتفاق النهائي بموافقة الطرفين.`
              : `فارق استرشادي تقريبي (غير ملزم): متوسط ما تحتاجه أعلى بنحو ${absDiff.toLocaleString()} ج.م من متوسط ما لديك. هذا مؤشر فقط وليس مبلغاً ملزماً — يمكنك التبادل أو التفاوض بحرية.`,
        noteEn:
          diff === 0
            ? 'Approximate indicative median values are near parity (non-binding; subject to party agreement).'
            : diff > 0
              ? `Non-binding indicative difference: your offering median is roughly ${absDiff.toLocaleString()} EGP above your needed side. Indicator only, not a required settlement.`
              : `Non-binding indicative difference: your needed side median is roughly ${absDiff.toLocaleString()} EGP above your offering. Indicator only, not a binding payment.`,
      },
    };
  }

  return {
    offering,
    needed,
    indicativeDifference: {
      comparable: false,
      differenceMedianEgp: null,
      noteAr:
        'لا يُحسب فارق تلقائي لأن أحد الطرفين لا يتوفر له نطاق كافٍ أو تختلف وحدات التسعير/الكميات؛ كل طرف يُقيّم بشكل مستقل تماماً.',
      noteEn:
        'No automatic difference is computed because one side lacks a sufficient range or pricing units/quantities differ; each side is evaluated independently.',
    },
  };
}

// ===== Read Single Valuation (Respects Private Draft Ownership) =====
export function getValuationByIdForCaller(
  valuationId: string,
  callerAccountId?: string
): { record?: ValuationRecord; error?: string; statusCode?: number } {
  const store = getValuationsStore();
  const record = store[valuationId];
  if (!record) {
    return { error: 'التقدير غير موجود / Valuation record not found.', statusCode: 404 };
  }
  if (record.isPrivateDraft && record.ownerAccountId && record.ownerAccountId !== callerAccountId) {
    return {
      error: 'هذا التقدير خاص بمسودة حساب آخر ولا يمكن الاطلاع عليه / Forbidden: private draft valuation.',
      statusCode: 403,
    };
  }
  return { record };
}

// ===== Batch Listing Summaries (Zero External Searches — Never Leaks Private Drafts!) =====
export function getBatchListingValuationSummaries(listingIds: string[]): Record<string, ValuationListingSummary[]> {
  const store = getValuationsStore();
  const result: Record<string, ValuationListingSummary[]> = {};
  const uniqueIds = Array.from(new Set(listingIds.map((id) => id.trim()).filter(Boolean))).slice(0, 80);

  for (const listingId of uniqueIds) {
    const listing = getListingById(listingId);
    if (!listing) continue;
    const listingVer = listing.version ?? 1;
    const matched: ValuationListingSummary[] = [];

    const candidateIds: Array<{ id?: string; side: 'single' | 'offering' | 'needed' }> = [
      { id: listing.valuationId, side: 'single' },
      { id: listing.offeringValuationId, side: 'offering' },
      { id: listing.neededValuationId, side: 'needed' },
    ];

    const seenValIds = new Set<string>();
    for (const c of candidateIds) {
      if (!c.id || seenValIds.has(c.id)) continue;
      const rec = store[c.id];
      if (!rec || rec.isPrivateDraft) continue;
      seenValIds.add(rec.id);
      matched.push({
        listingId,
        listingVersion: rec.listingVersion ?? listingVer,
        valuationId: rec.id,
        side: c.side,
        status: rec.status,
        freshness: rec.freshness,
        range: rec.range,
        lastSuccessAt: rec.lastSuccessAt,
        newestSourceDate: rec.newestSourceDate,
        sourceConnectorName: rec.sourceConnectorName,
        isSimulatedTestData: rec.isSimulatedTestData,
        versionMatchesListing: (rec.listingVersion ?? listingVer) === listingVer,
      });
    }

    // Also pick up non-private valuations linked directly via listingId
    for (const rec of Object.values(store)) {
      if (rec.isPrivateDraft || rec.listingId !== listingId || seenValIds.has(rec.id)) continue;
      seenValIds.add(rec.id);
      matched.push({
        listingId,
        listingVersion: rec.listingVersion ?? listingVer,
        valuationId: rec.id,
        side: rec.listingSide || 'single',
        status: rec.status,
        freshness: rec.freshness,
        range: rec.range,
        lastSuccessAt: rec.lastSuccessAt,
        newestSourceDate: rec.newestSourceDate,
        sourceConnectorName: rec.sourceConnectorName,
        isSimulatedTestData: rec.isSimulatedTestData,
        versionMatchesListing: (rec.listingVersion ?? listingVer) === listingVer,
      });
    }

    if (matched.length > 0) {
      result[listingId] = matched;
    }
  }

  return result;
}

// ===== Promote Private Draft Valuation to Public Listing Valuation on Explicit Publish =====
export function linkValuationToPublishedListing(params: {
  valuationId?: string;
  listingId: string;
  listingVersion: number;
  side: 'single' | 'offering' | 'needed';
  ownerAccountId: string;
}): void {
  if (!params.valuationId) return;
  const store = getValuationsStore();
  const rec = store[params.valuationId];
  if (!rec) return;
  if (rec.ownerAccountId && rec.ownerAccountId !== params.ownerAccountId) return;
  rec.isPrivateDraft = false;
  rec.listingId = params.listingId;
  rec.listingVersion = params.listingVersion;
  rec.listingSide = params.side;
  persistPlatformState();
}

// ===== Build Valuation Spec Automatically from an Existing Listing (For Quick Compare) =====
export function buildSpecFromListing(
  listingId: string,
  side: 'single' | 'offering' | 'needed' = 'single'
): ValuationSpecInput | null {
  const item = getListingById(listingId);
  if (!item) return null;

  const purpose: 'have' | 'need' =
    side === 'offering' ? 'have' : side === 'needed' ? 'need' : item.door === 'need' ? 'need' : 'have';

  const title =
    side === 'offering'
      ? item.haveSummaryAr || item.titleAr
      : side === 'needed'
        ? item.needSummaryAr || item.titleAr
        : item.titleAr;

  const userProposedValue =
    purpose === 'need'
      ? item.requesterBudgetNebu ?? (item.door === 'need' ? item.valueNebu : null)
      : item.ownerAskingPriceNebu ?? (item.door === 'have' ? item.valueNebu : null);

  const condNorm = normalizeConditionBucket(`${item.conditionNoteAr ?? ''} ${item.descriptionAr}`);
  const condition: ValuationCondition =
    condNorm === 'new'
      ? 'new'
      : condNorm === 'needs_repair'
        ? 'needs_repair'
        : condNorm === 'used'
          ? 'used_good'
          : item.track === 'goods'
            ? 'used_good'
            : 'unspecified';

  const categoryFamily: ValuationCategoryFamily =
    item.track === 'saba'
      ? 'education'
      : item.track === 'rahwan'
        ? 'repair'
        : item.track === 'hamo'
          ? 'service'
          : inferCategoryFamily({ title, description: item.descriptionAr });

  return {
    purpose,
    categoryFamily,
    title,
    description: item.descriptionAr,
    condition,
    defectsOrConditionNote: item.conditionNoteAr,
    pricingUnit: categoryFamily === 'education' ? 'hour_60m' : categoryFamily === 'repair' ? 'visit' : 'unit',
    deliveryOrMode: item.executionMode || 'unspecified',
    governorate: item.governorateAr,
    neighborhood: item.neighborhoodAr,
    currency: 'EGP',
    userProposedValue,
    listingId: item.id,
    listingVersion: item.version ?? 1,
    listingSide: side,
    isPrivateDraft: false,
  };
}

// ===== Daily Scheduled Server Refresh Job (Non-Overlapping, Concurrency-Limited) =====
let dailySchedulerTimer: ReturnType<typeof setInterval> | null = null;
let dailyRunInProgress = false;

export async function runDailyValuationRefreshNow(options?: {
  useTestConnector?: boolean;
  testScenario?: string;
  maxItems?: number;
}): Promise<{
  skippedOverlap: boolean;
  scheduler: ValuationSchedulerState;
  refreshedIds: string[];
}> {
  const scheduler = getValuationSchedulerStore();
  if (dailyRunInProgress) {
    return { skippedOverlap: true, scheduler, refreshedIds: [] };
  }

  dailyRunInProgress = true;
  scheduler.isRunning = true;
  const refreshedIds: string[] = [];
  let successCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  try {
    const store = getValuationsStore();
    const maxItems = Math.max(1, Math.min(options?.maxItems ?? 12, 25));
    const snapshot = getPlatformSnapshot();
    const activeListingIds = new Set(
      snapshot.listings.filter((l) => l.availabilityStatus === 'available').map((l) => l.id)
    );

    // Refresh active public listing valuations and recent non-private cached queries
    const candidates = Object.values(store)
      .filter(
        (v) =>
          !v.isPrivateDraft &&
          v.status !== 'needs_details' &&
          (!v.listingId || activeListingIds.has(v.listingId))
      )
      .sort((a, b) => Date.parse(a.lastAttemptAt || '') - Date.parse(b.lastAttemptAt || ''))
      .slice(0, maxItems);

    for (const rec of candidates) {
      if (rec.isSimulatedTestData && !options?.useTestConnector) {
        skippedCount++;
        continue;
      }
      const updated = await requestMarketValuation({
        spec: rec.specInput,
        ownerAccountId: rec.ownerAccountId,
        forceRefresh: true,
        useTestConnector: options?.useTestConnector ?? rec.isSimulatedTestData,
        testScenario: options?.testScenario,
      });
      if (updated.status === 'available' || updated.status === 'insufficient_data') {
        successCount++;
        refreshedIds.push(updated.id);
      } else {
        failedCount++;
      }
    }

    const nowMs = Date.now();
    scheduler.lastRunAt = new Date(nowMs).toISOString();
    scheduler.lastRunSuccessCount = successCount;
    scheduler.lastRunFailedCount = failedCount;
    scheduler.lastRunSkippedCount = skippedCount;
    scheduler.totalRuns = (scheduler.totalRuns ?? 0) + 1;
    scheduler.nextScheduledAt = new Date(nowMs + scheduler.intervalMs).toISOString();
  } finally {
    scheduler.isRunning = false;
    dailyRunInProgress = false;
    persistPlatformState();
  }

  return { skippedOverlap: false, scheduler, refreshedIds };
}

export function startDailyValuationScheduler(intervalMs = 24 * 60 * 60 * 1000): void {
  const scheduler = getValuationSchedulerStore();
  scheduler.enabled = true;
  scheduler.intervalMs = intervalMs;
  if (!scheduler.nextScheduledAt) {
    scheduler.nextScheduledAt = new Date(Date.now() + intervalMs).toISOString();
  }
  persistPlatformState();

  if (dailySchedulerTimer) return;
  dailySchedulerTimer = setInterval(() => {
    void runDailyValuationRefreshNow({ maxItems: 10 });
  }, intervalMs);
  dailySchedulerTimer.unref?.();
}

export function getValuationServiceStatus(): {
  liveConnectorConfigured: boolean;
  liveConnectorName: string;
  methodVersion: string;
  freshWindowDays: number;
  staleAfterDays: number;
  minIndependentComparables: number;
  savedValuationCount: number;
  scheduler: ValuationSchedulerState;
} {
  const store = getValuationsStore();
  return {
    liveConnectorConfigured: liveGeminiSearchConnector.isConfigured(),
    liveConnectorName: liveGeminiSearchConnector.name,
    methodVersion: VALUATION_METHOD_VERSION,
    freshWindowDays: FRESH_WINDOW_DAYS,
    staleAfterDays: STALE_AFTER_DAYS,
    minIndependentComparables: MIN_INDEPENDENT_COMPARABLES,
    savedValuationCount: Object.keys(store).length,
    scheduler: getValuationSchedulerStore(),
  };
}
