import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers, MapPin, PlusCircle } from 'lucide-react';
import { PoiCategory, RangeSelection, RoutePoi, TrackPoint } from '../types/gpx';
import { interpolatePointAtKm, snapPointToRoute } from '../utils/gpxParser';
import { POI_CATEGORIES } from '../utils/poiStyles';

interface RouteMapProps {
  points: TrackPoint[];
  pois: RoutePoi[];
  activeCategories: Set<PoiCategory>;
  hoveredKm: number | null;
  onHoverKm: (km: number | null) => void;
  selectedPoiId: string | null;
  onSelectPoi: (poi: RoutePoi) => void;
  selectedRange: RangeSelection | null;
  onAddCustomPoi: (lat: number, lon: number) => void;
}

type TileLayerKey = 'cyclosm' | 'topo' | 'street' | 'sat';

interface TileLayerConfig {
  label: string;
  url: string;
  attribution: string;
  maxZoom: number;
  subdomains?: string;
}

const TILE_LAYERS: Record<TileLayerKey, TileLayerConfig> = {
  cyclosm: {
    label: 'Rowerowa',
    url: 'https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap &copy; CyclOSM',
    maxZoom: 19,
    subdomains: 'abc',
  },
  topo: {
    label: 'Topo',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
  street: {
    label: 'Drogowa',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
  sat: {
    label: 'Satelita',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
    maxZoom: 18,
  },
};

export const RouteMap: React.FC<RouteMapProps> = ({
  points,
  pois,
  activeCategories,
  hoveredKm,
  onHoverKm,
  selectedPoiId,
  onSelectPoi,
  selectedRange,
  onAddCustomPoi,
}) => {
  const mapElRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const rangeLayerRef = useRef<L.LayerGroup | null>(null);
  const poiLayerRef = useRef<L.LayerGroup | null>(null);
  const hoverMarkerRef = useRef<L.CircleMarker | null>(null);

  const [tileKey, setTileKey] = useState<TileLayerKey>('cyclosm');
  const [addMode, setAddMode] = useState(false);
  const [tileWarning, setTileWarning] = useState<string | null>(null);

  const addModeRef = useRef(addMode);
  addModeRef.current = addMode;
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const onAddCustomPoiRef = useRef(onAddCustomPoi);
  onAddCustomPoiRef.current = onAddCustomPoi;
  const onHoverKmRef = useRef(onHoverKm);
  onHoverKmRef.current = onHoverKm;

  // Initialize Leaflet map once
  useEffect(() => {
    const el = mapElRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      zoomControl: true,
      scrollWheelZoom: true,
    }).setView([49.8, 19.5], 9);

    routeLayerRef.current = L.layerGroup().addTo(map);
    rangeLayerRef.current = L.layerGroup().addTo(map);
    poiLayerRef.current = L.layerGroup().addTo(map);

    hoverMarkerRef.current = L.circleMarker([0, 0], {
      radius: 8,
      color: '#ffffff',
      weight: 3,
      fillColor: '#0f172a',
      fillOpacity: 1,
      pane: 'markerPane',
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (addModeRef.current) {
        onAddCustomPoiRef.current(e.latlng.lat, e.latlng.lng);
        setAddMode(false);
      }
    });

    map.on('mousemove', (e: L.LeafletMouseEvent) => {
      if (pointsRef.current.length < 2) return;
      const snapped = snapPointToRoute(e.latlng.lat, e.latlng.lng, pointsRef.current);
      if (snapped.offRouteMeters < 900) {
        onHoverKmRef.current(snapped.routeDistKm);
      }
    });

    map.on('mouseout', () => {
      onHoverKmRef.current(null);
    });

    // Ensure Leaflet recalculates dimensions whenever container resizes or becomes visible
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    ro.observe(el);

    mapRef.current = map;

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch tile layer with automatic fallback if a provider fails
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    setTileWarning(null);

    const cfg = TILE_LAYERS[tileKey];
    const layer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
    });

    let loadedCount = 0;
    let errorCount = 0;

    layer.on('tileload', () => {
      loadedCount++;
      setTileWarning(null);
    });

    layer.on('tileerror', () => {
      errorCount++;
      if (loadedCount === 0 && errorCount >= 5) {
        if (tileKey !== 'topo') {
          setTileKey('topo');
          setTileWarning(`Warstwa "${cfg.label}" nie odpowiada — przełączono na mapę Topo.`);
        } else {
          setTileWarning('Nie udało się pobrać kafelków mapy (sprawdź połączenie z internetem).');
        }
      }
    });

    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [tileKey]);

  // Draw route polyline & start/end markers when points change
  useEffect(() => {
    const map = mapRef.current;
    const layer = routeLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    if (points.length < 2) return;

    const latLngs: [number, number][] = points.map((p) => [p.lat, p.lon]);

    L.polyline(latLngs, {
      color: '#ffffff',
      weight: 7,
      opacity: 0.9,
      lineJoin: 'round',
    }).addTo(layer);

    const polyline = L.polyline(latLngs, {
      color: '#0f766e',
      weight: 4,
      opacity: 0.95,
      lineJoin: 'round',
    }).addTo(layer);

    const startPt = points[0];
    const endPt = points[points.length - 1];

    L.circleMarker([startPt.lat, startPt.lon], {
      radius: 7,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#16a34a',
      fillOpacity: 1,
    })
      .bindTooltip(`Start (${Math.round(startPt.ele)} m n.p.m.)`, { direction: 'top' })
      .addTo(layer);

    L.circleMarker([endPt.lat, endPt.lon], {
      radius: 7,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#1e293b',
      fillOpacity: 1,
    })
      .bindTooltip(`Meta • ${endPt.distKm.toFixed(1)} km (${Math.round(endPt.ele)} m n.p.m.)`, {
        direction: 'top',
      })
      .addTo(layer);

    map.invalidateSize({ animate: false });
    map.fitBounds(polyline.getBounds(), { padding: [28, 28] });
  }, [points]);

  // Highlight selected range on map
  useEffect(() => {
    const layer = rangeLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!selectedRange || points.length < 2) return;

    const seg = points.filter(
      (p) => p.distKm >= selectedRange.startKm && p.distKm <= selectedRange.endKm
    );
    if (seg.length < 2) return;

    L.polyline(
      seg.map((p) => [p.lat, p.lon] as [number, number]),
      {
        color: '#f97316',
        weight: 6,
        opacity: 0.95,
      }
    ).addTo(layer);
  }, [selectedRange, points]);

  // Draw POI markers
  useEffect(() => {
    const layer = poiLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    const visiblePois = pois.filter((p) => activeCategories.has(p.category));
    for (const poi of visiblePois) {
      const cat = POI_CATEGORIES[poi.category];
      const isSelected = poi.id === selectedPoiId;

      const marker = L.circleMarker([poi.lat, poi.lon], {
        radius: isSelected ? 9 : 6,
        color: '#ffffff',
        weight: isSelected ? 3 : 2,
        fillColor: cat.color,
        fillOpacity: 0.95,
      });

      const eleStr = poi.ele ? `${poi.ele} m n.p.m.` : `${poi.routeEle} m n.p.m.`;
      const offStr = poi.offRouteMeters > 80 ? ` • ${poi.offRouteMeters} m od trasy` : '';
      marker.bindTooltip(
        `<strong>${cat.glyph} ${poi.name}</strong><br/><span>${poi.subType} • ${poi.routeDistKm} km • ${eleStr}${offStr}</span>`,
        { direction: 'top', offset: [0, -6] }
      );

      marker.on('click', () => {
        onSelectPoi(poi);
      });

      marker.addTo(layer);
    }
  }, [pois, activeCategories, selectedPoiId, onSelectPoi]);

  // Pan to selected POI
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedPoiId) return;
    const found = pois.find((p) => p.id === selectedPoiId);
    if (found) {
      map.panTo([found.lat, found.lon], { animate: true, duration: 0.4 });
    }
  }, [selectedPoiId, pois]);

  // Update hover cyclist dot
  useEffect(() => {
    const map = mapRef.current;
    const marker = hoverMarkerRef.current;
    if (!map || !marker) return;

    if (hoveredKm === null) {
      if (map.hasLayer(marker)) map.removeLayer(marker);
      return;
    }

    const pt = interpolatePointAtKm(points, hoveredKm);
    if (!pt) return;

    marker.setLatLng([pt.lat, pt.lon]);
    if (!map.hasLayer(marker)) {
      marker.addTo(map);
    }
  }, [hoveredKm, points]);

  return (
    <section className="card map-card">
      <div className="map-header">
        <div className="map-title-row">
          <MapPin size={18} className="accent-icon" />
          <h2>Mapa trasy i punktów</h2>
        </div>

        <div className="map-controls">
          <button
            type="button"
            className={`chip-btn ${addMode ? 'active-warn' : ''}`}
            onClick={() => setAddMode((v) => !v)}
            title="Kliknij na mapę, aby dodać własny punkt na trasie"
          >
            <PlusCircle size={14} />
            {addMode ? 'Kliknij na mapę...' : 'Dodaj punkt'}
          </button>

          <div className="segmented">
            <button
              type="button"
              className={tileKey === 'cyclosm' ? 'active' : ''}
              onClick={() => setTileKey('cyclosm')}
            >
              <Layers size={13} />
              Rowerowa
            </button>
            <button
              type="button"
              className={tileKey === 'topo' ? 'active' : ''}
              onClick={() => setTileKey('topo')}
            >
              Topo
            </button>
            <button
              type="button"
              className={tileKey === 'street' ? 'active' : ''}
              onClick={() => setTileKey('street')}
            >
              Drogowa
            </button>
            <button
              type="button"
              className={tileKey === 'sat' ? 'active' : ''}
              onClick={() => setTileKey('sat')}
            >
              Satelita
            </button>
          </div>
        </div>
      </div>

      {tileWarning && <div className="map-tile-warning">{tileWarning}</div>}

      <div
        ref={mapElRef}
        className={`leaflet-container-box ${addMode ? 'cursor-crosshair' : ''}`}
      />
    </section>
  );
};
