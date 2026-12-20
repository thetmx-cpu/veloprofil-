import {
  ClimbSegment,
  GpxAuthorInfo,
  GpxBounds,
  GpxCopyrightInfo,
  GpxLinkInfo,
  GpxMetadata,
  GpxSegmentInfo,
  GpxTelemetrySummary,
  ParsedRoute,
  PoiCategory,
  RoutePoi,
  RouteStats,
  TrackPoint,
} from '../types/gpx';

const EARTH_RADIUS_M = 6371000;

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

export function bearingDegrees(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lon2 - lon1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

export function snapPointToRoute(
  lat: number,
  lon: number,
  points: TrackPoint[]
): { routeDistKm: number; routeEle: number; offRouteMeters: number; nearestIndex: number } {
  if (points.length === 0) {
    return { routeDistKm: 0, routeEle: 0, offRouteMeters: 0, nearestIndex: 0 };
  }

  let bestDistM = Infinity;
  let bestIdx = 0;

  const step = points.length > 4000 ? 4 : 1;
  for (let i = 0; i < points.length; i += step) {
    const d = haversineMeters(lat, lon, points[i].lat, points[i].lon);
    if (d < bestDistM) {
      bestDistM = d;
      bestIdx = i;
    }
  }

  if (step > 1) {
    const start = Math.max(0, bestIdx - step * 2);
    const end = Math.min(points.length - 1, bestIdx + step * 2);
    for (let i = start; i <= end; i++) {
      const d = haversineMeters(lat, lon, points[i].lat, points[i].lon);
      if (d < bestDistM) {
        bestDistM = d;
        bestIdx = i;
      }
    }
  }

  return {
    routeDistKm: points[bestIdx].distKm,
    routeEle: points[bestIdx].ele,
    offRouteMeters: Math.round(bestDistM),
    nearestIndex: bestIdx,
  };
}

function lerpOptional(a: number | undefined, b: number | undefined, t: number): number | undefined {
  if (a !== undefined && b !== undefined) return a + (b - a) * t;
  return a ?? b;
}

function lerpAngle(a: number | undefined, b: number | undefined, t: number): number | undefined {
  if (a === undefined && b === undefined) return undefined;
  if (a === undefined) return b;
  if (b === undefined) return a;
  let diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

export function interpolatePointAtKm(points: TrackPoint[], targetKm: number): TrackPoint | null {
  if (points.length === 0) return null;
  if (targetKm <= points[0].distKm) return points[0];
  const last = points[points.length - 1];
  if (targetKm >= last.distKm) return last;

  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].distKm <= targetKm) lo = mid;
    else hi = mid;
  }

  const p1 = points[lo];
  const p2 = points[hi];
  const span = p2.distKm - p1.distKm;
  if (span <= 1e-9) return p1;
  const t = (targetKm - p1.distKm) / span;

  const interpTimeMs = lerpOptional(p1.timeMs, p2.timeMs, t);
  const interpHr = lerpOptional(p1.hr, p2.hr, t);
  const interpCad = lerpOptional(p1.cad, p2.cad, t);
  const interpPower = lerpOptional(p1.power, p2.power, t);
  const interpTemp = lerpOptional(p1.temp, p2.temp, t);
  const interpSpeed = lerpOptional(p1.speedKmh, p2.speedKmh, t);

  return {
    lat: p1.lat + (p2.lat - p1.lat) * t,
    lon: p1.lon + (p2.lon - p1.lon) * t,
    ele: p1.ele + (p2.ele - p1.ele) * t,
    rawEle: p1.rawEle + (p2.rawEle - p1.rawEle) * t,
    distKm: targetKm,
    gradePct: p1.gradePct + (p2.gradePct - p1.gradePct) * t,
    time: interpTimeMs !== undefined ? new Date(interpTimeMs).toISOString() : p1.time ?? p2.time,
    timeMs: interpTimeMs,
    elapsedSec: lerpOptional(p1.elapsedSec, p2.elapsedSec, t),
    speedKmh: interpSpeed !== undefined ? Math.round(interpSpeed * 10) / 10 : undefined,
    hr: interpHr !== undefined ? Math.round(interpHr) : undefined,
    cad: interpCad !== undefined ? Math.round(interpCad) : undefined,
    power: interpPower !== undefined ? Math.round(interpPower) : undefined,
    temp: interpTemp !== undefined ? Math.round(interpTemp * 10) / 10 : undefined,
    course: lerpAngle(p1.course, p2.course, t),
    sat: p1.sat ?? p2.sat,
    hdop: lerpOptional(p1.hdop, p2.hdop, t),
    segIndex: t < 0.5 ? p1.segIndex : p2.segIndex,
  };
}

function getDirectChildren(parent: Element | null, localName: string): Element[] {
  if (!parent) return [];
  const target = localName.toLowerCase();
  const matches: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName.toLowerCase() === target) {
      matches.push(child);
    }
  }
  return matches;
}

function getDirectChild(parent: Element | null, localName: string): Element | null {
  if (!parent) return null;
  const target = localName.toLowerCase();
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName.toLowerCase() === target) {
      return child;
    }
  }
  return null;
}

function getDirectChildText(parent: Element | null, localName: string): string | undefined {
  const el = getDirectChild(parent, localName);
  const txt = el?.textContent?.trim();
  return txt ? txt : undefined;
}

function parseFiniteFloat(value: string | undefined | null): number | undefined {
  if (value === undefined || value === null) return undefined;
  const num = parseFloat(value.replace(',', '.'));
  return Number.isFinite(num) ? num : undefined;
}

function collectExtensions(
  parent: Element | null,
  discoveredTags?: Set<string>
): Record<string, string> {
  const extEl = getDirectChild(parent, 'extensions');
  if (!extEl) return {};
  const result: Record<string, string> = {};

  const walk = (node: Element, prefix = '') => {
    const children = Array.from(node.children);
    if (children.length === 0) {
      const key = node.localName.toLowerCase();
      const val = node.textContent?.trim();
      if (val) {
        result[key] = val;
        if (prefix) result[`${prefix}.${key}`] = val;
        discoveredTags?.add(node.tagName || key);
      }
      return;
    }
    for (const child of children) {
      const childKey = child.localName.toLowerCase();
      walk(child, childKey === 'trackpointextension' || childKey === 'gpxtpx' ? prefix : childKey);
    }
  };

  for (const child of Array.from(extEl.children)) {
    walk(child);
  }
  return result;
}

function pickExtensionNumber(ext: Record<string, string>, keys: string[]): number | undefined {
  for (const k of keys) {
    if (ext[k] !== undefined) {
      const n = parseFiniteFloat(ext[k]);
      if (n !== undefined) return n;
    }
  }
  return undefined;
}

function extractLinks(parent: Element | null): GpxLinkInfo[] {
  return getDirectChildren(parent, 'link')
    .map((el) => {
      const href = el.getAttribute('href')?.trim() || '';
      const text = getDirectChildText(el, 'text');
      const type = getDirectChildText(el, 'type');
      return { href, text, type };
    })
    .filter((l) => Boolean(l.href));
}

function smoothElevations(points: { distKm: number; rawEle: number }[], windowMeters = 160): number[] {
  const n = points.length;
  if (n <= 2) return points.map((p) => p.rawEle);

  const windowKm = windowMeters / 1000;
  const smoothed = new Array<number>(n);

  let left = 0;
  let right = 0;

  for (let i = 0; i < n; i++) {
    const d = points[i].distKm;
    while (left < i && d - points[left].distKm > windowKm) left++;
    while (right + 1 < n && points[right + 1].distKm - d <= windowKm) right++;

    let weightedSum = 0;
    let totalWeight = 0;
    for (let j = left; j <= right; j++) {
      const distDiff = Math.abs(points[j].distKm - d);
      const w = Math.max(0.05, 1 - distDiff / (windowKm * 1.15));
      weightedSum += points[j].rawEle * w;
      totalWeight += w;
    }
    smoothed[i] = totalWeight > 0 ? weightedSum / totalWeight : points[i].rawEle;
  }

  return smoothed;
}

function smoothSpeeds(rawSpeeds: (number | undefined)[], distsKm: number[], windowMeters = 120): (number | undefined)[] {
  const n = rawSpeeds.length;
  const hasAny = rawSpeeds.some((s) => s !== undefined);
  if (!hasAny) return rawSpeeds;

  const windowKm = windowMeters / 1000;
  const out = new Array<number | undefined>(n);
  let left = 0;
  let right = 0;

  for (let i = 0; i < n; i++) {
    if (rawSpeeds[i] === undefined) {
      out[i] = undefined;
      continue;
    }
    const d = distsKm[i];
    while (left < i && d - distsKm[left] > windowKm) left++;
    while (right + 1 < n && distsKm[right + 1] - d <= windowKm) right++;

    let sum = 0;
    let weightSum = 0;
    for (let j = left; j <= right; j++) {
      const v = rawSpeeds[j];
      if (v === undefined) continue;
      const w = Math.max(0.1, 1 - Math.abs(distsKm[j] - d) / (windowKm * 1.2));
      sum += v * w;
      weightSum += w;
    }
    out[i] = weightSum > 0 ? Math.round((sum / weightSum) * 10) / 10 : rawSpeeds[i];
  }
  return out;
}

function computeGrades(points: { distKm: number; ele: number }[], halfWindowMeters = 90): number[] {
  const n = points.length;
  if (n <= 1) return points.map(() => 0);
  const halfKm = halfWindowMeters / 1000;
  const grades = new Array<number>(n);

  let left = 0;
  let right = 0;

  for (let i = 0; i < n; i++) {
    const d = points[i].distKm;
    while (left < i && d - points[left].distKm > halfKm) left++;
    while (right + 1 < n && points[right + 1].distKm - d <= halfKm) right++;

    const lIdx = left === i && i > 0 ? i - 1 : left;
    const rIdx = right === i && i < n - 1 ? i + 1 : right;
    const spanM = (points[rIdx].distKm - points[lIdx].distKm) * 1000;

    if (spanM < 8) {
      grades[i] = 0;
    } else {
      const rawGrade = ((points[rIdx].ele - points[lIdx].ele) / spanM) * 100;
      grades[i] = Math.max(-35, Math.min(35, Math.round(rawGrade * 10) / 10));
    }
  }
  return grades;
}

function calculateAscentDescent(points: { ele: number }[], thresholdM = 3.5): { ascent: number; descent: number } {
  if (points.length < 2) return { ascent: 0, descent: 0 };
  let ascent = 0;
  let descent = 0;
  let anchorEle = points[0].ele;

  for (let i = 1; i < points.length; i++) {
    const diff = points[i].ele - anchorEle;
    if (diff >= thresholdM) {
      ascent += diff;
      anchorEle = points[i].ele;
    } else if (diff <= -thresholdM) {
      descent += Math.abs(diff);
      anchorEle = points[i].ele;
    }
  }
  return { ascent: Math.round(ascent), descent: Math.round(descent) };
}

function classifyClimb(lengthKm: number, avgGradePct: number, elevGainM: number): ClimbSegment['category'] {
  const score = (elevGainM * elevGainM) / Math.max(lengthKm * 1000, 300) + elevGainM * 0.08 + avgGradePct * 2;
  if (elevGainM >= 800 || score >= 130) return 'HC';
  if (elevGainM >= 450 || score >= 75) return '1';
  if (elevGainM >= 250 || score >= 45) return '2';
  if (elevGainM >= 130 || score >= 25) return '3';
  if (elevGainM >= 70 || score >= 14) return '4';
  return 'Podjazd';
}

export function detectClimbs(points: TrackPoint[]): ClimbSegment[] {
  if (points.length < 10) return [];

  const bins: TrackPoint[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    if (points[i].distKm - bins[bins.length - 1].distKm >= 0.08 || i === points.length - 1) {
      bins.push(points[i]);
    }
  }

  const rawClimbs: { startIdx: number; endIdx: number }[] = [];
  let inClimb = false;
  let startIdx = 0;
  let peakIdx = 0;
  let dropAfterPeak = 0;

  for (let i = 1; i < bins.length; i++) {
    const prev = bins[i - 1];
    const curr = bins[i];
    const segLenM = (curr.distKm - prev.distKm) * 1000;
    const segGain = curr.ele - prev.ele;
    const segGrade = segLenM > 0 ? (segGain / segLenM) * 100 : 0;

    if (!inClimb) {
      if (segGrade >= 2.2) {
        inClimb = true;
        startIdx = Math.max(0, i - 1);
        peakIdx = i;
        dropAfterPeak = 0;
      }
    } else {
      if (curr.ele >= bins[peakIdx].ele) {
        peakIdx = i;
        dropAfterPeak = 0;
      } else {
        dropAfterPeak = bins[peakIdx].ele - curr.ele;
        const distSincePeakKm = curr.distKm - bins[peakIdx].distKm;
        if (dropAfterPeak > 18 || distSincePeakKm > 0.45) {
          rawClimbs.push({ startIdx, endIdx: peakIdx });
          inClimb = false;
        }
      }
    }
  }

  if (inClimb && peakIdx > startIdx) {
    rawClimbs.push({ startIdx, endIdx: peakIdx });
  }

  const merged: { startIdx: number; endIdx: number }[] = [];
  for (const c of rawClimbs) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      bins[c.startIdx].distKm - bins[prev.endIdx].distKm < 0.45 &&
      bins[prev.endIdx].ele - bins[c.startIdx].ele < 20 &&
      bins[c.endIdx].ele > bins[prev.endIdx].ele
    ) {
      prev.endIdx = c.endIdx;
    } else {
      merged.push({ ...c });
    }
  }

  const climbs: ClimbSegment[] = [];
  let idx = 1;
  for (const m of merged) {
    const startP = bins[m.startIdx];
    const endP = bins[m.endIdx];
    const lengthKm = endP.distKm - startP.distKm;
    const elevGainM = Math.round(endP.ele - startP.ele);
    if (lengthKm < 0.45 || elevGainM < 40) continue;

    const avgGradePct = Math.round(((elevGainM / (lengthKm * 1000)) * 100) * 10) / 10;
    if (avgGradePct < 2.3) continue;

    let maxGradePct = avgGradePct;
    for (const p of points) {
      if (p.distKm >= startP.distKm && p.distKm <= endP.distKm) {
        if (p.gradePct > maxGradePct) maxGradePct = p.gradePct;
      }
    }

    climbs.push({
      id: `climb-${idx}`,
      name: `Podjazd #${idx}`,
      startKm: Math.round(startP.distKm * 100) / 100,
      endKm: Math.round(endP.distKm * 100) / 100,
      lengthKm: Math.round(lengthKm * 100) / 100,
      elevGainM,
      startEle: Math.round(startP.ele),
      endEle: Math.round(endP.ele),
      avgGradePct,
      maxGradePct: Math.round(maxGradePct * 10) / 10,
      category: classifyClimb(lengthKm, avgGradePct, elevGainM),
    });
    idx++;
  }

  return climbs;
}

function inferGpxWaypointCategory(name: string, typeStr: string, symStr: string): {
  category: PoiCategory;
  subType: string;
  priority: number;
} {
  const typeHay = `${typeStr} ${symStr}`.toLowerCase();
  if (/\b(city|town|village|hamlet|miasto|wieś|wies|miejscowość)\b/.test(typeHay)) {
    return {
      category: 'town',
      subType: typeHay.includes('village') || typeHay.includes('wieś') ? 'Wieś' : 'Miejscowość',
      priority: 88,
    };
  }
  if (/\b(peak|summit|saddle|pass|szczyt|przełęcz|przelecz)\b/.test(typeHay)) {
    const isPass = /przełęcz|przelecz|pass|saddle/.test(typeHay);
    return { category: 'peak', subType: isPass ? 'Przełęcz' : 'Szczyt', priority: 95 };
  }
  if (/\b(viewpoint|attraction|castle|monument|widok|atrakcja|zamek)\b/.test(typeHay)) {
    return { category: 'viewpoint', subType: 'Atrakcja / Widok', priority: 82 };
  }
  if (/\b(water|shelter|hut|service|bike|food|woda|schronisko|serwis)\b/.test(typeHay)) {
    return { category: 'service', subType: 'Postój / Serwis', priority: 72 };
  }

  const nameHay = name.toLowerCase();
  if (/(^|\s)(szczyt|peak|summit|góra|gora|przełęcz|przelecz|wierch|turnia|kopa)(\s|$)/.test(nameHay)) {
    const isPass = /przełęcz|przelecz|pass|saddle/.test(nameHay);
    return { category: 'peak', subType: isPass ? 'Przełęcz' : 'Szczyt', priority: 95 };
  }
  if (/(^|\s)(miasto|wieś|wies|rynek|centrum)(\s|$)/.test(nameHay)) {
    return { category: 'town', subType: 'Miejscowość', priority: 85 };
  }
  if (/(widok|panorama|zamek|ruin|wieża|wieza|skocznia|maczuga|castle|tower|pomnik)/.test(nameHay)) {
    return { category: 'viewpoint', subType: 'Atrakcja / Widok', priority: 80 };
  }
  if (/(woda|źródło|zrodlo|schronisko|shelter|serwis|rower|kawa)/.test(nameHay)) {
    return { category: 'service', subType: 'Postój / Serwis', priority: 70 };
  }
  return { category: 'waypoint', subType: 'Punkt GPX', priority: 90 };
}

interface RawPointEntry {
  lat: number;
  lon: number;
  rawEle: number;
  distKm: number;
  time?: string;
  timeMs?: number;
  hasEle: boolean;
  recordedSpeedKmh?: number;
  hr?: number;
  cad?: number;
  power?: number;
  temp?: number;
  course?: number;
  sat?: number;
  hdop?: number;
  vdop?: number;
  pdop?: number;
  fix?: string;
  segIndex: number;
}

export function parseGpxXml(xmlString: string, fallbackName = 'Trasa rowerowa'): ParsedRoute {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlString, 'application/xml');

  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Nieprawidłowy format pliku XML / GPX.');
  }

  const rootEl = doc.documentElement;
  const gpxVersion = rootEl.getAttribute('version')?.trim() || undefined;
  const gpxCreator = rootEl.getAttribute('creator')?.trim() || undefined;

  const metadataEl = getDirectChild(rootEl, 'metadata');
  const trkElements = getDirectChildren(rootEl, 'trk');
  const rteElements = getDirectChildren(rootEl, 'rte');
  const wptElements = getDirectChildren(rootEl, 'wpt');

  const firstTrk = trkElements[0] ?? null;
  const firstRte = rteElements[0] ?? null;

  const trkName =
    getDirectChildText(firstTrk, 'name') ||
    getDirectChildText(firstRte, 'name') ||
    getDirectChildText(metadataEl, 'name') ||
    fallbackName;

  const description =
    getDirectChildText(firstTrk, 'desc') ||
    getDirectChildText(firstRte, 'desc') ||
    getDirectChildText(metadataEl, 'desc');

  const comment =
    getDirectChildText(firstTrk, 'cmt') ||
    getDirectChildText(firstRte, 'cmt');

  const source =
    getDirectChildText(firstTrk, 'src') ||
    getDirectChildText(firstRte, 'src');

  const activityType =
    getDirectChildText(firstTrk, 'type') ||
    getDirectChildText(firstRte, 'type');

  const trackNumber =
    getDirectChildText(firstTrk, 'number') ||
    getDirectChildText(firstRte, 'number');

  const keywords = getDirectChildText(metadataEl, 'keywords');
  const metadataTime = getDirectChildText(metadataEl, 'time');

  // Author info
  const authorEl = getDirectChild(metadataEl, 'author');
  let author: GpxAuthorInfo | undefined;
  if (authorEl) {
    const aName = getDirectChildText(authorEl, 'name');
    const emailEl = getDirectChild(authorEl, 'email');
    const emailId = emailEl?.getAttribute('id')?.trim();
    const emailDomain = emailEl?.getAttribute('domain')?.trim();
    const aEmail = emailId && emailDomain ? `${emailId}@${emailDomain}` : emailEl?.textContent?.trim();
    const aLink = getDirectChild(authorEl, 'link')?.getAttribute('href')?.trim();
    if (aName || aEmail || aLink) {
      author = { name: aName, email: aEmail, link: aLink };
    }
  }

  // Copyright info
  const copyEl = getDirectChild(metadataEl, 'copyright');
  let copyright: GpxCopyrightInfo | undefined;
  if (copyEl) {
    const cAuthor = copyEl.getAttribute('author')?.trim();
    const cYear = getDirectChildText(copyEl, 'year');
    const cLicense = getDirectChildText(copyEl, 'license');
    if (cAuthor || cYear || cLicense) {
      copyright = { author: cAuthor, year: cYear, license: cLicense };
    }
  }

  const links: GpxLinkInfo[] = [
    ...extractLinks(metadataEl),
    ...extractLinks(firstTrk),
    ...extractLinks(firstRte),
  ];

  // Bounds from metadata if present (fallback calculated below)
  const boundsEl = getDirectChild(metadataEl, 'bounds');
  let metadataBounds: GpxBounds | undefined;
  if (boundsEl) {
    const minLat = parseFiniteFloat(boundsEl.getAttribute('minlat'));
    const minLon = parseFiniteFloat(boundsEl.getAttribute('minlon'));
    const maxLat = parseFiniteFloat(boundsEl.getAttribute('maxlat'));
    const maxLon = parseFiniteFloat(boundsEl.getAttribute('maxlon'));
    if (minLat !== undefined && minLon !== undefined && maxLat !== undefined && maxLon !== undefined) {
      metadataBounds = { minLat, minLon, maxLat, maxLon };
    }
  }

  const discoveredExtensionTags = new Set<string>();
  const metaExt = collectExtensions(metadataEl, discoveredExtensionTags);
  const trkExt = collectExtensions(firstTrk, discoveredExtensionTags);
  const rteExt = collectExtensions(firstRte, discoveredExtensionTags);
  const customProperties: Record<string, string> = { ...metaExt, ...rteExt, ...trkExt };

  // Gather points preserving segment indices
  const pointSourceList: { el: Element; segIndex: number }[] = [];
  let sourceType: 'trk' | 'rte' | 'wpt' = 'trk';
  let segmentCount = 0;

  for (const trk of trkElements) {
    const segs = getDirectChildren(trk, 'trkseg');
    for (const seg of segs) {
      const pts = getDirectChildren(seg, 'trkpt');
      if (pts.length > 0) {
        const sIdx = segmentCount++;
        for (const pt of pts) {
          pointSourceList.push({ el: pt, segIndex: sIdx });
        }
      }
    }
  }

  if (pointSourceList.length === 0) {
    sourceType = 'rte';
    for (const rte of rteElements) {
      const pts = getDirectChildren(rte, 'rtept');
      if (pts.length > 0) {
        const sIdx = segmentCount++;
        for (const pt of pts) {
          pointSourceList.push({ el: pt, segIndex: sIdx });
        }
      }
    }
  }

  if (pointSourceList.length < 2) {
    throw new Error('Plik GPX nie zawiera wystarczającej liczby punktów trasy (min. 2 punkty).');
  }

  const rawPoints: RawPointEntry[] = [];
  let cumDistKm = 0;
  let eleCount = 0;

  let minLat = Infinity;
  let minLon = Infinity;
  let maxLat = -Infinity;
  let maxLon = -Infinity;

  for (let i = 0; i < pointSourceList.length; i++) {
    const { el, segIndex } = pointSourceList[i];
    const lat = parseFloat(el.getAttribute('lat') || '');
    const lon = parseFloat(el.getAttribute('lon') || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;

    const eleVal = parseFiniteFloat(getDirectChildText(el, 'ele'));
    const hasEle = eleVal !== undefined;
    if (hasEle) eleCount++;

    const timeText = getDirectChildText(el, 'time');
    const parsedTimeMs = timeText ? Date.parse(timeText) : NaN;
    const timeMs = Number.isFinite(parsedTimeMs) ? parsedTimeMs : undefined;

    const ext = collectExtensions(el, discoveredExtensionTags);

    // Speed from GPX 1.0 <speed> or extension <speed> (m/s -> km/h)
    const directSpeedMs = parseFiniteFloat(getDirectChildText(el, 'speed'));
    const extSpeedMs = pickExtensionNumber(ext, ['speed', 'spd']);
    const extSpeedKmh = pickExtensionNumber(ext, ['speed_kmh', 'speedkmh']);
    const recordedSpeedKmh =
      extSpeedKmh !== undefined
        ? extSpeedKmh
        : directSpeedMs !== undefined
        ? directSpeedMs * 3.6
        : extSpeedMs !== undefined
        ? extSpeedMs * 3.6
        : undefined;

    const hr = pickExtensionNumber(ext, ['hr', 'heartrate', 'heart_rate', 'bpm']);
    const cad = pickExtensionNumber(ext, ['cad', 'cadence', 'rpm']);
    const power = pickExtensionNumber(ext, ['power', 'watts', 'pwr', 'power_w']);
    const temp = pickExtensionNumber(ext, ['atemp', 'temp', 'temperature', 'air_temp']);
    const course =
      parseFiniteFloat(getDirectChildText(el, 'course')) ??
      pickExtensionNumber(ext, ['course', 'heading', 'bearing']);
    const sat = parseFiniteFloat(getDirectChildText(el, 'sat'));
    const hdop = parseFiniteFloat(getDirectChildText(el, 'hdop'));
    const vdop = parseFiniteFloat(getDirectChildText(el, 'vdop'));
    const pdop = parseFiniteFloat(getDirectChildText(el, 'pdop'));
    const fix = getDirectChildText(el, 'fix');

    if (rawPoints.length > 0) {
      const prev = rawPoints[rawPoints.length - 1];
      const stepM = haversineMeters(prev.lat, prev.lon, lat, lon);
      if (stepM < 0.2 && i < pointSourceList.length - 1 && prev.segIndex === segIndex) continue;
      cumDistKm += stepM / 1000;
    }

    rawPoints.push({
      lat,
      lon,
      rawEle: hasEle ? eleVal : rawPoints.length > 0 ? rawPoints[rawPoints.length - 1].rawEle : 0,
      distKm: cumDistKm,
      time: timeText,
      timeMs,
      hasEle,
      recordedSpeedKmh,
      hr: hr !== undefined ? Math.round(hr) : undefined,
      cad: cad !== undefined ? Math.round(cad) : undefined,
      power: power !== undefined ? Math.round(power) : undefined,
      temp: temp !== undefined ? Math.round(temp * 10) / 10 : undefined,
      course,
      sat: sat !== undefined ? Math.round(sat) : undefined,
      hdop,
      vdop,
      pdop,
      fix,
      segIndex,
    });
  }

  if (rawPoints.length < 2) {
    throw new Error('Nie udało się odczytać prawidłowych współrzędnych trasy GPX.');
  }

  const hasRealElevation = eleCount > rawPoints.length * 0.25;
  const smoothed = smoothElevations(rawPoints, 150);
  const pointsWithEle = rawPoints.map((p, idx) => ({
    distKm: p.distKm,
    ele: smoothed[idx],
  }));
  const grades = computeGrades(pointsWithEle, 90);

  // Compute elapsed time, instantaneous speeds & derived course
  const firstValidTimeMs = rawPoints.find((p) => p.timeMs !== undefined)?.timeMs;
  const rawSpeeds: (number | undefined)[] = rawPoints.map((p, i) => {
    if (p.recordedSpeedKmh !== undefined && p.recordedSpeedKmh >= 0 && p.recordedSpeedKmh <= 140) {
      return Math.round(p.recordedSpeedKmh * 10) / 10;
    }
    if (i > 0 && p.timeMs !== undefined && rawPoints[i - 1].timeMs !== undefined) {
      const dtSec = (p.timeMs - rawPoints[i - 1].timeMs!) / 1000;
      const distM = (p.distKm - rawPoints[i - 1].distKm) * 1000;
      if (dtSec > 0.2 && dtSec < 1800) {
        const kmh = (distM / dtSec) * 3.6;
        if (kmh >= 0 && kmh <= 130) {
          return kmh;
        }
      }
    }
    return undefined;
  });
  if (rawSpeeds[0] === undefined && rawSpeeds[1] !== undefined) {
    rawSpeeds[0] = rawSpeeds[1];
  }
  const smoothedSpeeds = smoothSpeeds(
    rawSpeeds,
    rawPoints.map((p) => p.distKm),
    110
  );

  const points: TrackPoint[] = rawPoints.map((p, idx) => {
    let course = p.course;
    if (course === undefined) {
      const next = rawPoints[Math.min(rawPoints.length - 1, idx + 1)];
      const prev = rawPoints[Math.max(0, idx - 1)];
      if (next && prev && (next.lat !== prev.lat || next.lon !== prev.lon)) {
        course = Math.round(bearingDegrees(prev.lat, prev.lon, next.lat, next.lon));
      }
    }
    return {
      lat: p.lat,
      lon: p.lon,
      ele: Math.round(smoothed[idx] * 10) / 10,
      rawEle: Math.round(p.rawEle * 10) / 10,
      distKm: p.distKm,
      gradePct: grades[idx],
      time: p.time,
      timeMs: p.timeMs,
      elapsedSec:
        p.timeMs !== undefined && firstValidTimeMs !== undefined
          ? Math.max(0, (p.timeMs - firstValidTimeMs) / 1000)
          : undefined,
      speedKmh: smoothedSpeeds[idx],
      hr: p.hr,
      cad: p.cad,
      power: p.power,
      temp: p.temp,
      course,
      sat: p.sat,
      hdop: p.hdop,
      vdop: p.vdop,
      pdop: p.pdop,
      fix: p.fix,
      segIndex: p.segIndex,
    };
  });

  const { ascent, descent } = calculateAscentDescent(points, 3.5);

  let minEle = Infinity;
  let maxEle = -Infinity;
  let maxGradeUp = 0;
  let maxGradeDown = 0;
  let upGradeSum = 0;
  let upGradeCount = 0;

  for (const p of points) {
    if (p.ele < minEle) minEle = p.ele;
    if (p.ele > maxEle) maxEle = p.ele;
    if (p.gradePct > maxGradeUp) maxGradeUp = p.gradePct;
    if (p.gradePct < maxGradeDown) maxGradeDown = p.gradePct;
    if (p.gradePct > 1.0) {
      upGradeSum += p.gradePct;
      upGradeCount++;
    }
  }

  // Telemetry aggregation
  let timedPoints = 0;
  let firstTimeStr: string | undefined;
  let lastTimeStr: string | undefined;
  let minTimeMs = Infinity;
  let maxTimeMs = -Infinity;
  let movingDurationSec = 0;
  let maxSpeedKmh = 0;
  let speedCount = 0;

  let hrMin = Infinity;
  let hrMax = -Infinity;
  let hrSum = 0;
  let hrCount = 0;

  let cadMax = -Infinity;
  let cadSum = 0;
  let cadCount = 0;

  let pwrMax = -Infinity;
  let pwrSum = 0;
  let pwrCount = 0;
  let workJ = 0;

  let tempMin = Infinity;
  let tempMax = -Infinity;
  let tempSum = 0;
  let tempCount = 0;

  let satSum = 0;
  let satMin = Infinity;
  let satCount = 0;
  let hdopSum = 0;
  let hdopCount = 0;
  const fixTypesSet = new Set<string>();

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.timeMs !== undefined) {
      timedPoints++;
      if (p.timeMs < minTimeMs) {
        minTimeMs = p.timeMs;
        firstTimeStr = p.time;
      }
      if (p.timeMs > maxTimeMs) {
        maxTimeMs = p.timeMs;
        lastTimeStr = p.time;
      }
      if (i > 0 && points[i - 1].timeMs !== undefined) {
        const dtSec = (p.timeMs - points[i - 1].timeMs!) / 1000;
        const distM = (p.distKm - points[i - 1].distKm) * 1000;
        if (dtSec > 0 && dtSec < 1800) {
          const stepKmh = (distM / dtSec) * 3.6;
          if (stepKmh >= 1.2 || distM >= 1.8) {
            movingDurationSec += dtSec;
          }
          if (p.power !== undefined) {
            workJ += p.power * dtSec;
          }
        }
      }
    }

    if (p.speedKmh !== undefined) {
      speedCount++;
      if (p.speedKmh > maxSpeedKmh) maxSpeedKmh = p.speedKmh;
    }

    if (p.hr !== undefined && p.hr > 20 && p.hr < 240) {
      hrCount++;
      hrSum += p.hr;
      if (p.hr < hrMin) hrMin = p.hr;
      if (p.hr > hrMax) hrMax = p.hr;
    }

    if (p.cad !== undefined && p.cad >= 0 && p.cad < 250) {
      cadCount++;
      cadSum += p.cad;
      if (p.cad > cadMax) cadMax = p.cad;
    }

    if (p.power !== undefined && p.power >= 0 && p.power < 3000) {
      pwrCount++;
      pwrSum += p.power;
      if (p.power > pwrMax) pwrMax = p.power;
    }

    if (p.temp !== undefined && p.temp > -50 && p.temp < 70) {
      tempCount++;
      tempSum += p.temp;
      if (p.temp < tempMin) tempMin = p.temp;
      if (p.temp > tempMax) tempMax = p.temp;
    }

    if (p.sat !== undefined) {
      satCount++;
      satSum += p.sat;
      if (p.sat < satMin) satMin = p.sat;
    }
    if (p.hdop !== undefined) {
      hdopCount++;
      hdopSum += p.hdop;
    }
    if (p.fix) fixTypesSet.add(p.fix);
  }

  const totalDistanceKm = Math.round(points[points.length - 1].distKm * 100) / 100;
  const hasTimestamps = timedPoints >= 2 && maxTimeMs > minTimeMs;
  const totalDurationSec = hasTimestamps ? Math.round((maxTimeMs - minTimeMs) / 1000) : undefined;
  const cleanMovingSec =
    hasTimestamps && movingDurationSec > 0
      ? Math.min(totalDurationSec!, Math.round(movingDurationSec))
      : undefined;
  const pausedDurationSec =
    totalDurationSec !== undefined && cleanMovingSec !== undefined
      ? Math.max(0, totalDurationSec - cleanMovingSec)
      : undefined;

  const avgSpeedKmh =
    totalDurationSec && totalDurationSec > 0
      ? Math.round((totalDistanceKm / (totalDurationSec / 3600)) * 10) / 10
      : undefined;
  const avgMovingSpeedKmh =
    cleanMovingSec && cleanMovingSec > 0
      ? Math.round((totalDistanceKm / (cleanMovingSec / 3600)) * 10) / 10
      : undefined;

  // Calories from extensions (track or metadata)
  const calories = pickExtensionNumber(customProperties, ['calories', 'kcal', 'total_calories']);

  const estimatedTimeHours =
    cleanMovingSec !== undefined
      ? Math.round((cleanMovingSec / 3600) * 100) / 100
      : Math.round((totalDistanceKm / 22 + ascent / 700) * 10) / 10;

  const stats: RouteStats = {
    name: trkName,
    description,
    totalDistanceKm,
    totalAscentM: ascent,
    totalDescentM: descent,
    minEleM: Math.round(minEle),
    maxEleM: Math.round(maxEle),
    avgGradeUpPct: upGradeCount > 0 ? Math.round((upGradeSum / upGradeCount) * 10) / 10 : 0,
    maxGradeUpPct: Math.round(maxGradeUp * 10) / 10,
    maxGradeDownPct: Math.round(maxGradeDown * 10) / 10,
    pointCount: points.length,
    hasRealElevation,
    estimatedTimeHours,
  };

  // Segment breakdown
  const segmentsMap = new Map<number, TrackPoint[]>();
  for (const pt of points) {
    const s = pt.segIndex ?? 0;
    const arr = segmentsMap.get(s);
    if (arr) arr.push(pt);
    else segmentsMap.set(s, [pt]);
  }
  const segments: GpxSegmentInfo[] = [];
  for (const [segIdx, segPts] of Array.from(segmentsMap.entries()).sort((a, b) => a[0] - b[0])) {
    if (segPts.length === 0) continue;
    const startKm = segPts[0].distKm;
    const endKm = segPts[segPts.length - 1].distKm;
    const distKm = Math.max(0, endKm - startKm);
    const { ascent: segAsc, descent: segDesc } = calculateAscentDescent(segPts, 3.5);
    const sTime = segPts[0].timeMs;
    const eTime = segPts[segPts.length - 1].timeMs;
    const durSec = sTime !== undefined && eTime !== undefined && eTime > sTime ? Math.round((eTime - sTime) / 1000) : undefined;
    segments.push({
      index: segIdx + 1,
      pointCount: segPts.length,
      startKm: Math.round(startKm * 100) / 100,
      endKm: Math.round(endKm * 100) / 100,
      distanceKm: Math.round(distKm * 100) / 100,
      elevGainM: segAsc,
      elevLossM: segDesc,
      startTime: segPts[0].time,
      endTime: segPts[segPts.length - 1].time,
      durationSec: durSec,
      avgSpeedKmh: durSec && durSec > 0 ? Math.round((distKm / (durSec / 3600)) * 10) / 10 : undefined,
    });
  }

  const telemetry: GpxTelemetrySummary = {
    hasTimestamps,
    hasSpeed: speedCount > 0,
    hasHeartRate: hrCount > 0,
    hasCadence: cadCount > 0,
    hasPower: pwrCount > 0,
    hasTemperature: tempCount > 0,
    hasCourse: rawPoints.some((p) => p.course !== undefined),
    hasGpsPrecision: satCount > 0 || hdopCount > 0 || fixTypesSet.size > 0,
    startTime: firstTimeStr,
    endTime: lastTimeStr,
    totalDurationSec,
    movingDurationSec: cleanMovingSec,
    pausedDurationSec,
    avgSpeedKmh,
    avgMovingSpeedKmh,
    maxSpeedKmh: speedCount > 0 ? Math.round(maxSpeedKmh * 10) / 10 : undefined,
    hr:
      hrCount > 0
        ? { min: hrMin, avg: Math.round(hrSum / hrCount), max: hrMax, count: hrCount }
        : undefined,
    cad:
      cadCount > 0
        ? { avg: Math.round(cadSum / cadCount), max: cadMax, count: cadCount }
        : undefined,
    power:
      pwrCount > 0
        ? {
            avg: Math.round(pwrSum / pwrCount),
            max: pwrMax,
            workKj: Math.round(workJ / 1000),
            count: pwrCount,
          }
        : undefined,
    temp:
      tempCount > 0
        ? {
            min: Math.round(tempMin * 10) / 10,
            avg: Math.round((tempSum / tempCount) * 10) / 10,
            max: Math.round(tempMax * 10) / 10,
            count: tempCount,
          }
        : undefined,
    calories: calories !== undefined ? Math.round(calories) : undefined,
    gpsQuality:
      satCount > 0 || hdopCount > 0 || fixTypesSet.size > 0
        ? {
            avgSat: satCount > 0 ? Math.round((satSum / satCount) * 10) / 10 : undefined,
            minSat: satCount > 0 ? satMin : undefined,
            avgHdop: hdopCount > 0 ? Math.round((hdopSum / hdopCount) * 100) / 100 : undefined,
            fixTypes: Array.from(fixTypesSet),
          }
        : undefined,
  };

  // Extract <wpt> waypoints with full GPX fields
  const gpxWaypoints: RoutePoi[] = [];
  wptElements.forEach((el, idx) => {
    const lat = parseFloat(el.getAttribute('lat') || '');
    const lon = parseFloat(el.getAttribute('lon') || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    const name = getDirectChildText(el, 'name') || `Punkt #${idx + 1}`;
    const desc = getDirectChildText(el, 'desc');
    const cmt = getDirectChildText(el, 'cmt');
    const typeStr = getDirectChildText(el, 'type') || '';
    const symStr = getDirectChildText(el, 'sym') || '';
    const timeStr = getDirectChildText(el, 'time');
    const linkHref = getDirectChild(el, 'link')?.getAttribute('href')?.trim();
    const eleVal = parseFiniteFloat(getDirectChildText(el, 'ele'));
    const ele = eleVal !== undefined ? Math.round(eleVal) : undefined;

    const snapped = snapPointToRoute(lat, lon, points);
    const meta = inferGpxWaypointCategory(name, typeStr, symStr);

    gpxWaypoints.push({
      id: `gpx-wpt-${idx}-${name}`,
      name,
      category: meta.category,
      subType: meta.subType,
      lat,
      lon,
      ele: ele ?? Math.round(snapped.routeEle),
      routeDistKm: Math.round(snapped.routeDistKm * 100) / 100,
      routeEle: Math.round(snapped.routeEle),
      offRouteMeters: snapped.offRouteMeters,
      description: desc || cmt,
      source: 'gpx',
      priority: meta.priority,
      time: timeStr,
      cmt: cmt && desc && cmt !== desc ? cmt : undefined,
      sym: symStr || undefined,
      typeRaw: typeStr || undefined,
      link: linkHref || undefined,
    });
  });

  const metadata: GpxMetadata = {
    version: gpxVersion,
    creator: gpxCreator,
    sourceType,
    trackName: trkName,
    description,
    comment,
    source,
    activityType,
    trackNumber,
    keywords,
    metadataTime,
    author,
    copyright,
    links,
    bounds:
      metadataBounds ??
      (Number.isFinite(minLat)
        ? {
            minLat: Math.round(minLat * 100000) / 100000,
            minLon: Math.round(minLon * 100000) / 100000,
            maxLat: Math.round(maxLat * 100000) / 100000,
            maxLon: Math.round(maxLon * 100000) / 100000,
          }
        : undefined),
    trackCount: trkElements.length,
    segmentCount,
    waypointCount: wptElements.length,
    routePointCount: points.length,
    extensionTags: Array.from(discoveredExtensionTags).sort(),
    customProperties,
  };

  const climbs = detectClimbs(points);

  return {
    stats,
    metadata,
    telemetry,
    segments,
    points,
    gpxWaypoints,
    climbs,
  };
}
