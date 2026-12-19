import React, { useMemo, useState } from 'react';
import { Loader2, RefreshCw, Search, Sparkles, Trash2 } from 'lucide-react';
import { PoiCategory, RoutePoi } from '../types/gpx';
import { POI_CATEGORIES } from '../utils/poiStyles';

interface PoiSidebarProps {
  pois: RoutePoi[];
  activeCategories: Set<PoiCategory>;
  onToggleCategory: (category: PoiCategory) => void;
  selectedPoiId: string | null;
  onSelectPoi: (poi: RoutePoi) => void;
  onHoverPoi: (km: number | null) => void;
  onDeleteCustomPoi: (id: string) => void;
  isLoadingOsm: boolean;
  osmError: string | null;
  onRefreshOsm: () => void;
}

const CATEGORY_ORDER: PoiCategory[] = ['peak', 'town', 'viewpoint', 'service', 'waypoint'];

export const PoiSidebar: React.FC<PoiSidebarProps> = ({
  pois,
  activeCategories,
  onToggleCategory,
  selectedPoiId,
  onSelectPoi,
  onHoverPoi,
  onDeleteCustomPoi,
  isLoadingOsm,
  osmError,
  onRefreshOsm,
}) => {
  const [search, setSearch] = useState('');

  const counts = useMemo(() => {
    const map: Record<PoiCategory, number> = {
      peak: 0,
      town: 0,
      viewpoint: 0,
      service: 0,
      waypoint: 0,
    };
    for (const p of pois) map[p.category]++;
    return map;
  }, [pois]);

  const filteredPois = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pois.filter((p) => {
      if (!activeCategories.has(p.category)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.subType.toLowerCase().includes(q) ||
        (p.description && p.description.toLowerCase().includes(q))
      );
    });
  }, [pois, activeCategories, search]);

  return (
    <aside className="card poi-sidebar">
      <div className="poi-sidebar-header">
        <div className="poi-title-row">
          <Sparkles size={18} className="accent-icon" />
          <h2>Ciekawe miejsca po drodze</h2>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onRefreshOsm}
          disabled={isLoadingOsm}
          title="Pobierz ponownie dane z OpenStreetMap"
        >
          {isLoadingOsm ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
        </button>
      </div>

      <div className="poi-filters">
        {CATEGORY_ORDER.map((catKey) => {
          const cat = POI_CATEGORIES[catKey];
          const active = activeCategories.has(catKey);
          return (
            <button
              key={catKey}
              type="button"
              className={`filter-pill ${active ? 'active' : ''}`}
              style={
                active
                  ? {
                      backgroundColor: cat.bgLight,
                      borderColor: cat.borderLight,
                      color: cat.color,
                    }
                  : undefined
              }
              onClick={() => onToggleCategory(catKey)}
            >
              <span>{cat.glyph}</span>
              <span>{cat.shortLabel}</span>
              <span className="pill-count">{counts[catKey]}</span>
            </button>
          );
        })}
      </div>

      <div className="poi-search-wrap">
        <Search size={14} className="search-icon" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Szukaj szczytu, miasta, przełęczy..."
          className="poi-search-input"
        />
      </div>

      {isLoadingOsm && (
        <div className="osm-status loading">
          <Loader2 size={14} className="spin" />
          <span>Szukam szczytów, miast i punktów widokowych wzdłuż trasy (OSM)...</span>
        </div>
      )}

      {osmError && !isLoadingOsm && (
        <div className="osm-status error">
          <span>
            Nie udało się dociągnąć dodatkowych miejsc z OpenStreetMap ({osmError}). Pokazuję punkty z pliku GPX.
          </span>
        </div>
      )}

      <div className="poi-list" role="list">
        {filteredPois.length === 0 ? (
          <div className="poi-empty">
            {isLoadingOsm
              ? 'Trwa ładowanie punktów po drodze...'
              : 'Brak punktów spełniających wybrane filtry.'}
          </div>
        ) : (
          filteredPois.map((poi) => {
            const cat = POI_CATEGORIES[poi.category];
            const isSelected = poi.id === selectedPoiId;
            return (
              <div
                key={poi.id}
                role="listitem"
                className={`poi-item ${isSelected ? 'selected' : ''}`}
                onClick={() => onSelectPoi(poi)}
                onMouseEnter={() => onHoverPoi(poi.routeDistKm)}
                onMouseLeave={() => onHoverPoi(null)}
              >
                <div className="poi-km-col">
                  <span className="poi-km">{poi.routeDistKm.toFixed(1)}</span>
                  <span className="poi-km-unit">km</span>
                </div>

                <div
                  className="poi-dot"
                  style={{ backgroundColor: cat.color }}
                  aria-hidden="true"
                >
                  {cat.glyph}
                </div>

                <div className="poi-body">
                  <div className="poi-name-row">
                    <span className="poi-name">{poi.name}</span>
                    {poi.source === 'custom' && (
                      <button
                        type="button"
                        className="poi-delete-btn"
                        title="Usuń własny punkt"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCustomPoi(poi.id);
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                  <div className="poi-meta">
                    <span className="poi-subtype" style={{ color: cat.color }}>
                      {poi.subType}
                    </span>
                    <span>• {poi.ele ?? poi.routeEle} m n.p.m.</span>
                    {poi.offRouteMeters > 90 && (
                      <span>• {(poi.offRouteMeters / 1000).toFixed(2)} km obok</span>
                    )}
                  </div>
                  {poi.description && <div className="poi-desc">{poi.description}</div>}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
