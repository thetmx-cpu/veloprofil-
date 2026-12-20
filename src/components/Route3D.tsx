import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import workerCode from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  Box,
  Compass,
  Download,
  Eye,
  Film,
  HeartPulse,
  Layers,
  Loader2,
  Magnet,
  MapPin,
  Mountain,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  Square,
  Thermometer,
  Timer,
  Video,
  X,
  Zap,
} from 'lucide-react';
import { GpxTelemetrySummary, PoiCategory, RoutePoi, TrackPoint } from '../types/gpx';
import { bearingDegrees, haversineMeters, interpolatePointAtKm } from '../utils/gpxParser';
import {
  formatClockTime,
  formatDurationSeconds,
  getGradeColor,
  POI_CATEGORIES,
} from '../utils/poiStyles';
import { snapRouteToRoads } from '../utils/roadSnapper';
import { drawFlyoverFrame, FlyoverOverlayState } from '../utils/videoRecorder3d';

interface Route3DProps {
  points: TrackPoint[];
  pois: RoutePoi[];
  activeCategories: Set<PoiCategory>;
  hoveredKm: number | null;
  onHoverKm: (km: number | null) => void;
  onSelectPoi?: (poi: RoutePoi) => void;
  routeName: string;
  telemetry?: GpxTelemetrySummary;
}

type MapStyleKey = 'google-hybrid' | 'google-sat' | 'topo' | 'cyclosm';
type ColorMode = 'solid' | 'grade' | 'speed' | 'hr' | 'power';
type CameraMode = 'follow' | 'overview';

const BASE_TILE_URLS: Record<MapStyleKey, { label: string; tiles: string[]; attribution: string; maxzoom: number }> = {
  'google-hybrid': {
    label: 'Satelita + Drogi',
    tiles: [
      'https://mt0.google.com/vt/lyrs=y&hl=pl&x={x}&y={y}&z={z}',
      'https://mt1.google.com/vt/lyrs=y&hl=pl&x={x}&y={y}&z={z}',
      'https://mt2.google.com/vt/lyrs=y&hl=pl&x={x}&y={y}&z={z}',
      'https://mt3.google.com/vt/lyrs=y&hl=pl&x={x}&y={y}&z={z}',
    ],
    attribution: 'Imagery © Google',
    maxzoom: 19,
  },
  'google-sat': {
    label: 'Satelita',
    tiles: [
      'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
      'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
      'https://mt2.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
      'https://mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    ],
    attribution: 'Imagery © Google',
    maxzoom: 19,
  },
  topo: {
    label: 'Mapa Topo',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Tiles © Esri',
    maxzoom: 18,
  },
  cyclosm: {
    label: 'Rowerowa',
    tiles: [
      'https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
      'https://b.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
      'https://c.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
    ],
    attribution: '© OpenStreetMap & CyclOSM',
    maxzoom: 18,
  },
};

function getSpeedColor(kmh: number): string {
  if (kmh >= 40) return '#dc2626';
  if (kmh >= 30) return '#f97316';
  if (kmh >= 22) return '#eab308';
  if (kmh >= 14) return '#10b981';
  return '#0ea5e9';
}

function getHrColor(hr: number, minHr: number, maxHr: number): string {
  const span = Math.max(25, maxHr - minHr);
  const ratio = (hr - minHr) / span;
  if (ratio >= 0.85) return '#dc2626';
  if (ratio >= 0.65) return '#f97316';
  if (ratio >= 0.45) return '#eab308';
  if (ratio >= 0.25) return '#10b981';
  return '#06b6d4';
}

function getPowerColor(watts: number, maxWatts: number): string {
  const ratio = watts / Math.max(180, maxWatts);
  if (ratio >= 0.8) return '#dc2626';
  if (ratio >= 0.6) return '#f97316';
  if (ratio >= 0.4) return '#8b5cf6';
  if (ratio >= 0.2) return '#3b82f6';
  return '#10b981';
}

function getSegmentColor(
  p1: TrackPoint,
  p2: TrackPoint,
  mode: ColorMode,
  telemetry?: GpxTelemetrySummary
): string {
  if (mode === 'solid') return '#fc4c02';
  if (mode === 'speed') {
    const spd = p1.speedKmh ?? p2.speedKmh;
    return spd !== undefined ? getSpeedColor(spd) : '#fc4c02';
  }
  if (mode === 'hr') {
    const hr = p1.hr ?? p2.hr;
    return hr !== undefined
      ? getHrColor(hr, telemetry?.hr?.min ?? 100, telemetry?.hr?.max ?? 185)
      : '#fc4c02';
  }
  if (mode === 'power') {
    const pwr = p1.power ?? p2.power;
    return pwr !== undefined ? getPowerColor(pwr, telemetry?.power?.max ?? 350) : '#fc4c02';
  }
  return getGradeColor((p1.gradePct + p2.gradePct) / 2);
}

function lerpAngleDeg(current: number, target: number, factor: number): number {
  const diff = ((target - current + 540) % 360) - 180;
  return (current + diff * factor + 360) % 360;
}

function computeSmoothRouteBearing(points: TrackPoint[], km: number, totalKm: number): number {
  const backKm = Math.max(0, km - 0.08);
  const aheadKm = Math.min(totalKm, km + Math.max(0.16, Math.min(0.45, totalKm * 0.018)));
  const pBack = interpolatePointAtKm(points, backKm);
  const pAhead = interpolatePointAtKm(points, aheadKm);
  if (!pBack || !pAhead || (pBack.lat === pAhead.lat && pBack.lon === pAhead.lon)) return 0;
  return bearingDegrees(pBack.lat, pBack.lon, pAhead.lat, pAhead.lon);
}

function perpendicularDistanceDeg(p: TrackPoint, a: TrackPoint, b: TrackPoint): number {
  const dx = b.lon - a.lon;
  const dy = b.lat - a.lat;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-16) {
    return Math.hypot(p.lon - a.lon, p.lat - a.lat);
  }
  const t = Math.max(0, Math.min(1, ((p.lon - a.lon) * dx + (p.lat - a.lat) * dy) / lenSq));
  return Math.hypot(p.lon - (a.lon + t * dx), p.lat - (a.lat + t * dy));
}

function simplifyTrackRdp(points: TrackPoint[], epsilonDeg: number): TrackPoint[] {
  const n = points.length;
  if (n <= 2) return points;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    if (end - start <= 1) continue;
    let maxDist = 0;
    let maxIdx = -1;
    const a = points[start];
    const b = points[end];
    for (let i = start + 1; i < end; i++) {
      const d = perpendicularDistanceDeg(points[i], a, b);
      if (d > maxDist) {
        maxDist = d;
        maxIdx = i;
      }
    }
    if (maxIdx !== -1 && maxDist > epsilonDeg) {
      keep[maxIdx] = 1;
      stack.push([start, maxIdx], [maxIdx, end]);
    }
  }

  const out: TrackPoint[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

/**
 * Keep high curve fidelity for road-hugging rendering and densify long straight
 * segments so 3D terrain draping follows slopes smoothly.
 */
function buildHighFidelityRenderPoints(points: TrackPoint[]): TrackPoint[] {
  if (points.length < 2) return points;

  let base = points;
  if (base.length > 6000) {
    base = simplifyTrackRdp(base, 0.00001); // ~1.1 m tolerance
    if (base.length > 7500) {
      base = simplifyTrackRdp(base, 0.000022); // ~2.4 m fallback for ultra-long tracks
    }
  }

  const maxSegM = 28;
  const maxTotalPoints = 8500;
  const densified: TrackPoint[] = [base[0]];

  for (let i = 0; i < base.length - 1; i++) {
    const p1 = base[i];
    const p2 = base[i + 1];
    const segM = haversineMeters(p1.lat, p1.lon, p2.lat, p2.lon);

    if (segM > maxSegM && densified.length < maxTotalPoints) {
      const remainingBudget = maxTotalPoints - densified.length;
      const desiredSteps = Math.min(Math.ceil(segM / maxSegM), Math.max(1, Math.floor(remainingBudget / Math.max(1, base.length - 1 - i))));
      for (let s = 1; s < desiredSteps; s++) {
        const t = s / desiredSteps;
        densified.push({
          ...p1,
          lat: p1.lat + (p2.lat - p1.lat) * t,
          lon: p1.lon + (p2.lon - p1.lon) * t,
          ele: p1.ele + (p2.ele - p1.ele) * t,
          rawEle: p1.rawEle + (p2.rawEle - p1.rawEle) * t,
          distKm: p1.distKm + (p2.distKm - p1.distKm) * t,
          gradePct: p1.gradePct + (p2.gradePct - p1.gradePct) * t,
        });
      }
    }
    densified.push(p2);
  }

  return densified;
}

let workerInitialized = false;
function ensureMapLibreWorker() {
  if (workerInitialized) return;
  workerInitialized = true;
  if (typeof window !== 'undefined' && workerCode) {
    const blob = new Blob([workerCode], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    maplibregl.setWorkerUrl(url);
    maplibregl.setMaxParallelImageRequests(24);
  }
}

function buildStyleForLayer(styleKey: MapStyleKey, exaggeration: number): maplibregl.StyleSpecification {
  const cfg = BASE_TILE_URLS[styleKey];
  return {
    version: 8,
    sources: {
      'base-map': {
        type: 'raster',
        tiles: cfg.tiles,
        tileSize: 256,
        maxzoom: cfg.maxzoom,
        attribution: cfg.attribution,
      },
      'terrain-dem': {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        tileSize: 256,
        maxzoom: 15,
      },
    },
    layers: [
      {
        id: 'layer-base-map',
        type: 'raster',
        source: 'base-map',
        paint: {
          'raster-fade-duration': 0,
        },
      },
      {
        id: 'layer-hillshade',
        type: 'hillshade',
        source: 'terrain-dem',
        paint: {
          'hillshade-shadow-color': '#0f172a',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#334155',
          'hillshade-exaggeration': styleKey === 'google-hybrid' || styleKey === 'google-sat' ? 0.22 : 0.3,
        },
      },
    ],
    terrain: {
      source: 'terrain-dem',
      exaggeration,
    },
    sky: {
      'sky-color': '#7dd3fc',
      'horizon-color': '#e2eff8',
      'fog-color': '#e2ecf5',
      'fog-ground-blend': 0.25,
      'horizon-fog-blend': 0.7,
      'atmosphere-blend': 0.8,
    },
  };
}

export const Route3D: React.FC<Route3DProps> = ({
  points,
  pois,
  activeCategories,
  hoveredKm,
  onHoverKm,
  onSelectPoi,
  routeName,
  telemetry,
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapReadyRef = useRef(false);
  const riderMarkerRef = useRef<maplibregl.Marker | null>(null);
  const startMarkerRef = useRef<maplibregl.Marker | null>(null);
  const endMarkerRef = useRef<maplibregl.Marker | null>(null);
  const poiMarkersRef = useRef<Map<string, { marker: maplibregl.Marker; el: HTMLButtonElement; poi: RoutePoi }>>(
    new Map()
  );

  const frameRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const progressRef = useRef<number>(hoveredKm ?? 0);
  const lastEmittedKmRef = useRef<number | null>(null);
  const lastTraveledSyncTimeRef = useRef<number>(0);
  const lastPoiVisualBucketRef = useRef<string>('');

  // Smooth camera interpolation state
  const camStateRef = useRef<{ lat: number; lon: number; bearing: number }>({
    lat: points[0]?.lat ?? 49.65,
    lon: points[0]?.lon ?? 18.9,
    bearing: 0,
  });

  const [webglError, setWebglError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(hoveredKm ?? 0);
  const [speedMult, setSpeedMult] = useState<number>(1);
  const [mapStyle, setMapStyle] = useState<MapStyleKey>('google-hybrid');
  const [colorMode, setColorMode] = useState<ColorMode>('grade');
  const [cameraMode, setCameraMode] = useState<CameraMode>('follow');
  const [cameraUnlocked, setCameraUnlocked] = useState(false);
  const [pitch, setPitch] = useState(58);
  const [followZoom, setFollowZoom] = useState(14.8);
  const [exaggeration, setExaggeration] = useState(1.5);
  const [showPoiLabels, setShowPoiLabels] = useState(true);
  const [roadSnapEnabled, setRoadSnapEnabled] = useState(false);
  const [snappedPoints, setSnappedPoints] = useState<TrackPoint[] | null>(null);
  const [isSnappingRoads, setIsSnappingRoads] = useState(false);
  const [snapError, setSnapError] = useState<string | null>(null);
  const snapAbortRef = useRef<AbortController | null>(null);

  // 3D Video Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordElapsedSec, setRecordElapsedSec] = useState(0);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [recordedVideo, setRecordedVideo] = useState<{
    url: string;
    filename: string;
    sizeMb: string;
  } | null>(null);
  const isRecordingRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordLoopRef = useRef<number | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const overlayStateRef = useRef<FlyoverOverlayState>({
    routeName,
    activePoints: points,
    progressKm: 0,
    rawProgressKm: 0,
    totalKm: 0,
    currentPt: points[0] ?? null,
    activePois: [],
    passingPoi: null,
    showPoiLabels: true,
  });

  const activePoints = roadSnapEnabled && snappedPoints ? snappedPoints : points;
  const totalKm = points.length ? points[points.length - 1].distKm : 0;
  const activeTotalKm = activePoints.length ? activePoints[activePoints.length - 1].distKm : 0;

  const toActiveKm = useCallback(
    (rawKm: number) => (totalKm > 0 && activeTotalKm > 0 ? (rawKm / totalKm) * activeTotalKm : rawKm),
    [totalKm, activeTotalKm]
  );
  const toRawKm = useCallback(
    (activeKm: number) => (activeTotalKm > 0 && totalKm > 0 ? (activeKm / activeTotalKm) * totalKm : activeKm),
    [totalKm, activeTotalKm]
  );

  const rawProgress = toRawKm(progress);

  const cameraModeRef = useRef(cameraMode);
  cameraModeRef.current = cameraMode;
  const speedMultRef = useRef(speedMult);
  speedMultRef.current = speedMult;

  // Reset snapped road state whenever a different GPX route is loaded
  useEffect(() => {
    snapAbortRef.current?.abort();
    setSnappedPoints(null);
    setRoadSnapEnabled(false);
    setIsSnappingRoads(false);
    setSnapError(null);
  }, [points]);

  const handleToggleRoadSnap = useCallback(async () => {
    if (roadSnapEnabled) {
      snapAbortRef.current?.abort();
      const rawKmNow = toRawKm(progressRef.current);
      setRoadSnapEnabled(false);
      setSnapError(null);
      progressRef.current = rawKmNow;
      setProgress(rawKmNow);
      return;
    }

    if (snappedPoints) {
      const nextActiveKm =
        totalKm > 0 && snappedPoints.length > 0
          ? (progressRef.current / totalKm) * snappedPoints[snappedPoints.length - 1].distKm
          : progressRef.current;
      setRoadSnapEnabled(true);
      setSnapError(null);
      progressRef.current = nextActiveKm;
      setProgress(nextActiveKm);
      return;
    }

    snapAbortRef.current?.abort();
    const controller = new AbortController();
    snapAbortRef.current = controller;
    setIsSnappingRoads(true);
    setSnapError(null);

    try {
      const { points: matched, matchedRatio } = await snapRouteToRoads(points, controller.signal);
      if (controller.signal.aborted) return;
      if (matchedRatio <= 0 || matched.length < 2) {
        setSnapError('Nie udało się dopasować trasy do dróg OSM (poza siecią dróg lub brak połączenia).');
        return;
      }
      setSnappedPoints(matched);
      setRoadSnapEnabled(true);
      const matchedTotal = matched[matched.length - 1].distKm;
      const nextActiveKm = totalKm > 0 ? (progressRef.current / totalKm) * matchedTotal : progressRef.current;
      progressRef.current = nextActiveKm;
      setProgress(nextActiveKm);
      lastTraveledSyncTimeRef.current = 0;
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setSnapError('Nie udało się pobrać geometrii dróg OSM — używam pełnej precyzji GPX.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsSnappingRoads(false);
      }
    }
  }, [roadSnapEnabled, snappedPoints, points, totalKm, toRawKm]);

  // High-fidelity points preserving curves & densified for terrain draping
  const renderPoints = useMemo(() => buildHighFidelityRenderPoints(activePoints), [activePoints]);

  const activePois = useMemo(
    () => pois.filter((p) => activeCategories.has(p.category)).sort((a, b) => a.routeDistKm - b.routeDistKm),
    [pois, activeCategories]
  );

  const { passingPoi, lastPassedPoi, nextPois } = useMemo(() => {
    if (activePois.length === 0) {
      return { passingPoi: null, lastPassedPoi: null, nextPois: [] as RoutePoi[] };
    }
    let closest: RoutePoi | null = null;
    let closestAbs = Infinity;
    let lastPassed: RoutePoi | null = null;
    const upcoming: RoutePoi[] = [];

    for (const p of activePois) {
      const diff = p.routeDistKm - rawProgress;
      const absDiff = Math.abs(diff);
      if (absDiff < closestAbs) {
        closestAbs = absDiff;
        closest = p;
      }
      if (diff < -0.25) {
        lastPassed = p;
      } else if (diff >= -0.15 && upcoming.length < 3) {
        upcoming.push(p);
      }
    }

    const highlightThresholdKm = Math.max(0.55, Math.min(1.4, totalKm * 0.035));
    const activeHighlight = closest && closestAbs <= highlightThresholdKm ? closest : null;

    return {
      passingPoi: activeHighlight,
      lastPassedPoi: lastPassed,
      nextPois: upcoming,
    };
  }, [activePois, rawProgress, totalKm]);

  const jumpToKm = useCallback(
    (targetRawKm: number, pausePlayback = false, reLockCam = false) => {
      const clampedRaw = Math.max(0, Math.min(totalKm, targetRawKm));
      const clampedActive = toActiveKm(clampedRaw);
      if (pausePlayback) setPlaying(false);
      if (reLockCam) {
        setCameraUnlocked(false);
        setCameraMode('follow');
      }
      lastTraveledSyncTimeRef.current = 0; // force immediate traveled line update on manual jump
      progressRef.current = clampedActive;
      setProgress(clampedActive);
      lastEmittedKmRef.current = clampedRaw;
      onHoverKm(clampedRaw);
    },
    [totalKm, toActiveKm, onHoverKm]
  );

  useEffect(() => {
    if (hoveredKm === null) return;
    if (lastEmittedKmRef.current !== null && Math.abs(hoveredKm - lastEmittedKmRef.current) < 0.001) {
      return;
    }
    lastTraveledSyncTimeRef.current = 0;
    const mapped = toActiveKm(hoveredKm);
    progressRef.current = mapped;
    setProgress(mapped);
  }, [hoveredKm, toActiveKm]);

  useEffect(() => {
    if (colorMode === 'speed' && !telemetry?.hasSpeed) setColorMode('grade');
    if (colorMode === 'hr' && !telemetry?.hasHeartRate) setColorMode('grade');
    if (colorMode === 'power' && !telemetry?.hasPower) setColorMode('grade');
  }, [telemetry, colorMode]);

  // Merge consecutive same-color segments into LineString runs for fast 60fps playback with full curve precision
  const coloredRuns = useMemo(() => {
    if (renderPoints.length < 2) return [];
    const runs: {
      startKm: number;
      endKm: number;
      color: string;
      coords: [number, number][];
      pointKms: number[];
      feature: GeoJSON.Feature<GeoJSON.LineString>;
    }[] = [];

    let curColor = getSegmentColor(renderPoints[0], renderPoints[1], colorMode, telemetry);
    let curCoords: [number, number][] = [
      [renderPoints[0].lon, renderPoints[0].lat],
      [renderPoints[1].lon, renderPoints[1].lat],
    ];
    let curKms: number[] = [renderPoints[0].distKm, renderPoints[1].distKm];

    for (let i = 1; i < renderPoints.length - 1; i++) {
      const p1 = renderPoints[i];
      const p2 = renderPoints[i + 1];
      const segColor = getSegmentColor(p1, p2, colorMode, telemetry);

      if (segColor === curColor) {
        curCoords.push([p2.lon, p2.lat]);
        curKms.push(p2.distKm);
      } else {
        runs.push({
          startKm: curKms[0],
          endKm: curKms[curKms.length - 1],
          color: curColor,
          coords: curCoords,
          pointKms: curKms,
          feature: {
            type: 'Feature',
            properties: { color: curColor },
            geometry: { type: 'LineString', coordinates: curCoords },
          },
        });
        curColor = segColor;
        curCoords = [
          [p1.lon, p1.lat],
          [p2.lon, p2.lat],
        ];
        curKms = [p1.distKm, p2.distKm];
      }
    }

    runs.push({
      startKm: curKms[0],
      endKm: curKms[curKms.length - 1],
      color: curColor,
      coords: curCoords,
      pointKms: curKms,
      feature: {
        type: 'Feature',
        properties: { color: curColor },
        geometry: { type: 'LineString', coordinates: curCoords },
      },
    });

    return runs;
  }, [renderPoints, colorMode, telemetry]);

  // Helper to add/refresh route GeoJSON layers & sources
  const ensureRouteLayers = useCallback((map: maplibregl.Map) => {
    if (!map.getSource('route-full')) {
      map.addSource('route-full', {
        type: 'geojson',
        tolerance: 0.02,
        maxzoom: 20,
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'route-full-casing',
        type: 'line',
        source: 'route-full',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': 'rgba(15, 23, 42, 0.58)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 4.5, 14, 6.2, 17, 7.6],
        },
      });
      map.addLayer({
        id: 'route-full-line',
        type: 'line',
        source: 'route-full',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.78)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.2, 14, 3.2, 17, 4.2],
        },
      });
    }

    if (!map.getSource('route-traveled')) {
      map.addSource('route-traveled', {
        type: 'geojson',
        tolerance: 0.02,
        maxzoom: 20,
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'route-traveled-glow',
        type: 'line',
        source: 'route-traveled',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6, 14, 8.5, 17, 10.5],
          'line-opacity': 0.24,
          'line-blur': 2.5,
        },
      });
      map.addLayer({
        id: 'route-traveled-line',
        type: 'line',
        source: 'route-traveled',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 14, 4.2, 17, 5.4],
        },
      });
    }

    if (!map.getSource('poi-link')) {
      map.addSource('poi-link', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
      map.addLayer({
        id: 'poi-link-line',
        type: 'line',
        source: 'poi-link',
        layout: { 'line-cap': 'round' },
        paint: {
          'line-color': '#fbbf24',
          'line-width': 2.5,
          'line-dasharray': [2, 2],
          'line-opacity': 0.9,
        },
      });
    }
  }, []);

  // Initialize MapLibre GL JS 3D Map
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapRef.current) return;

    const first = points[0];
    const initCenter: [number, number] = first ? [first.lon, first.lat] : [18.9, 49.65];

    let map: maplibregl.Map;
    try {
      ensureMapLibreWorker();
      map = new maplibregl.Map({
        container,
        style: buildStyleForLayer('google-hybrid', 1.5),
        center: initCenter,
        zoom: 14.8,
        pitch: 58,
        bearing: computeSmoothRouteBearing(points, 0, totalKm),
        maxPitch: 78,
        fadeDuration: 0,
        canvasContextAttributes: {
          antialias: true,
          preserveDrawingBuffer: true,
        },
      });
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'Przeglądarka nie obsługuje WebGL wymaganego do widoku 3D.'
      );
      return;
    }

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');

    const onUserInteract = (e: { originalEvent?: Event }) => {
      if (e.originalEvent && cameraModeRef.current === 'follow') {
        setCameraUnlocked(true);
      }
    };
    map.on('dragstart', onUserInteract);
    map.on('rotatestart', onUserInteract);
    map.on('pitchstart', onUserInteract);

    map.on('load', () => {
      mapReadyRef.current = true;
      ensureRouteLayers(map);

      const riderEl = document.createElement('div');
      riderEl.className = 'relive-rider-marker';
      riderEl.innerHTML = `<div class="relive-rider-pulse"></div><div class="relive-rider-core"></div>`;
      riderMarkerRef.current = new maplibregl.Marker({ element: riderEl, anchor: 'center' })
        .setLngLat(initCenter)
        .addTo(map);

      const startEl = document.createElement('div');
      startEl.className = 'relive-end-badge is-start';
      startEl.textContent = 'START';
      startMarkerRef.current = new maplibregl.Marker({ element: startEl, anchor: 'bottom' })
        .setLngLat(initCenter)
        .addTo(map);

      const endEl = document.createElement('div');
      endEl.className = 'relive-end-badge is-finish';
      endEl.textContent = 'META';
      endMarkerRef.current = new maplibregl.Marker({ element: endEl, anchor: 'bottom' })
        .setLngLat(initCenter)
        .addTo(map);
    });

    const ro = new ResizeObserver(() => {
      map.resize();
    });
    ro.observe(container);

    mapRef.current = map;

    return () => {
      ro.disconnect();
      mapReadyRef.current = false;
      poiMarkersRef.current.forEach(({ marker }) => marker.remove());
      poiMarkersRef.current.clear();
      riderMarkerRef.current?.remove();
      startMarkerRef.current?.remove();
      endMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch map style by updating the single active raster source URL (no unused background sources!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const cfg = BASE_TILE_URLS[mapStyle];
    const src = map.getSource('base-map') as maplibregl.RasterTileSource | undefined;
    if (src && typeof src.setTiles === 'function') {
      src.setTiles(cfg.tiles);
    }
    if (map.getLayer('layer-hillshade')) {
      map.setPaintProperty(
        'layer-hillshade',
        'hillshade-exaggeration',
        mapStyle === 'google-hybrid' || mapStyle === 'google-sat' ? 0.22 : 0.3
      );
    }
  }, [mapStyle]);

  // Update terrain exaggeration
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    map.setTerrain({ source: 'terrain-dem', exaggeration });
  }, [exaggeration]);

  // Push full route GeoJSON & position camera when route changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || activePoints.length < 2) return;

    const first = activePoints[0];
    const last = activePoints[activePoints.length - 1];
    camStateRef.current = {
      lat: first.lat,
      lon: first.lon,
      bearing: computeSmoothRouteBearing(activePoints, progressRef.current, activeTotalKm),
    };

    const applyRouteData = () => {
      if (!mapReadyRef.current) return;
      ensureRouteLayers(map);
      const src = map.getSource('route-full') as maplibregl.GeoJSONSource | undefined;
      if (src) {
        src.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: renderPoints.map((p) => [p.lon, p.lat]),
          },
        });
      }

      startMarkerRef.current?.setLngLat([first.lon, first.lat]);
      endMarkerRef.current?.setLngLat([last.lon, last.lat]);

      if (cameraMode === 'overview') {
        const bounds = new maplibregl.LngLatBounds();
        renderPoints.forEach((p) => bounds.extend([p.lon, p.lat]));
        map.fitBounds(bounds, { padding: 65, pitch: 50, bearing: -18, duration: 850 });
      } else {
        const curr = interpolatePointAtKm(activePoints, progressRef.current) ?? first;
        const brg = computeSmoothRouteBearing(activePoints, progressRef.current, activeTotalKm);
        camStateRef.current = { lat: curr.lat, lon: curr.lon, bearing: brg };
        map.easeTo({
          center: [curr.lon, curr.lat],
          zoom: followZoom,
          pitch,
          bearing: brg,
          padding: { top: 50, bottom: 135, left: 0, right: 0 },
          duration: 700,
        });
      }
    };

    if (mapReadyRef.current) {
      applyRouteData();
    } else {
      map.once('load', applyRouteData);
    }
  }, [activePoints, renderPoints, activeTotalKm, cameraMode, followZoom, pitch, ensureRouteLayers]);

  // Manage 3D POI markers on MapLibre
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const rebuildPoiMarkers = () => {
      poiMarkersRef.current.forEach(({ marker }) => marker.remove());
      poiMarkersRef.current.clear();
      lastPoiVisualBucketRef.current = '';

      activePois.forEach((poi) => {
        const cat = POI_CATEGORIES[poi.category];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'relive-poi-pin';
        btn.style.setProperty('--poi-color', cat.color);
        btn.title = `${poi.name} (${poi.subType}) • ${poi.ele ?? poi.routeEle} m n.p.m.`;

        const badge = document.createElement('span');
        badge.className = 'relive-poi-glyph';
        badge.textContent = cat.glyph;

        const label = document.createElement('span');
        label.className = 'relive-poi-label';
        const eleSuffix = poi.ele ? ` ${poi.ele}m` : '';
        label.innerHTML = `<strong>${poi.name}</strong><small>${poi.subType}${eleSuffix}</small>`;

        const stem = document.createElement('span');
        stem.className = 'relive-poi-stem';

        btn.appendChild(label);
        btn.appendChild(badge);
        btn.appendChild(stem);

        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          jumpToKm(poi.routeDistKm, true, false);
          onSelectPoi?.(poi);
        });

        const marker = new maplibregl.Marker({ element: btn, anchor: 'bottom' })
          .setLngLat([poi.lon, poi.lat])
          .addTo(map);

        poiMarkersRef.current.set(poi.id, { marker, el: btn, poi });
      });
    };

    if (mapReadyRef.current) {
      rebuildPoiMarkers();
    } else {
      map.once('load', rebuildPoiMarkers);
    }
  }, [activePois, jumpToKm, onSelectPoi]);

  // Update traveled route GeoJSON (throttled during play), rider marker, POI highlights & follow-cam
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current || activePoints.length < 2) return;

    const currentPt = interpolatePointAtKm(activePoints, progress);
    if (!currentPt) return;

    // 1. Update rider marker immediately at 60fps
    riderMarkerRef.current?.setLngLat([currentPt.lon, currentPt.lat]);

    // 2. Update traveled GeoJSON runs (throttled to ~14fps during playback to keep tile decoding fast)
    const now = performance.now();
    if (!playing || now - lastTraveledSyncTimeRef.current >= 70) {
      lastTraveledSyncTimeRef.current = now;
      const traveledSrc = map.getSource('route-traveled') as maplibregl.GeoJSONSource | undefined;
      if (traveledSrc) {
        const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
        for (const run of coloredRuns) {
          if (run.startKm > progress) break;
          if (run.endKm <= progress) {
            features.push(run.feature);
          } else {
            const partialCoords: [number, number][] = [];
            for (let i = 0; i < run.coords.length; i++) {
              if (run.pointKms[i] <= progress) {
                partialCoords.push(run.coords[i]);
              } else {
                break;
              }
            }
            const lastCoord = partialCoords[partialCoords.length - 1];
            if (!lastCoord || lastCoord[0] !== currentPt.lon || lastCoord[1] !== currentPt.lat) {
              partialCoords.push([currentPt.lon, currentPt.lat]);
            }
            if (partialCoords.length >= 2) {
              features.push({
                type: 'Feature',
                properties: { color: run.color },
                geometry: {
                  type: 'LineString',
                  coordinates: partialCoords,
                },
              });
            }
            break;
          }
        }
        traveledSrc.setData({ type: 'FeatureCollection', features });
      }
    }

    // 3. Highlight nearby POI markers only when bucket (~100m) or passingPoi or showPoiLabels changes
    const bucketKey = `${Math.round(rawProgress * 10)}:${passingPoi?.id ?? ''}:${showPoiLabels ? 1 : 0}`;
    if (lastPoiVisualBucketRef.current !== bucketKey) {
      lastPoiVisualBucketRef.current = bucketKey;
      const nearRadiusKm = Math.max(0.75, Math.min(1.6, totalKm * 0.04));
      poiMarkersRef.current.forEach(({ el, poi }) => {
        const distKm = Math.abs(poi.routeDistKm - rawProgress);
        const isPassing = passingPoi?.id === poi.id;
        const isNear = distKm <= nearRadiusKm;
        const isPassed = poi.routeDistKm < rawProgress - 0.15;

        el.classList.toggle('is-passing', isPassing);
        el.classList.toggle('is-near', isNear && !isPassing);
        el.classList.toggle('is-passed', isPassed && !isNear);
        el.classList.toggle('show-label', showPoiLabels || isNear || isPassing);
      });
    }

    const linkSrc = map.getSource('poi-link') as maplibregl.GeoJSONSource | undefined;
    if (linkSrc) {
      if (passingPoi) {
        linkSrc.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: [
              [currentPt.lon, currentPt.lat],
              [passingPoi.lon, passingPoi.lat],
            ],
          },
        });
      } else {
        linkSrc.setData({ type: 'FeatureCollection', features: [] });
      }
    }

    // 4. Update Chase Camera smoothly when in Follow Mode
    if (cameraMode === 'follow' && !cameraUnlocked) {
      const targetBearing = computeSmoothRouteBearing(activePoints, progress, activeTotalKm);
      const prevCam = camStateRef.current;
      const smoothFactor = playing ? 0.1 : 0.35;
      const nextLat = prevCam.lat + (currentPt.lat - prevCam.lat) * Math.min(1, smoothFactor * 2.4);
      const nextLon = prevCam.lon + (currentPt.lon - prevCam.lon) * Math.min(1, smoothFactor * 2.4);
      const nextBearing = lerpAngleDeg(prevCam.bearing, targetBearing, smoothFactor);

      camStateRef.current = { lat: nextLat, lon: nextLon, bearing: nextBearing };

      map.jumpTo({
        center: [nextLon, nextLat],
        bearing: nextBearing,
        pitch,
        zoom: followZoom,
        padding: { top: 50, bottom: 135, left: 0, right: 0 },
      });
    }
  }, [
    activePoints,
    coloredRuns,
    progress,
    rawProgress,
    totalKm,
    activeTotalKm,
    passingPoi,
    showPoiLabels,
    cameraMode,
    cameraUnlocked,
    playing,
    pitch,
    followZoom,
  ]);

  const current = interpolatePointAtKm(activePoints, progress);
  const progressPct = totalKm > 0 ? Math.min(100, Math.round((rawProgress / totalKm) * 100)) : 0;

  // Keep latest overlay state available for 30fps video compositor
  overlayStateRef.current = {
    routeName,
    activePoints,
    progressKm: progress,
    rawProgressKm: rawProgress,
    totalKm,
    currentPt: current,
    activePois,
    passingPoi,
    showPoiLabels,
  };

  const stopVideoRecording = useCallback((pauseAfter = true) => {
    if (recordLoopRef.current !== null) {
      cancelAnimationFrame(recordLoopRef.current);
      recordLoopRef.current = null;
    }
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    isRecordingRef.current = false;
    setIsRecording(false);
    if (pauseAfter) {
      setPlaying(false);
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore if already stopped
      }
    }
    if (recordStreamRef.current) {
      recordStreamRef.current.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
    }
  }, []);

  const stopVideoRecordingRef = useRef(stopVideoRecording);
  stopVideoRecordingRef.current = stopVideoRecording;

  useEffect(() => {
    return () => {
      stopVideoRecordingRef.current(false);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recordedVideo?.url) {
        URL.revokeObjectURL(recordedVideo.url);
      }
    };
  }, [recordedVideo]);

  const startVideoRecording = useCallback(() => {
    setRecordError(null);
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) {
      setRecordError('Mapa 3D nie jest jeszcze gotowa do nagrywania.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      setRecordError('Twoja przeglądarka nie obsługuje nagrywania MediaRecorder.');
      return;
    }

    const mapCanvas = map.getCanvas();
    const srcW = mapCanvas.clientWidth || mapCanvas.width || 1280;
    const srcH = mapCanvas.clientHeight || mapCanvas.height || 720;
    const scale = Math.min(1.5, 1440 / Math.max(srcW, 1));
    // Even dimensions work best for WebM VP8/VP9 encoders
    const recW = Math.max(640, Math.round((srcW * scale) / 2) * 2);
    const recH = Math.max(360, Math.round((srcH * scale) / 2) * 2);

    const recordCanvas = document.createElement('canvas');
    recordCanvas.width = recW;
    recordCanvas.height = recH;
    const ctx = recordCanvas.getContext('2d');
    if (!ctx || typeof recordCanvas.captureStream !== 'function') {
      setRecordError('Przeglądarka nie obsługuje captureStream na elemencie canvas.');
      return;
    }

    const mimeCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

    let stream: MediaStream;
    let recorder: MediaRecorder;
    try {
      stream = recordCanvas.captureStream(30);
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_500_000 })
        : new MediaRecorder(stream);
    } catch {
      setRecordError('Nie udało się uruchomić nagrywania wideo WebM w tej przeglądarce.');
      return;
    }

    // Reset to start of route and ensure follow camera is locked when in follow mode
    if (cameraMode === 'follow') {
      setCameraUnlocked(false);
    }
    jumpToKm(0, false, cameraMode === 'follow');

    recordChunksRef.current = [];
    recordStreamRef.current = stream;
    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordChunksRef.current.push(ev.data);
      }
    };

    recorder.onstop = () => {
      const chunks = recordChunksRef.current;
      if (chunks.length === 0) return;
      const blob = new Blob(chunks, { type: mimeType || 'video/webm' });
      const url = URL.createObjectURL(blob);
      const safeName = routeName.toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'trasa';
      const filename = `${safeName}-przelot-3d.webm`;
      const sizeMb = (blob.size / (1024 * 1024)).toFixed(1);

      setRecordedVideo((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { url, filename, sizeMb };
      });

      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
    };

    recorder.start(250);
    isRecordingRef.current = true;
    setIsRecording(true);
    setRecordElapsedSec(0);
    setPlaying(true);

    const startedAt = performance.now();
    recordTimerRef.current = window.setInterval(() => {
      setRecordElapsedSec(Math.floor((performance.now() - startedAt) / 1000));
    }, 500);

    let lastDraw = 0;
    const drawTick = (now: number) => {
      if (!isRecordingRef.current) return;
      if (now - lastDraw >= 32) {
        lastDraw = now;
        const ok = drawFlyoverFrame(ctx, recW, recH, map, overlayStateRef.current);
        if (!ok) {
          setRecordError(
            'Wybrany podkład mapy blokuje eksport klatek (CORS). Zmień podkład na „Mapa Topo” lub „Rowerowa” i spróbuj ponownie.'
          );
          stopVideoRecording(true);
          return;
        }
      }
      recordLoopRef.current = requestAnimationFrame(drawTick);
    };
    recordLoopRef.current = requestAnimationFrame(drawTick);
  }, [cameraMode, jumpToKm, routeName, stopVideoRecording]);

  // Playback animation loop
  useEffect(() => {
    if (!playing) {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      return;
    }

    lastFrameRef.current = performance.now();

    const animate = (now: number) => {
      const dt = Math.min((now - lastFrameRef.current) / 1000, 0.1);
      lastFrameRef.current = now;

      const baseRateKmPerSec = Math.max(activeTotalKm / 72, 0.08);
      const next = progressRef.current + dt * baseRateKmPerSec * speedMultRef.current;

      if (isRecordingRef.current && next >= activeTotalKm) {
        progressRef.current = activeTotalKm;
        setProgress(activeTotalKm);
        onHoverKm(totalKm);
        window.setTimeout(() => stopVideoRecordingRef.current(true), 120);
        return;
      }

      const wrapped = next > activeTotalKm ? 0 : next;
      progressRef.current = wrapped;
      setProgress(wrapped);

      const wrappedRaw = toRawKm(wrapped);
      if (
        lastEmittedKmRef.current === null ||
        Math.abs(wrappedRaw - lastEmittedKmRef.current) >= Math.max(0.02, totalKm / 500)
      ) {
        lastEmittedKmRef.current = wrappedRaw;
        onHoverKm(wrappedRaw);
      }

      frameRef.current = requestAnimationFrame(animate);
    };

    frameRef.current = requestAnimationFrame(animate);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [playing, activeTotalKm, totalKm, toRawKm, onHoverKm]);

  const handleToggleCameraMode = (mode: CameraMode) => {
    setCameraMode(mode);
    setCameraUnlocked(false);
    const map = mapRef.current;
    if (!map || !mapReadyRef.current || activePoints.length < 2) return;

    if (mode === 'overview') {
      const bounds = new maplibregl.LngLatBounds();
      renderPoints.forEach((p) => bounds.extend([p.lon, p.lat]));
      map.fitBounds(bounds, { padding: 65, pitch: 50, bearing: -18, duration: 850 });
    } else {
      const curr = interpolatePointAtKm(activePoints, progress) ?? activePoints[0];
      const brg = computeSmoothRouteBearing(activePoints, progress, activeTotalKm);
      camStateRef.current = { lat: curr.lat, lon: curr.lon, bearing: brg };
      map.easeTo({
        center: [curr.lon, curr.lat],
        zoom: followZoom,
        pitch,
        bearing: brg,
        padding: { top: 50, bottom: 135, left: 0, right: 0 },
        duration: 800,
      });
    }
  };

  return (
    <section className="card route-3d-card">
      {/* Header & Map/Color Controls */}
      <div className="route-3d-header">
        <div className="route-3d-title">
          <Box size={18} className="accent-icon" />
          <div>
            <h2>Przelot 3D nad trasą (Relive / Strava 3D)</h2>
            <p>{routeName} • Widok terenu DEM + punkty po drodze</p>
          </div>
        </div>

        <div className="route-3d-tools-bar">
          {/* Camera Mode */}
          <div className="segmented-pills" role="group" aria-label="Tryb kamery">
            <button
              type="button"
              className={cameraMode === 'follow' ? 'active' : ''}
              onClick={() => handleToggleCameraMode('follow')}
              title="Kamera leci za kolarzem wzdłuż trasy"
            >
              <Video size={14} />
              Za kolarzem
            </button>
            <button
              type="button"
              className={cameraMode === 'overview' ? 'active' : ''}
              onClick={() => handleToggleCameraMode('overview')}
              title="Pokaż całą trasę w 3D"
            >
              <Compass size={14} />
              Cała trasa
            </button>
          </div>

          {/* Base Map Style */}
          <div className="segmented-pills" role="group" aria-label="Podkład mapy 3D">
            {(Object.keys(BASE_TILE_URLS) as MapStyleKey[]).map((key) => (
              <button
                key={key}
                type="button"
                className={mapStyle === key ? 'active' : ''}
                onClick={() => setMapStyle(key)}
              >
                <Layers size={13} />
                {BASE_TILE_URLS[key].label}
              </button>
            ))}
          </div>

          {/* Route Color Metric */}
          <div className="segmented-pills" role="group" aria-label="Kolorowanie śladu">
            <button
              type="button"
              className={colorMode === 'grade' ? 'active' : ''}
              onClick={() => setColorMode('grade')}
            >
              Nachylenie
            </button>
            {telemetry?.hasSpeed && (
              <button
                type="button"
                className={colorMode === 'speed' ? 'active' : ''}
                onClick={() => setColorMode('speed')}
              >
                Prędkość
              </button>
            )}
            {telemetry?.hasHeartRate && (
              <button
                type="button"
                className={colorMode === 'hr' ? 'active' : ''}
                onClick={() => setColorMode('hr')}
              >
                Tętno
              </button>
            )}
            {telemetry?.hasPower && (
              <button
                type="button"
                className={colorMode === 'power' ? 'active' : ''}
                onClick={() => setColorMode('power')}
              >
                Moc
              </button>
            )}
            <button
              type="button"
              className={colorMode === 'solid' ? 'active' : ''}
              onClick={() => setColorMode('solid')}
            >
              Relive
            </button>
          </div>

          <button
            type="button"
            className={`chip-btn ${roadSnapEnabled ? 'active' : ''}`}
            onClick={handleToggleRoadSnap}
            disabled={isSnappingRoads}
            title="Dopasuj ślad do dróg i ścieżek rowerowych OpenStreetMap"
          >
            {isSnappingRoads ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Magnet size={14} />
            )}
            {isSnappingRoads
              ? 'Dopasowuję...'
              : roadSnapEnabled
              ? 'Przyklejono do dróg'
              : 'Przyklej do dróg'}
          </button>

          <button
            type="button"
            className={`chip-btn ${showPoiLabels ? 'active' : ''}`}
            onClick={() => setShowPoiLabels((v) => !v)}
            title="Pokaż/ukryj nazwy wszystkich punktów na mapie 3D"
          >
            <Eye size={14} />
            Etykiety POI
          </button>

          {isRecording ? (
            <button
              type="button"
              className="chip-btn record-btn-active"
              onClick={() => stopVideoRecording(true)}
              title="Zatrzymaj nagrywanie i pobierz wideo WebM"
            >
              <span className="rec-dot" />
              <Square size={12} />
              Zapisz ({formatDurationSeconds(recordElapsedSec)})
            </button>
          ) : (
            <button
              type="button"
              className="chip-btn record-btn"
              onClick={startVideoRecording}
              disabled={Boolean(webglError)}
              title="Nagraj przelot 3D od startu do mety jako wideo WebM"
            >
              <Film size={14} />
              Nagraj wideo 3D
            </button>
          )}
        </div>
      </div>

      {snapError && <div className="map-tile-warning">{snapError}</div>}
      {recordError && (
        <div className="map-tile-warning">
          <span>{recordError}</span>
        </div>
      )}
      {recordedVideo && !isRecording && (
        <div className="record-ready-banner">
          <span>
            <Film size={14} />
            Gotowe nagranie przelotu 3D ({recordedVideo.sizeMb} MB)
          </span>
          <div className="record-ready-actions">
            <a href={recordedVideo.url} download={recordedVideo.filename} className="chip-btn primary-soft">
              <Download size={13} />
              Pobierz ponownie (.webm)
            </a>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setRecordedVideo(null)}
              aria-label="Zamknij powiadomienie o wideo"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* 3D Map Stage */}
      <div className="route-3d-stage relive-stage">
        {webglError ? (
          <div className="route-3d-fallback">
            <p>{webglError}</p>
          </div>
        ) : (
          <div ref={mapContainerRef} className="route-3d-maplibre" />
        )}

        {/* Live Telemetry HUD (Top-Left) */}
        {current && (
          <div className="relive-hud">
            <div className="relive-hud-main">
              <div>
                <span className="relive-hud-label">Dystans</span>
                <strong>
                  {rawProgress.toFixed(1)} <small>/ {totalKm.toFixed(1)} km ({progressPct}%)</small>
                </strong>
              </div>
              <div>
                <span className="relive-hud-label">Wysokość</span>
                <strong>{Math.round(current.ele)} m n.p.m.</strong>
              </div>
              <div>
                <span className="relive-hud-label">Nachylenie</span>
                <strong style={{ color: getGradeColor(current.gradePct) }}>
                  {current.gradePct > 0 ? `+${current.gradePct.toFixed(1)}` : current.gradePct.toFixed(1)}%
                </strong>
              </div>
            </div>

            {(current.speedKmh !== undefined ||
              current.elapsedSec !== undefined ||
              current.hr !== undefined ||
              current.power !== undefined ||
              current.cad !== undefined ||
              current.temp !== undefined) && (
              <div className="relive-hud-sensors">
                {current.speedKmh !== undefined && (
                  <span>
                    <Navigation size={12} /> {current.speedKmh.toFixed(1)} km/h
                  </span>
                )}
                {current.elapsedSec !== undefined && (
                  <span>
                    <Timer size={12} /> {formatDurationSeconds(current.elapsedSec)}
                    {formatClockTime(current.timeMs) ? ` (${formatClockTime(current.timeMs)})` : ''}
                  </span>
                )}
                {current.hr !== undefined && (
                  <span>
                    <HeartPulse size={12} /> {current.hr} bpm
                  </span>
                )}
                {current.power !== undefined && (
                  <span>
                    <Zap size={12} /> {current.power} W
                  </span>
                )}
                {current.cad !== undefined && <span>{current.cad} rpm</span>}
                {current.temp !== undefined && (
                  <span>
                    <Thermometer size={12} /> {current.temp.toFixed(1)} °C
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Re-lock Chase Cam button if user dragged the map */}
        {cameraMode === 'follow' && cameraUnlocked && (
          <button
            type="button"
            className="relive-relock-btn"
            onClick={() => handleToggleCameraMode('follow')}
          >
            <RotateCcw size={14} />
            Wróć do kamery za kolarzem
          </button>
        )}

        {/* Live Passing / Nearby POI Spotlight Card (Bottom-Left) */}
        {passingPoi && (
          <div
            className="relive-poi-spotlight"
            style={{ borderLeftColor: POI_CATEGORIES[passingPoi.category].color }}
            onClick={() => {
              jumpToKm(passingPoi.routeDistKm, true, false);
              onSelectPoi?.(passingPoi);
            }}
          >
            <div className="relive-poi-spotlight-top">
              <span
                className="relive-spotlight-tag"
                style={{ backgroundColor: POI_CATEGORIES[passingPoi.category].color }}
              >
                {Math.abs(passingPoi.routeDistKm - rawProgress) < 0.18
                  ? 'Mijasz teraz'
                  : passingPoi.routeDistKm > rawProgress
                  ? `Za ${Math.round((passingPoi.routeDistKm - rawProgress) * 1000)} m`
                  : `Minięto ${Math.round((rawProgress - passingPoi.routeDistKm) * 1000)} m temu`}
              </span>
              <span className="relive-spotlight-sub">{passingPoi.subType}</span>
            </div>
            <div className="relive-poi-spotlight-name">
              <span>{POI_CATEGORIES[passingPoi.category].glyph}</span>
              <strong>{passingPoi.name}</strong>
            </div>
            <div className="relive-poi-spotlight-meta">
              <span>{passingPoi.ele ?? passingPoi.routeEle} m n.p.m.</span>
              <span>• {passingPoi.routeDistKm.toFixed(1)} km trasy</span>
              {passingPoi.offRouteMeters > 50 && (
                <span>• {passingPoi.offRouteMeters} m obok drogi</span>
              )}
            </div>
            {passingPoi.description && (
              <p className="relive-poi-spotlight-desc">{passingPoi.description}</p>
            )}
          </div>
        )}
      </div>

      {/* Nearby & Upcoming POIs Timeline Strip */}
      {activePois.length > 0 && (
        <div className="relive-poi-strip" aria-label="Ciekawe punkty na trasie">
          <div className="relive-poi-strip-label">
            <MapPin size={14} className="accent-icon" />
            <span>Punkty wokół Ciebie:</span>
          </div>
          <div className="relive-poi-strip-list">
            {lastPassedPoi && (
              <button
                type="button"
                className="relive-strip-chip is-past"
                onClick={() => jumpToKm(lastPassedPoi.routeDistKm, true, true)}
              >
                <span className="strip-rel">Minięto {(rawProgress - lastPassedPoi.routeDistKm).toFixed(1)} km temu</span>
                <strong>{POI_CATEGORIES[lastPassedPoi.category].glyph} {lastPassedPoi.name}</strong>
              </button>
            )}
            {nextPois.map((p, idx) => {
              const delta = p.routeDistKm - rawProgress;
              const cat = POI_CATEGORIES[p.category];
              return (
                <button
                  key={p.id}
                  type="button"
                  className={`relive-strip-chip ${idx === 0 ? 'is-next' : ''}`}
                  style={{ borderColor: idx === 0 ? cat.color : undefined }}
                  onClick={() => jumpToKm(p.routeDistKm, true, true)}
                >
                  <span className="strip-rel">
                    {delta <= 0.08 ? 'Tuż obok!' : `Za ${delta.toFixed(1)} km`} • {p.ele ?? p.routeEle} m
                  </span>
                  <strong>
                    <span style={{ color: cat.color }}>{cat.glyph}</span> {p.name}
                  </strong>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Playback Scrubber & 3D Camera Sliders */}
      <div className="route-3d-controls relive-controls">
        <button
          type="button"
          className="route-3d-play"
          onClick={() => {
            if (!playing && rawProgress >= totalKm - 0.05) {
              jumpToKm(0, false, true);
            }
            setPlaying((v) => !v);
          }}
          aria-label={playing ? 'Zatrzymaj przelot' : 'Odtwórz przelot 3D'}
        >
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>

        {/* Speed Multiplier */}
        <div className="speed-pills" role="group" aria-label="Prędkość animacji">
          {[0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8].map((s) => (
            <button
              key={s}
              type="button"
              className={speedMult === s ? 'active' : ''}
              onClick={() => setSpeedMult(s)}
            >
              {s}×
            </button>
          ))}
        </div>

        {/* Scrubber with POI ticks */}
        <div className="relive-scrubber-wrap">
          <div className="relive-scrubber-pois" aria-hidden="true">
            {totalKm > 0 &&
              activePois.map((poi) => (
                <span
                  key={poi.id}
                  className="relive-scrubber-dot"
                  style={{
                    left: `${(poi.routeDistKm / totalKm) * 100}%`,
                    backgroundColor: POI_CATEGORIES[poi.category].color,
                  }}
                  title={`${poi.name} (${poi.routeDistKm.toFixed(1)} km)`}
                />
              ))}
          </div>
          <input
            type="range"
            min={0}
            max={totalKm}
            step={Math.max(0.005, totalKm / 2000)}
            value={Math.min(rawProgress, totalKm)}
            onChange={(e) => jumpToKm(Number(e.target.value), true, false)}
            aria-label="Pozycja na trasie"
          />
        </div>

        {/* Camera Sliders */}
        <div className="relive-sliders">
          <label className="tilt-control">
            <span>Nachylenie kamery ({pitch}°)</span>
            <input
              type="range"
              min={25}
              max={78}
              step={2}
              value={pitch}
              onChange={(e) => {
                setPitch(Number(e.target.value));
                setCameraUnlocked(false);
              }}
            />
          </label>
          <label className="tilt-control">
            <span>Zbliżenie ({followZoom.toFixed(1)})</span>
            <input
              type="range"
              min={12.0}
              max={18.0}
              step={0.2}
              value={followZoom}
              onChange={(e) => {
                setFollowZoom(Number(e.target.value));
                setCameraUnlocked(false);
              }}
            />
          </label>
          <label className="tilt-control">
            <span><Mountain size={11} style={{ verticalAlign: '-1px' }} /> Rzeźba ({exaggeration.toFixed(1)}×)</span>
            <input
              type="range"
              min={1.0}
              max={2.4}
              step={0.1}
              value={exaggeration}
              onChange={(e) => setExaggeration(Number(e.target.value))}
            />
          </label>
        </div>
      </div>
    </section>
  );
};
