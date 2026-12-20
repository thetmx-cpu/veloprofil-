import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  FileCode2,
  Flame,
  Gauge,
  HeartPulse,
  ListOrdered,
  MapPin,
  Radio,
  Thermometer,
  Timer,
  TrendingUp,
  User,
  Zap,
} from 'lucide-react';
import {
  ClimbSegment,
  GpxMetadata,
  GpxSegmentInfo,
  GpxTelemetrySummary,
  RangeSelection,
  RoutePoi,
  TrackPoint,
} from '../types/gpx';
import { formatDateTimePl, formatDurationSeconds } from '../utils/poiStyles';
import {
  computeClimbMetrics,
  computeHrZones,
  computeMeanMaximalPower,
  computePowerZones,
  computeSplits,
} from '../utils/telemetryAnalytics';

interface GpxDetailsPanelProps {
  metadata: GpxMetadata;
  telemetry: GpxTelemetrySummary;
  segments: GpxSegmentInfo[];
  gpxWaypoints: RoutePoi[];
  points: TrackPoint[];
  climbs: ClimbSegment[];
  pois: RoutePoi[];
  onSelectPoi?: (poi: RoutePoi) => void;
  onSelectRange?: (range: RangeSelection | null) => void;
}

export const GpxDetailsPanel: React.FC<GpxDetailsPanelProps> = ({
  metadata,
  telemetry,
  segments,
  gpxWaypoints,
  points,
  climbs,
  pois,
  onSelectPoi,
  onSelectRange,
}) => {
  const hasRichTelemetry =
    telemetry.hasTimestamps ||
    telemetry.hasHeartRate ||
    telemetry.hasPower ||
    telemetry.hasCadence ||
    telemetry.hasTemperature ||
    telemetry.calories !== undefined;

  const [expanded, setExpanded] = useState<boolean>(hasRichTelemetry);
  const [activeTab, setActiveTab] = useState<
    'telemetry' | 'analytics' | 'splits' | 'metadata' | 'segments' | 'waypoints'
  >('telemetry');
  const [splitMode, setSplitMode] = useState<'5km' | '10km' | 'poi'>('5km');
  const [maxHrInput, setMaxHrInput] = useState<number>(() =>
    telemetry.hr?.max ? Math.max(170, Math.min(220, telemetry.hr.max + 4)) : 186
  );
  const [ftpInput, setFtpInput] = useState<number>(() =>
    telemetry.power?.avg ? Math.max(120, Math.round(telemetry.power.avg * 1.15)) : 240
  );

  const mmpResult = useMemo(
    () => (telemetry.hasPower && telemetry.hasTimestamps ? computeMeanMaximalPower(points) : { curve: [] }),
    [points, telemetry.hasPower, telemetry.hasTimestamps]
  );

  // Sync smart defaults when loading a new route
  useEffect(() => {
    if (telemetry.hr?.max) {
      setMaxHrInput(Math.max(165, Math.min(220, telemetry.hr.max + 4)));
    }
  }, [telemetry.hr?.max]);

  useEffect(() => {
    const mmp20 = mmpResult.curve.find((c) => c.durationSec === 1200);
    if (mmp20) {
      setFtpInput(Math.max(100, Math.round(mmp20.watts * 0.95)));
    } else if (telemetry.power?.avg) {
      setFtpInput(Math.max(100, Math.round(telemetry.power.avg * 1.15)));
    }
  }, [mmpResult.curve, telemetry.power?.avg]);

  const hrZones = useMemo(
    () => (telemetry.hasHeartRate ? computeHrZones(points, maxHrInput) : []),
    [points, telemetry.hasHeartRate, maxHrInput]
  );

  const powerZones = useMemo(
    () => (telemetry.hasPower ? computePowerZones(points, ftpInput) : []),
    [points, telemetry.hasPower, ftpInput]
  );

  const climbsWithMetrics = useMemo(
    () => computeClimbMetrics(points, climbs),
    [points, climbs]
  );

  const splits = useMemo(
    () => (activeTab === 'splits' ? computeSplits(points, pois, splitMode) : []),
    [activeTab, points, pois, splitMode]
  );

  const intensityFactor =
    mmpResult.normalizedPower && ftpInput > 0
      ? Math.round((mmpResult.normalizedPower / ftpInput) * 100) / 100
      : undefined;
  const tss =
    intensityFactor && mmpResult.normalizedPower && telemetry.movingDurationSec
      ? Math.round(
          ((telemetry.movingDurationSec * mmpResult.normalizedPower * intensityFactor) /
            (ftpInput * 3600)) *
            100
        )
      : undefined;

  const sensorBadges: string[] = [];
  if (telemetry.hasTimestamps) sensorBadges.push('Czas i prędkość');
  if (telemetry.hasHeartRate) sensorBadges.push('Tętno (HR)');
  if (telemetry.hasPower) sensorBadges.push('Moc (W)');
  if (telemetry.hasCadence) sensorBadges.push('Kadencja (RPM)');
  if (telemetry.hasTemperature) sensorBadges.push('Temperatura');
  if (telemetry.hasGpsPrecision) sensorBadges.push('Jakość GPS');
  if (gpxWaypoints.length > 0) sensorBadges.push(`${gpxWaypoints.length} pkt WPT`);

  const customPropEntries = Object.entries(metadata.customProperties);

  return (
    <section className="card gpx-details-card" aria-label="Wszystkie dane z pliku GPX">
      <div className="gpx-details-header">
        <div className="gpx-details-title">
          <FileCode2 size={18} className="accent-icon" />
          <div>
            <h2>Dane wyodrębnione z GPX</h2>
            <p>
              {metadata.creator ? `Źródło: ${metadata.creator} • ` : ''}
              Format GPX {metadata.version || '1.1'} • {metadata.routePointCount.toLocaleString('pl-PL')} punktów (
              {metadata.sourceType.toUpperCase()})
            </p>
          </div>
        </div>

        <div className="gpx-details-badges">
          {sensorBadges.map((b) => (
            <span key={b} className="gpx-sensor-chip">
              {b}
            </span>
          ))}
          <button
            type="button"
            className="chip-btn"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            {expanded ? 'Zwiń szczegóły' : 'Pokaż wszystkie dane GPX'}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="gpx-details-body">
          <div className="gpx-subtabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'telemetry'}
              className={activeTab === 'telemetry' ? 'active' : ''}
              onClick={() => setActiveTab('telemetry')}
            >
              <Activity size={14} />
              Telemetria i czujniki
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'analytics'}
              className={activeTab === 'analytics' ? 'active' : ''}
              onClick={() => setActiveTab('analytics')}
            >
              <BarChart3 size={14} />
              Strefy, MMP i VAM
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'splits'}
              className={activeTab === 'splits' ? 'active' : ''}
              onClick={() => setActiveTab('splits')}
            >
              <ListOrdered size={14} />
              Splity trasy
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'metadata'}
              className={activeTab === 'metadata' ? 'active' : ''}
              onClick={() => setActiveTab('metadata')}
            >
              <Database size={14} />
              Metadane i tagi ({metadata.extensionTags.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'segments'}
              className={activeTab === 'segments' ? 'active' : ''}
              onClick={() => setActiveTab('segments')}
            >
              <Cpu size={14} />
              Segmenty ({segments.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'waypoints'}
              className={activeTab === 'waypoints' ? 'active' : ''}
              onClick={() => setActiveTab('waypoints')}
            >
              <MapPin size={14} />
              Waypointy GPX ({gpxWaypoints.length})
            </button>
          </div>

          {activeTab === 'telemetry' && (
            <div className="gpx-metrics-grid">
              {/* Time & Speed */}
              <div className="gpx-metric-box">
                <div className="gpx-metric-head">
                  <Timer size={15} />
                  <span>Czas i daty</span>
                </div>
                {telemetry.hasTimestamps ? (
                  <dl className="gpx-dl">
                    <div><dt>Start:</dt><dd>{formatDateTimePl(telemetry.startTime)}</dd></div>
                    <div><dt>Koniec:</dt><dd>{formatDateTimePl(telemetry.endTime)}</dd></div>
                    {telemetry.totalDurationSec !== undefined && (
                      <div><dt>Czas całkowity:</dt><dd>{formatDurationSeconds(telemetry.totalDurationSec)}</dd></div>
                    )}
                    {telemetry.movingDurationSec !== undefined && (
                      <div><dt>Czas w ruchu:</dt><dd>{formatDurationSeconds(telemetry.movingDurationSec)}</dd></div>
                    )}
                    {telemetry.pausedDurationSec !== undefined && telemetry.pausedDurationSec > 0 && (
                      <div><dt>Postoje:</dt><dd>{formatDurationSeconds(telemetry.pausedDurationSec)}</dd></div>
                    )}
                  </dl>
                ) : (
                  <p className="gpx-empty-note">Brak znaczników czasu (&lt;time&gt;) w punktach GPX.</p>
                )}
              </div>

              <div className="gpx-metric-box">
                <div className="gpx-metric-head">
                  <Gauge size={15} />
                  <span>Prędkość</span>
                </div>
                {telemetry.hasSpeed ? (
                  <dl className="gpx-dl">
                    {telemetry.avgMovingSpeedKmh !== undefined && (
                      <div><dt>Średnia (ruch):</dt><dd>{telemetry.avgMovingSpeedKmh.toFixed(1)} km/h</dd></div>
                    )}
                    {telemetry.avgSpeedKmh !== undefined && (
                      <div><dt>Średnia (całość):</dt><dd>{telemetry.avgSpeedKmh.toFixed(1)} km/h</dd></div>
                    )}
                    {telemetry.maxSpeedKmh !== undefined && (
                      <div><dt>Maksymalna:</dt><dd>{telemetry.maxSpeedKmh.toFixed(1)} km/h</dd></div>
                    )}
                  </dl>
                ) : (
                  <p className="gpx-empty-note">Brak danych o prędkości (wymaga &lt;time&gt; lub &lt;speed&gt;).</p>
                )}
              </div>

              <div className="gpx-metric-box">
                <div className="gpx-metric-head">
                  <HeartPulse size={15} />
                  <span>Tętno (HR)</span>
                </div>
                {telemetry.hr ? (
                  <dl className="gpx-dl">
                    <div><dt>Średnie:</dt><dd>{telemetry.hr.avg} bpm</dd></div>
                    <div><dt>Maksymalne:</dt><dd>{telemetry.hr.max} bpm</dd></div>
                    <div><dt>Minimalne:</dt><dd>{telemetry.hr.min} bpm</dd></div>
                    <div><dt>Próbek:</dt><dd>{telemetry.hr.count.toLocaleString('pl-PL')}</dd></div>
                  </dl>
                ) : (
                  <p className="gpx-empty-note">Brak danych tętna (gpxtpx:hr / heartrate).</p>
                )}
              </div>

              <div className="gpx-metric-box">
                <div className="gpx-metric-head">
                  <Zap size={15} />
                  <span>Moc i kadencja</span>
                </div>
                {telemetry.power || telemetry.cad ? (
                  <dl className="gpx-dl">
                    {telemetry.power && (
                      <>
                        <div><dt>Śr. moc:</dt><dd>{telemetry.power.avg} W</dd></div>
                        <div><dt>Maks. moc:</dt><dd>{telemetry.power.max} W</dd></div>
                        {telemetry.power.workKj > 0 && (
                          <div><dt>Praca:</dt><dd>{telemetry.power.workKj} kJ</dd></div>
                        )}
                      </>
                    )}
                    {telemetry.cad && (
                      <>
                        <div><dt>Śr. kadencja:</dt><dd>{telemetry.cad.avg} rpm</dd></div>
                        <div><dt>Maks. kadencja:</dt><dd>{telemetry.cad.max} rpm</dd></div>
                      </>
                    )}
                  </dl>
                ) : (
                  <p className="gpx-empty-note">Brak danych mocy (watts) i kadencji (cad).</p>
                )}
              </div>

              <div className="gpx-metric-box">
                <div className="gpx-metric-head">
                  <Thermometer size={15} />
                  <span>Temperatura i energia</span>
                </div>
                {telemetry.temp || telemetry.calories !== undefined ? (
                  <dl className="gpx-dl">
                    {telemetry.temp && (
                      <>
                        <div><dt>Śr. temp.:</dt><dd>{telemetry.temp.avg} °C</dd></div>
                        <div><dt>Zakres:</dt><dd>{telemetry.temp.min} – {telemetry.temp.max} °C</dd></div>
                      </>
                    )}
                    {telemetry.calories !== undefined && (
                      <div>
                        <dt><Flame size={12} style={{ verticalAlign: '-2px' }} /> Kalorie:</dt>
                        <dd>{telemetry.calories} kcal</dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <p className="gpx-empty-note">Brak danych temperatury (atemp) i kalorii.</p>
                )}
              </div>

              <div className="gpx-metric-box">
                <div className="gpx-metric-head">
                  <Radio size={15} />
                  <span>Sygnał i precyzja GPS</span>
                </div>
                {telemetry.gpsQuality ? (
                  <dl className="gpx-dl">
                    {telemetry.gpsQuality.avgSat !== undefined && (
                      <div>
                        <dt>Satelity (śr. / min):</dt>
                        <dd>{telemetry.gpsQuality.avgSat} / {telemetry.gpsQuality.minSat}</dd>
                      </div>
                    )}
                    {telemetry.gpsQuality.avgHdop !== undefined && (
                      <div><dt>Śr. HDOP:</dt><dd>{telemetry.gpsQuality.avgHdop}</dd></div>
                    )}
                    {telemetry.gpsQuality.fixTypes.length > 0 && (
                      <div><dt>Typ fix:</dt><dd>{telemetry.gpsQuality.fixTypes.join(', ')}</dd></div>
                    )}
                  </dl>
                ) : (
                  <p className="gpx-empty-note">Brak pól sat / hdop / fix w punktach GPS.</p>
                )}
              </div>
            </div>
          )}

          {activeTab === 'analytics' && (
            <div className="analytics-layout">
              <div className="analytics-zones-row">
                {/* Heart Rate Zones */}
                <div className="gpx-metric-box">
                  <div className="gpx-metric-head-row">
                    <div className="gpx-metric-head">
                      <HeartPulse size={15} />
                      <span>Strefy tętna (Z1–Z5)</span>
                    </div>
                    {telemetry.hasHeartRate && (
                      <label className="threshold-input">
                        <span>HRmax</span>
                        <input
                          type="number"
                          min={120}
                          max={230}
                          value={maxHrInput}
                          onChange={(e) => setMaxHrInput(Number(e.target.value) || 185)}
                        />
                      </label>
                    )}
                  </div>

                  {telemetry.hasHeartRate ? (
                    <>
                      <div className="zone-stacked-bar" aria-label="Rozkład stref tętna">
                        {hrZones.map((z) =>
                          z.pct > 0.5 ? (
                            <div
                              key={z.zone}
                              style={{ width: `${z.pct}%`, backgroundColor: z.color }}
                              title={`${z.zone} ${z.label}: ${z.pct}%`}
                            />
                          ) : null
                        )}
                      </div>
                      <div className="zone-list">
                        {hrZones.map((z) => (
                          <div key={z.zone} className="zone-row">
                            <span className="zone-badge" style={{ backgroundColor: z.color }}>
                              {z.zone}
                            </span>
                            <span className="zone-name">
                              {z.label} <small>({z.rangeText})</small>
                            </span>
                            <div className="zone-bar-track">
                              <div
                                className="zone-bar-fill"
                                style={{ width: `${Math.min(100, z.pct)}%`, backgroundColor: z.color }}
                              />
                            </div>
                            <span className="zone-val">
                              {telemetry.hasTimestamps ? formatDurationSeconds(z.seconds) : `${z.pct}%`}
                              {telemetry.hasTimestamps && <small> ({z.pct}%)</small>}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="gpx-empty-note">Brak danych tętna w pliku GPX do wyznaczenia stref.</p>
                  )}
                </div>

                {/* Power Zones */}
                <div className="gpx-metric-box">
                  <div className="gpx-metric-head-row">
                    <div className="gpx-metric-head">
                      <Zap size={15} />
                      <span>Strefy mocy (Z1–Z6)</span>
                    </div>
                    {telemetry.hasPower && (
                      <label className="threshold-input">
                        <span>FTP (W)</span>
                        <input
                          type="number"
                          min={80}
                          max={700}
                          value={ftpInput}
                          onChange={(e) => setFtpInput(Number(e.target.value) || 220)}
                        />
                      </label>
                    )}
                  </div>

                  {telemetry.hasPower ? (
                    <>
                      {(mmpResult.normalizedPower !== undefined || intensityFactor !== undefined) && (
                        <div className="power-kpi-strip">
                          {mmpResult.normalizedPower !== undefined && (
                            <span>
                              NP: <strong>{mmpResult.normalizedPower} W</strong>
                            </span>
                          )}
                          {intensityFactor !== undefined && (
                            <span>
                              IF: <strong>{intensityFactor}</strong>
                            </span>
                          )}
                          {tss !== undefined && (
                            <span>
                              TSS: <strong>{tss}</strong>
                            </span>
                          )}
                        </div>
                      )}
                      <div className="zone-stacked-bar" aria-label="Rozkład stref mocy">
                        {powerZones.map((z) =>
                          z.pct > 0.5 ? (
                            <div
                              key={z.zone}
                              style={{ width: `${z.pct}%`, backgroundColor: z.color }}
                              title={`${z.zone} ${z.label}: ${z.pct}%`}
                            />
                          ) : null
                        )}
                      </div>
                      <div className="zone-list">
                        {powerZones.map((z) => (
                          <div key={z.zone} className="zone-row">
                            <span className="zone-badge" style={{ backgroundColor: z.color }}>
                              {z.zone}
                            </span>
                            <span className="zone-name">
                              {z.label} <small>({z.rangeText})</small>
                            </span>
                            <div className="zone-bar-track">
                              <div
                                className="zone-bar-fill"
                                style={{ width: `${Math.min(100, z.pct)}%`, backgroundColor: z.color }}
                              />
                            </div>
                            <span className="zone-val">
                              {telemetry.hasTimestamps ? formatDurationSeconds(z.seconds) : `${z.pct}%`}
                              {telemetry.hasTimestamps && <small> ({z.pct}%)</small>}
                            </span>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="gpx-empty-note">Brak danych z miernika mocy (W) w pliku GPX.</p>
                  )}
                </div>
              </div>

              {/* Mean Maximal Power (MMP) Curve */}
              {mmpResult.curve.length > 0 && (
                <div className="gpx-metric-box">
                  <div className="gpx-metric-head">
                    <TrendingUp size={15} />
                    <span>Krzywa mocy maksymalnej (MMP — najlepsze średnie przedziały czasowe)</span>
                  </div>
                  <div className="mmp-bars">
                    {(() => {
                      const maxW = Math.max(1, ...mmpResult.curve.map((c) => c.watts));
                      return mmpResult.curve.map((pt) => {
                        const pctH = Math.max(10, Math.round((pt.watts / maxW) * 100));
                        return (
                          <div key={pt.durationSec} className="mmp-col">
                            <span className="mmp-watts">{pt.watts} W</span>
                            <div className="mmp-track">
                              <div className="mmp-bar" style={{ height: `${pctH}%` }} />
                            </div>
                            <span className="mmp-label">{pt.label}</span>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              )}

              {/* Climb VAM Table */}
              <div className="gpx-metric-box">
                <div className="gpx-metric-head">
                  <TrendingUp size={15} />
                  <span>Prędkość wznoszenia (VAM) na wykrytych podjazdach ({climbsWithMetrics.length})</span>
                </div>
                {climbsWithMetrics.length === 0 ? (
                  <p className="gpx-empty-note">Nie wykryto wyraźnych podjazdów na tej trasie.</p>
                ) : (
                  <div className="gpx-table-wrap">
                    <table className="gpx-table">
                      <thead>
                        <tr>
                          <th>Podjazd</th>
                          <th>Zakres km</th>
                          <th>Długość / +m</th>
                          <th>Śr. nachylenie</th>
                          <th>Czas</th>
                          <th>VAM</th>
                          <th>Prędkość / Moc / HR</th>
                        </tr>
                      </thead>
                      <tbody>
                        {climbsWithMetrics.map((c) => (
                          <tr
                            key={c.id}
                            className={onSelectRange ? 'gpx-wpt-clickable' : undefined}
                            onClick={() => onSelectRange?.({ startKm: c.startKm, endKm: c.endKm })}
                            title="Kliknij, aby zaznaczyć podjazd na wykresie i mapie"
                          >
                            <td><strong>{c.name}</strong> <small>({c.category})</small></td>
                            <td>{c.startKm.toFixed(1)}–{c.endKm.toFixed(1)} km</td>
                            <td>{c.lengthKm.toFixed(1)} km • +{c.elevGainM} m</td>
                            <td>{c.avgGradePct}% (maks. {c.maxGradePct}%)</td>
                            <td>{c.durationSec ? formatDurationSeconds(c.durationSec) : '—'}</td>
                            <td>
                              {c.vamMh ? (
                                <strong className="vam-highlight">{c.vamMh} m/h</strong>
                              ) : (
                                '—'
                              )}
                            </td>
                            <td>
                              {[
                                c.avgSpeedKmh ? `${c.avgSpeedKmh.toFixed(1)} km/h` : null,
                                c.avgPower ? `${c.avgPower} W` : null,
                                c.avgHr ? `${c.avgHr} bpm` : null,
                              ]
                                .filter(Boolean)
                                .join(' • ') || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'splits' && (
            <div className="splits-panel">
              <div className="splits-toolbar">
                <span className="splits-hint">Kliknij dowolny split, aby podświetlić go na profilu i mapie</span>
                <div className="segmented-pills" role="group" aria-label="Podział splitów">
                  <button
                    type="button"
                    className={splitMode === '5km' ? 'active' : ''}
                    onClick={() => setSplitMode('5km')}
                  >
                    Co 5 km
                  </button>
                  <button
                    type="button"
                    className={splitMode === '10km' ? 'active' : ''}
                    onClick={() => setSplitMode('10km')}
                  >
                    Co 10 km
                  </button>
                  <button
                    type="button"
                    className={splitMode === 'poi' ? 'active' : ''}
                    onClick={() => setSplitMode('poi')}
                  >
                    Między POI
                  </button>
                </div>
              </div>

              <div className="gpx-table-wrap">
                <table className="gpx-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Odcinek</th>
                      <th>Dystans</th>
                      <th>Przewyższenie</th>
                      <th>Śr. nachylenie</th>
                      <th>Czas</th>
                      <th>Śr. prędkość</th>
                      <th>VAM</th>
                      <th>Śr. HR / Moc</th>
                    </tr>
                  </thead>
                  <tbody>
                    {splits.map((s) => (
                      <tr
                        key={`${s.index}-${s.startKm}`}
                        className={onSelectRange ? 'gpx-wpt-clickable' : undefined}
                        onClick={() => onSelectRange?.({ startKm: s.startKm, endKm: s.endKm })}
                      >
                        <td><strong>{s.index}</strong></td>
                        <td>{s.label}</td>
                        <td>{s.lengthKm.toFixed(2)} km</td>
                        <td>+{s.gainM} m / -{s.lossM} m</td>
                        <td>{s.avgGradePct > 0 ? `+${s.avgGradePct}` : s.avgGradePct}%</td>
                        <td>{s.durationSec ? formatDurationSeconds(s.durationSec) : '—'}</td>
                        <td>
                          {s.avgMovingSpeedKmh ?? s.avgSpeedKmh
                            ? `${(s.avgMovingSpeedKmh ?? s.avgSpeedKmh)!.toFixed(1)} km/h`
                            : '—'}
                        </td>
                        <td>{s.vamMh ? `${s.vamMh} m/h` : '—'}</td>
                        <td>
                          {[
                            s.avgHr ? `${s.avgHr} bpm` : null,
                            s.avgPower ? `${s.avgPower} W` : null,
                          ]
                            .filter(Boolean)
                            .join(' • ') || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'metadata' && (
            <div className="gpx-meta-layout">
              <div className="gpx-metric-box">
                <div className="gpx-metric-head">
                  <User size={15} />
                  <span>Metadane pliku GPX</span>
                </div>
                <dl className="gpx-dl">
                  <div><dt>Nazwa trasy:</dt><dd>{metadata.trackName || '—'}</dd></div>
                  {metadata.creator && <div><dt>Program / Urządzenie:</dt><dd>{metadata.creator}</dd></div>}
                  {metadata.version && <div><dt>Wersja GPX:</dt><dd>{metadata.version}</dd></div>}
                  {metadata.activityType && <div><dt>Typ aktywności:</dt><dd>{metadata.activityType}</dd></div>}
                  {metadata.source && <div><dt>Źródło (&lt;src&gt;):</dt><dd>{metadata.source}</dd></div>}
                  {metadata.metadataTime && (
                    <div><dt>Data utworzenia:</dt><dd>{formatDateTimePl(metadata.metadataTime)}</dd></div>
                  )}
                  {metadata.author?.name && <div><dt>Autor:</dt><dd>{metadata.author.name}</dd></div>}
                  {metadata.author?.email && <div><dt>E-mail autora:</dt><dd>{metadata.author.email}</dd></div>}
                  {metadata.copyright?.author && (
                    <div>
                      <dt>Prawa autorskie:</dt>
                      <dd>{metadata.copyright.author} {metadata.copyright.year || ''}</dd>
                    </div>
                  )}
                  {metadata.keywords && <div><dt>Słowa kluczowe:</dt><dd>{metadata.keywords}</dd></div>}
                  {metadata.comment && <div><dt>Komentarz (&lt;cmt&gt;):</dt><dd>{metadata.comment}</dd></div>}
                  {metadata.bounds && (
                    <div>
                      <dt>Obszar (bounds):</dt>
                      <dd className="mono-small">
                        {metadata.bounds.minLat.toFixed(4)}..{metadata.bounds.maxLat.toFixed(4)}°N,{' '}
                        {metadata.bounds.minLon.toFixed(4)}..{metadata.bounds.maxLon.toFixed(4)}°E
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Struktura XML:</dt>
                    <dd>
                      {metadata.trackCount} trk • {metadata.segmentCount} seg • {metadata.routePointCount} pkt •{' '}
                      {metadata.waypointCount} wpt
                    </dd>
                  </div>
                </dl>

                {metadata.links.length > 0 && (
                  <div className="gpx-links-list">
                    <strong>Linki w GPX:</strong>
                    {metadata.links.map((l, idx) => (
                      <a key={idx} href={l.href} target="_blank" rel="noreferrer">
                        {l.text || l.href}
                      </a>
                    ))}
                  </div>
                )}
              </div>

              <div className="gpx-metric-box">
                <div className="gpx-metric-head">
                  <FileCode2 size={15} />
                  <span>Rozszerzenia XML (&lt;extensions&gt;)</span>
                </div>
                {metadata.extensionTags.length > 0 ? (
                  <div className="gpx-ext-tags">
                    {metadata.extensionTags.map((tag) => (
                      <code key={tag} className="gpx-tag-pill">
                        {tag}
                      </code>
                    ))}
                  </div>
                ) : (
                  <p className="gpx-empty-note">Brak niestandardowych tagów w &lt;extensions&gt;.</p>
                )}

                {customPropEntries.length > 0 && (
                  <dl className="gpx-dl" style={{ marginTop: 10 }}>
                    {customPropEntries.map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}:</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </div>
          )}

          {activeTab === 'segments' && (
            <div className="gpx-table-wrap">
              <table className="gpx-table">
                <thead>
                  <tr>
                    <th>Segment</th>
                    <th>Zakres km</th>
                    <th>Dystans</th>
                    <th>Przewyższenie</th>
                    <th>Punkty</th>
                    <th>Czas / Prędkość</th>
                  </tr>
                </thead>
                <tbody>
                  {segments.map((seg) => (
                    <tr key={seg.index}>
                      <td><strong>#{seg.index}</strong></td>
                      <td>{seg.startKm.toFixed(1)} – {seg.endKm.toFixed(1)} km</td>
                      <td>{seg.distanceKm.toFixed(2)} km</td>
                      <td>+{seg.elevGainM} m / -{seg.elevLossM} m</td>
                      <td>{seg.pointCount.toLocaleString('pl-PL')}</td>
                      <td>
                        {seg.durationSec
                          ? `${formatDurationSeconds(seg.durationSec)}${
                              seg.avgSpeedKmh ? ` (${seg.avgSpeedKmh.toFixed(1)} km/h)` : ''
                            }`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'waypoints' && (
            gpxWaypoints.length === 0 ? (
              <p className="gpx-empty-note">Plik GPX nie zawiera osobnych punktów &lt;wpt&gt;.</p>
            ) : (
              <div className="gpx-table-wrap">
                <table className="gpx-table">
                  <thead>
                    <tr>
                      <th>Nazwa</th>
                      <th>Typ / Symbol</th>
                      <th>Km trasy</th>
                      <th>Wysokość</th>
                      <th>Opis / Czas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {gpxWaypoints.map((w) => (
                      <tr
                        key={w.id}
                        className={onSelectPoi ? 'gpx-wpt-clickable' : undefined}
                        onClick={() => onSelectPoi?.(w)}
                      >
                        <td><strong>{w.name}</strong></td>
                        <td>{w.typeRaw || w.subType}{w.sym ? ` (${w.sym})` : ''}</td>
                        <td>{w.routeDistKm.toFixed(2)} km</td>
                        <td>{w.ele ?? w.routeEle} m n.p.m.</td>
                        <td>
                          {[w.description, w.cmt, formatDateTimePl(w.time)].filter(Boolean).join(' • ') || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      )}
    </section>
  );
};
