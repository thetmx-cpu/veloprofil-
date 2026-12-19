import React, { useMemo } from 'react';
import { Gauge, Mountain, Timer, TrendingUp } from 'lucide-react';
import { ClimbSegment, RouteStats } from '../types/gpx';
import { formatDurationHours } from '../utils/poiStyles';

interface RouteInsightsProps {
  stats: RouteStats;
  climbs: ClimbSegment[];
}

export const RouteInsights: React.FC<RouteInsightsProps> = ({ stats, climbs }) => {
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

      <article className="insight-card">
        <div className="insight-icon"><Gauge size={18} /></div>
        <div>
          <span>Najwyższy punkt</span>
          <strong>{stats.maxEleM} m n.p.m.</strong>
        </div>
      </article>

      <article className="insight-card">
        <div className="insight-icon"><Timer size={18} /></div>
        <div>
          <span>Czas w ruchu</span>
          <strong>ok. {formatDurationHours(stats.estimatedTimeHours)}</strong>
        </div>
      </article>
    </section>
  );
};
