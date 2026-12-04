import { useDialog } from '../utils/useDialog.ts';
import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  Cpu,
  GitBranch,
  Info,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  StopCircle,
  X,
} from 'lucide-react';
import type { EngineProposal, EngineRun, Lang } from '../types.ts';

interface EngineRunPanelProps {
  lang: Lang;
  run: EngineRun;
  busyAction?: boolean;
  compact?: boolean;
  onPause: (runId: string) => void;
  onResume: (runId: string) => void;
  onFinish: (runId: string) => void;
  onEvaluate: (runId: string) => void;
  onAskNasihAboutRun?: (prompt: string) => void;
}

const STATUS_META: Record<
  EngineRun['status'],
  { ar: string; en: string; cls: string }
> = {
  ready: {
    ar: 'جاهز للتشغيل',
    en: 'Ready',
    cls: 'bg-slate-800 text-slate-200 border-slate-600/60',
  },
  evaluating: {
    ar: 'جاري التقييم...',
    en: 'Evaluating...',
    cls: 'bg-sky-950/70 text-sky-200 border-sky-500/50',
  },
  active: {
    ar: 'نشط — يراقب المستجدات',
    en: 'Active — Monitoring',
    cls: 'bg-emerald-950/70 text-emerald-200 border-emerald-500/50',
  },
  awaiting_match: {
    ar: 'نشط — بانتظار طرف متوافق',
    en: 'Active — Awaiting Match',
    cls: 'bg-amber-950/60 text-amber-200 border-amber-500/50',
  },
  matched: {
    ar: 'تم اكتشاف ترشيحات متوافقة',
    en: 'Matches Discovered',
    cls: 'bg-emerald-950/80 text-emerald-200 border-emerald-400/60',
  },
  paused: {
    ar: 'متوقف مؤقتاً',
    en: 'Paused',
    cls: 'bg-slate-800/90 text-slate-300 border-slate-600/60',
  },
  needs_info: {
    ar: 'بحاجة لمعلومات إضافية',
    en: 'Needs More Info',
    cls: 'bg-amber-950/70 text-amber-200 border-amber-500/50',
  },
  finished: {
    ar: 'منتهٍ (التسجيل محفوظ كما هو)',
    en: 'Finished (Listing Preserved)',
    cls: 'bg-slate-900 text-slate-400 border-slate-700',
  },
  error: {
    ar: 'تعذر التقييم',
    en: 'Evaluation Error',
    cls: 'bg-rose-950/70 text-rose-200 border-rose-500/50',
  },
};

function formatTime(iso: string | null, lang: Lang): string {
  if (!iso) return lang === 'ar' ? 'لم يُقيَّم بعد' : 'Not evaluated yet';
  try {
    return new Date(iso).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      hour: '2-digit',
      minute: '2-digit',
      day: 'numeric',
      month: 'short',
    });
  } catch {
    return iso;
  }
}

export const EngineRunPanel: React.FC<EngineRunPanelProps> = ({
  lang,
  run,
  busyAction = false,
  compact = false,
  onPause,
  onResume,
  onFinish,
  onEvaluate,
  onAskNasihAboutRun,
}) => {
  const isAr = lang === 'ar';
  const [modalOpen, setModalOpen] = useState(false);
  useDialog(modalOpen, () => setModalOpen(false));
  const statusMeta = STATUS_META[run.status] ?? STATUS_META.active;

  const actionableProposals = run.proposals.filter((p) => p.status === 'proposed_unapproved');
  const unavailableProposals = run.proposals.filter((p) => p.status !== 'proposed_unapproved');

  const circleProposals = actionableProposals.filter((p) => p.kind === 'proposed_circle');
  const mutualProposals = actionableProposals.filter((p) => p.kind === 'mutual_exchange');
  const directProposals = actionableProposals.filter(
    (p) => p.kind === 'direct_offer' || p.kind === 'direct_request'
  );
  const oneWayProposals = actionableProposals.filter((p) => p.kind === 'one_way_exchange_lead');
  const conditionalProposals = actionableProposals.filter(
    (p) => p.kind === 'conditional_alternative'
  );

  const renderProposalCard = (p: EngineProposal) => {
    const isUnavailable = p.status !== 'proposed_unapproved';
    return (
      <div
        key={p.id}
        className={`rounded-xl border p-3.5 text-sm ${
          isUnavailable
            ? 'border-rose-500/40 bg-rose-950/20 text-slate-200'
            : p.kind === 'proposed_circle'
              ? 'border-amber-400/45 bg-amber-950/20 text-slate-100'
              : p.kind === 'conditional_alternative'
                ? 'border-sky-500/35 bg-slate-900/80 text-slate-100'
                : 'border-emerald-500/35 bg-slate-900/90 text-slate-100'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              <span className="rounded border border-slate-700 bg-slate-800/90 px-2 py-0.5 text-slate-200">
                {p.kind === 'proposed_circle'
                  ? isAr
                    ? 'دائرة مرشحة غير معتمدة'
                    : 'Proposed Unapproved Circle'
                  : p.kind === 'mutual_exchange'
                    ? isAr
                      ? 'تبادل ثنائي مكتمل'
                      : 'Mutual 2-Way Exchange'
                    : p.kind === 'one_way_exchange_lead'
                      ? isAr
                        ? 'طرف محتمل باتجاه واحد'
                        : 'One-Way Exchange Lead'
                      : p.kind === 'conditional_alternative'
                        ? isAr
                          ? 'بديل مشروط'
                          : 'Conditional Alternative'
                        : p.kind === 'direct_offer'
                          ? isAr
                            ? 'عرض مباشر متوافق'
                            : 'Direct Matching Offer'
                          : isAr
                            ? 'احتياج مباشر متوافق'
                            : 'Direct Matching Request'}
              </span>
              <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-slate-400">
                v{p.proposalVersion}
              </span>
              {p.containsDemoData && (
                <span className="rounded border border-amber-500/40 bg-amber-950/60 px-2 py-0.5 text-amber-200">
                  {isAr ? 'يتضمن بيانات عرض تجريبية' : 'Includes Demo Data'}
                </span>
              )}
              {p.requiresFreshApproval && (
                <span className="rounded border border-amber-400/50 bg-amber-900/50 px-2 py-0.5 text-amber-200">
                  {isAr ? 'تتطلب موافقة جديدة' : 'Requires Fresh Review'}
                </span>
              )}
            </div>
            <h4 className="mt-1.5 font-bold text-white leading-snug">
              {isAr ? p.titleAr : p.titleEn}
            </h4>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              {isAr ? p.reasonAr : p.reasonEn}
            </p>
          </div>
        </div>

        {(p.invalidationReasonAr || p.invalidationReasonEn) && (
          <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-950/40 p-2.5 text-xs text-amber-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{isAr ? p.invalidationReasonAr : p.invalidationReasonEn}</span>
          </div>
        )}

        {/* Circle directed legs */}
        {p.circleLegs && p.circleLegs.length > 0 && (
          <div className="mt-3 space-y-1.5 rounded-lg border border-amber-500/30 bg-slate-950/70 p-2.5">
            <div className="text-[11px] font-bold text-amber-300">
              {isAr
                ? `مسار الحلقة الموجه (${p.circleLegs.length} أطراف مسجلين):`
                : `Directed Circle Legs (${p.circleLegs.length} registered parties):`}
            </div>
            {p.circleLegs.map((leg, idx) => (
              <div
                key={`${leg.fromListingId}-${leg.toListingId}-${idx}`}
                className="flex flex-wrap items-center gap-1.5 rounded bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <span className="font-bold text-amber-200">
                  {idx + 1}. {isAr ? leg.fromNameAr : leg.fromNameEn}
                </span>
                <span className="text-slate-400">→</span>
                <span className="font-semibold text-emerald-200">
                  {isAr ? leg.toNameAr : leg.toNameEn}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-200">
                  {isAr ? leg.itemOfferedAr : leg.itemOfferedEn}
                </span>
                {leg.itemValueNebu !== null && (
                  <span className="text-[11px] text-amber-300">
                    ({leg.itemValueNebu.toLocaleString()} {isAr ? 'نبو' : 'Nebu'})
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Matched & Missing/Failed conditions */}
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {p.matchedConditions.length > 0 && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-2.5 text-xs">
              <div className="font-bold text-emerald-300">
                {isAr ? 'الشروط المتحققة' : 'Satisfied Conditions'}
              </div>
              <ul className="mt-1 space-y-1 text-slate-200">
                {p.matchedConditions.slice(0, 4).map((c, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>
                      <strong>{isAr ? c.labelAr : c.labelEn}:</strong>{' '}
                      {isAr ? c.detailAr : c.detailEn}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {p.missingOrFailedConditions.length > 0 && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-2.5 text-xs">
              <div className="font-bold text-rose-300">
                {isAr ? 'شروط غير مستوفاة / تستلزم تعديلاً' : 'Unmet / Conditional Requirements'}
              </div>
              <ul className="mt-1 space-y-1 text-rose-100">
                {p.missingOrFailedConditions.map((c, idx) => (
                  <li key={idx} className="flex items-start gap-1.5">
                    <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>
                      <strong>{isAr ? c.labelAr : c.labelEn}:</strong>{' '}
                      {isAr ? c.detailAr : c.detailEn}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Transparent cost & transport breakdown */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-300">
          <div className="flex flex-wrap items-center gap-3">
            {p.costBreakdown.counterpartyValueNebu !== null && (
              <span>
                {isAr ? 'قيمة الطرف الآخر:' : 'Counterparty value:'}{' '}
                <strong className="text-amber-300">
                  {p.costBreakdown.counterpartyValueNebu.toLocaleString()} {isAr ? 'نبو' : 'Nebu'}
                </strong>
              </span>
            )}
            {p.costBreakdown.valueDifferenceNebu !== null && (
              <span>
                {isAr ? 'فرق القيمة:' : 'Value diff:'}{' '}
                <strong className="text-sky-300">
                  {p.costBreakdown.valueDifferenceNebu > 0 ? '+' : ''}
                  {p.costBreakdown.valueDifferenceNebu.toLocaleString()} {isAr ? 'نبو' : 'Nebu'}
                </strong>
              </span>
            )}
            <span>
              {isAr ? 'الشحن / النقل:' : 'Shipping / Transport:'}{' '}
              <strong className="text-slate-100">
                {p.costBreakdown.estimatedTransportNebu === null ||
                p.costBreakdown.estimatedTransportNebu === 0
                  ? isAr
                    ? 'لا يتطلب شحناً (خدمة / أونلاين / مباشر)'
                    : 'No shipping required (service / remote / direct)'
                  : `${p.costBreakdown.estimatedTransportNebu.toLocaleString()} ${isAr ? 'نبو (تقديري)' : 'Nebu (est.)'}`}
              </strong>
            </span>
          </div>
          <span className="text-[10px] text-slate-400">
            {isAr
              ? 'ترشيح مبدئي فقط — لا يوجد اعتماد أو خصم نبو تلقائي'
              : 'Proposal only — no auto-approval or Nebu deduction'}
          </span>
        </div>
      </div>
    );
  };

  const fullContent = (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300">
              <Cpu className="h-4 w-4 shrink-0" />
              {run.targetType === 'private_search'
                ? isAr
                  ? 'محرك الذكاء الاصطناعي — بحث خاص بحسابك'
                  : 'AI Engine — Account-Private Search'
                : isAr
                  ? 'محرك الذكاء الاصطناعي للفرص والدوائر'
                  : 'AI Opportunity & Circle Engine'}
            </span>
            <span className={`rounded border px-2 py-0.5 text-[11px] font-bold ${statusMeta.cls}`}>
              {isAr ? statusMeta.ar : statusMeta.en}
            </span>
            {run.listingVersion && (
              <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-300">
                {run.listingId} · v{run.listingVersion}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm font-bold text-white break-words">
            {isAr ? run.scopeSummaryAr : run.scopeSummaryEn}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {isAr ? 'آخر تقييم:' : 'Last evaluated:'} {formatTime(run.lastEvaluatedAt, lang)}
            </span>
            <span>
              {isAr ? `عدد التقييمات: ${run.evaluationCount}` : `Evaluations: ${run.evaluationCount}`}
            </span>
            <span>
              {run.aiMode === 'ai_semantic_and_verified'
                ? isAr
                  ? `تحليل دلالي بالذكاء الاصطناعي (${run.aiProviderUsed || 'AI'}) + تحقق قواعدي`
                  : `AI semantic analysis (${run.aiProviderUsed || 'AI'}) + deterministic verification`
                : isAr
                  ? 'مطابقة أساسية بالقواعد المحلية (بدون مزود ذكي)'
                  : 'Local rule-based matching only (no AI provider)'}
            </span>
          </div>
        </div>

        {/* Lifecycle Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {run.status !== 'paused' && run.status !== 'finished' && (
            <>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => onEvaluate(run.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-950/60 px-2.5 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-900/70 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busyAction ? 'animate-spin' : ''}`} />
                {isAr ? 'إعادة تقييم' : 'Re-evaluate'}
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => onPause(run.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                <Pause className="h-3.5 w-3.5" />
                {isAr ? 'إيقاف مؤقت' : 'Pause'}
              </button>
            </>
          )}
          {run.status === 'paused' && (
            <button
              type="button"
              disabled={busyAction}
              onClick={() => onResume(run.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-950/70 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-900/80 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {isAr ? 'استئناف المتابعة' : 'Resume'}
            </button>
          )}
          {run.status !== 'finished' && (
            <button
              type="button"
              disabled={busyAction}
              onClick={() => onFinish(run.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/60 disabled:opacity-50"
            >
              <StopCircle className="h-3.5 w-3.5" />
              {isAr ? 'إنهاء المتابعة' : 'Finish'}
            </button>
          )}
        </div>
      </div>

      {/* Honest AI provider outage / fallback notice */}
      {run.aiMode === 'deterministic_fallback_provider_unavailable' && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/50 bg-amber-950/40 p-3 text-xs text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <div className="font-bold text-amber-200">
              {isAr
                ? 'تنبيه صريح: مزود الذكاء الاصطناعي غير متاح حالياً'
                : 'Honest Notice: AI Provider Currently Unavailable'}
            </div>
            <p className="mt-0.5 leading-relaxed">
              {isAr
                ? run.aiErrorNoticeAr ||
                  'النتائج المعروضة أدناه ناتجة عن المطابقة الأساسية بالقواعد المحلية فقط ولا تُعد تشغيلاً ناجحاً لمزود الذكاء الاصطناعي.'
                : run.aiErrorNoticeEn ||
                  'Results shown below come from local rule-based matching only and are not a live AI semantic provider run.'}
            </p>
          </div>
        </div>
      )}

      {/* Consent scope disclaimer */}
      <div className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 text-[11px] text-slate-300">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
        <span>{isAr ? run.consentScopeAr : run.consentScopeEn}</span>
      </div>

      {/* Needs info questions */}
      {run.status === 'needs_info' && (run.needsInfoQuestionsAr?.length ?? 0) > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-100">
          <div className="font-bold">
            {isAr ? 'مطلوب توضيح إضافي قبل الترشيح:' : 'Additional clarification needed:'}
          </div>
          <ul className="mt-1 list-disc space-y-1 ps-4">
            {(isAr ? run.needsInfoQuestionsAr : run.needsInfoQuestionsEn)?.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Honest awaiting_match empty state (zero fabricated matches) */}
      {actionableProposals.length === 0 && run.status !== 'needs_info' && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-center">
          <p className="text-sm font-bold text-slate-100">
            {isAr
              ? 'لا توجد فرص أو دوائر متوافقة قابلة للتحقق حتى الآن.'
              : 'No verifiable matching opportunities or circles yet.'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {run.status === 'paused'
              ? isAr
                ? 'المتابعة متوقفة مؤقتاً — اضغط «استئناف المتابعة» لاستكمال الاكتشاف التلقائي.'
                : 'Monitoring is paused — click Resume to continue automatic discovery.'
              : run.status === 'finished'
                ? isAr
                  ? 'تم إنهاء متابعة المحرك لهذا التسجيل مع إبقاء التسجيل نفسه محفوظاً.'
                  : 'Engine monitoring finished while keeping your listing intact.'
                : isAr
                  ? 'المحرك نشط على الخادم وسيُعيد التقييم تلقائياً فور تسجيل أي عرض أو احتياج جديد متوافق.'
                  : 'The server engine is active and will automatically re-evaluate whenever a matching listing is added or updated.'}
          </p>
        </div>
      )}

      {/* Separated Proposal Sections */}
      {circleProposals.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
            <GitBranch className="h-4 w-4" />
            {isAr
              ? `دوائر مقترحة قابلة للتحقق (${circleProposals.length}) — بانتظار موافقة جميع الأطراف`
              : `Proposed Verifiable Circles (${circleProposals.length}) — Pending All Approvals`}
          </div>
          <div className="space-y-2.5">{circleProposals.map(renderProposalCard)}</div>
        </div>
      )}

      {mutualProposals.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
            <ArrowLeftRight className="h-4 w-4" />
            {isAr
              ? `تبادلات ثنائية مكتملة (${mutualProposals.length})`
              : `Mutual 2-Way Exchanges (${mutualProposals.length})`}
          </div>
          <div className="space-y-2.5">{mutualProposals.map(renderProposalCard)}</div>
        </div>
      )}

      {directProposals.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-200">
            <CheckCircle2 className="h-4 w-4" />
            {isAr
              ? `عروض واحتياجات مباشرة متوافقة (${directProposals.length})`
              : `Direct Matching Offers & Requests (${directProposals.length})`}
          </div>
          <div className="space-y-2.5">{directProposals.map(renderProposalCard)}</div>
        </div>
      )}

      {oneWayProposals.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-sky-300">
            <Sparkles className="h-4 w-4" />
            {isAr
              ? `أطراف محتملة باتجاه واحد (${oneWayProposals.length}) — ليست تبادلاً ثنائياً مكتملًا بعد`
              : `One-Way Exchange Leads (${oneWayProposals.length}) — Not a Complete Mutual Swap`}
          </div>
          <div className="space-y-2.5">{oneWayProposals.map(renderProposalCard)}</div>
        </div>
      )}

      {conditionalProposals.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            {isAr
              ? `بدائل مشروطة (${conditionalProposals.length}) — تتطلب قبول تعديل شرط أو ميزانية`
              : `Conditional Alternatives (${conditionalProposals.length}) — Require Adjusting a Constraint`}
          </div>
          <div className="space-y-2.5">{conditionalProposals.map(renderProposalCard)}</div>
        </div>
      )}

      {unavailableProposals.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-rose-300">
            <ShieldAlert className="h-4 w-4" />
            {isAr
              ? `ترشيحات سابقة توقّف توفر أحد أطرافها (${unavailableProposals.length})`
              : `Previous Proposals With Unavailable Party (${unavailableProposals.length})`}
          </div>
          <div className="space-y-2.5">{unavailableProposals.map(renderProposalCard)}</div>
        </div>
      )}

      {onAskNasihAboutRun && (
        <div className="flex justify-end border-t border-slate-800 pt-2.5">
          <button
            type="button"
            onClick={() =>
              onAskNasihAboutRun(
                isAr
                  ? `اشرح لي نتائج محرك الذكاء الاصطناعي لـ «${run.scopeSummaryAr}» (الحالة: ${statusMeta.ar}، عدد الترشيحات الفعّالة: ${run.counts.totalActionable}) وما الخطوة التالية المناسبة؟`
                  : `Explain the AI Opportunity Engine results for "${run.scopeSummaryEn}" (status: ${statusMeta.en}, actionable proposals: ${run.counts.totalActionable}) and suggest my next step.`
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-950/60 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-900/70"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {isAr ? 'اسأل ناصح عن هذه النتائج' : 'Ask Nasih About These Results'}
          </button>
        </div>
      )}
    </div>
  );

  if (compact) {
    return (
      <>
        <div className="rounded-xl border border-amber-500/35 bg-slate-900/90 p-3 text-xs text-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Cpu className="h-4 w-4 text-amber-400" />
              <span className="font-bold text-white">
                {isAr ? 'محرك الذكاء الاصطناعي:' : 'AI Engine:'}
              </span>
              <span className={`rounded border px-2 py-0.5 text-[11px] font-bold ${statusMeta.cls}`}>
                {isAr ? statusMeta.ar : statusMeta.en}
              </span>
              <span className="text-slate-300">
                {isAr
                  ? `${run.counts.circles} دوائر · ${run.counts.direct + run.counts.mutual} مطابقات · ${run.counts.oneWayLeads} باتجاه واحد`
                  : `${run.counts.circles} circles · ${run.counts.direct + run.counts.mutual} matches · ${run.counts.oneWayLeads} leads`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
            >
              {isAr ? 'عرض النتائج والتحكم' : 'View Results & Controls'}
            </button>
          </div>
        </div>

        {modalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
          >
            <div className="relative max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={isAr ? 'إغلاق' : 'Close'}
                className="absolute top-4 end-4 rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
              {fullContent}
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <section className="rounded-2xl border border-amber-500/35 bg-slate-900/95 p-4 sm:p-5 shadow-lg">
      {fullContent}
    </section>
  );
};
