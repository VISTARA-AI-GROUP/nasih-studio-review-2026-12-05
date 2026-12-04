import type {
  CircleRecord,
  DoorType,
  ExecutionMode,
  ListingItem,
  NasihMatchRecommendation,
  NasihMatchStatus,
  TrackType,
} from '../types.ts';
import { hasCoordinates } from './geography.ts';

export function normalizeArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '');
}

const STOP_WORDS = new Set([
  'في',
  'من',
  'على',
  'علي',
  'الي',
  'إلى',
  'عن',
  'مع',
  'او',
  'أو',
  'و',
  'ان',
  'أن',
  'كان',
  'عندي',
  'محتاج',
  'محتاجه',
  'اريد',
  'أريد',
  'عايز',
  'عايزه',
  'لدي',
  'لدى',
  'ابحث',
  'أبحث',
  'جديد',
  'جديده',
  'مستعمل',
  'مستعمله',
  'غير',
  'جدا',
  'فقط',
  'موجود',
  'موجوده',
  'حاله',
  'ممتاز',
  'ممتازه',
  'جيد',
  'جيده',
  'شيء',
  'حاجه',
  'حاجات',
  'ممكن',
  'هذا',
  'هذه',
  'الذي',
  'التي',
  'بالمنصه',
  'المنصه',
  'منصه',
  'نادر',
  'نادره',
  'مساء',
  'مساءا',
  'صباح',
  'صباحا',
  'اليوم',
  'غدا',
  'بكره',
  'اسبوع',
  'اسبوعيا',
  'يوميا',
  'قريب',
  'اقرب',
  'مجاور',
  'قريبا',
  'فرصه',
  'فرص',
  'خدمه',
  'خدمات',
  'شخص',
  'مقدم',
  'حد',
  'واحد',
  'واحده',
  'طيب',
  'خليها',
  'بدل',
  'تعديل',
  'غيرها',
  'تكون',
  'يكون',
  'ساعدني',
  'دور',
  'دورلي',
  'ابحثلي',
  'مناسب',
  'مناسبه',
  'متاح',
  'متاحه',
  'اونلاين',
  'أونلاين',
  'عن',
  'بعد',
  'حضوري',
  'حضوريا',
  'the',
  'and',
  'for',
  'with',
  'need',
  'have',
  'want',
  'looking',
  'near',
  'from',
  'very',
  'good',
  'used',
  'item',
  'thing',
  'search',
  'find',
  'not',
  'only',
  'help',
  'please',
  'someone',
  'service',
  'services',
  'provider',
  'available',
  'online',
  'remote',
  'person',
  'around',
  'nearby',
  'closest',
  'opportunity',
  'opportunities',
  'make',
  'change',
  'instead',
  'evening',
  'morning',
  'today',
  'tomorrow',
  // Generic verbs/adjectives/nouns that caused false positives across unrelated domains
  'فحص',
  'اصلي',
  'اصليه',
  'اصليين',
  'اصاله',
  'تقييم',
  'تثمين',
  'تقدير',
  'معاينه',
  'عمل',
  'شغل',
  'تعمل',
  'يعمل',
  'سعر',
  'اسعار',
  'قيمه',
  'ثمن',
  'بيع',
  'شراء',
  'مطلوب',
  'صوره',
  'صور',
  'خبير',
  'مختص',
  'متخصص',
  'الوان',
  'الالوان',
  'لون',
  'اجهزه',
  'جهاز',
  'منزلي',
  'منزليه',
  'بيت',
  'بيتي',
  'مكتب',
  'مكتبي',
  'مكتبيه',
  'قطعه',
  'قطع',
  'جوده',
  'عالي',
  'عاليه',
  'كفاءه',
  'مشكله',
  'عطل',
  'قديم',
  'قديمه',
  'حديث',
  'حديثه',
  'سريع',
  'سريعه',
  'فوري',
  'فوريه',
  'طارئ',
  'طارئه',
  'طوارئ',
  'عاجل',
  'عاجله',
  'فني',
  'صيانه',
  'ورشه',
  'تصليح',
  'اصلاح',
  'مركز',
  'خدمه',
  'مساعده',
  'عام',
  'عامه',
  'كبير',
  'صغير',
  'توصيل',
  'نقل',
  'اتفاق',
  'ضمان',
  'موثق',
  'موثقه',
  'مجاني',
  'احتاج',
  'ارغب',
  'اعرف',
  'تساوي',
  'يساوي',
  'عرض',
  'طلب',
  'تبديل',
  'تبادل',
  'استشاره',
  'بحث',
  'سوق',
  'مصر',
  'عالمي',
  'عالميه',
  'دولي',
  'دوليه',
  'فعلي',
  'حقيقي',
  'حقيقيه',
  'عملي',
  'عمليه',
  'قبل',
  'واضح',
  'واضحه',
  'تحويل',
  'خبره',
  'متعدده',
  'دائره',
  'دوائر',
  'color',
  'colour',
  'colors',
  'original',
  'authentic',
  'authenticity',
  'inspect',
  'inspection',
  'check',
  'work',
  'working',
  'works',
  'home',
  'house',
  'office',
  'device',
  'unit',
  'piece',
  'part',
  'parts',
  'quality',
  'price',
  'prices',
  'value',
  'worth',
  'cost',
  'estimate',
  'appraisal',
  'appraise',
  'expert',
  'specialist',
  'sell',
  'sale',
  'buy',
  'photo',
  'image',
  'picture',
  'condition',
  'real',
  'actual',
  'genuine',
  'quick',
  'fast',
  'urgent',
  'urgently',
  'emergency',
  'technician',
  'repair',
  'workshop',
  'center',
  'shop',
  'practical',
  'clean',
  'great',
  'best',
  'market',
  'global',
  'world',
  'info',
  'information',
  'about',
  'what',
  'how',
  'much',
  'does',
  'this',
  'that',
  'have',
  'has',
  'model',
  'brand',
  'year',
  'old',
  'new',
  'rare',
  'vintage',
  'antique',
  'object',
  'egypt',
  'cairo',
]);

interface LocationPattern {
  key: string;
  ar: string;
  en: string;
  lat: number;
  lng: number;
  aliases: string[];
}

const KNOWN_LOCATIONS: LocationPattern[] = [
  {
    key: 'greater_cairo',
    ar: 'القاهرة الكبرى',
    en: 'Greater Cairo',
    lat: 30.0444,
    lng: 31.2357,
    aliases: [
      'القاهره الكبري',
      'نطاق القاهره الكبري',
      'greater cairo',
      'cairo metro',
      'greater cairo area',
    ],
  },
  {
    key: 'dreamland',
    ar: 'دريم 3 / دريم لاند (6 أكتوبر)',
    en: 'Dream 3 / Dreamland (6th of October)',
    lat: 29.969219,
    lng: 31.044041,
    aliases: ['دريم 3', 'دريم ٣', 'دريم لاند', 'بوابه دريم', 'دريم بارك', 'dream 3', 'dream3', 'dreamland', 'dream land', 'dream park'],
  },
  {
    key: 'hadaeq_ahram',
    ar: 'حدائق الأهرام',
    en: 'Hadaeq Al-Ahram',
    lat: 29.9742,
    lng: 31.1066,
    aliases: ['حدائق الاهرام', 'بوابه الاهرام', 'hadaeq al ahram', 'hadayek al ahram', 'pyramids gardens'],
  },
  {
    key: 'october',
    ar: '6 أكتوبر',
    en: '6th of October',
    lat: 29.9723,
    lng: 30.9428,
    aliases: ['6 اكتوبر', 'السادس من اكتوبر', 'اكتوبر', 'الحصري', 'جهينه', 'مول العرب', '6th of october', 'october city', 'juhayna', 'mall of arabia'],
  },
  { key: 'zayed', ar: 'الشيخ زايد', en: 'Sheikh Zayed', lat: 30.0258, lng: 30.9745, aliases: ['الشيخ زايد', 'زايد', 'القريه الذكيه', 'sheikh zayed', 'zayed', 'smart village'] },
  {
    key: 'new_cairo',
    ar: 'التجمع الخامس / القاهرة الجديدة',
    en: 'New Cairo / Fifth Settlement',
    lat: 30.0254,
    lng: 31.4822,
    aliases: ['القاهره الجديده', 'التجمع الخامس', 'التجمع', 'التسعين', 'الرحاب', 'مدينتي', 'new cairo', 'fifth settlement', 'settlement', 'tagamoa', 'rehab', 'madinaty'],
  },
  { key: 'maadi', ar: 'المعادي', en: 'Maadi', lat: 29.9628, lng: 31.2698, aliases: ['معادي', 'دجله', 'maadi', 'degla'] },
  { key: 'nasr_city', ar: 'مدينة نصر', en: 'Nasr City', lat: 30.0626, lng: 31.3455, aliases: ['مدينه نصر', 'مكرم عبيد', 'عباس العقاد', 'nasr city'] },
  { key: 'heliopolis', ar: 'مصر الجديدة', en: 'Heliopolis', lat: 30.0911, lng: 31.3156, aliases: ['مصر الجديده', 'روكسي', 'هليوبوليس', 'heliopolis', 'roxy'] },
  { key: 'zamalek', ar: 'الزمالك', en: 'Zamalek', lat: 30.0609, lng: 31.2197, aliases: ['زمالك', 'zamalek'] },
  { key: 'helwan', ar: 'حلوان', en: 'Helwan', lat: 29.8414, lng: 31.3008, aliases: ['حلوان', 'helwan'] },
  { key: 'cairo', ar: 'محافظة القاهرة', en: 'Cairo Governorate', lat: 30.0444, lng: 31.2357, aliases: ['قاهره', 'cairo'] },
  { key: 'dokki', ar: 'الدقي', en: 'Dokki', lat: 30.0385, lng: 31.2118, aliases: ['دقي', 'ميدان المساحه', 'dokki'] },
  { key: 'mohandessin', ar: 'المهندسين', en: 'Mohandessin', lat: 30.0566, lng: 31.2001, aliases: ['مهندسين', 'mohandessin'] },
  { key: 'haram', ar: 'الهرم وفيصل', en: 'Haram & Faisal', lat: 29.997, lng: 31.158, aliases: ['الهرم', 'فيصل', 'haram', 'faisal'] },
  { key: 'giza', ar: 'محافظة الجيزة', en: 'Giza Governorate', lat: 30.0131, lng: 31.2089, aliases: ['جيزه', 'giza'] },
  { key: 'alexandria', ar: 'الإسكندرية', en: 'Alexandria', lat: 31.2156, lng: 29.9422, aliases: ['اسكندريه', 'سموحه', 'alexandria', 'alex', 'smouha'] },
  { key: 'dakahlia', ar: 'الدقهلية / المنصورة', en: 'Dakahlia / Mansoura', lat: 31.0409, lng: 31.3785, aliases: ['دقهليه', 'منصوره', 'dakahlia', 'mansoura'] },
  { key: 'sharqia', ar: 'الشرقية', en: 'Sharqia', lat: 30.5877, lng: 31.502, aliases: ['شرقيه', 'زقازيق', 'sharqia'] },
  { key: 'qalyubia', ar: 'القليوبية', en: 'Qalyubia', lat: 30.4591, lng: 31.1786, aliases: ['قليوبيه', 'بنها', 'شبرا الخيمه', 'العبور', 'qalyubia', 'obour'] },
  { key: 'aswan', ar: 'أسوان', en: 'Aswan', lat: 24.0889, lng: 32.8998, aliases: ['اسوان', 'aswan'] },
  { key: 'luxor', ar: 'الأقصر', en: 'Luxor', lat: 25.6872, lng: 32.6396, aliases: ['اقصر', 'luxor'] },
  { key: 'tanta', ar: 'طنطا', en: 'Tanta', lat: 30.7865, lng: 31.0004, aliases: ['طنطا', 'غربيه', 'tanta'] },
];

const LOCATION_ALIAS_TOKENS = new Set(
  KNOWN_LOCATIONS.flatMap((loc) =>
    loc.aliases.flatMap((a) => normalizeArabic(a).split(/\s+/))
  )
);

function stripArabicPrefix(word: string): string {
  if (word.length > 4 && word.startsWith('ال')) return word.slice(2);
  if (word.length > 5 && (word.startsWith('بال') || word.startsWith('وال') || word.startsWith('لل'))) {
    return word.slice(word.startsWith('لل') ? 2 : 3);
  }
  return word;
}

export function extractSearchTokens(text: string): string[] {
  return normalizeArabic(text)
    .split(/[\s،,.؟?!()«»"':;\-_/\\]+/)
    .map((t) => stripArabicPrefix(t.trim()))
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
}

export function extractTopicTokens(text: string): string[] {
  return extractSearchTokens(text).filter((t) => !LOCATION_ALIAS_TOKENS.has(t));
}

function tokenMatchesText(token: string, normalizedWords: string[]): boolean {
  if (STOP_WORDS.has(token) || token.length < 3) return false;
  return normalizedWords.some((w) => {
    if (STOP_WORDS.has(w) || w.length < 3) return false;
    if (w === token) return true;
    // Allow close morphological inflection only for longer stems (>= 5 chars) with >= 80% length similarity
    const minLen = Math.min(token.length, w.length);
    const maxLen = Math.max(token.length, w.length);
    if (minLen >= 5 && minLen / maxLen >= 0.78) {
      if (w.startsWith(token) || token.startsWith(w)) return true;
    }
    return false;
  });
}

export type SemanticDomain =
  | 'fine_art_antiques'
  | 'roadside_vehicle_emergency'
  | 'automotive_service_repair'
  | 'appliances_hvac'
  | 'printing_office_hardware'
  | 'laptops_computers_electronics'
  | 'education_tutoring'
  | 'commute_rideshare'
  | 'medical_health'
  | 'engineering_architecture'
  | 'software_design_digital'
  | 'vehicles_sale_swap'
  | 'furniture_home'
  | 'rare_collectibles_specialty'
  | 'open_other';

function hasWord(normText: string, patterns: string[]): boolean {
  const padded = ` ${normText} `;
  for (const p of patterns) {
    if (padded.includes(` ${p} `) || padded.includes(` ال${p} `) || padded.includes(` و${p} `) || padded.includes(` ب${p} `) || padded.includes(` ل${p} `)) {
      return true;
    }
  }
  return false;
}

const SEMANTIC_DOMAIN_PATTERNS: Array<{ domain: SemanticDomain; check: (norm: string) => boolean }> = [
  {
    domain: 'fine_art_antiques',
    check: (norm) => {
      const cleaned = norm
        .replace(/لوحه\s+مفاتيح|لوحه\s+ام|لوحه\s+الكترونيه|لوحه\s+تحكم|لوحه\s+كهرباء/g, ' ');
      return (
        hasWord(cleaned, [
          'لوحه',
          'لوحات',
          'زيتيه',
          'فنيه',
          'تحفه',
          'تحف',
          'انتيك',
          'انتيكات',
          'مزاد',
          'مزادات',
          'ايفازوفسكي',
          'جاليري',
          'تراث',
          'تراثيه',
          'aivazovsky',
          'painting',
          'paintings',
          'artwork',
          'canvas',
          'sculpture',
          'sotheby',
          'sothebys',
          'christie',
          'christies',
          'bonhams',
          'gallery',
          'provenance',
          'curator',
          'seascape',
          'portrait',
          'masterpiece',
          'antique',
          'antiques',
        ]) ||
        /رسم زيتي|معرض فني|توقيع فنان|fine art|oil on canvas|oil painting|framed art/.test(cleaned)
      );
    },
  },
  {
    domain: 'roadside_vehicle_emergency',
    check: (norm) =>
      hasWord(norm, ['ونش', 'بنشر', 'كاوتش', 'towing', 'roadside', 'stranded']) ||
      /سحب سياره|سحب عربيه|انقاذ طريق|انقاذ سيارات|عربيتي عطلت|سيارتي عطلت|عربيه عطلت|سياره عطلت|عربيه وقفت|سياره وقفت|اطار سياره|بطاريه سياره|وصله بطاريه|عطلت علي الطريق|طوارئ طريق|طوارئ سياره|طوارئ عربيه|كهربائي سيارات|كهرباء سيارات|tow truck|flat tire|dead battery|jump start|car broke down|vehicle breakdown|car electrician|auto electrician|emergency car|emergency auto/.test(
        norm
      ),
  },
  {
    domain: 'automotive_service_repair',
    check: (norm) =>
      hasWord(norm, ['ميكانيكي', 'عفشجي', 'سمكري', 'سروجي', 'دينامو', 'مارش', 'mechanic', 'alternator', 'garage']) ||
      /كهربائي سيارات|كهرباء سيارات|كهربائي عربيات|صيانه سيارات|تصليح سيارات|تصليح عربيه|ورشه سيارات|مركز خدمه سيارات|car electrician|auto electrician|car mechanic|auto mechanic|auto repair|car repair|car service|auto workshop|car battery|starter motor/.test(
        norm
      ),
  },
  {
    domain: 'appliances_hvac',
    check: (norm) =>
      hasWord(norm, [
        'تكييف',
        'تكييفات',
        'مكيف',
        'تبريد',
        'فريون',
        'غساله',
        'غسالات',
        'ثلاجه',
        'ثلاجات',
        'بوتاجاز',
        'سخان',
        'hvac',
        'washer',
        'fridge',
        'refrigerator',
      ]) || /اجهزه منزليه|air condition|washing machine|appliance repair/.test(norm),
  },
  {
    domain: 'printing_office_hardware',
    check: (norm) =>
      hasWord(norm, ['طابعه', 'طابعات', 'برنتر', 'printer', 'laserjet', 'toner', 'scanner']) ||
      /خرطوشه حبر|حبر اسود|hp color|ink cartridge/.test(norm),
  },
  {
    domain: 'laptops_computers_electronics',
    check: (norm) =>
      hasWord(norm, [
        'لابتوب',
        'كمبيوتر',
        'حاسوب',
        'ايفون',
        'موبايل',
        'هاتف',
        'سامسونج',
        'سماعات',
        'سماعه',
        'كاميرا',
        'بلايستيشن',
        'تابلت',
        'ايباد',
        'laptop',
        'macbook',
        'thinkpad',
        'dell',
        'lenovo',
        'iphone',
        'smartphone',
        'speakers',
        'headphones',
        'camera',
        'playstation',
        'tablet',
        'ipad',
        'monitor',
      ]) || /لاب توب|ماك بوك|شاشه كمبيوتر/.test(norm),
  },
  {
    domain: 'education_tutoring',
    check: (norm) =>
      hasWord(norm, [
        'مدرس',
        'مدرسه',
        'معلم',
        'معلمه',
        'تدريس',
        'دروس',
        'رياضيات',
        'فيزياء',
        'كيمياء',
        'احياء',
        'فرنساوي',
        'الماني',
        'انجليزي',
        'قران',
        'تجويد',
        'منهج',
        'ثانويه',
        'اعداديه',
        'ابتدائيه',
        'كورس',
        'تدريب',
        'tutor',
        'tutoring',
        'math',
        'physics',
        'chemistry',
        'teacher',
        'course',
        'training',
        'mentorship',
      ]) || /درس خصوصي|لغه انجليزيه|english lesson|قاعه تدريب|ورش عمل/.test(norm),
  },
  {
    domain: 'commute_rideshare',
    check: (norm) =>
      hasWord(norm, ['مقعد', 'مقاعد', 'مقعدان', 'توصيله', 'كاربول', 'commute', 'carpool', 'rideshare']) ||
      /رحله عمل|توصيله يوميه|مشاركه رحله|مشاركه طريق|قريه ذكيه|مقعد فاضي|كرسي فاضي|spare seat|empty seat|ride share/.test(norm),
  },
  {
    domain: 'medical_health',
    check: (norm) =>
      hasWord(norm, [
        'طبيب',
        'دكتور',
        'عياده',
        'مستشفي',
        'تحاليل',
        'اشعه',
        'تمريض',
        'تمريضيه',
        'صيدليه',
        'اسنان',
        'دواء',
        'علاج',
        'تشخيص',
        'اعراض',
        'doctor',
        'clinic',
        'medical',
        'physiotherapy',
        'nursing',
        'dentist',
      ]) || /علاج طبيعي|رعايه تمريضيه/.test(norm),
  },
  {
    domain: 'engineering_architecture',
    check: (norm) =>
      hasWord(norm, [
        'مهندس',
        'معماري',
        'هندسيه',
        'انشائي',
        'ديكور',
        'اوتوكاد',
        'مقايسه',
        'تشطيب',
        'architect',
        'autocad',
        'structural',
      ]) || /رسم هندسي|civil engineer|interior design/.test(norm),
  },
  {
    domain: 'software_design_digital',
    check: (norm) =>
      hasWord(norm, [
        'برمجه',
        'مبرمج',
        'مطور',
        'تطبيق',
        'تطبيقات',
        'لوجو',
        'مونتاج',
        'ترجمه',
        'محاسبه',
        'محاسب',
        'تسويق',
        'بايثون',
        'تصميم',
        'محتوي',
        'programming',
        'developer',
        'software',
        'website',
        'logo',
        'translation',
        'accounting',
        'marketing',
        'python',
        'design',
        'ui',
        'ux',
        'seo',
      ]) || /موقع الكتروني|تصميم جرافيك|تصميم واجهات|هويه بصريه|اداره مشاريع|كتابه محتوي|mobile app|graphic design|video editing|project management/.test(norm),
  },
  {
    domain: 'vehicles_sale_swap',
    check: (norm) =>
      hasWord(norm, [
        'سياره',
        'عربيه',
        'موتوسيكل',
        'سكوتر',
        'هيونداي',
        'تويوتا',
        'نيسان',
        'كيا',
        'مرسيدس',
        'شيفروليه',
        'فيات',
        'بيجو',
        'sedan',
        'suv',
        'motorcycle',
        'scooter',
        'toyota',
        'hyundai',
        'mercedes',
        'bmw',
      ]),
  },
  {
    domain: 'furniture_home',
    check: (norm) =>
      hasWord(norm, [
        'اثاث',
        'انتريه',
        'كنبه',
        'سرير',
        'دولاب',
        'سفره',
        'كرسي',
        'سجاد',
        'مطبخ',
        'furniture',
        'sofa',
        'couch',
        'wardrobe',
      ]) || /مكتب خشب|dining table|wooden desk/.test(norm),
  },
  {
    domain: 'rare_collectibles_specialty',
    check: (norm) =>
      hasWord(norm, [
        'كرونومتر',
        'رولكس',
        'باتيك',
        'مخطوطه',
        'طوابع',
        'مجوهرات',
        'الماس',
        'ذهب',
        'بيانو',
        'كمان',
        'تلسكوب',
        'chronometer',
        'rolex',
        'patek',
        'manuscript',
        'stamps',
        'jewelry',
        'diamond',
        'violin',
        'luthier',
        'piano',
        'telescope',
        'collectible',
        'heirloom',
        'memorabilia',
      ]) ||
      /ساعه (?:نادره|سويسريه|كرونومتر|ميكانيكيه|اثريه|قديمه|تراثيه|يد)|ساعات سويسريه|عمله قديمه|عملات قديمه|اله عود|اله موسيقيه|سيف اثري|خنجر اثري|تحف نادره|swiss watch|vintage watch|omega watch|antique coin/.test(
        norm
      ),
  },
];

export function inferSemanticDomains(text: string): SemanticDomain[] {
  const norm = normalizeArabic(text);
  const found: SemanticDomain[] = [];
  for (const entry of SEMANTIC_DOMAIN_PATTERNS) {
    if (entry.check(norm)) {
      found.push(entry.domain);
    }
  }
  return found.length > 0 ? found : ['open_other'];
}

function areSemanticDomainsCompatible(
  queryDomains: SemanticDomain[],
  listingDomains: SemanticDomain[]
): boolean {
  const specificQuery = queryDomains.filter((d) => d !== 'open_other');
  const specificListing = listingDomains.filter((d) => d !== 'open_other');

  const isAutomotiveServiceQuery =
    specificQuery.includes('roadside_vehicle_emergency') ||
    specificQuery.includes('automotive_service_repair');

  if (isAutomotiveServiceQuery) {
    // STRICT RULE: Automotive electrician/mechanic/roadside requests NEVER match healthcare, home HVAC/appliances,
    // tutoring, architecture, printers, or generic non-automotive listings.
    const hasCompatibleAutoListing =
      specificListing.includes('roadside_vehicle_emergency') ||
      specificListing.includes('automotive_service_repair');
    return hasCompatibleAutoListing;
  }

  // If the query has a specific semantic domain (e.g., fine_art_antiques or medical_health)
  // and the listing has a specific domain, they MUST share at least one compatible domain!
  if (specificQuery.length > 0 && specificListing.length > 0) {
    const directOverlap = specificQuery.some((d) => specificListing.includes(d));
    if (directOverlap) return true;
    if (
      (specificQuery.includes('fine_art_antiques') && specificListing.includes('rare_collectibles_specialty')) ||
      (specificQuery.includes('rare_collectibles_specialty') && specificListing.includes('fine_art_antiques'))
    ) {
      return true;
    }
    return false;
  }

  // Strictly block specialty queries from matching unrelated open listings
  if (
    specificQuery.some(
      (d) =>
        d === 'fine_art_antiques' ||
        d === 'roadside_vehicle_emergency' ||
        d === 'automotive_service_repair' ||
        d === 'rare_collectibles_specialty' ||
        d === 'medical_health' ||
        d === 'appliances_hvac'
    ) &&
    specificListing.length === 0
  ) {
    return false;
  }

  return true;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function inferExecutionMode(item: ListingItem): ExecutionMode {
  if (item.executionMode) return item.executionMode;
  const text = normalizeArabic(`${item.titleAr} ${item.descriptionAr} ${item.descriptionEn}`);
  const mentionsRemote = /اونلاين|عن بعد|online|remote/.test(text);
  const mentionsInPerson = /حضوري|منزل|موقعك|في البيت|in person|on-site|site visit|commute|رحله/.test(text);
  if (mentionsRemote && mentionsInPerson) return 'hybrid';
  if (mentionsRemote) return 'remote';
  if (item.requiresShipping) return 'delivery';
  return 'in_person';
}

const CAIRO_GOVERNORATE_DISTRICT_RE =
  /معادي|مدينه نصر|مصر الجديده|تجمع|القاهره الجديده|رحاب|مدينتي|زمالك|حلوان|قاهره|cairo|maadi|heliopolis|nasr|zamalek|new cairo|helwan/;
const GIZA_GOVERNORATE_DISTRICT_RE =
  /دقي|مهندسين|زايد|اكتوبر|فيصل|هرم|دريم|حدائق الاهرام|قريه ذكيه|جيزه|giza|dokki|mohandessin|zayed|october|dream|haram|faisal|smart village/;
const GREATER_CAIRO_DISTRICT_RE = new RegExp(
  `${CAIRO_GOVERNORATE_DISTRICT_RE.source}|${GIZA_GOVERNORATE_DISTRICT_RE.source}|شبرا الخيمه|عبور|قليوبيه|qalyubia|obour`
);

function detectLocationsInText(text: string): LocationPattern[] {
  const norm = normalizeArabic(text);
  const rawMatches = KNOWN_LOCATIONS.filter((loc) =>
    loc.aliases.some((alias) => norm.includes(normalizeArabic(alias)))
  );
  if (rawMatches.length <= 1) return rawMatches;

  const hasGreaterCairo = rawMatches.some((l) => l.key === 'greater_cairo');
  const hasNewCairo = rawMatches.some((l) => l.key === 'new_cairo');
  const hasSpecificCairoDistrict = rawMatches.some((l) =>
    ['maadi', 'nasr_city', 'heliopolis', 'new_cairo', 'zamalek', 'helwan'].includes(l.key)
  );
  const hasSpecificGizaDistrict = rawMatches.some((l) =>
    ['dreamland', 'hadaeq_ahram', 'october', 'zayed', 'dokki', 'mohandessin', 'haram'].includes(l.key)
  );

  return rawMatches.filter((loc) => {
    // Composite location phrases like "القاهرة الكبرى" or "القاهرة الجديدة" must NOT degrade into bare "cairo"
    if (loc.key === 'cairo' && (hasGreaterCairo || hasNewCairo || hasSpecificCairoDistrict)) {
      return false;
    }
    if (loc.key === 'giza' && hasSpecificGizaDistrict) {
      return false;
    }
    // Note: if someone asks "في المعادي الجديدة" keep maadi; if someone asks "في دريم 3 بـ 6 أكتوبر" keep more specific first
    if (loc.key === 'october' && rawMatches.some((l) => l.key === 'dreamland')) {
      return false;
    }
    return true;
  });
}

function detectRequestedExecutionMode(text: string): 'remote' | 'in_person' | null {
  const norm = normalizeArabic(text);
  if (/اونلاين|عن بعد|online|remotely|remote/.test(norm)) return 'remote';
  if (/حضوري|في البيت|منزلي|في موقعي|in person|on-site|at home/.test(norm)) return 'in_person';
  return null;
}

function detectTimePreference(text: string): 'evening' | 'morning' | 'weekend' | null {
  const norm = normalizeArabic(text);
  if (/مساء|بليل|بعد 6|بعد الشغل|evening|night|after 6/.test(norm)) return 'evening';
  if (/صباح|الصبح|morning/.test(norm)) return 'morning';
  if (/جمعه|سبت|ويك اند|عطله|weekend|fri|sat/.test(norm)) return 'weekend';
  return null;
}

function itemMatchesTimePreference(item: ListingItem, pref: 'evening' | 'morning' | 'weekend'): boolean {
  const norm = normalizeArabic(`${item.timeWindowAr} ${item.timeWindowEn} ${item.descriptionAr} ${item.descriptionEn}`);
  if (pref === 'evening') return /مساء|6 م|8 م|9 م|10 م|evening|pm/.test(norm);
  if (pref === 'morning') return /صباح|ص|morning|am/.test(norm);
  return /جمعه|سبت|عطله|weekend|fri|sat/.test(norm);
}

function inferItemGovernorateKey(item: ListingItem): string | null {
  const govNorm = normalizeArabic(`${item.governorateAr} ${item.governorateEn}`);
  if (/قاهره|cairo/.test(govNorm)) return 'cairo';
  if (/جيزه|giza/.test(govNorm)) return 'giza';
  if (/قليوبيه|qalyubia/.test(govNorm)) return 'qalyubia';
  if (/اسكندريه|alexandria/.test(govNorm)) return 'alexandria';
  if (/دقهليه|dakahlia|منصوره|mansoura/.test(govNorm)) return 'dakahlia';
  if (/شرقيه|sharqia/.test(govNorm)) return 'sharqia';
  return null;
}

function inferLocationGovernorateKey(locKey: string): string | null {
  if (['cairo', 'maadi', 'nasr_city', 'heliopolis', 'new_cairo', 'zamalek', 'helwan'].includes(locKey)) {
    return 'cairo';
  }
  if (['giza', 'dokki', 'mohandessin', 'zayed', 'october', 'haram', 'dreamland', 'hadaeq_ahram'].includes(locKey)) {
    return 'giza';
  }
  if (locKey === 'qalyubia') return 'qalyubia';
  if (locKey === 'alexandria') return 'alexandria';
  if (locKey === 'dakahlia') return 'dakahlia';
  return null;
}

function itemMatchesLocation(item: ListingItem, loc: LocationPattern): boolean {
  const areaNorm = normalizeArabic(
    `${item.governorateAr} ${item.governorateEn} ${item.neighborhoodAr} ${item.neighborhoodEn}`
  );
  const itemGov = inferItemGovernorateKey(item);
  const locGov = inferLocationGovernorateKey(loc.key);

  // Greater Cairo explicitly spans Cairo Governorate + Giza Metro + Qalyubia Metro
  if (loc.key === 'greater_cairo') {
    if (GREATER_CAIRO_DISTRICT_RE.test(areaNorm)) return true;
    if (
      typeof item.lat === 'number' &&
      typeof item.lng === 'number' &&
      haversineKm(loc.lat, loc.lng, item.lat, item.lng) <= 38
    ) {
      return true;
    }
    return false;
  }

  // Strict Cairo Governorate (محافظة القاهرة): NEVER silently widen to Giza districts like Sheikh Zayed or 6th of October
  if (loc.key === 'cairo') {
    if (itemGov && itemGov !== 'cairo') return false;
    return CAIRO_GOVERNORATE_DISTRICT_RE.test(areaNorm);
  }

  // Strict Giza Governorate
  if (loc.key === 'giza') {
    if (itemGov && itemGov !== 'giza') return false;
    return GIZA_GOVERNORATE_DISTRICT_RE.test(areaNorm);
  }

  // Specific district / city match (check alias first)
  if (loc.aliases.some((a) => areaNorm.includes(normalizeArabic(a)))) return true;

  // Bounded proximity (<= 8 km) strictly within the SAME governorate (never cross Cairo <-> Giza border silently)
  if (locGov && itemGov && locGov !== itemGov) {
    return false;
  }
  if (
    typeof item.lat === 'number' &&
    typeof item.lng === 'number' &&
    haversineKm(loc.lat, loc.lng, item.lat, item.lng) <= 8
  ) {
    return true;
  }

  return false;
}

function detectIntentFromText(text: string): DoorType | null {
  const norm = normalizeArabic(text);
  const hasHave =
    /(?:^|[\s،,!.؟?])(عندي|لدي|اقدم|بقدم|متاح عندي|i have|offering|i offer|available to offer)(?=$|[\s،,!.؟?])/.test(
      norm
    );
  const hasNeed =
    /(?:^|[\s،,!.؟?])(محتاج|محتاجه|عايز|عايزه|اريد|ابحث عن|بدور على|بدور علي|i need|looking for|need a|want a)(?=$|[\s،,!.؟?])/.test(
      norm
    );
  if (hasHave && hasNeed) return 'both';
  if (hasNeed) return 'need';
  if (hasHave) return 'have';
  return null;
}

function formatExecutionModeLabel(mode: ExecutionMode, lang: 'ar' | 'en'): string {
  if (lang === 'en') {
    if (mode === 'remote') return 'Remote / Online';
    if (mode === 'hybrid') return 'In-person or Online';
    if (mode === 'delivery') return 'Delivery / Waboti inspection option';
    return 'In-person';
  }
  if (mode === 'remote') return 'أونلاين / عن بُعد';
  if (mode === 'hybrid') return 'حضوري أو أونلاين';
  if (mode === 'delivery') return 'تسليم أو نقل/معاينة عند الاتفاق';
  return 'حضوري في الموقع';
}

export interface PotentialCircleSummary {
  id: string;
  titleAr: string;
  titleEn: string;
  status: CircleRecord['status'];
  reasonAr: string;
  reasonEn: string;
  anonymised: boolean;
}

export interface NasihMatchEvaluation {
  matchStatus: NasihMatchStatus;
  recommendations: NasihMatchRecommendation[];
  potentialRecommendations: NasihMatchRecommendation[];
  potentialCircles: PotentialCircleSummary[];
  effectiveIntent: DoorType;
  topicTokens: string[];
  locationConstraint: { ar: string; en: string } | null;
  executionModeConstraint: 'remote' | 'in_person' | null;
  timePreference: 'evening' | 'morning' | 'weekend' | null;
  unavailableTopicalMatches: Array<{
    listingId: string;
    titleAr: string;
    titleEn: string;
    availabilityStatus: ListingItem['availabilityStatus'];
  }>;
}

/**
 * R3 Grounded Constraint-Aware Matcher for Nasih:
 * - Preserves user goal & constraint edits across conversation turns
 * - Distinguishes Cairo Governorate (القاهرة) from Greater Cairo (القاهرة الكبرى) without silently widening explicit boundaries
 * - Separates confirmed matches (matchConfidence='confirmed') from adjacent/cross-door potential opportunities ('potential')
 * - Discovers compatible multi-party circles respectfully under caller anonymisation rules
 * - Never fabricates offers or dumps unrelated nearby listings when a specific need has no available registered provider
 */
export function evaluateNasihRecommendations(params: {
  message: string;
  history?: Array<{ role: 'user' | 'nasih'; text: string }>;
  listings: ListingItem[];
  circles?: CircleRecord[];
  circlesAnonymised?: boolean;
  userLat?: number | null;
  userLng?: number | null;
  hasImage?: boolean;
}): NasihMatchEvaluation {
  const userTurns = [
    ...(params.history ?? []).filter((h) => h.role === 'user').slice(-4).map((h) => h.text),
    params.message,
  ];

  // 1. Preserve goal topic across turns; latest turn adds or refines constraints
  const isCurrentGeneralPlatform = /(إزاي|ازاي|كيف|تطبيق|منصة|استفيد|أستفيد|شرح|حاجاتي|محتاجاتي|مين انت|من أنت|بتعمل ايه|بتعمل إيه|how does|how to use|what is|about)/i.test(
    params.message
  );
  const currentTopics = isCurrentGeneralPlatform ? [] : extractTopicTokens(params.message);
  let effectiveTopics = [...currentTopics];
  let semanticContextText = params.message;
  if (!isCurrentGeneralPlatform && effectiveTopics.length === 0 && userTurns.length > 1) {
    for (let i = userTurns.length - 2; i >= 0; i--) {
      const prevTopics = extractTopicTokens(userTurns[i]);
      if (prevTopics.length > 0) {
        effectiveTopics = prevTopics;
        semanticContextText = `${userTurns[i]} ${params.message}`;
        break;
      }
    }
  } else if (!isCurrentGeneralPlatform && userTurns.length > 1) {
    const prevDomains = inferSemanticDomains(userTurns[userTurns.length - 2]);
    const currDomains = inferSemanticDomains(params.message);
    if (currDomains[0] === 'open_other' && prevDomains[0] !== 'open_other') {
      semanticContextText = `${userTurns[userTurns.length - 2]} ${params.message}`;
    }
  }

  const queryDomains = inferSemanticDomains(semanticContextText);

  // 2. Latest explicit intent wins; otherwise inherit from prior user turn
  let effectiveIntent: DoorType = 'need';
  if (isCurrentGeneralPlatform) {
    effectiveIntent = 'need';
  } else {
    for (let i = userTurns.length - 1; i >= 0; i--) {
      const detected = detectIntentFromText(userTurns[i]);
      if (detected) {
        effectiveIntent = detected;
        break;
      }
    }
  }

  const normLatest = normalizeArabic(params.message);
  if (/خبير|مقيم|تقييم|تثمين|مثمن|ونش|انقاذ|ميكانيكي|كهربائي|فني|مدرس|دكتور|مهندس|appraiser|evaluator|specialist|expert|tow truck|mechanic|electrician|tutor/.test(normLatest)) {
    effectiveIntent = 'need';
  }

  // 3. Latest explicit execution mode & location & time preference override earlier turns cleanly
  let executionModeConstraint: 'remote' | 'in_person' | null = null;
  let locationConstraint: LocationPattern | null = null;
  let timePreference: 'evening' | 'morning' | 'weekend' | null = null;

  for (let i = userTurns.length - 1; i >= 0; i--) {
    if (!executionModeConstraint) {
      executionModeConstraint = detectRequestedExecutionMode(userTurns[i]);
    }
    if (!locationConstraint) {
      const locs = detectLocationsInText(userTurns[i]);
      if (locs.length > 0) locationConstraint = locs[0];
    }
    if (!timePreference) {
      timePreference = detectTimePreference(userTurns[i]);
    }
  }

  const latestMode = detectRequestedExecutionMode(params.message);
  const latestLocs = detectLocationsInText(params.message);
  if (latestMode === 'remote' && latestLocs.length === 0) {
    locationConstraint = null;
  }

  // Resolve reference coordinates ONLY from explicit requested location or actual user GPS (NEVER silent Downtown Cairo)
  const hasUserGps =
    typeof params.userLat === 'number' &&
    typeof params.userLng === 'number' &&
    Number.isFinite(params.userLat) &&
    Number.isFinite(params.userLng);
  const refLat = locationConstraint?.lat ?? (hasUserGps ? (params.userLat as number) : null);
  const refLng = locationConstraint?.lng ?? (hasUserGps ? (params.userLng as number) : null);

  const normalizedMsg = normalizeArabic(params.message);
  const isGeneralDiscoveryAsk =
    !params.hasImage &&
    effectiveTopics.length === 0 &&
    queryDomains[0] === 'open_other' &&
    /قريب|اقرب|مجاور|موقع|خريطه|كل الفرص|جميع الفرص|nearby|closest|around|map|all opportunities/.test(
      normalizedMsg
    );

  const evaluatePotentialCircles = (): PotentialCircleSummary[] => {
    if (!Array.isArray(params.circles) || params.circles.length === 0 || effectiveTopics.length === 0) {
      return [];
    }
    const anonymised = params.circlesAnonymised ?? true;
    const out: PotentialCircleSummary[] = [];
    for (const circle of params.circles) {
      if (circle.status === 'disputed') continue;
      const circleRaw = [
        circle.titleAr,
        circle.titleEn,
        circle.summaryAr,
        circle.summaryEn,
        ...circle.participants.flatMap((p) => [p.givesAr, p.givesEn, p.receivesAr, p.receivesEn]),
      ].join(' ');
      const circleDomains = inferSemanticDomains(circleRaw);
      if (!areSemanticDomainsCompatible(queryDomains, circleDomains)) continue;
      const circleWords = extractTopicTokens(circleRaw);
      const matched = effectiveTopics.filter((tok) => tokenMatchesText(tok, circleWords));
      if (matched.length === 0) continue;

      out.push({
        id: circle.id,
        titleAr: circle.titleAr,
        titleEn: circle.titleEn,
        status: circle.status,
        reasonAr: anonymised
          ? `دائرة تبادل متعددة الأطراف نشطة مرتبطة بـ (${matched.slice(0, 2).join('، ')}) — التفاصيل الشخصية محجوبة حسب صلاحية جلستك`
          : `دائرة تبادل متعددة الأطراف نشطة مرتبطة بـ (${matched.slice(0, 2).join('، ')})`,
        reasonEn: anonymised
          ? `Active multi-party circle matching (${matched.slice(0, 2).join(', ')}) — participant identities anonymised for your access level`
          : `Active multi-party circle matching (${matched.slice(0, 2).join(', ')})`,
        anonymised,
      });
    }
    return out.slice(0, 2);
  };

  if (effectiveTopics.length === 0 && !isGeneralDiscoveryAsk) {
    return {
      matchStatus: params.hasImage ? 'awaiting_match' : 'general_guidance',
      recommendations: [],
      potentialRecommendations: [],
      potentialCircles: [],
      effectiveIntent,
      topicTokens: [],
      locationConstraint: locationConstraint ? { ar: locationConstraint.ar, en: locationConstraint.en } : null,
      executionModeConstraint,
      timePreference,
      unavailableTopicalMatches: [],
    };
  }

  // General nearby discovery (ONLY when GPS or explicit location was resolved; never fake Downtown Cairo!)
  if (isGeneralDiscoveryAsk) {
    if (refLat === null || refLng === null) {
      return {
        matchStatus: 'awaiting_match',
        recommendations: [],
        potentialRecommendations: [],
        potentialCircles: [],
        effectiveIntent,
        topicTokens: [],
        locationConstraint: null,
        executionModeConstraint,
        timePreference,
        unavailableTopicalMatches: [],
      };
    }

    const nearbyAvailable = params.listings
      .filter(hasCoordinates)
      .filter((item) => {
        if (item.availabilityStatus !== 'available') return false;
        if (locationConstraint) {
          return itemMatchesLocation(item, locationConstraint);
        }
        return haversineKm(refLat, refLng, item.lat, item.lng) <= 25;
      })
      .map((item) => ({
        item,
        distanceKm: haversineKm(refLat, refLng, item.lat, item.lng),
      }))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 3);

    const recommendations: NasihMatchRecommendation[] = nearbyAvailable.map(({ item, distanceKm }) => {
      const execMode = inferExecutionMode(item);
      const constraintsAr: string[] = [
        `طريقة التنفيذ: ${formatExecutionModeLabel(execMode, 'ar')}`,
        `التوفر: ${item.timeWindowAr}`,
      ];
      const constraintsEn: string[] = [
        `Execution: ${formatExecutionModeLabel(execMode, 'en')}`,
        `Availability: ${item.timeWindowEn}`,
      ];
      if (item.cancellationRuleAr) constraintsAr.push(item.cancellationRuleAr);
      if (item.cancellationRuleEn) constraintsEn.push(item.cancellationRuleEn);
      if (item.isDemoData) {
        constraintsAr.push('سجل عرض تجريبي للمنصة');
        constraintsEn.push('Prototype demonstration listing');
      }

      return {
        listingId: item.id,
        providerAccountId: item.ownerAccountId || `acc-${item.id}`,
        providerNameAr: item.ownerNameAr,
        providerNameEn: item.ownerNameEn,
        isDemoData: Boolean(item.isDemoData),
        availabilityStatus: item.availabilityStatus,
        executionMode: execMode,
        distanceKm,
        matchConfidence: 'confirmed',
        matchReasonAr: `عرض متاح قريب (${distanceKm} كم — ${item.neighborhoodAr})`,
        matchReasonEn: `Available listing nearby (${distanceKm} km — ${item.neighborhoodEn})`,
        constraintsAr,
        constraintsEn,
        item,
      };
    });

    return {
      matchStatus: recommendations.length > 0 ? 'matched' : 'awaiting_match',
      recommendations,
      potentialRecommendations: [],
      potentialCircles: [],
      effectiveIntent,
      topicTokens: [],
      locationConstraint: locationConstraint ? { ar: locationConstraint.ar, en: locationConstraint.en } : null,
      executionModeConstraint,
      timePreference,
      unavailableTopicalMatches: [],
    };
  }

  // Topic-grounded matching with mandatory constraints separated from preferences
  const confirmedScored: Array<{ rec: NasihMatchRecommendation; score: number }> = [];
  const potentialScored: Array<{ rec: NasihMatchRecommendation; score: number }> = [];
  const unavailableTopicalMatches: NasihMatchEvaluation['unavailableTopicalMatches'] = [];
  const greaterCairoPattern = KNOWN_LOCATIONS.find((l) => l.key === 'greater_cairo');

  for (const item of params.listings) {
    // Mandatory constraint 1: Door compatibility
    const doorCompatible =
      effectiveIntent === 'need'
        ? item.door === 'have' || item.door === 'both'
        : effectiveIntent === 'have'
          ? item.door === 'need' || item.door === 'both'
          : true;
    if (!doorCompatible) continue;

    // Strip negative disclaimer clauses before domain & keyword extraction
    const cleanDescAr = item.descriptionAr.replace(/لا يغني عن الطوارئ|ليست بديلاً عن الطوارئ/g, '');
    const cleanDescEn = item.descriptionEn.replace(/not a substitute for emergency care|not emergency services/gi, '');

    // Mandatory constraint 2: Semantic domain compatibility gate
    const listingRawText = [
      item.titleAr,
      item.titleEn,
      cleanDescAr,
      cleanDescEn,
      item.categoryAr,
      item.categoryEn,
      item.customCategoryAr ?? '',
      item.customCategoryEn ?? '',
      item.conditionNoteAr ?? '',
      item.conditionNoteEn ?? '',
      item.providerQualificationsAr ?? '',
      item.providerQualificationsEn ?? '',
    ].join(' ');
    const listingDomains = inferSemanticDomains(listingRawText);
    if (!areSemanticDomainsCompatible(queryDomains, listingDomains)) continue;

    // Mandatory constraint 3: Genuine domain-specific topical/capability match
    const capabilityWords = extractTopicTokens(listingRawText);
    const matchedTopics = effectiveTopics.filter((tok) => tokenMatchesText(tok, capabilityWords));
    if (matchedTopics.length === 0) continue;

    // Mandatory constraint 4: Availability status
    const unavailable = item.availabilityStatus !== 'available';
    if (unavailable) {
      unavailableTopicalMatches.push({
        listingId: item.id,
        titleAr: item.titleAr,
        titleEn: item.titleEn,
        availabilityStatus: item.availabilityStatus,
      });
      if (item.availabilityStatus !== 'in_active_circle') continue;
    }

    const execMode = inferExecutionMode(item);

    // Mandatory constraint 5: Execution mode
    if (executionModeConstraint === 'remote' && execMode !== 'remote' && execMode !== 'hybrid') {
      continue;
    }
    if (executionModeConstraint === 'in_person' && execMode === 'remote') {
      continue;
    }

    const distanceKm =
      refLat !== null && refLng !== null && hasCoordinates(item)
        ? haversineKm(refLat, refLng, item.lat, item.lng)
        : null;
    const timeHit = timePreference ? itemMatchesTimePreference(item, timePreference) : false;

    // Mandatory constraint 6: Strict geographic relevance for in-person services
    const locHit = locationConstraint ? itemMatchesLocation(item, locationConstraint) : false;
    const canServeAcrossLocations = execMode === 'remote' || execMode === 'hybrid' || execMode === 'delivery';
    let isPotentialBoundaryRelaxation = false;

    if (locationConstraint && !locHit && !canServeAcrossLocations) {
      // Do NOT silently widen explicit Cairo / Giza / district borders!
      // Instead, if the user asked for Cairo/Giza or a Greater Cairo district and an exact-specialty match exists
      // elsewhere inside Greater Cairo (e.g. Sheikh Zayed / Giza when Cairo was queried), classify ONLY as a
      // clearly disclosed `potential` opportunity, never a confirmed Cairo match.
      const locGov = inferLocationGovernorateKey(locationConstraint.key);
      const itemInGreaterCairo = greaterCairoPattern ? itemMatchesLocation(item, greaterCairoPattern) : false;
      if ((locGov === 'cairo' || locGov === 'giza') && itemInGreaterCairo) {
        isPotentialBoundaryRelaxation = true;
      } else {
        continue;
      }
    }

    let score = matchedTopics.length * 5;
    if (locHit) score += 4;
    if (timeHit) score += 2;
    if (distanceKm !== null) {
      if (distanceKm <= 5) score += 2;
      else if (distanceKm <= 15) score += 1;
    }

    const reasonsAr: string[] = [
      `توافق تخصصي مباشر (${matchedTopics.slice(0, 3).join('، ')})`,
    ];
    const reasonsEn: string[] = [
      `Direct capability/topic match (${matchedTopics.slice(0, 3).join(', ')})`,
    ];

    if (isPotentialBoundaryRelaxation && locationConstraint) {
      reasonsAr.push(
        `فرصة محتملة خارج «${locationConstraint.ar}» — مسجل في ${item.neighborhoodAr}، ${item.governorateAr} ضمن نطاق القاهرة الكبرى${distanceKm !== null ? ` (${distanceKm} كم)` : ''}`
      );
      reasonsEn.push(
        `Potential adjacent opportunity outside ${locationConstraint.en} — registered in ${item.neighborhoodEn}, ${item.governorateEn} within Greater Cairo${distanceKm !== null ? ` (${distanceKm} km)` : ''}`
      );
    } else if (locHit && locationConstraint) {
      reasonsAr.push(`يطابق النطاق الجغرافي المطلوب (${item.neighborhoodAr}، ${item.governorateAr})`);
      reasonsEn.push(`Matches requested area (${item.neighborhoodEn}, ${item.governorateEn})`);
    } else if (executionModeConstraint === 'remote' || (locationConstraint && (execMode === 'remote' || execMode === 'hybrid'))) {
      reasonsAr.push('متاح تنفيذه أونلاين / عن بُعد');
      reasonsEn.push('Available remotely / online');
    }

    if (timeHit) {
      reasonsAr.push(`يناسب التوقيت المفضّل (${item.timeWindowAr})`);
      reasonsEn.push(`Fits preferred timing (${item.timeWindowEn})`);
    }

    const distLabelAr = distanceKm !== null ? ` (${distanceKm} كم)` : '';
    const distLabelEn = distanceKm !== null ? ` (${distanceKm} km)` : '';
    const constraintsAr: string[] = [
      `التوفر: ${item.timeWindowAr}`,
      `طريقة التنفيذ: ${formatExecutionModeLabel(execMode, 'ar')}`,
      `الموقع المسجل: ${item.neighborhoodAr}، ${item.governorateAr}${distLabelAr}`,
    ];
    const constraintsEn: string[] = [
      `Availability: ${item.timeWindowEn}`,
      `Execution: ${formatExecutionModeLabel(execMode, 'en')}`,
      `Registered location: ${item.neighborhoodEn}, ${item.governorateEn}${distLabelEn}`,
    ];

    if (item.providerQualificationsAr) constraintsAr.push(item.providerQualificationsAr);
    if (item.providerQualificationsEn) constraintsEn.push(item.providerQualificationsEn);
    if (item.cancellationRuleAr) constraintsAr.push(item.cancellationRuleAr);
    if (item.cancellationRuleEn) constraintsEn.push(item.cancellationRuleEn);
    if (item.termsAr) constraintsAr.push(item.termsAr);
    if (item.termsEn) constraintsEn.push(item.termsEn);
    if (item.isDemoData) {
      constraintsAr.push('بيانات عرض تجريبية موسومة (ليست معاملة فعلية بعد)');
      constraintsEn.push('Marked demo listing (prototype data)');
    }
    if (unavailable) {
      reasonsAr.unshift('فرصة مشروطة: الإعلان داخل دائرة نشطة؛ الإتاحة غير مؤكدة');
      reasonsEn.unshift('Conditional opportunity: listing is in an active circle; availability is unconfirmed');
      constraintsAr.unshift('لا يمكن تأكيد التوفر أو الحجز من هذا الإعلان');
      constraintsEn.unshift('Availability or booking cannot be confirmed from this listing');
    }

    const rec: NasihMatchRecommendation = {
      listingId: item.id,
      providerAccountId: item.ownerAccountId || `acc-${item.id}`,
      providerNameAr: item.ownerNameAr,
      providerNameEn: item.ownerNameEn,
      isDemoData: Boolean(item.isDemoData),
      availabilityStatus: item.availabilityStatus,
      executionMode: execMode,
      distanceKm,
      matchConfidence: isPotentialBoundaryRelaxation || unavailable ? 'potential' : 'confirmed',
      matchReasonAr: reasonsAr.join(' · '),
      matchReasonEn: reasonsEn.join(' · '),
      constraintsAr,
      constraintsEn,
      item,
    };

    if (isPotentialBoundaryRelaxation || unavailable) {
      potentialScored.push({ rec, score });
    } else {
      confirmedScored.push({ rec, score });
    }
  }

  const recommendations = confirmedScored
    .sort((a, b) => b.score - a.score || (a.rec.distanceKm ?? 999) - (b.rec.distanceKm ?? 999))
    .slice(0, 4)
    .map((entry) => entry.rec);

  const potentialRecommendations = potentialScored
    .sort((a, b) => b.score - a.score || (a.rec.distanceKm ?? 999) - (b.rec.distanceKm ?? 999))
    .slice(0, 3)
    .map((entry) => entry.rec);

  const potentialCircles = evaluatePotentialCircles();

  return {
    matchStatus: recommendations.length > 0 ? 'matched' : 'awaiting_match',
    recommendations,
    potentialRecommendations,
    potentialCircles,
    effectiveIntent,
    topicTokens: effectiveTopics,
    locationConstraint: locationConstraint ? { ar: locationConstraint.ar, en: locationConstraint.en } : null,
    executionModeConstraint,
    timePreference,
    unavailableTopicalMatches,
  };
}

export interface MatchedOpportunity {
  item: ListingItem;
  score: number;
  reasonAr: string;
  reasonEn: string;
}

export interface MatchedCircle {
  circle: CircleRecord;
  score: number;
  reasonAr: string;
  reasonEn: string;
}

/**
 * Deterministically searches ONLY real listings in the platform database.
 * Never invents offers or prices. Separates topic capability match from location/availability constraints.
 */
export function matchRealListingsForNeed(params: {
  needText: string;
  track?: TrackType | 'all';
  governorateAr?: string;
  listings: ListingItem[];
}): MatchedOpportunity[] {
  const tokens = extractTopicTokens(params.needText);
  const govNorm = params.governorateAr ? normalizeArabic(params.governorateAr) : '';

  const offerPool = params.listings.filter(
    (item) => (item.door === 'have' || item.door === 'both') && item.availabilityStatus === 'available'
  );

  if (tokens.length === 0 && (!params.track || params.track === 'all' || params.track === 'general')) {
    return [];
  }

  const results: MatchedOpportunity[] = [];

  for (const item of offerPool) {
    const haystackWords = extractTopicTokens(
      [
        item.titleAr,
        item.titleEn,
        item.descriptionAr,
        item.descriptionEn,
        item.categoryAr,
        item.categoryEn,
        item.customCategoryAr ?? '',
        item.customCategoryEn ?? '',
        item.conditionNoteAr ?? '',
        item.conditionNoteEn ?? '',
      ].join(' ')
    );

    let score = 0;
    const matchedWords: string[] = [];

    for (const tok of tokens) {
      if (tokenMatchesText(tok, haystackWords)) {
        score += 4;
        matchedWords.push(tok);
      }
    }

    const sameTrack =
      params.track && params.track !== 'all' && params.track !== 'general' && item.track === params.track;
    if (sameTrack) score += 2;

    const sameGov =
      govNorm &&
      (normalizeArabic(item.governorateAr).includes(govNorm) ||
        normalizeArabic(item.neighborhoodAr).includes(govNorm));
    if (sameGov && score > 0) score += 2;

    // Require genuine topic overlap when keywords exist; never match solely on city name
    const qualifies = tokens.length > 0 ? matchedWords.length > 0 : Boolean(sameTrack);
    if (!qualifies) continue;

    const reasonsAr: string[] = [];
    const reasonsEn: string[] = [];
    if (matchedWords.length > 0) {
      reasonsAr.push(`تطابق مباشر مع كلمات احتياجك (${matchedWords.slice(0, 3).join('، ')})`);
      reasonsEn.push(`Direct keyword match (${matchedWords.slice(0, 3).join(', ')})`);
    }
    if (sameTrack) {
      reasonsAr.push('نفس المسار المطلوب');
      reasonsEn.push('Same track');
    }
    if (sameGov) {
      reasonsAr.push(`في نفس المحافظة (${item.governorateAr})`);
      reasonsEn.push(`Same governorate (${item.governorateEn})`);
    }

    results.push({
      item,
      score,
      reasonAr: reasonsAr.join(' · '),
      reasonEn: reasonsEn.join(' · '),
    });
  }

  return results.sort((a, b) => b.score - a.score).slice(0, 6);
}

/**
 * Searches real listings for direct two-way swaps and real multi-party circles
 * strictly using the live platform database.
 */
export function matchDirectSwapsAndCircles(params: {
  haveText: string;
  needText: string;
  haveTrack?: TrackType;
  needTrack?: TrackType;
  governorateAr?: string;
  listings: ListingItem[];
  circles: CircleRecord[];
}): {
  directSwaps: MatchedOpportunity[];
  matchedCircles: MatchedCircle[];
} {
  const haveTokens = extractTopicTokens(params.haveText);
  const needTokens = extractTopicTokens(params.needText);
  const govNorm = params.governorateAr ? normalizeArabic(params.governorateAr) : '';

  const directSwaps: MatchedOpportunity[] = [];

  if (haveTokens.length > 0 || needTokens.length > 0) {
    for (const item of params.listings) {
      if (item.availabilityStatus !== 'available') continue;
      const haystackWords = extractTopicTokens(
        [
          item.titleAr,
          item.titleEn,
          item.descriptionAr,
          item.descriptionEn,
          item.categoryAr,
          item.categoryEn,
          item.customCategoryAr ?? '',
          item.customCategoryEn ?? '',
        ].join(' ')
      );

      const offersWhatUserNeeds =
        (item.door === 'have' || item.door === 'both') &&
        needTokens.some((t) => tokenMatchesText(t, haystackWords));

      const needsWhatUserHas =
        (item.door === 'need' || item.door === 'both') &&
        haveTokens.some((t) => tokenMatchesText(t, haystackWords));

      if (!offersWhatUserNeeds && !needsWhatUserHas) continue;

      let score = 0;
      if (offersWhatUserNeeds) score += 5;
      if (needsWhatUserHas) score += 5;
      if (offersWhatUserNeeds && needsWhatUserHas) score += 6; // Mutual two-way match!
      if (govNorm && normalizeArabic(item.governorateAr).includes(govNorm)) score += 2;

      let reasonAr = '';
      let reasonEn = '';
      if (offersWhatUserNeeds && needsWhatUserHas) {
        reasonAr = 'توافق تبادل مباشر ثنائي: يعرض ما تحتاجه ويبحث عما لديك';
        reasonEn = 'Two-way direct swap match: offers what you need and seeks what you have';
      } else if (offersWhatUserNeeds) {
        reasonAr = 'يعرض فرصة مطابقة لما تحتاجه';
        reasonEn = 'Offers an item/service matching what you need';
      } else {
        reasonAr = 'يبحث عن شيء مشابه لما تملكه حالياً';
        reasonEn = 'Looking for something matching what you currently have';
      }

      directSwaps.push({ item, score, reasonAr, reasonEn });
    }
  }

  directSwaps.sort((a, b) => b.score - a.score);

  // Match real multi-party circles from database
  const allTokens = [...haveTokens, ...needTokens];
  const matchedCircles: MatchedCircle[] = [];

  for (const circle of params.circles) {
    const circleWords = extractTopicTokens(
      [
        circle.titleAr,
        circle.titleEn,
        circle.summaryAr,
        circle.summaryEn,
        ...circle.participants.flatMap((p) => [
          p.givesAr,
          p.givesEn,
          p.receivesAr,
          p.receivesEn,
        ]),
      ].join(' ')
    );

    const haveHit = haveTokens.some((t) => tokenMatchesText(t, circleWords));
    const needHit = needTokens.some((t) => tokenMatchesText(t, circleWords));
    const anyHit = allTokens.some((t) => tokenMatchesText(t, circleWords));

    let score = 0;
    if (haveHit) score += 5;
    if (needHit) score += 5;
    if (haveHit && needHit) score += 5;
    if (!anyHit && allTokens.length === 0) score = 1;

    if (score > 0) {
      const reasonAr =
        haveHit && needHit
          ? 'دائرة مسجلة تجمع بين ما تملكه وما تحتاجه عبر أطراف متعددة'
          : haveHit
            ? 'دائرة قائمة يمكن لما تملكه إغلاق حلقة فيها'
            : needHit
              ? 'دائرة قائمة تتضمن ما تحتاجه ضمن أطرافها'
              : 'دائرة تبادل متعددة الأطراف متاحة حالياً للاستكشاف';

      const reasonEn =
        haveHit && needHit
          ? 'Existing circle bridging both what you have and what you need'
          : haveHit
            ? 'Existing circle where what you have can complete a link'
            : needHit
              ? 'Existing circle containing what you need among its parties'
              : 'Active multi-party circle currently open for exploration';

      matchedCircles.push({ circle, score, reasonAr, reasonEn });
    }
  }

  matchedCircles.sort((a, b) => b.score - a.score);

  return {
    directSwaps: directSwaps.slice(0, 6),
    matchedCircles,
  };
}
