import { useDialog } from '../utils/useDialog.ts';
import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  FileText,
  Info,
  Landmark,
  Loader2,
  LogOut,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Store,
  User,
  X,
} from 'lucide-react';
import type { Lang, ServerAccountSession, UserRole } from '../types.ts';
import {
  ACCOUNT_ROLE_META,
  VERIFICATION_STATE_META,
  getEffectivePermissions,
} from '../../shared/accessControl.ts';

interface AuthConsentModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Lang;
  session: ServerAccountSession | null;
  initialFocus?: 'register' | 'verify_phone' | 'submit_kyc';
  onRegister: (payload: {
    authProvider: 'google' | 'email';
    email?: string;
    displayName: string;
    role: UserRole;
    acceptedTerms: boolean;
    acknowledgedPrivacy: boolean;
    marketingOptIn: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  onVerifyPhone: (phoneNumber: string, otpCode: string) => Promise<{ ok: boolean; error?: string }>;
  onSubmitKyc: () => Promise<{ ok: boolean; message?: string; error?: string }>;
  onLogout: () => Promise<void>;
}

const ROLE_ICONS: Record<UserRole, typeof User> = {
  individual: User,
  merchant: Store,
  company: Building2,
  institution: Landmark,
};

export const AuthConsentModal: React.FC<AuthConsentModalProps> = ({
  isOpen,
  onClose,
  lang,
  session,
  initialFocus,
  onRegister,
  onVerifyPhone,
  onSubmitKyc,
  onLogout,
}) => {
  const isAr = lang === 'ar';
  const perms = getEffectivePermissions(session);
  const isAuthenticated = Boolean(session && perms.effectiveTier !== 'guest');

  const [authProvider, setAuthProvider] = useState<'google' | 'email'>('email');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('individual');

  // Protocol T20: All consent controls MUST start unchecked
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acknowledgedPrivacy, setAcknowledgedPrivacy] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(false);

  const [activeDoc, setActiveDoc] = useState<'terms' | 'privacy' | 'operator' | null>(null);

  // Phone verification (Level 2 demo)
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otpCode, setOtpCode] = useState('');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setInfoMsg(null);
    if (!isAuthenticated) {
      setAcceptedTerms(false);
      setAcknowledgedPrivacy(false);
      setMarketingOptIn(false);
    }
  }, [isOpen, isAuthenticated, initialFocus]);

  useDialog(isOpen, onClose);

  if (!isOpen) return null;

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (!acceptedTerms || !acknowledgedPrivacy) {
      setErrorMsg(
        isAr
          ? 'يجب تفعيل الموافقة على شروط الاستخدام والإقرار بقراءة إشعار الخصوصية بشكل منفصل قبل التسجيل.'
          : 'You must separately accept User Terms and acknowledge reading the Privacy Notice before registering.'
      );
      return;
    }
    setBusy(true);
    try {
      const res = await onRegister({
        authProvider,
        email: authProvider === 'email' ? email.trim() : undefined,
        displayName: displayName.trim(),
        role,
        acceptedTerms,
        acknowledgedPrivacy,
        marketingOptIn,
      });
      if (!res.ok) {
        setErrorMsg(res.error || (isAr ? 'تعذر إتمام التسجيل.' : 'Registration failed.'));
        return;
      }
      setInfoMsg(
        isAr
          ? 'تم التسجيل في المستوى 1 (مستخدم مسجل). يلزم تأكيد رقم الهاتف قبل النشر أو حفظ النشاط بالحساب.'
          : 'Registered at Level 1. Phone verification is required before publishing or saving account activity.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePhoneVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const res = await onVerifyPhone(phoneNumber, otpCode);
      if (!res.ok) {
        setErrorMsg(res.error || (isAr ? 'تعذر تأكيد الهاتف.' : 'Phone verification failed.'));
        return;
      }
      setInfoMsg(
        isAr
          ? 'تم تفعيل رقم الهاتف (المستوى 2 — محاكاة تجريبية). يمكنك الآن تنفيذ الإجراء الذي تختاره بقرارك دون تنفيذ تلقائي.'
          : 'Phone verified (Level 2 — demo simulation). You may now explicitly perform your chosen action; no prior action was auto-executed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleKycRequest = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const res = await onSubmitKyc();
      if (!res.ok) {
        setErrorMsg(res.error || (isAr ? 'تعذر إرسال طلب KYC.' : 'KYC submission failed.'));
        return;
      }
      setInfoMsg(
        res.message ||
          (isAr
            ? 'تم تسجيل طلب KYC بحالة «قيد المراجعة». التكامل الرسمي للتحقق من الهوية غير متصل في هذه النسخة.'
            : 'KYC request recorded as Pending Review. Live official KYC integration is unavailable in this prototype.')
      );
    } finally {
      setBusy(false);
    }
  };

  const stateMeta = VERIFICATION_STATE_META[perms.verificationStatus];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'حساب المستخدم والتحقق المتدرج' : 'User Account & Graduated Verification'}
      onClick={onClose}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-3 sm:p-4"
    >
      <div
        data-auth-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[92dvh] flex flex-col rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-[#071121] px-4 sm:px-5 py-3.5 text-white shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold truncate">
              {isAuthenticated
                ? isAr
                  ? 'ملف المستخدم ومستوى التحقق'
                  : 'User Account & Verification Status'
                : isAr
                  ? 'دخول المستخدم والتسجيل المتدرج'
                  : 'User Sign In & Graduated Onboarding'}
            </h2>
            <p className="text-[11px] text-amber-300 truncate">
              {isAr
                ? 'محاكاة دخول وتحقق تجريبية — بوابات Google/SMS/KYC الإنتاجية غير متصلة'
                : 'Demo Auth & Verification Simulation — Live Google/SMS/KYC providers not connected'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
            >
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-950"
            >
              <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {!isAuthenticated ? (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              {/* Demo Integration Disclosure */}
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-[11px] text-sky-950 leading-relaxed flex items-start gap-2">
                <Info className="h-4 w-4 text-sky-700 shrink-0 mt-0.5" />
                <span>
                  {isAr
                    ? 'بيئة تجريبية: تسجيل Google والبريد يفتحان حساباً في المستوى 1 فقط، ولا يثبتان ملكية الهاتف أو يعتمدان الهوية (KYC).'
                    : 'Demo environment: Google or Email sign-in creates a Level 1 account only; it never proves phone ownership or grants KYC approval.'}
                </span>
              </div>

              {/* Provider Selector */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  {isAr ? 'طريقة التسجيل / الدخول' : 'Sign-In Method'}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-auth-provider="email"
                    onClick={() => setAuthProvider('email')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                      authProvider === 'email'
                        ? 'border-[#0B1528] bg-[#0B1528] text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Mail className="h-3.5 w-3.5" />
                    <span>{isAr ? 'البريد الإلكتروني' : 'Email'}</span>
                  </button>
                  <button
                    type="button"
                    data-auth-provider="google"
                    onClick={() => setAuthProvider('google')}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                      authProvider === 'google'
                        ? 'border-[#0B1528] bg-[#0B1528] text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                    <span>{isAr ? 'Google (محاكاة)' : 'Google (Demo)'}</span>
                  </button>
                </div>
              </div>

              {/* Display Name & Email */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    {isAr ? 'الاسم المعروض' : 'Display Name'}
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={isAr ? 'مثال: أحمد علي' : 'e.g. Ahmed Ali'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
                {authProvider === 'email' && (
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      {isAr ? 'البريد الإلكتروني *' : 'Email Address *'}
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs sm:text-sm focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Protocol A03: 4 Independent Account Types */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800">
                    {isAr ? 'نوع الحساب (بروتوكول A03)' : 'Account Type (Protocol A03)'}
                  </label>
                  <span className="text-[10px] text-slate-500">
                    {isAr ? 'مستقل عن حالة التوثيق' : 'Separate from verification'}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(['individual', 'merchant', 'company', 'institution'] as const).map((r) => {
                    const Icon = ROLE_ICONS[r];
                    const selected = role === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        data-register-role={r}
                        onClick={() => setRole(r)}
                        className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs font-semibold transition-colors ${
                          selected
                            ? 'border-[#D4AF37] bg-[#0B1528] text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className={`h-4 w-4 ${selected ? 'text-[#F5D061]' : 'text-slate-600'}`} />
                        <span>{isAr ? ACCOUNT_ROLE_META[r].labelAr : ACCOUNT_ROLE_META[r].labelEn}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  {isAr ? ACCOUNT_ROLE_META[role].summaryAr : ACCOUNT_ROLE_META[role].summaryEn}
                </p>
              </div>

              {/* Protocol T20: Access to Terms, Privacy, Operator Info + Separate Unchecked Controls */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                  <span className="text-xs font-bold text-slate-900">
                    {isAr ? 'الوثائق القانونية والموافقات (T20)' : 'Legal Disclosures & Consents (T20)'}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'terms', ar: 'شروط الاستخدام', en: 'User Terms' },
                        { id: 'privacy', ar: 'إشعار الخصوصية', en: 'Privacy Notice' },
                        { id: 'operator', ar: 'بيانات المشغّل', en: 'Operator Info' },
                      ] as const
                    ).map((doc) => (
                      <button
                        key={doc.id}
                        type="button"
                        data-legal-doc-btn={doc.id}
                        onClick={() => setActiveDoc((prev) => (prev === doc.id ? null : doc.id))}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold transition-colors ${
                          activeDoc === doc.id
                            ? 'border-sky-600 bg-sky-50 text-sky-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <FileText className="h-3 w-3" />
                        <span>{isAr ? doc.ar : doc.en}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {activeDoc && (
                  <div
                    data-legal-doc-panel={activeDoc}
                    className="rounded-lg border border-slate-200 bg-white p-3 text-[11px] text-slate-700 leading-relaxed space-y-1"
                  >
                    {activeDoc === 'terms' && (
                      <p>
                        {isAr
                          ? 'شروط الاستخدام: منصة حاجاتي ومحتاجاتي (بروتوكول 2.1) تتيح تبادل المنافع بموافقة المستخدم الصريحة فقط. التسجيل لا يفرض أي التزام مالي أو اتفاق تلقائي.'
                          : 'User Terms: Hagati & Mehtagati (Protocol 2.1) operates strictly on explicit user consent. Registration never imposes financial obligations or automatic agreements.'}
                      </p>
                    )}
                    {activeDoc === 'privacy' && (
                      <p>
                        {isAr
                          ? 'إشعار الخصوصية: بيانات التحقق والهوية والاتصال محمية ولا تُعرض للعامة أو الزوار. تظل المسودات الخاصة للزائر محلية على جهازه فقط.'
                          : 'Privacy Notice: Identity, contact, and verification records remain private and are never exposed publicly or to guests. Guest drafts stay strictly local.'}
                      </p>
                    )}
                    {activeDoc === 'operator' && (
                      <p>
                        {isAr
                          ? 'بيانات المشغّل: VISTARA AI GROUP — المرجع التشغيلي الرسمي HMM-OPS-NEBU-WABOTI-2.1-2026-11-12 (بروتوكول التشغيل 2.1، 12 نوفمبر 2026).'
                          : 'Operator Information: VISTARA AI GROUP — Official Reference HMM-OPS-NEBU-WABOTI-2.1-2026-11-12 (Operating Protocol 2.1, 12 November 2026).'}
                      </p>
                    )}
                  </div>
                )}

                <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    data-consent-terms="true"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0B1528]"
                  />
                  <span>
                    {isAr
                      ? 'أوافق على شروط الاستخدام (مطلوب للتسجيل — لا يُعد موافقة مالية).'
                      : 'I accept the User Terms (required — does not constitute financial consent).'}
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    data-consent-privacy="true"
                    checked={acknowledgedPrivacy}
                    onChange={(e) => setAcknowledgedPrivacy(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0B1528]"
                  />
                  <span>
                    {isAr
                      ? 'أقرّ بأنني اطّلعت على إشعار الخصوصية وفهمته (مطلوب بشكل منفصل).'
                      : 'I acknowledge reading and understanding the Privacy Notice (separate required control).'}
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    data-consent-marketing="true"
                    checked={marketingOptIn}
                    onChange={(e) => setMarketingOptIn(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0B1528]"
                  />
                  <span>
                    {isAr
                      ? 'أوافق اختيارياً على استلام تحديثات ورسائل تسويقية (اختياري ومفصول).'
                      : 'Optional: I consent to receiving marketing updates (separate & optional).'}
                  </span>
                </label>
              </div>

              <button
                type="submit"
                data-register-submit="true"
                disabled={busy}
                className="w-full rounded-xl bg-[#0B1528] px-4 py-3 text-xs sm:text-sm font-bold text-[#F5D061] hover:bg-slate-800 disabled:opacity-60 transition-colors"
              >
                {busy ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{isAr ? 'جارٍ التسجيل...' : 'Registering...'}</span>
                  </span>
                ) : isAr ? (
                  'إتمام التسجيل (المستوى 1 — مستخدم مسجل)'
                ) : (
                  'Complete Registration (Level 1 — Registered)'
                )}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Current Session Summary */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {isAr ? session?.displayNameAr : session?.displayNameEn}
                    </div>
                    <div className="text-[11px] text-slate-600">
                      {isAr ? 'نوع الحساب:' : 'Account Type:'}{' '}
                      <strong>
                        {session ? (isAr ? ACCOUNT_ROLE_META[session.role].labelAr : ACCOUNT_ROLE_META[session.role].labelEn) : ''}
                      </strong>
                      {session?.isDemoAccount && (
                        <span className="ms-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                          {isAr ? 'جلسة تحكيم تجريبية' : 'Demo Session'}
                        </span>
                      )}
                    </div>
                  </div>

                  <span className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-900">
                    {isAr ? stateMeta.labelAr : stateMeta.labelEn}
                  </span>
                </div>

                <p className="text-xs text-slate-700 leading-relaxed">
                  {isAr ? stateMeta.noteAr : stateMeta.noteEn}
                </p>
              </div>

              {/* Level 2: Phone Verification Form (only when not yet phone-verified and not suspended and not demo) */}
              {!session?.phoneVerified && !session?.accountSuspended && (
                <form
                  onSubmit={handlePhoneVerifySubmit}
                  className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 text-xs font-bold text-sky-950">
                    <Phone className="h-4 w-4 text-sky-700" />
                    <span>
                      {isAr
                        ? 'الخطوة التالية: تأكيد رقم الهاتف (المستوى 2 — محاكاة OTP)'
                        : 'Next Step: Phone Verification (Level 2 — Demo OTP)'}
                    </span>
                  </div>
                  <p className="text-[11px] text-sky-900 leading-relaxed">
                    {isAr
                      ? 'بوابة الرسائل SMS غير متصلة في هذه النسخة التجريبية؛ استخدم رقم هاتف مصري صحيح ورمز التحقق التجريبي 123456. لن يتم تنفيذ أي إجراء محظور سابقاً بشكل تلقائي بعد التحقق.'
                      : 'Live SMS gateway is not integrated in this prototype; enter a valid Egyptian mobile number and demo OTP 123456. Restricted actions are never auto-executed after verification.'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="tel"
                      required
                      data-verify-phone-input="true"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="01012345678"
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm focus:border-slate-900 focus:outline-none"
                    />
                    <input
                      type="text"
                      required
                      data-verify-otp-input="true"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder={isAr ? 'رمز التحقق (123456)' : 'Demo OTP (123456)'}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-mono-num focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    data-verify-phone-submit="true"
                    disabled={busy}
                    className="w-full rounded-lg bg-[#0B1528] px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {isAr ? 'تأكيد رقم الهاتف الآن (محاكاة)' : 'Verify Phone Number (Demo)'}
                  </button>
                </form>
              )}

              {/* Level 3: KYC Submission Notice (Honest non-production simulation) */}
              {session?.phoneVerified && session?.kycStatus !== 'approved' && !session?.accountSuspended && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-950">
                    <ShieldAlert className="h-4 w-4 text-amber-700" />
                    <span>
                      {isAr
                        ? 'توثيق الهوية (المستوى 3 — KYC)'
                        : 'Identity Verification (Level 3 — KYC)'}
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-900 leading-relaxed">
                    {isAr
                      ? 'تكامل مزود الهوية الرسمي (الرقم القومي / السجل التجاري) غير متصل في هذه النسخة. إرسال الطلب يسجل حالتك «قيد المراجعة» فقط ولا يمنح صلاحيات KYC تلقائياً. لتجربة سيناريوهات التحكيم استخدم لوحة «وضع التحكيم التجريبي».'
                      : 'Official National ID / Commercial Registry KYC integration is unavailable in this release. Submitting places your request in Pending Review without auto-granting KYC privileges. Judges can test all KYC states in Championship Demo Mode.'}
                  </p>
                  <button
                    type="button"
                    data-submit-kyc-btn="true"
                    disabled={busy || session.kycStatus === 'pending'}
                    onClick={handleKycRequest}
                    className="rounded-lg bg-amber-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-950 disabled:opacity-50"
                  >
                    {session.kycStatus === 'pending'
                      ? isAr
                        ? 'الطلب قيد المراجعة حالياً'
                        : 'Request Currently Pending Review'
                      : isAr
                        ? 'تسجيل طلب توثيق الهوية (قيد المراجعة)'
                        : 'Submit KYC Request (Pending Review)'}
                  </button>
                </div>
              )}

              {/* Logout Button */}
              <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  data-logout-btn="true"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onLogout();
                      onClose();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{isAr ? 'تسجيل الخروج والعودة كزائر' : 'Log Out & Restore Guest'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                >
                  {isAr ? 'إغلاق' : 'Close'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
