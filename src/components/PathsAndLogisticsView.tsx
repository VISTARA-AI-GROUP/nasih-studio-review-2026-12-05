import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeftRight,
  BookOpen,
  Briefcase,
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  EyeOff,
  HeartPulse,
  Info,
  KeyRound,
  MessageCircle,
  QrCode,
  RefreshCw,
  Scale,
  ScanLine,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Truck,
  Wrench,
} from 'lucide-react';
import type {
  AccessTier,
  Lang,
  MaatOffer,
  UserRole,
  WabotiShipment,
} from '../types.ts';
import { HandoverQRScanner } from './HandoverQRScanner.tsx';

interface GeneratedHandoverQr {
  qrPayload: string;
  dataUrl: string;
  expiresAtMs: number;
  hidden: boolean;
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface PathsAndLogisticsViewProps {
  lang: Lang;
  role: UserRole;
  accessTier: AccessTier;
  canPublishListing: boolean;
  canInteractCircles: boolean;
  canTransactNebu: boolean;
  shipments: WabotiShipment[];
  maatOffers: MaatOffer[];
  onAcceptInspection: (shipmentId: string) => Promise<void>;
  onGenerateHandoverQr: (shipmentId: string) => Promise<{
    qrPayload?: string;
    expiresAt?: string;
    ttlSeconds?: number;
    error?: string;
  }>;
  onConfirmDelivery: (
    shipmentId: string,
    payload: { code?: string; qrPayload?: string }
  ) => Promise<string | null>;
  onDecideMaat: (offerId: string, decision: 'accepted' | 'declined') => Promise<void>;
  onAskNasih: (prompt: string) => void;
  onFilterTrack: (track: 'hamo' | 'rahwan' | 'saba' | 'seneb' | 'sia') => void;
  onRequestTierUpgrade: () => void;
}

const SPECIALIZED_PATHS = [
  {
    id: 'hamo' as const,
    nameAr: 'همو — المهارات والقدرات والسعة',
    nameEn: 'Hamo — Skills, Trade & Spare Capacity',
    descAr: 'يحوّل «أستطيع أن أفعل هذا» أو المقعد الشاغر في رحلتك اليومية إلى توافق حقيقي، دون شحن سلع.',
    descEn: 'Turns abilities, crafts, and spare commute seats into matched needs with zero goods shipping.',
    boundaryAr: 'تظهر هوية المقدم ومؤهله وطريقة التنفيذ والإلغاء قبل القبول.',
    boundaryEn: 'Provider identity, terms & cancellation rules appear clearly before acceptance.',
    icon: Briefcase,
  },
  {
    id: 'rahwan' as const,
    nameAr: 'رهوان — المساعدة العملية والصيانة',
    nameEn: 'Rahwan — Quick Practical Help & Repair',
    descAr: 'صيانة موجهة للجزء الذي يحتاج إصلاحاً فعلياً بأقل تكلفة ووضوح كامل.',
    descEn: 'Targeted repair focused strictly on the faulty part with clear upfront pricing.',
    boundaryAr: 'مساعدة عملية سريعة وليست بديلاً عن خدمات الطوارئ الحقيقية.',
    boundaryEn: 'Practical help only — never a substitute for real emergency services.',
    icon: Wrench,
  },
  {
    id: 'saba' as const,
    nameAr: 'سباو — التعليم والمعرفة',
    nameEn: 'Saba — Education & Knowledge Exchange',
    descAr: 'دروس خصوصية ومجموعات صغيرة وتدريب مهني حضورياً بالحي أو أونلاين بين محافظات مصر.',
    descEn: 'Private lessons, workshops, and training locally or online across Egyptian governorates.',
    boundaryAr: 'لا تُطبّق عليه مراحل شحن وبوتي؛ التنسيق مباشر مع قاعات المعرفة المتدرجة.',
    boundaryEn: 'Zero Waboti shipping stages; direct scheduling or Knowledge Halls.',
    icon: BookOpen,
  },
  {
    id: 'seneb' as const,
    nameAr: 'سنب — تنسيق الخدمات الصحية',
    nameEn: 'Seneb — Health Services Coordination',
    descAr: 'تنظيم الرعاية التمريضية المنزلية أو متابعة المواعيد لكبار السن والأسر.',
    descEn: 'Organizing home nursing care and routine medical appointment follow-ups.',
    boundaryAr: 'ناصح يوجّه للمسار فقط ولا يقدم تشخيصاً طبياً ولا يغني عن الطوارئ.',
    boundaryEn: 'Coordination only — Nasih never diagnoses and is never emergency care.',
    icon: HeartPulse,
  },
  {
    id: 'sia' as const,
    nameAr: 'سيا — الخدمات الهندسية',
    nameEn: 'Sia — Engineering Services',
    descAr: 'معاينات هندسية، توزيع مساحات، وإشراف فني موثق من مهندسين نقابيين.',
    descEn: 'Licensed engineering inspections, architectural layout, and technical supervision.',
    boundaryAr: 'للعقارات والأراضي والسيارات: التوثيق والتسجيل يتم لدى الجهات المختصة.',
    boundaryEn: 'For property/vehicles: title verification & registration stay with authorities.',
    icon: Compass,
  },
];

export const PathsAndLogisticsView: React.FC<PathsAndLogisticsViewProps> = ({
  lang,
  accessTier: _accessTier,
  canPublishListing,
  canInteractCircles,
  canTransactNebu,
  shipments,
  maatOffers,
  onAcceptInspection,
  onGenerateHandoverQr,
  onConfirmDelivery,
  onDecideMaat,
  onAskNasih,
  onFilterTrack,
  onRequestTierUpgrade,
}) => {
  const [codeInputs, setCodeInputs] = useState<Record<string, string>>({});
  const [deliveryErrors, setDeliveryErrors] = useState<Record<string, string>>({});
  const [generatedQrs, setGeneratedQrs] = useState<Record<string, GeneratedHandoverQr>>({});
  const [qrGeneratingId, setQrGeneratingId] = useState<string | null>(null);
  const [scannerShipmentId, setScannerShipmentId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedGapInfoId, setExpandedGapInfoId] = useState<string | null>(null);

  const activeScannerShipment = scannerShipmentId
    ? shipments.find((s) => s.id === scannerShipmentId && s.stage !== 'delivered') ?? null
    : null;

  // Live 1-second countdown ticker while any handover QR is active
  const hasAnyQr = Object.keys(generatedQrs).length > 0;
  useEffect(() => {
    if (!hasAnyQr) return;
    const interval = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [hasAnyQr]);

  const handleAcceptInspection = async (id: string) => {
    if (!canInteractCircles) {
      onRequestTierUpgrade();
      return;
    }
    setBusyId(id);
    try {
      await onAcceptInspection(id);
    } finally {
      setBusyId(null);
    }
  };

  const handleGenerateQr = async (shipmentId: string) => {
    if (!canPublishListing) {
      onRequestTierUpgrade();
      return;
    }
    setQrGeneratingId(shipmentId);
    setDeliveryErrors((prev) => ({ ...prev, [shipmentId]: '' }));
    try {
      const issued = await onGenerateHandoverQr(shipmentId);
      if (issued.error || !issued.qrPayload) {
        setDeliveryErrors((prev) => ({
          ...prev,
          [shipmentId]:
            issued.error ||
            (lang === 'ar'
              ? 'تعذر إنشاء رمز QR للتسليم.'
              : 'Could not generate handover QR code.'),
        }));
        return;
      }
      const dataUrl = await QRCode.toDataURL(issued.qrPayload, {
        width: 220,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0B1528',
          light: '#FFFFFF',
        },
      });
      const expiresAtMs = issued.expiresAt
        ? Date.parse(issued.expiresAt)
        : Date.now() + (issued.ttlSeconds ?? 300) * 1000;
      setNowMs(Date.now());
      setGeneratedQrs((prev) => ({
        ...prev,
        [shipmentId]: {
          qrPayload: issued.qrPayload!,
          dataUrl,
          expiresAtMs,
          hidden: false,
        },
      }));
    } catch {
      setDeliveryErrors((prev) => ({
        ...prev,
        [shipmentId]:
          lang === 'ar'
            ? 'تعذر رسم رمز QR محلياً على هذا المتصفح.'
            : 'Failed to render QR code locally on this browser.',
      }));
    } finally {
      setQrGeneratingId(null);
    }
  };

  const handleConfirmDeliveryCode = async (id: string) => {
    setBusyId(id);
    setDeliveryErrors((prev) => ({ ...prev, [id]: '' }));
    try {
      const err = await onConfirmDelivery(id, { code: codeInputs[id] || '' });
      if (err) {
        setDeliveryErrors((prev) => ({ ...prev, [id]: err }));
      } else {
        setGeneratedQrs((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDeliveryQr = async (id: string, qrPayload: string) => {
    if (!qrPayload.trim()) {
      setDeliveryErrors((prev) => ({
        ...prev,
        [id]:
          lang === 'ar'
            ? 'يرجى مسح أو إدخال بيانات رمز QR للتسليم أولاً.'
            : 'Please scan or enter a handover QR payload first.',
      }));
      return;
    }
    setBusyId(id);
    setDeliveryErrors((prev) => ({ ...prev, [id]: '' }));
    try {
      const err = await onConfirmDelivery(id, { qrPayload: qrPayload.trim() });
      if (err) {
        setDeliveryErrors((prev) => ({ ...prev, [id]: err }));
      } else {
        setScannerShipmentId((curr) => (curr === id ? null : curr));
        setGeneratedQrs((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleMaat = async (offerId: string, decision: 'accepted' | 'declined') => {
    if (!canTransactNebu) {
      onRequestTierUpgrade();
      return;
    }
    setBusyId(offerId);
    try {
      await onDecideMaat(offerId, decision);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-10">
      {/* 1. Specialized Paths */}
      <div className="space-y-5">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            {lang === 'ar'
              ? 'المسارات المتخصصة: همو، رهوان، سباو، سنب، سيا'
              : 'Specialized Paths: Hamo, Rahwan, Saba, Seneb & Sia'}
          </h2>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            {lang === 'ar'
              ? 'لكل مسار حدوده وإجراءاته الواضحة ولا تُفرض عليه مراحل شحن السلع آلياً. لا تتفعل أي خدمة بمجرد ذكرها، بل بعد استعراض هوية المقدم ومؤهلاته ومقابله وشروط الإلغاء.'
              : 'Each path has explicit boundaries and never inherits physical goods shipping automatically. No service activates merely by mention; identity, credentials, price, and cancellation rules appear before you accept.'}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {SPECIALIZED_PATHS.map((p) => {
            const Icon = p.icon;
            return (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5"
              >
                <div>
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-[#0B1528]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">
                      {lang === 'ar' ? p.nameAr : p.nameEn}
                    </h3>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    {lang === 'ar' ? p.descAr : p.descEn}
                  </p>
                  <p className="mt-3 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                    {lang === 'ar' ? p.boundaryAr : p.boundaryEn}
                  </p>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onFilterTrack(p.id)}
                    className="rounded-lg bg-[#0B1528] px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {lang === 'ar' ? 'عرض الفرص المتاحة' : 'Browse Matches'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onAskNasih(
                        lang === 'ar'
                          ? `كيف أستفيد من مسار ${p.nameAr} وما شروطه وحدوده؟`
                          : `How can I use ${p.nameEn} and what are its exact boundaries?`
                      )
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    {lang === 'ar' ? 'استشر ناصح' : 'Ask Nasih'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Waboti Physical Goods Logistics */}
      <div className="space-y-5">
        <div className="border-b border-slate-200 pb-4 flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
              <Truck className="h-5 w-5 text-amber-700" />
              {lang === 'ar'
                ? 'وبوتي — تنسيق السلع المادية والمعاينة والعهدة'
                : 'Waboti — Physical Goods Custody, Inspection & Delivery'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {lang === 'ar'
                ? 'للسلعة المادية فقط: 3 مواقع لكل عضو (الجمع، المعاينة، التسليم النهائي). المهل المرجعية: 48س جمع، 48س معاينة، 72س تسليم بعد قبول جميع المعاينات، بلا غرامة وقت تلقائية.'
                : 'For physical goods only: 3 locations per member (collection, inspection, final delivery). Reference windows: 48h collect, 48h inspect, 72h deliver after all inspections pass — zero automatic time penalties.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {shipments.map((ship) => (
            <div key={ship.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500">
                    {lang === 'ar' ? ship.carrierNameAr : ship.carrierNameEn} ·{' '}
                    <span className="font-mono-num">{ship.id}</span>
                  </div>
                  <h3 className="mt-1 text-base font-bold text-slate-900">
                    {lang === 'ar' ? ship.itemTitleAr : ship.itemTitleEn}
                  </h3>
                </div>
                <span className="text-xs font-semibold text-amber-800 whitespace-nowrap">
                  {ship.stage === 'delivered'
                    ? lang === 'ar'
                      ? 'تم التسليم ✓'
                      : 'Delivered ✓'
                    : ship.stage === 'ready_for_delivery'
                      ? lang === 'ar'
                        ? 'جاهز للتسليم النهائي'
                        : 'Ready for Handover'
                      : lang === 'ar'
                        ? 'مرحلة المعاينة (48س)'
                        : 'Inspection Stage (48h)'}
                </span>
              </div>

              {/* 3 Locations */}
              <div className="grid grid-cols-1 gap-2 border-y border-slate-100 py-3 text-xs sm:grid-cols-3">
                <div>
                  <div className="font-semibold text-slate-800">
                    {lang === 'ar' ? '1. موقع الجمع (48س)' : '1. Collection (48h)'}
                  </div>
                  <div className="mt-0.5 text-slate-600">
                    {lang === 'ar' ? ship.collectionLocationAr : ship.collectionLocationEn}
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-slate-800">
                    {lang === 'ar' ? '2. موقع المعاينة (48س)' : '2. Inspection (48h)'}
                  </div>
                  <div className="mt-0.5 text-slate-600">
                    {lang === 'ar' ? ship.inspectionLocationAr : ship.inspectionLocationEn}
                  </div>
                </div>
                <div>
                  <div className="font-semibold text-slate-800">
                    {lang === 'ar' ? '3. التسليم النهائي (72س)' : '3. Delivery (72h)'}
                  </div>
                  <div className="mt-0.5 text-slate-600">
                    {lang === 'ar' ? ship.deliveryLocationAr : ship.deliveryLocationEn}
                  </div>
                </div>
              </div>

              {/* Custody Evidence */}
              <div className="space-y-1.5 text-xs text-slate-600">
                <div className="font-semibold text-slate-800">
                  {lang === 'ar' ? 'سجل توثيق العهدة والأدلة:' : 'Documented Custody Log:'}
                </div>
                {(lang === 'ar' ? ship.custodyEvidenceAr : ship.custodyEvidenceEn).map((ev, i) => (
                  <p key={i} className="leading-relaxed">
                    • {ev}
                  </p>
                ))}
              </div>

              {/* Interactive stage actions */}
              {ship.stage !== 'delivered' && (
                <div className="pt-2 border-t border-slate-100 space-y-3">
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] leading-relaxed text-amber-950">
                    <strong>{lang === 'ar' ? 'تنبيه محاكاة تجريبية:' : 'Prototype Simulation:'}</strong>{' '}
                    {lang === 'ar'
                      ? 'تحديثات المعاينة والتسليم هنا تجريبية على بيانات عرض محفوظة بالذاكرة ولا يترتب عليها نقل ملكية فعلي أو تحصيل مالي.'
                      : 'Inspection and handover transitions here run on in-memory demo data and create no real ownership transfer or payment.'}
                  </div>
                  {!ship.inspectionAccepted ? (
                    <button
                      type="button"
                      disabled={busyId === ship.id}
                      onClick={() => handleAcceptInspection(ship.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-amber-400" />
                      {lang === 'ar'
                        ? 'قبول المعاينة صراحةً (محاكاة انتقال العهدة)'
                        : 'Explicitly Accept Inspection (Simulated Custody Step)'}
                    </button>
                  ) : (
                    <div className="space-y-3">
                      {/* Contactless QR Handover Panel (Receiver Pass + Camera Scanner) */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                            <QrCode className="h-4 w-4 text-amber-700 shrink-0" />
                            <span>
                              {lang === 'ar'
                                ? 'التسليم اللاتلامسي عبر رمز QR أحادي الاستخدام'
                                : 'Contactless One-Time Handover QR'}
                            </span>
                          </div>
                          {ship.allCircleInspectionsAccepted ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              <ShieldCheck className="h-3 w-3" />
                              {lang === 'ar' ? 'معاينات الدائرة مكتملة' : 'All Circle Inspections Passed'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                              <Clock className="h-3 w-3" />
                              {lang === 'ar'
                                ? 'بانتظار قبول باقي معاينات الدائرة'
                                : 'Awaiting Remaining Circle Inspections'}
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] leading-relaxed text-slate-600">
                          {lang === 'ar'
                            ? 'يُنشئ المستلم رمز QR مؤقتاً (صالح 5 دقائق ويُستخدم مرة واحدة فقط) ليمسحه الناقل أو الطرف المسلِّم مباشرة دون لمس أو مشاركة الرمز الدائم.'
                            : 'The receiver generates a temporary single-use QR pass (valid 5 minutes) for direct contactless scanning at the door without exposing any static handover code.'}
                        </p>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={
                              qrGeneratingId === ship.id || !ship.allCircleInspectionsAccepted
                            }
                            onClick={() => void handleGenerateQr(ship.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                          >
                            {generatedQrs[ship.id] ? (
                              <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
                            ) : (
                              <QrCode className="h-3.5 w-3.5 text-amber-400" />
                            )}
                            <span>
                              {qrGeneratingId === ship.id
                                ? lang === 'ar'
                                  ? 'جارٍ توليد QR...'
                                  : 'Generating QR...'
                                : generatedQrs[ship.id]
                                  ? lang === 'ar'
                                    ? 'تدوير رمز QR جديد'
                                    : 'Rotate New QR'
                                  : lang === 'ar'
                                    ? 'إنشاء رمز QR للمستلم'
                                    : 'Generate Receiver QR'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={busyId === ship.id || !ship.allCircleInspectionsAccepted}
                            onClick={() => {
                              setDeliveryErrors((prev) => ({ ...prev, [ship.id]: '' }));
                              setScannerShipmentId(ship.id);
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                          >
                            <Camera className="h-3.5 w-3.5" />
                            <span>
                              {lang === 'ar'
                                ? 'مسح QR المستلم بالكاميرا'
                                : 'Scan Receiver QR'}
                            </span>
                          </button>
                        </div>

                        {/* Rendered Receiver QR Code Card */}
                        {(() => {
                          const activeQr = generatedQrs[ship.id];
                          if (!activeQr) return null;
                          const remainingMs = activeQr.expiresAtMs - nowMs;
                          const isExpired = remainingMs <= 0;
                          return (
                            <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-col sm:flex-row items-center gap-4">
                              <div className="relative flex h-[172px] w-[172px] shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-2">
                                {activeQr.hidden ? (
                                  <div className="text-center space-y-1 px-2">
                                    <EyeOff className="h-6 w-6 text-slate-400 mx-auto" />
                                    <div className="text-[11px] font-medium text-slate-500">
                                      {lang === 'ar' ? 'رمز QR مخفي للخصوصية' : 'QR hidden for privacy'}
                                    </div>
                                  </div>
                                ) : (
                                  <img
                                    src={activeQr.dataUrl}
                                    alt={
                                      lang === 'ar'
                                        ? `رمز QR للتسليم اللاتلامسي للشحنة ${ship.id}`
                                        : `Contactless handover QR code for shipment ${ship.id}`
                                    }
                                    className={`h-full w-full object-contain ${isExpired ? 'opacity-25 grayscale' : ''}`}
                                  />
                                )}
                                {isExpired && !activeQr.hidden && (
                                  <span className="absolute inset-x-2 rounded bg-rose-700 px-2 py-1 text-center text-[10px] font-bold text-white">
                                    {lang === 'ar' ? 'انتهت الصلاحية' : 'Expired'}
                                  </span>
                                )}
                              </div>

                              <div className="flex-1 space-y-2 text-xs w-full">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-slate-900">
                                    {lang === 'ar'
                                      ? `بطاقة استلام الشحنة ${ship.id}`
                                      : `Handover Pass · ${ship.id}`}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono-num text-[11px] font-bold ${
                                      isExpired
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    <Clock className="h-3 w-3" />
                                    {isExpired
                                      ? lang === 'ar'
                                        ? 'منتهي'
                                        : '00:00'
                                      : formatCountdown(remainingMs)}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-600 leading-relaxed">
                                  {lang === 'ar'
                                    ? 'أظهر هذا الرمز للناقل عند الباب لمسحه وتوثيق الاستلام فوراً. يُلغى الرمز تلقائياً فور المسح أو انتهاء المؤقت.'
                                    : 'Present this QR code to the carrier at the door for instant contactless confirmation. It invalidates immediately on scan or expiry.'}
                                </p>
                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    disabled={busyId === ship.id || isExpired}
                                    onClick={() =>
                                      void handleConfirmDeliveryQr(ship.id, activeQr.qrPayload)
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-45 whitespace-nowrap"
                                  >
                                    <ScanLine className="h-3.5 w-3.5" />
                                    <span>
                                      {lang === 'ar'
                                        ? 'تأكيد مسح هذا الرمز الآن (تجربة لاتلامسية)'
                                        : 'Scan & Confirm This QR Now'}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setGeneratedQrs((prev) => ({
                                        ...prev,
                                        [ship.id]: { ...activeQr, hidden: !activeQr.hidden },
                                      }))
                                    }
                                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                                  >
                                    {activeQr.hidden
                                      ? lang === 'ar'
                                        ? 'إظهار QR'
                                        : 'Show QR'
                                      : lang === 'ar'
                                        ? 'إخفاء مؤقتاً'
                                        : 'Hide QR'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })()}

                        {/* Contactless QR scanner opens in the dedicated HandoverQRScanner modal */}
                      </div>

                      {/* Manual Private Handover Code Fallback */}
                      <div className="space-y-2">
                        <div className="text-xs text-slate-600 flex items-start gap-1.5">
                          <KeyRound className="h-3.5 w-3.5 text-amber-700 mt-0.5 shrink-0" />
                          <span>
                            {lang === 'ar'
                              ? 'بديل يدوي: رمز التسليم الخاص محجوب تماماً عن الاستجابات العامة والسجلات، ويُسلَّم للمستلم عبر قناته الخاصة للتحقق منه على الخادم.'
                              : 'Manual fallback: the private handover code stays omitted from public responses and logs, delivered privately to the recipient and verified server-side.'}
                          </span>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="password"
                            autoComplete="one-time-code"
                            value={codeInputs[ship.id] ?? ''}
                            onChange={(e) =>
                              setCodeInputs((prev) => ({ ...prev, [ship.id]: e.target.value }))
                            }
                            placeholder={
                              lang === 'ar'
                                ? 'أدخل رمز التسليم الخاص المستلم عبر قناتك الخاصة'
                                : 'Enter your private handover code'
                            }
                            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-xs focus:border-slate-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={busyId === ship.id}
                            onClick={() => void handleConfirmDeliveryCode(ship.id)}
                            className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0"
                          >
                            {lang === 'ar' ? 'تأكيد الاستلام الفعلي' : 'Confirm Physical Handover'}
                          </button>
                        </div>
                      </div>

                      {deliveryErrors[ship.id] && (
                        <p className="text-xs font-medium text-rose-700">
                          {deliveryErrors[ship.id]}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* 3. Maat Optional Direct Buyout Path */}
      <div className="space-y-4">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Scale className="h-5 w-5 text-amber-700" />
            {lang === 'ar'
              ? 'ماعت — المسار الاختياري لمن لا يستطيع انتظار فرصة'
              : 'Maat — Optional Direct-Offer Path When You Cannot Wait'}
          </h2>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            {lang === 'ar'
              ? 'يُموَّل بميزانية مستقلة تماماً (ليست من أموال المستخدمين ولا غطاء نبو). ليس قرضاً ولا وعداً بقبول كل طلب، وتفاصيل حالتك العاجلة لا تُنشر أبداً عند إعادة البيع.'
              : 'Funded by an independent budget (never user funds or Nebu backing). Not a loan and never guaranteed for every item. Your urgent personal context is never published for resale.'}
          </p>
        </div>

        {maatOffers.map((offer) => {
          const marketPrice =
            typeof offer.marketPriceNebu === 'number' && offer.marketPriceNebu > 0
              ? offer.marketPriceNebu
              : Math.round(offer.grossOfferNebu * 1.18);
          const directGapNebu = offer.grossOfferNebu - marketPrice; // negative when direct buyout is below market
          const directGapPct = marketPrice > 0 ? Math.round((Math.abs(directGapNebu) / marketPrice) * 1000) / 10 : 0;
          const netGapNebu = offer.netPayoutNebu - marketPrice;
          const netGapPct = marketPrice > 0 ? Math.round((Math.abs(netGapNebu) / marketPrice) * 1000) / 10 : 0;
          const buyoutRatioPct = Math.min(100, Math.max(8, Math.round((offer.grossOfferNebu / marketPrice) * 100)));
          const netRatioPct = Math.min(buyoutRatioPct, Math.max(6, Math.round((offer.netPayoutNebu / marketPrice) * 100)));
          const isBelowMarket = directGapNebu < 0;
          const isAboveMarket = directGapNebu > 0;
          const isGapInfoOpen = expandedGapInfoId === offer.id;

          return (
          <div
            key={offer.id}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="text-xs text-slate-500">
                  {lang === 'ar' ? offer.buyerEntityAr : offer.buyerEntityEn}
                </div>
                <h3 className="mt-1 text-base font-bold text-slate-900">
                  {lang === 'ar' ? offer.itemTitleAr : offer.itemTitleEn}
                </h3>
              </div>
              <div className="text-xs font-semibold">
                {offer.status === 'accepted' ? (
                  <span className="text-emerald-700">
                    {lang === 'ar' ? '✓ قبلتَ العرض بإرادتك' : '✓ Accepted by You'}
                  </span>
                ) : offer.status === 'declined' ? (
                  <span className="text-slate-500">
                    {lang === 'ar' ? 'تم رفض العرض بحرية' : 'Declined Freely'}
                  </span>
                ) : (
                  <span className="text-amber-800">
                    {lang === 'ar' ? 'عرض شفاف بانتظار قرارك' : 'Transparent Offer — Your Decision'}
                  </span>
                )}
              </div>
            </div>

            {/* Market Price vs. Best Direct Buyout Transparency Indicator */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/90 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                      isBelowMarket
                        ? 'border-amber-200 bg-amber-100/80 text-amber-800'
                        : isAboveMarket
                          ? 'border-emerald-200 bg-emerald-100/80 text-emerald-800'
                          : 'border-sky-200 bg-sky-100/80 text-sky-800'
                    }`}
                    aria-hidden="true"
                  >
                    {isBelowMarket ? (
                      <TrendingDown className="h-4 w-4" />
                    ) : isAboveMarket ? (
                      <TrendingUp className="h-4 w-4" />
                    ) : (
                      <ArrowLeftRight className="h-4 w-4" />
                    )}
                  </span>
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      {lang === 'ar'
                        ? 'الفرق بين سعر السوق الحالي وأفضل سعر شراء مباشر'
                        : 'Gap: Current Market Price vs. Best Direct Buyout'}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {lang === 'ar'
                        ? isBelowMarket
                          ? `الشراء المباشر أقل من السوق بـ ${Math.abs(directGapNebu).toLocaleString()} جنيه (${directGapPct}%) مقابل السيولة الفورية`
                          : isAboveMarket
                            ? `الشراء المباشر أعلى من سعر السوق الاسترشادي بـ ${Math.abs(directGapNebu).toLocaleString()} جنيه (+${directGapPct}%)`
                            : 'أفضل سعر شراء مباشر مطابق لسعر السوق الحالي'
                        : isBelowMarket
                          ? `Direct buyout is ${Math.abs(directGapNebu).toLocaleString()} EGP (${directGapPct}%) below market in exchange for immediate liquidity`
                          : isAboveMarket
                            ? `Direct buyout is ${Math.abs(directGapNebu).toLocaleString()} EGP (+${directGapPct}%) above indicative market price`
                            : 'Best direct buyout matches current indicative market price'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setExpandedGapInfoId(isGapInfoOpen ? null : offer.id)}
                  aria-expanded={isGapInfoOpen}
                  aria-label={
                    lang === 'ar'
                      ? 'توضيح الفرق بين سعر السوق وأفضل سعر شراء مباشر'
                      : 'Explain the gap between market price and best direct buyout'
                  }
                  title={
                    lang === 'ar'
                      ? 'اضغط لعرض شرح شفاف للفرق بين سعر السوق والشراء المباشر'
                      : 'Click for a transparent breakdown of the market vs. direct buyout gap'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isGapInfoOpen
                      ? 'border-[#0B1528] bg-[#0B1528] text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-amber-400 hover:bg-amber-50/60 hover:text-slate-900'
                  }`}
                >
                  <Info className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'توضيح الفرق' : 'Explain Gap'}</span>
                </button>
              </div>

              {/* Side-by-side key comparison figures + visual proportion bar */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1">
                <div className="rounded-md border border-slate-200/80 bg-white px-3 py-2">
                  <div className="text-[11px] text-slate-500">
                    {lang === 'ar' ? 'سعر السوق الحالي (استرشادي)' : 'Current Market Price (Est.)'}
                  </div>
                  <div className="mt-0.5 font-mono-num text-sm font-bold text-slate-900">
                    {marketPrice.toLocaleString()} {lang === 'ar' ? 'جنيه' : 'EGP'}
                  </div>
                </div>

                <div className="rounded-md border border-slate-200/80 bg-white px-3 py-2">
                  <div className="text-[11px] text-slate-500">
                    {lang === 'ar' ? 'أفضل سعر شراء مباشر متاح' : 'Best Direct Buyout Available'}
                  </div>
                  <div className="mt-0.5 font-mono-num text-sm font-bold text-slate-900">
                    {offer.grossOfferNebu.toLocaleString()} {lang === 'ar' ? 'جنيه' : 'EGP'}
                  </div>
                </div>

                <div
                  className={`rounded-md border px-3 py-2 ${
                    isBelowMarket
                      ? 'border-amber-200 bg-amber-50/70'
                      : 'border-emerald-200 bg-emerald-50/70'
                  }`}
                >
                  <div className="text-[11px] text-slate-600">
                    {lang === 'ar' ? 'فارق الاختيار (السوق مقابل المباشر)' : 'Selection Gap (Market vs. Direct)'}
                  </div>
                  <div
                    className={`mt-0.5 flex items-center gap-1.5 font-mono-num text-sm font-bold ${
                      isBelowMarket ? 'text-amber-900' : 'text-emerald-800'
                    }`}
                  >
                    <span>
                      {directGapNebu > 0 ? '+' : directGapNebu < 0 ? '-' : ''}
                      {Math.abs(directGapNebu).toLocaleString()} {lang === 'ar' ? 'جنيه' : 'EGP'}
                    </span>
                    <span className="text-xs font-semibold opacity-85">
                      ({directGapNebu > 0 ? '+' : directGapNebu < 0 ? '-' : ''}
                      {directGapPct}%)
                    </span>
                  </div>
                </div>
              </div>

              {/* Proportional transparency bar */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {lang === 'ar'
                      ? `نسبة الشراء المباشر إلى السوق: ${buyoutRatioPct}% (الصافي المستلم: ${netRatioPct}%)`
                      : `Direct buyout share of market: ${buyoutRatioPct}% (Net payout: ${netRatioPct}%)`}
                  </span>
                  <span className="font-mono-num font-medium text-slate-600">100%</span>
                </div>
                <svg
                  viewBox="0 0 100 8"
                  preserveAspectRatio="none"
                  className="h-2 w-full overflow-hidden rounded-full bg-slate-200 rtl:-scale-x-100"
                  role="img"
                  aria-label={
                    lang === 'ar'
                      ? `نسبة الشراء المباشر ${buyoutRatioPct}% والصافي ${netRatioPct}% من سعر السوق`
                      : `Direct buyout is ${buyoutRatioPct}% and net payout is ${netRatioPct}% of market price`
                  }
                >
                  <rect x="0" y="0" width={buyoutRatioPct} height="8" rx="4" className="fill-amber-400/80" />
                  <rect x="0" y="0" width={netRatioPct} height="8" rx="4" className="fill-emerald-600" />
                </svg>
              </div>

              {isGapInfoOpen && (
                <div className="rounded-lg border border-sky-200 bg-white p-3.5 text-xs text-slate-700 space-y-2">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                    <Info className="h-4 w-4 text-sky-700 shrink-0" />
                    <span>
                      {lang === 'ar'
                        ? 'لماذا يوجد فرق بين سعر السوق وسعر الشراء المباشر؟'
                        : 'Why is there a difference between market price and direct buyout?'}
                    </span>
                  </div>
                  <p className="leading-relaxed">
                    {lang === 'ar'
                      ? `سعر السوق الاسترشادي (${marketPrice.toLocaleString()} جنيه) يعكس القيمة المتوقعة عند الانتظار لبيع مباشر أو إتمام دائرة تبادل. أما عرض ماعت (${offer.grossOfferNebu.toLocaleString()} جنيه إجمالي / ${offer.netPayoutNebu.toLocaleString()} جنيه صافي بعد خصم الفحص والنقل بفارق إجمالي ${Math.abs(netGapNebu).toLocaleString()} جنيه أو ${netGapPct}%) فيمنحك خيار سيولة سريعة خلال 24 ساعة دون انتظار.`
                      : `The indicative market price (${marketPrice.toLocaleString()} EGP) reflects expected value if you wait for a direct buyer or exchange circle. Maat's direct buyout (${offer.grossOfferNebu.toLocaleString()} EGP gross / ${offer.netPayoutNebu.toLocaleString()} EGP net after inspection & transport — total net gap of ${Math.abs(netGapNebu).toLocaleString()} EGP or ${netGapPct}%) offers immediate 24-hour liquidity instead of waiting.`}
                  </p>
                  <p className="text-[11px] font-medium text-slate-600">
                    {lang === 'ar'
                      ? 'الاختيار بيدك بالكامل: إذا لم تكن مستعجلاً، يمكنك رفض عرض ماعت بحرية والانتظار للحصول على قيمة السوق عبر الفرص أو الدوائر.'
                      : 'The decision is 100% yours: if you are not in a rush, you can freely decline Maat and wait for full market value via opportunities or exchange circles.'}
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4 border-y border-slate-100 py-4 sm:grid-cols-4">
              <div>
                <div className="text-xs text-slate-500">
                  {lang === 'ar' ? 'السعر الإجمالي' : 'Gross Price'}
                </div>
                <div className="mt-1 font-mono-num text-base font-bold text-slate-900">
                  {offer.grossOfferNebu.toLocaleString()} {lang === 'ar' ? 'جنيه' : 'EGP'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">
                  {lang === 'ar' ? 'تكلفة الفحص' : 'Inspection Fee'}
                </div>
                <div className="mt-1 font-mono-num text-base font-semibold text-slate-700">
                  -{offer.inspectionFeeNebu.toLocaleString()} {lang === 'ar' ? 'جنيه' : 'EGP'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">
                  {lang === 'ar' ? 'تكلفة النقل' : 'Transport Fee'}
                </div>
                <div className="mt-1 font-mono-num text-base font-semibold text-slate-700">
                  -{offer.transportFeeNebu.toLocaleString()} {lang === 'ar' ? 'جنيه' : 'EGP'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">
                  {lang === 'ar' ? 'الصافي المستلم' : 'Net Payout'}
                </div>
                <div className="mt-1 font-mono-num text-lg font-bold text-emerald-700">
                  {offer.netPayoutNebu.toLocaleString()} {lang === 'ar' ? 'جنيه' : 'EGP'}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950">
                <strong>{lang === 'ar' ? 'إفصاح نقطة القرار (محاكاة تجريبية):' : 'Decision-Point Disclosure (Prototype Simulation):'}</strong>{' '}
                {lang === 'ar'
                  ? `عرض ماعت بقيمة صافية ${offer.netPayoutNebu.toLocaleString()} جنيه هنا هو بيانات عرض تجريبية فقط؛ القبول أو الرفض يحدّث حالة المحاكاة ولا ينشئ بيعاً أو تحويلاً بنكياً حقيقياً.`
                  : `This ${offer.netPayoutNebu.toLocaleString()} EGP net Maat offer is demonstration data only; accepting or declining updates prototype state with no real sale or bank transfer.`}
              </div>

              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div className="text-xs text-slate-600 space-y-0.5">
                  <div>
                    <strong>{lang === 'ar' ? 'طريقة السداد:' : 'Payment Method:'}</strong>{' '}
                    {lang === 'ar' ? offer.paymentMethodAr : offer.paymentMethodEn}
                  </div>
                  <div>
                    <strong>{lang === 'ar' ? 'الموعد المحدد:' : 'Scheduled Date:'}</strong>{' '}
                    {lang === 'ar' ? offer.paymentDateAr : offer.paymentDateEn}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onAskNasih(
                        lang === 'ar'
                          ? `قارن لي عرض ماعت (${offer.netPayoutNebu} جنيه صافي) مع انتظار دائرة أو بيع مباشر للابتوب.`
                          : `Compare the Maat direct offer (${offer.netPayoutNebu} EGP net) against waiting for a circle or direct swap for my laptop.`
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-sky-700" />
                    {lang === 'ar' ? 'قارن الخيارات مع ناصح' : 'Compare Options with Nasih'}
                  </button>
                  {offer.status === 'pending_user_decision' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === offer.id}
                        onClick={() => handleMaat(offer.id, 'declined')}
                        className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0"
                      >
                        {lang === 'ar' ? 'رفض بحرية' : 'Decline Freely'}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === offer.id}
                        onClick={() => handleMaat(offer.id, 'accepted')}
                        className="rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        {lang === 'ar' ? 'قبول عرض ماعت (محاكاة)' : 'Accept Maat Offer (Demo)'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
          );
        })}
      </div>

      {/* Dedicated Contactless Handover QR Scanner Modal */}
      <HandoverQRScanner
        isOpen={Boolean(activeScannerShipment)}
        lang={lang}
        shipment={activeScannerShipment}
        activeQrPayload={
          activeScannerShipment &&
          generatedQrs[activeScannerShipment.id] &&
          generatedQrs[activeScannerShipment.id].expiresAtMs > nowMs
            ? generatedQrs[activeScannerShipment.id].qrPayload
            : undefined
        }
        onClose={() => setScannerShipmentId(null)}
        onConfirmDelivery={onConfirmDelivery}
        onSuccess={(completedId) => {
          setGeneratedQrs((prev) => {
            const next = { ...prev };
            delete next[completedId];
            return next;
          });
          setDeliveryErrors((prev) => ({ ...prev, [completedId]: '' }));
        }}
      />
    </section>
  );
};
