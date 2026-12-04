import React from 'react';
import { ArrowLeft, ArrowRight, Eye, FlaskConical, Globe, LayoutGrid, Package, Repeat, Scale, Search, UserRound } from 'lucide-react';
import { BottomNavBar, type BottomNavTab } from './BottomNavBar.tsx';
import type { DoorType, Lang } from '../types.ts';

interface WelcomeScreenProps {
  lang: Lang;
  onToggleLang: () => void;
  onUserLogin: () => void;
  onBrowseAsGuest: () => void;
  onOpenDemoMode: () => void;
  onOpenDoor: (door: DoorType) => void;
  onShowAllOpportunities: () => void;
  onDiscoverValue: () => void;
  onAskNasih: () => void;
  onNavigate: (tab: BottomNavTab) => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ lang, onToggleLang, onUserLogin, onBrowseAsGuest, onOpenDemoMode, onOpenDoor, onShowAllOpportunities, onDiscoverValue, onAskNasih, onNavigate }) => {
  const isAr = lang === 'ar';
  const Arrow = isAr ? ArrowLeft : ArrowRight;
  const cards = [
    { id: 'have', ar: 'عندي', en: 'I Have', hintAr: 'سلعة، خدمة، مهارة أو وقت', hintEn: 'Item, service, skill or time', Icon: Package, accent: 'text-[#F5D061] border-[#D4AF37]/40 bg-[#D4AF37]/10', action: () => onOpenDoor('have') },
    { id: 'need', ar: 'محتاج', en: 'I Need', hintAr: 'اكتب أي احتياج مشروع', hintEn: 'Describe any lawful need', Icon: Search, accent: 'text-cyan-300 border-cyan-400/40 bg-cyan-400/10', action: () => onOpenDoor('need') },
    { id: 'both', ar: 'عندي ومحتاج', en: 'Have & Need', hintAr: 'اربط اللي عندك باللي ناقصك', hintEn: 'Connect what you have and need', Icon: Repeat, accent: 'text-emerald-300 border-emerald-400/40 bg-emerald-400/10', action: () => onOpenDoor('both') },
    { id: 'all', ar: 'جميع الفرص', en: 'All Opportunities', hintAr: 'تصفّح كل المتاح', hintEn: 'Browse everything available', Icon: LayoutGrid, accent: 'text-[#F5D061] border-[#D4AF37]/40 bg-[#D4AF37]/10', action: onShowAllOpportunities },
  ];
  return (
    <div data-welcome-screen="true" dir={isAr ? 'rtl' : 'ltr'} className="min-h-dvh bg-[#031421] text-white overflow-x-hidden pb-24">
      <header className="border-b border-white/10 bg-[#031421]">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <img src="/assets/aistudio/hagati-royal-gold-v4_4f880003.png" alt="حاجاتي ومحتاجاتي — Hagati & Mehtagati" className="h-11 sm:h-14 w-auto max-w-[52%] object-contain" referrerPolicy="no-referrer" />
          <button type="button" data-lang-toggle="true" onClick={onToggleLang} aria-label={isAr ? 'تبديل اللغة إلى الإنجليزية' : 'Switch language to Arabic'} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-500/60 bg-[#091E30] px-3.5 py-2 text-sm sm:text-base font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
            <Globe className="h-5 w-5 text-cyan-400" /><span>{isAr ? 'English' : 'العربية'}</span>
          </button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl px-4 pt-5 sm:px-6 sm:pt-8">
        <h1 className="text-center text-[clamp(1.55rem,5.8vw,2.7rem)] leading-snug font-extrabold text-[#F5C83D]">{isAr ? 'نفع واستنفع: الناس للناس' : 'Give and benefit: people for people'}</h1>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button type="button" data-welcome-guest="true" onClick={onBrowseAsGuest} className="flex min-h-[52px] items-center justify-center gap-3 rounded-2xl border-2 border-cyan-400 bg-[#051A2A] px-3 py-2.5 text-lg font-bold text-cyan-300 hover:bg-cyan-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061]"><Eye className="h-7 w-7" /><span>{isAr ? 'زائر' : 'Visitor'}</span></button>
          <button type="button" data-welcome-login="true" onClick={onUserLogin} className="flex min-h-[52px] items-center justify-center gap-3 rounded-2xl border-2 border-cyan-400 bg-[#051A2A] px-3 py-2.5 text-lg font-bold text-white hover:bg-cyan-400/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061]"><UserRound className="h-7 w-7 text-cyan-400" /><span>{isAr ? 'مستخدم' : 'User'}</span></button>
        </div>
        <p className="mt-4 text-center text-lg sm:text-2xl font-medium text-slate-200">{isAr ? 'خطوة بسيطة وهتوصل' : 'One simple step to get there'}</p>
        <section aria-label={isAr ? 'ابدأ مباشرة' : 'Start directly'} className="mt-4 grid grid-cols-2 gap-3">
          {cards.map(({ id, ar, en, hintAr, hintEn, Icon, accent, action }) => <button key={id} type="button" data-welcome-action={id} onClick={action} className="flex min-h-[104px] flex-col justify-between rounded-2xl border border-slate-600/65 bg-[#071C2C] p-3 text-start hover:border-cyan-400/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061] sm:min-h-[130px] sm:p-4">
            <div className="flex w-full items-start justify-between gap-2"><span className={`flex h-9 w-9 items-center justify-center rounded-xl border ${accent}`}><Icon className="h-5 w-5" /></span><Arrow className="h-4 w-4 text-slate-500" /></div>
            <div className="mt-1"><h2 className="text-lg sm:text-2xl font-bold">{isAr ? ar : en}</h2><p className="mt-0.5 text-xs sm:text-sm leading-relaxed text-slate-300">{isAr ? hintAr : hintEn}</p></div>
          </button>)}
        </section>
        <button type="button" data-welcome-discover-value="true" onClick={onDiscoverValue} className="mt-4 flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl border border-[#D4AF37] bg-[#081E30] px-3 py-2.5 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061]"><span className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/60 bg-[#D4AF37]/10"><Scale className="h-6 w-6 text-[#F5C83D]" /></span><span className="text-lg sm:text-2xl font-bold">{isAr ? 'اكتشف القيمة' : 'Discover Value'}</span></span><Arrow className="h-6 w-6 shrink-0 text-[#F5C83D]" /></button>
        <button type="button" data-welcome-nasih="true" onClick={onAskNasih} className="relative mt-7 flex min-h-[60px] w-full items-center rounded-full border border-cyan-400 bg-[#061D2D] py-3 ps-4 pe-[72px] text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5D061] sm:min-h-[72px] sm:pe-24">
          <span className="text-base sm:text-2xl leading-relaxed font-medium text-slate-100">{isAr ? 'استشر ناصح مستشارك للوصول' : 'Ask Nasih, your guide to get there'}</span>
          <span className="absolute end-0 flex h-[72px] w-[72px] items-center justify-center overflow-hidden rounded-full border-2 border-[#E9BD32] bg-[#020D16] shadow-[0_0_18px_rgba(212,175,55,0.15)] sm:h-[88px] sm:w-[88px]"><img src="/assets/aistudio/nasih-logo_a233c6f5.png" alt={isAr ? 'ناصح' : 'Nasih'} className="h-full w-full object-cover" referrerPolicy="no-referrer" /></span>
        </button>
        <div className="mt-5 text-center"><button type="button" data-welcome-demo-btn="true" onClick={onOpenDemoMode} className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-[#F5D061]"><FlaskConical className="h-3 w-3" />{isAr ? 'نسخة العرض التجريبية' : 'Prototype demonstration'}</button></div>
      </main>
      <BottomNavBar lang={lang} activeTab="home" isDarkTheme onSelectTab={onNavigate} />
    </div>
  );
};
