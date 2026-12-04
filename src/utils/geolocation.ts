import type { Lang } from '../types.ts';

// A timeout or unavailable location is not evidence that permission was denied.
export function geolocationErrorMessage(code: number, lang: Lang): string {
  if (code === 1) {
    return lang === 'ar'
      ? 'لم يتم السماح بالوصول إلى الموقع. راجع إذن الموقع في المتصفح وإعدادات الجهاز.'
      : 'Location access was denied. Check the browser permission and device location settings.';
  }
  if (code === 2) {
    return lang === 'ar'
      ? 'تعذر الحصول على موقعك حالياً. تحقق من خدمة الموقع والاتصال، ثم حاول مجدداً أو اختر نقطة بداية.'
      : 'Your location is currently unavailable. Check location services and connectivity, then retry or choose an origin.';
  }
  if (code === 3) {
    return lang === 'ar'
      ? 'انتهت مهلة تحديد الموقع. حاول مجدداً أو اختر نقطة بداية.'
      : 'Location lookup timed out. Retry or choose an origin.';
  }
  return lang === 'ar'
    ? 'تعذر تحديد الموقع. حاول مجدداً أو اختر نقطة بداية.'
    : 'Could not determine your location. Retry or choose an origin.';
}

export const LOCATION_REQUEST_OPTIONS: PositionOptions = {
  enableHighAccuracy: false,
  timeout: 15_000,
  maximumAge: 60_000,
};
