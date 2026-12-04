import React from 'react';
import { Globe } from 'lucide-react';
import type { BottomNavTab } from './BottomNavBar';
import type { DoorType, Lang } from '../types';
import { FamilyTopBar } from '../vistara-ui/FamilyBrand';
import { FamilyHomeHero } from '../vistara-ui/FamilyHomeHero';
import { HAGATI_BRAND } from '../vistara-ui/products';
interface WelcomeScreenProps {
  lang: Lang; onToggleLang: () => void; onUserLogin: () => void;
  onBrowseAsGuest: () => void; onOpenDemoMode: () => void;
  onOpenDoor: (door: DoorType) => void; onShowAllOpportunities: () => void;
  onDiscoverValue: () => void; onAskNasih: () => void;
  onNavigate: (tab: BottomNavTab) => void;
  isDark: boolean; onToggleTheme: () => void;
}
export const WelcomeScreen: React.FC<WelcomeScreenProps> = (p) => {
  const ar=p.lang==='ar';
  const brand=ar?HAGATI_BRAND:{...HAGATI_BRAND,name:'Hagati & Mehtagati',tagline:'Give and benefit',description:''};
  return <div data-welcome-screen="true" className="vistara-page" dir={ar?'rtl':'ltr'}>
    <FamilyTopBar hideNavigation brand={brand} role="home" isDark={p.isDark} onToggleTheme={p.onToggleTheme}
      onSelectRole={id=>p.onNavigate(id as BottomNavTab)}
      navItems={[{id:'home',label:ar?'الرئيسية':'Home'},{id:'discover',label:ar?'الفرص':'Opportunities'},{id:'circles',label:ar?'الدوائر':'Circles'},{id:'map',label:ar?'الخريطة':'Map'},{id:'nebu',label:ar?'نبو':'Nebu'}]}
      lang={p.lang} actions={<button type="button" data-lang-toggle="true" onClick={p.onToggleLang} aria-label={ar?'تبديل اللغة إلى الإنجليزية':'Switch language to Arabic'} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 dark:border-[#4FC3F7]/40 bg-slate-100 dark:bg-[#071B3E] px-3 text-xs font-bold text-[#0B2A5E] dark:text-[#FFF3A0]"><Globe size={16}/><span>{ar?'EN':'AR'}</span></button>}/>
    <div data-demo-notice className="text-center text-[11px] px-4 py-2 text-amber-800 dark:text-amber-200">{ar?'نسخة تجريبية، البيانات والأشخاص افتراضيون، دون مدفوعات حقيقية.':'Demo build: data and people are fictional; no real payments.'}</div>
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
      <FamilyHomeHero brand={brand} lang={p.lang} onVisitor={p.onBrowseAsGuest} onUser={p.onUserLogin} onAskNasih={p.onAskNasih}
        visitorDescription={ar?'استكشف الفرص والقيمة المتاحة بدون تسجيل':'Explore opportunities and value without signing in'}
        userDescription={ar?'ادخل لحسابك لمراجعة طلباتك وعروضك':'Sign in to review your requests and offers'}/>
    </main>
  </div>;
};
