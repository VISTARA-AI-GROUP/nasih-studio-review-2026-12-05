import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  Scale,
  ShieldAlert,
} from 'lucide-react';
import type { Lang, MarketEvidenceType, ValuationRecord } from '../types.ts';

export interface ValuationResultCardProps {
  lang: Lang;
  record: ValuationRecord | null;
  loading?: boolean;
  compact?: boolean;
  /** Optional explicit user action to apply a chosen value (NEVER auto-applied) */
  onApplyValue?: (valueEgp: number, record: ValuationRecord) => void;
  /** Optional explicit action to keep user's own price without applying range */
  onKeepOwnPrice?: (record: ValuationRecord) => void;
  /** Optional refresh button callback */
  onRefresh?: (record: ValuationRecord) => void;
  refreshing?: boolean;
  /** Optional label for the apply button */
  applyLabelAr?: string;
  applyLabelEn?: string;
}

function formatEvidenceTypes(types: MarketEvidenceType[], isAr: boolean): string {
  const labels = types.map((t) => {
    if (t === 'listed_ad') {
      return isAr ? 'أسعار معروضة (ليست بالضرورة بيعاً فعلياً)' : 'Listed asking prices (not completed sales)';
    }
    if (t === 'store_or_service_offer') {
      return isAr ? 'عروض متاجر / مقدمي خدمات' : 'Store / service published offers';
    }
    return isAr ? 'صفقات مكتملة موثّقة' : 'Verified completed transactions';
  });
  return labels.join(' · ');
}

function formatDateShort(iso: string | null | undefined, isAr: boolean): string {
  if (!iso) return isAr ? 'غير متوفر' : 'Unavailable';
  return iso.slice(0, 10);
}

export const ValuationResultCard: React.FC<ValuationResultCardProps> = ({
  lang,
  record,
  loading = false,
  compact = false,
  onApplyValue,
  onKeepOwnPrice,
  onRefresh,
  refreshing = false,
  applyLabelAr,
  applyLabelEn,
}) => {
  const isAr = lang === 'ar';
  const [showDetails, setShowDetails] = useState(!compact);
  const [customApplyInput, setCustomApplyInput] = useState('');

  if (loading) {
    return (
      <div
        data-valuation-card="checking"
        className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Loader2 className="h-4 w-4 animate-spin text-[#B8860B] shrink-0" />
          <span>
            {isAr
              ? 'جارٍ التحقق من مقارنات السوق الحديثة وتنقية الأسعار...'
              : 'Checking live market comparables and filtering outliers...'}
          </span>
        </div>
        <p className="text-xs text-slate-500">
          {isAr
            ? 'لا نولّد أسعاراً من الذاكرة؛ يتم البحث وتدقيق المصادر على الخادم الآن.'
            : 'We never fabricate prices from memory; verifying market sources on the server.'}
        </p>
      </div>
    );
  }

  if (!record) return null;

  const isStale = record.status === 'stale' || record.freshness === 'stale';
  const isUnavailable =
    record.status === 'source_unavailable' || record.status === 'service_unconfigured';
  const isNeedsDetails = record.status === 'needs_details';
  const isInsufficient = record.status === 'insufficient_data';

  const statusToneClass = isNeedsDetails
    ? 'border-sky-200 bg-sky-50/50'
    : isStale
      ? 'border-amber-300 bg-amber-50/50'
      : isUnavailable
        ? 'border-rose-200 bg-rose-50/50'
        : isInsufficient
          ? 'border-slate-300 bg-slate-50/70'
          : 'border-slate-200 bg-white';

  const qualityLabel =
    record.quality === 'high'
      ? isAr
        ? 'جودة الدليل: عالية'
        : 'Evidence quality: High'
      : record.quality === 'medium'
        ? isAr
          ? 'جودة الدليل: متوسطة'
          : 'Evidence quality: Medium'
        : record.quality === 'low'
          ? isAr
            ? 'جودة الدليل: منخفضة'
            : 'Evidence quality: Low'
          : isAr
            ? 'أدلة غير كافية'
            : 'Insufficient evidence';

  const dateLineAr = record.lastSuccessAt
    ? `آخر تحقق ناجح: ${formatDateShort(record.lastSuccessAt, true)}${
        record.newestSourceDate ? ` · أحدث مصدر: ${record.newestSourceDate}` : ''
      }`
    : 'لم يتوفر تاريخ تحقق ناجح بعد';
  const dateLineEn = record.lastSuccessAt
    ? `Last verified: ${formatDateShort(record.lastSuccessAt, false)}${
        record.newestSourceDate ? ` · Newest source: ${record.newestSourceDate}` : ''
      }`
    : 'No verified market date available yet';

  return (
    <div
      data-valuation-card={record.status}
      data-valuation-id={record.id}
      className={`rounded-xl border ${statusToneClass} ${
        compact ? 'p-3.5 space-y-2.5' : 'p-4 sm:p-5 space-y-3.5'
      } text-slate-900 min-w-0`}
    >
      {/* Top Status & Subject Line */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-900">
            <Scale className="h-4 w-4 text-[#B8860B] shrink-0" />
            <span className="break-words">
              {isAr ? record.headlineStatusAr : record.headlineStatusEn}
            </span>
          </div>
          <div className="text-xs text-slate-600 break-words">
            {isAr ? record.subjectSummaryAr : record.subjectSummaryEn}
          </div>
        </div>

        {onRefresh && !isNeedsDetails && (
          <button
            type="button"
            disabled={refreshing}
            onClick={() => onRefresh(record)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 shrink-0 min-h-[34px]"
          >
            {refreshing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>{isAr ? 'تحديث المقارنات' : 'Refresh'}</span>
          </button>
        )}
      </div>

      {/* Persistent Compact Non-Binding Notice + Actual Data Date/Status (Mandatory beside every range) */}
      <div
        data-valuation-nonbinding-notice="true"
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-y border-slate-200/80 py-2 text-[11px] text-slate-700"
      >
        <span className="font-semibold text-[#0B1528]">
          {isAr
            ? 'سعر استرشادي غير ملزم — تقييم حاجتك بقرارك'
            : 'Non-binding market guidance — pricing is your decision'}
        </span>
        <span className="inline-flex items-center gap-1 font-mono-num text-slate-500">
          <Clock className="h-3 w-3 shrink-0" />
          <span>{isAr ? dateLineAr : dateLineEn}</span>
        </span>
      </div>

      {/* Simulated Test Connector Disclosure (if ever rendered in test mode) */}
      {record.isSimulatedTestData && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-950">
          {isAr
            ? 'تنبيه: نتيجة اختبار من موصل محاكاة مضبوط وليست أسعار سوق حية.'
            : 'Notice: Simulated test-connector result, not live market prices.'}
        </div>
      )}

      {/* Case 1: Needs Details */}
      {isNeedsDetails && (
        <div className="space-y-2 text-xs text-sky-950">
          <div className="font-semibold">
            {isAr
              ? 'أكمل هذه التفاصيل السريعة للحصول على مقارنات أدق (ويمكنك النشر بدون تقييم متى شئت):'
              : 'Add these quick details for accurate comparisons (you can still publish without valuation anytime):'}
          </div>
          <ul className="space-y-1 list-disc ps-5">
            {(isAr ? record.missingDetailQuestionsAr : record.missingDetailQuestionsEn).map((q, idx) => (
              <li key={idx}>{q}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Case 2: Source Unavailable / Unconfigured */}
      {isUnavailable && !record.range && (
        <div className="flex items-start gap-2 text-xs text-rose-900">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-700" />
          <div className="space-y-1">
            <p className="font-medium">
              {isAr
                ? record.lastAttemptErrorAr || record.qualityReasonsAr[0]
                : record.lastAttemptErrorEn || record.qualityReasonsEn[0]}
            </p>
            <p className="text-slate-600">
              {isAr
                ? 'يمكنك الاستمرار في تسجيل حاجتك وتحديد قيمتك أو ميزانيتك بنفسك دون أي تعطيل.'
                : 'You can continue registering your item/need and set your own price or budget freely.'}
            </p>
          </div>
        </div>
      )}

      {/* Case 3: Insufficient Data (may show 1–2 verified comparables without misleading range) */}
      {isInsufficient && !record.range && (
        <div className="space-y-2 text-xs text-slate-700">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-slate-900">
                {isAr
                  ? 'لا تتوفر مقارنات كافية لإصدار نطاق سعري موثوق.'
                  : 'Not enough comparable market listings to issue a reliable price range.'}
              </p>
              {(isAr ? record.qualityReasonsAr : record.qualityReasonsEn).map((r, i) => (
                <p key={i} className="text-slate-600">
                  {r}
                </p>
              ))}
            </div>
          </div>

          {record.evidence.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1.5">
              <div className="text-[11px] font-bold text-slate-800">
                {isAr
                  ? `مقارنة موثّقة واحدة فقط (${record.evidence.length}) — لا تكفي لتكوين نطاق:`
                  : `Only ${record.evidence.length} verified comparable(s) — insufficient for a range:`}
              </div>
              {record.evidence.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-2 text-[11px]">
                  <a
                    href={ev.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sky-700 hover:underline min-w-0 truncate"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" />
                    <span className="truncate">{ev.title}</span>
                  </a>
                  {ev.priceEgpNormalized !== null && (
                    <span className="font-mono-num font-bold text-slate-900 shrink-0">
                      {ev.priceEgpNormalized.toLocaleString()} {isAr ? 'ج.م' : 'EGP'}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Case 4: Valid Market Guidance Range (Available or Stale prior saved data) */}
      {record.range && (
        <div className="space-y-3">
          {record.lastAttemptErrorAt && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-950">
              {isAr
                ? `تنبيه: تعذر التحديث الحي في آخر محاولة (${formatDateShort(record.lastAttemptErrorAt, true)})؛ نعرض آخر نطاق موثّق بتاريخه الفعلي دون تغيير التاريخ.`
                : `Note: Live refresh failed on last attempt (${formatDateShort(record.lastAttemptErrorAt, false)}); showing prior verified range with its original date.`}
            </div>
          )}

          {/* Range Figures Grid */}
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-center">
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500">{isAr ? 'الحد الأدنى' : 'Low'}</div>
              <div className="mt-0.5 font-mono-num text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {record.range.minEgp.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500">{isAr ? 'ج.م' : 'EGP'}</div>
            </div>
            <div className="min-w-0 border-x border-slate-200 px-1">
              <div className="text-[11px] font-semibold text-[#B8860B]">
                {isAr ? 'الوسيط الاسترشادي' : 'Median'}
              </div>
              <div
                data-valuation-median={record.range.medianEgp}
                className="mt-0.5 font-mono-num text-base sm:text-lg font-extrabold text-[#0B1528] truncate"
              >
                {record.range.medianEgp.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-600">
                {isAr ? record.range.pricingUnitAr : record.range.pricingUnitEn}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] text-slate-500">{isAr ? 'الحد الأعلى' : 'High'}</div>
              <div className="mt-0.5 font-mono-num text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {record.range.maxEgp.toLocaleString()}
              </div>
              <div className="text-[10px] text-slate-500">{isAr ? 'ج.م' : 'EGP'}</div>
            </div>
          </div>

          {/* Quiet Typographic Metadata Line (Zero-Pill Discipline) */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600">
            <span className="font-semibold text-slate-800">{qualityLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              {isAr
                ? `${record.range.comparableCount} مقارنات مستقلة`
                : `${record.range.comparableCount} independent comparables`}
            </span>
            {record.range.excludedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">
                  {isAr
                    ? `استُبعد ${record.range.excludedCount} غير مطابق/شاذ`
                    : `${record.range.excludedCount} filtered/excluded`}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{formatEvidenceTypes(record.range.evidenceTypesPresent, isAr)}</span>
          </div>

          {/* Repair Breakdown Note */}
          {(record.range.repairBreakdownNoteAr || record.range.repairBreakdownNoteEn) && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
              <span className="font-semibold text-slate-900">
                {isAr ? 'تفصيل عناصر الصيانة: ' : 'Repair scope: '}
              </span>
              {isAr ? record.range.repairBreakdownNoteAr : record.range.repairBreakdownNoteEn}
            </div>
          )}

          {/* Neutral Comparison vs User Asking Price or Budget */}
          {record.userComparison && (
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs space-y-1.5">
              <div className="flex items-start gap-2">
                <Info className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
                <p className="text-slate-800 leading-relaxed">
                  {isAr ? record.userComparison.noteAr : record.userComparison.noteEn}
                </p>
              </div>
              {record.userComparison.budgetAdjustmentTipsAr &&
                record.userComparison.budgetAdjustmentTipsAr.length > 0 && (
                  <ul className="list-disc ps-6 text-[11px] text-slate-600 space-y-0.5">
                    {(isAr
                      ? record.userComparison.budgetAdjustmentTipsAr
                      : record.userComparison.budgetAdjustmentTipsEn ?? []
                    ).map((tip, idx) => (
                      <li key={idx}>{tip}</li>
                    ))}
                  </ul>
                )}
            </div>
          )}

          {/* Explicit Decision Controls (NEVER auto-fill or force price) */}
          {onApplyValue && (
            <div className="rounded-lg border border-amber-300/80 bg-amber-50/40 p-3 space-y-2.5">
              <div className="text-[11px] font-bold text-slate-900">
                {isAr
                  ? 'قرارك الاختياري (لا نملأ السعر تلقائياً):'
                  : 'Your Optional Choice (we never auto-fill your price):'}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-apply-valuation-median="true"
                  onClick={() => onApplyValue(record.range!.medianEgp, record)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3 py-2 text-xs font-bold text-[#F5D061] hover:bg-slate-800 transition-colors min-h-[38px]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {isAr
                      ? applyLabelAr || `استخدام الوسيط (${record.range.medianEgp.toLocaleString()} ج.م)`
                      : applyLabelEn || `Use Median (${record.range.medianEgp.toLocaleString()} EGP)`}
                  </span>
                </button>

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    value={customApplyInput}
                    onChange={(e) => setCustomApplyInput(e.target.value)}
                    placeholder={isAr ? 'أو أدخل رقمك' : 'Or custom EGP'}
                    className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num text-xs text-slate-900 focus:border-slate-900 focus:outline-none min-h-[38px]"
                  />
                  <button
                    type="button"
                    disabled={!customApplyInput || Number(customApplyInput) <= 0}
                    onClick={() => {
                      const v = Math.round(Number(customApplyInput));
                      if (Number.isFinite(v) && v > 0) {
                        onApplyValue(v, record);
                      }
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 min-h-[38px]"
                  >
                    {isAr ? 'اعتماد رقمي' : 'Use Mine'}
                  </button>
                </div>

                {onKeepOwnPrice && (
                  <button
                    type="button"
                    onClick={() => onKeepOwnPrice(record)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px]"
                  >
                    {isAr ? 'الاحتفاظ بسعري / بدون تعديل' : 'Keep My Own Price'}
                  </button>
                )}
              </div>
              <p className="text-[10px] text-slate-500">
                {isAr
                  ? 'القيمة بالجنيه المصري للاسترشاد بالسوق فقط ولا تمثل رصيداً مالياً أو التزاماً بتحويل نقدي.'
                  : 'EGP figures are market guidance only and do not represent wallet balance or cash convertibility.'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Expandable Evidence Sources, Alternatives & Quality Reasons */}
      {(record.evidence.length > 0 ||
        record.alternatives.length > 0 ||
        record.qualityReasonsAr.length > 0) && (
        <div className="border-t border-slate-200/80 pt-2">
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-950"
          >
            {showDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>
              {isAr
                ? `تفاصيل المصادر والأدلة (${record.evidence.length})`
                : `Sources & Evidence Details (${record.evidence.length})`}
            </span>
          </button>

          {showDetails && (
            <div className="mt-2.5 space-y-3 text-xs">
              {record.qualityReasonsAr.length > 0 && (
                <ul className="space-y-1 text-[11px] text-slate-600 list-disc ps-5">
                  {(isAr ? record.qualityReasonsAr : record.qualityReasonsEn).map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              )}

              {record.evidence.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-800">
                    {isAr
                      ? 'المصادر المعتمدة في الحساب (إعلانات خارجية للاسترشاد فقط وليست تسجيلات داخل المنصة):'
                      : 'Verified Sources Used (external price references only — not registered platform listings):'}
                  </div>
                  <div className="space-y-1.5">
                    {record.evidence.slice(0, 6).map((ev) => (
                      <div
                        key={ev.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <a
                            href={ev.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-sky-800 hover:underline break-words"
                          >
                            <ExternalLink className="h-3 w-3 shrink-0" />
                            <span>{ev.title}</span>
                          </a>
                          <div className="text-[10px] text-slate-500">
                            {ev.sourceName}
                            {ev.locationLabel ? ` · ${ev.locationLabel}` : ''}
                            {ev.publishedAt ? ` · ${isAr ? 'تاريخ المصدر' : 'Source date'}: ${ev.publishedAt}` : ''}
                          </div>
                        </div>
                        {ev.priceEgpNormalized !== null && (
                          <div className="font-mono-num text-xs font-bold text-slate-900 shrink-0">
                            {ev.priceEgpNormalized.toLocaleString()} {isAr ? 'ج.م' : 'EGP'}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {record.alternatives.length > 0 && (
                <div className="space-y-1.5 border-t border-slate-100 pt-2">
                  <div className="text-[11px] font-bold text-amber-900">
                    {isAr
                      ? 'بدائل أقل تشابهاً (مفصولة ولم تُدمج في النطاق الأساسي):'
                      : 'Less-Similar Alternatives (separated and excluded from primary range):'}
                  </div>
                  {record.alternatives.slice(0, 3).map((alt) => (
                    <div
                      key={alt.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-amber-200/70 bg-amber-50/40 px-2.5 py-1.5 text-[11px]"
                    >
                      <div className="min-w-0">
                        <a
                          href={alt.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-slate-800 hover:underline break-words"
                        >
                          {alt.title}
                        </a>
                        <div className="text-[10px] text-amber-900">
                          {isAr ? alt.exclusionReasonAr : alt.exclusionReasonEn}
                        </div>
                      </div>
                      {alt.priceEgpNormalized !== null && (
                        <span className="font-mono-num font-semibold text-slate-800 shrink-0">
                          {alt.priceEgpNormalized.toLocaleString()} {isAr ? 'ج.م' : 'EGP'}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="text-[10px] text-slate-400">
                {isAr
                  ? `منهجية الحساب: ${record.methodVersion} · المصدر: ${record.sourceConnectorName}`
                  : `Method: ${record.methodVersion} · Connector: ${record.sourceConnectorName}`}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
