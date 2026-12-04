import { useDialog } from './utils/useDialog.ts';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { clearNasihRecovery } from './utils/nasihRecovery.ts';
import { getListingPublicationKey } from './utils/listingPublication.ts';
import { hasCoordinates } from './utils/geography.ts';
import { geolocationErrorMessage, LOCATION_REQUEST_OPTIONS } from './utils/geolocation.ts';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Cpu,
  Eye,
  FlaskConical,
  Globe,
  Layers,
  Loader2,
  LocateFixed,
  LogIn,
  MapPin,
  MessageCircle,
  Navigation,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Truck,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type {
  AccessTier,
  DiscoverValueReturnContext,
  DoorType,
  EngineRun,
  EngineUpdateNotice,
  ExecutionMode,
  GuestPrivateDraft,
  Lang,
  ListingItem,
  NasihDraft,
  NasihGroundingSource,
  PlatformSnapshot,
  PrivateSearchContext,
  PublishListingResult,
  SelectedValuationTransfer,
  ServerAccountSession,
  TrackType,
  UserRole,
  ValuationListingSummary,
  ValuationRecord,
} from './types.ts';
import { OpportunityMap } from './components/OpportunityMap.tsx';
import { CirclesView } from './components/CirclesView.tsx';
import { NebuWalletView } from './components/NebuWalletView.tsx';
import { PathsAndLogisticsView } from './components/PathsAndLogisticsView.tsx';
import { NasihFloatingWidget } from './components/NasihFloatingWidget.tsx';
import { PostListingModal } from './components/PostListingModal.tsx';
import { DoorWorkspaceView } from './components/DoorWorkspaceView.tsx';
import { NebuTransferDrawer } from './components/NebuTransferDrawer.tsx';
import { HomeStartView } from './components/HomeStartView.tsx';
import { BottomNavBar, type BottomNavTab } from './components/BottomNavBar.tsx';
import { EngineRunPanel } from './components/EngineRunPanel.tsx';
import { DiscoverValueView } from './components/DiscoverValueView.tsx';
import { ValuationResultCard } from './components/ValuationResultCard.tsx';
import { WelcomeScreen } from './components/WelcomeScreen.tsx';
import { AuthConsentModal } from './components/AuthConsentModal.tsx';
import { DemoControlPanel, type DemoAccessState } from './components/DemoControlPanel.tsx';
import {
  ACCOUNT_ROLE_META,
  VERIFICATION_STATE_META,
  getEffectivePermissions,
  getRestrictionGuidance,
  type RestrictedActionKind,
} from '../shared/accessControl.ts';
import { safeApiFetch, setApiSessionToken } from './utils/apiClient.ts';
import { parseAppHash } from './utils/navigation.ts';
import { ViewErrorBoundary } from './components/ViewErrorBoundary.tsx';
import { useCapabilities } from './utils/useCapabilities.ts';

type NavTab = 'home' | 'discover' | 'discover_value' | 'circles' | 'map' | 'paths' | 'nebu';

function computeDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusKm * c;
}

function formatDistanceLabel(km: number, lang: Lang): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) {
    const meters = Math.max(50, Math.round((km * 1000) / 50) * 50);
    return lang === 'ar' ? `${meters.toLocaleString()} م` : `${meters.toLocaleString()} m`;
  }
  if (km < 10) {
    return lang === 'ar' ? `${km.toFixed(1)} كم` : `${km.toFixed(1)} km`;
  }
  return lang === 'ar'
    ? `${Math.round(km).toLocaleString()} كم`
    : `${Math.round(km).toLocaleString()} km`;
}

const GUEST_DRAFTS_STORAGE_KEY = 'hm_guest_private_drafts_v1';

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    try { return window.localStorage.getItem('hmm_language') === 'en' ? 'en' : 'ar'; }
    catch { return 'ar'; }
  });
  useEffect(() => {
    try { window.localStorage.setItem('hmm_language', lang); } catch { /* optional preference storage */ }
  }, [lang]);
  const [isDark, setIsDark] = useState(() => {
    try { return localStorage.getItem('hmm_theme') !== 'light'; } catch { return true; }
  });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try { localStorage.setItem('hmm_theme', isDark ? 'dark' : 'light'); } catch { /* optional preference */ }
  }, [isDark]);
  const capabilities = useCapabilities();
  const [route, setRoute] = useState(() => parseAppHash(window.location.hash));
  const [showWelcome, setShowWelcome] = useState(route.welcome);
  const [activeTab, setActiveTab] = useState<NavTab>(route.tab);
  const [role, setRole] = useState<UserRole>('individual');
  const [accessTier, setAccessTier] = useState<AccessTier>('guest');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalFocus, setAuthModalFocus] = useState<'register' | 'verify_phone' | 'submit_kyc'>('register');
  const [demoPanelOpen, setDemoPanelOpen] = useState(false);
  const [guestDrafts, setGuestDrafts] = useState<GuestPrivateDraft[]>(() => {
    try {
      const raw = window.localStorage.getItem(GUEST_DRAFTS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [snapshot, setSnapshot] = useState<PlatformSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Discover filters + Dedicated Door Workspace ('have' | 'need' | 'both')
  const [doorFilter, setDoorFilter] = useState<'all' | DoorType>('all');
  const [activeDoorPage, setActiveDoorPage] = useState<DoorType | null>(route.doorPage);
  const [trackFilter, setTrackFilter] = useState<'all' | TrackType>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Map focus + Modals + Floating Nasih
  const [focusedMapLocation, setFocusedMapLocation] = useState<{
    lat: number;
    lng: number;
    label?: string;
    autoRoute?: boolean;
    isExternalBusiness?: boolean;
    address?: string;
    provider?: string;
    placeId?: string;
    phone?: string;
    uri?: string;
  } | null>(null);
  const [nasihOpen, setNasihOpen] = useState(false);
  const [pendingNasihPrompt, setPendingNasihPrompt] = useState<string | null>(null);
  const [postModalOpen, setPostModalOpen] = useState(false);
  const [quickViewItem, setQuickViewItemState] = useState<ListingItem | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [transferDrawerOpen, setTransferDrawerOpen] = useState(false);

  // Server-authoritative Account Session & AI Opportunity & Circle Engine state
  const [currentSession, setCurrentSession] = useState<ServerAccountSession | null>(null);
  const [engineRuns, setEngineRuns] = useState<EngineRun[]>([]);
  const [engineUpdates, setEngineUpdates] = useState<EngineUpdateNotice[]>([]);
  const [engineUnreadCount, setEngineUnreadCount] = useState(0);
  const [activatingSearchEngine, setActivatingSearchEngine] = useState(false);
  const [activeDiscoverSearchRunId, setActiveDiscoverSearchRunId] = useState<string | null>(null);
  const [busyEngineRunId, setBusyEngineRunId] = useState<string | null>(null);
  const [activatingCardListingId, setActivatingCardListingId] = useState<string | null>(null);
  const [updatesPanelOpen, setUpdatesPanelOpen] = useState(false);

  // Discover Value («اكتشف القيمة») standalone context, handoff, batch listing summaries, & Quick View comparison
  const [discoverValueReturnCtx, setDiscoverValueReturnCtx] =
    useState<DiscoverValueReturnContext | null>(null);
  const [pendingValuationTransfer, setPendingValuationTransfer] =
    useState<SelectedValuationTransfer | null>(null);
  const [listingValuationSummaries, setListingValuationSummaries] = useState<
    Record<string, ValuationListingSummary[]>
  >({});
  const [quickViewValuation, setQuickViewValuation] = useState<ValuationRecord | null>(null);
  const [quickViewValuationLoading, setQuickViewValuationLoading] = useState(false);

  // User Geolocation coordinates for listing card distance indicator
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [geoStatus, setGeoStatus] = useState<
    'idle' | 'locating' | 'granted' | 'denied' | 'failed' | 'unsupported'
  >('idle');

  // Sync browser Back/Forward history with SPA view state (so Back from Discover Value / Doors works naturally)
  const pushNavHistory = useCallback((tab: NavTab, doorPage: DoorType | null, listingId?: string) => {
    try {
      const state = { tab, doorPage };
      const hash = listingId ? `#listing/${encodeURIComponent(listingId)}` :
        tab === 'discover_value'
          ? '#discover-value'
          : tab === 'discover' && doorPage
            ? `#door-${doorPage}`
            : `#${tab}`;
      window.history.pushState(state, '', hash);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch {
      // ignore if restricted by iframe sandbox
    }
  }, []);

  const setQuickViewItem = (item: ListingItem | null) => {
    setQuickViewItemState(item);
    if (item) pushNavHistory('discover', null, item.id);
    else if (window.location.hash.startsWith('#listing/')) pushNavHistory('discover', null);
  };

  useEffect(() => {
    const onPopState = () => {
      const next = parseAppHash(window.location.hash);
      setRoute(next); setShowWelcome(next.welcome); setActiveTab(next.tab); setActiveDoorPage(next.doorPage);
      setPostModalOpen(false); setAuthModalOpen(false); setDemoPanelOpen(false); setTransferDrawerOpen(false); setUpdatesPanelOpen(false);
      if (!next.listingId) setQuickViewItemState(null);
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onPopState);
    return () => { window.removeEventListener('popstate', onPopState); window.removeEventListener('hashchange', onPopState); };
  }, []);

  useEffect(() => {
    setRouteError(null);
    if (!route.listingId || loading) return;
    const found = snapshot?.listings.find(item => item.id === route.listingId);
    if (found) { setQuickViewItemState(found); return; }
    const controller = new AbortController();
    void safeApiFetch<{ listing: ListingItem }>(`/api/listings/${encodeURIComponent(route.listingId)}`, { signal: controller.signal }, lang).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok && result.data?.listing) setQuickViewItemState(result.data.listing);
      else setRouteError(lang === 'ar' ? 'الإعلان غير موجود أو غير متاح لهذه الجلسة.' : 'This listing was not found or is unavailable to this session.');
    });
    return () => controller.abort();
  }, [route.listingId, snapshot?.listings, loading, lang]);

  // Batch-load saved public valuation summaries ONCE per listing set (ZERO external searches on list load!)
  useEffect(() => {
    const ids = snapshot?.listings?.map((l) => l.id) ?? [];
    if (ids.length === 0) return;
    let cancelled = false;
    void (async () => {
      const res = await safeApiFetch<{ summaries?: Record<string, ValuationListingSummary[]> }>(
        `/api/valuation/summaries?listingIds=${encodeURIComponent(ids.slice(0, 60).join(','))}`,
        undefined,
        lang
      );
      if (!cancelled && res.ok && res.data?.summaries) {
        setListingValuationSummaries(res.data.summaries);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [snapshot?.listings, lang]);

  // Reset or load saved valuation when opening Quick View (no automatic external search!)
  useEffect(() => {
    if (!quickViewItem) {
      setQuickViewValuation(null);
      setQuickViewValuationLoading(false);
      return;
    }
    const existingSummaries = listingValuationSummaries[quickViewItem.id];
    const savedValId =
      existingSummaries?.[0]?.valuationId ||
      quickViewItem.valuationId ||
      quickViewItem.offeringValuationId ||
      quickViewItem.neededValuationId;
    if (!savedValId) {
      setQuickViewValuation(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const res = await safeApiFetch<{ valuation?: ValuationRecord }>(
        `/api/valuation/${encodeURIComponent(savedValId)}`,
        undefined,
        lang
      );
      if (!cancelled && res.ok && res.data?.valuation) {
        setQuickViewValuation(res.data.valuation);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [quickViewItem, listingValuationSummaries, lang]);

  useDialog(Boolean(quickViewItem), () => setQuickViewItem(null), false);

  // Sync HTML dir & lang attributes on language switch
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  // Listen for Google Maps Platform Demo Quota Exceeded event (Tier 1 & 2 defense)
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4200);
  }, []);

  const permissions = useMemo(() => getEffectivePermissions(currentSession), [currentSession]);

  useEffect(() => {
    try {
      window.localStorage.setItem(GUEST_DRAFTS_STORAGE_KEY, JSON.stringify(guestDrafts));
    } catch {
      // ignore storage quota errors
    }
  }, [guestDrafts]);

  const handleSaveGuestDraft = useCallback(
    (draft: Omit<GuestPrivateDraft, 'id' | 'createdAt' | 'isTemporaryGuestDraft'>) => {
      const entry: GuestPrivateDraft = {
        ...draft,
        id: `gd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        isTemporaryGuestDraft: true,
      };
      setGuestDrafts((prev) => [entry, ...prev].slice(0, 20));
      setToast(
        lang === 'ar'
          ? 'تم حفظ المسودة الخاصة المؤقتة محلياً على جهازك فقط (خارج الإعلانات والمطابقة والدوائر).'
          : 'Saved temporary private draft locally only (outside active listings, matching, and circles).'
      );
      window.setTimeout(() => setToast(null), 4200);
    },
    [lang]
  );

  const handleRemoveGuestDraft = useCallback((id: string) => {
    setGuestDrafts((prev) => prev.filter((d) => d.id !== id));
  }, []);

  const refreshEngineState = useCallback(async () => {
    if (!permissions.canSaveAccountActivity) {
      setEngineRuns([]);
      setEngineUpdates([]);
      setEngineUnreadCount(0);
      return;
    }
    const res = await safeApiFetch<{
      runs?: EngineRun[];
      updates?: EngineUpdateNotice[];
      unreadCount?: number;
    }>('/api/engine/runs', undefined, lang);
    if (res.ok && res.data) {
      if (Array.isArray(res.data.runs)) setEngineRuns(res.data.runs);
      if (Array.isArray(res.data.updates)) setEngineUpdates(res.data.updates);
      if (typeof res.data.unreadCount === 'number') setEngineUnreadCount(res.data.unreadCount);
    }
  }, [lang, permissions.canSaveAccountActivity]);

  // Load server-authoritative session, scoped platform snapshot, and active engine runs (if authenticated Level 2+)
  const loadPlatformData = useCallback(
    async (notifyOnError = false) => {
      setLoading(true);
      setLoadError(null);
      try {
        const sessionRes = await safeApiFetch<{
          authenticated?: boolean;
          session?: ServerAccountSession | null;
          token?: string;
        }>('/api/session', undefined, lang);

        let activeSess: ServerAccountSession | null = null;
        if (sessionRes.ok && sessionRes.data?.session && sessionRes.data.session.accessTier !== 'guest') {
          activeSess = sessionRes.data.session;
          setCurrentSession(activeSess);
          setRole(activeSess.role);
          setAccessTier(getEffectivePermissions(activeSess).effectiveTier);
          if (sessionRes.data.token) {
            setApiSessionToken(sessionRes.data.token);
          }
          // Returning authenticated users retain their session and skip the initial guest gate
          setShowWelcome(false);
        } else {
          setCurrentSession(null);
          setRole('individual');
          setAccessTier('guest');
          setApiSessionToken(null);
        }

        const activePerms = getEffectivePermissions(activeSess);
        const [dataRes, engineRes] = await Promise.all([
          safeApiFetch<PlatformSnapshot & Record<string, unknown>>('/api/data', undefined, lang),
          activePerms.canSaveAccountActivity
            ? safeApiFetch<{
                runs?: EngineRun[];
                updates?: EngineUpdateNotice[];
                unreadCount?: number;
              }>('/api/engine/runs', undefined, lang)
            : Promise.resolve(null),
        ]);

        if (!dataRes.ok || !dataRes.data || !Array.isArray(dataRes.data.listings)) {
          const message =
            dataRes.error ||
            (lang === 'ar'
              ? 'تعذر تحميل الفرص والبيانات من الخادم حالياً.'
              : 'Failed to load opportunities and data from the server right now.');
          setLoadError(message);
          if (notifyOnError) {
            showToast(message);
          }
          return;
        }
        setSnapshot(dataRes.data);
        if (engineRes && engineRes.ok && engineRes.data) {
          if (Array.isArray(engineRes.data.runs)) setEngineRuns(engineRes.data.runs);
          if (Array.isArray(engineRes.data.updates)) setEngineUpdates(engineRes.data.updates);
          if (typeof engineRes.data.unreadCount === 'number') {
            setEngineUnreadCount(engineRes.data.unreadCount);
          }
        } else {
          setEngineRuns([]);
          setEngineUpdates([]);
          setEngineUnreadCount(0);
        }
      } finally {
        setLoading(false);
      }
    },
    [lang, showToast]
  );

  useEffect(() => {
    void loadPlatformData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll in-app engine updates periodically when user has active engine runs
  useEffect(() => {
    const hasActiveRun = engineRuns.some(
      (r) => r.status === 'active' || r.status === 'awaiting_match' || r.status === 'matched'
    );
    if (!hasActiveRun) return;
    const timer = window.setInterval(() => {
      void refreshEngineState();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [engineRuns, refreshEngineState]);

  const requestUserLocation = (notifyOnFailure = false) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGeoStatus('unsupported');
      if (notifyOnFailure) {
        showToast(
          lang === 'ar'
            ? 'المتصفح لا يدعم تحديد الموقع الجغرافي لحساب المسافة.'
            : 'Geolocation is not supported by this browser.'
        );
      }
      return;
    }

    setGeoStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setGeoStatus('granted');
      },
      (error) => {
        setGeoStatus(error.code === 1 ? 'denied' : 'failed');
        if (notifyOnFailure) {
          showToast(geolocationErrorMessage(error.code, lang));
        }
      },
      LOCATION_REQUEST_OPTIONS
    );
  };

  // Automatically request geolocation once when browsing opportunities
  useEffect(() => {
    if (activeTab === 'discover' && geoStatus === 'idle') {
      requestUserLocation(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, geoStatus]);

  const askNasih = (prompt: string) => {
    setPendingNasihPrompt(prompt);
    setNasihOpen(true);
  };

  const handleFocusOnMap = (item: ListingItem, autoRoute = false) => {
    if (!hasCoordinates(item)) {
      showToast(lang === 'ar' ? 'هذا التسجيل لا يحتوي على إحداثيات مؤكدة لعرضه على الخريطة. راجع الموقع المسجل في تفاصيله.' : 'This listing has no confirmed map coordinates. Check its stated location in the details.');
      return;
    }
    setFocusedMapLocation({
      lat: item.lat,
      lng: item.lng,
      label: lang === 'ar' ? item.titleAr : item.titleEn,
      autoRoute,
      isExternalBusiness: false,
    });
    setActiveDoorPage(null);
    setActiveTab('map');
    setNasihOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleFocusExternalPlaceOnMap = (source: NasihGroundingSource, autoRoute = false) => {
    if (typeof source.lat !== 'number' || typeof source.lng !== 'number') return;
    setFocusedMapLocation({
      lat: source.lat,
      lng: source.lng,
      label: source.title,
      autoRoute,
      isExternalBusiness: true,
      address: source.address,
      provider: source.provider,
      placeId: source.placeId,
      phone: source.phone,
      uri: source.uri,
    });
    setActiveDoorPage(null);
    setActiveTab('map');
    setNasihOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleGoHome = () => {
    setActiveDoorPage(null);
    setActiveTab('home');
    pushNavHistory('home', null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenDoorPage = (door: DoorType) => {
    setActiveTab('discover');
    setDoorFilter(door);
    setActiveDoorPage(door);
    pushNavHistory('discover', door);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenDiscoverValue = (ctx?: DiscoverValueReturnContext) => {
    setDiscoverValueReturnCtx(ctx ?? { source: 'home' });
    setActiveDoorPage(null);
    setActiveTab('discover_value');
    pushNavHistory('discover_value', null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleReturnFromDiscoverValue = () => {
    const ctx = discoverValueReturnCtx;
    if (ctx?.source === 'door' && ctx.doorMode) {
      handleOpenDoorPage(ctx.doorMode);
      return;
    }
    if (ctx?.source === 'discover_list' || ctx?.source === 'quick_view') {
      setActiveDoorPage(null);
      setActiveTab('discover');
      pushNavHistory('discover', null);
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    handleGoHome();
  };

  const handleTransferFromDiscoverValue = (transfer: SelectedValuationTransfer) => {
    setPendingValuationTransfer(transfer);
    handleOpenDoorPage(transfer.targetDoor);
    showToast(
      lang === 'ar'
        ? transfer.selectedValue !== null
          ? `تم نقل اختيارك (${transfer.selectedValue.toLocaleString()} ج.م) لمسودة التسجيل لمراجعتها بقرارك.`
          : 'تم الانتقال لمسودة التسجيل دون فرض سعر — حدد قيمتك بحرية.'
        : transfer.selectedValue !== null
          ? `Transferred your choice (${transfer.selectedValue.toLocaleString()} EGP) to the registration draft for review.`
          : 'Moved to registration draft with no forced price — decide freely.'
    );
  };

  const handleCompareQuickViewListing = async (item: ListingItem, forceRefresh = false) => {
    setQuickViewValuationLoading(true);
    try {
      const res = await safeApiFetch<{ valuation?: ValuationRecord }>(
        '/api/valuation/estimate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            listingId: item.id,
            listingSide: item.door === 'both' ? 'offering' : 'single',
            forceRefresh,
          }),
        },
        lang
      );
      if (res.ok && res.data?.valuation) {
        setQuickViewValuation(res.data.valuation);
        // Refresh compact summary cache for this listing
        const sumRes = await safeApiFetch<{ summaries?: Record<string, ValuationListingSummary[]> }>(
          `/api/valuation/summaries?listingIds=${encodeURIComponent(item.id)}`,
          undefined,
          lang
        );
        if (sumRes.ok && sumRes.data?.summaries?.[item.id]) {
          setListingValuationSummaries((prev) => ({
            ...prev,
            [item.id]: sumRes.data!.summaries![item.id],
          }));
        }
      } else {
        showToast(
          res.error ||
            (lang === 'ar'
              ? 'تعذر فحص مقارنات السوق لهذه الفرصة حالياً.'
              : 'Could not compare this listing against market prices right now.')
        );
      }
    } finally {
      setQuickViewValuationLoading(false);
    }
  };

  const handleShowAllOpportunities = () => {
    setActiveDoorPage(null);
    setActiveTab('discover');
    setDoorFilter('all');
    setTrackFilter('all');
    setSearchQuery('');
    pushNavHistory('discover', null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenTrackOpportunities = (track: 'all' | TrackType) => {
    setActiveDoorPage(null);
    setActiveTab('discover');
    setDoorFilter('all');
    setTrackFilter(track);
    setSearchQuery('');
    pushNavHistory('discover', null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleOpenPathsPage = () => {
    setActiveDoorPage(null);
    setActiveTab('paths');
    pushNavHistory('paths', null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleNavigateTab = (tab: NavTab) => {
    if (tab === 'home') {
      handleGoHome();
      return;
    }
    if (tab === 'discover') {
      handleShowAllOpportunities();
      return;
    }
    if (tab === 'discover_value') {
      handleOpenDiscoverValue({ source: 'home' });
      return;
    }
    setActiveDoorPage(null);
    setActiveTab(tab);
    pushNavHistory(tab, null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleBottomNavSelect = (tab: BottomNavTab) => {
    handleNavigateTab(tab);
  };

  const applyUpdatedSession = useCallback(
    async (nextSession: ServerAccountSession | null, nextToken?: string) => {
      if (nextToken !== undefined) {
        setApiSessionToken(nextToken || null);
      }
      setCurrentSession(nextSession);
      setRole(nextSession?.role ?? 'individual');
      setAccessTier(getEffectivePermissions(nextSession).effectiveTier);
      const dataRes = await safeApiFetch<PlatformSnapshot & Record<string, unknown>>(
        '/api/data',
        undefined,
        lang
      );
      if (dataRes.ok && dataRes.data && Array.isArray(dataRes.data.listings)) {
        setSnapshot(dataRes.data);
      }
      if (getEffectivePermissions(nextSession).canSaveAccountActivity) {
        await refreshEngineState();
      } else {
        setEngineRuns([]);
        setEngineUpdates([]);
        setEngineUnreadCount(0);
      }
    },
    [lang, refreshEngineState]
  );

  const handleRequestVerification = useCallback(
    (action: RestrictedActionKind) => {
      const guidance = getRestrictionGuidance(action, currentSession, lang);
      showToast(guidance.message);
      if (guidance.nextStep === 'register' || guidance.nextStep === 'suspended') {
        setAuthModalFocus('register');
      } else if (guidance.nextStep === 'verify_phone') {
        setAuthModalFocus('verify_phone');
      } else {
        setAuthModalFocus('submit_kyc');
      }
      setAuthModalOpen(true);
    },
    [currentSession, lang, showToast]
  );

  const handleRegisterUser = async (payload: {
    authProvider: 'google' | 'email';
    email?: string;
    displayName: string;
    role: UserRole;
    acceptedTerms: boolean;
    acknowledgedPrivacy: boolean;
    marketingOptIn: boolean;
  }): Promise<{ ok: boolean; error?: string }> => {
    const res = await safeApiFetch<{ session?: ServerAccountSession; token?: string }>(
      '/api/session/register',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      lang
    );
    if (!res.ok || !res.data?.session) {
      return { ok: false, error: res.error || undefined };
    }
    await applyUpdatedSession(res.data.session, res.data.token);
    setShowWelcome(false);
    return { ok: true };
  };

  const handleVerifyPhone = async (
    phoneNumber: string,
    otpCode: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await safeApiFetch<{ session?: ServerAccountSession }>(
      '/api/session/verify-phone',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneNumber, otpCode }),
      },
      lang
    );
    if (!res.ok || !res.data?.session) {
      return { ok: false, error: res.error || undefined };
    }
    await applyUpdatedSession(res.data.session);
    return { ok: true };
  };

  const handleSubmitKyc = async (): Promise<{ ok: boolean; message?: string; error?: string }> => {
    const res = await safeApiFetch<{
      session?: ServerAccountSession;
      messageAr?: string;
      messageEn?: string;
    }>(
      '/api/session/submit-kyc',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) },
      lang
    );
    if (!res.ok || !res.data?.session) {
      return { ok: false, error: res.error || undefined };
    }
    await applyUpdatedSession(res.data.session);
    return {
      ok: true,
      message: lang === 'ar' ? res.data.messageAr : res.data.messageEn,
    };
  };

  const handleLogout = async () => {
    await safeApiFetch('/api/session/logout', { method: 'POST' }, lang);
    clearNasihRecovery();
    setApiSessionToken(null);
    await applyUpdatedSession(null, '');
    showToast(
      lang === 'ar'
        ? 'تم تسجيل الخروج واستعادة صلاحيات الزائر (المستوى 0).'
        : 'Logged out and restored Guest (Level 0) permissions.'
    );
  };

  const handleSwitchDemoState = async (nextRole: UserRole, accessState: DemoAccessState) => {
    const res = await safeApiFetch<{ session?: ServerAccountSession; token?: string }>(
      '/api/demo/switch-state',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole, accessState }),
      },
      lang
    );
    if (!res.ok || !res.data?.session) {
      showToast(res.error || (lang === 'ar' ? 'تعذر تبديل حالة العرض التجريبية.' : 'Failed to switch demo state.'));
      return;
    }
    await applyUpdatedSession(res.data.session, res.data.token);
    setShowWelcome(false);
    showToast(
      lang === 'ar'
        ? `تم تفعيل وضع التحكيم التجريبي (${ACCOUNT_ROLE_META[res.data.session.role].labelAr} · ${VERIFICATION_STATE_META[res.data.session.verificationStatus].labelAr}) — محاكاة معزولة بلا صلاحيات إنتاجية.`
        : `Demo state active (${ACCOUNT_ROLE_META[res.data.session.role].labelEn} · ${VERIFICATION_STATE_META[res.data.session.verificationStatus].labelEn}) — isolated simulation.`
    );
  };

  const handleExitDemoMode = async () => {
    await safeApiFetch('/api/session/logout', { method: 'POST' }, lang);
    clearNasihRecovery();
    setApiSessionToken(null);
    await applyUpdatedSession(null, '');
    showToast(
      lang === 'ar'
        ? 'تم إنهاء وضع التحكيم التجريبي والعودة لوضع الزائر.'
        : 'Exited Demo Mode and restored Guest access.'
    );
  };

  const handlePublishListing = async (payload: {
    door: DoorType;
    track: TrackType;
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
    customCategoryAr?: string;
    customCategoryEn?: string;
    executionMode?: ExecutionMode;
    timeWindowAr?: string;
    timeWindowEn?: string;
    termsAr?: string;
    termsEn?: string;
    mandatoryRequirementsAr?: string[];
    mandatoryRequirementsEn?: string[];
    preferencesAr?: string[];
    preferencesEn?: string[];
    haveSummaryAr?: string;
    haveSummaryEn?: string;
    needSummaryAr?: string;
    needSummaryEn?: string;
    acceptableReturnAr?: string;
    acceptableReturnEn?: string;
    conditionNoteAr?: string;
    conditionNoteEn?: string;
    governorateAr: string;
    governorateEn: string;
    neighborhoodAr: string;
    neighborhoodEn: string;
    valueNebu: number | null;
    ownerAskingPriceNebu?: number | null;
    requesterBudgetNebu?: number | null;
    valuationId?: string;
    offeringValuationId?: string;
    neededValuationId?: string;
    valuationSpecSummary?: string;
    unlockIdeasAr?: string[];
    unlockIdeasEn?: string[];
    photos?: string[];
  }): Promise<PublishListingResult> => {
    let publicationKey: string;
    try {
      if (!currentSession?.accountId) throw new Error('No verified account');
      publicationKey = await getListingPublicationKey(currentSession.accountId, payload);
    } catch {
      const error = lang === 'ar'
        ? 'تعذر تجهيز طلب النشر. افتح رابط المنصة الآمن ثم حاول مجدداً.'
        : 'Could not prepare publication. Open the secure app URL and retry.';
      showToast(error);
      return { ok: false, error };
    }

    const res = await safeApiFetch<{
      listing?: ListingItem;
      listingId?: string;
      version?: number;
      snapshot?: PlatformSnapshot;
      deduplicated?: boolean;
      followUpStatus?: 'complete' | 'pending';
    }>(
      '/api/listings',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': publicationKey },
        body: JSON.stringify({
          ...payload,
          publishConsent: true,
        }),
      },
      lang
    );
    if (!res.ok || !res.data?.snapshot || !res.data?.listing) {
      showToast(
        res.error ||
          (lang === 'ar' ? 'تعذر حفظ العرض حالياً.' : 'Failed to publish listing.')
      );
      return { ok: false, error: res.error ?? undefined };
    }
    setSnapshot(res.data.snapshot);
    void refreshEngineState();
    showToast(
      res.data.deduplicated
        ? lang === 'ar' ? 'استرجعنا التسجيل المحفوظ سابقًا دون نشر نسخة مكررة.' : 'Recovered the saved listing without publishing a duplicate.'
        : res.data.followUpStatus === 'pending'
        ? lang === 'ar' ? 'تم حفظ التسجيل؛ تحديث نتائج المطابقة لم يكتمل بعد.' : 'Listing saved; matching refresh is still pending.'
        : lang === 'ar'
        ? 'تم الحفظ والنشر بنجاح — يمكنك الآن تفعيل محرك الذكاء الاصطناعي لاكتشاف الفرص والدوائر.'
        : 'Saved and published — you can now activate the AI Opportunity & Circle Engine.'
    );
    return {
      ok: true,
      listing: res.data.listing,
      listingId: res.data.listingId ?? res.data.listing.id,
      version: res.data.version ?? res.data.listing.version ?? 1,
    };
  };

  const handlePublishDraftFromNasih = async (
    draft: NasihDraft,
    userPriceNebu: number | null
  ): Promise<boolean> => {
    const res = await handlePublishListing({
      ...draft,
      valueNebu: userPriceNebu,
    });
    return res.ok;
  };

  const upsertEngineRunInState = useCallback((run: EngineRun) => {
    setEngineRuns((prev) => {
      const idx = prev.findIndex((r) => r.id === run.id);
      if (idx === -1) return [run, ...prev];
      const next = [...prev];
      next[idx] = run;
      return next;
    });
  }, []);

  const handleActivateEngineForListing = async (listingId: string): Promise<EngineRun | null> => {
    const res = await safeApiFetch<{ run?: EngineRun; alreadyActive?: boolean }>(
      '/api/engine/activate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingId }),
      },
      lang
    );
    if (!res.ok || !res.data?.run) {
      showToast(
        res.error ||
          (lang === 'ar'
            ? 'تعذر تفعيل محرك الذكاء الاصطناعي حالياً.'
            : 'Could not activate the AI Opportunity Engine right now.')
      );
      return null;
    }
    upsertEngineRunInState(res.data.run);
    void refreshEngineState();
    showToast(
      res.data.alreadyActive
        ? lang === 'ar'
          ? 'محرك الذكاء الاصطناعي مفعّل بالفعل لهذا التسجيل بدون تكرار.'
          : 'AI Opportunity Engine is already active for this listing (no duplicate created).'
        : lang === 'ar'
          ? 'تم تفعيل محرك الذكاء الاصطناعي وبدء اكتشاف الفرص والدوائر.'
          : 'AI Opportunity Engine activated and discovery started.'
    );
    return res.data.run;
  };

  const handleActivatePrivateSearch = async (
    context: Omit<PrivateSearchContext, 'isPrivate'>
  ): Promise<EngineRun | null> => {
    if (!permissions.canSaveAccountActivity) {
      handleRequestVerification('save_activity');
      return null;
    }
    const res = await safeApiFetch<{ run?: EngineRun; alreadyActive?: boolean }>(
      '/api/engine/search-activate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ context }),
      },
      lang
    );
    if (!res.ok || !res.data?.run) {
      showToast(
        res.error ||
          (lang === 'ar'
            ? 'تعذر تفعيل محرك الذكاء الاصطناعي لهذا الطلب حالياً.'
            : 'Could not activate AI Engine for this search request.')
      );
      return null;
    }
    upsertEngineRunInState(res.data.run);
    void refreshEngineState();
    showToast(
      lang === 'ar'
        ? 'تم تفعيل محرك الذكاء الاصطناعي لهذا الطلب بشكل خاص دون نشر إعلان عام.'
        : 'AI Engine activated privately for this request without publishing a public listing.'
    );
    return res.data.run;
  };

  const handleControlEngineRun = async (
    runId: string,
    action: 'pause' | 'resume' | 'finish' | 'evaluate'
  ): Promise<EngineRun | null> => {
    const res = await safeApiFetch<{ run?: EngineRun }>(
      `/api/engine/runs/${encodeURIComponent(runId)}/${action}`,
      { method: 'POST' },
      lang
    );
    if (!res.ok || !res.data?.run) {
      showToast(
        res.error ||
          (lang === 'ar' ? 'تعذر تنفيذ الإجراء على محرك الفرص.' : 'Could not update engine run.')
      );
      return null;
    }
    upsertEngineRunInState(res.data.run);
    void refreshEngineState();
    return res.data.run;
  };

  const handleUpdateOwnerListing = async (
    listingId: string,
    patch: { valueNebu?: number | null }
  ): Promise<boolean> => {
    const res = await safeApiFetch<{ listing?: ListingItem; snapshot?: PlatformSnapshot }>(
      `/api/listings/${encodeURIComponent(listingId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      },
      lang
    );
    if (!res.ok || !res.data?.snapshot) {
      showToast(res.error || (lang === 'ar' ? 'تعذر تحديث التسجيل.' : 'Failed to update listing.'));
      return false;
    }
    setSnapshot(res.data.snapshot);
    await refreshEngineState();
    showToast(
      lang === 'ar'
        ? 'تم تحديث التسجيل وإعادة تقييم ترشيحات المحرك تلقائياً.'
        : 'Listing updated and active engine proposals re-evaluated automatically.'
    );
    return true;
  };

  const handleWithdrawOwnerListing = async (listingId: string): Promise<boolean> => {
    const res = await safeApiFetch<{ listing?: ListingItem; snapshot?: PlatformSnapshot }>(
      `/api/listings/${encodeURIComponent(listingId)}/withdraw`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'withdrawn' }),
      },
      lang
    );
    if (!res.ok || !res.data?.snapshot) {
      showToast(res.error || (lang === 'ar' ? 'تعذر سحب التسجيل.' : 'Failed to withdraw listing.'));
      return false;
    }
    setSnapshot(res.data.snapshot);
    await refreshEngineState();
    showToast(
      lang === 'ar'
        ? 'تم سحب التسجيل وتحديث حالة الترشيحات المرتبطة به.'
        : 'Listing withdrawn and related proposals updated.'
    );
    return true;
  };

  const handleMarkEngineUpdatesRead = async () => {
    const res = await safeApiFetch<{ ok?: boolean }>(
      '/api/engine/updates/mark-read',
      { method: 'POST' },
      lang
    );
    if (res.ok) {
      setEngineUnreadCount(0);
      setEngineUpdates((prev) => prev.map((u) => ({ ...u, read: true })));
    }
  };

  const handleApproveCircle = async (circleId: string) => {
    const res = await safeApiFetch<{ snapshot?: PlatformSnapshot }>(
      `/api/circles/${circleId}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessTier }),
      },
      lang
    );
    if (!res.ok || !res.data?.snapshot) {
      showToast(res.error || (lang === 'ar' ? 'تعذر اعتماد الدائرة حالياً.' : 'Could not approve circle.'));
      return;
    }
    setSnapshot(res.data.snapshot);
    showToast(
      lang === 'ar'
        ? 'تم تسجيل موافقتك التجريبية الصريحة وتحديث حالة الدائرة في المحاكاة.'
        : 'Simulated explicit approval recorded; prototype circle status updated.'
    );
  };

  const handleSimulateReplacement = async (circleId: string) => {
    const res = await safeApiFetch<{ snapshot?: PlatformSnapshot }>(
      `/api/circles/${circleId}/replace-link`,
      { method: 'POST' },
      lang
    );
    if (!res.ok || !res.data?.snapshot) {
      showToast(res.error || (lang === 'ar' ? 'تعذر محاكاة استبدال الحلقة.' : 'Failed to simulate link replacement.'));
      return;
    }
    setSnapshot(res.data.snapshot);
    showToast(
      lang === 'ar'
        ? 'تمت محاكاة إيجاد بديل للحلقة المتعثرة وإصدار نسخة اتفاق جديدة تتطلب موافقة الجميع من جديد.'
        : 'Simulated replacement link issued as a new version requiring fresh approvals.'
    );
  };

  const handleSubmitObjection = async (circleId: string, reason: string) => {
    const res = await safeApiFetch<{ snapshot?: PlatformSnapshot }>(
      `/api/circles/${circleId}/object`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      },
      lang
    );
    if (!res.ok || !res.data?.snapshot) {
      showToast(res.error || (lang === 'ar' ? 'تعذر تسجيل الاعتراض حالياً.' : 'Failed to submit objection.'));
      return;
    }
    setSnapshot(res.data.snapshot);
    showToast(
      lang === 'ar'
        ? 'تم تسجيل الاعتراض بالأدلة وتجميد الجزء محل النزاع فقط (محاكاة).'
        : 'Objection logged with evidence; only the disputed segment is frozen (simulation).'
    );
  };

  const handleAcceptInspection = async (shipmentId: string) => {
    const res = await safeApiFetch<{ snapshot?: PlatformSnapshot }>(
      `/api/waboti/${shipmentId}/accept-inspection`,
      { method: 'POST' },
      lang
    );
    if (!res.ok || !res.data?.snapshot) {
      showToast(res.error || (lang === 'ar' ? 'تعذر تحديث حالة المعاينة.' : 'Failed to accept inspection.'));
      return;
    }
    setSnapshot(res.data.snapshot);
    showToast(
      lang === 'ar'
        ? 'تم قبول المعاينة صراحةً في المحاكاة مع بقاء السلعة في عهدة الناقل حتى التسليم.'
        : 'Inspection accepted in simulation; item remains in carrier custody until handover.'
    );
  };

  const handleGenerateHandoverQr = async (
    shipmentId: string
  ): Promise<{
    qrPayload?: string;
    expiresAt?: string;
    ttlSeconds?: number;
    error?: string;
  }> => {
    const res = await safeApiFetch<{
      qrPayload?: string;
      expiresAt?: string;
      ttlSeconds?: number;
    }>(
      `/api/waboti/${encodeURIComponent(shipmentId)}/handover-qr`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessTier }),
      },
      lang
    );
    if (!res.ok || !res.data?.qrPayload) {
      return {
        error:
          res.error ||
          (lang === 'ar'
            ? 'تعذر إنشاء رمز QR للتسليم حالياً.'
            : 'Could not generate a contactless handover QR right now.'),
      };
    }
    return {
      qrPayload: res.data.qrPayload,
      expiresAt: res.data.expiresAt,
      ttlSeconds: res.data.ttlSeconds,
    };
  };

  const handleConfirmDelivery = async (
    shipmentId: string,
    payload: { code?: string; qrPayload?: string }
  ): Promise<string | null> => {
    const res = await safeApiFetch<{ method?: 'qr' | 'code'; snapshot?: PlatformSnapshot }>(
      `/api/waboti/${encodeURIComponent(shipmentId)}/confirm-delivery`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      lang
    );
    if (!res.ok || !res.data?.snapshot) {
      return res.error || (lang === 'ar' ? 'تعذر التحقق من التسليم.' : 'Delivery verification failed.');
    }
    setSnapshot(res.data.snapshot);
    showToast(
      res.data.method === 'qr'
        ? lang === 'ar'
          ? 'تم التحقق اللاتلامسي عبر رمز QR وتوثيق إخلاء عهدة وبوتي.'
          : 'Contactless handover QR verified; Waboti custody released.'
        : lang === 'ar'
          ? 'تم التحقق من رمز التسليم الخاص وتوثيق إخلاء عهدة وبوتي.'
          : 'Private handover code verified; Waboti custody released.'
    );
    return null;
  };

  const handleDecideMaat = async (offerId: string, decision: 'accepted' | 'declined') => {
    const res = await safeApiFetch<{ snapshot?: PlatformSnapshot }>(
      `/api/maat/${offerId}/decide`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, accessTier }),
      },
      lang
    );
    if (!res.ok || !res.data?.snapshot) {
      showToast(res.error || (lang === 'ar' ? 'تعذر تسجيل قرارك على عرض ماعت.' : 'Failed to record Maat offer decision.'));
      return;
    }
    setSnapshot(res.data.snapshot);
    showToast(
      decision === 'accepted'
        ? lang === 'ar'
          ? 'تم تسجيل قبول عرض ماعت التجريبي (محاكاة بدون بيع أو تحويل فعلي).'
          : 'Simulated Maat offer accepted (prototype demo — no real payout).'
        : lang === 'ar'
          ? 'تم رفض عرض ماعت بحرية كاملة.'
          : 'Maat direct offer declined freely.'
    );
  };

  const handleTopUpWallet = async (
    amountNebu: number,
    channel: 'instapay' | 'card' | 'wallet'
  ): Promise<boolean> => {
    const res = await safeApiFetch<{ snapshot?: PlatformSnapshot }>(
      '/api/wallet/topup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountNebu, channel, accessTier }),
      },
      lang
    );
    if (!res.ok || !res.data?.snapshot) {
      showToast(
        res.error ||
          (lang === 'ar'
            ? 'تعذر إتمام محاكاة شحن محفظة نبو.'
            : 'Could not complete simulated Nebu wallet top-up.')
      );
      return false;
    }
    setSnapshot(res.data.snapshot);
    showToast(
      lang === 'ar'
        ? `تمت محاكاة إضافة ${amountNebu.toLocaleString()} نبو تجريبية إلى الرصيد المتاح (دون خصم مالي فعلي).`
        : `Simulated +${amountNebu.toLocaleString()} demo Nebu added to Available Balance (no real charge).`
    );
    return true;
  };

  const handleNebuTransfer = async (
    recipientId: string,
    amountNebu: number
  ): Promise<boolean> => {
    const cleanRecipientId = recipientId.trim();
    const cleanAmount = Math.round(Number(amountNebu));

    if (!cleanRecipientId) {
      showToast(
        lang === 'ar'
          ? 'يرجى إدخال معرف المستلم لإتمام التحويل.'
          : 'Please enter a recipient ID to complete the transfer.'
      );
      return false;
    }

    if (!Number.isFinite(cleanAmount) || cleanAmount < 1) {
      showToast(
        lang === 'ar'
          ? 'يرجى إدخال مبلغ تحويل صحيح أكبر من صفر.'
          : 'Please enter a valid transfer amount greater than zero.'
      );
      return false;
    }

    if (!snapshot || !snapshot.wallet || snapshot.wallet.available < cleanAmount) {
      const available = snapshot?.wallet?.available ?? 0;
      showToast(
        lang === 'ar'
          ? `الرصيد المتاح (${available.toLocaleString()} نبو) غير كافٍ لتحويل ${cleanAmount.toLocaleString()} نبو.`
          : `Insufficient available balance (${available.toLocaleString()} Nebu) to transfer ${cleanAmount.toLocaleString()} Nebu.`
      );
      return false;
    }

    const res = await safeApiFetch<{ snapshot?: PlatformSnapshot }>(
      '/api/wallet/transfer',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipientId: cleanRecipientId,
          amountNebu: cleanAmount,
          accessTier,
        }),
      },
      lang
    );

    if (!res.ok || !res.data?.snapshot) {
      showToast(
        res.error ||
          (lang === 'ar'
            ? 'تعذر إتمام تحويل رصيد نبو التجريبي.'
            : 'Could not complete the simulated Nebu balance transfer.')
      );
      return false;
    }

    setSnapshot(res.data.snapshot);
    showToast(
      lang === 'ar'
        ? `تم تحويل ${cleanAmount.toLocaleString()} نبو تجريبية بنجاح إلى المعرّف ${cleanRecipientId}.`
        : `Successfully transferred ${cleanAmount.toLocaleString()} demo Nebu to ${cleanRecipientId}.`
    );
    return true;
  };

  const suggestedTransferRecipients = useMemo(() => {
    if (!snapshot) return [];
    const seen = new Set<string>();
    const results: Array<{ id: string; nameAr: string; nameEn: string }> = [];
    for (const item of snapshot.listings) {
      if (!item.ownerAccountId || seen.has(item.ownerAccountId)) continue;
      seen.add(item.ownerAccountId);
      results.push({
        id: item.ownerAccountId,
        nameAr: item.ownerNameAr,
        nameEn: item.ownerNameEn,
      });
      if (results.length >= 4) break;
    }
    return results;
  }, [snapshot]);

  const filteredListings = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    return snapshot.listings.filter((item) => {
      if (doorFilter !== 'all' && item.door !== doorFilter && item.door !== 'both') {
        return false;
      }
      if (trackFilter !== 'all' && item.track !== trackFilter) {
        return false;
      }
      if (!q) return true;
      return [
        item.titleAr,
        item.titleEn,
        item.descriptionAr,
        item.descriptionEn,
        item.neighborhoodAr,
        item.neighborhoodEn,
        item.governorateAr,
        item.governorateEn,
        item.categoryAr,
        item.categoryEn,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [snapshot, doorFilter, trackFilter, searchQuery]);

  const trackLabels: Record<TrackType, { ar: string; en: string }> = {
    general: { ar: 'عام — منفعة أو احتياج مفتوح', en: 'General — Open Need or Offering' },
    goods: { ar: 'سلع وأصول', en: 'Goods & Assets' },
    hamo: { ar: 'همو — مهارات وسعات', en: 'Hamo — Skills & Capacity' },
    rahwan: { ar: 'رهوان — إصلاح سريع', en: 'Rahwan — Targeted Repair' },
    saba: { ar: 'سباو — تعليم وتدريب', en: 'Saba — Education' },
    seneb: { ar: 'سنب — تنسيق صحي', en: 'Seneb — Health Coordination' },
    sia: { ar: 'سيا — هندسة ومعاينة', en: 'Sia — Engineering' },
    maat: { ar: 'ماعت — شراء مباشر اختياري', en: 'Maat — Optional Direct Buyout' },
  };

  const isHomeView = activeTab === 'home';
  const BackArrowIcon = lang === 'ar' ? ArrowRight : ArrowLeft;
  const isAuthenticatedUser = Boolean(currentSession && permissions.effectiveTier !== 'guest');
  const activeStateLabel = lang === 'ar'
    ? VERIFICATION_STATE_META[permissions.verificationStatus].labelAr
    : VERIFICATION_STATE_META[permissions.verificationStatus].labelEn;
  const activeRoleLabel = lang === 'ar'
    ? ACCOUNT_ROLE_META[role].labelAr
    : ACCOUNT_ROLE_META[role].labelEn;

  const backToHomeBar = (
    <div className="flex items-center justify-between gap-3">
      <button
        type="button"
        data-back-home="true"
        onClick={handleGoHome}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-50 hover:border-slate-400 transition-colors whitespace-nowrap"
      >
        <BackArrowIcon className="h-4 w-4 text-[#0B1528]" />
        <span>{lang === 'ar' ? 'العودة للرئيسية' : 'Back to Home'}</span>
      </button>
    </div>
  );

  const dataLoadErrorCard = (
    <div
      role="alert"
      data-load-error="true"
      className="rounded-xl border border-rose-200 bg-white p-8 text-center space-y-4"
    >
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-700">
        <AlertCircle className="h-5 w-5" />
      </div>
      <div className="space-y-1.5">
        <p className="text-base font-bold text-slate-900">
          {lang === 'ar' ? 'تعذر تحميل الفرص والبيانات' : 'Unable to Load Opportunities'}
        </p>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          {loadError ||
            (lang === 'ar'
              ? 'حدث خطأ أثناء جلب البيانات من الخادم. يمكنك إعادة المحاولة الآن.'
              : 'An error occurred while loading data from the server. You can retry now.')}
        </p>
      </div>
      <div className="flex items-center justify-center gap-2 pt-1">
        <button
          type="button"
          data-retry-load="true"
          onClick={() => void loadPlatformData(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>{lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}</span>
        </button>
      </div>
    </div>
  );

  const nasihWidget = (
    <NasihFloatingWidget
        key={`nasih-${currentSession?.accountId || 'guest'}`}
        lang={lang}
        role={role}
        accessTier={accessTier}
        canPublish={permissions.canPublishListing}
        isOpen={nasihOpen}
        showLauncher={!showWelcome}
        onOpenChange={setNasihOpen}
        pendingPrompt={pendingNasihPrompt}
        onClearPendingPrompt={() => setPendingNasihPrompt(null)}
        onFocusListingOnMap={handleFocusOnMap}
        onFocusExternalPlaceOnMap={handleFocusExternalPlaceOnMap}
        userCoords={userCoords}
        onPublishDraft={handlePublishDraftFromNasih}
        onSaveGuestDraft={(draft, userPriceNebu) =>
          handleSaveGuestDraft({
            door: draft.door,
            track: draft.track,
            titleAr: draft.titleAr,
            titleEn: draft.titleEn,
            descriptionAr: draft.descriptionAr,
            descriptionEn: draft.descriptionEn,
            conditionNoteAr: draft.conditionNoteAr,
            governorateAr: draft.governorateAr,
            governorateEn: draft.governorateEn,
            neighborhoodAr: draft.neighborhoodAr,
            neighborhoodEn: draft.neighborhoodEn,
            valueNebu: userPriceNebu,
          })
        }
        onOpenDiscoverValue={(q) =>
          handleOpenDiscoverValue({
            source: 'nasih',
            initialQuery: q || '',
          })
        }
        onRequestTierUpgrade={() => handleRequestVerification('publish_listing')}
      />
  );

  if (showWelcome) {
    return (
      <>
        <WelcomeScreen
          isDark={isDark}
          onToggleTheme={() => setIsDark(value => !value)}
          lang={lang}
          onToggleLang={() => setLang(lang === 'ar' ? 'en' : 'ar')}
          onUserLogin={() => {
            setAuthModalFocus('register');
            setAuthModalOpen(true);
          }}
          onBrowseAsGuest={() => {
            setShowWelcome(false);
            setActiveTab('home');
            pushNavHistory('home', null);
          }}
          onOpenDemoMode={() => { if (capabilities.demoEnabled) setDemoPanelOpen(true); }}
          onOpenDoor={(door) => { setShowWelcome(false); handleOpenDoorPage(door); }}
          onShowAllOpportunities={() => { setShowWelcome(false); handleShowAllOpportunities(); }}
          onDiscoverValue={() => { setShowWelcome(false); handleOpenDiscoverValue({ source: 'home' }); }}
          onAskNasih={() => setNasihOpen(true)}
          onNavigate={(tab) => { setShowWelcome(false); handleBottomNavSelect(tab); }}
        />
        <AuthConsentModal
          isOpen={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          lang={lang}
          session={currentSession}
          initialFocus={authModalFocus}
          onRegister={handleRegisterUser}
          onVerifyPhone={handleVerifyPhone}
          onSubmitKyc={handleSubmitKyc}
          onLogout={handleLogout}
        />
        <DemoControlPanel
          isOpen={capabilities.demoEnabled && demoPanelOpen}
          onClose={() => setDemoPanelOpen(false)}
          lang={lang}
          session={currentSession}
          onSwitchDemoState={handleSwitchDemoState}
          onExitDemoMode={handleExitDemoMode}
        />
        {nasihWidget}
      </>
    );
  }

  return (
    <>
    <div
      className={`min-h-screen w-full overflow-x-hidden flex flex-col ${
        isHomeView ? 'bg-[#071121] text-white' : 'bg-[#F8F9FB] text-slate-900'
      }`}
    >
      {/* Mandatory Google Maps Demo Key Quota Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed top-20 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-[#0B1528] px-5 py-3 text-xs md:text-sm font-medium text-white shadow-xl border border-amber-400/40 max-w-lg text-center"
        >
          {toast}
        </div>
      )}

      {/* Clean Single-Row Top Bar (Dark on Home, Light on Inner Pages) */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur-sm transition-colors ${
          isHomeView
            ? 'border-white/10 bg-[#071121]/95'
            : 'border-slate-200 bg-white/95'
        }`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 sm:gap-8 px-3.5 sm:px-6 h-14 sm:h-16">
          {/* Zone 1: Brand Logo (Always returns to Home) */}
          <button
            type="button"
            data-brand-home="true"
            onClick={handleGoHome}
            aria-label={lang === 'ar' ? 'العودة إلى الرئيسية — حاجاتي ومحتاجاتي' : 'Return to Home — Hagati & Mehtagati'}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-lg"
          >
            <img
              src="/assets/aistudio/hagati-royal-gold-v4_4f880003.png"
              alt="حاجاتي ومحتاجاتي — Hagati & Mehtagati"
              referrerPolicy="no-referrer"
              className="h-8 sm:h-9 w-auto object-contain"
            />
          </button>

          {/* Zone 2: Desktop Single-Line Nav Links */}
          <nav
            aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Primary Navigation'}
            className={`hidden lg:flex items-center gap-6 text-sm font-medium ${
              isHomeView ? 'text-slate-300' : 'text-slate-600'
            }`}
          >
            {(
              [
                { id: 'home', ar: 'الرئيسية', en: 'Home' },
                { id: 'discover_value', ar: 'اكتشف القيمة', en: 'Discover Value' },
                { id: 'discover', ar: 'الفرص', en: 'Opportunities' },
                { id: 'circles', ar: 'الدوائر', en: 'Circles' },
                { id: 'map', ar: 'الخريطة', en: 'Map' },
                { id: 'paths', ar: 'المسارات ووبوتي', en: 'Paths & Waboti' },
                { id: 'nebu', ar: 'نبو', en: 'Nebu' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigateTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === item.id
                    ? isHomeView
                      ? 'border-[#F5D061] text-white font-semibold'
                      : 'border-[#B8860B] text-slate-950 font-semibold'
                    : isHomeView
                      ? 'border-transparent hover:text-white'
                      : 'border-transparent hover:text-slate-950'
                }`}
              >
                {lang === 'ar' ? item.ar : item.en}
              </button>
            ))}
          </nav>

          {/* Zone 3: Language Toggle, User Account / Auth & Isolated Demo Mode */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              data-header-auth-btn="true"
              onClick={() => {
                setAuthModalFocus(
                  !isAuthenticatedUser
                    ? 'register'
                    : !currentSession?.phoneVerified
                      ? 'verify_phone'
                      : 'submit_kyc'
                );
                setAuthModalOpen(true);
              }}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 sm:px-2.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                isHomeView
                  ? 'border-white/15 bg-white/5 text-slate-100 hover:bg-white/10'
                  : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              {isAuthenticatedUser ? (
                <User className="h-3.5 w-3.5 text-[#D4AF37] shrink-0" />
              ) : (
                <LogIn className="h-3.5 w-3.5 text-[#D4AF37] shrink-0" />
              )}
              <span className="max-w-[92px] sm:max-w-none truncate">
                {isAuthenticatedUser
                  ? `${activeRoleLabel} · ${activeStateLabel}`
                  : lang === 'ar'
                    ? 'دخول'
                    : 'Sign In'}
              </span>
            </button>

            {capabilities.demoEnabled && (<button
              type="button"
              data-header-demo-btn="true"
              onClick={() => setDemoPanelOpen(true)}
              title={lang === 'ar' ? 'وضع التحكيم التجريبي' : 'Championship Demo Mode'}
              aria-label={lang === 'ar' ? 'وضع التحكيم التجريبي' : 'Championship Demo Mode'}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 sm:px-2.5 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                currentSession?.isDemoAccount
                  ? 'border-amber-400 bg-amber-400/20 text-[#F5D061]'
                  : isHomeView
                    ? 'border-amber-400/35 bg-amber-400/10 text-[#F5D061] hover:bg-amber-400/20'
                    : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">
                {lang === 'ar' ? 'التحكيم' : 'Demo'}
              </span>
            </button>)}

            <button
              type="button"
              data-lang-toggle="true"
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              aria-label={lang === 'ar' ? 'تبديل اللغة إلى الإنجليزية' : 'Switch language to Arabic'}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                isHomeView
                  ? 'border-white/15 bg-white/5 text-slate-100 hover:bg-white/10'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Globe className={`h-3.5 w-3.5 shrink-0 ${isHomeView ? 'text-sky-300' : 'text-sky-700'}`} />
              <span className="hidden sm:inline">{lang === 'ar' ? 'English' : 'العربية'}</span>
              <span className="sm:hidden">{lang === 'ar' ? 'EN' : 'AR'}</span>
            </button>

            {!isHomeView && (
              <button
                type="button"
                onClick={() => setPostModalOpen(true)}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3 sm:px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
              >
                <Plus className="h-4 w-4 text-amber-400" />
                <span>{lang === 'ar' ? 'أضف عرضاً أو حاجة' : 'Post Listing'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Isolated Championship Demo Mode Indicator Banner */}
      {currentSession?.isDemoAccount && (
        <div
          data-demo-active-banner="true"
          className="bg-amber-950 text-amber-100 border-b border-amber-400/30 px-3.5 py-2 text-[11px] sm:text-xs flex flex-wrap items-center justify-center gap-2 text-center"
        >
          <FlaskConical className="h-3.5 w-3.5 text-[#F5D061] shrink-0" />
          <span>
            {lang === 'ar'
              ? `وضع التحكيم التجريبي المعزول نشط: (${activeRoleLabel} · ${activeStateLabel}) — بيانات محاكاة بلا صلاحيات إنتاجية.`
              : `Isolated Demo Mode Active: (${activeRoleLabel} · ${activeStateLabel}) — simulated data, zero production privileges.`}
          </span>
          <button
            type="button"
            onClick={() => setDemoPanelOpen(true)}
            className="underline font-bold text-[#F5D061] hover:text-white"
          >
            {lang === 'ar' ? 'تغيير السيناريو' : 'Switch Scenario'}
          </button>
        </div>
      )}

      {/* Main Content Viewport */}
      <div data-demo-notice className="px-4 py-2 text-center text-xs bg-amber-50 text-amber-950 border-y border-amber-200">{lang === 'ar' ? 'نسخة تجريبية، البيانات والأشخاص افتراضيون، دون معاملات أو مدفوعات حقيقية.' : 'Demo build: data and people are fictional; no real transactions or payments.'}</div>
      {routeError && <p role="alert" className="p-4 text-center">{routeError}</p>}
      <ViewErrorBoundary resetKey={`${activeTab}:${activeDoorPage}`} lang={lang}><main
        className={
          isHomeView
            ? 'flex-1 w-full'
            : 'mx-auto w-full max-w-7xl flex-1 px-3.5 sm:px-6 pt-5 sm:pt-6 pb-36'
        }
      >
        {isHomeView ? (
          <HomeStartView
            lang={lang}
            onOpenDoor={handleOpenDoorPage}
            onOpenDiscoverValue={() => handleOpenDiscoverValue({ source: 'home' })}
            onShowAllOpportunities={handleShowAllOpportunities}
            onOpenNasih={() => setNasihOpen(true)}
            onOpenTrack={handleOpenTrackOpportunities}
            onOpenPaths={handleOpenPathsPage}
          />
        ) : activeTab === 'discover_value' ? (
          <DiscoverValueView
            lang={lang}
            returnContext={discoverValueReturnCtx}
            onBackHome={handleGoHome}
            onReturnToSource={handleReturnFromDiscoverValue}
            onTransferToDoor={handleTransferFromDiscoverValue}
            onAskNasih={askNasih}
          />
        ) : activeTab === 'discover' && activeDoorPage !== null ? (
          loading ? (
            <div className="space-y-5">
              {backToHomeBar}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {[1, 2, 3].map((k) => (
                  <div
                    key={k}
                    className="h-52 rounded-xl border border-slate-200 bg-white animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : loadError || !snapshot ? (
            <div className="space-y-5">
              {backToHomeBar}
              {dataLoadErrorCard}
            </div>
          ) : (
            <DoorWorkspaceView
              mode={activeDoorPage}
              lang={lang}
              accessTier={accessTier}
              canPublish={permissions.canPublishListing}
              canSaveActivity={permissions.canSaveAccountActivity}
              currentSession={currentSession}
              listings={snapshot.listings}
              circles={snapshot.circles}
              engineRuns={engineRuns}
              guestDrafts={guestDrafts}
              onSaveGuestDraft={handleSaveGuestDraft}
              onRemoveGuestDraft={handleRemoveGuestDraft}
              onShowAllOpportunities={handleShowAllOpportunities}
              onBackHome={() => {
                setDoorFilter('all');
                handleGoHome();
              }}
              onPublish={handlePublishListing}
              onActivateEngine={handleActivateEngineForListing}
              onActivatePrivateSearch={handleActivatePrivateSearch}
              onControlEngineRun={handleControlEngineRun}
              onUpdateOwnerListing={handleUpdateOwnerListing}
              onWithdrawOwnerListing={handleWithdrawOwnerListing}
              onUpgradeToPhone={() => handleRequestVerification('publish_listing')}
              onFocusOnMap={handleFocusOnMap}
              onOpenCirclesTab={() => handleNavigateTab('circles')}
              onAskNasih={askNasih}
              incomingTransfer={pendingValuationTransfer}
              onConsumeTransfer={() => setPendingValuationTransfer(null)}
              onOpenDiscoverValuePage={(ctx) => handleOpenDiscoverValue(ctx)}
            />
          )
        ) : activeTab === 'discover' ? (
          <div className="space-y-5" data-opportunities-page="true">
            {/* 1. Clear Top Back-to-Home Button */}
            {backToHomeBar}

            {/* 2. Standalone Page Heading */}
            <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-4">
              <h1
                data-opportunities-heading="true"
                className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-950"
              >
                {lang === 'ar' ? 'جميع الفرص' : 'All Opportunities'}
              </h1>
              {!loading && snapshot && (
                <span className="font-mono-num text-xs sm:text-sm font-medium text-slate-500">
                  {lang === 'ar'
                    ? `${filteredListings.length} من ${snapshot.listings.length} فرصة`
                    : `${filteredListings.length} of ${snapshot.listings.length} opportunities`}
                </span>
              )}
            </header>

            {/* 3. Search & Track Filter Toolbar */}
            <section id="opportunities-results" className="space-y-5">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-2 flex-1 max-w-xl">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search
                      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 ${
                        lang === 'ar' ? 'right-3.5' : 'left-3.5'
                      }`}
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder={
                        lang === 'ar'
                          ? 'ابحث بالسلعة، المهارة، الحي، أو المحافظة...'
                          : 'Search by item, skill, neighborhood, or governorate...'
                      }
                      className={`w-full rounded-lg border border-slate-300 bg-white py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none ${
                        lang === 'ar' ? 'pr-10 pl-3' : 'pl-10 pr-3'
                      }`}
                    />
                  </div>
                  <button
                    type="button"
                    data-discover-search-valuation-btn="true"
                    onClick={() =>
                      handleOpenDiscoverValue({
                        source: 'discover_list',
                        initialPurpose: doorFilter === 'have' ? 'have' : 'need',
                        initialQuery: searchQuery.trim(),
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/70 bg-amber-50/70 px-3 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100 whitespace-nowrap shrink-0 min-h-[38px]"
                  >
                    <Scale className="h-3.5 w-3.5 text-amber-700" />
                    <span>{lang === 'ar' ? 'اكتشف القيمة' : 'Discover Value'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
                  {(
                    [
                      { id: 'all', ar: 'الكل', en: 'All' },
                      { id: 'goods', ar: 'سلع وأصول', en: 'Goods' },
                      { id: 'saba', ar: 'سباو', en: 'Saba' },
                      { id: 'hamo', ar: 'همو', en: 'Hamo' },
                      { id: 'rahwan', ar: 'رهوان', en: 'Rahwan' },
                      { id: 'seneb', ar: 'سنب', en: 'Seneb' },
                      { id: 'sia', ar: 'سيا', en: 'Sia' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      data-track-filter={t.id}
                      aria-pressed={trackFilter === t.id}
                      onClick={() => setTrackFilter(t.id)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        trackFilter === t.id
                          ? 'bg-white text-slate-950 shadow-sm'
                          : 'text-slate-600 hover:text-slate-950'
                      }`}
                    >
                      {lang === 'ar' ? t.ar : t.en}
                    </button>
                  ))}
                </div>
              </div>

              {/* Private AI Engine Search Activation + In-App Updates Strip (Zero Auto-Publishing) */}
              <div className="rounded-xl border border-amber-500/35 bg-[#0B1528] p-4 text-white space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 max-w-2xl">
                    <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#F5D061]">
                      <Cpu className="h-3.5 w-3.5" />
                      <span>
                        {lang === 'ar'
                          ? 'تفعيل محرك الذكاء الاصطناعي لبحثك الحالي (خاص بحسابك فقط)'
                          : 'Activate AI Opportunity Engine for Your Current Search (Account-Private)'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {lang === 'ar'
                        ? 'اكتب ما تبحث عنه في خانة البحث أعلاه ثم فعّل المحرك لاكتشاف الفرص والدوائر والبدائل المشروطة دون نشر إعلان عام تلقائياً.'
                        : 'Type what you need in the search bar above and activate the engine to discover matches, circles, and alternatives without auto-publishing a public listing.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {engineUpdates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setUpdatesPanelOpen((v) => !v);
                          if (engineUnreadCount > 0) void handleMarkEngineUpdatesRead();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/15"
                      >
                        <Bell className="h-3.5 w-3.5 text-[#F5D061]" />
                        <span>
                          {lang === 'ar' ? 'مستجدات المحرك' : 'Engine Updates'}
                          {engineUnreadCount > 0 ? ` (${engineUnreadCount})` : ''}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      data-activate-private-search="true"
                      disabled={activatingSearchEngine}
                      onClick={async () => {
                        const q = searchQuery.trim();
                        if (!q) {
                          showToast(
                            lang === 'ar'
                              ? 'اكتب ما تبحث عنه في خانة البحث أولاً ثم اضغط «تفعيل الذكاء الاصطناعي لهذا الطلب».'
                              : 'Type your query in the search bar first, then click Activate AI for This Request.'
                          );
                          return;
                        }
                        setActivatingSearchEngine(true);
                        try {
                          const run = await handleActivatePrivateSearch({
                            query: q,
                            door: doorFilter === 'all' ? 'need' : doorFilter,
                            track: trackFilter,
                          });
                          if (run) setActiveDiscoverSearchRunId(run.id);
                        } finally {
                          setActivatingSearchEngine(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-2 text-xs font-extrabold text-[#0B1528] hover:bg-[#F5D061] disabled:opacity-60 whitespace-nowrap"
                    >
                      {activatingSearchEngine ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {lang === 'ar'
                          ? 'تفعيل الذكاء الاصطناعي لهذا الطلب'
                          : 'Activate AI for This Request'}
                      </span>
                    </button>
                  </div>
                </div>

                {updatesPanelOpen && engineUpdates.length > 0 && (
                  <div className="border-t border-white/10 pt-3 space-y-2">
                    <div className="text-[11px] font-semibold text-slate-300">
                      {lang === 'ar'
                        ? 'مستجدات داخل التطبيق فقط (إشعارات Push / SMS / البريد الخارجية غير مفعّلة في هذه النسخة):'
                        : 'In-app updates only (external Push / SMS / Email notifications are not configured in this release):'}
                    </div>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {engineUpdates.slice(0, 6).map((u) => (
                        <div
                          key={u.id}
                          className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs"
                        >
                          <div className="font-bold text-amber-200">
                            {lang === 'ar' ? u.titleAr : u.titleEn}
                          </div>
                          <div className="text-[11px] text-slate-300">
                            {lang === 'ar' ? u.detailAr : u.detailEn}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {activeDiscoverSearchRunId &&
                (() => {
                  const activeSearchRun = engineRuns.find((r) => r.id === activeDiscoverSearchRunId);
                  if (!activeSearchRun) return null;
                  return (
                    <EngineRunPanel
                      lang={lang}
                      run={activeSearchRun}
                      busyAction={busyEngineRunId === activeSearchRun.id}
                      onPause={async (id) => {
                        setBusyEngineRunId(id);
                        try {
                          await handleControlEngineRun(id, 'pause');
                        } finally {
                          setBusyEngineRunId(null);
                        }
                      }}
                      onResume={async (id) => {
                        setBusyEngineRunId(id);
                        try {
                          await handleControlEngineRun(id, 'resume');
                        } finally {
                          setBusyEngineRunId(null);
                        }
                      }}
                      onFinish={async (id) => {
                        setBusyEngineRunId(id);
                        try {
                          await handleControlEngineRun(id, 'finish');
                        } finally {
                          setBusyEngineRunId(null);
                        }
                      }}
                      onEvaluate={async (id) => {
                        setBusyEngineRunId(id);
                        try {
                          await handleControlEngineRun(id, 'evaluate');
                        } finally {
                          setBusyEngineRunId(null);
                        }
                      }}
                      onAskNasihAboutRun={askNasih}
                    />
                  );
                })()}

              {/* 4. Registered Opportunities List (Loading / Error / Empty / Cards) */}
              {loading ? (
                <div
                  data-opportunities-loading="true"
                  className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3"
                >
                  {[1, 2, 3, 4, 5, 6].map((k) => (
                    <div
                      key={k}
                      className="h-56 rounded-xl border border-slate-200 bg-white animate-pulse"
                    />
                  ))}
                </div>
              ) : loadError || !snapshot ? (
                dataLoadErrorCard
              ) : filteredListings.length === 0 ? (
                <div
                  data-opportunities-empty="true"
                  className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-3"
                >
                  <p className="text-base font-semibold text-slate-900">
                    {lang === 'ar'
                      ? 'لا يوجد عرض مطابق حالياً في بيانات العرض'
                      : 'No matching listing found in demonstration records right now'}
                  </p>
                  <p className="text-sm text-slate-600 max-w-md mx-auto">
                    {lang === 'ar'
                      ? 'لا نخترع عروضاً غير موجودة. يمكنك إعادة ضبط الفلاتر، أو تسجيل احتياجك في القائمة الحالية، أو سؤال ناصح عن بدائل عملية.'
                      : 'We never invent listings. You can reset filters, record your need in the current list, or ask Nasih for practical alternatives.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {(searchQuery.trim() !== '' || trackFilter !== 'all' || doorFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={handleShowAllOpportunities}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        {lang === 'ar' ? 'عرض جميع الفرص' : 'Reset & Show All'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPostModalOpen(true)}
                      className="rounded-lg bg-[#0B1528] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      {lang === 'ar' ? 'سجّل حاجتك الآن' : 'Register Your Need'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        askNasih(
                          lang === 'ar'
                            ? `بحثت عن "${searchQuery}" ولم أجد عرضاً مطابقاً. كيف تساعدني؟`
                            : `I searched for "${searchQuery}" and found no match. How can you help?`
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {lang === 'ar' ? 'استشر ناصح' : 'Consult Nasih'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {filteredListings.map((item) => {
                    const doorText =
                      item.door === 'have'
                        ? lang === 'ar'
                          ? 'عندي'
                          : 'I Have'
                        : item.door === 'need'
                          ? lang === 'ar'
                            ? 'محتاج'
                            : 'I Need'
                          : lang === 'ar'
                            ? 'عندي ومحتاج'
                            : 'Have & Need';

                    return (
                      <article
                        key={item.id}
                        className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 hover:border-slate-300 transition-colors"
                      >
                        <div>
                          {/* Quiet unboxed typographic metadata kicker + Quick View trigger */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                              <span className="font-semibold text-amber-800">{doorText}</span>
                              <span aria-hidden="true">·</span>
                              <span>{lang === 'ar' ? item.categoryAr : item.categoryEn}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {lang === 'ar' ? item.governorateAr : item.governorateEn}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setQuickViewItem(item)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-amber-500/60 hover:bg-amber-50/60 hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Eye className="h-3.5 w-3.5 text-amber-700" />
                              <span>{lang === 'ar' ? 'عرض ملخص' : 'Quick View'}</span>
                            </button>
                          </div>

                          <h3 className="mt-2 text-base font-bold leading-snug text-slate-900">
                            {lang === 'ar' ? item.titleAr : item.titleEn}
                              {item.isDemoData && <span data-demo-badge className="ms-2 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-950">{lang === 'ar' ? 'بيانات تجريبية' : 'Demo data'}</span>}
                              {item.availabilityStatus !== 'available' && <span className="ms-2 inline-block text-[10px] text-amber-800">{lang === 'ar' ? 'الإتاحة غير مؤكدة' : 'Availability unconfirmed'}</span>}
                          </h3>

                          {item.photos && item.photos.length > 0 && (
                            <div className="mt-2.5 flex items-center gap-2 overflow-x-auto">
                              {item.photos.slice(0, 3).map((src, idx) => (
                                <img
                                  key={idx}
                                  src={src}
                                  alt={lang === 'ar' ? item.titleAr : item.titleEn}
                                  className="h-16 w-20 rounded-lg border border-slate-200 object-cover shrink-0"
                                />
                              ))}
                            </div>
                          )}

                          <p className="mt-2 text-sm leading-relaxed text-slate-600 line-clamp-3">
                            {lang === 'ar' ? item.descriptionAr : item.descriptionEn}
                          </p>

                          {/* Exact Condition Preserved */}
                          {(item.conditionNoteAr || item.conditionNoteEn) && (
                            <p className="mt-2.5 text-xs font-medium text-slate-700 border-t border-slate-100 pt-2">
                              {lang === 'ar' ? item.conditionNoteAr : item.conditionNoteEn}
                            </p>
                          )}

                          {/* Specialized Track Transparency */}
                          {(item.providerQualificationsAr || item.cancellationRuleAr) && (
                            <div className="mt-2.5 border-t border-slate-100 pt-2 space-y-0.5 text-xs text-slate-500">
                              <div>
                                {lang === 'ar'
                                  ? item.providerQualificationsAr
                                  : item.providerQualificationsEn}
                              </div>
                              <div>
                                {lang === 'ar'
                                  ? item.cancellationRuleAr
                                  : item.cancellationRuleEn}
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="mt-4 border-t border-slate-100 pt-3.5 space-y-3">
                          {(() => {
                            const distanceLabel =
                              userCoords &&
                              hasCoordinates(item)
                                ? formatDistanceLabel(
                                    computeDistanceKm(
                                      userCoords.lat,
                                      userCoords.lng,
                                      item.lat,
                                      item.lng
                                    ),
                                    lang
                                  )
                                : null;

                            return (
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <div className="flex items-center gap-1.5 min-w-0 text-slate-600">
                                  <MapPin
                                    className="h-3.5 w-3.5 text-amber-700 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">
                                    {lang === 'ar' ? item.neighborhoodAr : item.neighborhoodEn} ·{' '}
                                    {lang === 'ar' ? item.ownerNameAr : item.ownerNameEn}
                                  </span>
                                  {distanceLabel ? (
                                    <>
                                      <span aria-hidden="true" className="text-slate-300 shrink-0">
                                        ·
                                      </span>
                                      <span
                                        data-distance-indicator="true"
                                        className="font-mono-num font-semibold text-emerald-700 whitespace-nowrap shrink-0"
                                        title={
                                          lang === 'ar'
                                            ? 'المسافة التقريبية من موقعك الحالي'
                                            : 'Approximate distance from your current location'
                                        }
                                      >
                                        {distanceLabel}
                                      </span>
                                    </>
                                  ) : geoStatus !== 'unsupported' ? (
                                    <>
                                      <span aria-hidden="true" className="text-slate-300 shrink-0">
                                        ·
                                      </span>
                                      <button
                                        type="button"
                                        data-locate-distance="true"
                                        disabled={geoStatus === 'locating'}
                                        onClick={() => requestUserLocation(true)}
                                        className="inline-flex items-center gap-1 font-medium text-sky-700 hover:text-sky-900 disabled:opacity-60 whitespace-nowrap shrink-0 transition-colors"
                                        title={
                                          lang === 'ar'
                                            ? 'احسب المسافة من موقعك الحالي'
                                            : 'Calculate distance from your current location'
                                        }
                                      >
                                        <LocateFixed className="h-3 w-3 shrink-0" />
                                        <span>
                                          {geoStatus === 'locating'
                                            ? lang === 'ar'
                                              ? 'تحديد...'
                                              : 'Locating...'
                                            : lang === 'ar'
                                              ? 'المسافة'
                                              : 'Distance'}
                                        </span>
                                      </button>
                                    </>
                                  ) : null}
                                </div>
                                {(() => {
                                  const displayValue =
                                    item.door === 'need'
                                      ? item.requesterBudgetNebu ?? item.valueNebu
                                      : item.ownerAskingPriceNebu ?? item.valueNebu;
                                  if (displayValue === null || displayValue === undefined) return null;
                                  return (
                                    <span className="font-mono-num font-bold text-slate-900 whitespace-nowrap shrink-0">
                                      {item.door === 'need'
                                        ? lang === 'ar'
                                          ? `ميزانية: ${displayValue.toLocaleString()} نبو`
                                          : `Budget: ${displayValue.toLocaleString()} Nebu`
                                        : `${displayValue.toLocaleString()} ${lang === 'ar' ? 'نبو' : 'Nebu'}`}
                                    </span>
                                  );
                                })()}
                              </div>
                            );
                          })()}

                          {/* Saved Non-Binding Market Guidance Summary (Batch-loaded — zero auto-fetch per card) */}
                          {(() => {
                            const savedSummary = listingValuationSummaries[item.id]?.find(
                              (s) => s.versionMatchesListing && s.range !== null
                            );
                            return (
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                {savedSummary?.range ? (
                                  <span className="text-slate-600 font-mono-num">
                                    {lang === 'ar'
                                      ? `استرشادي: ${savedSummary.range.minEgp.toLocaleString()}–${savedSummary.range.maxEgp.toLocaleString()} ج.م · غير ملزم`
                                      : `Guidance: ${savedSummary.range.minEgp.toLocaleString()}–${savedSummary.range.maxEgp.toLocaleString()} EGP · non-binding`}
                                    {savedSummary.lastSuccessAt
                                      ? ` · ${savedSummary.lastSuccessAt.slice(0, 10)}`
                                      : ''}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">
                                    {lang === 'ar'
                                      ? 'مقارنة السوق عند الطلب فقط'
                                      : 'Market check on demand'}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  data-compare-market-card-btn={item.id}
                                  onClick={() => setQuickViewItem(item)}
                                  className="inline-flex items-center gap-1 font-bold text-amber-800 hover:text-amber-950 whitespace-nowrap"
                                >
                                  <Scale className="h-3 w-3 shrink-0" />
                                  <span>{lang === 'ar' ? 'قارن بسعر السوق' : 'Compare Market'}</span>
                                </button>
                              </div>
                            );
                          })()}

                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => handleFocusOnMap(item, false)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-950 transition-colors whitespace-nowrap"
                              >
                                <MapPin className="h-3.5 w-3.5 text-amber-700" />
                                <span>{lang === 'ar' ? 'الخريطة' : 'Map'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleFocusOnMap(item, true)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-950 transition-colors whitespace-nowrap"
                              >
                                <Navigation className="h-3.5 w-3.5" />
                                <span>{lang === 'ar' ? 'الاتجاهات' : 'Route'}</span>
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                askNasih(
                                  lang === 'ar'
                                    ? `أخبرني أكثر عن "${item.titleAr}" في ${item.neighborhoodAr}، وهل يمكن دمجه في دائرة أو توافق مباشر؟`
                                    : `Tell me more about "${item.titleEn}" in ${item.neighborhoodEn}, and how it could fit a direct agreement or circle.`
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
                            >
                              <MessageCircle className="h-3.5 w-3.5 text-sky-700" />
                              <span>{lang === 'ar' ? 'ناقش مع ناصح' : 'Discuss with Nasih'}</span>
                            </button>
                          </div>

                          {/* Owner-only AI Engine activation / live status strip */}
                          {currentSession?.accountId &&
                            item.ownerAccountId === currentSession.accountId &&
                            (() => {
                              const existingRun = engineRuns.find(
                                (r) => r.targetType === 'listing' && r.listingId === item.id
                              );
                              if (existingRun) {
                                return (
                                  <div className="pt-2 border-t border-slate-100">
                                    <EngineRunPanel
                                      lang={lang}
                                      run={existingRun}
                                      compact
                                      busyAction={busyEngineRunId === existingRun.id}
                                      onPause={async (id) => {
                                        setBusyEngineRunId(id);
                                        try {
                                          await handleControlEngineRun(id, 'pause');
                                        } finally {
                                          setBusyEngineRunId(null);
                                        }
                                      }}
                                      onResume={async (id) => {
                                        setBusyEngineRunId(id);
                                        try {
                                          await handleControlEngineRun(id, 'resume');
                                        } finally {
                                          setBusyEngineRunId(null);
                                        }
                                      }}
                                      onFinish={async (id) => {
                                        setBusyEngineRunId(id);
                                        try {
                                          await handleControlEngineRun(id, 'finish');
                                        } finally {
                                          setBusyEngineRunId(null);
                                        }
                                      }}
                                      onEvaluate={async (id) => {
                                        setBusyEngineRunId(id);
                                        try {
                                          await handleControlEngineRun(id, 'evaluate');
                                        } finally {
                                          setBusyEngineRunId(null);
                                        }
                                      }}
                                      onAskNasihAboutRun={askNasih}
                                    />
                                  </div>
                                );
                              }
                              if (item.availabilityStatus !== 'available') return null;
                              const isActivating = activatingCardListingId === item.id;
                              return (
                                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                                  <button
                                    type="button"
                                    disabled={isActivating}
                                    onClick={async () => {
                                      setActivatingCardListingId(item.id);
                                      try {
                                        await handleActivateEngineForListing(item.id);
                                      } finally {
                                        setActivatingCardListingId(null);
                                      }
                                    }}
                                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0B1528] px-3 py-2 text-xs font-bold text-[#E8C97A] hover:bg-slate-800 disabled:opacity-60 transition-colors"
                                  >
                                    {isActivating ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <Cpu className="h-3.5 w-3.5" />
                                    )}
                                    <span>
                                      {lang === 'ar'
                                        ? 'تفعيل محرك الذكاء الاصطناعي'
                                        : 'Activate AI Engine'}
                                    </span>
                                  </button>
                                  <p className="text-[11px] leading-snug text-slate-500">
                                    {lang === 'ar'
                                      ? 'بتفعيل المحرك، يبدأ اكتشاف الفرص والدوائر المناسبة لهذا التسجيل ومتابعة المستجدات.'
                                      : 'Activating the engine starts discovering matching opportunities and circles and monitoring updates.'}
                                  </p>
                                </div>
                              );
                            })()}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : loading ? (
          <div className="space-y-5">
            {backToHomeBar}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((k) => (
                <div
                  key={k}
                  className="h-52 rounded-xl border border-slate-200 bg-white animate-pulse"
                />
              ))}
            </div>
          </div>
        ) : loadError || !snapshot ? (
          <div className="space-y-5">
            {backToHomeBar}
            {dataLoadErrorCard}
          </div>
        ) : activeTab === 'circles' ? (
          <div className="space-y-5">
            {backToHomeBar}
            <CirclesView
              lang={lang}
              role={role}
              accessTier={accessTier}
              canInteractCircles={permissions.canInteractCircles}
              circlesAnonymised={snapshot.circlesAnonymised}
              walletAvailableNebu={snapshot.wallet?.available ?? null}
              circles={snapshot.circles}
              onApproveCircle={handleApproveCircle}
              onSimulateReplacement={handleSimulateReplacement}
              onSubmitObjection={handleSubmitObjection}
              onAskNasih={askNasih}
              onRequestTierUpgrade={() => handleRequestVerification('circle_interaction')}
            />
          </div>
        ) : activeTab === 'map' ? (
          <div className="space-y-5">
            {backToHomeBar}
            <OpportunityMap
              lang={lang}
              listings={snapshot.listings}
              venues={snapshot.venues}
              focusedLocation={focusedMapLocation}
              userCoords={userCoords}
              onAskNasih={askNasih}
            />
          </div>
        ) : activeTab === 'paths' ? (
          <div className="space-y-5">
            {backToHomeBar}
            <PathsAndLogisticsView
              lang={lang}
              role={role}
              accessTier={accessTier}
              canPublishListing={permissions.canPublishListing}
              canInteractCircles={permissions.canInteractCircles}
              canTransactNebu={permissions.canTransactNebu}
              shipments={snapshot.shipments}
              maatOffers={snapshot.maatOffers}
              onAcceptInspection={handleAcceptInspection}
              onGenerateHandoverQr={handleGenerateHandoverQr}
              onConfirmDelivery={handleConfirmDelivery}
              onDecideMaat={handleDecideMaat}
              onAskNasih={askNasih}
              onFilterTrack={(track) => handleOpenTrackOpportunities(track)}
              onRequestTierUpgrade={() => handleRequestVerification('circle_interaction')}
            />
          </div>
        ) : (
          <div className="space-y-5">
            {backToHomeBar}
            <NebuWalletView
              lang={lang}
              accessTier={accessTier}
              verificationStatus={permissions.verificationStatus}
              canTransactNebu={permissions.canTransactNebu}
              wallet={snapshot.wallet}
              onAskNasih={askNasih}
              onTopUp={handleTopUpWallet}
              onOpenTransferDrawer={() => setTransferDrawerOpen(true)}
              onRequestTierUpgrade={() => handleRequestVerification('nebu_transaction')}
            />
          </div>
        )}
      </main></ViewErrorBoundary>

      {/* Refined Editorial Footer (Shown on Inner Pages, with clearance above BottomNavBar) */}
      {!isHomeView && (
        <footer className="mt-10 bg-[#0B1528] text-slate-200 border-t border-amber-400/20 pb-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 py-9 space-y-6">
            {/* Top Slogan & Quick Navigation Row */}
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between border-b border-white/10 pb-6">
              <div className="space-y-1.5">
                <div className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-snug">
                  <span className="text-[#F5D061]">
                    {lang === 'ar' ? 'نفع واستنفع:' : 'Benefit & Be Benefited:'}
                  </span>{' '}
                  <span className="text-white">
                    {lang === 'ar' ? 'الناس للناس' : 'People for People'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-300">
                  {lang === 'ar'
                    ? 'نحن جزء من الحل، وأنت صاحب القرار — طريق أوضح لتبادل القيمة والفرص مع من حولك.'
                    : 'Part of the solution; you decide — a clearer path to exchange value and opportunities around you.'}
                </p>
              </div>

              <nav
                aria-label={lang === 'ar' ? 'روابط التذييل السريعة' : 'Footer Quick Links'}
                className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm font-medium text-slate-300"
              >
                {(
                  [
                    { id: 'home', ar: 'الرئيسية', en: 'Home' },
                    { id: 'discover', ar: 'الفرص', en: 'Opportunities' },
                    { id: 'circles', ar: 'الدوائر', en: 'Circles' },
                    { id: 'map', ar: 'الخريطة', en: 'Map' },
                    { id: 'paths', ar: 'المسارات ووبوتي', en: 'Paths & Waboti' },
                    { id: 'nebu', ar: 'محفظة نبو', en: 'Nebu Wallet' },
                  ] as const
                ).map((nav) => (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => handleNavigateTab(nav.id)}
                    className="hover:text-[#F5D061] transition-colors whitespace-nowrap"
                  >
                    {lang === 'ar' ? nav.ar : nav.en}
                  </button>
                ))}
              </nav>
            </div>

            {/* Bottom Disclosure Row */}
            <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between text-xs text-slate-400">
              <div className="flex items-center gap-2.5">
                <Users className="h-4 w-4 text-[#F5D061] shrink-0" />
                <span>
                  {lang === 'ar'
                    ? 'حاجاتي ومحتاجاتي — نموذج تجريبي ببيانات عرض (الموقع التجريبي المخطط: مارس 2027 · إطلاق التطبيق المخطط: أغسطس 2027).'
                    : 'Hagati & Mehtagati — Trial prototype using demonstration data (Planned web trial: March 2027 · Planned app launch: August 2027).'}
                </span>
              </div>
              <div className="flex items-center gap-4 shrink-0 text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{lang === 'ar' ? 'قرارك بيدك دائماً' : 'Your decision always'}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#F5D061]" />
                  <span>{lang === 'ar' ? 'حاجاتي ومحتاجاتي · ناصح' : 'Hagati & Mehtagati · Nasih'}</span>
                </span>
              </div>
            </div>
          </div>
        </footer>
      )}

      {/* Persistent 5-Tab Bottom Navigation Bar (never adds a 6th tab) */}
      <BottomNavBar
        lang={lang}
        activeTab={activeTab === 'discover_value' ? 'home' : activeTab}
        isDarkTheme={isHomeView}
        onSelectTab={handleBottomNavSelect}
      />

      {/* Compact Quick View ('عرض ملخص') Modal */}
      {quickViewItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'ar' ? 'عرض ملخص للفرصة' : 'Opportunity Quick View'}
          onClick={() => setQuickViewItem(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl"
          >
            {/* Compact Header */}
            <div className="flex items-start justify-between gap-3 bg-[#0B1528] px-5 py-4 text-white">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#F5D061]">
                  <span>
                    {quickViewItem.door === 'have'
                      ? lang === 'ar'
                        ? 'عندي'
                        : 'I Have'
                      : quickViewItem.door === 'need'
                        ? lang === 'ar'
                          ? 'محتاج'
                          : 'I Need'
                        : lang === 'ar'
                          ? 'عندي ومحتاج'
                          : 'Have & Need'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-300 font-normal">
                    {lang === 'ar' ? quickViewItem.ownerNameAr : quickViewItem.ownerNameEn}
                  </span>
                </div>
                <h3 className="text-base font-bold leading-snug text-white">
                  {lang === 'ar' ? quickViewItem.titleAr : quickViewItem.titleEn}
                {quickViewItem.isDemoData && <span data-demo-badge className="ms-2 rounded bg-amber-100 p-1 text-xs text-amber-950">{lang === 'ar' ? 'بيانات تجريبية' : 'Demo data'}</span>}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickViewItem(null)}
                aria-label={lang === 'ar' ? 'إغلاق الملخص' : 'Close Quick View'}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3 Core Essentials Grid: الموقع · القيمة · المسار */}
            <div className="p-5 space-y-4">
              {quickViewItem.photos && quickViewItem.photos.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {quickViewItem.photos.slice(0, 4).map((src, idx) => (
                    <img
                      key={idx}
                      src={src}
                      alt={lang === 'ar' ? quickViewItem.titleAr : quickViewItem.titleEn}
                      className="h-20 w-24 rounded-lg border border-slate-200 object-cover shrink-0"
                    />
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {/* الموقع */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                    <MapPin className="h-3.5 w-3.5 text-amber-700" />
                    <span>{lang === 'ar' ? 'الموقع' : 'Location'}</span>
                  </div>
                  <div className="mt-1.5 text-xs font-bold text-slate-900">
                    {lang === 'ar' ? quickViewItem.governorateAr : quickViewItem.governorateEn}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {lang === 'ar' ? quickViewItem.neighborhoodAr : quickViewItem.neighborhoodEn}
                  </div>
                </div>

                {/* القيمة / الميزانية */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                    <Wallet className="h-3.5 w-3.5 text-emerald-700" />
                    <span>
                      {quickViewItem.door === 'need'
                        ? lang === 'ar'
                          ? 'ميزانية صاحب الاحتياج'
                          : 'Requester Budget'
                        : lang === 'ar'
                          ? 'سعر صاحب العرض'
                          : 'Owner Asking Price'}
                    </span>
                  </div>
                  <div className="mt-1.5 font-mono-num text-xs font-bold text-slate-900">
                    {(() => {
                      const val =
                        quickViewItem.door === 'need'
                          ? quickViewItem.requesterBudgetNebu ?? quickViewItem.valueNebu
                          : quickViewItem.ownerAskingPriceNebu ?? quickViewItem.valueNebu;
                      return val !== null && val !== undefined
                        ? `${val.toLocaleString()} ${lang === 'ar' ? 'نبو' : 'Nebu'}`
                        : lang === 'ar'
                          ? 'مرنة للتفاوض'
                          : 'Open / Flexible';
                    })()}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {quickViewItem.valueNebu !== null
                      ? lang === 'ar'
                        ? 'محدد من صاحب التسجيل'
                        : 'Set by listing owner'
                      : lang === 'ar'
                        ? 'حسب اتفاق الطرفين'
                        : 'By mutual consent'}
                  </div>
                </div>

                {/* المسار */}
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                    <Layers className="h-3.5 w-3.5 text-sky-700" />
                    <span>{lang === 'ar' ? 'المسار' : 'Track'}</span>
                  </div>
                  <div className="mt-1.5 text-xs font-bold text-slate-900">
                    {lang === 'ar'
                      ? trackLabels[quickViewItem.track].ar
                      : trackLabels[quickViewItem.track].en}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    {quickViewItem.requiresShipping
                      ? lang === 'ar'
                        ? 'يدعم شحن وبوتي'
                        : 'Waboti shipping eligible'
                      : lang === 'ar'
                        ? 'خدمة / بدون شحن'
                        : 'Direct / No shipping'}
                  </div>
                </div>
              </div>

              {/* Time Window + Condition Note */}
              <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                <div className="flex items-center gap-1.5 text-slate-600">
                  <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span>
                    {lang === 'ar' ? quickViewItem.timeWindowAr : quickViewItem.timeWindowEn}
                  </span>
                </div>
                {(quickViewItem.conditionNoteAr || quickViewItem.conditionNoteEn) && (
                  <p className="rounded-lg bg-amber-50/70 px-3 py-2 text-xs font-medium text-amber-950 border border-amber-200/70">
                    {lang === 'ar' ? quickViewItem.conditionNoteAr : quickViewItem.conditionNoteEn}
                  </p>
                )}
              </div>

              {/* On-Demand Market Comparison Section (Read-only for viewers — never edits owner's price) */}
              <div className="space-y-2.5 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    <Scale className="h-4 w-4 text-[#B8860B]" />
                    <span>
                      {lang === 'ar'
                        ? 'مقارنة بسعر السوق (استرشادية وغير ملزمة)'
                        : 'Market Comparison (Non-binding Guidance)'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-quickview-compare-btn="true"
                      disabled={quickViewValuationLoading}
                      onClick={() => void handleCompareQuickViewListing(quickViewItem, false)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0B1528] px-3 py-1.5 text-[11px] font-bold text-[#F5D061] hover:bg-slate-800 disabled:opacity-60"
                    >
                      {quickViewValuationLoading ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Scale className="h-3 w-3" />
                      )}
                      <span>{lang === 'ar' ? 'قارن بسعر السوق' : 'Compare Market'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = quickViewItem;
                        setQuickViewItem(null);
                        handleOpenDiscoverValue({
                          source: 'quick_view',
                          listingId: target.id,
                          initialPurpose: target.door === 'need' ? 'need' : 'have',
                          initialQuery: lang === 'ar' ? target.titleAr : target.titleEn,
                          initialDescription:
                            lang === 'ar' ? target.descriptionAr : target.descriptionEn,
                          initialConditionNote:
                            lang === 'ar' ? target.conditionNoteAr : target.conditionNoteEn,
                          initialGovernorate: target.governorateAr,
                          initialNeighborhood: target.neighborhoodAr,
                          initialProposedValue: target.valueNebu,
                        });
                      }}
                      className="text-[11px] font-semibold text-sky-800 hover:underline"
                    >
                      {lang === 'ar' ? 'فتح في اكتشف القيمة' : 'Open Discover Value'}
                    </button>
                  </div>
                </div>

                {(quickViewValuationLoading || quickViewValuation) && (
                  <ValuationResultCard
                    lang={lang}
                    compact
                    record={quickViewValuation}
                    loading={quickViewValuationLoading}
                    onRefresh={() => void handleCompareQuickViewListing(quickViewItem, true)}
                  />
                )}
              </div>

              {/* Compact Quick Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const target = quickViewItem;
                      setQuickViewItem(null);
                      handleFocusOnMap(target, false);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-950"
                  >
                    <MapPin className="h-3.5 w-3.5 text-amber-700" />
                    <span>{lang === 'ar' ? 'الخريطة' : 'Map'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = quickViewItem;
                      setQuickViewItem(null);
                      handleFocusOnMap(target, true);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-950"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    <span>{lang === 'ar' ? 'الاتجاهات' : 'Route'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const target = quickViewItem;
                    setQuickViewItem(null);
                    askNasih(
                      lang === 'ar'
                        ? `أخبرني أكثر عن "${target.titleAr}" في ${target.neighborhoodAr}، وهل يمكن دمجه في دائرة أو توافق مباشر؟`
                        : `Tell me more about "${target.titleEn}" in ${target.neighborhoodEn}, and how it could fit a direct agreement or circle.`
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-[#F5D061]" />
                  <span>{lang === 'ar' ? 'ناقش مع ناصح' : 'Discuss with Nasih'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Post Listing Modal */}
      <PostListingModal
        lang={lang}
        accessTier={accessTier}
        canPublish={permissions.canPublishListing}
        isOpen={postModalOpen}
        onClose={() => setPostModalOpen(false)}
        onUpgradeToPhone={() => {
          setPostModalOpen(false);
          handleRequestVerification('publish_listing');
        }}
        onSubmit={handlePublishListing}
        engineRuns={engineRuns}
        onActivateEngine={handleActivateEngineForListing}
        onControlEngineRun={handleControlEngineRun}
      />

      {/* Nebu Balance Transfer Drawer */}
      <NebuTransferDrawer
        isOpen={transferDrawerOpen}
        onClose={() => setTransferDrawerOpen(false)}
        lang={lang}
        accessTier={accessTier}
        canTransactNebu={permissions.canTransactNebu}
        availableBalance={snapshot?.wallet?.available ?? 0}
        onTransfer={handleNebuTransfer}
        suggestedRecipients={suggestedTransferRecipients}
        onRequestTierUpgrade={() => {
          setTransferDrawerOpen(false);
          handleRequestVerification('nebu_transaction');
        }}
      />

      {/* Auth, Consent & Graduated Verification Modal */}
      <AuthConsentModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        lang={lang}
        session={currentSession}
        initialFocus={authModalFocus}
        onRegister={handleRegisterUser}
        onVerifyPhone={handleVerifyPhone}
        onSubmitKyc={handleSubmitKyc}
        onLogout={handleLogout}
      />

      {/* Isolated Championship Demonstration Mode Control Panel */}
      <DemoControlPanel
        isOpen={capabilities.demoEnabled && demoPanelOpen}
        onClose={() => setDemoPanelOpen(false)}
        lang={lang}
        session={currentSession}
        onSwitchDemoState={handleSwitchDemoState}
        onExitDemoMode={handleExitDemoMode}
      />
    </div>
    {nasihWidget}
    </>
  );
}
