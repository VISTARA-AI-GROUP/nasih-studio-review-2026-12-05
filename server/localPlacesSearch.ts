import { sanitizeUntrustedExternalText, validateExternalHttpUrl } from './valuationConnectors.ts';
import type {
  Lang,
  NasihGroundingSource,
  NasihPlacesSearchStatus,
  NasihResolvedLocation,
} from '../src/types.ts';

const GMP_SOLUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';

const PLACES_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.shortFormattedAddress',
  'places.location',
  'places.googleMapsUri',
  'places.primaryType',
  'places.primaryTypeDisplayName',
  'places.businessStatus',
  'places.nationalPhoneNumber',
  'places.rating',
  'places.userRatingCount',
  'places.currentOpeningHours.openNow',
].join(',');

const GEOCODE_FIELD_MASK = [
  'results.placeId',
  'results.location',
  'results.formattedAddress',
  'results.granularity',
].join(',');

// Verified real-world Cairo & Giza landmark gazetteer (NEVER defaults unknown requests here silently)
interface GazetteerEntry {
  key: string;
  labelAr: string;
  labelEn: string;
  lat: number;
  lng: number;
  aliases: string[];
}

const EGYPT_LANDMARK_GAZETTEER: GazetteerEntry[] = [
  {
    key: 'dream_3',
    labelAr: 'دريم 3 / دريم لاند (6 أكتوبر، الجيزة)',
    labelEn: 'Dream 3 / Dreamland (6th of October, Giza)',
    lat: 29.969219,
    lng: 31.044041,
    aliases: ['دريم 3', 'دريم ٣', 'بوابة دريم', 'دريم لاند', 'دريم بارك', 'dream 3', 'dream3', 'dreamland', 'dream land', 'dream park'],
  },
  {
    key: 'hadaeq_ahram',
    labelAr: 'حدائق الأهرام (الجيزة)',
    labelEn: 'Hadaeq Al-Ahram (Giza)',
    lat: 29.9742,
    lng: 31.1066,
    aliases: ['حدائق الاهرام', 'حدائق الأهرام', 'بوابه الاهرام', 'hadaeq al ahram', 'hadayek al ahram', 'pyramids gardens'],
  },
  {
    key: 'october_6',
    labelAr: 'مدينة 6 أكتوبر (الجيزة)',
    labelEn: '6th of October City (Giza)',
    lat: 29.9723,
    lng: 30.9428,
    aliases: ['6 اكتوبر', '6 أكتوبر', 'السادس من اكتوبر', 'السادس من أكتوبر', 'اكتوبر', 'الحصري', 'جهينة', 'جهينه', 'مول العرب', '6th of october', 'october city', 'mall of arabia', 'juhayna'],
  },
  {
    key: 'sheikh_zayed',
    labelAr: 'الشيخ زايد (الجيزة)',
    labelEn: 'Sheikh Zayed (Giza)',
    lat: 30.0258,
    lng: 30.9745,
    aliases: ['الشيخ زايد', 'زايد', 'sheikh zayed', 'zayed'],
  },
  {
    key: 'smart_village',
    labelAr: 'القرية الذكية (الجيزة)',
    labelEn: 'Smart Village (Giza)',
    lat: 30.0712,
    lng: 31.0169,
    aliases: ['القريه الذكيه', 'القرية الذكية', 'smart village'],
  },
  {
    key: 'maadi',
    labelAr: 'المعادي (القاهرة)',
    labelEn: 'Maadi (Cairo)',
    lat: 29.9628,
    lng: 31.2698,
    aliases: ['المعادي', 'دجله', 'دجلة', 'شارع 9', 'maadi', 'degla'],
  },
  {
    key: 'nasr_city',
    labelAr: 'مدينة نصر (القاهرة)',
    labelEn: 'Nasr City (Cairo)',
    lat: 30.0626,
    lng: 31.3455,
    aliases: ['مدينه نصر', 'مدينة نصر', 'مكرم عبيد', 'عباس العقاد', 'nasr city', 'makram ebeid'],
  },
  {
    key: 'heliopolis',
    labelAr: 'مصر الجديدة (القاهرة)',
    labelEn: 'Heliopolis (Cairo)',
    lat: 30.0911,
    lng: 31.3156,
    aliases: ['مصر الجديده', 'مصر الجديدة', 'روكسي', 'هليوبوليس', 'heliopolis', 'roxy'],
  },
  {
    key: 'new_cairo',
    labelAr: 'التجمع الخامس / القاهرة الجديدة',
    labelEn: 'New Cairo / Fifth Settlement',
    lat: 30.0254,
    lng: 31.4822,
    aliases: ['التجمع الخامس', 'التجمع', 'القاهره الجديده', 'القاهرة الجديدة', 'التسعين', 'الرحاب', 'مدينتي', 'new cairo', 'fifth settlement', 'tagamoa'],
  },
  {
    key: 'dokki_mohandessin',
    labelAr: 'الدقي والمهندسين (الجيزة)',
    labelEn: 'Dokki & Mohandessin (Giza)',
    lat: 30.0475,
    lng: 31.206,
    aliases: ['الدقي', 'المهندسين', 'العجوزه', 'dokki', 'mohandessin', 'agouza'],
  },
  {
    key: 'zamalek',
    labelAr: 'الزمالك (القاهرة)',
    labelEn: 'Zamalek (Cairo)',
    lat: 30.0609,
    lng: 31.2197,
    aliases: ['الزمالك', 'zamalek'],
  },
  {
    key: 'haram_faisal',
    labelAr: 'الهرم وفيصل (الجيزة)',
    labelEn: 'Haram & Faisal (Giza)',
    lat: 29.997,
    lng: 31.158,
    aliases: ['الهرم', 'فيصل', 'المريوطيه', 'haram', 'faisal', 'mariouteya'],
  },
  {
    key: 'alexandria',
    labelAr: 'الإسكندرية (سموحة)',
    labelEn: 'Alexandria (Smouha)',
    lat: 31.2156,
    lng: 29.9422,
    aliases: ['الاسكندريه', 'الإسكندرية', 'سموحه', 'سموحة', 'alexandria', 'smouha'],
  },
  {
    key: 'mansoura',
    labelAr: 'المنصورة (الدقهلية)',
    labelEn: 'Mansoura (Dakahlia)',
    lat: 31.0409,
    lng: 31.3785,
    aliases: ['المنصوره', 'المنصورة', 'الدقهليه', 'الدقهلية', 'mansoura', 'dakahlia'],
  },
  {
    key: 'greater_cairo',
    labelAr: 'القاهرة الكبرى (القاهرة والجيزة والقليوبية)',
    labelEn: 'Greater Cairo Metropolitan Area',
    lat: 30.0444,
    lng: 31.2357,
    aliases: ['القاهره الكبري', 'القاهرة الكبرى', 'greater cairo', 'cairo metro'],
  },
  {
    key: 'giza_gov',
    labelAr: 'الجيزة',
    labelEn: 'Giza',
    lat: 30.0131,
    lng: 31.2089,
    aliases: ['الجيزه', 'الجيزة', 'محافظه الجيزه', 'محافظة الجيزة', 'giza'],
  },
  {
    key: 'cairo_gov',
    labelAr: 'محافظة القاهرة',
    labelEn: 'Cairo Governorate',
    lat: 30.0444,
    lng: 31.2357,
    aliases: ['القاهره', 'القاهرة', 'محافظه القاهره', 'محافظة القاهرة', 'وسط البلد', 'التحرير', 'شبرا', 'حلوان', 'cairo'],
  },
];

function normText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F]/g, '')
    .trim();
}

export function getServerPlacesApiKey(): string {
  // Dedicated server-side API key ONLY — strictly NEVER reuse browser-restricted VITE_GOOGLE_MAPS_API_KEY
  return (
    process.env.GOOGLE_MAPS_SERVER_API_KEY?.trim() ||
    process.env.GOOGLE_PLACES_API_KEY?.trim() ||
    ''
  );
}

function isValidEgyptCoordinate(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 21.5 &&
    lat <= 32.0 &&
    lng >= 24.5 &&
    lng <= 37.5
  );
}

function computeDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))) * 10) / 10;
}

export async function resolveSearchLocation(params: {
  locationText: string | null;
  userLatLng?: { lat: number; lng: number };
  isNearMe: boolean;
  lang: Lang;
  timeoutMs?: number;
}): Promise<NasihResolvedLocation> {
  const serverKey = getServerPlacesApiKey();
  const timeoutMs = params.timeoutMs ?? 4_000;

  // 1. Named landmark / neighborhood in prompt ALWAYS takes precedence over current GPS for search center
  if (params.locationText && params.locationText.trim()) {
    const normLoc = normText(params.locationText);
    const gazHit = EGYPT_LANDMARK_GAZETTEER.find((entry) =>
      entry.aliases.some((alias) => {
        const na = normText(alias);
        return normLoc.includes(na) || na.includes(normLoc);
      })
    );
    if (gazHit) {
      return {
        labelAr: gazHit.labelAr,
        labelEn: gazHit.labelEn,
        lat: gazHit.lat,
        lng: gazHit.lng,
        source: 'explicit_landmark',
        clarificationNeeded: false,
      };
    }

    // Try Google Geocoding API v4 if dedicated server key is configured
    if (serverKey) {
      try {
        const biasedAddress = /egypt|مصر|cairo|giza|alexandria/i.test(params.locationText)
          ? params.locationText
          : `${params.locationText}, Egypt`;
        const url = `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(
          biasedAddress
        )}?languageCode=${params.lang}&regionCode=eg`;
        const res = await fetch(url, {
          headers: {
            'X-Goog-Api-Key': serverKey,
            'X-Goog-FieldMask': GEOCODE_FIELD_MASK,
            'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            results?: Array<{
              location?: { latitude?: number; longitude?: number };
              formattedAddress?: string;
            }>;
          };
          const first = data?.results?.[0];
          const lat = first?.location?.latitude;
          const lng = first?.location?.longitude;
          if (isValidEgyptCoordinate(lat, lng)) {
            const addr = sanitizeUntrustedExternalText(first?.formattedAddress || params.locationText, 120);
            return {
              labelAr: addr,
              labelEn: addr,
              lat,
              lng,
              source: 'geocoded',
              clarificationNeeded: false,
            };
          }
        }
      } catch {
        // Fall through cleanly to Nominatim landmark coordinate resolution
      }
    }

    // Fallback geographic landmark coordinate lookup (Nominatim — coordinates/area only, NEVER businesses)
    try {
      const q = /egypt|مصر/i.test(params.locationText)
        ? params.locationText
        : `${params.locationText}, Egypt`;
      const nomUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
        q
      )}&format=json&limit=1&countrycodes=eg`;
      const nomRes = await fetch(nomUrl, {
        headers: {
          'User-Agent': 'HagatiMehtagatiGeocoder/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (nomRes.ok) {
        const rows = (await nomRes.json()) as Array<{
          lat?: string;
          lon?: string;
          display_name?: string;
        }>;
        const first = rows?.[0];
        const lat = Number(first?.lat);
        const lng = Number(first?.lon);
        if (isValidEgyptCoordinate(lat, lng)) {
          const cleanLabel = sanitizeUntrustedExternalText(
            first?.display_name || params.locationText,
            100
          );
          return {
            labelAr: cleanLabel,
            labelEn: cleanLabel,
            lat,
            lng,
            source: 'geocoded',
            clarificationNeeded: false,
          };
        }
      }
    } catch {
      // Unable to resolve via Nominatim
    }

    return {
      labelAr: params.locationText.trim(),
      labelEn: params.locationText.trim(),
      source: 'unresolved',
      clarificationNeeded: true,
    };
  }

  // 2. User requested "near me" / nearby with valid GPS permission granted
  if (params.userLatLng && isValidEgyptCoordinate(params.userLatLng.lat, params.userLatLng.lng)) {
    return {
      labelAr: 'موقعك الحالي (GPS)',
      labelEn: 'Your current location (GPS)',
      lat: params.userLatLng.lat,
      lng: params.userLatLng.lng,
      source: 'user_gps',
      clarificationNeeded: false,
    };
  }

  // 3. Neither a named location nor GPS coordinates were provided — DO NOT silently default to Downtown Cairo!
  return {
    labelAr: 'موقع غير محدد',
    labelEn: 'Unspecified location',
    source: 'unresolved',
    clarificationNeeded: true,
  };
}

function inferNearbyIncludedTypes(serviceQuery: string): string[] {
  const norm = normText(serviceQuery);
  if (/كهربائي.*سيار|ميكانيكي|ورشه|سيار|عربي|كاوتش|بنشر|ونش|car|auto|mechanic|electrician.*car|tire|repair.*car/i.test(norm)) {
    return ['car_repair', 'auto_parts_store'];
  }
  if (/مستشفي|hospital/i.test(norm)) return ['hospital'];
  if (/صيدليه|pharmacy/i.test(norm)) return ['pharmacy'];
  if (/طبيب|دكتور|عياده|doctor|clinic/i.test(norm)) return ['doctor', 'medical_lab'];
  if (/كهربائي|electrician/i.test(norm)) return ['electrician'];
  if (/سباك|plumber/i.test(norm)) return ['plumber'];
  return [];
}

interface GooglePlaceRaw {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  shortFormattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  googleMapsUri?: string;
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  businessStatus?: string;
  nationalPhoneNumber?: string;
  rating?: number;
  userRatingCount?: number;
  currentOpeningHours?: { openNow?: boolean };
}

function mapGooglePlaceToSource(
  place: GooglePlaceRaw,
  originLat: number,
  originLng: number
): NasihGroundingSource | null {
  const lat = place.location?.latitude;
  const lng = place.location?.longitude;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !isValidEgyptCoordinate(lat, lng)) {
    return null;
  }
  if (place.businessStatus === 'CLOSED_PERMANENTLY') return null;

  const title = sanitizeUntrustedExternalText(place.displayName?.text || 'External Business', 120);
  const address = sanitizeUntrustedExternalText(
    place.shortFormattedAddress || place.formattedAddress || '',
    180
  );
  const safeUri =
    (place.googleMapsUri ? validateExternalHttpUrl(place.googleMapsUri) : null) ||
    `https://www.google.com/maps/search/?api=1&query=${lat},${lng}${
      place.id ? `&query_place_id=${encodeURIComponent(place.id)}` : ''
    }`;

  const distanceKm = computeDistanceKm(originLat, originLng, lat, lng);
  const phone = place.nationalPhoneNumber
    ? sanitizeUntrustedExternalText(place.nationalPhoneNumber, 40)
    : undefined;
  const primaryType = place.primaryTypeDisplayName?.text || place.primaryType || undefined;

  const snippetParts: string[] = [];
  if (address) snippetParts.push(address);
  if (phone) snippetParts.push(phone);
  if (typeof place.rating === 'number') {
    snippetParts.push(`★ ${place.rating.toFixed(1)}${place.userRatingCount ? ` (${place.userRatingCount})` : ''}`);
  }

  return {
    title,
    uri: safeUri,
    kind: 'maps',
    domain: 'maps.google.com',
    snippet: snippetParts.join(' · ') || undefined,
    lat,
    lng,
    address: address || undefined,
    provider: 'google_places_new',
    placeId: place.id,
    phone,
    rating: typeof place.rating === 'number' ? place.rating : undefined,
    userRatingCount: typeof place.userRatingCount === 'number' ? place.userRatingCount : undefined,
    openNow: typeof place.currentOpeningHours?.openNow === 'boolean' ? place.currentOpeningHours.openNow : undefined,
    distanceKm,
    primaryType,
    isExternalBusiness: true,
  };
}

export interface ExternalLocalSearchResult {
  status: NasihPlacesSearchStatus;
  places: NasihGroundingSource[];
  resolvedLocation: NasihResolvedLocation;
  searchQueryUsed: string | null;
  providerUsed: 'google_places_new' | 'none';
  latencyMs: number;
  errorDetail?: string;
}

function linkPlacesAbortSignal(timeoutMs: number, externalSignal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  if (externalSignal?.aborted) {
    controller.abort(externalSignal.reason);
  }
  const onAbort = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error('PLACES_TIMEOUT')), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onAbort);
    },
  };
}

export async function searchExternalLocalBusinesses(params: {
  serviceQuery: string;
  locationText: string | null;
  userLatLng?: { lat: number; lng: number };
  isNearMe: boolean;
  lang: Lang;
  resolvedLocation?: NasihResolvedLocation;
  simulateStatus?: 'unconfigured' | 'quota_exceeded' | 'unavailable';
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ExternalLocalSearchResult> {
  const startedAt = Date.now();
  const timeoutMs = params.timeoutMs ?? 6_500;

  if (params.signal?.aborted) {
    return {
      status: 'unavailable',
      places: [],
      resolvedLocation: params.resolvedLocation || {
        labelAr: 'الموقع غير محدد',
        labelEn: 'Unresolved location',
        source: 'unresolved',
        clarificationNeeded: true,
      },
      searchQueryUsed: null,
      providerUsed: 'none',
      latencyMs: 0,
      errorDetail: 'Aborted by caller.',
    };
  }

  const resolvedLocation =
    params.resolvedLocation ||
    (await resolveSearchLocation({
      locationText: params.locationText,
      userLatLng: params.userLatLng,
      isNearMe: params.isNearMe,
      lang: params.lang,
    }));

  if (params.simulateStatus === 'unconfigured') {
    return {
      status: 'unconfigured',
      places: [],
      resolvedLocation,
      searchQueryUsed: null,
      providerUsed: 'none',
      latencyMs: Date.now() - startedAt,
      errorDetail: 'Simulated unconfigured GOOGLE_MAPS_SERVER_API_KEY state.',
    };
  }
  if (params.simulateStatus === 'quota_exceeded') {
    return {
      status: 'quota_exceeded',
      places: [],
      resolvedLocation,
      searchQueryUsed: null,
      providerUsed: 'google_places_new',
      latencyMs: Date.now() - startedAt,
      errorDetail: 'Simulated Google Places API 429 RESOURCE_EXHAUSTED quota exhaustion.',
    };
  }
  if (params.simulateStatus === 'unavailable') {
    return {
      status: 'unavailable',
      places: [],
      resolvedLocation,
      searchQueryUsed: null,
      providerUsed: 'google_places_new',
      latencyMs: Date.now() - startedAt,
      errorDetail: 'Simulated Google Places API 503 service unavailable.',
    };
  }

  if (resolvedLocation.clarificationNeeded || resolvedLocation.lat === undefined || resolvedLocation.lng === undefined) {
    return {
      status: 'clarification_needed',
      places: [],
      resolvedLocation,
      searchQueryUsed: null,
      providerUsed: 'none',
      latencyMs: Date.now() - startedAt,
      errorDetail: 'Could not confidently resolve target location without GPS or clear area name.',
    };
  }

  const serverKey = getServerPlacesApiKey();
  if (!serverKey) {
    return {
      status: 'unconfigured',
      places: [],
      resolvedLocation,
      searchQueryUsed: null,
      providerUsed: 'none',
      latencyMs: Date.now() - startedAt,
      errorDetail:
        'GOOGLE_MAPS_SERVER_API_KEY is not configured in server secrets (browser VITE_GOOGLE_MAPS_API_KEY cannot be reused for server REST Places calls).',
    };
  }

  const searchCenterLat = resolvedLocation.lat;
  const searchCenterLng = resolvedLocation.lng;
  const distanceOriginLat = params.userLatLng?.lat ?? searchCenterLat;
  const distanceOriginLng = params.userLatLng?.lng ?? searchCenterLng;

  const areaForTextQuery =
    resolvedLocation.source === 'explicit_landmark' || resolvedLocation.source === 'geocoded'
      ? resolvedLocation.labelEn.replace(/\(.*?\)/g, '').trim()
      : '';
  const textQuery = areaForTextQuery
    ? `${params.serviceQuery} near ${areaForTextQuery}, Egypt`
    : params.serviceQuery;

  const collected: NasihGroundingSource[] = [];
  const seenPlaceIds = new Set<string>();

  const textLinked = linkPlacesAbortSignal(timeoutMs, params.signal);
  try {
    // 1. Google Places API (New) — Text Search (supports arbitrary service descriptions + landmarks)
    const textSearchRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': serverKey,
        'X-Goog-FieldMask': PLACES_FIELD_MASK,
        'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
      },
      body: JSON.stringify({
        textQuery,
        languageCode: params.lang === 'ar' ? 'ar' : 'en',
        regionCode: 'EG',
        maxResultCount: 5,
        locationBias: {
          circle: {
            center: { latitude: searchCenterLat, longitude: searchCenterLng },
            radius: 8000.0,
          },
        },
      }),
      signal: textLinked.signal,
    });
    textLinked.cleanup();

    if (!textSearchRes.ok) {
      const errText = await textSearchRes.text().catch(() => '');
      const status: NasihPlacesSearchStatus =
        textSearchRes.status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(errText)
          ? 'quota_exceeded'
          : 'unavailable';
      return {
        status,
        places: [],
        resolvedLocation,
        searchQueryUsed: textQuery,
        providerUsed: 'google_places_new',
        latencyMs: Date.now() - startedAt,
        errorDetail: `Google Places Text Search HTTP ${textSearchRes.status}`,
      };
    }

    const textData = (await textSearchRes.json()) as { places?: GooglePlaceRaw[] };
    for (const p of textData?.places || []) {
      const mapped = mapGooglePlaceToSource(p, distanceOriginLat, distanceOriginLng);
      if (!mapped) continue;
      if (mapped.placeId && seenPlaceIds.has(mapped.placeId)) continue;
      if (mapped.placeId) seenPlaceIds.add(mapped.placeId);
      collected.push(mapped);
    }

    // 2. Google Places API (New) — Nearby Search fallback if Text Search returned < 2 results & type is known
    const includedTypes = inferNearbyIncludedTypes(params.serviceQuery);
    if (collected.length < 2 && includedTypes.length > 0 && !params.signal?.aborted) {
      const nearbyLinked = linkPlacesAbortSignal(
        Math.max(2_500, timeoutMs - (Date.now() - startedAt)),
        params.signal
      );
      try {
        const nearbyRes = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': serverKey,
            'X-Goog-FieldMask': PLACES_FIELD_MASK,
            'X-Goog-Maps-Solution-ID': GMP_SOLUTION_ID,
          },
          body: JSON.stringify({
            includedTypes,
            languageCode: params.lang === 'ar' ? 'ar' : 'en',
            regionCode: 'EG',
            maxResultCount: 5,
            rankPreference: 'DISTANCE',
            locationRestriction: {
              circle: {
                center: { latitude: searchCenterLat, longitude: searchCenterLng },
                radius: 7500.0,
              },
            },
          }),
          signal: nearbyLinked.signal,
        });
        if (nearbyRes.ok) {
          const nearbyData = (await nearbyRes.json()) as { places?: GooglePlaceRaw[] };
          for (const p of nearbyData?.places || []) {
            const mapped = mapGooglePlaceToSource(p, distanceOriginLat, distanceOriginLng);
            if (!mapped) continue;
            if (mapped.placeId && seenPlaceIds.has(mapped.placeId)) continue;
            if (mapped.placeId) seenPlaceIds.add(mapped.placeId);
            collected.push(mapped);
          }
        }
      } finally {
        nearbyLinked.cleanup();
      }
    }

    collected.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));

    return {
      status: collected.length > 0 ? 'ok' : 'no_results',
      places: collected.slice(0, 5),
      resolvedLocation,
      searchQueryUsed: textQuery,
      providerUsed: 'google_places_new',
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    textLinked.cleanup();
    return {
      status: 'unavailable',
      places: [],
      resolvedLocation,
      searchQueryUsed: textQuery,
      providerUsed: 'google_places_new',
      latencyMs: Date.now() - startedAt,
      errorDetail: err instanceof Error ? err.message.slice(0, 120) : 'Places request failed',
    };
  }
}
