import React from 'react';
import { Flag } from 'lucide-react';
import { ClimbSegment, RangeSelection } from '../types/gpx';

interface ClimbsSectionProps {
  climbs: ClimbSegment[];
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
  selectedRange,
  onSelectClimb,
}) => {
  if (climbs.length === 0) return null;

  return (
    <section className="card climbs-card">
      <div className="climbs-header">
        <div className="climbs-title-row">
          <Flag size={17} className="accent-icon" />
          <h2>Wykryte podjazdy na trasie ({climbs.length})</h2>
        </div>
        <span className="climbs-hint">Kliknij podjazd, aby podświetlić go na wykresie i mapie</span>
      </div>

      <div className="climbs-grid">
        {climbs.map((climb) => {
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
            </button>
          );
        })}
      </div>
    </section>
  );
};
