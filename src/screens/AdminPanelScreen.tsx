import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpRight,
  Bus,
  Check,
  CheckCircle2,
  Clock,
  CloudOff,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  Save,
  Trash2,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { OperationalTelemetryAlertsBanner } from '../components/OperationalTelemetryAlertsBanner';
import { useLanguage } from '../context/LanguageContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import {
  createAdminRoute,
  createAdminVehicle,
  deleteAdminVehicle,
  getCachedFleetVehicles,
  getFleetVehicles,
  updateAdminVehicle,
} from '../services/api';
import type { MasterRoute, Vehicle } from '../types/viacol';
import {
  collectOfficialStopsByCity,
  formatBoardingPolicyLabel,
  getRouteById,
  MASTER_ROUTES_CATALOG,
} from '../utils/routeGeometry';
import {
  detectOperationalTelemetryAlerts,
  type OperationalTelemetryAlert,
} from '../utils/telematicsLogic';
import { formatCOP } from '../utils/transitLogic';
import { getTicketSeatsList } from '../utils/viacolStoreLogic';

interface AdminPanelScreenProps {
  routes: MasterRoute[];
  operationalAlerts?: OperationalTelemetryAlert[];
  onDataChanged: () => void;
}

interface DraftStop {
  name: string;
  municipality: string;
  lat: string;
  lng: string;
}

const EMPTY_STOPS: DraftStop[] = [
  { name: '', municipality: '', lat: '', lng: '' },
  { name: '', municipality: '', lat: '', lng: '' },
];

const OPERATOR_PRESETS = [
  'Flota Sabana S.A.',
  'Expreso Cundinamarca',
  'Expreso Sabana',
  'Cootransfaca',
  'Rápido Occidente',
];

export function AdminPanelScreen({
  routes,
  operationalAlerts,
  onDataChanged,
}: AdminPanelScreenProps) {
  const { tr } = useLanguage();
  const {
    despachosActivos,
    tiquetesEmitidos,
    pendingYardBuses,
    boardingLogs,
    mechanicalTransfers,
    fleetSettlementSummary,
    offlineValidationQueue,
    isOfflineValidationMode,
    lastOfflineSyncMessage,
    setOfflineValidationMode,
    queueOfflineValidation,
    syncOfflineValidationQueue,
    transferBusMechanical,
    registerPassengerBoarding,
    registerPassengerAlighting,
    getLiveBusesForStops,
    syncWithBackend,
  } = useViaColStore();
  const [activeTab, setActiveTab] = useState<'vehicles' | 'routes' | 'boarding' | 'settlement'>(
    'vehicles'
  );
  const [vehicles, setVehicles] = useState<Vehicle[]>(() => getCachedFleetVehicles());
  const [adminTransferSourceId, setAdminTransferSourceId] = useState<string | null>(null);
  const [adminTransferYardId, setAdminTransferYardId] = useState<string>('');
  const [settlementNotice, setSettlementNotice] = useState<string | null>(null);

  // Live Boarding & Alighting Control State
  const [selectedBoardingDispatchId, setSelectedBoardingDispatchId] = useState<string>(
    () => despachosActivos[0]?.dispatch_id || ''
  );
  const [selectedSeatNumber, setSelectedSeatNumber] = useState<number | null>(null);
  const [boardingStopId, setBoardingStopId] = useState<string>('');
  const [boardingPassengerName, setBoardingPassengerName] = useState<string>('');
  const [boardingTicketCode, setBoardingTicketCode] = useState<string>('');
  const [boardingValidationMethod, setBoardingValidationMethod] = useState<
    'Escaneo QR' | 'Control Abordaje' | 'Descenso en Parada'
  >('Escaneo QR');
  const [boardingLogFilter, setBoardingLogFilter] = useState<'all' | 'subida' | 'bajada'>('all');
  const [boardingOnlySelectedBus, setBoardingOnlySelectedBus] = useState<boolean>(false);
  const [boardingFeedback, setBoardingFeedback] = useState<{
    type: 'subida' | 'bajada';
    message: string;
  } | null>(null);

  // Vehicle Registration Form (POST /admin/vehiculos) — empty values, real placeholders
  const [plate, setPlate] = useState('');
  const [internalNumber, setInternalNumber] = useState('');
  const [capacity, setCapacity] = useState('');
  const [company, setCompany] = useState('');
  const [lineName, setLineName] = useState('');
  const [fareCop, setFareCop] = useState('');
  const [vehSubmitting, setVehSubmitting] = useState(false);
  const [vehError, setVehError] = useState<string | null>(null);
  const [vehSuccess, setVehSuccess] = useState<string | null>(null);

  // Per-row Vehicle Edit / Delete (PUT & DELETE /admin/vehiculos/{plate})
  const [editingPlate, setEditingPlate] = useState<string | null>(null);
  const [editCompany, setEditCompany] = useState('');
  const [editFare, setEditFare] = useState('');
  const [editCapacity, setEditCapacity] = useState('');
  const [editStatus, setEditStatus] = useState<Vehicle['status']>('disponible');
  const [confirmDeletePlate, setConfirmDeletePlate] = useState<string | null>(null);
  const [rowBusyPlate, setRowBusyPlate] = useState<string | null>(null);

  // Master Route Builder Form (POST /admin/rutas) — clean empty values with placeholders
  const [routeCode, setRouteCode] = useState('');
  const [routeName, setRouteName] = useState('');
  const [routeOrigin, setRouteOrigin] = useState('');
  const [routeDest, setRouteDest] = useState('');
  const [routeFare, setRouteFare] = useState('');
  const [draftStops, setDraftStops] = useState<DraftStop[]>(EMPTY_STOPS);
  const [routeSubmitting, setRouteSubmitting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeSuccess, setRouteSuccess] = useState<string | null>(null);

  const loadVehicles = async () => {
    try {
      const list = await getFleetVehicles();
      if (Array.isArray(list) && list.length > 0) {
        setVehicles(list);
      } else if (Array.isArray(list) && vehicles.length === 0) {
        setVehicles(list);
      }
    } catch {
      // Keep cached fleet visible if refresh transiently fails
    }
  };

  useEffect(() => {
    void loadVehicles();
    void syncWithBackend(undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep active boarding bus valid if despachosActivos updates
  const selectedBoardingBus = useMemo(
    () =>
      despachosActivos.find(
        (b) => b.dispatch_id === selectedBoardingDispatchId || b.id === selectedBoardingDispatchId
      ) || despachosActivos[0],
    [despachosActivos, selectedBoardingDispatchId]
  );

  const selectedBusRoute = useMemo(
    () =>
      getRouteById(
        selectedBoardingBus?.route_id,
        routes.length > 0 ? routes : MASTER_ROUTES_CATALOG
      ),
    [selectedBoardingBus, routes]
  );

  useEffect(() => {
    if (!selectedBusRoute?.stops?.length) return;
    const exists = selectedBusRoute.stops.some((s) => s.id === boardingStopId);
    if (!exists) {
      const defaultStop =
        selectedBusRoute.stops.find((s) => s.boarding_policy === 'subida_y_bajada') ||
        selectedBusRoute.stops[0];
      setBoardingStopId(defaultStop.id);
    }
  }, [selectedBusRoute, boardingStopId]);

  const occupiedSeatSet = useMemo(
    () => new Set(selectedBoardingBus?.occupied_seats || []),
    [selectedBoardingBus]
  );

  const selectedSeatIsOccupied =
    selectedSeatNumber !== null && occupiedSeatSet.has(selectedSeatNumber);

  const filteredBoardingLogs = useMemo(() => {
    return boardingLogs.filter((entry) => {
      if (boardingLogFilter !== 'all' && entry.event_type !== boardingLogFilter) return false;
      if (
        boardingOnlySelectedBus &&
        selectedBoardingBus &&
        entry.dispatch_id !== selectedBoardingBus.dispatch_id &&
        entry.plate !== selectedBoardingBus.plate
      ) {
        return false;
      }
      return true;
    });
  }, [boardingLogs, boardingLogFilter, boardingOnlySelectedBus, selectedBoardingBus]);

  const totalBoardingsCount = useMemo(
    () => boardingLogs.filter((l) => l.event_type === 'subida').length,
    [boardingLogs]
  );
  const totalAlightingsCount = useMemo(
    () => boardingLogs.filter((l) => l.event_type === 'bajada').length,
    [boardingLogs]
  );

  const officialStopsByCity = useMemo(
    () => collectOfficialStopsByCity(routes.length > 0 ? routes : MASTER_ROUTES_CATALOG),
    [routes]
  );

  const handleSelectAdminSeat = (seatNum: number) => {
    setSelectedSeatNumber(seatNum);
    setBoardingFeedback(null);
    const isOccupied = occupiedSeatSet.has(seatNum);
    if (isOccupied && selectedBoardingBus) {
      setBoardingValidationMethod('Descenso en Parada');
      const matchingTicket = tiquetesEmitidos.find(
        (t) =>
          t.status !== 'cancelado' &&
          (t.dispatch_id === selectedBoardingBus.dispatch_id ||
            t.plate === selectedBoardingBus.plate) &&
          getTicketSeatsList(t).includes(seatNum)
      );
      if (matchingTicket) {
        setBoardingPassengerName(matchingTicket.passenger_name);
        setBoardingTicketCode(matchingTicket.ticket_code);
      } else {
        setBoardingPassengerName('');
        setBoardingTicketCode('');
      }
    } else {
      setBoardingValidationMethod('Escaneo QR');
      setBoardingPassengerName('');
      setBoardingTicketCode('');
    }
  };

  const effectiveAdminAlerts = useMemo(() => {
    if (operationalAlerts && operationalAlerts.length > 0) return operationalAlerts;
    const allStops = routes.flatMap((r) => r.stops);
    const liveFleet = getLiveBusesForStops(allStops);
    return detectOperationalTelemetryAlerts(liveFleet, allStops, {}, Date.now(), routes).alerts;
  }, [operationalAlerts, routes, getLiveBusesForStops]);

  const handleConfirmBoardingOrAlighting = (mode: 'subida' | 'bajada') => {
    if (!selectedBoardingBus || selectedSeatNumber === null) return;
    const chosenStop =
      selectedBusRoute.stops.find((s) => s.id === boardingStopId) || selectedBusRoute.stops[0];
    const stopName = chosenStop?.name || 'Madrid Parque';
    const municipality = chosenStop?.municipality || 'Madrid';

    // Offline resilience: queue locally in localStorage and auto-sync once connection returns
    if (isOfflineValidationMode) {
      queueOfflineValidation({
        kind: mode === 'bajada' ? 'alighting' : 'boarding',
        dispatch_id: selectedBoardingBus.dispatch_id,
        plate: selectedBoardingBus.plate,
        seat_number: selectedSeatNumber,
        seat_numbers: [selectedSeatNumber],
        stop_name: stopName,
        municipality,
        passenger_name:
          boardingPassengerName.trim() ||
          (mode === 'bajada'
            ? `Pasajero Silla #${selectedSeatNumber}`
            : `Pasajero Paradero #${selectedSeatNumber}`),
        ticket_code: boardingTicketCode.trim() || undefined,
        validation_method:
          mode === 'bajada'
            ? 'Descenso en Parada'
            : boardingValidationMethod === 'Descenso en Parada'
              ? 'Control Abordaje'
              : boardingValidationMethod,
      });
      setBoardingFeedback({
        type: mode,
        message: tr(
          `Sin conexión: ${mode === 'bajada' ? 'bajada' : 'subida'} de silla #${selectedSeatNumber} (${selectedBoardingBus.plate}) guardada en cola offline local. Se sincronizará automáticamente al recuperar señal.`,
          `Offline mode: seat #${selectedSeatNumber} (${selectedBoardingBus.plate}) ${mode} saved to local queue. Auto-syncs when online.`
        ),
      });
      setSelectedSeatNumber(null);
      setBoardingPassengerName('');
      setBoardingTicketCode('');
      return;
    }

    if (mode === 'bajada') {
      registerPassengerAlighting({
        dispatch_id: selectedBoardingBus.dispatch_id,
        seat_number: selectedSeatNumber,
        seat_numbers: [selectedSeatNumber],
        stop_name: stopName,
        municipality,
        passenger_name: boardingPassengerName.trim() || `Pasajero Silla #${selectedSeatNumber}`,
        ticket_code: boardingTicketCode.trim() || undefined,
        validation_method: 'Descenso en Parada',
      });
      setBoardingFeedback({
        type: 'bajada',
        message: tr(
          `Bajada registrada en ${stopName} (${municipality}). La silla #${selectedSeatNumber} del bus ${selectedBoardingBus.plate} quedó liberada de inmediato para nuevos pasajeros.`,
          `Alighting logged at ${stopName} (${municipality}). Seat #${selectedSeatNumber} on bus ${selectedBoardingBus.plate} is immediately available for new passengers.`
        ),
      });
    } else {
      registerPassengerBoarding({
        dispatch_id: selectedBoardingBus.dispatch_id,
        seat_number: selectedSeatNumber,
        seat_numbers: [selectedSeatNumber],
        stop_name: stopName,
        municipality,
        passenger_name: boardingPassengerName.trim() || `Pasajero Paradero #${selectedSeatNumber}`,
        ticket_code: boardingTicketCode.trim() || undefined,
        validation_method:
          boardingValidationMethod === 'Descenso en Parada'
            ? 'Control Abordaje'
            : boardingValidationMethod,
      });
      setBoardingFeedback({
        type: 'subida',
        message: tr(
          `Subida registrada en ${stopName} (${municipality}). La silla #${selectedSeatNumber} del bus ${selectedBoardingBus.plate} quedó ocupada en tiempo real.`,
          `Boarding logged at ${stopName} (${municipality}). Seat #${selectedSeatNumber} on bus ${selectedBoardingBus.plate} is now marked occupied.`
        ),
      });
    }

    setSelectedSeatNumber(null);
    setBoardingPassengerName('');
    setBoardingTicketCode('');
  };

  const handleOpenAdminTransfer = (dispatchId: string) => {
    setAdminTransferSourceId(dispatchId);
    setAdminTransferYardId(pendingYardBuses[0]?.id || '');
    setSettlementNotice(null);
  };

  const handleExecuteAdminTransfer = () => {
    if (!adminTransferSourceId || !adminTransferYardId) return;
    const res = transferBusMechanical({
      source_dispatch_id: adminTransferSourceId,
      replacement_yard_bus_id: adminTransferYardId,
      reason: 'Relevo mecánico autorizado desde Administración',
    });
    if (res.ok && res.record) {
      setAdminTransferSourceId(null);
      setSettlementNotice(
        tr(
          `✓ Trasbordo ejecutado: ${res.record.source_plate} → ${res.record.target_plate} (${res.record.passengers_transferred} sillas y ${res.record.tickets_transferred} QR sin recargo).`,
          `✓ Transfer completed: ${res.record.source_plate} → ${res.record.target_plate}.`
        )
      );
      onDataChanged();
    }
  };

  const totalCapacity = vehicles.reduce((sum, v) => sum + v.capacity, 0);
  const avgFare =
    vehicles.length > 0
      ? Math.round(vehicles.reduce((sum, v) => sum + v.fare_cop, 0) / vehicles.length)
      : 8500;

  const handleRegisterVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setVehError(null);
    setVehSuccess(null);

    const parsedCapacity = Number(capacity);
    const parsedFare = Number(fareCop);

    if (!plate.trim() || !internalNumber.trim() || !company.trim()) {
      setVehError(
        tr(
          'Completa placa, número interno y empresa operadora.',
          'Complete plate, internal number, and operator company.'
        )
      );
      return;
    }
    if (!Number.isFinite(parsedCapacity) || parsedCapacity < 12 || parsedCapacity > 70) {
      setVehError(
        tr(
          'Ingresa una capacidad válida entre 12 y 70 sillas.',
          'Enter a valid capacity between 12 and 70 seats.'
        )
      );
      return;
    }
    if (!Number.isFinite(parsedFare) || parsedFare < 2000) {
      setVehError(
        tr(
          'Ingresa una tarifa de pasaje válida en COP (mínimo $2.000).',
          'Enter a valid ticket fare in COP (min $2,000).'
        )
      );
      return;
    }

    setVehSubmitting(true);
    try {
      const created = await createAdminVehicle({
        plate: plate.trim(),
        internal_number: internalNumber.trim(),
        capacity: parsedCapacity,
        company: company.trim(),
        line_name: lineName.trim() || 'Servicio Intermunicipal',
        fare_cop: parsedFare,
      });
      setVehicles((prev) => [created, ...prev]);
      setPlate('');
      setInternalNumber('');
      setCompany('');
      setCapacity('');
      setFareCop('');
      setLineName('');
      setVehSuccess(
        tr(
          `Vehículo ${created.plate} (${created.internal_number}) registrado en ${created.company} con tarifa ${formatCOP(created.fare_cop)}.`,
          `Vehicle ${created.plate} (${created.internal_number}) registered under ${created.company} at ${formatCOP(created.fare_cop)}.`
        )
      );
      onDataChanged();
    } catch (err) {
      setVehError(
        err instanceof Error
          ? err.message
          : tr('No se pudo registrar el vehículo.', 'Could not register vehicle.')
      );
    } finally {
      setVehSubmitting(false);
    }
  };

  const handleStartEditVehicle = (vehicle: Vehicle) => {
    setConfirmDeletePlate(null);
    setEditingPlate(vehicle.plate);
    setEditCompany(vehicle.company || '');
    setEditFare(String(vehicle.fare_cop));
    setEditCapacity(String(vehicle.capacity));
    setEditStatus(vehicle.status);
    setVehError(null);
  };

  const handleSaveEditVehicle = async (targetPlate: string) => {
    const parsedFare = Number(editFare);
    const parsedCapacity = Number(editCapacity);
    if (!editCompany.trim()) {
      setVehError(tr('Ingresa el nombre de la empresa operadora.', 'Enter the operator company name.'));
      return;
    }
    if (!Number.isFinite(parsedFare) || parsedFare < 2000) {
      setVehError(
        tr('La tarifa debe ser mayor o igual a $2.000 COP.', 'Fare must be at least $2,000 COP.')
      );
      return;
    }

    setRowBusyPlate(targetPlate);
    setVehError(null);
    setVehSuccess(null);
    try {
      const updated = await updateAdminVehicle(targetPlate, {
        company: editCompany.trim(),
        fare_cop: parsedFare,
        capacity: Number.isFinite(parsedCapacity) && parsedCapacity >= 12 ? parsedCapacity : undefined,
        status: editStatus,
      });
      setVehicles((prev) =>
        prev.map((v) => (v.plate === targetPlate ? updated : v))
      );
      setEditingPlate(null);
      setVehSuccess(
        tr(
          `Vehículo ${updated.plate} actualizado: ${updated.company} · ${formatCOP(updated.fare_cop)} · ${updated.status}.`,
          `Vehicle ${updated.plate} updated: ${updated.company} · ${formatCOP(updated.fare_cop)} · ${updated.status}.`
        )
      );
      onDataChanged();
    } catch (err) {
      setVehError(
        err instanceof Error
          ? err.message
          : tr('No se pudo actualizar el vehículo.', 'Could not update vehicle.')
      );
    } finally {
      setRowBusyPlate(null);
    }
  };

  const handleConfirmDeleteVehicle = async (targetPlate: string) => {
    setRowBusyPlate(targetPlate);
    setVehError(null);
    setVehSuccess(null);
    try {
      await deleteAdminVehicle(targetPlate);
      setVehicles((prev) => prev.filter((v) => v.plate !== targetPlate));
      setConfirmDeletePlate(null);
      setVehSuccess(
        tr(
          `Vehículo ${targetPlate} desactivado y retirado de la flota habilitada.`,
          `Vehicle ${targetPlate} deactivated and removed from active fleet.`
        )
      );
      onDataChanged();
    } catch (err) {
      setVehError(
        err instanceof Error
          ? err.message
          : tr('No se pudo eliminar el vehículo.', 'Could not delete vehicle.')
      );
    } finally {
      setRowBusyPlate(null);
    }
  };

  const handleAddStopRow = () => {
    setDraftStops((prev) => [...prev, { name: '', municipality: '', lat: '', lng: '' }]);
  };

  const handleRemoveStopRow = (index: number) => {
    if (draftStops.length <= 2) return;
    setDraftStops((prev) => prev.filter((_, i) => i !== index));
  };

  const handleMoveStop = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draftStops.length) return;
    setDraftStops((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleUpdateStop = (index: number, field: keyof DraftStop, value: string) => {
    setDraftStops((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: value } : row))
    );
  };

  const handleFillSampleCorridor = () => {
    setRouteCode('RUTA 02 · NORTE');
    setRouteName('Facatativá – El Rosal – Bogotá Calle 80');
    setRouteOrigin('Facatativá');
    setRouteDest('Bogotá (Calle 80)');
    setRouteFare('9000');
    setDraftStops([
      { name: 'Terminal Facatativá', municipality: 'Facatativá', lat: '4.8136', lng: '-74.3545' },
      { name: 'El Rosal Glorieta', municipality: 'El Rosal', lat: '4.8510', lng: '-74.2608' },
      { name: 'Portal Calle 80', municipality: 'Bogotá D.C.', lat: '4.7098', lng: '-74.1104' },
    ]);
    setRouteError(null);
  };

  const handleCreateRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    setRouteError(null);
    setRouteSuccess(null);

    if (!routeName.trim() || !routeCode.trim() || !routeOrigin.trim() || !routeDest.trim()) {
      setRouteError(
        tr(
          'Completa código, nombre, origen y destino de la nueva ruta maestra.',
          'Complete code, name, origin, and destination for the new master route.'
        )
      );
      return;
    }

    const parsedFare = Number(routeFare);
    if (!Number.isFinite(parsedFare) || parsedFare < 2000) {
      setRouteError(
        tr(
          'Ingresa una tarifa base válida en COP (mínimo $2.000).',
          'Enter a valid base fare in COP (min $2,000).'
        )
      );
      return;
    }

    const parsedStops = draftStops
      .filter((s) => s.name.trim())
      .map((s) => ({
        name: s.name.trim(),
        municipality: s.municipality.trim() || routeOrigin.trim(),
        lat: Number(s.lat),
        lng: Number(s.lng),
      }));

    if (
      parsedStops.length < 2 ||
      parsedStops.some((s) => !Number.isFinite(s.lat) || !Number.isFinite(s.lng))
    ) {
      setRouteError(
        tr(
          'Agrega al menos 2 paraderos con nombre y coordenadas lat/lng válidas.',
          'Add at least 2 stops with valid names and lat/lng coordinates.'
        )
      );
      return;
    }

    setRouteSubmitting(true);
    try {
      const created = await createAdminRoute({
        code: routeCode.trim(),
        name: routeName.trim(),
        origin: routeOrigin.trim(),
        destination: routeDest.trim(),
        base_fare_cop: parsedFare,
        stops: parsedStops,
      });
      setRouteCode('');
      setRouteName('');
      setRouteOrigin('');
      setRouteDest('');
      setRouteFare('');
      setDraftStops(EMPTY_STOPS);
      setRouteSuccess(
        tr(
          `Ruta maestra ${created.code} (${created.name}) publicada con ${created.stops.length} paraderos.`,
          `Master route ${created.code} (${created.name}) published with ${created.stops.length} stops.`
        )
      );
      onDataChanged();
    } catch (err) {
      setRouteError(
        err instanceof Error
          ? err.message
          : tr('No se pudo crear la ruta maestra.', 'Could not create master route.')
      );
    } finally {
      setRouteSubmitting(false);
    }
  };

  return (
    <div className="flex-1 bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col">
      <datalist id="viacol-operators-list">
        {OPERATOR_PRESETS.map((op) => (
          <option key={op} value={op} />
        ))}
      </datalist>

      {/* Header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 py-5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[var(--role-soft-bg)] text-[var(--role-soft-text)] border border-[var(--role-border)] dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600 text-[11px] font-bold tracking-wider uppercase">
              {tr('Administración de Empresa · Sabana Occidente', 'Company Administration · West Sabana')}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {tr('Gestión de Flota y Rutas Maestras', 'Fleet & Master Routes Management')}
            </h1>
          </div>

          <div
            className="inline-flex flex-wrap p-1 rounded-xl bg-slate-100 dark:bg-slate-800 gap-1"
            role="tablist"
            aria-label={tr('Módulos administrativos', 'Admin modules')}
          >
            <button
              type="button"
              role="tab"
              data-testid="admin-tab-vehicles"
              aria-selected={activeTab === 'vehicles'}
              onClick={() => setActiveTab('vehicles')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors min-h-[38px] ${
                activeTab === 'vehicles'
                  ? 'bg-[var(--role-primary)] text-white dark:border dark:border-slate-600/80'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Bus className="w-4 h-4" aria-hidden="true" />
              {tr('Vehículos', 'Vehicles')} ({vehicles.length})
            </button>
            <button
              type="button"
              role="tab"
              data-testid="admin-tab-routes"
              aria-selected={activeTab === 'routes'}
              onClick={() => setActiveTab('routes')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors min-h-[38px] ${
                activeTab === 'routes'
                  ? 'bg-[var(--role-primary)] text-white dark:border dark:border-slate-600/80'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <RouteIcon className="w-4 h-4" aria-hidden="true" />
              {tr('Rutas Maestras', 'Master Routes')} ({routes.length})
            </button>
            <button
              type="button"
              role="tab"
              data-testid="admin-tab-boarding"
              aria-selected={activeTab === 'boarding'}
              onClick={() => setActiveTab('boarding')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors min-h-[38px] ${
                activeTab === 'boarding'
                  ? 'bg-[var(--role-primary)] text-white dark:border dark:border-slate-600/80'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Users className="w-4 h-4" aria-hidden="true" />
              {tr('Subida y Bajada', 'Boarding & Alighting')} ({boardingLogs.length})
            </button>
            <button
              type="button"
              role="tab"
              data-testid="admin-tab-settlement"
              aria-selected={activeTab === 'settlement'}
              onClick={() => setActiveTab('settlement')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition-colors min-h-[38px] ${
                activeTab === 'settlement'
                  ? 'bg-[var(--role-primary)] text-white dark:border dark:border-slate-600/80'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Wallet className="w-4 h-4" aria-hidden="true" />
              {tr('Cuadre de Caja', 'Cash Settlement')}
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-6xl w-full mx-auto px-4 lg:px-8 py-6 pb-28 space-y-6">
        <OperationalTelemetryAlertsBanner alerts={effectiveAdminAlerts} />

        {/* KPI Summary Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {tr('Flota Registrada', 'Registered Fleet')}
            </p>
            <p className="font-mono-tabular font-extrabold text-2xl text-slate-900 dark:text-white mt-1">
              {vehicles.length}
            </p>
            <p className="text-[11px] text-[#16A34A] dark:text-emerald-400 font-semibold mt-0.5">
              {vehicles.filter((v) => v.status === 'disponible').length} {tr('disponibles en bahía', 'available at bay')}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {tr('Capacidad Total', 'Total Capacity')}
            </p>
            <p className="font-mono-tabular font-extrabold text-2xl text-slate-900 dark:text-white mt-1">
              {totalCapacity}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {tr('Sillas habilitadas', 'Active seats')}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {tr('Rutas Maestras', 'Master Routes')}
            </p>
            <p className="font-mono-tabular font-extrabold text-2xl text-slate-900 dark:text-white mt-1">
              {routes.length}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {tr('Corredores georreferenciados', 'Georeferenced corridors')}
            </p>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {tr('Tarifa Promedio', 'Average Fare')}
            </p>
            <p className="font-mono-tabular font-extrabold text-2xl text-[var(--role-soft-text)] dark:text-slate-100 mt-1">
              {formatCOP(avgFare)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {tr('Trayecto troncal completo', 'Full trunk trip')}
            </p>
          </div>
        </div>

        {/* Tab 1: Register Vehicles + Live Fleet CRUD Table */}
        {activeTab === 'vehicles' ? (
          <div className="grid lg:grid-cols-12 gap-5 items-start">
            <section
              className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              aria-label={tr('Registrar nuevo vehículo', 'Register new vehicle')}
            >
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  {tr('Registrar Nuevo Vehículo', 'Register New Vehicle')}
                </h2>
                <span className="text-[11px] font-semibold text-slate-400">
                  {tr('Registro de Flota', 'Fleet Registry')}
                </span>
              </div>

              <form onSubmit={handleRegisterVehicle} className="space-y-3.5" noValidate>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="adm-plate"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Placa', 'Plate')}
                    </label>
                    <input
                      id="adm-plate"
                      type="text"
                      value={plate}
                      onChange={(e) => setPlate(e.target.value.toUpperCase())}
                      placeholder={tr('Ej. VCL-998', 'e.g. VCL-998')}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm font-mono-tabular uppercase focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="adm-internal"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Número Interno', 'Internal Number')}
                    </label>
                    <input
                      id="adm-internal"
                      type="text"
                      value={internalNumber}
                      onChange={(e) => setInternalNumber(e.target.value)}
                      placeholder={tr('Ej. #115', 'e.g. #115')}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm font-mono-tabular focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="adm-company"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Empresa Operadora', 'Operator Company')}
                  </label>
                  <input
                    id="adm-company"
                    type="text"
                    list="viacol-operators-list"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    placeholder={tr('Ej. Flota Sabana S.A.', 'e.g. Flota Sabana S.A.')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                    required
                  />
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {OPERATOR_PRESETS.slice(0, 3).map((op) => (
                      <button
                        key={op}
                        type="button"
                        onClick={() => setCompany(op)}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-300 transition-colors"
                      >
                        {op}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="adm-capacity"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Sillas', 'Seats')}
                    </label>
                    <input
                      id="adm-capacity"
                      type="number"
                      min={12}
                      max={70}
                      value={capacity}
                      onChange={(e) => setCapacity(e.target.value)}
                      placeholder="40"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm font-mono-tabular focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                  <div className="col-span-2">
                    <label
                      htmlFor="adm-fare"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Tarifa por Pasaje (COP)', 'Ticket Fare (COP)')}
                    </label>
                    <input
                      id="adm-fare"
                      type="number"
                      step={500}
                      min={2000}
                      value={fareCop}
                      onChange={(e) => setFareCop(e.target.value)}
                      placeholder="8500"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm font-mono-tabular focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="adm-line"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Línea / Tipo de Servicio', 'Line / Service Type')}
                  </label>
                  <input
                    id="adm-line"
                    type="text"
                    value={lineName}
                    onChange={(e) => setLineName(e.target.value)}
                    placeholder={tr('Ej. Línea Diamante', 'e.g. Diamond Line')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                  />
                </div>

                {vehError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#B91C1C] dark:text-red-300 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{vehError}</span>
                  </div>
                )}

                {vehSuccess && (
                  <div
                    role="status"
                    className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-start gap-2"
                  >
                    <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{vehSuccess}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={vehSubmitting}
                  className="w-full py-3.5 px-5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white border border-white/15 font-display font-bold text-sm flex items-center justify-center gap-2 min-h-[48px] transition-colors"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {vehSubmitting
                      ? tr('Registrando...', 'Registering...')
                      : tr('Registrar Vehículo en Flota', 'Register Fleet Vehicle')}
                  </span>
                </button>
              </form>
            </section>

            {/* Registered Fleet Table with Inline Edit for Company, Fare, Capacity, and Status */}
            <section
              className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
              aria-label={tr('Directorio de flota', 'Fleet directory')}
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  {tr('Flota Habilitada', 'Active Fleet')} ({vehicles.length})
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {tr('Editar empresa, tarifa y estado', 'Edit company, fare & status')}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-3">{tr('Placa / Int.', 'Plate / Int.')}</th>
                      <th className="py-3 px-3">{tr('Empresa', 'Company')}</th>
                      <th className="py-3 px-2 text-right">{tr('Sillas', 'Seats')}</th>
                      <th className="py-3 px-2 text-right">{tr('Tarifa', 'Fare')}</th>
                      <th className="py-3 px-2 text-right">{tr('Estado', 'Status')}</th>
                      <th className="py-3 px-3 text-right">{tr('Acciones', 'Actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                    {vehicles.map((v) => {
                      const isEditing = editingPlate === v.plate;
                      const isConfirmingDelete = confirmDeletePlate === v.plate;
                      const isBusy = rowBusyPlate === v.plate;

                      return (
                        <React.Fragment key={v.id}>
                          <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white">
                                {v.plate}
                              </span>
                              <span className="block text-xs text-slate-500 dark:text-slate-400">
                                {v.internal_number}
                              </span>
                            </td>
                            <td className="py-3 px-3">
                              {isEditing ? (
                                <input
                                  type="text"
                                  list="viacol-operators-list"
                                  aria-label={`${tr('Empresa', 'Company')} ${v.plate}`}
                                  data-testid={`edit-company-${v.plate}`}
                                  value={editCompany}
                                  onChange={(e) => setEditCompany(e.target.value)}
                                  className="w-36 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                                />
                              ) : (
                                <>
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                                    {v.company}
                                  </span>
                                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                                    {v.line_name}
                                  </span>
                                </>
                              )}
                            </td>
                            <td className="py-3 px-2 text-right font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                              {isEditing ? (
                                <input
                                  type="number"
                                  aria-label={`${tr('Capacidad', 'Capacity')} ${v.plate}`}
                                  value={editCapacity}
                                  onChange={(e) => setEditCapacity(e.target.value)}
                                  className="w-14 px-1.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-right text-xs font-mono-tabular"
                                />
                              ) : (
                                v.capacity
                              )}
                            </td>
                            <td className="py-3 px-2 text-right font-mono-tabular font-bold text-[var(--role-soft-text)] dark:text-slate-100 whitespace-nowrap">
                              {isEditing ? (
                                <input
                                  type="number"
                                  step={500}
                                  aria-label={`${tr('Tarifa', 'Fare')} ${v.plate}`}
                                  data-testid={`edit-fare-${v.plate}`}
                                  value={editFare}
                                  onChange={(e) => setEditFare(e.target.value)}
                                  className="w-20 px-1.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-right text-xs font-mono-tabular text-slate-900 dark:text-white"
                                />
                              ) : (
                                formatCOP(v.fare_cop)
                              )}
                            </td>
                            <td className="py-3 px-2 text-right whitespace-nowrap">
                              {isEditing ? (
                                <select
                                  aria-label={`${tr('Estado', 'Status')} ${v.plate}`}
                                  data-testid={`edit-status-${v.plate}`}
                                  value={editStatus}
                                  onChange={(e) =>
                                    setEditStatus(e.target.value as Vehicle['status'])
                                  }
                                  className="px-1.5 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                                >
                                  <option value="disponible">{tr('Disponible', 'Available')}</option>
                                  <option value="en_ruta">{tr('En Ruta', 'En Route')}</option>
                                  <option value="mantenimiento">{tr('Mantenimiento', 'Maintenance')}</option>
                                </select>
                              ) : (
                                <span
                                  className={`text-xs font-bold ${
                                    v.status === 'disponible'
                                      ? 'text-[#16A34A] dark:text-emerald-400'
                                      : v.status === 'en_ruta'
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {v.status === 'disponible'
                                    ? tr('Disponible', 'Available')
                                    : v.status === 'en_ruta'
                                      ? tr('En Ruta', 'En Route')
                                      : tr('Mantenimiento', 'Maintenance')}
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {isEditing ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      data-testid={`save-vehicle-${v.plate}`}
                                      onClick={() => handleSaveEditVehicle(v.plate)}
                                      aria-label={`${tr('Guardar cambios de', 'Save changes for')} ${v.plate}`}
                                      className="p-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white disabled:opacity-60"
                                    >
                                      <Save className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingPlate(null)}
                                      aria-label={`${tr('Cancelar edición de', 'Cancel edit for')} ${v.plate}`}
                                      className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      data-testid={`edit-vehicle-btn-${v.plate}`}
                                      onClick={() => handleStartEditVehicle(v)}
                                      aria-label={`${tr('Editar vehículo', 'Edit vehicle')} ${v.plate}`}
                                      className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-[var(--role-primary)] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingPlate(null);
                                        setConfirmDeletePlate(v.plate);
                                      }}
                                      aria-label={`${tr('Eliminar vehículo', 'Delete vehicle')} ${v.plate}`}
                                      className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-[#DC2626] dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>

                          {isConfirmingDelete && (
                            <tr className="bg-red-50/80 dark:bg-red-950/40">
                              <td colSpan={6} className="px-4 py-3">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <span className="font-semibold text-red-900 dark:text-red-200">
                                    {tr('¿Desactivar y retirar el bus', 'Deactivate and remove bus')}{' '}
                                    <strong className="font-mono-tabular">{v.plate}</strong>{' '}
                                    {tr('de la flota activa?', 'from active fleet?')}
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleConfirmDeleteVehicle(v.plate)}
                                      className="px-3 py-1.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold disabled:opacity-60"
                                    >
                                      {isBusy
                                        ? tr('Eliminando...', 'Removing...')
                                        : tr('Confirmar Baja', 'Confirm Removal')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeletePlate(null)}
                                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold"
                                    >
                                      {tr('Cancelar', 'Cancel')}
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : activeTab === 'routes' ? (
          /* Tab 2: Master Routes Visual Builder (POST /admin/rutas) */
          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <section
              className="lg:col-span-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4"
              aria-label={tr('Crear nueva ruta maestra', 'Create new master route')}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                    {tr('Constructor de Ruta Maestra', 'Master Route Builder')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr('Corredor y paraderos ordenados', 'Corridor and ordered stops')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleFillSampleCorridor}
                  className="text-xs font-bold text-[var(--role-soft-text)] dark:text-slate-200 hover:underline"
                >
                  {tr('Cargar plantilla ejemplo', 'Load sample template')}
                </button>
              </div>

              <form onSubmit={handleCreateRoute} className="space-y-3.5" noValidate>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="rt-code"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Código de Ruta', 'Route Code')}
                    </label>
                    <input
                      id="rt-code"
                      type="text"
                      value={routeCode}
                      onChange={(e) => setRouteCode(e.target.value)}
                      placeholder="RUTA 02 · NORTE"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm font-mono-tabular focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="rt-fare"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Tarifa Base (COP)', 'Base Fare (COP)')}
                    </label>
                    <input
                      id="rt-fare"
                      type="number"
                      step={500}
                      min={2000}
                      value={routeFare}
                      onChange={(e) => setRouteFare(e.target.value)}
                      placeholder="9000"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm font-mono-tabular focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="rt-name"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {tr('Nombre del Corredor', 'Corridor Name')}
                  </label>
                  <input
                    id="rt-name"
                    type="text"
                    value={routeName}
                    onChange={(e) => setRouteName(e.target.value)}
                    placeholder={tr('Ej. Facatativá – El Rosal – Bogotá Calle 80', 'e.g. Facatativá – El Rosal – Bogotá Calle 80')}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="rt-origin"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Origen', 'Origin')}
                    </label>
                    <input
                      id="rt-origin"
                      type="text"
                      value={routeOrigin}
                      onChange={(e) => setRouteOrigin(e.target.value)}
                      placeholder="Facatativá"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="rt-dest"
                      className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {tr('Destino', 'Destination')}
                    </label>
                    <input
                      id="rt-dest"
                      type="text"
                      value={routeDest}
                      onChange={(e) => setRouteDest(e.target.value)}
                      placeholder="Bogotá (Calle 80)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[var(--role-primary)]"
                      required
                    />
                  </div>
                </div>

                <div className="pt-2 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {tr('Paraderos Ordenados y Coordenadas', 'Ordered Stops & Coordinates')} ({draftStops.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleAddStopRow}
                      className="text-xs font-bold text-[var(--role-soft-text)] dark:text-slate-200 hover:underline inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      {tr('Agregar paradero', 'Add stop')}
                    </button>
                  </div>

                  {draftStops.map((stop, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-full bg-[var(--role-primary)] text-white font-mono-tabular text-[11px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={stop.name}
                          onChange={(e) => handleUpdateStop(idx, 'name', e.target.value)}
                          placeholder={tr(
                            `Nombre paradero #${idx + 1} (ej. Terminal Facatativá)`,
                            `Stop #${idx + 1} name (e.g. Terminal Facatativá)`
                          )}
                          aria-label={`${tr('Nombre del paradero', 'Stop name')} ${idx + 1}`}
                          className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 text-xs font-semibold"
                        />
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveStop(idx, -1)}
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-30"
                          aria-label={`${tr('Subir paradero', 'Move stop up')} ${idx + 1}`}
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draftStops.length - 1}
                          onClick={() => handleMoveStop(idx, 1)}
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white disabled:opacity-30"
                          aria-label={`${tr('Bajar paradero', 'Move stop down')} ${idx + 1}`}
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        {draftStops.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveStopRow(idx)}
                            className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-950/50"
                            aria-label={`${tr('Eliminar paradero', 'Remove stop')} ${idx + 1}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={stop.municipality}
                          onChange={(e) => handleUpdateStop(idx, 'municipality', e.target.value)}
                          placeholder={tr('Municipio', 'Municipality')}
                          aria-label={`${tr('Municipio paradero', 'Stop municipality')} ${idx + 1}`}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 text-xs"
                        />
                        <input
                          type="text"
                          value={stop.lat}
                          onChange={(e) => handleUpdateStop(idx, 'lat', e.target.value)}
                          placeholder="Lat (4.8136)"
                          aria-label={`Lat ${idx + 1}`}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 text-xs font-mono-tabular"
                        />
                        <input
                          type="text"
                          value={stop.lng}
                          onChange={(e) => handleUpdateStop(idx, 'lng', e.target.value)}
                          placeholder="Lng (-74.3545)"
                          aria-label={`Lng ${idx + 1}`}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 text-xs font-mono-tabular"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {routeError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs font-semibold text-[#B91C1C] dark:text-red-300 flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{routeError}</span>
                  </div>
                )}

                {routeSuccess && (
                  <div
                    role="status"
                    className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-200 flex items-start gap-2"
                  >
                    <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{routeSuccess}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={routeSubmitting}
                  className="w-full py-3.5 px-5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white border border-white/15 font-display font-bold text-sm flex items-center justify-center gap-2 min-h-[48px] transition-colors"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {routeSubmitting
                      ? tr('Publicando...', 'Publishing...')
                      : tr('Crear Ruta Maestra', 'Create Master Route')}
                  </span>
                </button>
              </form>
            </section>

            {/* Active Master Routes Directory */}
            <section
              className="lg:col-span-6 space-y-3.5"
              aria-label={tr('Rutas maestras registradas', 'Registered master routes')}
            >
              <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                {tr('Rutas Maestras Activas', 'Active Master Routes')} ({routes.length})
              </h2>

              {routes.map((route) => (
                <article
                  key={route.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: route.route_color || '#1D4ED8' }}
                          aria-hidden="true"
                        />
                        <span className="text-[11px] font-mono-tabular font-bold text-[var(--role-soft-text)] dark:text-slate-300">
                          {route.code}
                        </span>
                        {route.fleet_company && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-300">
                            {route.fleet_company}
                          </span>
                        )}
                        {route.service_pattern && (
                          <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-[10px] font-bold text-blue-700 dark:text-blue-300">
                            {route.service_pattern}
                          </span>
                        )}
                      </div>
                      <h3 className="font-display font-extrabold text-base text-slate-900 dark:text-white mt-1">
                        {route.name}
                      </h3>
                    </div>
                    <span className="font-mono-tabular font-extrabold text-sm text-[#16A34A] dark:text-emerald-400 shrink-0">
                      {formatCOP(route.base_fare_cop)}
                    </span>
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {route.origin} → {route.destination} ·{' '}
                    <span className="font-mono-tabular">{route.distance_km} km</span> ·{' '}
                    <span className="font-mono-tabular">
                      {route.estimated_duration_min} min
                    </span>{' '}
                    ·{' '}
                    <span className="font-mono-tabular">
                      {route.stops.length} {tr('paraderos', 'stops')}
                    </span>
                  </p>

                  {route.alternate_corridor_note && (
                    <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-2.5 py-1.5">
                      {route.alternate_corridor_note}
                    </p>
                  )}

                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                    {route.stops.map((stop) => (
                      <div
                        key={stop.id}
                        className="flex flex-wrap items-center justify-between gap-2 text-[11px] py-1 px-2 rounded-lg bg-slate-50/80 dark:bg-slate-800/60"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <MapPin
                            className="w-3 h-3 shrink-0"
                            style={{ color: route.route_color || '#1D4ED8' }}
                            aria-hidden="true"
                          />
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {stop.name}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            ({stop.municipality})
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {typeof stop.eta_offset_min === 'number' && (
                            <span className="font-mono-tabular text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                              +{stop.eta_offset_min} min
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                            {formatBoardingPolicyLabel(stop.boarding_policy)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </article>
              ))}

              {/* City-by-City Official Stops Coverage Summary */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                  {tr('Cobertura de Paradas Oficiales por Ciudad y Municipio', 'Official Stops Coverage by City & Municipality')}
                </h3>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  {officialStopsByCity.map((cityGroup) => (
                    <div
                      key={cityGroup.municipality}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 space-y-1.5"
                    >
                      <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {cityGroup.municipality}{' '}
                        <span className="font-mono-tabular text-slate-400 font-semibold">
                          ({cityGroup.stops.length})
                        </span>
                      </p>
                      <ul className="space-y-1">
                        {cityGroup.stops.map((st) => (
                          <li
                            key={`${cityGroup.municipality}-${st.name}`}
                            className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2"
                          >
                            <span className="truncate font-medium">{st.name}</span>
                            <span className="text-[10px] text-slate-400 shrink-0">
                              {formatBoardingPolicyLabel(st.boarding_policy)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        ) : activeTab === 'boarding' ? (
          /* Tab 3: Live Passenger Boarding & Alighting Control + Instant Seat Release + Offline Resilience */
          <div data-testid="admin-boarding-panel" className="space-y-5">
            {/* Offline Validation Backup & Network Status Strip */}
            <div
              data-testid="admin-offline-status-bar"
              className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                isOfflineValidationMode
                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isOfflineValidationMode
                      ? 'bg-amber-600 text-white'
                      : 'bg-emerald-600 text-white'
                  }`}
                >
                  {isOfflineValidationMode ? (
                    <WifiOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Wifi className="w-4 h-4" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      data-testid="offline-network-badge"
                      className={`text-xs font-extrabold uppercase tracking-wide ${
                        isOfflineValidationMode
                          ? 'text-amber-900 dark:text-amber-200'
                          : 'text-emerald-800 dark:text-emerald-300'
                      }`}
                    >
                      {isOfflineValidationMode
                        ? tr('Modo Offline (Cola Local Activa)', 'Offline Mode (Local Queue Active)')
                        : tr('En línea · Validación en tiempo real', 'Online · Real-time validation')}
                    </span>
                    {offlineValidationQueue.length > 0 && (
                      <span
                        data-testid="offline-queue-count"
                        className="font-mono-tabular text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-200 dark:bg-amber-900 text-amber-950 dark:text-amber-100"
                      >
                        {offlineValidationQueue.length} {tr('en cola local', 'queued locally')}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    {lastOfflineSyncMessage ||
                      tr(
                        'Si falla la red en carretera, las validaciones QR y abordajes se almacenan en localStorage y se sincronizan automáticamente al volver la señal.',
                        'If road signal drops, QR & boarding validations queue in localStorage and auto-sync when online.'
                      )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {offlineValidationQueue.length > 0 && !isOfflineValidationMode && (
                  <button
                    type="button"
                    data-testid="admin-sync-offline-btn"
                    onClick={() => syncOfflineValidationQueue()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    {tr('Sincronizar ahora', 'Sync now')}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="toggle-offline-mode-btn"
                  onClick={() => setOfflineValidationMode(!isOfflineValidationMode)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors ${
                    isOfflineValidationMode
                      ? 'bg-emerald-700 hover:bg-emerald-800 border-emerald-700 text-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {isOfflineValidationMode ? (
                    <>
                      <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                      {tr('Restablecer Conexión y Sincronizar', 'Restore Connection & Sync')}
                    </>
                  ) : (
                    <>
                      <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
                      {tr('Activar Modo Offline', 'Enable Offline Mode')}
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Active Bus Selector */}
            <section
              aria-label={tr('Seleccionar vehículo activo', 'Select active vehicle')}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                    {tr('Control en Tiempo Real de Subidas, Bajadas y Liberación de Sillas', 'Live Passenger Boarding, Alighting & Instant Seat Release')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Al registrar la bajada de un pasajero, su silla queda disponible al instante para nuevos abordajes en paradas intermedias.',
                      'Logging a passenger alighting immediately releases their seat for intermediate-stop bookings.'
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 font-bold text-emerald-700 dark:text-emerald-300 font-mono-tabular">
                    {totalBoardingsCount} {tr('subidas', 'boardings')}
                  </span>
                  <span className="px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 font-bold text-sky-700 dark:text-sky-300 font-mono-tabular">
                    {totalAlightingsCount} {tr('bajadas / liberadas', 'alightings / freed')}
                  </span>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {despachosActivos.map((bus) => {
                  const isSelected = selectedBoardingBus?.dispatch_id === bus.dispatch_id;
                  const occupiedCount = bus.occupied_seats.length;
                  const freeCount = Math.max(0, (bus.total_seats || 40) - occupiedCount);
                  return (
                    <button
                      key={bus.dispatch_id}
                      type="button"
                      data-testid={`admin-boarding-bus-${bus.plate}`}
                      onClick={() => {
                        setSelectedBoardingDispatchId(bus.dispatch_id);
                        setSelectedSeatNumber(null);
                        setBoardingFeedback(null);
                      }}
                      className={`text-left p-3.5 rounded-xl border transition-all ${
                        isSelected
                          ? 'bg-[var(--role-soft-bg)] dark:bg-slate-800 border-[var(--role-primary)] ring-1 ring-[var(--role-primary)]'
                          : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: bus.route_color || '#1D4ED8' }}
                            aria-hidden="true"
                          />
                          <span className="font-mono-tabular font-extrabold text-sm text-slate-900 dark:text-white">
                            {bus.plate}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {bus.internal_number}
                          </span>
                        </div>
                        <span className="font-mono-tabular text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                          {freeCount} {tr('libres', 'free')}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 mt-1 truncate">
                        {bus.company}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {bus.route_name} ·{' '}
                        <span className="font-mono-tabular font-bold">
                          {occupiedCount}/{bus.total_seats || 40}
                        </span>
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {boardingFeedback && (
              <div
                role="status"
                data-testid="admin-boarding-feedback"
                className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2.5 ${
                  boardingFeedback.type === 'bajada'
                    ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-200 dark:border-sky-800 text-sky-900 dark:text-sky-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{boardingFeedback.message}</span>
              </div>
            )}

            <div className="grid lg:grid-cols-12 gap-5 items-start">
              {/* Interactive Live Seat Map & Action Controls */}
              <section
                data-testid="admin-live-seatmap"
                className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                {selectedBoardingBus ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                          {tr('Plano de Sillas en Vivo', 'Live Seat Floorplan')} ·{' '}
                          <span className="font-mono-tabular">{selectedBoardingBus.plate}</span>
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {tr(
                            'Haz clic en una silla ocupada (ámbar) para bajar pasajero y liberarla, o en una libre (verde) para subir pasajero.',
                            'Click an occupied (amber) seat to register alighting & release it, or a free (green) seat to board.'
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-400 dark:bg-emerald-900/60 dark:border-emerald-600" />
                        {tr('Libre', 'Free')} ({(selectedBoardingBus.total_seats || 40) - occupiedSeatSet.size})
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded bg-amber-100 border border-amber-500 dark:bg-amber-900/60 dark:border-amber-500" />
                        {tr('Ocupada', 'Occupied')} ({occupiedSeatSet.size})
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-3 h-3 rounded bg-[var(--role-primary)]" />
                        {tr('Seleccionada', 'Selected')}
                      </span>
                    </div>

                    {/* 40-Seat Bus Cabin Grid (2 left + aisle + 2 right) */}
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
                      {Array.from(
                        { length: Math.ceil((selectedBoardingBus.total_seats || 40) / 4) },
                        (_, rowIdx) => {
                          const base = rowIdx * 4;
                          const rowSeats = [base + 1, base + 2, base + 3, base + 4].filter(
                            (n) => n <= (selectedBoardingBus.total_seats || 40)
                          );
                          return (
                            <div key={rowIdx} className="grid grid-cols-5 gap-1.5 items-center">
                              {rowSeats.slice(0, 2).map((seatNum) => {
                                const isOcc = occupiedSeatSet.has(seatNum);
                                const isSel = selectedSeatNumber === seatNum;
                                return (
                                  <button
                                    key={seatNum}
                                    type="button"
                                    data-testid={`admin-seat-${seatNum}`}
                                    data-seat-status={isOcc ? 'ocupada' : 'disponible'}
                                    onClick={() => handleSelectAdminSeat(seatNum)}
                                    className={`h-9 rounded-lg font-mono-tabular text-xs font-extrabold border transition-all ${
                                      isSel
                                        ? 'bg-[var(--role-primary)] text-white border-[var(--role-primary)] ring-2 ring-offset-1 ring-[var(--role-primary)]'
                                        : isOcc
                                          ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-600 hover:bg-amber-200 dark:hover:bg-amber-900/80'
                                          : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                                    }`}
                                    aria-label={`${tr('Silla', 'Seat')} ${seatNum} ${isOcc ? tr('ocupada', 'occupied') : tr('disponible', 'available')}`}
                                  >
                                    {seatNum}
                                  </button>
                                );
                              })}
                              <div className="text-center text-[10px] font-mono-tabular text-slate-400">
                                {rowIdx + 1}
                              </div>
                              {rowSeats.slice(2, 4).map((seatNum) => {
                                const isOcc = occupiedSeatSet.has(seatNum);
                                const isSel = selectedSeatNumber === seatNum;
                                return (
                                  <button
                                    key={seatNum}
                                    type="button"
                                    data-testid={`admin-seat-${seatNum}`}
                                    data-seat-status={isOcc ? 'ocupada' : 'disponible'}
                                    onClick={() => handleSelectAdminSeat(seatNum)}
                                    className={`h-9 rounded-lg font-mono-tabular text-xs font-extrabold border transition-all ${
                                      isSel
                                        ? 'bg-[var(--role-primary)] text-white border-[var(--role-primary)] ring-2 ring-offset-1 ring-[var(--role-primary)]'
                                        : isOcc
                                          ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-600 hover:bg-amber-200 dark:hover:bg-amber-900/80'
                                          : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
                                    }`}
                                    aria-label={`${tr('Silla', 'Seat')} ${seatNum} ${isOcc ? tr('ocupada', 'occupied') : tr('disponible', 'available')}`}
                                  >
                                    {seatNum}
                                  </button>
                                );
                              })}
                            </div>
                          );
                        }
                      )}
                    </div>

                    {/* Action Form for Selected Seat */}
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 space-y-3">
                      {selectedSeatNumber === null ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-2">
                          {tr(
                            'Selecciona una silla del plano superior para registrar subida o bajada con liberación inmediata.',
                            'Select any seat above to log boarding or alighting with instant seat release.'
                          )}
                        </p>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-tabular text-sm font-extrabold text-slate-900 dark:text-white">
                              {tr('Silla seleccionada', 'Selected Seat')}: #{selectedSeatNumber}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                selectedSeatIsOccupied
                                  ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-200'
                                  : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/80 dark:text-emerald-200'
                              }`}
                            >
                              {selectedSeatIsOccupied
                                ? tr('Ocupada · Lista para Bajada', 'Occupied · Ready to Alight')
                                : tr('Libre · Lista para Subida', 'Free · Ready to Board')}
                            </span>
                          </div>

                          <div>
                            <label
                              htmlFor="adm-boarding-stop"
                              className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1"
                            >
                              {tr('Parada / Ciudad del Evento', 'Event Stop / City')}
                            </label>
                            <select
                              id="adm-boarding-stop"
                              data-testid="admin-boarding-stop-select"
                              value={boardingStopId}
                              onChange={(e) => setBoardingStopId(e.target.value)}
                              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-900 dark:text-white"
                            >
                              {selectedBusRoute.stops.map((st) => (
                                <option key={st.id} value={st.id}>
                                  {st.name} ({st.municipality}) · {formatBoardingPolicyLabel(st.boarding_policy)}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div>
                              <label
                                htmlFor="adm-boarding-pax"
                                className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1"
                              >
                                {tr('Pasajero', 'Passenger')}
                              </label>
                              <input
                                id="adm-boarding-pax"
                                data-testid="admin-boarding-passenger-input"
                                type="text"
                                value={boardingPassengerName}
                                onChange={(e) => setBoardingPassengerName(e.target.value)}
                                placeholder={tr('Nombre del pasajero', 'Passenger name')}
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="adm-boarding-ticket"
                                className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1"
                              >
                                {tr('Código Tiquete (opcional)', 'Ticket Code (optional)')}
                              </label>
                              <input
                                id="adm-boarding-ticket"
                                data-testid="admin-boarding-ticket-input"
                                type="text"
                                value={boardingTicketCode}
                                onChange={(e) => setBoardingTicketCode(e.target.value.toUpperCase())}
                                placeholder="VC-XXXXXX"
                                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono-tabular uppercase text-slate-900 dark:text-white"
                              />
                            </div>
                          </div>

                          {selectedSeatIsOccupied ? (
                            <button
                              type="button"
                              data-testid="admin-register-alighting-btn"
                              onClick={() => handleConfirmBoardingOrAlighting('bajada')}
                              className="w-full py-3 px-4 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-display font-bold text-xs flex items-center justify-center gap-2 min-h-[44px] transition-colors"
                            >
                              <ArrowDownLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>
                                {tr(
                                  `Registrar Bajada y Liberar Silla #${selectedSeatNumber}`,
                                  `Log Alighting & Release Seat #${selectedSeatNumber}`
                                )}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid="admin-register-boarding-btn"
                              onClick={() => handleConfirmBoardingOrAlighting('subida')}
                              className="w-full py-3 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-display font-bold text-xs flex items-center justify-center gap-2 min-h-[44px] transition-colors"
                            >
                              <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>
                                {tr(
                                  `Registrar Subida (Abordaje) Silla #${selectedSeatNumber}`,
                                  `Log Boarding Seat #${selectedSeatNumber}`
                                )}
                              </span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    {tr('No hay buses activos en despacho.', 'No active buses dispatched.')}
                  </p>
                )}
              </section>

              {/* Real-Time Boarding & Alighting Event Log */}
              <section
                data-testid="admin-boarding-logs-section"
                className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                      {tr('Registro de Subida y Bajada de Pasajeros', 'Passenger Boarding & Alighting Log')}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {tr(
                        'Bitácora cronológica en tiempo real sincronizada con mapa, despachador y pasajero',
                        'Real-time chronological ledger synchronized with map, dispatcher, and passenger views'
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: tr('Todos', 'All') },
                        { id: 'subida', label: tr('Subidas', 'Boardings') },
                        { id: 'bajada', label: tr('Bajadas', 'Alightings') },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setBoardingLogFilter(f.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                          boardingLogFilter === f.id
                            ? 'bg-[var(--role-primary)] text-white border-[var(--role-primary)]'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setBoardingOnlySelectedBus((v) => !v)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                        boardingOnlySelectedBus
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {boardingOnlySelectedBus && selectedBoardingBus
                        ? `${tr('Solo', 'Only')} ${selectedBoardingBus.plate}`
                        : tr('Toda la flota', 'All Fleet')}
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table
                    data-testid="admin-boarding-logs-table"
                    className="w-full text-left border-collapse"
                  >
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-3">{tr('Evento', 'Event')}</th>
                        <th className="py-3 px-3">{tr('Hora', 'Time')}</th>
                        <th className="py-3 px-3">{tr('Bus / Silla', 'Bus / Seat')}</th>
                        <th className="py-3 px-3">{tr('Parada / Ciudad', 'Stop / City')}</th>
                        <th className="py-3 px-3">{tr('Pasajero / Validación', 'Passenger / Method')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {filteredBoardingLogs.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="py-8 px-4 text-center text-slate-500 dark:text-slate-400"
                          >
                            {tr(
                              'No hay registros de subida o bajada con este filtro.',
                              'No boarding or alighting records match this filter.'
                            )}
                          </td>
                        </tr>
                      ) : (
                        filteredBoardingLogs.map((log) => {
                          const seatsLabel =
                            log.seat_numbers && log.seat_numbers.length > 1
                              ? `#${log.seat_numbers.join(', #')}`
                              : `#${log.seat_number}`;
                          const isBajada = log.event_type === 'bajada';
                          return (
                            <tr
                              key={log.id}
                              data-testid={`boarding-log-row-${log.event_type}`}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                            >
                              <td className="py-3 px-3 whitespace-nowrap">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                    isBajada
                                      ? 'bg-sky-100 text-sky-900 dark:bg-sky-950/70 dark:text-sky-300'
                                      : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-300'
                                  }`}
                                >
                                  {isBajada ? (
                                    <ArrowDownLeft className="w-3 h-3" aria-hidden="true" />
                                  ) : (
                                    <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                                  )}
                                  {isBajada
                                    ? tr('Bajada · Liberada', 'Alighting · Freed')
                                    : tr('Subida', 'Boarding')}
                                </span>
                              </td>
                              <td className="py-3 px-3 font-mono-tabular font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400" aria-hidden="true" />
                                  {log.time_label}
                                </span>
                              </td>
                              <td className="py-3 px-3 font-mono-tabular whitespace-nowrap">
                                <span className="font-extrabold text-slate-900 dark:text-white">
                                  {log.plate}
                                </span>
                                <span className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                  {tr('Silla', 'Seat')} {seatsLabel}
                                </span>
                              </td>
                              <td className="py-3 px-3">
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                  {log.stop_name}
                                </span>
                                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                                  {log.municipality}
                                </span>
                              </td>
                              <td className="py-3 px-3">
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  {log.passenger_name}
                                </span>
                                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                                  {log.validation_method}
                                  {log.ticket_code ? ` · ${log.ticket_code}` : ''}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
        ) : (
          /* Tab 4: Cuadre de Caja / Liquidación Automática por Planilla y Flota + Relevo Mecánico */
          <div data-testid="admin-settlement-panel" className="space-y-5">
            {settlementNotice && (
              <div
                role="status"
                className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{settlementNotice}</span>
              </div>
            )}

            {/* Financial Settlement Totals */}
            <div className="grid sm:grid-cols-3 gap-4">
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-blue-200 dark:border-blue-800/70 p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                  {tr('Total Recaudado Tiquetes QR', 'Total Digital QR Revenue')}
                </p>
                <p
                  data-testid="admin-settlement-qr-total"
                  className="font-mono-tabular font-extrabold text-2xl text-slate-900 dark:text-white mt-1.5"
                >
                  {formatCOP(fleetSettlementSummary.total_digital_qr_cop)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {tr('Pagos digitales Nequi, DaviPlata, PSE y Tarjeta', 'Nequi, DaviPlata, PSE & Card digital sales')}
                </p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-200 dark:border-amber-800/70 p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                  {tr('Total Estimado Efectivo en Vía', 'Estimated Cash En Route')}
                </p>
                <p
                  data-testid="admin-settlement-cash-total"
                  className="font-mono-tabular font-extrabold text-2xl text-slate-900 dark:text-white mt-1.5"
                >
                  {formatCOP(fleetSettlementSummary.total_cash_en_via_cop)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {tr('Pasajeros abordados en vía sin tiquete QR previo', 'Roadside passengers boarded without prior QR')}
                </p>
              </div>

              <div className="bg-emerald-50 dark:bg-emerald-950/40 rounded-2xl border border-emerald-300 dark:border-emerald-700 p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                  {tr('Saldo Neto Total de la Jornada', 'Total Shift Net Balance')}
                </p>
                <p
                  data-testid="admin-settlement-net-total"
                  className="font-mono-tabular font-extrabold text-2xl text-emerald-900 dark:text-emerald-200 mt-1.5"
                >
                  {formatCOP(fleetSettlementSummary.total_net_cop)}
                </p>
                <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80 mt-1">
                  {fleetSettlementSummary.by_waybill.length} {tr('planillas activas consolidadas', 'active waybills consolidated')}
                </p>
              </div>
            </div>

            {/* Settlement by Fleet Company */}
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                  {tr('Liquidación Consolidada por Flota / Empresa', 'Consolidated Settlement by Fleet Company')}
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">{tr('Empresa / Flota', 'Company / Fleet')}</th>
                      <th className="py-3 px-3 text-right">{tr('Unidades', 'Units')}</th>
                      <th className="py-3 px-3 text-right">{tr('Pasajeros', 'Passengers')}</th>
                      <th className="py-3 px-3 text-right">{tr('Digital QR', 'Digital QR')}</th>
                      <th className="py-3 px-3 text-right">{tr('Efectivo en Vía', 'Cash En Route')}</th>
                      <th className="py-3 px-4 text-right">{tr('Saldo Neto', 'Net Balance')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {fleetSettlementSummary.by_company.map((row) => (
                      <tr key={row.company} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                          {row.company}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular font-semibold">
                          {row.units_count}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular font-semibold">
                          {row.total_passengers}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular font-bold text-blue-700 dark:text-blue-400">
                          {formatCOP(row.digital_qr_total_cop)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular font-bold text-amber-700 dark:text-amber-400">
                          {formatCOP(row.cash_en_via_total_cop)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-extrabold text-emerald-700 dark:text-emerald-400">
                          {formatCOP(row.net_total_cop)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Settlement by Individual Waybill / Plate + Quick Mechanical Relief */}
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white">
                    {tr('Cuadre de Caja por Planilla / Placa', 'Cash Settlement by Waybill / Plate')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tr(
                      'Desglose automático por vehículo activo con acceso a relevo mecánico inmediato.',
                      'Automatic breakdown per active vehicle with quick mechanical relief transfer.'
                    )}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">{tr('Planilla / Placa', 'Waybill / Plate')}</th>
                      <th className="py-3 px-3">{tr('Conductor / Flota', 'Driver / Fleet')}</th>
                      <th className="py-3 px-3 text-right">{tr('QR Digital', 'Digital QR')}</th>
                      <th className="py-3 px-3 text-right">{tr('Efectivo en Vía', 'Cash En Route')}</th>
                      <th className="py-3 px-3 text-right">{tr('Saldo Neto', 'Net Balance')}</th>
                      <th className="py-3 px-4 text-right">{tr('Contingencia', 'Contingency')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {fleetSettlementSummary.by_waybill.map((row) => (
                      <tr key={row.dispatch_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="font-mono-tabular font-extrabold text-slate-900 dark:text-white">
                            {row.plate}
                          </span>
                          <span className="block text-[11px] font-mono-tabular text-slate-500 dark:text-slate-400">
                            {row.planilla_number}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {row.driver_name}
                          </span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                            {row.company}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular">
                          <span className="font-bold text-blue-700 dark:text-blue-400">
                            {formatCOP(row.digital_qr_total_cop)}
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            {row.digital_qr_seats_count} sillas QR
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular">
                          <span className="font-bold text-amber-700 dark:text-amber-400">
                            {formatCOP(row.cash_en_via_total_cop)}
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            {row.cash_en_via_passengers_count} pax vía
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono-tabular font-extrabold text-emerald-700 dark:text-emerald-400">
                          {formatCOP(row.net_total_cop)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {adminTransferSourceId === row.dispatch_id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <select
                                aria-label={`Relevo para ${row.plate}`}
                                value={adminTransferYardId}
                                onChange={(e) => setAdminTransferYardId(e.target.value)}
                                className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-[11px] font-semibold"
                              >
                                {pendingYardBuses.map((y) => (
                                  <option key={y.id} value={y.id}>
                                    {y.plate} ({y.company})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={handleExecuteAdminTransfer}
                                className="px-2.5 py-1 rounded-lg bg-amber-600 text-white text-[11px] font-bold"
                              >
                                {tr('Confirmar', 'Confirm')}
                              </button>
                              <button
                                type="button"
                                onClick={() => setAdminTransferSourceId(null)}
                                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={pendingYardBuses.length === 0}
                              onClick={() => handleOpenAdminTransfer(row.dispatch_id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-[11px] font-bold disabled:opacity-40"
                            >
                              <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                              {tr('Trasbordar', 'Transfer')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Mechanical Transfer History */}
            {mechanicalTransfers.length > 0 && (
              <section className="bg-white dark:bg-slate-900 rounded-2xl border border-amber-200 dark:border-amber-800/70 p-5 space-y-3">
                <h3 className="font-display text-sm font-extrabold text-slate-900 dark:text-white">
                  {tr('Historial de Trasbordos por Novedad Mecánica', 'Mechanical Breakdown Transfer Audit')}
                </h3>
                <div className="space-y-2">
                  {mechanicalTransfers.map((trf) => (
                    <div
                      key={trf.id}
                      className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-mono-tabular font-extrabold text-slate-900 dark:text-white">
                          {trf.source_plate} → {trf.target_plate}{' '}
                          <span className="font-sans font-semibold text-slate-600 dark:text-slate-300">
                            · {trf.company}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          {trf.reason} · {trf.passengers_transferred} sillas y {trf.tickets_transferred} QR transferidos ($0 COP)
                        </p>
                      </div>
                      <span className="font-mono-tabular font-bold text-amber-900 dark:text-amber-200">
                        {trf.time_label}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
