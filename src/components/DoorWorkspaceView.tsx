import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Compass,
  Cpu,
  Edit3,
  ImagePlus,
  Loader2,
  MapPin,
  MessageCircle,
  Mic,
  Navigation,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AccessTier,
  CircleRecord,
  DiscoverValueReturnContext,
  DoorType,
  DualSideValuationResult,
  EngineRun,
  ExecutionMode,
  GuestPrivateDraft,
  Lang,
  ListingItem,
  PrivateSearchContext,
  PublishListingResult,
  SelectedValuationTransfer,
  ServerAccountSession,
  TrackType,
  ValuationCategoryFamily,
  ValuationRecord,
} from '../types.ts';
import {
  matchDirectSwapsAndCircles,
  matchRealListingsForNeed,
} from '../utils/opportunityMatcher.ts';
import { safeApiFetch } from '../utils/apiClient.ts';
import { prepareTranscriptionAudio } from '../utils/transcriptionAudio.ts';
import { LiveCameraCaptureModal } from './LiveCameraCaptureModal.tsx';
import { EngineRunPanel } from './EngineRunPanel.tsx';
import { ValuationResultCard } from './ValuationResultCard.tsx';

type OfferingKind = 'goods' | 'service' | 'skill' | 'time';

const GOV_OPTIONS = [
  { ar: 'القاهرة', en: 'Cairo' },
  { ar: 'الجيزة', en: 'Giza' },
  { ar: 'الإسكندرية', en: 'Alexandria' },
  { ar: 'الدقهلية', en: 'Dakahlia' },
  { ar: 'الشرقية', en: 'Sharqia' },
  { ar: 'القليوبية', en: 'Qalyubia' },
];

const KIND_OPTIONS: Array<{
  id: OfferingKind;
  defaultTrack: TrackType;
  ar: string;
  en: string;
  hintAr: string;
  hintEn: string;
}> = [
  {
    id: 'goods',
    defaultTrack: 'goods',
    ar: 'سلعة أو جهاز',
    en: 'Item / Asset',
    hintAr: 'إلكترونيات، أجهزة، أثاث، أدوات',
    hintEn: 'Electronics, appliances, furniture, tools',
  },
  {
    id: 'service',
    defaultTrack: 'rahwan',
    ar: 'خدمة عملية',
    en: 'Service',
    hintAr: 'صيانة، توصيل، استشارة، تنسيق',
    hintEn: 'Repair, delivery, consultation, support',
  },
  {
    id: 'skill',
    defaultTrack: 'saba',
    ar: 'مهارة أو تعليم',
    en: 'Skill / Tutoring',
    hintAr: 'تدريس، تصميم، برمجة، حرفة',
    hintEn: 'Tutoring, design, coding, craft',
  },
  {
    id: 'time',
    defaultTrack: 'hamo',
    ar: 'وقت متاح / سعة',
    en: 'Available Time / Capacity',
    hintAr: 'ساعات فراغ، مقعد رحلة، مساحة تخزين',
    hintEn: 'Spare hours, commute seat, storage space',
  },
];

const TRACK_OPTIONS: Array<{ id: TrackType; ar: string; en: string }> = [
  { id: 'general', ar: 'عام — أي منفعة أو احتياج مشروع', en: 'General — Any Lawful Need or Offering' },
  { id: 'goods', ar: 'سلع وأصول مادية', en: 'Physical Goods & Assets' },
  { id: 'hamo', ar: 'همو — مهارات ووقت وسعة', en: 'Hamo — Skills, Time & Capacity' },
  { id: 'rahwan', ar: 'رهوان — صيانة وخدمات سريعة', en: 'Rahwan — Practical Repair & Services' },
  { id: 'saba', ar: 'سباو — تعليم ومعرفة', en: 'Saba — Education & Tutoring' },
  { id: 'seneb', ar: 'سنب — تنسيق صحي', en: 'Seneb — Health Coordination' },
  { id: 'sia', ar: 'سيا — خدمات هندسية', en: 'Sia — Engineering Services' },
];

async function compressImageFileToDataUrl(file: File, maxDim = 960): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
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

export interface DoorWorkspaceViewProps {
  mode: DoorType;
  lang: Lang;
  accessTier: AccessTier;
  canPublish: boolean;
  canSaveActivity: boolean;
  currentSession: ServerAccountSession | null;
  listings: ListingItem[];
  circles: CircleRecord[];
  engineRuns: EngineRun[];
  guestDrafts: GuestPrivateDraft[];
  onSaveGuestDraft: (draft: Omit<GuestPrivateDraft, 'id' | 'createdAt' | 'isTemporaryGuestDraft'>) => void;
  onRemoveGuestDraft: (id: string) => void;
  onShowAllOpportunities: () => void;
  onBackHome: () => void;
  onPublish: (payload: {
    door: DoorType;
    track: TrackType;
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
    conditionNoteAr?: string;
    conditionNoteEn?: string;
    executionMode?: ExecutionMode;
    mandatoryRequirementsAr?: string[];
    haveSummaryAr?: string;
    haveSummaryEn?: string;
    needSummaryAr?: string;
    needSummaryEn?: string;
    acceptableReturnAr?: string;
    acceptableReturnEn?: string;
    governorateAr: string;
    governorateEn: string;
    neighborhoodAr: string;
    neighborhoodEn: string;
    valueNebu: number | null;
    ownerAskingPriceNebu?: number | null;
    requesterBudgetNebu?: number | null;
    valuationId?: string;
    offeringValuationId?: string;
    neededValuationId?: string;
    photos?: string[];
  }) => Promise<PublishListingResult>;
  onActivateEngine: (listingId: string) => Promise<EngineRun | null>;
  onActivatePrivateSearch: (context: Omit<PrivateSearchContext, 'isPrivate'>) => Promise<EngineRun | null>;
  onControlEngineRun: (runId: string, action: 'pause' | 'resume' | 'finish' | 'evaluate') => Promise<EngineRun | null>;
  onUpdateOwnerListing: (listingId: string, patch: { valueNebu?: number | null }) => Promise<boolean>;
  onWithdrawOwnerListing: (listingId: string) => Promise<boolean>;
  onUpgradeToPhone: () => void;
  onFocusOnMap: (item: ListingItem, autoRoute?: boolean) => void;
  onOpenCirclesTab: () => void;
  onAskNasih: (prompt: string) => void;
  incomingTransfer?: SelectedValuationTransfer | null;
  onConsumeTransfer?: () => void;
  onOpenDiscoverValuePage?: (context: DiscoverValueReturnContext) => void;
}

export const DoorWorkspaceView: React.FC<DoorWorkspaceViewProps> = ({
  mode,
  lang,
  accessTier,
  canPublish,
  canSaveActivity,
  currentSession,
  listings,
  circles,
  engineRuns,
  guestDrafts,
  onSaveGuestDraft,
  onRemoveGuestDraft,
  onShowAllOpportunities,
  onBackHome,
  onPublish,
  onActivateEngine,
  onActivatePrivateSearch,
  onControlEngineRun,
  onUpdateOwnerListing,
  onWithdrawOwnerListing,
  onUpgradeToPhone,
  onFocusOnMap,
  onOpenCirclesTab,
  onAskNasih,
  incomingTransfer,
  onConsumeTransfer,
  onOpenDiscoverValuePage,
}) => {
  const isAr = lang === 'ar';

  // Form state (Have / Need / Both)
  const [offeringKind, setOfferingKind] = useState<OfferingKind>('goods');
  const [track, setTrack] = useState<TrackType>('goods');
  const [haveTitle, setHaveTitle] = useState('');
  const [haveDescription, setHaveDescription] = useState('');
  const [conditionNote, setConditionNote] = useState('');
  const [acceptableReturn, setAcceptableReturn] = useState('');

  const [needTitle, setNeedTitle] = useState('');
  const [needDescription, setNeedDescription] = useState('');
  const [needTrack, setNeedTrack] = useState<TrackType>('goods');

  const [govIndex, setGovIndex] = useState(0);
  const [neighborhood, setNeighborhood] = useState('');
  const [valueInput, setValueInput] = useState('');
  const [needBudgetInput, setNeedBudgetInput] = useState(''); // Strictly separate budget for needed side in 'both' mode
  const [executionMode, setExecutionMode] = useState<ExecutionMode>('hybrid');
  const [mandatoryRequirement, setMandatoryRequirement] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);

  // Market Valuation guidance state (strictly separate from user asking price / budget; never auto-fills!)
  const [haveValuation, setHaveValuation] = useState<ValuationRecord | null>(null);
  const [haveValuationLoading, setHaveValuationLoading] = useState(false);
  const [needValuation, setNeedValuation] = useState<ValuationRecord | null>(null);
  const [needValuationLoading, setNeedValuationLoading] = useState(false);
  const [dualIndicativeDiff, setDualIndicativeDiff] =
    useState<DualSideValuationResult['indicativeDifference'] | null>(null);
  const [valuationError, setValuationError] = useState<string | null>(null);

  // Step state: 'form' | 'review' | 'published'
  const [step, setStep] = useState<'form' | 'review' | 'published'>('form');
  const [explicitApproved, setExplicitApproved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [publishedListing, setPublishedListing] = useState<ListingItem | null>(null);
  const [activatingEngineId, setActivatingEngineId] = useState<string | null>(null);
  const [activatingPrivateSearch, setActivatingPrivateSearch] = useState(false);
  const [activePrivateSearchRunId, setActivePrivateSearchRunId] = useState<string | null>(null);
  const [busyControlRunId, setBusyControlRunId] = useState<string | null>(null);
  const [editingValueListingId, setEditingValueListingId] = useState<string | null>(null);
  const [editingValueDraft, setEditingValueDraft] = useState('');
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [hasSearchedMatches, setHasSearchedMatches] = useState(false);

  // Voice dictation state
  const [recordingTarget, setRecordingTarget] = useState<null | 'have' | 'need'>(null);
  const [transcribingTarget, setTranscribingTarget] = useState<null | 'have' | 'need'>(null);
  const [voiceStatusMsg, setVoiceStatusMsg] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const matchesSectionRef = useRef<HTMLDivElement | null>(null);

  // Reset review/published step cleanly when switching doors
  useEffect(() => {
    setStep('form');
    setExplicitApproved(false);
    setPublishedListing(null);
    setFormNotice(null);
    setHasSearchedMatches(false);
    setValuationError(null);
  }, [mode]);

  // Apply explicit transfer from standalone Discover Value page (preserves existing draft photos/conditions; never auto-publishes)
  useEffect(() => {
    if (!incomingTransfer || incomingTransfer.targetDoor !== mode) return;
    if (incomingTransfer.targetSide === 'needed' || mode === 'need') {
      if (incomingTransfer.title && !needTitle.trim()) setNeedTitle(incomingTransfer.title);
      if (incomingTransfer.description && !needDescription.trim()) setNeedDescription(incomingTransfer.description);
      if (incomingTransfer.valuationRecord) setNeedValuation(incomingTransfer.valuationRecord);
      if (!incomingTransfer.keepOwnPrice && incomingTransfer.selectedValue !== null) {
        if (mode === 'both') {
          setNeedBudgetInput(String(incomingTransfer.selectedValue));
        } else {
          setValueInput(String(incomingTransfer.selectedValue));
        }
      }
    } else {
      if (incomingTransfer.title && !haveTitle.trim()) setHaveTitle(incomingTransfer.title);
      if (incomingTransfer.description && !haveDescription.trim()) setHaveDescription(incomingTransfer.description);
      if (incomingTransfer.conditionNote && !conditionNote.trim()) setConditionNote(incomingTransfer.conditionNote);
      if (incomingTransfer.valuationRecord) setHaveValuation(incomingTransfer.valuationRecord);
      if (!incomingTransfer.keepOwnPrice && incomingTransfer.selectedValue !== null) {
        setValueInput(String(incomingTransfer.selectedValue));
      }
    }
    if (incomingTransfer.neighborhood && !neighborhood.trim()) {
      setNeighborhood(incomingTransfer.neighborhood);
    }
    if (incomingTransfer.governorate) {
      const idx = GOV_OPTIONS.findIndex(
        (g) => g.ar === incomingTransfer.governorate || g.en === incomingTransfer.governorate
      );
      if (idx >= 0) setGovIndex(idx);
    }
    onConsumeTransfer?.();
  }, [incomingTransfer, mode, haveTitle, haveDescription, needTitle, needDescription, conditionNote, neighborhood, onConsumeTransfer]);

  // Cleanup active voice capture on unmount
  useEffect(() => {
    return () => {
      stopActiveVoiceCapture();
    };
  }, []);

  const stopActiveVoiceCapture = () => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    try {
      speechRecRef.current?.stop();
    } catch {
      // ignore
    }
    speechRecRef.current = null;
    setRecordingTarget(null);
  };

  const appendDictatedText = (target: 'have' | 'need', spoken: string) => {
    const clean = spoken.trim();
    if (!clean) return;
    if (target === 'have') {
      setHaveDescription((prev) => (prev.trim() ? `${prev.trim()} ${clean}` : clean));
      if (!haveTitle.trim()) {
        setHaveTitle(clean.slice(0, 64));
      }
    } else {
      setNeedDescription((prev) => (prev.trim() ? `${prev.trim()} ${clean}` : clean));
      if (!needTitle.trim()) {
        setNeedTitle(clean.slice(0, 64));
      }
    }
  };

  const startBrowserSpeechRecognitionFallback = (target: 'have' | 'need'): boolean => {
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRecCtor) return false;

    try {
      const rec = new SpeechRecCtor();
      rec.lang = isAr ? 'ar-EG' : 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      speechRecRef.current = rec;
      setRecordingTarget(target);
      setVoiceStatusMsg(
        isAr
          ? 'جاري الاستماع مباشرة عبر المتصفح... تحدث الآن.'
          : 'Listening via browser speech recognition... speak now.'
      );

      rec.onresult = (event: any) => {
        const transcript = event?.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          appendDictatedText(target, transcript);
          setVoiceStatusMsg(
            isAr ? 'تمت إضافة الوصف الصوتي بنجاح.' : 'Voice description added successfully.'
          );
        }
      };
      rec.onerror = () => {
        setVoiceStatusMsg(
          isAr
            ? 'يمكنك الكتابة مباشرة في الحقل أدناه بكل سهولة.'
            : 'You can type directly in the field below anytime.'
        );
      };
      rec.onend = () => {
        speechRecRef.current = null;
        setRecordingTarget(null);
      };
      rec.start();
      return true;
    } catch {
      return false;
    }
  };

  const toggleVoiceDictation = async (target: 'have' | 'need') => {
    setVoiceStatusMsg(null);
    if (recordingTarget === target) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        mediaRecorderRef.current.stop();
        setRecordingTarget(null);
      } else {
        stopActiveVoiceCapture();
      }
      return;
    }

    stopActiveVoiceCapture();

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      const startedFallback = startBrowserSpeechRecognitionFallback(target);
      if (!startedFallback) {
        setVoiceStatusMsg(
          isAr
            ? 'التسجيل الصوتي غير مدعوم على هذا المتصفح حالياً — يمكنك الكتابة مباشرة.'
            : 'Voice input is not supported in this browser — you can type directly.'
        );
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const activeMime = (recorder.mimeType || mime || 'audio/webm').split(';')[0];
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        const blob = new Blob(chunksRef.current, { type: activeMime });
        chunksRef.current = [];
        if (blob.size < 350) {
          setVoiceStatusMsg(
            isAr
              ? 'التسجيل قصير جداً، جرّب التحدث بوضوح لثانيتين أو اكتب مباشرة.'
              : 'Recording was too short — speak for a couple of seconds or type directly.'
          );
          return;
        }

        setTranscribingTarget(target);
        try {
          const transcriptionAudio = await prepareTranscriptionAudio(blob);
          const base64: string = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
            reader.onerror = reject;
            reader.readAsDataURL(transcriptionAudio);
          });

          const res = await safeApiFetch<{ transcript?: string }>(
            '/api/nasih/transcribe',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: base64, mimeType: transcriptionAudio.type }),
            },
            lang
          );
          if (!res.ok || !res.data?.transcript) {
            throw new Error('transcribe_unavailable');
          }
          appendDictatedText(target, String(res.data.transcript));
          setVoiceStatusMsg(
            isAr
              ? 'تم تحويل وصفك الصوتي إلى نص بنجاح — يمكنك تعديله بحرية.'
              : 'Voice description converted to text — feel free to edit it.'
          );
        } catch {
          // Graceful resilience when AI transcription is unavailable: never block the core form!
          setVoiceStatusMsg(
            isAr
              ? 'خدمة التفريغ الذكي مشغولة مؤقتاً — يمكنك إكمال الوصف بالكتابة المباشرة أو استخدام النطق المباشر للمتصفح.'
              : 'AI transcription is temporarily busy — you can continue typing directly without interruption.'
          );
        } finally {
          setTranscribingTarget(null);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordingTarget(target);
      setVoiceStatusMsg(
        isAr
          ? 'جاري التسجيل... تحدث بوصفك ثم اضغط «إيقاف وتحويل».'
          : 'Recording... describe clearly then tap "Stop & Convert".'
      );
    } catch {
      const startedFallback = startBrowserSpeechRecognitionFallback(target);
      if (!startedFallback) {
        setVoiceStatusMsg(
          isAr
            ? 'يرجى السماح بصلاحية الميكروفون أو إكمال الوصف بالكتابة المباشرة.'
            : 'Please allow microphone access or continue typing directly.'
        );
      }
    }
  };

  const handlePhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = Math.max(0, 4 - photos.length);
    const toProcess = files.slice(0, remaining);
    const processed: string[] = [];
    for (const file of toProcess) {
      try {
        const compressed = await compressImageFileToDataUrl(file);
        if (compressed.startsWith('data:image/')) {
          processed.push(compressed);
        }
      } catch {
        // skip unreadable file
      }
    }
    if (processed.length > 0) {
      setPhotos((prev) => [...prev, ...processed].slice(0, 4));
    }
  };

  const removePhoto = (index: number) => {
    setPhotos((prev) => prev.filter((_, idx) => idx !== index));
  };

  const selectedGov = GOV_OPTIONS[govIndex] ?? GOV_OPTIONS[0];
  const selectedKindMeta =
    KIND_OPTIONS.find((k) => k.id === offeringKind) ?? KIND_OPTIONS[0];

  // Deterministic live platform matches (100% real DB — works even if AI is completely offline!)
  const needMatches = useMemo(() => {
    if (mode !== 'need') return [];
    const queryText = `${needTitle} ${needDescription}`.trim();
    return matchRealListingsForNeed({
      needText: queryText,
      track: queryText ? 'all' : needTrack,
      governorateAr: selectedGov.ar,
      listings,
    });
  }, [mode, needTitle, needDescription, needTrack, selectedGov.ar, listings]);

  const bothMatches = useMemo(() => {
    if (mode !== 'both') return { directSwaps: [], matchedCircles: [] };
    return matchDirectSwapsAndCircles({
      haveText: `${haveTitle} ${haveDescription}`.trim(),
      needText: `${needTitle} ${needDescription}`.trim(),
      haveTrack: track,
      needTrack,
      governorateAr: selectedGov.ar,
      listings,
      circles,
    });
  }, [mode, haveTitle, haveDescription, needTitle, needDescription, track, needTrack, selectedGov.ar, listings, circles]);

  const inferDoorCategory = (sideTrack: TrackType, sideTitle: string): ValuationCategoryFamily => {
    if (sideTrack === 'saba') return 'education';
    if (sideTrack === 'rahwan') return 'repair';
    if (sideTrack === 'hamo') return 'service';
    if (/(سيار|عربي|جاك|هيونداي|تويوتا|كيا|car|jac)/i.test(sideTitle)) return 'car';
    if (sideTrack === 'goods') return 'goods';
    return 'open';
  };

  const runSideValuation = async (side: 'have' | 'need', forceRefresh = false) => {
    setValuationError(null);
    const titleStr = side === 'have' ? haveTitle.trim() : needTitle.trim();
    const descStr = side === 'have' ? haveDescription.trim() : needDescription.trim();
    if (!titleStr && !descStr) {
      setValuationError(
        side === 'have'
          ? isAr
            ? 'اكتب عنوان أو وصف ما لديك أولاً لنتمكن من البحث في مقارنات السوق.'
            : 'Enter the title or description of what you have first to check market comparables.'
          : isAr
            ? 'اكتب عنوان أو وصف ما تحتاجه أولاً لنتمكن من البحث في مقارنات السوق.'
            : 'Enter the title or description of what you need first to check market comparables.'
      );
      return;
    }

    const sideTrack = side === 'have' ? track : needTrack;
    const cat = inferDoorCategory(sideTrack, `${titleStr} ${descStr}`);
    const proposedRaw =
      side === 'have'
        ? valueInput
        : mode === 'both'
          ? needBudgetInput
          : valueInput;
    const proposedVal =
      proposedRaw.trim() && Number(proposedRaw) > 0 ? Math.round(Number(proposedRaw)) : null;

    if (side === 'have') setHaveValuationLoading(true);
    else setNeedValuationLoading(true);

    try {
      const res = await safeApiFetch<{ valuation?: ValuationRecord }>(
        '/api/valuation/estimate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            purpose: side,
            categoryFamily: cat,
            title: titleStr || descStr.slice(0, 80),
            description: descStr || undefined,
            defectsOrConditionNote: side === 'have' ? conditionNote.trim() || undefined : undefined,
            condition:
              side === 'have' && conditionNote.trim()
                ? /(جديد|زيرو|new)/i.test(conditionNote)
                  ? 'new'
                  : 'used_good'
                : cat === 'goods'
                  ? 'used_good'
                  : 'unspecified',
            pricingUnit: cat === 'education' ? 'hour_60m' : cat === 'repair' ? 'visit' : 'unit',
            deliveryOrMode: executionMode,
            governorate: selectedGov.ar,
            neighborhood: neighborhood.trim() || undefined,
            currency: 'EGP',
            userProposedValue: proposedVal,
            listingSide: mode === 'both' ? (side === 'have' ? 'offering' : 'needed') : 'single',
            isPrivateDraft: true,
            forceRefresh,
          }),
        },
        lang
      );
      if (!res.ok || !res.data?.valuation) {
        setValuationError(
          res.error ||
            (isAr
              ? 'تعذر فحص مقارنات السوق حالياً؛ يمكنك الاستمرار وتحديد قيمتك بنفسك.'
              : 'Could not check market comparables right now; you can continue and set your own value.')
        );
        return;
      }
      if (side === 'have') setHaveValuation(res.data.valuation);
      else setNeedValuation(res.data.valuation);
    } finally {
      if (side === 'have') setHaveValuationLoading(false);
      else setNeedValuationLoading(false);
    }
  };

  const runBothSidesValuation = async () => {
    setValuationError(null);
    if (!haveTitle.trim() && !needTitle.trim()) {
      setValuationError(
        isAr
          ? 'اكتب تفاصيل ما لديك وما تحتاجه أولاً لتقييم الطرفين.'
          : 'Enter details for what you have and what you need first.'
      );
      return;
    }
    setHaveValuationLoading(true);
    setNeedValuationLoading(true);
    try {
      const offerCat = inferDoorCategory(track, `${haveTitle} ${haveDescription}`);
      const needCat = inferDoorCategory(needTrack, `${needTitle} ${needDescription}`);
      const res = await safeApiFetch<{
        offering?: ValuationRecord;
        needed?: ValuationRecord;
        indicativeDifference?: DualSideValuationResult['indicativeDifference'];
      }>(
        '/api/valuation/estimate-both',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            offering: haveTitle.trim()
              ? {
                  purpose: 'have',
                  categoryFamily: offerCat,
                  title: haveTitle.trim(),
                  description: haveDescription.trim() || undefined,
                  defectsOrConditionNote: conditionNote.trim() || undefined,
                  condition: offerCat === 'goods' ? 'used_good' : 'unspecified',
                  pricingUnit: offerCat === 'education' ? 'hour_60m' : offerCat === 'repair' ? 'visit' : 'unit',
                  governorate: selectedGov.ar,
                  neighborhood: neighborhood.trim() || undefined,
                  userProposedValue:
                    valueInput.trim() && Number(valueInput) > 0 ? Math.round(Number(valueInput)) : null,
                  isPrivateDraft: true,
                }
              : null,
            needed: needTitle.trim()
              ? {
                  purpose: 'need',
                  categoryFamily: needCat,
                  title: needTitle.trim(),
                  description: needDescription.trim() || undefined,
                  condition: needCat === 'goods' ? 'used_good' : 'unspecified',
                  pricingUnit: needCat === 'education' ? 'hour_60m' : needCat === 'repair' ? 'visit' : 'unit',
                  governorate: selectedGov.ar,
                  neighborhood: neighborhood.trim() || undefined,
                  userProposedValue:
                    needBudgetInput.trim() && Number(needBudgetInput) > 0
                      ? Math.round(Number(needBudgetInput))
                      : null,
                  isPrivateDraft: true,
                }
              : null,
          }),
        },
        lang
      );
      if (res.ok && res.data) {
        if (res.data.offering) setHaveValuation(res.data.offering);
        if (res.data.needed) setNeedValuation(res.data.needed);
        setDualIndicativeDiff(res.data.indicativeDifference ?? null);
      } else {
        setValuationError(
          res.error ||
            (isAr ? 'تعذر فحص الطرفين حالياً.' : 'Could not evaluate both sides right now.')
        );
      }
    } finally {
      setHaveValuationLoading(false);
      setNeedValuationLoading(false);
    }
  };

  // Build normalized summary payload for Review & Publish
  const buildDraftPayload = () => {
    const gov = selectedGov;
    const cleanNeighborhood = neighborhood.trim() || (isAr ? gov.ar : gov.en);
    const parsedVal = valueInput.trim() ? Number(valueInput) : null;
    const safeVal = parsedVal !== null && Number.isFinite(parsedVal) && parsedVal >= 0 ? parsedVal : null;
    const parsedNeedBudget = needBudgetInput.trim() ? Number(needBudgetInput) : null;
    const safeNeedBudget =
      parsedNeedBudget !== null && Number.isFinite(parsedNeedBudget) && parsedNeedBudget >= 0
        ? parsedNeedBudget
        : null;

    if (mode === 'have') {
      const title = haveTitle.trim();
      const desc = haveDescription.trim();
      const mandatoryList = mandatoryRequirement
        .split(/[،,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        door: 'have' as DoorType,
        track,
        titleAr: title,
        titleEn: title,
        descriptionAr: desc,
        descriptionEn: desc,
        conditionNoteAr: conditionNote.trim() || undefined,
        conditionNoteEn: conditionNote.trim() || undefined,
        executionMode,
        mandatoryRequirementsAr: mandatoryList.length > 0 ? mandatoryList : undefined,
        haveSummaryAr: title || undefined,
        haveSummaryEn: title || undefined,
        acceptableReturnAr: acceptableReturn.trim() || undefined,
        acceptableReturnEn: acceptableReturn.trim() || undefined,
        governorateAr: gov.ar,
        governorateEn: gov.en,
        neighborhoodAr: cleanNeighborhood,
        neighborhoodEn: cleanNeighborhood,
        valueNebu: safeVal,
        ownerAskingPriceNebu: safeVal,
        valuationId: haveValuation?.id,
        photos: photos.length > 0 ? photos : undefined,
      };
    }

    if (mode === 'need') {
      const title = needTitle.trim();
      const desc = needDescription.trim();
      const mandatoryList = mandatoryRequirement
        .split(/[،,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        door: 'need' as DoorType,
        track: needTrack,
        titleAr: title,
        titleEn: title,
        descriptionAr: desc,
        descriptionEn: desc,
        executionMode,
        mandatoryRequirementsAr: mandatoryList.length > 0 ? mandatoryList : undefined,
        needSummaryAr: title || undefined,
        needSummaryEn: title || undefined,
        governorateAr: gov.ar,
        governorateEn: gov.en,
        neighborhoodAr: cleanNeighborhood,
        neighborhoodEn: cleanNeighborhood,
        valueNebu: safeVal,
        requesterBudgetNebu: safeVal,
        valuationId: needValuation?.id,
        photos: photos.length > 0 ? photos : undefined,
      };
    }

    // mode === 'both'
    const combinedTitleAr = `${haveTitle.trim()} ↔ ${needTitle.trim()}`;
    const combinedDescAr = `عندي: ${haveDescription.trim()}\nمحتاج: ${needDescription.trim()}`;
    const combinedDescEn = `Have: ${haveDescription.trim()}\nNeed: ${needDescription.trim()}`;
    const mandatoryList = mandatoryRequirement
      .split(/[،,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      door: 'both' as DoorType,
      track,
      titleAr: combinedTitleAr,
      titleEn: combinedTitleAr,
      descriptionAr: combinedDescAr,
      descriptionEn: combinedDescEn,
      conditionNoteAr: conditionNote.trim() || undefined,
      conditionNoteEn: conditionNote.trim() || undefined,
      executionMode,
      mandatoryRequirementsAr: mandatoryList.length > 0 ? mandatoryList : undefined,
      haveSummaryAr: `${haveTitle.trim()} ${haveDescription.trim()}`.trim(),
      haveSummaryEn: `${haveTitle.trim()} ${haveDescription.trim()}`.trim(),
      needSummaryAr: `${needTitle.trim()} ${needDescription.trim()}`.trim(),
      needSummaryEn: `${needTitle.trim()} ${needDescription.trim()}`.trim(),
      governorateAr: gov.ar,
      governorateEn: gov.en,
      neighborhoodAr: cleanNeighborhood,
      neighborhoodEn: cleanNeighborhood,
      valueNebu: safeVal,
      ownerAskingPriceNebu: safeVal,
      requesterBudgetNebu: safeNeedBudget,
      offeringValuationId: haveValuation?.id,
      neededValuationId: needValuation?.id,
      photos: photos.length > 0 ? photos : undefined,
    };
  };

  const handleProceedToReview = (e: React.FormEvent) => {
    e.preventDefault();
    setFormNotice(null);

    if (mode === 'have' && (!haveTitle.trim() || !haveDescription.trim())) {
      setFormNotice(
        isAr
          ? 'يرجى كتابة عنوان ووصف واضح لما لديك قبل المراجعة.'
          : 'Please enter a clear title and description of what you have before reviewing.'
      );
      return;
    }
    if (mode === 'need' && (!needTitle.trim() || !needDescription.trim())) {
      setFormNotice(
        isAr
          ? 'يرجى كتابة عنوان ووصف واضح لاحتياجك قبل المراجعة.'
          : 'Please enter a clear title and description of what you need before reviewing.'
      );
      return;
    }
    if (
      mode === 'both' &&
      (!haveTitle.trim() || !haveDescription.trim() || !needTitle.trim() || !needDescription.trim())
    ) {
      setFormNotice(
        isAr
          ? 'يرجى إدخال عنوان ووصف لكلٍ من «عندي» و«محتاج» قبل المراجعة.'
          : 'Please fill both "I Have" and "I Need" titles and descriptions before reviewing.'
      );
      return;
    }

    setExplicitApproved(false);
    setStep('review');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleConfirmAndPublish = async () => {
    if (!canPublish || !explicitApproved || submitting) return;
    setSubmitting(true);
    try {
      const payload = buildDraftPayload();
      const result = await onPublish(payload);
      if (result.ok) {
        setPublishedListing(result.listing ?? null);
        setStep('published');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateForListing = async (listingId: string) => {
    if (activatingEngineId) return;
    setActivatingEngineId(listingId);
    try {
      await onActivateEngine(listingId);
    } finally {
      setActivatingEngineId(null);
    }
  };

  const handleActivatePrivateSearchHere = async () => {
    if (!canSaveActivity) {
      onUpgradeToPhone();
      return;
    }
    const queryText =
      mode === 'both'
        ? `${haveTitle} ${haveDescription} ↔ ${needTitle} ${needDescription}`.trim()
        : `${needTitle} ${needDescription}`.trim();
    if (!queryText) {
      setFormNotice(
        isAr
          ? 'اكتب وصف احتياجك أولاً ثم اضغط «تفعيل الذكاء الاصطناعي لهذا الطلب».'
          : 'Enter your request description first, then click "Activate AI for This Request".'
      );
      return;
    }
    setActivatingPrivateSearch(true);
    try {
      const parsedVal = valueInput.trim() ? Number(valueInput) : null;
      const mandatoryList = mandatoryRequirement
        .split(/[،,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const run = await onActivatePrivateSearch({
        query: queryText,
        door: mode,
        track: mode === 'need' ? needTrack : track,
        governorateAr: selectedGov.ar,
        haveText: mode === 'both' ? `${haveTitle} ${haveDescription}`.trim() : undefined,
        needText: `${needTitle} ${needDescription}`.trim(),
        executionMode,
        mandatoryRequirementsAr: mandatoryList.length > 0 ? mandatoryList : undefined,
        maxValueNebu: parsedVal !== null && Number.isFinite(parsedVal) && parsedVal >= 0 ? parsedVal : null,
      });
      if (run) {
        setActivePrivateSearchRunId(run.id);
      }
    } finally {
      setActivatingPrivateSearch(false);
    }
  };

  const handleControlRun = async (runId: string, action: 'pause' | 'resume' | 'finish' | 'evaluate') => {
    setBusyControlRunId(runId);
    try {
      await onControlEngineRun(runId, action);
    } finally {
      setBusyControlRunId(null);
    }
  };

  const publishedEngineRun = useMemo(
    () =>
      publishedListing
        ? engineRuns.find((r) => r.targetType === 'listing' && r.listingId === publishedListing.id) ?? null
        : null,
    [engineRuns, publishedListing]
  );

  const activePrivateSearchRun = useMemo(
    () =>
      activePrivateSearchRunId
        ? engineRuns.find((r) => r.id === activePrivateSearchRunId) ?? null
        : null,
    [engineRuns, activePrivateSearchRunId]
  );

  const myDoorListings = useMemo(() => {
    if (!currentSession) return [];
    return listings.filter(
      (item) => item.ownerAccountId === currentSession.accountId && item.door === mode
    );
  }, [listings, currentSession, mode]);

  const handleTriggerNasihHelper = () => {
    if (mode === 'have') {
      const base = `${haveTitle} ${haveDescription}`.trim();
      onAskNasih(
        isAr
          ? base
            ? `ساعدني في تحسين وصف ما أملكه (${selectedKindMeta.ar}): "${base}". ما خيارات الاستفادة منه بدون فرض سعر؟`
            : `ساعدني في وصف شيء أملكه (${selectedKindMeta.ar}) في «عندي» واكتشاف قيمته الممكنة.`
          : base
            ? `Help me refine the description of what I have (${selectedKindMeta.en}): "${base}". What practical value options exist without imposing a price?`
            : `Help me describe an item, service, skill, or available time under "I Have".`
      );
    } else if (mode === 'need') {
      const base = `${needTitle} ${needDescription}`.trim();
      onAskNasih(
        isAr
          ? base
            ? `أبحث عن: "${base}" في ${selectedGov.ar}. ما الفرص المطابقة الحقيقية المتاحة الآن؟`
            : `ساعدني في صياغة احتياجي في «محتاج» والبحث في الفرص الحقيقية المتاحة.`
          : base
            ? `I am looking for: "${base}" in ${selectedGov.en}. What real matching listings exist right now?`
            : `Help me describe my need under "I Need" and check real platform listings.`
      );
    } else {
      const h = `${haveTitle} ${haveDescription}`.trim();
      const n = `${needTitle} ${needDescription}`.trim();
      onAskNasih(
        isAr
          ? `عندي: "${h || 'شيء متاح'}"، ومحتاج: "${n || 'احتياج معين'}" في ${selectedGov.ar}. هل يوجد تبادل مباشر أو دائرة متعددة الأطراف في بيانات المنصة؟`
          : `I have: "${h || 'an available offering'}", and I need: "${n || 'a specific need'}" in ${selectedGov.en}. Are there direct swap matches or multi-party circles in platform records?`
      );
    }
  };

  const handleSearchMatchesClick = () => {
    setHasSearchedMatches(true);
    matchesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const headerCopy =
    mode === 'have'
      ? {
          kickerAr: 'حاجاتي · إضافة متاح جديد',
          kickerEn: 'Hagati (I Have) · Add Available Offering',
          titleAr: 'سجّل ما لديك — سلعة، خدمة، مهارة، أو وقت متاح',
          titleEn: 'Add What You Have — Item, Service, Skill, or Available Time',
          subAr:
            'اوصف ما لديك بالكتابة أو الصوت، أضف صوراً بالكاميرا أو من جهازك، ثم راجع البيانات ووافق بنفسك قبل النشر (لا يُطلب منك تسجيل احتياج).',
          subEn:
            'Describe by text or voice, capture or upload photos, then review and explicitly approve before publishing (no need required).',
        }
      : mode === 'need'
        ? {
            kickerAr: 'محتاجاتي · البحث وتسجيل الاحتياج',
            kickerEn: 'Mehtagati (I Need) · Search & Register Need',
            titleAr: 'اوصف ما تحتاجه — نبحث في الفرص الحقيقية أولاً',
            titleEn: 'Describe What You Need — We Search Real Opportunities First',
            subAr:
              'نبحث فقط في الفرص المسجلة فعلياً داخل المنصة دون اختلاق عروض أو أسعار، وإذا لم تجد المناسب يمكنك تسجيل احتياجك بحرية (لا يُطلب منك تسجيل عرض).',
            subEn:
              'We search strictly real platform listings without inventing offers or prices. Record your need freely without being asked for an artificial offer.',
          }
        : {
            kickerAr: 'عندي ومحتاج · التبادل المباشر والدوائر',
            kickerEn: 'Have & Need · Direct Swaps & Multi-Party Circles',
            titleAr: 'اجمع بين ما تملكه وما تحتاجه لاكتشاف التبادل والدوائر',
            titleEn: 'Combine What You Have & Need for Direct Swaps & Circles',
            subAr:
              'أدخل تفاصيل ما لديك وما تحتاجه بالكتابة أو الصوت والصور، واستكشف فرص التبادل المباشر والدوائر الحقيقية المسجلة بالمنصة.',
            subEn:
              'Enter what you have and need via text, voice, or photos, and discover real direct swaps and multi-party exchange circles.',
          };

  const BackArrow = isAr ? ArrowRight : ArrowLeft;
  const draftPreview = buildDraftPayload();

  return (
    <div className="space-y-6">
      {/* Top Door Header Banner (Preserves Royal Navy + Gold identity) */}
      <section className="rounded-2xl bg-[#0B1528] text-white px-5 py-6 sm:px-8 sm:py-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            data-back-home="true"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-white/15 transition-colors whitespace-nowrap"
          >
            <BackArrow className="h-4 w-4" />
            <span>{isAr ? 'العودة للرئيسية' : 'Back to Home'}</span>
          </button>
        </div>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1.5 max-w-3xl">
            <div className="text-xs font-bold text-[#F5D061]">
              {isAr ? headerCopy.kickerAr : headerCopy.kickerEn}
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white leading-snug">
              {isAr ? headerCopy.titleAr : headerCopy.titleEn}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {isAr ? headerCopy.subAr : headerCopy.subEn}
            </p>
          </div>

          <button
            type="button"
            onClick={handleTriggerNasihHelper}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-sky-400/40 bg-sky-500/15 px-4 py-2.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition-colors whitespace-nowrap shrink-0"
          >
            <MessageCircle className="h-4 w-4 text-sky-300" />
            <span>
              {isAr ? 'استعن بناصح في الوصف (اختياري)' : 'Get Nasih Help (Optional)'}
            </span>
          </button>
        </div>
      </section>

      {accessTier === 'guest' && guestDrafts.length > 0 && (
        <section
          data-guest-drafts-panel="true"
          className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xs sm:text-sm font-bold text-sky-950">
                {isAr
                  ? `مسودات الزائر الخاصة المؤقتة (${guestDrafts.length})`
                  : `Temporary Private Guest Drafts (${guestDrafts.length})`}
              </h2>
              <p className="text-[11px] text-sky-900">
                {isAr
                  ? 'محلية مؤقتة على جهازك فقط — خارج الإعلانات النشطة والمطابقة والدوائر، ولا تحجز سلعاً أو أرصدة.'
                  : 'Stored temporarily in your browser only — outside active listings, active matching, and circles; never reserves goods or balances.'}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {guestDrafts.map((gd) => (
              <div
                key={gd.id}
                data-guest-draft-card={gd.id}
                className="rounded-lg border border-sky-200 bg-white p-3 flex items-start justify-between gap-2"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[10px] font-bold text-sky-700">
                    {gd.door === 'have'
                      ? isAr
                        ? 'حاجاتي (مسودة مؤقتة)'
                        : 'Hagati (Temp Draft)'
                      : gd.door === 'need'
                        ? isAr
                          ? 'محتاجاتي (مسودة مؤقتة)'
                          : 'Mehtagati (Temp Draft)'
                        : isAr
                          ? 'عندي ومحتاج (مسودة مؤقتة)'
                          : 'Have & Need (Temp Draft)'}
                  </div>
                  <div className="text-xs font-bold text-slate-900 truncate">
                    {isAr ? gd.titleAr : gd.titleEn}
                  </div>
                  <div className="text-[11px] text-slate-600 line-clamp-2">
                    {isAr ? gd.descriptionAr : gd.descriptionEn}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveGuestDraft(gd.id)}
                  aria-label={isAr ? 'حذف المسودة المؤقتة' : 'Delete temporary draft'}
                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700 shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Step 3: Published Confirmation State */}
      {step === 'published' ? (
        <section className="rounded-2xl border border-emerald-200 bg-white p-6 sm:p-8 space-y-5">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-bold text-slate-950">
              {isAr
                ? 'تم الحفظ والنشر بنجاح بموافقتك!'
                : 'Saved & Published with Your Explicit Approval!'}
            </h2>
            {publishedListing && (
              <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
                <span className="font-mono-num">{publishedListing.id}</span>
                <span aria-hidden="true">·</span>
                <span>v{publishedListing.version ?? 1}</span>
                <span aria-hidden="true">·</span>
                <span>{isAr ? publishedListing.titleAr : publishedListing.titleEn}</span>
              </div>
            )}
          </div>

          {/* Primary Post-Save Activation Card bound to saved listingId + version */}
          {publishedListing && !publishedEngineRun && (
            <div className="rounded-2xl border border-amber-500/40 bg-[#0B1528] p-5 sm:p-6 text-white space-y-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1.5 max-w-2xl">
                  <div className="inline-flex items-center gap-2 text-xs font-bold text-[#F5D061]">
                    <Cpu className="h-4 w-4" />
                    <span>
                      {isAr
                        ? 'محرك الذكاء الاصطناعي للفرص والدوائر'
                        : 'AI Opportunity & Circle Engine'}
                    </span>
                  </div>
                  <p className="text-sm sm:text-base font-bold text-white leading-relaxed">
                    {isAr
                      ? 'بتفعيل المحرك، يبدأ اكتشاف الفرص والدوائر المناسبة لهذا التسجيل ومتابعة المستجدات'
                      : 'Activating the engine starts discovering matching opportunities and circles for this listing and tracking updates.'}
                  </p>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {isAr
                      ? 'الضغط يُعد موافقة على الترشيح والمتابعة ضمن النطاق المعروض فقط؛ ولا يُعد موافقة مالية ولا اعتماد اتفاق ولا حجزاً للموارد. يعمل المحرك على الخادم ويعيد التقييم تلقائياً عند إضافة أو تعديل أو سحب أي عرض أو احتياج.'
                      : 'Clicking consents to discovery & monitoring within the displayed scope only — not financial approval, agreement acceptance, or resource lock. The server engine re-evaluates automatically whenever listings are added, updated, or withdrawn.'}
                  </p>
                </div>
                <button
                  type="button"
                  data-activate-engine-btn="true"
                  disabled={activatingEngineId === publishedListing.id}
                  onClick={() => void handleActivateForListing(publishedListing.id)}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#D4AF37] px-5 py-3 text-sm font-extrabold text-[#0B1528] hover:bg-[#F5D061] disabled:opacity-60 transition-colors shadow-lg"
                >
                  {activatingEngineId === publishedListing.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Cpu className="h-4 w-4" />
                  )}
                  <span>
                    {isAr ? 'تفعيل محرك الذكاء الاصطناعي' : 'Activate AI Opportunity Engine'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {publishedEngineRun && (
            <EngineRunPanel
              lang={lang}
              run={publishedEngineRun}
              busyAction={busyControlRunId === publishedEngineRun.id}
              onPause={(id) => void handleControlRun(id, 'pause')}
              onResume={(id) => void handleControlRun(id, 'resume')}
              onFinish={(id) => void handleControlRun(id, 'finish')}
              onEvaluate={(id) => void handleControlRun(id, 'evaluate')}
              onAskNasihAboutRun={onAskNasih}
            />
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onShowAllOpportunities}
              className="rounded-lg bg-[#0B1528] px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
            >
              {isAr ? 'عرض جميع الفرص الآن' : 'View All Opportunities Now'}
            </button>
            <button
              type="button"
              onClick={() => {
                setHaveTitle('');
                setHaveDescription('');
                setConditionNote('');
                setAcceptableReturn('');
                setNeedTitle('');
                setNeedDescription('');
                setValueInput('');
                setMandatoryRequirement('');
                setPhotos([]);
                setPublishedListing(null);
                setExplicitApproved(false);
                setStep('form');
              }}
              className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
            >
              {isAr ? 'إضافة تسجيل جديد' : 'Add Another Entry'}
            </button>
          </div>
        </section>
      ) : step === 'review' ? (
        /* Step 2: Explicit User Review & Approval Before Publishing */
        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-950">
                {isAr
                  ? 'مراجعة البيانات قبل الحفظ والنشر'
                  : 'Review Your Details Before Publishing'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isAr
                  ? 'لن يتم نشر أي بيانات إلا بعد مراجعتك وتأكيد موافقتك الصريحة أدناه.'
                  : 'Nothing is published until you review and give your explicit approval below.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep('form')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{isAr ? 'تعديل البيانات' : 'Edit Details'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 text-sm">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-xs text-slate-500">{isAr ? 'القسم / النوع' : 'Section / Type'}</div>
              <div className="mt-1 font-bold text-slate-950">
                {mode === 'have'
                  ? isAr
                    ? `عندي · ${selectedKindMeta.ar}`
                    : `I Have · ${selectedKindMeta.en}`
                  : mode === 'need'
                    ? isAr
                      ? 'محتاج · تسجيل احتياج'
                      : 'I Need · Need Registration'
                    : isAr
                      ? 'عندي ومحتاج · تبادل / دائرة'
                      : 'Have & Need · Exchange / Circle'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-xs text-slate-500">{isAr ? 'الموقع' : 'Location'}</div>
              <div className="mt-1 font-bold text-slate-950">
                {isAr ? draftPreview.governorateAr : draftPreview.governorateEn} ·{' '}
                {isAr ? draftPreview.neighborhoodAr : draftPreview.neighborhoodEn}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="text-xs text-slate-500">
                {isAr ? 'تقديرك الشخصي (نبو)' : 'Your Valuation (Nebu)'}
              </div>
              <div className="mt-1 font-mono-num font-bold text-slate-950">
                {draftPreview.valueNebu !== null
                  ? `${draftPreview.valueNebu.toLocaleString()} ${isAr ? 'نبو' : 'Nebu'}`
                  : isAr
                    ? 'غير محدد (مرن حسب الاتفاق)'
                    : 'Not specified (Open / Flexible)'}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-base font-bold text-slate-950">{draftPreview.titleAr}</h3>
            <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">
              {isAr ? draftPreview.descriptionAr : draftPreview.descriptionEn}
            </p>
            {draftPreview.conditionNoteAr && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs font-medium text-amber-950">
                {isAr
                  ? `الحالة الموثقة بدقة: ${draftPreview.conditionNoteAr}`
                  : `Exact stated condition: ${draftPreview.conditionNoteEn}`}
              </div>
            )}
            {photos.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                {photos.map((src, idx) => (
                  <img
                    key={idx}
                    src={src}
                    alt={`${isAr ? 'صورة مرفقة' : 'Attached photo'} ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="h-28 w-full rounded-lg object-cover border border-slate-200"
                  />
                ))}
              </div>
            )}
          </div>

          {/* Graduated Access Gate check */}
          {!canPublish ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-start gap-2.5 text-amber-950">
                  <ShieldAlert className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" />
                  <div className="text-xs leading-relaxed">
                    <div className="font-bold">
                      {isAr
                        ? 'يتطلب النشر النشط تأكيد رقم الهاتف (المستوى 2)'
                        : 'Active Publishing Requires Phone Verification (Level 2)'}
                    </div>
                    <p className="mt-0.5">
                      {accessTier === 'registered'
                        ? isAr
                          ? 'أنت مسجل في المستوى 1 (Google أو البريد). الخطوة التالية المطلوبة للنشر هي تأكيد رقم هاتفك (دون اشتراط KYC للنشر).'
                          : 'You are Level 1 Registered (Google or Email). Next step required to publish is verifying your phone number (KYC is not required for publishing alone).'
                        : isAr
                          ? 'تتصفح الآن كزائر (المستوى 0). يمكنك حفظ مسودة خاصة مؤقتة محلياً فقط (خارج الإعلانات والمطابقة والدوائر)، أو التسجيل وتأكيد الهاتف للنشر النشط.'
                          : 'Browsing as Guest (Level 0). You can save a temporary local private draft (outside active listings, matching, and circles), or register & verify phone to publish.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {accessTier === 'guest' && (
                    <button
                      type="button"
                      data-save-guest-draft-btn="true"
                      onClick={() => {
                        onSaveGuestDraft({
                          door: draftPreview.door,
                          track: draftPreview.track,
                          titleAr: draftPreview.titleAr,
                          titleEn: draftPreview.titleEn,
                          descriptionAr: draftPreview.descriptionAr,
                          descriptionEn: draftPreview.descriptionEn,
                          conditionNoteAr: draftPreview.conditionNoteAr,
                          governorateAr: draftPreview.governorateAr,
                          governorateEn: draftPreview.governorateEn,
                          neighborhoodAr: draftPreview.neighborhoodAr,
                          neighborhoodEn: draftPreview.neighborhoodEn,
                          valueNebu: draftPreview.valueNebu,
                        });
                        setStep('form');
                      }}
                      className="rounded-lg border border-sky-400 bg-white px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-50 whitespace-nowrap"
                    >
                      {isAr ? 'حفظ كمسودة زائر مؤقتة' : 'Save Temporary Guest Draft'}
                    </button>
                  )}
                  <button
                    type="button"
                    data-door-verify-btn="true"
                    onClick={onUpgradeToPhone}
                    className="rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-[#F5D061] hover:bg-slate-800 whitespace-nowrap"
                  >
                    {isAr ? 'عرض خطوة التحقق المطلوبة' : 'Open Required Verification'}
                  </button>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setStep('form')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {isAr ? 'رجوع للتعديل' : 'Back to Edit'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={explicitApproved}
                  onChange={(e) => setExplicitApproved(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0B1528] focus:ring-[#0B1528]"
                />
                <span className="text-xs sm:text-sm font-medium text-slate-800 leading-relaxed">
                  {isAr
                    ? 'راجعت جميع البيانات والصور أعلاه وأوافق صراحةً على حفظها ونشرها في منصة «حاجاتي ومحتاجاتي» بقراري الشخصي.'
                    : 'I have reviewed all details and photos above and explicitly approve saving and publishing them on Hagati & Mehtagati.'}
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setStep('form')}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {isAr ? 'رجوع للتعديل' : 'Back to Edit'}
                </button>
                <button
                  type="button"
                  disabled={!explicitApproved || submitting}
                  onClick={() => void handleConfirmAndPublish()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0B1528] px-6 py-2.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-45 transition-colors"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 text-[#F5D061]" />
                  )}
                  <span>
                    {submitting
                      ? isAr
                        ? 'جارٍ الحفظ والنشر...'
                        : 'Saving & Publishing...'
                      : isAr
                        ? 'حفظ ونشر بموافقتي الآن'
                        : 'Save & Publish with My Approval'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        /* Step 1: Main Functional Form + Live Real-Database Matching Panel */
        <div
          className={`grid grid-cols-1 gap-6 ${
            mode === 'have' ? 'lg:grid-cols-12' : 'lg:grid-cols-12'
          }`}
        >
          {/* Form Column */}
          <form
            onSubmit={handleProceedToReview}
            className={`${
              mode === 'have' ? 'lg:col-span-8' : 'lg:col-span-7'
            } rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5`}
          >
            {voiceStatusMsg && (
              <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900">
                {voiceStatusMsg}
              </div>
            )}

            {formNotice && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950">
                {formNotice}
              </div>
            )}

            {/* === HAVE SECTION (shown for 'have' and 'both') === */}
            {(mode === 'have' || mode === 'both') && (
              <div className="space-y-4">
                {mode === 'both' && (
                  <div className="border-b border-slate-100 pb-2">
                    <h2 className="text-sm font-bold text-slate-950">
                      {isAr ? 'أولاً: ما أملكه الآن («عندي»)' : '1. What I Currently Have ("I Have")'}
                    </h2>
                  </div>
                )}

                {/* Kind Selector: Item / Service / Skill / Time */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    {isAr
                      ? 'نوع الشيء المتاح لديك (سلعة، خدمة، مهارة، أو وقت متاح)'
                      : 'Type of Offering (Item, Service, Skill, or Available Time)'}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {KIND_OPTIONS.map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => {
                          setOfferingKind(k.id);
                          setTrack(k.defaultTrack);
                        }}
                        className={`text-start rounded-xl border p-3 transition-colors ${
                          offeringKind === k.id
                            ? 'border-[#0B1528] bg-[#0B1528] text-white'
                            : 'border-slate-200 bg-slate-50/60 text-slate-800 hover:border-slate-400'
                        }`}
                      >
                        <div className="text-xs font-bold leading-snug">
                          {isAr ? k.ar : k.en}
                        </div>
                        <div
                          className={`mt-1 text-[11px] leading-snug ${
                            offeringKind === k.id ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {isAr ? k.hintAr : k.hintEn}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isAr ? 'عنوان مختصر لما لديك *' : 'Short Title of What You Have *'}
                  </label>
                  <input
                    required
                    type="text"
                    value={haveTitle}
                    onChange={(e) => setHaveTitle(e.target.value)}
                    placeholder={
                      isAr
                        ? 'مثلاً: لابتوب شاشته مكسورة، أو 3 ساعات تدريس رياضيات أسبوعياً'
                        : 'e.g., Laptop with cracked screen, or 3 hours weekly math tutoring'
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                  />
                </div>

                {/* Description + Voice Input */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-semibold text-slate-700">
                      {isAr ? 'وصف تفصيلي (بالكتابة أو الصوت) *' : 'Detailed Description (Text or Voice) *'}
                    </label>
                    <button
                      type="button"
                      disabled={transcribingTarget === 'have'}
                      onClick={() => void toggleVoiceDictation('have')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        recordingTarget === 'have'
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : 'border border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                      }`}
                    >
                      {transcribingTarget === 'have' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : recordingTarget === 'have' ? (
                        <Square className="h-3.5 w-3.5 fill-current" />
                      ) : (
                        <Mic className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {transcribingTarget === 'have'
                          ? isAr
                            ? 'جارٍ تحويل الصوت...'
                            : 'Transcribing...'
                          : recordingTarget === 'have'
                            ? isAr
                              ? 'إيقاف وتحويل'
                              : 'Stop & Convert'
                            : isAr
                              ? 'وصف صوتي'
                              : 'Voice Input'}
                      </span>
                    </button>
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={haveDescription}
                    onChange={(e) => setHaveDescription(e.target.value)}
                    placeholder={
                      isAr
                        ? 'اوصف حالته، ما يعمل به بكفاءة، والمواعيد المناسبة لك...'
                        : 'Describe its condition, what works well, and your available schedule...'
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                  />
                </div>

                {/* Condition Note + Track */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {isAr
                        ? 'ملاحظة حالة أو عيب محدد (اختياري — يُحفظ كما تذكره)'
                        : 'Exact Condition / Defect Note (Optional)'}
                    </label>
                    <input
                      type="text"
                      value={conditionNote}
                      onChange={(e) => setConditionNote(e.target.value)}
                      placeholder={
                        isAr
                          ? 'مثلاً: الشاشة فقط مكسورة وباقي الجهاز سليم'
                          : 'e.g., Screen cracked only; everything else works'
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {isAr ? 'المسار المناسب' : 'Platform Track'}
                    </label>
                    <select
                      value={track}
                      onChange={(e) => setTrack(e.target.value as TrackType)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                    >
                      {TRACK_OPTIONS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {isAr ? t.ar : t.en}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* === NEED SECTION (shown for 'need' and 'both') === */}
            {(mode === 'need' || mode === 'both') && (
              <div className={`space-y-4 ${mode === 'both' ? 'border-t border-slate-200 pt-5' : ''}`}>
                {mode === 'both' && (
                  <div className="border-b border-slate-100 pb-2">
                    <h2 className="text-sm font-bold text-slate-950">
                      {isAr ? 'ثانياً: ما أحتاجه («محتاج»)' : '2. What I Need ("I Need")'}
                    </h2>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isAr ? 'ما الذي تحتاجه؟ (عنوان واضح) *' : 'What Do You Need? (Clear Title) *'}
                  </label>
                  <input
                    required
                    type="text"
                    value={needTitle}
                    onChange={(e) => setNeedTitle(e.target.value)}
                    placeholder={
                      isAr
                        ? 'مثلاً: مدرس رياضيات في المعادي، أو طقم سماعات منزلية، أو صيانة لابتوب'
                        : 'e.g., Math tutor near Maadi, home speakers, or laptop repair'
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-semibold text-slate-700">
                      {isAr
                        ? 'اوصف احتياجك بالتفصيل (بالكتابة أو الصوت) *'
                        : 'Describe Your Need (Text or Voice) *'}
                    </label>
                    <button
                      type="button"
                      disabled={transcribingTarget === 'need'}
                      onClick={() => void toggleVoiceDictation('need')}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        recordingTarget === 'need'
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : 'border border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                      }`}
                    >
                      {transcribingTarget === 'need' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : recordingTarget === 'need' ? (
                        <Square className="h-3.5 w-3.5 fill-current" />
                      ) : (
                        <Mic className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {transcribingTarget === 'need'
                          ? isAr
                            ? 'جارٍ تحويل الصوت...'
                            : 'Transcribing...'
                          : recordingTarget === 'need'
                            ? isAr
                              ? 'إيقاف وتحويل'
                              : 'Stop & Convert'
                            : isAr
                              ? 'وصف صوتي'
                              : 'Voice Input'}
                      </span>
                    </button>
                  </div>
                  <textarea
                    required
                    rows={3}
                    value={needDescription}
                    onChange={(e) => setNeedDescription(e.target.value)}
                    placeholder={
                      isAr
                        ? 'اذكر المواصفات، الموعد المناسب، أو المنطقة المفضلة...'
                        : 'Mention exact requirements, preferred timing, or area...'
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isAr ? 'مسار الاحتياج' : 'Need Track'}
                  </label>
                  <select
                    value={needTrack}
                    onChange={(e) => setNeedTrack(e.target.value as TrackType)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                  >
                    {TRACK_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {isAr ? t.ar : t.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* === CAMERA & PHOTO UPLOAD (All 3 Doors; Optional for Need) === */}
            <div className="border-t border-slate-100 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    {mode === 'need'
                      ? isAr
                        ? 'صور توضيحية للاحتياج (اختياري — حتى 4 صور)'
                        : 'Reference Photos (Optional — up to 4)'
                      : isAr
                        ? 'التصوير بالكاميرا أو رفع صور من الجهاز (حتى 4 صور)'
                        : 'Take Photo with Camera or Upload from Device (up to 4)'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={galleryInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => void handlePhotoFiles(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={photos.length >= 4}
                    onClick={() => setCameraModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap"
                  >
                    <Camera className="h-3.5 w-3.5 text-amber-700" />
                    <span>{isAr ? 'تصوير بالكاميرا' : 'Take Photo'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={photos.length >= 4}
                    onClick={() => galleryInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 whitespace-nowrap"
                  >
                    <ImagePlus className="h-3.5 w-3.5 text-sky-700" />
                    <span>{isAr ? 'رفع من الجهاز' : 'Upload Photos'}</span>
                  </button>
                </div>
              </div>

              {photos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {photos.map((src, idx) => (
                    <div
                      key={idx}
                      className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                    >
                      <img
                        src={src}
                        alt={`${isAr ? 'صورة' : 'Photo'} ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="h-24 w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => removePhoto(idx)}
                        aria-label={isAr ? 'حذف الصورة' : 'Remove photo'}
                        className="absolute top-1.5 end-1.5 rounded-md bg-slate-950/75 p-1 text-white hover:bg-rose-600 transition-colors"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* === LOCATION & OPTIONAL USER VALUATION === */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 border-t border-slate-100 pt-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {isAr ? 'المحافظة' : 'Governorate'}
                </label>
                <select
                  value={govIndex}
                  onChange={(e) => setGovIndex(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                >
                  {GOV_OPTIONS.map((g, idx) => (
                    <option key={g.en} value={idx}>
                      {isAr ? g.ar : g.en}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {isAr ? 'الحي / المنطقة' : 'Neighborhood'}
                </label>
                <input
                  type="text"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  placeholder={isAr ? 'مثلاً: المعادي — دجلة' : 'e.g., Maadi — Degla'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {mode === 'need'
                    ? isAr
                      ? 'ميزانيتي الاختيارية (ج.م / نبو)'
                      : 'My Optional Budget (EGP / Nebu)'
                    : mode === 'both'
                      ? isAr
                        ? 'تقدير ما لديك (اختياري)'
                        : 'Your Offering Value (Opt.)'
                      : isAr
                        ? 'سعر العرض بقرارك (اختياري)'
                        : 'Your Asking Price (Opt.)'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={valueInput}
                  onChange={(e) => setValueInput(e.target.value)}
                  placeholder={isAr ? 'بقرارك وحدك' : 'Your choice only'}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                />
              </div>
            </div>

            {mode === 'both' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isAr
                      ? 'ميزانية ما تحتاجه (منفصلة تماماً عن قيمة عرضك — اختياري)'
                      : 'Budget for What You Need (Separate from Offering — Opt.)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={needBudgetInput}
                    onChange={(e) => setNeedBudgetInput(e.target.value)}
                    placeholder={isAr ? 'ميزانيتك للاحتياج فقط' : 'Budget for needed side only'}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono-num text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* === DISCOVER VALUE INLINE MARKET GUIDANCE PANEL (OPTIONAL & NON-BINDING) === */}
            <div
              data-door-valuation-section={mode}
              className="rounded-xl border border-amber-300/60 bg-slate-50/70 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0B1528]">
                    <Scale className="h-4 w-4 text-[#B8860B]" />
                    <span>
                      {mode === 'have'
                        ? isAr
                          ? 'اكتشف قيمة اللي عندك من السوق (استرشادي وغير ملزم)'
                          : 'Discover Market Value of What You Have (Non-binding)'
                        : mode === 'need'
                          ? isAr
                            ? 'اكتشف سعر اللي محتاجه من السوق (استرشادي وغير ملزم)'
                            : 'Discover Market Price of What You Need (Non-binding)'
                          : isAr
                            ? 'تقييم مستقل لطرفي التبادل (عرضك واحتياجك)'
                            : 'Independent Market Valuation for Each Side'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    {isAr
                      ? 'مؤشر اختياري لا يفرض عليك سعراً ولا يملأ الخانة تلقائياً إلا بقرارك.'
                      : 'Optional guidance — never forces a price or auto-fills fields without your click.'}
                  </p>
                </div>

                {onOpenDiscoverValuePage && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenDiscoverValuePage({
                        source: 'door',
                        doorMode: mode,
                        doorSide: mode === 'both' ? 'offering' : 'single',
                        initialPurpose: mode === 'need' ? 'need' : 'have',
                        initialQuery: mode === 'need' ? needTitle : haveTitle,
                        initialDescription: mode === 'need' ? needDescription : haveDescription,
                        initialConditionNote: conditionNote,
                        initialGovernorate: selectedGov.ar,
                        initialNeighborhood: neighborhood,
                        initialProposedValue:
                          valueInput.trim() && Number(valueInput) > 0 ? Number(valueInput) : null,
                      })
                    }
                    className="text-[11px] font-bold text-sky-800 hover:underline whitespace-nowrap"
                  >
                    {isAr ? 'تخصيص المواصفات في صفحة اكتشف القيمة' : 'Open Full Discover Value Page'}
                  </button>
                )}
              </div>

              {valuationError && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  {valuationError}
                </div>
              )}

              {mode === 'have' && (
                <div className="space-y-3">
                  <button
                    type="button"
                    data-door-discover-have-btn="true"
                    disabled={haveValuationLoading}
                    onClick={() => void runSideValuation('have', false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3.5 py-2 text-xs font-bold text-[#F5D061] hover:bg-slate-800 disabled:opacity-60 min-h-[38px]"
                  >
                    {haveValuationLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Scale className="h-3.5 w-3.5" />
                    )}
                    <span>{isAr ? 'اكتشف قيمة اللي عندك' : 'Discover Value of Your Item'}</span>
                  </button>

                  {(haveValuationLoading || haveValuation) && (
                    <ValuationResultCard
                      lang={lang}
                      compact
                      record={haveValuation}
                      loading={haveValuationLoading}
                      onRefresh={() => void runSideValuation('have', true)}
                      onApplyValue={(v) => setValueInput(String(v))}
                      onKeepOwnPrice={() => setFormNotice(isAr ? 'تم الاحتفاظ بسعرك الخاص دون تغيير.' : 'Kept your own asking price.')}
                      applyLabelAr={
                        haveValuation?.range
                          ? `اعتماد الوسيط كسعر عرضي (${haveValuation.range.medianEgp.toLocaleString()} ج.م)`
                          : undefined
                      }
                      applyLabelEn={
                        haveValuation?.range
                          ? `Apply Median as Asking Price (${haveValuation.range.medianEgp.toLocaleString()} EGP)`
                          : undefined
                      }
                    />
                  )}
                </div>
              )}

              {mode === 'need' && (
                <div className="space-y-3">
                  <button
                    type="button"
                    data-door-discover-need-btn="true"
                    disabled={needValuationLoading}
                    onClick={() => void runSideValuation('need', false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3.5 py-2 text-xs font-bold text-[#F5D061] hover:bg-slate-800 disabled:opacity-60 min-h-[38px]"
                  >
                    {needValuationLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Scale className="h-3.5 w-3.5" />
                    )}
                    <span>{isAr ? 'اكتشف سعر اللي محتاجه' : 'Check Market Price of Your Need'}</span>
                  </button>

                  {(needValuationLoading || needValuation) && (
                    <ValuationResultCard
                      lang={lang}
                      compact
                      record={needValuation}
                      loading={needValuationLoading}
                      onRefresh={() => void runSideValuation('need', true)}
                      onApplyValue={(v) => setValueInput(String(v))}
                      onKeepOwnPrice={() => setFormNotice(isAr ? 'تم الاحتفاظ بميزانيتك كما هي دون تغيير.' : 'Kept your budget unchanged.')}
                      applyLabelAr={
                        needValuation?.range
                          ? `تحديد ميزانيتي بالوسيط (${needValuation.range.medianEgp.toLocaleString()} ج.م)`
                          : undefined
                      }
                      applyLabelEn={
                        needValuation?.range
                          ? `Set My Budget to Median (${needValuation.range.medianEgp.toLocaleString()} EGP)`
                          : undefined
                      }
                    />
                  )}
                </div>
              )}

              {mode === 'both' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-door-discover-both-offering-btn="true"
                      disabled={haveValuationLoading}
                      onClick={() => void runSideValuation('have', false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 hover:bg-slate-100 disabled:opacity-60 min-h-[38px]"
                    >
                      {haveValuationLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scale className="h-3.5 w-3.5 text-amber-700" />}
                      <span>{isAr ? 'تقييم ما لديك فقط' : 'Value Offering Side'}</span>
                    </button>
                    <button
                      type="button"
                      data-door-discover-both-needed-btn="true"
                      disabled={needValuationLoading}
                      onClick={() => void runSideValuation('need', false)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 hover:bg-slate-100 disabled:opacity-60 min-h-[38px]"
                    >
                      {needValuationLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scale className="h-3.5 w-3.5 text-sky-700" />}
                      <span>{isAr ? 'تقييم ما تحتاجه فقط' : 'Value Needed Side'}</span>
                    </button>
                    <button
                      type="button"
                      data-door-discover-both-all-btn="true"
                      disabled={haveValuationLoading || needValuationLoading}
                      onClick={() => void runBothSidesValuation()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3.5 py-2 text-xs font-bold text-[#F5D061] hover:bg-slate-800 disabled:opacity-60 min-h-[38px]"
                    >
                      <span>{isAr ? 'تقييم الطرفين معاً' : 'Evaluate Both Sides'}</span>
                    </button>
                  </div>

                  {/* Independent Side A: Offering */}
                  {(haveValuationLoading || haveValuation) && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold text-slate-800">
                        {isAr ? 'أولاً — نطاق ما لديك (مستقل):' : '1. Offering Side Guidance (Independent):'}
                      </div>
                      <ValuationResultCard
                        lang={lang}
                        compact
                        record={haveValuation}
                        loading={haveValuationLoading}
                        onRefresh={() => void runSideValuation('have', true)}
                        onApplyValue={(v) => setValueInput(String(v))}
                        applyLabelAr={
                          haveValuation?.range
                            ? `اعتماد قيمة ما لدي (${haveValuation.range.medianEgp.toLocaleString()} ج.م)`
                            : undefined
                        }
                      />
                    </div>
                  )}

                  {/* Independent Side B: Needed */}
                  {(needValuationLoading || needValuation) && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold text-slate-800">
                        {isAr ? 'ثانياً — نطاق ما تحتاجه (مستقل):' : '2. Needed Side Guidance (Independent):'}
                      </div>
                      <ValuationResultCard
                        lang={lang}
                        compact
                        record={needValuation}
                        loading={needValuationLoading}
                        onRefresh={() => void runSideValuation('need', true)}
                        onApplyValue={(v) => setNeedBudgetInput(String(v))}
                        applyLabelAr={
                          needValuation?.range
                            ? `اعتماد ميزانية ما أحتاجه (${needValuation.range.medianEgp.toLocaleString()} ج.م)`
                            : undefined
                        }
                      />
                    </div>
                  )}

                  {/* Optional Non-Binding Indicative Difference (Only when comparable) */}
                  {dualIndicativeDiff && (
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] text-slate-700">
                      {isAr ? dualIndicativeDiff.noteAr : dualIndicativeDiff.noteEn}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* === EXECUTION MODE & MANDATORY ENGINE CONSTRAINT === */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {isAr ? 'طريقة التنفيذ / التسليم' : 'Execution / Delivery Mode'}
                </label>
                <select
                  value={executionMode}
                  onChange={(e) => setExecutionMode(e.target.value as ExecutionMode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                >
                  <option value="hybrid">
                    {isAr ? 'مرن (حضوري أو أونلاين أو تسليم)' : 'Flexible (In-Person, Remote, or Delivery)'}
                  </option>
                  <option value="remote">
                    {isAr ? 'أونلاين / عن بُعد (بدون شحن)' : 'Remote / Online (No Shipping)'}
                  </option>
                  <option value="in_person">
                    {isAr ? 'حضوري مباشر في نفس المنطقة' : 'In-Person Local Handover'}
                  </option>
                  <option value="delivery">
                    {isAr ? 'تسليم أو شحن موثق (للسلع)' : 'Verified Delivery / Shipping (Goods)'}
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {isAr ? 'شرط إلزامي للمحرك (اختياري)' : 'Mandatory Engine Constraint (Optional)'}
                </label>
                <input
                  type="text"
                  value={mandatoryRequirement}
                  onChange={(e) => setMandatoryRequirement(e.target.value)}
                  placeholder={
                    isAr
                      ? 'مثلاً: أونلاين فقط، أو في المعادي فقط، أو بدون عيوب'
                      : 'e.g., online only, Maadi only, or max 2000 Nebu'
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                />
              </div>
              {mode === 'have' && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {isAr ? 'مقابل مقبول أو بدائل مرنة (اختياري لمحرك الدوائر)' : 'Acceptable Return / Exchange Options (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={acceptableReturn}
                    onChange={(e) => setAcceptableReturn(e.target.value)}
                    placeholder={
                      isAr
                        ? 'مثلاً: مقابل نبو أو دروس لغة إنجليزية أو صيانة منزلية'
                        : 'e.g., Nebu, English lessons, or home maintenance'
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1528] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              {(mode === 'need' || mode === 'both') ? (
                <button
                  type="button"
                  onClick={handleSearchMatchesClick}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100 transition-colors whitespace-nowrap"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>
                    {mode === 'need'
                      ? isAr
                        ? 'ابحث في الفرص المطابقة'
                        : 'Search Matching Offers'
                      : isAr
                        ? 'ابحث عن التبادل والدوائر'
                        : 'Find Swaps & Circles'}
                  </span>
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">
                  {isAr
                    ? 'لن يُنشر أي عرض قبل مراجعتك وموافقتك.'
                    : 'Nothing is published before your explicit review & approval.'}
                </span>
              )}

              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-[#0B1528] px-5 py-2.5 text-xs font-bold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4 text-[#F5D061]" />
                <span>
                  {isAr ? 'مراجعة البيانات قبل النشر' : 'Review Before Publishing'}
                </span>
              </button>
            </div>
          </form>

          {/* Right Companion Column: Guidance (Have) OR Real Live Matches & Circles (Need / Both) */}
          <div
            ref={matchesSectionRef}
            className={`${
              mode === 'have' ? 'lg:col-span-4' : 'lg:col-span-5'
            } space-y-4`}
          >
            {mode === 'have' && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <h2 className="text-sm font-bold text-slate-950">
                  {isAr ? 'كيف نعرض ما لديك بأمان؟' : 'How Your Listing Stays Protected'}
                </h2>
                <ul className="space-y-3 text-xs text-slate-600 leading-relaxed">
                  <li>
                    <span className="font-semibold text-slate-900">
                      {isAr ? 'وصف صادق بدون مبالغة: ' : 'Exact Condition Preserved: '}
                    </span>
                    {isAr
                      ? 'تُحفظ تفاصيل حالتك كما تكتبها أو تقولها تماماً.'
                      : 'Every detail and condition note is kept verbatim.'}
                  </li>
                  <li>
                    <span className="font-semibold text-slate-900">
                      {isAr ? 'التسعير بقرارك وحدك: ' : 'You Decide Valuation: '}
                    </span>
                    {isAr
                      ? 'لا تفرض المنصة ولا ناصح أي سعر إلزامي على ممتلكاتك أو مهاراتك.'
                      : 'Neither the platform nor Nasih imposes a binding price.'}
                  </li>
                  <li>
                    <span className="font-semibold text-slate-900">
                      {isAr ? 'يعمل حتى بدون الذكاء الاصطناعي: ' : 'Always Available: '}
                    </span>
                    {isAr
                      ? 'يمكنك إكمال النموذج بالكتابة والتصوير والنشر مباشرة في أي وقت.'
                      : 'Manual writing, photos, review, and publishing always work independently.'}
                  </li>
                </ul>
              </div>
            )}

            {mode === 'need' && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-950">
                      {isAr ? 'الفرص المطابقة من قاعدة البيانات' : 'Real Matching Platform Offers'}
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {isAr
                        ? 'نتائج حقيقية فقط من الفرص المسجلة حالياً — لا نختلق عروضاً أو أسعاراً.'
                        : 'Strictly real registered listings — zero fabricated offers or prices.'}
                    </p>
                  </div>
                  <span className="font-mono-num text-xs font-bold text-amber-800 shrink-0">
                    {needMatches.length} {isAr ? 'نتيجة' : 'found'}
                  </span>
                </div>

                {needMatches.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 text-center">
                    <Compass className="h-5 w-5 text-slate-400 mx-auto" />
                    <div className="text-xs font-bold text-slate-900">
                      {hasSearchedMatches || needTitle.trim() || needDescription.trim()
                        ? isAr
                          ? 'لا توجد فرصة مطابقة مسجلة حالياً لهذا الاحتياج'
                          : 'No matching offer is currently registered for this need'
                        : isAr
                          ? 'اكتب وصف احتياجك لنعرض الفرص المطابقة فوراً'
                          : 'Type your need to see real matching opportunities instantly'}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {isAr
                        ? 'يمكنك إكمال بيانات احتياجك والضغط على «مراجعة البيانات قبل النشر» لتسجيله ضمن القائمة الحالية (لا توجد إشعارات تلقائية مفعّلة في هذه النسخة التجريبية).'
                        : 'Complete your need details and click "Review Before Publishing" to record it in the current list (automatic alerts are not enabled in this prototype).'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 max-h-[540px] overflow-y-auto pe-1">
                    {needMatches.map(({ item, reasonAr, reasonEn }) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-2"
                      >
                        <div className="text-[11px] font-medium text-emerald-800">
                          {isAr ? reasonAr : reasonEn}
                        </div>
                        <div className="text-xs font-bold text-slate-950">
                          {isAr ? item.titleAr : item.titleEn}
                        </div>
                        <p className="text-[11px] text-slate-600 line-clamp-2">
                          {isAr ? item.descriptionAr : item.descriptionEn}
                        </p>
                        <div className="flex items-center justify-between text-[11px] text-slate-600 pt-1">
                          <span className="truncate">
                            {isAr ? item.neighborhoodAr : item.neighborhoodEn} ·{' '}
                            {isAr ? item.governorateAr : item.governorateEn}
                          </span>
                          <span className="font-mono-num font-bold text-slate-900 shrink-0">
                            {item.valueNebu !== null
                              ? `${item.valueNebu.toLocaleString()} ${isAr ? 'نبو' : 'Nebu'}`
                              : isAr
                                ? 'مرن'
                                : 'Open'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70">
                          <button
                            type="button"
                            onClick={() => onFocusOnMap(item, false)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-950"
                          >
                            <MapPin className="h-3 w-3 text-amber-700" />
                            <span>{isAr ? 'الخريطة' : 'Map'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onFocusOnMap(item, true)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 hover:text-sky-950"
                          >
                            <Navigation className="h-3 w-3" />
                            <span>{isAr ? 'الاتجاهات' : 'Route'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onAskNasih(
                                isAr
                                  ? `أريد معرفة المزيد عن "${item.titleAr}" ومدى توافقه مع احتياجي "${needTitle || needDescription}".`
                                  : `Tell me more about "${item.titleEn}" and how well it fits my need "${needTitle || needDescription}".`
                              )
                            }
                            className="ms-auto inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
                          >
                            <MessageCircle className="h-3 w-3 text-sky-700" />
                            <span>{isAr ? 'ناقش مع ناصح' : 'Discuss'}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Private AI Search Activation for Need without auto-publishing */}
                <div className="rounded-xl border border-amber-500/35 bg-[#0B1528] p-4 text-white space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F5D061]">
                      {isAr
                        ? 'تفعيل محرك الذكاء الاصطناعي لهذا الطلب (بحث خاص بدون نشر عام)'
                        : 'Activate AI Engine for This Request (Private, No Public Post)'}
                    </span>
                    <button
                      type="button"
                      disabled={activatingPrivateSearch}
                      onClick={() => void handleActivatePrivateSearchHere()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 py-1.5 text-xs font-extrabold text-[#0B1528] hover:bg-[#F5D061] disabled:opacity-60"
                    >
                      {activatingPrivateSearch ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isAr ? 'تفعيل الذكاء الاصطناعي لهذا الطلب' : 'Activate AI for This Request'}
                      </span>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {isAr
                      ? 'يكتشف الفرص المباشرة والبدائل المشروطة والدوائر الممكنة لطلبك بشكل خاص لحسابك دون نشر إعلان عام تلقائياً.'
                      : 'Discovers direct matches, conditional alternatives, and possible circles privately for your account without auto-publishing.'}
                  </p>
                </div>

                {activePrivateSearchRun && (
                  <EngineRunPanel
                    lang={lang}
                    run={activePrivateSearchRun}
                    busyAction={busyControlRunId === activePrivateSearchRun.id}
                    onPause={(id) => void handleControlRun(id, 'pause')}
                    onResume={(id) => void handleControlRun(id, 'resume')}
                    onFinish={(id) => void handleControlRun(id, 'finish')}
                    onEvaluate={(id) => void handleControlRun(id, 'evaluate')}
                    onAskNasihAboutRun={onAskNasih}
                  />
                )}
              </div>
            )}

            {mode === 'both' && (
              <>
                {/* Panel A: Real Direct Exchange Matches */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <RefreshCw className="h-4 w-4 text-amber-700 shrink-0" />
                      <h2 className="text-sm font-bold text-slate-950">
                        {isAr ? 'فرص التبادل المباشر المسجلة' : 'Real Direct Exchange Matches'}
                      </h2>
                    </div>
                    <span className="font-mono-num text-xs font-bold text-amber-800">
                      {bothMatches.directSwaps.length}
                    </span>
                  </div>

                  {bothMatches.directSwaps.length === 0 ? (
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {hasSearchedMatches || haveTitle.trim() || needTitle.trim()
                        ? isAr
                          ? 'لا يوجد تبادل مباشر مطابق حرفياً الآن في قاعدة البيانات — يمكنك تسجيل «عندي ومحتاج» ضمن القائمة الحالية واستكشاف الدوائر المتاحة.'
                          : 'No exact direct swap is currently in the database — you can record your Have & Need entry in the current list and explore available circles.'
                        : isAr
                          ? 'أدخل ما تملكه وما تحتاجه لتظهر فرص التبادل المباشر الحقيقية فوراً.'
                          : 'Enter what you have and need to see real direct exchange matches immediately.'}
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-64 overflow-y-auto pe-1">
                      {bothMatches.directSwaps.map(({ item, reasonAr, reasonEn }) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-1.5"
                        >
                          <div className="text-[11px] font-semibold text-emerald-800">
                            {isAr ? reasonAr : reasonEn}
                          </div>
                          <div className="text-xs font-bold text-slate-950">
                            {isAr ? item.titleAr : item.titleEn}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <span>
                              {isAr ? item.neighborhoodAr : item.neighborhoodEn}
                            </span>
                            <span className="font-mono-num font-bold text-slate-900">
                              {item.valueNebu !== null
                                ? `${item.valueNebu.toLocaleString()} ${isAr ? 'نبو' : 'Nebu'}`
                                : isAr
                                  ? 'مرن'
                                  : 'Open'}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 pt-1">
                            <button
                              type="button"
                              onClick={() => onFocusOnMap(item, false)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-950"
                            >
                              <MapPin className="h-3 w-3 text-amber-700" />
                              <span>{isAr ? 'الخريطة' : 'Map'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onAskNasih(
                                  isAr
                                    ? `هل يمكنني عمل تبادل مباشر مع "${item.titleAr}" مقابل "${haveTitle || haveDescription}"؟`
                                    : `Could I do a direct swap with "${item.titleEn}" for my "${haveTitle || haveDescription}"?`
                                )
                              }
                              className="ms-auto text-[11px] font-semibold text-sky-700 hover:text-sky-950"
                            >
                              {isAr ? 'استشارة ناصح' : 'Ask Nasih'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Panel B: Real Multi-Party Circles */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-sky-700 shrink-0" />
                      <h2 className="text-sm font-bold text-slate-950">
                        {isAr
                          ? 'دوائر التبادل متعددة الأطراف'
                          : 'Multi-Party Exchange Circles'}
                      </h2>
                    </div>
                    <span className="font-mono-num text-xs font-bold text-sky-800">
                      {bothMatches.matchedCircles.length}
                    </span>
                  </div>

                  {bothMatches.matchedCircles.length === 0 ? (
                    <div className="space-y-2.5">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {isAr
                          ? 'لا توجد دائرة مطابقة تماماً لهذه الكلمات الآن. سجّل بياناتك لتدخل في تشكيل الدوائر الجديدة تلقائياً، أو استعرض الدوائر الحالية.'
                          : 'No circle currently matches these exact keywords. Register your entry to join newly formed circles or browse active ones.'}
                      </p>
                      <button
                        type="button"
                        onClick={onOpenCirclesTab}
                        className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        {isAr ? 'استعراض صفحة الدوائر' : 'Explore Circles Page'}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {bothMatches.matchedCircles.map(({ circle, reasonAr, reasonEn }) => (
                        <div
                          key={circle.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 space-y-2"
                        >
                          <div className="text-[11px] font-semibold text-sky-800">
                            {isAr ? reasonAr : reasonEn}
                          </div>
                          <div className="text-xs font-bold text-slate-950">
                            {isAr ? circle.titleAr : circle.titleEn}
                          </div>
                          <p className="text-[11px] text-slate-600 line-clamp-2">
                            {isAr ? circle.summaryAr : circle.summaryEn}
                          </p>
                          <div className="flex items-center justify-between text-[11px] text-slate-600 pt-1">
                            <span>
                              {circle.participants.length} {isAr ? 'أطراف' : 'parties'} ·{' '}
                              {isAr ? `الضمان ${circle.guaranteeHoldNebu} نبو` : `Guarantee ${circle.guaranteeHoldNebu} Nebu`}
                            </span>
                            <button
                              type="button"
                              onClick={onOpenCirclesTab}
                              className="font-semibold text-[#0B1528] underline underline-offset-2 hover:text-amber-800"
                            >
                              {isAr ? 'فتح الدائرة' : 'Open Circle'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Private AI Search Activation for Both without auto-publishing */}
                <div className="rounded-2xl border border-amber-500/35 bg-[#0B1528] p-4 text-white space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F5D061]">
                      {isAr
                        ? 'تفعيل محرك الذكاء الاصطناعي لاكتشاف التبادل والدوائر'
                        : 'Activate AI Engine for Swap & Circle Discovery'}
                    </span>
                    <button
                      type="button"
                      disabled={activatingPrivateSearch}
                      onClick={() => void handleActivatePrivateSearchHere()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3 py-1.5 text-xs font-extrabold text-[#0B1528] hover:bg-[#F5D061] disabled:opacity-60"
                    >
                      {activatingPrivateSearch ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isAr ? 'تفعيل الذكاء الاصطناعي لهذا الطلب' : 'Activate AI for This Request'}
                      </span>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {isAr
                      ? 'يحلل طرفي «عندي» و«محتاج» منفصلين، يفرق بين التبادل الثنائي المكتمل والطرف المحتمل باتجاه واحد، ويكوّن ترشيحات دوائر جديدة قابلة للتحقق بشكل خاص لحسابك.'
                      : 'Analyzes Have and Need sides separately, distinguishes mutual swaps from one-way leads, and composes verifiable circle proposals privately.'}
                  </p>
                </div>

                {activePrivateSearchRun && (
                  <EngineRunPanel
                    lang={lang}
                    run={activePrivateSearchRun}
                    busyAction={busyControlRunId === activePrivateSearchRun.id}
                    onPause={(id) => void handleControlRun(id, 'pause')}
                    onResume={(id) => void handleControlRun(id, 'resume')}
                    onFinish={(id) => void handleControlRun(id, 'finish')}
                    onEvaluate={(id) => void handleControlRun(id, 'evaluate')}
                    onAskNasihAboutRun={onAskNasih}
                  />
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Owner's Saved Listings & Live AI Engine Monitoring Controls */}
      {myDoorListings.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-amber-700" />
              <h2 className="text-sm sm:text-base font-bold text-slate-950">
                {isAr
                  ? 'تسجيلاتك المحفوظة وحالة محرك الذكاء الاصطناعي'
                  : 'Your Saved Listings & AI Engine Status'}
              </h2>
            </div>
            <span className="font-mono-num text-xs font-bold text-slate-600">
              {myDoorListings.length}
            </span>
          </div>

          <div className="space-y-4">
            {myDoorListings.map((item) => {
              const linkedRun =
                engineRuns.find((r) => r.targetType === 'listing' && r.listingId === item.id) ?? null;
              const isWithdrawn =
                item.availabilityStatus === 'withdrawn' || item.availabilityStatus === 'fulfilled';
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono-num font-bold text-slate-700">{item.id}</span>
                        <span>·</span>
                        <span>v{item.version ?? 1}</span>
                        <span>·</span>
                        <span className={isWithdrawn ? 'font-bold text-rose-700' : 'font-semibold text-emerald-700'}>
                          {isWithdrawn
                            ? isAr
                              ? 'غير متاح (مسحوب)'
                              : 'Unavailable (Withdrawn)'
                            : isAr
                              ? 'متاح'
                              : 'Available'}
                        </span>
                      </div>
                      <h3 className="text-sm font-bold text-slate-950">
                        {isAr ? item.titleAr : item.titleEn}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {editingValueListingId === item.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            value={editingValueDraft}
                            onChange={(e) => setEditingValueDraft(e.target.value)}
                            className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono-num text-xs text-slate-900"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const parsed = editingValueDraft.trim() ? Number(editingValueDraft) : null;
                              const ok = await onUpdateOwnerListing(item.id, {
                                valueNebu: parsed !== null && Number.isFinite(parsed) ? parsed : null,
                              });
                              if (ok) setEditingValueListingId(null);
                            }}
                            className="rounded-md bg-[#0B1528] px-2.5 py-1 text-xs font-bold text-white"
                          >
                            {isAr ? 'حفظ' : 'Save'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingValueListingId(null)}
                            className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600"
                          >
                            {isAr ? 'إلغاء' : 'Cancel'}
                          </button>
                        </div>
                      ) : (
                        !isWithdrawn && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingValueListingId(item.id);
                              setEditingValueDraft(item.valueNebu !== null ? String(item.valueNebu) : '');
                            }}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            {isAr ? 'تعديل القيمة (نبو)' : 'Edit Value'}
                          </button>
                        )
                      )}

                      {!isWithdrawn && (
                        <button
                          type="button"
                          onClick={() => void onWithdrawOwnerListing(item.id)}
                          className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
                        >
                          {isAr ? 'سحب التسجيل' : 'Withdraw'}
                        </button>
                      )}
                    </div>
                  </div>

                  {!linkedRun && !isWithdrawn ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-[#0B1528] px-4 py-3 text-white">
                      <span className="text-xs text-slate-200">
                        {isAr
                          ? 'بتفعيل المحرك، يبدأ اكتشاف الفرص والدوائر المناسبة لهذا التسجيل ومتابعة المستجدات'
                          : 'Activating the engine starts discovering matching opportunities & circles for this listing and tracking updates.'}
                      </span>
                      <button
                        type="button"
                        disabled={activatingEngineId === item.id}
                        onClick={() => void handleActivateForListing(item.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-1.5 text-xs font-extrabold text-[#0B1528] hover:bg-[#F5D061] disabled:opacity-60"
                      >
                        {activatingEngineId === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Cpu className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {isAr ? 'تفعيل محرك الذكاء الاصطناعي' : 'Activate AI Opportunity Engine'}
                        </span>
                      </button>
                    </div>
                  ) : linkedRun ? (
                    <EngineRunPanel
                      lang={lang}
                      run={linkedRun}
                      busyAction={busyControlRunId === linkedRun.id}
                      onPause={(id) => void handleControlRun(id, 'pause')}
                      onResume={(id) => void handleControlRun(id, 'resume')}
                      onFinish={(id) => void handleControlRun(id, 'finish')}
                      onEvaluate={(id) => void handleControlRun(id, 'evaluate')}
                      onAskNasihAboutRun={onAskNasih}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      )}

      <LiveCameraCaptureModal
        isOpen={cameraModalOpen}
        lang={lang}
        onClose={() => setCameraModalOpen(false)}
        onCapture={(dataUrl) => {
          setPhotos((prev) => (prev.length >= 4 ? prev : [...prev, dataUrl].slice(0, 4)));
        }}
      />
    </div>
  );
};
