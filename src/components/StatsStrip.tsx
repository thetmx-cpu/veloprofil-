import React from 'react';
import { ArrowDownRight, ArrowUpRight, Clock, Compass, Mountain, TrendingUp } from 'lucide-react';
import { GpxTelemetrySummary, RouteStats } from '../types/gpx';
import { formatDurationHours, formatDurationSeconds } from '../utils/poiStyles';

interface StatsStripProps {
  stats: RouteStats;
  telemetry?: GpxTelemetrySummary;
}

export const StatsStrip: React.FC<StatsStripProps> = ({ stats, telemetry }) => {
  const hasRealTime = Boolean(telemetry?.hasTimestamps && telemetry.totalDurationSec);

  return (
    <section className="stats-grid" aria-label="Podsumowanie trasy">
      <div className="stat-card">
        <div className="stat-label">
          <Compass size={15} />
          Dystans
        </div>
        <div className="stat-value">
          {stats.totalDistanceKm.toFixed(1)} <span className="stat-unit">km</span>
        </div>
        <div className="stat-sub">{stats.pointCount.toLocaleString('pl-PL')} punktów GPX</div>
      </div>

      <div className="stat-card">
        <div className="stat-label">
          <ArrowUpRight size={15} />
          Przewyższenie
        </div>
        <div className="stat-value">
          +{stats.totalAscentM} <span className="stat-unit">m</span>
        </div>
        <div className="stat-sub">
          <ArrowDownRight size={13} style={{ verticalAlign: '-2px' }} /> Zjazd: -{stats.totalDescentM} m
        </div>
      </div>

      <div className="stat-card">
        <div className="stat-label">
          <Mountain size={15} />
          Wysokość (min – max)
        </div>
        <div className="stat-value">
          {stats.minEleM} – {stats.maxEleM} <span className="stat-unit">m</span>
        </div>
        <div className="stat-sub">Amplituda: {stats.maxEleM - stats.minEleM} m n.p.m.</div>
      </div>

      <div className="stat-card">
        <div className="stat-label">
          <TrendingUp size={15} />
          Nachylenie
        </div>
        <div className="stat-value">
          {stats.maxGradeUpPct > 0 ? `+${stats.maxGradeUpPct}` : stats.maxGradeUpPct}%
        </div>
        <div className="stat-sub">Śr. podjazdów: +{stats.avgGradeUpPct}%</div>
      </div>

      <div className="stat-card">
        <div className="stat-label">
          <Clock size={15} />
          {hasRealTime ? 'Czas z GPX' : 'Szacowany czas'}
        </div>
        <div className="stat-value">
          {hasRealTime && telemetry?.movingDurationSec
            ? formatDurationSeconds(telemetry.movingDurationSec)
            : `~${formatDurationHours(stats.estimatedTimeHours)}`}
        </div>
        <div className="stat-sub">
          {hasRealTime && telemetry?.avgMovingSpeedKmh
            ? `Śr. ${telemetry.avgMovingSpeedKmh.toFixed(1)} km/h${
                telemetry.maxSpeedKmh ? ` • maks. ${telemetry.maxSpeedKmh.toFixed(1)} km/h` : ''
              }`
            : 'Tempo rekreacyjno-szosowe'}
        </div>
      </div>
    </section>
  );
};
