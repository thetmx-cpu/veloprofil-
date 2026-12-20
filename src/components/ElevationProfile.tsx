import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Download, Mountain, RotateCcw, X, ZoomIn } from 'lucide-react';
import { ClimbSegment, PoiCategory, RangeSelection, RoutePoi, TrackPoint } from '../types/gpx';
import { interpolatePointAtKm } from '../utils/gpxParser';
import {
  formatClockTime,
  formatDurationSeconds,
  getGradeColor,
  getGradeLabel,
  POI_CATEGORIES,
} from '../utils/poiStyles';
import { computeRangeAnalytics } from '../utils/telemetryAnalytics';

type OverlayMetric = 'none' | 'speed' | 'hr' | 'power' | 'cad' | 'temp';

interface OverlayMeta {
  key: Exclude<OverlayMetric, 'none'>;
  label: string;
  unit: string;
  color: string;
  getValue: (p: TrackPoint) => number | undefined;
  formatTick: (v: number) => string;
}

const OVERLAY_METRICS: OverlayMeta[] = [
  {
    key: 'speed',
    label: 'Prędkość',
    unit: 'km/h',
    color: '#0284c7',
    getValue: (p) => p.speedKmh,
    formatTick: (v) => `${Math.round(v)}`,
  },
  {
    key: 'hr',
    label: 'Tętno',
    unit: 'bpm',
    color: '#e11d48',
    getValue: (p) => p.hr,
    formatTick: (v) => `${Math.round(v)}`,
  },
  {
    key: 'power',
    label: 'Moc',
    unit: 'W',
    color: '#7c3aed',
    getValue: (p) => p.power,
    formatTick: (v) => `${Math.round(v)}`,
  },
  {
    key: 'cad',
    label: 'Kadencja',
    unit: 'rpm',
    color: '#0d9488',
    getValue: (p) => p.cad,
    formatTick: (v) => `${Math.round(v)}`,
  },
  {
    key: 'temp',
    label: 'Temp.',
    unit: '°C',
    color: '#ea580c',
    getValue: (p) => p.temp,
    formatTick: (v) => `${v.toFixed(0)}°`,
  },
];

interface ElevationProfileProps {
  points: TrackPoint[];
  pois: RoutePoi[];
  climbs: ClimbSegment[];
  activeCategories: Set<PoiCategory>;
  hoveredKm: number | null;
  onHoverKm: (km: number | null) => void;
  selectedPoiId: string | null;
  onSelectPoi: (poi: RoutePoi) => void;
  selectedRange: RangeSelection | null;
  onSelectRange: (range: RangeSelection | null) => void;
  routeName: string;
}

interface PlacedLabel {
  poi: RoutePoi;
  x: number;
  yCurve: number;
  tier: number;
  boxWidth: number;
  boxX: number;
  boxY: number;
}

export const ElevationProfile: React.FC<ElevationProfileProps> = ({
  points,
  pois,
  climbs,
  activeCategories,
  hoveredKm,
  onHoverKm,
  selectedPoiId,
  onSelectPoi,
  selectedRange,
  onSelectRange,
  routeName,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(960);
  const [colorBySlope, setColorBySlope] = useState(true);
  const [overlayMetric, setOverlayMetric] = useState<OverlayMetric>('none');
  const [dragStartKm, setDragStartKm] = useState<number | null>(null);
  const [dragCurrentKm, setDragCurrentKm] = useState<number | null>(null);

  const availableOverlays = useMemo(() => {
    return OVERLAY_METRICS.filter((meta) => points.some((p) => meta.getValue(p) !== undefined));
  }, [points]);

  useEffect(() => {
    if (overlayMetric !== 'none' && !availableOverlays.some((m) => m.key === overlayMetric)) {
      setOverlayMetric('none');
    }
  }, [availableOverlays, overlayMetric]);

  const activeOverlayMeta = useMemo(
    () => availableOverlays.find((m) => m.key === overlayMetric) ?? null,
    [availableOverlays, overlayMetric]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 200) {
          setWidth(Math.round(entry.contentRect.width));
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const height = 380;
  const padLeft = 54;
  const padRight = activeOverlayMeta ? 54 : 24;
  const padTop = 94; // Generous headroom for staggered POI labels
  const padBottom = 38;
  const plotW = Math.max(100, width - padLeft - padRight);
  const plotH = height - padTop - padBottom;

  const totalKm = points.length > 0 ? points[points.length - 1].distKm : 1;

  // Determine domain (either zoomed to selectedRange or full route)
  const [zoomRange, setZoomRange] = useState<RangeSelection | null>(null);

  useEffect(() => {
    // Reset zoom when route points change
    setZoomRange(null);
  }, [points]);

  const domainStartKm = zoomRange ? zoomRange.startKm : 0;
  const domainEndKm = zoomRange ? zoomRange.endKm : totalKm;
  const domainSpanKm = Math.max(0.1, domainEndKm - domainStartKm);

  const visiblePoints = useMemo(() => {
    if (!zoomRange) return points;
    return points.filter((p) => p.distKm >= domainStartKm - 0.1 && p.distKm <= domainEndKm + 0.1);
  }, [points, zoomRange, domainStartKm, domainEndKm]);

  const { minEle, maxEle, eleTicks, kmTicks } = useMemo(() => {
    const src = visiblePoints.length > 1 ? visiblePoints : points;
    let min = Infinity;
    let max = -Infinity;
    for (const p of src) {
      if (p.ele < min) min = p.ele;
      if (p.ele > max) max = p.ele;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      min = 0;
      max = 500;
    }
    const span = Math.max(40, max - min);
    const paddedMin = Math.floor((min - span * 0.08) / 20) * 20;
    const paddedMax = Math.ceil((max + span * 0.14) / 20) * 20;

    // Nice Y ticks
    const targetTicks = 5;
    const rawStep = (paddedMax - paddedMin) / targetTicks;
    const niceSteps = [10, 20, 25, 50, 100, 200, 250, 500];
    const step = niceSteps.find((s) => s >= rawStep) || Math.ceil(rawStep / 100) * 100;
    const firstTick = Math.ceil(paddedMin / step) * step;
    const yTicks: number[] = [];
    for (let t = firstTick; t <= paddedMax; t += step) {
      yTicks.push(t);
    }

    // Nice X ticks
    const targetXTicks = Math.max(4, Math.min(10, Math.floor(plotW / 95)));
    const rawXStep = domainSpanKm / targetXTicks;
    const niceXSteps = [0.5, 1, 2, 5, 10, 15, 20, 25, 50, 100];
    const xStep = niceXSteps.find((s) => s >= rawXStep) || Math.ceil(rawXStep / 50) * 50;
    const firstX = Math.ceil(domainStartKm / xStep) * xStep;
    const xTicks: number[] = [];
    for (let x = firstX; x <= domainEndKm + 1e-6; x += xStep) {
      xTicks.push(Math.round(x * 100) / 100);
    }

    return {
      minEle: paddedMin,
      maxEle: Math.max(paddedMin + 40, paddedMax),
      eleTicks: yTicks,
      kmTicks: xTicks,
    };
  }, [visiblePoints, points, plotW, domainStartKm, domainEndKm, domainSpanKm]);

  const xScale = (km: number) => padLeft + ((km - domainStartKm) / domainSpanKm) * plotW;
  const yScale = (ele: number) =>
    padTop + plotH - ((ele - minEle) / Math.max(1, maxEle - minEle)) * plotH;

  // Downsample polyline for crisp & fast SVG rendering (~260 segments max)
  const renderPoints = useMemo(() => {
    const src = visiblePoints.length > 1 ? visiblePoints : points;
    const maxPts = 280;
    if (src.length <= maxPts) return src;
    const step = (src.length - 1) / (maxPts - 1);
    const out: TrackPoint[] = [];
    for (let i = 0; i < maxPts; i++) {
      out.push(src[Math.round(i * step)]);
    }
    return out;
  }, [visiblePoints, points]);

  const areaPath = useMemo(() => {
    if (renderPoints.length < 2) return '';
    const bottomY = padTop + plotH;
    const firstX = xScale(renderPoints[0].distKm);
    const lastX = xScale(renderPoints[renderPoints.length - 1].distKm);
    const lineCoords = renderPoints
      .map((p) => `${xScale(p.distKm).toFixed(1)},${yScale(p.ele).toFixed(1)}`)
      .join(' L ');
    return `M ${firstX.toFixed(1)},${bottomY.toFixed(1)} L ${lineCoords} L ${lastX.toFixed(1)},${bottomY.toFixed(1)} Z`;
  }, [renderPoints, minEle, maxEle, plotW, domainStartKm, domainSpanKm]);

  const fullLinePath = useMemo(() => {
    if (renderPoints.length < 2) return '';
    return (
      'M ' +
      renderPoints.map((p) => `${xScale(p.distKm).toFixed(1)},${yScale(p.ele).toFixed(1)}`).join(' L ')
    );
  }, [renderPoints, minEle, maxEle, plotW, domainStartKm, domainSpanKm]);

  // Secondary Telemetry Overlay scale & path
  const overlayStats = useMemo(() => {
    if (!activeOverlayMeta) return null;
    const src = visiblePoints.length > 1 ? visiblePoints : points;
    let minVal = Infinity;
    let maxVal = -Infinity;
    let sum = 0;
    let count = 0;
    for (const p of src) {
      const v = activeOverlayMeta.getValue(p);
      if (v === undefined) continue;
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
      sum += v;
      count++;
    }
    if (count === 0 || !Number.isFinite(minVal) || !Number.isFinite(maxVal)) return null;

    const rawSpan = Math.max(5, maxVal - minVal);
    const padMin =
      activeOverlayMeta.key === 'temp'
        ? Math.floor(minVal - rawSpan * 0.15)
        : Math.max(0, Math.floor(minVal - rawSpan * 0.12));
    const padMax = Math.ceil(maxVal + rawSpan * 0.15);
    const span = Math.max(4, padMax - padMin);

    const ticks: number[] = [];
    const tickCount = 4;
    for (let i = 0; i <= tickCount; i++) {
      ticks.push(padMin + (span * i) / tickCount);
    }

    const yOverlay = (v: number) => padTop + plotH - ((v - padMin) / span) * plotH;

    // Build segmented SVG path so gaps in sensor data don't draw misleading bridges
    const segments: string[] = [];
    let currentSegment: string[] = [];
    for (const p of renderPoints) {
      const v = activeOverlayMeta.getValue(p);
      if (v === undefined) {
        if (currentSegment.length >= 2) segments.push('M ' + currentSegment.join(' L '));
        currentSegment = [];
      } else {
        currentSegment.push(`${xScale(p.distKm).toFixed(1)},${yOverlay(v).toFixed(1)}`);
      }
    }
    if (currentSegment.length >= 2) segments.push('M ' + currentSegment.join(' L '));

    return {
      minVal: padMin,
      maxVal: padMax,
      avgVal: Math.round((sum / count) * 10) / 10,
      peakVal: Math.round(maxVal * 10) / 10,
      ticks,
      pathD: segments.join(' '),
      yScaleVal: yOverlay,
    };
  }, [activeOverlayMeta, visiblePoints, points, renderPoints, plotW, plotH, domainStartKm, domainSpanKm]);

  // Smart staggered label placement for POIs along the elevation curve
  const { placedLabels, dotOnlyPois } = useMemo(() => {
    const filtered = pois
      .filter(
        (p) =>
          activeCategories.has(p.category) &&
          p.routeDistKm >= domainStartKm &&
          p.routeDistKm <= domainEndKm
      )
      .slice()
      .sort((a, b) => {
        if (a.id === selectedPoiId) return -1;
        if (b.id === selectedPoiId) return 1;
        return b.priority - a.priority;
      });

    const tiersY = [10, 36, 62];
    const occupied: { start: number; end: number }[][] = [[], [], []];
    const placed: PlacedLabel[] = [];
    const dotsOnly: { poi: RoutePoi; x: number; yCurve: number }[] = [];

    for (const poi of filtered) {
      const x = xScale(poi.routeDistKm);
      const yCurve = yScale(poi.routeEle);
      const labelText = poi.name.length > 22 ? poi.name.slice(0, 21) + '…' : poi.name;
      const boxWidth = Math.max(46, Math.min(168, Math.round(labelText.length * 6.0 + 24)));
      let boxX = x - boxWidth / 2;
      boxX = Math.max(padLeft, Math.min(padLeft + plotW - boxWidth, boxX));

      let chosenTier = -1;
      for (let t = 0; t < tiersY.length; t++) {
        const overlaps = occupied[t].some(
          (range) => !(boxX + boxWidth + 6 < range.start || boxX - 6 > range.end)
        );
        if (!overlaps) {
          chosenTier = t;
          occupied[t].push({ start: boxX, end: boxX + boxWidth });
          break;
        }
      }

      if (chosenTier !== -1) {
        placed.push({
          poi,
          x,
          yCurve,
          tier: chosenTier,
          boxWidth,
          boxX,
          boxY: tiersY[chosenTier],
        });
      } else {
        dotsOnly.push({ poi, x, yCurve });
      }
    }

    return { placedLabels: placed, dotOnlyPois: dotsOnly };
  }, [pois, activeCategories, selectedPoiId, domainStartKm, domainEndKm, plotW, minEle, maxEle]);

  const hoveredPoint = useMemo(() => {
    if (hoveredKm === null) return null;
    return interpolatePointAtKm(points, hoveredKm);
  }, [points, hoveredKm]);

  // Selection summary stats
  const activeSelection = useMemo(() => {
    if (dragStartKm !== null && dragCurrentKm !== null && Math.abs(dragCurrentKm - dragStartKm) > 0.15) {
      return {
        startKm: Math.min(dragStartKm, dragCurrentKm),
        endKm: Math.max(dragStartKm, dragCurrentKm),
      };
    }
    return selectedRange;
  }, [dragStartKm, dragCurrentKm, selectedRange]);

  const selectionStats = useMemo(() => {
    if (!activeSelection) return null;
    return computeRangeAnalytics(points, activeSelection.startKm, activeSelection.endKm);
  }, [activeSelection, points]);

  const clientXToKm = (clientX: number): number => {
    const svg = svgRef.current;
    if (!svg) return 0;
    const rect = svg.getBoundingClientRect();
    const relX = clientX - rect.left;
    const ratio = Math.max(0, Math.min(1, (relX - padLeft) / plotW));
    return domainStartKm + ratio * domainSpanKm;
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const km = clientXToKm(e.clientX);
    onHoverKm(km);
    if (dragStartKm !== null) {
      setDragCurrentKm(km);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-poi-clickable="true"]')) return;
    const km = clientXToKm(e.clientX);
    setDragStartKm(km);
    setDragCurrentKm(km);
  };

  const handlePointerUp = () => {
    if (dragStartKm !== null && dragCurrentKm !== null) {
      const diff = Math.abs(dragCurrentKm - dragStartKm);
      if (diff >= 0.25) {
        onSelectRange({
          startKm: Math.round(Math.min(dragStartKm, dragCurrentKm) * 100) / 100,
          endKm: Math.round(Math.max(dragStartKm, dragCurrentKm) * 100) / 100,
        });
      } else if (selectedRange) {
        onSelectRange(null);
      }
    }
    setDragStartKm(null);
    setDragCurrentKm(null);
  };

  const handleExportPng = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');

    // Add solid light background for exported PNG
    const bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bgRect.setAttribute('width', String(width));
    bgRect.setAttribute('height', String(height));
    bgRect.setAttribute('fill', '#ffffff');
    clone.insertBefore(bgRect, clone.firstChild);

    const svgData = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(scale, scale);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0);
        const pngUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = `${routeName.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}-przekroj.png`;
        link.href = pngUrl;
        link.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  return (
    <section className="card profile-card">
      <div className="profile-header">
        <div className="profile-title-group">
          <div className="profile-title-row">
            <Mountain size={18} className="accent-icon" />
            <h2>Przekrój wysokościowy trasy</h2>
          </div>
          <p className="profile-hint">
            Najedź na wykres, aby śledzić pozycję na mapie. Przeciągnij myszką, aby zbadać wybrany podjazd lub odcinek.
          </p>
        </div>

        <div className="profile-actions">
          {availableOverlays.length > 0 && (
            <div className="segmented-pills" role="group" aria-label="Nakładka telemetrii">
              <span className="overlay-pills-label">
                <Activity size={13} />
              </span>
              <button
                type="button"
                className={overlayMetric === 'none' ? 'active' : ''}
                onClick={() => setOverlayMetric('none')}
                title="Ukryj drugą linię telemetrii"
              >
                Brak
              </button>
              {availableOverlays.map((meta) => (
                <button
                  key={meta.key}
                  type="button"
                  className={overlayMetric === meta.key ? 'active' : ''}
                  style={
                    overlayMetric === meta.key
                      ? { color: meta.color, borderColor: meta.color }
                      : undefined
                  }
                  onClick={() => setOverlayMetric((cur) => (cur === meta.key ? 'none' : meta.key))}
                  title={`Nałóż wykres: ${meta.label} (${meta.unit})`}
                >
                  {meta.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            className={`chip-btn ${colorBySlope ? 'active' : ''}`}
            onClick={() => setColorBySlope((v) => !v)}
            title="Koloruj linię profilu według nachylenia (%)"
          >
            Kolor nachylenia
          </button>

          {activeSelection && !zoomRange && (
            <button
              type="button"
              className="chip-btn primary-soft"
              onClick={() => setZoomRange(activeSelection)}
              title="Przybliż wykres do zaznaczonego odcinka"
            >
              <ZoomIn size={14} />
              Przybliż odcinek
            </button>
          )}

          {(zoomRange || selectedRange) && (
            <button
              type="button"
              className="chip-btn"
              onClick={() => {
                setZoomRange(null);
                onSelectRange(null);
              }}
            >
              <RotateCcw size={14} />
              Cała trasa
            </button>
          )}

          <button
            type="button"
            className="chip-btn"
            onClick={handleExportPng}
            title="Pobierz wykres profilu jako obraz PNG"
          >
            <Download size={14} />
            PNG
          </button>
        </div>
      </div>

      {/* Slope Legend & Selection Summary */}
      <div className="profile-subbar">
        {colorBySlope ? (
          <div className="slope-legend">
            <span className="legend-title">Nachylenie:</span>
            <span className="legend-item">
              <i style={{ background: '#3b82f6' }} /> &lt;-2% zjazd
            </span>
            <span className="legend-item">
              <i style={{ background: '#10b981' }} /> -2..2% płasko
            </span>
            <span className="legend-item">
              <i style={{ background: '#84cc16' }} /> 2..5%
            </span>
            <span className="legend-item">
              <i style={{ background: '#f59e0b' }} /> 5..8%
            </span>
            <span className="legend-item">
              <i style={{ background: '#ea580c' }} /> 8..12%
            </span>
            <span className="legend-item">
              <i style={{ background: '#b91c1c' }} /> &gt;12%
            </span>
          </div>
        ) : (
          <div className="slope-legend">
            <span className="legend-title">Tryb klasyczny (jednolity przekrój wysokości)</span>
          </div>
        )}

        {activeOverlayMeta && overlayStats && (
          <div className="overlay-legend-pill" style={{ borderColor: `${activeOverlayMeta.color}55`, color: activeOverlayMeta.color }}>
            <i style={{ background: activeOverlayMeta.color }} />
            <span>
              {activeOverlayMeta.label}: śr. {overlayStats.avgVal} {activeOverlayMeta.unit} • maks. {overlayStats.peakVal} {activeOverlayMeta.unit}
            </span>
          </div>
        )}
      </div>

      {selectionStats && activeSelection && (
        <div className="range-summary-card" role="region" aria-label="Podsumowanie zaznaczonego odcinka">
          <div className="range-summary-head">
            <div className="range-summary-title">
              <strong>
                Odcinek {activeSelection.startKm.toFixed(1)} – {activeSelection.endKm.toFixed(1)} km
              </strong>
              <span>({selectionStats.lengthKm.toFixed(2)} km)</span>
            </div>
            <div className="range-summary-actions">
              {!zoomRange && dragStartKm === null && (
                <button
                  type="button"
                  className="chip-btn primary-soft"
                  onClick={() => setZoomRange(activeSelection)}
                >
                  <ZoomIn size={13} />
                  Przybliż
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setZoomRange(null);
                  onSelectRange(null);
                }}
                title="Wyczyść zaznaczenie"
                aria-label="Wyczyść zaznaczenie"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="range-summary-grid">
            <div>
              <span>Przewyższenie</span>
              <strong>+{selectionStats.gainM} m / -{selectionStats.lossM} m</strong>
            </div>
            <div>
              <span>Nachylenie</span>
              <strong>
                śr. {selectionStats.avgGradePct > 0 ? `+${selectionStats.avgGradePct}` : selectionStats.avgGradePct}% • maks. {selectionStats.maxGradePct}%
              </strong>
            </div>
            <div>
              <span>Wysokość</span>
              <strong>{selectionStats.minEleM}–{selectionStats.maxEleM} m n.p.m.</strong>
            </div>
            {selectionStats.durationSec !== undefined && (
              <div>
                <span>Czas przejazdu</span>
                <strong>{formatDurationSeconds(selectionStats.durationSec)}</strong>
              </div>
            )}
            {selectionStats.avgSpeedKmh !== undefined && (
              <div>
                <span>Śr. prędkość</span>
                <strong>{(selectionStats.avgMovingSpeedKmh ?? selectionStats.avgSpeedKmh).toFixed(1)} km/h</strong>
              </div>
            )}
            {selectionStats.vamMh !== undefined && (
              <div>
                <span>VAM (wznoszenie)</span>
                <strong>{selectionStats.vamMh} m/h</strong>
              </div>
            )}
            {selectionStats.avgHr !== undefined && (
              <div>
                <span>Tętno (śr. / maks.)</span>
                <strong>{selectionStats.avgHr} / {selectionStats.maxHr ?? selectionStats.avgHr} bpm</strong>
              </div>
            )}
            {selectionStats.avgPower !== undefined && (
              <div>
                <span>Moc (śr. / maks.)</span>
                <strong>{selectionStats.avgPower} / {selectionStats.maxPower ?? selectionStats.avgPower} W</strong>
              </div>
            )}
            {selectionStats.avgCad !== undefined && (
              <div>
                <span>Śr. kadencja</span>
                <strong>{selectionStats.avgCad} rpm</strong>
              </div>
            )}
            {selectionStats.avgTemp !== undefined && (
              <div>
                <span>Śr. temperatura</span>
                <strong>{selectionStats.avgTemp} °C</strong>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="profile-canvas-wrap" ref={containerRef}>
        <svg
          ref={svgRef}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="elevation-svg"
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            onHoverKm(null);
            if (dragStartKm !== null) {
              setDragStartKm(null);
              setDragCurrentKm(null);
            }
          }}
        >
          <defs>
            <linearGradient id="eleAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f766e" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#0f766e" stopOpacity="0.03" />
            </linearGradient>
          </defs>

          {/* Horizontal Elevation Grid */}
          {eleTicks.map((ele) => {
            const y = yScale(ele);
            if (y < padTop - 4 || y > padTop + plotH + 2) return null;
            return (
              <g key={`y-${ele}`}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + plotW}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray="3 4"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={11}
                  fontFamily="JetBrains Mono, monospace"
                  fill="#64748b"
                >
                  {ele}m
                </text>
              </g>
            );
          })}

          {/* Vertical Distance Grid */}
          {kmTicks.map((km) => {
            const x = xScale(km);
            return (
              <g key={`x-${km}`}>
                <line
                  x1={x}
                  y1={padTop}
                  x2={x}
                  y2={padTop + plotH}
                  stroke="#f1f5f9"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={padTop + plotH + 18}
                  textAnchor="middle"
                  fontSize={11}
                  fontFamily="JetBrains Mono, monospace"
                  fill="#64748b"
                >
                  {km} km
                </text>
              </g>
            );
          })}

          {/* Subtle Climb Highlights */}
          {climbs.map((c) => {
            if (c.endKm < domainStartKm || c.startKm > domainEndKm) return null;
            const x1 = Math.max(padLeft, xScale(c.startKm));
            const x2 = Math.min(padLeft + plotW, xScale(c.endKm));
            if (x2 - x1 < 4) return null;
            return (
              <rect
                key={c.id}
                x={x1}
                y={padTop}
                width={x2 - x1}
                height={plotH}
                fill="rgba(245, 158, 11, 0.06)"
              />
            );
          })}

          {/* Selected Range Highlight */}
          {activeSelection && (
            <rect
              x={Math.max(padLeft, xScale(activeSelection.startKm))}
              y={padTop}
              width={Math.max(
                2,
                Math.min(padLeft + plotW, xScale(activeSelection.endKm)) -
                  Math.max(padLeft, xScale(activeSelection.startKm))
              )}
              height={plotH}
              fill="rgba(14, 165, 233, 0.14)"
              stroke="#0284c7"
              strokeWidth={1}
              strokeDasharray="4 3"
            />
          )}

          {/* Area under elevation curve */}
          {areaPath && <path d={areaPath} fill="url(#eleAreaGrad)" />}

          {/* Elevation Curve (slope-colored segments or solid) */}
          {colorBySlope && renderPoints.length > 1 ? (
            <g>
              {renderPoints.slice(0, -1).map((p, i) => {
                const next = renderPoints[i + 1];
                const avgGrade = (p.gradePct + next.gradePct) / 2;
                return (
                  <line
                    key={i}
                    x1={xScale(p.distKm)}
                    y1={yScale(p.ele)}
                    x2={xScale(next.distKm)}
                    y2={yScale(next.ele)}
                    stroke={getGradeColor(avgGrade)}
                    strokeWidth={3}
                    strokeLinecap="round"
                  />
                );
              })}
            </g>
          ) : (
            fullLinePath && (
              <path
                d={fullLinePath}
                fill="none"
                stroke="#0f766e"
                strokeWidth={3}
                strokeLinejoin="round"
              />
            )
          )}

          {/* Axis baseline */}
          <line
            x1={padLeft}
            y1={padTop + plotH}
            x2={padLeft + plotW}
            y2={padTop + plotH}
            stroke="#cbd5e1"
            strokeWidth={1.2}
          />

          {/* Secondary Telemetry Overlay Curve & Right Axis */}
          {activeOverlayMeta && overlayStats && overlayStats.pathD && (
            <g pointerEvents="none">
              <path
                d={overlayStats.pathD}
                fill="none"
                stroke={activeOverlayMeta.color}
                strokeWidth={2}
                strokeOpacity={0.88}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <line
                x1={padLeft + plotW}
                y1={padTop}
                x2={padLeft + plotW}
                y2={padTop + plotH}
                stroke={activeOverlayMeta.color}
                strokeOpacity={0.4}
                strokeWidth={1}
              />
              <text
                x={padLeft + plotW + 8}
                y={padTop - 8}
                fontSize={10}
                fontWeight={700}
                fontFamily="JetBrains Mono, monospace"
                fill={activeOverlayMeta.color}
              >
                {activeOverlayMeta.unit}
              </text>
              {overlayStats.ticks.map((tick, idx) => {
                const y = overlayStats.yScaleVal(tick);
                return (
                  <g key={`ov-${idx}`}>
                    <line
                      x1={padLeft + plotW}
                      y1={y}
                      x2={padLeft + plotW + 4}
                      y2={y}
                      stroke={activeOverlayMeta.color}
                      strokeOpacity={0.65}
                      strokeWidth={1}
                    />
                    <text
                      x={padLeft + plotW + 8}
                      y={y + 3.5}
                      fontSize={10.5}
                      fontFamily="JetBrains Mono, monospace"
                      fill={activeOverlayMeta.color}
                    >
                      {activeOverlayMeta.formatTick(tick)}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Secondary POI dots on curve (when label collided) */}
          {dotOnlyPois.map(({ poi, x, yCurve }) => {
            const cat = POI_CATEGORIES[poi.category];
            const isSelected = poi.id === selectedPoiId;
            return (
              <g
                key={poi.id}
                data-poi-clickable="true"
                className="poi-svg-marker"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPoi(poi);
                }}
              >
                <circle
                  cx={x}
                  cy={yCurve}
                  r={isSelected ? 6 : 4}
                  fill={cat.color}
                  stroke="#ffffff"
                  strokeWidth={1.5}
                />
                <title>{`${poi.name} (${poi.subType}) — ${poi.routeDistKm} km, ${poi.ele ?? poi.routeEle} m n.p.m.`}</title>
              </g>
            );
          })}

          {/* Primary Staggered POI Callout Badges */}
          {placedLabels.map((item) => {
            const { poi, x, yCurve, boxWidth, boxX, boxY } = item;
            const cat = POI_CATEGORIES[poi.category];
            const isSelected = poi.id === selectedPoiId;
            const displayLabel = poi.name.length > 22 ? poi.name.slice(0, 21) + '…' : poi.name;
            const eleText = poi.ele ? `${poi.ele}m` : `${poi.routeEle}m`;

            return (
              <g
                key={poi.id}
                data-poi-clickable="true"
                className="poi-svg-marker"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectPoi(poi);
                }}
              >
                {/* Vertical stem to elevation curve */}
                <line
                  x1={x}
                  y1={boxY + 21}
                  x2={x}
                  y2={yCurve}
                  stroke={cat.color}
                  strokeOpacity={isSelected ? 0.95 : 0.45}
                  strokeWidth={isSelected ? 1.8 : 1.1}
                  strokeDasharray="3 2"
                />
                {/* Dot on the curve */}
                <circle
                  cx={x}
                  cy={yCurve}
                  r={isSelected ? 6.5 : 4.5}
                  fill={cat.color}
                  stroke="#ffffff"
                  strokeWidth={1.8}
                />
                {/* Pill label */}
                <rect
                  x={boxX}
                  y={boxY}
                  width={boxWidth}
                  height={21}
                  rx={6}
                  fill={isSelected ? cat.color : '#ffffff'}
                  stroke={cat.color}
                  strokeWidth={isSelected ? 1.8 : 1.2}
                />
                <text
                  x={boxX + 7}
                  y={boxY + 14}
                  fontSize={10.5}
                  fontWeight={600}
                  fontFamily="Inter, sans-serif"
                  fill={isSelected ? '#ffffff' : '#0f172a'}
                >
                  {`${cat.glyph} ${displayLabel}`}
                </text>
                <title>{`${poi.name} (${poi.subType}) • ${poi.routeDistKm} km • ${eleText} n.p.m.`}</title>
              </g>
            );
          })}

          {/* Hover Crosshair & Tooltip */}
          {hoveredPoint &&
            hoveredPoint.distKm >= domainStartKm &&
            hoveredPoint.distKm <= domainEndKm && (
              <g pointerEvents="none">
                <line
                  x1={xScale(hoveredPoint.distKm)}
                  y1={padTop}
                  x2={xScale(hoveredPoint.distKm)}
                  y2={padTop + plotH}
                  stroke="#0f172a"
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                />
                <circle
                  cx={xScale(hoveredPoint.distKm)}
                  cy={yScale(hoveredPoint.ele)}
                  r={6}
                  fill={getGradeColor(hoveredPoint.gradePct)}
                  stroke="#ffffff"
                  strokeWidth={2.5}
                />
                {activeOverlayMeta &&
                  overlayStats &&
                  (() => {
                    const ovVal = activeOverlayMeta.getValue(hoveredPoint);
                    if (ovVal === undefined) return null;
                    return (
                      <circle
                        cx={xScale(hoveredPoint.distKm)}
                        cy={overlayStats.yScaleVal(ovVal)}
                        r={4.5}
                        fill={activeOverlayMeta.color}
                        stroke="#ffffff"
                        strokeWidth={2}
                      />
                    );
                  })()}
              </g>
            )}
        </svg>

        {/* Floating HTML Tooltip for Hover */}
        {hoveredPoint &&
          hoveredPoint.distKm >= domainStartKm &&
          hoveredPoint.distKm <= domainEndKm && (
            <div
              className="profile-hover-hud"
              style={{
                left: `${Math.min(
                  width - 195,
                  Math.max(12, xScale(hoveredPoint.distKm) + 14)
                )}px`,
                top: `${Math.max(10, Math.min(height - 110, yScale(hoveredPoint.ele) - 20))}px`,
              }}
            >
              <div className="hud-row">
                <span className="hud-km">{hoveredPoint.distKm.toFixed(2)} km</span>
                <span className="hud-ele">{Math.round(hoveredPoint.ele)} m n.p.m.</span>
              </div>
              <div className="hud-grade" style={{ color: getGradeColor(hoveredPoint.gradePct) }}>
                {hoveredPoint.gradePct > 0 ? `+${hoveredPoint.gradePct}` : hoveredPoint.gradePct}%{' '}
                <small>({getGradeLabel(hoveredPoint.gradePct)})</small>
              </div>
              {(hoveredPoint.speedKmh !== undefined ||
                hoveredPoint.hr !== undefined ||
                hoveredPoint.power !== undefined ||
                hoveredPoint.cad !== undefined ||
                hoveredPoint.temp !== undefined) && (
                <div className="hud-telemetry">
                  {hoveredPoint.speedKmh !== undefined && (
                    <span>{hoveredPoint.speedKmh.toFixed(1)} km/h</span>
                  )}
                  {hoveredPoint.hr !== undefined && <span>{hoveredPoint.hr} bpm</span>}
                  {hoveredPoint.power !== undefined && <span>{hoveredPoint.power} W</span>}
                  {hoveredPoint.cad !== undefined && <span>{hoveredPoint.cad} rpm</span>}
                  {hoveredPoint.temp !== undefined && <span>{hoveredPoint.temp.toFixed(1)} °C</span>}
                </div>
              )}
              <div className="hud-rem">
                {hoveredPoint.elapsedSec !== undefined ? (
                  <>
                    Czas: {formatDurationSeconds(hoveredPoint.elapsedSec)}
                    {formatClockTime(hoveredPoint.timeMs) ? ` (${formatClockTime(hoveredPoint.timeMs)})` : ''}
                  </>
                ) : (
                  <>Do mety: {(totalKm - hoveredPoint.distKm).toFixed(1)} km</>
                )}
              </div>
            </div>
          )}
      </div>
    </section>
  );
};
