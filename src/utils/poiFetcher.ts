import { PoiCategory, RoutePoi, TrackPoint } from '../types/gpx';
import { snapPointToRoute } from './gpxParser';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const deadOverpassEndpoints = new Set<string>();
const routePoiCache = new Map<string, RoutePoi[]>();

function buildRouteCacheKey(points: TrackPoint[]): string {
  const first = points[0];
  const mid = points[Math.floor(points.length / 2)];
  const last = points[points.length - 1];
  return `v2:${points.length}:${first.lat.toFixed(4)},${first.lon.toFixed(4)}:${mid.lat.toFixed(
    4
  )},${mid.lon.toFixed(4)}:${last.lat.toFixed(4)},${last.lon.toFixed(4)}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function samplePolylineVertices(points: TrackPoint[], maxVertices = 14): TrackPoint[] {
  if (points.length <= maxVertices) return points;
  const totalDist = points[points.length - 1].distKm;
  const stepKm = Math.max(0.6, totalDist / (maxVertices - 1));
  const sampled: TrackPoint[] = [points[0]];
  let lastDist = points[0].distKm;

  for (let i = 1; i < points.length - 1; i++) {
    if (points[i].distKm - lastDist >= stepKm) {
      sampled.push(points[i]);
      lastDist = points[i].distKm;
    }
  }
  sampled.push(points[points.length - 1]);
  return sampled;
}

function detectWikiEditions(points: TrackPoint[]): string[] {
  const mid = points[Math.floor(points.length / 2)];
  const { lat, lon } = mid;
  const langs = new Set<string>();

  // Poland
  if (lat >= 48.9 && lat <= 54.9 && lon >= 14.0 && lon <= 24.2) {
    langs.add('pl');
  }
  // Czechia
  if (lat >= 48.5 && lat <= 51.1 && lon >= 12.0 && lon <= 18.9) {
    langs.add('cs');
  }
  // Slovakia
  if (lat >= 47.7 && lat <= 49.65 && lon >= 16.8 && lon <= 22.6) {
    langs.add('sk');
  }
  // Germany / Austria / Switzerland
  if (lat >= 45.8 && lat <= 55.1 && lon >= 5.8 && lon <= 17.2) {
    langs.add('de');
  }
  // Italy / France / Spain fallbacks
  if (lat >= 36.5 && lat <= 47.2 && lon >= 6.5 && lon <= 18.6) langs.add('it');
  if (lat >= 42.0 && lat <= 51.2 && lon >= -5.2 && lon <= 8.5) langs.add('fr');
  if (lat >= 36.0 && lat <= 43.9 && lon >= -9.5 && lon <= 3.5) langs.add('es');

  if (langs.size === 0) {
    langs.add('en');
    langs.add('pl');
  } else if (langs.size === 1) {
    langs.add('en');
  }

  return Array.from(langs).slice(0, 2);
}

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

function classifyOsmElement(tags: Record<string, string>): {
  category: PoiCategory;
  subType: string;
  priority: number;
  maxOffRouteM: number;
} | null {
  if (!tags.name && tags.amenity !== 'drinking_water' && tags.amenity !== 'bicycle_repair_station') {
    return null;
  }

  if (tags.natural === 'peak' || tags.natural === 'volcano') {
    return { category: 'peak', subType: 'Szczyt', priority: 92, maxOffRouteM: 1800 };
  }
  if (tags.natural === 'saddle' || tags.mountain_pass === 'yes') {
    return { category: 'peak', subType: 'Przełęcz', priority: 98, maxOffRouteM: 900 };
  }
  if (tags.natural === 'hill') {
    return { category: 'peak', subType: 'Wzgórze', priority: 78, maxOffRouteM: 1200 };
  }

  if (tags.place === 'city') {
    return { category: 'town', subType: 'Miasto', priority: 100, maxOffRouteM: 2200 };
  }
  if (tags.place === 'town') {
    return { category: 'town', subType: 'Miasteczko', priority: 94, maxOffRouteM: 1800 };
  }
  if (tags.place === 'village') {
    return { category: 'town', subType: 'Wieś', priority: 84, maxOffRouteM: 1300 };
  }
  if (tags.place === 'hamlet') {
    return { category: 'town', subType: 'Przysiółek', priority: 66, maxOffRouteM: 750 };
  }

  if (tags.tourism === 'viewpoint') {
    return { category: 'viewpoint', subType: 'Punkt widokowy', priority: 82, maxOffRouteM: 650 };
  }
  if (tags.historic === 'castle' || tags.historic === 'fort') {
    return { category: 'viewpoint', subType: 'Zamek / Twierdza', priority: 88, maxOffRouteM: 900 };
  }
  if (tags.historic === 'ruins' || tags.historic === 'monument' || tags.man_made === 'tower') {
    return { category: 'viewpoint', subType: 'Zabytek / Wieża', priority: 75, maxOffRouteM: 650 };
  }
  if (tags.tourism === 'attraction') {
    return { category: 'viewpoint', subType: 'Atrakcja', priority: 74, maxOffRouteM: 600 };
  }

  if (tags.tourism === 'alpine_hut' || tags.tourism === 'wilderness_hut') {
    return { category: 'service', subType: 'Schronisko', priority: 85, maxOffRouteM: 800 };
  }
  if (tags.amenity === 'drinking_water') {
    return { category: 'service', subType: 'Woda pitna', priority: 62, maxOffRouteM: 350 };
  }
  if (tags.amenity === 'bicycle_repair_station') {
    return { category: 'service', subType: 'Stacja naprawy', priority: 68, maxOffRouteM: 350 };
  }

  return null;
}

async function tryOverpassDiscovery(points: TrackPoint[], signal?: AbortSignal): Promise<RoutePoi[]> {
  const activeEndpoints = OVERPASS_ENDPOINTS.filter((ep) => !deadOverpassEndpoints.has(ep));
  if (activeEndpoints.length === 0) return [];

  const sampled = samplePolylineVertices(points, 28);
  const coordList = sampled.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(',');

  const query = `
[out:json][timeout:6];
(
  node(around:1500,${coordList})["natural"~"^(peak|saddle)$"]["name"];
  node(around:800,${coordList})["mountain_pass"="yes"]["name"];
  node(around:1400,${coordList})["place"~"^(city|town|village)$"]["name"];
  node(around:600,${coordList})["tourism"~"^(viewpoint|alpine_hut|attraction)$"]["name"];
  node(around:700,${coordList})["historic"~"^(castle|ruins|monument)$"]["name"];
  node(around:350,${coordList})["amenity"~"^(drinking_water|bicycle_repair_station)$"];
);
out 180;
`.trim();

  const attempts = activeEndpoints.map(async (endpoint) => {
    const response = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
      },
      2500,
      signal
    );
    if (!response.ok) {
      deadOverpassEndpoints.add(endpoint);
      throw new Error(`HTTP ${response.status}`);
    }
    const text = await response.text();
    if (!text.trim().startsWith('{')) {
      deadOverpassEndpoints.add(endpoint);
      throw new Error('Non-JSON Overpass response');
    }
    const parsed = JSON.parse(text) as { elements?: OsmElement[]; error?: string };
    if (!parsed || !Array.isArray(parsed.elements) || parsed.error) {
      deadOverpassEndpoints.add(endpoint);
      throw new Error(parsed?.error || 'Overpass error');
    }

    const out: RoutePoi[] = [];
    for (const el of parsed.elements) {
      const tags = el.tags || {};
      const meta = classifyOsmElement(tags);
      if (!meta) continue;

      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      if (lat === undefined || lon === undefined) continue;

      const displayName = tags['name:pl'] || tags.name || meta.subType;
      const snapped = snapPointToRoute(lat, lon, points);
      if (snapped.offRouteMeters > meta.maxOffRouteM) continue;

      const parsedEle = tags.ele ? parseFloat(tags.ele.replace(',', '.')) : NaN;
      const ele = Number.isFinite(parsedEle) ? Math.round(parsedEle) : undefined;
      const proximityBonus = Math.max(0, 12 - Math.floor(snapped.offRouteMeters / 120));

      out.push({
        id: `osm-${el.type}-${el.id}`,
        name: displayName,
        category: meta.category,
        subType: meta.subType,
        lat,
        lon,
        ele,
        routeDistKm: Math.round(snapped.routeDistKm * 100) / 100,
        routeEle: Math.round(snapped.routeEle),
        offRouteMeters: snapped.offRouteMeters,
        description: tags.description || (tags.population ? `Populacja: ~${tags.population}` : undefined),
        source: 'osm',
        priority: meta.priority + proximityBonus,
      });
    }
    return out;
  });

  try {
    return await Promise.any(attempts);
  } catch {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return [];
  }
}

const WIKIDATA_CLASS_MAP: Record<string, { category: PoiCategory; subType: string; priority: number; maxOffM: number }> = {
  Q8502: { category: 'peak', subType: 'Szczyt', priority: 95, maxOffM: 1800 },
  Q207326: { category: 'peak', subType: 'Szczyt', priority: 95, maxOffM: 1800 },
  Q54050: { category: 'peak', subType: 'Wzgórze', priority: 80, maxOffM: 1400 },
  Q133056: { category: 'peak', subType: 'Przełęcz', priority: 98, maxOffM: 1200 },
  Q515: { category: 'town', subType: 'Miasto', priority: 100, maxOffM: 2500 },
  Q3957: { category: 'town', subType: 'Miasteczko', priority: 94, maxOffM: 2000 },
  Q532: { category: 'town', subType: 'Wieś', priority: 86, maxOffM: 1500 },
  Q5153359: { category: 'town', subType: 'Miejscowość', priority: 90, maxOffM: 1800 },
  Q18511725: { category: 'town', subType: 'Osada / Dzielnica', priority: 78, maxOffM: 1200 },
  Q15303838: { category: 'town', subType: 'Miejscowość', priority: 86, maxOffM: 1800 },
  Q262166: { category: 'town', subType: 'Miejscowość', priority: 88, maxOffM: 1800 },
  Q667509: { category: 'town', subType: 'Miejscowość', priority: 88, maxOffM: 1800 },
  Q3191695: { category: 'town', subType: 'Miejscowość', priority: 88, maxOffM: 1800 },
  Q23413: { category: 'viewpoint', subType: 'Zamek', priority: 90, maxOffM: 1200 },
  Q16560: { category: 'viewpoint', subType: 'Pałac / Zamek', priority: 88, maxOffM: 1200 },
  Q17715832: { category: 'viewpoint', subType: 'Ruiny zamku', priority: 86, maxOffM: 1200 },
  Q1440300: { category: 'viewpoint', subType: 'Wieża widokowa', priority: 92, maxOffM: 1200 },
  Q6017969: { category: 'viewpoint', subType: 'Punkt widokowy', priority: 88, maxOffM: 1000 },
  Q4989906: { category: 'viewpoint', subType: 'Pomnik / Zabytek', priority: 78, maxOffM: 800 },
  Q570116: { category: 'viewpoint', subType: 'Atrakcja', priority: 80, maxOffM: 900 },
  Q182676: { category: 'service', subType: 'Schronisko górskie', priority: 88, maxOffM: 1000 },
};

function computeRouteBoxes(points: TrackPoint[], maxBoxes = 3): { minLat: number; minLon: number; maxLat: number; maxLon: number }[] {
  const chunkSize = Math.max(2, Math.ceil(points.length / maxBoxes));
  const boxes: { minLat: number; minLon: number; maxLat: number; maxLon: number }[] = [];
  const padLat = 0.018; // ~2 km
  const padLon = 0.028; // ~2 km in central Europe

  for (let i = 0; i < points.length; i += chunkSize) {
    const slice = points.slice(i, Math.min(points.length, i + chunkSize + 1));
    let minLat = Infinity;
    let minLon = Infinity;
    let maxLat = -Infinity;
    let maxLon = -Infinity;
    for (const p of slice) {
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
    boxes.push({
      minLat: minLat - padLat,
      minLon: minLon - padLon,
      maxLat: maxLat + padLat,
      maxLon: maxLon + padLon,
    });
  }
  return boxes;
}

interface WikidataBinding {
  place?: { value: string };
  placeLabel?: { value: string };
  cls?: { value: string };
  ele?: { value: string };
  coord?: { value: string };
}

async function fetchWikidataPois(points: TrackPoint[], signal?: AbortSignal): Promise<RoutePoi[]> {
  const boxes = computeRouteBoxes(points, 3);
  const classList = Object.keys(WIKIDATA_CLASS_MAP)
    .map((q) => `wd:${q}`)
    .join(' ');

  const allPois: RoutePoi[] = [];

  await Promise.all(
    boxes.map(async (box) => {
      try {
        const sparql = `
SELECT DISTINCT ?place ?placeLabel ?cls ?ele ?coord WHERE {
  SERVICE wikibase:box {
    ?place wdt:P625 ?coord .
    bd:serviceParam wikibase:cornerSouthWest "Point(${box.minLon.toFixed(4)} ${box.minLat.toFixed(4)})"^^geo:wktLiteral .
    bd:serviceParam wikibase:cornerNorthEast "Point(${box.maxLon.toFixed(4)} ${box.maxLat.toFixed(4)})"^^geo:wktLiteral .
  }
  ?place wdt:P31 ?cls .
  VALUES ?cls { ${classList} }
  OPTIONAL { ?place wdt:P2044 ?ele . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "pl,cs,sk,de,en". }
} LIMIT 120`.trim();

        const res = await fetchWithTimeout(
          `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
          { headers: { Accept: 'application/sparql-results+json' } },
          4500,
          signal
        );
        if (!res.ok) return;

        const data = (await res.json()) as { results?: { bindings?: WikidataBinding[] } };
        for (const row of data.results?.bindings || []) {
          const name = row.placeLabel?.value;
          const coordWkt = row.coord?.value;
          const clsUri = row.cls?.value;
          if (!name || !coordWkt || !clsUri || /^Q\d+$/.test(name)) continue;

          const coordMatch = /Point\(([-\d.]+)\s+([-\d.]+)\)/.exec(coordWkt);
          if (!coordMatch) continue;
          const lon = parseFloat(coordMatch[1]);
          const lat = parseFloat(coordMatch[2]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

          const qId = clsUri.split('/').pop() || '';
          const meta = WIKIDATA_CLASS_MAP[qId];
          if (!meta) continue;

          const snapped = snapPointToRoute(lat, lon, points);
          if (snapped.offRouteMeters > meta.maxOffM) continue;

          const parsedEle = row.ele?.value ? parseFloat(row.ele.value) : NaN;
          const ele = Number.isFinite(parsedEle) ? Math.round(parsedEle) : undefined;
          const proximityBonus = Math.max(0, 10 - Math.floor(snapped.offRouteMeters / 160));
          const entityId = row.place?.value.split('/').pop() || `${lat}-${lon}`;

          allPois.push({
            id: `wd-${entityId}`,
            name,
            category: meta.category,
            subType: meta.subType,
            lat,
            lon,
            ele,
            routeDistKm: Math.round(snapped.routeDistKm * 100) / 100,
            routeEle: Math.round(snapped.routeEle),
            offRouteMeters: snapped.offRouteMeters,
            source: 'osm',
            priority: meta.priority + proximityBonus,
          });
        }
      } catch (err) {
        if (signal?.aborted) throw err;
      }
    })
  );

  return allPois;
}

function classifyWikipediaTitle(title: string): {
  category: PoiCategory;
  subType: string;
  priority: number;
} {
  const lower = title.toLowerCase();
  if (/\b(przełęcz|sedlo|průsmyk|saddle|pass|joch)\b/.test(lower) || /\((przełęcz|sedlo)/.test(lower)) {
    return { category: 'peak', subType: 'Przełęcz', priority: 96 };
  }
  if (
    /\b(szczyt|góra|hora|vrch|vrchol|kopec|hřeben|kóta|wierch|kopa|skała|skały|skála|skály|turnia|berg|spitze|peak)\b/.test(
      lower
    ) ||
    /\((szczyt|góra|wzniesienie|hora|vrch|kopec|beskydy|jeseníky|krkonoše)/.test(lower)
  ) {
    return { category: 'peak', subType: 'Szczyt', priority: 91 };
  }
  if (/\b(schronisko|bacówka|chatka|chata|bouda|útulna|hütte|shelter|hostel)\b/.test(lower)) {
    return { category: 'service', subType: 'Schronisko', priority: 84 };
  }
  if (
    /\b(zamek|pałac|twierdza|ruiny|skocznia|wieża|muzeum|kościół|kaplica|sanktuarium|jaskinia|dolina|wodospad|rezerwat|pomnik|maczuga|brama|park|hrad|zámek|zřícenina|tvrz|rozhledna|vyhlídka|kostel|kaple|jeskyně|vodopád|přehrada|památník|pomník|schloss|burg|turm)\b/.test(
      lower
    )
  ) {
    return { category: 'viewpoint', subType: 'Atrakcja / Zabytek', priority: 82 };
  }
  if (
    /\b(wieś|osada|dzielnica|gmina|obec|město|městys|vesnice|část obce|okres)\b/.test(lower) ||
    /\((wieś|powiat|województwo|okres|obec)/.test(lower)
  ) {
    return { category: 'town', subType: 'Miejscowość', priority: 83 };
  }
  return { category: 'viewpoint', subType: 'Ciekawe miejsce', priority: 74 };
}

interface WikiGeoItem {
  pageid: number;
  title: string;
  lat: number;
  lon: number;
  dist: number;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    osm_type?: string;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    city?: string;
    town?: string;
    village?: string;
  };
}

async function fetchWikipediaAndPhotonPois(
  points: TrackPoint[],
  signal?: AbortSignal
): Promise<RoutePoi[]> {
  const sampleCount = Math.min(8, Math.max(4, Math.ceil(points[points.length - 1].distKm / 5)));
  const sampled = samplePolylineVertices(points, sampleCount);
  const wikiLangs = detectWikiEditions(points);

  const results: RoutePoi[] = [];

  const tasks = sampled.map(async (pt) => {
    const localPois: RoutePoi[] = [];

    const wikiPromises = wikiLangs.map(async (lang) => {
      try {
        const wikiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${pt.lat.toFixed(
          5
        )}|${pt.lon.toFixed(5)}&gsradius=2000&gslimit=12&format=json&origin=*`;
        const res = await fetchWithTimeout(wikiUrl, {}, 3500, signal);
        if (!res.ok) return;
        const json = (await res.json()) as { query?: { geosearch?: WikiGeoItem[] } };
        const items = json.query?.geosearch || [];
        for (const item of items) {
          if (/^(Ulica|Aleja|Parafia|Linia kolejowa|Przystanek|Gmina |Seznam |Římskokatolická)/i.test(item.title)) {
            continue;
          }

          const snapped = snapPointToRoute(item.lat, item.lon, points);
          if (snapped.offRouteMeters > 1600) continue;

          const meta = classifyWikipediaTitle(item.title);
          const cleanName = item.title.replace(/\s*\([^)]*\)\s*$/, '').trim();
          const proximityBonus = Math.max(0, 10 - Math.floor(snapped.offRouteMeters / 160));

          localPois.push({
            id: `wiki-${lang}-${item.pageid}`,
            name: cleanName,
            category: meta.category,
            subType: meta.subType,
            lat: item.lat,
            lon: item.lon,
            routeDistKm: Math.round(snapped.routeDistKm * 100) / 100,
            routeEle: Math.round(snapped.routeEle),
            offRouteMeters: snapped.offRouteMeters,
            source: 'osm',
            priority: meta.priority + proximityBonus,
          });
        }
      } catch (err) {
        if (signal?.aborted) throw err;
      }
    });

    const photonPromise = (async () => {
      try {
        const photonUrl = `https://photon.komoot.io/reverse?lat=${pt.lat.toFixed(5)}&lon=${pt.lon.toFixed(
          5
        )}&limit=5`;
        const res = await fetchWithTimeout(photonUrl, {}, 3000, signal);
        if (res.ok) {
          const json = (await res.json()) as { features?: PhotonFeature[] };
          for (const feat of json.features || []) {
            const coords = feat.geometry?.coordinates;
            const props = feat.properties;
            if (!coords || !props) continue;
            const [lon, lat] = coords;
            const snapped = snapPointToRoute(lat, lon, points);
            if (snapped.offRouteMeters > 1500) continue;

            const tags: Record<string, string> = {};
            if (props.osm_key && props.osm_value) {
              tags[props.osm_key] = props.osm_value;
            }
            if (props.name) tags.name = props.name;

            const meta = classifyOsmElement(tags);
            if (meta && props.name) {
              localPois.push({
                id: `photon-${props.osm_type || 'N'}-${props.osm_id || `${lat}-${lon}`}`,
                name: props.name,
                category: meta.category,
                subType: meta.subType,
                lat,
                lon,
                routeDistKm: Math.round(snapped.routeDistKm * 100) / 100,
                routeEle: Math.round(snapped.routeEle),
                offRouteMeters: snapped.offRouteMeters,
                source: 'osm',
                priority: meta.priority,
              });
            } else {
              const placeName = props.city || props.town || props.village;
              if (placeName) {
                const subType = props.city ? 'Miasto' : props.town ? 'Miasteczko' : 'Wieś';
                localPois.push({
                  id: `photon-place-${placeName.toLowerCase()}`,
                  name: placeName,
                  category: 'town',
                  subType,
                  lat: pt.lat,
                  lon: pt.lon,
                  routeDistKm: Math.round(pt.distKm * 100) / 100,
                  routeEle: Math.round(pt.ele),
                  offRouteMeters: 0,
                  source: 'osm',
                  priority: props.city ? 96 : props.town ? 90 : 82,
                });
              }
            }
          }
        }
      } catch (err) {
        if (signal?.aborted) throw err;
      }
    })();

    await Promise.all([...wikiPromises, photonPromise]);
    return localPois;
  });

  const chunks = await Promise.all(tasks);
  for (const chunk of chunks) {
    results.push(...chunk);
  }
  return results;
}

function normalizeForDedupe(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/sz/g, 's')
    .replace(/cz/g, 'c')
    .replace(/rz/g, 'r')
    .replace(/w/g, 'v')
    .replace(/[^a-z0-9]/g, '');
}

function areSimilarPlaceNames(a: string, b: string): boolean {
  const na = normalizeForDedupe(a);
  const nb = normalizeForDedupe(b);
  if (na === nb) return true;
  if (na.length < 5 || nb.length < 5) return false;
  if (Math.abs(na.length - nb.length) > 2) return false;
  // Simple edit distance <= 2 for Polish/Czech spelling variants (e.g. malenowice vs malenovice)
  const dp: number[][] = Array.from({ length: na.length + 1 }, () => new Array(nb.length + 1).fill(0));
  for (let i = 0; i <= na.length; i++) dp[i][0] = i;
  for (let j = 0; j <= nb.length; j++) dp[0][j] = j;
  for (let i = 1; i <= na.length; i++) {
    for (let j = 1; j <= nb.length; j++) {
      const cost = na[i - 1] === nb[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[na.length][nb.length] <= 2;
}

function dedupeAndSortPois(rawCandidates: RoutePoi[]): RoutePoi[] {
  const deduped: RoutePoi[] = [];

  const sorted = rawCandidates
    .slice()
    .sort((a, b) => b.priority - a.priority || (b.ele ? 1 : 0) - (a.ele ? 1 : 0) || a.offRouteMeters - b.offRouteMeters);

  for (const poi of sorted) {
    const duplicate = deduped.some(
      (existing) =>
        Math.abs(existing.routeDistKm - poi.routeDistKm) < 1.2 &&
        areSimilarPlaceNames(existing.name, poi.name)
    );
    if (duplicate) continue;
    deduped.push(poi);
  }

  deduped.sort((a, b) => a.routeDistKm - b.routeDistKm || b.priority - a.priority);
  return deduped;
}

export async function fetchPoisAlongRoute(
  points: TrackPoint[],
  signal?: AbortSignal,
  onPartial?: (pois: RoutePoi[]) => void,
  forceRefresh = false
): Promise<RoutePoi[]> {
  if (points.length < 2) return [];

  const cacheKey = buildRouteCacheKey(points);
  if (!forceRefresh) {
    const cached = routePoiCache.get(cacheKey);
    if (cached) return cached;
  }

  let latestPool: RoutePoi[] = [];

  const pushPartial = (res: RoutePoi[]) => {
    if (res.length > 0 && !signal?.aborted) {
      latestPool = dedupeAndSortPois([...latestPool, ...res]);
      onPartial?.(latestPool);
    }
    return res;
  };

  const wikiPhotonTask = fetchWikipediaAndPhotonPois(points, signal).then(pushPartial);
  const wikidataTask = fetchWikidataPois(points, signal).then(pushPartial);
  const overpassTask = tryOverpassDiscovery(points, signal).then(pushPartial);

  const [overpassPois, wikidataPois, wikiPhotonPois] = await Promise.all([
    overpassTask,
    wikidataTask,
    wikiPhotonTask,
  ]);

  const finalPois = dedupeAndSortPois([...overpassPois, ...wikidataPois, ...wikiPhotonPois]);

  if (finalPois.length === 0) {
    throw new Error('Brak odpowiedzi z zewnętrznych serwisów mapowych.');
  }

  routePoiCache.set(cacheKey, finalPois);
  return finalPois;
}

/**
 * Fetches elevation from Open-Meteo Elevation API when a GPX track lacks <ele> tags.
 */
export async function fetchElevationsForPoints(
  points: { lat: number; lon: number }[],
  signal?: AbortSignal
): Promise<number[] | null> {
  if (points.length === 0) return null;

  const maxSamples = 90;
  const step = Math.max(1, Math.floor((points.length - 1) / (maxSamples - 1)));
  const sampleIndices: number[] = [];
  for (let i = 0; i < points.length; i += step) {
    sampleIndices.push(i);
  }
  if (sampleIndices[sampleIndices.length - 1] !== points.length - 1) {
    sampleIndices.push(points.length - 1);
  }

  const lats = sampleIndices.map((idx) => points[idx].lat.toFixed(5)).join(',');
  const lons = sampleIndices.map((idx) => points[idx].lon.toFixed(5)).join(',');

  const res = await fetchWithTimeout(
    `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`,
    {},
    6000,
    signal
  );
  if (!res.ok) return null;
  const json = (await res.json()) as { elevation?: number[] };
  if (!Array.isArray(json.elevation) || json.elevation.length !== sampleIndices.length) {
    return null;
  }

  const sampleEles = json.elevation;
  const fullEles = new Array<number>(points.length);

  for (let s = 0; s < sampleIndices.length - 1; s++) {
    const idxA = sampleIndices[s];
    const idxB = sampleIndices[s + 1];
    const eleA = sampleEles[s];
    const eleB = sampleEles[s + 1];
    const span = idxB - idxA;
    for (let k = idxA; k <= idxB; k++) {
      const t = span > 0 ? (k - idxA) / span : 0;
      fullEles[k] = eleA + (eleB - eleA) * t;
    }
  }
  return fullEles;
}
