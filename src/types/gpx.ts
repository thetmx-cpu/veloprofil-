export interface TrackPoint {
  lat: number;
  lon: number;
  ele: number;
  rawEle: number;
  distKm: number; // cumulative distance from start in km
  gradePct: number; // smoothed slope in %
  time?: string;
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

export interface ParsedRoute {
  stats: RouteStats;
  points: TrackPoint[];
  gpxWaypoints: RoutePoi[];
  climbs: ClimbSegment[];
}

export interface RangeSelection {
  startKm: number;
  endKm: number;
}
