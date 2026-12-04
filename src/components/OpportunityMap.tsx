import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Car,
  ChevronDown,
  ChevronUp,
  Compass,
  Footprints,
  LocateFixed,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  RotateCcw,
  Route as RouteIcon,
  SlidersHorizontal,
  Wrench,
  X,
} from 'lucide-react';
import type { DoorType, Lang, ListingItem, MeetingVenue, TrackType } from '../types.ts';
import { hasCoordinates } from '../utils/geography.ts';
import { geolocationErrorMessage, LOCATION_REQUEST_OPTIONS } from '../utils/geolocation.ts';
import { ViewErrorBoundary } from './ViewErrorBoundary.tsx';

type MapCategoryFilter = 'all' | 'goods' | 'services';
type MapDoorFilter = 'all' | DoorType;
type MapServiceTrackFilter = 'all' | Exclude<TrackType, 'goods'>;

const SERVICE_TRACK_OPTIONS: Array<{
  id: MapServiceTrackFilter;
  ar: string;
  en: string;
}> = [
  { id: 'all', ar: 'كل الخدمات', en: 'All Services' },
  { id: 'general', ar: 'عام — منافع مفتوحة', en: 'General — Open Offerings' },
  { id: 'saba', ar: 'سباو — تعليم', en: 'Saba — Education' },
  { id: 'rahwan', ar: 'رهوان — صيانة', en: 'Rahwan — Repair' },
  { id: 'hamo', ar: 'همو — مهارات وسعة', en: 'Hamo — Skills & Rides' },
  { id: 'seneb', ar: 'سنب — صحي', en: 'Seneb — Health' },
  { id: 'sia', ar: 'سيا — هندسي', en: 'Sia — Engineering' },
];

function matchesMapCategory(
  item: ListingItem,
  category: MapCategoryFilter,
  serviceTrack: MapServiceTrackFilter
): boolean {
  if (category === 'goods') return item.track === 'goods';
  if (category === 'services') {
    if (item.track === 'goods') return false;
    return serviceTrack === 'all' || item.track === serviceTrack;
  }
  return true;
}

export interface MapPoint {
  lat: number;
  lng: number;
  labelAr: string;
  labelEn: string;
}

export interface FocusedMapLocation {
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
}

interface OpportunityMapProps {
  lang: Lang;
  listings: ListingItem[];
  venues: MeetingVenue[];
  focusedLocation?: FocusedMapLocation | null;
  userCoords?: { lat: number; lng: number } | null;
  onAskNasih: (prompt: string) => void;
}

interface RouteSummary {
  distanceMeters: number;
  durationMillis: number;
  steps: Array<{ instruction: string; distanceMeters?: number }>;
}

const EGYPT_HUBS = [
  { id: 'maadi', ar: 'المعادي — القاهرة', en: 'Maadi — Cairo', lat: 29.9628, lng: 31.2698, zoom: 13 },
  { id: 'cairo', ar: 'وسط البلد — القاهرة', en: 'Downtown Cairo', lat: 30.0444, lng: 31.2357, zoom: 11 },
  { id: 'giza', ar: 'الدقي والجيزة', en: 'Dokki & Giza', lat: 30.0385, lng: 31.2118, zoom: 12 },
  { id: 'alex', ar: 'سموحة — الإسكندرية', en: 'Smouha — Alexandria', lat: 31.2156, lng: 29.9422, zoom: 12 },
  { id: 'mansoura', ar: 'المنصورة — الدقهلية', en: 'Mansoura — Dakahlia', lat: 31.0409, lng: 31.3785, zoom: 13 },
];

function computeHaversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

const MapCameraController: React.FC<{ target: { lat: number; lng: number; zoom?: number } | null }> = ({
  target,
}) => {
  const map = useMap();
  useEffect(() => {
    if (!map || !target) return;
    map.panTo({ lat: target.lat, lng: target.lng });
    if (target.zoom) {
      map.setZoom(target.zoom);
    }
  }, [map, target]);
  return null;
};

interface MapPolyline {
  setMap(map: unknown): void;
  setOptions(options: Record<string, unknown>): void;
}

/**
 * Modern Routes API controller using useMapsLibrary('routes') + Route.computeRoutes()
 * Strictly avoids legacy DirectionsService / DirectionsRenderer and browser CORS issues.
 */
const RoutesPolylineController: React.FC<{
  origin: MapPoint | null;
  destination: MapPoint | null;
  travelMode: 'DRIVING' | 'WALKING';
  onResult: (summary: RouteSummary | null, error: string | null, loading: boolean) => void;
}> = ({ origin, destination, travelMode, onResult }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<MapPolyline[]>([]);

  useEffect(() => {
    // Cleanup previous polylines
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    if (!routesLib || !map || !origin || !destination) {
      onResult(null, null, false);
      return;
    }

    let cancelled = false;
    onResult(null, null, true);

    const request = {
      origin: { lat: origin.lat, lng: origin.lng },
      destination: { lat: destination.lat, lng: destination.lng },
      travelMode,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
    };

    if (typeof (routesLib as any)?.Route?.computeRoutes !== 'function') {
      onResult(null, 'Route calculation is unavailable / حساب المسار غير متاح حالياً.', false);
      return;
    }
    (routesLib.Route as any)
      .computeRoutes(request)
      .then(({ routes }: { routes: any[] }) => {
        if (cancelled) return;
        if (!routes || routes.length === 0) {
          onResult(null, 'No direct route found between these points.', false);
          return;
        }

        const primaryRoute = routes[0];
        if (typeof primaryRoute.createPolylines === 'function') {
          const newPolylines: MapPolyline[] = primaryRoute.createPolylines();
          newPolylines.forEach((polyline) => {
            polyline.setOptions({
              strokeColor: '#0284C7',
              strokeWeight: 6,
              strokeOpacity: 0.9,
            });
            polyline.setMap(map);
          });
          polylinesRef.current = newPolylines;
        }

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        const rawSteps = primaryRoute.legs?.[0]?.steps ?? [];
        const steps = Array.isArray(rawSteps)
          ? rawSteps
              .map((s: any) => ({
                instruction:
                  s.instructions ||
                  s.navigationInstruction?.instructions ||
                  '',
                distanceMeters: s.distanceMeters,
              }))
              .filter((s: { instruction: string }) => s.instruction.length > 0)
              .slice(0, 8)
          : [];

        onResult(
          {
            distanceMeters: primaryRoute.distanceMeters ?? 0,
            durationMillis: primaryRoute.durationMillis ?? 0,
            steps,
          },
          null,
          false
        );
      })
      .catch((err: any) => {
        if (cancelled) return;
        const msg = String(err?.message || err || '');
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429') ||
          msg.includes('Quota')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onResult(null, msg || 'Unable to compute route right now.', false);
      });

    return () => {
      cancelled = true;
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [routesLib, map, origin, destination, travelMode, onResult]);

  return null;
};

const ListingPinMarker: React.FC<{
  item: ListingItem;
  lang: Lang;
  distanceKm: number;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onRouteTo: () => void;
  onSetAsOrigin: () => void;
  onAskNasih: (prompt: string) => void;
}> = ({
  item,
  lang,
  distanceKm,
  isSelected,
  onSelect,
  onClose,
  onRouteTo,
  onSetAsOrigin,
  onAskNasih,
}) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  const pinBg =
    item.door === 'have'
      ? '#0B1528'
      : item.door === 'need'
        ? '#0284C7'
        : '#B8860B';

  const doorLabel =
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
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: item.lat, lng: item.lng }}
        onClick={onSelect}
        title={lang === 'ar' ? item.titleAr : item.titleEn}
      >
        <Pin
          background={pinBg}
          borderColor="#FFFFFF"
          glyphColor="#FFFFFF"
          scale={isSelected ? 1.25 : 1.05}
        />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose} maxWidth={300}>
          <div className="p-1 text-slate-900" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <div className="text-[11px] font-medium text-slate-500">
              {doorLabel} · {lang === 'ar' ? item.categoryAr : item.categoryEn} ·{' '}
              <span className="font-mono-num text-slate-700">
                {distanceKm} {lang === 'ar' ? 'كم' : 'km'}
              </span>
            </div>
            <h4 className="mt-1 text-sm font-bold leading-snug text-slate-900">
              {lang === 'ar' ? item.titleAr : item.titleEn}
            </h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {lang === 'ar' ? item.neighborhoodAr : item.neighborhoodEn} ·{' '}
              {lang === 'ar' ? item.ownerNameAr : item.ownerNameEn}
            </p>
            {item.valueNebu !== null && (
              <div className="mt-1.5 font-mono-num text-xs font-semibold text-amber-800">
                {item.valueNebu.toLocaleString()} {lang === 'ar' ? 'نبو' : 'Nebu'}
              </div>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onRouteTo}
                className="inline-flex items-center gap-1 rounded-md bg-sky-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-800 transition-colors whitespace-nowrap"
              >
                <Navigation className="h-3 w-3" />
                {lang === 'ar' ? 'الاتجاهات والمسافة' : 'Directions'}
              </button>
              <button
                type="button"
                onClick={onSetAsOrigin}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                {lang === 'ar' ? 'كنقطة بداية' : 'Set Origin'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onAskNasih(
                    lang === 'ar'
                      ? `احكيلي أكتر عن فرصة "${item.titleAr}" في ${item.neighborhoodAr} (على بُعد ${distanceKm} كم) وهل تناسب دائرة؟`
                      : `Tell me more about "${item.titleEn}" in ${item.neighborhoodEn} (${distanceKm} km away) and whether it fits a circle.`
                  )
                }
                className="inline-flex items-center gap-1 rounded-md bg-[#0B1528] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <MessageCircle className="h-3 w-3" />
                {lang === 'ar' ? 'اسأل ناصح' : 'Ask Nasih'}
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const VenuePinMarker: React.FC<{
  venue: MeetingVenue;
  lang: Lang;
  distanceKm: number;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onRouteTo: () => void;
  onAskNasih: (prompt: string) => void;
}> = ({ venue, lang, distanceKm, isSelected, onSelect, onClose, onRouteTo, onAskNasih }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: venue.lat, lng: venue.lng }}
        onClick={onSelect}
        title={lang === 'ar' ? venue.nameAr : venue.nameEn}
      >
        <Pin
          background="#15803D"
          borderColor="#FFFFFF"
          glyphColor="#FFFFFF"
          scale={isSelected ? 1.25 : 1.0}
        />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose} maxWidth={290}>
          <div className="p-1 text-slate-900" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <div className="text-[11px] font-medium text-emerald-700">
              {venue.type === 'waboti_hub'
                ? lang === 'ar'
                  ? 'مركز معاينة وبوتي'
                  : 'Waboti Inspection Hub'
                : lang === 'ar'
                  ? 'مساحة لقاء وتفاوض'
                  : 'Negotiation & Meeting Space'}{' '}
              · <span className="font-mono-num">{distanceKm} {lang === 'ar' ? 'كم' : 'km'}</span>
            </div>
            <h4 className="mt-1 text-sm font-bold text-slate-900">
              {lang === 'ar' ? venue.nameAr : venue.nameEn}
            </h4>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              {lang === 'ar' ? venue.purposeAr : venue.purposeEn}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onRouteTo}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 transition-colors whitespace-nowrap"
              >
                <Navigation className="h-3 w-3" />
                {lang === 'ar' ? 'احسب المسار' : 'Get Directions'}
              </button>
              <button
                type="button"
                onClick={() =>
                  onAskNasih(
                    lang === 'ar'
                      ? `ما الأماكن العامة والمواصلات القريبة من ${venue.nameAr} (${venue.areaAr})؟`
                      : `What nearby public landmarks and transit are around ${venue.nameEn} (${venue.areaEn})?`
                  )
                }
                className="inline-flex items-center gap-1 rounded-md bg-[#0B1528] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <MessageCircle className="h-3 w-3" />
                {lang === 'ar' ? 'اسأل ناصح' : 'Ask Nasih'}
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

const ExternalPlacePinMarker: React.FC<{
  place: FocusedMapLocation;
  lang: Lang;
  distanceKm: number;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onRouteTo: () => void;
}> = ({ place, lang, distanceKm, isSelected, onSelect, onClose, onRouteTo }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const providerLabel =
    place.provider === 'openstreetmap'
      ? 'OpenStreetMap'
      : 'Google Places API (New)';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: place.lat, lng: place.lng }}
        onClick={onSelect}
        title={place.label || (lang === 'ar' ? 'مرجع خارجي' : 'External Business')}
      >
        <Pin
          background="#6D28D9"
          borderColor="#FFFFFF"
          glyphColor="#FFFFFF"
          scale={isSelected ? 1.3 : 1.15}
        />
      </AdvancedMarker>
      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onClose} maxWidth={310}>
          <div className="p-1 text-slate-900" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
            <div className="inline-block rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-900">
              {lang === 'ar'
                ? 'نشاط خارجي — ليس عضواً مسجلاً بالمنصة'
                : 'External Business — Not a Platform Member'}
            </div>
            <h4 className="mt-1.5 text-sm font-bold leading-snug text-slate-900">
              {place.label || (lang === 'ar' ? 'نشاط خارجي' : 'External Business')}
            </h4>
            {place.address && (
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{place.address}</p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
              <span className="font-mono-num font-semibold">
                {distanceKm} {lang === 'ar' ? 'كم' : 'km'}
              </span>
              {place.phone && <span className="font-mono-num">· {place.phone}</span>}
            </div>
            <div className="mt-1 text-[10px] text-slate-500">
              {lang === 'ar' ? `المصدر: ${providerLabel}` : `Source: ${providerLabel}`}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={onRouteTo}
                className="inline-flex items-center gap-1 rounded-md bg-violet-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-800 transition-colors whitespace-nowrap"
              >
                <Navigation className="h-3 w-3" />
                {lang === 'ar' ? 'المسار والاتجاهات' : 'Directions'}
              </button>
              {place.uri && (
                <a
                  href={place.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  {lang === 'ar' ? 'فتح في الخرائط' : 'Open Maps'}
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const OpportunityMap: React.FC<OpportunityMapProps> = ({
  lang,
  listings,
  venues,
  focusedLocation,
  userCoords,
  onAskNasih,
}) => {
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [mapAttempt, setMapAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setApiKey(null); setMapFailed(false);
    fetch('/api/runtime-config', { signal: controller.signal }).then(r => { if (!r.ok) throw new Error(); return r.json(); }).then(data => {
      if (!controller.signal.aborted) setApiKey(data.mapsConfigured === true && typeof data.browserMapsKey === 'string' ? data.browserMapsKey : null);
    }).catch(() => { if (!controller.signal.aborted) setMapFailed(true); });
    const fail = () => setMapFailed(true);
    window.addEventListener('gmp-auth-failed', fail);
    window.addEventListener('gmp-quota-exceeded', fail);
    return () => { controller.abort(); window.removeEventListener('gmp-auth-failed', fail); window.removeEventListener('gmp-quota-exceeded', fail); };
  }, [mapAttempt]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [layerFilter, setLayerFilter] = useState<'all' | 'listings' | 'venues'>('all');
  const [categoryFilter, setCategoryFilter] = useState<MapCategoryFilter>('all');
  const [serviceTrackFilter, setServiceTrackFilter] = useState<MapServiceTrackFilter>('all');
  const [doorFilter, setDoorFilter] = useState<MapDoorFilter>('all');
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(true);
  const [sortByNearest, setSortByNearest] = useState(true);
  const [cameraTarget, setCameraTarget] = useState<{ lat: number; lng: number; zoom?: number } | null>(
    null
  );

  // Origin & Directions state (uses real browser GPS if already granted; otherwise an explicit Cairo map reference hub)
  const [originPoint, setOriginPoint] = useState<MapPoint>(() =>
    userCoords
      ? {
          lat: userCoords.lat,
          lng: userCoords.lng,
          labelAr: 'موقعي الحالي (GPS)',
          labelEn: 'My Current Location (GPS)',
        }
      : {
          lat: 29.9628,
          lng: 31.2698,
          labelAr: 'المعادي — نقطة بداية مرجعية',
          labelEn: 'Maadi — Map Reference Origin',
        }
  );
  const [destinationPoint, setDestinationPoint] = useState<MapPoint | null>(null);
  const [travelMode, setTravelMode] = useState<'DRIVING' | 'WALKING'>('DRIVING');
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);

  useEffect(() => {
    if (!focusedLocation) return;
    setCameraTarget({ lat: focusedLocation.lat, lng: focusedLocation.lng, zoom: 14 });
    if (focusedLocation.isExternalBusiness) {
      setSelectedId('focused-external');
    }
    if (focusedLocation.autoRoute) {
      if (userCoords) {
        setOriginPoint({
          lat: userCoords.lat,
          lng: userCoords.lng,
          labelAr: 'موقعي الحالي (GPS)',
          labelEn: 'My Current Location (GPS)',
        });
      }
      setDestinationPoint({
        lat: focusedLocation.lat,
        lng: focusedLocation.lng,
        labelAr: focusedLocation.label || 'الوجهة المختارة',
        labelEn: focusedLocation.label || 'Selected Destination',
      });
    }
  }, [focusedLocation, userCoords]);

  const handleUseMyGps = () => {
    if (gpsLoading) return;
    if (!('geolocation' in navigator)) {
      setGpsStatus(
        lang === 'ar'
          ? 'تحديد الموقع غير مدعوم في هذا المتصفح.'
          : 'Geolocation is not supported in this browser.'
      );
      return;
    }
    setGpsLoading(true);
    setGpsStatus(lang === 'ar' ? 'جارٍ تحديد موقعك...' : 'Locating your position...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const pt: MapPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          labelAr: 'موقعي الحالي (GPS)',
          labelEn: 'My Current Location (GPS)',
        };
        setOriginPoint(pt);
        setCameraTarget({ lat: pt.lat, lng: pt.lng, zoom: 13 });
        setGpsStatus(null);
        setGpsLoading(false);
      },
      (error) => {
        setGpsStatus(geolocationErrorMessage(error.code, lang));
        setGpsLoading(false);
      },
      LOCATION_REQUEST_OPTIONS
    );
  };

  const handleRouteResult = useMemo(
    () => (summary: RouteSummary | null, error: string | null, loading: boolean) => {
      setRouteSummary(summary);
      setRouteError(error);
      setRouteLoading(loading);
    },
    []
  );

  const showListings = layerFilter === 'all' || layerFilter === 'listings';
  const showVenues = layerFilter === 'all' || layerFilter === 'venues';

  const filterStats = useMemo(() => {
    let goods = 0;
    let services = 0;
    let have = 0;
    let need = 0;
    let both = 0;
    for (const item of listings) {
      if (item.track === 'goods') goods += 1;
      else services += 1;
      if (item.door === 'have') have += 1;
      else if (item.door === 'need') need += 1;
      else both += 1;
    }
    return { goods, services, have, need, both };
  }, [listings]);

  const filteredListings = useMemo(() => {
    return listings.filter(hasCoordinates).filter((item) => {
      if (!matchesMapCategory(item, categoryFilter, serviceTrackFilter)) return false;
      if (doorFilter !== 'all' && item.door !== doorFilter) return false;
      return true;
    });
  }, [listings, categoryFilter, serviceTrackFilter, doorFilter]);

  const listingsWithDistance = useMemo(() => {
    const arr = filteredListings.map((item) => ({
      item,
      distanceKm: computeHaversineKm(originPoint.lat, originPoint.lng, item.lat, item.lng),
    }));
    return sortByNearest ? arr.sort((a, b) => a.distanceKm - b.distanceKm) : arr;
  }, [filteredListings, originPoint, sortByNearest]);

  const venuesWithDistance = useMemo(() => {
    const arr = venues.map((venue) => ({
      venue,
      distanceKm: computeHaversineKm(originPoint.lat, originPoint.lng, venue.lat, venue.lng),
    }));
    return sortByNearest ? arr.sort((a, b) => a.distanceKm - b.distanceKm) : arr;
  }, [venues, originPoint, sortByNearest]);

  const activeFilterCount =
    (categoryFilter !== 'all' ? 1 : 0) +
    (categoryFilter === 'services' && serviceTrackFilter !== 'all' ? 1 : 0) +
    (doorFilter !== 'all' ? 1 : 0) +
    (layerFilter !== 'all' ? 1 : 0);

  const resetMapFilters = () => {
    setCategoryFilter('all');
    setServiceTrackFilter('all');
    setDoorFilter('all');
    setLayerFilter('all');
  };

  // Close open InfoWindow cleanly if the selected marker is filtered out
  useEffect(() => {
    if (!selectedId) return;
    const stillVisibleListing =
      showListings && filteredListings.some((item) => item.id === selectedId);
    const stillVisibleVenue =
      showVenues && venues.some((venue) => venue.id === selectedId);
    if (!stillVisibleListing && !stillVisibleVenue) {
      setSelectedId(null);
    }
  }, [selectedId, showListings, showVenues, filteredListings, venues]);

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900">
            {lang === 'ar'
              ? 'خريطة الفرص وحساب المسافات والاتجاهات في مصر'
              : 'Egypt Interactive Map — Distances & Directions'}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {lang === 'ar'
              ? 'حدد نقطة بدايتك أو موقعك الحالي، اعرف المسافة لكل عرض ومركز وبوتي، واحسب المسار المباشر بالسيارة أو سيراً.'
              : 'Pick your origin or GPS location, see distances to every offer and Waboti hub, and compute live driving or walking directions.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(['all', 'listings', 'venues'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setLayerFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  layerFilter === tab
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'all'
                  ? lang === 'ar'
                    ? 'الكل'
                    : 'All'
                  : tab === 'listings'
                    ? lang === 'ar'
                      ? 'العروض والاحتياجات'
                      : 'Offers & Needs'
                    : lang === 'ar'
                      ? 'وبوتي وكافيهات التفاوض'
                      : 'Waboti & Venues'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Origin + City Quick Jumps + Travel Mode Strip */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleUseMyGps}
              data-map-gps="true"
              disabled={gpsLoading}
              aria-busy={gpsLoading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1528] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <LocateFixed className="h-3.5 w-3.5 text-amber-400" />
              <span>{lang === 'ar' ? 'استخدم موقعي (GPS)' : 'Use My GPS'}</span>
            </button>

            <span className="text-xs text-slate-500">
              {lang === 'ar' ? 'أو نقطة البداية:' : 'Or origin hub:'}
            </span>
            {EGYPT_HUBS.map((hub) => (
              <button
                key={hub.id}
                type="button"
                onClick={() => {
                  setOriginPoint({
                    lat: hub.lat,
                    lng: hub.lng,
                    labelAr: hub.ar,
                    labelEn: hub.en,
                  });
                  setCameraTarget({ lat: hub.lat, lng: hub.lng, zoom: hub.zoom });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-400 hover:bg-white transition-colors whitespace-nowrap shrink-0"
              >
                <Compass className="h-3.5 w-3.5 text-amber-700" />
                {lang === 'ar' ? hub.ar : hub.en}
              </button>
            ))}
          </div>

          {/* Driving / Walking Mode */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-slate-500">
              {lang === 'ar' ? 'وسيلة التنقل:' : 'Mode:'}
            </span>
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTravelMode('DRIVING')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  travelMode === 'DRIVING'
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                <Car className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'سيارة' : 'Drive'}</span>
              </button>
              <button
                type="button"
                onClick={() => setTravelMode('WALKING')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  travelMode === 'WALKING'
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                <Footprints className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'مشي' : 'Walk'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
          <div>
            <strong>{lang === 'ar' ? 'نقطة البداية الحالية:' : 'Active Origin:'}</strong>{' '}
            <span data-map-origin="true">{lang === 'ar' ? originPoint.labelAr : originPoint.labelEn}</span>
            {gpsStatus && <span role="status" data-map-gps-status="true" className="ms-2 text-amber-700">({gpsStatus})</span>}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <span>
              <strong className="text-[#0B1528]">●</strong> {lang === 'ar' ? 'عندي' : 'I Have'}
            </span>
            <span>
              <strong className="text-[#0284C7]">●</strong> {lang === 'ar' ? 'محتاج' : 'I Need'}
            </span>
            <span>
              <strong className="text-[#B8860B]">●</strong> {lang === 'ar' ? 'عندي ومحتاج' : 'Both'}
            </span>
            <span>
              <strong className="text-emerald-700">●</strong>{' '}
              {lang === 'ar' ? 'وبوتي / كافيهات' : 'Waboti / Venues'}
            </span>
          </div>
        </div>
      </div>

      {/* Live Route Summary & Directions Strip */}
      {destinationPoint && (
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-5 py-4 space-y-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-2.5">
              <RouteIcon className="h-5 w-5 text-sky-700 shrink-0 mt-0.5" />
              <div>
                <div className="text-xs font-semibold text-sky-900">
                  {lang === 'ar' ? 'مسار الاتجاهات المحسوب عبر Google Routes:' : 'Live Google Routes Directions:'}
                </div>
                <div className="mt-0.5 text-sm font-bold text-slate-900">
                  {lang === 'ar' ? originPoint.labelAr : originPoint.labelEn}{' '}
                  <span className="text-sky-700">⟵</span>{' '}
                  {lang === 'ar' ? destinationPoint.labelAr : destinationPoint.labelEn}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              {routeLoading ? (
                <span className="text-xs font-medium text-sky-800">
                  {lang === 'ar' ? 'جارٍ حساب المسار...' : 'Computing route...'}
                </span>
              ) : routeSummary ? (
                <div className="flex items-center gap-4 font-mono-num text-sm font-bold text-slate-900">
                  <span>
                    {(routeSummary.distanceMeters / 1000).toFixed(1)}{' '}
                    <span className="text-xs font-normal text-slate-600">
                      {lang === 'ar' ? 'كم' : 'km'}
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-slate-300">|</span>
                  <span className="text-sky-800">
                    {Math.max(1, Math.round(routeSummary.durationMillis / 60000))}{' '}
                    <span className="text-xs font-normal text-slate-600">
                      {lang === 'ar' ? 'دقيقة' : 'min'}
                    </span>
                  </span>
                </div>
              ) : routeError ? (
                <span className="text-xs text-amber-900">
                  {lang === 'ar'
                    ? `المسافة المباشرة التقريبية: ${computeHaversineKm(originPoint.lat, originPoint.lng, destinationPoint.lat, destinationPoint.lng)} كم`
                    : `Direct distance estimate: ${computeHaversineKm(originPoint.lat, originPoint.lng, destinationPoint.lat, destinationPoint.lng)} km`}
                </span>
              ) : null}

              {routeSummary && routeSummary.steps.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSteps((s) => !s)}
                  className="rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-xs font-medium text-sky-900 hover:bg-sky-50 whitespace-nowrap"
                >
                  {showSteps
                    ? lang === 'ar'
                      ? 'إخفاء الخطوات'
                      : 'Hide Steps'
                    : lang === 'ar'
                      ? 'خطوات الطريق'
                      : 'Turn-by-Turn'}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setDestinationPoint(null);
                  setRouteSummary(null);
                  setRouteError(null);
                  setShowSteps(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <X className="h-3.5 w-3.5" />
                {lang === 'ar' ? 'مسح المسار' : 'Clear'}
              </button>
            </div>
          </div>

          {showSteps && routeSummary && routeSummary.steps.length > 0 && (
            <ol className="border-t border-sky-200/80 pt-3 space-y-1.5 text-xs text-slate-700 list-decimal list-inside">
              {routeSummary.steps.map((step, i) => (
                <li key={i} className="leading-relaxed">
                  {step.instruction}
                  {step.distanceMeters ? (
                    <span className="ms-1.5 font-mono-num text-slate-500">
                      ({step.distanceMeters >= 1000
                        ? `${(step.distanceMeters / 1000).toFixed(1)} km`
                        : `${step.distanceMeters} m`})
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {/* Interactive Google Map + Distance-Sorted Directory */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="relative lg:col-span-8 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {/* Floating Spatial Filter Panel (Category + Door Type) */}
          <aside
            data-testid="map-floating-filter-panel"
            aria-label={lang === 'ar' ? 'تصفية دبابيس الخريطة' : 'Filter map pins'}
            className="absolute top-3 start-3 z-10 w-[264px] max-w-[calc(100%-1.5rem)]"
          >
            <div className="rounded-xl border border-slate-200/90 bg-white/95 shadow-lg backdrop-blur-md overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-slate-100">
                <button
                  type="button"
                  data-testid="map-filter-panel-toggle"
                  onClick={() => setIsFilterPanelOpen((open) => !open)}
                  aria-expanded={isFilterPanelOpen}
                  className="flex flex-1 items-center justify-between gap-2 text-start text-xs font-bold text-slate-900 hover:text-slate-700"
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                    <span className="truncate">
                      {lang === 'ar' ? 'تصفية دبابيس الخريطة' : 'Filter Map Pins'}
                    </span>
                    {activeFilterCount > 0 && (
                      <span className="font-mono-num inline-flex h-4 min-w-[16px] items-center justify-center rounded-md bg-[#0B1528] px-1 text-[10px] font-semibold text-white">
                        {activeFilterCount}
                      </span>
                    )}
                  </span>
                  {isFilterPanelOpen ? (
                    <ChevronUp className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                  )}
                </button>

                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    data-testid="map-filter-reset"
                    onClick={resetMapFilters}
                    title={lang === 'ar' ? 'إعادة ضبط الفلاتر' : 'Reset filters'}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{lang === 'ar' ? 'مسح' : 'Reset'}</span>
                  </button>
                )}
              </div>

              {isFilterPanelOpen && (
                <div className="p-3 space-y-3">
                  {/* Category Filter (All / Goods / Services) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                      <span>{lang === 'ar' ? 'الفئة' : 'Category'}</span>
                      <span className="font-mono-num text-[10px] text-slate-500">
                        {showListings ? filteredListings.length : 0}/{listings.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'all', ar: 'الكل', en: 'All', count: listings.length },
                          { id: 'goods', ar: 'سلع', en: 'Goods', count: filterStats.goods },
                          { id: 'services', ar: 'خدمات', en: 'Services', count: filterStats.services },
                        ] as const
                      ).map((cat) => {
                        const active = categoryFilter === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            data-testid={`map-filter-cat-${cat.id}`}
                            aria-pressed={active}
                            onClick={() => {
                              setCategoryFilter(cat.id);
                              if (cat.id !== 'services') {
                                setServiceTrackFilter('all');
                              }
                              if (layerFilter === 'venues') {
                                setLayerFilter('all');
                              }
                            }}
                            className={`flex flex-col items-center justify-center rounded-lg border px-1.5 py-1.5 text-[11px] font-semibold transition-colors ${
                              active
                                ? 'border-[#0B1528] bg-[#0B1528] text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1 leading-tight">
                              {cat.id === 'goods' && <Package className="h-3 w-3 shrink-0" />}
                              {cat.id === 'services' && <Wrench className="h-3 w-3 shrink-0" />}
                              <span>{lang === 'ar' ? cat.ar : cat.en}</span>
                            </span>
                            <span
                              className={`font-mono-num text-[10px] ${
                                active ? 'text-amber-300' : 'text-slate-500'
                              }`}
                            >
                              {cat.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Specific Service Track Sub-Filter when Services is selected */}
                    {categoryFilter === 'services' && (
                      <div className="pt-1">
                        <label
                          htmlFor="map-service-track-select"
                          className="sr-only"
                        >
                          {lang === 'ar' ? 'تخصص الخدمة' : 'Service Track'}
                        </label>
                        <select
                          id="map-service-track-select"
                          data-testid="map-filter-service-track"
                          value={serviceTrackFilter}
                          onChange={(e) =>
                            setServiceTrackFilter(e.target.value as MapServiceTrackFilter)
                          }
                          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-800 focus:border-slate-900 focus:bg-white focus:outline-none"
                        >
                          {SERVICE_TRACK_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {lang === 'ar' ? opt.ar : opt.en}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Door Type Filter (All / Have / Need / Have & Need) */}
                  <div className="space-y-1.5 border-t border-slate-100 pt-2.5">
                    <div className="text-[11px] font-semibold text-slate-600">
                      {lang === 'ar' ? 'نوع الباب' : 'Door Type'}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'all', ar: 'جميع الأبواب', en: 'All Doors', dot: null, count: listings.length },
                          { id: 'have', ar: 'عندي', en: 'I Have', dot: '#0B1528', count: filterStats.have },
                          { id: 'need', ar: 'محتاج', en: 'I Need', dot: '#0284C7', count: filterStats.need },
                          { id: 'both', ar: 'عندي ومحتاج', en: 'Have & Need', dot: '#B8860B', count: filterStats.both },
                        ] as const
                      ).map((doorOpt) => {
                        const active = doorFilter === doorOpt.id;
                        return (
                          <button
                            key={doorOpt.id}
                            type="button"
                            data-testid={`map-filter-door-${doorOpt.id}`}
                            aria-pressed={active}
                            onClick={() => {
                              setDoorFilter(doorOpt.id);
                              if (layerFilter === 'venues') {
                                setLayerFilter('all');
                              }
                            }}
                            className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                              active
                                ? 'border-amber-600 bg-amber-50 text-slate-950'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5 truncate">
                              {doorOpt.dot && (
                                <span
                                  aria-hidden="true"
                                  className="h-2 w-2 rounded-full shrink-0"
                                  style={{ backgroundColor: doorOpt.dot }}
                                />
                              )}
                              <span className="truncate">
                                {lang === 'ar' ? doorOpt.ar : doorOpt.en}
                              </span>
                            </span>
                            <span className="font-mono-num text-[10px] text-slate-500 shrink-0">
                              {doorOpt.count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Visible Pins Summary / Empty State */}
                  <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px]">
                    <span className="text-slate-600">
                      {lang === 'ar' ? 'الدبابيس الظاهرة:' : 'Visible pins:'}{' '}
                      <strong className="font-mono-num text-slate-900">
                        {(showListings ? filteredListings.length : 0) +
                          (showVenues ? venues.length : 0)}
                      </strong>
                    </span>
                    {showListings && filteredListings.length === 0 && (
                      <button
                        type="button"
                        onClick={resetMapFilters}
                        className="font-semibold text-sky-700 hover:text-sky-900 underline"
                      >
                        {lang === 'ar' ? 'عرض الكل' : 'Show all'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </aside>

          {apiKey && !mapFailed ? (
            <div className="h-[540px] w-full">
              <ViewErrorBoundary resetKey={String(mapAttempt)} lang={lang}><APIProvider
                apiKey={apiKey}
                libraries={['marker', 'routes']}
                language={lang}
                region="EG"
                onError={() => setMapFailed(true)}
              >
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  defaultCenter={{ lat: 30.0444, lng: 31.2357 }}
                  defaultZoom={11}
                  mapTypeControl={false}
                  gestureHandling="greedy"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  className="h-full w-full"
                >
                  <MapCameraController target={cameraTarget} />
                  <RoutesPolylineController
                    origin={originPoint}
                    destination={destinationPoint}
                    travelMode={travelMode}
                    onResult={handleRouteResult}
                  />

                  {/* Origin marker */}
                  <AdvancedMarker
                    position={{ lat: originPoint.lat, lng: originPoint.lng }}
                    title={lang === 'ar' ? originPoint.labelAr : originPoint.labelEn}
                  >
                    <Pin
                      background="#DC2626"
                      borderColor="#FFFFFF"
                      glyphColor="#FFFFFF"
                      scale={1.15}
                    />
                  </AdvancedMarker>

                  {showListings &&
                    listingsWithDistance.map(({ item, distanceKm }) => (
                      <ListingPinMarker
                        key={item.id}
                        item={item}
                        lang={lang}
                        distanceKm={distanceKm}
                        isSelected={selectedId === item.id}
                        onSelect={() => setSelectedId(item.id)}
                        onClose={() => setSelectedId(null)}
                        onRouteTo={() =>
                          setDestinationPoint({
                            lat: item.lat,
                            lng: item.lng,
                            labelAr: item.titleAr,
                            labelEn: item.titleEn,
                          })
                        }
                        onSetAsOrigin={() =>
                          setOriginPoint({
                            lat: item.lat,
                            lng: item.lng,
                            labelAr: `${item.neighborhoodAr} (${item.titleAr.slice(0, 26)})`,
                            labelEn: `${item.neighborhoodEn} (${item.titleEn.slice(0, 26)})`,
                          })
                        }
                        onAskNasih={onAskNasih}
                      />
                    ))}
                  {showVenues &&
                    venuesWithDistance.map(({ venue, distanceKm }) => (
                      <VenuePinMarker
                        key={venue.id}
                        venue={venue}
                        lang={lang}
                        distanceKm={distanceKm}
                        isSelected={selectedId === venue.id}
                        onSelect={() => setSelectedId(venue.id)}
                        onClose={() => setSelectedId(null)}
                        onRouteTo={() =>
                          setDestinationPoint({
                            lat: venue.lat,
                            lng: venue.lng,
                            labelAr: venue.nameAr,
                            labelEn: venue.nameEn,
                          })
                        }
                        onAskNasih={onAskNasih}
                      />
                    ))}

                  {focusedLocation?.isExternalBusiness && (
                    <ExternalPlacePinMarker
                      place={focusedLocation}
                      lang={lang}
                      distanceKm={computeHaversineKm(
                        originPoint.lat,
                        originPoint.lng,
                        focusedLocation.lat,
                        focusedLocation.lng
                      )}
                      isSelected={selectedId === 'focused-external'}
                      onSelect={() => setSelectedId('focused-external')}
                      onClose={() => setSelectedId(null)}
                      onRouteTo={() =>
                        setDestinationPoint({
                          lat: focusedLocation.lat,
                          lng: focusedLocation.lng,
                          labelAr: focusedLocation.label || 'نشاط خارجي',
                          labelEn: focusedLocation.label || 'External Business',
                        })
                      }
                    />
                  )}
                </GoogleMap>
              </APIProvider></ViewErrorBoundary>
            </div>
          ) : (
            <div data-map-fallback className="flex h-[540px] flex-col items-center justify-center p-8 text-center bg-slate-50">
              <MapPin className="h-10 w-10 text-amber-700" />
              <h3 className="mt-3 text-base font-bold text-slate-900">
                {lang === 'ar'
                  ? 'الخريطة غير متاحة الآن'
                  : 'Map is unavailable right now'}
              </h3>
              <p className="mt-1 max-w-md text-sm text-slate-600">
                {lang === 'ar'
                  ? 'يمكنك تصفح قائمة المواقع والمسافات المحسوبة مجاوراً أو سؤال ناصح عن أقرب الفرص.'
                  : 'Browse the distance-sorted locations alongside or ask Nasih for the nearest opportunities.'}
              </p>
              <button onClick={() => setMapAttempt(value => value + 1)} className="mt-3 underline">{lang === 'ar' ? 'إعادة المحاولة' : 'Retry'}</button>
            </div>
          )}
        </div>

        {/* Distance-Sorted Side Directory with Direct Directions Triggers */}
        <div className="lg:col-span-4 flex flex-col rounded-xl border border-slate-200 bg-white overflow-hidden h-[540px]">
          <div className="border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              {lang === 'ar' ? 'الأقرب لنقطة بدايتك' : 'Nearest to Your Origin'}
            </h3>
            <button
              type="button"
              onClick={() => setSortByNearest((s) => !s)}
              className="text-xs font-medium text-sky-700 hover:text-sky-900 whitespace-nowrap"
            >
              {sortByNearest
                ? lang === 'ar'
                  ? 'مرتّب بالأقرب ✓'
                  : 'Sorted Nearest ✓'
                : lang === 'ar'
                  ? 'ترتيب بالأقرب'
                  : 'Sort Nearest'}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {focusedLocation?.isExternalBusiness && (
              <div
                data-external-map-entry="true"
                className="px-4 py-3 bg-violet-50/70 border-b border-violet-200 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="rounded bg-violet-200 px-1.5 py-0.5 font-bold text-violet-950">
                    {lang === 'ar'
                      ? 'نشاط خارجي — ليس عضواً بالمنصة'
                      : 'External Business — Non-Member'}
                  </span>
                  <span className="font-mono-num font-semibold text-slate-700">
                    {computeHaversineKm(
                      originPoint.lat,
                      originPoint.lng,
                      focusedLocation.lat,
                      focusedLocation.lng
                    )}{' '}
                    {lang === 'ar' ? 'كم' : 'km'}
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900">{focusedLocation.label}</div>
                {focusedLocation.address && (
                  <div className="text-xs text-slate-600">{focusedLocation.address}</div>
                )}
                <div className="flex items-center gap-3 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId('focused-external');
                      setCameraTarget({ lat: focusedLocation.lat, lng: focusedLocation.lng, zoom: 15 });
                      setDestinationPoint({
                        lat: focusedLocation.lat,
                        lng: focusedLocation.lng,
                        labelAr: focusedLocation.label || 'نشاط خارجي',
                        labelEn: focusedLocation.label || 'External Business',
                      });
                    }}
                    className="inline-flex items-center gap-1 font-semibold text-violet-800 hover:text-violet-950"
                  >
                    <Navigation className="h-3 w-3" />
                    <span>{lang === 'ar' ? 'حساب المسار والاتجاهات' : 'Calculate Route & Directions'}</span>
                  </button>
                </div>
              </div>
            )}
            {showVenues &&
              venuesWithDistance.map(({ venue, distanceKm }) => (
                <div
                  key={venue.id}
                  className={`px-4 py-3 hover:bg-slate-50 transition-colors ${
                    selectedId === venue.id ? 'bg-amber-50/60' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(venue.id);
                      setCameraTarget({ lat: venue.lat, lng: venue.lng, zoom: 14 });
                    }}
                    className="w-full text-start"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-emerald-700 truncate">
                        {lang === 'ar' ? venue.areaAr : venue.areaEn}
                      </span>
                      <span className="font-mono-num font-semibold text-slate-700 shrink-0">
                        {distanceKm} {lang === 'ar' ? 'كم' : 'km'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-slate-900">
                      {lang === 'ar' ? venue.nameAr : venue.nameEn}
                    </div>
                  </button>
                  <div className="mt-2 flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(venue.id);
                        setDestinationPoint({
                          lat: venue.lat,
                          lng: venue.lng,
                          labelAr: venue.nameAr,
                          labelEn: venue.nameEn,
                        });
                      }}
                      className="inline-flex items-center gap-1 font-medium text-sky-700 hover:text-sky-900"
                    >
                      <Navigation className="h-3 w-3" />
                      <span>{lang === 'ar' ? 'رسم المسار' : 'Directions'}</span>
                    </button>
                  </div>
                </div>
              ))}
            {showListings &&
              listingsWithDistance.map(({ item, distanceKm }) => (
                <div
                  key={item.id}
                  className={`px-4 py-3 hover:bg-slate-50 transition-colors ${
                    selectedId === item.id ? 'bg-amber-50/60' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setCameraTarget({ lat: item.lat, lng: item.lng, zoom: 14 });
                    }}
                    className="w-full text-start"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="truncate">
                        {lang === 'ar' ? item.neighborhoodAr : item.neighborhoodEn}
                      </span>
                      <span className="font-mono-num font-semibold text-slate-700 shrink-0">
                        {distanceKm} {lang === 'ar' ? 'كم' : 'km'}
                      </span>
                    </div>
                    <div className="mt-0.5 text-sm font-semibold text-slate-900 line-clamp-1">
                      {lang === 'ar' ? item.titleAr : item.titleEn}
                    </div>
                  </button>
                  <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                    {item.valueNebu !== null ? (
                      <span className="font-mono-num font-medium text-amber-800">
                        {item.valueNebu.toLocaleString()} {lang === 'ar' ? 'نبو' : 'Nebu'}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setDestinationPoint({
                          lat: item.lat,
                          lng: item.lng,
                          labelAr: item.titleAr,
                          labelEn: item.titleEn,
                        });
                      }}
                      className="inline-flex items-center gap-1 font-medium text-sky-700 hover:text-sky-900"
                    >
                      <Navigation className="h-3 w-3" />
                      <span>{lang === 'ar' ? 'الاتجاهات' : 'Directions'}</span>
                    </button>
                  </div>
                </div>
              ))}
            {showListings && listingsWithDistance.length === 0 && (
              <div className="px-4 py-8 text-center space-y-2">
                <p className="text-xs font-medium text-slate-600">
                  {lang === 'ar'
                    ? 'لا توجد فرص مطابقة للفئة ونوع الباب المحددين حالياً.'
                    : 'No listings match the selected category and door type.'}
                </p>
                <button
                  type="button"
                  onClick={resetMapFilters}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{lang === 'ar' ? 'إعادة ضبط فلاتر الخريطة' : 'Reset Map Filters'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
