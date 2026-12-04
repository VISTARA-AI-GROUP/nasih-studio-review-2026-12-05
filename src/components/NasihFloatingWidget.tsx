import React, { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Compass,
  ExternalLink,
  FileDown,
  Globe,
  ImagePlus,
  Loader2,
  MapPin,
  Mic,
  Navigation,
  Play,
  Scale,
  Search,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  AccessTier,
  Lang,
  ListingItem,
  NasihDraft,
  NasihGroundingSource,
  NasihMatchRecommendation,
  NasihMatchStatus,
  NasihMessage,
  NasihPlacesSearchStatus,
  NasihResolvedLocation,
  NasihWebSearchStatus,
  UserRole,
  ValuationRecord,
} from '../types.ts';
import { exportNasihConversationToPdf } from '../utils/exportNasihPdf.ts';
import { LiveCameraCaptureModal } from './LiveCameraCaptureModal.tsx';
import { ValuationResultCard } from './ValuationResultCard.tsx';
import {
  isBrowserSpeechSupported,
  loadBrowserVoices,
  speakWithBrowserSpeech,
  stopBrowserSpeech,
} from '../utils/browserSpeech.ts';
import {
  extractValidatedNasihReply,
  formatNasihHttpErrorMessage,
  getApiSessionToken,
  safeApiFetch,
} from '../utils/apiClient.ts';
import {
  DEFAULT_NASIH_CHAT_TIMEOUT_MS,
  DEFAULT_NASIH_RESEARCH_TIMEOUT_MS,
  resolveNasihTimeoutMs,
  type NasihVoiceRecognitionLang,
} from '../../shared/nasihPolicy.ts';
import { TRANSCRIPTION_CLIENT_TIMEOUT_MS } from '../../shared/transcriptionPolicy.ts';
import { prepareTranscriptionAudio } from '../utils/transcriptionAudio.ts';
import {
  getNasihWelcomeText,
  NASIH_WELCOME_ID,
  normalizeNasihMessagesForLang,
  readNasihRecovery,
  saveNasihRecovery,
  type PendingNasihRequest,
} from '../utils/nasihRecovery.ts';
import { consumeSseBuffer } from '../utils/nasihSse.ts';

interface NasihFloatingWidgetProps {
  lang: Lang;
  role: UserRole;
  accessTier: AccessTier;
  canPublish: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  pendingPrompt: string | null;
  onClearPendingPrompt: () => void;
  onFocusListingOnMap: (item: ListingItem, autoRoute?: boolean) => void;
  onFocusExternalPlaceOnMap?: (source: NasihGroundingSource, autoRoute?: boolean) => void;
  userCoords?: { lat: number; lng: number } | null;
  onPublishDraft: (draft: NasihDraft, userPriceNebu: number | null) => Promise<boolean>;
  onSaveGuestDraft?: (draft: NasihDraft, userPriceNebu: number | null) => void;
  onRequestTierUpgrade: () => void;
  onOpenDiscoverValue?: (initialQuery?: string) => void;
}

const QUICK_PROMPTS_AR = [
  'عندي لابتوب شاشته مكسورة والباقي سليم، ومحتاج طقم سماعات منزلية',
  'محتاج مدرس رياضيات لابنتي قريب من المعادي',
  'ابحث لي عن أقرب الفرص ومراكز وبوتي من المعادي مع المسافات',
  'ما أقرب مراكز صيانة لابتوب موثوقة في المعادي على خرائط جوجل؟',
];

const QUICK_PROMPTS_EN = [
  'My laptop screen is broken but everything else works, and I need home speakers',
  'I need a math tutor for my daughter near Maadi',
  'Find the closest opportunities and Waboti hubs near Maadi with distances',
  'Find reputable laptop repair shops near Maadi on Google Maps',
];

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_COMPRESSED_BASE64_LEN = 2_400_000; // ~1.8 MB decoded, fast on mobile & safe for all proxies
const MAX_NASIH_IMAGES = 4;

interface AttachedNasihImage {
  base64: string;
  mimeType: string;
  previewUrl: string;
}

async function compressImageForNasih(
  file: File,
  maxDim = 1024
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('IMAGE_TOO_LARGE');
  }
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('IMAGE_READ_FAILED'));
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });

  if (!rawDataUrl.startsWith('data:image/')) {
    throw new Error('UNSUPPORTED_IMAGE');
  }

  return await new Promise<{ base64: string; mimeType: string; previewUrl: string }>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          const fallbackBase64 = rawDataUrl.split(',')[1] || '';
          resolve({
            base64: fallbackBase64,
            mimeType: file.type || 'image/jpeg',
            previewUrl: rawDataUrl,
          });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        let compressedUrl = canvas.toDataURL('image/jpeg', 0.8);
        let base64 = compressedUrl.split(',')[1] || '';
        if (base64.length > MAX_COMPRESSED_BASE64_LEN) {
          compressedUrl = canvas.toDataURL('image/jpeg', 0.62);
          base64 = compressedUrl.split(',')[1] || '';
        }
        if (!base64) {
          reject(new Error('IMAGE_ENCODE_FAILED'));
          return;
        }
        resolve({
          base64,
          mimeType: 'image/jpeg',
          previewUrl: compressedUrl,
        });
      } catch {
        reject(new Error('IMAGE_ENCODE_FAILED'));
      }
    };
    img.onerror = () => reject(new Error('UNSUPPORTED_IMAGE'));
    img.src = rawDataUrl;
  });
}

export const NasihFloatingWidget: React.FC<NasihFloatingWidgetProps> = ({
  lang,
  role,
  accessTier,
  canPublish,
  isOpen,
  onOpenChange,
  pendingPrompt,
  onClearPendingPrompt,
  onFocusListingOnMap,
  onFocusExternalPlaceOnMap,
  userCoords: propUserCoords,
  onPublishDraft,
  onSaveGuestDraft,
  onRequestTierUpgrade,
  onOpenDiscoverValue,
}) => {
  const [messages, setMessages] = useState<NasihMessage[]>([
    {
      id: NASIH_WELCOME_ID,
      role: 'nasih',
      text: getNasihWelcomeText(lang),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);

  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [loadingPhase, setLoadingPhase] = useState<string>('');
  const [voiceStagePhase, setVoiceStagePhase] = useState<'transcribing' | 'preparing_reply' | ''>('');
  const [voiceInputLang, setVoiceInputLang] = useState<NasihVoiceRecognitionLang>('auto');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.25 | 1.5>(1);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioBars, setAudioBars] = useState<number[]>([20, 35, 25, 45, 30, 40, 25, 20]);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [playingUserAudioId, setPlayingUserAudioId] = useState<string | null>(null);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [lastFailedRequest, setLastFailedRequest] = useState<(PendingNasihRequest & {
    images?: AttachedNasihImage[];
  }) | null>(null);
  const [lastFailedVoice, setLastFailedVoice] = useState<{
    base64: string;
    mimeType: string;
    audioUrl: string;
    durationSec: number;
    recognitionLang: NasihVoiceRecognitionLang;
  } | null>(null);
  const [recoveryScope, setRecoveryScope] = useState<string | null>(null);
  const [recoveryLoading, setRecoveryLoading] = useState(true);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const pendingRecoveryRef = useRef<PendingNasihRequest | null>(null);
  const [localUserCoords, setLocalUserCoords] = useState<{ lat: number; lng: number } | undefined>(undefined);
  const effectiveUserCoords = propUserCoords || localUserCoords;
  const [locatingGps, setLocatingGps] = useState(false);
  const [attachedImages, setAttachedImages] = useState<AttachedNasihImage[]>([]);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [draftPrices, setDraftPrices] = useState<Record<string, string>>({});
  const [draftEdits, setDraftEdits] = useState<
    Record<string, { title?: string; description?: string }>
  >({});
  const [publishedDraftIds, setPublishedDraftIds] = useState<Record<string, boolean>>({});

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playbackRateRef = useRef<1 | 1.25 | 1.5>(1);
  const primaryTtsCooldownUntilRef = useRef<number>(0);
  const voiceGenerationRef = useRef(0);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const activeBrowserSpeechRef = useRef<{
    msgId: string;
    text: string;
    spokenLang?: Lang;
  } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const recordingSecRef = useRef<number>(0);
  const cancelRecordingRef = useRef<boolean>(false);
  const isDraggingLauncherRef = useRef<boolean>(false);
  const openedAtRef = useRef<number>(0);
  const chunksRef = useRef<BlobPart[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attachedImagesRef = useRef<AttachedNasihImage[]>([]);
  const sendMessageRef = useRef<typeof sendMessage | null>(null);
  const activeRequestAbortRef = useRef<AbortController | null>(null);
  const userCancelledAbortRef = useRef<boolean>(false);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const userCancelledTranscribeRef = useRef<boolean>(false);
  const retryVoiceTranscribeRef = useRef<
    ((params: {
      base64: string;
      mimeType: string;
      audioUrl: string;
      durationSec: number;
      recognitionLang: NasihVoiceRecognitionLang;
    }) => Promise<void>) | null
  >(null);
  const rateLimitCooldownUntilRef = useRef<number>(0);
  const langRef = useRef<Lang>(lang);
  const voiceInputLangRef = useRef<NasihVoiceRecognitionLang>(voiceInputLang);

  attachedImagesRef.current = attachedImages;
  langRef.current = lang;
  voiceInputLangRef.current = voiceInputLang;

  useEffect(() => {
    setMessages((prev) => normalizeNasihMessagesForLang(prev, lang));
  }, [lang]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    const activeLang = langRef.current;
    void safeApiFetch<{ scope: string }>('/api/nasih/context', { signal: controller.signal }, activeLang).then((result) => {
      if (cancelled) return;
      const latestLang = langRef.current;
      const scope = result.data?.scope;
      if (!result.ok || !scope || !/^[a-f0-9]{64}$/.test(scope)) {
        setRecoveryNotice(latestLang === 'ar' ? 'تعذر تفعيل الحفظ المؤقت. احتفظ بنسخة من طلبك قبل تحديث الصفحة.' : 'Temporary recovery is unavailable. Copy your request before refreshing.');
        return;
      }
      const recovered = readNasihRecovery(scope, latestLang);
      if (recovered) {
        if (recovered.messages.length) {
          setMessages(normalizeNasihMessagesForLang(recovered.messages, latestLang));
        }
        setInput(recovered.input);
        pendingRecoveryRef.current = recovered.pending;
        if (recovered.pending) {
          setLastFailedRequest(recovered.pending);
          setErrorBanner(latestLang === 'ar' ? 'استعدنا الطلب السابق. راجعه ثم أعد المحاولة؛ لم يُرسل تلقائياً.' : 'Previous request restored. Review it, then retry; it was not sent automatically.');
        }
      }
      setRecoveryScope(scope);
    }).finally(() => {
      window.clearTimeout(timer);
      if (!cancelled) setRecoveryLoading(false);
    });
    return () => { cancelled = true; controller.abort(); window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (recoveryScope && !saveNasihRecovery(recoveryScope, messages, input, pendingRecoveryRef.current)) {
      setRecoveryNotice(lang === 'ar' ? 'المتصفح منع الحفظ المؤقت. احتفظ بنسخة من طلبك قبل تحديث الصفحة.' : 'Browser storage is unavailable. Copy your request before refreshing.');
    }
  }, [recoveryScope, messages, input, lastFailedRequest, isLoading, lang]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading, isTranscribing]);

  // Preload device speechSynthesis voices, silently check granted GPS permission, and cleanup on unmount
  useEffect(() => {
    void loadBrowserVoices();
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          if (perm.state === 'granted') {
            navigator.geolocation.getCurrentPosition(
              (pos) => setLocalUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
              () => undefined,
              { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
            );
          }
        })
        .catch(() => undefined);
    }
    return () => {
      activeRequestAbortRef.current?.abort();
      cleanupRecorderResources();
      stopAllAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const requestGpsAndRetryLast = (lastUserMessage?: NasihMessage) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setErrorBanner(
        lang === 'ar'
          ? 'تحديد الموقع غير مدعوم في هذا المتصفح. يمكنك كتابة اسم المنطقة مثل المعادي أو 6 أكتوبر.'
          : 'Geolocation is unsupported in this browser. Type an area name like Maadi or 6th of October.'
      );
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setLocalUserCoords(coords);
        setLocatingGps(false);
        if (lastUserMessage) {
          void sendMessageRef.current?.(
            lastUserMessage.text,
            Boolean(lastUserMessage.userAudioUrl),
            undefined,
            { skipAppendUser: true },
            coords
          );
        }
      },
      () => {
        setLocatingGps(false);
        setErrorBanner(
          lang === 'ar'
            ? 'لم يتم السماح بمشاركة الموقع. اكتب اسم منطقتك أو معلمك القريب (مثل دريم 3 أو المعادي) وسأبحث حولك فوراً.'
            : 'Location permission was declined. Please type your neighborhood or landmark (e.g. Dream 3 or Maadi).'
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  };

  // Handle external contextual prompts
  useEffect(() => {
    if (pendingPrompt && isOpen && !recoveryLoading) {
      const promptToSend = pendingPrompt;
      onClearPendingPrompt();
      void sendMessage(promptToSend, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt, isOpen, recoveryLoading]);

  // Reset drag lock when drawer opens/closes and allow Escape key to close Nasih cleanly
  useEffect(() => {
    isDraggingLauncherRef.current = false;
    if (!isOpen) return;
    openedAtRef.current = Date.now();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const handleClose = () => {
    try {
      stopAllAudio();
    } catch {
      // Ignore audio cleanup errors so closing never fails
    }
    try {
      cancelRecording();
    } catch {
      // Ignore recorder cleanup errors so closing never fails
    }
    onOpenChange(false);
  };

  const stopAllAudio = () => {
    voiceGenerationRef.current += 1;
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    setTtsLoadingId(null);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    activeBrowserSpeechRef.current = null;
    stopBrowserSpeech();
    setSpeakingMsgId(null);
    setPlayingUserAudioId(null);
  };

  const cleanupRecorderResources = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  const startBrowserFallbackSpeech = async (
    msgId: string,
    text: string,
    spokenLang?: Lang,
    generation = voiceGenerationRef.current
  ): Promise<boolean> => {
    if (generation !== voiceGenerationRef.current) return false;
    if (!isBrowserSpeechSupported()) {
      setVoiceNotice(
        lang === 'ar'
          ? 'تعذر تشغيل الصوت على هذا الجهاز حالياً.'
          : 'Voice playback is unavailable on this device right now.'
      );
      setSpeakingMsgId(null);
      return false;
    }

    activeBrowserSpeechRef.current = { msgId, text, spokenLang };
    setSpeakingMsgId(msgId);

    const result = await speakWithBrowserSpeech({
      text,
      fallbackLang: spokenLang || lang,
      rate: playbackRateRef.current,
      isCurrent: () => generation === voiceGenerationRef.current,
      onStart: () => {
        if (generation !== voiceGenerationRef.current) return;
        setSpeakingMsgId(msgId);
      },
      onEnd: () => {
        if (generation !== voiceGenerationRef.current) return;
        if (activeBrowserSpeechRef.current?.msgId === msgId) {
          activeBrowserSpeechRef.current = null;
        }
        setSpeakingMsgId((current) => (current === msgId ? null : current));
      },
      onError: () => {
        if (generation !== voiceGenerationRef.current) return;
        if (activeBrowserSpeechRef.current?.msgId === msgId) {
          activeBrowserSpeechRef.current = null;
        }
        setSpeakingMsgId((current) => (current === msgId ? null : current));
        setVoiceNotice(
          lang === 'ar'
            ? 'تعذر تشغيل الصوت حالياً، يمكنك المحاولة مرة أخرى.'
            : 'Unable to play voice right now. Please try again.'
        );
      },
    });

    if (generation !== voiceGenerationRef.current) return false;
    if (result.started) setVoiceNotice(null);
    if (!result.started) {
      activeBrowserSpeechRef.current = null;
      setSpeakingMsgId(null);
      if (result.reason !== 'cancelled') setVoiceNotice(
        result.reason === 'no_voice'
          ? lang === 'ar'
            ? `لا يوجد صوت ${result.langTag.startsWith('ar') ? 'عربي' : 'إنجليزي'} متاح في المتصفح. أضف صوتاً مناسباً من إعدادات الجهاز ثم أعد فتح المتصفح.`
            : `No ${result.langTag.startsWith('ar') ? 'Arabic' : 'English'} voice is available in this browser. Add a matching device voice, then reopen the browser.`
          : lang === 'ar'
            ? 'تعذر بدء النطق. اضغط «استمع لناصح» لتشغيل الرد يدوياً.'
            : 'Speech did not start. Tap Listen to Nasih to play the reply manually.'
      );
      return false;
    }

    return true;
  };

  const applyPlaybackRate = (rate: 1 | 1.25 | 1.5) => {
    setPlaybackRate(rate);
    playbackRateRef.current = rate;
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    } else if (activeBrowserSpeechRef.current) {
      // SpeechSynthesis requires restarting the utterance to apply a new rate immediately
      const active = activeBrowserSpeechRef.current;
      stopAllAudio();
      void startBrowserFallbackSpeech(active.msgId, active.text, active.spokenLang);
    }
  };

  const cyclePlaybackRate = () => {
    const next: 1 | 1.25 | 1.5 =
      playbackRate === 1 ? 1.25 : playbackRate === 1.25 ? 1.5 : 1;
    applyPlaybackRate(next);
  };

  const handleExportPdf = async () => {
    if (isExportingPdf || messages.length === 0) return;
    setErrorBanner(null);
    setIsExportingPdf(true);
    try {
      await exportNasihConversationToPdf(messages, lang);
    } catch (err) {
      setErrorBanner(
        lang === 'ar'
          ? `تعذر حفظ المحادثة كـ PDF: ${(err as Error).message}`
          : `Could not export PDF: ${(err as Error).message}`
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  const playUserClip = async (msgId: string, url: string) => {
    if (playingUserAudioId === msgId) {
      stopAllAudio();
      return;
    }
    stopAllAudio();
    try {
      const audio = new Audio(url);
      audio.playbackRate = playbackRateRef.current;
      audioRef.current = audio;
      setPlayingUserAudioId(msgId);
      audio.onended = () => {
        setPlayingUserAudioId(null);
        audioRef.current = null;
      };
      audio.onerror = () => {
        setPlayingUserAudioId(null);
        audioRef.current = null;
      };
      await audio.play();
    } catch {
      setPlayingUserAudioId(null);
    }
  };

  const playNasihVoice = async (
    msgId: string,
    text: string,
    cachedBase64?: string,
    spokenLang?: Lang
  ) => {
    if (speakingMsgId === msgId) {
      stopAllAudio();
      return;
    }
    stopAllAudio();
    setVoiceNotice(null);
    const generation = voiceGenerationRef.current;
    let fallbackStarted = false;
    const fallback = async () => {
      if (fallbackStarted || generation !== voiceGenerationRef.current) return;
      fallbackStarted = true;
      await startBrowserFallbackSpeech(msgId, text, spokenLang, generation);
    };

    try {
      let base64 = cachedBase64;
      if (!base64) {
        // Allow the provider's bounded voice-generation attempts to finish.
        if (Date.now() < primaryTtsCooldownUntilRef.current) {
          await fallback();
          return;
        }

        setTtsLoadingId(msgId);
        const ttsController = new AbortController();
        ttsAbortRef.current = ttsController;
        const ttsFastTimer = window.setTimeout(() => ttsController.abort(), 20_000);
        const ttsRes = await safeApiFetch<{ audioBase64?: string | null; fallbackToBrowserSpeech?: boolean }>(
          '/api/nasih/tts',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ttsController.signal,
            body: JSON.stringify({ text, lang: spokenLang || lang }),
          },
          spokenLang || lang
        );
        window.clearTimeout(ttsFastTimer);
        if (ttsAbortRef.current === ttsController) ttsAbortRef.current = null;
        if (generation !== voiceGenerationRef.current) return;
        if (!ttsRes.ok || !ttsRes.data?.audioBase64) {
          if (ttsRes.status === 429) primaryTtsCooldownUntilRef.current = Date.now() + 60_000;
          else if (ttsRes.status === 408) primaryTtsCooldownUntilRef.current = Date.now() + 30_000;
          else if (ttsRes.data?.fallbackToBrowserSpeech) primaryTtsCooldownUntilRef.current = Date.now() + 5 * 60_000;
          setTtsLoadingId(null);
          await fallback();
          return;
        }

        base64 = ttsRes.data.audioBase64;
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, audioBase64: base64 } : m))
        );
      }

      const binaryStr = window.atob(base64);
      const bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
      const wavBlob = new Blob([bytes], { type: 'audio/wav' });
      const blobUrl = URL.createObjectURL(wavBlob);

      const audio = new Audio(blobUrl);
      audio.playbackRate = playbackRateRef.current;
      audioRef.current = audio;
      setSpeakingMsgId(msgId);
      audio.onended = () => {
        URL.revokeObjectURL(blobUrl);
        if (generation !== voiceGenerationRef.current) return;
        setSpeakingMsgId(null);
        audioRef.current = null;
      };
      audio.onerror = () => {
        URL.revokeObjectURL(blobUrl);
        if (generation !== voiceGenerationRef.current) return;
        audioRef.current = null;
        void fallback();
      };
      await audio.play();
    } catch {
      if (generation !== voiceGenerationRef.current) return;
      // Use a matching device voice when provider audio is unavailable.
      setTtsLoadingId(null);
      await fallback();
    } finally {
      if (generation === voiceGenerationRef.current) setTtsLoadingId(null);
    }
  };

  const cancelActiveChatRequest = () => {
    if (!activeRequestAbortRef.current) return;
    userCancelledAbortRef.current = true;
    activeRequestAbortRef.current.abort();
  };

  const cancelActiveTranscribeRequest = () => {
    if (!transcribeAbortRef.current) return;
    userCancelledTranscribeRef.current = true;
    transcribeAbortRef.current.abort();
  };

  const sendMessage = async (
    overrideText?: string,
    forceVoiceReply = false,
    voiceMeta?: { audioUrl: string; durationSec: number; detectedLang?: Lang; transcribeMs?: number },
    retryOptions?: {
      skipAppendUser?: boolean;
      retryImages?: AttachedNasihImage[];
      recovery?: PendingNasihRequest;
    },
    overrideCoords?: { lat: number; lng: number }
  ) => {
    const imagesToSend: AttachedNasihImage[] = retryOptions
      ? retryOptions.retryImages ?? []
      : attachedImagesRef.current.length > 0
        ? attachedImagesRef.current
        : attachedImages;
    const trimmed = (overrideText ?? input).trim();
    if (!trimmed && imagesToSend.length === 0) return;
    if (isLoading || activeRequestAbortRef.current) return;
    if (recoveryLoading) return;
    if (retryOptions?.recovery?.hasImages && !retryOptions.retryImages?.length) {
      setInput(trimmed);
      setErrorBanner(lang === 'ar' ? 'تم حفظ النص فقط. أعد إرفاق الصور وأرسل الطلب بعد مراجعته.' : 'Only the text was saved. Reattach the photos and review before sending.');
      return;
    }

    const remainingCooldownMs = rateLimitCooldownUntilRef.current - Date.now();
    if (remainingCooldownMs > 0) {
      const waitSec = Math.max(1, Math.ceil(remainingCooldownMs / 1000));
      setErrorBanner(
        lang === 'ar'
          ? `يرجى الانتظار ${waitSec} ثانية قبل إعادة المحاولة احتراماً لحد الخدمة.`
          : `Please wait ${waitSec}s before retrying to respect the service rate limit.`
      );
      return;
    }

    setErrorBanner(null);
    setLastFailedRequest(null);
    setLastFailedVoice(null);

    const coordsToSend = overrideCoords || effectiveUserCoords;

    const messageText =
      trimmed ||
      (lang === 'ar'
        ? imagesToSend.length > 1
          ? `أرسلت ${imagesToSend.length} صور لنفس الحاجة لفحص التفاصيل والبحث عن قيمتها وخياراتها.`
          : 'أرسلت صورة لفحص التفاصيل والبحث عن قيمتها الممكنة وخياراتها.'
        : imagesToSend.length > 1
          ? `Sent ${imagesToSend.length} photos of the same item to inspect details and research possible value and options.`
          : 'Sent a photo to inspect details and research its possible value and options.');

    // If the user retried a failed voice/restored message whose text was kept in the composer input, clear it now.
    if (retryOptions?.skipAppendUser && input.trim() === messageText) {
      setInput('');
    }

    let historyMessages = messages;
    if (retryOptions?.skipAppendUser) {
      // A retry/GPS update replaces the current request's context, rather than
      // sending the same question again inside history alongside a partial reply.
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user' && messages[i].text === messageText) {
          historyMessages = messages.slice(0, i);
          break;
        }
      }
    }
    const historyPayload = historyMessages.slice(-8).map((m) => ({ role: m.role, text: m.text }));

    let recoveryMessages = messages;
    if (!retryOptions?.skipAppendUser) {
      const userMsg: NasihMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: messageText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        imagePreview: imagesToSend[0]?.previewUrl,
        imagePreviews: imagesToSend.length > 0 ? imagesToSend.map((img) => img.previewUrl) : undefined,
        userAudioUrl: voiceMeta?.audioUrl,
        voiceDurationSec: voiceMeta?.durationSec,
      };
      setMessages((prev) => [...prev, userMsg]);
      recoveryMessages = [...messages, userMsg];
      if (!overrideText) setInput('');
      setAttachedImages([]);
    }

    setVoiceStagePhase(voiceMeta ? 'preparing_reply' : '');
    setLoadingPhase(
      voiceMeta
        ? lang === 'ar'
          ? 'المرحلة 2/2: تم تحويل الصوت إلى نص — جارٍ إعداد الرد...'
          : 'Step 2/2: Speech transcribed — preparing reply...'
        : imagesToSend.length > 0
          ? lang === 'ar'
            ? 'ناصح يحلل الصور المرفقة ويجهز ردك...'
            : 'Nasih is analyzing attached photos...'
          : lang === 'ar'
            ? 'ناصح يجهز الإجابة والبحث المحلي...'
            : 'Nasih is searching and preparing your reply...'
    );
    setIsLoading(true);

    const makeFreshRequestId = () =>
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `req_${crypto.randomUUID()}`
        : `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    let requestId = retryOptions?.recovery?.requestId || makeFreshRequestId();
    let requestBodyPayload = retryOptions?.recovery?.body;

    if (requestBodyPayload) {
      try {
        const parsedRecoveredBody = JSON.parse(requestBodyPayload) as Record<string, unknown>;
        if (parsedRecoveredBody && parsedRecoveredBody.lang !== lang) {
          requestId = makeFreshRequestId();
          parsedRecoveredBody.lang = lang;
          parsedRecoveredBody.requestId = requestId;
          requestBodyPayload = JSON.stringify(parsedRecoveredBody);
        }
      } catch {
        requestBodyPayload = undefined;
      }
    }

    if (!requestBodyPayload) {
      requestBodyPayload = JSON.stringify({
        requestId,
        message: messageText,
        history: historyPayload,
        lang,
        userLatLng: coordsToSend,
        imageBase64: imagesToSend[0]?.base64,
        imageMimeType: imagesToSend[0]?.mimeType,
        images:
          imagesToSend.length > 0
            ? imagesToSend.map(({ base64, mimeType }) => ({ base64, mimeType }))
            : undefined,
      });
    }

    const nasihMsgId = retryOptions?.recovery?.assistantId || `n-${crypto.randomUUID()}`;
    const pendingRequest: PendingNasihRequest = {
      text: messageText, forceVoiceReply, detectedLang: voiceMeta?.detectedLang,
      requestId, body: requestBodyPayload, assistantId: nasihMsgId, hasImages: imagesToSend.length > 0,
    };
    pendingRecoveryRef.current = pendingRequest;
    if (recoveryScope) saveNasihRecovery(recoveryScope, recoveryMessages, overrideText ? input : '', pendingRequest);
    // Retrying replaces the partial assistant reply, while retaining one user question.
    if (retryOptions?.recovery) setMessages((prev) => prev.filter((m) => m.id !== nasihMsgId));

    const wantsExtendedResearch =
      imagesToSend.length > 0 ||
      /(بحث|اسعار|أسعار|سعر|قارن|قيمة|خريطة|اقرب|أقرب|ورش|search|price|market|compare|map|near|repair)/i.test(
        messageText
      );
    const chatTimeoutMs = resolveNasihTimeoutMs(
      (import.meta as { env?: Record<string, unknown> }).env?.VITE_NASIH_CHAT_TIMEOUT_MS,
      wantsExtendedResearch ? DEFAULT_NASIH_RESEARCH_TIMEOUT_MS : DEFAULT_NASIH_CHAT_TIMEOUT_MS,
      10_000,
      120_000
    );

    const abortController = new AbortController();
    userCancelledAbortRef.current = false;
    activeRequestAbortRef.current = abortController;
    const timeoutId = window.setTimeout(() => abortController.abort(), chatTimeoutMs);
    let streamMessageCreated = false;
    let streamCompleted = false;
    let streamOpened = false;
    let streamHasMeaningfulDelta = false;
    let shouldAllowChatFallback = false;

    const upsertStreamMsg = (updater: (prevMsg: NasihMessage) => NasihMessage) => {
      setMessages((prev) => {
        const exists = prev.some((m) => m.id === nasihMsgId);
        if (!exists) {
          const base: NasihMessage = {
            id: nasihMsgId,
            role: 'nasih',
            text: '',
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            isStreaming: true,
          };
          return [...prev, updater(base)];
        }
        return prev.map((m) => (m.id === nasihMsgId ? updater(m) : m));
      });
      streamMessageCreated = true;
    };

    try {
      const headers = new Headers({
        'Content-Type': 'application/json',
        'X-Requested-With': 'HagatiClient',
        'X-Nasih-Request-Id': requestId,
      });
      const tok = getApiSessionToken();
      if (tok) headers.set('Authorization', `Bearer ${tok}`);

      const streamRes = await fetch('/api/nasih/chat/stream', {
        method: 'POST',
        headers,
        signal: abortController.signal,
        credentials: 'include',
        body: requestBodyPayload,
      });

      const ct = (streamRes.headers.get('content-type') || '').toLowerCase();
      if (streamRes.ok && ct.includes('text/event-stream') && streamRes.body) {
        streamOpened = true;
        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const processEvents = (events: Array<{ event: string; data: unknown }>) => {
          for (const item of events) {
            const evName = item.event;
            const parsed = (item.data ?? {}) as any;

            if (evName === 'meta') {
              upsertStreamMsg((m) => ({
                ...m,
                isEmergency: Boolean(parsed.isEmergency),
                safetyBanner: typeof parsed.safetyBanner === 'string' ? parsed.safetyBanner : undefined,
                matchedListings: parsed.matchedListings,
                recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : undefined,
                matchStatus: parsed.matchStatus,
                isStreaming: true,
              }));
            } else if (evName === 'places') {
              upsertStreamMsg((m) => ({
                ...m,
                placesStatus: parsed.placesStatus as NasihPlacesSearchStatus,
                resolvedLocation: parsed.resolvedLocation as NasihResolvedLocation,
                clarificationNeeded: Boolean(parsed.clarificationNeeded),
                mapsSources: Array.isArray(parsed.mapsSources) ? parsed.mapsSources : undefined,
              }));
            } else if (evName === 'delta' && typeof parsed.textChunk === 'string') {
              if (parsed.textChunk.trim().length > 0) {
                streamHasMeaningfulDelta = true;
              }
              upsertStreamMsg((m) => ({
                ...m,
                text: `${m.text}${parsed.textChunk}`,
                isStreaming: true,
              }));
            } else if (evName === 'done') {
              streamCompleted = true;
              pendingRecoveryRef.current = null;
              const responseDrafts: NasihDraft[] | undefined =
                Array.isArray(parsed.drafts) && parsed.drafts.length > 0
                  ? parsed.drafts
                  : parsed.draft
                    ? [parsed.draft]
                    : undefined;
              const mergedTimings =
                typeof voiceMeta?.transcribeMs === 'number'
                  ? { ...(parsed.timings || {}), transcribeMs: voiceMeta.transcribeMs }
                  : parsed.timings;
              upsertStreamMsg((m) => ({
                ...m,
                text: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply : m.text,
                isStreaming: false,
                isPartial: false,
                isEmergency: Boolean(parsed.isEmergency),
                safetyBanner: parsed.safetyBanner,
                matchedListings: parsed.matchedListings,
                recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : undefined,
                matchStatus: parsed.matchStatus,
                mapsSources: parsed.mapsSources,
                placesStatus: parsed.placesStatus,
                resolvedLocation: parsed.resolvedLocation,
                clarificationNeeded: Boolean(parsed.clarificationNeeded),
                webSources:
                  Array.isArray(parsed.webSources) && parsed.webSources.length > 0
                    ? parsed.webSources
                    : undefined,
                webSearchQueries:
                  Array.isArray(parsed.webSearchQueries) && parsed.webSearchQueries.length > 0
                    ? parsed.webSearchQueries
                    : undefined,
                webSearchStatus: parsed.webSearchStatus,
                providerUsed: parsed.providerUsed,
                modelUsed: parsed.modelUsed,
                draft: responseDrafts?.[0],
                drafts: responseDrafts,
                toolsUsed:
                  Array.isArray(parsed.toolsUsed) && parsed.toolsUsed.length > 0
                    ? parsed.toolsUsed
                    : undefined,
                timings: mergedTimings,
              }));

              const spokenText =
                typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply : '';
              if ((autoSpeak || forceVoiceReply) && spokenText) {
                void playNasihVoice(nasihMsgId, spokenText, undefined, lang);
              }
            } else if (evName === 'error') {
              const retrySec = Number(parsed.retryAfterSec);
              if (Number.isFinite(retrySec) && retrySec > 0) {
                rateLimitCooldownUntilRef.current =
                  Date.now() + Math.min(3600, Math.ceil(retrySec)) * 1000;
              }
              const errStatus = Number(parsed.status) || 0;
              const errCode = typeof parsed.code === 'string' ? parsed.code : null;
              const errText =
                typeof parsed.error === 'string'
                  ? parsed.error
                  : lang === 'ar'
                    ? 'تعذر إتمام البث المباشر للرد. يرجى الضغط على «إعادة المحاولة».'
                    : 'Stream error while preparing the reply. Please tap Retry.';
              throw new Error(formatNasihHttpErrorMessage(errStatus, lang, errText, errCode));
            }
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            const tail = decoder.decode();
            const flushed = consumeSseBuffer(buffer, tail, true);
            buffer = flushed.remainingBuffer;
            processEvents(flushed.events);
            break;
          }
          const chunkText = decoder.decode(value, { stream: true });
          const consumed = consumeSseBuffer(buffer, chunkText, false);
          buffer = consumed.remainingBuffer;
          processEvents(consumed.events);
        }

        if (!streamCompleted && !abortController.signal.aborted) {
          throw new Error(
            streamHasMeaningfulDelta
              ? lang === 'ar'
                ? 'انقطع البث المباشر بعد وصول جزء من الرد. تم الإبقاء على النص المستلم دون تكرار الطلب.'
                : 'Live stream disconnected mid-reply. The partial reply was preserved without re-sending.'
              : lang === 'ar'
                ? 'انقطع البث المباشر قبل اكتمال الرد. يرجى الضغط على «إعادة المحاولة».'
                : 'Live stream disconnected before completion. Please tap Retry.'
          );
        }
      } else if (
        streamRes.status === 405 ||
        streamRes.status === 501 ||
        (streamRes.ok && !ct.includes('text/event-stream'))
      ) {
        // Transport capability fallback ONLY before any stream opened (and keeps identical requestId)
        shouldAllowChatFallback = !abortController.signal.aborted;
      } else {
        const retryHeader = streamRes.headers.get('Retry-After');
        const rawErrText = await streamRes.text().catch(() => '');
        let errJson: { error?: string; retryAfterSec?: number; code?: string } = {};
        try {
          const parsedErr = rawErrText.trim() ? JSON.parse(rawErrText) : null;
          if (parsedErr && typeof parsedErr === 'object') {
            errJson = parsedErr as typeof errJson;
          }
        } catch {
          // Proxy may return HTML/text on 502/504/404; fall back to status mapping below.
        }
        if (streamRes.status === 404 && errJson.code !== 'PROVIDER_NOT_FOUND') {
          shouldAllowChatFallback = !abortController.signal.aborted;
        } else {
          const retrySec =
            Number(errJson.retryAfterSec) || (retryHeader ? Number(retryHeader) : 0);
          if (streamRes.status === 429 && Number.isFinite(retrySec) && retrySec > 0) {
            rateLimitCooldownUntilRef.current =
              Date.now() + Math.min(3600, Math.ceil(retrySec)) * 1000;
          }
          if (streamRes.status === 409 && errJson.code === 'DUPLICATE_REQUEST_COMPLETED') {
            // The identical POST retrieves a completed receipt without another model call.
            shouldAllowChatFallback = true;
          } else {
            throw new Error(
              formatNasihHttpErrorMessage(streamRes.status, lang, errJson.error, errJson.code)
            );
          }
        }
      }

      if (!streamCompleted && shouldAllowChatFallback && !streamOpened && !abortController.signal.aborted) {
        const chatRes = await safeApiFetch<{
          reply?: string;
          matchedListings?: ListingItem[];
          recommendations?: NasihMatchRecommendation[];
          matchStatus?: NasihMatchStatus;
          mapsSources?: NasihMessage['mapsSources'];
          placesStatus?: NasihPlacesSearchStatus;
          resolvedLocation?: NasihResolvedLocation;
          clarificationNeeded?: boolean;
          isEmergency?: boolean;
          safetyBanner?: string;
          webSources?: NasihMessage['webSources'];
          webSearchQueries?: string[];
          webSearchStatus?: NasihWebSearchStatus;
          providerUsed?: 'khabeer' | 'gemini';
          modelUsed?: string;
          draft?: NasihDraft;
          drafts?: NasihDraft[];
          toolsUsed?: string[];
          timings?: NasihMessage['timings'];
          deduplicated?: boolean;
        }>(
          '/api/nasih/chat',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Nasih-Request-Id': requestId,
            },
            signal: abortController.signal,
            body: requestBodyPayload,
          },
          lang
        );
        const validated = extractValidatedNasihReply(chatRes, lang);
        if (!validated.ok) {
          throw new Error(validated.error);
        }
        const { data, replyText } = validated;
        pendingRecoveryRef.current = null;
        if (data.deduplicated) setRecoveryNotice(lang === 'ar'
          ? 'استعدنا الرد السابق دون طلب ذكاء اصطناعي جديد. أعد البحث إذا كنت تحتاج معلومات محدثة.'
          : 'Previous reply recovered without a new AI request. Search again if you need updated information.');

        const responseDrafts: NasihDraft[] | undefined =
          Array.isArray(data.drafts) && data.drafts.length > 0
            ? data.drafts
            : data.draft
              ? [data.draft]
              : undefined;
        const mergedTimings =
          typeof voiceMeta?.transcribeMs === 'number'
            ? { ...(data.timings || {}), transcribeMs: voiceMeta.transcribeMs }
            : data.timings;
        const nasihMsg: NasihMessage = {
          id: nasihMsgId,
          role: 'nasih',
          text: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          isEmergency: Boolean(data.isEmergency),
          safetyBanner: data.safetyBanner,
          matchedListings: data.matchedListings,
          recommendations: Array.isArray(data.recommendations) ? data.recommendations : undefined,
          matchStatus: data.matchStatus,
          mapsSources: data.mapsSources,
          placesStatus: data.placesStatus,
          resolvedLocation: data.resolvedLocation,
          clarificationNeeded: Boolean(data.clarificationNeeded),
          webSources: Array.isArray(data.webSources) && data.webSources.length > 0 ? data.webSources : undefined,
          webSearchQueries:
            Array.isArray(data.webSearchQueries) && data.webSearchQueries.length > 0
              ? data.webSearchQueries
              : undefined,
          webSearchStatus: data.webSearchStatus,
          providerUsed: data.providerUsed,
          modelUsed: data.modelUsed,
          draft: responseDrafts?.[0],
          drafts: responseDrafts,
          toolsUsed:
            Array.isArray(data.toolsUsed) && data.toolsUsed.length > 0 ? data.toolsUsed : undefined,
          timings: mergedTimings,
        };
        setMessages((prev) => [...prev, nasihMsg]);

        if (autoSpeak || forceVoiceReply) {
          void playNasihVoice(nasihMsgId, nasihMsg.text, undefined, lang);
        }
      }
    } catch (err) {
      if (streamCompleted) return;
      const wasUserCancelled = userCancelledAbortRef.current;
      const wasAborted = abortController.signal.aborted;

      if (streamMessageCreated && !streamCompleted) {
        if (streamHasMeaningfulDelta) {
          setMessages((prev) =>
            prev.map((m) => (m.id === nasihMsgId ? { ...m, isStreaming: false, isPartial: true } : m))
          );
        } else {
          setMessages((prev) => prev.filter((m) => m.id !== nasihMsgId));
        }
      }

      // If voice transcription extracted text before the reply step failed, preserve it in input too.
      if (voiceMeta && messageText && !input.trim()) {
        setInput(messageText);
      }

      if (wasUserCancelled) {
        setErrorBanner(
          streamHasMeaningfulDelta
            ? lang === 'ar'
              ? 'تم إيقاف البث مع الإبقاء على الجزء المستلم.'
              : 'Stopped response while keeping the partial reply.'
            : lang === 'ar'
              ? 'تم إيقاف الطلب بناءً على طلبك.'
              : 'Request cancelled.'
        );
      } else {
        setLastFailedRequest({
          ...pendingRequest,
          images: imagesToSend,
        });
        const errMsg = wasAborted
          ? lang === 'ar'
            ? 'انتهت مهلة انتظار الرد وتم إيقاف الطلب. يرجى الضغط على «إعادة المحاولة».'
            : 'The reply timed out and the request was cancelled. Please tap Retry.'
          : ((err as Error)?.message || '').trim();
        setErrorBanner(
          errMsg ||
            (lang === 'ar'
              ? 'تعذر التواصل مع ناصح مؤقتاً. يرجى الضغط على «إعادة المحاولة».'
              : 'Could not reach Nasih right now. Please tap Retry.')
        );
      }
    } finally {
      window.clearTimeout(timeoutId);
      if (activeRequestAbortRef.current === abortController) {
        activeRequestAbortRef.current = null;
      }
      userCancelledAbortRef.current = false;
      setIsLoading(false);
      setLoadingPhase('');
      setVoiceStagePhase('');
    }
  };
  sendMessageRef.current = sendMessage;

  const startRecording = async () => {
    setErrorBanner(null);
    stopAllAudio();
    cancelRecordingRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredMime =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
              ? 'audio/mp4'
              : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
                ? 'audio/ogg;codecs=opus'
                : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      const activeMime = recorder.mimeType || preferredMime || 'audio/webm';
      chunksRef.current = [];
      recordingSecRef.current = 0;
      setRecordingSeconds(0);

      // Live Web Audio API waveform meter
      try {
        const AudioContextCtor =
          window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioContextCtor();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 32;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const updateBars = () => {
          analyser.getByteFrequencyData(dataArray);
          const nextBars = Array.from({ length: 8 }, (_, idx) => {
            const val = dataArray[idx % dataArray.length] || 0;
            return Math.max(18, Math.min(100, Math.round((val / 255) * 100)));
          });
          setAudioBars(nextBars);
          rafRef.current = window.requestAnimationFrame(updateBars);
        };
        rafRef.current = window.requestAnimationFrame(updateBars);
      } catch {
        // Waveform visualization is optional; continue recording reliably
      }

      timerRef.current = window.setInterval(() => {
        recordingSecRef.current += 1;
        setRecordingSeconds(recordingSecRef.current);
        // Auto-stop safely at 55 seconds to stay within payload limits
        if (recordingSecRef.current >= 55 && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
          setIsRecording(false);
        }
      }, 1000);

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      const transcribeAndSendAudio = async (params: {
        base64: string;
        mimeType: string;
        audioUrl: string;
        durationSec: number;
        recognitionLang: NasihVoiceRecognitionLang;
      }) => {
        const activeUiLang = langRef.current;
        const remainingCooldownMs = rateLimitCooldownUntilRef.current - Date.now();
        if (remainingCooldownMs > 0) {
          const waitSec = Math.max(1, Math.ceil(remainingCooldownMs / 1000));
          setLastFailedVoice(params);
          setErrorBanner(
            activeUiLang === 'ar'
              ? `يرجى الانتظار ${waitSec} ثانية قبل إعادة المحاولة احتراماً لحد الخدمة.`
              : `Please wait ${waitSec}s before retrying to respect the service rate limit.`
          );
          return;
        }

        setErrorBanner(null);
        setLastFailedVoice(null);
        setVoiceStagePhase('transcribing');
        setIsTranscribing(true);

        const voiceReqId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `voc_${crypto.randomUUID()}`
            : `voc_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        const transcribeAbort = new AbortController();
        userCancelledTranscribeRef.current = false;
        transcribeAbortRef.current = transcribeAbort;
        const transcribeTimer = window.setTimeout(() => transcribeAbort.abort(), TRANSCRIPTION_CLIENT_TIMEOUT_MS);

        try {
          let transcribeRes: Awaited<
            ReturnType<
              typeof safeApiFetch<{
                transcript?: string;
                detectedLang?: Lang;
                transcribeMs?: number;
                retryAfterSec?: number;
              }>
            >
          >;
          try {
            transcribeRes = await safeApiFetch<{
              transcript?: string;
              detectedLang?: Lang;
              transcribeMs?: number;
              retryAfterSec?: number;
            }>(
              '/api/nasih/transcribe',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Nasih-Request-Id': voiceReqId,
                },
                signal: transcribeAbort.signal,
                body: JSON.stringify({
                  requestId: voiceReqId,
                  audioBase64: params.base64,
                  mimeType: params.mimeType,
                  lang: activeUiLang,
                  recognitionLang: params.recognitionLang,
                }),
              },
              activeUiLang
            );
          } finally {
            window.clearTimeout(transcribeTimer);
            if (transcribeAbortRef.current === transcribeAbort) {
              transcribeAbortRef.current = null;
            }
          }

          if (!transcribeRes.ok || !transcribeRes.data) {
            if (userCancelledTranscribeRef.current) {
              setErrorBanner(
                activeUiLang === 'ar'
                  ? 'تم إيقاف تحويل الصوت إلى نص بناءً على طلبك.'
                  : 'Voice transcription cancelled.'
              );
              return;
            }
            const retrySec = Number(transcribeRes.data?.retryAfterSec);
            if (transcribeRes.status === 429 && Number.isFinite(retrySec) && retrySec > 0) {
              rateLimitCooldownUntilRef.current =
                Date.now() + Math.min(3600, Math.ceil(retrySec)) * 1000;
            }
            setLastFailedVoice(params);
            if (transcribeAbort.signal.aborted || transcribeRes.status === 408 || transcribeRes.status === 504) {
              throw new Error(
                activeUiLang === 'ar'
                  ? 'انتهت مهلة تحويل الصوت إلى نص. جرب الضغط على «إعادة المحاولة» أو إرسال تسجيل أقصر.'
                  : 'Voice transcription timed out. Please tap Retry or try a shorter recording.'
              );
            }
            throw new Error(
              transcribeRes.error ||
                (activeUiLang === 'ar'
                  ? 'تعذر تحويل الصوت إلى نص. يرجى الضغط على «إعادة المحاولة».'
                  : 'Voice transcription failed. Please tap Retry.')
            );
          }

          const transcript = String(transcribeRes.data.transcript || '').trim();
          const detectedLang: Lang = transcribeRes.data.detectedLang === 'en' ? 'en' : 'ar';

          if (!transcript) {
            setErrorBanner(
              activeUiLang === 'ar'
                ? 'لم أسمع كلاماً واضحاً في التسجيل، جرب التحدث قرب الميكروفون.'
                : 'No clear speech was detected — please try speaking closer to the microphone.'
            );
            return;
          }

          setIsTranscribing(false);
          const activeSendMessage = sendMessageRef.current ?? sendMessage;
          await activeSendMessage(transcript, true, {
            audioUrl: params.audioUrl,
            durationSec: params.durationSec,
            detectedLang,
            transcribeMs:
              typeof transcribeRes.data.transcribeMs === 'number'
                ? transcribeRes.data.transcribeMs
                : undefined,
          });
        } catch (err) {
          const latestUiLang = langRef.current;
          if (userCancelledTranscribeRef.current) {
            setErrorBanner(
              latestUiLang === 'ar'
                ? 'تم إيقاف تحويل الصوت إلى نص بناءً على طلبك.'
                : 'Voice transcription cancelled.'
            );
          } else {
            const rawMsg = ((err as Error)?.message || '').trim();
            setErrorBanner(
              rawMsg ||
                (latestUiLang === 'ar'
                  ? 'تعذر معالجة الرسالة الصوتية. يرجى الضغط على «إعادة المحاولة».'
                  : 'Could not process voice message. Please tap Retry.')
            );
          }
        } finally {
          userCancelledTranscribeRef.current = false;
          setIsTranscribing(false);
          setVoiceStagePhase((prev) => (prev === 'transcribing' ? '' : prev));
        }
      };
      retryVoiceTranscribeRef.current = transcribeAndSendAudio;

      recorder.onstop = async () => {
        const durationSec = Math.max(1, recordingSecRef.current);
        cleanupRecorderResources();

        if (cancelRecordingRef.current) {
          chunksRef.current = [];
          return;
        }

        const cleanMime = activeMime.split(';')[0] || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: cleanMime });
        chunksRef.current = [];
        if (blob.size < 400) {
          setErrorBanner(
            lang === 'ar'
              ? 'التسجيل الصوتي قصير جداً، حاول التحدث لثانيتين على الأقل.'
              : 'Voice recording was too short — please speak for at least a couple of seconds.'
          );
          return;
        }

        const localAudioUrl = URL.createObjectURL(blob);
        setVoiceStagePhase('transcribing');
        setIsTranscribing(true);
        try {
          const transcriptionAudio = await prepareTranscriptionAudio(blob);
          const base64: string = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const str = String(reader.result || '');
              resolve(str.split(',')[1] || '');
            };
            reader.onerror = reject;
            reader.readAsDataURL(transcriptionAudio);
          });

          await transcribeAndSendAudio({
            base64,
            mimeType: transcriptionAudio.type,
            audioUrl: localAudioUrl,
            durationSec,
            recognitionLang: voiceInputLangRef.current,
          });
        } catch (err) {
          const activeUiLang = langRef.current;
          setIsTranscribing(false);
          setVoiceStagePhase((prev) => (prev === 'transcribing' ? '' : prev));
          setErrorBanner(
            activeUiLang === 'ar'
              ? `تعذر تجهيز المقطع الصوتي: ${(err as Error).message}`
              : `Could not prepare audio recording: ${(err as Error).message}`
          );
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
    } catch {
      cleanupRecorderResources();
      setErrorBanner(
        lang === 'ar'
          ? 'يرجى السماح بصلاحية الميكروفون للتحدث صوتياً مع ناصح.'
          : 'Please allow microphone access to send voice messages to Nasih.'
      );
    }
  };

  const finishRecordingAndSend = () => {
    cancelRecordingRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const cancelRecording = () => {
    cancelRecordingRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleShareLocationWithNasih = () => {
    if (!('geolocation' in navigator)) {
      setErrorBanner(
        lang === 'ar'
          ? 'تحديد الموقع غير مدعوم في هذا المتصفح. اكتب اسم منطقتك وسأساعدك فوراً.'
          : 'Geolocation is unsupported in this browser. Type your area name to search nearby.'
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setLocalUserCoords(coords);
        void sendMessage(
          lang === 'ar'
            ? `شاركت موقعي الحالي (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}). اعرض لي أقرب الفرص ومراكز وبوتي مع المسافات بالكيلومتر.`
            : `I shared my current location (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}). Show me the nearest opportunities and Waboti hubs with distances in km.`,
          false,
          undefined,
          undefined,
          coords
        );
      },
      () => {
        setErrorBanner(
          lang === 'ar'
            ? 'لم يتم السماح بمشاركة الموقع. اكتب اسم المنطقة أو المعلم القريب بدلاً من ذلك.'
            : 'Location permission declined. Type your neighborhood or landmark instead.'
        );
      },
      { timeout: 5000 }
    );
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setErrorBanner(null);

    const remainingSlots = Math.max(0, MAX_NASIH_IMAGES - attachedImagesRef.current.length);
    if (remainingSlots === 0) {
      setErrorBanner(
        lang === 'ar'
          ? `يمكن إرفاق حتى ${MAX_NASIH_IMAGES} صور في الرسالة الواحدة.`
          : `You can attach up to ${MAX_NASIH_IMAGES} photos per message.`
      );
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    const compressedList: AttachedNasihImage[] = [];
    for (const file of toProcess) {
      try {
        const compressed = await compressImageForNasih(file, 1024);
        compressedList.push(compressed);
      } catch (err) {
        const code = (err as Error)?.message || '';
        if (code === 'IMAGE_TOO_LARGE') {
          setErrorBanner(
            lang === 'ar'
              ? 'حجم الصورة كبير جداً (أكثر من 20 ميجابايت). يرجى اختيار صورة أصغر.'
              : 'Image file is too large (over 20 MB). Please pick a smaller photo.'
          );
        } else {
          setErrorBanner(
            lang === 'ar'
              ? 'تعذر قراءة هذه الصورة. يرجى اختيار صورة بصيغة JPG أو PNG أو WebP.'
              : 'Could not read this image. Please choose a JPG, PNG, or WebP photo.'
          );
        }
      }
    }

    if (compressedList.length > 0) {
      setAttachedImages((prev) => [...prev, ...compressedList].slice(0, MAX_NASIH_IMAGES));
    }
  };

  const handlePublishDraftClick = async (draftKey: string, draft: NasihDraft) => {
    const rawPrice = draftPrices[draftKey];
    const parsedPrice =
      rawPrice !== undefined && rawPrice.trim() !== ''
        ? Number(rawPrice)
        : draft.valueNebu;

    const edits = draftEdits[draftKey];
    const editedTitle = edits?.title?.trim();
    const editedDesc = edits?.description?.trim();
    const finalDraft: NasihDraft = {
      ...draft,
      titleAr: editedTitle ? (lang === 'ar' ? editedTitle : draft.titleAr) : draft.titleAr,
      titleEn: editedTitle ? (lang === 'en' ? editedTitle : draft.titleEn) : draft.titleEn,
      descriptionAr: editedDesc ? (lang === 'ar' ? editedDesc : draft.descriptionAr) : draft.descriptionAr,
      descriptionEn: editedDesc ? (lang === 'en' ? editedDesc : draft.descriptionEn) : draft.descriptionEn,
    };

    if (!canPublish) {
      if (accessTier === 'guest' && onSaveGuestDraft) {
        onSaveGuestDraft(
          finalDraft,
          parsedPrice !== null && !Number.isNaN(parsedPrice) ? parsedPrice : null
        );
        setPublishedDraftIds((prev) => ({ ...prev, [draftKey]: true }));
        return;
      }
      onRequestTierUpgrade();
      return;
    }

    const ok = await onPublishDraft(
      finalDraft,
      parsedPrice !== null && !Number.isNaN(parsedPrice) ? parsedPrice : null
    );
    if (ok) {
      setPublishedDraftIds((prev) => ({ ...prev, [draftKey]: true }));
    }
  };

  const handlePublishAllDraftsClick = async (msgId: string, drafts: NasihDraft[]) => {
    if (!canPublish && accessTier !== 'guest') {
      onRequestTierUpgrade();
      return;
    }
    for (let idx = 0; idx < drafts.length; idx++) {
      const draftKey = `${msgId}-draft-${idx}`;
      if (publishedDraftIds[draftKey]) continue;
      await handlePublishDraftClick(draftKey, drafts[idx]);
    }
  };

  const handleDiscoverValueInChat = async (overrideQuery?: string, purposeOverride?: 'have' | 'need') => {
    const contextText =
      overrideQuery?.trim() ||
      input.trim() ||
      [...messages]
        .reverse()
        .find((m) => m.role === 'user' && m.text.trim().length >= 4)
        ?.text.trim() ||
      '';

    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (!contextText) {
      setMessages((prev) => [
        ...prev,
        {
          id: `nasih-val-ask-${Date.now()}`,
          role: 'nasih',
          text:
            lang === 'ar'
              ? 'اكتب اسم السلعة أو الخدمة ومواصفاتها وحالتها (جديد أم مستعمل) في الخانة بالأسفل ثم اضغط «اكتشف القيمة» لأبحث لك في مقارنات السوق الموثّقة.'
              : 'Type the item or service name, specs, and condition (new or used) below, then click "Discover Value" to check verified market comparables.',
          timestamp: nowTime,
        },
      ]);
      return;
    }

    const inferredPurpose: 'have' | 'need' =
      purposeOverride ??
      (/(محتاج|عايز اشتري|أبحث عن|need|looking for|want)/i.test(contextText) ? 'need' : 'have');

    const userMsg: NasihMessage = {
      id: `u-val-${Date.now()}`,
      role: 'user',
      text:
        lang === 'ar'
          ? `اكتشف القيمة: ${contextText}`
          : `Discover Value: ${contextText}`,
      timestamp: nowTime,
    };
    setMessages((prev) => [...prev, userMsg]);
    if (!overrideQuery && input.trim()) setInput('');
    setIsLoading(true);
    setErrorBanner(null);

    try {
      const res = await safeApiFetch<{ valuation?: ValuationRecord }>(
        '/api/valuation/estimate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            purpose: inferredPurpose,
            title: contextText.slice(0, 120),
            description: contextText,
            condition: /(جديد|زيرو|new)/i.test(contextText)
              ? 'new'
              : /(مستعمل|used|مكسور|عطل)/i.test(contextText)
                ? 'used_good'
                : 'unspecified',
            governorate: lang === 'ar' ? 'القاهرة' : 'Cairo',
            currency: 'EGP',
            isPrivateDraft: true,
          }),
        },
        lang
      );

      if (!res.ok || !res.data?.valuation) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-val-err-${Date.now()}`,
            role: 'nasih',
            text:
              res.error ||
              (lang === 'ar'
                ? 'تعذر فحص مقارنات السوق الآن. لا نولّد أسعاراً من الذاكرة — يمكنك فتح صفحة «اكتشف القيمة» أو تحديد قيمتك بنفسك.'
                : 'Could not verify market comparables right now. We never fabricate prices — you can open Discover Value or set your own price.'),
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        return;
      }

      const val = res.data.valuation;
      const summaryText =
        val.status === 'needs_details'
          ? lang === 'ar'
            ? 'نحتاج بضع تفاصيل إضافية عن المواصفات أو الحالة لنتمكن من مقارنة السعر بدقة:'
            : 'A few more spec/condition details are needed for an accurate market comparison:'
          : val.range
            ? lang === 'ar'
              ? `إليك نتيجة «اكتشف القيمة» الاسترشادية وغير الملزمة لـ «${val.subjectSummaryAr}». تقييم حاجتك يظل بقرارك دائماً:`
              : `Here is the non-binding Discover Value market guidance for "${val.subjectSummaryEn}". Your final price is always your choice:`
            : lang === 'ar'
              ? `نتيجة الفحص لـ «${val.subjectSummaryAr}» (لا نختلق أسعاراً عند نقص المقارنات):`
              : `Market check result for "${val.subjectSummaryEn}" (we never fabricate prices when comparables are limited):`;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-val-${Date.now()}`,
          role: 'nasih',
          text: summaryText,
          valuationResult: val,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const quickPrompts = lang === 'ar' ? QUICK_PROMPTS_AR : QUICK_PROMPTS_EN;

  return (
    <>
      {/* Animated & Draggable Floating Nasih Launcher Button */}
      {!isOpen && (
        <motion.div
          drag
          dragMomentum={false}
          dragElastic={0.12}
          dragConstraints={{ top: -500, bottom: 0, left: -300, right: 300 }}
          whileDrag={{ scale: 1.06, cursor: 'grabbing' }}
          onDragStart={() => {
            isDraggingLauncherRef.current = true;
          }}
          onDragEnd={() => {
            window.setTimeout(() => {
              isDraggingLauncherRef.current = false;
            }, 140);
          }}
          className={`fixed bottom-[76px] z-40 touch-none ${
            lang === 'ar' ? 'left-3 sm:left-5' : 'right-3 sm:right-5'
          }`}
        >
          <button
            type="button"
            data-nasih-launcher="true"
            onClick={() => {
              if (isDraggingLauncherRef.current) return;
              onOpenChange(true);
            }}
            aria-label={lang === 'ar' ? 'افتح ناصح — قرار بذكاء' : 'Open Nasih — Smart Decision'}
            className="nasih-floating-motion group flex items-center gap-2 rounded-full border border-amber-400/60 bg-[#071121] p-1 pe-3.5 cursor-grab active:cursor-grabbing hover:scale-[1.05] active:scale-[0.97] transition-transform"
          >
            <div className="h-9 w-9 overflow-hidden rounded-full border border-sky-400/50 bg-[#050C18] shrink-0">
              <img
                src="/assets/aistudio/nasih-logo_a233c6f5.png"
                alt={lang === 'ar' ? 'ناصح — قرار بذكاء' : 'Nasih — Smart Decision'}
                referrerPolicy="no-referrer"
                draggable={false}
                className="h-full w-full object-cover pointer-events-none select-none"
              />
            </div>
            <div className="text-start select-none">
              <div className="text-xs font-bold text-white leading-tight">
                {lang === 'ar' ? 'ناصح' : 'Nasih'}
              </div>
              <div className="text-[10px] font-medium text-amber-300 leading-tight">
                {lang === 'ar' ? 'قرار بذكاء' : 'Smart Decision'}
              </div>
            </div>
          </button>
        </motion.div>
      )}

      {/* Click-outside Backdrop & Viewport-Safe Floating Nasih Drawer/Panel */}
      {isOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={() => {
              if (Date.now() - openedAtRef.current < 250) return;
              handleClose();
            }}
            className="fixed inset-0 z-[55] bg-slate-950/20 backdrop-blur-[1px]"
          />
          <aside
            role="dialog"
            aria-label={lang === 'ar' ? 'المساعد الذكي ناصح' : 'Nasih AI Assistant'}
            className={`fixed bottom-0 sm:bottom-4 z-[60] flex h-[min(88dvh,640px)] max-h-[calc(100dvh-0.5rem)] sm:max-h-[calc(100dvh-2rem)] inset-x-0 sm:inset-x-auto w-full sm:w-[440px] max-w-full flex-col overflow-hidden sm:rounded-2xl border border-slate-700/80 bg-white shadow-2xl ${
              lang === 'ar' ? 'sm:left-5' : 'sm:right-5'
            }`}
          >
            {/* Header (always pinned inside viewport) */}
            <div className="shrink-0 flex items-center justify-between gap-2 bg-[#071121] px-4 py-3 text-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 overflow-hidden rounded-full border border-sky-400/40 bg-[#050C18] shrink-0">
                  <img
                    src="/assets/aistudio/nasih-logo_a233c6f5.png"
                    alt={lang === 'ar' ? 'ناصح' : 'Nasih'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">
                    {lang === 'ar' ? 'ناصح — قرار بذكاء' : 'Nasih — Smart Decision'}
                  </div>
                  <div className="text-[11px] text-sky-300 truncate">
                    {speakingMsgId
                      ? lang === 'ar'
                        ? 'ناصح يتحدث الآن...'
                        : 'Nasih is speaking...'
                      : lang === 'ar'
                        ? 'بحث عالمي حي · صوت وصور · خرائط جوجل · فرص المنصة'
                        : 'Live Global Search · Voice & Photos · Maps · Matches'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={cyclePlaybackRate}
                  title={
                    lang === 'ar'
                      ? 'تغيير سرعة صوت ناصح (1x / 1.25x / 1.5x)'
                      : 'Change voice playback speed (1x / 1.25x / 1.5x)'
                  }
                  className={`rounded-lg px-2 py-1.5 font-mono-num text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    playbackRate !== 1
                      ? 'bg-amber-400/20 text-amber-200 border border-amber-400/50'
                      : 'bg-white/10 text-slate-200 hover:bg-white/15 border border-white/10'
                  }`}
                >
                  {playbackRate}x
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoSpeak;
                    setAutoSpeak(next);
                    if (!next) stopAllAudio();
                  }}
                  title={
                    lang === 'ar'
                      ? 'تشغيل الرد الصوتي التلقائي لناصح'
                      : 'Toggle automatic voice replies'
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    autoSpeak
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                      : 'bg-white/10 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  {autoSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">{lang === 'ar' ? 'رد صوتي' : 'Voice'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label={lang === 'ar' ? 'إغلاق ناصح' : 'Close Nasih'}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-600 hover:border-rose-500 transition-colors whitespace-nowrap"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'إغلاق' : 'Close'}</span>
                </button>
              </div>
            </div>

          {/* Guided Describer, Proximity & PDF Export Action Strip (wraps cleanly on all mobile widths) */}
          <div
            data-nasih-chips-bar="true"
            className="border-b border-slate-200 bg-white px-2.5 sm:px-3 py-2 flex flex-wrap items-center gap-1.5 shrink-0"
          >
            <button
              type="button"
              onClick={() =>
                void sendMessage(
                  lang === 'ar'
                    ? 'ساعدني في وصف 3 حاجات عندي أو محتاجها في رسالة واحدة وإعداد مسودة لكل حاجة لمراجعتها بنفسي.'
                    : 'Help me describe multiple items I have or need in one message and prepare a separate draft for each item to review.',
                  false
                )
              }
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-amber-500/60 hover:bg-amber-50/40 whitespace-nowrap shrink-0 transition-colors"
            >
              {lang === 'ar' ? 'اوصف «عندي»' : 'Describe "I Have"'}
            </button>
            <button
              type="button"
              onClick={() =>
                void sendMessage(
                  lang === 'ar'
                    ? 'ساعدني في وصف احتياجي بدقة (محتاج) وابحث لي عن فرص مطابقة في المنصة.'
                    : 'Help me describe what I need ("I Need") clearly and search the platform for matches.',
                  false
                )
              }
              className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-sky-500/60 hover:bg-sky-50/40 whitespace-nowrap shrink-0 transition-colors"
            >
              {lang === 'ar' ? 'اوصف «محتاج»' : 'Describe "I Need"'}
            </button>
            <button
              type="button"
              onClick={handleShareLocationWithNasih}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800 hover:border-emerald-500/60 hover:bg-emerald-50/40 whitespace-nowrap shrink-0 transition-colors"
            >
              <Compass className="h-3 w-3" />
              <span>{lang === 'ar' ? 'أقرب الفرص لي' : 'Nearest to Me'}</span>
            </button>
            <button
              type="button"
              data-nasih-discover-value-btn="true"
              disabled={isLoading}
              onClick={() => void handleDiscoverValueInChat()}
              className="inline-flex items-center gap-1 rounded-md border border-[#D4AF37]/70 bg-[#0B1528] px-2.5 py-1 text-[11px] font-bold text-[#F5D061] hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
            >
              <Scale className="h-3 w-3 shrink-0" />
              <span>{lang === 'ar' ? 'اكتشف القيمة' : 'Discover Value'}</span>
            </button>
            <button
              type="button"
              disabled={isExportingPdf || messages.length === 0}
              onClick={() => void handleExportPdf()}
              title={lang === 'ar' ? 'حفظ تاريخ استشاراتك مع ناصح كملف PDF' : 'Save conversation history as PDF'}
              className="inline-flex items-center gap-1 rounded-md border border-amber-300/80 bg-amber-50/70 px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100/80 disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
            >
              {isExportingPdf ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <FileDown className="h-3 w-3 text-amber-800" />
              )}
              <span>{lang === 'ar' ? 'حفظ المحادثة كـ PDF' : 'Save PDF'}</span>
            </button>
            <button type="button" data-nasih-clear="true" disabled={isLoading} onClick={() => {
              stopAllAudio();
              pendingRecoveryRef.current = null;
              setMessages([]);
              setInput('');
              setLastFailedRequest(null);
              setLastFailedVoice(null);
              setErrorBanner(null);
              setVoiceNotice(null);
            }} className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] text-slate-700 disabled:opacity-50">
              <Trash2 className="h-3 w-3" />{lang === 'ar' ? 'مسح المحادثة' : 'Clear chat'}
            </button>
          </div>
          {recoveryScope && <div className="bg-slate-50 px-3 py-1 text-[10px] text-slate-500">{lang === 'ar' ? 'نص المحادثة محفوظ في هذا التبويب لمدة 24 ساعة، ويمكنك مسحه.' : 'Chat text is saved in this tab for 24 hours. You can clear it.'}</div>}

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto bg-[#F8F9FB] px-4 py-4 space-y-4">
            {messages.map((msg) => (
              <div
                key={msg.id}
                data-nasih-message={msg.role}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#0B1528] text-white'
                      : 'border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  {msg.imagePreviews && msg.imagePreviews.length > 1 ? (
                    <div className="mb-2 grid grid-cols-2 gap-1.5">
                      {msg.imagePreviews.map((url, imgIdx) => (
                        <img
                          key={imgIdx}
                          src={url}
                          alt={`Attached item ${imgIdx + 1}`}
                          referrerPolicy="no-referrer"
                          className="h-24 w-full rounded-lg object-cover border border-white/15"
                        />
                      ))}
                    </div>
                  ) : (
                    msg.imagePreview && (
                      <img
                        src={msg.imagePreview}
                        alt="Attached item"
                        referrerPolicy="no-referrer"
                        className="mb-2 max-h-40 w-full rounded-lg object-cover border border-white/15"
                      />
                    )
                  )}

                  {/* User's own voice message replay chip */}
                  {msg.userAudioUrl && (
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => void playUserClip(msg.id, msg.userAudioUrl!)}
                        className="inline-flex items-center gap-1.5 font-medium text-sky-200 hover:text-white"
                      >
                        {playingUserAudioId === msg.id ? (
                          <Square className="h-3 w-3 fill-current" />
                        ) : (
                          <Play className="h-3 w-3 fill-current" />
                        )}
                        <span>
                          {lang === 'ar' ? 'رسالتك الصوتية' : 'Your Voice Message'}
                        </span>
                      </button>
                      {msg.voiceDurationSec !== undefined && (
                        <span className="font-mono-num text-[11px] text-slate-300">
                          {formatSeconds(msg.voiceDurationSec)}
                        </span>
                      )}
                    </div>
                  )}

                  {msg.role === 'nasih' && msg.safetyBanner && (
                    <div
                      data-nasih-safety-banner="true"
                      className="mb-2.5 flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-2 text-[11px] font-medium text-rose-950"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-700 shrink-0 mt-0.5" />
                      <span>{msg.safetyBanner}</span>
                    </div>
                  )}

                  <div className="prose prose-sm max-w-none prose-p:my-1 prose-ul:my-1 prose-li:my-0.5 text-inherit">
                    {msg.text ? (
                      <>
                        <Markdown>{msg.text}</Markdown>
                        {msg.isPartial && <p data-nasih-partial="true" className="text-xs text-amber-800">{lang === 'ar' ? 'رد جزئي — لم يكتمل الطلب.' : 'Partial reply — request not completed.'}</p>}
                      </>
                    ) : msg.isStreaming ? (
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-700" />
                        {lang === 'ar' ? 'ناصح يجهز الرد والبحث...' : 'Searching & preparing reply...'}
                      </span>
                    ) : null}
                  </div>

                  {/* Structured Market Valuation Result inside Nasih (same server service!) */}
                  {msg.valuationResult && (
                    <div className="mt-2.5 space-y-2">
                      <ValuationResultCard
                        lang={lang}
                        compact
                        record={msg.valuationResult}
                      />
                      {onOpenDiscoverValue && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenChange(false);
                            onOpenDiscoverValue(msg.valuationResult?.specInput.title || '');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-800 hover:underline"
                        >
                          <Scale className="h-3 w-3" />
                          <span>
                            {lang === 'ar'
                              ? 'تخصيص المواصفات في صفحة «اكتشف القيمة» الكاملة'
                              : 'Refine specs in full Discover Value page'}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Grounded In-Platform Recommendations (R2 Source of Truth) */}
                  {msg.recommendations && msg.recommendations.length > 0 ? (
                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-2.5">
                      <div className="text-[11px] font-semibold text-slate-600">
                        {lang === 'ar'
                          ? 'ترشيحات موثقة من مقدمين مسجلين داخل المنصة:'
                          : 'Grounded Recommendations from Registered Platform Providers:'}
                      </div>
                      {msg.recommendations.slice(0, 3).map((rec) => (
                        <div
                          key={rec.listingId}
                          className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-xs font-bold text-slate-900 line-clamp-2">
                              {lang === 'ar' ? rec.item.titleAr : rec.item.titleEn}
                            </div>
                            <span className="font-mono-num text-[10px] font-semibold text-slate-500 shrink-0">
                              #{rec.listingId}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-700">
                            <span className="font-medium truncate">
                              {lang === 'ar' ? `المقدم: ${rec.providerNameAr}` : `Provider: ${rec.providerNameEn}`}
                            </span>
                            {rec.isDemoData && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                {lang === 'ar' ? 'بيانات عرض تجريبية' : 'Demo Listing'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-emerald-800 font-medium">
                            {lang === 'ar' ? `سبب التوافق: ${rec.matchReasonAr}` : `Match reason: ${rec.matchReasonEn}`}
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-600">
                            <span className="inline-flex items-center gap-1 truncate">
                              <MapPin className="h-3 w-3 text-amber-700 shrink-0" />
                              {lang === 'ar' ? rec.item.neighborhoodAr : rec.item.neighborhoodEn}
                              {rec.distanceKm !== null && (
                                <>
                                  {' '}
                                  ({rec.distanceKm} {lang === 'ar' ? 'كم' : 'km'})
                                </>
                              )}
                            </span>
                            {rec.item.valueNebu !== null && (
                              <span className="font-mono-num font-semibold text-amber-800 shrink-0">
                                {rec.item.valueNebu.toLocaleString()} {lang === 'ar' ? 'نبو' : 'Nebu'}
                              </span>
                            )}
                          </div>
                          {(lang === 'ar' ? rec.constraintsAr : rec.constraintsEn).length > 0 && (
                            <ul className="space-y-0.5 border-t border-slate-200/70 pt-1 text-[10px] text-slate-600">
                              {(lang === 'ar' ? rec.constraintsAr : rec.constraintsEn).slice(0, 3).map((c, ci) => (
                                <li key={ci}>• {c}</li>
                              ))}
                            </ul>
                          )}
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => onFocusListingOnMap(rec.item, false)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <MapPin className="h-3 w-3 text-amber-700" />
                              {lang === 'ar' ? 'عرض على الخريطة' : 'Show on Map'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onFocusListingOnMap(rec.item, true)}
                              className="inline-flex items-center gap-1 rounded bg-sky-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-sky-800"
                            >
                              <Navigation className="h-3 w-3" />
                              {lang === 'ar' ? 'المسار والاتجاهات' : 'Directions'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : msg.matchStatus === 'awaiting_match' ? (
                    <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-2 text-[11px] text-sky-950">
                      {lang === 'ar'
                        ? 'حالة الاحتياج: مقبول ضمن نطاق المنصة، والبحث الحالي لم يصل بعد لمقدم متاح. يمكنك حفظ الاحتياج كمسودة لمراجعته ونشره أو تعديل الشروط (الموقع/أونلاين/التوقيت) دون وعود بإشعارات تلقائية غير منفذة.'
                        : 'Need status: Accepted within platform scope; current search has not yet found an available provider. You can save it as a draft for review or adjust constraints (location/remote/timing).'}
                    </div>
                  ) : (
                    msg.matchedListings &&
                    msg.matchedListings.length > 0 && (
                      <div className="mt-3 space-y-2 border-t border-slate-100 pt-2.5">
                        <div className="text-[11px] font-semibold text-slate-500">
                          {lang === 'ar'
                            ? 'فرص مطابقة من قاعدة بيانات المنصة:'
                            : 'Matching Platform Opportunities:'}
                        </div>
                        {msg.matchedListings.slice(0, 3).map((item) => (
                          <div
                            key={item.id}
                            className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 space-y-2"
                          >
                            <div className="text-xs font-bold text-slate-900 line-clamp-1">
                              {lang === 'ar' ? item.titleAr : item.titleEn}
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-slate-600">
                              <span className="inline-flex items-center gap-1 truncate">
                                <MapPin className="h-3 w-3 text-amber-700 shrink-0" />
                                {lang === 'ar' ? item.neighborhoodAr : item.neighborhoodEn}
                              </span>
                              {item.valueNebu !== null && (
                                <span className="font-mono-num font-semibold text-amber-800 shrink-0">
                                  {item.valueNebu.toLocaleString()} {lang === 'ar' ? 'نبو' : 'Nebu'}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => onFocusListingOnMap(item, false)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              >
                                <MapPin className="h-3 w-3 text-amber-700" />
                                {lang === 'ar' ? 'عرض على الخريطة' : 'Show on Map'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onFocusListingOnMap(item, true)}
                                className="inline-flex items-center gap-1 rounded bg-sky-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-sky-800"
                              >
                                <Navigation className="h-3 w-3" />
                                {lang === 'ar' ? 'المسار والاتجاهات' : 'Directions'}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  )}

                  {/* Location clarification prompt when neither landmark nor GPS could be resolved */}
                  {msg.role === 'nasih' && msg.clarificationNeeded && (
                    <div
                      data-nasih-location-clarify="true"
                      className="mt-2.5 space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950"
                    >
                      <div className="font-semibold">
                        {lang === 'ar'
                          ? 'لم يتم تخمين موقعك تلقائياً. شارك موقعك الحالي أو اكتب اسم المنطقة/المعلم القريب:'
                          : 'We never guess your location. Share your current GPS or type your neighborhood/landmark:'}
                      </div>
                      <button
                        type="button"
                        disabled={locatingGps}
                        onClick={() => {
                          const replyIndex = messages.findIndex((m) => m.id === msg.id);
                          const lastUserMsg = messages.slice(0, replyIndex).reverse().find((m) => m.role === 'user');
                          requestGpsAndRetryLast(lastUserMsg);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-md bg-amber-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
                      >
                        <Compass className="h-3 w-3" />
                        <span>
                          {locatingGps
                            ? lang === 'ar'
                              ? 'جارٍ تحديد الموقع...'
                              : 'Locating GPS...'
                            : lang === 'ar'
                              ? 'استخدام موقعي الحالي (GPS)'
                              : 'Use My Current Location (GPS)'}
                        </span>
                      </button>
                    </div>
                  )}

                  {/* Honest notice when external Places provider is unconfigured / unavailable / quota_exceeded */}
                  {msg.role === 'nasih' &&
                    (msg.placesStatus === 'unconfigured' ||
                      msg.placesStatus === 'unavailable' ||
                      msg.placesStatus === 'quota_exceeded') && (
                      <div
                        data-nasih-places-status={msg.placesStatus}
                        className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 px-2.5 py-2 text-[11px] text-amber-950"
                      >
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                        <span>
                          {msg.placesStatus === 'quota_exceeded'
                            ? lang === 'ar'
                              ? 'تم تجاوز حصة البحث المحلي الخارجي مؤقتاً (Quota). لم يختلق ناصح أي ورش أو عناوين.'
                              : 'External local places search quota reached temporarily. Zero businesses or addresses were invented.'
                            : msg.placesStatus === 'unconfigured'
                              ? lang === 'ar'
                                ? 'مفتاح البحث المحلي الخارجي للخادم (Google Places API New) غير مفعّل بعد؛ لم يتم اختلاق أي نتائج خارجية.'
                                : 'Dedicated server Google Places API (New) key is not yet configured; zero external businesses were fabricated.'
                              : lang === 'ar'
                                ? 'تعذر الوصول لمزود البحث المحلي الخارجي مؤقتاً؛ لم يتم اختلاق أي مواقع أو هواتف.'
                                : 'External local places provider temporarily unavailable; zero locations or phone numbers were fabricated.'}
                        </span>
                      </div>
                    )}

                  {/* External Business Map References (Google Places API New / OpenStreetMap — NOT Platform Members) */}
                  {msg.mapsSources && msg.mapsSources.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-violet-900">
                        <span>
                          {lang === 'ar'
                            ? 'أنشطة خارجية مرجعية (ليست أعضاءً مسجلين بالمنصة):'
                            : 'External Business References (Not Platform Members):'}
                        </span>
                        {msg.resolvedLocation && (
                          <span className="text-[10px] font-normal text-slate-600">
                            {lang === 'ar' ? msg.resolvedLocation.labelAr : msg.resolvedLocation.labelEn}
                          </span>
                        )}
                      </div>
                      {msg.mapsSources.map((src, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg border border-violet-200/90 bg-violet-50/50 p-2.5 text-xs text-slate-900 space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">{src.title}</div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                                <span className="rounded bg-violet-200/80 px-1.5 py-0.5 font-semibold text-violet-950">
                                  {lang === 'ar' ? 'مرجع خارجي' : 'External Business'}
                                </span>
                                <span className="text-slate-600">
                                  {src.provider === 'openstreetmap'
                                    ? 'OpenStreetMap'
                                    : 'Google Places API (New)'}
                                </span>
                                {typeof src.openNow === 'boolean' && (
                                  <span
                                    className={
                                      src.openNow
                                        ? 'font-semibold text-emerald-700'
                                        : 'font-semibold text-rose-700'
                                    }
                                  >
                                    {src.openNow
                                      ? lang === 'ar'
                                        ? '· مفتوح الآن'
                                        : '· Open now'
                                      : lang === 'ar'
                                        ? '· مغلق الآن'
                                        : '· Closed'}
                                  </span>
                                )}
                              </div>
                            </div>
                            <a
                              href={src.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={src.title}
                              className="rounded p-1 text-violet-700 hover:bg-violet-100 shrink-0"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </div>

                          {(src.address || src.phone || typeof src.distanceKm === 'number' || src.snippet) && (
                            <div className="text-[11px] text-slate-700 space-y-0.5">
                              {src.address && <div className="line-clamp-2">{src.address}</div>}
                              <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-600">
                                {typeof src.distanceKm === 'number' && (
                                  <span className="font-mono-num font-semibold text-slate-800">
                                    {src.distanceKm} {lang === 'ar' ? 'كم' : 'km'}
                                  </span>
                                )}
                                {src.phone && <span className="font-mono-num">· {src.phone}</span>}
                                {typeof src.rating === 'number' && (
                                  <span>
                                    · ★ {src.rating.toFixed(1)}
                                    {src.userRatingCount ? ` (${src.userRatingCount})` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}

                          {typeof src.lat === 'number' && typeof src.lng === 'number' && onFocusExternalPlaceOnMap && (
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => onFocusExternalPlaceOnMap(src, false)}
                                className="inline-flex items-center gap-1 rounded border border-violet-300 bg-white px-2 py-1 text-[11px] font-medium text-violet-900 hover:bg-violet-100"
                              >
                                <MapPin className="h-3 w-3 text-violet-700" />
                                {lang === 'ar' ? 'عرض على الخريطة' : 'Show on Map'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onFocusExternalPlaceOnMap(src, true)}
                                className="inline-flex items-center gap-1 rounded bg-violet-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-violet-800"
                              >
                                <Navigation className="h-3 w-3" />
                                {lang === 'ar' ? 'المسار والاتجاهات' : 'Directions'}
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Live External Internet Research Sources (Google Search Grounding — clearly separated from platform members) */}
                  {msg.webSources && msg.webSources.length > 0 && (
                    <div
                      data-nasih-web-sources="true"
                      className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5"
                    >
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-900">
                        <Globe className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                        <span>
                          {lang === 'ar'
                            ? 'مصادر بحث إنترنت حي خارجية (معلومات سوقية ومرجعية — وليست أعضاءً مسجلين بالمنصة):'
                            : 'Live External Internet Research Sources (Market/Reference Info — NOT Registered Platform Members):'}
                        </span>
                      </div>
                      {msg.webSearchQueries && msg.webSearchQueries.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pb-0.5">
                          <Search className="h-3 w-3 text-slate-400 shrink-0" />
                          {msg.webSearchQueries.slice(0, 3).map((q, qIdx) => (
                            <span
                              key={qIdx}
                              className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600"
                            >
                              {q}
                            </span>
                          ))}
                        </div>
                      )}
                      {msg.webSources.map((src, idx) => (
                        <a
                          key={idx}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-start justify-between gap-2 rounded-lg border border-sky-200/80 bg-sky-50/50 px-2.5 py-2 text-xs text-sky-950 hover:bg-sky-50 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold line-clamp-1">{src.title}</div>
                            {src.domain && (
                              <div className="text-[10px] font-mono-num text-sky-700 truncate">
                                {src.domain}
                              </div>
                            )}
                          </div>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0 mt-0.5 text-sky-700" />
                        </a>
                      ))}
                    </div>
                  )}

                  {/* Honest notice when live web search failed */}
                  {msg.role === 'nasih' && msg.webSearchStatus === 'failed' && (
                    <div
                      data-nasih-search-failed="true"
                      className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-2 text-[11px] text-amber-950"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        {lang === 'ar'
                          ? 'تعذر الوصول للبحث العالمي الحي مؤقتاً؛ لم يختلق ناصح أي أسعار أو روابط خارجية.'
                          : 'Live global web search was temporarily unavailable; Nasih fabricated zero external prices or links.'}
                      </span>
                    </div>
                  )}

                  {/* Single or Multi-Item Reviewable Draft Cards (Nasih prepares, User decides & prices!) */}
                  {(() => {
                    const msgDrafts =
                      msg.drafts && msg.drafts.length > 0
                        ? msg.drafts
                        : msg.draft
                          ? [msg.draft]
                          : [];
                    if (msgDrafts.length === 0) return null;

                    const allPublished = msgDrafts.every(
                      (_, idx) => publishedDraftIds[`${msg.id}-draft-${idx}`]
                    );

                    return (
                      <div className="mt-3 space-y-2.5">
                        {msgDrafts.length > 1 && (
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-100/70 px-2.5 py-1.5">
                            <span className="text-[11px] font-bold text-amber-950">
                              {lang === 'ar'
                                ? `${msgDrafts.length} مسودات جاهزة لمراجعتك في رد واحد:`
                                : `${msgDrafts.length} drafts ready for your review:`}
                            </span>
                            {!allPublished && (
                              <button
                                type="button"
                                onClick={() => void handlePublishAllDraftsClick(msg.id, msgDrafts)}
                                className="rounded-md bg-[#0B1528] px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                              >
                                {lang === 'ar' ? 'انشر الكل بقرارك' : 'Publish All'}
                              </button>
                            )}
                          </div>
                        )}

                        {msgDrafts.map((draft, idx) => {
                          const draftKey = `${msg.id}-draft-${idx}`;
                          const doorLabel =
                            draft.door === 'have'
                              ? lang === 'ar'
                                ? 'عندي'
                                : 'I Have'
                              : draft.door === 'need'
                                ? lang === 'ar'
                                  ? 'محتاج'
                                  : 'I Need'
                                : lang === 'ar'
                                  ? 'عندي ومحتاج'
                                  : 'Have & Need';

                          return (
                            <div
                              key={draftKey}
                              className="rounded-lg border border-amber-300/80 bg-amber-50/60 p-3 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-amber-950">
                                  {msgDrafts.length > 1
                                    ? lang === 'ar'
                                      ? `مسودة ${idx + 1} من ${msgDrafts.length} (${doorLabel})`
                                      : `Draft ${idx + 1} of ${msgDrafts.length} (${doorLabel})`
                                    : lang === 'ar'
                                      ? `مسودة جاهزة لمراجعتك (${doorLabel}):`
                                      : `Draft Ready for Your Review (${doorLabel}):`}
                                </span>
                              </div>
                              <div className="space-y-1.5">
                                <input
                                  type="text"
                                  disabled={Boolean(publishedDraftIds[draftKey])}
                                  aria-label={lang === 'ar' ? 'عنوان المسودة القابل للتعديل' : 'Editable draft title'}
                                  value={
                                    draftEdits[draftKey]?.title ??
                                    (lang === 'ar' ? draft.titleAr : draft.titleEn)
                                  }
                                  onChange={(e) =>
                                    setDraftEdits((prev) => ({
                                      ...prev,
                                      [draftKey]: { ...prev[draftKey], title: e.target.value },
                                    }))
                                  }
                                  className="w-full rounded-md border border-amber-300/80 bg-white px-2 py-1 text-xs font-semibold text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                                />
                                <textarea
                                  rows={2}
                                  disabled={Boolean(publishedDraftIds[draftKey])}
                                  aria-label={lang === 'ar' ? 'وصف المسودة القابل للتعديل' : 'Editable draft description'}
                                  value={
                                    draftEdits[draftKey]?.description ??
                                    (lang === 'ar' ? draft.descriptionAr : draft.descriptionEn)
                                  }
                                  onChange={(e) =>
                                    setDraftEdits((prev) => ({
                                      ...prev,
                                      [draftKey]: { ...prev[draftKey], description: e.target.value },
                                    }))
                                  }
                                  className="w-full rounded-md border border-amber-200 bg-white px-2 py-1 text-[11px] text-slate-700 leading-relaxed focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                                />
                              </div>
                              {(draft.conditionNoteAr || draft.conditionNoteEn) && (
                                <p className="text-[11px] font-medium text-slate-800">
                                  {lang === 'ar'
                                    ? `الحالة الموثقة: ${draft.conditionNoteAr}`
                                    : `Stated condition: ${draft.conditionNoteEn}`}
                                </p>
                              )}
                              <div className="rounded-md border border-amber-200/80 bg-white/80 px-2 py-1.5 text-[10px] text-slate-700 space-y-0.5">
                                <div>
                                  {lang === 'ar'
                                    ? `المكان المسجل: ${[draft.neighborhoodAr, draft.governorateAr].filter(Boolean).join('، ') || 'غير محدد'}`
                                    : `Location: ${[draft.neighborhoodEn, draft.governorateEn].filter(Boolean).join(', ') || 'Unspecified'}`}
                                  {draft.executionMode && (
                                    <span>
                                      {' · '}
                                      {draft.executionMode === 'remote'
                                        ? lang === 'ar'
                                          ? 'أونلاين / عن بُعد'
                                          : 'Remote / Online'
                                        : draft.executionMode === 'hybrid'
                                          ? lang === 'ar'
                                            ? 'حضوري أو أونلاين'
                                            : 'In-person or Online'
                                          : draft.executionMode === 'delivery'
                                            ? lang === 'ar'
                                              ? 'تسليم / نقل عند الاتفاق'
                                              : 'Delivery / Handover'
                                            : lang === 'ar'
                                              ? 'حضوري'
                                              : 'In-person'}
                                    </span>
                                  )}
                                </div>
                                {(draft.customCategoryAr || draft.customCategoryEn) && (
                                  <div>
                                    {lang === 'ar'
                                      ? `التصنيف المفتوح: ${draft.customCategoryAr || draft.customCategoryEn}`
                                      : `Category: ${draft.customCategoryEn || draft.customCategoryAr}`}
                                  </div>
                                )}
                                {(draft.timeWindowAr || draft.timeWindowEn) && (
                                  <div>
                                    {lang === 'ar'
                                      ? `الموعد/التوفر: ${draft.timeWindowAr || draft.timeWindowEn}`
                                      : `Timing: ${draft.timeWindowEn || draft.timeWindowAr}`}
                                  </div>
                                )}
                                {(draft.termsAr || draft.termsEn) && (
                                  <div>
                                    {lang === 'ar'
                                      ? `الشروط: ${draft.termsAr || draft.termsEn}`
                                      : `Terms: ${draft.termsEn || draft.termsAr}`}
                                  </div>
                                )}
                              </div>
                              <div className="space-y-1">
                                <label className="block text-[11px] font-medium text-slate-700">
                                  {lang === 'ar'
                                    ? 'تقديرك الشخصي (وحدة نبو المخططة 1:1) — اختياري، ناصح لا يسعّر عنك:'
                                    : 'Your own valuation (planned 1:1 Nebu unit) — optional, Nasih never prices for you:'}
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  value={
                                    draftPrices[draftKey] ??
                                    (draft.valueNebu !== null ? String(draft.valueNebu) : '')
                                  }
                                  onChange={(e) =>
                                    setDraftPrices((prev) => ({
                                      ...prev,
                                      [draftKey]: e.target.value,
                                    }))
                                  }
                                  placeholder={lang === 'ar' ? 'مثلاً: 5500' : 'e.g. 5500'}
                                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono-num text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                                />
                              </div>

                              {publishedDraftIds[draftKey] ? (
                                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-4 w-4" />
                                  {canPublish
                                    ? lang === 'ar'
                                      ? 'تم نشر المسودة بقرارك وإضافتها للفرص والخريطة'
                                      : 'Draft published by your decision'
                                    : lang === 'ar'
                                      ? 'تم حفظ المسودة الخاصة المؤقتة محلياً (خارج الإعلانات النشطة)'
                                      : 'Saved as temporary local guest draft (outside active listings)'}
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handlePublishDraftClick(draftKey, draft)}
                                  className="w-full rounded-lg bg-[#0B1528] px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
                                >
                                  {canPublish
                                    ? lang === 'ar'
                                      ? 'أوافق على المسودة — انشرها الآن'
                                      : 'Approve & Publish This Draft'
                                    : accessTier === 'guest'
                                      ? lang === 'ar'
                                        ? 'احفظ كمسودة زائر خاصة مؤقتة'
                                        : 'Save as Temporary Private Guest Draft'
                                      : lang === 'ar'
                                        ? 'أكّد هاتفك لنشر المسودة'
                                        : 'Verify Phone to Publish Draft'}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}

                  {/* Transparent trace of what Nasih checked/did */}
                  {msg.role === 'nasih' && msg.toolsUsed && msg.toolsUsed.length > 0 && (
                    <details className="mt-2.5 border-t border-slate-100 pt-2 text-xs">
                      <summary className="cursor-pointer font-medium text-sky-700 hover:text-sky-900 select-none">
                        {lang === 'ar' ? 'ناصح عمل إيه؟' : 'What did Nasih do?'}
                      </summary>
                      <ul className="mt-1.5 space-y-1 text-slate-600">
                        {msg.toolsUsed.map((tool, i) => (
                          <li key={i} className="leading-snug">
                            • {tool}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}

                  {/* Footer row with voice playback & quick 1.25x speed button */}
                  <div className="mt-2 flex items-center justify-between gap-2 text-[10px] opacity-85">
                    <span>{msg.timestamp}</span>
                    {msg.role === 'nasih' && (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => applyPlaybackRate(playbackRate === 1.25 ? 1 : 1.25)}
                          title={
                            lang === 'ar'
                              ? 'تبديل سرعة الصوت 1.25x'
                              : 'Toggle 1.25x playback speed'
                          }
                          className={`rounded px-1.5 py-0.5 font-mono-num text-[10px] font-semibold transition-colors ${
                            playbackRate === 1.25
                              ? 'bg-sky-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          1.25x
                        </button>
                        <button
                          type="button"
                          disabled={ttsLoadingId === msg.id}
                          onClick={() => void playNasihVoice(msg.id, msg.text, msg.audioBase64)}
                          className="inline-flex items-center gap-1 font-semibold text-sky-700 hover:text-sky-900 transition-colors"
                        >
                          {ttsLoadingId === msg.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : speakingMsgId === msg.id ? (
                            <Square className="h-3 w-3 fill-current" />
                          ) : (
                            <Volume2 className="h-3 w-3" />
                          )}
                          <span>
                            {speakingMsgId === msg.id
                              ? lang === 'ar'
                                ? 'إيقاف الصوت'
                                : 'Stop Voice'
                              : lang === 'ar'
                                ? 'استمع لناصح'
                                : 'Listen'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {isLoading && (
              <div
                data-nasih-voice-stage={voiceStagePhase || undefined}
                className="flex items-center justify-between gap-2 text-xs text-slate-500"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="h-4 w-4 animate-spin text-sky-700 shrink-0" />
                  <span className="truncate">
                    {loadingPhase ||
                      (lang === 'ar'
                        ? 'ناصح يبحث في المصادر العالمية والفرص المسجلة ويجهز ردك...'
                        : 'Nasih is searching live web sources & registered opportunities...')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={cancelActiveChatRequest}
                  className="shrink-0 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                >
                  {lang === 'ar' ? 'إيقاف' : 'Stop'}
                </button>
              </div>
            )}

            {isTranscribing && (
              <div data-nasih-voice-stage="transcribing" className="flex items-center justify-between gap-2 text-xs text-amber-800">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                  <span className="truncate">
                    {lang === 'ar'
                      ? 'المرحلة 1/2: جارٍ تحويل الصوت إلى نص...'
                      : 'Step 1/2: Transcribing voice to text...'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={cancelActiveTranscribeRequest}
                  className="shrink-0 rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100 transition-colors"
                >
                  {lang === 'ar' ? 'إيقاف' : 'Stop'}
                </button>
              </div>
            )}

            {/* Quick starters on fresh chat */}
            {messages.length <= 1 && !isLoading && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] font-medium text-slate-500">
                  {lang === 'ar' ? 'جرّب سؤال ناصح أو اضغط الميكروفون للتحدث:' : 'Try asking Nasih or tap the mic to speak:'}
                </div>
                <div className="flex flex-col gap-1.5">
                  {quickPrompts.map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => void sendMessage(q, false)}
                      className="text-start rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 hover:border-amber-500/60 hover:text-slate-950 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Error banner */}
          {recoveryNotice && <div role="status" className="border-t border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">{recoveryNotice}</div>}
          {voiceNotice && (
            <div role="status" data-nasih-voice-notice="true" className="border-t border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
              {voiceNotice}
            </div>
          )}
          {errorBanner && (
            <div className="border-t border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800 flex items-center justify-between gap-2">
              <span className="line-clamp-2 flex-1">{errorBanner}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {lastFailedVoice && !isTranscribing && !isLoading && (
                  <button
                    type="button"
                    onClick={() => void retryVoiceTranscribeRef.current?.(lastFailedVoice)}
                    className="rounded-md bg-rose-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-800 transition-colors whitespace-nowrap"
                  >
                    {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
                  </button>
                )}
                {!lastFailedVoice && lastFailedRequest && !isLoading && (
                  <button
                    type="button"
                    onClick={() =>
                      void sendMessage(
                        lastFailedRequest.text,
                        lastFailedRequest.forceVoiceReply,
                        lastFailedRequest.detectedLang
                          ? {
                              audioUrl: '',
                              durationSec: 0,
                              detectedLang: lastFailedRequest.detectedLang,
                            }
                          : undefined,
                        {
                          skipAppendUser: true,
                          retryImages: lastFailedRequest.images,
                          recovery: lastFailedRequest,
                        }
                      )
                    }
                    className="rounded-md bg-rose-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-800 transition-colors whitespace-nowrap"
                  >
                    {lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setErrorBanner(null);
                    setLastFailedRequest(null);
                    setLastFailedVoice(null);
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Attached images preview (supports 1-4 photos, works with text & voice) */}
          {attachedImages.length > 0 && (
            <div className="border-t border-slate-200 bg-slate-50 px-3.5 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-700">
                  {lang === 'ar'
                    ? `${attachedImages.length} من ${MAX_NASIH_IMAGES} صور مرفقة (تُرسل مع رسالتك النصية أو الصوتية)`
                    : `${attachedImages.length} of ${MAX_NASIH_IMAGES} photos attached (sent with text or voice)`}
                </span>
                <button
                  type="button"
                  onClick={() => setAttachedImages([])}
                  className="text-[11px] text-slate-500 hover:text-rose-700"
                >
                  {lang === 'ar' ? 'مسح الكل' : 'Clear all'}
                </button>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                {attachedImages.map((img, idx) => (
                  <div key={idx} className="relative shrink-0">
                    <img
                      src={img.previewUrl}
                      alt={`Preview ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 rounded object-cover border border-slate-300"
                    />
                    <button
                      type="button"
                      aria-label={lang === 'ar' ? 'حذف الصورة' : 'Remove photo'}
                      onClick={() =>
                        setAttachedImages((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute -top-1.5 -end-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-white hover:bg-rose-700"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Voice Recording Active Bar OR Standard Composer */}
          {isRecording ? (
            <div className="border-t border-rose-200 bg-rose-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={cancelRecording}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5 text-rose-700" />
                  <span>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</span>
                </button>

                <div className="flex items-center gap-3">
                  <div className="flex items-end gap-1 h-7" aria-hidden="true">
                    {audioBars.map((h, i) => (
                      <span
                        key={i}
                        style={{ height: `${h}%` }}
                        className="w-1 rounded-full bg-rose-600 transition-all duration-75"
                      />
                    ))}
                  </div>
                  <span className="font-mono-num text-xs font-bold text-rose-800">
                    {formatSeconds(recordingSeconds)}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={finishRecordingAndSend}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                >
                  <Send className="h-3.5 w-3.5 text-amber-400" />
                  <span>{lang === 'ar' ? 'إرسال الصوت' : 'Send Voice'}</span>
                </button>
              </div>
              <div className="text-[11px] text-rose-900/80 text-center">
                {lang === 'ar'
                  ? 'تحدث بطبيعتك بالعربية أو الإنجليزية ثم اضغط «إرسال الصوت».'
                  : 'Speak naturally in Arabic or English, then tap "Send Voice".'}
              </div>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(undefined, false);
              }}
              className="border-t border-slate-200 bg-white p-2.5 sm:p-3 space-y-1.5 sm:space-y-2 shrink-0"
            >
              <div className="flex items-center gap-1.5 sm:gap-2 w-full min-w-0">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleImagePick}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => setCameraModalOpen(true)}
                  title={lang === 'ar' ? 'تصوير بالكاميرا مباشرة' : 'Take photo with camera'}
                  aria-label={lang === 'ar' ? 'تصوير بالكاميرا مباشرة' : 'Take photo with camera'}
                  className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                >
                  <Camera className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title={lang === 'ar' ? 'اختيار صورة أو أكثر (حتى 4 صور)' : 'Attach 1–4 images from device'}
                  aria-label={lang === 'ar' ? 'اختيار صورة أو أكثر' : 'Attach images from device'}
                  className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                >
                  <ImagePlus className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => void startRecording()}
                  disabled={isTranscribing || isLoading}
                  title={
                    lang === 'ar'
                      ? 'سجّل رسالة صوتية بالعربية أو الإنجليزية'
                      : 'Record voice message in Arabic or English'
                  }
                  className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg border border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 disabled:opacity-40 transition-colors"
                >
                  <Mic className="h-4 w-4" />
                </button>

                <input
                  type="text"
                  data-nasih-input="true"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'اكتب أو اضغط الميكروفون...'
                      : 'Type or tap mic...'
                  }
                  className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 sm:px-3 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
                />

                <button
                  type="submit"
                  data-nasih-send="true"
                  disabled={isLoading || (!input.trim() && attachedImages.length === 0)}
                  aria-label={lang === 'ar' ? 'إرسال' : 'Send'}
                  className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg bg-[#0B1528] text-white hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <span className="truncate">
                  {lang === 'ar'
                    ? 'ناصح يرشدك فقط ولا يوافق أو يدفع بدلاً منك · لا تشارك رقم بطاقة أو رمز تحقق.'
                    : 'Nasih guides only and never accepts or pays for you · Never share card or OTP codes.'}
                </span>
                <label className="inline-flex items-center gap-1 shrink-0 font-medium text-slate-600">
                  <span>{lang === 'ar' ? 'لغة الصوت:' : 'Voice input:'}</span>
                  <select
                    data-nasih-voice-lang="true"
                    value={voiceInputLang}
                    onChange={(e) => setVoiceInputLang(e.target.value as NasihVoiceRecognitionLang)}
                    aria-label={lang === 'ar' ? 'لغة التعرف على التسجيل الصوتي' : 'Voice recognition language'}
                    className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 focus:border-slate-500 focus:outline-none"
                  >
                    <option value="auto">{lang === 'ar' ? 'تلقائي' : 'Auto'}</option>
                    <option value="ar">{lang === 'ar' ? 'العربية' : 'Arabic'}</option>
                    <option value="en">{lang === 'ar' ? 'English' : 'English'}</option>
                  </select>
                </label>
              </div>
            </form>
          )}
          </aside>
        </>
      )}
      <LiveCameraCaptureModal
        isOpen={cameraModalOpen}
        lang={lang}
        onClose={() => setCameraModalOpen(false)}
        onCapture={(dataUrl) => {
          const base64 = dataUrl.split(',')[1] || '';
          if (!base64) return;
          setAttachedImages((prev) =>
            [
              ...prev,
              {
                base64,
                mimeType: 'image/jpeg',
                previewUrl: dataUrl,
              },
            ].slice(0, MAX_NASIH_IMAGES)
          );
        }}
      />
    </>
  );
};
