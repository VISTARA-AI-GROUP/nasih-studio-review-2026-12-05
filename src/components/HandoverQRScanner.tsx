import { useDialog } from '../utils/useDialog.ts';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CheckCircle2,
  Loader2,
  QrCode,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  SwitchCamera,
  X,
} from 'lucide-react';
import type { Lang, WabotiShipment } from '../types.ts';

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

interface BarcodeDetectorConstructorLike {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

export interface HandoverQRScannerProps {
  isOpen: boolean;
  lang: Lang;
  shipment: WabotiShipment | null;
  activeQrPayload?: string;
  onClose: () => void;
  onConfirmDelivery: (
    shipmentId: string,
    payload: { code?: string; qrPayload?: string }
  ) => Promise<string | null>;
  onSuccess?: (shipmentId: string) => void;
}

function isWabotiHandoverPayload(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.startsWith('waboti://handover') || trimmed.startsWith('WBTQR-');
}

export const HandoverQRScanner: React.FC<HandoverQRScannerProps> = ({
  isOpen,
  lang,
  shipment,
  activeQrPayload,
  onClose,
  onConfirmDelivery,
  onSuccess,
}) => {
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [manualPayload, setManualPayload] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [cameraRetryKey, setCameraRetryKey] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const processingRef = useRef(false);
  const lastInvalidScanRef = useRef<{ value: string; ts: number } | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const submitScannedPayload = useCallback(
    async (rawPayload: string) => {
      if (!shipment || processingRef.current) return;
      const trimmed = rawPayload.trim();
      if (!trimmed) {
        setScanError(
          lang === 'ar'
            ? 'يرجى توجيه الكاميرا نحو رمز QR أو لصق محتواه أولاً.'
            : 'Please point the camera at a QR code or paste its payload first.'
        );
        return;
      }

      if (!isWabotiHandoverPayload(trimmed)) {
        const now = Date.now();
        const prev = lastInvalidScanRef.current;
        if (!prev || prev.value !== trimmed || now - prev.ts > 2000) {
          lastInvalidScanRef.current = { value: trimmed, ts: now };
          setScanError(
            lang === 'ar'
              ? 'هذا الرمز ليس بطاقة تسليم وبوتي صالحة. وجّه الكاميرا نحو رمز QR الخاص بالشحنة.'
              : 'This QR code is not a valid Waboti handover pass. Point the camera at the receiver’s handover QR.'
          );
        }
        return;
      }

      processingRef.current = true;
      setVerifying(true);
      setScanError(null);
      try {
        const err = await onConfirmDelivery(shipment.id, { qrPayload: trimmed });
        if (err) {
          setScanError(err);
          processingRef.current = false;
        } else {
          stopCamera();
          setConfirmed(true);
          onSuccess?.(shipment.id);
          window.setTimeout(() => {
            onClose();
          }, 950);
        }
      } catch {
        setScanError(
          lang === 'ar'
            ? 'حدث خطأ غير متوقع أثناء التحقق من رمز QR. يرجى المحاولة مجدداً.'
            : 'Unexpected error while verifying the handover QR. Please try again.'
        );
        processingRef.current = false;
      } finally {
        setVerifying(false);
      }
    },
    [lang, onClose, onConfirmDelivery, onSuccess, shipment, stopCamera]
  );

  // Close modal on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !verifying) {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, stopCamera, verifying]);

  // Reset transient state when modal opens/closes
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      processingRef.current = false;
      setManualPayload('');
      setScanError(null);
      setCameraError(null);
      setConfirmed(false);
      setVerifying(false);
      return;
    }
    processingRef.current = false;
    setConfirmed(false);
    setScanError(null);
    setManualPayload('');
  }, [isOpen, shipment?.id, stopCamera]);

  // Start device camera & continuous QR frame scanning loop
  useEffect(() => {
    if (!isOpen || !shipment || confirmed) return;

    let cancelled = false;
    setCameraState('starting');
    setCameraError(null);

    const startCameraAndScanner = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraState('error');
          setCameraError(
            lang === 'ar'
              ? 'هذا المتصفح لا يدعم تشغيل الكاميرا مباشرة. يمكنك لصق محتوى QR الممسوح أدناه.'
              : 'This browser does not support direct camera access. You can paste the scanned QR payload below.'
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
        if (!cancelled) {
          setCameraState('error');
          setCameraError(
            lang === 'ar'
              ? 'يتطلب فتح الكاميرا اتصالاً آمناً (HTTPS).'
              : 'Opening the camera requires a secure (HTTPS) connection.'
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
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback to any available camera when facingMode constraint is unavailable (e.g. desktop webcam)
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (cancelled) {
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
        setCameraState('active');

        const win = window as unknown as { BarcodeDetector?: BarcodeDetectorConstructorLike };
        let nativeDetector: BarcodeDetectorLike | null = null;
        if (win.BarcodeDetector) {
          try {
            nativeDetector = new win.BarcodeDetector({ formats: ['qr_code'] });
          } catch {
            nativeDetector = null;
          }
        }

        let lastScanAt = 0;
        const scanFrame = async (timestamp: number) => {
          if (cancelled || processingRef.current) return;

          const currentVideo = videoRef.current;
          if (
            currentVideo &&
            currentVideo.readyState >= 2 &&
            currentVideo.videoWidth > 0 &&
            currentVideo.videoHeight > 0 &&
            timestamp - lastScanAt >= 260
          ) {
            lastScanAt = timestamp;
            let detectedValue: string | null = null;

            // 1. Native BarcodeDetector when available
            if (nativeDetector) {
              try {
                const results = await nativeDetector.detect(currentVideo);
                if (results[0]?.rawValue) {
                  detectedValue = results[0].rawValue.trim();
                }
              } catch {
                // Fall through to universal jsQR canvas decoding
              }
            }

            // 2. Universal canvas + jsQR fallback (works across Chrome, Safari, Firefox, WebViews)
            if (!detectedValue) {
              const canvas = canvasRef.current;
              if (canvas) {
                const targetWidth = Math.min(currentVideo.videoWidth, 640);
                const scale = targetWidth / currentVideo.videoWidth;
                const targetHeight = Math.max(1, Math.round(currentVideo.videoHeight * scale));
                if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
                  canvas.width = targetWidth;
                  canvas.height = targetHeight;
                }
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                if (ctx) {
                  ctx.drawImage(currentVideo, 0, 0, targetWidth, targetHeight);
                  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
                  const decoded = jsQR(imageData.data, targetWidth, targetHeight, {
                    inversionAttempts: 'dontInvert',
                  });
                  if (decoded?.data) {
                    detectedValue = decoded.data.trim();
                  }
                }
              }
            }

            if (detectedValue && !cancelled) {
              await submitScannedPayload(detectedValue);
            }
          }

          if (!cancelled && !processingRef.current) {
            rafRef.current = window.requestAnimationFrame((ts) => {
              void scanFrame(ts);
            });
          }
        };

        rafRef.current = window.requestAnimationFrame((ts) => {
          void scanFrame(ts);
        });
      } catch (err) {
        if (cancelled) return;
        const errName = (err as { name?: string })?.name || '';
        setCameraState('error');
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setCameraError(
            lang === 'ar'
              ? 'تم رفض إذن الكاميرا في المتصفح. اضغط على أيقونة القفل بجوار شريط العنوان واسمح بالوصول إلى الكاميرا ثم أعد المحاولة.'
              : 'Camera permission was denied. Allow Camera access from your browser site settings and retry.'
          );
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          setCameraError(
            lang === 'ar'
              ? 'لم يتم العثور على كاميرا متصلة على هذا الجهاز. يمكنك لصق محتوى QR أدناه.'
              : 'No camera device was detected. You can paste the scanned QR payload below.'
          );
        } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          setCameraError(
            lang === 'ar'
              ? 'الكاميرا مستخدمة حالياً من تطبيق آخر. أغلق التطبيق الآخر ثم أعد المحاولة.'
              : 'The camera is currently in use by another application. Close it and retry.'
          );
        } else {
          setCameraError(
            lang === 'ar'
              ? 'تعذر تشغيل الكاميرا الآن. تحقق من صلاحية الكاميرا أو الصق محتوى QR أدناه.'
              : 'Could not start the camera right now. Check camera permissions or paste the QR payload below.'
          );
        }
      }
    };

    void startCameraAndScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, shipment, facingMode, cameraRetryKey, confirmed, lang, stopCamera, submitScannedPayload]);

  useDialog(isOpen, onClose);
  if (!isOpen || !shipment) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        lang === 'ar'
          ? `ماسح رمز QR لتسليم الشحنة ${shipment.id}`
          : `Handover QR Scanner for shipment ${shipment.id}`
      }
      data-testid="handover-qr-scanner-modal"
      onClick={() => {
        if (!verifying) {
          stopCamera();
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-[#0B1528] px-5 py-4 text-white">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F5D061]">
              <QrCode className="h-4 w-4 shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'ماسح التسليم اللاتلامسي — وبوتي'
                  : 'Waboti Contactless Handover Scanner'}
              </span>
            </div>
            <h3 className="text-sm sm:text-base font-bold leading-snug text-white truncate">
              {lang === 'ar' ? shipment.itemTitleAr : shipment.itemTitleEn}{' '}
              <span className="font-mono-num text-xs font-normal text-slate-300">
                ({shipment.id})
              </span>
            </h3>
          </div>
          <button
            type="button"
            disabled={verifying}
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label={lang === 'ar' ? 'إغلاق الماسح' : 'Close QR Scanner'}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors shrink-0 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {confirmed ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-6 py-10 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-600 text-white">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div className="text-base font-bold text-emerald-950">
                {lang === 'ar'
                  ? 'تم التحقق وإتمام التسليم اللاتلامسي بنجاح'
                  : 'Contactless Handover Confirmed'}
              </div>
              <p className="text-xs text-emerald-800">
                {lang === 'ar'
                  ? 'تم توثيق الاستلام وإخلاء عهدة وبوتي وإلغاء رمز QR فوراً.'
                  : 'Delivery verified, Waboti custody released, and single-use QR invalidated.'}
              </p>
            </div>
          ) : (
            <>
              {/* Live Device Camera Viewport */}
              <div className="relative overflow-hidden rounded-xl bg-slate-950 aspect-[4/3] flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`h-full w-full object-cover ${cameraState === 'active' ? 'opacity-100' : 'opacity-0'}`}
                />
                <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

                {cameraState === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white">
                    <Loader2 className="h-7 w-7 animate-spin text-[#F5D061]" />
                    <span className="text-xs font-medium text-slate-200">
                      {lang === 'ar' ? 'جارٍ تشغيل الكاميرا...' : 'Starting device camera...'}
                    </span>
                  </div>
                )}

                {cameraState === 'active' && (
                  <>
                    {/* Viewfinder Reticle */}
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="relative h-48 w-48 rounded-2xl border-2 border-[#F5D061] shadow-[0_0_0_9999px_rgba(7,17,33,0.5)]">
                        <div className="absolute inset-x-3 top-1/2 h-0.5 bg-emerald-400/80 animate-pulse" />
                      </div>
                    </div>

                    {/* Top Camera Overlay Controls */}
                    <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-white">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                        {verifying
                          ? lang === 'ar'
                            ? 'جارٍ التحقق...'
                            : 'Verifying...'
                          : lang === 'ar'
                            ? 'الكاميرا نشطة — وجّه نحو QR المستلم'
                            : 'Camera live — align receiver QR'}
                      </span>

                      <button
                        type="button"
                        onClick={() =>
                          setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                        }
                        title={lang === 'ar' ? 'تبديل الكاميرا' : 'Switch Camera'}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-900 transition-colors"
                      >
                        <SwitchCamera className="h-3.5 w-3.5 text-[#F5D061]" />
                        <span>{lang === 'ar' ? 'تبديل' : 'Flip'}</span>
                      </button>
                    </div>
                  </>
                )}

                {cameraState === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center bg-slate-900 text-white">
                    <ShieldAlert className="h-8 w-8 text-amber-400 shrink-0" />
                    <p className="text-xs leading-relaxed text-slate-200 max-w-sm">
                      {cameraError}
                    </p>
                    <button
                      type="button"
                      onClick={() => setCameraRetryKey((k) => k + 1)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{lang === 'ar' ? 'إعادة فتح الكاميرا' : 'Retry Camera'}</span>
                    </button>
                  </div>
                )}
              </div>

              {scanError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
                >
                  <ShieldAlert className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <span>{scanError}</span>
                </div>
              )}

              {/* Optional same-device active QR shortcut for quick demo verification */}
              {activeQrPayload && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs">
                  <span className="text-emerald-900 font-medium">
                    {lang === 'ar'
                      ? 'يوجد رمز QR نشط لهذه الشحنة على نفس الجهاز:'
                      : 'An active handover QR is issued for this shipment on this device:'}
                  </span>
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => void submitScannedPayload(activeQrPayload)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <ScanLine className="h-3.5 w-3.5" />
                    <span>
                      {lang === 'ar' ? 'تأكيد مسح الرمز النشط' : 'Confirm Active QR'}
                    </span>
                  </button>
                </div>
              )}

              {/* Paste Scanned Payload Fallback */}
              <div className="space-y-1.5 border-t border-slate-100 pt-3">
                <label
                  htmlFor="waboti-qr-manual-payload"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                >
                  <Camera className="h-3.5 w-3.5 text-slate-500" />
                  <span>
                    {lang === 'ar'
                      ? 'أو الصق محتوى رمز QR الممسوح للتحقق المباشر:'
                      : 'Or paste a scanned QR payload to verify directly:'}
                  </span>
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="waboti-qr-manual-payload"
                    type="text"
                    value={manualPayload}
                    onChange={(e) => {
                      setManualPayload(e.target.value);
                      if (scanError) setScanError(null);
                    }}
                    placeholder={
                      lang === 'ar'
                        ? 'waboti://handover?shipment=...&token=WBTQR-...'
                        : 'waboti://handover?shipment=...&token=WBTQR-...'
                    }
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono-num text-xs focus:border-slate-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={verifying || !manualPayload.trim()}
                    onClick={() => void submitScannedPayload(manualPayload)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap"
                  >
                    {verifying ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ScanLine className="h-3.5 w-3.5 text-[#F5D061]" />
                    )}
                    <span>{lang === 'ar' ? 'تحقق وأتمم التسليم' : 'Verify & Handover'}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
