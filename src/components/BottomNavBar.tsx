import React from 'react';
import { Home, LayoutGrid, MapPin, Users, Wallet } from 'lucide-react';
import type { Lang } from '../types.ts';

export type BottomNavTab = 'home' | 'discover' | 'circles' | 'map' | 'nebu';

interface BottomNavBarProps {
  lang: Lang;
  activeTab: BottomNavTab | 'paths';
  isDarkTheme: boolean;
  onSelectTab: (tab: BottomNavTab) => void;
}

const NAV_ITEMS: Array<{
  id: BottomNavTab;
  ar: string;
  en: string;
  icon: typeof Home;
}> = [
  { id: 'home', ar: 'الرئيسية', en: 'Home', icon: Home },
  { id: 'discover', ar: 'الفرص', en: 'Opportunities', icon: LayoutGrid },
  { id: 'circles', ar: 'الدوائر', en: 'Circles', icon: Users },
  { id: 'map', ar: 'الخريطة', en: 'Map', icon: MapPin },
  { id: 'nebu', ar: 'نبو', en: 'Nebu', icon: Wallet },
];

export const BottomNavBar: React.FC<BottomNavBarProps> = ({
  lang,
  activeTab,
  isDarkTheme,
  onSelectTab,
}) => {
  return (
    <nav
      aria-label={lang === 'ar' ? 'التنقل السفلي' : 'Bottom Navigation'}
      className={`fixed bottom-0 inset-x-0 z-40 h-16 border-t backdrop-blur-md transition-colors ${
        isDarkTheme
          ? 'bg-[#071121]/95 border-white/10'
          : 'bg-white/95 border-slate-200 shadow-[0_-4px_20px_-8px_rgba(15,23,42,0.12)]'
      }`}
    >
      <div className="mx-auto grid h-full max-w-3xl grid-cols-5 items-stretch px-1 sm:px-4">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-bottom-nav={item.id}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
              className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D4AF37] ${
                isDarkTheme
                  ? isActive
                    ? 'text-[#F5D061]'
                    : 'text-slate-400 hover:text-slate-200'
                  : isActive
                    ? 'text-[#0B1528]'
                    : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-0.5 w-7 rounded-full bg-[#D4AF37]"
                />
              )}
              <Icon className="h-[19px] w-[19px] shrink-0" />
              <span
                className={`max-w-full truncate text-[10px] sm:text-xs leading-tight ${
                  isActive ? 'font-bold' : 'font-medium'
                }`}
              >
                {lang === 'ar' ? item.ar : item.en}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
