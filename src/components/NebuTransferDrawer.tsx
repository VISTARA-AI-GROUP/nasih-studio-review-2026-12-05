import { useDialog } from '../utils/useDialog.ts';
import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Send,
  ShieldCheck,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import type { AccessTier, Lang } from '../types.ts';

export interface SuggestedNebuRecipient {
  id: string;
  nameAr: string;
  nameEn: string;
}

interface NebuTransferDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Lang;
  accessTier: AccessTier;
  canTransactNebu: boolean;
  availableBalance: number;
  onTransfer: (recipientId: string, amountNebu: number) => Promise<boolean>;
  onRequestTierUpgrade: () => void;
  suggestedRecipients?: SuggestedNebuRecipient[];
}

const PRESET_TRANSFER_AMOUNTS = [100, 250, 500, 1000];
const RECIPIENT_ID_PATTERN = /^[A-Za-z0-9._@-]{2,64}$/;

export const NebuTransferDrawer: React.FC<NebuTransferDrawerProps> = ({
  isOpen,
  onClose,
  lang,
  accessTier: _accessTier,
  canTransactNebu,
  availableBalance,
  onTransfer,
  onRequestTierUpgrade,
  suggestedRecipients = [],
}) => {
  const [recipientId, setRecipientId] = useState('');
  const [amountInput, setAmountInput] = useState('250');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLocalError(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, submitting]);

  useDialog(isOpen, onClose);
  if (!isOpen) return null;

  const trimmedRecipient = recipientId.trim();
  const parsedAmount = Math.round(Number(amountInput));
  const isValidAmount = Number.isFinite(parsedAmount) && parsedAmount >= 1;
  const exceedsBalance = isValidAmount && parsedAmount > availableBalance;
  const remainingAfterTransfer =
    isValidAmount && !exceedsBalance ? availableBalance - parsedAmount : availableBalance;
  const recipientFormatInvalid =
    trimmedRecipient.length > 0 && !RECIPIENT_ID_PATTERN.test(trimmedRecipient);

  const canSubmit =
    canTransactNebu &&
    !submitting &&
    trimmedRecipient.length >= 2 &&
    !recipientFormatInvalid &&
    isValidAmount &&
    !exceedsBalance;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!canTransactNebu) {
      onRequestTierUpgrade();
      return;
    }
    if (!trimmedRecipient || !RECIPIENT_ID_PATTERN.test(trimmedRecipient)) {
      setLocalError(
        lang === 'ar'
          ? 'يرجى إدخال معرف مستلم صحيح (2 إلى 64 حرفاً أو رقماً بدون مسافات).'
          : 'Please enter a valid recipient ID (2–64 alphanumeric, dot, dash, underscore, or @ characters).'
      );
      return;
    }
    if (!isValidAmount) {
      setLocalError(
        lang === 'ar'
          ? 'يرجى إدخال مبلغ تحويل صحيح أكبر من صفر.'
          : 'Please enter a valid transfer amount greater than zero.'
      );
      return;
    }
    if (parsedAmount > availableBalance) {
      setLocalError(
        lang === 'ar'
          ? `المبلغ المطلوب (${parsedAmount.toLocaleString()} نبو) يتجاوز رصيدك المتاح (${availableBalance.toLocaleString()} نبو).`
          : `Requested amount (${parsedAmount.toLocaleString()} Nebu) exceeds your available balance (${availableBalance.toLocaleString()} Nebu).`
      );
      return;
    }

    setSubmitting(true);
    try {
      const ok = await onTransfer(trimmedRecipient, parsedAmount);
      if (ok) {
        setRecipientId('');
        setAmountInput('250');
        setLocalError(null);
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="nebu-transfer-drawer-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-[2px]"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl border-s border-slate-200 overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-[#0B1528] px-6 py-5 text-white border-b border-amber-400/20">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#F5D061]">
              <Send className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'محفظة نبو · تحويل مباشر' : 'Nebu Wallet · Direct Transfer'}</span>
            </div>
            <h2 id="nebu-transfer-drawer-title" className="text-lg font-bold tracking-tight">
              {lang === 'ar' ? 'تحويل رصيد نبو لعضو آخر' : 'Transfer Nebu to Another User'}
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={lang === 'ar' ? 'إغلاق لوحة التحويل' : 'Close transfer drawer'}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-50 transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col justify-between overflow-y-auto">
          <div className="p-6 space-y-5">
            {/* Available Balance Summary */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <Wallet className="h-3.5 w-3.5 text-emerald-700" />
                  <span>{lang === 'ar' ? 'الرصيد المتاح للتحويل' : 'Available to Transfer'}</span>
                </span>
                <span className="font-mono-num text-[11px] text-slate-500">
                  {lang === 'ar' ? '1 نبو = 1 جنيه' : '1 Nebu = 1 EGP'}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div className="font-mono-num text-2xl font-extrabold text-slate-950">
                  {availableBalance.toLocaleString()}{' '}
                  <span className="text-xs font-medium text-slate-500">
                    {lang === 'ar' ? 'نبو' : 'Nebu'}
                  </span>
                </div>
                {isValidAmount && !exceedsBalance && (
                  <span className="font-mono-num text-xs font-medium text-slate-600">
                    {lang === 'ar'
                      ? `المتبقي: ${remainingAfterTransfer.toLocaleString()} نبو`
                      : `After: ${remainingAfterTransfer.toLocaleString()} Nebu`}
                  </span>
                )}
              </div>
              <p className="text-[11px] leading-relaxed text-amber-950 rounded-lg border border-amber-200 bg-amber-50/75 px-3 py-2">
                {lang === 'ar'
                  ? 'تنبيه محاكاة: هذا التحويل يتم داخل رصيد العرض التجريبي فقط دون خصم أو تحويل أموال حقيقية.'
                  : 'Simulation Notice: This transfer updates demo balances only and moves no real money.'}
              </p>
            </div>

            {/* KYC Gate Banner */}
            {!canTransactNebu && (
              <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-xs text-amber-950">
                  <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    {lang === 'ar'
                      ? 'يتطلب تحويل رصيد نبو مستوى «موثق الهوية KYC» لحماية أرصدة الأعضاء.'
                      : 'Transferring Nebu balance requires KYC Verified tier to protect member balances.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRequestTierUpgrade}
                  className="w-full rounded-lg bg-[#0B1528] px-3.5 py-2 text-xs font-semibold text-[#F5D061] hover:bg-slate-800 transition-colors"
                >
                  {lang === 'ar' ? 'عرض خطوة التحقق المطلوبة' : 'View Required Verification'}
                </button>
              </div>
            )}

            {/* Recipient ID Field */}
            <div className="space-y-2">
              <label
                htmlFor="nebu-recipient-id"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-800"
              >
                <UserCheck className="h-3.5 w-3.5 text-amber-700" />
                <span>{lang === 'ar' ? 'معرّف المستلم (User ID)' : 'Recipient User ID'}</span>
              </label>
              <input
                id="nebu-recipient-id"
                type="text"
                dir="ltr"
                autoComplete="off"
                value={recipientId}
                onChange={(e) => {
                  setRecipientId(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder="acc-demo-lst-101"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono-num text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0B1528] focus:outline-none"
              />
              {recipientFormatInvalid && (
                <p className="text-xs text-rose-700">
                  {lang === 'ar'
                    ? 'استخدم أحرفاً أو أرقاماً فقط (مثل acc-demo-lst-101) دون مسافات.'
                    : 'Use 2–64 characters without spaces (e.g. acc-demo-lst-101).'}
                </p>
              )}

              {suggestedRecipients.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-medium text-slate-500">
                    {lang === 'ar' ? 'معرفات عرض جاهزة للتجربة:' : 'Quick-select demo recipients:'}
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {suggestedRecipients.map((rec) => {
                      const active = trimmedRecipient === rec.id;
                      return (
                        <button
                          key={rec.id}
                          type="button"
                          onClick={() => {
                            setRecipientId(rec.id);
                            setLocalError(null);
                          }}
                          className={`text-start rounded-lg border px-2.5 py-2 transition-colors ${
                            active
                              ? 'border-[#0B1528] bg-[#0B1528] text-white'
                              : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-400'
                          }`}
                        >
                          <div className="truncate text-xs font-semibold">
                            {lang === 'ar' ? rec.nameAr : rec.nameEn}
                          </div>
                          <div
                            dir="ltr"
                            className={`truncate font-mono-num text-[11px] ${
                              active ? 'text-[#F5D061]' : 'text-slate-500'
                            }`}
                          >
                            {rec.id}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Transfer Amount Field */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="nebu-transfer-amount"
                  className="text-xs font-semibold text-slate-800"
                >
                  {lang === 'ar' ? 'مبلغ التحويل (نبو)' : 'Transfer Amount (Nebu)'}
                </label>
                {availableBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAmountInput(String(availableBalance));
                      setLocalError(null);
                    }}
                    className="text-[11px] font-semibold text-amber-800 hover:text-amber-950 transition-colors"
                  >
                    {lang === 'ar' ? 'استخدام كامل الرصيد المتاح' : 'Use Max Available'}
                  </button>
                )}
              </div>
              <input
                id="nebu-transfer-amount"
                type="number"
                min={1}
                max={250000}
                step={1}
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder={lang === 'ar' ? 'أدخل المبلغ' : 'Enter amount'}
                className={`w-full rounded-lg border bg-white px-3.5 py-2.5 font-mono-num text-sm font-semibold text-slate-900 focus:outline-none ${
                  exceedsBalance
                    ? 'border-rose-500 focus:border-rose-600'
                    : 'border-slate-300 focus:border-[#0B1528]'
                }`}
              />

              <div className="flex flex-wrap items-center gap-1.5">
                {PRESET_TRANSFER_AMOUNTS.map((preset) => {
                  const disabledPreset = preset > availableBalance;
                  return (
                    <button
                      key={preset}
                      type="button"
                      disabled={disabledPreset}
                      onClick={() => {
                        setAmountInput(String(preset));
                        setLocalError(null);
                      }}
                      className={`rounded-md border px-2.5 py-1 font-mono-num text-xs font-semibold transition-colors disabled:opacity-40 ${
                        parsedAmount === preset
                          ? 'border-[#0B1528] bg-[#0B1528] text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                      }`}
                    >
                      {preset.toLocaleString()}
                    </button>
                  );
                })}
              </div>

              {exceedsBalance && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>
                    {lang === 'ar'
                      ? `الرصيد المتاح (${availableBalance.toLocaleString()} نبو) غير كافٍ لهذا التحويل.`
                      : `Insufficient available balance (${availableBalance.toLocaleString()} Nebu) for this transfer.`}
                  </span>
                </div>
              )}
            </div>

            {localError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{localError}</span>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="border-t border-slate-200 bg-slate-50/80 px-6 py-4 flex items-center gap-2.5">
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {submitting
                  ? lang === 'ar'
                    ? 'جارٍ تنفيذ التحويل...'
                    : 'Transferring...'
                  : lang === 'ar'
                    ? `تأكيد تحويل ${isValidAmount ? parsedAmount.toLocaleString() : 0} نبو`
                    : `Confirm Transfer (${isValidAmount ? parsedAmount.toLocaleString() : 0} Nebu)`}
              </span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
};
