import type * as maplibregl from 'maplibre-gl';
import { RoutePoi, TrackPoint } from '../types/gpx';
import { formatDurationSeconds, getGradeColor, POI_CATEGORIES } from './poiStyles';

export interface FlyoverOverlayState {
  routeName: string;
  activePoints: TrackPoint[];
  progressKm: number;
  rawProgressKm: number;
  totalKm: number;
  currentPt: TrackPoint | null;
  activePois: RoutePoi[];
  passingPoi: RoutePoi | null;
  showPoiLabels: boolean;
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

export function drawFlyoverFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  map: maplibregl.Map,
  state: FlyoverOverlayState
): boolean {
  const mapCanvas = map.getCanvas();
  if (!mapCanvas || mapCanvas.width === 0 || mapCanvas.height === 0) return false;

  try {
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(mapCanvas, 0, 0, w, h);
  } catch {
    return false;
  }

  const clientW = Math.max(1, mapCanvas.clientWidth || w);
  const clientH = Math.max(1, mapCanvas.clientHeight || h);
  const sx = w / clientW;
  const sy = h / clientH;
  const uiScale = Math.max(0.85, Math.min(1.25, w / 1100));

  const {
    routeName,
    activePoints,
    rawProgressKm,
    totalKm,
    currentPt,
    activePois,
    passingPoi,
    showPoiLabels,
  } = state;

  // 1. Draw Start / Finish badges on map
  if (activePoints.length >= 2) {
    const endpoints: { pt: TrackPoint; text: string; bg: string }[] = [
      { pt: activePoints[0], text: 'START', bg: '#059669' },
      { pt: activePoints[activePoints.length - 1], text: 'META', bg: '#0f172a' },
    ];
    for (const ep of endpoints) {
      const p = map.project([ep.pt.lon, ep.pt.lat]);
      const px = p.x * sx;
      const py = p.y * sy;
      if (px < -40 || px > w + 40 || py < -40 || py > h + 40) continue;

      ctx.save();
      ctx.font = `800 ${Math.round(10 * uiScale)}px Inter, sans-serif`;
      const tw = ctx.measureText(ep.text).width;
      const bw = tw + 14 * uiScale;
      const bh = 18 * uiScale;
      roundedRect(ctx, px - bw / 2, py - bh - 4, bw, bh, bh / 2);
      ctx.fillStyle = ep.bg;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ep.text, px, py - bh / 2 - 4);
      ctx.restore();
    }
  }

  // 2. Draw POI pins & labels projected onto map
  const nearRadiusKm = Math.max(0.75, Math.min(1.6, totalKm * 0.04));
  for (const poi of activePois) {
    const p = map.project([poi.lon, poi.lat]);
    const px = p.x * sx;
    const py = p.y * sy;
    if (px < -60 || px > w + 60 || py < -60 || py > h + 60) continue;

    const distKm = Math.abs(poi.routeDistKm - rawProgressKm);
    const isPassing = passingPoi?.id === poi.id;
    const isNear = distKm <= nearRadiusKm;
    const cat = POI_CATEGORIES[poi.category];

    ctx.save();
    // Stem + circle
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px, py - 10 * uiScale);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();

    const r = (isPassing ? 12 : isNear ? 10 : 8.5) * uiScale;
    ctx.beginPath();
    ctx.arc(px, py - 10 * uiScale - r, r, 0, Math.PI * 2);
    ctx.fillStyle = cat.color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    if (showPoiLabels || isNear || isPassing) {
      const label = poi.name.length > 26 ? `${poi.name.slice(0, 25)}…` : poi.name;
      ctx.font = `700 ${Math.round(11 * uiScale)}px Inter, sans-serif`;
      const tw = ctx.measureText(label).width;
      const bw = tw + 14 * uiScale;
      const bh = 20 * uiScale;
      const bx = px - bw / 2;
      const by = py - 10 * uiScale - r * 2 - bh - 5;

      roundedRect(ctx, bx, by, bw, bh, 6 * uiScale);
      ctx.fillStyle = isPassing ? cat.color : 'rgba(15, 23, 42, 0.88)';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = isPassing ? '#ffffff' : 'rgba(255,255,255,0.28)';
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, px, by + bh / 2);
    }
    ctx.restore();
  }

  // 3. Draw Rider Marker
  if (currentPt) {
    const rp = map.project([currentPt.lon, currentPt.lat]);
    const rx = rp.x * sx;
    const ry = rp.y * sy;
    ctx.save();
    ctx.beginPath();
    ctx.arc(rx, ry, 16 * uiScale, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(252, 76, 2, 0.34)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(rx, ry, 8.5 * uiScale, 0, Math.PI * 2);
    ctx.fillStyle = '#fc4c02';
    ctx.fill();
    ctx.lineWidth = 3 * uiScale;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();
  }

  // 4. Top-Left Live HUD
  if (currentPt) {
    const pad = 16 * uiScale;
    const hudW = Math.min(w - pad * 2, 390 * uiScale);
    const hasSensors =
      currentPt.speedKmh !== undefined ||
      currentPt.elapsedSec !== undefined ||
      currentPt.hr !== undefined ||
      currentPt.power !== undefined;
    const hudH = (hasSensors ? 94 : 68) * uiScale;

    ctx.save();
    roundedRect(ctx, pad, pad, hudW, hudH, 12 * uiScale);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.stroke();

    // Route title
    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 ${Math.round(10.5 * uiScale)}px Inter, sans-serif`;
    const titleClip = routeName.length > 42 ? `${routeName.slice(0, 41)}…` : routeName;
    ctx.fillText(titleClip.toUpperCase(), pad + 14 * uiScale, pad + 18 * uiScale);

    const pct = totalKm > 0 ? Math.min(100, Math.round((rawProgressKm / totalKm) * 100)) : 0;
    const colY = pad + 42 * uiScale;

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(16 * uiScale)}px JetBrains Mono, monospace`;
    ctx.fillText(`${rawProgressKm.toFixed(1)} / ${totalKm.toFixed(1)} km`, pad + 14 * uiScale, colY);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `600 ${Math.round(12 * uiScale)}px JetBrains Mono, monospace`;
    ctx.fillText(`${Math.round(currentPt.ele)} m`, pad + 218 * uiScale, colY);

    ctx.fillStyle = getGradeColor(currentPt.gradePct);
    ctx.font = `700 ${Math.round(14 * uiScale)}px JetBrains Mono, monospace`;
    const gradeStr = `${currentPt.gradePct > 0 ? '+' : ''}${currentPt.gradePct.toFixed(1)}%`;
    ctx.fillText(gradeStr, pad + 292 * uiScale, colY);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 ${Math.round(10 * uiScale)}px JetBrains Mono, monospace`;
    ctx.fillText(`${pct}% trasy`, pad + 14 * uiScale, colY + 15 * uiScale);

    if (hasSensors) {
      const parts: string[] = [];
      if (currentPt.speedKmh !== undefined) parts.push(`${currentPt.speedKmh.toFixed(1)} km/h`);
      if (currentPt.elapsedSec !== undefined) parts.push(formatDurationSeconds(currentPt.elapsedSec));
      if (currentPt.hr !== undefined) parts.push(`${currentPt.hr} bpm`);
      if (currentPt.power !== undefined) parts.push(`${currentPt.power} W`);
      if (currentPt.cad !== undefined) parts.push(`${currentPt.cad} rpm`);

      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.moveTo(pad + 14 * uiScale, pad + 66 * uiScale);
      ctx.lineTo(pad + hudW - 14 * uiScale, pad + 66 * uiScale);
      ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      ctx.font = `600 ${Math.round(11.5 * uiScale)}px JetBrains Mono, monospace`;
      ctx.fillText(parts.join('  •  '), pad + 14 * uiScale, pad + 83 * uiScale);
    }
    ctx.restore();
  }

  // 5. Top-Right Watermark
  ctx.save();
  const wmText = 'Veloprofil 3D';
  ctx.font = `700 ${Math.round(11 * uiScale)}px Inter, sans-serif`;
  const wmW = ctx.measureText(wmText).width + 20 * uiScale;
  const wmH = 24 * uiScale;
  const wmX = w - wmW - 16 * uiScale;
  const wmY = 16 * uiScale;
  roundedRect(ctx, wmX, wmY, wmW, wmH, 999);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(wmText, wmX + wmW / 2, wmY + wmH / 2);
  ctx.restore();

  // 6. Bottom-Left Passing POI Spotlight
  if (passingPoi) {
    const pad = 16 * uiScale;
    const cardW = Math.min(280 * uiScale, w * 0.45);
    const cardH = 64 * uiScale;
    const cy = h - cardH - pad;
    const cat = POI_CATEGORIES[passingPoi.category];

    ctx.save();
    roundedRect(ctx, pad, cy, cardW, cardH, 10 * uiScale);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.stroke();

    // Accent left stripe
    roundedRect(ctx, pad, cy, 4 * uiScale, cardH, 2);
    ctx.fillStyle = cat.color;
    ctx.fill();

    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 ${Math.round(9.5 * uiScale)}px Inter, sans-serif`;
    const tag =
      Math.abs(passingPoi.routeDistKm - rawProgressKm) < 0.18
        ? 'MIJASZ TERAZ'
        : passingPoi.routeDistKm > rawProgressKm
        ? `ZA ${Math.round((passingPoi.routeDistKm - rawProgressKm) * 1000)} M`
        : passingPoi.subType.toUpperCase();
    ctx.fillText(tag, pad + 12 * uiScale, cy + 17 * uiScale);

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(13.5 * uiScale)}px Inter, sans-serif`;
    const pName =
      passingPoi.name.length > 26 ? `${passingPoi.name.slice(0, 25)}…` : passingPoi.name;
    ctx.fillText(`${cat.glyph} ${pName}`, pad + 12 * uiScale, cy + 37 * uiScale);

    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 ${Math.round(10.5 * uiScale)}px JetBrains Mono, monospace`;
    ctx.fillText(
      `${passingPoi.ele ?? passingPoi.routeEle} m n.p.m. • ${passingPoi.routeDistKm.toFixed(1)} km`,
      pad + 12 * uiScale,
      cy + 54 * uiScale
    );
    ctx.restore();
  }

  // 7. Bottom-Right Mini Elevation Profile
  if (activePoints.length >= 2 && totalKm > 0) {
    const pad = 16 * uiScale;
    const boxW = Math.min(240 * uiScale, w * 0.36);
    const boxH = 68 * uiScale;
    const bx = w - boxW - pad;
    const by = h - boxH - pad;

    let minEle = Infinity;
    let maxEle = -Infinity;
    for (const p of activePoints) {
      if (p.ele < minEle) minEle = p.ele;
      if (p.ele > maxEle) maxEle = p.ele;
    }
    const spanEle = Math.max(30, maxEle - minEle);

    const innerX = bx + 10 * uiScale;
    const innerY = by + 12 * uiScale;
    const innerW = boxW - 20 * uiScale;
    const innerH = boxH - 22 * uiScale;
    const activeTotal = activePoints[activePoints.length - 1].distKm || 1;

    const sampleCount = Math.min(90, activePoints.length);
    const step = (activePoints.length - 1) / Math.max(1, sampleCount - 1);
    const coords: { x: number; y: number; km: number }[] = [];
    for (let i = 0; i < sampleCount; i++) {
      const pt = activePoints[Math.round(i * step)];
      const x = innerX + (pt.distKm / activeTotal) * innerW;
      const y = innerY + innerH - ((pt.ele - minEle) / spanEle) * innerH;
      coords.push({ x, y, km: pt.distKm });
    }

    ctx.save();
    roundedRect(ctx, bx, by, boxW, boxH, 10 * uiScale);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.stroke();

    // Base area
    ctx.beginPath();
    ctx.moveTo(coords[0].x, innerY + innerH);
    for (const c of coords) ctx.lineTo(c.x, c.y);
    ctx.lineTo(coords[coords.length - 1].x, innerY + innerH);
    ctx.closePath();
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.fill();

    // Base full line
    ctx.beginPath();
    coords.forEach((c, idx) => (idx === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Traveled orange line
    const progPts = coords.filter((c) => c.km <= state.progressKm + 0.001);
    if (progPts.length >= 2) {
      ctx.beginPath();
      progPts.forEach((c, idx) => (idx === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
      ctx.strokeStyle = '#fc4c02';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    if (currentPt) {
      const dotX = innerX + (state.progressKm / activeTotal) * innerW;
      const dotY = innerY + innerH - ((currentPt.ele - minEle) / spanEle) * innerH;
      ctx.beginPath();
      ctx.arc(dotX, dotY, 4 * uiScale, 0, Math.PI * 2);
      ctx.fillStyle = '#fc4c02';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
    ctx.restore();
  }

  return true;
}
