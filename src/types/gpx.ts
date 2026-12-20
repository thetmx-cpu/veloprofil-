export interface TrackPoint {
  lat: number;
  lon: number;
  ele: number;
  rawEle: number;
  distKm: number; // cumulative distance from start in km
  gradePct: number; // smoothed slope in %
  time?: string;
  timeMs?: number;
  elapsedSec?: number;
  speedKmh?: number;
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
  segIndex?: number;
}

export type PoiCategory = 'peak' | 'town' | 'viewpoint' | 'service' | 'waypoint';

export interface RoutePoi {
  id: string;
  name: string;
  category: PoiCategory;
  subType: string; // e.g., "Szczyt", "Przełęcz", "Miasto", "Wieś", "Punkt widokowy", "Punkt GPX"
  lat: number;
  lon: number;
  ele?: number; // elevation of the POI itself (e.g., peak elevation in m n.p.m.)
  routeDistKm: number; // nearest point along the route in km
  routeEle: number; // elevation on the route at routeDistKm
  offRouteMeters: number; // perpendicular / nearest distance from route in meters
  description?: string;
  source: 'gpx' | 'osm' | 'custom';
  priority: number; // higher = more important for label placement on elevation profile
  time?: string;
  cmt?: string;
  sym?: string;
  typeRaw?: string;
  link?: string;
}

export interface ClimbSegment {
  id: string;
  name: string;
  startKm: number;
  endKm: number;
  lengthKm: number;
  elevGainM: number;
  startEle: number;
  endEle: number;
  avgGradePct: number;
  maxGradePct: number;
  category: 'HC' | '1' | '2' | '3' | '4' | 'Podjazd';
}

export interface RouteStats {
  name: string;
  description?: string;
  totalDistanceKm: number;
  totalAscentM: number;
  totalDescentM: number;
  minEleM: number;
  maxEleM: number;
  avgGradeUpPct: number;
  maxGradeUpPct: number;
  maxGradeDownPct: number;
  pointCount: number;
  hasRealElevation: boolean;
  estimatedTimeHours: number;
}

export interface GpxAuthorInfo {
  name?: string;
  email?: string;
  link?: string;
}

export interface GpxCopyrightInfo {
  author?: string;
  year?: string;
  license?: string;
}

export interface GpxLinkInfo {
  href: string;
  text?: string;
  type?: string;
}

export interface GpxBounds {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

export interface GpxSegmentInfo {
  index: number;
  pointCount: number;
  startKm: number;
  endKm: number;
  distanceKm: number;
  elevGainM: number;
  elevLossM: number;
  startTime?: string;
  endTime?: string;
  durationSec?: number;
  avgSpeedKmh?: number;
}

export interface GpxMetadata {
  version?: string;
  creator?: string;
  sourceType: 'trk' | 'rte' | 'wpt';
  trackName?: string;
  description?: string;
  comment?: string;
  source?: string;
  activityType?: string;
  trackNumber?: string;
  keywords?: string;
  metadataTime?: string;
  author?: GpxAuthorInfo;
  copyright?: GpxCopyrightInfo;
  links: GpxLinkInfo[];
  bounds?: GpxBounds;
  trackCount: number;
  segmentCount: number;
  waypointCount: number;
  routePointCount: number;
  extensionTags: string[];
  customProperties: Record<string, string>;
}

export interface GpxTelemetrySummary {
  hasTimestamps: boolean;
  hasSpeed: boolean;
  hasHeartRate: boolean;
  hasCadence: boolean;
  hasPower: boolean;
  hasTemperature: boolean;
  hasCourse: boolean;
  hasGpsPrecision: boolean;
  startTime?: string;
  endTime?: string;
  totalDurationSec?: number;
  movingDurationSec?: number;
  pausedDurationSec?: number;
  avgSpeedKmh?: number;
  avgMovingSpeedKmh?: number;
  maxSpeedKmh?: number;
  hr?: { min: number; avg: number; max: number; count: number };
  cad?: { avg: number; max: number; count: number };
  power?: { avg: number; max: number; workKj: number; count: number };
  temp?: { min: number; avg: number; max: number; count: number };
  calories?: number;
  gpsQuality?: {
    avgSat?: number;
    minSat?: number;
    avgHdop?: number;
    fixTypes: string[];
  };
}

export interface ParsedRoute {
  stats: RouteStats;
  metadata: GpxMetadata;
  telemetry: GpxTelemetrySummary;
  segments: GpxSegmentInfo[];
  points: TrackPoint[];
  gpxWaypoints: RoutePoi[];
  climbs: ClimbSegment[];
}

export interface RangeSelection {
  startKm: number;
  endKm: number;
}
