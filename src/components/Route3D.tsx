import React, { useEffect, useRef, useState } from 'react';
import { Box, Pause, Play, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { PoiCategory, RoutePoi, TrackPoint } from '../types/gpx';
import { interpolatePointAtKm } from '../utils/gpxParser';
import { POI_CATEGORIES } from '../utils/poiStyles';

interface Route3DProps {
  points: TrackPoint[];
  pois: RoutePoi[];
  activeCategories: Set<PoiCategory>;
  hoveredKm: number | null;
  onHoverKm: (km: number | null) => void;
  routeName: string;
}

export const Route3D: React.FC<Route3DProps> = ({
  points,
  pois,
  activeCategories,
  hoveredKm,
  onHoverKm,
  routeName,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const progressRef = useRef(hoveredKm ?? 0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(hoveredKm ?? 0);
  const [zoom, setZoom] = useState(1);
  const [tilt, setTilt] = useState(0.62);
  const [rotation, setRotation] = useState(-0.28);
  const [dragStart, setDragStart] = useState<{ x: number; rotation: number } | null>(null);

  useEffect(() => {
    if (hoveredKm !== null) {
      setProgress(hoveredKm);
      progressRef.current = hoveredKm;
    }
  }, [hoveredKm]);

  useEffect(() => {
    if (!playing) {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      return;
    }
    const total = points.length ? points[points.length - 1].distKm : 0;
    lastFrameRef.current = performance.now();

    const animate = (now: number) => {
      const dt = Math.min((now - lastFrameRef.current) / 1000, 0.1);
      lastFrameRef.current = now;
      const next = progressRef.current + dt * Math.max(total / 55, 0.2);
      const wrapped = next > total ? 0 : next;
      progressRef.current = wrapped;
      setProgress(wrapped);
      onHoverKm(wrapped);
      frameRef.current = requestAnimationFrame(animate);
    };
    frameRef.current = requestAnimationFrame(animate);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [playing, points, onHoverKm]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || points.length < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);

      const centerLon = (points[0].lon + points[points.length - 1].lon) / 2;
      const centerLat = (points[0].lat + points[points.length - 1].lat) / 2;
      const minEle = Math.min(...points.map((p) => p.ele));
      const maxEle = Math.max(...points.map((p) => p.ele));
      const cosLat = Math.cos((centerLat * Math.PI) / 180);

      let xs: number[] = [];
      let ys: number[] = [];
      const projected = points.map((p) => {
        let x = (p.lon - centerLon) * cosLat;
        let y = p.lat - centerLat;
        const rx = x * Math.cos(rotation) - y * Math.sin(rotation);
        const ry = x * Math.sin(rotation) + y * Math.cos(rotation);
        xs.push(rx);
        ys.push(ry);
        return { rx, ry, ele: p.ele };
      });
      const xSpan = Math.max(...xs) - Math.min(...xs);
      const ySpan = Math.max(...ys) - Math.min(...ys);
      const span = Math.max(xSpan, ySpan, 0.001);
      const baseScale = Math.min(rect.width * 0.78, rect.height * 1.12) / span;
      const scale = baseScale * zoom;
      const eleRange = Math.max(maxEle - minEle, 100);
      const eleScale = Math.min(rect.height * 0.00095, 0.7);

      const project = (point: { rx: number; ry: number; ele: number }) => ({
        x: rect.width / 2 + point.rx * scale,
        y: rect.height * 0.68 + point.ry * scale * tilt -
          (point.ele - minEle) * eleScale,
      });

      const sky = ctx.createLinearGradient(0, 0, 0, rect.height);
      sky.addColorStop(0, '#dceaf0');
      sky.addColorStop(0.72, '#eef2ec');
      sky.addColorStop(1, '#d9e3dc');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, rect.width, rect.height);

      // Soft terrain bands beneath the route.
      ctx.save();
      ctx.globalAlpha = 0.52;
      for (let band = 5; band >= 1; band--) {
        ctx.beginPath();
        projected.forEach((point, i) => {
          const offset = band * span * 0.018;
          const p = project({ rx: point.rx, ry: point.ry + offset, ele: point.ele - band * eleRange * 0.035 });
          if (i === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        projected.slice().reverse().forEach((point) => {
          const offset = -band * span * 0.018;
          const p = project({ rx: point.rx, ry: point.ry + offset, ele: point.ele - band * eleRange * 0.035 });
          ctx.lineTo(p.x, p.y);
        });
        ctx.closePath();
        ctx.fillStyle = band === 1 ? '#a9bda7' : band === 2 ? '#91a78f' : band === 3 ? '#7f997d' : '#718a70';
        ctx.fill();
      }
      ctx.restore();

      // Elevation shadow and route casing.
      const routeLine = projected.map(project);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      routeLine.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = 11;
      ctx.stroke();
      ctx.beginPath();
      routeLine.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      ctx.stroke();

      // Highlight traveled segment.
      const traveled = routeLine.filter((_, i) => points[i].distKm <= progress);
      if (traveled.length > 1) {
        ctx.beginPath();
        traveled.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
        ctx.strokeStyle = '#f97316';
        ctx.lineWidth = 5;
        ctx.stroke();
      }

      // POI markers.
      pois.filter((poi) => activeCategories.has(poi.category)).forEach((poi) => {
        const track = interpolatePointAtKm(points, poi.routeDistKm);
        if (!track) return;
        let x = (track.lon - centerLon) * cosLat;
        let y = track.lat - centerLat;
        const rx = x * Math.cos(rotation) - y * Math.sin(rotation);
        const ry = x * Math.sin(rotation) + y * Math.cos(rotation);
        const p = project({ rx, ry, ele: track.ele });
        const cat = POI_CATEGORIES[poi.category];
        ctx.beginPath();
        ctx.arc(p.x, p.y - 8, 5, 0, Math.PI * 2);
        ctx.fillStyle = cat.color;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 3);
        ctx.lineTo(p.x, p.y - 8);
        ctx.strokeStyle = cat.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });

      // Moving rider marker.
      const marker = interpolatePointAtKm(points, progress);
      if (marker) {
        let x = (marker.lon - centerLon) * cosLat;
        let y = marker.lat - centerLat;
        const rx = x * Math.cos(rotation) - y * Math.sin(rotation);
        const ry = x * Math.sin(rotation) + y * Math.cos(rotation);
        const p = project({ rx, ry, ele: marker.ele });
        ctx.beginPath();
        ctx.arc(p.x, p.y - 12, 9, 0, Math.PI * 2);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(p.x, p.y - 12, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#f97316';
        ctx.fill();
      }

      // Minimap-style compass.
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.beginPath();
      ctx.arc(rect.width - 34, 34, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.save();
      ctx.translate(rect.width - 34, 34);
      ctx.rotate(-rotation);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -12);
      ctx.lineTo(5, 8);
      ctx.lineTo(0, 5);
      ctx.lineTo(-5, 8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [points, pois, activeCategories, progress, zoom, tilt, rotation]);

  const total = points.length ? points[points.length - 1].distKm : 0;
  const current = interpolatePointAtKm(points, progress);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragStart({ x: e.clientX, rotation });
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStart) setRotation(dragStart.rotation + (e.clientX - dragStart.x) * 0.008);
  };

  return (
    <section className="card route-3d-card">
      <div className="route-3d-header">
        <div className="route-3d-title">
          <Box size={18} className="accent-icon" />
          <div>
            <h2>Widok 3D trasy</h2>
            <p>{routeName}</p>
          </div>
        </div>
        <div className="route-3d-tools">
          <button type="button" className="icon-btn" onClick={() => setZoom((v) => Math.min(v + 0.15, 2))} title="Powiększ">
            <ZoomIn size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setZoom((v) => Math.max(v - 0.15, 0.55))} title="Pomniejsz">
            <ZoomOut size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => { setRotation(-0.28); setTilt(0.62); setZoom(1); }} title="Resetuj widok">
            <RotateCcw size={16} />
          </button>
        </div>
      </div>

      <div className="route-3d-stage">
        <canvas
          ref={canvasRef}
          className="route-3d-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={() => setDragStart(null)}
          onPointerLeave={() => setDragStart(null)}
        />
        {current && (
          <div className="route-3d-hud">
            <strong>{progress.toFixed(1)} km</strong>
            <span>{Math.round(current.ele)} m n.p.m.</span>
          </div>
        )}
      </div>

      <div className="route-3d-controls">
        <button
          type="button"
          className="route-3d-play"
          onClick={() => setPlaying((v) => !v)}
          aria-label={playing ? 'Zatrzymaj przejazd' : 'Odtwórz przejazd'}
        >
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <input
          type="range"
          min={0}
          max={total}
          step={0.1}
          value={Math.min(progress, total)}
          onChange={(e) => {
            const value = Number(e.target.value);
            setPlaying(false);
            progressRef.current = value;
            setProgress(value);
            onHoverKm(value);
          }}
          aria-label="Pozycja na trasie"
        />
        <label className="tilt-control">
          Nachylenie
          <input
            type="range"
            min={0.35}
            max={1.05}
            step={0.05}
            value={tilt}
            onChange={(e) => setTilt(Number(e.target.value))}
            aria-label="Nachylenie widoku"
          />
        </label>
      </div>
    </section>
  );
};
