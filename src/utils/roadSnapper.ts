import { TrackPoint } from '../types/gpx';
import { bearingDegrees, haversineMeters } from './gpxParser';

const OSRM_MATCH_ENDPOINTS = [
  'https://routing.openstreetmap.de/routed-bike/match/v1/driving',
  'https://router.project-osrm.org/match/v1/driving',
];

const snappedRouteCache = new Map<string, { points: TrackPoint[]; matchedRatio: number }>();

function buildSnapCacheKey(points: TrackPoint[]): string {
  const first = points[0];
  const mid = points[Math.floor(points.length / 2)];
  const last = points[points.length - 1];
  return `snap:v1:${points.length}:${first.lat.toFixed(5)},${first.lon.toFixed(5)}:${mid.lat.toFixed(
    5
  )},${mid.lon.toFixed(5)}:${last.lat.toFixed(5)},${last.lon.toFixed(5)}`;
}

function sampleChunkCandidates(points: TrackPoint[]): TrackPoint[] {
  if (points.length <= 2) return points;
  const totalKm = points[points.length - 1].distKm;
  const minStepKm = Math.max(0.06, totalKm / 1100);
  const out: TrackPoint[] = [points[0]];
  let lastDist = points[0].distKm;

  for (let i = 1; i < points.length - 1; i++) {
    if (points[i].distKm - lastDist >= minStepKm) {
      out.push(points[i]);
      lastDist = points[i].distKm;
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

function polylineLengthMeters(coords: [number, number][]): number {
  let len = 0;
  for (let i = 1; i < coords.length; i++) {
    len += haversineMeters(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
  }
  return len;
}

interface OsrmMatching {
  distance: number;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
}

interface OsrmMatchResponse {
  code: string;
  matchings?: OsrmMatching[];
}

async function fetchOsrmMatchChunk(
  chunk: TrackPoint[],
  radiusMeters: number,
  signal?: AbortSignal
): Promise<[number, number][] | null> {
  if (chunk.length < 2) return null;

  const coordStr = chunk.map((p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const radiusStr = chunk.map(() => String(radiusMeters)).join(';');
  const query = `${coordStr}?overview=full&geometries=geojson&gaps=ignore&tidy=true&radiuses=${radiusStr}`;

  const rawCoords: [number, number][] = chunk.map((p) => [p.lon, p.lat]);
  const rawDistM = polylineLengthMeters(rawCoords);

  for (const baseUrl of OSRM_MATCH_ENDPOINTS) {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const timer = setTimeout(() => controller.abort(), 9000);

    try {
      const res = await fetch(`${baseUrl}/${query}`, { signal: controller.signal });
      if (!res.ok) continue;

      const json = (await res.json()) as OsrmMatchResponse;
      if (json.code !== 'Ok' || !json.matchings || json.matchings.length === 0) {
        continue;
      }

      const mergedCoords: [number, number][] = [];
      let matchedDistM = 0;

      for (const m of json.matchings) {
        const coords = m.geometry?.coordinates;
        if (!coords || coords.length < 2) continue;
        matchedDistM += m.distance || polylineLengthMeters(coords);
        for (const c of coords) {
          const prev = mergedCoords[mergedCoords.length - 1];
          if (!prev || prev[0] !== c[0] || prev[1] !== c[1]) {
            mergedCoords.push(c);
          }
        }
      }

      if (mergedCoords.length < 2) continue;

      // Guard against long off-road detours when GPX goes onto trails not in OSRM
      if (
        matchedDistM > Math.max(rawDistM * 1.85, rawDistM + 450) ||
        matchedDistM < rawDistM * 0.4
      ) {
        return null;
      }

      return mergedCoords;
    } catch (err) {
      if ((err as Error).name === 'AbortError' && signal?.aborted) {
        throw err;
      }
      // Try next endpoint on timeout/network failure
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  return null;
}

function findBestTrimIndex(coords: [number, number][], target: [number, number]): number {
  const limit = Math.min(coords.length - 1, 25);
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i <= limit; i++) {
    const d = haversineMeters(target[1], target[0], coords[i][1], coords[i][0]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestDist < 120 ? bestIdx : 0;
}

function projectCoordsOntoOriginalTrack(
  coords: [number, number][],
  original: TrackPoint[]
): TrackPoint[] {
  if (coords.length < 2 || original.length < 2) return original;

  const result: TrackPoint[] = [];
  let hintIdx = 0;
  let cumDistKm = 0;
  const searchAhead = Math.max(90, Math.ceil(original.length * 0.08));

  for (let i = 0; i < coords.length; i++) {
    const [lon, lat] = coords[i];
    const minSearch = Math.max(0, hintIdx - 12);
    const maxSearch = Math.min(original.length - 1, hintIdx + searchAhead);

    let bestIdx = hintIdx;
    let bestDist = Infinity;
    for (let j = minSearch; j <= maxSearch; j++) {
      const d = haversineMeters(lat, lon, original[j].lat, original[j].lon);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = j;
      }
    }
    hintIdx = bestIdx;

    if (i > 0) {
      const prev = result[result.length - 1];
      const stepM = haversineMeters(prev.lat, prev.lon, lat, lon);
      if (stepM < 0.4 && i < coords.length - 1) continue;
      cumDistKm += stepM / 1000;
    }

    const src = original[bestIdx];
    const prevPt = result[result.length - 1];
    result.push({
      ...src,
      lat,
      lon,
      distKm: cumDistKm,
      course: prevPt ? Math.round(bearingDegrees(prevPt.lat, prevPt.lon, lat, lon)) : src.course,
    });
  }

  return result.length >= 2 ? result : original;
}

/**
 * Snap a GPX track onto the OpenStreetMap road/cycleway network via OSRM match API,
 * preserving original elevation and sensor telemetry with chunk-level detour guards.
 */
export async function snapRouteToRoads(
  points: TrackPoint[],
  signal?: AbortSignal
): Promise<{ points: TrackPoint[]; matchedRatio: number }> {
  if (points.length < 2) {
    return { points, matchedRatio: 0 };
  }

  const cacheKey = buildSnapCacheKey(points);
  const cached = snappedRouteCache.get(cacheKey);
  if (cached) return cached;

  const sampled = sampleChunkCandidates(points);
  const chunkSize = 75;
  const overlap = 2;

  const chunks: TrackPoint[][] = [];
  for (let start = 0; start < sampled.length; start += chunkSize - overlap) {
    const end = Math.min(sampled.length, start + chunkSize);
    chunks.push(sampled.slice(start, end));
    if (end === sampled.length) break;
  }

  const chunkResults: ([number, number][] | null)[] = new Array(chunks.length).fill(null);

  // Process up to 2 chunks concurrently to stay polite to public OSRM endpoints
  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < chunks.length) {
      const idx = nextIdx++;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const chunk = chunks[idx];
      let matched = await fetchOsrmMatchChunk(chunk, 45, signal);
      if (!matched) {
        matched = await fetchOsrmMatchChunk(chunk, 90, signal);
      }
      chunkResults[idx] = matched;
    }
  };

  await Promise.all([worker(), worker()]);

  let matchedCount = 0;
  const stitched: [number, number][] = [];

  for (let i = 0; i < chunks.length; i++) {
    const matched = chunkResults[i];
    if (matched) matchedCount++;
    const segCoords = matched ?? chunks[i].map((p) => [p.lon, p.lat] as [number, number]);

    if (stitched.length === 0) {
      stitched.push(...segCoords);
    } else {
      const last = stitched[stitched.length - 1];
      const trimIdx = findBestTrimIndex(segCoords, last);
      for (let j = trimIdx; j < segCoords.length; j++) {
        const prev = stitched[stitched.length - 1];
        if (prev[0] !== segCoords[j][0] || prev[1] !== segCoords[j][1]) {
          stitched.push(segCoords[j]);
        }
      }
    }
  }

  const matchedRatio = chunks.length > 0 ? matchedCount / chunks.length : 0;
  const snappedPoints =
    matchedCount > 0 ? projectCoordsOntoOriginalTrack(stitched, points) : points;

  const output = { points: snappedPoints, matchedRatio };
  if (matchedCount > 0) {
    snappedRouteCache.set(cacheKey, output);
  }
  return output;
}
