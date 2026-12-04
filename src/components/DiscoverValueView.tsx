import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Loader2,
  MessageCircle,
  Mic,
  Scale,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import type {
  DiscoverValueReturnContext,
  ExecutionMode,
  Lang,
  SelectedValuationTransfer,
  ValuationCategoryFamily,
  ValuationCondition,
  ValuationPricingUnit,
  ValuationPurpose,
  ValuationRecord,
} from '../types.ts';
import { safeApiFetch } from '../utils/apiClient.ts';
import { prepareTranscriptionAudio } from '../utils/transcriptionAudio.ts';
import { ValuationResultCard } from './ValuationResultCard.tsx';

export interface DiscoverValueViewProps {
  lang: Lang;
  returnContext: DiscoverValueReturnContext | null;
  onBackHome: () => void;
  onReturnToSource: () => void;
  onTransferToDoor: (transfer: SelectedValuationTransfer) => void;
  onAskNasih: (prompt: string) => void;
}

const GOV_OPTIONS = [
  { ar: 'القاهرة', en: 'Cairo' },
  { ar: 'الجيزة', en: 'Giza' },
  { ar: 'الإسكندرية', en: 'Alexandria' },
  { ar: 'الدقهلية', en: 'Dakahlia' },
  { ar: 'الشرقية', en: 'Sharqia' },
  { ar: 'القليوبية', en: 'Qalyubia' },
];

const CATEGORY_OPTIONS: Array<{ id: ValuationCategoryFamily; ar: string; en: string }> = [
  { id: 'goods', ar: 'سلعة / جهاز', en: 'Item / Electronics' },
  { id: 'car', ar: 'سيارة', en: 'Vehicle / Car' },
  { id: 'education', ar: 'تعليم / دروس', en: 'Education / Tutoring' },
  { id: 'repair', ar: 'صيانة وإصلاح', en: 'Repair / Maintenance' },
  { id: 'service', ar: 'خدمة / مهارة', en: 'Service / Skill' },
  { id: 'rental_time', ar: 'إيجار / وقت', en: 'Rental / Time' },
  { id: 'open', ar: 'أخرى (مجال مفتوح)', en: 'Other (Open Domain)' },
];

async function compressPreviewImage(file: File, maxDim = 720): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read_failed'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const DiscoverValueView: React.FC<DiscoverValueViewProps> = ({
  lang,
  returnContext,
  onBackHome,
  onReturnToSource,
  onTransferToDoor,
  onAskNasih,
}) => {
  const isAr = lang === 'ar';
  const BackArrow = isAr ? ArrowRight : ArrowLeft;

  const [purpose, setPurpose] = useState<ValuationPurpose>(
    returnContext?.initialPurpose ?? 'have'
  );
  const [categoryFamily, setCategoryFamily] = useState<ValuationCategoryFamily>(
    returnContext?.initialCategoryFamily ?? 'goods'
  );
  const [title, setTitle] = useState(returnContext?.initialQuery ?? '');
  const [description, setDescription] = useState(returnContext?.initialDescription ?? '');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [trim, setTrim] = useState('');
  const [year, setYear] = useState('');
  const [mileageKm, setMileageKm] = useState('');
  const [carOrigin, setCarOrigin] = useState<'local' | 'imported' | 'unspecified'>('unspecified');
  const [condition, setCondition] = useState<ValuationCondition>('used_good');
  const [defectsNote, setDefectsNote] = useState(returnContext?.initialConditionNote ?? '');
  const [warranty, setWarranty] = useState<'yes' | 'no' | 'unspecified'>('unspecified');
  const [specsCapacity, setSpecsCapacity] = useState('');
  const [pricingUnit, setPricingUnit] = useState<ValuationPricingUnit>('unit');
  const [deliveryMode, setDeliveryMode] = useState<ExecutionMode | 'unspecified'>('unspecified');
  const [groupFormat, setGroupFormat] = useState<'individual' | 'group' | 'unspecified'>('unspecified');
  const [educationSubject, setEducationSubject] = useState('');
  const [educationLevel, setEducationLevel] = useState('');
  const [includesSpareParts, setIncludesSpareParts] = useState<'included' | 'excluded' | 'unspecified'>('unspecified');
  const [includesVisitFee, setIncludesVisitFee] = useState<'included' | 'excluded' | 'unspecified'>('unspecified');
  const [governorate, setGovernorate] = useState(returnContext?.initialGovernorate ?? 'القاهرة');
  const [neighborhood, setNeighborhood] = useState(returnContext?.initialNeighborhood ?? '');
  const [userProposedInput, setUserProposedInput] = useState(
    returnContext?.initialProposedValue ? String(returnContext.initialProposedValue) : ''
  );
  const [localPhotos, setLocalPhotos] = useState<string[]>([]);

  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ValuationRecord | null>(null);
  const [selectedChoiceValue, setSelectedChoiceValue] = useState<number | null>(null);

  // Voice capture
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sync defaults when category changes
  useEffect(() => {
    if (categoryFamily === 'education') {
      setPricingUnit((prev) => (prev === 'unit' ? 'hour_60m' : prev));
    } else if (categoryFamily === 'repair') {
      setPricingUnit((prev) => (prev === 'unit' ? 'visit' : prev));
    } else if (categoryFamily === 'rental_time') {
      setPricingUnit((prev) => (prev === 'unit' ? 'day' : prev));
    } else if (categoryFamily === 'goods' || categoryFamily === 'car') {
      setPricingUnit('unit');
    }
  }, [categoryFamily]);

  // Cleanup active mic stream on unmount
  useEffect(() => {
    return () => {
      try {
        if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handleToggleVoice = async () => {
    if (recording) {
      try {
        mediaRecorderRef.current?.stop();
      } catch {
        // ignore
      }
      setRecording(false);
      return;
    }
    setVoiceNotice(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceNotice(
        isAr
          ? 'التسجيل الصوتي غير مدعوم في هذا المتصفح؛ يمكنك الكتابة مباشرة.'
          : 'Voice recording is not supported in this browser; please type directly.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 100) return;
        setTranscribing(true);
        try {
          const transcriptionAudio = await prepareTranscriptionAudio(blob);
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('encode_failed'));
            reader.onload = () => {
              const str = String(reader.result || '');
              resolve(str.includes(',') ? str.split(',')[1] : str);
            };
            reader.readAsDataURL(transcriptionAudio);
          });
          const res = await safeApiFetch<{ transcript?: string; text?: string }>(
            '/api/nasih/transcribe',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: base64, mimeType: transcriptionAudio.type }),
            },
            lang
          );
          const spoken = (res.data?.transcript || res.data?.text || '').trim();
          if (res.ok && spoken) {
            setTitle((prev) => (prev.trim() ? prev : spoken.slice(0, 80)));
            setDescription((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
          } else {
            setVoiceNotice(
              res.error ||
                (isAr ? 'تعذر تحويل الصوت؛ يمكنك الكتابة مباشرة.' : 'Could not transcribe audio; please type directly.')
            );
          }
        } catch {
          setVoiceNotice(isAr
            ? 'تعذر تجهيز التسجيل الصوتي. جرّب تسجيلاً أقصر أو اكتب الوصف مباشرة.'
            : 'Could not prepare the recording. Try a shorter recording or type your description.');
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setVoiceNotice(
        isAr ? 'تعذر الوصول للميكروفون؛ تحقق من الإذن.' : 'Microphone permission denied or unavailable.'
      );
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 3 - localPhotos.length);
    if (files.length === 0) return;
    const encoded: string[] = [];
    for (const f of files) {
      try {
        encoded.push(await compressPreviewImage(f));
      } catch {
        // skip
      }
    }
    if (encoded.length > 0) {
      setLocalPhotos((prev) => [...prev, ...encoded].slice(0, 3));
    }
    e.target.value = '';
  };

  const runValuationEstimate = async (forceRefresh = false) => {
    setErrorMsg(null);
    if (forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
      setSelectedChoiceValue(null);
    }

    try {
      const parsedUserVal =
        userProposedInput.trim() && Number(userProposedInput) > 0
          ? Math.round(Number(userProposedInput))
          : null;

      const res = await safeApiFetch<{ valuation?: ValuationRecord }>(
        '/api/valuation/estimate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            purpose,
            categoryFamily,
            title: title.trim(),
            description: description.trim() || undefined,
            brand: brand.trim() || undefined,
            model: model.trim() || undefined,
            trim: trim.trim() || undefined,
            year: year.trim() || undefined,
            mileageKm: mileageKm.trim() || undefined,
            carOrigin,
            condition,
            defectsOrConditionNote: defectsNote.trim() || undefined,
            warranty,
            specsCapacity: specsCapacity.trim() || undefined,
            pricingUnit,
            deliveryOrMode: deliveryMode,
            groupFormat,
            educationSubject: educationSubject.trim() || undefined,
            educationLevel: educationLevel.trim() || undefined,
            includesSpareParts,
            includesVisitFee,
            governorate,
            neighborhood: neighborhood.trim() || undefined,
            currency: 'EGP',
            userProposedValue: parsedUserVal,
            listingId: returnContext?.listingId,
            listingSide: returnContext?.doorSide ?? 'single',
            isPrivateDraft: !returnContext?.listingId,
            forceRefresh,
          }),
        },
        lang
      );

      if (!res.ok || !res.data?.valuation) {
        setErrorMsg(
          res.error ||
            (isAr
              ? 'تعذر إتمام البحث في مقارنات السوق الآن. يمكنك المحاولة مجدداً أو تحديد قيمتك بنفسك.'
              : 'Could not complete market comparison search right now. Retry or set your own price.')
        );
        return;
      }
      setResult(res.data.valuation);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Dynamic persistent subtitle strictly tied to verified freshness (never fabricates fresh/today date!)
  const dynamicSubtitleAr = result
    ? result.headlineStatusAr
    : 'أسعار استرشادية للسوق — غير ملزمة';
  const dynamicSubtitleEn = result
    ? result.headlineStatusEn
    : 'Market price guidance — non-binding';

  const handleUseInRegistration = (explicitValue: number | null, keepOwn = false) => {
    const targetDoor =
      returnContext?.source === 'door' && returnContext.doorMode
        ? returnContext.doorMode
        : purpose === 'need'
          ? 'need'
          : 'have';
    onTransferToDoor({
      targetDoor,
      targetSide: returnContext?.doorSide ?? 'single',
      selectedValue: keepOwn ? null : explicitValue,
      keepOwnPrice: keepOwn,
      valuationId: result?.id ?? '',
      valuationRecord: result!,
      title: title.trim() || undefined,
      description: description.trim() || undefined,
      conditionNote: defectsNote.trim() || undefined,
      governorate,
      neighborhood: neighborhood.trim() || undefined,
    });
  };

  return (
    <div data-discover-value-page="true" className="space-y-5 max-w-4xl mx-auto">
      {/* Top Contextual Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-discover-value-back-home="true"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-bold text-slate-800 hover:bg-slate-50 transition-colors min-h-[40px]"
          >
            <BackArrow className="h-4 w-4 text-amber-700 shrink-0" />
            <span>{isAr ? 'العودة للرئيسية' : 'Back to Home'}</span>
          </button>

          {returnContext && returnContext.source !== 'home' && (
            <button
              type="button"
              data-discover-value-return-context="true"
              onClick={onReturnToSource}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/70 bg-amber-50/70 px-3 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100/70 min-h-[40px]"
            >
              <span>
                {returnContext.source === 'door'
                  ? isAr
                    ? 'العودة لمسودة التسجيل'
                    : 'Return to Registration Draft'
                  : isAr
                    ? 'العودة للفرص'
                    : 'Return to Opportunities'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Standalone Page Header + Persistent Subtitle + Mandatory Visible Disclaimer */}
      <header className="rounded-2xl border border-slate-200 bg-[#0B1528] p-5 sm:p-6 text-white space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 border border-amber-400/35 text-[#F5D061] shrink-0">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h1
                data-discover-value-heading="true"
                className="text-xl sm:text-2xl font-extrabold tracking-tight text-white"
              >
                {isAr ? 'اكتشف القيمة' : 'Discover Value'}
              </h1>
              <p
                data-discover-value-subtitle="true"
                className="text-xs sm:text-sm font-semibold text-[#F5D061]"
              >
                {isAr ? dynamicSubtitleAr : dynamicSubtitleEn}
              </p>
            </div>
          </div>

          {result?.lastSuccessAt && (
            <div className="text-[11px] font-mono-num text-slate-300">
              {isAr
                ? `تاريخ آخر تحقق: ${result.lastSuccessAt.slice(0, 10)}`
                : `Last verified: ${result.lastSuccessAt.slice(0, 10)}`}
            </div>
          )}
        </div>

        {/* Mandatory Verbatim Non-Binding Disclaimer (Always Visible Directly on Page) */}
        <p
          data-discover-value-disclaimer="true"
          className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-3 text-xs leading-relaxed text-slate-200"
        >
          {isAr
            ? 'الأسعار المعروضة استرشادية وغير ملزمة، ومبنية على بيانات السوق المتاحة حتى تاريخ التحديث الموضح. أنت حر في تقييم حاجتك وتحديد السعر المناسب لك. تساعدك هذه المؤشرات على اختيار قيمة أقرب لواقع السوق، وتسهيل التوافق وفرص إتمام دوائر التبادل. اعتماد أي تبادل أو دائرة يتم بموافقة أطرافه.'
            : 'Displayed prices are market guidance only and are non-binding, based on available market data up to the shown update date. You are completely free to evaluate your own item or need and choose your own price. These indicators help align expectations with market reality and support smoother agreements and exchange circles. Every exchange or circle requires mutual party approval.'}
        </p>
      </header>

      {/* Form Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        {/* Starting Prompt + In-Form Purpose Toggle (NO repeated 4-door bar) */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-950">
              {purpose === 'have'
                ? isAr
                  ? 'عندك إيه وعايز تعرف قيمته؟'
                  : 'What do you have and want to value?'
                : isAr
                  ? 'عايز تعرف سعر إيه محتاجه؟'
                  : 'What do you need and want to check its market price?'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isAr
                ? 'أدخل المواصفات الأساسية فقط (بدون بيانات شخصية أو رقم هاتف) للحصول على مقارنات سوق موثّقة.'
                : 'Enter key specs only (no personal info or phone numbers) for verified market comparisons.'}
            </p>
          </div>

          <div className="inline-flex rounded-lg bg-slate-100 p-1 shrink-0 self-start">
            <button
              type="button"
              data-purpose-toggle="have"
              onClick={() => setPurpose('have')}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                purpose === 'have'
                  ? 'bg-[#0B1528] text-[#F5D061]'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {isAr ? 'قيمة حاجة عندي' : 'Value Something I Have'}
            </button>
            <button
              type="button"
              data-purpose-toggle="need"
              onClick={() => setPurpose('need')}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${
                purpose === 'need'
                  ? 'bg-[#0B1528] text-[#F5D061]'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {isAr ? 'عايز أعرف سعر حاجة محتاجها' : 'Check Price of Something I Need'}
            </button>
          </div>
        </div>

        {/* Category Selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-700">
            {isAr ? 'نوع الحاجة / المجال (مجال مفتوح لأي سلعة أو خدمة مشروعة):' : 'Category (Open to any lawful good or service):'}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_OPTIONS.map((c) => (
              <button
                key={c.id}
                type="button"
                data-category-option={c.id}
                onClick={() => setCategoryFamily(c.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors min-h-[36px] ${
                  categoryFamily === c.id
                    ? 'border-[#0B1528] bg-[#0B1528] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {isAr ? c.ar : c.en}
              </button>
            ))}
          </div>
        </div>

        {/* Core Input + Voice Dictation */}
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800">
                {isAr ? 'اسم السلعة أو الخدمة أو الاحتياج *' : 'Item, Service, or Need Name *'}
              </label>
              <button
                type="button"
                disabled={transcribing}
                onClick={() => void handleToggleVoice()}
                className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  recording
                    ? 'border-rose-400 bg-rose-50 text-rose-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {transcribing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : recording ? (
                  <Square className="h-3 w-3 fill-current" />
                ) : (
                  <Mic className="h-3.5 w-3.5 text-sky-700" />
                )}
                <span>
                  {transcribing
                    ? isAr
                      ? 'جارٍ التحويل...'
                      : 'Transcribing...'
                    : recording
                      ? isAr
                        ? 'إيقاف التسجيل'
                        : 'Stop'
                      : isAr
                        ? 'اوصف بالصوت'
                        : 'Voice Input'}
                </span>
              </button>
            </div>

            <input
              type="text"
              data-valuation-title-input="true"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                categoryFamily === 'car'
                  ? isAr
                    ? 'مثال: جاك S4 موديل 2022 فابريكا'
                    : 'e.g. JAC S4 2022 automatic'
                  : categoryFamily === 'education'
                    ? isAr
                      ? 'مثال: درس رياضيات ثانوية عامة'
                      : 'e.g. High school math tutoring'
                    : categoryFamily === 'repair'
                      ? isAr
                        ? 'مثال: صيانة تكييف شارب 1.5 حصان'
                        : 'e.g. Sharp 1.5 HP AC repair'
                      : isAr
                        ? 'مثال: لابتوب ديل Latitude 5420 i5 16GB'
                        : 'e.g. Dell Latitude 5420 i5 16GB'
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
            {voiceNotice && <p className="text-[11px] text-amber-800">{voiceNotice}</p>}
          </div>

          {/* Adaptive Category Specifications */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(categoryFamily === 'goods' || categoryFamily === 'car') && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'الماركة' : 'Brand / Make'}
                  </label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder={categoryFamily === 'car' ? (isAr ? 'جاك / هيونداي' : 'JAC / Hyundai') : isAr ? 'ديل / سامسونج' : 'Dell / Samsung'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'الموديل' : 'Model'}
                  </label>
                  <input
                    type="text"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder={categoryFamily === 'car' ? 'S4 / JS4' : isAr ? 'Latitude 5420' : 'Latitude 5420'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </>
            )}

            {categoryFamily === 'car' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'الفئة الدقيقة (Trim)' : 'Exact Trim'}
                  </label>
                  <input
                    type="text"
                    value={trim}
                    onChange={(e) => setTrim(e.target.value)}
                    placeholder="S4 / JS4 / Deluxe"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'سنة الموديل' : 'Model Year'}
                  </label>
                  <input
                    type="number"
                    min={1980}
                    max={2027}
                    value={year}
                    onChange={(e) => setYear(e.target.value)}
                    placeholder="2022"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'عداد الكيلومترات (اختياري)' : 'Mileage (km)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={mileageKm}
                    onChange={(e) => setMileageKm(e.target.value)}
                    placeholder="55000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'محلي أم وارد' : 'Local vs Imported'}
                  </label>
                  <select
                    value={carOrigin}
                    onChange={(e) => setCarOrigin(e.target.value as 'local' | 'imported' | 'unspecified')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="unspecified">{isAr ? 'غير محدد' : 'Unspecified'}</option>
                    <option value="local">{isAr ? 'توكيل محلي' : 'Local Dealer'}</option>
                    <option value="imported">{isAr ? 'وارد خارج' : 'Imported'}</option>
                  </select>
                </div>
              </>
            )}

            {categoryFamily === 'goods' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'الحالة (جديد أم مستعمل)' : 'Condition (New vs Used)'}
                  </label>
                  <select
                    data-valuation-condition-select="true"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as ValuationCondition)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="new">{isAr ? 'جديد' : 'New'}</option>
                    <option value="used_like_new">{isAr ? 'مستعمل — كسر زيرو' : 'Used — Like New'}</option>
                    <option value="used_good">{isAr ? 'مستعمل — حالة جيدة' : 'Used — Good'}</option>
                    <option value="used_fair">{isAr ? 'مستعمل — متوسط' : 'Used — Fair'}</option>
                    <option value="needs_repair">{isAr ? 'يحتاج صيانة / به عيب' : 'Needs Repair'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'السعة / المواصفات' : 'Specs / Capacity'}
                  </label>
                  <input
                    type="text"
                    value={specsCapacity}
                    onChange={(e) => setSpecsCapacity(e.target.value)}
                    placeholder={isAr ? '256GB / 16GB RAM / 18 قدم' : '256GB / 16GB RAM'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'الضمان' : 'Warranty'}
                  </label>
                  <select
                    value={warranty}
                    onChange={(e) => setWarranty(e.target.value as 'yes' | 'no' | 'unspecified')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="unspecified">{isAr ? 'غير محدد' : 'Unspecified'}</option>
                    <option value="yes">{isAr ? 'بضمان سارٍ' : 'With Warranty'}</option>
                    <option value="no">{isAr ? 'بدون ضمان' : 'No Warranty'}</option>
                  </select>
                </div>
              </>
            )}

            {categoryFamily === 'education' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'المادة / المهارة' : 'Subject / Skill'}
                  </label>
                  <input
                    type="text"
                    value={educationSubject}
                    onChange={(e) => setEducationSubject(e.target.value)}
                    placeholder={isAr ? 'رياضيات / إنجليزي / برمجة' : 'Math / English / Coding'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'المرحلة / المستوى' : 'Grade / Level'}
                  </label>
                  <input
                    type="text"
                    value={educationLevel}
                    onChange={(e) => setEducationLevel(e.target.value)}
                    placeholder={isAr ? 'ثانوية عامة / إعدادي' : 'High School / Beginner'}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'وحدة التسعير' : 'Pricing Unit'}
                  </label>
                  <select
                    value={pricingUnit}
                    onChange={(e) => setPricingUnit(e.target.value as ValuationPricingUnit)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="hour_60m">{isAr ? 'ساعة (60 دقيقة)' : 'Hour (60 min)'}</option>
                    <option value="session_90m">{isAr ? 'حصة (90 دقيقة)' : 'Session (90 min)'}</option>
                    <option value="month">{isAr ? 'شهري' : 'Monthly'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'فردي أم مجموعة' : 'Individual vs Group'}
                  </label>
                  <select
                    value={groupFormat}
                    onChange={(e) => setGroupFormat(e.target.value as 'individual' | 'group' | 'unspecified')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="individual">{isAr ? 'فردي (1 إلى 1)' : 'Individual (1-on-1)'}</option>
                    <option value="group">{isAr ? 'مجموعة' : 'Group'}</option>
                    <option value="unspecified">{isAr ? 'غير محدد' : 'Unspecified'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'حضوري أم أونلاين' : 'In-person vs Online'}
                  </label>
                  <select
                    value={deliveryMode}
                    onChange={(e) => setDeliveryMode(e.target.value as ExecutionMode | 'unspecified')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="in_person">{isAr ? 'حضوري' : 'In-person'}</option>
                    <option value="remote">{isAr ? 'أونلاين' : 'Online'}</option>
                    <option value="hybrid">{isAr ? 'حضوري أو أونلاين' : 'Hybrid'}</option>
                  </select>
                </div>
              </>
            )}

            {categoryFamily === 'repair' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'قطع الغيار' : 'Spare Parts'}
                  </label>
                  <select
                    value={includesSpareParts}
                    onChange={(e) => setIncludesSpareParts(e.target.value as 'included' | 'excluded' | 'unspecified')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="excluded">{isAr ? 'مصنعية فقط (القطع منفصلة)' : 'Labor only (parts separate)'}</option>
                    <option value="included">{isAr ? 'شامل قطع الغيار' : 'Includes spare parts'}</option>
                    <option value="unspecified">{isAr ? 'غير محدد' : 'Unspecified'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    {isAr ? 'رسوم الزيارة / الكشف' : 'Visit / Inspection Fee'}
                  </label>
                  <select
                    value={includesVisitFee}
                    onChange={(e) => setIncludesVisitFee(e.target.value as 'included' | 'excluded' | 'unspecified')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  >
                    <option value="included">{isAr ? 'شاملة الزيارة/الكشف' : 'Includes visit fee'}</option>
                    <option value="excluded">{isAr ? 'الكشف/الانتقال منفصل' : 'Visit fee separate'}</option>
                    <option value="unspecified">{isAr ? 'غير محدد' : 'Unspecified'}</option>
                  </select>
                </div>
              </>
            )}

            {(categoryFamily === 'service' || categoryFamily === 'rental_time' || categoryFamily === 'open') && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {isAr ? 'وحدة التسعير' : 'Pricing Unit'}
                </label>
                <select
                  value={pricingUnit}
                  onChange={(e) => setPricingUnit(e.target.value as ValuationPricingUnit)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  <option value="unit">{isAr ? 'للقطعة / الوحدة' : 'Per unit'}</option>
                  <option value="hour_60m">{isAr ? 'للساعة' : 'Per hour'}</option>
                  <option value="day">{isAr ? 'لليوم' : 'Per day'}</option>
                  <option value="task">{isAr ? 'للمهمة / المشروع' : 'Per task'}</option>
                  <option value="month">{isAr ? 'شهرياً' : 'Monthly'}</option>
                </select>
              </div>
            )}

            {/* Common Location & Optional User Price / Budget */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {isAr ? 'المحافظة' : 'Governorate'}
              </label>
              <select
                value={governorate}
                onChange={(e) => setGovernorate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                {GOV_OPTIONS.map((g) => (
                  <option key={g.ar} value={g.ar}>
                    {isAr ? g.ar : g.en}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {purpose === 'have'
                  ? isAr
                    ? 'السعر اللي في بالك (اختياري للمقارنة)'
                    : 'Your Asking Price (optional)'
                  : isAr
                    ? 'ميزانيتك المقترحة (اختياري للمقارنة)'
                    : 'Your Budget (optional)'}
              </label>
              <input
                type="number"
                min={0}
                value={userProposedInput}
                onChange={(e) => setUserProposedInput(e.target.value)}
                placeholder={isAr ? 'بالجنيه المصري' : 'In EGP'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          {/* Defects / Extra Notes */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {isAr ? 'ملاحظات الحالة أو العيوب (اختياري)' : 'Condition / Defects Note (optional)'}
              </label>
              <input
                type="text"
                value={defectsNote}
                onChange={(e) => setDefectsNote(e.target.value)}
                placeholder={isAr ? 'مثال: البطارية 85% أو خدش بسيط بالجانب' : 'e.g. Battery 85%, minor side scratch'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                {isAr ? 'الحي / المنطقة (اختياري)' : 'Neighborhood (optional)'}
              </label>
              <input
                type="text"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                placeholder={isAr ? 'المعادي / مدينة نصر / الدقي' : 'Maadi / Nasr City / Dokki'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />
            </div>
          </div>

          {/* Optional Local Preview Photos (NEVER uploaded to external search) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-slate-600">
                <span className="font-bold text-slate-800">
                  {isAr ? 'صور اختيارية لمسودتك (تبقى محلياً): ' : 'Optional draft photos (local only): '}
                </span>
                {isAr
                  ? 'لا تُرسل الصور للبحث الخارجي ولا تغني عن كتابة الموديل والحالة والعيوب.'
                  : 'Photos are never sent to external search and do not replace specs or defects.'}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => void handlePhotoUpload(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={localPhotos.length >= 3}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <ImagePlus className="h-3.5 w-3.5 text-amber-700" />
                <span>{isAr ? 'إضافة صورة' : 'Add Photo'}</span>
              </button>
            </div>
            {localPhotos.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto">
                {localPhotos.map((src, idx) => (
                  <div key={idx} className="relative shrink-0">
                    <img
                      src={src}
                      alt="Draft preview"
                      className="h-14 w-16 rounded-lg border border-slate-200 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setLocalPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute -top-1.5 -end-1.5 rounded-full bg-slate-900 p-1 text-white"
                      aria-label={isAr ? 'حذف الصورة' : 'Remove photo'}
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900">
            {errorMsg}
          </div>
        )}

        {/* Primary Action CTA — Does NOT publish or activate AI Engine */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            data-run-valuation-btn="true"
            disabled={loading}
            onClick={() => void runValuationEstimate(false)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1528] px-5 py-3 text-sm font-extrabold text-[#F5D061] hover:bg-slate-800 disabled:opacity-60 transition-colors min-h-[44px]"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            <span>{isAr ? 'اكتشف القيمة' : 'Discover Value'}</span>
          </button>

          <p className="text-[11px] text-slate-500">
            {isAr
              ? 'هذا الفحص لا ينشر عرضاً ولا يفعّل محرك الفرص — الخطوة التالية دائماً بقرارك.'
              : 'This check does not publish a listing or activate the AI engine — your next step is always your choice.'}
          </p>
        </div>
      </section>

      {/* Structured Valuation Result + Contextual Next Steps */}
      {(loading || result) && (
        <section className="space-y-4">
          <ValuationResultCard
            lang={lang}
            record={result}
            loading={loading}
            refreshing={refreshing}
            onRefresh={() => void runValuationEstimate(true)}
            onApplyValue={(val) => setSelectedChoiceValue(val)}
            onKeepOwnPrice={() =>
              setSelectedChoiceValue(
                userProposedInput.trim() && Number(userProposedInput) > 0
                  ? Math.round(Number(userProposedInput))
                  : null
              )
            }
          />

          {result && !loading && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900">
                  {isAr ? 'الخطوة التالية (اختيارية بالكامل):' : 'Optional Next Step:'}
                </div>
                {selectedChoiceValue !== null && (
                  <span className="font-mono-num text-xs font-bold text-emerald-800">
                    {isAr
                      ? `القيمة المختارة بيدك: ${selectedChoiceValue.toLocaleString()} ج.م`
                      : `Your chosen value: ${selectedChoiceValue.toLocaleString()} EGP`}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {returnContext?.source === 'quick_view' || returnContext?.source === 'discover_list' ? (
                  <button
                    type="button"
                    onClick={onReturnToSource}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1528] px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 min-h-[42px]"
                  >
                    <span>{isAr ? 'العودة لتفاصيل الفرصة' : 'Back to Opportunity'}</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      data-transfer-to-registration="true"
                      onClick={() => handleUseInRegistration(selectedChoiceValue, false)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#D4AF37] px-4 py-2.5 text-xs font-extrabold text-[#0B1528] hover:bg-[#F5D061] transition-colors min-h-[42px]"
                    >
                      <span>
                        {returnContext?.source === 'door'
                          ? isAr
                            ? 'العودة للتسجيل بالقيمة المختارة'
                            : 'Return to Registration with Selected Value'
                          : purpose === 'have'
                            ? isAr
                              ? 'استخدم اختياري في تسجيل العرض'
                              : 'Use Choice in "I Have" Registration'
                            : isAr
                              ? 'استخدم اختياري في تسجيل الاحتياج'
                              : 'Use Choice in "I Need" Registration'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleUseInRegistration(null, true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[42px]"
                    >
                      <span>
                        {isAr ? 'انتقل للتسجيل بدون نقل رقم' : 'Continue Without Transferring Price'}
                      </span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onAskNasih(
                      isAr
                        ? `فحصت قيمة «${title || result.subjectSummaryAr}» في اكتشف القيمة${
                            result.range
                              ? ` وظهر النطاق الاسترشادي ${result.range.minEgp.toLocaleString()} إلى ${result.range.maxEgp.toLocaleString()} ج.م`
                              : ''
                          }. ساعدني أفهم النتيجة والخطوة الأنسب.`
                        : `I checked the market value of "${title || result.subjectSummaryEn}" in Discover Value${
                            result.range
                              ? ` (guidance range ${result.range.minEgp.toLocaleString()}–${result.range.maxEgp.toLocaleString()} EGP)`
                              : ''
                          }. Help me interpret this and plan my next step.`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 min-h-[42px]"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-sky-700" />
                  <span>{isAr ? 'ناقش النتيجة مع ناصح' : 'Discuss with Nasih'}</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
