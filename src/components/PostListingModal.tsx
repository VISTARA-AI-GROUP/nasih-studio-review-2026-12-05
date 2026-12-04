import { useDialog } from '../utils/useDialog.ts';
import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Cpu, ImagePlus, Loader2, Mic, MicOff, RotateCcw, ShieldAlert, Trash2, X } from 'lucide-react';
import type { AccessTier, DoorType, EngineRun, Lang, ListingItem, PublishListingResult, TrackType } from '../types.ts';
import { LiveCameraCaptureModal } from './LiveCameraCaptureModal.tsx';
import { EngineRunPanel } from './EngineRunPanel.tsx';

type DictationField = 'descriptionAr' | 'descriptionEn';
type MicPermissionState = 'unknown' | 'prompt' | 'granted' | 'denied';

function formatRecordingTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((ev: Event) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((ev: Event) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

const MAX_PHOTOS = 4;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB local guard

async function compressLocalImageToDataUrl(file: File, maxDim = 960): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read local image'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      if (!rawUrl.startsWith('data:image/')) {
        reject(new Error('Invalid image data'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => resolve(rawUrl);
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

interface PostListingModalProps {
  lang: Lang;
  accessTier: AccessTier;
  canPublish: boolean;
  isOpen: boolean;
  onClose: () => void;
  onUpgradeToPhone: () => void;
  onSubmit: (payload: {
    door: DoorType;
    track: TrackType;
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
    conditionNoteAr?: string;
    governorateAr: string;
    governorateEn: string;
    neighborhoodAr: string;
    neighborhoodEn: string;
    valueNebu: number | null;
    photos?: string[];
  }) => Promise<boolean | PublishListingResult>;
  engineRuns?: EngineRun[];
  onActivateEngine?: (listingId: string) => Promise<EngineRun | null>;
  onControlEngineRun?: (runId: string, action: 'pause' | 'resume' | 'finish' | 'evaluate') => Promise<EngineRun | null>;
}

const GOV_OPTIONS = [
  { ar: 'القاهرة', en: 'Cairo' },
  { ar: 'الجيزة', en: 'Giza' },
  { ar: 'الإسكندرية', en: 'Alexandria' },
  { ar: 'الدقهلية', en: 'Dakahlia' },
];

export const PostListingModal: React.FC<PostListingModalProps> = ({
  lang,
  accessTier,
  canPublish,
  isOpen,
  onClose,
  onUpgradeToPhone,
  onSubmit,
  engineRuns = [],
  onActivateEngine,
  onControlEngineRun,
}) => {
  const [door, setDoor] = useState<DoorType>('both');
  const [track, setTrack] = useState<TrackType>('goods');
  const [title, setTitle] = useState('');
  const [descriptionAr, setDescriptionAr] = useState('');
  const [descriptionEn, setDescriptionEn] = useState('');
  const [conditionNote, setConditionNote] = useState('');
  const [govIndex, setGovIndex] = useState(0);
  const [neighborhood, setNeighborhood] = useState('');
  const [valueInput, setValueInput] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savedListing, setSavedListing] = useState<ListingItem | null>(null);
  const [activatingEngine, setActivatingEngine] = useState(false);
  const [busyControl, setBusyControl] = useState(false);
  const [recordingField, setRecordingField] = useState<DictationField | null>(null);
  const [requestingField, setRequestingField] = useState<DictationField | null>(null);
  const [lastRequestedField, setLastRequestedField] = useState<DictationField>('descriptionAr');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [micPermission, setMicPermission] = useState<MicPermissionState>('unknown');
  const [permissionHelpDismissed, setPermissionHelpDismissed] = useState(false);
  const [validationWarning, setValidationWarning] = useState<string | null>(null);
  const [descriptionInvalid, setDescriptionInvalid] = useState(false);
  const [speechUsedInForm, setSpeechUsedInForm] = useState(false);

  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const descriptionArRef = useRef<HTMLTextAreaElement | null>(null);
  const descriptionEnRef = useRef<HTMLTextAreaElement | null>(null);
  const descriptionArValueRef = useRef('');
  const descriptionEnValueRef = useRef('');
  const speechHadErrorRef = useRef(false);

  descriptionArValueRef.current = descriptionAr;
  descriptionEnValueRef.current = descriptionEn;

  const speechSupported = Boolean(getSpeechRecognitionConstructor());

  const stopSpeechDictation = (abort = false) => {
    const active = recognitionRef.current;
    recognitionRef.current = null;
    if (active) {
      active.onstart = null;
      active.onresult = null;
      active.onerror = null;
      active.onend = null;
      try {
        if (abort) {
          active.abort();
        } else {
          active.stop();
        }
      } catch {
        // Ignore stop errors if recognition already stopped
      }
    }
    setRequestingField(null);
    setRecordingField(null);
    setRecordingSeconds(0);
    setInterimTranscript('');
  };

  // Monitor microphone permission gracefully when modal is open
  useEffect(() => {
    if (!isOpen) {
      stopSpeechDictation(true);
      setCameraModalOpen(false);
      setSpeechError(null);
      setValidationWarning(null);
      setDescriptionInvalid(false);
      setSpeechUsedInForm(false);
      setSavedListing(null);
      return;
    }

    let cancelled = false;
    let statusObj: PermissionStatus | null = null;

    const handlePermissionChange = () => {
      if (cancelled || !statusObj) return;
      const state = statusObj.state;
      if (state === 'granted' || state === 'denied' || state === 'prompt') {
        setMicPermission(state);
        if (state === 'granted') {
          setSpeechError(null);
          setPermissionHelpDismissed(false);
        }
      }
    };

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          if (cancelled) return;
          statusObj = status;
          handlePermissionChange();
          status.addEventListener?.('change', handlePermissionChange);
        })
        .catch(() => {
          // Some browsers do not support querying 'microphone' via Permissions API
        });
    }

    return () => {
      cancelled = true;
      if (statusObj) {
        statusObj.removeEventListener?.('change', handlePermissionChange);
      }
      stopSpeechDictation(true);
    };
  }, [isOpen]);

  // Live elapsed timer while microphone is actively recording
  useEffect(() => {
    if (!recordingField) {
      setRecordingSeconds(0);
      return;
    }
    setRecordingSeconds(0);
    const intervalId = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [recordingField]);

  const toggleSpeechDictation = (targetField: DictationField) => {
    setSpeechError(null);
    setPermissionHelpDismissed(false);
    setLastRequestedField(targetField);

    if (recordingField === targetField || requestingField === targetField) {
      stopSpeechDictation(false);
      return;
    }

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setSpeechError(
        lang === 'ar'
          ? 'الإملاء الصوتي عبر المتصفح (Web Speech API) غير مدعوم في هذا المتصفح حالياً. يمكنك الكتابة مباشرة.'
          : 'Browser voice dictation (Web Speech API) is not supported in this browser. You can type directly.'
      );
      return;
    }

    if (
      typeof window !== 'undefined' &&
      !window.isSecureContext &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1'
    ) {
      setSpeechError(
        lang === 'ar'
          ? 'يتطلب استخدام الميكروفون اتصالاً آمناً (HTTPS). يمكنك متابعة كتابة التفاصيل يدوياً.'
          : 'Microphone access requires a secure (HTTPS) connection. You can continue typing details manually.'
      );
      return;
    }

    // Stop any previous active recognition session cleanly before starting another field
    stopSpeechDictation(true);

    try {
      const recognition = new RecognitionCtor();
      recognition.lang = targetField === 'descriptionAr' ? 'ar-EG' : 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      speechHadErrorRef.current = false;

      recognition.onstart = () => {
        if (recognitionRef.current !== recognition) return;
        setMicPermission('granted');
        setSpeechUsedInForm(true);
        setRequestingField(null);
        setRecordingField(targetField);
        setInterimTranscript('');
      };

      recognition.onresult = (event) => {
        if (recognitionRef.current !== recognition) return;
        let finalChunk = '';
        let interimChunk = '';

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result?.[0]?.transcript?.trim() || '';
          if (!text) continue;
          if (result.isFinal) {
            finalChunk += (finalChunk ? ' ' : '') + text;
          } else {
            interimChunk += (interimChunk ? ' ' : '') + text;
          }
        }

        if (finalChunk) {
          setValidationWarning(null);
          setDescriptionInvalid(false);
          const appendText = (prev: string) => {
            const trimmedPrev = prev.trimEnd();
            return trimmedPrev ? `${trimmedPrev} ${finalChunk}` : finalChunk;
          };
          if (targetField === 'descriptionAr') {
            setDescriptionAr((prev) => {
              const next = appendText(prev);
              descriptionArValueRef.current = next;
              return next;
            });
          } else {
            setDescriptionEn((prev) => {
              const next = appendText(prev);
              descriptionEnValueRef.current = next;
              return next;
            });
          }
        }
        setInterimTranscript(interimChunk);
      };

      recognition.onerror = (event) => {
        if (recognitionRef.current !== recognition) return;
        const code = event.error;
        if (code === 'aborted') return;
        speechHadErrorRef.current = true;

        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setMicPermission('denied');
          setPermissionHelpDismissed(false);
          setSpeechError(null);
        } else if (code === 'no-speech') {
          setSpeechError(
            lang === 'ar'
              ? 'لم يتم التقاط صوت واضح. جرب التحدث بالقرب من الميكروفون ثم اضغط على زر الإملاء مجدداً.'
              : 'No clear speech detected. Please speak closer to your microphone and try again.'
          );
        } else if (code === 'audio-capture') {
          setSpeechError(
            lang === 'ar'
              ? 'تعذر العثور على ميكروفون متصل على هذا الجهاز. يمكنك متابعة الكتابة يدوياً.'
              : 'No microphone was detected on this device. You can continue typing manually.'
          );
        } else if (code === 'network') {
          setSpeechError(
            lang === 'ar'
              ? 'تعذر الاتصال بخدمة التعرف على الصوت في المتصفح. يمكنك متابعة الكتابة يدوياً.'
              : 'Browser speech recognition network error. You can continue typing manually.'
          );
        } else {
          setSpeechError(
            lang === 'ar'
              ? 'توقف الإملاء الصوتي بشكل غير متوقع. يمكنك المحاولة مرة أخرى أو الكتابة يدوياً.'
              : 'Voice dictation stopped unexpectedly. Please try again or type manually.'
          );
        }
        stopSpeechDictation(false);
      };

      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return;
        recognitionRef.current = null;
        setRequestingField(null);
        setRecordingField(null);
        setRecordingSeconds(0);
        setInterimTranscript('');

        if (
          !speechHadErrorRef.current &&
          !descriptionArValueRef.current.trim() &&
          !descriptionEnValueRef.current.trim()
        ) {
          setDescriptionInvalid(true);
          setValidationWarning(
            lang === 'ar'
              ? 'انتهى الإملاء الصوتي دون تسجيل نص في حقل الوصف العربي أو الإنجليزي. يرجى إعادة الإملاء أو الكتابة يدوياً في أحد الحقلين قبل النشر.'
              : 'Voice dictation ended with both Arabic and English description fields still empty. Please dictate again or type details in at least one field before publishing.'
          );
        }
      };

      recognitionRef.current = recognition;
      setRequestingField(targetField);
      recognition.start();
    } catch (err) {
      stopSpeechDictation(true);
      const errName = (err as { name?: string })?.name;
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setMicPermission('denied');
        setPermissionHelpDismissed(false);
        return;
      }
      setSpeechError(
        lang === 'ar'
          ? 'تعذر تشغيل الإملاء الصوتي الآن. يرجى التحقق من صلاحية الميكروفون والمحاولة مجدداً.'
          : 'Could not start voice dictation right now. Please check microphone permission and try again.'
      );
    }
  };

  useDialog(isOpen, onClose);

  if (!isOpen) return null;

  const handleLocalFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setPhotoError(null);
    const remainingSlots = MAX_PHOTOS - photos.length;
    if (remainingSlots <= 0) {
      setPhotoError(
        lang === 'ar'
          ? `الحد الأقصى هو ${MAX_PHOTOS} صور لكل إعلان.`
          : `Maximum of ${MAX_PHOTOS} photos per listing reached.`
      );
      e.target.value = '';
      return;
    }

    const selectedFiles = Array.from(fileList);
    const filesToProcess = selectedFiles.slice(0, remainingSlots);
    const added: string[] = [];
    let skippedReason: string | null = null;

    setProcessingPhoto(true);
    try {
      for (const file of filesToProcess) {
        if (!file.type || !file.type.startsWith('image/')) {
          skippedReason =
            lang === 'ar'
              ? 'يُسمح بملفات الصور فقط (JPG / PNG / WebP).'
              : 'Only image files (JPG / PNG / WebP) are supported.';
          continue;
        }
        if (file.size > MAX_FILE_BYTES) {
          skippedReason =
            lang === 'ar'
              ? 'حجم الصورة يتجاوز الحد المسموح (10 ميجابايت).'
              : 'Selected image exceeds the 10 MB local limit.';
          continue;
        }
        try {
          const dataUrl = await compressLocalImageToDataUrl(file);
          added.push(dataUrl);
        } catch {
          skippedReason =
            lang === 'ar'
              ? 'تعذر قراءة الصورة محلياً. يرجى اختيار صورة أخرى.'
              : 'Could not read the selected image locally. Please try another photo.';
        }
      }

      if (added.length > 0) {
        setPhotos((prev) => [...prev, ...added].slice(0, MAX_PHOTOS));
      }
      if (selectedFiles.length > remainingSlots) {
        skippedReason =
          lang === 'ar'
            ? `تم قبول ${added.length} صورة فقط لبلوغ الحد الأقصى (${MAX_PHOTOS} صور).`
            : `Only ${added.length} photo(s) added due to the ${MAX_PHOTOS}-photo limit.`;
      }
      if (skippedReason) {
        setPhotoError(skippedReason);
      }
    } finally {
      setProcessingPhoto(false);
      e.target.value = '';
    }
  };

  const handleRemovePhoto = (index: number) => {
    setPhotos((prev) => prev.filter((_, idx) => idx !== index));
    setPhotoError(null);
  };

  const handleCameraPhotoCaptured = (dataUrl: string) => {
    setPhotoError(null);
    setPhotos((prev) => {
      if (prev.length >= MAX_PHOTOS) return prev;
      return [...prev, dataUrl].slice(0, MAX_PHOTOS);
    });
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    stopSpeechDictation(false);
    if (!canPublish) return;

    const trimmedTitle = title.trim();
    const trimmedAr = descriptionAr.trim();
    const trimmedEn = descriptionEn.trim();

    if (!trimmedTitle) {
      setDescriptionInvalid(false);
      setValidationWarning(
        lang === 'ar'
          ? 'يرجى إدخال عنوان واضح للعرض أو الاحتياج قبل النشر.'
          : 'Please enter a clear title for your listing or need before publishing.'
      );
      titleInputRef.current?.focus();
      return;
    }

    if (!trimmedAr && !trimmedEn) {
      setDescriptionInvalid(true);
      setValidationWarning(
        speechUsedInForm
          ? lang === 'ar'
            ? 'لا يمكن حفظ ونشر العرض لأن حقلي الوصف العربي والإنجليزي فارغان بعد الإملاء الصوتي. يرجى إعادة الإملاء أو كتابة التفاصيل في أحد الحقلين على الأقل.'
            : 'Cannot publish because both Arabic and English description fields are empty after voice dictation. Please dictate again or type details in at least one description field.'
          : lang === 'ar'
            ? 'يرجى إدخال تفاصيل العرض أو الاحتياج في حقل الوصف العربي أو الإنجليزي على الأقل قبل النشر.'
            : 'Please enter listing details in at least one description field (Arabic or English) before publishing.'
      );
      const targetRef = lang === 'ar' ? descriptionArRef : descriptionEnRef;
      targetRef.current?.focus();
      return;
    }

    setValidationWarning(null);
    setDescriptionInvalid(false);
    setSubmitting(true);
    try {
      const gov = GOV_OPTIONS[govIndex] ?? GOV_OPTIONS[0];
      const submitResult = await onSubmit({
        door,
        track,
        titleAr: trimmedTitle,
        titleEn: trimmedTitle,
        descriptionAr: trimmedAr || trimmedEn,
        descriptionEn: trimmedEn || trimmedAr,
        conditionNoteAr: conditionNote.trim() || undefined,
        governorateAr: gov.ar,
        governorateEn: gov.en,
        neighborhoodAr: neighborhood.trim() || gov.ar,
        neighborhoodEn: neighborhood.trim() || gov.en,
        valueNebu: valueInput.trim() ? Number(valueInput) : null,
        photos: photos.length > 0 ? photos : undefined,
      });
      const succeeded = typeof submitResult === 'boolean' ? submitResult : submitResult.ok;
      const createdListing =
        typeof submitResult === 'object' && submitResult !== null ? submitResult.listing ?? null : null;
      if (succeeded) {
        setTitle('');
        setDescriptionAr('');
        setDescriptionEn('');
        setConditionNote('');
        setNeighborhood('');
        setValueInput('');
        setPhotos([]);
        setPhotoError(null);
        setSpeechError(null);
        setValidationWarning(null);
        setDescriptionInvalid(false);
        setSpeechUsedInForm(false);
        if (createdListing && onActivateEngine) {
          setSavedListing(createdListing);
        } else {
          onClose();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const savedEngineRun = savedListing
    ? engineRuns.find((r) => r.targetType === 'listing' && r.listingId === savedListing.id) ?? null
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h3 className="text-lg font-bold text-slate-900">
            {lang === 'ar' ? 'إضافة عرض أو احتياج جديد' : 'Add a New Listing or Need'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {savedListing ? (
          <div className="max-h-[78vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
              <div className="space-y-1 text-sm">
                <div className="font-bold text-emerald-950">
                  {lang === 'ar'
                    ? 'تم حفظ ونشر التسجيل بنجاح!'
                    : 'Listing Saved & Published Successfully!'}
                </div>
                <div className="text-xs text-emerald-900">
                  {savedListing.id} · v{savedListing.version ?? 1} ·{' '}
                  {lang === 'ar' ? savedListing.titleAr : savedListing.titleEn}
                </div>
              </div>
            </div>

            {!savedEngineRun ? (
              <div className="rounded-2xl border border-amber-500/40 bg-[#0B1528] p-5 text-white space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[#F5D061]">
                  <Cpu className="h-4 w-4" />
                  <span>
                    {lang === 'ar'
                      ? 'محرك الذكاء الاصطناعي للفرص والدوائر'
                      : 'AI Opportunity & Circle Engine'}
                  </span>
                </div>
                <p className="text-sm font-semibold leading-relaxed">
                  {lang === 'ar'
                    ? 'بتفعيل المحرك، يبدأ اكتشاف الفرص والدوائر المناسبة لهذا التسجيل ومتابعة المستجدات'
                    : 'Activating the engine starts discovering matching opportunities & circles for this listing and tracking updates.'}
                </p>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {lang === 'ar'
                    ? 'الضغط يُعد موافقة على الترشيح والمتابعة ضمن النطاق المعروض فقط؛ ولا يُعد موافقة مالية أو اعتماد اتفاق.'
                    : 'Clicking consents to discovery & monitoring within the displayed scope only — not financial approval or agreement acceptance.'}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={activatingEngine}
                    onClick={async () => {
                      if (!onActivateEngine) return;
                      setActivatingEngine(true);
                      try {
                        await onActivateEngine(savedListing.id);
                      } finally {
                        setActivatingEngine(false);
                      }
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#D4AF37] px-4 py-2.5 text-xs font-extrabold text-[#0B1528] hover:bg-[#F5D061] disabled:opacity-60"
                  >
                    {activatingEngine ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Cpu className="h-4 w-4" />
                    )}
                    <span>
                      {lang === 'ar'
                        ? 'تفعيل محرك الذكاء الاصطناعي'
                        : 'Activate AI Opportunity Engine'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-white/20 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/10"
                  >
                    {lang === 'ar' ? 'إغلاق والعودة' : 'Close'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <EngineRunPanel
                  lang={lang}
                  run={savedEngineRun}
                  busyAction={busyControl}
                  onPause={async (id) => {
                    if (!onControlEngineRun) return;
                    setBusyControl(true);
                    try {
                      await onControlEngineRun(id, 'pause');
                    } finally {
                      setBusyControl(false);
                    }
                  }}
                  onResume={async (id) => {
                    if (!onControlEngineRun) return;
                    setBusyControl(true);
                    try {
                      await onControlEngineRun(id, 'resume');
                    } finally {
                      setBusyControl(false);
                    }
                  }}
                  onFinish={async (id) => {
                    if (!onControlEngineRun) return;
                    setBusyControl(true);
                    try {
                      await onControlEngineRun(id, 'finish');
                    } finally {
                      setBusyControl(false);
                    }
                  }}
                  onEvaluate={async (id) => {
                    if (!onControlEngineRun) return;
                    setBusyControl(true);
                    try {
                      await onControlEngineRun(id, 'evaluate');
                    } finally {
                      setBusyControl(false);
                    }
                  }}
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    {lang === 'ar' ? 'تم — إغلاق النافذة' : 'Done — Close'}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : !canPublish ? (
          <div className="p-6 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <ShieldAlert className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  {lang === 'ar'
                    ? 'الدخول المتدرج لحماية الجميع'
                    : 'Graduated Access Protects Every Member'}
                </div>
                <p className="text-xs leading-relaxed">
                  {accessTier === 'registered'
                    ? lang === 'ar'
                      ? 'أنت مسجل في المستوى 1 (Google أو البريد الإلكتروني)، لكن ذلك لا يثبت ملكية رقم الهاتف. يرجى تأكيد هاتفك قبل النشر.'
                      : 'You are registered at Level 1 (Google or Email), which does not establish phone ownership. Please verify your phone number before publishing.'
                    : lang === 'ar'
                      ? 'تتصفح الآن كزائر (المستوى 0). يمكنك تجهيز مسودات خاصة مؤقتة في الأبواب أو ناصح، وللنشر النشط يلزم التسجيل وتأكيد رقم الهاتف.'
                      : 'You are currently browsing as a Guest (Level 0). You can prepare temporary local drafts; active publishing requires registering and verifying a phone number.'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {lang === 'ar' ? 'إغلاق' : 'Close'}
              </button>
              <button
                type="button"
                onClick={onUpgradeToPhone}
                className="rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-[#F5D061] hover:bg-slate-800"
              >
                {lang === 'ar'
                  ? 'فتح خطوة التحقق المطلوبة'
                  : 'Open Required Verification Step'}
              </button>
            </div>
          </div>
        ) : (
          <form noValidate onSubmit={handleFormSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
            {/* 3 Simple Doors */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {lang === 'ar' ? 'اختر الباب المناسب' : 'Choose Your Door'}
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['have', 'need', 'both'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDoor(d)}
                    className={`rounded-lg border py-2 text-xs font-semibold transition-colors ${
                      door === d
                        ? 'border-[#0B1528] bg-[#0B1528] text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {d === 'have'
                      ? lang === 'ar'
                        ? 'عندي'
                        : 'I Have'
                      : d === 'need'
                        ? lang === 'ar'
                          ? 'محتاج'
                          : 'I Need'
                        : lang === 'ar'
                          ? 'عندي ومحتاج'
                          : 'Have & Need'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'المسار' : 'Track'}
                </label>
                <select
                  value={track}
                  onChange={(e) => setTrack(e.target.value as TrackType)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  <option value="general">{lang === 'ar' ? 'عام — أي منفعة أو احتياج مشروع' : 'General — Any Lawful Need or Offering'}</option>
                  <option value="goods">{lang === 'ar' ? 'سلع وأصول مادية' : 'Physical Goods & Assets'}</option>
                  <option value="saba">{lang === 'ar' ? 'سباو — تعليم ومعرفة' : 'Saba — Education'}</option>
                  <option value="hamo">{lang === 'ar' ? 'همو — مهارات ورحلات وسعة' : 'Hamo — Skills & Capacity'}</option>
                  <option value="rahwan">{lang === 'ar' ? 'رهوان — صيانة ومساعدة سريعة' : 'Rahwan — Quick Repair'}</option>
                  <option value="seneb">{lang === 'ar' ? 'سنب — تنسيق صحي' : 'Seneb — Health Coordination'}</option>
                  <option value="sia">{lang === 'ar' ? 'سيا — خدمات هندسية' : 'Sia — Engineering'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'المحافظة' : 'Governorate'}
                </label>
                <select
                  value={govIndex}
                  onChange={(e) => setGovIndex(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {GOV_OPTIONS.map((g, idx) => (
                    <option key={g.en} value={idx}>
                      {lang === 'ar' ? g.ar : g.en}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar' ? 'العنوان الواضح' : 'Clear Title'}
              </label>
              <input
                ref={titleInputRef}
                required
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (validationWarning && !descriptionInvalid && e.target.value.trim()) {
                    setValidationWarning(null);
                  }
                }}
                placeholder={
                  lang === 'ar'
                    ? 'مثلاً: شاشة كمبيوتر 24 بوصة لا أستخدمها، أو محتاج مدرس لغة إنجليزية'
                    : 'e.g., Unused 24-inch monitor, or Looking for an English tutor'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            {/* Bilingual Description Fields (descriptionAr / descriptionEn) with Web Speech API Dictation */}
            <div className="space-y-3">
              {/* Arabic Description (descriptionAr) */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="post-modal-description-ar"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {lang === 'ar'
                      ? 'الوصف والتفاصيل بالعربية'
                      : 'Details & Timing (Arabic)'}
                  </label>
                  <button
                    type="button"
                    data-testid="mic-toggle-descriptionAr"
                    disabled={!speechSupported}
                    aria-pressed={recordingField === 'descriptionAr'}
                    aria-label={
                      recordingField === 'descriptionAr'
                        ? lang === 'ar'
                          ? 'إيقاف الإملاء الصوتي للوصف العربي'
                          : 'Stop Arabic voice dictation'
                        : lang === 'ar'
                          ? 'بدء الإملاء الصوتي للوصف العربي'
                          : 'Start Arabic voice dictation'
                    }
                    onClick={() => toggleSpeechDictation('descriptionAr')}
                    className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                      recordingField === 'descriptionAr'
                        ? 'border-red-600 bg-red-600 text-white shadow-sm hover:bg-red-700'
                        : requestingField === 'descriptionAr'
                          ? 'border-amber-400 bg-amber-50 text-amber-900'
                          : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-amber-600/60 hover:bg-amber-50/60'
                    }`}
                  >
                    {recordingField === 'descriptionAr' ? (
                      <>
                        <span className="relative flex h-2.5 w-2.5 shrink-0">
                          <span className="absolute inline-flex h-full w-full rounded-full bg-white opacity-75 animate-ping" />
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
                        </span>
                        <MicOff className="h-3.5 w-3.5 shrink-0" />
                        <span>{lang === 'ar' ? 'إيقاف التسجيل' : 'Stop Dictation'}</span>
                      </>
                    ) : requestingField === 'descriptionAr' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-700 shrink-0" />
                        <span>{lang === 'ar' ? 'جارٍ طلب الإذن...' : 'Requesting Mic...'}</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                        <span>{lang === 'ar' ? 'إملاء صوتي (عربي)' : 'Dictate (AR)'}</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="relative">
                  <textarea
                    ref={descriptionArRef}
                    id="post-modal-description-ar"
                    name="descriptionAr"
                    dir="rtl"
                    aria-invalid={descriptionInvalid}
                    rows={3}
                    value={descriptionAr}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDescriptionAr(val);
                      if (val.trim()) {
                        setDescriptionInvalid(false);
                        setValidationWarning(null);
                      }
                    }}
                    placeholder={
                      lang === 'ar'
                        ? 'اذكر ما يعمل بكفاءة، أو مواصفات حاجتك والوقت المناسب لك... (يمكنك الكتابة أو الضغط على الإملاء الصوتي)'
                        : 'Describe your listing or need in Arabic (typing or Arabic voice dictation)...'
                    }
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none transition-colors ${
                      recordingField === 'descriptionAr'
                        ? 'border-red-500 pe-11 ring-2 ring-red-500/20'
                        : descriptionInvalid
                          ? 'border-amber-500 ring-2 ring-amber-500/20 focus:border-amber-600'
                          : 'border-slate-300 focus:border-slate-900'
                    }`}
                  />

                  {/* Pulsing Red Active Recording Icon inside descriptionAr */}
                  {recordingField === 'descriptionAr' && (
                    <span
                      data-testid="pulsing-rec-icon-descriptionAr"
                      title={lang === 'ar' ? 'الميكروفون نشط الآن' : 'Microphone is active'}
                      className="pointer-events-none absolute top-2.5 end-2.5 inline-flex h-7 w-7 items-center justify-center"
                    >
                      <span className="absolute inline-flex h-full w-full rounded-full bg-red-500/45 animate-ping" />
                      <span className="relative inline-flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white shadow-sm">
                        <Mic className="h-3.5 w-3.5 animate-pulse" />
                      </span>
                    </span>
                  )}
                </div>

                {recordingField === 'descriptionAr' && (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="recording-indicator-descriptionAr"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="relative inline-flex h-5 w-5 items-center justify-center shrink-0">
                        <span className="absolute inline-flex h-full w-full rounded-full bg-red-500/50 animate-ping" />
                        <span className="relative inline-flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-white">
                          <Mic className="h-2.5 w-2.5 animate-pulse" />
                        </span>
                      </span>
                      <span className="font-semibold shrink-0">
                        {lang === 'ar' ? 'جارٍ الإملاء الصوتي (عربي)...' : 'Recording (Arabic)...'}
                      </span>
                      <span className="font-mono-num rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-800 shrink-0">
                        {formatRecordingTimer(recordingSeconds)}
                      </span>
                      {interimTranscript && (
                        <span className="truncate text-red-700 italic">
                          «{interimTranscript}»
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => stopSpeechDictation(false)}
                      className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 shrink-0"
                    >
                      <MicOff className="h-3 w-3" />
                      <span>{lang === 'ar' ? 'إيقاف الميكروفون' : 'Stop Mic'}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* English Description (descriptionEn) */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="post-modal-description-en"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {lang === 'ar'
                      ? 'الوصف بالإنجليزية (اختياري)'
                      : 'Details & Preferred Timing (English)'}
                  </label>
                  <button
                    type="button"
                    data-testid="mic-toggle-descriptionEn"
                    disabled={!speechSupported}
                    aria-pressed={recordingField === 'descriptionEn'}
                    aria-label={
                      recordingField === 'descriptionEn'
                        ? lang === 'ar'
                          ? 'إيقاف الإملاء الصوتي للوصف الإنجليزي'
                          : 'Stop English voice dictation'
                        : lang === 'ar'
                          ? 'بدء الإملاء الصوتي للوصف الإنجليزي'
                          : 'Start English voice dictation'
                    }
                    onClick={() => toggleSpeechDictation('descriptionEn')}
                    className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${
                      recordingField === 'descriptionEn'
                        ? 'border-red-600 bg-red-600 text-white shadow-sm hover:bg-red-700'
                        : requestingField === 'descriptionEn'
                          ? 'border-amber-400 bg-amber-50 text-amber-900'
                          : 'border-slate-300 bg-slate-50 text-slate-700 hover:border-sky-600/60 hover:bg-sky-50/60'
                    }`}
                  >
                    {recordingField === 'descriptionEn' ? (
                      <>
                        <span className="relative flex h-2.5 w-2.5 shrink-0">
                          <span className="absolute inline-flex h-full w-full rounded-full bg-white opacity-75 animate-ping" />
                          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
                        </span>
                        <MicOff className="h-3.5 w-3.5 shrink-0" />
                        <span>{lang === 'ar' ? 'إيقاف التسجيل' : 'Stop Dictation'}</span>
                      </>
                    ) : requestingField === 'descriptionEn' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-700 shrink-0" />
                        <span>{lang === 'ar' ? 'جارٍ طلب الإذن...' : 'Requesting Mic...'}</span>
                      </>
                    ) : (
                      <>
                        <Mic className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                        <span>{lang === 'ar' ? 'إملاء صوتي (EN)' : 'Dictate (EN)'}</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="relative">
                  <textarea
                    ref={descriptionEnRef}
                    id="post-modal-description-en"
                    name="descriptionEn"
                    dir="ltr"
                    aria-invalid={descriptionInvalid}
                    rows={2}
                    value={descriptionEn}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDescriptionEn(val);
                      if (val.trim()) {
                        setDescriptionInvalid(false);
                        setValidationWarning(null);
                      }
                    }}
                    placeholder={
                      lang === 'ar'
                        ? 'Optional English description (or dictate in English)...'
                        : 'Describe what works well or your exact requirements and preferred schedule...'
                    }
                    className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none transition-colors ${
                      recordingField === 'descriptionEn'
                        ? 'border-red-500 pe-11 ring-2 ring-red-500/20'
                        : descriptionInvalid
                          ? 'border-amber-500 ring-2 ring-amber-500/20 focus:border-amber-600'
                          : 'border-slate-300 focus:border-slate-900'
                    }`}
                  />

                  {/* Pulsing Red Active Recording Icon inside descriptionEn */}
                  {recordingField === 'descriptionEn' && (
                    <span
                      data-testid="pulsing-rec-icon-descriptionEn"
                      title={lang === 'ar' ? 'الميكروفون نشط الآن' : 'Microphone is active'}
                      className="pointer-events-none absolute top-2.5 end-2.5 inline-flex h-7 w-7 items-center justify-center"
                    >
                      <span className="absolute inline-flex h-full w-full rounded-full bg-red-500/45 animate-ping" />
                      <span className="relative inline-flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-white shadow-sm">
                        <Mic className="h-3.5 w-3.5 animate-pulse" />
                      </span>
                    </span>
                  )}
                </div>

                {recordingField === 'descriptionEn' && (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="recording-indicator-descriptionEn"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="relative inline-flex h-5 w-5 items-center justify-center shrink-0">
                        <span className="absolute inline-flex h-full w-full rounded-full bg-red-500/50 animate-ping" />
                        <span className="relative inline-flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-white">
                          <Mic className="h-2.5 w-2.5 animate-pulse" />
                        </span>
                      </span>
                      <span className="font-semibold shrink-0">
                        {lang === 'ar' ? 'جارٍ الإملاء الصوتي (EN)...' : 'Recording (English)...'}
                      </span>
                      <span className="font-mono-num rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-800 shrink-0">
                        {formatRecordingTimer(recordingSeconds)}
                      </span>
                      {interimTranscript && (
                        <span className="truncate text-red-700 italic">
                          &ldquo;{interimTranscript}&rdquo;
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => stopSpeechDictation(false)}
                      className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 shrink-0"
                    >
                      <MicOff className="h-3 w-3" />
                      <span>{lang === 'ar' ? 'إيقاف الميكروفون' : 'Stop Mic'}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Graceful Microphone Permission Guidance Banner */}
              {speechSupported && micPermission === 'denied' && !permissionHelpDismissed && (
                <div
                  role="alert"
                  data-testid="mic-permission-denied-banner"
                  className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <div className="font-bold">
                          {lang === 'ar'
                            ? 'صلاحية الميكروفون محظورة في المتصفح'
                            : 'Microphone permission is blocked'}
                        </div>
                        <p className="text-[11px] leading-relaxed text-amber-900">
                          {lang === 'ar'
                            ? 'لتفعيل الإملاء الصوتي، اضغط على أيقونة القفل أو إعدادات الموقع بجوار شريط العنوان، ثم اختر «السماح» للميكروفون، أو يمكنك متابعة كتابة التفاصيل يدوياً دون أي عائق.'
                            : 'To use voice dictation, click the lock or site-settings icon in your browser address bar and allow Microphone access. You can also continue typing manually anytime.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPermissionHelpDismissed(true)}
                      aria-label={lang === 'ar' ? 'إخفاء تنبيه الميكروفون' : 'Dismiss microphone notice'}
                      className="rounded p-1 text-amber-800 hover:bg-amber-100 shrink-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => toggleSpeechDictation(lastRequestedField)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100/70 transition-colors"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{lang === 'ar' ? 'إعادة المحاولة بعد التفعيل' : 'Retry Microphone'}</span>
                    </button>
                  </div>
                </div>
              )}

              {!speechSupported && (
                <p className="text-[11px] text-slate-500">
                  {lang === 'ar'
                    ? 'ملاحظة: متصفحك الحالي لا يدعم الإملاء الصوتي المباشر (Web Speech API)؛ يمكنك الكتابة في الحقول بشكل طبيعي.'
                    : 'Note: Direct browser voice dictation (Web Speech API) is unavailable in this browser; you can type normally.'}
                </p>
              )}

              {validationWarning && (
                <div
                  role="alert"
                  data-testid="description-validation-warning"
                  className="flex items-start justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-900"
                >
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{validationWarning}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setValidationWarning(null);
                      setDescriptionInvalid(false);
                    }}
                    aria-label={lang === 'ar' ? 'إغلاق التنبيه' : 'Dismiss warning'}
                    className="rounded p-0.5 text-rose-800 hover:bg-rose-100 shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {speechError && (
                <div
                  role="alert"
                  className="flex items-start justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
                >
                  <span>{speechError}</span>
                  <button
                    type="button"
                    onClick={() => setSpeechError(null)}
                    aria-label={lang === 'ar' ? 'إغلاق الرسالة' : 'Dismiss message'}
                    className="rounded p-0.5 text-amber-800 hover:bg-amber-100 shrink-0"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'الحي / المنطقة' : 'Neighborhood'}
                </label>
                <input
                  type="text"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثلاً: المعادي — دجلة' : 'e.g., Maadi — Degla'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar'
                    ? 'تقديرك للقيمة (نبو = جنيه) — اختياري'
                    : 'Your Valuation (1 Nebu = 1 EGP) — Optional'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={valueInput}
                  onChange={(e) => setValueInput(e.target.value)}
                  placeholder={lang === 'ar' ? 'قرارك وحدك' : 'Your own choice'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {lang === 'ar'
                  ? 'ملاحظة حالة أو عيب محدد (اختياري — يُحفظ بدقة كما تذكره)'
                  : 'Specific Condition / Defect Note (Optional — preserved exactly as stated)'}
              </label>
              <input
                type="text"
                value={conditionNote}
                onChange={(e) => setConditionNote(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'مثلاً: الشاشة فقط مكسورة، البطارية والشاحن سليمان'
                    : 'e.g., Screen cracked only; battery and charger are healthy'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            {/* Local Camera Capture & Pre-Publish Photo Preview (No External Uploads) */}
            <div className="space-y-2.5 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-700">
                  {lang === 'ar'
                    ? 'صور العرض (اختياري — التقاط بالكاميرا أو من جهازك)'
                    : 'Listing Photos (Optional — Camera Capture or Local Device)'}
                </label>
                <span className="font-mono-num text-[11px] text-slate-500">
                  {photos.length} / {MAX_PHOTOS}
                </span>
              </div>

              {/* Local device file picker (separate from live camera capture) */}
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                multiple
                data-testid="post-modal-gallery-input"
                aria-label={
                  lang === 'ar'
                    ? 'اختيار صور من الجهاز'
                    : 'Choose photos from device'
                }
                onChange={handleLocalFilesSelected}
                className="sr-only"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="post-modal-camera-btn"
                  disabled={processingPhoto || photos.length >= MAX_PHOTOS}
                  onClick={() => {
                    setPhotoError(null);
                    setCameraModalOpen(true);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 hover:border-amber-600/60 hover:bg-amber-50/60 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Camera className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>
                    {lang === 'ar' ? 'التقاط صورة بالكاميرا' : 'Take Photo with Camera'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={processingPhoto || photos.length >= MAX_PHOTOS}
                  onClick={() => galleryInputRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <ImagePlus className="h-4 w-4 text-sky-700 shrink-0" />
                  <span>
                    {lang === 'ar' ? 'اختيار من الجهاز' : 'Choose from Device'}
                  </span>
                </button>
              </div>

              <p className="text-[11px] leading-relaxed text-slate-500">
                {lang === 'ar'
                  ? 'تُعالج الصور وتُعاين محلياً داخل المتصفح قبل النشر دون رفع ملفات إلى أي خدمة تخزين خارجية.'
                  : 'Photos are processed and previewed locally in your browser before publishing with zero external file uploads.'}
              </p>

              {photoError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                >
                  {photoError}
                </div>
              )}

              {photos.length > 0 && (
                <div
                  data-testid="post-modal-photo-previews"
                  className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 pt-1"
                >
                  {photos.map((src, idx) => (
                    <div
                      key={idx}
                      className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                    >
                      <img
                        src={src}
                        referrerPolicy="no-referrer"
                        alt={
                          lang === 'ar'
                            ? `معاينة الصورة ${idx + 1} قبل النشر`
                            : `Pre-publish photo preview ${idx + 1}`
                        }
                        className="h-24 w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(idx)}
                        aria-label={
                          lang === 'ar'
                            ? `حذف الصورة ${idx + 1}`
                            : `Remove photo ${idx + 1}`
                        }
                        className="absolute top-1.5 end-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md bg-slate-950/75 text-white hover:bg-rose-600 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={submitting || processingPhoto}
                className="rounded-lg bg-[#0B1528] px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {submitting
                  ? lang === 'ar'
                    ? 'جارٍ الحفظ والنشر...'
                    : 'Publishing...'
                  : lang === 'ar'
                    ? 'حفظ ونشر العرض'
                    : 'Save & Publish Listing'}
              </button>
            </div>
          </form>
        )}
      </div>

      <LiveCameraCaptureModal
        isOpen={cameraModalOpen}
        lang={lang}
        onClose={() => setCameraModalOpen(false)}
        onCapture={handleCameraPhotoCaptured}
      />
    </div>
  );
};
