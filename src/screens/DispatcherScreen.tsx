import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Bus,
  CalendarClock,
  Check,
  CheckSquare,
  ClipboardCheck,
  Clock,
  FileText,
  GitBranch,
  MapPin,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Ticket,
  Timer,
  UserCheck,
  Wallet,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { BoxOfficeSaleModal } from '../components/BoxOfficeSaleModal';
import { LeafletMap } from '../components/LeafletMap';
import { OperationalTelemetryAlertsBanner } from '../components/OperationalTelemetryAlertsBanner';
import { useLanguage } from '../context/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import {
  getCachedDriversCatalog,
  getCachedFleetVehicles,
  getDispatchFrequencies,
  getDriversCatalog,
  getFleetVehicles,
} from '../services/api';
import type {
  DriverOption,
  FrequencyResponse,
  LatLng,
  LiveBus,
  MapRouteOverlay,
  MasterRoute,
  Vehicle,
  VehiclePreopChecklist,
} from '../types/viacol';
import { computeWaybillSettlement } from '../utils/operationsAdvancedLogic';
import {
  buildInterleavedSchedule,
  fetchOsrmRoadPolyline,
  getRouteById,
  ROUTE_ID_VARIANTE,
} from '../utils/routeGeometry';
import {
  detectOperationalTelemetryAlerts,
  type OperationalTelemetryAlert,
} from '../utils/telematicsLogic';
import { evaluateHeadway, formatCOP } from '../utils/transitLogic';
import {
  createApprovedPreopChecklist,
  createEmptyPreopChecklist,
  PREOP_CHECKLIST_ITEMS,
  validatePreopChecklist,
} from '../utils/viacolStoreLogic';

interface DispatcherScreenProps {
  routes: MasterRoute[];
  activeRoute: MasterRoute;
  buses: LiveBus[];
  operationalAlerts?: OperationalTelemetryAlert[];
  onDispatchCreated: () => void;
  onOpenTicketSale: (dispatchId: string) => void;
  onOpenBayCongestionAlert: () => void;
}

const DEFAULT_TERMINAL_VEHICLES: Vehicle[] = [
  {
    id: 'veh-klm-321',
    plate: 'KLM-321',
    internal_number: '#321',
    capacity: 40,
    company: 'Flota Sabana S.A.',
    line_name: 'Facatativá – Portal Calle 13',
    fare_cop: 8500,
    status: 'disponible',
    assigned_driver: 'Jorge Ramírez',
  },
  {
    id: 'veh-rqt-715',
    plate: 'RQT-715',
    internal_number: '#715',
    capacity: 40,
    company: 'Expreso Cundinamarca',
    line_name: 'Facatativá – Portal 80',
    fare_cop: 9000,
    status: 'disponible',
    assigned_driver: 'Andrés Castillo',
  },
  {
    id: 'veh-fct-618',
    plate: 'FCT-618',
    internal_number: '#618',
    capacity: 40,
    company: 'Cootransfaca Ltda.',
    line_name: 'Variante Sabana – Portal Calle 13',
    fare_cop: 8500,
    status: 'disponible',
    assigned_driver: 'Héctor Patiño',
  },
];

const DEFAULT_TERMINAL_DRIVERS: DriverOption[] = [
  {
    id: 'drv-jorge-ramirez',
    username: 'conductor_jorge',
    full_name: 'Jorge Ramírez',
    license_label: 'Lic. C2 · Vigente 2028',
    available: true,
  },
  {
    id: 'drv-andres-castillo',
    username: 'conductor_andres',
    full_name: 'Andrés Castillo',
    license_label: 'Lic. C3 · Vigente 2029',
    available: true,
  },
  {
    id: 'drv-hector-patino',
    username: 'conductor_hector',
    full_name: 'Héctor Patiño',
    license_label: 'Lic. C2 · Vigente 2027',
    available: true,
  },
];

function getInitialVehicles(): Vehicle[] {
  const cached = getCachedFleetVehicles();
  return cached.length > 0 ? cached : DEFAULT_TERMINAL_VEHICLES;
}

function getInitialDrivers(): DriverOption[] {
  const cached = getCachedDriversCatalog();
  return cached.length > 0 ? cached : DEFAULT_TERMINAL_DRIVERS;
}

export function DispatcherScreen({
  routes,
  activeRoute,
  buses,
  operationalAlerts,
  onDispatchCreated,
  onOpenTicketSale,
  onOpenBayCongestionAlert,
}: DispatcherScreenProps) {
  const { settings, resolvedTheme, formatSpeed } = useSettings();
  const { tr } = useLanguage();
  const {
    despachosActivos,
    tiquetesEmitidos,
    boardingLogs,
    pendingYardBuses,
    shiftConfig,
    mechanicalTransfers,
    dispatchRecords,
    dispatchNewBus,
    dispatchPendingYardBus,
    reorderPendingYardBus,
    transferBusMechanical,
    updateShiftConfig,
    getLiveBusesForStops,
    syncWithBackend,
  } = useViaColStore();

  const targetHeadwayMinutes = settings.targetHeadwayMinutes || shiftConfig.interval_minutes || 8;
  const [selectedRouteId, setSelectedRouteId] = useState(routes[0]?.id || activeRoute.id);
  const [vehicles, setVehicles] = useState<Vehicle[]>(() => getInitialVehicles());
  const [drivers, setDrivers] = useState<DriverOption[]>(() => getInitialDrivers());
  const [frequencies, setFrequencies] = useState<FrequencyResponse | null>(null);
  const [boxOfficeOpen, setBoxOfficeOpen] = useState(false);

  const [selectedVehicleId, setSelectedVehicleId] = useState(() => {
    const initial = getInitialVehicles();
    return (initial.find((v) => v.status === 'disponible') || initial[0])?.id || '';
  });
  const [selectedDriverId, setSelectedDriverId] = useState(() => {
    const initial = getInitialDrivers();
    return initial[0]?.id || '';
  });
  const [modality, setModality] = useState<'inmediata' | 'programada'>('inmediata');
  const [scheduledTime, setScheduledTime] = useState('10:15');
  const [useAlternateRoute, setUseAlternateRoute] = useState(false);

  // Mandatory Pre-Operational Vehicle Condition Checklist
  const [preopChecklist, setPreopChecklist] = useState<VehiclePreopChecklist>(() =>
    createEmptyPreopChecklist()
  );

  // Interactive selection for "Despachos actuales" -> focuses map & opens detail panel
  const [focusedDispatchId, setFocusedDispatchId] = useState<string | null>(null);
  const [mapFocusPoint, setMapFocusPoint] = useState<LatLng | null>(null);
  const [roadPolylinesByRouteId, setRoadPolylinesByRouteId] = useState<Record<string, LatLng[]>>({});

  // Selected active bus for "Buses activos para la ruta" & Planilla Digital del Conductor
  const [selectedWaybillDispatchId, setSelectedWaybillDispatchId] = useState<string>(
    () => despachosActivos[0]?.dispatch_id || ''
  );

  // Per-pending-yard-bus inline routing assignments
  const [yardDrafts, setYardDrafts] = useState<
    Record<string, { route_id: string; driver_name: string; departure_time: string; preop_ok: boolean }>
  >({});

  const [elapsedSeconds, setElapsedSeconds] = useState(220);
  const [submitting, setSubmitting] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Mechanical breakdown transfer ("Trasbordo Rápido / Relevo Mecánico") modal state
  const [transferSourceDispatchId, setTransferSourceDispatchId] = useState<string | null>(null);
  const [transferTargetYardId, setTransferTargetYardId] = useState<string>('');
  const [transferReason, setTransferReason] = useState<string>(
    'Novedad mecánica en corredor · Relevo inmediato'
  );

  useEffect(() => {
    if (routes.length > 0 && !routes.some((r) => r.id === selectedRouteId)) {
      setSelectedRouteId(routes[0].id);
    }
  }, [routes, selectedRouteId]);

  // Keep selectedWaybillDispatchId valid as dispatches update
  useEffect(() => {
    if (
      despachosActivos.length > 0 &&
      !despachosActivos.some((d) => d.dispatch_id === selectedWaybillDispatchId)
    ) {
      setSelectedWaybillDispatchId(despachosActivos[0].dispatch_id);
    }
  }, [despachosActivos, selectedWaybillDispatchId]);

  // Fetch road-snapped OSRM polylines for all corridors
  useEffect(() => {
    let active = true;
    routes.forEach((route) => {
      void fetchOsrmRoadPolyline(route.id, route.stops, route.polyline).then((pts) => {
        if (!active) return;
        setRoadPolylinesByRouteId((prev) =>
          prev[route.id] === pts ? prev : { ...prev, [route.id]: pts }
        );
      });
    });
    return () => {
      active = false;
    };
  }, [routes]);

  const loadDispatchData = async () => {
    try {
      const [vehRes, drvRes, freqRes] = await Promise.allSettled([
        getFleetVehicles(),
        getDriversCatalog(),
        getDispatchFrequencies(selectedRouteId),
        syncWithBackend(selectedRouteId),
      ]);

      if (vehRes.status === 'fulfilled' && vehRes.value.length > 0) {
        setVehicles(vehRes.value);
        setSelectedVehicleId((prev) => {
          if (prev && vehRes.value.some((v) => v.id === prev)) return prev;
          const firstAvail = vehRes.value.find((v) => v.status === 'disponible') || vehRes.value[0];
          return firstAvail?.id || '';
        });
      }

      if (drvRes.status === 'fulfilled' && drvRes.value.length > 0) {
        setDrivers(drvRes.value);
        setSelectedDriverId((prev) => {
          if (prev && drvRes.value.some((d) => d.id === prev)) return prev;
          return drvRes.value[0]?.id || '';
        });
      }

      if (freqRes.status === 'fulfilled') {
        setFrequencies(freqRes.value);
        setElapsedSeconds(freqRes.value.last_dispatch_seconds_ago);
      }
    } catch {
      // Preserve shared store & catalogs
    }
  };

  useEffect(() => {
    void loadDispatchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRouteId]);

  useEffect(() => {
    const id = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const headway = evaluateHeadway(elapsedSeconds, targetHeadwayMinutes * 60);
  const selectedRouteObj = getRouteById(selectedRouteId, routes);
  const selectedVehicleObj = vehicles.find((v) => v.id === selectedVehicleId);
  const selectedDriverObj = drivers.find((d) => d.id === selectedDriverId);
  const preopValidation = useMemo(
    () => validatePreopChecklist(preopChecklist),
    [preopChecklist]
  );

  const focusedDispatch = useMemo(
    () => despachosActivos.find((d) => d.dispatch_id === focusedDispatchId) || null,
    [despachosActivos, focusedDispatchId]
  );

  const selectedWaybillBus = useMemo(
    () =>
      despachosActivos.find((d) => d.dispatch_id === selectedWaybillDispatchId) ||
      despachosActivos[0] ||
      null,
    [despachosActivos, selectedWaybillDispatchId]
  );

  const selectedWaybillSettlement = useMemo(
    () =>
      selectedWaybillBus
        ? computeWaybillSettlement(selectedWaybillBus, tiquetesEmitidos, boardingLogs)
        : null,
    [selectedWaybillBus, tiquetesEmitidos, boardingLogs]
  );

  const transferSourceBus = useMemo(
    () =>
      transferSourceDispatchId
        ? despachosActivos.find((d) => d.dispatch_id === transferSourceDispatchId) || null
        : null,
    [despachosActivos, transferSourceDispatchId]
  );

  const liveMapBuses: LiveBus[] = useMemo(
    () => getLiveBusesForStops(selectedRouteObj.stops),
    [getLiveBusesForStops, selectedRouteObj.stops]
  );

  const effectiveOperationalAlerts = useMemo(() => {
    if (operationalAlerts && operationalAlerts.length > 0) return operationalAlerts;
    const fleetToCheck = liveMapBuses.length > 0 ? liveMapBuses : buses;
    const allStops = routes.flatMap((r) => r.stops);
    return detectOperationalTelemetryAlerts(fleetToCheck, allStops, {}, Date.now(), routes).alerts;
  }, [operationalAlerts, liveMapBuses, buses, routes]);

  const handleOpenMechanicalTransfer = (dispatchId: string) => {
    setConflictError(null);
    setSuccessMsg(null);
    setTransferSourceDispatchId(dispatchId);
    const source = despachosActivos.find((d) => d.dispatch_id === dispatchId);
    const sameCompanyRelief = pendingYardBuses.find(
      (y) => source && y.company.toLowerCase() === source.company.toLowerCase()
    );
    setTransferTargetYardId(sameCompanyRelief?.id || pendingYardBuses[0]?.id || '');
    setTransferReason('Novedad mecánica / Varada en corredor · Relevo garantizado $0 COP');
  };

  const handleConfirmMechanicalTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferSourceDispatchId || !transferTargetYardId) {
      setConflictError(
        tr(
          'Selecciona una unidad de relevo disponible en patio para ejecutar el trasbordo.',
          'Select an available relief bus in yard to execute the transfer.'
        )
      );
      return;
    }

    const res = transferBusMechanical({
      source_dispatch_id: transferSourceDispatchId,
      replacement_yard_bus_id: transferTargetYardId,
      reason: transferReason,
    });

    if (!res.ok || !res.record) {
      setConflictError(res.error || tr('No se pudo realizar el trasbordo.', 'Transfer failed.'));
      return;
    }

    setTransferSourceDispatchId(null);
    setFocusedDispatchId(res.record.target_dispatch_id);
    setSelectedWaybillDispatchId(res.record.target_dispatch_id);
    setSuccessMsg(
      tr(
        `✓ Trasbordo mecánico ejecutado: ${res.record.source_plate} → ${res.record.target_plate}. ${res.record.passengers_transferred} sillas y ${res.record.tickets_transferred} tiquetes QR transferidos sin cobro adicional ($0 COP).`,
        `✓ Mechanical transfer completed: ${res.record.source_plate} → ${res.record.target_plate}. ${res.record.passengers_transferred} seats and ${res.record.tickets_transferred} QR tickets transferred at $0 COP.`
      )
    );
    onDispatchCreated();
  };

  const mapRouteOverlays: MapRouteOverlay[] = useMemo(() => {
    const focusRouteId = focusedDispatch?.route_id || null;
    return routes.map((rt) => ({
      id: rt.id,
      route_id: rt.id,
      label: `${rt.code} · ${rt.origin} → ${rt.destination}`,
      company: rt.fleet_company || 'Flota Sabana S.A.',
      color: rt.route_color || '#1D4ED8',
      polyline: roadPolylinesByRouteId[rt.id] || rt.polyline,
      is_alternate: rt.id === ROUTE_ID_VARIANTE || rt.service_pattern === 'Variante',
      is_selected: focusRouteId ? rt.id === focusRouteId : true,
      is_dimmed: Boolean(focusRouteId && rt.id !== focusRouteId),
    }));
  }, [routes, roadPolylinesByRouteId, focusedDispatch?.route_id]);

  const interleavedSchedule = useMemo(
    () =>
      buildInterleavedSchedule(
        shiftConfig,
        routes,
        [...despachosActivos.map((d) => d.plate), ...pendingYardBuses.map((p) => p.plate)],
        8
      ),
    [shiftConfig, routes, despachosActivos, pendingYardBuses]
  );

  const handleTogglePreopItem = (
    key: keyof Pick<
      VehiclePreopChecklist,
      | 'frenos'
      | 'luces'
      | 'llantas'
      | 'niveles'
      | 'aseo'
      | 'soat_vigente'
      | 'tecnomecanica_vigente'
    >
  ) => {
    setPreopChecklist((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
    setConflictError(null);
  };

  const handleApproveAllPreop = () => {
    setPreopChecklist(createApprovedPreopChecklist('Despachador Terminal Facatativá'));
    setConflictError(null);
  };

  const handleAuthorizeDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    setConflictError(null);
    setSuccessMsg(null);

    if (!selectedVehicleId || !selectedDriverId) {
      setConflictError(
        tr('Selecciona un vehículo y un conductor en turno.', 'Select a vehicle and an on-duty driver.')
      );
      return;
    }

    if (!preopValidation.approved) {
      setConflictError(
        tr(
          `Debes completar la verificación preoperacional antes de despachar. Faltan: ${preopValidation.missingLabels.join(', ')}.`,
          `Complete the pre-operational check before dispatching. Missing: ${preopValidation.missingLabels.join(', ')}.`
        )
      );
      return;
    }

    setSubmitting(true);
    try {
      const created = dispatchNewBus({
        route_id: selectedRouteObj.id,
        route_name: selectedRouteObj.name,
        vehicle_id: selectedVehicleId,
        plate: selectedVehicleObj?.plate || 'BUS-401',
        internal_number: selectedVehicleObj?.internal_number,
        company: selectedVehicleObj?.company || selectedRouteObj.fleet_company || 'Flota Sabana S.A.',
        driver_id: selectedDriverId,
        driver_name: selectedDriverObj?.full_name || 'Conductor en turno',
        driver_username: selectedDriverObj?.username,
        driver_license: selectedDriverObj?.license_label,
        modality,
        departure_time: modality === 'programada' ? scheduledTime : undefined,
        scheduled_time: modality === 'programada' ? scheduledTime : undefined,
        total_seats: selectedVehicleObj?.capacity || 40,
        fare_cop: selectedVehicleObj?.fare_cop || selectedRouteObj.base_fare_cop || 8500,
        is_alternate_route: useAlternateRoute || selectedRouteObj.id === ROUTE_ID_VARIANTE,
        preop_checklist: {
          ...preopChecklist,
          approved_at: new Date().toISOString(),
        },
      });

      setElapsedSeconds(0);
      setVehicles((prev) =>
        prev.map((v) => (v.id === selectedVehicleId ? { ...v, status: 'en_ruta' } : v))
      );
      setFocusedDispatchId(created.dispatch_id);
      setSelectedWaybillDispatchId(created.dispatch_id);
      setMapFocusPoint({ lat: created.lat, lng: created.lng });
      setPreopChecklist(createEmptyPreopChecklist());
      setSuccessMsg(
        tr(
          `✓ Bus ${created.plate} despachado con estado óptimo aprobado y planilla ${created.driver_planilla?.planilla_number}.`,
          `✓ Bus ${created.plate} dispatched with optimal condition approved and waybill ${created.driver_planilla?.planilla_number}.`
        )
      );
      onDispatchCreated();
    } finally {
      setSubmitting(false);
    }
  };

  const handleDispatchFromYard = (yardBusId: string) => {
    const bus = pendingYardBuses.find((b) => b.id === yardBusId);
    if (!bus) return;
    const draft = yardDrafts[yardBusId] || {
      route_id: bus.default_route_id,
      driver_name: bus.suggested_driver_name,
      departure_time: bus.suggested_departure_time,
      preop_ok: false,
    };

    if (!draft.preop_ok) {
      setConflictError(
        tr(
          `Confirma el estado óptimo preoperacional del bus ${bus.plate} antes de despacharlo desde patio.`,
          `Confirm optimal pre-operational condition for bus ${bus.plate} before yard dispatch.`
        )
      );
      return;
    }

    setConflictError(null);
    const created = dispatchPendingYardBus(yardBusId, {
      route_id: draft.route_id,
      driver_name: draft.driver_name,
      departure_time: draft.departure_time,
      modality: 'inmediata',
      is_alternate_route: draft.route_id === ROUTE_ID_VARIANTE,
      preop_checklist: createApprovedPreopChecklist('Despachador Patio Terminal'),
    });

    if (created) {
      setElapsedSeconds(0);
      setFocusedDispatchId(created.dispatch_id);
      setSelectedWaybillDispatchId(created.dispatch_id);
      setMapFocusPoint({ lat: created.lat, lng: created.lng });
      setSuccessMsg(
        tr(
          `✓ Bus ${created.plate} enrutado desde patio a ${created.route_name} (Planilla ${created.driver_planilla?.planilla_number}).`,
          `✓ Bus ${created.plate} routed from yard to ${created.route_name}.`
        )
      );
      onDispatchCreated();
    }
  };

  const handleFocusDispatch = (dispatchId: string) => {
    if (focusedDispatchId === dispatchId) {
      setFocusedDispatchId(null);
      return;
    }
    const target = despachosActivos.find((d) => d.dispatch_id === dispatchId);
    setFocusedDispatchId(dispatchId);
    if (target) {
      setSelectedWaybillDispatchId(target.dispatch_id);
      setMapFocusPoint({ lat: target.lat, lng: target.lng });
    }
  };

  void onOpenTicketSale;

  return (
    <div className="flex-1 bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Terminal Facatativá Header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 py-4">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[var(--role-soft-bg)] text-[var(--role-soft-text)] border border-[var(--role-border)] dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600 text-[11px] font-bold tracking-wider uppercase">
              {tr('Operación Sabana Occidente · Control de Despacho', 'West Sabana Operations · Dispatch Control')}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {tr('Terminal Facatativá — Despacho y Control de Flota', 'Facatativá Terminal — Fleet Dispatch Control')}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[var(--role-primary)] dark:text-slate-300" aria-hidden="true" />
              {tr('Corredores Calle 13, Calle 80 (Funza) y Variante · Jornada', 'Corridors C13, C80 (Funza) & Variant · Shift')}{' '}
              <strong className="font-mono-tabular text-slate-800 dark:text-slate-200">
                {shiftConfig.shift_start} – {shiftConfig.shift_end}
              </strong>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="dispatcher-venta-taquilla-btn"
              onClick={() => setBoxOfficeOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-bold min-h-[40px] whitespace-nowrap"
            >
              <Ticket className="w-3.5 h-3.5" aria-hidden="true" />
              {tr('Venta Taquilla', 'Box Office Sale')}
            </button>
            <button
              type="button"
              onClick={onOpenBayCongestionAlert}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 text-xs font-bold min-h-[40px] whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
              {tr('Reportar Demora', 'Report Delay')}
            </button>
            <button
              type="button"
              onClick={() => void loadDispatchData()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 min-h-[40px] whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              {tr('Refrescar', 'Refresh')}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-7xl w-full mx-auto px-4 lg:px-8 py-6 pb-28 space-y-6">
        {settings.autoTelemetryAlertsEnabled && (
          <OperationalTelemetryAlertsBanner alerts={effectiveOperationalAlerts} />
        )}

        {/* Compact Headway Status Strip */}
        <section
          aria-live="polite"
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${
            headway.headwayWarning
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
          }`}
        >
          <div className="flex items-start gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                headway.headwayWarning ? 'bg-amber-600 text-white' : 'bg-[#16A34A] text-white'
              }`}
            >
              {headway.headwayWarning ? (
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Check className="w-4 h-4" aria-hidden="true" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-display font-extrabold text-sm">
                  {headway.headwayWarning
                    ? tr('¡Atención de Frecuencia!', 'Headway Alert!')
                    : tr('Frecuencia de Despacho Regulada', 'Regulated Dispatch Headway')}
                </h2>
                <span className="font-mono-tabular text-[11px] font-bold px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70">
                  {tr('Meta', 'Target')} {String(shiftConfig.interval_minutes).padStart(2, '0')}:00 min
                </span>
              </div>
              <p className="text-xs mt-0.5">
                {tr('Último despacho hace', 'Last dispatch')}{' '}
                <strong className="font-mono-tabular">{headway.formattedElapsed}</strong> ·{' '}
                {despachosActivos.length} {tr('unidades en operación', 'active units')} ·{' '}
                {pendingYardBuses.length} {tr('pendientes en patio', 'pending in yard')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`font-mono-tabular font-extrabold text-sm px-3 py-1.5 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-black/5 dark:border-slate-700 ${
                headway.headwayWarning
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-[#16A34A] dark:text-emerald-400'
              }`}
            >
              {headway.headwayWarning
                ? `${tr('ESPERAR', 'WAIT')} (${headway.formattedWait})`
                : `${tr('REGULADO', 'ON TIME')}`}
            </span>
          </div>
        </section>

        {/* Feedback Alerts */}
        {conflictError && (
          <div
            role="alert"
            data-testid="dispatcher-error-alert"
            className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/70 border border-red-300 dark:border-red-800 text-xs sm:text-sm font-bold text-[#B91C1C] dark:text-red-200 flex items-start gap-2.5"
          >
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{conflictError}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            data-testid="dispatcher-success-alert"
            className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-800 text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5"
          >
            <Check className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Row 1: Authorization + Mandatory Pre-Op Checklist (Left) & Interactive Multi-Fleet Map + Despachos Actuales (Right) */}
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left: Autorización de Salida + Preoperacional */}
          <section
            className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            aria-label={tr('Autorización de salida', 'Departure authorization')}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                {tr('Autorización de Salida', 'Departure Authorization')}
              </h2>
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                {tr('Con Preoperacional', 'With Pre-Op Check')}
              </span>
            </div>

            <form onSubmit={handleAuthorizeDispatch} className="space-y-3.5" noValidate>
              <div>
                <label
                  htmlFor="dsp-route"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {tr('Corredor y Ruta Independiente', 'Independent Corridor & Route')}
                </label>
                <select
                  id="dsp-route"
                  data-testid="dispatcher-route-select"
                  value={selectedRouteObj.id}
                  onChange={(e) => setSelectedRouteId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
                >
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code} ({r.fleet_company}) — {r.origin} → {r.destination}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="dsp-vehicle"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Vehículo (Placa)', 'Vehicle (Plate)')}
                  </label>
                  <select
                    id="dsp-vehicle"
                    value={selectedVehicleId}
                    onChange={(e) => {
                      setSelectedVehicleId(e.target.value);
                      setConflictError(null);
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.plate} · {v.company} ({v.capacity} sillas)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="dsp-driver"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Conductor en Turno', 'On-Duty Driver')}
                  </label>
                  <select
                    id="dsp-driver"
                    value={selectedDriverId}
                    onChange={(e) => setSelectedDriverId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                  >
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name} — {d.license_label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setModality('inmediata')}
                  aria-pressed={modality === 'inmediata'}
                  className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors min-h-[40px] ${
                    modality === 'inmediata'
                      ? 'bg-[var(--role-primary)] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                  {tr('Inmediata', 'Immediate')}
                </button>
                <button
                  type="button"
                  onClick={() => setModality('programada')}
                  aria-pressed={modality === 'programada'}
                  className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors min-h-[40px] ${
                    modality === 'programada'
                      ? 'bg-[var(--role-primary)] text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                  {tr('Programada', 'Scheduled')}
                </button>
              </div>

              {modality === 'programada' && (
                <div>
                  <label
                    htmlFor="dsp-time"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Hora Programada de Salida', 'Scheduled Departure Time')}
                  </label>
                  <input
                    id="dsp-time"
                    type="time"
                    value={scheduledTime}
                    onChange={(e) => setScheduledTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-mono-tabular"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAlternateRoute}
                  onChange={(e) => setUseAlternateRoute(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <GitBranch className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                <span>{tr('Marcar con alternancia / desvío operacional', 'Flag with operational alternate/detour')}</span>
              </label>

              {/* Mandatory Pre-Operational Vehicle Condition Confirmation */}
              <div
                data-testid="dispatcher-preop-checklist"
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <ClipboardCheck className="w-4 h-4 text-[var(--role-primary)]" aria-hidden="true" />
                    <h3 className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {tr('Confirmación de estado óptimo del vehículo', 'Vehicle Optimal Condition Check')}
                    </h3>
                  </div>
                  <button
                    type="button"
                    data-testid="preop-approve-all-btn"
                    onClick={handleApproveAllPreop}
                    className="text-[11px] font-bold text-[var(--role-primary)] dark:text-sky-400 hover:underline whitespace-nowrap"
                  >
                    {tr('Confirmar 7/7', 'Approve 7/7')}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {PREOP_CHECKLIST_ITEMS.map((item) => {
                    const checked = Boolean(preopChecklist[item.key]);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        data-testid={`preop-item-${item.key}`}
                        onClick={() => handleTogglePreopItem(item.key)}
                        aria-pressed={checked}
                        className={`px-2.5 py-2 rounded-lg border text-left flex items-center gap-2 text-xs transition-colors ${
                          checked
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                        )}
                        <span className="font-bold truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Optimal State Visual Status Badge */}
                <div
                  data-testid="preop-status-badge"
                  className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-xs font-bold ${
                    preopValidation.approved
                      ? 'bg-emerald-100 dark:bg-emerald-950/70 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                      : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {preopValidation.approved
                      ? tr('Vehículo en estado óptimo / Aprobado', 'Vehicle in Optimal Condition / Approved')
                      : tr(
                          `Verificación obligatoria pendiente (${preopValidation.completedCount}/${preopValidation.totalCount})`,
                          `Mandatory check pending (${preopValidation.completedCount}/${preopValidation.totalCount})`
                        )}
                  </span>
                  <span className="font-mono-tabular">
                    {preopValidation.completedCount}/{preopValidation.totalCount}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                data-testid="dispatcher-authorize-btn"
                disabled={submitting || !preopValidation.approved}
                className="w-full py-3 px-5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:text-slate-500 text-white font-display font-extrabold text-sm flex items-center justify-center gap-2 transition-colors min-h-[46px]"
              >
                <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {submitting
                    ? tr('Autorizando...', 'Authorizing...')
                    : preopValidation.approved
                      ? tr('Autorizar y Despachar Bus', 'Authorize & Dispatch Bus')
                      : tr('Completa Preoperacional para Despachar', 'Complete Pre-Op to Dispatch')}
                </span>
              </button>
            </form>
          </section>

          {/* Right: Live Multi-Fleet Map + Interactive "Despachos actuales" */}
          <div className="lg:col-span-7 space-y-5">
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                    {focusedDispatch
                      ? `${tr('Enfoque en unidad', 'Focused unit')}: ${focusedDispatch.plate} · ${focusedDispatch.company}`
                      : tr('Mapa Multi-Flota en Vivo (Sabana Occidente)', 'Live Multi-Fleet Map (West Sabana)')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {focusedDispatch
                      ? `${focusedDispatch.route_name} · ${tr('Salida', 'Dep.')} ${focusedDispatch.departure_time} → ${tr('Llegada est.', 'Est. arr.')} ${focusedDispatch.estimated_arrival_time || '--:--'}`
                      : tr(
                          'Haz clic en cualquier unidad de "Despachos actuales" para enfocar su ruta y paradas.',
                          'Click any unit in "Despachos actuales" to focus its route and stops.'
                        )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {focusedDispatch && (
                    <button
                      type="button"
                      onClick={() => setFocusedDispatchId(null)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                      {tr('Ver todas', 'Show all')}
                    </button>
                  )}
                  <span className="text-xs font-bold text-[var(--role-soft-text)] dark:text-slate-200 font-mono-tabular">
                    {liveMapBuses.length} {tr('buses', 'buses')} ·{' '}
                    {formatSpeed(frequencies?.avg_corridor_speed_kmh ?? 44)}
                  </span>
                </div>
              </div>

              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 isolate">
                <LeafletMap
                  polyline={roadPolylinesByRouteId[selectedRouteObj.id] || selectedRouteObj.polyline}
                  routeOverlays={mapRouteOverlays}
                  stops={
                    focusedDispatch
                      ? getRouteById(focusedDispatch.route_id, routes).stops
                      : selectedRouteObj.stops
                  }
                  stopDwellEvents={focusedDispatch?.stop_events || []}
                  buses={
                    focusedDispatch
                      ? liveMapBuses.filter((b) => b.dispatch_id === focusedDispatch.dispatch_id)
                      : liveMapBuses
                  }
                  selectedBusId={focusedDispatch?.dispatch_id}
                  focusPoint={mapFocusPoint}
                  darkMode={resolvedTheme === 'dark'}
                  compact
                  heightClassName="h-[260px]"
                  onSelectBus={(bus) => handleFocusDispatch(bus.dispatch_id)}
                />
              </div>

              {/* Operational Detail Drawer when a dispatch is clicked */}
              {focusedDispatch && (
                <div
                  data-testid="dispatcher-focused-detail-panel"
                  className="rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-sm shrink-0"
                        style={{ backgroundColor: focusedDispatch.route_color || '#1D4ED8' }}
                      />
                      <span className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white">
                        {focusedDispatch.plate}
                      </span>
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {focusedDispatch.company} · {focusedDispatch.driver_name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        {focusedDispatch.occupied_seats.length}/{focusedDispatch.total_seats} ocupantes
                      </span>
                      <button
                        type="button"
                        data-testid={`dispatcher-focus-transfer-btn-${focusedDispatch.plate}`}
                        onClick={() => handleOpenMechanicalTransfer(focusedDispatch.dispatch_id)}
                        disabled={pendingYardBuses.length === 0}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-[11px] font-bold transition-colors whitespace-nowrap"
                      >
                        <Wrench className="w-3 h-3" aria-hidden="true" />
                        {tr('Trasbordar Relevo', 'Mechanical Relief')}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Salida prog. / real</p>
                      <p className="font-mono-tabular font-extrabold text-slate-900 dark:text-white mt-0.5">
                        {focusedDispatch.scheduled_departure_time || focusedDispatch.departure_time} /{' '}
                        {focusedDispatch.actual_departure_time || focusedDispatch.departure_time}
                      </p>
                    </div>
                    <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Llegada estimada</p>
                      <p className="font-mono-tabular font-extrabold text-slate-900 dark:text-white mt-0.5">
                        {focusedDispatch.estimated_arrival_time || '--:--'}
                      </p>
                    </div>
                    <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Paradas reg.</p>
                      <p className="font-mono-tabular font-extrabold text-slate-900 dark:text-white mt-0.5">
                        {focusedDispatch.stop_events?.length ?? 0} detenciones
                      </p>
                    </div>
                    <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Planilla Digital</p>
                      <p className="font-mono-tabular font-extrabold text-slate-900 dark:text-white mt-0.5">
                        {focusedDispatch.driver_planilla?.planilla_number || 'PL-ACTIVA'}
                      </p>
                    </div>
                  </div>

                  {focusedDispatch.stop_events && focusedDispatch.stop_events.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {focusedDispatch.stop_events.map((ev) => (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => setMapFocusPoint({ lat: ev.lat, lng: ev.lng })}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-900 dark:text-amber-200"
                        >
                          <Timer className="w-3 h-3" aria-hidden="true" />
                          {ev.stop_name} · {ev.arrival_time} ({ev.dwell_minutes}m)
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Despachos actuales (Renamed & Fully Interactive) */}
            <section
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3.5"
              aria-label={tr('Despachos actuales', 'Current dispatches')}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2
                    data-testid="dispatcher-current-dispatches-title"
                    className="font-display text-base font-extrabold text-slate-900 dark:text-white"
                  >
                    {tr('Despachos actuales', 'Current Dispatches')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Haz clic en una unidad para enfocar su ruta en el mapa y ver detalle operativo.',
                      'Click any unit to focus its route on the map and inspect live operational details.'
                    )}
                  </p>
                </div>
                <span className="text-xs font-mono-tabular font-bold text-slate-500 dark:text-slate-300">
                  {despachosActivos.length} {tr('en operación', 'operating')}
                </span>
              </div>

              <div className="space-y-2.5" data-testid="dispatcher-recent-list">
                {despachosActivos.map((item) => {
                  const totalSeats = item.total_seats || 40;
                  const occupiedSeats = Math.min(totalSeats, item.occupied_seats.length);
                  const isFocused = focusedDispatchId === item.dispatch_id;

                  return (
                    <button
                      key={item.dispatch_id}
                      type="button"
                      data-testid={`dispatch-card-${item.dispatch_id}`}
                      onClick={() => handleFocusDispatch(item.dispatch_id)}
                      className={`w-full text-left p-3.5 rounded-xl border flex items-center justify-between gap-3 transition-colors ${
                        isFocused
                          ? 'bg-[var(--role-soft-bg)] dark:bg-slate-800 border-[var(--role-primary)] dark:border-sky-400'
                          : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200/80 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white"
                          style={{ backgroundColor: item.route_color || '#1D4ED8' }}
                        >
                          <Bus className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white">
                              {item.plate}
                            </span>
                            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                              · {item.company}
                            </span>
                            {item.is_alternate_route && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300 uppercase">
                                Alterna
                              </span>
                            )}
                            <span className="font-mono-tabular text-[11px] font-bold px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200">
                              {occupiedSeats}/{totalSeats} ocup.
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
                            <strong>{item.driver_name}</strong> · {tr('Salida', 'Dep.')}{' '}
                            <span className="font-mono-tabular font-bold">{item.departure_time}</span> ·{' '}
                            {tr('Llegada', 'Arr.')}{' '}
                            <span className="font-mono-tabular font-bold">
                              {item.estimated_arrival_time || '--:--'}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="inline-block text-[11px] font-mono-tabular font-bold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300">
                          {totalSeats - occupiedSeats} libres
                        </span>
                        <p className="text-[11px] font-bold text-[var(--role-primary)] dark:text-sky-400 mt-1">
                          {isFocused ? tr('Enfocado en mapa', 'Focused on map') : tr('Ver detalle →', 'Inspect →')}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        </div>

        {/* Row 2: Buses pendientes de enrutar y despachar + Control de jornada y cola de espera */}
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Buses pendientes de enrutar y despachar */}
          <section
            data-testid="dispatcher-pending-yard-section"
            className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  {tr('Buses pendientes de enrutar y despachar', 'Buses Pending Routing & Dispatch')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'Unidades disponibles en patio/terminal listas para asignar ruta, horario y conductor.',
                    'Available yard/terminal vehicles awaiting route, schedule, and driver assignment.'
                  )}
                </p>
              </div>
              <span className="font-mono-tabular text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0">
                {pendingYardBuses.length} en patio
              </span>
            </div>

            {pendingYardBuses.length === 0 ? (
              <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
                {tr('Todos los vehículos del patio ya fueron despachados.', 'All yard buses have been dispatched.')}
              </div>
            ) : (
              <div className="space-y-3">
                {pendingYardBuses.map((yardBus, idx) => {
                  const draft = yardDrafts[yardBus.id] || {
                    route_id: yardBus.default_route_id,
                    driver_name: yardBus.suggested_driver_name,
                    departure_time: yardBus.suggested_departure_time,
                    preop_ok: false,
                  };
                  const setDraft = (
                    patch: Partial<{
                      route_id: string;
                      driver_name: string;
                      departure_time: string;
                      preop_ok: boolean;
                    }>
                  ) => {
                    setYardDrafts((prev) => ({
                      ...prev,
                      [yardBus.id]: { ...draft, ...patch },
                    }));
                  };

                  return (
                    <div
                      key={yardBus.id}
                      data-testid={`pending-yard-bus-${yardBus.plate}`}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-mono-tabular text-xs font-extrabold flex items-center justify-center shrink-0">
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white">
                              {yardBus.plate}{' '}
                              <span className="font-sans font-semibold text-xs text-slate-500 dark:text-slate-400">
                                · {yardBus.company}
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {yardBus.yard_bay} · {yardBus.capacity} sillas
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => reorderPendingYardBus(yardBus.id, 'up')}
                            aria-label={`Subir turno de ${yardBus.plate}`}
                            className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-35"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === pendingYardBuses.length - 1}
                            onClick={() => reorderPendingYardBus(yardBus.id, 'down')}
                            aria-label={`Bajar turno de ${yardBus.plate}`}
                            className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 disabled:opacity-35"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-3 gap-2">
                        <select
                          aria-label={`Ruta para ${yardBus.plate}`}
                          value={draft.route_id}
                          onChange={(e) => setDraft({ route_id: e.target.value })}
                          className="sm:col-span-2 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
                        >
                          {routes.map((rt) => (
                            <option key={rt.id} value={rt.id}>
                              {rt.code} · {rt.destination}
                            </option>
                          ))}
                        </select>
                        <input
                          type="time"
                          aria-label={`Hora salida ${yardBus.plate}`}
                          value={draft.departure_time}
                          onChange={(e) => setDraft({ departure_time: e.target.value })}
                          className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs font-mono-tabular font-bold text-slate-900 dark:text-white"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            data-testid={`yard-preop-check-${yardBus.plate}`}
                            checked={draft.preop_ok}
                            onChange={(e) => setDraft({ preop_ok: e.target.checked })}
                            className="rounded border-slate-300"
                          />
                          <span>
                            {draft.preop_ok
                              ? tr('Estado óptimo aprobado (7/7)', 'Optimal condition approved (7/7)')
                              : tr('Confirmar estado óptimo (frenos, luces, SOAT, RTM)', 'Confirm optimal condition')}
                          </span>
                        </label>

                        <button
                          type="button"
                          data-testid={`dispatch-yard-btn-${yardBus.plate}`}
                          onClick={() => handleDispatchFromYard(yardBus.id)}
                          className="px-3 py-2 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                          {tr('Enrutar y Despachar', 'Route & Dispatch')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Control de jornada y cola de espera (Interleaved Schedule Manager) */}
          <section
            data-testid="dispatcher-shift-queue-section"
            className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  {tr('Control de jornada y cola de espera', 'Shift Schedule & Waiting Queue')}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'Programación intercalada de salidas por empresa sin cruces redundantes.',
                    'Interleaved fleet departure schedule without redundant simultaneous launches.'
                  )}
                </p>
              </div>
              <Clock className="w-5 h-5 text-[var(--role-primary)] shrink-0" aria-hidden="true" />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="shift-start" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {tr('Inicio jornada', 'Shift start')}
                </label>
                <input
                  id="shift-start"
                  type="time"
                  value={shiftConfig.shift_start}
                  onChange={(e) => updateShiftConfig({ shift_start: e.target.value })}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono-tabular font-bold text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="shift-end" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {tr('Fin jornada', 'Shift end')}
                </label>
                <input
                  id="shift-end"
                  type="time"
                  value={shiftConfig.shift_end}
                  onChange={(e) => updateShiftConfig({ shift_end: e.target.value })}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono-tabular font-bold text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="shift-interval" className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  {tr('Intervalo (min)', 'Interval (min)')}
                </label>
                <input
                  id="shift-interval"
                  type="number"
                  min={4}
                  max={60}
                  value={shiftConfig.interval_minutes}
                  onChange={(e) =>
                    updateShiftConfig({
                      interval_minutes: Math.max(4, Math.min(60, Number(e.target.value) || 8)),
                    })
                  }
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono-tabular font-bold text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2">Turno</th>
                    <th className="px-3 py-2">Salida / Llegada</th>
                    <th className="px-3 py-2">Flota Intercalada</th>
                    <th className="px-3 py-2">Placa / Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {interleavedSchedule.map((slot) => (
                    <tr key={slot.slot_number} className="bg-white dark:bg-slate-900">
                      <td className="px-3 py-2 font-mono-tabular font-extrabold text-slate-900 dark:text-white">
                        #{slot.slot_number}
                      </td>
                      <td className="px-3 py-2 font-mono-tabular font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {slot.departure_time} → {slot.estimated_arrival_time}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: slot.route_color }}
                          />
                          <span className="font-bold text-slate-900 dark:text-white truncate">
                            {slot.company}
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            ({slot.service_pattern})
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span
                          className={`inline-block font-mono-tabular text-[10px] font-bold px-2 py-0.5 rounded-md ${
                            slot.status === 'despachado'
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                              : slot.status === 'en_cola'
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {slot.assigned_plate || slot.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Row 3: Buses activos para la ruta & Planilla Digital del Conductor */}
        <section
          data-testid="dispatcher-active-buses-waybill-section"
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                {tr('Buses activos para la ruta', 'Active Buses for the Route')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(
                  'Selecciona un vehículo por su número de placa para inspeccionar su Planilla Digital del Conductor.',
                  'Select a vehicle by license plate to view its Driver Digital Waybill.'
                )}
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
              <FileText className="w-4 h-4" aria-hidden="true" />
              {tr('Planillas Digitales Vinculadas', 'Linked Digital Waybills')}
            </span>
          </div>

          <div className="grid lg:grid-cols-12 gap-5 items-start">
            {/* Active Vehicles identified by License Plate */}
            <div className="lg:col-span-5 grid sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
              {despachosActivos.map((bus) => {
                const isSelected = selectedWaybillBus?.dispatch_id === bus.dispatch_id;
                return (
                  <button
                    key={bus.dispatch_id}
                    type="button"
                    data-testid={`active-route-bus-${bus.plate}`}
                    onClick={() => setSelectedWaybillDispatchId(bus.dispatch_id)}
                    className={`p-3.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                      isSelected
                        ? 'bg-[var(--role-soft-bg)] dark:bg-slate-800 border-[var(--role-primary)] dark:border-sky-400'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="px-2.5 py-1.5 rounded-lg text-white font-mono-tabular font-extrabold text-xs shrink-0"
                        style={{ backgroundColor: bus.route_color || '#1D4ED8' }}
                      >
                        {bus.plate}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {bus.driver_name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {bus.company} · {bus.line_name}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono-tabular text-[11px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                      {bus.driver_planilla?.planilla_number || 'PL-ACTIVA'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Planilla Digital del Conductor Card */}
            {selectedWaybillBus && (
              <div
                data-testid="driver-digital-waybill-card"
                className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-700">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      {tr('Planilla Digital del Conductor', 'Driver Digital Waybill')}
                    </p>
                    <h3 className="font-mono-tabular text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                      {selectedWaybillBus.driver_planilla?.planilla_number || 'PL-2026-0001'} ·{' '}
                      {selectedWaybillBus.plate}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200 text-xs font-extrabold">
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      {tr('Vehículo en estado óptimo / Aprobado', 'Optimal Condition / Approved')}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-100 dark:bg-blue-950/70 text-blue-900 dark:text-blue-200 text-xs font-bold">
                      <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      {selectedWaybillBus.driver_planilla?.validation_status || 'Validada'}
                    </span>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Conductor</p>
                    <p className="font-extrabold text-sm text-slate-900 dark:text-white mt-0.5">
                      {selectedWaybillBus.driver_planilla?.driver_name || selectedWaybillBus.driver_name}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {selectedWaybillBus.driver_planilla?.driver_document || 'CC 1.072.640.819'} ·{' '}
                      {selectedWaybillBus.driver_planilla?.driver_license || 'Lic. C2 Vigente'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                    <p className="text-[10px] font-bold uppercase text-slate-500">Contacto y Empresa</p>
                    <p className="font-extrabold text-sm text-slate-900 dark:text-white mt-0.5 inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-[var(--role-primary)]" aria-hidden="true" />
                      {selectedWaybillBus.driver_planilla?.driver_phone || '312 458 9021'}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                      {selectedWaybillBus.company} · Unidad {selectedWaybillBus.internal_number}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-bold uppercase text-slate-500">Ruta y Hora de Despacho</p>
                      <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                        {selectedWaybillBus.driver_planilla?.route_name || selectedWaybillBus.route_name}
                      </p>
                    </div>
                    <div className="text-right font-mono-tabular">
                      <p className="text-[10px] font-bold uppercase text-slate-500">Despacho / Llegada Est.</p>
                      <p className="font-extrabold text-sm text-slate-900 dark:text-white mt-0.5">
                        {selectedWaybillBus.driver_planilla?.dispatch_time || selectedWaybillBus.departure_time}{' '}
                        → {selectedWaybillBus.estimated_arrival_time || '--:--'}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Cuadre de Caja / Liquidación Automática por Planilla */}
                {selectedWaybillSettlement && (
                  <div
                    data-testid="waybill-settlement-card"
                    className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-white dark:bg-slate-900 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                        <h4 className="font-display text-xs font-extrabold uppercase tracking-wider text-slate-900 dark:text-white">
                          {tr('Cuadre de Caja / Liquidación de Planilla', 'Cash Settlement / Waybill Liquidation')}
                        </h4>
                      </div>
                      <button
                        type="button"
                        data-testid={`dispatcher-transfer-btn-${selectedWaybillBus.plate}`}
                        onClick={() => handleOpenMechanicalTransfer(selectedWaybillBus.dispatch_id)}
                        disabled={pendingYardBuses.length === 0}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-bold transition-colors whitespace-nowrap"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                        {tr('Trasbordar Flota / Relevo Mecánico', 'Transfer Fleet / Mechanical Relief')}
                      </button>
                    </div>

                    <div className="grid sm:grid-cols-3 gap-2.5">
                      <div className="p-3 rounded-xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/60">
                        <p className="text-[10px] font-bold uppercase text-blue-800 dark:text-blue-300">
                          {tr('Recaudo Digital QR', 'Digital QR Revenue')}
                        </p>
                        <p
                          data-testid="waybill-qr-total"
                          className="font-mono-tabular font-extrabold text-base text-slate-900 dark:text-white mt-0.5"
                        >
                          {formatCOP(selectedWaybillSettlement.digital_qr_total_cop)}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 font-mono-tabular">
                          {selectedWaybillSettlement.digital_qr_tickets_count} QR ·{' '}
                          {selectedWaybillSettlement.digital_qr_seats_count} sillas
                        </p>
                      </div>

                      <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60">
                        <p className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                          {tr('Estimado Efectivo en Vía', 'Estimated Cash En Route')}
                        </p>
                        <p
                          data-testid="waybill-cash-total"
                          className="font-mono-tabular font-extrabold text-base text-slate-900 dark:text-white mt-0.5"
                        >
                          {formatCOP(selectedWaybillSettlement.cash_en_via_total_cop)}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 font-mono-tabular">
                          {selectedWaybillSettlement.cash_en_via_passengers_count} pax ×{' '}
                          {formatCOP(selectedWaybillSettlement.unit_fare_cop)}
                        </p>
                      </div>

                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700">
                        <p className="text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300">
                          {tr('Saldo Neto Jornada', 'Shift Net Balance')}
                        </p>
                        <p
                          data-testid="waybill-net-total"
                          className="font-mono-tabular font-extrabold text-base text-emerald-900 dark:text-emerald-200 mt-0.5"
                        >
                          {formatCOP(selectedWaybillSettlement.net_total_cop)}
                        </p>
                        <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mt-0.5">
                          {tr('Placa', 'Plate')} {selectedWaybillSettlement.plate}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {mechanicalTransfers.length > 0 && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-amber-900 dark:text-amber-200">
                      {tr('Último relevo mecánico:', 'Latest mechanical relief:')}{' '}
                      <span className="font-mono-tabular">
                        {mechanicalTransfers[0].source_plate} → {mechanicalTransfers[0].target_plate}
                      </span>{' '}
                      ({mechanicalTransfers[0].passengers_transferred} sillas · $0 COP)
                    </span>
                    <span className="font-mono-tabular text-[11px] text-amber-800 dark:text-amber-300">
                      {mechanicalTransfers[0].time_label}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Mechanical Breakdown Transfer Modal ("Trasbordar Flota / Relevo Mecánico") */}
      {transferSourceBus && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          data-testid="mechanical-transfer-modal"
          aria-label={tr('Trasbordo Rápido por Novedad Mecánica', 'Fast Mechanical Breakdown Transfer')}
        >
          <form
            onSubmit={handleConfirmMechanicalTransfer}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  {tr('Contingencia en Corredor · $0 COP', 'Corridor Contingency · $0 COP')}
                </p>
                <h3 className="font-display text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {tr('Trasbordar Flota / Relevo Mecánico', 'Fleet Transfer / Mechanical Relief')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTransferSourceDispatchId(null)}
                aria-label={tr('Cerrar ventana de trasbordo', 'Close transfer modal')}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs space-y-1">
              <p className="font-bold text-amber-950 dark:text-amber-100">
                {tr('Unidad con novedad:', 'Affected bus:')}{' '}
                <span className="font-mono-tabular font-extrabold">{transferSourceBus.plate}</span> ·{' '}
                {transferSourceBus.company}
              </p>
              <p className="text-amber-900/90 dark:text-amber-200">
                {tr(
                  `Se transferirán automáticamente ${transferSourceBus.occupied_seats.length} sillas ocupadas, todos los tiquetes QR activos y la planilla ${transferSourceBus.driver_planilla?.planilla_number || ''} a la nueva placa sin cobro adicional.`,
                  `Automatically transfers ${transferSourceBus.occupied_seats.length} occupied seats, all active QR tickets, and the digital waybill to the relief plate at $0 COP.`
                )}
              </p>
            </div>

            <div>
              <label
                htmlFor="transfer-relief-select"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                {tr('Seleccionar Bus de Relevo Disponible (Patio / Cola)', 'Select Available Relief Bus (Yard / Queue)')}
              </label>
              <select
                id="transfer-relief-select"
                data-testid="transfer-relief-bus-select"
                value={transferTargetYardId}
                onChange={(e) => setTransferTargetYardId(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-semibold text-slate-900 dark:text-white"
              >
                {pendingYardBuses.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.plate} ({y.internal_number}) · {y.company} · {y.capacity} sillas ({y.yard_bay})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="transfer-reason-input"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
              >
                {tr('Motivo / Novedad Operativa', 'Reason / Operational Incident')}
              </label>
              <input
                id="transfer-reason-input"
                type="text"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTransferSourceDispatchId(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {tr('Cancelar', 'Cancel')}
              </button>
              <button
                type="submit"
                data-testid="confirm-mechanical-transfer-btn"
                disabled={!transferTargetYardId}
                className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
                {tr('Confirmar Trasbordo en 1 Paso', 'Confirm 1-Step Transfer')}
              </button>
            </div>
          </form>
        </div>
      )}

      <BoxOfficeSaleModal
        open={boxOfficeOpen}
        onClose={() => setBoxOfficeOpen(false)}
        activeDispatches={dispatchRecords}
        liveBuses={getLiveBusesForStops(selectedRouteObj.stops)}
        activeRoute={selectedRouteObj}
        onSaleCompleted={(ticket) => {
          setSuccessMsg(
            tr(
              `✓ Venta Taquilla confirmada: ${ticket.ticket_code} · Bus ${ticket.plate} (${ticket.passenger_name}).`,
              `✓ Box office sale confirmed: ${ticket.ticket_code} · Bus ${ticket.plate} (${ticket.passenger_name}).`
            )
          );
          onDispatchCreated();
        }}
      />
    </div>
  );
}
