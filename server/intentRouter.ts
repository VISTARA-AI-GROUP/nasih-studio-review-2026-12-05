import type { Lang, NasihMatchStatus } from '../src/types.ts';
import { inferSemanticDomains, normalizeArabic, type SemanticDomain } from '../src/utils/opportunityMatcher.ts';
import { isNebuConceptInquiry } from './nebuGuidance.ts';

export type NasihExecutionMode =
  | 'local_service'
  | 'web_research'
  | 'maps_grounding'
  | 'multimodal_fast'
  | 'standard_chat';

export type NasihUserIntentKind =
  | 'greeting'
  | 'platform_inquiry'
  | 'local_service_request'
  | 'research_valuation'
  | 'need_request'
  | 'value_offer'
  | 'capability_discovery'
  | 'medical_guidance'
  | 'question';

export type NasihResearchScope = 'internal_only' | 'external_only' | 'hybrid' | 'none';

export type NasihImagePurpose =
  | 'local_service_repair'
  | 'valuation_research'
  | 'opportunity_discovery'
  | 'diagnostic_advice'
  | null;

export interface NasihIntentClassification {
  mode: NasihExecutionMode;
  userIntentKind: NasihUserIntentKind;
  researchScope: NasihResearchScope;
  imagePurpose: NasihImagePurpose;
  isLocalService: boolean;
  isEmergency: boolean;
  isGreeting: boolean;
  isPlatformInquiry: boolean;
  isResearchQuery: boolean;
  isMedicalOrHealthQuery: boolean;
  lang: Lang;
  isEgyptianArabic: boolean;
  serviceQuery: string;
  locationText: string | null;
  isNearMe: boolean;
  needsExternalSearch: boolean;
  needsClarification: boolean;
  clarificationReason: 'missing_location' | 'missing_item_details' | 'ambiguous_request' | null;
  clarificationQuestionAr?: string;
  clarificationQuestionEn?: string;
  detectedCapabilities: string[];
  detectedNeeds: string[];
  semanticDomains: SemanticDomain[];
  confidence: 'high' | 'medium';
  reason: string;
}

const EGYPTIAN_ARABIC_CUE_RE =
  /(عايز|عايزة|عاوز|عاوزه|عربيتي|عربيه|عربية|العربية|ازيك|إزيك|إزاي|ازاي|دلوقتي|قدام|جنب|عندي|محتاج|محتاجه|بسرعه|بسرعة|مش شغال|مش بتدور|مابيدورش|عطلت|وقفت|فصلت|بتعمل ايه|فني|كهربائي|ميكانيكي|عفشجي|سمكري|كوتش|بنشر|ونش|بكام|يسوى|فايض|فائض|مش بستخدمه|على طريقي|في طريقي|ممكن ابدل|أبدل|بدل)/i;

const EMERGENCY_RE =
  /(?:^|[\s،,!.؟?])(طوارئ|طارئ|عاجل|بسرعة|بسرعه|حالاً|حالا|فوراً|فورا|انقاذ|إنقاذ|عطلت|اتعطلت|وقفت|فصلت|ونش|مقطوع|بنشر|إسعاف|اسعاف|نزيف|ألم حاد|اختناق|emergency|urgent|urgently|immediately|asap|right now|stuck|stranded|broke down|broken down|breakdown|dead battery|chest pain)(?=$|[\s،,!.؟?])/i;

const LOCAL_SERVICE_TRADE_RE =
  /(كهربائي\s*(?:منازل|منزلي|بيوت|شقق|سيارات|عربيات)?|كهرباء\s*سيارات|ميكانيكي|ميكانيكا|عفشجي|سمكري|سروجي|كوتش|كاوتش|بنشر|زجاج\s*سيارات|بطارية\s*سيارة|بطاريه\s*سياره|دينامو|مارش|ونش|إنقاذ\s*طريق|انقاذ\s*طريق|ورشة|مركز\s*صيانة|مركز\s*خدمة|توكيل|صيانة\s*تكييف|فني\s*تكييف|فني\s*غسالات|فني\s*ثلاجات|سباك|سباكة|نجار|نقاش|حداد|ألوميتال|صيانة\s*لابتوب|صيانة\s*موبايل|صيدلية|مستشفى|عيادة|أقرب\s*دكتور|محل|جراج|كافيه|مطعم|auto electrician|car electrician|car mechanic|auto mechanic|car repair|auto repair|garage|workshop|roadside|tow truck|tire shop|battery replacement|home electrician|electrician|mechanic|plumber|carpenter|locksmith|ac repair|hvac|appliance repair|laptop repair|phone repair|pharmacy|clinic|hospital|repair shop|service center)/i;

const LOCAL_SERVICE_PROBLEM_FRAME_RE =
  /(العربية|عربيتي|سيارتي|السيارة|الموتور|البطارية|الدينامو|المارش|الفرامل|التكييف|الغسالة|الثلاجة|السباكة|الحنفية|الماسورة|البانيو|السخان|القاطع|الكهربا|الشاشة|الكاوتش|car|vehicle|engine|battery|alternator|starter|tire|brakes|truck|ac|air conditioner|pipe|faucet|sink|leak|washer|fridge|circuit breaker)/i;

const LOCAL_SERVICE_NEED_ACTION_RE =
  /(عطل|عطلت|وقف|وقفت|فصل|فصلت|مشكلة|مكسور|بايظ|باظت|بيسرب|تسريب|مابيدورش|مش بتدور|مش شغال|شياط|ماس كهربائي|تصليح|اصلاح|إصلاح|صيانة|كشف|فحص|محتاج حد|عايز حد|أقرب|اقرب|قريب|جنب|قدام|عندي في|fix|repair|broken|leaking|won't start|died|dead|service|near|nearby|closest|around)/i;

const NEAR_ME_RE =
  /(قريب مني|اقرب|أقرب|بالقرب مني|جنبي|حولي|موقعي الحالي|موقعي|near me|nearby|closest|around me|my location|current location)/i;

const GREETING_RE =
  /^(?:مرحبا|مرحباً|اهلا|أهلا|أهلاً|اهلاً|السلام عليكم|وعليكم السلام|ازيك|إزيك|ازي حضرتك|أخبارك|صباح الخير|مساء الخير|شكرا|شكراً|تمام|حاضر|يسعد صباحك|يسعد مساك|hello|hi|hey|good morning|good evening|thanks|thank you|ok|okay)(?:[\s،,!.؟?]*)$/i;

const PLATFORM_INQUIRY_RE =
  /(إزاي|ازاي|كيف|تطبيق|منصة|استفيد|أستفيد|شرح|حاجاتي|محتاجاتي|نبو|رصيد|محفظ|ضمان|وبوتي|ماعت|دائرتي|شحن المحفظة|تحويل نبو|فكره|فكرة|مين انت|من أنت|بتعمل ايه|بتعمل إيه|how does|how to use|what is|about the app|nebu|wallet|waboti|maat|escrow)/i;

const RESEARCH_QUERY_RE =
  /(لوحة|لوحات|ايفازوفسكي|أيفازوفسكي|فنان|رسام|مزاد|مزادات|سوثبي|كريستيز|بونهامز|تحفة|تحف|أنتيك|أنتيكات|تقييم|تثمين|قيمة|سعر|أسعار|تساوي|يساوي|بكام|مقارنة|قارن|جاليري|متحف|مواصفات|ابحث على الإنترنت|ابحث في جوجل|aivazovsky|painting|artwork|fine art|antique|collectible|auction|sotheby|christie|bonhams|apprais|authent|worth|value|price|compare|market|gallery|museum|manufacturer|specs|search online|web search)/i;

const MEDICAL_HEALTH_RE =
  /(ألم|وجع|صداع|سخونية|حمى|ضغط الدم|السكر|دواء|أدوية|جرعة|علاج|تشخيص|أعراض|تحليل طبي|أشعة|كحة|ضيق تنفس|حساسية|التهاب|عيادة|طبيب|دكتور|مريض|حالة صحية|symptom|symptoms|diagnosis|diagnose|medication|medicine|dosage|prescription|fever|headache|chest pain|blood pressure|diabetes|medical advice|illness|treatment)/i;

const OPPORTUNITY_DISCOVERY_CUES_RE =
  /(عندي|معايا|بمتلك|أمتلك|أقدر|استطيع|أستطيع|فاضي|متاح عندي|مساحة|مكتب فاضي|قاعة|ساعات|وقت فراغ|خبرة|مهارة|أجيد|بعرف|توصيلة|في طريقي|معدات|للبيع|للتبادل|بدل|محتاج|عايز أبدل|عايز أعرض|أعرض|نستفيد|استثمار|طاقة|فريق|كوتش|تدريب|i have|i offer|available|spare time|free hours|skill|expertise|consulting|unused|extra space|storage|studio|room|capacity|team|swap|barter|trade|exchange|listing|offer)/i;

// Extract location candidate phrases accurately without hardcoded city substitution.
// Composite regions like "القاهرة الكبرى" or "القاهرة الجديدة" MUST precede bare "القاهرة" / "الجيزة".
const EXPLICIT_LOCATION_PATTERNS: Array<{ rx: RegExp; clean: string }> = [
  { rx: /(القاهرة\s*الكبرى|القاهره\s*الكبري)/i, clean: 'القاهرة الكبرى' },
  { rx: /\b(greater\s*cairo|cairo\s*metro)\b/i, clean: 'Greater Cairo' },
  { rx: /((?:بوابة\s*)?دريم\s*(?:3|٣)|دريم\s*لاند|دريم\s*بارك)/i, clean: 'دريم 3 (دريم لاند — 6 أكتوبر)' },
  { rx: /\b((?:gate\s*)?dream\s*(?:3|three)|dreamland|dream\s*park)\b/i, clean: 'Dream 3, Dreamland, 6th of October' },
  { rx: /(حدائق\s*الأهرام|حدائق\s*الاهرام)/i, clean: 'حدائق الأهرام — الجيزة' },
  { rx: /\b(hadaeq\s*al[\s-]*ahram|hadayek\s*al[\s-]*ahram|pyramids\s*gardens)\b/i, clean: 'Hadaeq Al-Ahram, Giza' },
  { rx: /(القرية\s*الذكية|القريه\s*الذكيه)/i, clean: 'القرية الذكية — الجيزة' },
  { rx: /\b(smart\s*village)\b/i, clean: 'Smart Village, Giza' },
  { rx: /(الشيخ\s*زايد|مول\s*العرب|ميدان\s*جهينة|الحصري)/i, clean: 'الشيخ زايد / 6 أكتوبر' },
  { rx: /\b(sheikh\s*zayed|6th\s*of\s*october|october\s*city|mall\s*of\s*arabia|juhayna)\b/i, clean: 'Sheikh Zayed / 6th of October' },
  { rx: /(6\s*أكتوبر|6\s*اكتوبر|السادس\s*من\s*أكتوبر)/i, clean: '6 أكتوبر — الجيزة' },
  { rx: /(التجمع\s*الخامس|القاهرة\s*الجديدة|القاهره\s*الجديده|شارع\s*التسعين|الرحاب|مدينتي)/i, clean: 'التجمع الخامس — القاهرة الجديدة' },
  { rx: /\b(new\s*cairo|fifth\s*settlement|tagamoa|rehab|madinaty)\b/i, clean: 'New Cairo' },
  { rx: /(مدينة\s*نصر|مدينه\s*نصر|مكرم\s*عبيد|عباس\s*العقاد)/i, clean: 'مدينة نصر — القاهرة' },
  { rx: /\b(nasr\s*city|makram\s*ebeid)\b/i, clean: 'Nasr City, Cairo' },
  { rx: /(مصر\s*الجديدة|مصر\s*الجديده|روكسي|هليوبوليس)/i, clean: 'مصر الجديدة — القاهرة' },
  { rx: /\b(heliopolis|roxy)\b/i, clean: 'Heliopolis, Cairo' },
  { rx: /(المعادي|دجلة\s*المعادي)/i, clean: 'المعادي — القاهرة' },
  { rx: /\b(maadi|degla)\b/i, clean: 'Maadi, Cairo' },
  { rx: /(الزمالك)/i, clean: 'الزمالك — القاهرة' },
  { rx: /\b(zamalek)\b/i, clean: 'Zamalek, Cairo' },
  { rx: /(المهندسين|الدقي|العجوزة|العجوزه)/i, clean: 'الدقي / المهندسين — الجيزة' },
  { rx: /\b(mohandessin|dokki|agouza)\b/i, clean: 'Dokki / Mohandessin, Giza' },
  { rx: /(الهرم|فيصل|المريوطية)/i, clean: 'الهرم / فيصل — الجيزة' },
  { rx: /\b(haram|faisal|mariouteya)\b/i, clean: 'Haram / Faisal, Giza' },
  { rx: /(حلوان|وسط\s*البلد|التحرير|رمسيس|شبرا|العباسية|عين\s*شمس|المرج)/i, clean: 'القاهرة' },
  { rx: /(الطريق\s*الدائري|الدائري|طريق\s*الواحات|محور\s*26\s*يوليو)/i, clean: 'الطريق الدائري / الواحات' },
  { rx: /\b(ring\s*road|wahat\s*road|26th\s*of\s*july)\b/i, clean: 'Ring Road / Wahat Road' },
  { rx: /(سموحة|الإسكندرية|الاسكندرية|سيدي\s*جابر)/i, clean: 'الإسكندرية' },
  { rx: /\b(alexandria|smouha|sidi\s*gaber)\b/i, clean: 'Alexandria' },
  { rx: /(المنصورة|الدقهلية)/i, clean: 'المنصورة — الدقهلية' },
  { rx: /\b(mansoura|dakahlia)\b/i, clean: 'Mansoura, Dakahlia' },
  { rx: /(الجيزة|الجيزه)/i, clean: 'الجيزة' },
  { rx: /\b(giza)\b/i, clean: 'Giza' },
  { rx: /(محافظة\s*القاهرة|القاهرة|القاهره)/i, clean: 'القاهرة' },
  { rx: /\b(cairo)\b/i, clean: 'Cairo' },
];

const NON_LOCATION_AR_CANDIDATE_RE =
  /^(مني|موقعي|موقعي\s+الحالي|هنا|الطريق|المنصة|حاجاتي|محتاجاتي|حالة|نفس|موضوع|مجال|البيت|الشغل|العمل|وقت|الوقت|التطبيق|الدائرة|السيارة|العربية|حوالي|قريب|طريقي|هذا|ذلك)(?:\s|$)/i;

export function extractLocationPhrase(message: string): string | null {
  for (const entry of EXPLICIT_LOCATION_PATTERNS) {
    const m = message.match(entry.rx);
    if (m?.[1]) return m[1].trim();
  }

  // Dynamic fallback extraction after Arabic or English spatial prepositions
  const enPrepositionMatch = message.match(
    /\b(?:near|in|around|at|by|close\s+to|next\s+to|outside)\s+([A-Za-z0-9][A-Za-z0-9\s'-]{2,42}?)(?=[,.!?]|$|\s+(?:now|please|asap|urgently|today|online|remote)\b)/i
  );
  if (enPrepositionMatch?.[1]) {
    const candidate = enPrepositionMatch[1].trim();
    if (
      !/^(me|here|my\s+location|current\s+location|the\s+moment|person|general|advance|arabic|english|cash|person\b|case|fact|order|total|detail|return)/i.test(
        candidate
      )
    ) {
      return candidate;
    }
  }

  const arPrepositionMatch = message.match(
    /(?:قريب\s+من|بالقرب\s+من|عند|قدام|جنب|أمام|في\s+منطقة|في\s+حي|في)\s+([\u0600-\u06FF0-9A-Za-z\s\-]{3,42}?)(?=[،,.؟?!]|$|\s+(?:حالا|حالاً|دلوقتي|بسرعة|بسرعه|طوارئ|لو\s+سمحت|من\s+فضلك|أونلاين|اونلاين))/i
  );
  if (arPrepositionMatch?.[1]) {
    const candidate = arPrepositionMatch[1].trim();
    if (!NON_LOCATION_AR_CANDIDATE_RE.test(candidate)) {
      return candidate;
    }
  }

  return null;
}

export function extractServiceIntentPhrase(
  message: string,
  locationText: string | null,
  lang: Lang
): string {
  const norm = normalizeArabic(message);
  // Preserve specific trades & automotive/home specialties without conflating them
  if (/كهربائي\s*(?:سيار|عربي)|كهرباء\s*(?:سيار|عربي)/.test(norm)) {
    return lang === 'ar' ? 'كهربائي سيارات' : 'car electrician';
  }
  if (/(?:car|auto|vehicle)\s*electrician|auto\s*electric/i.test(message)) {
    return lang === 'ar' ? 'كهربائي سيارات' : 'car electrician';
  }
  if (/كهربائي\s*(?:منازل|منزل|شقق|بيوت)|home\s*electrician/i.test(norm)) {
    return lang === 'ar' ? 'كهربائي منازل' : 'home electrician';
  }
  if (/ميكانيكي\s*(?:سيار|عربي)?/.test(norm)) {
    return lang === 'ar' ? 'ميكانيكي سيارات' : 'car mechanic';
  }
  if (/(?:car|auto|vehicle)\s*mechanic|auto\s*repair/i.test(message)) {
    return lang === 'ar' ? 'ميكانيكي سيارات' : 'auto mechanic';
  }
  if (/فني\s*(?:صيانة\s*)?تكييف|صيانة\s*تكييف|ac repair|hvac/i.test(norm)) {
    return lang === 'ar' ? 'فني صيانة تكييف' : 'AC repair technician';
  }
  if (/فني\s*(?:صيانة\s*)?غسالات|washer|washing machine/i.test(norm)) {
    return lang === 'ar' ? 'فني صيانة غسالات' : 'washing machine technician';
  }
  if (/سباك|سباكه|plumber/i.test(norm)) {
    return lang === 'ar' ? 'سباك' : 'plumber';
  }
  if (/نجار|carpenter/i.test(norm)) {
    return lang === 'ar' ? 'نجار' : 'carpenter';
  }
  if (/عفشجي/.test(norm)) return lang === 'ar' ? 'عفشجي سيارات' : 'car suspension repair';
  if (/سمكري/.test(norm)) return lang === 'ar' ? 'سمكري سيارات' : 'auto body repair';
  if (/كاوتش|بنشر|tire/i.test(norm)) return lang === 'ar' ? 'بنشر وإصلاح إطارات سيارات' : 'tire repair shop';
  if (/ونش\s*انقاذ|ونش|tow\s*truck|roadside/i.test(norm)) {
    return lang === 'ar' ? 'ونش إنقاذ سيارات' : 'roadside tow truck';
  }
  if (/صيدليه|pharmacy/i.test(norm)) return lang === 'ar' ? 'صيدلية' : 'pharmacy';
  if (/مستشفي|hospital/i.test(norm)) return lang === 'ar' ? 'مستشفى' : 'hospital';
  if (/عياده|clinic/i.test(norm)) return lang === 'ar' ? 'عيادة طبية' : 'medical clinic';

  // Clean general service phrasing while preserving the user's exact requested words
  let cleaned = message.trim();
  if (locationText) {
    cleaned = cleaned.replace(locationText, ' ');
  }
  cleaned = cleaned
    .replace(/(?:لو سمحت|من فضلك|عايز|عايزة|محتاج|محتاجة|ابحث عن|دور على|دورلي على|أقرب|اقرب|قريب من|بالقرب من|عند|قدام|جنب|في|طوارئ|بسرعة|بسرعه|حالا|حالاً|على خرائط جوجل|علي الخريطه|على الخريطة|please|i need|looking for|find|nearest|closest|near me|near|around|emergency|urgent|urgently|asap|on google maps|on maps)/gi, ' ')
    .replace(/[،,.؟?!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 3) {
    return cleaned.slice(0, 90);
  }
  return message.trim().slice(0, 90);
}

function detectValueCapabilities(message: string): string[] {
  const norm = normalizeArabic(message);
  const caps: string[] = [];
  // A profession or item named in a request belongs to the requested provider.
  // Only first-person possession/ability or an explicit offer establishes the
  // user's own available value; "need a teacher" is not "I am a teacher".
  const offersOwnValue =
    /(?:^|[\s،,.])(?:عندي|معايا|بمتلك|امتلك|لدي|لدينا|اقدر|استطيع|اجيد|بعرف|بشتغل|اقدم|بقدم|اعرض|للبيع|للتبادل|فائض|فايض|وقت فراغ|خبرتي|مهارتي|انا\s+(?:مدرس|مصمم|مبرمج|محاسب|مترجم)|i\s+(?:have|own|offer|can|teach|work)|we\s+(?:have|offer|can)|my\s+(?:skill|experience|spare)|spare\s+(?:time|room)|unused\s+|available\s+for)/i.test(norm);
  if (!offersOwnValue) return caps;
  if (/(عندي|معايا|بمتلك|أمتلك|مش بستخدم|فائض|فايض|كاميرا|لابتوب|موبايل|اثاث|مكتب|قاعه|مخزن|ورشه|سياره|عربيه|camera|laptop|furniture|unused|spare room|office|storage|venue|equipment)/i.test(norm)) {
    caps.push('assets_or_goods');
  }
  if (/(مهاره|اجيد|بعرف|اعرف|بشتغل|مصمم|مبرمج|محاسب|مدرس|مترجم|صيانه|skill|design|coding|teaching|translation|accounting|carpentry)/i.test(norm)) {
    caps.push('skills_or_services');
  }
  if (/(وقت فراغ|ساعات فاضيه|متفرغ|مجهود|توصيله|في طريقي|علي طريقي|مشوار يومي|spare time|free hours|commute|rideshare|ride share)/i.test(norm)) {
    caps.push('spare_time_effort');
  }
  if (/(استشاره|خبره|توجيه|اداره مشاريع|مراجعه|خطه|consulting|mentorship|advisory|expertise|project management)/i.test(norm)) {
    caps.push('expertise_knowledge');
  }
  if (/(فريق|شركه|جمعيه|مركز تدريب|طاقه استيعابيه|متطوعين|مؤسسه|capacity|team|training center|facility|institutional)/i.test(norm)) {
    caps.push('institutional_capacity');
  }
  return caps;
}

function detectNeeds(message: string): string[] {
  const norm = normalizeArabic(message);
  const needs: string[] = [];
  if (/(محتاج|عايز|عاوز|بدور علي|ابحث عن|ناقصني|نفسي اتعلم|عايز اطور|looking for|need|seeking|want to find)/i.test(norm)) {
    needs.push('explicit_need');
  }
  if (/(بدل|مقابل|تبادل|مقايضه|دائره|استبدل|swap|barter|exchange|trade|circle)/i.test(norm)) {
    needs.push('exchange_circle_intent');
  }
  return needs;
}

function detectItemDetailsSufficientForValuation(message: string, hasImages: boolean): boolean {
  if (hasImages) return true;
  const wordCount = message.trim().split(/\s+/).filter(Boolean).length;
  // Numbers, model names, years, artists, dimensions, or >= 7 words provide meaningful search handles
  if (/[0-9]{2,}|[A-Za-z]{3,}/.test(message) && wordCount >= 4) return true;
  return wordCount >= 7;
}

export function classifyNasihIntent(params: {
  message: string;
  history?: Array<{ role: 'user' | 'nasih'; text: string }>;
  lang: Lang;
  hasImages: boolean;
  hasUserCoords?: boolean;
  matchStatus?: NasihMatchStatus;
}): NasihIntentClassification {
  const msg = params.message.trim();
  const hasArabic = /[\u0600-\u06FF]/.test(msg);
  const lang: Lang = hasArabic ? 'ar' : params.lang === 'en' || /[A-Za-z]{3,}/.test(msg) ? 'en' : params.lang;
  const isEgyptianArabic = hasArabic && EGYPTIAN_ARABIC_CUE_RE.test(msg);
  const semanticDomains = inferSemanticDomains(msg);

  const isEmergency = EMERGENCY_RE.test(msg);
  const isNearMe = NEAR_ME_RE.test(msg);
  const locationText = extractLocationPhrase(msg);
  const isMedicalOrHealthQuery = MEDICAL_HEALTH_RE.test(msg);
  const detectedCapabilities = detectValueCapabilities(msg);
  const detectedNeeds = detectNeeds(msg);

  // 1. Short greeting / acknowledgement -> fast standard chat
  if (!params.hasImages && msg.length < 70 && GREETING_RE.test(msg)) {
    return {
      mode: 'standard_chat',
      userIntentKind: 'greeting',
      researchScope: 'none',
      imagePurpose: null,
      isLocalService: false,
      isEmergency: false,
      isGreeting: true,
      isPlatformInquiry: false,
      isResearchQuery: false,
      isMedicalOrHealthQuery: false,
      lang,
      isEgyptianArabic,
      serviceQuery: '',
      locationText: null,
      isNearMe: false,
      needsExternalSearch: false,
      needsClarification: false,
      clarificationReason: null,
      detectedCapabilities: [],
      detectedNeeds: [],
      semanticDomains,
      confidence: 'high',
      reason: 'Short greeting/acknowledgement',
    };
  }

  // 2. Semantic & lexical local-service detection (RUNS EVEN WHEN IMAGE IS ATTACHED so repair photos stay local_service!)
  const hasExplicitTrade = LOCAL_SERVICE_TRADE_RE.test(msg);
  const hasServiceDomain = semanticDomains.some(
    (d) =>
      d === 'automotive_service_repair' ||
      d === 'roadside_vehicle_emergency' ||
      d === 'appliances_hvac'
  );
  const hasHealthFacilityNeed =
    semanticDomains.includes('medical_health') &&
    /(صيدلية|مستشفى|عيادة|أقرب|pharmacy|hospital|clinic|near|in )/i.test(msg);
  const hasSemanticProblemFrame =
    LOCAL_SERVICE_PROBLEM_FRAME_RE.test(msg) && (LOCAL_SERVICE_NEED_ACTION_RE.test(msg) || isEmergency);
  const hasSpatialServiceNeed =
    Boolean(locationText || isNearMe) &&
    (LOCAL_SERVICE_NEED_ACTION_RE.test(msg) ||
      hasExplicitTrade ||
      hasHealthFacilityNeed ||
      isEmergency ||
      /حد |someone |shop|center|service|مركز|محل|ورشة|شركة/.test(msg)) &&
    !/(أعراض|تشخيص|جرعة|دواء|صداع|سخونية|symptom|diagnos|dosage)/i.test(msg);

  const isMapsVenueAsk =
    /(خرائط جوجل|خريطة جوجل|على الخريطة|علي الخريطه|google maps|on maps|directions to)/i.test(msg);

  if (hasExplicitTrade || hasServiceDomain || hasHealthFacilityNeed || hasSemanticProblemFrame || hasSpatialServiceNeed || isMapsVenueAsk) {
    const serviceQuery = extractServiceIntentPhrase(msg, locationText, lang);
    const missingLocation = !locationText && !isNearMe && !params.hasUserCoords;
    return {
      mode: 'local_service',
      userIntentKind: 'local_service_request',
      researchScope: 'hybrid',
      imagePurpose: params.hasImages ? 'local_service_repair' : null,
      isLocalService: true,
      isEmergency,
      isGreeting: false,
      isPlatformInquiry: false,
      isResearchQuery: false,
      isMedicalOrHealthQuery,
      lang,
      isEgyptianArabic,
      serviceQuery,
      locationText,
      isNearMe,
      needsExternalSearch: true,
      needsClarification: missingLocation,
      clarificationReason: missingLocation ? 'missing_location' : null,
      clarificationQuestionAr: missingLocation
        ? `ممكن تحدد منطقتك أو أقرب معلم جنبك عشان أقدر أدورلك على ${serviceQuery} في نطاقك؟`
        : undefined,
      clarificationQuestionEn: missingLocation
        ? `Which neighborhood or landmark are you near so I can search for ${serviceQuery} around you?`
        : undefined,
      detectedCapabilities,
      detectedNeeds,
      semanticDomains,
      confidence: hasExplicitTrade || hasServiceDomain ? 'high' : 'medium',
      reason: 'Local service / repair / physical location intent detected',
    };
  }

  // 3. Medical guidance (non-facility symptom/medication questions) -> standard_chat with mandatory medical boundary
  if (isMedicalOrHealthQuery && !params.hasImages) {
    return {
      mode: 'standard_chat',
      userIntentKind: 'medical_guidance',
      researchScope: 'none',
      imagePurpose: null,
      isLocalService: false,
      isEmergency,
      isGreeting: false,
      isPlatformInquiry: false,
      isResearchQuery: false,
      isMedicalOrHealthQuery: true,
      lang,
      isEgyptianArabic,
      serviceQuery: '',
      locationText,
      isNearMe,
      needsExternalSearch: false,
      needsClarification: false,
      clarificationReason: null,
      detectedCapabilities,
      detectedNeeds,
      semanticDomains,
      confidence: 'high',
      reason: 'Health/medical guidance requires safe non-diagnostic boundaries',
    };
  }

  // 4. Image attachments when NOT a local service: classify purpose accurately
  const explicitPlatformSwapIntent =
    !RESEARCH_QUERY_RE.test(msg) &&
    !semanticDomains.includes('fine_art_antiques') &&
    /(أعرض|اعرض|للبيع|للتبادل|بدل|مقايضة|دائرة|مسودة|عندي كذا|عايز أبدل|for swap|to trade|barter|list this|publish draft)/i.test(
      msg
    );

  if (params.hasImages && explicitPlatformSwapIntent) {
    return {
      mode: 'standard_chat',
      userIntentKind: detectedCapabilities.length > 0 ? 'value_offer' : 'capability_discovery',
      researchScope: 'internal_only',
      imagePurpose: 'opportunity_discovery',
      isLocalService: false,
      isEmergency,
      isGreeting: false,
      isPlatformInquiry: false,
      isResearchQuery: false,
      isMedicalOrHealthQuery,
      lang,
      isEgyptianArabic,
      serviceQuery: '',
      locationText,
      isNearMe,
      needsExternalSearch: false,
      needsClarification: false,
      clarificationReason: null,
      detectedCapabilities: detectedCapabilities.length > 0 ? detectedCapabilities : ['assets_or_goods'],
      detectedNeeds,
      semanticDomains,
      confidence: 'high',
      reason: 'Multimodal platform opportunity discovery / draft preparation',
    };
  }

  // 5. Research query (auctions, paintings, valuation, specs, antiques, or diagnostic/identification image) -> web_research
  // A value difference in Nebu is a platform concept, not an external valuation.
  const isNebuInquiry = !params.hasImages && detectedCapabilities.length === 0 &&
    detectedNeeds.length === 0 && isNebuConceptInquiry(msg, params.history);
  const isResearchQuery = RESEARCH_QUERY_RE.test(msg) && !hasExplicitTrade && !isNebuInquiry;
  if (params.hasImages || isResearchQuery || semanticDomains.includes('fine_art_antiques')) {
    const isValuation =
      /(تقييم|تثمين|قيمة|سعر|تساوي|يساوي|بكام|مزاد|لوحة|تحفة|apprais|value|worth|price|auction|aivazovsky|authent)/i.test(
        msg
      ) || msg.length === 0;
    const isDiagnostic =
      !isValuation &&
      /(عطل|مشكلة|كود|مكسور|تشخيص|فحص|broken|error|issue|diagnos|symptom)/i.test(msg);
    const missingItemDetails =
      !params.hasImages && isValuation && !detectItemDetailsSufficientForValuation(msg, params.hasImages);
    const hybridHints = /(في المنصة|في حاجاتي|عندكم|متاح|دائرة|مبادلة|on platform|available|swap)/i.test(msg);

    return {
      mode: 'web_research',
      userIntentKind: 'research_valuation',
      researchScope: hybridHints ? 'hybrid' : 'external_only',
      imagePurpose: params.hasImages
        ? isDiagnostic
          ? 'diagnostic_advice'
          : 'valuation_research'
        : null,
      isLocalService: false,
      isEmergency,
      isGreeting: false,
      isPlatformInquiry: false,
      isResearchQuery: true,
      isMedicalOrHealthQuery,
      lang,
      isEgyptianArabic,
      serviceQuery: '',
      locationText,
      isNearMe,
      needsExternalSearch: true,
      needsClarification: missingItemDetails,
      clarificationReason: missingItemDetails ? 'missing_item_details' : null,
      clarificationQuestionAr: missingItemDetails
        ? 'عشان أقدر أبحث عن مرجع سوقي دقيق، ابعتلي صورة واضحة أو الموديل/اسم الفنان وسنة الصنع والحالة؟'
        : undefined,
      clarificationQuestionEn: missingItemDetails
        ? 'Could you share a clear photo or the exact brand, model, artist, and condition so I can look up reliable references?'
        : undefined,
      detectedCapabilities,
      detectedNeeds,
      semanticDomains,
      confidence: 'high',
      reason: params.hasImages ? 'Multimodal image research/inspection' : 'Global valuation / auction / domain research',
    };
  }

  // 6. Platform explanation / wallet / circle how-to -> standard_chat
  const isPlatformInquiry = isNebuInquiry ||
    (PLATFORM_INQUIRY_RE.test(msg) && detectedCapabilities.length === 0 && detectedNeeds.length === 0);
  if (isPlatformInquiry) {
    return {
      mode: 'standard_chat',
      userIntentKind: 'platform_inquiry',
      researchScope: 'internal_only',
      imagePurpose: null,
      isLocalService: false,
      isEmergency: false,
      isGreeting: false,
      isPlatformInquiry: true,
      isResearchQuery: false,
      isMedicalOrHealthQuery: false,
      lang,
      isEgyptianArabic,
      serviceQuery: '',
      locationText,
      isNearMe: false,
      needsExternalSearch: false,
      needsClarification: false,
      clarificationReason: null,
      detectedCapabilities,
      detectedNeeds,
      semanticDomains,
      confidence: 'high',
      reason: 'Internal platform / concept inquiry',
    };
  }

  // 7. Fallback heuristic for long specialty collectible queries
  if (semanticDomains.includes('rare_collectibles_specialty') || msg.length >= 260) {
    return {
      mode: 'web_research',
      userIntentKind: 'research_valuation',
      researchScope: 'hybrid',
      imagePurpose: null,
      isLocalService: false,
      isEmergency,
      isGreeting: false,
      isPlatformInquiry: false,
      isResearchQuery: true,
      isMedicalOrHealthQuery,
      lang,
      isEgyptianArabic,
      serviceQuery: '',
      locationText,
      isNearMe,
      needsExternalSearch: true,
      needsClarification: false,
      clarificationReason: null,
      detectedCapabilities,
      detectedNeeds,
      semanticDomains,
      confidence: 'medium',
      reason: 'Complex / specialty domain research',
    };
  }

  // 8. General conversation vs need vs capability / 7-forms value discovery
  const userIntentKind: NasihUserIntentKind =
    detectedCapabilities.length > 0 && detectedNeeds.length === 0
      ? 'value_offer'
      : detectedCapabilities.length > 0 && detectedNeeds.length > 0
        ? 'capability_discovery'
        : detectedNeeds.length > 0
          ? 'need_request'
          : 'question';

  const hasPlatformMatchPotential =
    detectedCapabilities.length > 0 || detectedNeeds.length > 0 || semanticDomains.length > 0;

  return {
    mode: 'standard_chat',
    userIntentKind,
    researchScope: hasPlatformMatchPotential ? 'internal_only' : 'none',
    imagePurpose: null,
    isLocalService: false,
    isEmergency,
    isGreeting: false,
    isPlatformInquiry: false,
    isResearchQuery: false,
    isMedicalOrHealthQuery,
    lang,
    isEgyptianArabic,
    serviceQuery: '',
    locationText,
    isNearMe,
    needsExternalSearch: false,
    needsClarification: false,
    clarificationReason: null,
    detectedCapabilities,
    detectedNeeds,
    semanticDomains,
    confidence: 'high',
    reason: 'General conversation or internal platform value/need matching',
  };
}
