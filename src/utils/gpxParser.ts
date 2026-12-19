import { ClimbSegment, ParsedRoute, PoiCategory, RoutePoi, RouteStats, TrackPoint } from '../types/gpx';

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

  // Coarse step if very large track, then refine locally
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
  return {
    lat: p1.lat + (p2.lat - p1.lat) * t,
    lon: p1.lon + (p2.lon - p1.lon) * t,
    ele: p1.ele + (p2.ele - p1.ele) * t,
    rawEle: p1.rawEle + (p2.rawEle - p1.rawEle) * t,
    distKm: targetKm,
    gradePct: p1.gradePct + (p2.gradePct - p1.gradePct) * t,
  };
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

function calculateAscentDescent(points: TrackPoint[], thresholdM = 3.5): { ascent: number; descent: number } {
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
  // FIETS-inspired cycling climb difficulty index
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

  // Sample to ~100m bins for clean climb detection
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
        // End climb if dropped > 18m or flat/descending for > 0.45 km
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

  // Merge climbs separated by short flat/descent (< 0.45 km and < 20m drop)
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

export function parseGpxXml(xmlString: string, fallbackName = 'Trasa rowerowa'): ParsedRoute {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlString, 'application/xml');

  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Nieprawidłowy format pliku XML / GPX.');
  }

  // Extract route name and description
  const trkName =
    doc.querySelector('trk > name')?.textContent?.trim() ||
    doc.querySelector('rte > name')?.textContent?.trim() ||
    doc.querySelector('metadata > name')?.textContent?.trim() ||
    fallbackName;

  const description =
    doc.querySelector('trk > desc')?.textContent?.trim() ||
    doc.querySelector('metadata > desc')?.textContent?.trim() ||
    undefined;

  // Prefer <trkpt>, fallback to <rtept>
  let rawElements = Array.from(doc.querySelectorAll('trkpt'));
  if (rawElements.length === 0) {
    rawElements = Array.from(doc.querySelectorAll('rtept'));
  }

  if (rawElements.length < 2) {
    throw new Error('Plik GPX nie zawiera wystarczającej liczby punktów trasy (min. 2 punkty).');
  }

  const rawPoints: { lat: number; lon: number; rawEle: number; distKm: number; time?: string; hasEle: boolean }[] = [];
  let cumDistKm = 0;
  let eleCount = 0;

  for (let i = 0; i < rawElements.length; i++) {
    const el = rawElements[i];
    const lat = parseFloat(el.getAttribute('lat') || '');
    const lon = parseFloat(el.getAttribute('lon') || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

    const eleText = el.querySelector('ele')?.textContent;
    const eleVal = eleText !== undefined && eleText !== null ? parseFloat(eleText) : NaN;
    const hasEle = Number.isFinite(eleVal);
    if (hasEle) eleCount++;

    const timeText = el.querySelector('time')?.textContent?.trim();

    if (rawPoints.length > 0) {
      const prev = rawPoints[rawPoints.length - 1];
      const stepM = haversineMeters(prev.lat, prev.lon, lat, lon);
      // Skip exact duplicates
      if (stepM < 0.2 && i < rawElements.length - 1) continue;
      cumDistKm += stepM / 1000;
    }

    rawPoints.push({
      lat,
      lon,
      rawEle: hasEle ? eleVal : rawPoints.length > 0 ? rawPoints[rawPoints.length - 1].rawEle : 0,
      distKm: cumDistKm,
      time: timeText,
      hasEle,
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

  const points: TrackPoint[] = rawPoints.map((p, idx) => ({
    lat: p.lat,
    lon: p.lon,
    ele: Math.round(smoothed[idx] * 10) / 10,
    rawEle: Math.round(p.rawEle * 10) / 10,
    distKm: p.distKm,
    gradePct: grades[idx],
    time: p.time,
  }));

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

  const totalDistanceKm = Math.round(points[points.length - 1].distKm * 100) / 100;
  // Rough cycling time estimate: 22 km/h flat + 1h per 700m ascent
  const estimatedTimeHours = Math.round((totalDistanceKm / 22 + ascent / 700) * 10) / 10;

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

  // Extract <wpt> waypoints
  const wptElements = Array.from(doc.querySelectorAll('wpt'));
  const gpxWaypoints: RoutePoi[] = [];
  wptElements.forEach((el, idx) => {
    const lat = parseFloat(el.getAttribute('lat') || '');
    const lon = parseFloat(el.getAttribute('lon') || '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    const name = el.querySelector('name')?.textContent?.trim() || `Punkt #${idx + 1}`;
    const desc = el.querySelector('desc')?.textContent?.trim() || el.querySelector('cmt')?.textContent?.trim();
    const typeStr = el.querySelector('type')?.textContent?.trim() || '';
    const symStr = el.querySelector('sym')?.textContent?.trim() || '';
    const eleStr = el.querySelector('ele')?.textContent;
    const ele = eleStr && Number.isFinite(parseFloat(eleStr)) ? Math.round(parseFloat(eleStr)) : undefined;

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
      description: desc,
      source: 'gpx',
      priority: meta.priority,
    });
  });

  const climbs = detectClimbs(points);

  return {
    stats,
    points,
    gpxWaypoints,
    climbs,
  };
}
