import type { PlatformSnapshot, ServerAccountSession } from '../src/types.ts';
function demoQualification(text: string, lang: 'ar' | 'en'): string {
  // Existing persisted demo records can predate the qualified-demo wording.
  const description = text.replace(/\bKYC[-\s]+verified(?:\s+(?:identity|member))?\b/gi, '')
    .replace(/عضو موثق الهويه|عضو موثق الهوية|هويه موثقه|هوية موثقة|\(KYC\)/gi, '')
    .replace(/^[\s—–:,-]+|[\s—–:,-]+$/g, '');
  const label = lang === 'ar' ? 'بيانات تجريبية — حالة مؤهل وتوثيق مفترضة' : 'Demo data — assumed qualification and verification';
  return description ? `${label}: ${description}` : label;
}
export function publicSnapshot(snapshot: PlatformSnapshot, session: ServerAccountSession | null): PlatformSnapshot {
  return { ...snapshot, listings: snapshot.listings.map(item => ({
    ...item, ownerAccountId: session ? item.ownerAccountId : undefined,
    lat: !session && typeof item.lat === "number" && Number.isFinite(item.lat) ? Math.round(item.lat * 100) / 100 : item.lat,
    lng: !session && typeof item.lng === "number" && Number.isFinite(item.lng) ? Math.round(item.lng * 100) / 100 : item.lng,
    ...(item.isDemoData ? {
      providerQualificationsAr: item.providerQualificationsAr ? demoQualification(item.providerQualificationsAr, 'ar') : undefined,
      providerQualificationsEn: item.providerQualificationsEn ? demoQualification(item.providerQualificationsEn, 'en') : undefined,
      cancellationRuleAr: item.cancellationRuleAr ? `شرط افتراضي في السيناريو التجريبي: ${item.cancellationRuleAr}` : undefined,
      cancellationRuleEn: item.cancellationRuleEn ? `Assumed demo scenario term: ${item.cancellationRuleEn}` : undefined,
    } : {}),
  })) };
}
