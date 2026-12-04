import type { DoorType } from '../types.ts';
export type NavTab = 'home' | 'discover' | 'discover_value' | 'circles' | 'map' | 'paths' | 'nebu';
export interface AppRoute { tab: NavTab; doorPage: DoorType | null; listingId: string | null; welcome: boolean; }
export function parseAppHash(hash: string): AppRoute {
  const value = hash.replace(/^#\/?/, '');
  const route: AppRoute = { tab: 'home', doorPage: null, listingId: null, welcome: !value || value === 'welcome' };
  if (value.startsWith('listing/')) {
    try { route.listingId = decodeURIComponent(value.slice(8)); } catch { /* malformed URL */ }
    if (!route.listingId || !/^[a-zA-Z0-9_-]{1,128}$/.test(route.listingId)) route.listingId = null;
    route.tab = 'discover'; return route;
  }
  if (/^door-(have|need|both)$/.test(value)) { route.tab = 'discover'; route.doorPage = value.slice(5) as DoorType; return route; }
  const aliases: Record<string, NavTab> = { home: 'home', discover: 'discover', circles: 'circles', map: 'map', paths: 'paths', nebu: 'nebu', wallet: 'nebu', 'discover-value': 'discover_value', value: 'discover_value' };
  route.tab = aliases[value] || 'home';
  return route;
}
