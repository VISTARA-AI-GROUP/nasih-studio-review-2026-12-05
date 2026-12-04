import { validateExternalHttpUrl, sanitizeUntrustedExternalText } from './valuationConnectors.ts';
import type { Lang, NasihGroundingSource } from '../src/types.ts';

export interface LiveWebDocument {
  title: string;
  url: string;
  domain: string;
  sourceName: string;
  snippet: string;
  publishedAt?: string;
  engine: 'google_news' | 'wikipedia' | 'openstreetmap';
}

export interface LiveExternalResearchResult {
  ok: boolean;
  queriesExecuted: string[];
  documents: LiveWebDocument[];
  webSources: NasihGroundingSource[];
  mapsSources: NasihGroundingSource[];
  enginesUsed: string[];
  error?: string;
}

const RESEARCH_UA = 'HagatiMehtagatiResearch/2.0 (https://hagati.app; research@hagati.app)';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

function createLinkedAbortSignal(timeoutMs: number, externalSignal?: AbortSignal): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  if (externalSignal?.aborted) {
    controller.abort(externalSignal.reason);
  }
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error('WEB_RESEARCH_TIMEOUT')), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function fetchGoogleNewsSearch(
  query: string,
  locale: 'en' | 'ar',
  limit = 4,
  timeoutMs = 5_500,
  externalSignal?: AbortSignal
): Promise<LiveWebDocument[]> {
  if (externalSignal?.aborted) return [];
  const cleanQuery = query.trim().slice(0, 140);
  if (!cleanQuery) return [];
  const localeParams =
    locale === 'ar' ? '&hl=ar&gl=EG&ceid=EG:ar' : '&hl=en-US&gl=US&ceid=US:en';
  const endpoint = `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQuery)}${localeParams}`;

  const linked = createLinkedAbortSignal(timeoutMs, externalSignal);
  try {
    const res = await fetch(endpoint, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/rss+xml, application/xml, text/xml' },
      signal: linked.signal,
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const docs: LiveWebDocument[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match: RegExpExecArray | null;
    while ((match = itemRegex.exec(xml)) !== null && docs.length < limit) {
      const block = match[1];
      const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
      const pubMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const descMatch = block.match(/<description>([\s\S]*?)<\/description>/i);
      const sourceMatch = block.match(/<source(?:\s+url="([^"]*)")?>([\s\S]*?)<\/source>/i);

      const title = sanitizeUntrustedExternalText(decodeXmlEntities(titleMatch?.[1] || ''), 160);
      const articleUrl = validateExternalHttpUrl(decodeXmlEntities(linkMatch?.[1] || ''));
      const sourceOrigin = sourceMatch?.[1] ? validateExternalHttpUrl(sourceMatch[1]) : null;
      const sourceName = sanitizeUntrustedExternalText(decodeXmlEntities(sourceMatch?.[2] || ''), 60);
      const snippet = sanitizeUntrustedExternalText(decodeXmlEntities(descMatch?.[1] || ''), 240);
      const publishedAt = pubMatch?.[1] ? decodeXmlEntities(pubMatch[1]).slice(0, 32) : undefined;

      const finalUrl = articleUrl || sourceOrigin;
      if (!finalUrl || !title) continue;

      docs.push({
        title,
        url: finalUrl,
        domain: sourceOrigin ? extractDomain(sourceOrigin) : extractDomain(finalUrl),
        sourceName: sourceName || extractDomain(finalUrl),
        snippet: snippet || title,
        publishedAt,
        engine: 'google_news',
      });
    }
    return docs;
  } catch {
    return [];
  } finally {
    linked.cleanup();
  }
}

async function fetchWikipediaResearch(
  query: string,
  wikiLang: 'en' | 'ar',
  focusKeywords: string[],
  timeoutMs = 5_500,
  externalSignal?: AbortSignal
): Promise<LiveWebDocument[]> {
  if (externalSignal?.aborted) return [];
  const cleanQuery = query.trim().slice(0, 120);
  if (!cleanQuery) return [];
  const host = wikiLang === 'ar' ? 'ar.wikipedia.org' : 'en.wikipedia.org';
  const searchUrl = `https://${host}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanQuery)}&format=json&srlimit=2`;

  const linked = createLinkedAbortSignal(timeoutMs, externalSignal);
  try {
    const res = await fetch(searchUrl, {
      headers: { 'User-Agent': RESEARCH_UA, Accept: 'application/json' },
      signal: linked.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      query?: { search?: Array<{ title?: string; snippet?: string; pageid?: number }> };
    };
    const hits = Array.isArray(data?.query?.search) ? data.query.search : [];
    if (hits.length === 0) return [];

    const docs: LiveWebDocument[] = [];
    const topTitle = hits[0]?.title;
    let richExcerpt = '';

    if (topTitle && !externalSignal?.aborted) {
      const extLinked = createLinkedAbortSignal(Math.min(4_500, timeoutMs), externalSignal);
      try {
        const extractUrl = `https://${host}/w/api.php?action=query&prop=extracts&explaintext=1&titles=${encodeURIComponent(topTitle)}&format=json`;
        const extRes = await fetch(extractUrl, {
          headers: { 'User-Agent': RESEARCH_UA, Accept: 'application/json' },
          signal: extLinked.signal,
        });
        if (extRes.ok) {
          const extJson = (await extRes.json()) as {
            query?: { pages?: Record<string, { extract?: string }> };
          };
          const fullText = Object.values(extJson?.query?.pages || {})[0]?.extract || '';
          if (fullText) {
            const intro = fullText.slice(0, 420).replace(/\s+/g, ' ').trim();
            const focusedSentences: string[] = [];
            const sentences = fullText.split(/(?<=[.!?؟])\s+/);
            const focusRx =
              focusKeywords.length > 0
                ? new RegExp(
                    focusKeywords
                      .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
                      .join('|'),
                    'i'
                  )
                : /sotheby|christie|bonhams|auction|sold|record|million|\$|£|price|museum|gallery/i;
            for (const s of sentences) {
              if (focusRx.test(s) && s.length > 25 && s.length < 320) {
                focusedSentences.push(s.trim());
                if (focusedSentences.length >= 4) break;
              }
            }
            richExcerpt = [intro, ...focusedSentences].join(' ').slice(0, 950);
          }
        }
      } catch {
        // Keep search snippet if full extract fetch times out
      } finally {
        extLinked.cleanup();
      }
    }

    for (let i = 0; i < hits.length; i++) {
      const hit = hits[i];
      if (!hit.title) continue;
      const articleUrl = `https://${host}/wiki/${encodeURIComponent(hit.title.replace(/\s+/g, '_'))}`;
      const safeUrl = validateExternalHttpUrl(articleUrl);
      if (!safeUrl) continue;
      const fallbackSnippet = sanitizeUntrustedExternalText(decodeXmlEntities(hit.snippet || ''), 240);
      docs.push({
        title: `${sanitizeUntrustedExternalText(hit.title, 120)} — Wikipedia (${wikiLang.toUpperCase()})`,
        url: safeUrl,
        domain: host,
        sourceName: `Wikipedia (${wikiLang.toUpperCase()})`,
        snippet:
          i === 0 && richExcerpt
            ? sanitizeUntrustedExternalText(richExcerpt, 950)
            : fallbackSnippet,
        engine: 'wikipedia',
      });
    }
    return docs;
  } catch {
    return [];
  } finally {
    linked.cleanup();
  }
}

async function fetchOpenStreetMapPlaces(
  query: string,
  limit = 4,
  timeoutMs = 5_000,
  externalSignal?: AbortSignal
): Promise<{ docs: LiveWebDocument[]; mapsSources: NasihGroundingSource[] }> {
  if (externalSignal?.aborted) return { docs: [], mapsSources: [] };
  const cleanQuery = query.trim().slice(0, 120);
  if (!cleanQuery) return { docs: [], mapsSources: [] };
  const endpoint = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(cleanQuery)}&format=json&limit=${limit}`;

  const linked = createLinkedAbortSignal(timeoutMs, externalSignal);
  try {
    const res = await fetch(endpoint, {
      headers: { 'User-Agent': RESEARCH_UA, Accept: 'application/json' },
      signal: linked.signal,
    });
    if (!res.ok) return { docs: [], mapsSources: [] };
    const rows = (await res.json()) as Array<{
      osm_type?: string;
      osm_id?: number;
      lat?: string;
      lon?: string;
      name?: string;
      display_name?: string;
      type?: string;
    }>;
    if (!Array.isArray(rows) || rows.length === 0) return { docs: [], mapsSources: [] };

    const docs: LiveWebDocument[] = [];
    const mapsSources: NasihGroundingSource[] = [];
    for (const row of rows.slice(0, limit)) {
      const osmType = row.osm_type === 'way' || row.osm_type === 'relation' ? row.osm_type : 'node';
      const osmUrl = row.osm_id
        ? validateExternalHttpUrl(`https://www.openstreetmap.org/${osmType}/${row.osm_id}`)
        : null;
      if (!osmUrl) continue;
      const lat = Number(row.lat);
      const lng = Number(row.lon);
      const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
      const title = sanitizeUntrustedExternalText(row.name || row.display_name || 'External Place', 120);
      const displayName = sanitizeUntrustedExternalText(row.display_name || title, 200);
      docs.push({
        title,
        url: osmUrl,
        domain: 'openstreetmap.org',
        sourceName: 'OpenStreetMap Directory',
        snippet: displayName,
        engine: 'openstreetmap',
      });
      mapsSources.push({
        title,
        uri: osmUrl,
        kind: 'maps',
        domain: 'openstreetmap.org',
        snippet: displayName,
        address: displayName,
        ...(hasCoords ? { lat, lng } : {}),
        provider: 'openstreetmap',
        isExternalBusiness: true,
      });
    }
    return { docs, mapsSources };
  } catch {
    return { docs: [], mapsSources: [] };
  } finally {
    linked.cleanup();
  }
}

export interface ResearchQueryPlan {
  englishQueries: string[];
  arabicQueries: string[];
  wikiQueryEn?: string;
  wikiQueryAr?: string;
  osmPlaceQuery?: string;
  focusKeywords?: string[];
}

export function buildHeuristicResearchPlan(userMessage: string, lang: Lang): ResearchQueryPlan {
  const lower = userMessage.toLowerCase();
  const hasArabic = /[\u0600-\u06FF]/.test(userMessage);
  const englishQueries: string[] = [];
  const arabicQueries: string[] = [];
  let wikiQueryEn: string | undefined;
  let wikiQueryAr: string | undefined;
  let osmPlaceQuery: string | undefined;
  let focusKeywords: string[] = [];

  // 1. Fine art / Ivan Aivazovsky / Antiques
  if (/aivazovsky|أيفازوفسكي|ايفازوفسكي|أيفازوفسكى/i.test(userMessage)) {
    englishQueries.push(
      'Ivan Aivazovsky Sotheby OR Christie OR Bonhams sold',
      'Ivan Aivazovsky painting auction price estimate'
    );
    arabicQueries.push('لوحات إيفان أيفازوفسكي مزاد سوذبيز');
    wikiQueryEn = 'Ivan Aivazovsky';
    osmPlaceQuery = 'art gallery Zamalek Cairo';
    focusKeywords = ['Sotheby', 'Christie', 'Bonhams', 'million', 'auction', 'estimate', '$', '£'];
  } else if (
    /(لوح[ةه]\s*زيت|تحف|انتيك|أنتيك|لوحة\s*فنية|مخطوط|مزاد|fine\s*art|oil\s*painting|antique|auction|manuscript)/i.test(
      userMessage
    )
  ) {
    const clean = userMessage.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().slice(0, 75);
    if (hasArabic) arabicQueries.push(`${clean} مزاد تقييم سعر`);
    englishQueries.push(`${clean} auction appraisal price Sotheby Christie`);
    osmPlaceQuery = 'art gallery Cairo Egypt';
    focusKeywords = ['Sotheby', 'Christie', 'auction', 'appraisal', 'price', 'museum'];
  }

  // 2. Electronics / Laptops / Phones
  if (/(macbook|ماك\s*بوك|iphone|ايفون|آيفون|samsung|سامسونج|laptop|لابتوب|playstation|بلايستيشن|camera|كاميرا)/i.test(userMessage)) {
    const clean = userMessage.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().slice(0, 70);
    if (/macbook|ماك\s*بوك/i.test(lower)) {
      englishQueries.push('MacBook Pro M2 used price market');
      arabicQueries.push('سعر ماك بوك برو مصر');
      wikiQueryEn = 'MacBook Pro';
    } else if (/iphone|ايفون|آيفون/i.test(lower)) {
      englishQueries.push('iPhone 14 Pro used price comparison');
      arabicQueries.push('سعر ايفون 14 برو مستعمل مصر');
    } else {
      if (hasArabic) arabicQueries.push(`سعر ${clean} مصر`);
      englishQueries.push(`${clean} price comparison`);
    }
    if (/صيان|تصليح|repair|معادي|maadi/i.test(lower)) {
      osmPlaceQuery = 'computer repair Maadi Cairo';
    }
  }

  // 3. Vintage watches / rare collectibles
  if (/(watch|chronometer|rolex|omega|patek|ساع[ةه]\s*(?:سويسر|قديم|نادر|تاريخ)|كرونومتر|مقتني|نادر)/i.test(userMessage)) {
    englishQueries.push('vintage Swiss mechanical chronometer watch auction price');
    if (hasArabic) arabicQueries.push('سعر الساعات السويسرية القديمة المزادات');
    wikiQueryEn = 'Chronometer watch';
    focusKeywords = ['auction', 'Swiss', 'chronometer', 'price', 'collector', 'Omega', 'Rolex'];
  }

  // Local service / roadside / car electrician queries are routed directly to server/localPlacesSearch.ts
  // (Google Places API New) instead of generic news RSS or hardcoded tow-truck substitutions.

  // 5. Musical instruments / violin luthier / restoration
  if (/(كمان|فيولين|عود|ترميم|violin|luthier|restorer|instrument)/i.test(userMessage)) {
    englishQueries.push('violin luthier restoration Egypt Cairo Alexandria');
    arabicQueries.push('ترميم وصيانة الكمان والآلات الموسيقية مصر');
    wikiQueryEn = 'Luthier';
    osmPlaceQuery = 'music store Alexandria Egypt';
  }

  // 6. General fallback for ANY other open-category item/need/skill
  // Guard: Only perform Wikipedia searches for concrete items, artists, or historical objects — NEVER for general how-to or platform questions
  const isGenericChatQuestion = /(إزاي|ازاي|كيف|تطبيق|منصة|استفيد|أستفيد|شرح|حاجاتي|محتاجاتي|مين انت|من أنت|how does|what is)/i.test(userMessage);

  if (!isGenericChatQuestion && englishQueries.length === 0 && arabicQueries.length === 0) {
    const clean = userMessage.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    const shortQ = clean.split(' ').slice(0, 8).join(' ');
    if (hasArabic) {
      arabicQueries.push(`${shortQ} مصر`);
    } else {
      englishQueries.push(`${shortQ} market price`);
    }
  }

  return {
    englishQueries: [...new Set(englishQueries)].slice(0, 2),
    arabicQueries: [...new Set(arabicQueries)].slice(0, 2),
    wikiQueryEn,
    wikiQueryAr,
    osmPlaceQuery,
    focusKeywords,
  };
}

export async function runLiveExternalWebResearch(
  plan: ResearchQueryPlan,
  options?: { includeMapsPlaces?: boolean; timeoutMs?: number; signal?: AbortSignal }
): Promise<LiveExternalResearchResult> {
  if (options?.signal?.aborted) {
    return {
      ok: false,
      queriesExecuted: [],
      documents: [],
      webSources: [],
      mapsSources: [],
      enginesUsed: [],
      error: 'External research aborted by caller.',
    };
  }
  const timeoutMs = options?.timeoutMs ?? 6_000;
  const externalSignal = options?.signal;
  const queriesExecuted: string[] = [];
  const tasks: Array<Promise<{ kind: 'web' | 'osm'; docs: LiveWebDocument[]; maps?: NasihGroundingSource[] }>> = [];

  for (const q of plan.englishQueries.slice(0, 2)) {
    queriesExecuted.push(q);
    tasks.push(
      fetchGoogleNewsSearch(q, 'en', 4, timeoutMs, externalSignal).then((docs) => ({ kind: 'web' as const, docs }))
    );
  }
  for (const q of plan.arabicQueries.slice(0, 2)) {
    queriesExecuted.push(q);
    tasks.push(
      fetchGoogleNewsSearch(q, 'ar', 4, timeoutMs, externalSignal).then((docs) => ({ kind: 'web' as const, docs }))
    );
  }
  if (plan.wikiQueryEn) {
    queriesExecuted.push(`Wikipedia: ${plan.wikiQueryEn}`);
    tasks.push(
      fetchWikipediaResearch(plan.wikiQueryEn, 'en', plan.focusKeywords || [], timeoutMs, externalSignal).then((docs) => ({
        kind: 'web' as const,
        docs,
      }))
    );
  }
  if (plan.wikiQueryAr) {
    queriesExecuted.push(`Wikipedia AR: ${plan.wikiQueryAr}`);
    tasks.push(
      fetchWikipediaResearch(plan.wikiQueryAr, 'ar', plan.focusKeywords || [], timeoutMs, externalSignal).then((docs) => ({
        kind: 'web' as const,
        docs,
      }))
    );
  }
  if (plan.osmPlaceQuery && options?.includeMapsPlaces !== false) {
    queriesExecuted.push(`OSM Places: ${plan.osmPlaceQuery}`);
    tasks.push(
      fetchOpenStreetMapPlaces(plan.osmPlaceQuery, 3, timeoutMs, externalSignal).then(({ docs, mapsSources }) => ({
        kind: 'osm' as const,
        docs,
        maps: mapsSources,
      }))
    );
  }

  if (tasks.length === 0) {
    return {
      ok: false,
      queriesExecuted: [],
      documents: [],
      webSources: [],
      mapsSources: [],
      enginesUsed: [],
      error: 'No research queries generated.',
    };
  }

  const settled = await Promise.allSettled(tasks);
  const documents: LiveWebDocument[] = [];
  const webSources: NasihGroundingSource[] = [];
  const mapsSources: NasihGroundingSource[] = [];
  const seenUrls = new Set<string>();
  const enginesUsed = new Set<string>();

  for (const res of settled) {
    if (res.status !== 'fulfilled') continue;
    const { docs, maps } = res.value;
    for (const doc of docs) {
      if (seenUrls.has(doc.url)) continue;
      seenUrls.add(doc.url);
      documents.push(doc);
      enginesUsed.add(doc.engine);
      if (doc.engine !== 'openstreetmap') {
        webSources.push({
          title: doc.title,
          uri: doc.url,
          kind: 'web',
          domain: doc.domain,
          snippet: doc.snippet.slice(0, 180),
        });
      }
    }
    if (Array.isArray(maps)) {
      for (const m of maps) {
        if (!mapsSources.some((existing) => existing.uri === m.uri)) {
          mapsSources.push(m);
        }
      }
    }
  }

  return {
    ok: documents.length > 0,
    queriesExecuted,
    documents: documents.slice(0, 10),
    webSources: webSources.slice(0, 8),
    mapsSources: mapsSources.slice(0, 4),
    enginesUsed: Array.from(enginesUsed),
    error: documents.length === 0 ? 'No live external web documents returned.' : undefined,
  };
}
