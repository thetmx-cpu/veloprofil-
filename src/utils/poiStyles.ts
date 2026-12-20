import { PoiCategory } from '../types/gpx';

export interface CategoryMeta {
  id: PoiCategory;
  label: string;
  shortLabel: string;
  color: string;
  bgLight: string;
  borderLight: string;
  glyph: string;
}

export const POI_CATEGORIES: Record<PoiCategory, CategoryMeta> = {
  peak: {
    id: 'peak',
    label: 'Szczyty i przełęcze',
    shortLabel: 'Szczyty',
    color: '#d97706',
    bgLight: 'rgba(245, 158, 11, 0.14)',
    borderLight: 'rgba(217, 119, 6, 0.4)',
    glyph: '▲',
  },
  town: {
    id: 'town',
    label: 'Miasta i wsie',
    shortLabel: 'Miejscowości',
    color: '#2563eb',
    bgLight: 'rgba(37, 99, 235, 0.12)',
    borderLight: 'rgba(37, 99, 235, 0.38)',
    glyph: '●',
  },
  viewpoint: {
    id: 'viewpoint',
    label: 'Widoki i atrakcje',
    shortLabel: 'Atrakcje',
    color: '#7c3aed',
    bgLight: 'rgba(124, 58, 237, 0.12)',
    borderLight: 'rgba(124, 58, 237, 0.38)',
    glyph: '★',
  },
  service: {
    id: 'service',
    label: 'Woda, schroniska, serwis',
    shortLabel: 'Postoje',
    color: '#059669',
    bgLight: 'rgba(5, 150, 105, 0.12)',
    borderLight: 'rgba(5, 150, 105, 0.38)',
    glyph: '+',
  },
  waypoint: {
    id: 'waypoint',
    label: 'Punkty GPX i własne',
    shortLabel: 'Punkty GPX',
    color: '#dc2626',
    bgLight: 'rgba(220, 38, 38, 0.12)',
    borderLight: 'rgba(220, 38, 38, 0.38)',
    glyph: '◆',
  },
};

export function getGradeColor(gradePct: number): string {
  if (gradePct >= 12) return '#b91c1c'; // extreme climb
  if (gradePct >= 8) return '#ea580c'; // steep climb
  if (gradePct >= 5) return '#f59e0b'; // moderate climb
  if (gradePct >= 2) return '#84cc16'; // gentle climb
  if (gradePct > -2.5) return '#10b981'; // flat
  if (gradePct > -6) return '#0ea5e9'; // gentle descent
  return '#3b82f6'; // steep descent
}

export function getGradeLabel(gradePct: number): string {
  if (gradePct >= 12) return 'Bardzo stromy podjazd';
  if (gradePct >= 8) return 'Stromy podjazd';
  if (gradePct >= 5) return 'Podjazd';
  if (gradePct >= 2) return 'Łagodny podjazd';
  if (gradePct > -2.5) return 'Płasko';
  if (gradePct > -6) return 'Łagodny zjazd';
  return 'Stromy zjazd';
}

export function formatDurationHours(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  if (h === 0) return `${m} min`;
  return `${h}h ${m.toString().padStart(2, '0')}m`;
}

export function formatDurationSeconds(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}h ${m.toString().padStart(2, '0')}m ${s.toString().padStart(2, '0')}s`;
  }
  if (m > 0) {
    return `${m}m ${s.toString().padStart(2, '0')}s`;
  }
  return `${s}s`;
}

export function formatClockTime(isoOrMs?: string | number): string | null {
  if (isoOrMs === undefined) return null;
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatDateTimePl(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('pl-PL', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
