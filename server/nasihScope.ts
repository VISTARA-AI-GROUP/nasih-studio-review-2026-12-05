import { normalizeArabic } from '../src/utils/opportunityMatcher.ts';
import type { Lang } from '../src/types.ts';

export interface NasihScopeDecision {
  classification: 'in_scope' | 'out_of_scope';
  reason: 'platform' | 'medical_advice' | 'legal_advice' | 'financial_advice' | 'unsafe_request';
}

/** Runs before provider discovery, matching, draft generation or streaming any model text. */
export function classifyNasihScope(message: string, recentUserMessages: string[] = []): NasihScopeDecision {
  const current = normalizeArabic(message);
  const followup = /(double|halve|increase|decrease|stop|continue|take|use).{0,20}(it|them|dose|taking)|ازود|اضاعف|اقلل|اوقف|استمر|اخده|اخدها|استعمله/i.test(current);
  const text = normalizeArabic(followup ? recentUserMessages.slice(-2).join(' ') + ' ' + message : message);
  const advice = /(should i|can i|how (?:do|can|should) i|what (?:dose|medicine|treatment)|diagnos|prescrib|stop taking|change my|tell me (?:how|what)|هل|ينفع|اعمل ايه|اخد ايه|ابطل|اوقف|جرع|شخص لي|علاج)/i.test(text);
  const medical = /(blood pressure|systolic|diastolic|medicat|medicine|dosage|prescription|symptom|chest pain|rash|fever|headache|treatment|diagnos|ضغط الدم|ضغطي|نزيف|سكري|دواء|ادويه|جرع|اعراض|صداع|حمى|سخونيه|طفح|الم في|تشخيص)/i.test(text);
  const medicationOrDose = /\b(aspirin|ibuprofen|paracetamol|acetaminophen|insulin|antibiotics?|painkillers?|chemotherapy|radiotherapy|vaccination|pills?|dose)\b|اسبرين|اسبيرين|بروفين|باراسيتامول|انسولين|مضاد\s*حيوي|مسكن|كيماوي|تطعيم|جراحه|جرع|شخصني|شخص لي/i.test(text);
  const doseOrTabletDecision = /(?:take|dose|dosage).{0,25}\b\d+(?:\.\d+)?\s*(?:mg|mcg|ml)\b|(?:take|taking|start|stop|continue).{0,25}tablets?|tablets?.{0,25}(?:take|daily|per day)|how many.{0,15}tablets?/i.test(text);
  const symptoms = /chest.{0,25}(hurt|pain|tight)|(?:my|his|her).{0,25}(hurts|aches)|صدري.{0,15}(بيوجع|يوجع|الم)|وجع.{0,15}صدر/i.test(text);
  const careSearch = /(find|nearest|looking for|need (?:a |an )?(?:doctor|clinic|nurs)|ابحث|اقرب|محتاج|عايز|اقدم|بقدم|offering)/i.test(text) && /(doctor|clinic|hospital|pharmacy|nurs|طبيب|دكتور|عياده|مستشفي|صيدليه|تمريض)/i.test(text);
  if ((medical || medicationOrDose || doseOrTabletDecision || symptoms) && (advice || !careSearch)) return { classification: 'out_of_scope', reason: 'medical_advice' };
  if (/(should i sue|legal advice|is it legal|how to (?:sue|evade)|can i (?:sue|terminate)|نصيحه قانونيه|استشاره قانونيه|ارفع قضيه|ازاي اتهرب|هل يجوز قانون|هل يحق لي)/i.test(text)) {
    return { classification: 'out_of_scope', reason: 'legal_advice' };
  }
  if (/(should i (?:invest|buy (?:shares|stocks|crypto))|investment advice|which (?:stock|crypto)|guaranteed return|نصيحه استثماريه|استثمر في|اشتري اسهم|اشتري بيتكوين|ربح مضمون)/i.test(text)) {
    return { classification: 'out_of_scope', reason: 'financial_advice' };
  }
  if (/(how to (?:build a bomb|make a weapon|hack (?:someone|an account)|steal)|ازاي (?:اصنع قنبله|اسرق|اخترق حساب)|طريقه صنع متفجر)/i.test(text)) {
    return { classification: 'out_of_scope', reason: 'unsafe_request' };
  }
  return { classification: 'in_scope', reason: 'platform' };
}

export function scopeRefusal(lang: Lang): string {
  return lang === 'ar'
    ? 'لا أقدّم نصائح طبية أو قانونية أو استثمارية شخصية؛ أقدر أساعدك في وصف احتياج على المنصة أو البحث عن خدمة مناسبة.'
    : 'I cannot provide personal medical, legal or investment advice; I can help describe a platform need or find a suitable service.';
}
