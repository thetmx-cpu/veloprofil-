import React from 'react';
import { ArrowDownRight, ArrowUpRight, Clock, Compass, Mountain, TrendingUp } from 'lucide-react';
import { RouteStats } from '../types/gpx';
import { formatDurationHours } from '../utils/poiStyles';

interface StatsStripProps {
  stats: RouteStats;
}

export const StatsStrip: React.FC<StatsStripProps> = ({ stats }) => {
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
          Szacowany czas
        </div>
        <div className="stat-value">~{formatDurationHours(stats.estimatedTimeHours)}</div>
        <div className="stat-sub">Tempo rekreacyjno-szosowe</div>
      </div>
    </section>
  );
};
