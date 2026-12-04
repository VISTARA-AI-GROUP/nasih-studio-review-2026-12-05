import type { ReactNode } from 'react';
import { Compass, User } from 'lucide-react';
import { FamilyLogo, type ProductBrand } from './FamilyBrand';
import { NasihInvitation } from './NasihInvitation';

interface Props {
  brand: ProductBrand;
  lang?: 'ar' | 'en';
  entryMode?: 'visitor' | 'user' | null;
  onVisitor: () => void;
  onUser: () => void;
  onAskNasih: () => void;
  visitorDescription: string;
  userDescription: string;
  children?: ReactNode;
}
export function FamilyHomeHero({brand, lang='ar', entryMode=null, onVisitor, onUser, onAskNasih, visitorDescription, userDescription, children}: Props) {
  const ar=lang==='ar';
  return <section data-vistara-hero="waboti-v1" className="rounded-3xl border border-slate-200 dark:border-[#3FA9E0]/35 bg-white dark:bg-[#0B2A5E] p-6 sm:p-10 waboti-glow-cyan">
    <div className="max-w-3xl mx-auto text-center space-y-6">
      <div className="flex flex-col items-center">
        <div className="p-2.5 rounded-[2rem] bg-[#071B3E] border border-[#FFF3A0]/60 waboti-glow-yellow inline-flex items-center justify-center">
          <FamilyLogo brand={brand} size="xl" className="w-36 h-36 sm:w-44 sm:h-44 rounded-3xl border-0 shadow-none"/>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#0B2A5E] dark:text-white mt-5 text-balance">
          {!brand.hideHeroName && <>{brand.name} </>}<span className={`text-[#3FA9E0] dark:text-[#FFF3A0] ${brand.stackedTagline?'block mt-2':''}`}>{brand.stackedTagline||brand.hideHeroName?'':'· '}{brand.tagline}</span>
        </h1>
        {brand.afterTagline && <p data-brand-subtagline="true" className="mt-3 text-base font-bold text-[#3FA9E0] dark:text-[#4FC3F7]">{brand.afterTagline}</p>}
        {brand.description && <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5">{brand.description}</p>}
      </div>
      <div className="vistara-entry-grid">
        <button type="button" data-welcome-guest="true" className="vistara-entry-choice" data-selected={entryMode==='visitor'} onClick={onVisitor} title={visitorDescription}>
          <Compass size={28}/><span>{ar?'زائر':'Visitor'}</span>
        </button>
        <button type="button" data-welcome-login="true" className="vistara-entry-choice vistara-entry-user" data-selected={entryMode==='user'} onClick={onUser} title={userDescription}>
          <User size={28}/><span>{ar?'مستخدم':'User'}</span>
        </button>
      </div>
      <div className="vistara-nasih-entry"><NasihInvitation lang={lang} onClick={onAskNasih}/></div>
      {children}
    </div>
  </section>;
}
