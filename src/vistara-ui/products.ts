import type { ProductBrand } from './FamilyBrand';
export const WABOTI_BRAND: ProductBrand = {
  id: 'waboti', name: 'وبوتي', latin: 'Waboti', fallback: 'W',
  logo: '/assets/identity/waboti-logo.png', contain: true,
  tagline: 'وصل بذكاء',
  description: 'شبكة التوصيل السريع في 6 أكتوبر والجيزة · دريم لاند · الفردوس · حدائق أكتوبر · هضبة الأهرام',
};
export const HAGATI_BRAND: ProductBrand = {
  id: 'hagati', name: 'حاجاتي ومحتاجاتي', latin: 'Hagati & Mehtagati', fallback: 'H', contain: true,
  logo: '/assets/identity/hagati-logo.png',
  tagline: 'نفع واستنفع', hideHeroName: true,
  description: '',
};
export const SBAW_BRAND: ProductBrand = {
  id: 'sbaw', name: 'سباو', latin: 'SBAW', fallback: 'S', contain: true,
  logo: '/assets/identity/sbaw-logo.png', tagline: 'تعليم بذكاء',
  description: 'اكتشف القيمة، اخلق الفرصة، وابحث عن بدائل تعليمية في محافظة الجيزة.',
};
