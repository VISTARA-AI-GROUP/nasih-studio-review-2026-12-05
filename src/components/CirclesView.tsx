import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Coins,
  Lock,
  MessageCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { AccessTier, CircleRecord, Lang, UserRole } from '../types.ts';

interface CirclesViewProps {
  lang: Lang;
  role: UserRole;
  accessTier: AccessTier;
  canInteractCircles: boolean;
  circlesAnonymised?: boolean;
  walletAvailableNebu: number | null;
  circles: CircleRecord[];
  onApproveCircle: (circleId: string) => Promise<void>;
  onSimulateReplacement: (circleId: string) => Promise<void>;
  onSubmitObjection: (circleId: string, reason: string) => Promise<void>;
  onAskNasih: (prompt: string) => void;
  onRequestTierUpgrade: () => void;
}

const CircleNebuFlowAnimator: React.FC<{
  circle: CircleRecord;
  lang: Lang;
}> = ({ circle, lang }) => {
  const [previewFlow, setPreviewFlow] = useState(false);

  const payers = circle.participants.filter((p) => p.nebuDifference > 0);
  const receivers = circle.participants.filter((p) => p.nebuDifference < 0);
  const totalTransferNebu = payers.reduce((sum, p) => sum + p.nebuDifference, 0);

  const isActivated = circle.status === 'activated';
  const isReplacement = circle.status === 'replacement_found';
  const isDisputed = circle.status === 'disputed';
  const isFlowing = isActivated || previewFlow;
  const isRtl = lang === 'ar';

  const tokenStartProp = isRtl ? { right: '8%' } : { left: '8%' };
  const tokenAnimateProp = isRtl ? { right: ['8%', '82%'] } : { left: ['8%', '82%'] };

  const statusBanner = isActivated
    ? {
        bg: 'bg-emerald-50/70 border-emerald-200',
        titleColor: 'text-emerald-900',
        titleAr: 'تدفق تسوية نبو نشط — جميع الأطراف وافقوا صراحةً',
        titleEn: 'Nebu Settlement Active — Unanimous Explicit Approval',
        descAr: 'تتحرك فروق نبو عبر خزنة الضمان نحو الطرف المستحق فور توثيق المعاينة والتسليم.',
        descEn: 'Nebu differences flow safely through escrow to recipients once inspection & handover are verified.',
      }
    : isDisputed
      ? {
          bg: 'bg-rose-50/70 border-rose-200',
          titleColor: 'text-rose-900',
          titleAr: 'تجميد جزئي للجزء محل الاعتراض فقط',
          titleEn: 'Targeted Freeze on Disputed Segment Only',
          descAr: 'تُجمَّد قيمة الجزء محل النزاع داخل خزنة نبو حتى صدور قرار مسبب، وتبقى حقوق الملتزمين محمية.',
          descEn: 'Only the disputed portion stays frozen inside Nebu escrow pending review; compliant parties stay protected.',
        }
      : isReplacement
        ? {
            bg: 'bg-amber-50/80 border-amber-300',
            titleColor: 'text-amber-950',
            titleAr: 'تعثر حلقة وإعادة توجيه نبو إلى بديل جديد',
            titleEn: 'Broken Link Detected — Rerouting Nebu to Replacement',
            descAr: 'تبقى أرصدة نبو محجوزة بأمان دون خصم نهائي حتى يوافق جميع الأطراف على النسخة الجديدة.',
            descEn: 'Nebu funds stay safely held with no final deduction until everyone approves the new version.',
          }
        : {
            bg: 'bg-slate-50/80 border-slate-200',
            titleColor: 'text-slate-900',
            titleAr: previewFlow
              ? 'معاينة محاكاة انتقال نبو عند التفعيل'
              : 'مسار انتقال نبو جاهز — بانتظار موافقة الجميع (الكل أو لا شيء)',
            titleEn: previewFlow
              ? 'Previewing Nebu Transfer Upon Activation'
              : 'Nebu Transfer Path Ready — Awaiting Unanimous Approval',
            descAr: 'لا يتحرك أي رصيد نبو قبل اكتمال الموافقات الصريحة على نفس النسخة.',
            descEn: 'No Nebu balance moves until every party explicitly approves the exact same version.',
          };

  return (
    <div className={`border-b px-6 py-4 transition-colors ${statusBanner.bg}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <div className={`flex items-center gap-1.5 text-xs font-bold ${statusBanner.titleColor}`}>
            {isDisputed ? (
              <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
            ) : isReplacement ? (
              <RefreshCw className="h-4 w-4 text-amber-700 animate-spin shrink-0" style={{ animationDuration: '5s' }} />
            ) : (
              <Coins className="h-4 w-4 text-amber-600 shrink-0" />
            )}
            <span>{lang === 'ar' ? statusBanner.titleAr : statusBanner.titleEn}</span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-600">
            {lang === 'ar' ? statusBanner.descAr : statusBanner.descEn}
          </p>
        </div>

        {circle.status === 'awaiting_approvals' && (
          <button
            type="button"
            onClick={() => setPreviewFlow((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
              previewFlow
                ? 'border-emerald-600 bg-emerald-700 text-white'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
            }`}
          >
            <Play className="h-3 w-3" />
            <span>
              {previewFlow
                ? lang === 'ar'
                  ? 'إيقاف المعاينة'
                  : 'Stop Preview'
                : lang === 'ar'
                  ? 'معاينة حركة نبو'
                  : 'Preview Nebu Flow'}
            </span>
          </button>
        )}
      </div>

      {/* 3-Column Visual Transfer Stage: Payers -> Escrow Vault -> Receivers */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-11 items-center">
        {/* Stage 1: Paying Parties */}
        <div className="md:col-span-3 rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
          <div className="text-[11px] font-semibold text-amber-800">
            {lang === 'ar' ? 'دافع فارق نبو' : 'Nebu Payer(s)'}
          </div>
          {payers.length > 0 ? (
            payers.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 truncate">
                  {lang === 'ar' ? p.nameAr : p.nameEn}
                </span>
                <span className="font-mono-num font-bold text-amber-800 whitespace-nowrap shrink-0">
                  +{p.nebuDifference.toLocaleString()}
                </span>
              </div>
            ))
          ) : (
            <div className="text-xs text-slate-500">
              {lang === 'ar' ? 'تبادل متوازن (0 فرق)' : 'Balanced swap (0 diff)'}
            </div>
          )}
        </div>

        {/* First Animated Flow Track (Payer -> Escrow) */}
        <div className="md:col-span-2 relative h-9 flex items-center justify-center overflow-hidden">
          <div
            className={`w-full border-t-2 ${
              isDisputed
                ? 'border-dashed border-rose-300'
                : isReplacement
                  ? 'border-dashed border-amber-400'
                  : isFlowing
                    ? 'border-emerald-400'
                    : 'border-dashed border-slate-300'
            }`}
          />
          <AnimatePresence>
            {isFlowing && totalTransferNebu > 0 && (
              <>
                {[0, 0.9].map((delay) => (
                  <motion.div
                    key={`in-${delay}-${lang}`}
                    initial={{ opacity: 0, ...tokenStartProp }}
                    animate={{
                      opacity: [0, 1, 1, 0],
                      ...tokenAnimateProp,
                    }}
                    exit={{ opacity: 0 }}
                    transition={{
                      duration: 1.8,
                      repeat: Infinity,
                      delay,
                      ease: 'easeInOut',
                    }}
                    className="absolute top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full bg-[#D4AF37] text-[#0B1528] shadow-md border border-amber-200"
                  >
                    <Coins className="h-3.5 w-3.5" />
                  </motion.div>
                ))}
              </>
            )}
            {isReplacement && (
              <motion.div
                key="reroute-in"
                animate={{ x: [0, -4, 4, 0] }}
                transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute top-1/2 -translate-y-1/2 rounded-md bg-amber-100 border border-amber-400 px-2 py-0.5 text-[10px] font-bold text-amber-950 whitespace-nowrap"
              >
                {lang === 'ar' ? 'إعادة ربط' : 'Rerouting'}
              </motion.div>
            )}
            {isDisputed && (
              <motion.div
                key="dispute-in"
                animate={{ scale: [1, 1.06, 1] }}
                transition={{ duration: 1.8, repeat: Infinity }}
                className="absolute top-1/2 -translate-y-1/2 rounded-md bg-rose-100 border border-rose-300 px-2 py-0.5 text-[10px] font-bold text-rose-800 whitespace-nowrap"
              >
                {lang === 'ar' ? 'محجوز بأمان' : 'Safely Held'}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Stage 2: Central Nebu Escrow Vault */}
        <motion.div
          animate={
            isActivated
              ? { scale: [1, 1.025, 1] }
              : isReplacement
                ? { x: [0, -3, 3, -2, 2, 0] }
                : { scale: 1, x: 0 }
          }
          transition={{
            duration: isReplacement ? 0.65 : 2.2,
            repeat: isActivated ? Infinity : 0,
            ease: 'easeInOut',
          }}
          className={`md:col-span-1 flex flex-col items-center justify-center rounded-xl border px-2.5 py-2.5 text-center ${
            isDisputed
              ? 'border-rose-400 bg-rose-700 text-white'
              : isReplacement
                ? 'border-amber-400 bg-amber-950 text-[#F5D061]'
                : isFlowing
                  ? 'border-emerald-400 bg-[#0B1528] text-white shadow-md'
                  : 'border-slate-300 bg-[#0B1528] text-white'
          }`}
        >
          {isDisputed ? (
            <Lock className="h-4 w-4 text-rose-100" />
          ) : (
            <ShieldCheck className="h-4 w-4 text-[#F5D061]" />
          )}
          <div className="mt-1 text-[10px] font-bold leading-tight">
            {lang === 'ar' ? 'خزنة نبو' : 'Nebu Vault'}
          </div>
          <div className="font-mono-num text-[11px] font-extrabold text-[#F5D061]">
            {(totalTransferNebu > 0 ? totalTransferNebu : circle.guaranteeHoldNebu).toLocaleString()}
          </div>
        </motion.div>

        {/* Second Animated Flow Track (Escrow -> Receiver) */}
        <div className="md:col-span-2 relative h-9 flex items-center justify-center overflow-hidden">
          <div
            className={`w-full border-t-2 ${
              isDisputed
                ? 'border-dashed border-rose-400'
                : isReplacement
                  ? 'border-dashed border-amber-400'
                  : isFlowing
                    ? 'border-emerald-500'
                    : 'border-dashed border-slate-300'
            }`}
          />
          <AnimatePresence>
            {isFlowing && totalTransferNebu > 0 && (
              <>
                {[0.45, 1.35].map((delay) => (
                  <motion.div
                    key={`out-${delay}-${lang}`}
                    initial={{ opacity: 0, ...tokenStartProp }}
                    animate={{
                      opacity: [0, 1, 1, 0],
                      ...tokenAnimateProp,
                    }}
                    exit={{ opacity: 0 }}
                    transition={{
                      duration: 1.8,
                      repeat: Infinity,
                      delay,
                      ease: 'easeInOut',
                    }}
                    className="absolute top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white shadow-md border border-emerald-200"
                  >
                    <Coins className="h-3.5 w-3.5" />
                  </motion.div>
                ))}
              </>
            )}
            {isDisputed && (
              <motion.div
                key="frozen-out"
                animate={{ scale: [1, 1.07, 1] }}
                transition={{ duration: 1.6, repeat: Infinity }}
                className="absolute top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-md bg-rose-700 px-2 py-0.5 text-[10px] font-bold text-white whitespace-nowrap"
              >
                <Lock className="h-2.5 w-2.5" />
                <span>{lang === 'ar' ? 'مجمّد للفحص' : 'Frozen'}</span>
              </motion.div>
            )}
            {isReplacement && (
              <motion.div
                key="new-v-out"
                animate={{ opacity: [0.6, 1, 0.6] }}
                transition={{ duration: 1.8, repeat: Infinity }}
                className="absolute top-1/2 -translate-y-1/2 rounded-md bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white whitespace-nowrap"
              >
                {lang === 'ar' ? `بانتظار v${circle.version}` : `Pending v${circle.version}`}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Stage 3: Receiving Parties */}
        <div className="md:col-span-3 rounded-xl border border-slate-200 bg-white p-3 space-y-1.5">
          <div className="text-[11px] font-semibold text-emerald-800">
            {lang === 'ar' ? 'مستلم تسوية نبو' : 'Nebu Recipient(s)'}
          </div>
          {receivers.length > 0 ? (
            receivers.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 truncate">
                  {lang === 'ar' ? p.nameAr : p.nameEn}
                </span>
                <span className="font-mono-num font-bold text-emerald-700 whitespace-nowrap shrink-0">
                  {Math.abs(p.nebuDifference).toLocaleString()} {lang === 'ar' ? 'نبو' : 'Nebu'}
                </span>
              </div>
            ))
          ) : (
            <div className="text-xs text-slate-500">
              {lang === 'ar' ? 'استلام عيني مباشر' : 'Direct item exchange'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const CirclesView: React.FC<CirclesViewProps> = ({
  lang,
  role: _role,
  accessTier: _accessTier,
  canInteractCircles,
  circlesAnonymised = false,
  walletAvailableNebu,
  circles,
  onApproveCircle,
  onSimulateReplacement,
  onSubmitObjection,
  onAskNasih,
  onRequestTierUpgrade,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [objectionTarget, setObjectionTarget] = useState<string | null>(null);
  const [objectionReason, setObjectionReason] = useState('');

  const handleApprove = async (id: string) => {
    if (!canInteractCircles) {
      onRequestTierUpgrade();
      return;
    }
    setBusyId(id);
    try {
      await onApproveCircle(id);
    } finally {
      setBusyId(null);
    }
  };

  const handleReplace = async (id: string) => {
    if (!canInteractCircles) {
      onRequestTierUpgrade();
      return;
    }
    setBusyId(id);
    try {
      await onSimulateReplacement(id);
    } finally {
      setBusyId(null);
    }
  };

  const handleObject = async (id: string) => {
    if (!canInteractCircles) {
      onRequestTierUpgrade();
      return;
    }
    if (!objectionReason.trim()) return;
    setBusyId(id);
    try {
      await onSubmitObjection(id, objectionReason.trim());
      setObjectionReason('');
      setObjectionTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  const statusText = (status: CircleRecord['status']) => {
    if (status === 'activated') {
      return lang === 'ar' ? 'مفعّلة (اكتملت كل الموافقات)' : 'Activated (All Approved)';
    }
    if (status === 'replacement_found') {
      return lang === 'ar'
        ? 'تم إيجاد بديل — إصدار جديد يتطلب موافقة الجميع مجدداً'
        : 'Replacement Found — New Version Needs Fresh Approvals';
    }
    if (status === 'disputed') {
      return lang === 'ar'
        ? 'اعتراض قيد المراجعة (تجميد الجزء محل النزاع فقط)'
        : 'Objection Under Review (Only Disputed Part Frozen)';
    }
    return lang === 'ar'
      ? 'بانتظار الموافقة الصريحة على نفس النسخة'
      : 'Awaiting Explicit Approval on Same Version';
  };

  return (
    <section className="space-y-4 sm:space-y-5">
      <div className="border-b border-slate-200 pb-3 sm:pb-4 flex flex-col gap-2.5 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            {lang === 'ar' ? 'محرك الفرص والدوائر متعددة الأطراف' : 'Opportunity Engine & Multi-Party Circles'}
          </h2>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            {lang === 'ar'
              ? 'اتفاق واحد واضح يوافق الجميع على نسخته نفسها. التفعيل «كله أو لا شيء»، وأي تعديل جوهري أو بديل لحلقة مكسورة يُنشئ نسخة جديدة وموافقات جديدة.'
              : 'One clear agreement where every party approves the exact same version. Activation is all-or-nothing, and any replacement creates a new version requiring fresh unanimous approval.'}
          </p>
        </div>
        <div className="text-xs text-slate-500">
          {lang === 'ar'
            ? 'الصمت أو قراءة الرسالة لا يُعدّان موافقة'
            : 'Silence or reading a message never counts as approval'}
        </div>
      </div>

      {(!canInteractCircles || circlesAnonymised) && (
        <div
          data-circles-restricted-banner="true"
          className="rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between text-xs text-amber-950"
        >
          <div className="space-y-0.5">
            <div className="font-bold">
              {lang === 'ar'
                ? 'عرض الدوائر مجهول الهوية — التفاعل والتفاوض يتطلبان توثيق الهوية (KYC)'
                : 'Anonymised Circles View — Interaction & Negotiation Require Approved KYC'}
            </div>
            <p className="leading-relaxed">
              {lang === 'ar'
                ? 'بيانات الأطراف محجوبة لحماية الخصوصية. يمكنك استكشاف بنية الدائرة أو سؤال «ناصح» للشرح، وللاعتماد أو التفاوض يلزم استكمال تحقق الهوية (المستوى 3).'
                : 'Participant identities are anonymised for privacy. You can inspect circle mechanics or ask Nasih; explicit approval and negotiation require approved KYC (Level 3).'}
            </p>
          </div>
          <button
            type="button"
            onClick={onRequestTierUpgrade}
            className="rounded-lg bg-[#0B1528] px-3.5 py-2 text-xs font-semibold text-[#F5D061] hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {lang === 'ar' ? 'عرض خطوة التحقق المطلوبة' : 'View Required Verification'}
          </button>
        </div>
      )}

      <div className="space-y-4 sm:space-y-5">
        {circles.map((circle) => {
          const userPart = circle.participants.find((p) => p.isCurrentUser);
          const approvedCount = circle.participants.filter((p) => p.approvedVersion).length;

          return (
            <article
              key={circle.id}
              className="rounded-xl border border-slate-200 bg-white overflow-hidden"
            >
              {/* Circle header (side-by-side from sm:640px+ so action buttons stay clear of bottom floating Nasih) */}
              <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono-num font-semibold text-slate-800">
                      {lang === 'ar' ? `النسخة v${circle.version}` : `Version v${circle.version}`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        circle.status === 'activated'
                          ? 'text-emerald-700 font-medium'
                          : circle.status === 'disputed'
                            ? 'text-rose-700 font-medium'
                            : 'text-amber-700 font-medium'
                      }
                    >
                      {statusText(circle.status)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">
                      {approvedCount}/{circle.participants.length}{' '}
                      {lang === 'ar' ? 'موافقات صريحة' : 'explicit approvals'}
                    </span>
                  </div>
                  <h3 className="mt-1.5 text-lg font-bold text-slate-900">
                    {lang === 'ar' ? circle.titleAr : circle.titleEn}
                  </h3>
                  <p className="mt-1 text-sm text-slate-600">
                    {lang === 'ar' ? circle.summaryAr : circle.summaryEn}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onAskNasih(
                        lang === 'ar'
                          ? `اشرح لي تفاصيل "${circle.titleAr}" وفروق نبو وضمانها وشروط الانسحاب قبل أن أقرر.`
                          : `Explain "${circle.titleEn}", its Nebu differences, guarantee holds, and withdrawal terms before I decide.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-sky-700" />
                    {lang === 'ar' ? 'اطلب شرح ناصح' : 'Ask Nasih to Explain'}
                  </button>

                  {userPart && !userPart.approvedVersion && (
                    <button
                      type="button"
                      disabled={busyId === circle.id}
                      onClick={() => handleApprove(circle.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-amber-400" />
                      {lang === 'ar'
                        ? `موافقة صريحة على النسخة v${circle.version} (محاكاة)`
                        : `Explicitly Approve v${circle.version} (Demo)`}
                    </button>
                  )}
                </div>
              </div>

              {/* F04/F25 Decision-Point Balance & Prototype Simulation Disclosure */}
              {userPart && !userPart.approvedVersion && (
                <div className="border-b border-amber-200 bg-amber-50/70 px-6 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>{lang === 'ar' ? 'توضيح الرصيد والمحاكاة قبل قرارك:' : 'Balance & Simulation Notice Before You Decide:'}</strong>{' '}
                    {walletAvailableNebu !== null
                      ? lang === 'ar'
                        ? `الرصيد التجريبي المتاح حالياً ${walletAvailableNebu.toLocaleString()} نبو · حجز الضمان التجريبي المطلوب عند التفعيل ${circle.guaranteeHoldNebu.toLocaleString()} نبو. هذه الدائرة محاكاة تجريبية ببيانات عرض ولا ينتج عنها خصم مالي فعلي أو التزام قانوني.`
                        : `Simulated Available Balance: ${walletAvailableNebu.toLocaleString()} Nebu · Demo Guarantee Hold on activation: ${circle.guaranteeHoldNebu.toLocaleString()} Nebu. This circle is a prototype simulation with no real financial deduction or legal obligation.`
                      : lang === 'ar'
                        ? `حجز الضمان التجريبي المطلوب عند التفعيل ${circle.guaranteeHoldNebu.toLocaleString()} نبو (تُعرض الأرصدة الشخصية والتفاعل بعد التحقق).`
                        : `Demo Guarantee Hold on activation: ${circle.guaranteeHoldNebu.toLocaleString()} Nebu (personal balances & actions require verification).`}
                  </span>
                </div>
              )}

              {/* Animated Visual Nebu Settlement & Fault-Protection Diagram */}
              <CircleNebuFlowAnimator circle={circle} lang={lang} />

              {/* Participants table / flow */}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                      <th className="px-6 py-3 text-start font-medium">
                        {lang === 'ar' ? 'الطرف والمنطقة' : 'Party & Location'}
                      </th>
                      <th className="px-4 py-3 text-start font-medium">
                        {lang === 'ar' ? 'ما يقدمه' : 'Contributes'}
                      </th>
                      <th className="px-4 py-3 text-start font-medium">
                        {lang === 'ar' ? 'ما يستلمه' : 'Receives'}
                      </th>
                      <th className="px-4 py-3 text-end font-medium">
                        {lang === 'ar' ? 'فرق نبو (جنيه)' : 'Nebu Diff (EGP)'}
                      </th>
                      <th className="px-6 py-3 text-end font-medium">
                        {lang === 'ar' ? 'حالة الموافقة' : 'Approval'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {circle.participants.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-6 py-3.5">
                          <div className="font-semibold text-slate-900">
                            {lang === 'ar' ? p.nameAr : p.nameEn}
                          </div>
                          <div className="text-xs text-slate-500">
                            {lang === 'ar' ? p.neighborhoodAr : p.neighborhoodEn}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-slate-700">
                          <div>{lang === 'ar' ? p.givesAr : p.givesEn}</div>
                          {p.givesValueNebu > 0 && (
                            <div className="font-mono-num text-xs text-slate-500">
                              {p.givesValueNebu.toLocaleString()} {lang === 'ar' ? 'نبو' : 'Nebu'}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-slate-700">
                          <div>{lang === 'ar' ? p.receivesAr : p.receivesEn}</div>
                          {p.receivesValueNebu > 0 && (
                            <div className="font-mono-num text-xs text-slate-500">
                              {p.receivesValueNebu.toLocaleString()} {lang === 'ar' ? 'نبو' : 'Nebu'}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-end font-mono-num font-semibold">
                          {p.nebuDifference > 0 ? (
                            <span className="text-amber-800">
                              +{p.nebuDifference.toLocaleString()}{' '}
                              {lang === 'ar' ? 'حجز فرق' : 'hold'}
                            </span>
                          ) : p.nebuDifference < 0 ? (
                            <span className="text-emerald-700">
                              {Math.abs(p.nebuDifference).toLocaleString()}{' '}
                              {lang === 'ar' ? 'مستحق' : 'due'}
                            </span>
                          ) : (
                            <span className="text-slate-500">0</span>
                          )}
                        </td>
                        <td className="px-6 py-3.5 text-end text-xs font-medium">
                          {p.approvedVersion ? (
                            <span className="text-emerald-700">
                              {lang === 'ar' ? '✓ وافق صراحةً' : '✓ Explicitly Approved'}
                            </span>
                          ) : (
                            <span className="text-amber-700">
                              {lang === 'ar' ? 'بانتظار القرار' : 'Pending Decision'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Terms footer + operator / dispute tools */}
              <div className="border-t border-slate-200 bg-slate-50/50 px-6 py-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-slate-500" />
                    {lang === 'ar' ? circle.carrierNameAr : circle.carrierNameEn}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {lang === 'ar' ? 'النقل:' : 'Transport:'} {circle.transportCostNebu}{' '}
                    {lang === 'ar' ? 'نبو' : 'Nebu'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {lang === 'ar' ? 'ضمان الالتزام:' : 'Guarantee Hold:'} {circle.guaranteeHoldNebu}{' '}
                    {lang === 'ar' ? 'نبو' : 'Nebu'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {lang === 'ar'
                      ? `المهل المرجعية: جمع ${circle.collectionWindowHours}س / معاينة ${circle.inspectionWindowHours}س / تسليم ${circle.deliveryWindowHours}س`
                      : `Reference windows: ${circle.collectionWindowHours}h collect / ${circle.inspectionWindowHours}h inspect / ${circle.deliveryWindowHours}h deliver`}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(canInteractCircles && circle.status !== 'activated') && (
                    <button
                      type="button"
                      disabled={busyId === circle.id}
                      onClick={() => handleReplace(circle.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {lang === 'ar'
                        ? 'محاكاة تعثر حلقة وإيجاد بديل'
                        : 'Simulate Broken Link & Replacement'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (!canInteractCircles) {
                        onRequestTierUpgrade();
                        return;
                      }
                      setObjectionTarget(objectionTarget === circle.id ? null : circle.id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {lang === 'ar' ? 'تقديم اعتراض بالأدلة' : 'File Evidence Objection'}
                  </button>
                </div>
              </div>

              {circle.objectionNote && (
                <div className="border-t border-rose-200 bg-rose-50/70 px-6 py-3 text-xs text-rose-900">
                  <strong>{lang === 'ar' ? 'ملف اعتراض مفتوح:' : 'Open Objection:'}</strong>{' '}
                  {circle.objectionNote} —{' '}
                  {lang === 'ar'
                    ? 'يتم تجميد الجزء اللازم للنزاع فقط ويصدر قرار مسبب بمسار مراجعة.'
                    : 'Only the disputed portion is frozen pending a reasoned decision and review.'}
                </div>
              )}

              {objectionTarget === circle.id && (
                <div className="border-t border-slate-200 bg-white px-6 py-4 flex flex-col gap-3 sm:flex-row">
                  <input
                    type="text"
                    value={objectionReason}
                    onChange={(e) => setObjectionReason(e.target.value)}
                    placeholder={
                      lang === 'ar'
                        ? 'اكتب سبب الاعتراض والأدلة المرفقة...'
                        : 'State your objection reason and evidence...'
                    }
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleObject(circle.id)}
                    className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800 whitespace-nowrap shrink-0"
                  >
                    {lang === 'ar' ? 'تسجيل الاعتراض' : 'Submit Objection'}
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {/* Key protection rules summary */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 border-t border-slate-200 pt-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ArrowLeftRight className="h-4 w-4 text-amber-700" />
            {lang === 'ar' ? 'حجز توافر لا يخصم رصيدك' : 'Availability Reserve ≠ Financial Hold'}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            {lang === 'ar'
              ? 'حجز العرض يحمي السلعة من الازدواج بين دائرتين دون خصم مالي، ولا يتحول لحجز مالي إلا بموافقتك الصريحة.'
              : 'Reserving an item prevents double-booking across two circles without deducting funds; financial holds require your explicit approval.'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-emerald-700" />
            {lang === 'ar' ? 'الملتزم يستحق حقه فوراً' : 'Compliant Members Protected'}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            {lang === 'ar'
              ? 'يستحق العضو الملتزم حقه عند توثيق تسليمه دون انتظار عضو ممتنع، ولا يُحمَّل بريء خطأ ناقل أو منصة.'
              : 'Members who fulfill their obligations receive their entitlement upon documented handover, never penalized for another party or carrier fault.'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <CheckCircle2 className="h-4 w-4 text-sky-700" />
            {lang === 'ar' ? 'الخصوصية في المطابقة' : 'Privacy Preserved Throughout'}
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            {lang === 'ar'
              ? 'لا تُعرض وثائق هويتك في المطابقة العامة، ولا يستلم الناقل إلا ما يلزم للجمع والتسليم، ولا تُباع بياناتك.'
              : 'Identity documents are never exposed in public matching, carriers receive strictly logistics data, and your data is never sold.'}
          </p>
        </div>
      </div>
    </section>
  );
};
