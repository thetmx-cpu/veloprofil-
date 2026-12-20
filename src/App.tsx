import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bike, Box, FileUp, MountainSnow, Share2, Sparkles, UploadCloud, X } from 'lucide-react';
import { ClimbsSection } from './components/ClimbsSection';
import { ElevationProfile } from './components/ElevationProfile';
import { GpxDetailsPanel } from './components/GpxDetailsPanel';
import { PoiSidebar } from './components/PoiSidebar';
import { RouteMap } from './components/RouteMap';
import { RouteInsights } from './components/RouteInsights';
import { StatsStrip } from './components/StatsStrip';
import { Route3D } from './components/Route3D';
import { SAMPLE_ROUTES, SampleRouteMeta } from './data/sampleRoutes';
import { ClimbSegment, ParsedRoute, PoiCategory, RangeSelection, RoutePoi } from './types/gpx';
import { parseGpxXml, snapPointToRoute } from './utils/gpxParser';
import { fetchElevationsForPoints, fetchPoisAlongRoute } from './utils/poiFetcher';

const ALL_CATEGORIES = new Set<PoiCategory>(['peak', 'town', 'viewpoint', 'service', 'waypoint']);

function mergePois(gpxWaypoints: RoutePoi[], osmPois: RoutePoi[], customPois: RoutePoi[]): RoutePoi[] {
  const combined: RoutePoi[] = [...customPois, ...gpxWaypoints];
  for (const osm of osmPois) {
    const duplicate = combined.some(
      (existing) =>
        Math.abs(existing.routeDistKm - osm.routeDistKm) < 0.6 &&
        existing.name.toLowerCase().trim() === osm.name.toLowerCase().trim()
    );
    if (!duplicate) {
      combined.push(osm);
    }
  }
  return combined.sort((a, b) => a.routeDistKm - b.routeDistKm || b.priority - a.priority);
}

export function App() {
  const [route, setRoute] = useState<ParsedRoute | null>(null);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(SAMPLE_ROUTES[0].id);
  const [osmPois, setOsmPois] = useState<RoutePoi[]>([]);
  const [customPois, setCustomPois] = useState<RoutePoi[]>([]);
  const [isLoadingOsm, setIsLoadingOsm] = useState(false);
  const [osmError, setOsmError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [eleEnrichNotice, setEleEnrichNotice] = useState<string | null>(null);
  const [shareLabel, setShareLabel] = useState('Udostępnij');
  const [activeView, setActiveView] = useState<'profile' | '3d'>('profile');

  const [activeCategories, setActiveCategories] = useState<Set<PoiCategory>>(
    () => new Set(ALL_CATEGORIES)
  );
  const [hoveredKm, setHoveredKm] = useState<number | null>(null);
  const [selectedPoiId, setSelectedPoiId] = useState<string | null>(null);
  const [selectedRange, setSelectedRange] = useState<RangeSelection | null>(null);

  // Pending custom POI modal state
  const [pendingPin, setPendingPin] = useState<{ lat: number; lon: number } | null>(null);
  const [pendingName, setPendingName] = useState('');
  const [pendingCat, setPendingCat] = useState<PoiCategory>('waypoint');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const osmAbortRef = useRef<AbortController | null>(null);

  const runOsmDiscovery = useCallback(async (targetRoute: ParsedRoute, forceRefresh = false) => {
    if (osmAbortRef.current) {
      osmAbortRef.current.abort();
    }
    const controller = new AbortController();
    osmAbortRef.current = controller;

    setIsLoadingOsm(true);
    setOsmError(null);

    try {
      const found = await fetchPoisAlongRoute(
        targetRoute.points,
        controller.signal,
        (partialPois) => {
          if (!controller.signal.aborted) {
            setOsmPois(partialPois);
          }
        },
        forceRefresh
      );
      if (!controller.signal.aborted) {
        setOsmPois(found);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setOsmError(err instanceof Error ? err.message : 'Błąd sieci');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsLoadingOsm(false);
      }
    }
  }, []);

  const loadGpxString = useCallback(
    async (xmlString: string, fallbackName: string, sampleId: string | null) => {
      setUploadError(null);
      setEleEnrichNotice(null);
      setSelectedPoiId(null);
      setSelectedRange(null);
      setCustomPois([]);
      setOsmPois([]);
      setActiveSampleId(sampleId);

      try {
        let parsed = parseGpxXml(xmlString, fallbackName);
        setRoute(parsed);

        // If the GPX had no elevation tags, fetch DEM elevation from Open-Meteo
        if (!parsed.stats.hasRealElevation) {
          setEleEnrichNotice('Plik GPX nie zawierał wysokości — pobieram profil terenu...');
          try {
            const eles = await fetchElevationsForPoints(parsed.points);
            if (eles && eles.length === parsed.points.length) {
              // Inject elevations into XML and re-parse so smoothing, climbs & stats stay unified
              const parser = new DOMParser();
              const doc = parser.parseFromString(xmlString, 'application/xml');
              const trkpts = Array.from(doc.querySelectorAll('trkpt, rtept'));
              trkpts.forEach((pt, idx) => {
                if (idx < eles.length) {
                  let eleEl = pt.querySelector('ele');
                  if (!eleEl) {
                    eleEl = doc.createElement('ele');
                    pt.appendChild(eleEl);
                  }
                  eleEl.textContent = eles[idx].toFixed(1);
                }
              });
              const updatedXml = new XMLSerializer().serializeToString(doc);
              parsed = parseGpxXml(updatedXml, fallbackName);
              setRoute(parsed);
              setEleEnrichNotice('Uzupełniono wysokość terenu automatycznie z modelu wysokościowego.');
            } else {
              setEleEnrichNotice(null);
            }
          } catch {
            setEleEnrichNotice('Plik GPX nie zawierał wysokości (brak połączenia z serwisem DEM).');
          }
        }

        runOsmDiscovery(parsed);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'Nie udało się odczytać pliku GPX.');
      }
    },
    [runOsmDiscovery]
  );

  // Load initial sample route on startup
  useEffect(() => {
    const initial = SAMPLE_ROUTES[0];
    loadGpxString(initial.gpxXml, initial.title, initial.id);
    return () => {
      osmAbortRef.current?.abort();
    };
  }, [loadGpxString]);

  const handleFile = useCallback(
    (file: File) => {
      if (!file.name.toLowerCase().endsWith('.gpx') && !file.name.toLowerCase().endsWith('.xml')) {
        setUploadError('Wybierz plik z rozszerzeniem .gpx');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const cleanName = file.name.replace(/\.gpx$/i, '').replace(/[_-]+/g, ' ');
        loadGpxString(text, cleanName, null);
      };
      reader.onerror = () => {
        setUploadError('Nie udało się odczytać zawartości pliku.');
      };
      reader.readAsText(file);
    },
    [loadGpxString]
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  const allPois = useMemo(() => {
    if (!route) return [];
    return mergePois(route.gpxWaypoints, osmPois, customPois);
  }, [route, osmPois, customPois]);

  const handleToggleCategory = (cat: PoiCategory) => {
    setActiveCategories((prev) => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat);
      else next.add(cat);
      return next;
    });
  };

  const handleSelectPoi = useCallback((poi: RoutePoi) => {
    setSelectedPoiId(poi.id);
    setHoveredKm(poi.routeDistKm);
  }, []);

  const handleSelectClimb = (climb: ClimbSegment) => {
    setSelectedRange((prev) =>
      prev &&
      Math.abs(prev.startKm - climb.startKm) < 0.15 &&
      Math.abs(prev.endKm - climb.endKm) < 0.15
        ? null
        : { startKm: climb.startKm, endKm: climb.endKm }
    );
  };

  const handleAddCustomPoiRequest = useCallback((lat: number, lon: number) => {
    setPendingPin({ lat, lon });
    setPendingName('');
    setPendingCat('waypoint');
  }, []);

  const confirmCustomPoi = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingPin || !route) return;
    const name = pendingName.trim() || 'Własny punkt';
    const snapped = snapPointToRoute(pendingPin.lat, pendingPin.lon, route.points);
    const subTypeMap: Record<PoiCategory, string> = {
      peak: 'Szczyt / Przełęcz',
      town: 'Miejscowość',
      viewpoint: 'Punkt widokowy',
      service: 'Postój / Serwis',
      waypoint: 'Własny punkt',
    };
    const newPoi: RoutePoi = {
      id: `custom-${Date.now()}`,
      name,
      category: pendingCat,
      subType: subTypeMap[pendingCat],
      lat: pendingPin.lat,
      lon: pendingPin.lon,
      ele: Math.round(snapped.routeEle),
      routeDistKm: Math.round(snapped.routeDistKm * 100) / 100,
      routeEle: Math.round(snapped.routeEle),
      offRouteMeters: snapped.offRouteMeters,
      source: 'custom',
      priority: 99,
    };
    setCustomPois((prev) => [...prev, newPoi]);
    setSelectedPoiId(newPoi.id);
    setPendingPin(null);
  };

  const handleDeleteCustomPoi = (id: string) => {
    setCustomPois((prev) => prev.filter((p) => p.id !== id));
    if (selectedPoiId === id) setSelectedPoiId(null);
  };

  const handleSelectSample = (sample: SampleRouteMeta) => {
    loadGpxString(sample.gpxXml, sample.title, sample.id);
  };

  const handleShareRoute = async () => {
    if (!route) return;
    const text = [
      route.stats.name,
      `${route.stats.totalDistanceKm.toFixed(1)} km`,
      `+${route.stats.totalAscentM} m przewyższenia`,
      `~${route.stats.estimatedTimeHours.toFixed(1)} h`,
      window.location.href,
    ].join(' • ');

    try {
      if (navigator.share) {
        await navigator.share({ title: route.stats.name, text });
        setShareLabel('Udostępniono');
      } else {
        await navigator.clipboard.writeText(text);
        setShareLabel('Skopiowano');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') setShareLabel('Nie udało się');
    }

    window.setTimeout(() => setShareLabel('Udostępnij'), 1800);
  };

  return (
    <div
      className={`app-shell ${isDragging ? 'dragging-global' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Top Navigation & Upload Bar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">
              <Bike size={22} />
            </div>
            <div>
              <h1>Veloprofil</h1>
              <p>Przekrój trasy rowerowej GPX i ciekawe miejsca po drodze</p>
            </div>
          </div>

          <div className="upload-zone-inline">
            <input
              ref={fileInputRef}
              type="file"
              accept=".gpx,.xml"
              className="hidden-file-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              <FileUp size={16} />
              Wgraj plik GPX
            </button>
            <span className="drop-hint">lub przeciągnij i upuść plik .gpx</span>
          </div>
        </div>

        {/* Sample Routes Switcher */}
        <div className="samples-bar">
          <span className="samples-label">
            <MountainSnow size={14} />
            Przykładowe trasy:
          </span>
          <div className="samples-list">
            {SAMPLE_ROUTES.map((sample) => (
              <button
                key={sample.id}
                type="button"
                className={`sample-chip ${activeSampleId === sample.id ? 'active' : ''}`}
                onClick={() => handleSelectSample(sample)}
              >
                <span className="sample-region">{sample.region}</span>
                <span>{sample.title.split(':')[1]?.trim() || sample.title}</span>
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Drag & Drop Fullscreen Overlay */}
      {isDragging && (
        <div className="drop-overlay">
          <div className="drop-overlay-box">
            <UploadCloud size={44} />
            <h3>Upuść plik GPX tutaj</h3>
            <p>Wyznaczymy przekrój wysokościowy, podjazdy oraz szczyty i miasta po drodze</p>
          </div>
        </div>
      )}

      {/* Custom POI Creation Modal */}
      {pendingPin && (
        <div className="modal-backdrop" onClick={() => setPendingPin(null)}>
          <form
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            onSubmit={confirmCustomPoi}
          >
            <div className="modal-head">
              <h3>Dodaj punkt na trasie</h3>
              <button type="button" className="icon-btn" onClick={() => setPendingPin(null)}>
                <X size={16} />
              </button>
            </div>
            <label className="field-label">
              Nazwa miejsca
              <input
                type="text"
                autoFocus
                placeholder="np. Przełęcz Kubalonka, Kawiarnia..."
                value={pendingName}
                onChange={(e) => setPendingName(e.target.value)}
                className="text-input"
              />
            </label>
            <label className="field-label">
              Kategoria
              <select
                value={pendingCat}
                onChange={(e) => setPendingCat(e.target.value as PoiCategory)}
                className="text-input"
              >
                <option value="waypoint">Własny punkt</option>
                <option value="peak">Szczyt / Przełęcz</option>
                <option value="town">Miejscowość</option>
                <option value="viewpoint">Punkt widokowy / Atrakcja</option>
                <option value="service">Woda / Schronisko / Postój</option>
              </select>
            </label>
            <div className="modal-actions">
              <button type="button" className="chip-btn" onClick={() => setPendingPin(null)}>
                Anuluj
              </button>
              <button type="submit" className="btn-primary">
                Dodaj na profil i mapę
              </button>
            </div>
          </form>
        </div>
      )}

      <main className="main-content">
        {uploadError && (
          <div className="banner error">
            <span>{uploadError}</span>
            <button type="button" onClick={() => setUploadError(null)}>
              <X size={15} />
            </button>
          </div>
        )}

        {eleEnrichNotice && (
          <div className="banner info">
            <Sparkles size={15} />
            <span>{eleEnrichNotice}</span>
            <button type="button" onClick={() => setEleEnrichNotice(null)}>
              <X size={15} />
            </button>
          </div>
        )}

        {route && (
          <>
            <div className="route-title-banner">
              <div>
                <h2 className="route-name">{route.stats.name}</h2>
                {route.stats.description && (
                  <p className="route-desc">{route.stats.description}</p>
                )}
              </div>
              <div className="route-badge-group">
                <span className="meta-badge">
                  {allPois.length} ciekawych miejsc na trasie
                </span>
                <button type="button" className="share-button" onClick={handleShareRoute}>
                  <Share2 size={15} />
                  {shareLabel}
                </button>
              </div>
            </div>

            <StatsStrip stats={route.stats} telemetry={route.telemetry} />
            <RouteInsights stats={route.stats} climbs={route.climbs} telemetry={route.telemetry} />

            <nav className="route-tabs" aria-label="Widoki trasy">
              <button
                type="button"
                className={activeView === 'profile' ? 'active' : ''}
                onClick={() => setActiveView('profile')}
              >
                <MountainSnow size={16} />
                Profil i mapa
              </button>
              <button
                type="button"
                className={activeView === '3d' ? 'active' : ''}
                onClick={() => setActiveView('3d')}
              >
                <Box size={16} />
                Przelot 3D (Relive)
              </button>
            </nav>

            {activeView === 'profile' ? (
              <>
                {/* Full-width Elevation Profile Cross-section */}
                <ElevationProfile
                  points={route.points}
                  pois={allPois}
                  climbs={route.climbs}
                  activeCategories={activeCategories}
                  hoveredKm={hoveredKm}
                  onHoverKm={setHoveredKm}
                  selectedPoiId={selectedPoiId}
                  onSelectPoi={handleSelectPoi}
                  selectedRange={selectedRange}
                  onSelectRange={setSelectedRange}
                  routeName={route.stats.name}
                />

                {/* Two-column Map + POI Timeline */}
                <div className="workspace-grid">
                  <RouteMap
                    points={route.points}
                    pois={allPois}
                    activeCategories={activeCategories}
                    hoveredKm={hoveredKm}
                    onHoverKm={setHoveredKm}
                    selectedPoiId={selectedPoiId}
                    onSelectPoi={handleSelectPoi}
                    selectedRange={selectedRange}
                    onAddCustomPoi={handleAddCustomPoiRequest}
                  />

                  <PoiSidebar
                    pois={allPois}
                    activeCategories={activeCategories}
                    onToggleCategory={handleToggleCategory}
                    selectedPoiId={selectedPoiId}
                    onSelectPoi={handleSelectPoi}
                    onHoverPoi={setHoveredKm}
                    onDeleteCustomPoi={handleDeleteCustomPoi}
                    isLoadingOsm={isLoadingOsm}
                    osmError={osmError}
                    onRefreshOsm={() => runOsmDiscovery(route, true)}
                  />
                </div>

                <ClimbsSection
                  climbs={route.climbs}
                  points={route.points}
                  selectedRange={selectedRange}
                  onSelectClimb={handleSelectClimb}
                />
              </>
            ) : (
              <Route3D
                points={route.points}
                pois={allPois}
                activeCategories={activeCategories}
                hoveredKm={hoveredKm}
                onHoverKm={setHoveredKm}
                onSelectPoi={handleSelectPoi}
                routeName={route.stats.name}
                telemetry={route.telemetry}
              />
            )}

            <GpxDetailsPanel
              metadata={route.metadata}
              telemetry={route.telemetry}
              segments={route.segments}
              gpxWaypoints={route.gpxWaypoints}
              points={route.points}
              climbs={route.climbs}
              pois={allPois}
              onSelectPoi={handleSelectPoi}
              onSelectRange={(range) => {
                setSelectedRange(range);
                if (range) setActiveView('profile');
              }}
            />
          </>
        )}
      </main>
    </div>
  );
}

export default App;
