import React, { useMemo } from 'react';
import { Flag } from 'lucide-react';
import { ClimbSegment, RangeSelection, TrackPoint } from '../types/gpx';
import { formatDurationSeconds } from '../utils/poiStyles';
import { ClimbWithMetrics, computeClimbMetrics } from '../utils/telemetryAnalytics';

interface ClimbsSectionProps {
  climbs: ClimbSegment[];
  points?: TrackPoint[];
  selectedRange: RangeSelection | null;
  onSelectClimb: (climb: ClimbSegment) => void;
}

const CAT_COLORS: Record<ClimbSegment['category'], { bg: string; fg: string; label: string }> = {
  HC: { bg: '#991b1b', fg: '#ffffff', label: 'Kat. HC' },
  '1': { bg: '#dc2626', fg: '#ffffff', label: 'Kat. 1' },
  '2': { bg: '#ea580c', fg: '#ffffff', label: 'Kat. 2' },
  '3': { bg: '#d97706', fg: '#ffffff', label: 'Kat. 3' },
  '4': { bg: '#ca8a04', fg: '#ffffff', label: 'Kat. 4' },
  Podjazd: { bg: '#0f766e', fg: '#ffffff', label: 'Podjazd' },
};

export const ClimbsSection: React.FC<ClimbsSectionProps> = ({
  climbs,
  points,
  selectedRange,
  onSelectClimb,
}) => {
  const enrichedClimbs = useMemo<ClimbWithMetrics[]>(
    () => (points && points.length > 1 ? computeClimbMetrics(points, climbs) : climbs),
    [points, climbs]
  );

  if (enrichedClimbs.length === 0) return null;

  return (
    <section className="card climbs-card">
      <div className="climbs-header">
        <div className="climbs-title-row">
          <Flag size={17} className="accent-icon" />
          <h2>Wykryte podjazdy na trasie ({enrichedClimbs.length})</h2>
        </div>
        <span className="climbs-hint">Kliknij podjazd, aby podświetlić go na wykresie i mapie</span>
      </div>

      <div className="climbs-grid">
        {enrichedClimbs.map((climb) => {
          const badge = CAT_COLORS[climb.category];
          const isSelected =
            selectedRange &&
            Math.abs(selectedRange.startKm - climb.startKm) < 0.15 &&
            Math.abs(selectedRange.endKm - climb.endKm) < 0.15;

          return (
            <button
              key={climb.id}
              type="button"
              className={`climb-item ${isSelected ? 'selected' : ''}`}
              onClick={() => onSelectClimb(climb)}
            >
              <div className="climb-top">
                <span
                  className="climb-cat-badge"
                  style={{ backgroundColor: badge.bg, color: badge.fg }}
                >
                  {badge.label}
                </span>
                <span className="climb-km-range">
                  {climb.startKm.toFixed(1)} – {climb.endKm.toFixed(1)} km
                </span>
              </div>

              <div className="climb-main-nums">
                <span>
                  <strong>{climb.lengthKm.toFixed(1)}</strong> km
                </span>
                <span>
                  <strong>+{climb.elevGainM}</strong> m
                </span>
                <span className="climb-grade">
                  śr. <strong>{climb.avgGradePct}%</strong>
                </span>
              </div>

              <div className="climb-sub">
                {climb.startEle} m → {climb.endEle} m n.p.m. • maks. {climb.maxGradePct}%
              </div>

              {(climb.vamMh || climb.durationSec || climb.avgPower || climb.avgHr) && (
                <div className="climb-telemetry-row">
                  {climb.vamMh && <span className="climb-vam">VAM {climb.vamMh} m/h</span>}
                  {climb.durationSec && <span>{formatDurationSeconds(climb.durationSec)}</span>}
                  {climb.avgPower && <span>{climb.avgPower} W</span>}
                  {climb.avgHr && <span>{climb.avgHr} bpm</span>}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
};
