import { useDialog } from '../utils/useDialog.ts';
import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Compass,
  HandHelping,
  HeartPulse,
  LayoutGrid,
  Package,
  Repeat,
  Scale,
  Search,
  Sparkles,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import type { DoorType, Lang, TrackType } from '../types.ts';

interface HomeStartViewProps {
  lang: Lang;
  onOpenDoor: (door: DoorType) => void;
  onOpenDiscoverValue: () => void;
  onShowAllOpportunities: () => void;
  onOpenNasih: () => void;
  onOpenTrack: (track: 'all' | TrackType) => void;
  onOpenPaths: () => void;
}

export const HomeStartView: React.FC<HomeStartViewProps> = ({
  lang,
  onOpenDoor,
  onOpenDiscoverValue,
  onShowAllOpportunities,
  onOpenNasih,
  onOpenTrack,
  onOpenPaths,
}) => {
  const [allServicesOpen, setAllServicesOpen] = useState(false);
  useDialog(allServicesOpen, () => setAllServicesOpen(false));

  useEffect(() => {
    if (!allServicesOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAllServicesOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [allServicesOpen]);

  const DirectionalChevron = lang === 'ar' ? ChevronLeft : ChevronRight;
  const DirectionalArrow = lang === 'ar' ? ArrowLeft : ArrowRight;

  const primaryActions = [
    {
      id: 'have' as const,
      titleAr: 'حاجاتي',
      titleEn: 'Hagati (I Have)',
      subtitleAr: 'سلعة، خدمة، مهارة أو وقت',
      subtitleEn: 'Item, service, skill, or time',
      icon: Package,
      iconBg: 'bg-[#D4AF37]/15 border-[#D4AF37]/35 text-[#F5D061]',
      hoverBorder: 'hover:border-[#D4AF37]/60',
      onClick: () => onOpenDoor('have'),
    },
    {
      id: 'need' as const,
      titleAr: 'محتاجاتي',
      titleEn: 'Mehtagati (I Need)',
      subtitleAr: 'اكتب أي احتياج مشروع',
      subtitleEn: 'Write any lawful need',
      icon: Search,
      iconBg: 'bg-sky-500/15 border-sky-400/35 text-sky-300',
      hoverBorder: 'hover:border-sky-400/60',
      onClick: () => onOpenDoor('need'),
    },
    {
      id: 'both' as const,
      titleAr: 'عندي ومحتاج',
      titleEn: 'Have & Need',
      subtitleAr: 'اربط اللي عندك باللي ناقصك',
      subtitleEn: 'Connect what you have & need',
      icon: Repeat,
      iconBg: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300',
      hoverBorder: 'hover:border-emerald-400/60',
      onClick: () => onOpenDoor('both'),
    },
    {
      id: 'all' as const,
      titleAr: 'جميع الفرص',
      titleEn: 'All Opportunities',
      subtitleAr: 'تصفّح كل المتاح',
      subtitleEn: 'Browse everything available',
      icon: LayoutGrid,
      iconBg: 'bg-amber-400/15 border-amber-300/35 text-amber-200',
      hoverBorder: 'hover:border-amber-300/60',
      onClick: onShowAllOpportunities,
    },
  ];

  const quickShortcuts = [
    {
      id: 'hamo' as const,
      labelAr: 'خدمات ومهارات',
      labelEn: 'Services & Skills',
      icon: Briefcase,
      accent: 'text-[#F5D061]',
      onClick: () => onOpenTrack('hamo'),
    },
    {
      id: 'rahwan' as const,
      labelAr: 'صيانة ومساعدة',
      labelEn: 'Repair & Help',
      icon: Wrench,
      accent: 'text-sky-300',
      onClick: () => onOpenTrack('rahwan'),
    },
    {
      id: 'saba' as const,
      labelAr: 'تعليم وتدريب',
      labelEn: 'Education & Training',
      icon: BookOpen,
      accent: 'text-emerald-300',
      onClick: () => onOpenTrack('saba'),
    },
  ];

  const allServiceDestinations = [
    {
      id: 'goods',
      titleAr: 'سلع وأصول مادية',
      titleEn: 'Goods & Physical Assets',
      descAr: 'أجهزة، إلكترونيات، أثاث، أدوات وممتلكات للاستبدال أو المنفعة',
      descEn: 'Electronics, furniture, tools, and physical items for exchange or sale',
      icon: Package,
      iconClass: 'text-[#F5D061] bg-[#D4AF37]/15 border-[#D4AF37]/30',
      onSelect: () => {
        setAllServicesOpen(false);
        onOpenTrack('goods');
      },
    },
    {
      id: 'hamo',
      titleAr: 'همو — خدمات ومهارات وسعة',
      titleEn: 'Hamo — Services, Skills & Capacity',
      descAr: 'مهارات حرفية وتقنية، ساعات فراغ، ومقاعد رحلات أو سعة متاحة',
      descEn: 'Skills, crafts, available hours, and spare capacity',
      icon: Briefcase,
      iconClass: 'text-amber-300 bg-amber-400/15 border-amber-400/30',
      onSelect: () => {
        setAllServicesOpen(false);
        onOpenTrack('hamo');
      },
    },
    {
      id: 'rahwan',
      titleAr: 'رهوان — صيانة ومساعدة عملية',
      titleEn: 'Rahwan — Repair & Practical Help',
      descAr: 'إصلاح موجه للجزء المتعطل ومساعدة عملية سريعة بتكلفة واضحة',
      descEn: 'Targeted repair and quick practical assistance with upfront clarity',
      icon: Wrench,
      iconClass: 'text-sky-300 bg-sky-500/15 border-sky-400/30',
      onSelect: () => {
        setAllServicesOpen(false);
        onOpenTrack('rahwan');
      },
    },
    {
      id: 'saba',
      titleAr: 'سباو — تعليم وتدريب ومعرفة',
      titleEn: 'Saba — Education & Training',
      descAr: 'دروس خصوصية، مجموعات صغيرة، وتدريب مهني حضورياً أو أونلاين',
      descEn: 'Private tutoring, workshops, and practical training locally or online',
      icon: BookOpen,
      iconClass: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/30',
      onSelect: () => {
        setAllServicesOpen(false);
        onOpenTrack('saba');
      },
    },
    {
      id: 'seneb',
      titleAr: 'سنب — تنسيق الخدمات الصحية',
      titleEn: 'Seneb — Health Coordination',
      descAr: 'تنسيق رعاية منزلية ومتابعة مواعيد (تنظيم فقط ولا يغني عن الطوارئ)',
      descEn: 'Home care and appointment coordination (not emergency medical care)',
      icon: HeartPulse,
      iconClass: 'text-rose-300 bg-rose-500/15 border-rose-400/30',
      onSelect: () => {
        setAllServicesOpen(false);
        onOpenTrack('seneb');
      },
    },
    {
      id: 'sia',
      titleAr: 'سيا — الخدمات الهندسية والمعاينة',
      titleEn: 'Sia — Engineering & Inspections',
      descAr: 'معاينات فنية، توزيع مساحات، وإشراف هندسي من متخصصين',
      descEn: 'Technical inspections, spatial layout, and engineering guidance',
      icon: Compass,
      iconClass: 'text-indigo-300 bg-indigo-500/15 border-indigo-400/30',
      onSelect: () => {
        setAllServicesOpen(false);
        onOpenTrack('sia');
      },
    },
    {
      id: 'waboti',
      titleAr: 'وبوتي واللوجستيات وماعت',
      titleEn: 'Waboti Logistics & Maat',
      descAr: 'متابعة مراحل الجمع والمعاينة والتسليم الآمن وخيار ماعت الاختياري',
      descEn: 'Track 3-stage Waboti custody, QR handover, and optional Maat offers',
      icon: Truck,
      iconClass: 'text-[#F5D061] bg-[#D4AF37]/15 border-[#D4AF37]/30',
      onSelect: () => {
        setAllServicesOpen(false);
        onOpenPaths();
      },
    },
    {
      id: 'open-need',
      titleAr: 'احتياج آخر غير موجود بالقائمة؟',
      titleEn: 'Another lawful need not listed here?',
      descAr: 'اكتب أي احتياج مشروع بحرية كاملة داخل بوابة «محتاج»',
      descEn: 'Describe any lawful need freely inside the "I Need" workspace',
      icon: HandHelping,
      iconClass: 'text-sky-200 bg-sky-400/15 border-sky-300/30',
      onSelect: () => {
        setAllServicesOpen(false);
        onOpenDoor('need');
      },
    },
  ];

  return (
    <div className="relative mx-auto w-full max-w-5xl px-3.5 sm:px-6 pt-2.5 sm:pt-5 pb-36 sm:pb-32">
      {/* Subtle royal ambient radial backdrop (dark navy + gold warmth) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_at_top,rgba(212,175,55,0.12),rgba(14,165,233,0.06)_45%,transparent_75%)]"
      />

      <div className="relative space-y-2.5 sm:space-y-4">
        {/* Heading Block */}
        <section className="text-center space-y-1 max-w-2xl mx-auto">
          <h1 className="text-balance text-2xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
            {lang === 'ar' ? 'حابب تبدأ بإيه؟' : 'What would you like to start with?'}
          </h1>
          <p className="text-xs sm:text-base text-slate-300 leading-relaxed">
            {lang === 'ar'
              ? 'من اللي عندك للي محتاجه، ابدأ بخطوة بسيطة'
              : 'From what you have to what you need, start with one simple step'}
          </p>
        </section>

        <section data-judge-guide className="rounded-xl border border-cyan-400/25 bg-slate-900/70 p-3 text-xs text-slate-200">
          <p>{lang === 'ar' ? 'حاجاتي ومحتاجاتي تساعدك توصل ما تملكه من سلع وخدمات ومهارات ووقت بما تحتاجه؛ ناصح يوضح الاختيارات وأنت صاحب القرار.' : 'Hagati & Mehtagati connects what you have — goods, services, skills and time — with what you need. Nasih explains choices; you decide.'}</p>
          <p className="mt-2">{lang === 'ar' ? 'جولة التجربة: استكشف الفرص ← ناقش البدائل مع ناصح ← راجع مسودة ← وافق بنفسك ← اعرض الدوائر. كل البيانات والرصيد في العرض تجريبية.' : 'Demo journey: Explore opportunities → ask Nasih about alternatives → review a draft → approve it yourself → inspect exchange circles. Demonstration records and balances are synthetic.'}</p>
        </section>
        {/* 4 Large Door & Discovery Action Cards (2x2 on mobile, 4-across on desktop) */}
        <section
          aria-label={lang === 'ar' ? 'اختر نقطة البداية' : 'Choose your starting point'}
          className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4"
        >
          {primaryActions.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                data-home-action={card.id}
                onClick={card.onClick}
                className={`group text-start flex flex-col justify-between rounded-2xl border border-white/10 bg-[#0D1B33] p-3 sm:p-4 min-h-[90px] sm:min-h-[126px] transition-all duration-150 hover:bg-[#122443] ${card.hoverBorder} active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061]`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    className={`flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-xl border ${card.iconBg} shrink-0`}
                  >
                    <Icon className="h-4.5 w-4.5 sm:h-5.5 sm:w-5.5" />
                  </div>
                  <DirectionalArrow className="h-4 w-4 text-slate-500 group-hover:text-[#F5D061] transition-colors shrink-0 mt-1" />
                </div>

                <div className="mt-2.5 sm:mt-3.5 space-y-0.5 sm:space-y-1">
                  <h2 className="text-sm sm:text-lg font-bold text-white leading-snug">
                    {lang === 'ar' ? card.titleAr : card.titleEn}
                  </h2>
                  <p className="text-[11px] sm:text-xs text-slate-300 leading-snug sm:leading-relaxed">
                    {lang === 'ar' ? card.subtitleAr : card.subtitleEn}
                  </p>
                </div>
              </button>
            );
          })}
        </section>

        {/* Discover Value Primary Pillar Card (Full-width after the 4 doors & before Nasih bar) */}
        <section aria-label={lang === 'ar' ? 'اكتشف القيمة' : 'Discover Value'}>
          <button
            type="button"
            data-home-discover-value="true"
            onClick={onOpenDiscoverValue}
            className="group w-full rounded-2xl border border-[#D4AF37]/45 bg-gradient-to-r from-[#122645] via-[#152B4F] to-[#11223E] hover:border-[#F5D061]/80 px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between gap-3.5 text-start transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061] active:scale-[0.995]"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[#F5D061] shrink-0">
                <Scale className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-sm sm:text-lg font-extrabold text-white leading-tight">
                    {lang === 'ar' ? 'اكتشف القيمة' : 'Discover Value'}
                  </span>
                  <span className="text-[11px] font-semibold text-[#F5D061]">
                    {lang === 'ar' ? 'أسعار استرشادية غير ملزمة' : 'Non-binding market guidance'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-snug">
                  {lang === 'ar'
                    ? 'اعرف قيمة اللي عندك وسعر اللي محتاجه من مقارنات السوق'
                    : 'Discover what your item is worth and what your need costs from market comparables'}
                </p>
              </div>
            </div>
            <DirectionalArrow
              className="h-5 w-5 text-[#F5D061] group-hover:translate-x-0.5 transition-transform shrink-0"
              aria-hidden="true"
            />
          </button>
        </section>

        {/* Nasih Guided Entry Bar (Nasih Blue Accent — opens existing chat without auto-sending) */}
        <section aria-label={lang === 'ar' ? 'مدخل ناصح' : 'Nasih assistant entry'}>
          <button
            type="button"
            data-home-nasih-bar="true"
            onClick={onOpenNasih}
            className="group w-full rounded-2xl border border-sky-400/35 bg-gradient-to-r from-[#0B2340] via-[#0D2B4E] to-[#0A203A] px-3.5 py-3 sm:px-5 sm:py-3.5 flex items-center justify-between gap-3 text-start transition-all duration-150 hover:border-sky-300/70 hover:from-[#0E2C50] hover:to-[#0C2747] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 sm:h-11 sm:w-11 overflow-hidden rounded-full border border-sky-300/50 bg-[#050C18] shrink-0">
                <img
                  src="/assets/aistudio/nasih-logo_a233c6f5.png"
                  alt={lang === 'ar' ? 'ناصح' : 'Nasih'}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <div className="text-sm sm:text-base font-bold text-white leading-snug">
                  {lang === 'ar' ? 'مش عارف تبدأ؟ اسأل ناصح' : 'Not sure where to start? Ask Nasih'}
                </div>
                <div className="text-[11px] sm:text-xs text-sky-200/90 mt-0.5 truncate">
                  {lang === 'ar'
                    ? 'افتح المحادثة وتكلم أو اكتب بطريقتك'
                    : 'Open the chat and speak or type in your own words'}
                </div>
              </div>
            </div>

            <div className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-sky-300/30 bg-sky-400/15 text-sky-200 group-hover:bg-sky-400/25 shrink-0 transition-colors">
              <DirectionalChevron className="h-4 w-4" />
            </div>
          </button>
        </section>

        {/* Three Quick Service Shortcuts + "All Services" Link */}
        <section
          aria-label={lang === 'ar' ? 'اختصارات المسارات' : 'Quick service shortcuts'}
          className="space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-xs sm:text-sm font-semibold text-slate-300">
              {lang === 'ar' ? 'اختصارات سريعة' : 'Quick shortcuts'}
            </span>
            <button
              type="button"
              data-home-all-services="true"
              onClick={() => setAllServicesOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs sm:text-sm font-semibold text-[#F5D061] hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061]"
            >
              <span>{lang === 'ar' ? 'كل الخدمات' : 'All Services'}</span>
              <DirectionalChevron className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {quickShortcuts.map((shortcut) => {
              const Icon = shortcut.icon;
              return (
                <button
                  key={shortcut.id}
                  type="button"
                  data-home-shortcut={shortcut.id}
                  onClick={shortcut.onClick}
                  className="group flex flex-col items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#0D1B33]/90 px-2 py-3 sm:px-4 sm:py-3.5 text-center transition-all duration-150 hover:border-[#D4AF37]/45 hover:bg-[#122443] active:scale-[0.98] min-h-[72px] sm:min-h-[80px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061]"
                >
                  <Icon className={`h-5 w-5 ${shortcut.accent} shrink-0`} />
                  <span className="text-[11px] sm:text-xs font-semibold text-slate-100 leading-tight">
                    {lang === 'ar' ? shortcut.labelAr : shortcut.labelEn}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-center text-[11px] sm:text-xs text-slate-400 leading-relaxed pt-0.5">
            {lang === 'ar'
              ? 'الاختصارات للتسهيل فقط — يمكنك كتابة أي احتياج أو منفعة مشروعة بحرية.'
              : 'Shortcuts are for quick access only — any lawful need or offering is welcome.'}
          </p>
        </section>
      </div>

      {/* All Services Modal / Sheet */}
      {allServicesOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="all-services-dialog-title"
          onClick={() => setAllServicesOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-[2px] p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl max-h-[85dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-white/15 bg-[#0B1528] text-white shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4 shrink-0">
              <div className="space-y-0.5 min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#F5D061]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'مسارات حاجاتي ومحتاجاتي' : 'Hagati & Mehtagati Paths'}</span>
                </div>
                <h2 id="all-services-dialog-title" className="text-base sm:text-lg font-bold text-white">
                  {lang === 'ar' ? 'كل الخدمات والمسارات المتاحة' : 'All Available Services & Paths'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAllServicesOpen(false)}
                aria-label={lang === 'ar' ? 'إغلاق قائمة الخدمات' : 'Close services menu'}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* List */}
            <div className="overflow-y-auto p-4 pb-6 sm:p-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {allServiceDestinations.map((srv) => {
                const Icon = srv.icon;
                return (
                  <button
                    key={srv.id}
                    type="button"
                    data-service-option={srv.id}
                    onClick={srv.onSelect}
                    className="group text-start flex items-start gap-3 rounded-xl border border-white/10 bg-[#101F3A] p-3.5 hover:border-[#D4AF37]/50 hover:bg-[#15284A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061]"
                  >
                    <div
                      className={`flex h-10 w-10 items-center justify-center rounded-xl border shrink-0 ${srv.iconClass}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-bold text-white leading-snug">
                          {lang === 'ar' ? srv.titleAr : srv.titleEn}
                        </span>
                        <DirectionalChevron className="h-4 w-4 text-slate-500 group-hover:text-[#F5D061] shrink-0" />
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        {lang === 'ar' ? srv.descAr : srv.descEn}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
