import React, { useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Lock,
  MessageCircle,
  PlusCircle,
  RotateCcw,
  Send,
  Shield,
  Wallet,
} from 'lucide-react';
import type { AccessTier, Lang, NebuWallet, VerificationStatus } from '../types.ts';

interface NebuWalletViewProps {
  lang: Lang;
  accessTier: AccessTier;
  verificationStatus: VerificationStatus;
  canTransactNebu: boolean;
  wallet: NebuWallet | null;
  onTopUp: (amountNebu: number, channel: 'instapay' | 'card' | 'wallet') => Promise<boolean>;
  onOpenTransferDrawer?: () => void;
  onAskNasih: (prompt: string) => void;
  onRequestTierUpgrade: () => void;
}

const PRESET_AMOUNTS = [500, 1000, 2500, 5000];

export const NebuWalletView: React.FC<NebuWalletViewProps> = ({
  lang,
  accessTier: _accessTier,
  verificationStatus,
  canTransactNebu,
  wallet,
  onTopUp,
  onOpenTransferDrawer,
  onAskNasih,
  onRequestTierUpgrade,
}) => {
  const [showTopUp, setShowTopUp] = useState(false);
  const [amountInput, setAmountInput] = useState('1000');
  const [channel, setChannel] = useState<'instapay' | 'card' | 'wallet'>('instapay');
  const [submitting, setSubmitting] = useState(false);

  const handleConfirmTopUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canTransactNebu) {
      onRequestTierUpgrade();
      return;
    }
    const parsed = Number(amountInput);
    if (!Number.isFinite(parsed) || parsed < 50) return;
    setSubmitting(true);
    try {
      const ok = await onTopUp(parsed, channel);
      if (ok) {
        setShowTopUp(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const buckets = [
    {
      key: 'available',
      labelAr: 'الرصيد المتاح',
      labelEn: 'Available Balance',
      value: wallet?.available ?? null,
      noteAr: 'متاح للاستخدام في أي منفعة أو للاسترداد بالجنيه عبر قناة موثقة',
      noteEn: 'Usable in future deals or redeemable in EGP via a verified channel',
      icon: Wallet,
      accent: 'text-emerald-700',
    },
    {
      key: 'guaranteeHeld',
      labelAr: 'الضمان',
      labelEn: 'Guarantee Held',
      value: wallet?.guaranteeHeld ?? null,
      noteAr: 'محجوز ضمان التزام للدوائر المفعّلة ولا يُعامل كرصيد متاح',
      noteEn: 'Commitment guarantee for active circles; never treated as available',
      icon: Shield,
      accent: 'text-amber-700',
    },
    {
      key: 'valueDiffHeld',
      labelAr: 'فروق قيم',
      labelEn: 'Value Differences Held',
      value: wallet?.valueDiffHeld ?? null,
      noteAr: 'محجوز فرق القيمة — لا يُسلَّم للطرف الآخر إلا بعد استلام حقك وقبول المعاينة',
      noteEn: 'Released to counterparty only after you receive your item and accept inspection',
      icon: Lock,
      accent: 'text-sky-700',
    },
    {
      key: 'pendingRefund',
      labelAr: 'الاسترداد المعلق',
      labelEn: 'Pending Refund',
      value: wallet?.pendingRefund ?? null,
      noteAr: 'مبالغ قيد التحويل العكسي إلى حسابك البنكي المتحقق منه',
      noteEn: 'Amounts queued for bank payout to your verified account',
      icon: RotateCcw,
      accent: 'text-slate-700',
    },
  ];

  const bucketName = (b: NebuWallet['ledger'][number]['bucket']) => {
    const map = {
      available: lang === 'ar' ? 'الرصيد المتاح' : 'Available',
      guaranteeHeld: lang === 'ar' ? 'الضمان' : 'Guarantee',
      valueDiffHeld: lang === 'ar' ? 'فروق قيم' : 'Value Diff',
      pendingRefund: lang === 'ar' ? 'استرداد معلق' : 'Pending Refund',
    };
    return map[b];
  };

  return (
    <section className="space-y-6">
      <div className="border-b border-slate-200 pb-4 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            {lang === 'ar'
              ? 'نبو — NEBU (1 NEBU = 1 EGP)'
              : 'NEBU — نبو (1 NEBU = 1 EGP)'}
          </h2>
          <p className="mt-1 text-sm text-slate-600 max-w-3xl">
            {wallet === null
              ? lang === 'ar'
                ? 'مدخل تعريفي لوحدة التسوية الرسمية «نبو — NEBU» (1 نبو = 1 جنيه مصري). الأرصدة الشخصية وسجل الحركات محجوبة عن الزائر والمستوى المسجل غير المؤكد حتى استكمال التحقق.'
                : 'Entry overview for the official settlement unit "NEBU — نبو" (1 NEBU = 1 EGP). Personal balances and ledger history remain hidden from guests and unverified Level 1 accounts.'
              : lang === 'ar'
                ? 'محفظة منطقية واحدة بفئات سجل منفصلة (1 نبو = 1 جنيه مصري). الأرقام المعروضة أدناه أرصدة محاكاة تجريبية فقط للعرض التوضيحي ولا تمثل أموالاً حقيقية مودعة أو مسحوبة.'
                : 'One logical wallet with separate ledger categories (1 NEBU = 1 EGP). All balances shown below are simulated demonstration data only and do not represent real deposited or withdrawable money.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-nebu-topup-btn="true"
            onClick={() => {
              if (!canTransactNebu) {
                onRequestTierUpgrade();
                return;
              }
              setShowTopUp((s) => !s);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <PlusCircle className="h-3.5 w-3.5 text-amber-400" />
            <span>{lang === 'ar' ? 'شحن المحفظة' : 'Top Up Nebu'}</span>
          </button>
          {onOpenTransferDrawer && (
            <button
              type="button"
              data-nebu-transfer-btn="true"
              onClick={() => {
                if (!canTransactNebu) {
                  onRequestTierUpgrade();
                  return;
                }
                onOpenTransferDrawer();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700/30 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5 text-emerald-700" />
              <span>{lang === 'ar' ? 'تحويل نبو' : 'Transfer Nebu'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onAskNasih(
                lang === 'ar'
                  ? 'اشرح لي الفرق بين الرصيد المتاح والضمان وفروق القيم في محفظة نبو وكيف يتم الشحن والاسترداد؟'
                  : 'Explain Available Balance, Guarantee, Value Differences, and how top-up and redemption work in Nebu.'
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <MessageCircle className="h-3.5 w-3.5 text-sky-700" />
            <span>{lang === 'ar' ? 'اسأل ناصح' : 'Ask Nasih'}</span>
          </button>
        </div>
      </div>

      {/* Interactive Top-Up Panel */}
      {showTopUp && wallet && canTransactNebu && (
        <form
          onSubmit={handleConfirmTopUp}
          className="rounded-xl border border-amber-300 bg-amber-50/40 p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {lang === 'ar'
                  ? 'محاكاة شحن رصيد نبو التجريبي (1 نبو = 1 جنيه مصري)'
                  : 'Simulate Demo Nebu Top-Up (1 Nebu = 1 EGP)'}
              </h3>
              <p className="text-xs text-amber-950 font-medium mt-0.5">
                {lang === 'ar'
                  ? `تنبيه نقطة القرار: رصيدك التجريبي المتاح حالياً ${wallet.available.toLocaleString()} نبو. هذه العملية محاكاة تجريبية فقط داخل النموذج ولا يتم خصم أو تحويل أي مبلغ حقيقي من حسابك البنكي أو بطاقتك.`
                  : `Decision Notice: Your current simulated Available Balance is ${wallet.available.toLocaleString()} Nebu. This top-up is a prototype simulation only — no real EGP is charged from any bank, card, or mobile wallet.`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                {lang === 'ar' ? 'المبلغ بالجنيه المصري (نبو)' : 'Amount in EGP (Nebu)'}
              </label>
              <input
                type="number"
                min={50}
                max={250000}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num text-sm font-semibold text-slate-900 focus:border-slate-900 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {PRESET_AMOUNTS.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAmountInput(String(amt))}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono-num text-xs font-medium text-slate-700 hover:border-slate-400"
                  >
                    +{amt.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                {lang === 'ar' ? 'قناة الدفع الموثقة' : 'Verified Payment Channel'}
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as 'instapay' | 'card' | 'wallet')}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                <option value="instapay">
                  {lang === 'ar' ? 'إنستاباي / تحويل بنكي' : 'InstaPay / Bank Transfer'}
                </option>
                <option value="card">
                  {lang === 'ar' ? 'بطاقة بنكية مفعلة' : 'Verified Bank Card'}
                </option>
                <option value="wallet">
                  {lang === 'ar' ? 'محفظة إلكترونية' : 'Mobile Wallet'}
                </option>
              </select>
            </div>

            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>
                  {submitting
                    ? lang === 'ar'
                      ? 'جارٍ التأكيد...'
                      : 'Confirming...'
                    : lang === 'ar'
                      ? 'تأكيد الشحن الآن'
                      : 'Confirm Top-Up'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setShowTopUp(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          </div>
        </form>
      )}

      {!canTransactNebu && (
        <div
          data-nebu-restricted-banner="true"
          className="rounded-xl border border-amber-200 bg-amber-50/70 px-5 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="text-xs sm:text-sm text-amber-950 leading-relaxed">
            <strong>
              {verificationStatus === 'suspended'
                ? lang === 'ar'
                  ? 'الحساب موقوف مؤقتاً:'
                  : 'Account Suspended:'
                : lang === 'ar'
                  ? 'ضوابط الوصول لـ نبو — NEBU:'
                  : 'NEBU Access Control:'}
            </strong>{' '}
            {wallet === null
              ? lang === 'ar'
                ? 'لا تُعرض الأرصدة الشخصية للزائر أو المستوى المسجل الأولي، ولا يُمنح رصيد نبو لمجرد التسجيل أو النشر. الشراء والتحويل والاسترداد تتطلب توثيق الهوية المعتمد (KYC).'
                : 'Personal balances are hidden for Guests and Level 1 users, and NEBU is never issued merely for registering or publishing. Purchase, transfer, and redemption require approved KYC.'
              : lang === 'ar'
                ? 'أرصدتك القائمة محفوظة، لكن أي شحن أو تحويل أو استرداد أو حجز ضمان يتطلب حالة توثيق هوية معتمدة (KYC).'
                : 'Existing balances remain preserved, while any NEBU purchase, transfer, guarantee hold, or redemption requires approved KYC verification.'}
          </div>
          <button
            type="button"
            onClick={onRequestTierUpgrade}
            className="rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-[#F5D061] hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            {lang === 'ar' ? 'عرض خطوة التحقق المطلوبة' : 'View Required Verification'}
          </button>
        </div>
      )}

      {/* 4 strictly separated buckets (values hidden for Guest / Level 1) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {buckets.map((bucket) => {
          const Icon = bucket.icon;
          return (
            <div key={bucket.key} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>{lang === 'ar' ? bucket.labelAr : bucket.labelEn}</span>
                <Icon className={`h-4 w-4 ${bucket.accent}`} />
              </div>
              <div className="mt-3 flex items-baseline gap-1.5">
                <span
                  data-nebu-bucket-value={bucket.key}
                  className="font-mono-num text-2xl font-bold text-slate-900"
                >
                  {bucket.value !== null
                    ? bucket.value.toLocaleString()
                    : lang === 'ar'
                      ? 'محجوب للزائر'
                      : 'Hidden'}
                </span>
                {bucket.value !== null && (
                  <span className="text-xs font-medium text-slate-500">
                    {lang === 'ar' ? 'نبو' : 'Nebu'}
                  </span>
                )}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                {lang === 'ar' ? bucket.noteAr : bucket.noteEn}
              </p>
            </div>
          );
        })}
      </div>

      {/* Ledger table (hidden when personal balances are protected) */}
      {wallet ? (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-4 sm:px-6 py-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Banknote className="h-4 w-4 text-amber-700" />
              <h3 className="text-sm font-bold text-slate-900">
                {lang === 'ar' ? 'سجل حركات نبو المفصّل' : 'Detailed Nebu Ledger'}
              </h3>
            </div>
            <span className="text-xs text-slate-500">
              {lang === 'ar' ? 'بيانات عرض تجريبية' : 'Demonstration ledger data'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="px-4 sm:px-6 py-3 text-start font-medium">
                    {lang === 'ar' ? 'التاريخ' : 'Date'}
                  </th>
                  <th className="px-4 py-3 text-start font-medium">
                    {lang === 'ar' ? 'البيان' : 'Description'}
                  </th>
                  <th className="px-4 py-3 text-start font-medium">
                    {lang === 'ar' ? 'البند المستقل' : 'Bucket'}
                  </th>
                  <th className="px-4 sm:px-6 py-3 text-end font-medium">
                    {lang === 'ar' ? 'القيمة (نبو)' : 'Amount (Nebu)'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {wallet.ledger.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/50">
                    <td className="px-4 sm:px-6 py-3.5 font-mono-num text-xs text-slate-500 whitespace-nowrap">
                      {row.date}
                    </td>
                    <td className="px-4 py-3.5 text-slate-800">
                      {lang === 'ar' ? row.labelAr : row.labelEn}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                      {bucketName(row.bucket)}
                    </td>
                    <td className="px-4 sm:px-6 py-3.5 text-end font-mono-num font-semibold whitespace-nowrap">
                      <span
                        className={
                          row.direction === 'credit'
                            ? 'text-emerald-700'
                            : row.direction === 'debit'
                              ? 'text-rose-700'
                              : row.direction === 'hold'
                                ? 'text-amber-800'
                                : 'text-slate-700'
                        }
                      >
                        {row.direction === 'credit' ? '+' : row.direction === 'debit' ? '-' : ''}
                        {row.amountNebu.toLocaleString()} {lang === 'ar' ? 'نبو' : 'Nebu'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div
          data-nebu-ledger-protected="true"
          className="rounded-xl border border-slate-200 bg-white p-5 text-xs sm:text-sm text-slate-600 text-center"
        >
          {lang === 'ar'
            ? 'سجل الحركات والأرصدة الشخصية محمي ولا يُعرض للزائر أو للحسابات غير المؤكدة.'
            : 'Personal ledger history and balances are protected and hidden for Guests and unverified accounts.'}
        </div>
      )}
    </section>
  );
};
