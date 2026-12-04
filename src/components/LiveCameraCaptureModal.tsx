import { useDialog } from '../utils/useDialog.ts';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SwitchCamera,
  X,
} from 'lucide-react';
import type { Lang } from '../types.ts';

export interface LiveCameraCaptureModalProps {
  isOpen: boolean;
  lang: Lang;
  onClose: () => void;
  onCapture: (dataUrl: string) => void;
}

export const LiveCameraCaptureModal: React.FC<LiveCameraCaptureModalProps> = ({
  isOpen,
  lang,
  onClose,
  onCapture,
}) => {
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [status, setStatus] = useState<'starting' | 'live' | 'captured' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraRef = useRef<HTMLInputElement | null>(null);
  const cameraAttemptRef = useRef(0);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      setCapturedUrl(null);
      setErrorMessage(null);
      setStatus('starting');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopStream();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, stopStream]);

  useEffect(() => {
    if (!isOpen || capturedUrl) return;

    let cancelled = false;
    const attempt = ++cameraAttemptRef.current;
    setStatus('starting');
    setErrorMessage(null);

    const openCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled && attempt === cameraAttemptRef.current) {
          setStatus('error');
          setErrorMessage(
            lang === 'ar'
              ? 'هذا المتصفح لا يدعم فتح الكاميرا مباشرة. يمكنك استخدام زر «اختيار من الجهاز» لرفع صورة محفوظة.'
              : 'This browser does not support direct camera access. You can use "Choose from Device" to attach a saved photo.'
          );
        }
        return;
      }

      if (
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        if (!cancelled && attempt === cameraAttemptRef.current) {
          setStatus('error');
          setErrorMessage(
            lang === 'ar'
              ? 'يتطلب فتح الكاميرا اتصالاً آمناً (HTTPS).'
              : 'Direct camera access requires a secure (HTTPS) connection.'
          );
        }
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (cancelled || attempt !== cameraAttemptRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          videoEl.setAttribute('playsinline', 'true');
          await videoEl.play().catch(() => {});
        }
        setStatus('live');
      } catch (err) {
        if (cancelled || attempt !== cameraAttemptRef.current) return;
        const errName = (err as { name?: string })?.name || '';
        setStatus('error');
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setErrorMessage(
            lang === 'ar'
              ? 'تم حظر إذن الكاميرا في المتصفح. اسمح بالوصول إلى الكاميرا من إعدادات الموقع بجوار شريط العنوان ثم اضغط «إعادة المحاولة».'
              : 'Camera permission was denied. Allow Camera access in your browser site settings, then click Retry.'
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setErrorMessage(
            lang === 'ar'
              ? 'لا توجد كاميرا متصلة على هذا الجهاز. يمكنك استخدام زر «اختيار من الجهاز».'
              : 'No camera was found on this device. You can use "Choose from Device" instead.'
          );
        } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          setErrorMessage(
            lang === 'ar'
              ? 'الكاميرا مستخدمة حالياً من تطبيق آخر. أغلق التطبيق الآخر ثم أعد المحاولة.'
              : 'The camera is currently busy in another app. Close it and try again.'
          );
        } else {
          setErrorMessage(
            lang === 'ar'
              ? 'تعذر فتح الكاميرا الآن. يرجى التحقق من صلاحية الكاميرا والمحاولة مجدداً.'
              : 'Could not open the camera right now. Please check camera permission and retry.'
          );
        }
      }
    };

    void openCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [isOpen, facingMode, retryKey, capturedUrl, lang, stopStream]);

  const handleSnapPhoto = () => {
    const videoEl = videoRef.current;
    if (!videoEl || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) return;

    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(videoEl.videoWidth, videoEl.videoHeight));
    const width = Math.max(1, Math.round(videoEl.videoWidth * scale));
    const height = Math.max(1, Math.round(videoEl.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(videoEl, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);

    stopStream();
    setCapturedUrl(dataUrl);
    setStatus('captured');
  };

  const handleRetake = () => {
    setCapturedUrl(null);
    setRetryKey((k) => k + 1);
  };

  const handleNativeCameraFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    cameraAttemptRef.current += 1;
    stopStream();
    if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
      setErrorMessage(lang === 'ar' ? 'اختر ملف صورة لا يتجاوز 10 ميجابايت.' : 'Choose an image file no larger than 10 MB.');
      setStatus('error');
      return;
    }
    const fail = () => {
      setErrorMessage(lang === 'ar' ? 'تعذر قراءة الصورة؛ جرّب صورة JPEG أو PNG.' : 'Could not read this image; try JPEG or PNG.');
      setStatus('error');
    };
    const reader = new FileReader();
    reader.onerror = fail;
    reader.onload = () => {
      const image = new Image();
      image.onerror = fail;
      image.onload = () => {
        const scale = Math.min(1, 960 / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext('2d');
        if (!context) { fail(); return; }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        stopStream();
        setErrorMessage(null);
        setCapturedUrl(canvas.toDataURL('image/jpeg', 0.82));
        setStatus('captured');
      };
      image.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleUsePhoto = () => {
    if (!capturedUrl) return;
    onCapture(capturedUrl);
    stopStream();
    setCapturedUrl(null);
    onClose();
  };

  useDialog(isOpen, onClose);
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'التقاط صورة مباشرة بالكاميرا' : 'Live Camera Photo Capture'}
      data-testid="live-camera-capture-modal"
      onClick={() => {
        stopStream();
        onClose();
      }}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-[#0B1528] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2 text-sm font-bold">
            <Camera className="h-4 w-4 text-[#F5D061]" />
            <span>
              {lang === 'ar' ? 'التقاط صورة مباشرة بالكاميرا' : 'Take Photo with Device Camera'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label={lang === 'ar' ? 'إغلاق الكاميرا' : 'Close camera'}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Camera / Captured Preview */}
        <div className="p-4 space-y-4">
          <div className="relative overflow-hidden rounded-xl bg-slate-950 aspect-[4/3] flex items-center justify-center">
            {capturedUrl ? (
              <img
                src={capturedUrl}
                alt={lang === 'ar' ? 'معاينة الصورة الملتقطة' : 'Captured photo preview'}
                className="h-full w-full object-contain bg-slate-950"
              />
            ) : (
              <>
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`h-full w-full object-cover ${status === 'live' ? 'opacity-100' : 'opacity-0'}`}
                />

                {status === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white">
                    <Loader2 className="h-7 w-7 animate-spin text-[#F5D061]" />
                    <span className="text-xs font-medium text-slate-200">
                      {lang === 'ar' ? 'جارٍ فتح الكاميرا...' : 'Opening camera...'}
                    </span>
                  </div>
                )}

                {status === 'live' && (
                  <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-white">
                      <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                      {lang === 'ar' ? 'معاينة مباشرة' : 'Live Camera'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-900 transition-colors"
                    >
                      <SwitchCamera className="h-3.5 w-3.5 text-[#F5D061]" />
                      <span>{lang === 'ar' ? 'تبديل الكاميرا' : 'Switch Camera'}</span>
                    </button>
                  </div>
                )}

                {status === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center bg-slate-900 text-white">
                    <ShieldAlert className="h-8 w-8 text-amber-400" />
                    <p className="text-xs leading-relaxed text-slate-200 max-w-sm">
                      {errorMessage}
                    </p>
                    <button
                      type="button"
                      onClick={() => setRetryKey((k) => k + 1)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{lang === 'ar' ? 'إعادة المحاولة' : 'Retry Camera'}</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              {lang === 'ar'
                ? 'تُحفظ الصورة محلياً داخل المتصفح فقط دون رفعها لأي خادم خارجي.'
                : 'Captured photos stay locally in your browser with zero external uploads.'}
            </p>

            {capturedUrl ? (
              <div className="flex items-center gap-2 ms-auto">
                <button
                  type="button"
                  onClick={handleRetake}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'إعادة التصوير' : 'Retake'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleUsePhoto}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'اعتماد الصورة' : 'Use Photo'}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 ms-auto">
                <input ref={nativeCameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleNativeCameraFile} />
                <button
                  type="button"
                  onClick={() => nativeCameraRef.current?.click()}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {lang === 'ar' ? 'استخدام كاميرا الجهاز' : 'Use Device Camera'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopStream();
                    onClose();
                  }}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={status !== 'live'}
                  onClick={handleSnapPhoto}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45"
                >
                  <Camera className="h-3.5 w-3.5 text-[#F5D061]" />
                  <span>{lang === 'ar' ? 'التقاط الآن' : 'Capture Photo'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
