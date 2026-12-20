import { ClimbSegment, RoutePoi, TrackPoint } from '../types/gpx';
import { interpolatePointAtKm } from './gpxParser';

export interface RangeAnalytics {
  startKm: number;
  endKm: number;
  lengthKm: number;
  gainM: number;
  lossM: number;
  netEleM: number;
  minEleM: number;
  maxEleM: number;
  avgGradePct: number;
  maxGradePct: number;
  durationSec?: number;
  movingDurationSec?: number;
  avgSpeedKmh?: number;
  avgMovingSpeedKmh?: number;
  avgHr?: number;
  maxHr?: number;
  avgPower?: number;
  maxPower?: number;
  avgCad?: number;
  avgTemp?: number;
  vamMh?: number;
}

export interface ZoneBucket {
  zone: string;
  label: string;
  rangeText: string;
  color: string;
  seconds: number;
  pct: number;
}

export interface MmpPoint {
  durationSec: number;
  label: string;
  watts: number;
}

export interface ClimbWithMetrics extends ClimbSegment {
  durationSec?: number;
  vamMh?: number;
  avgSpeedKmh?: number;
  avgPower?: number;
  avgHr?: number;
}

export interface SplitRow extends RangeAnalytics {
  index: number;
  label: string;
}

function getSlicePoints(points: TrackPoint[], startKm: number, endKm: number): TrackPoint[] {
  const pStart = interpolatePointAtKm(points, startKm);
  const pEnd = interpolatePointAtKm(points, endKm);
  if (!pStart || !pEnd) return [];

  const inner = points.filter((p) => p.distKm > startKm + 1e-5 && p.distKm < endKm - 1e-5);
  return [pStart, ...inner, pEnd];
}

export function computeRangeAnalytics(
  points: TrackPoint[],
  startKm: number,
  endKm: number
): RangeAnalytics | null {
  if (points.length < 2 || endKm <= startKm) return null;
  const slice = getSlicePoints(points, startKm, endKm);
  if (slice.length < 2) return null;

  const lengthKm = Math.max(0.01, endKm - startKm);
  let gain = 0;
  let loss = 0;
  let minEle = Infinity;
  let maxEle = -Infinity;
  let maxGrade = -Infinity;

  let durationSec = 0;
  let movingDurationSec = 0;
  let hasTime = false;

  let hrWeightedSum = 0;
  let hrWeight = 0;
  let maxHr = -Infinity;

  let pwrWeightedSum = 0;
  let pwrWeight = 0;
  let maxPower = -Infinity;

  let cadWeightedSum = 0;
  let cadWeight = 0;

  let tempSum = 0;
  let tempCount = 0;

  let speedWeightedSum = 0;
  let speedWeight = 0;

  for (let i = 0; i < slice.length; i++) {
    const p = slice[i];
    if (p.ele < minEle) minEle = p.ele;
    if (p.ele > maxEle) maxEle = p.ele;
    if (p.gradePct > maxGrade) maxGrade = p.gradePct;

    if (p.temp !== undefined) {
      tempSum += p.temp;
      tempCount++;
    }

    let dt = 1;
    if (i > 0) {
      const prev = slice[i - 1];
      const dEle = p.ele - prev.ele;
      if (dEle > 0) gain += dEle;
      else loss += Math.abs(dEle);

      if (p.timeMs !== undefined && prev.timeMs !== undefined && p.timeMs > prev.timeMs) {
        const stepSec = (p.timeMs - prev.timeMs) / 1000;
        if (stepSec > 0 && stepSec < 1800) {
          hasTime = true;
          durationSec += stepSec;
          const distM = (p.distKm - prev.distKm) * 1000;
          const stepKmh = (distM / stepSec) * 3.6;
          if (stepKmh >= 1.2 || distM >= 1.8) {
            movingDurationSec += stepSec;
          }
          dt = stepSec;
        }
      }
    }

    if (p.hr !== undefined && p.hr > 20 && p.hr < 240) {
      hrWeightedSum += p.hr * dt;
      hrWeight += dt;
      if (p.hr > maxHr) maxHr = p.hr;
    }
    if (p.power !== undefined && p.power >= 0 && p.power < 3000) {
      pwrWeightedSum += p.power * dt;
      pwrWeight += dt;
      if (p.power > maxPower) maxPower = p.power;
    }
    if (p.cad !== undefined && p.cad >= 0 && p.cad < 250) {
      cadWeightedSum += p.cad * dt;
      cadWeight += dt;
    }
    if (p.speedKmh !== undefined) {
      speedWeightedSum += p.speedKmh * dt;
      speedWeight += dt;
    }
  }

  const netEleM = Math.round(slice[slice.length - 1].ele - slice[0].ele);
  const avgGradePct = Math.round((netEleM / (lengthKm * 1000)) * 1000) / 10;
  const gainM = Math.round(gain);
  const lossM = Math.round(loss);

  const cleanDur = hasTime && durationSec > 0 ? Math.round(durationSec) : undefined;
  const cleanMoving = hasTime && movingDurationSec > 0 ? Math.round(movingDurationSec) : undefined;

  const avgSpeedKmh =
    cleanDur && cleanDur > 0
      ? Math.round((lengthKm / (cleanDur / 3600)) * 10) / 10
      : speedWeight > 0
      ? Math.round((speedWeightedSum / speedWeight) * 10) / 10
      : undefined;

  const avgMovingSpeedKmh =
    cleanMoving && cleanMoving > 0
      ? Math.round((lengthKm / (cleanMoving / 3600)) * 10) / 10
      : undefined;

  const activeClimbedSec = cleanMoving ?? cleanDur;
  const vamMh =
    activeClimbedSec && activeClimbedSec >= 20 && gainM >= 10
      ? Math.round(gainM / (activeClimbedSec / 3600))
      : undefined;

  return {
    startKm: Math.round(startKm * 100) / 100,
    endKm: Math.round(endKm * 100) / 100,
    lengthKm: Math.round(lengthKm * 100) / 100,
    gainM,
    lossM,
    netEleM,
    minEleM: Math.round(minEle),
    maxEleM: Math.round(maxEle),
    avgGradePct,
    maxGradePct: Number.isFinite(maxGrade) ? Math.round(maxGrade * 10) / 10 : 0,
    durationSec: cleanDur,
    movingDurationSec: cleanMoving,
    avgSpeedKmh,
    avgMovingSpeedKmh,
    avgHr: hrWeight > 0 ? Math.round(hrWeightedSum / hrWeight) : undefined,
    maxHr: Number.isFinite(maxHr) ? Math.round(maxHr) : undefined,
    avgPower: pwrWeight > 0 ? Math.round(pwrWeightedSum / pwrWeight) : undefined,
    maxPower: Number.isFinite(maxPower) ? Math.round(maxPower) : undefined,
    avgCad: cadWeight > 0 ? Math.round(cadWeightedSum / cadWeight) : undefined,
    avgTemp: tempCount > 0 ? Math.round((tempSum / tempCount) * 10) / 10 : undefined,
    vamMh,
  };
}

export function computeHrZones(points: TrackPoint[], maxHr: number): ZoneBucket[] {
  const safeMax = Math.max(120, Math.min(230, maxHr));
  const defs = [
    { zone: 'Z1', label: 'Regeneracja', minPct: 0, maxPct: 0.6, color: '#94a3b8' },
    { zone: 'Z2', label: 'Tlenowa / Baza', minPct: 0.6, maxPct: 0.7, color: '#0ea5e9' },
    { zone: 'Z3', label: 'Tempo', minPct: 0.7, maxPct: 0.8, color: '#10b981' },
    { zone: 'Z4', label: 'Próg mleczanowy', minPct: 0.8, maxPct: 0.9, color: '#f59e0b' },
    { zone: 'Z5', label: 'VO2max / Beztlenowa', minPct: 0.9, maxPct: 2.0, color: '#ef4444' },
  ];

  const totals = new Array<number>(defs.length).fill(0);
  let totalWeight = 0;

  for (let i = 0; i < points.length; i++) {
    const hr = points[i].hr;
    if (hr === undefined || hr <= 20 || hr >= 240) continue;

    let dt = 1;
    if (i > 0 && points[i].timeMs !== undefined && points[i - 1].timeMs !== undefined) {
      const diff = (points[i].timeMs! - points[i - 1].timeMs!) / 1000;
      if (diff > 0 && diff < 60) dt = diff;
    }

    const ratio = hr / safeMax;
    const idx = defs.findIndex((d) => ratio < d.maxPct);
    const bucketIdx = idx === -1 ? defs.length - 1 : idx;
    totals[bucketIdx] += dt;
    totalWeight += dt;
  }

  return defs.map((d, idx) => {
    const low = Math.round(d.minPct * safeMax);
    const high = Math.round(d.maxPct * safeMax);
    const rangeText =
      idx === 0
        ? `< ${high} bpm`
        : idx === defs.length - 1
        ? `≥ ${low} bpm`
        : `${low}–${high - 1} bpm`;
    const seconds = Math.round(totals[idx]);
    return {
      zone: d.zone,
      label: d.label,
      rangeText,
      color: d.color,
      seconds,
      pct: totalWeight > 0 ? Math.round((totals[idx] / totalWeight) * 1000) / 10 : 0,
    };
  });
}

export function computePowerZones(points: TrackPoint[], ftp: number): ZoneBucket[] {
  const safeFtp = Math.max(80, Math.min(700, ftp));
  const defs = [
    { zone: 'Z1', label: 'Aktywna regeneracja', minPct: 0, maxPct: 0.55, color: '#94a3b8' },
    { zone: 'Z2', label: 'Wytrzymałość', minPct: 0.55, maxPct: 0.75, color: '#0ea5e9' },
    { zone: 'Z3', label: 'Tempo', minPct: 0.75, maxPct: 0.9, color: '#10b981' },
    { zone: 'Z4', label: 'Próg (FTP)', minPct: 0.9, maxPct: 1.05, color: '#f59e0b' },
    { zone: 'Z5', label: 'VO2max', minPct: 1.05, maxPct: 1.2, color: '#f97316' },
    { zone: 'Z6', label: 'Beztlenowa / Sprint', minPct: 1.2, maxPct: 10.0, color: '#ef4444' },
  ];

  const totals = new Array<number>(defs.length).fill(0);
  let totalWeight = 0;

  for (let i = 0; i < points.length; i++) {
    const pwr = points[i].power;
    if (pwr === undefined || pwr < 0 || pwr >= 3000) continue;

    let dt = 1;
    if (i > 0 && points[i].timeMs !== undefined && points[i - 1].timeMs !== undefined) {
      const diff = (points[i].timeMs! - points[i - 1].timeMs!) / 1000;
      if (diff > 0 && diff < 60) dt = diff;
    }

    const ratio = pwr / safeFtp;
    const idx = defs.findIndex((d) => ratio < d.maxPct);
    const bucketIdx = idx === -1 ? defs.length - 1 : idx;
    totals[bucketIdx] += dt;
    totalWeight += dt;
  }

  return defs.map((d, idx) => {
    const low = Math.round(d.minPct * safeFtp);
    const high = Math.round(d.maxPct * safeFtp);
    const rangeText =
      idx === 0
        ? `< ${high} W`
        : idx === defs.length - 1
        ? `≥ ${low} W`
        : `${low}–${high - 1} W`;
    const seconds = Math.round(totals[idx]);
    return {
      zone: d.zone,
      label: d.label,
      rangeText,
      color: d.color,
      seconds,
      pct: totalWeight > 0 ? Math.round((totals[idx] / totalWeight) * 1000) / 10 : 0,
    };
  });
}

function buildOneSecondPowerSeries(points: TrackPoint[]): number[] {
  const timed = points.filter(
    (p) => p.timeMs !== undefined && p.power !== undefined && p.power >= 0 && p.power < 3000
  );
  if (timed.length < 2) return [];

  const startMs = timed[0].timeMs!;
  const endMs = timed[timed.length - 1].timeMs!;
  const totalSec = Math.floor((endMs - startMs) / 1000);
  if (totalSec <= 0 || totalSec > 86400 * 3) return [];

  const series = new Array<number>(totalSec + 1).fill(0);
  let idx = 0;

  for (let s = 0; s <= totalSec; s++) {
    const targetMs = startMs + s * 1000;
    while (idx + 1 < timed.length && timed[idx + 1].timeMs! < targetMs) {
      idx++;
    }
    const p1 = timed[idx];
    const p2 = timed[Math.min(timed.length - 1, idx + 1)];
    const gapSec = (p2.timeMs! - p1.timeMs!) / 1000;

    if (gapSec <= 0) {
      series[s] = p1.power!;
    } else if (gapSec > 30) {
      // Treat long stops/gaps as 0 W except right at endpoints
      const distFromStart = (targetMs - p1.timeMs!) / 1000;
      const distFromEnd = (p2.timeMs! - targetMs) / 1000;
      if (distFromStart <= 2) series[s] = p1.power!;
      else if (distFromEnd <= 2) series[s] = p2.power!;
      else series[s] = 0;
    } else {
      const t = Math.max(0, Math.min(1, (targetMs - p1.timeMs!) / (p2.timeMs! - p1.timeMs!)));
      series[s] = p1.power! + (p2.power! - p1.power!) * t;
    }
  }

  return series;
}

const MMP_TARGETS: { durationSec: number; label: string }[] = [
  { durationSec: 5, label: '5s' },
  { durationSec: 15, label: '15s' },
  { durationSec: 30, label: '30s' },
  { durationSec: 60, label: '1 min' },
  { durationSec: 180, label: '3 min' },
  { durationSec: 300, label: '5 min' },
  { durationSec: 600, label: '10 min' },
  { durationSec: 1200, label: '20 min' },
  { durationSec: 1800, label: '30 min' },
  { durationSec: 3600, label: '60 min' },
];

export function computeMeanMaximalPower(points: TrackPoint[]): {
  curve: MmpPoint[];
  normalizedPower?: number;
} {
  const series = buildOneSecondPowerSeries(points);
  if (series.length < 5) return { curve: [] };

  const prefix = new Float64Array(series.length + 1);
  for (let i = 0; i < series.length; i++) {
    prefix[i + 1] = prefix[i] + series[i];
  }

  const curve: MmpPoint[] = [];
  for (const target of MMP_TARGETS) {
    const win = target.durationSec;
    if (series.length < win) continue;
    let bestAvg = 0;
    for (let i = 0; i <= series.length - win; i++) {
      const avg = (prefix[i + win] - prefix[i]) / win;
      if (avg > bestAvg) bestAvg = avg;
    }
    curve.push({
      durationSec: win,
      label: target.label,
      watts: Math.round(bestAvg),
    });
  }

  // Normalized Power (Coggan 30s rolling mean to 4th power)
  let normalizedPower: number | undefined;
  if (series.length >= 30) {
    let fourthSum = 0;
    let count = 0;
    for (let i = 0; i <= series.length - 30; i++) {
      const avg30 = (prefix[i + 30] - prefix[i]) / 30;
      fourthSum += Math.pow(avg30, 4);
      count++;
    }
    if (count > 0) {
      normalizedPower = Math.round(Math.pow(fourthSum / count, 0.25));
    }
  }

  return { curve, normalizedPower };
}

export function computeClimbMetrics(
  points: TrackPoint[],
  climbs: ClimbSegment[]
): ClimbWithMetrics[] {
  return climbs.map((climb) => {
    const analytics = computeRangeAnalytics(points, climb.startKm, climb.endKm);
    const dur = analytics?.movingDurationSec ?? analytics?.durationSec;
    const vamMh =
      dur && dur >= 20 ? Math.round(climb.elevGainM / (dur / 3600)) : undefined;
    return {
      ...climb,
      durationSec: dur,
      vamMh,
      avgSpeedKmh: analytics?.avgMovingSpeedKmh ?? analytics?.avgSpeedKmh,
      avgPower: analytics?.avgPower,
      avgHr: analytics?.avgHr,
    };
  });
}

export function computeSplits(
  points: TrackPoint[],
  pois: RoutePoi[],
  mode: '5km' | '10km' | 'poi'
): SplitRow[] {
  if (points.length < 2) return [];
  const totalKm = points[points.length - 1].distKm;
  if (totalKm <= 0.1) return [];

  const boundaries: { startKm: number; endKm: number; label: string }[] = [];

  if (mode === 'poi') {
    const sortedPois = pois
      .filter((p) => p.routeDistKm > 0.35 && p.routeDistKm < totalKm - 0.35)
      .slice()
      .sort((a, b) => a.routeDistKm - b.routeDistKm || b.priority - a.priority);

    const anchors: { km: number; name: string }[] = [{ km: 0, name: 'Start' }];
    for (const p of sortedPois) {
      const prev = anchors[anchors.length - 1];
      if (p.routeDistKm - prev.km >= 0.8) {
        anchors.push({ km: p.routeDistKm, name: p.name });
      }
    }
    anchors.push({ km: totalKm, name: 'Meta' });

    for (let i = 0; i < anchors.length - 1; i++) {
      boundaries.push({
        startKm: anchors[i].km,
        endKm: anchors[i + 1].km,
        label: `${anchors[i].name} → ${anchors[i + 1].name}`,
      });
    }
  } else {
    const stepKm = mode === '5km' ? 5 : 10;
    let cur = 0;
    while (cur < totalKm - 0.05) {
      const next = Math.min(totalKm, cur + stepKm);
      boundaries.push({
        startKm: cur,
        endKm: next,
        label: `${cur.toFixed(0)}–${next.toFixed(next === totalKm ? 1 : 0)} km`,
      });
      cur = next;
    }
  }

  const rows: SplitRow[] = [];
  boundaries.forEach((b, idx) => {
    const stats = computeRangeAnalytics(points, b.startKm, b.endKm);
    if (stats) {
      rows.push({
        ...stats,
        index: idx + 1,
        label: b.label,
      });
    }
  });
  return rows;
}
