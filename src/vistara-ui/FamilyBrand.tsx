// Derived from WABOTI 1688581; its visual design is the owner-selected family reference.
import { useState, type ReactNode } from 'react';
import { Moon, Sun } from 'lucide-react';
export interface ProductBrand {
  id: string;
  name: string;
  latin: string;
  logo: string;
  tagline: string;
  description: string;
  fallback: string;
  contain?: boolean;
  stackedTagline?: boolean;
  hideHeroName?: boolean;
  afterTagline?: string;
}
export interface FamilyNavItem { id: string; label: string }


interface FamilyLogoProps {
  brand: ProductBrand;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export function FamilyLogo({ brand, size = 'md', className = '' }: FamilyLogoProps) {
  const [failed, setFailed] = useState(false);

  const dims: Record<NonNullable<FamilyLogoProps['size']>, string> = {
    sm: 'w-9 h-9 rounded-xl',
    md: 'w-12 h-12 rounded-2xl',
    lg: 'w-20 h-20 rounded-2xl',
    xl: 'w-28 h-28 rounded-3xl'
  };

  if (failed) {
    return (
      <div
        className={`${dims[size]} bg-[#0B2A5E] border border-[#FFF3A0]/60 flex items-center justify-center text-[#FFF3A0] font-display font-bold shrink-0 ${className}`}
      >
        {brand.fallback}
      </div>
    );
  }

  return (
    <img
      src={brand.logo}
      alt={`شعار ${brand.name} ${brand.latin}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dims[size]} ${brand.contain ? 'object-contain' : 'object-cover'} border border-[#FFF3A0]/45 shadow-[0_0_16px_-3px_rgba(79,195,247,0.45)] shrink-0 ${className}`}
    />
  );
}

interface SplashScreenProps {
  brand: ProductBrand;
  onDismiss: () => void;
}

export function FamilySplash({ brand, onDismiss }: SplashScreenProps) {
  return (
    <div
      onClick={onDismiss}
      className="fixed inset-0 z-50 bg-[#071B3E] flex flex-col items-center justify-center p-6 text-center cursor-pointer"
      dir="rtl"
    >
      <div className="relative flex flex-col items-center">
        <div className="p-2 rounded-[2rem] border border-[#FFF3A0]/50 waboti-glow-yellow bg-[#0B2A5E]">
          <FamilyLogo brand={brand} size="xl" className="w-36 h-36 rounded-3xl border-0 shadow-none" />
        </div>
        <h1 className="font-display text-3xl font-extrabold text-[#FFF3A0] mt-6 tracking-tight">
          {brand.name} · {brand.latin}
        </h1>
        <p className="text-sm font-medium text-[#4FC3F7] mt-1.5">{brand.tagline}</p>
        <p className="text-xs text-slate-300 mt-4">{brand.description}</p>
        <button
          type="button"
          onClick={onDismiss}
          className="mt-7 px-6 py-2.5 text-xs font-bold text-[#071B3E] bg-[#4FC3F7] rounded-xl hover:bg-[#3FA9E0] transition-colors waboti-glow-cyan cursor-pointer"
        >
          ابدأ الآن
        </button>
      </div>
    </div>
  );
}

interface TopBarProps {
  brand: ProductBrand;
  role: string;
  navItems: FamilyNavItem[];
  onSelectRole: (role: string) => void;
  isDark: boolean;
  onToggleTheme?: () => void;
  actions?: ReactNode;
  lang?: 'ar' | 'en';
  hideNavigation?: boolean;
}

export function FamilyTopBar({ brand, role, navItems, onSelectRole, isDark, onToggleTheme, actions, lang = 'ar', hideNavigation = false }: TopBarProps) {
  return (
    <header data-vistara-header="waboti-v1" className="sticky top-0 z-40 bg-white/95 dark:bg-[#0B2A5E]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#3FA9E0]/25">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Single-line Brand Title + Logo */}
        <button
          type="button"
          onClick={() => onSelectRole('home')}
          data-brand-home="true" className="flex min-w-0 items-center gap-2.5 cursor-pointer text-start"
        >
          <FamilyLogo brand={brand} size="sm" />
          <span className="font-display text-base sm:text-lg font-extrabold text-[#0B2A5E] dark:text-[#FFF3A0]">
            {brand.name}
          </span>
        </button>

        {/* Zone 2: Concise Single-Line Role Switcher Links */}
        {!hideNavigation && <nav aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Primary navigation'} className="hidden lg:flex items-center gap-6 text-sm font-semibold">
          {navItems.map((item) => {
            const active = role === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={role === item.id ? 'page' : undefined}
                onClick={() => onSelectRole(item.id)}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#3FA9E0] dark:border-[#FFF3A0] text-[#0B2A5E] dark:text-[#FFF3A0]'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-[#0B2A5E] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>}

        {/* Zone 3: Single Action (Light / Dark Mode Switch) */}
        <div className="flex items-center gap-2 shrink-0">
          {actions}
          {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={lang === 'ar' ? (isDark ? 'تفعيل الوضع الفاتح' : 'تفعيل الوضع الليلي') : (isDark ? 'Use light mode' : 'Use dark mode')}
            className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] text-xs font-bold rounded-xl border border-slate-200 dark:border-[#4FC3F7]/40 bg-slate-100 dark:bg-[#071B3E] text-[#0B2A5E] dark:text-[#FFF3A0] hover:border-[#3FA9E0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span className="hidden sm:inline">{lang === 'ar' ? (isDark ? 'الوضع الفاتح' : 'الوضع الداكن') : (isDark ? 'Light mode' : 'Dark mode')}</span>
          </button>
          )}
        </div>
      </div>

      {/* Mobile Compact Role Bar (stays well under 15% viewport height) */}
      {!hideNavigation && <div style={{gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))`}} className="lg:hidden border-t border-slate-200 dark:border-[#3FA9E0]/20 px-2 py-1.5 grid gap-1 bg-white dark:bg-[#09224E]">
        {navItems.map((item) => {
          const active = role === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={role === item.id ? 'page' : undefined}
                onClick={() => onSelectRole(item.id)}
              className={`py-2 px-1 text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap truncate cursor-pointer ${
                active
                  ? 'bg-[#3FA9E0] text-[#071B3E]'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#10346E]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>}
    </header>
  );
}
