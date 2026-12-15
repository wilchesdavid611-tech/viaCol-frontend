import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Bus,
  Clock,
  Compass,
  Crosshair,
  Gauge,
  GitBranch,
  Info,
  List,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Navigation,
  Plus,
  Radio,
  RefreshCw,
  Route as RouteIcon,
  Timer,
  WifiOff,
  X,
} from 'lucide-react';
import { LeafletMap } from '../components/LeafletMap';
import { TicketPurchaseWizardModal } from '../components/TicketPurchaseWizardModal';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import { getDispatchFrequencies, getStopEta } from '../services/api';
import type {
  CorridorStop,
  DigitalTicket,
  FrequencyResponse,
  LatLng,
  LiveBus,
  MapRouteOverlay,
  MasterRoute,
  StopEtaResponse,
} from '../types/viacol';
import { resolveSafeDriverBus } from '../utils/operationalFixes';
import { computePassengerStopEta } from '../utils/operationsAdvancedLogic';
import {
  buildInterleavedSchedule,
  collectOfficialStopsByCity,
  fetchOsrmRoadPolyline,
  formatBoardingPolicyLabel,
  getRouteById,
  ROUTE_ID_VARIANTE,
} from '../utils/routeGeometry';
import { formatCOP, formatDurationMinSec, headingToCardinal } from '../utils/transitLogic';

interface CorridorMapScreenProps {
  routes: MasterRoute[];
  activeRoute: MasterRoute;
  onSelectRoute: (routeId: string) => void;
  buses: LiveBus[];
  wsStatus: 'connected' | 'reconnecting' | 'simulated';
  focusedBusId?: string | null;
  onReserveSeat: (dispatchId: string) => void;
  onTicketPurchased?: (ticket: DigitalTicket) => void;
  onRefreshBuses: () => void;
}

export function CorridorMapScreen({
  routes,
  activeRoute,
  onSelectRoute,
  buses,
  wsStatus,
  focusedBusId,
  onReserveSeat,
  onTicketPurchased,
  onRefreshBuses,
}: CorridorMapScreenProps) {
  const { user } = useAuth();
  const { settings, resolvedTheme, t, formatSpeed } = useSettings();
  const { tr } = useLanguage();
  const {
    despachosActivos,
    corridorBusItems,
    shiftConfig,
    syncWithBackend,
    syncing,
  } = useViaColStore();

  const isDriverRole = user?.role === 'conductor';
  void onReserveSeat;

  const [viewMode, setViewMode] = useState<'map' | 'list'>('map');
  const [fleetRouteFilter, setFleetRouteFilter] = useState<string>('all');
  const [roadPolylinesByRouteId, setRoadPolylinesByRouteId] = useState<Record<string, LatLng[]>>({});
  const [selectedStopId, setSelectedStopId] = useState<string>(() => {
    const preferred = activeRoute.stops.find((s) => s.id === settings.preferredOriginStopId);
    if (preferred) return preferred.id;
    return activeRoute.stops[2]?.id || activeRoute.stops[0]?.id || 'STOP-MOSQ-01';
  });
  const [selectedBusId, setSelectedBusId] = useState<string | undefined>(
    focusedBusId || undefined
  );
  const [focusPoint, setFocusPoint] = useState<LatLng | null>(null);
  const [panTarget, setPanTarget] = useState<LatLng | null>(null);
  const [userLocation, setUserLocation] = useState<LatLng | null>(null);
  const [locatingUser, setLocatingUser] = useState(false);
  const [gpsBannerMsg, setGpsBannerMsg] = useState<string | null>(null);
  const [followBus, setFollowBus] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardInitialDispatchId, setWizardInitialDispatchId] = useState<string | null>(null);
  const [wizardInitialStep, setWizardInitialStep] = useState<1 | 2 | 3>(1);
  const [onlyWithSeats, setOnlyWithSeats] = useState(false);
  const [stopEta, setStopEta] = useState<StopEtaResponse | null>(null);
  const [loadingEta, setLoadingEta] = useState(false);
  const [frequencies, setFrequencies] = useState<FrequencyResponse | null>(null);
  const geoWatchIdRef = React.useRef<number | null>(null);

  // Load real road-snapped polylines from OSRM (with dense highway fallback) for EVERY fleet route
  useEffect(() => {
    let active = true;
    routes.forEach((route) => {
      void fetchOsrmRoadPolyline(route.id, route.stops, route.polyline).then((pts) => {
        if (!active) return;
        setRoadPolylinesByRouteId((prev) => {
          if (prev[route.id] === pts) return prev;
          return { ...prev, [route.id]: pts };
        });
      });
    });
    return () => {
      active = false;
    };
  }, [routes]);

  const openWizardForBus = (dispatchId: string) => {
    setWizardInitialDispatchId(dispatchId);
    setWizardInitialStep(3);
    setWizardOpen(true);
  };

  const openWizardFromStart = () => {
    setWizardInitialDispatchId(null);
    setWizardInitialStep(1);
    setWizardOpen(true);
  };

  useEffect(() => {
    return () => {
      if (
        geoWatchIdRef.current !== null &&
        typeof navigator !== 'undefined' &&
        navigator.geolocation
      ) {
        navigator.geolocation.clearWatch(geoWatchIdRef.current);
      }
    };
  }, []);

  // Collect all stops for the current filter (either selected route or all unique corridor stops)
  const displayedStops: CorridorStop[] = useMemo(() => {
    if (fleetRouteFilter !== 'all') {
      const r = routes.find((rt) => rt.id === fleetRouteFilter);
      if (r) return r.stops;
    }
    const seen = new Map<string, CorridorStop>();
    routes.forEach((rt) => {
      rt.stops.forEach((st) => {
        const key = `${st.name.toLowerCase()}-${st.municipality.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.set(key, st);
        }
      });
    });
    return Array.from(seen.values());
  }, [fleetRouteFilter, routes]);

  const selectedStop: CorridorStop =
    displayedStops.find((s) => s.id === selectedStopId) ||
    activeRoute.stops.find((s) => s.id === selectedStopId) ||
    activeRoute.stops[0];

  const handleActivateMyLocation = () => {
    setLocatingUser(true);
    setGpsBannerMsg(null);
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      if (geoWatchIdRef.current !== null) {
        navigator.geolocation.clearWatch(geoWatchIdRef.current);
      }
      geoWatchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          const nextPt = {
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          };
          setUserLocation(nextPt);
          setFocusPoint(nextPt);
          setLocatingUser(false);
          setGpsBannerMsg(
            tr('Ubicación GPS activa en el mapa.', 'Live GPS location active on map.')
          );
          setTimeout(() => setGpsBannerMsg(null), 2800);
        },
        () => {
          const fallback = selectedStop
            ? { lat: selectedStop.lat, lng: selectedStop.lng }
            : { lat: 4.7059, lng: -74.2302 };
          setUserLocation(fallback);
          setFocusPoint(fallback);
          setLocatingUser(false);
          setGpsBannerMsg(
            tr(
              'Ubicación centrada en el corredor Sabana Occidente.',
              'Location centered on Sabana Occidente corridor.'
            )
          );
          setTimeout(() => setGpsBannerMsg(null), 3200);
        },
        { enableHighAccuracy: true, maximumAge: 4000, timeout: 5000 }
      );
    } else {
      const fallback = selectedStop
        ? { lat: selectedStop.lat, lng: selectedStop.lng }
        : { lat: 4.7059, lng: -74.2302 };
      setUserLocation(fallback);
      setFocusPoint(fallback);
      setLocatingUser(false);
    }
  };

  const handleRefreshAll = () => {
    void syncWithBackend(activeRoute.id);
    onRefreshBuses();
  };

  useEffect(() => {
    if (focusedBusId) {
      setSelectedBusId(focusedBusId);
      const bus = despachosActivos.find((b) => b.dispatch_id === focusedBusId);
      if (bus) {
        setFocusPoint({ lat: bus.lat, lng: bus.lng });
      }
    }
  }, [focusedBusId, despachosActivos]);

  useEffect(() => {
    let active = true;
    if (!selectedStop || isDriverRole) return;
    setLoadingEta(true);
    getStopEta(activeRoute.id, selectedStop.id)
      .then((res) => {
        if (active) setStopEta(res);
      })
      .catch(() => {
        if (active) setStopEta(null);
      })
      .finally(() => {
        if (active) setLoadingEta(false);
      });
    return () => {
      active = false;
    };
  }, [activeRoute.id, selectedStop?.id, isDriverRole]);

  useEffect(() => {
    if (viewMode !== 'list') return;
    let active = true;
    getDispatchFrequencies(activeRoute.id)
      .then((res) => {
        if (active) setFrequencies(res);
      })
      .catch(() => {
        // ignore transient error
      });
    return () => {
      active = false;
    };
  }, [viewMode, activeRoute.id]);

  const syncedBuses = buses;
  const etaByDispatchId = new Map((stopEta?.buses || []).map((e) => [e.dispatch_id, e]));
  const sharedById = new Map(despachosActivos.map((d) => [d.dispatch_id, d]));

  const enrichedRealBuses = corridorBusItems
    .filter((item) => fleetRouteFilter === 'all' || item.route_id === fleetRouteFilter)
    .map((item) => {
      const eta = etaByDispatchId.get(item.dispatch_id);
      const shared = sharedById.get(item.dispatch_id);
      const route = getRouteById(item.route_id, routes);
      return {
        ...item,
        route_color: shared?.route_color || route.route_color || '#1D4ED8',
        route_code: route.code,
        is_alternate_route: Boolean(shared?.is_alternate_route),
        alternate_route_label: shared?.alternate_route_label,
        actual_departure_time: shared?.actual_departure_time || item.departure_time,
        estimated_arrival_time: shared?.estimated_arrival_time || '--:--',
        stop_events_count: shared?.stop_events?.length ?? 0,
        eta_minutes: eta ? eta.eta_minutes : item.eta_minutes,
        delay_warning: Boolean(eta?.delay_warning ?? item.delay_warning),
        signal_attenuated: Boolean(eta?.signal_attenuated ?? item.signal_attenuated),
      };
    });

  const mergedCorridorBuses = enrichedRealBuses.filter((b) =>
    onlyWithSeats ? !b.is_full && b.available_seats > 0 : true
  );

  // Map markers mirror despachosActivos directly over their respective independent corridors
  const realMapMarkers: LiveBus[] = enrichedRealBuses.map((item, idx) => {
    const matchedLive = syncedBuses.find(
      (b) =>
        b.dispatch_id === item.dispatch_id ||
        (item.plate && b.plate?.toUpperCase() === item.plate.toUpperCase())
    );
    const sharedBus = sharedById.get(item.dispatch_id);
    const route = getRouteById(item.route_id, routes);
    const fallbackPt =
      route.polyline[Math.min(idx * 2, Math.max(0, route.polyline.length - 1))] ||
      route.stops[0] || { lat: 4.8136, lng: -74.3545 };
    const lat = Number.isFinite(sharedBus?.lat)
      ? Number(sharedBus?.lat)
      : Number.isFinite(matchedLive?.lat)
        ? Number(matchedLive?.lat)
        : fallbackPt.lat;
    const lng = Number.isFinite(sharedBus?.lng)
      ? Number(sharedBus?.lng)
      : Number.isFinite(matchedLive?.lng)
        ? Number(matchedLive?.lng)
        : fallbackPt.lng;

    return {
      dispatch_id: item.dispatch_id,
      route_id: item.route_id,
      vehicle_id: matchedLive?.vehicle_id || `veh-${item.plate}`,
      plate: item.plate,
      internal_number: item.internal_number,
      company: item.company,
      service_type: item.service_type,
      line_name: item.line_name,
      driver_name: sharedBus?.driver_name || matchedLive?.driver_name || 'Conductor ViaCol',
      lat,
      lng,
      heading: sharedBus?.heading ?? matchedLive?.heading ?? 120,
      speed_kmh: sharedBus?.speed_kmh ?? matchedLive?.speed_kmh ?? 42,
      total_seats: item.total_seats,
      available_seats: item.available_seats,
      fare_cop: item.fare_cop,
      is_full: item.is_full,
      is_deviated: Boolean(sharedBus?.is_alternate_route),
      deviation_meters: sharedBus?.is_alternate_route ? 420 : 0,
      signal_attenuated: item.signal_attenuated,
      last_report_seconds_ago: item.last_report_seconds_ago,
      delay_warning: item.delay_warning,
      stationary_seconds: 0,
      status_label: item.status_label,
      departure_time: sharedBus?.scheduled_departure_time || item.departure_time,
      actual_departure_time: sharedBus?.actual_departure_time || item.departure_time,
      estimated_arrival_time: sharedBus?.estimated_arrival_time || '--:--',
      actual_arrival_time: sharedBus?.actual_arrival_time,
      route_color: sharedBus?.route_color || route.route_color || '#1D4ED8',
      is_alternate_route: Boolean(sharedBus?.is_alternate_route),
      alternate_route_label: sharedBus?.alternate_route_label,
      stop_events: sharedBus?.stop_events || [],
      next_stop_id: route.stops[2]?.id || route.stops[0]?.id || 'STOP-MADR-01',
      next_stop_name: route.stops[2]?.name || route.stops[0]?.name || 'Madrid Parque',
      route_progress: 0.35,
    };
  });

  const displayedBuses =
    !isDriverRole && onlyWithSeats
      ? realMapMarkers.filter((b) => !b.is_full && b.available_seats > 0)
      : realMapMarkers;

  const selectedLiveBus = selectedBusId
    ? realMapMarkers.find((b) => b.dispatch_id === selectedBusId) || null
    : null;
  const driverOwnBus = resolveSafeDriverBus(syncedBuses, activeRoute);
  const selectedBusOccupied = selectedLiveBus
    ? Math.max(0, (selectedLiveBus.total_seats || 40) - (selectedLiveBus.available_seats ?? 0))
    : 0;

  // Build independent fleet/route overlays for LeafletMap
  const routeOverlays: MapRouteOverlay[] = useMemo(() => {
    const selectedRouteId = selectedLiveBus?.route_id || (fleetRouteFilter !== 'all' ? fleetRouteFilter : null);
    return routes.map((rt) => {
      const roadPts = roadPolylinesByRouteId[rt.id] || rt.polyline;
      const isSelected = selectedRouteId ? rt.id === selectedRouteId : true;
      const isDimmed = Boolean(selectedRouteId && rt.id !== selectedRouteId);
      return {
        id: rt.id,
        route_id: rt.id,
        label: `${rt.code} · ${rt.origin} → ${rt.destination}`,
        company: rt.fleet_company || 'Flota Sabana S.A.',
        color: rt.route_color || '#1D4ED8',
        polyline: roadPts,
        is_alternate: rt.id === ROUTE_ID_VARIANTE || rt.service_pattern === 'Variante',
        is_selected: isSelected,
        is_dimmed: isDimmed,
      };
    });
  }, [routes, roadPolylinesByRouteId, selectedLiveBus?.route_id, fleetRouteFilter]);

  const officialStopsByCity = useMemo(() => collectOfficialStopsByCity(routes), [routes]);
  const passengerStopEta = useMemo(
    () => computePassengerStopEta(selectedStop, despachosActivos, routes),
    [selectedStop, despachosActivos, routes]
  );
  const interleavedSlots = useMemo(
    () =>
      buildInterleavedSchedule(
        shiftConfig,
        routes,
        despachosActivos.map((d) => d.plate),
        9
      ),
    [shiftConfig, routes, despachosActivos]
  );

  useEffect(() => {
    const targetBus = isDriverRole ? selectedLiveBus || driverOwnBus : selectedLiveBus;
    if (!followBus || !targetBus) return;
    setPanTarget({ lat: targetBus.lat, lng: targetBus.lng });
  }, [
    followBus,
    isDriverRole,
    selectedLiveBus?.lat,
    selectedLiveBus?.lng,
    selectedLiveBus?.dispatch_id,
    driverOwnBus.lat,
    driverOwnBus.lng,
  ]);

  const handleSelectFleetFilter = (routeId: string) => {
    setFleetRouteFilter(routeId);
    setSelectedBusId(undefined);
    if (routeId !== 'all') {
      onSelectRoute(routeId);
      const target = routes.find((r) => r.id === routeId);
      if (target?.stops[0]) {
        setSelectedStopId(target.stops[0].id);
        setFocusPoint({ lat: target.stops[Math.floor(target.stops.length / 2)].lat, lng: target.stops[Math.floor(target.stops.length / 2)].lng });
      }
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Top Corridor Control Strip */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap">
              <RouteIcon className="w-4 h-4 text-[var(--role-primary)]" aria-hidden="true" />
              {tr('Corredores por Flota:', 'Fleet Corridors:')}
            </span>
            <div className="flex flex-wrap items-center gap-1.5" data-testid="map-fleet-route-filters">
              <button
                type="button"
                onClick={() => handleSelectFleetFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
                  fleetRouteFilter === 'all'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                }`}
              >
                {tr('Todas las flotas', 'All fleets')} ({routes.length})
              </button>
              {routes.map((rt) => {
                const isActive = fleetRouteFilter === rt.id;
                const color = rt.route_color || '#1D4ED8';
                return (
                  <button
                    key={rt.id}
                    type="button"
                    data-testid={`map-route-filter-${rt.id}`}
                    onClick={() => handleSelectFleetFilter(rt.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-slate-900 dark:bg-slate-700 text-white border-slate-900 dark:border-slate-500'
                        : 'bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span>{rt.fleet_company || rt.code}</span>
                    <span className="text-[10px] opacity-75">
                      · {rt.service_pattern || 'Troncal'}
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap inline-flex items-center gap-1 ml-1">
              <Radio className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" />
              {wsStatus === 'connected' ? 'WS Live' : t.map.realtimeUpdated}
            </span>
          </div>

          {!isDriverRole ? (
            <div
              className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl shrink-0"
              role="tablist"
              aria-label={tr('Modo de visualización del corredor', 'Corridor view mode')}
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'map'}
                onClick={() => setViewMode('map')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap min-h-[36px] ${
                  viewMode === 'map'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
                {t.map.mapView}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap min-h-[36px] ${
                  viewMode === 'list'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                {t.map.accessibleList}
              </button>
            </div>
          ) : (
            <div
              data-testid="driver-map-mode-badge"
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-xs font-extrabold text-amber-900 dark:text-amber-200"
            >
              <Navigation className="w-3.5 h-3.5 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
              <span>{tr('Modo Navegación Conductor', 'Driver Navigation Mode')}</span>
            </div>
          )}
        </div>
      </div>

      {/* Main Responsive Split-View */}
      <div className="flex-1 grid lg:grid-cols-12 min-h-0">
        {/* Left: Live Leaflet Map OR Accessible List */}
        <div className="lg:col-span-7 xl:col-span-7 relative flex flex-col min-h-[420px] lg:min-h-[calc(100vh-64px)] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800">
          {viewMode === 'map' || isDriverRole ? (
            <div className="relative isolate flex-1 min-h-[420px]">
              <LeafletMap
                polyline={roadPolylinesByRouteId[activeRoute.id] || activeRoute.polyline}
                routeOverlays={routeOverlays}
                stops={displayedStops}
                stopDwellEvents={selectedLiveBus?.stop_events || []}
                buses={displayedBuses}
                selectedStopId={selectedStop?.id}
                selectedBusId={selectedBusId || (isDriverRole ? driverOwnBus.dispatch_id : undefined)}
                focusPoint={focusPoint}
                panTarget={panTarget}
                userLocation={userLocation}
                darkMode={resolvedTheme === 'dark'}
                heightClassName="h-[420px] lg:h-full"
                onSelectStop={(stop) => {
                  setSelectedStopId(stop.id);
                  setFollowBus(false);
                  setFocusPoint({ lat: stop.lat, lng: stop.lng });
                }}
                onSelectBus={(bus) => {
                  setSelectedBusId(bus.dispatch_id);
                  setFocusPoint({ lat: bus.lat, lng: bus.lng });
                }}
                onSelectRouteOverlay={(routeId) => {
                  handleSelectFleetFilter(routeId);
                }}
              />

              {/* Floating Map Controls */}
              <div className="absolute top-3 right-3 z-[400] flex flex-col items-end gap-2">
                <button
                  type="button"
                  data-testid="map-my-location-btn"
                  onClick={handleActivateMyLocation}
                  disabled={locatingUser}
                  className={`inline-flex items-center gap-1.5 px-3 h-10 rounded-xl border shadow-md text-xs font-extrabold transition-colors whitespace-nowrap ${
                    userLocation
                      ? 'bg-[#2563EB] border-[#2563EB] text-white'
                      : 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-[#2563EB]'
                  }`}
                  aria-label={tr('Mostrar mi ubicación GPS en el mapa', 'Show my GPS location on map')}
                >
                  <LocateFixed className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {locatingUser
                      ? tr('Ubicando...', 'Locating...')
                      : tr('Mi ubicación', 'My location')}
                  </span>
                </button>

                {!isDriverRole && (
                  <button
                    type="button"
                    data-testid="map-open-wizard-btn"
                    onClick={openWizardFromStart}
                    className="inline-flex items-center gap-1.5 px-3 h-10 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white shadow-md text-xs font-extrabold transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{tr('Comprar Tiquete', 'Buy Ticket')}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (isDriverRole) {
                      setFocusPoint({ lat: driverOwnBus.lat, lng: driverOwnBus.lng });
                    } else if (selectedStop) {
                      setFollowBus(false);
                      setFocusPoint({ lat: selectedStop.lat, lng: selectedStop.lng });
                    }
                  }}
                  className="w-10 h-10 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-[var(--role-primary)]"
                  aria-label={tr('Centrar en paradero seleccionado', 'Center on selected stop')}
                >
                  <Crosshair className="w-4 h-4" />
                </button>

                {!isDriverRole && (
                  <button
                    type="button"
                    onClick={() => setOnlyWithSeats((v) => !v)}
                    className={`w-10 h-10 rounded-xl border shadow-md flex items-center justify-center transition-colors ${
                      onlyWithSeats
                        ? 'bg-[var(--role-primary)] border-[var(--role-primary)] text-white'
                        : 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-[var(--role-primary)]'
                    }`}
                    aria-label={tr('Filtrar solo buses con sillas disponibles', 'Filter buses with available seats only')}
                    aria-pressed={onlyWithSeats}
                  >
                    <Bus className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleRefreshAll}
                  className="w-10 h-10 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:text-[var(--role-primary)]"
                  aria-label={tr('Actualizar posiciones de buses', 'Refresh bus positions')}
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {gpsBannerMsg && (
                <div
                  role="status"
                  className="absolute top-3 left-3 z-[410] px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-bold shadow-md"
                >
                  {gpsBannerMsg}
                </div>
              )}

              {/* Enriched Interactive Telemetry Card when a Bus is selected */}
              {selectedLiveBus && (
                <div
                  data-testid="map-floating-bus-card"
                  className="absolute bottom-3 left-3 right-3 sm:right-auto sm:w-[390px] max-h-[75%] overflow-y-auto z-[450] bg-white/98 dark:bg-slate-900/98 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 shadow-xl space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0"
                        style={{ backgroundColor: selectedLiveBus.route_color || '#1D4ED8' }}
                      >
                        <Bus className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white truncate">
                          {selectedLiveBus.plate}{' '}
                          <span className="font-sans font-semibold text-xs text-slate-500 dark:text-slate-400">
                            · {selectedLiveBus.internal_number}
                          </span>
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                          {selectedLiveBus.company} · {selectedLiveBus.line_name}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedBusId(undefined)}
                      aria-label={tr('Cerrar tarjeta de bus', 'Close bus card')}
                      className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Alternate / Detour Indicator */}
                  {selectedLiveBus.is_alternate_route && (
                    <div
                      data-testid="map-alternate-route-badge"
                      className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 flex items-start gap-2 text-xs text-amber-950 dark:text-amber-100"
                    >
                      <GitBranch className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-extrabold">
                          {tr('Alternancia / Desvío de Ruta Activo', 'Alternate Route / Detour Active')}
                        </p>
                        <p className="text-[11px] opacity-90 mt-0.5">
                          {selectedLiveBus.alternate_route_label ||
                            tr('Operando por corredor alterno autorizado.', 'Operating via authorized alternate corridor.')}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Departure & Arrival Times Grid */}
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {tr('Hora de salida', 'Departure time')}
                      </p>
                      <p className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white mt-0.5">
                        {selectedLiveBus.departure_time}
                        {selectedLiveBus.actual_departure_time && (
                          <span className="ml-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                            (Real {selectedLiveBus.actual_departure_time})
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {tr('Llegada estimada', 'Est. arrival')}
                      </p>
                      <p className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white mt-0.5">
                        {selectedLiveBus.estimated_arrival_time}
                        {selectedLiveBus.actual_arrival_time && (
                          <span className="ml-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                            · Real {selectedLiveBus.actual_arrival_time}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {tr('Velocidad', 'Speed')}
                      </p>
                      <p className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white mt-0.5">
                        {formatSpeed(selectedLiveBus.speed_kmh)}
                      </p>
                    </div>
                    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {tr('Ocupación', 'Occupancy')}
                      </p>
                      <p className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white mt-0.5">
                        {selectedBusOccupied}/{selectedLiveBus.total_seats || 40}
                      </p>
                    </div>
                  </div>

                  {/* Recorded Stops & Detentions Timeline */}
                  {selectedLiveBus.stop_events && selectedLiveBus.stop_events.length > 0 && (
                    <div
                      data-testid="map-bus-stop-events"
                      className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 p-2.5 space-y-1.5"
                    >
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <Timer className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                        {tr('Paradas y detenciones registradas', 'Recorded stops & detentions')} (
                        {selectedLiveBus.stop_events.length})
                      </p>
                      <div className="space-y-1">
                        {selectedLiveBus.stop_events.map((ev, i) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => setFocusPoint({ lat: ev.lat, lng: ev.lng })}
                            className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 hover:border-amber-400 text-left flex items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <span className="font-mono-tabular font-bold text-amber-700 dark:text-amber-400 mr-1.5">
                                P{i + 1}
                              </span>
                              <span className="font-bold text-slate-900 dark:text-white">
                                {ev.stop_name}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400 ml-1">
                                ({ev.municipality})
                              </span>
                            </div>
                            <span className="font-mono-tabular font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                              {ev.arrival_time} · {ev.dwell_minutes} min
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                      <Navigation className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                      {tr('Seguir bus (cada 4s)', 'Follow bus (every 4s)')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={followBus}
                      data-testid="map-follow-bus-toggle"
                      onClick={() => {
                        const next = !followBus;
                        setFollowBus(next);
                        if (next && selectedLiveBus) {
                          setPanTarget({ lat: selectedLiveBus.lat, lng: selectedLiveBus.lng });
                        }
                      }}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        followBus ? 'bg-[var(--role-primary)]' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          followBus ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  {!isDriverRole && (
                    <button
                      type="button"
                      disabled={selectedLiveBus.is_full}
                      data-testid="map-floating-reserve-btn"
                      onClick={() => openWizardForBus(selectedLiveBus.dispatch_id)}
                      className="w-full py-2.5 px-4 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 min-h-[42px] transition-colors"
                    >
                      <span>
                        {selectedLiveBus.is_full
                          ? tr('Bus con Cupo Lleno', 'Bus at Full Capacity')
                          : tr('Elegir Sillas / Comprar QR', 'Pick Seats / Buy QR')}
                      </span>
                      {!selectedLiveBus.is_full && <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />}
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* WCAG Accessible List + City-by-City Stops + Interleaved Schedule */
            <div className="flex-1 overflow-y-auto p-4 lg:p-6 pb-28 bg-[#F8FAFC] dark:bg-[#0B1120] space-y-5">
              {/* Interleaved Departures Schedule */}
              <div
                data-testid="corridor-interleaved-schedule"
                className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                      {tr('Horarios Intercalados por Flota', 'Interleaved Fleet Timetable')}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {tr('Jornada', 'Shift')} {shiftConfig.shift_start} – {shiftConfig.shift_end} ·{' '}
                      {tr('Frecuencia cada', 'Every')} {shiftConfig.interval_minutes} min
                    </p>
                  </div>
                  <span className="font-mono-tabular text-xs font-bold text-[var(--role-soft-text)] dark:text-slate-200">
                    {interleavedSlots.length} turnos
                  </span>
                </div>
                <div className="grid sm:grid-cols-3 gap-2">
                  {interleavedSlots.slice(0, 6).map((slot) => (
                    <div
                      key={slot.slot_number}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white">
                          {slot.departure_time} → {slot.estimated_arrival_time}
                        </span>
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: slot.route_color }}
                        />
                      </div>
                      <p className="font-bold text-slate-800 dark:text-slate-200 truncate">
                        {slot.company}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {slot.service_pattern} · {slot.route_code}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {frequencies && (
                <div
                  data-testid="corridor-frequencies-panel"
                  className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                      {tr('Frecuencias del Corredor', 'Corridor Frequencies')} · {activeRoute.code}
                    </h2>
                    <span className="font-mono-tabular text-xs font-bold text-[var(--role-soft-text)] dark:text-slate-200">
                      {Math.max(frequencies.active_buses_count, mergedCorridorBuses.length)} buses ·{' '}
                      {formatSpeed(frequencies.avg_corridor_speed_kmh)}
                    </span>
                  </div>
                  {Array.isArray(frequencies.dispatches) && frequencies.dispatches.length > 0 && (
                    <div className="grid sm:grid-cols-2 gap-2">
                      {frequencies.dispatches.slice(0, 4).map((d) => (
                        <div
                          key={d.id}
                          className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-mono-tabular font-bold text-slate-900 dark:text-white truncate">
                              {d.plate} · {d.internal_number}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {d.departure_time} · {d.location_status}
                            </p>
                          </div>
                          <span
                            className={`font-mono-tabular text-[11px] font-bold shrink-0 ${
                              d.headway_warning
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-[#16A34A] dark:text-emerald-400'
                            }`}
                          >
                            +{formatDurationMinSec(d.seconds_since_last)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Detailed Official Stops by City / Municipality */}
              <div className="space-y-3" data-testid="official-stops-by-city">
                <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  {tr('Paradas Oficiales por Ciudad y Municipio', 'Official Stops by City & Municipality')}
                </h2>
                <div className="grid sm:grid-cols-2 gap-3">
                  {officialStopsByCity.map((group) => (
                    <div
                      key={group.municipality}
                      className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                          {group.municipality}
                        </h3>
                        <span className="font-mono-tabular text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {group.stops.length} paradas
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {group.stops.map((st) => (
                          <button
                            key={`${st.id}-${st.route_code}`}
                            type="button"
                            onClick={() => {
                              setSelectedStopId(st.id);
                              setFocusPoint({ lat: st.lat, lng: st.lng });
                              setViewMode('map');
                            }}
                            className="w-full p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 hover:border-slate-400 text-left flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-900 dark:text-white truncate">
                                {st.name}
                              </p>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                {st.route_code} · {formatBoardingPolicyLabel(st.boarding_policy)}
                              </p>
                            </div>
                            <span className="font-mono-tabular text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0">
                              +{st.eta_offset_min ?? 0}m
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Quick Stop Selector Strip under Map */}
          <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-3 py-2 overflow-x-auto">
            <div className="flex items-center gap-1.5 min-w-max">
              {displayedStops.map((stop) => {
                const isSelected = stop.id === selectedStop?.id;
                return (
                  <button
                    key={stop.id}
                    type="button"
                    onClick={() => {
                      setSelectedStopId(stop.id);
                      setFocusPoint({ lat: stop.lat, lng: stop.lng });
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap min-h-[34px] ${
                      isSelected
                        ? 'bg-[var(--role-primary)] text-white dark:border dark:border-slate-600/80'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {stop.name}
                    <span className="ml-1 opacity-70 text-[10px]">({stop.municipality})</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Column: Driver Navigation Panel vs Passenger/Staff Dispatches Panel */}
        {isDriverRole ? (
          <section
            data-testid="driver-navigation-panel"
            className="lg:col-span-5 xl:col-span-5 bg-white dark:bg-slate-900 flex flex-col overflow-y-auto"
            aria-label={tr('Navegación del conductor', 'Driver navigation panel')}
          >
            <div className="p-5 lg:p-6 pb-28 space-y-5">
              <div className="rounded-2xl bg-[var(--role-primary)] text-white p-5 space-y-3 border border-white/15">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-white/80">
                      {tr('Unidad en Navegación', 'Active Bus Unit')}
                    </p>
                    <h1 className="font-display text-xl font-extrabold mt-0.5">
                      {driverOwnBus.plate}{' '}
                      <span className="text-sm font-semibold text-white/85">
                        · {driverOwnBus.internal_number}
                      </span>
                    </h1>
                    <p className="text-xs text-white/80 mt-0.5">
                      {activeRoute.code} · {activeRoute.origin} → {activeRoute.destination}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFollowBus((prev) => !prev);
                      setFocusPoint({ lat: driverOwnBus.lat, lng: driverOwnBus.lng });
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                      followBus
                        ? 'bg-white text-amber-900 border-white'
                        : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                    }`}
                  >
                    {followBus ? tr('Siguiendo', 'Following') : tr('Seguir Bus', 'Follow Bus')}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/15">
                  <div>
                    <p className="text-[10px] uppercase text-white/75 font-bold flex items-center gap-1">
                      <Gauge className="w-3 h-3" aria-hidden="true" />
                      {tr('Velocidad', 'Speed')}
                    </p>
                    <p className="font-mono-tabular font-extrabold text-sm mt-0.5">
                      {formatSpeed(driverOwnBus.speed_kmh)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-white/75 font-bold flex items-center gap-1">
                      <Compass className="w-3 h-3" aria-hidden="true" />
                      {tr('Rumbo', 'Heading')}
                    </p>
                    <p className="font-mono-tabular font-extrabold text-sm mt-0.5">
                      {headingToCardinal(driverOwnBus.heading)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-white/75 font-bold flex items-center gap-1">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      {tr('ETA Próximo', 'Next ETA')}
                    </p>
                    <p className="font-mono-tabular font-extrabold text-sm mt-0.5">~4 min</p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                  <h2 className="text-xs font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400">
                    {tr('Paraderos del Corredor', 'Corridor Checkpoints')} ({activeRoute.stops.length})
                  </h2>
                </div>
                <ol className="space-y-2">
                  {activeRoute.stops.map((stop, index) => {
                    const isSelected = stop.id === selectedStop?.id;
                    return (
                      <li key={stop.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStopId(stop.id);
                            setFocusPoint({ lat: stop.lat, lng: stop.lng });
                          }}
                          className={`w-full p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                            isSelected
                              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700'
                              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-7 h-7 rounded-full bg-[var(--role-primary)] text-white font-mono-tabular text-xs font-extrabold flex items-center justify-center shrink-0">
                              {index + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {stop.name}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {stop.municipality} · +{stop.eta_offset_min ?? 0} min ·{' '}
                                {formatBoardingPolicyLabel(stop.boarding_policy)}
                              </p>
                            </div>
                          </div>
                          <span className="font-mono-tabular text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
                            {stop.code}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </div>
          </section>
        ) : (
          <section
            className="lg:col-span-5 xl:col-span-5 bg-white dark:bg-slate-900 flex flex-col overflow-y-auto"
            aria-label={t.map.upcomingDispatches}
          >
            <div className="p-5 lg:p-6 pb-28 space-y-5">
              {/* Stop Header */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-display text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <MapPin className="w-5 h-5 text-[#DC2626] shrink-0" aria-hidden="true" />
                      <span>{selectedStop?.name}</span>
                    </h1>
                    <span className="text-[11px] font-mono-tabular font-semibold text-slate-500 dark:text-slate-400">
                      {selectedStop?.municipality}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                    {selectedStop?.direction_label} ·{' '}
                    <span className="font-semibold text-[#16A34A] dark:text-emerald-400">
                      {formatBoardingPolicyLabel(selectedStop?.boarding_policy)}
                    </span>
                  </p>
                </div>
              </div>

              {/* Dynamic Real-Time ETA to Passenger's Selected Stop + 2-Stops Proximity Alert */}
              {passengerStopEta && (
                <div
                  data-testid="passenger-stop-eta-card"
                  className={`rounded-2xl border p-4 space-y-2.5 transition-colors ${
                    passengerStopEta.is_two_stops_or_closer || passengerStopEta.stops_away === 0
                      ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        {tr('ETA dinámico a tu paradero', 'Live ETA to your stop')}
                      </p>
                      <p className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5 truncate">
                        {passengerStopEta.plate} · {passengerStopEta.company}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        {passengerStopEta.route_name} · {passengerStopEta.distance_km} km
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        data-testid="passenger-stop-eta-minutes"
                        className="font-mono-tabular font-extrabold text-xl leading-none text-[var(--role-primary)] dark:text-emerald-400"
                      >
                        ~{passengerStopEta.eta_minutes} min
                      </p>
                      <p className="text-[11px] font-mono-tabular font-bold text-slate-600 dark:text-slate-300 mt-1">
                        {passengerStopEta.stops_away === 0
                          ? tr('Llegando al paradero', 'Arriving at stop')
                          : passengerStopEta.stops_away === 1
                            ? tr('A 1 parada', '1 stop away')
                            : tr(
                                `A ${passengerStopEta.stops_away} paradas`,
                                `${passengerStopEta.stops_away} stops away`
                              )}
                      </p>
                    </div>
                  </div>

                  {(passengerStopEta.is_two_stops_or_closer ||
                    passengerStopEta.stops_away === 0) && (
                    <div
                      role="status"
                      data-testid="passenger-two-stops-alert"
                      className="rounded-xl bg-amber-600 text-white px-3 py-2 flex items-center gap-2 text-xs font-extrabold shadow-xs"
                    >
                      <BellRing className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        {passengerStopEta.stops_away === 0
                          ? tr(
                              `¡Tu bus (${passengerStopEta.plate}) está llegando a ${passengerStopEta.stop_name}!`,
                              `Your bus (${passengerStopEta.plate}) is arriving at ${passengerStopEta.stop_name}!`
                            )
                          : tr(
                              `¡Prepárate para abordar! Tu bus (${passengerStopEta.plate}) está a ${passengerStopEta.stops_away} ${passengerStopEta.stops_away === 1 ? 'parada' : 'paradas'} de distancia (~${passengerStopEta.eta_minutes} min).`,
                              `Get ready to board! Your bus (${passengerStopEta.plate}) is ${passengerStopEta.stops_away} stop(s) away (~${passengerStopEta.eta_minutes} min).`
                            )}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Section Title */}
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <h2 className="text-xs font-bold tracking-wider uppercase text-slate-500 dark:text-slate-400">
                  {t.map.upcomingDispatches} ({mergedCorridorBuses.length})
                </h2>
                <span className="text-xs font-semibold text-[#16A34A] dark:text-emerald-400">
                  {loadingEta || syncing ? '...' : t.map.realtimeUpdated}
                </span>
              </div>

              {mergedCorridorBuses.length === 0 ? (
                <div
                  data-testid="map-empty-dispatches"
                  className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-center space-y-3"
                >
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    {t.map.noSeatsAvailable}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setOnlyWithSeats(false);
                      setFleetRouteFilter('all');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    {tr('Ver todos los despachos', 'Show all dispatches')}
                  </button>
                </div>
              ) : (
                <div className="space-y-3.5" data-testid="corridor-dispatches-list">
                  {mergedCorridorBuses.map((bus, index) => {
                    const isFirstAvailable = index === 0 && !bus.is_full;
                    const isSelectedCard = selectedBusId === bus.dispatch_id;
                    return (
                      <article
                        key={bus.dispatch_id}
                        data-testid={`map-bus-card-${bus.dispatch_id}`}
                        onClick={() => {
                          const marker = realMapMarkers.find(
                            (m) => m.dispatch_id === bus.dispatch_id
                          );
                          setSelectedBusId(bus.dispatch_id);
                          if (marker) {
                            setFocusPoint({ lat: marker.lat, lng: marker.lng });
                          }
                        }}
                        className={`rounded-2xl border p-4 transition-all cursor-pointer ${
                          isSelectedCard
                            ? 'bg-slate-50 dark:bg-slate-800 border-slate-900 dark:border-white ring-1 ring-slate-900/15 dark:ring-white/20'
                            : isFirstAvailable
                              ? 'bg-[var(--role-soft-bg)] dark:bg-slate-800/80 border-[var(--role-border)] dark:border-slate-600 hover:border-slate-400'
                              : 'bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0 text-left flex-1">
                            <div
                              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white"
                              style={{
                                backgroundColor: bus.is_full ? '#94A3B8' : bus.route_color,
                              }}
                            >
                              <Bus className="w-5 h-5" aria-hidden="true" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="font-mono-tabular font-extrabold text-base text-slate-900 dark:text-white">
                                  {bus.plate}
                                </h3>
                                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                                  {bus.company}
                                  {bus.internal_number && bus.internal_number !== '#000'
                                    ? ` ${bus.internal_number}`
                                    : ''}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                                {bus.route_code} · {tr('Salida', 'Dep.')}{' '}
                                <span className="font-mono-tabular font-semibold">
                                  {bus.departure_time}
                                </span>{' '}
                                · {tr('Llegada', 'Arr.')}{' '}
                                <span className="font-mono-tabular font-semibold">
                                  {bus.estimated_arrival_time}
                                </span>
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <p
                              className={`font-mono-tabular font-extrabold text-lg leading-none ${
                                bus.is_full
                                  ? 'text-slate-700 dark:text-slate-400'
                                  : bus.eta_minutes !== null && bus.eta_minutes <= 6
                                    ? 'text-[#16A34A] dark:text-emerald-400'
                                    : 'text-slate-900 dark:text-white'
                              }`}
                            >
                              {bus.eta_minutes !== null ? `${bus.eta_minutes} min` : bus.departure_time}
                            </p>
                            {bus.is_full ? (
                              <span className="inline-block mt-1 px-2 py-0.5 rounded-md bg-[#DC2626] text-white text-[10px] font-bold tracking-wide uppercase">
                                {t.map.fullCapacity}
                              </span>
                            ) : (
                              <span
                                className={`inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${
                                  bus.is_alternate_route
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                    : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                }`}
                              >
                                {bus.is_alternate_route ? 'Alterna' : bus.status_label}
                              </span>
                            )}
                          </div>
                        </div>

                        {bus.is_alternate_route && (
                          <div className="mt-2.5 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-center gap-1.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                            <GitBranch className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {bus.alternate_route_label || 'Operando por variante alterna'}
                            </span>
                          </div>
                        )}

                        {bus.signal_attenuated && (
                          <div className="mt-2.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-1.5 text-xs font-medium">
                            <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {tr(
                                `Último reporte hace ${Math.max(1, Math.round(bus.last_report_seconds_ago / 60))} min`,
                                `Last signal ${Math.max(1, Math.round(bus.last_report_seconds_ago / 60))} min ago`
                              )}
                            </span>
                          </div>
                        )}

                        <div className="mt-3.5 pt-3 border-t border-slate-200/70 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                              {bus.available_seats}
                            </span>{' '}
                            {t.map.freeSeats} ·{' '}
                            <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                              {formatCOP(bus.fare_cop)}
                            </span>
                            {bus.stop_events_count > 0 && (
                              <span className="ml-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                                · {bus.stop_events_count} paradas reg.
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const marker = realMapMarkers.find(
                                  (m) => m.dispatch_id === bus.dispatch_id
                                );
                                setSelectedBusId(bus.dispatch_id);
                                if (marker) {
                                  setFocusPoint({ lat: marker.lat, lng: marker.lng });
                                }
                              }}
                              className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[38px] whitespace-nowrap"
                            >
                              {tr('Ver ruta', 'View route')}
                            </button>
                            {!bus.is_full && (
                              <button
                                type="button"
                                data-testid={`buy-qr-btn-${bus.dispatch_id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openWizardForBus(bus.dispatch_id);
                                }}
                                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap min-h-[38px] ${
                                  isFirstAvailable
                                    ? 'bg-[var(--role-primary)] text-white hover:bg-[var(--role-primary-hover)]'
                                    : 'bg-[var(--role-soft-bg)] dark:bg-slate-800 border border-[var(--role-border)] dark:border-slate-600 text-[var(--role-soft-text)] dark:text-slate-100 hover:opacity-90'
                                }`}
                              >
                                <span>{tr('Comprar QR', 'Buy QR')}</span>
                                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Boarding Guarantee Info Note */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <Info className="w-4 h-4 text-[var(--role-soft-text)] dark:text-slate-200 shrink-0 mt-0.5" aria-hidden="true" />
                <p>{t.map.boardingNote}</p>
              </div>
            </div>
          </section>
        )}
      </div>

      {!isDriverRole && (
        <TicketPurchaseWizardModal
          open={wizardOpen}
          onClose={() => {
            setWizardOpen(false);
            setWizardInitialDispatchId(null);
            setWizardInitialStep(1);
          }}
          activeRoute={activeRoute}
          liveBuses={realMapMarkers}
          initialDispatchId={wizardInitialDispatchId}
          initialStep={wizardInitialStep}
          onTicketPurchased={(ticket) => {
            setWizardOpen(false);
            setWizardInitialDispatchId(null);
            setWizardInitialStep(1);
            onTicketPurchased?.(ticket);
          }}
        />
      )}
    </div>
  );
}
