import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AccessTier,
  CircleRecord,
  DoorType,
  EngineRun,
  EngineUpdateNotice,
  ExecutionMode,
  InternalPlatformSnapshot,
  ListingItem,
  MaatOffer,
  MeetingVenue,
  NebuWallet,
  PlatformSnapshot,
  RegistrationConsentRecord,
  ServerAccountSession,
  TrackType,
  UserRole,
  ValuationRecord,
  ValuationSchedulerState,
  VerificationStatus,
  WabotiShipment,
} from '../src/types.ts';
import { getEffectivePermissions, normalizeVerificationStatus } from '../shared/accessControl.ts';
import { ListingPublicationError, publicationKeyHash, type ListingPublication } from './listingPublication.ts';

const initialListings: ListingItem[] = [
  {
    id: 'lst-101',
    door: 'both',
    track: 'goods',
    titleAr: 'لابتوب Lenovo ThinkPad بشاشة مكسورة (باقي المكونات سليمة تماماً)',
    titleEn: 'Lenovo ThinkPad Laptop — Cracked Screen Only (Rest Fully Working)',
    descriptionAr:
      'البطارية والشاحن الأصلي واللوحة الأم وذاكرة 16GB SSD كلها تعمل بكفاءة عالية، العيب الوحيد هو كسر الشاشة. أبحث عن طقم سماعات منزلية أو استخدام مفيد في دائرة.',
    descriptionEn:
      'Original battery, charger, motherboard, and 16GB RAM/SSD are all healthy; only the display panel is cracked. Looking for home speakers or a circle opportunity.',
    conditionNoteAr: 'العيب الموثق كما ذُكر: الشاشة فقط مكسورة — البطارية والشاحن واللوحة سليمة.',
    conditionNoteEn: 'Stated condition preserved: screen panel cracked only — battery, charger & board healthy.',
    categoryAr: 'إلكترونيات وقطع نافعة',
    categoryEn: 'Electronics & Useful Parts',
    ownerNameAr: 'كريم المنشاوي',
    ownerNameEn: 'Karim El-Menshawy',
    ownerRole: 'individual',
    ownerTier: 'kyc',
    governorateAr: 'القاهرة',
    governorateEn: 'Cairo',
    neighborhoodAr: 'المعادي — دجلة',
    neighborhoodEn: 'Maadi — Degla',
    lat: 29.9602,
    lng: 31.2769,
    valueNebu: 5800,
    availabilityStatus: 'available',
    timeWindowAr: 'مساءً بعد 6 م أو عطلة نهاية الأسبوع',
    timeWindowEn: 'Evenings after 6 PM or weekends',
    unlockIdeasAr: [
      'استخدامه كجهاز مكتبي بتوصيله بشاشة خارجية',
      'صيانة الشاشة عبر مسار رهوان ثم الاستفادة منه',
      'تقديمه لمركز صيانة أو طالب برمجة ضمن دائرة متعددة الأطراف',
    ],
    unlockIdeasEn: [
      'Use as a desktop workstation via external HDMI monitor',
      'Targeted screen replacement via Rahwan repair path',
      'Include in a multi-party circle for a technician or CS student',
    ],
    requiresShipping: true,
    createdAt: '2026-11-20',
  },
  {
    id: 'lst-102',
    door: 'have',
    track: 'saba',
    titleAr: 'دروس رياضيات وفيزياء للمرحلة الإعدادية والثانوية — أوقات مسائية متاحة',
    titleEn: 'Evening Math & Physics Tutoring (Prep & High School)',
    descriptionAr:
      'معلم أول رياضيات بالمعادي لدي أمسيتان فارغتان أسبوعياً، أقدم شرحاً فردياً أو لمجموعات صغيرة حضورياً أو أونلاين لمحافظات مصر.',
    descriptionEn:
      'Senior math teacher in Maadi with two open evenings per week. Available for 1-on-1 or small group lessons in person or online across Egypt.',
    categoryAr: 'سباو — تعليم ومعرفة',
    categoryEn: 'Saba — Education & Knowledge',
    ownerNameAr: 'أ. محمود عبد الفتاح',
    ownerNameEn: 'Mr. Mahmoud Abdel-Fattah',
    ownerRole: 'individual',
    ownerTier: 'kyc',
    governorateAr: 'القاهرة',
    governorateEn: 'Cairo',
    neighborhoodAr: 'المعادي — شارع 9',
    neighborhoodEn: 'Maadi — Street 9',
    lat: 29.9628,
    lng: 31.2598,
    valueNebu: 350,
    availabilityStatus: 'in_active_circle',
    timeWindowAr: 'الأحد والثلاثاء من 6 م إلى 9 م',
    timeWindowEn: 'Sun & Tue, 6 PM – 9 PM',
    unlockIdeasAr: [
      'ربط الساعات الفارغة بطلاب الحي أو محافظات أخرى أونلاين',
      'المشاركة في دائرة مقابل صيانة منزلية أو أجهزة',
    ],
    unlockIdeasEn: [
      'Match open evening hours with nearby families or remote students',
      'Join a multi-party circle in exchange for home repair or appliances',
    ],
    requiresShipping: false,
    providerQualificationsAr: 'بكالوريوس علوم وتربية — خبرة تدريس 12 عاماً (تحقق هوية ومؤهل)',
    providerQualificationsEn: 'B.Sc. Education — 12 years teaching experience (ID & credential verified)',
    cancellationRuleAr: 'إلغاء مجاني قبل الموعد بـ 12 ساعة دون أي خصم',
    cancellationRuleEn: 'Free cancellation up to 12 hours prior with zero penalty',
    createdAt: '2026-11-21',
  },
  {
    id: 'lst-103',
    door: 'both',
    track: 'goods',
    titleAr: 'ثلاجة توشيبا 14 قدم بحالة جيدة + فرق نبو مقابل ثلاجة إنفرتر جديدة',
    titleEn: 'Working Toshiba 14ft Fridge + Nebu Difference for New Inverter Fridge',
    descriptionAr:
      'الثلاجة تعمل بكفاءة ممتازة بدون أعطال وتخدم أسرة متوسطة. أرغب في الترقية لموديل أكبر عبر دائرة مع أسرة تحتاجها وتاجر أجهزة.',
    descriptionEn:
      'Well-maintained working refrigerator suitable for a medium household. Seeking an upgrade to a newer model via a circle linking a buyer and an appliance merchant.',
    conditionNoteAr: 'تعمل بكفاءة، خدش خارجي بسيط في الجانب الأيمن.',
    conditionNoteEn: 'Fully functional cooling, minor cosmetic scratch on right panel.',
    categoryAr: 'أجهزة منزلية',
    categoryEn: 'Home Appliances',
    ownerNameAr: 'سمر حسنين',
    ownerNameEn: 'Samar Hassanein',
    ownerRole: 'individual',
    ownerTier: 'kyc',
    governorateAr: 'الجيزة',
    governorateEn: 'Giza',
    neighborhoodAr: 'الدقي — ميدان المساحة',
    neighborhoodEn: 'Dokki — Mesaha Square',
    lat: 30.0385,
    lng: 31.2118,
    valueNebu: 11500,
    availabilityStatus: 'in_active_circle',
    timeWindowAr: 'متاح للمعاينة والجمع خلال 48 ساعة',
    timeWindowEn: 'Available for inspection & pickup within 48h',
    unlockIdeasAr: [
      'دائرة ترقية: تسليم الثلاجة لأسرة محتاجة ودفع فرق القيمة للتاجر عبر نبو',
      'معاينة ونقل موثق عبر وبوتي خلال 48 ساعة',
    ],
    unlockIdeasEn: [
      'Upgrade circle: older fridge goes to a family, Nebu difference settles merchant',
      'Documented inspection and transport via Waboti within 48 hours',
    ],
    requiresShipping: true,
    createdAt: '2026-11-19',
  },
  {
    id: 'lst-104',
    door: 'have',
    track: 'goods',
    titleAr: 'ثلاجة شارب إنفرتر 18 قدم جديدة بالضمان — معرض النيل للأجهزة',
    titleEn: 'Brand-New Sharp 18ft Inverter Fridge (Warranty) — Nile Appliances',
    descriptionAr:
      'جهاز جديد بضمان الوكيل الرسمي 10 سنوات. المعرض يقبل الدفع المباشر أو التسوية عبر وحدة نبو ضمن دوائر الترقية للأسر.',
    descriptionEn:
      'Factory-sealed appliance with 10-year official warranty. Merchant accepts direct purchase or Nebu settlement inside multi-party upgrade circles.',
    categoryAr: 'تاجر — أجهزة منزلية جديدة',
    categoryEn: 'Merchant — New Appliances',
    ownerNameAr: 'معرض النيل للأجهزة المنزلية',
    ownerNameEn: 'Nile Home Appliances Showroom',
    ownerRole: 'merchant',
    ownerTier: 'kyc',
    governorateAr: 'القاهرة',
    governorateEn: 'Cairo',
    neighborhoodAr: 'مدينة نصر — شارع مكرم عبيد',
    neighborhoodEn: 'Nasr City — Makram Ebeid St.',
    lat: 30.0626,
    lng: 31.3455,
    valueNebu: 26500,
    availabilityStatus: 'available',
    timeWindowAr: 'يومياً 10 ص – 10 م',
    timeWindowEn: 'Daily 10 AM – 10 PM',
    unlockIdeasAr: [
      'البيع عبر دائرة ترقية دون حاجة التاجر لاستلام الجهاز المستعمل',
    ],
    unlockIdeasEn: [
      'Sell through an upgrade circle without taking in used inventory directly',
    ],
    requiresShipping: true,
    createdAt: '2026-11-22',
  },
  {
    id: 'lst-105',
    door: 'have',
    track: 'rahwan',
    titleAr: 'فني صيانة أجهزة منزلية وتبريد وتكييف — إصلاح الجزء المعطل فقط',
    titleEn: 'Appliance & HVAC Repair Technician — Targeted Fault Repair',
    descriptionAr:
      'صيانة غسالات وثلاجات وتكييف في موقعك بقطع غيار أصلية وفحص واضح قبل العمل. مساعدة عملية سريعة وليست بديلاً عن الطوارئ.',
    descriptionEn:
      'On-site repair for washers, fridges, and AC units focusing strictly on the faulty component with transparent pre-work quote. Practical help, not emergency services.',
    categoryAr: 'رهوان — مساعدة عملية وصيانة',
    categoryEn: 'Rahwan — Quick Practical Help & Repair',
    ownerNameAr: 'أسامة الفقي',
    ownerNameEn: 'Osama El-Feki',
    ownerRole: 'individual',
    ownerTier: 'kyc',
    governorateAr: 'القاهرة',
    governorateEn: 'Cairo',
    neighborhoodAr: 'مصر الجديدة — روكسي',
    neighborhoodEn: 'Heliopolis — Roxy',
    lat: 30.0911,
    lng: 31.3156,
    valueNebu: 600,
    availabilityStatus: 'available',
    timeWindowAr: 'السبت إلى الخميس 11 ص – 8 م',
    timeWindowEn: 'Sat – Thu, 11 AM – 8 PM',
    unlockIdeasAr: [
      'تحويل خبرة الصيانة لقيمة في دائرة للحصول على غسالة أو أدوات ورشة',
    ],
    unlockIdeasEn: [
      'Exchange repair visits inside a circle for appliances or workshop tools',
    ],
    requiresShipping: false,
    providerQualificationsAr: 'دبلوم تبريد وتكييف — 9 سنوات خبرة صيانة منزلية موثقة',
    providerQualificationsEn: 'HVAC Technical Diploma — 9 years verified field experience',
    cancellationRuleAr: 'إلغاء مجاني قبل تحرك الفني بـ 3 ساعات',
    cancellationRuleEn: 'Free cancellation up to 3 hours before technician dispatch',
    createdAt: '2026-11-22',
  },
  {
    id: 'lst-106',
    door: 'have',
    track: 'hamo',
    titleAr: 'مقعدان شاغران يومياً في رحلة عمل: التجمع الخامس ⟵ القرية الذكية',
    titleEn: '2 Spare Seats on Daily Commute: New Cairo → Smart Village',
    descriptionAr:
      'أتحرك يومياً من الأحد للخميس الساعة 7:30 صباحاً بسيارتي الخاصة وأعود 5:00 مساءً. مشاركة رحلة قائمة لتقاسم الوقود وفق قواعد السلامة والاتفاق.',
    descriptionEn:
      'Driving Sunday–Thursday at 7:30 AM from New Cairo to Smart Village, returning 5:00 PM. Sharing an existing commute under clear safety and cost-sharing agreement.',
    categoryAr: 'همو — سعة متاحة ومشاركة رحلة',
    categoryEn: 'Hamo — Spare Capacity & Commute Sharing',
    ownerNameAr: 'م. طارق جلال',
    ownerNameEn: 'Eng. Tarek Galal',
    ownerRole: 'individual',
    ownerTier: 'kyc',
    governorateAr: 'القاهرة',
    governorateEn: 'Cairo',
    neighborhoodAr: 'التجمع الخامس — شارع التسعين',
    neighborhoodEn: 'New Cairo — 90th Street',
    lat: 30.0254,
    lng: 31.4822,
    valueNebu: 90,
    availabilityStatus: 'available',
    timeWindowAr: 'الأحد – الخميس 7:30 ص',
    timeWindowEn: 'Sun – Thu, 7:30 AM',
    unlockIdeasAr: [
      'الاستفادة من مقاعد فارغة في رحلة قائمة يومياً مع جيران نفس المسار',
    ],
    unlockIdeasEn: [
      'Share unused seats on a daily commute with neighbors heading the same way',
    ],
    requiresShipping: false,
    providerQualificationsAr: 'عضو موثق الهوية (KYC) — مشاركة رحلة قائمة وليست خدمة أجرة عند الطلب',
    providerQualificationsEn: 'KYC verified member — existing trip sharing, not on-demand taxi',
    cancellationRuleAr: 'إشعار قبل الموعد بـ 6 ساعات على الأقل',
    cancellationRuleEn: 'At least 6 hours notice before departure',
    createdAt: '2026-11-23',
  },
  {
    id: 'lst-107',
    door: 'have',
    track: 'goods',
    titleAr: 'طابعة ألوان HP + شاشتان 24 بوصة تعملان بكفاءة ولا تُستعملان',
    titleEn: 'Working HP Color Printer + Two 24-inch Monitors (Unused)',
    descriptionAr:
      'أجهزة مكتبية منزلية بحالة ممتازة غير مستخدمة منذ انتهاء مشروعنا. متاحة للبيع المباشر أو للتبادل داخل دائرة أو إهداء جزئي لطالب.',
    descriptionEn:
      'Clean home-office equipment sitting idle since our project wrapped. Open for direct sale, multi-party circle, or partial gift to a student.',
    conditionNoteAr: 'الشاشتان بحالة ممتازة، الطابعة تحتاج خرطوشة حبر أسود قريباً.',
    conditionNoteEn: 'Both monitors spotless; printer will need a fresh black ink cartridge soon.',
    categoryAr: 'أجهزة مكتبية',
    categoryEn: 'Office Hardware',
    ownerNameAr: 'أسرة د. هاني سلامة',
    ownerNameEn: 'Dr. Hany Salama Family',
    ownerRole: 'individual',
    ownerTier: 'phone',
    governorateAr: 'الإسكندرية',
    governorateEn: 'Alexandria',
    neighborhoodAr: 'سموحة — شارع فوزي معاذ',
    neighborhoodEn: 'Smouha — Fawzy Moaz St.',
    lat: 31.2156,
    lng: 29.9422,
    valueNebu: 6400,
    availabilityStatus: 'available',
    timeWindowAr: 'الجمعة والسبت 2 م – 7 م',
    timeWindowEn: 'Fri & Sat, 2 PM – 7 PM',
    unlockIdeasAr: [
      'الشاشة الخارجية تحل مشكلة صاحب اللابتوب المكسور الشاشة فوراً!',
      'متاحة كوحدة واحدة أو منفصلة حسب حاجة الطرف الآخر',
    ],
    unlockIdeasEn: [
      'External monitor pairs directly with a cracked-screen laptop!',
      'Available together or split according to each member’s need',
    ],
    requiresShipping: true,
    createdAt: '2026-11-21',
  },
  {
    id: 'lst-108',
    door: 'have',
    track: 'seneb',
    titleAr: 'تنسيق رعاية تمريضية منزلية ومواعيد متابعة لكبار السن',
    titleEn: 'Home Nursing Care & Elderly Follow-Up Coordination',
    descriptionAr:
      'تنظيم زيارات تمريض منزلي مرخصة ومتابعة جدول المواعيد الدورية بالقاهرة الكبرى. مسار تنسيقي فقط ولا يقدم تشخيصاً طبياً ولا يغني عن الطوارئ.',
    descriptionEn:
      'Scheduling licensed home nursing visits and routine follow-up appointments in Greater Cairo. Coordination only — no medical diagnosis and not a substitute for emergency care.',
    categoryAr: 'سنب — تنسيق خدمات صحية',
    categoryEn: 'Seneb — Health Services Coordination',
    ownerNameAr: 'مكتب رعاية سنب المعتمد — المهندسين',
    ownerNameEn: 'Seneb Accredited Care Desk — Mohandessin',
    ownerRole: 'institution',
    ownerTier: 'kyc',
    governorateAr: 'الجيزة',
    governorateEn: 'Giza',
    neighborhoodAr: 'المهندسين — جامعة الدول العربية',
    neighborhoodEn: 'Mohandessin — Gameat El-Dowal',
    lat: 30.0566,
    lng: 31.2001,
    valueNebu: 450,
    availabilityStatus: 'available',
    timeWindowAr: 'تنسيق يومي 9 ص – 9 م',
    timeWindowEn: 'Daily coordination 9 AM – 9 PM',
    unlockIdeasAr: [
      'توضيح هوية مقدم الخدمة ومؤهله والتكلفة قبل القبول',
    ],
    unlockIdeasEn: [
      'Provider identity, license, pricing & cancellation terms shown before acceptance',
    ],
    requiresShipping: false,
    providerQualificationsAr: 'ترخيص رعاية منزلية سارٍ — طاقم تمريض مسجل بنقابة التمريض',
    providerQualificationsEn: 'Active home-care license — registered nursing syndicate staff',
    cancellationRuleAr: 'إلغاء أو تعديل الموعد مجاناً قبل الزيارة بـ 6 ساعات',
    cancellationRuleEn: 'Free cancellation or rescheduling up to 6 hours before visit',
    createdAt: '2026-11-20',
  },
  {
    id: 'lst-109',
    door: 'have',
    track: 'sia',
    titleAr: 'معاينة هندسية واستشارة توزيع مساحات وتشطيب شقق سكنية',
    titleEn: 'Engineering Site Inspection & Residential Layout Consultation',
    descriptionAr:
      'مهندس معماري نقابي أقدم فحصاً هندسياً للوحدات قبل الشراء وتوزيعاً ذكياً للفرش والإضاءة بالشيخ زايد وأكتوبر.',
    descriptionEn:
      'Licensed architect offering pre-purchase apartment inspections and space/lighting layout plans in Sheikh Zayed & 6th of October.',
    categoryAr: 'سيا — خدمات هندسية',
    categoryEn: 'Sia — Engineering Services',
    ownerNameAr: 'م. عمر الشاذلي',
    ownerNameEn: 'Eng. Omar El-Shazly',
    ownerRole: 'individual',
    ownerTier: 'kyc',
    governorateAr: 'الجيزة',
    governorateEn: 'Giza',
    neighborhoodAr: 'الشيخ زايد — الحي الرابع',
    neighborhoodEn: 'Sheikh Zayed — District 4',
    lat: 30.0369,
    lng: 30.9852,
    valueNebu: 1200,
    availabilityStatus: 'available',
    timeWindowAr: 'الأربعاء والجمعة صباحاً',
    timeWindowEn: 'Wed & Fri mornings',
    unlockIdeasAr: [
      'استشارة هندسية واضحة النطاق بدون مراحل شحن سلع',
    ],
    unlockIdeasEn: [
      'Clearly scoped engineering consultation with zero goods-shipping overhead',
    ],
    requiresShipping: false,
    providerQualificationsAr: 'عضو نقابة المهندسين المصرية — خبرة 10 سنوات تصميم وتنفيذ',
    providerQualificationsEn: 'Egyptian Engineers Syndicate member — 10 years design & execution',
    cancellationRuleAr: 'إلغاء مجاني قبل موعد المعاينة بـ 24 ساعة',
    cancellationRuleEn: 'Free cancellation up to 24 hours before site visit',
    createdAt: '2026-11-18',
  },
  {
    id: 'lst-110',
    door: 'need',
    track: 'saba',
    titleAr: 'محتاج مدرسة أو مدرس لغة إنجليزية ورياضيات لابنتي (الصف الأول الإعدادي)',
    titleEn: 'Looking for Prep-1 Math & English Tutor for My Daughter',
    descriptionAr:
      'أبحث عن مدرس صبور وموثق بالقرب من المعادي أو أونلاين لموعدين أسبوعياً مساءً.',
    descriptionEn:
      'Seeking a patient, verified tutor near Maadi or online twice weekly in the evening.',
    categoryAr: 'سباو — طلب تعليم',
    categoryEn: 'Saba — Learning Request',
    ownerNameAr: 'وليد عاطف',
    ownerNameEn: 'Walid Atef',
    ownerRole: 'individual',
    ownerTier: 'phone',
    governorateAr: 'القاهرة',
    governorateEn: 'Cairo',
    neighborhoodAr: 'المعادي الجديدة — شارع اللاسلكي',
    neighborhoodEn: 'New Maadi — El-Laselky St.',
    lat: 29.9721,
    lng: 31.2814,
    valueNebu: 350,
    availabilityStatus: 'available',
    timeWindowAr: 'الأحد والثلاثاء بعد 6 مساءً',
    timeWindowEn: 'Sun & Tue after 6 PM',
    unlockIdeasAr: [
      'توافق قريب على بُعد 1.8 كم مع أ. محمود عبد الفتاح في المعادي',
    ],
    unlockIdeasEn: [
      'High-proximity match (1.8 km) with Mr. Mahmoud Abdel-Fattah in Maadi',
    ],
    requiresShipping: false,
    createdAt: '2026-11-23',
  },
  {
    id: 'lst-111',
    door: 'have',
    track: 'goods',
    titleAr: 'غسالة أوتوماتيك زانوسي 7 كيلو تعمل بكفاءة — المنصورة',
    titleEn: 'Working Zanussi 7kg Automatic Washing Machine — Mansoura',
    descriptionAr:
      'غسالة عائلية نظيفة جداً، نرغب في استبدالها بساعات دروس ثانوية عامة لأبنائنا أو الانضمام لدائرة متكاملة.',
    descriptionEn:
      'Clean household washer in great working order. Open to joining a circle for high-school tutoring sessions or direct value settlement.',
    categoryAr: 'أجهزة منزلية',
    categoryEn: 'Home Appliances',
    ownerNameAr: 'مدام نادية الشرقاوي',
    ownerNameEn: 'Mrs. Nadia El-Sharkawy',
    ownerRole: 'individual',
    ownerTier: 'kyc',
    governorateAr: 'الدقهلية',
    governorateEn: 'Dakahlia',
    neighborhoodAr: 'المنصورة — حي الجامعة',
    neighborhoodEn: 'Mansoura — University District',
    lat: 31.0409,
    lng: 31.3785,
    valueNebu: 7200,
    availabilityStatus: 'in_active_circle',
    timeWindowAr: 'متاحة للجمع عبر وبوتي خلال 48 ساعة',
    timeWindowEn: 'Ready for Waboti collection within 48h',
    unlockIdeasAr: [
      'جزء من دائرة ثلاثية: غسالة ⟵ فني صيانة ⟵ مدرس رياضيات ⟵ أسرة المنصورة',
    ],
    unlockIdeasEn: [
      'Part of a 3-way circle: Washer → Repair Tech → Math Tutor → Mansoura Family',
    ],
    requiresShipping: true,
    createdAt: '2026-11-20',
  },
];

const initialCircles: CircleRecord[] = [
  {
    id: 'cir-201',
    titleAr: 'الدائرة الثلاثية #201: تعليم + صيانة + غسالة',
    titleEn: '3-Party Circle #201: Tutoring + Repair + Washing Machine',
    summaryAr:
      'لا يتطابق اثنان بشكل مباشر، لكن الثلاثة يكملون حلقة متوازنة بضمان اتفاق واحد واضح وتسوية فروق نبو.',
    summaryEn:
      'No two members match directly, yet all three close a balanced loop under one clear agreement and Nebu difference settlement.',
    version: 1,
    status: 'awaiting_approvals',
    carrierNameAr: 'وبوتي — شركة المسار السريع المتعاقدة',
    carrierNameEn: 'Waboti — Contracted Al-Masar Carrier',
    transportCostNebu: 280,
    guaranteeHoldNebu: 500,
    collectionWindowHours: 48,
    inspectionWindowHours: 48,
    deliveryWindowHours: 72,
    participants: [
      {
        id: 'p-1',
        nameAr: 'أ. محمود عبد الفتاح (أنت في التجربة)',
        nameEn: 'Mr. Mahmoud Abdel-Fattah (You)',
        neighborhoodAr: 'المعادي — القاهرة',
        neighborhoodEn: 'Maadi — Cairo',
        givesAr: 'باقة 16 حصة رياضيات أونلاين (سباو)',
        givesEn: '16 Online Math Lessons (Saba)',
        givesValueNebu: 5600,
        receivesAr: 'صيانة شاملة للتكييف والأجهزة المنزلية (رهوان)',
        receivesEn: 'Full AC & Appliance Maintenance (Rahwan)',
        receivesValueNebu: 4800,
        nebuDifference: -800,
        approvedVersion: false,
        isCurrentUser: true,
      },
      {
        id: 'p-2',
        nameAr: 'أسامة الفقي — فني الصيانة',
        nameEn: 'Osama El-Feki — Technician',
        neighborhoodAr: 'مصر الجديدة — القاهرة',
        neighborhoodEn: 'Heliopolis — Cairo',
        givesAr: 'زيارات صيانة وقطع غيار أصلية',
        givesEn: 'Maintenance Visits & Genuine Parts',
        givesValueNebu: 4800,
        receivesAr: 'غسالة أوتوماتيك زانوسي 7 كيلو',
        receivesEn: 'Zanussi 7kg Automatic Washer',
        receivesValueNebu: 7200,
        nebuDifference: 2400,
        approvedVersion: true,
      },
      {
        id: 'p-3',
        nameAr: 'مدام نادية الشرقاوي',
        nameEn: 'Mrs. Nadia El-Sharkawy',
        neighborhoodAr: 'حي الجامعة — المنصورة',
        neighborhoodEn: 'University District — Mansoura',
        givesAr: 'غسالة أوتوماتيك زانوسي 7 كيلو',
        givesEn: 'Zanussi 7kg Automatic Washer',
        givesValueNebu: 7200,
        receivesAr: 'باقة 16 حصة رياضيات أونلاين + فرق نبو 1,600',
        receivesEn: '16 Online Math Lessons + 1,600 Nebu Diff',
        receivesValueNebu: 5600,
        nebuDifference: -1600,
        approvedVersion: true,
      },
    ],
  },
  {
    id: 'cir-202',
    titleAr: 'دائرة الترقية #202: ثلاجة مستعملة + فرق نبو ⟵ ثلاجة جديدة',
    titleEn: 'Upgrade Circle #202: Used Fridge + Nebu Diff → Brand-New Fridge',
    summaryAr:
      'الأسرة ترقّي ثلاجتها القديمة دون أن يضطر التاجر لاستلام المستعمل، بينما تحصل أسرة أخرى على الثلاجة العاملة بقيمة مناسبة.',
    summaryEn:
      'Household upgrades its working fridge without forcing the merchant to accept used stock, while another family gets the working unit.',
    version: 2,
    status: 'activated',
    carrierNameAr: 'وبوتي — ناقل الأجهزة الثقيلة المتعاقد',
    carrierNameEn: 'Waboti — Contracted Heavy Appliance Carrier',
    transportCostNebu: 450,
    guaranteeHoldNebu: 1000,
    collectionWindowHours: 48,
    inspectionWindowHours: 48,
    deliveryWindowHours: 72,
    participants: [
      {
        id: 'p-4',
        nameAr: 'سمر حسنين',
        nameEn: 'Samar Hassanein',
        neighborhoodAr: 'الدقي — الجيزة',
        neighborhoodEn: 'Dokki — Giza',
        givesAr: 'ثلاجة توشيبا 14 قدم عاملة + 15,000 نبو',
        givesEn: 'Working Toshiba 14ft Fridge + 15,000 Nebu',
        givesValueNebu: 11500,
        receivesAr: 'ثلاجة شارب إنفرتر 18 قدم جديدة بالضمان',
        receivesEn: 'New Sharp 18ft Inverter Fridge (Warranty)',
        receivesValueNebu: 26500,
        nebuDifference: 15000,
        approvedVersion: true,
        isCurrentUser: true,
      },
      {
        id: 'p-5',
        nameAr: 'معرض النيل للأجهزة المنزلية',
        nameEn: 'Nile Home Appliances Showroom',
        neighborhoodAr: 'مدينة نصر — القاهرة',
        neighborhoodEn: 'Nasr City — Cairo',
        givesAr: 'ثلاجة شارب إنفرتر 18 قدم جديدة',
        givesEn: 'New Sharp 18ft Inverter Fridge',
        givesValueNebu: 26500,
        receivesAr: 'تسوية كاملة 26,500 نبو بعد قبول المعاينة',
        receivesEn: 'Full 26,500 Nebu Settlement Post-Inspection',
        receivesValueNebu: 26500,
        nebuDifference: -26500,
        approvedVersion: true,
      },
      {
        id: 'p-6',
        nameAr: 'أحمد ممدوح (عريس جديد)',
        nameEn: 'Ahmed Mamdouh (Newlywed)',
        neighborhoodAr: 'فيصل — الجيزة',
        neighborhoodEn: 'Faisal — Giza',
        givesAr: '11,500 نبو محجوزة كفرق قيمة',
        givesEn: '11,500 Nebu Held as Value Settlement',
        givesValueNebu: 0,
        receivesAr: 'ثلاجة توشيبا 14 قدم عاملة بعد المعاينة',
        receivesEn: 'Working Toshiba 14ft Fridge After Inspection',
        receivesValueNebu: 11500,
        nebuDifference: 11500,
        approvedVersion: true,
      },
    ],
  },
];

const initialWallet: NebuWallet = {
  available: 6250,
  guaranteeHeld: 1000,
  valueDiffHeld: 15000,
  pendingRefund: 450,
  ledger: [
    {
      id: 'tx-1',
      date: '2026-11-23',
      labelAr: 'شحن رصيد نبو تجريبي (محاكاة عرض بلا دفع فعلي — وحدة التسوية المخططة 1:1 بالجنيه المصري)',
      labelEn: 'Simulated Nebu Top-Up (Demo Simulation, No Real Payment — Planned 1:1 EGP Unit)',
      bucket: 'available',
      amountNebu: 22250,
      direction: 'credit',
    },
    {
      id: 'tx-2',
      date: '2026-11-23',
      labelAr: 'حجز فرق قيمة — دائرة الترقية #202 (محاكاة عرض: لا يُفرج عنه قبل قبول المعاينة)',
      labelEn: 'Value Difference Hold — Upgrade Circle #202 (Demo simulation: released after inspection)',
      bucket: 'valueDiffHeld',
      amountNebu: 15000,
      direction: 'hold',
    },
    {
      id: 'tx-3',
      date: '2026-11-23',
      labelAr: 'حجز ضمان التزام — دائرة الترقية #202 (محاكاة عرض)',
      labelEn: 'Commitment Guarantee Hold — Upgrade Circle #202 (Demo simulation)',
      bucket: 'guaranteeHeld',
      amountNebu: 1000,
      direction: 'hold',
    },
    {
      id: 'tx-4',
      date: '2026-11-21',
      labelAr: 'استرداد معلق لفرق شحن دائرة ملغاة (محاكاة عرض — بلا تحويل بنكي فعلي)',
      labelEn: 'Pending Refund from Canceled Circle Freight (Demo simulation — no real bank transfer)',
      bucket: 'pendingRefund',
      amountNebu: 450,
      direction: 'refund',
    },
  ],
};

// Server-only private handover codes (F02): never exposed in public snapshots, API responses, or custody logs.
const PRIVATE_DELIVERY_CODES: Record<string, string> = {
  'wb-901': 'HM-7492',
  'wb-902': 'HM-3185',
};

const initialShipments: WabotiShipment[] = [
  {
    id: 'wb-901',
    circleId: 'cir-202',
    itemTitleAr: 'ثلاجة شارب إنفرتر 18 قدم جديدة (الدائرة #202)',
    itemTitleEn: 'New Sharp 18ft Inverter Fridge (Circle #202)',
    carrierNameAr: 'وبوتي — ناقل الأجهزة الثقيلة المتعاقد',
    carrierNameEn: 'Waboti — Contracted Heavy Appliance Carrier',
    stage: 'inspection',
    collectionLocationAr: 'معرض النيل — شارع مكرم عبيد، مدينة نصر',
    collectionLocationEn: 'Nile Showroom — Makram Ebeid, Nasr City',
    inspectionLocationAr: 'مركز معاينة وبوتي — المهندسين، الجيزة',
    inspectionLocationEn: 'Waboti Inspection Hub — Mohandessin, Giza',
    deliveryLocationAr: 'منزل سمر حسنين — ميدان المساحة، الدقي',
    deliveryLocationEn: 'Samar Hassanein Residence — Mesaha Sq., Dokki',
    collectionDeadlineHours: 48,
    inspectionDeadlineHours: 48,
    deliveryDeadlineHours: 72,
    deliveryCodeRequired: true,
    inspectionAccepted: false,
    allCircleInspectionsAccepted: false,
    custodyEvidenceAr: [
      'تم استلام السلعة من المعرض وتوثيق الرقم التسلسلي وختم المصنع (صور + محضر عهدة).',
      'وصلت السلعة لمركز معاينة وبوتي خلال 19 ساعة من التفعيل (الحد المرجعي 48 ساعة).',
    ],
    custodyEvidenceEn: [
      'Collected from showroom with factory seal & serial number documented (photos + custody receipt).',
      'Arrived at Waboti inspection hub 19h after activation (48h reference window).',
    ],
    lat: 30.0522,
    lng: 31.2089,
  },
  {
    id: 'wb-902',
    circleId: 'cir-202',
    itemTitleAr: 'ثلاجة توشيبا 14 قدم عاملة (الدائرة #202)',
    itemTitleEn: 'Working Toshiba 14ft Fridge (Circle #202)',
    carrierNameAr: 'وبوتي — ناقل الأجهزة الثقيلة المتعاقد',
    carrierNameEn: 'Waboti — Contracted Heavy Appliance Carrier',
    stage: 'ready_for_delivery',
    collectionLocationAr: 'ميدان المساحة، الدقي',
    collectionLocationEn: 'Mesaha Square, Dokki',
    inspectionLocationAr: 'مركز معاينة وبوتي — المهندسين',
    inspectionLocationEn: 'Waboti Inspection Hub — Mohandessin',
    deliveryLocationAr: 'شارع الملك فيصل، الجيزة',
    deliveryLocationEn: 'King Faisal St., Giza',
    collectionDeadlineHours: 48,
    inspectionDeadlineHours: 48,
    deliveryDeadlineHours: 72,
    deliveryCodeRequired: true,
    inspectionAccepted: true,
    allCircleInspectionsAccepted: false,
    custodyEvidenceAr: [
      'توثيق كفاءة التبريد والخدش الجانبي البسيط كما ورد بالوصف دون زيادة.',
      'تم قبول المعاينة صراحةً من المستلم — بانتظار قبول باقي معاينات الدائرة قبل بدء التسليم.',
    ],
    custodyEvidenceEn: [
      'Cooling performance and minor side scratch documented faithfully as listed.',
      'Inspection explicitly accepted by recipient — awaiting remaining circle inspections before final delivery starts.',
    ],
    lat: 30.0131,
    lng: 31.1865,
  },
];

const initialVenues: MeetingVenue[] = [
  {
    id: 'ven-1',
    type: 'cafe',
    nameAr: 'كافيه تفاوض حاجاتي — الزمالك',
    nameEn: 'Hagati Negotiation Café — Zamalek',
    areaAr: 'الزمالك — شارع البرازيل، القاهرة',
    areaEn: 'Zamalek — Brazil St., Cairo',
    purposeAr: 'مساحة لقاء هادئة لمعاينة السلع الخفيفة والتفاوض وتوقيع التفاهمات.',
    purposeEn: 'Calm meeting space for inspecting light items, negotiating, and finalizing agreements.',
    lat: 30.0609,
    lng: 31.2197,
  },
  {
    id: 'ven-2',
    type: 'salon',
    nameAr: 'صالون الصفقات الخاص — التجمع الخامس',
    nameEn: 'Private Deal Salon — New Cairo',
    areaAr: 'التجمع الخامس — القاهرة الجديدة',
    areaEn: '5th Settlement — New Cairo',
    purposeAr: 'جلسات تفاوض خاصة للعقارات والسيارات (التوثيق والتسجيل يتم لدى الجهات المختصة).',
    purposeEn: 'Private negotiation room for cars and real estate (title verification & registration handled with competent authorities).',
    lat: 30.0169,
    lng: 31.4317,
  },
  {
    id: 'ven-3',
    type: 'knowledge_hall',
    nameAr: 'قاعة المعرفة (سباو) — الدقي',
    nameEn: 'Saba Knowledge Hall — Dokki',
    areaAr: 'الدقي — الجيزة',
    areaEn: 'Dokki — Giza',
    purposeAr: 'مساحة تعليمية هادئة لمجموعات الدروس والورش وتبادل الخبرات.',
    purposeEn: 'Dedicated learning space for small tutoring sessions, workshops, and knowledge exchange.',
    lat: 30.0398,
    lng: 31.2054,
  },
  {
    id: 'ven-4',
    type: 'waboti_hub',
    nameAr: 'مركز معاينة وعهدة وبوتي — المهندسين',
    nameEn: 'Waboti Inspection & Custody Hub — Mohandessin',
    areaAr: 'المهندسين — الجيزة',
    areaEn: 'Mohandessin — Giza',
    purposeAr: 'نقطة فحص وتوثيق حالة السلع بالأدلة قبل انتقال الملكية والتسليم النهائي.',
    purposeEn: 'Evidence-backed inspection hub verifying goods before ownership transfer and final handover.',
    lat: 30.0522,
    lng: 31.2089,
  },
];

const initialMaatOffers: MaatOffer[] = [
  {
    id: 'mt-501',
    itemTitleAr: 'لابتوب Lenovo ThinkPad (شاشة مكسورة — مكونات سليمة)',
    itemTitleEn: 'Lenovo ThinkPad Laptop (Cracked Screen — Intact Internals)',
    buyerEntityAr: 'منفذ شراء ماعت المعتمد — ميزانية شراء مستقلة (ليست من غطاء نبو)',
    buyerEntityEn: 'Accredited Maat Direct Buyer — Independent Budget (Separate from Nebu Backing)',
    marketPriceNebu: 5800,
    grossOfferNebu: 4900,
    inspectionFeeNebu: 150,
    transportFeeNebu: 150,
    netPayoutNebu: 4600,
    paymentMethodAr: 'تحويل بنكي فوري أو محفظة إلكترونية موثقة بعد الفحص',
    paymentMethodEn: 'Verified bank transfer or mobile wallet upon inspection completion',
    paymentDateAr: 'خلال 24 ساعة عمل من قبول العرض وإتمام الفحص',
    paymentDateEn: 'Within 24 business hours of offer acceptance and inspection',
    status: 'pending_user_decision',
  },
];

function enrichSeedListing(item: ListingItem): ListingItem {
  const text = `${item.titleAr} ${item.descriptionAr} ${item.descriptionEn}`.toLowerCase();
  const hasRemote = /أونلاين|اونلاين|online|remote/.test(text);
  const hasInPerson = /حضوري|في موقعك|منزل|رحلة|المعادي|الشيخ زايد|المهندسين|in person|on-site|site visit|commute/.test(text);
  const inferredMode: ExecutionMode =
    item.executionMode ??
    (hasRemote && hasInPerson
      ? 'hybrid'
      : hasRemote
        ? 'remote'
        : item.requiresShipping
          ? 'delivery'
          : 'in_person');

  return {
    ...item,
    version: item.version ?? 1,
    updatedAt: item.updatedAt ?? item.createdAt,
    ownerAccountId: item.ownerAccountId ?? `acc-demo-${item.id}`,
    isDemoData: true,
    executionMode: inferredMode,
  };
}

// ===== Durable Atomic JSON File Persistence (Path-Confined inside data/) =====
const DATA_DIR = path.resolve(process.env.HAGATI_DATA_DIR || path.join(process.cwd(), 'data'));
const STATE_FILE = path.resolve(DATA_DIR, 'platform-state.json');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface StoredSessionRecord {
  tokenHash: string;
  session: ServerAccountSession;
  expiresAt?: string;
}

interface PersistedPlatformState {
  schemaVersion: number;
  savedAt: string;
  catalogVersion?: number;
  snapshot: PlatformSnapshot;
  sessions: StoredSessionRecord[];
  engineRuns: EngineRun[];
  engineUpdates: EngineUpdateNotice[];
  valuations?: Record<string, ValuationRecord>;
  valuationScheduler?: ValuationSchedulerState;
  // Written atomically with the listing, never included in a public snapshot.
  listingPublications?: ListingPublication[];
}

function createDefaultValuationSchedulerState(): ValuationSchedulerState {
  return {
    enabled: true,
    intervalMs: 24 * 60 * 60 * 1000,
    lastRunAt: null,
    lastRunSuccessCount: 0,
    lastRunFailedCount: 0,
    lastRunSkippedCount: 0,
    totalRuns: 0,
    nextScheduledAt: null,
    isRunning: false,
  };
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function createFreshSeedSnapshot(): InternalPlatformSnapshot {
  return {
    listings: structuredClone(initialListings).map(enrichSeedListing),
    circles: structuredClone(initialCircles),
    wallet: structuredClone(initialWallet),
    shipments: structuredClone(initialShipments),
    venues: structuredClone(initialVenues),
    maatOffers: structuredClone(initialMaatOffers),
  };
}

let persistenceHealthy = true;
let recoveredStuckRunsOnStartup = 0;

function loadPersistedState(): {
  catalogVersion: number;
  snapshot: InternalPlatformSnapshot;
  sessions: StoredSessionRecord[];
  engineRuns: EngineRun[];
  engineUpdates: EngineUpdateNotice[];
  valuations: Record<string, ValuationRecord>;
  valuationScheduler: ValuationSchedulerState;
  listingPublications: ListingPublication[];
} {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedPlatformState>;
      if (
        parsed?.snapshot &&
        Array.isArray(parsed.snapshot.listings) &&
        parsed.snapshot.wallet && typeof parsed.snapshot.wallet === 'object' &&
        !Array.isArray(parsed.snapshot.wallet) &&
        Number.isFinite(parsed.snapshot.wallet.available) && Array.isArray(parsed.snapshot.wallet.ledger) &&
        Array.isArray(parsed.snapshot.circles) &&
        Array.isArray(parsed.snapshot.shipments) &&
        Array.isArray(parsed.snapshot.venues) &&
        Array.isArray(parsed.snapshot.maatOffers) &&
        (parsed.schemaVersion === undefined || parsed.schemaVersion === 3 || parsed.schemaVersion === 4)
      ) {
        const publications = parsed.listingPublications ?? [];
        if (!Array.isArray(publications) || publications.some((r) =>
          !r || !/^[a-f0-9]{64}$/.test(r.keyHash) || !/^[a-f0-9]{64}$/.test(r.payloadHash) ||
          typeof r.accountId !== 'string' || typeof r.listingId !== 'string' || typeof r.createdAt !== 'string'
        ) || new Set(publications.map((r) => r.keyHash)).size !== publications.length) {
          throw new Error('Invalid publication receipts');
        }
        const nowMs = Date.now();
        const loadedRuns: EngineRun[] = Array.isArray(parsed.engineRuns) ? parsed.engineRuns : [];
        let recoveredCount = 0;
        for (const run of loadedRuns) {
          if (run && run.status === 'evaluating') {
            const actionable = Array.isArray(run.proposals)
              ? run.proposals.filter((p) => p.status === 'proposed_unapproved').length
              : 0;
            run.status = actionable > 0 ? 'matched' : 'awaiting_match';
            recoveredCount += 1;
          }
        }
        recoveredStuckRunsOnStartup = recoveredCount;

        const validSessions = Array.isArray(parsed.sessions)
          ? parsed.sessions
              .filter((rec) => {
                if (!rec?.tokenHash || !rec?.session) return false;
                if (rec.expiresAt && Date.parse(rec.expiresAt) <= nowMs) return false;
                return true;
              })
              .map((rec) => {
                const rawRole = String(rec.session.role || 'individual');
                const normalizedRole: UserRole =
                  rawRole === 'merchant' || rawRole === 'company' || rawRole === 'institution'
                    ? rawRole
                    : rawRole === 'operator'
                      ? 'institution'
                      : 'individual';
                const rawTier = String(rec.session.accessTier || 'guest');
                const normalizedTier: AccessTier =
                  rawTier === 'phone' || rawTier === 'kyc' || rawTier === 'registered'
                    ? rawTier
                    : rawTier === 'google'
                      ? 'registered'
                      : 'guest';
                const phoneVerified =
                  typeof rec.session.phoneVerified === 'boolean'
                    ? rec.session.phoneVerified
                    : normalizedTier === 'phone' || normalizedTier === 'kyc';
                const kycStatus: ServerAccountSession['kycStatus'] =
                  rec.session.kycStatus ??
                  (normalizedTier === 'kyc' ? 'approved' : 'none');
                const accountSuspended = Boolean(rec.session.accountSuspended);
                const normalizedSession: ServerAccountSession = {
                  ...rec.session,
                  role: normalizedRole,
                  accessTier: normalizedTier,
                  phoneVerified,
                  kycStatus,
                  accountSuspended,
                  verificationStatus: normalizeVerificationStatus({
                    ...rec.session,
                    role: normalizedRole,
                    accessTier: normalizedTier,
                    phoneVerified,
                    kycStatus,
                    accountSuspended,
                  }),
                };
                return { ...rec, session: normalizedSession };
              })
          : [];

        // Backfill indicative marketPriceNebu on persisted Maat offers if added after initial persistence
        if (Array.isArray(parsed.snapshot.maatOffers)) {
          const seedById = new Map(initialMaatOffers.map((o) => [o.id, o]));
          parsed.snapshot.maatOffers = parsed.snapshot.maatOffers.map((offer) => {
            if (typeof offer.marketPriceNebu === 'number' && Number.isFinite(offer.marketPriceNebu)) {
              return offer;
            }
            const seedMatch = seedById.get(offer.id);
            return seedMatch?.marketPriceNebu
              ? { ...offer, marketPriceNebu: seedMatch.marketPriceNebu }
              : offer;
          });
        }

        return {
          listingPublications: publications,
          catalogVersion:
            typeof parsed.catalogVersion === 'number' && Number.isFinite(parsed.catalogVersion)
              ? parsed.catalogVersion
              : 1,
          snapshot: parsed.snapshot as InternalPlatformSnapshot,
          sessions: validSessions,
          engineRuns: loadedRuns,
          engineUpdates: Array.isArray(parsed.engineUpdates) ? parsed.engineUpdates : [],
          valuations:
            parsed.valuations && typeof parsed.valuations === 'object' && !Array.isArray(parsed.valuations)
              ? parsed.valuations
              : {},
          valuationScheduler:
            parsed.valuationScheduler && typeof parsed.valuationScheduler === 'object'
              ? {
                  ...createDefaultValuationSchedulerState(),
                  ...parsed.valuationScheduler,
                  isRunning: false,
                }
              : createDefaultValuationSchedulerState(),
        };
      }
      throw new Error('Invalid existing state');
    }
  } catch {
    // Preserve the original bytes and fail closed. Never overwrite an unreadable
    // or incompatible store with fresh demonstration data.
    throw new ListingPublicationError('PERSISTENT_STATE_LOAD_FAILED', 503);
  }
  return {
    catalogVersion: 1,
    snapshot: createFreshSeedSnapshot(),
    sessions: [],
    engineRuns: [],
    engineUpdates: [],
    valuations: {},
    valuationScheduler: createDefaultValuationSchedulerState(),
    listingPublications: [],
  };
}

const loadedState = loadPersistedState();
let catalogVersion = loadedState.catalogVersion;
const db: InternalPlatformSnapshot = loadedState.snapshot;
const sessionsStore: StoredSessionRecord[] = loadedState.sessions;
const engineRunsStore: EngineRun[] = loadedState.engineRuns;
const engineUpdatesStore: EngineUpdateNotice[] = loadedState.engineUpdates;
const valuationsStore: Record<string, ValuationRecord> = loadedState.valuations;
const valuationSchedulerStore: ValuationSchedulerState = loadedState.valuationScheduler;
const listingPublicationsStore = new Map(loadedState.listingPublications.map((r) => [r.keyHash, r]));

export function getCatalogVersion(): number {
  return catalogVersion;
}

export function getRecoveredStuckRunsOnStartup(): number {
  return recoveredStuckRunsOnStartup;
}

export function getStateFilePath(): string {
  return STATE_FILE;
}

export function persistPlatformState(): boolean {
  let tmpFile: string | undefined;
  try {
    if (!STATE_FILE.startsWith(DATA_DIR + path.sep)) {
      persistenceHealthy = false;
      return false;
    }
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const payload: PersistedPlatformState = {
      schemaVersion: 4,
      savedAt: new Date().toISOString(),
      catalogVersion,
      snapshot: db,
      sessions: sessionsStore.slice(-400),
      engineRuns: engineRunsStore,
      engineUpdates: engineUpdatesStore.slice(0, 600),
      valuations: valuationsStore,
      valuationScheduler: valuationSchedulerStore,
      listingPublications: [...listingPublicationsStore.values()],
    };
    tmpFile = path.resolve(
      DATA_DIR,
      `platform-state.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
    );
    const fd = fs.openSync(tmpFile, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(payload, null, 2), 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpFile, STATE_FILE);
    persistenceHealthy = true;
    return true;
  } catch {
    persistenceHealthy = false;
    if (tmpFile) { try { fs.unlinkSync(tmpFile); } catch { /* Keep the original store. */ } }
    return false;
  }
}

// Ensure initial durable state file exists on startup
if (!persistPlatformState()) throw new ListingPublicationError('PERSISTENCE_UNAVAILABLE', 503);

export function isPersistentStoreHealthy(): boolean {
  return persistenceHealthy && fs.existsSync(STATE_FILE);
}

// ===== Server-Authoritative Account Sessions (Prototype Session Model with TTL & Revocation) =====
export function createServerAccountSession(options?: {
  displayNameAr?: string;
  displayNameEn?: string;
  role?: UserRole;
  accessTier?: AccessTier;
  verificationStatus?: VerificationStatus;
  authProvider?: 'google' | 'email' | 'demo' | null;
  emailMasked?: string;
  phoneVerified?: boolean;
  kycStatus?: 'none' | 'pending' | 'needs_info' | 'approved' | 'expired';
  accountSuspended?: boolean;
  consents?: RegistrationConsentRecord;
  isDemoAccount?: boolean;
  demoNoticeAr?: string;
  demoNoticeEn?: string;
  ttlMs?: number;
}): { token: string; session: ServerAccountSession; expiresAt: string } {
  const token = `hm_tok_${crypto.randomBytes(24).toString('base64url')}`;
  const accountId = `acc-${crypto.randomBytes(6).toString('hex')}`;
  const nowMs = Date.now();
  const ttl =
    typeof options?.ttlMs === 'number' && Number.isFinite(options.ttlMs) && options.ttlMs > 0
      ? Math.min(options.ttlMs, SESSION_TTL_MS)
      : SESSION_TTL_MS;
  const expiresAt = new Date(nowMs + ttl).toISOString();
  const role: UserRole = options?.role ?? 'individual';
  const accessTier: AccessTier = options?.accessTier ?? 'guest';
  const kycStatus: ServerAccountSession['kycStatus'] =
    options?.kycStatus ?? (accessTier === 'kyc' ? 'approved' : 'none');
  const phoneVerified =
    typeof options?.phoneVerified === 'boolean'
      ? options.phoneVerified
      : accessTier === 'phone' || accessTier === 'kyc';
  const accountSuspended = Boolean(options?.accountSuspended);
  const verificationStatus =
    options?.verificationStatus ??
    normalizeVerificationStatus({
      accessTier,
      phoneVerified,
      kycStatus,
      accountSuspended,
    });

  const session: ServerAccountSession = {
    accountId,
    displayNameAr: options?.displayNameAr?.trim() || (accessTier === 'guest' ? 'زائر' : 'عضو مسجل'),
    displayNameEn: options?.displayNameEn?.trim() || (accessTier === 'guest' ? 'Guest' : 'Registered Member'),
    role,
    accessTier,
    verificationStatus,
    authProvider: options?.authProvider ?? null,
    emailMasked: options?.emailMasked,
    phoneVerified,
    kycStatus,
    accountSuspended,
    consents: options?.consents,
    isDemoAccount: Boolean(options?.isDemoAccount),
    demoNoticeAr: options?.demoNoticeAr,
    demoNoticeEn: options?.demoNoticeEn,
    createdAt: new Date(nowMs).toISOString(),
  };
  sessionsStore.push({ tokenHash: hashSessionToken(token), session, expiresAt });
  persistPlatformState();
  return { token, session, expiresAt };
}

export function getSessionByToken(token: string | null | undefined): ServerAccountSession | null {
  if (!token || !token.trim()) return null;
  const candidateHash = hashSessionToken(token.trim());
  const candidateBuf = Buffer.from(candidateHash, 'hex');
  const nowMs = Date.now();
  for (let i = 0; i < sessionsStore.length; i++) {
    const rec = sessionsStore[i];
    const storedBuf = Buffer.from(rec.tokenHash, 'hex');
    if (
      storedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(storedBuf, candidateBuf)
    ) {
      if (rec.expiresAt && Date.parse(rec.expiresAt) <= nowMs) {
        sessionsStore.splice(i, 1);
        persistPlatformState();
        return null;
      }
      return rec.session;
    }
  }
  return null;
}

export function revokeSessionToken(token: string | null | undefined): boolean {
  if (!token || !token.trim()) return false;
  const candidateHash = hashSessionToken(token.trim());
  const candidateBuf = Buffer.from(candidateHash, 'hex');
  for (let i = 0; i < sessionsStore.length; i++) {
    const rec = sessionsStore[i];
    const storedBuf = Buffer.from(rec.tokenHash, 'hex');
    if (
      storedBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(storedBuf, candidateBuf)
    ) {
      sessionsStore.splice(i, 1);
      persistPlatformState();
      return true;
    }
  }
  return false;
}

export function updateServerAccountSession(
  token: string,
  patch: {
    role?: UserRole;
    accessTier?: AccessTier;
    verificationStatus?: VerificationStatus;
    authProvider?: 'google' | 'email' | 'demo' | null;
    emailMasked?: string;
    phoneVerified?: boolean;
    kycStatus?: 'none' | 'pending' | 'needs_info' | 'approved' | 'expired';
    accountSuspended?: boolean;
    consents?: RegistrationConsentRecord;
    isDemoAccount?: boolean;
    demoNoticeAr?: string;
    demoNoticeEn?: string;
    displayNameAr?: string;
    displayNameEn?: string;
  }
): ServerAccountSession | null {
  const session = getSessionByToken(token);
  if (!session) return null;
  if (patch.role) session.role = patch.role;
  if (patch.accessTier) session.accessTier = patch.accessTier;
  if (patch.authProvider !== undefined) session.authProvider = patch.authProvider;
  if (patch.emailMasked !== undefined) session.emailMasked = patch.emailMasked;
  if (typeof patch.phoneVerified === 'boolean') session.phoneVerified = patch.phoneVerified;
  if (patch.kycStatus) session.kycStatus = patch.kycStatus;
  if (typeof patch.accountSuspended === 'boolean') session.accountSuspended = patch.accountSuspended;
  if (patch.consents) session.consents = patch.consents;
  if (typeof patch.isDemoAccount === 'boolean') session.isDemoAccount = patch.isDemoAccount;
  if (patch.demoNoticeAr !== undefined) session.demoNoticeAr = patch.demoNoticeAr;
  if (patch.demoNoticeEn !== undefined) session.demoNoticeEn = patch.demoNoticeEn;
  if (patch.displayNameAr?.trim()) session.displayNameAr = patch.displayNameAr.trim();
  if (patch.displayNameEn?.trim()) session.displayNameEn = patch.displayNameEn.trim();
  session.verificationStatus = patch.verificationStatus ?? normalizeVerificationStatus(session);
  persistPlatformState();
  return session;
}

export function getEngineRunsStore(): EngineRun[] {
  return engineRunsStore;
}

export function getEngineUpdatesStore(): EngineUpdateNotice[] {
  return engineUpdatesStore;
}

export function getValuationsStore(): Record<string, ValuationRecord> {
  return valuationsStore;
}

export function getValuationSchedulerStore(): ValuationSchedulerState {
  return valuationSchedulerStore;
}

export function getListingById(listingId: string): ListingItem | undefined {
  return db.listings.find((l) => l.id === listingId);
}

export function getPublishedListingForRequest(accountId: string, key: string, payloadHash: string): ListingItem | null {
  const receipt = listingPublicationsStore.get(publicationKeyHash(accountId, key));
  if (!receipt) return null;
  if (receipt.payloadHash !== payloadHash) throw new ListingPublicationError('PUBLICATION_PAYLOAD_MISMATCH', 409);
  const listing = db.listings.find((item) => item.id === receipt.listingId && item.ownerAccountId === accountId);
  if (!listing) throw new ListingPublicationError('PUBLICATION_RESULT_UNAVAILABLE', 503);
  return listing;
}

export function getPlatformSnapshot(): InternalPlatformSnapshot {
  return db;
}

const AR_PARTY_LABELS = ['أ', 'ب', 'ج', 'د', 'هـ'];
const EN_PARTY_LABELS = ['A', 'B', 'C', 'D', 'E'];

export function isCallerParticipantInCircle(
  circle: CircleRecord,
  session: ServerAccountSession | null
): boolean {
  if (!session) return false;
  if (session.isDemoAccount) {
    return circle.participants.some((p) => Boolean(p.isCurrentUser));
  }
  return circle.participants.some(
    (p) => Boolean(p.accountId && p.accountId === session.accountId) || p.id === session.accountId
  );
}

function anonymiseCircleRecord(circle: CircleRecord): CircleRecord {
  return {
    ...circle,
    objectionNote: undefined,
    participants: circle.participants.map((p, idx) => ({
      ...p,
      nameAr: `طرف مشارك ${AR_PARTY_LABELS[idx] ?? idx + 1}`,
      nameEn: `Party ${EN_PARTY_LABELS[idx] ?? idx + 1}`,
      isCurrentUser: false,
      accountId: undefined,
    })),
  };
}

/**
 * Protocol A06 / A07 / A12 / Section 12 / NASIH Phase 01:
 * Returns a caller-scoped snapshot that enforces session permissions and ownership isolation:
 * - Hides non-demo withdrawn listings from non-owners & masks non-demo ownerAccountId when private info is restricted.
 * - Anonymises circles for non-KYC callers AND for KYC callers who are not participants in that circle.
 * - Redacts personal NEBU balances for unauthorised callers and isolates demo seed wallet from non-demo accounts.
 * - Restricts Waboti shipments to KYC Level 3 callers who are participants of the parent circle.
 * - Restricts Maat offers to KYC Level 3 callers who own the offer (or demo KYC for demo seed offers).
 */
export function getScopedPlatformSnapshot(session: ServerAccountSession | null): PlatformSnapshot {
  const perms = getEffectivePermissions(session);
  const callerAccountId = session?.accountId ?? null;

  const listings: ListingItem[] = db.listings
    .filter((item) => {
      if (item.availabilityStatus === 'withdrawn' && !item.isDemoData) {
        return Boolean(callerAccountId && item.ownerAccountId === callerAccountId);
      }
      return true;
    })
    .map((item) =>
      perms.canAccessPrivateInfo || (callerAccountId && item.ownerAccountId === callerAccountId)
        ? item
        : {
            ...item,
            ownerAccountId: item.isDemoData ? item.ownerAccountId : undefined,
          }
    );

  const circles: CircleRecord[] = db.circles.map((circle) => {
    if (!perms.canViewFullCircleParticipants) {
      return anonymiseCircleRecord(circle);
    }
    if (!isCallerParticipantInCircle(circle, session)) {
      return anonymiseCircleRecord(circle);
    }
    return circle;
  });

  const circleMap = new Map(db.circles.map((c) => [c.id, c]));
  const shipments: WabotiShipment[] = perms.canInteractCircles
    ? db.shipments.filter((s) => {
        const parentCircle = circleMap.get(s.circleId);
        return Boolean(parentCircle && isCallerParticipantInCircle(parentCircle, session));
      })
    : [];

  const maatOffers: MaatOffer[] = perms.canTransactNebu
    ? db.maatOffers.filter((offer) => {
        if (session?.isDemoAccount) {
          return !offer.ownerAccountId || Boolean(offer.isDemoData) || offer.ownerAccountId === session.accountId;
        }
        return Boolean(callerAccountId && offer.ownerAccountId === callerAccountId);
      })
    : [];

  let scopedWallet: NebuWallet | null = null;
  if (perms.canViewPersonalBalances) {
    const walletOwner = db.wallet.ownerAccountId;
    if (session?.isDemoAccount) {
      if (!walletOwner || walletOwner === 'demo' || walletOwner === session.accountId) {
        scopedWallet = db.wallet;
      }
    } else if (callerAccountId && walletOwner === callerAccountId) {
      scopedWallet = db.wallet;
    } else {
      scopedWallet = {
        ownerAccountId: callerAccountId ?? undefined,
        available: 0,
        guaranteeHeld: 0,
        valueDiffHeld: 0,
        pendingRefund: 0,
        ledger: [],
      };
    }
  }

  return {
    listings,
    circles,
    wallet: scopedWallet,
    walletHiddenForAccessLevel: !perms.canViewPersonalBalances,
    circlesAnonymised: !perms.canViewFullCircleParticipants,
    shipmentsHiddenForAccessLevel: !perms.canInteractCircles,
    maatHiddenForAccessLevel: !perms.canTransactNebu,
    shipments,
    venues: db.venues,
    maatOffers,
  };
}

export function searchListings(params: {
  query?: string;
  door?: DoorType;
  track?: TrackType;
  governorate?: string;
}): ListingItem[] {
  const q = (params.query ?? '').trim().toLowerCase();
  const gov = (params.governorate ?? '').trim().toLowerCase();

  return db.listings.filter((item) => {
    if (params.door && item.door !== params.door && item.door !== 'both') {
      return false;
    }
    if (params.track && item.track !== params.track) {
      return false;
    }
    if (gov) {
      const govMatch =
        item.governorateAr.toLowerCase().includes(gov) ||
        item.governorateEn.toLowerCase().includes(gov) ||
        item.neighborhoodAr.toLowerCase().includes(gov) ||
        item.neighborhoodEn.toLowerCase().includes(gov);
      if (!govMatch) return false;
    }
    if (!q) return true;

    const haystack = [
      item.titleAr,
      item.titleEn,
      item.descriptionAr,
      item.descriptionEn,
      item.categoryAr,
      item.categoryEn,
      item.neighborhoodAr,
      item.neighborhoodEn,
      item.governorateAr,
      item.governorateEn,
      item.conditionNoteAr ?? '',
      item.conditionNoteEn ?? '',
    ]
      .join(' ')
      .toLowerCase();

    const tokens = q.split(/\s+/).filter((t) => t.length > 1);
    return tokens.some((tok) => haystack.includes(tok));
  });
}

export function addListing(input: {
  door: DoorType;
  track?: TrackType;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  customCategoryAr?: string;
  customCategoryEn?: string;
  executionMode?: ExecutionMode;
  timeWindowAr?: string;
  timeWindowEn?: string;
  mandatoryRequirementsAr?: string[];
  mandatoryRequirementsEn?: string[];
  preferencesAr?: string[];
  preferencesEn?: string[];
  termsAr?: string;
  termsEn?: string;
  conditionNoteAr?: string;
  conditionNoteEn?: string;
  governorateAr: string;
  governorateEn: string;
  neighborhoodAr: string;
  neighborhoodEn: string;
  valueNebu: number | null;
  ownerAskingPriceNebu?: number | null;
  requesterBudgetNebu?: number | null;
  agreedExchangeValueNebu?: number | null;
  valuationId?: string;
  offeringValuationId?: string;
  neededValuationId?: string;
  valuationSpecSummary?: string;
  ownerAccountId?: string;
  ownerNameAr: string;
  ownerNameEn: string;
  ownerRole: 'individual' | 'merchant' | 'company' | 'institution';
  ownerTier: 'phone' | 'kyc';
  unlockIdeasAr?: string[];
  unlockIdeasEn?: string[];
  providerQualificationsAr?: string;
  providerQualificationsEn?: string;
  cancellationRuleAr?: string;
  cancellationRuleEn?: string;
  haveSummaryAr?: string;
  haveSummaryEn?: string;
  needSummaryAr?: string;
  needSummaryEn?: string;
  acceptableReturnAr?: string;
  acceptableReturnEn?: string;
  quantity?: number;
  isDemoData?: boolean;
  photos?: string[];
  lat?: number;
  lng?: number;
}, publication?: { key: string; payloadHash: string }): ListingItem {
  if (publication && input.ownerAccountId) {
    const existing = getPublishedListingForRequest(input.ownerAccountId, publication.key, publication.payloadHash);
    if (existing) return existing;
  }
  const trackCategories: Record<TrackType, { ar: string; en: string; shipping: boolean; defaultMode: ExecutionMode }> = {
    general: { ar: 'منفعة أو احتياج مفتوح', en: 'Open Need / Offering', shipping: false, defaultMode: 'hybrid' },
    goods: { ar: 'سلع وأصول', en: 'Goods & Assets', shipping: true, defaultMode: 'delivery' },
    hamo: { ar: 'همو — مهارات وسعة', en: 'Hamo — Skills & Capacity', shipping: false, defaultMode: 'in_person' },
    rahwan: { ar: 'رهوان — صيانة ومساعدة', en: 'Rahwan — Practical Repair', shipping: false, defaultMode: 'in_person' },
    saba: { ar: 'سباو — تعليم ومعرفة', en: 'Saba — Education & Knowledge', shipping: false, defaultMode: 'hybrid' },
    seneb: { ar: 'سنب — تنسيق صحي', en: 'Seneb — Health Coordination', shipping: false, defaultMode: 'in_person' },
    sia: { ar: 'سيا — خدمات هندسية', en: 'Sia — Engineering Services', shipping: false, defaultMode: 'in_person' },
    maat: { ar: 'ماعت — مسار شراء عاجل', en: 'Maat — Urgent Direct Offer', shipping: true, defaultMode: 'delivery' },
  };
  const resolvedTrack: TrackType =
    input.track && input.track in trackCategories ? input.track : 'general';
  const meta = trackCategories[resolvedTrack];
  const safePhotos = Array.isArray(input.photos)
    ? input.photos
        .filter((p): p is string => typeof p === 'string' && p.startsWith('data:image/'))
        .slice(0, 4)
    : undefined;
  const uniqueSuffix = crypto.randomUUID();
  const rawMode = input.executionMode as string | undefined;
  const executionMode: ExecutionMode =
    rawMode === 'online'
      ? 'remote'
      : input.executionMode === 'in_person' ||
          input.executionMode === 'remote' ||
          input.executionMode === 'hybrid' ||
          input.executionMode === 'delivery'
        ? input.executionMode
        : meta.defaultMode;
  const customCatAr = input.customCategoryAr?.trim() || undefined;
  const customCatEn = input.customCategoryEn?.trim() || undefined;
  const nowIso = new Date().toISOString();
  const newItem: ListingItem = {
    id: `lst-${uniqueSuffix}`,
    door: input.door,
    track: resolvedTrack,
    titleAr: input.titleAr,
    titleEn: input.titleEn || input.titleAr,
    descriptionAr: input.descriptionAr,
    descriptionEn: input.descriptionEn || input.descriptionAr,
    conditionNoteAr: input.conditionNoteAr,
    conditionNoteEn: input.conditionNoteEn,
    categoryAr: customCatAr || meta.ar,
    categoryEn: customCatEn || customCatAr || meta.en,
    customCategoryAr: customCatAr,
    customCategoryEn: customCatEn,
    ownerAccountId: input.ownerAccountId || `acc-user-${uniqueSuffix}`,
    ownerNameAr: input.ownerNameAr,
    ownerNameEn: input.ownerNameEn,
    ownerRole: input.ownerRole,
    ownerTier: input.ownerTier,
    isDemoData: Boolean(input.isDemoData),
    executionMode,
    governorateAr: input.governorateAr?.trim() || '',
    governorateEn: input.governorateEn?.trim() || '',
    neighborhoodAr: input.neighborhoodAr?.trim() || '',
    neighborhoodEn: input.neighborhoodEn?.trim() || '',
    lat: Number.isFinite(input.lat) && Number.isFinite(input.lng) && Math.abs(input.lat!) <= 90 && Math.abs(input.lng!) <= 180 ? input.lat! : null,
    lng: Number.isFinite(input.lat) && Number.isFinite(input.lng) && Math.abs(input.lat!) <= 90 && Math.abs(input.lng!) <= 180 ? input.lng! : null,
    valueNebu: input.valueNebu,
    ownerAskingPriceNebu:
      input.ownerAskingPriceNebu !== undefined
        ? input.ownerAskingPriceNebu
        : input.door === 'have'
          ? input.valueNebu
          : undefined,
    requesterBudgetNebu:
      input.requesterBudgetNebu !== undefined
        ? input.requesterBudgetNebu
        : input.door === 'need'
          ? input.valueNebu
          : undefined,
    agreedExchangeValueNebu: input.agreedExchangeValueNebu ?? null,
    valuationId: input.valuationId?.trim() || undefined,
    offeringValuationId: input.offeringValuationId?.trim() || undefined,
    neededValuationId: input.neededValuationId?.trim() || undefined,
    valuationSpecSummary: input.valuationSpecSummary?.trim() || undefined,
    availabilityStatus: 'available',
    version: 1,
    updatedAt: nowIso,
    quantity: input.quantity ?? 1,
    haveSummaryAr: input.haveSummaryAr?.trim() || undefined,
    haveSummaryEn: input.haveSummaryEn?.trim() || undefined,
    needSummaryAr: input.needSummaryAr?.trim() || undefined,
    needSummaryEn: input.needSummaryEn?.trim() || undefined,
    acceptableReturnAr: input.acceptableReturnAr?.trim() || undefined,
    acceptableReturnEn: input.acceptableReturnEn?.trim() || undefined,
    timeWindowAr: input.timeWindowAr?.trim() || 'متاح بالتنسيق المرن',
    timeWindowEn: input.timeWindowEn?.trim() || 'Flexible scheduling',
    mandatoryRequirementsAr: input.mandatoryRequirementsAr,
    mandatoryRequirementsEn: input.mandatoryRequirementsEn,
    preferencesAr: input.preferencesAr,
    preferencesEn: input.preferencesEn,
    termsAr: input.termsAr,
    termsEn: input.termsEn,
    providerQualificationsAr: input.providerQualificationsAr,
    providerQualificationsEn: input.providerQualificationsEn,
    cancellationRuleAr: input.cancellationRuleAr,
    cancellationRuleEn: input.cancellationRuleEn,
    unlockIdeasAr:
      input.unlockIdeasAr && input.unlockIdeasAr.length > 0
        ? input.unlockIdeasAr
        : ['متاح للتوافق المباشر أو التبادل أو التنسيق وفق الشروط المعلنة'],
    unlockIdeasEn:
      input.unlockIdeasEn && input.unlockIdeasEn.length > 0
        ? input.unlockIdeasEn
        : ['Open for direct match, exchange, or coordination under stated terms'],
    requiresShipping: meta.shipping && executionMode === 'delivery',
    photos: safePhotos && safePhotos.length > 0 ? safePhotos : undefined,
    createdAt: nowIso.slice(0, 10),
  };
  const previousCatalogVersion = catalogVersion;
  const keyHash = publication && input.ownerAccountId
    ? publicationKeyHash(input.ownerAccountId, publication.key) : undefined;
  db.listings.unshift(newItem);
  catalogVersion += 1;
  if (keyHash && publication) {
    listingPublicationsStore.set(keyHash, {
      keyHash, payloadHash: publication.payloadHash, accountId: input.ownerAccountId!,
      listingId: newItem.id, createdAt: nowIso,
    });
  }
  if (!persistPlatformState()) {
    db.listings.splice(db.listings.indexOf(newItem), 1);
    catalogVersion = previousCatalogVersion;
    if (keyHash) listingPublicationsStore.delete(keyHash);
    throw new ListingPublicationError('PERSISTENCE_UNAVAILABLE', 503);
  }
  return newItem;
}

export function updateListingByOwner(
  listingId: string,
  callerAccountId: string,
  patch: Partial<
    Pick<
      ListingItem,
      | 'titleAr'
      | 'titleEn'
      | 'descriptionAr'
      | 'descriptionEn'
      | 'valueNebu'
      | 'ownerAskingPriceNebu'
      | 'requesterBudgetNebu'
      | 'valuationId'
      | 'offeringValuationId'
      | 'neededValuationId'
      | 'valuationSpecSummary'
      | 'availabilityStatus'
      | 'timeWindowAr'
      | 'timeWindowEn'
      | 'executionMode'
      | 'mandatoryRequirementsAr'
      | 'mandatoryRequirementsEn'
      | 'preferencesAr'
      | 'preferencesEn'
      | 'haveSummaryAr'
      | 'haveSummaryEn'
      | 'needSummaryAr'
      | 'needSummaryEn'
      | 'acceptableReturnAr'
      | 'acceptableReturnEn'
      | 'quantity'
    >
  >
): { listing?: ListingItem; changedFields?: string[]; error?: string; statusCode?: number } {
  const item = db.listings.find((l) => l.id === listingId);
  if (!item) {
    return { error: 'التسجيل غير موجود / Listing not found.', statusCode: 404 };
  }
  if (!item.ownerAccountId || item.ownerAccountId !== callerAccountId) {
    return {
      error: 'غير مصرح لك بتعديل تسجيل يخص حساباً آخر / Forbidden: you do not own this listing.',
      statusCode: 403,
    };
  }
  const changedFields: string[] = [];
  const previousItem = structuredClone(item);
  const previousCatalogVersion = catalogVersion;
  const keys = Object.keys(patch) as Array<keyof typeof patch>;
  for (const key of keys) {
    const nextVal = patch[key];
    if (nextVal === undefined) continue;
    if (JSON.stringify(item[key]) !== JSON.stringify(nextVal)) {
      (item as unknown as Record<string, unknown>)[key] = nextVal;
      changedFields.push(String(key));
    }
  }
  if (patch.executionMode) {
    item.requiresShipping = item.track === 'goods' && patch.executionMode === 'delivery';
  }
  if (changedFields.length > 0) {
    item.version = (item.version ?? 1) + 1;
    item.updatedAt = new Date().toISOString();
    catalogVersion += 1;
    if (!persistPlatformState()) {
      for (const key of Object.keys(item)) delete (item as unknown as Record<string, unknown>)[key];
      Object.assign(item, previousItem);
      catalogVersion = previousCatalogVersion;
      throw new ListingPublicationError('PERSISTENCE_UNAVAILABLE', 503);
    }
  }
  return { listing: item, changedFields };
}

export function withdrawListingByOwner(
  listingId: string,
  callerAccountId: string,
  status: 'withdrawn' | 'fulfilled' = 'withdrawn'
): { listing?: ListingItem; error?: string; statusCode?: number } {
  return updateListingByOwner(listingId, callerAccountId, { availabilityStatus: status });
}

export function approveCircle(circleId: string): CircleRecord | null {
  const circle = db.circles.find((c) => c.id === circleId);
  if (!circle) return null;
  for (const p of circle.participants) {
    if (p.isCurrentUser) {
      p.approvedVersion = true;
    }
  }
  const allApproved = circle.participants.every((p) => p.approvedVersion);
  if (allApproved && circle.status !== 'activated') {
    circle.status = 'activated';
    // All-or-nothing activation creates guarantee hold from available if sufficient
    if (db.wallet.available >= circle.guaranteeHoldNebu) {
      db.wallet.available -= circle.guaranteeHoldNebu;
      db.wallet.guaranteeHeld += circle.guaranteeHoldNebu;
      db.wallet.ledger.unshift({
        id: `tx-${Date.now()}`,
        date: new Date().toISOString().slice(0, 10),
        labelAr: `تفعيل الكل-أو-لا-شيء: حجز ضمان ${circle.titleAr}`,
        labelEn: `All-or-nothing activation: Guarantee hold for ${circle.titleEn}`,
        bucket: 'guaranteeHeld',
        amountNebu: circle.guaranteeHoldNebu,
        direction: 'hold',
      });
    }
  }
  return circle;
}

export function simulateBrokenLinkAndReplace(circleId: string): CircleRecord | null {
  const circle = db.circles.find((c) => c.id === circleId);
  if (!circle) return null;
  circle.version += 1;
  circle.status = 'replacement_found';
  circle.participants = circle.participants.map((p, idx) => {
    if (idx === 1) {
      return {
        ...p,
        nameAr: 'م. شريف كامل — فني صيانة بديل (مقترح من محرك الفرص)',
        nameEn: 'Eng. Sherif Kamel — Replacement Technician (Opportunity Engine)',
        neighborhoodAr: 'مدينة نصر — القاهرة',
        neighborhoodEn: 'Nasr City — Cairo',
        approvedVersion: false,
        brokenLink: false,
      };
    }
    return {
      ...p,
      // Any substantial change creates a new version requiring fresh approvals from everyone!
      approvedVersion: false,
    };
  });
  return circle;
}

export function submitCircleObjection(circleId: string, reason: string): CircleRecord | null {
  const circle = db.circles.find((c) => c.id === circleId);
  if (!circle) return null;
  circle.status = 'disputed';
  circle.objectionNote = reason;
  return circle;
}

export function acceptWabotiInspection(shipmentId: string): WabotiShipment | null {
  const ship = db.shipments.find((s) => s.id === shipmentId);
  if (!ship) return null;
  ship.inspectionAccepted = true;
  ship.stage = 'ready_for_delivery';
  ship.custodyEvidenceAr.push(
    'تم قبول المعاينة صراحةً من العضو — انتقلت الملكية وبقيت السلعة في عهدة الناقل حتى التسليم النهائي.'
  );
  ship.custodyEvidenceEn.push(
    'Inspection explicitly accepted — ownership transferred while item remains in carrier custody until handover.'
  );
  // Check if all shipments in the same circle now have inspection accepted
  const circleShips = db.shipments.filter((s) => s.circleId === ship.circleId);
  const allAccepted = circleShips.every((s) => s.inspectionAccepted);
  if (allAccepted) {
    for (const s of circleShips) {
      s.allCircleInspectionsAccepted = true;
    }
  }
  return ship;
}

// Server-only single-use short-lived contactless QR handover tokens (SHA-256 hashed, never exposed in /api/data)
interface ActiveHandoverQrRecord {
  tokenHashHex: string;
  expiresAtMs: number;
  issuedAt: string;
}
const ACTIVE_HANDOVER_QR_TOKENS = new Map<string, ActiveHandoverQrRecord>();
const HANDOVER_QR_TTL_MS = 5 * 60_000; // 5 minutes

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function parseHandoverQrToken(
  qrPayload: string,
  expectedShipmentId: string
): { token: string | null; mismatchShipment?: boolean } {
  const trimmed = qrPayload.trim();
  if (!trimmed) return { token: null };

  if (trimmed.startsWith('waboti://handover')) {
    try {
      const parsed = new URL(trimmed);
      const payloadShipId = parsed.searchParams.get('shipment') || '';
      const token = (parsed.searchParams.get('token') || '').trim();
      if (payloadShipId && payloadShipId !== expectedShipmentId) {
        return { token: null, mismatchShipment: true };
      }
      return { token: token || null };
    } catch {
      return { token: null };
    }
  }

  // Also accept raw WBTQR-* token strings if scanned/pasted directly
  if (/^WBTQR-[A-Za-z0-9_-]{16,64}$/.test(trimmed)) {
    return { token: trimmed };
  }

  return { token: null };
}

export function issueWabotiHandoverQr(shipmentId: string): {
  qrPayload?: string;
  shipmentId?: string;
  circleId?: string;
  expiresAt?: string;
  ttlSeconds?: number;
  error?: string;
  statusCode?: number;
} {
  const ship = db.shipments.find((s) => s.id === shipmentId);
  if (!ship) {
    return { error: 'الشحنة غير موجودة / Shipment not found.', statusCode: 404 };
  }
  if (ship.stage === 'delivered') {
    return {
      error: 'تم تسليم هذه الشحنة بالفعل / This shipment has already been delivered.',
      statusCode: 400,
    };
  }
  if (!ship.inspectionAccepted || !ship.allCircleInspectionsAccepted) {
    return {
      error:
        'لا يُصدر رمز QR للتسليم قبل قبول جميع المعاينات في الدائرة / Handover QR cannot be issued until all circle inspections are accepted.',
      statusCode: 400,
    };
  }

  const rawToken = `WBTQR-${crypto.randomBytes(18).toString('base64url')}`;
  const expiresAtMs = Date.now() + HANDOVER_QR_TTL_MS;
  const issuedAt = new Date().toISOString();

  // Overwrite any previous token for this shipment (rotation invalidates older QRs immediately)
  ACTIVE_HANDOVER_QR_TOKENS.set(ship.id, {
    tokenHashHex: sha256Hex(rawToken),
    expiresAtMs,
    issuedAt,
  });

  const qrPayload = `waboti://handover?shipment=${encodeURIComponent(ship.id)}&token=${encodeURIComponent(rawToken)}`;
  return {
    qrPayload,
    shipmentId: ship.id,
    circleId: ship.circleId,
    expiresAt: new Date(expiresAtMs).toISOString(),
    ttlSeconds: Math.floor(HANDOVER_QR_TTL_MS / 1000),
  };
}

export function completeWabotiDelivery(
  shipmentId: string,
  input: string | { code?: string; qrPayload?: string }
): { shipment: WabotiShipment | null; method?: 'qr' | 'code'; error?: string } {
  const ship = db.shipments.find((s) => s.id === shipmentId);
  if (!ship) return { shipment: null, error: 'Shipment not found' };
  if (ship.stage === 'delivered') {
    return {
      shipment: null,
      error: 'تم تسليم هذه الشحنة مسبقاً / This shipment was already delivered.',
    };
  }
  if (!ship.allCircleInspectionsAccepted) {
    return {
      shipment: null,
      error: 'لا يبدأ التسليم النهائي قبل قبول جميع المعاينات في الدائرة / Final delivery cannot start until all circle inspections are accepted.',
    };
  }

  const code = typeof input === 'string' ? input : String(input.code ?? '');
  const qrPayload = typeof input === 'string' ? '' : String(input.qrPayload ?? '');

  // Path 1: Contactless one-time QR verification
  if (qrPayload.trim()) {
    const parsed = parseHandoverQrToken(qrPayload, ship.id);
    if (parsed.mismatchShipment) {
      return {
        shipment: null,
        error: 'رمز QR الممسوح يخص شحنة أخرى غير هذه الشحنة / Scanned QR belongs to a different shipment.',
      };
    }
    if (!parsed.token) {
      return {
        shipment: null,
        error: 'تنسيق رمز QR غير صالح للتسليم / Invalid handover QR payload format.',
      };
    }
    const activeRecord = ACTIVE_HANDOVER_QR_TOKENS.get(ship.id);
    if (!activeRecord) {
      return {
        shipment: null,
        error: 'لا يوجد رمز QR نشط لهذه الشحنة؛ يرجى إنشاء رمز جديد / No active handover QR exists for this shipment; please generate a new one.',
      };
    }
    if (Date.now() > activeRecord.expiresAtMs) {
      ACTIVE_HANDOVER_QR_TOKENS.delete(ship.id);
      return {
        shipment: null,
        error: 'انتهت صلاحية رمز QR المؤقت؛ يرجى إنشاء رمز جديد / Temporary handover QR expired; please generate a fresh one.',
      };
    }

    const submittedHashBuf = Buffer.from(sha256Hex(parsed.token), 'hex');
    const expectedHashBuf = Buffer.from(activeRecord.tokenHashHex, 'hex');
    const qrMatches =
      submittedHashBuf.length === expectedHashBuf.length &&
      crypto.timingSafeEqual(submittedHashBuf, expectedHashBuf);

    if (!qrMatches) {
      return {
        shipment: null,
        error: 'رمز QR غير مطابق أو تم استبداله برمز أحدث / Handover QR does not match or was rotated.',
      };
    }

    // Consume single-use token immediately to prevent replay
    ACTIVE_HANDOVER_QR_TOKENS.delete(ship.id);
    ship.stage = 'delivered';
    ship.custodyEvidenceAr.push(
      'تم التحقق اللاتلامسي عبر مسح رمز QR المؤقت أحادي الاستخدام وتوثيق التسليم الفعلي وإخلاء عهدة الناقل.'
    );
    ship.custodyEvidenceEn.push(
      'Contactless one-time handover QR verified; physical handover completed and carrier custody released.'
    );
    return { shipment: ship, method: 'qr' };
  }

  // Path 2: Private handover code verification (constant-time comparison, never logged)
  const expectedCode = PRIVATE_DELIVERY_CODES[ship.id];
  const submittedBuf = Buffer.from(code.trim().toUpperCase(), 'utf8');
  const expectedBuf = Buffer.from((expectedCode || '').toUpperCase(), 'utf8');
  const matches =
    Boolean(expectedCode) &&
    submittedBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(submittedBuf, expectedBuf);

  if (!matches) {
    return {
      shipment: null,
      error: 'رمز التسليم الخاص غير مطابق / Private handover code does not match.',
    };
  }
  ACTIVE_HANDOVER_QR_TOKENS.delete(ship.id);
  ship.stage = 'delivered';
  ship.custodyEvidenceAr.push(
    'تم التحقق من رمز التسليم الخاص وتوثيق التسليم الفعلي وإخلاء عهدة الناقل.'
  );
  ship.custodyEvidenceEn.push(
    'Private handover code verified; physical handover completed and carrier custody released.'
  );
  return { shipment: ship, method: 'code' };
}

export function decideMaatOffer(
  offerId: string,
  decision: 'accepted' | 'declined'
): MaatOffer | null {
  const offer = db.maatOffers.find((o) => o.id === offerId);
  if (!offer) return null;
  offer.status = decision;
  return offer;
}

export function topUpNebuWallet(
  amountNebu: number,
  channelAr: string,
  channelEn: string
): NebuWallet {
  const cleanAmount = Math.round(amountNebu);
  db.wallet.available += cleanAmount;
  db.wallet.ledger.unshift({
    id: `tx-${Date.now()}`,
    date: new Date().toISOString().slice(0, 10),
    labelAr: `شحن رصيد نبو تجريبي — محاكاة بلا دفع فعلي (${channelAr} · وحدة مخططة 1:1)`,
    labelEn: `Simulated Nebu Top-Up — No Real Payment (${channelEn} · Planned 1:1 EGP Unit)`,
    bucket: 'available',
    amountNebu: cleanAmount,
    direction: 'credit',
  });
  return db.wallet;
}

const RECIPIENT_ID_REGEX = /^[A-Za-z0-9._@-]{2,64}$/;
const SELF_RECIPIENT_IDS = new Set(['self', 'me', 'current-user', 'current_user']);

export function transferNebuBalance(
  recipientId: string,
  amountNebu: number
): { wallet?: NebuWallet; error?: string; code?: string; statusCode?: number } {
  const cleanRecipientId = String(recipientId ?? '').trim();
  if (!cleanRecipientId || !RECIPIENT_ID_REGEX.test(cleanRecipientId)) {
    return {
      error:
        'يرجى إدخال معرف مستلم صحيح (2 إلى 64 حرفاً أو رقماً بدون مسافات) / Please enter a valid recipient ID (2–64 alphanumeric, dot, dash, underscore, or @ characters).',
      code: 'INVALID_RECIPIENT',
      statusCode: 400,
    };
  }
  if (SELF_RECIPIENT_IDS.has(cleanRecipientId.toLowerCase())) {
    return {
      error:
        'لا يمكن تحويل رصيد نبو إلى نفس الحساب / Cannot transfer Nebu balance to your own account.',
      code: 'SELF_TRANSFER_NOT_ALLOWED',
      statusCode: 400,
    };
  }

  const parsedAmount = Number(amountNebu);
  const cleanAmount = Math.round(parsedAmount);
  if (!Number.isFinite(parsedAmount) || cleanAmount < 1 || cleanAmount > 250000) {
    return {
      error:
        'يرجى إدخال مبلغ تحويل صحيح بين 1 و 250,000 نبو / Please enter a valid transfer amount between 1 and 250,000 Nebu.',
      code: 'INVALID_AMOUNT',
      statusCode: 400,
    };
  }

  if (db.wallet.available < cleanAmount) {
    return {
      error: `الرصيد المتاح (${db.wallet.available.toLocaleString()} نبو) غير كافٍ لتحويل ${cleanAmount.toLocaleString()} نبو / Insufficient available balance (${db.wallet.available.toLocaleString()} Nebu) for a ${cleanAmount.toLocaleString()} Nebu transfer.`,
      code: 'INSUFFICIENT_FUNDS',
      statusCode: 400,
    };
  }

  const matchedListing = db.listings.find((l) => l.ownerAccountId === cleanRecipientId);
  const recipientDisplayAr = matchedListing
    ? `${matchedListing.ownerNameAr} (${cleanRecipientId})`
    : cleanRecipientId;
  const recipientDisplayEn = matchedListing
    ? `${matchedListing.ownerNameEn} (${cleanRecipientId})`
    : cleanRecipientId;

  db.wallet.available -= cleanAmount;
  db.wallet.ledger.unshift({
    id: `tx-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    date: new Date().toISOString().slice(0, 10),
    labelAr: `تحويل رصيد نبو تجريبي إلى ${recipientDisplayAr} (محاكاة بلا تحويل مالي فعلي)`,
    labelEn: `Simulated Nebu Transfer to ${recipientDisplayEn} (Demo — No Real Transfer)`,
    bucket: 'available',
    amountNebu: cleanAmount,
    direction: 'debit',
  });

  return { wallet: db.wallet };
}
