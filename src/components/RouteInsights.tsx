import React, { useMemo } from 'react';
import { Gauge, HeartPulse, Mountain, Timer, TrendingUp, Zap } from 'lucide-react';
import { ClimbSegment, GpxTelemetrySummary, RouteStats } from '../types/gpx';
import { formatDurationHours, formatDurationSeconds } from '../utils/poiStyles';

interface RouteInsightsProps {
  stats: RouteStats;
  climbs: ClimbSegment[];
  telemetry?: GpxTelemetrySummary;
}

export const RouteInsights: React.FC<RouteInsightsProps> = ({ stats, climbs, telemetry }) => {
  const hardestClimb = useMemo(
    () =>
      climbs.reduce<ClimbSegment | null>(
        (hardest, climb) => (!hardest || climb.avgGradePct > hardest.avgGradePct ? climb : hardest),
        null
      ),
    [climbs]
  );

  const climbingDistance = climbs.reduce((sum, climb) => sum + climb.lengthKm, 0);

  return (
    <section className="route-insights" aria-label="Najważniejsze cechy trasy">
      <article className="insight-card insight-accent">
        <div className="insight-icon"><TrendingUp size={18} /></div>
        <div>
          <span>Najtrudniejszy podjazd</span>
          <strong>
            {hardestClimb
              ? `${hardestClimb.avgGradePct}% śr. · ${hardestClimb.lengthKm.toFixed(1)} km`
              : 'Relatywnie płasko'}
          </strong>
        </div>
      </article>

      <article className="insight-card">
        <div className="insight-icon"><Mountain size={18} /></div>
        <div>
          <span>Suma podjazdów</span>
          <strong>{climbingDistance > 0 ? `${climbingDistance.toFixed(1)} km` : 'Bez wyraźnych podjazdów'}</strong>
        </div>
      </article>

      {telemetry?.hr ? (
        <article className="insight-card">
          <div className="insight-icon"><HeartPulse size={18} /></div>
          <div>
            <span>Tętno (śr. / maks.)</span>
            <strong>{telemetry.hr.avg} / {telemetry.hr.max} bpm</strong>
          </div>
        </article>
      ) : telemetry?.power ? (
        <article className="insight-card">
          <div className="insight-icon"><Zap size={18} /></div>
          <div>
            <span>Moc (śr. / maks.)</span>
            <strong>{telemetry.power.avg} / {telemetry.power.max} W</strong>
          </div>
        </article>
      ) : (
        <article className="insight-card">
          <div className="insight-icon"><Gauge size={18} /></div>
          <div>
            <span>Najwyższy punkt</span>
            <strong>{stats.maxEleM} m n.p.m.</strong>
          </div>
        </article>
      )}

      <article className="insight-card">
        <div className="insight-icon"><Timer size={18} /></div>
        <div>
          <span>{telemetry?.hasTimestamps ? 'Czas całkowity (z GPX)' : 'Czas w ruchu'}</span>
          <strong>
            {telemetry?.totalDurationSec
              ? formatDurationSeconds(telemetry.totalDurationSec)
              : `ok. ${formatDurationHours(stats.estimatedTimeHours)}`}
          </strong>
        </div>
      </article>
    </section>
  );
};
