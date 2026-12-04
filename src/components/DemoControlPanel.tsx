import { useDialog } from '../utils/useDialog.ts';
import React, { useState } from 'react';
import {
  Building2,
  FlaskConical,
  Landmark,
  Loader2,
  LogOut,
  ShieldAlert,
  Store,
  User,
  X,
} from 'lucide-react';
import type { Lang, ServerAccountSession, UserRole } from '../types.ts';
import { ACCOUNT_ROLE_META } from '../../shared/accessControl.ts';

export type DemoAccessState =
  | 'guest'
  | 'registered'
  | 'phone'
  | 'kyc_approved'
  | 'kyc_pending'
  | 'kyc_needs_info'
  | 'kyc_expired'
  | 'suspended';

interface DemoControlPanelProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Lang;
  session: ServerAccountSession | null;
  onSwitchDemoState: (role: UserRole, accessState: DemoAccessState) => Promise<void>;
  onExitDemoMode: () => Promise<void>;
}

const ROLE_OPTIONS: Array<{ id: UserRole; icon: typeof User }> = [
  { id: 'individual', icon: User },
  { id: 'merchant', icon: Store },
  { id: 'company', icon: Building2 },
  { id: 'institution', icon: Landmark },
];

const ACCESS_STATE_OPTIONS: Array<{ id: DemoAccessState; ar: string; en: string }> = [
  { id: 'guest', ar: 'زائر (المستوى 0)', en: 'Guest (Level 0)' },
  { id: 'registered', ar: 'مستخدم مسجل (المستوى 1)', en: 'Registered (Level 1)' },
  { id: 'phone', ar: 'مفعل بالهاتف (المستوى 2)', en: 'Phone Verified (Level 2)' },
  { id: 'kyc_approved', ar: 'موثق الهوية (KYC معتمد)', en: 'KYC Approved (Level 3)' },
  { id: 'kyc_pending', ar: 'قيد المراجعة (KYC Pending)', en: 'KYC Pending' },
  { id: 'kyc_needs_info', ar: 'يحتاج استكمالًا (Needs Info)', en: 'KYC Needs Additional Info' },
  { id: 'kyc_expired', ar: 'منتهي التوثيق (Expired)', en: 'KYC Expired' },
  { id: 'suspended', ar: 'حساب موقوف (Suspended)', en: 'Account Suspended' },
];

function inferCurrentDemoAccessState(session: ServerAccountSession | null): DemoAccessState {
  if (!session) return 'guest';
  if (session.accountSuspended || session.verificationStatus === 'suspended') return 'suspended';
  if (session.kycStatus === 'approved' && session.accessTier === 'kyc') return 'kyc_approved';
  if (session.kycStatus === 'pending') return 'kyc_pending';
  if (session.kycStatus === 'needs_info') return 'kyc_needs_info';
  if (session.kycStatus === 'expired') return 'kyc_expired';
  if (session.phoneVerified || session.accessTier === 'phone') return 'phone';
  if (session.accessTier === 'registered') return 'registered';
  return 'guest';
}

export const DemoControlPanel: React.FC<DemoControlPanelProps> = ({
  isOpen,
  onClose,
  lang,
  session,
  onSwitchDemoState,
  onExitDemoMode,
}) => {
  const isAr = lang === 'ar';
  const [selectedRole, setSelectedRole] = useState<UserRole>(session?.role ?? 'individual');
  const [selectedState, setSelectedState] = useState<DemoAccessState>(
    inferCurrentDemoAccessState(session)
  );
  const [busy, setBusy] = useState(false);

  useDialog(isOpen, onClose);

  if (!isOpen) return null;

  const applySelection = async (nextRole: UserRole, nextState: DemoAccessState) => {
    setSelectedRole(nextRole);
    setSelectedState(nextState);
    setBusy(true);
    try {
      await onSwitchDemoState(nextRole, nextState);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'وضع العرض التجريبي للتحكيم' : 'Championship Demonstration Mode'}
      onClick={onClose}
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/65 backdrop-blur-[2px] p-3 sm:p-4"
    >
      <div
        data-demo-panel="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-2xl border border-amber-400/50 bg-white text-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 bg-[#071121] px-4 sm:px-5 py-3.5 text-white shrink-0 border-b border-amber-400/30">
          <div className="flex items-center gap-2 min-w-0">
            <FlaskConical className="h-4 w-4 text-[#F5D061] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                {isAr
                  ? 'وضع العرض التجريبي للتحكيم (معزول)'
                  : 'Championship Demonstration Mode (Isolated)'}
              </h2>
              <p className="text-[11px] text-amber-300 truncate">
                {isAr
                  ? 'لتجربة كل السيناريوهات دون منح أي صلاحيات إنتاجية حقيقية'
                  : 'Experience every scenario without granting any production privileges'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق لوحة التحكيم' : 'Close Demo Panel'}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Mandatory Demo Isolation Notice */}
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 leading-relaxed flex items-start gap-2.5">
            <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-bold">
                {isAr
                  ? 'تنبيه عزل وضع التحكيم (بيانات محاكاة فقط):'
                  : 'Demonstration Isolation Notice (Simulated Data Only):'}
              </div>
              <p>
                {isAr
                  ? 'جميع الحسابات والأرصدة وحالات التحقق والعمليات في هذا الوضع هي محاكاة تجريبية معزولة عن رحلة المستخدم العادي، ولا تمنح أي تحقق حقيقي أو صلاحيات إنتاجية.'
                  : 'All accounts, balances, verification statuses, and transactions in this mode are simulated demonstration data isolated from ordinary user onboarding, and never grant real verification or production privileges.'}
              </p>
            </div>
          </div>

          {/* Account Type Selector */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-800">
              {isAr ? '1. نوع الحساب التجريبي (مستقل عن التحقق):' : '1. Demo Account Type (Independent of Verification):'}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ROLE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = selectedRole === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-demo-role={opt.id}
                    disabled={busy}
                    onClick={() => void applySelection(opt.id, selectedState)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[#0B1528] bg-[#0B1528] text-[#F5D061]'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {isAr ? ACCOUNT_ROLE_META[opt.id].labelAr : ACCOUNT_ROLE_META[opt.id].labelEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Access State Selector */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-800">
              {isAr ? '2. حالة الوصول والتحقق التجريبية:' : '2. Demo Access & Verification State:'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ACCESS_STATE_OPTIONS.map((st) => {
                const active = selectedState === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    data-demo-state={st.id}
                    disabled={busy}
                    onClick={() => void applySelection(selectedRole, st.id)}
                    className={`text-start rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-[#D4AF37] bg-[#0B1528] text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {isAr ? st.ar : st.en}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              data-demo-exit="true"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onExitDemoMode();
                  setSelectedState('guest');
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{isAr ? 'إنهاء وضع التحكيم والعودة كزائر' : 'Exit Demo & Restore Guest'}</span>
            </button>

            <div className="flex items-center gap-2">
              {busy && <Loader2 className="h-4 w-4 animate-spin text-slate-500" />}
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-bold text-[#F5D061] hover:bg-slate-800"
              >
                {isAr ? 'متابعة التجربة' : 'Continue Preview'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
