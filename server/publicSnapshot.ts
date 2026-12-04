import type { PlatformSnapshot, ServerAccountSession } from '../src/types.ts';
export function publicSnapshot(snapshot: PlatformSnapshot, session: ServerAccountSession | null): PlatformSnapshot {
  return { ...snapshot, listings: snapshot.listings.map(item => ({
    ...item, ownerAccountId: session ? item.ownerAccountId : undefined,
    lat: !session && typeof item.lat === "number" && Number.isFinite(item.lat) ? Math.round(item.lat * 100) / 100 : item.lat,
    lng: !session && typeof item.lng === "number" && Number.isFinite(item.lng) ? Math.round(item.lng * 100) / 100 : item.lng,
    ...(item.isDemoData ? {
      providerQualificationsAr: item.providerQualificationsAr ? `بيانات تجريبية — حالة مؤهل وتوثيق مفترضة: ${item.providerQualificationsAr}` : undefined,
      providerQualificationsEn: item.providerQualificationsEn ? `Demo data — assumed qualification and verification: ${item.providerQualificationsEn}` : undefined,
      cancellationRuleAr: item.cancellationRuleAr ? `شرط افتراضي في السيناريو التجريبي: ${item.cancellationRuleAr}` : undefined,
      cancellationRuleEn: item.cancellationRuleEn ? `Assumed demo scenario term: ${item.cancellationRuleEn}` : undefined,
    } : {}),
  })) };
}
