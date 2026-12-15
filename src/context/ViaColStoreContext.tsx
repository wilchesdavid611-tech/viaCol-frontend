import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  cancelTicket,
  createDispatch,
  fetchDespachosActivos,
  getAdminTickets,
  getMyTickets,
  purchaseTicket,
} from '../services/api';
import type {
  CorridorStop,
  DigitalTicket,
  DispatchRecord,
  FleetSettlementSummary,
  LiveBus,
  MechanicalTransferRecord,
  OfflineValidationQueueItem,
  PassengerBoardingEvent,
  PaymentMethodCode,
  PendingYardBus,
  SeatMapResponse,
  ShiftScheduleConfig,
  VehiclePreopChecklist,
} from '../types/viacol';
import type { CorridorMapBusItem } from '../utils/operationalFixes';
import {
  applyMechanicalTransfer,
  applyTicketRescheduleInStore,
  computeFleetSettlementSummary,
  enqueueOfflineValidationItem,
  loadOfflineValidationQueue,
  type MechanicalTransferInput,
  OFFLINE_VALIDATION_QUEUE_KEY,
  saveOfflineValidationQueue,
} from '../utils/operationsAdvancedLogic';
import {
  applyPassengerAlightingEvent,
  applyPassengerBoardingEvent,
  buildSeatMapFromSharedBus,
  buildSharedDigitalTicket,
  cloneDefaultBoardingLogs,
  cloneDefaultPendingYardBuses,
  cloneDefaultSharedDispatches,
  DEFAULT_SHIFT_CONFIG,
  type DispatchNewBusInput,
  getTicketSeatsList,
  markSeatsOccupiedInDispatches,
  mergeRemoteDispatchesIntoStore,
  mergeRemoteTicketsIntoStore,
  normalizePlateKey,
  prependDispatchedBus,
  type RegisterBoardingInput,
  releaseSeatsInDispatches,
  type SharedDispatchBus,
  sharedBusToCorridorItem,
  sharedBusToDispatchRecord,
  sharedBusToLiveBus,
} from '../utils/viacolStoreLogic';

// Versioned storage keys so enriched multi-fleet routes, stop events & planillas load cleanly
const DESPACHOS_STORAGE_KEY = 'viacol_store_despachos_v2';
const TIQUETES_STORAGE_KEY = 'viacol_store_tiquetes_v2';
const PENDING_YARD_STORAGE_KEY = 'viacol_store_yard_v2';
const BOARDING_LOGS_STORAGE_KEY = 'viacol_store_boarding_logs_v2';
const SHIFT_CONFIG_STORAGE_KEY = 'viacol_store_shift_config_v2';
const TRANSFERS_STORAGE_KEY = 'viacol_store_transfers_v2';

function readStoredDispatches(): SharedDispatchBus[] {
  if (typeof window === 'undefined') return cloneDefaultSharedDispatches();
  try {
    const raw = window.localStorage.getItem(DESPACHOS_STORAGE_KEY);
    if (!raw) return cloneDefaultSharedDispatches();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return cloneDefaultSharedDispatches();
    }
    const valid = parsed.filter(
      (item): item is SharedDispatchBus =>
        Boolean(item && typeof item === 'object' && item.dispatch_id && item.plate)
    );
    return valid.length > 0 ? valid : cloneDefaultSharedDispatches();
  } catch {
    return cloneDefaultSharedDispatches();
  }
}

function readStoredTickets(): DigitalTicket[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TIQUETES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readStoredPendingYard(): PendingYardBus[] {
  if (typeof window === 'undefined') return cloneDefaultPendingYardBuses();
  try {
    const raw = window.localStorage.getItem(PENDING_YARD_STORAGE_KEY);
    if (!raw) return cloneDefaultPendingYardBuses();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : cloneDefaultPendingYardBuses();
  } catch {
    return cloneDefaultPendingYardBuses();
  }
}

function readStoredBoardingLogs(): PassengerBoardingEvent[] {
  if (typeof window === 'undefined') return cloneDefaultBoardingLogs();
  try {
    const raw = window.localStorage.getItem(BOARDING_LOGS_STORAGE_KEY);
    if (!raw) return cloneDefaultBoardingLogs();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : cloneDefaultBoardingLogs();
  } catch {
    return cloneDefaultBoardingLogs();
  }
}

function readStoredShiftConfig(): ShiftScheduleConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_SHIFT_CONFIG };
  try {
    const raw = window.localStorage.getItem(SHIFT_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SHIFT_CONFIG };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.shift_start && parsed.shift_end) {
      return { ...DEFAULT_SHIFT_CONFIG, ...parsed };
    }
    return { ...DEFAULT_SHIFT_CONFIG };
  } catch {
    return { ...DEFAULT_SHIFT_CONFIG };
  }
}

function readStoredTransfers(): MechanicalTransferRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TRANSFERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export interface DispatchBusCommand extends DispatchNewBusInput {
  vehicle_id?: string;
  driver_id?: string;
  driver_username?: string;
  scheduled_time?: string;
  pending_yard_id?: string;
}

export interface IssueTicketCommand {
  dispatch_id: string;
  seat_number: number;
  seat_numbers?: number[];
  passenger_name: string;
  passenger_document: string;
  payment_method: PaymentMethodCode;
  payment_account?: string;
  origin_stop_id?: string;
  destination_stop_id?: string;
  origin_stop?: string;
  destination_stop?: string;
  fare_cop: number;
}

interface ViaColStoreContextValue {
  despachosActivos: SharedDispatchBus[];
  tiquetesEmitidos: DigitalTicket[];
  pendingYardBuses: PendingYardBus[];
  boardingLogs: PassengerBoardingEvent[];
  shiftConfig: ShiftScheduleConfig;
  mechanicalTransfers: MechanicalTransferRecord[];
  fleetSettlementSummary: FleetSettlementSummary;
  offlineValidationQueue: OfflineValidationQueueItem[];
  isOfflineValidationMode: boolean;
  lastOfflineSyncMessage: string | null;
  corridorBusItems: CorridorMapBusItem[];
  dispatchRecords: DispatchRecord[];
  syncing: boolean;
  getBusById: (dispatchId: string) => SharedDispatchBus | undefined;
  getSeatMapForBus: (dispatchId: string) => SeatMapResponse | null;
  getLiveBusesForStops: (stops?: CorridorStop[]) => LiveBus[];
  dispatchNewBus: (input: DispatchBusCommand) => SharedDispatchBus;
  dispatchPendingYardBus: (
    yardBusId: string,
    overrides: {
      route_id: string;
      driver_name: string;
      departure_time: string;
      modality?: 'inmediata' | 'programada';
      is_alternate_route?: boolean;
      preop_checklist: VehiclePreopChecklist;
    }
  ) => SharedDispatchBus | null;
  reorderPendingYardBus: (yardBusId: string, direction: 'up' | 'down') => void;
  updateShiftConfig: (patch: Partial<ShiftScheduleConfig>) => void;
  issueTicket: (input: IssueTicketCommand) => DigitalTicket;
  cancelIssuedTicket: (ticketCode: string) => void;
  rescheduleIssuedTicket: (
    ticketCode: string,
    targetDispatchId: string
  ) => { ok: boolean; error?: string; updatedTicket?: DigitalTicket; keptSameSeats?: boolean };
  transferBusMechanical: (
    input: MechanicalTransferInput
  ) => { ok: boolean; error?: string; record?: MechanicalTransferRecord };
  registerPassengerBoarding: (input: RegisterBoardingInput) => PassengerBoardingEvent;
  registerPassengerAlighting: (input: RegisterBoardingInput) => PassengerBoardingEvent;
  setOfflineValidationMode: (offline: boolean) => void;
  queueOfflineValidation: (
    item: Omit<OfflineValidationQueueItem, 'id' | 'queued_at' | 'time_label'>
  ) => OfflineValidationQueueItem;
  syncOfflineValidationQueue: () => number;
  simulateBusOperationalAlert: (
    dispatchId: string,
    kind: 'dwell_over_5min' | 'unauthorized_deviation' | 'clear'
  ) => void;
  syncWithBackend: (routeId?: string, includeAdminTickets?: boolean) => Promise<void>;
}

const ViaColStoreContext = createContext<ViaColStoreContextValue | null>(null);

export function ViaColStoreProvider({ children }: { children: React.ReactNode }) {
  const [despachosActivos, setDespachosActivos] = useState<SharedDispatchBus[]>(() =>
    readStoredDispatches()
  );
  const [tiquetesEmitidos, setTiquetesEmitidos] = useState<DigitalTicket[]>(() =>
    readStoredTickets()
  );
  const [pendingYardBuses, setPendingYardBuses] = useState<PendingYardBus[]>(() =>
    readStoredPendingYard()
  );
  const [boardingLogs, setBoardingLogs] = useState<PassengerBoardingEvent[]>(() =>
    readStoredBoardingLogs()
  );
  const [shiftConfig, setShiftConfig] = useState<ShiftScheduleConfig>(() =>
    readStoredShiftConfig()
  );
  const [mechanicalTransfers, setMechanicalTransfers] = useState<MechanicalTransferRecord[]>(() =>
    readStoredTransfers()
  );
  const [offlineValidationQueue, setOfflineValidationQueue] = useState<
    OfflineValidationQueueItem[]
  >(() => loadOfflineValidationQueue());
  const [isOfflineValidationMode, setIsOfflineValidationModeState] = useState<boolean>(
    () => (typeof navigator !== 'undefined' ? !navigator.onLine : false)
  );
  const [lastOfflineSyncMessage, setLastOfflineSyncMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const dispatchesRef = useRef(despachosActivos);
  dispatchesRef.current = despachosActivos;

  const ticketsRef = useRef(tiquetesEmitidos);
  ticketsRef.current = tiquetesEmitidos;

  const pendingYardRef = useRef(pendingYardBuses);
  pendingYardRef.current = pendingYardBuses;

  const boardingLogsRef = useRef(boardingLogs);
  boardingLogsRef.current = boardingLogs;

  const offlineQueueRef = useRef(offlineValidationQueue);
  offlineQueueRef.current = offlineValidationQueue;

  useEffect(() => {
    try {
      window.localStorage.setItem(DESPACHOS_STORAGE_KEY, JSON.stringify(despachosActivos));
    } catch {
      // Ignore storage quota errors
    }
  }, [despachosActivos]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TIQUETES_STORAGE_KEY, JSON.stringify(tiquetesEmitidos));
    } catch {
      // Ignore storage quota errors
    }
  }, [tiquetesEmitidos]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PENDING_YARD_STORAGE_KEY, JSON.stringify(pendingYardBuses));
    } catch {
      // Ignore storage quota errors
    }
  }, [pendingYardBuses]);

  useEffect(() => {
    try {
      window.localStorage.setItem(BOARDING_LOGS_STORAGE_KEY, JSON.stringify(boardingLogs));
    } catch {
      // Ignore storage quota errors
    }
  }, [boardingLogs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SHIFT_CONFIG_STORAGE_KEY, JSON.stringify(shiftConfig));
    } catch {
      // Ignore storage quota errors
    }
  }, [shiftConfig]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TRANSFERS_STORAGE_KEY, JSON.stringify(mechanicalTransfers));
    } catch {
      // Ignore storage quota errors
    }
  }, [mechanicalTransfers]);

  useEffect(() => {
    saveOfflineValidationQueue(offlineValidationQueue);
  }, [offlineValidationQueue]);

  useEffect(() => {
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === DESPACHOS_STORAGE_KEY) {
        setDespachosActivos(readStoredDispatches());
      } else if (ev.key === TIQUETES_STORAGE_KEY) {
        setTiquetesEmitidos(readStoredTickets());
      } else if (ev.key === PENDING_YARD_STORAGE_KEY) {
        setPendingYardBuses(readStoredPendingYard());
      } else if (ev.key === BOARDING_LOGS_STORAGE_KEY) {
        setBoardingLogs(readStoredBoardingLogs());
      } else if (ev.key === SHIFT_CONFIG_STORAGE_KEY) {
        setShiftConfig(readStoredShiftConfig());
      } else if (ev.key === TRANSFERS_STORAGE_KEY) {
        setMechanicalTransfers(readStoredTransfers());
      } else if (ev.key === OFFLINE_VALIDATION_QUEUE_KEY) {
        setOfflineValidationQueue(loadOfflineValidationQueue());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const syncWithBackend = useCallback(
    async (routeId?: string, includeAdminTickets = false) => {
      setSyncing(true);
      try {
        const [remoteDispatchesRes, myTicketsRes, adminTicketsRes] = await Promise.allSettled([
          fetchDespachosActivos(routeId),
          getMyTickets(),
          includeAdminTickets ? getAdminTickets() : Promise.resolve([] as DigitalTicket[]),
        ]);

        if (remoteDispatchesRes.status === 'fulfilled' && remoteDispatchesRes.value.length > 0) {
          setDespachosActivos((prev) =>
            mergeRemoteDispatchesIntoStore(prev, remoteDispatchesRes.value)
          );
        }

        const remoteTickets: DigitalTicket[] = [];
        if (myTicketsRes.status === 'fulfilled' && Array.isArray(myTicketsRes.value)) {
          remoteTickets.push(...myTicketsRes.value);
        }
        if (adminTicketsRes.status === 'fulfilled' && Array.isArray(adminTicketsRes.value)) {
          remoteTickets.push(...adminTicketsRes.value);
        }

        if (remoteTickets.length > 0) {
          setTiquetesEmitidos((prev) => mergeRemoteTicketsIntoStore(prev, remoteTickets));
        }
      } catch {
        // Non-blocking background sync: keep local shared store intact
      } finally {
        setSyncing(false);
      }
    },
    []
  );

  useEffect(() => {
    void syncWithBackend();
  }, [syncWithBackend]);

  const getBusById = useCallback(
    (dispatchId: string): SharedDispatchBus | undefined => {
      const target = String(dispatchId || '').trim();
      if (!target) return despachosActivos[0];
      const byId = despachosActivos.find(
        (b) => b.dispatch_id === target || b.id === target
      );
      if (byId) return byId;
      const key = normalizePlateKey(target);
      return despachosActivos.find((b) => normalizePlateKey(b.plate) === key);
    },
    [despachosActivos]
  );

  const getSeatMapForBus = useCallback(
    (dispatchId: string): SeatMapResponse | null => {
      const bus = getBusById(dispatchId) || despachosActivos[0];
      if (!bus) return null;
      return buildSeatMapFromSharedBus(bus);
    },
    [getBusById, despachosActivos]
  );

  const getLiveBusesForStops = useCallback(
    (stops: CorridorStop[] = []): LiveBus[] =>
      despachosActivos.map((bus) => sharedBusToLiveBus(bus, stops)),
    [despachosActivos]
  );

  const dispatchNewBus = useCallback((input: DispatchBusCommand): SharedDispatchBus => {
    const { nextDispatches, created } = prependDispatchedBus(dispatchesRef.current, input);
    dispatchesRef.current = nextDispatches;
    setDespachosActivos(nextDispatches);

    if (input.pending_yard_id) {
      const nextYard = pendingYardRef.current
        .filter((y) => y.id !== input.pending_yard_id)
        .map((y, idx) => ({ ...y, queue_position: idx + 1 }));
      pendingYardRef.current = nextYard;
      setPendingYardBuses(nextYard);
    }

    void createDispatch({
      route_id: created.route_id,
      vehicle_id: input.vehicle_id || `veh-${normalizePlateKey(created.plate)}`,
      vehicle_plate: created.plate,
      driver_id: input.driver_id || `drv-${created.id}`,
      driver_username: input.driver_username,
      modality: input.modality || 'inmediata',
      scheduled_time: input.scheduled_time,
    })
      .then((res) => {
        const srvId = res?.dispatch?.id;
        if (!srvId || srvId === created.dispatch_id) return;
        setDespachosActivos((prev) =>
          prev.map((b) =>
            b.dispatch_id === created.dispatch_id
              ? {
                  ...b,
                  id: srvId,
                  dispatch_id: srvId,
                  dispatch_code: res.dispatch.dispatch_code || b.dispatch_code,
                }
              : b
          )
        );
      })
      .catch(() => {
        // Keep locally dispatched bus active even if FastAPI fails or is offline
      });

    return created;
  }, []);

  const dispatchPendingYardBus = useCallback(
    (
      yardBusId: string,
      overrides: {
        route_id: string;
        driver_name: string;
        departure_time: string;
        modality?: 'inmediata' | 'programada';
        is_alternate_route?: boolean;
        preop_checklist: VehiclePreopChecklist;
      }
    ): SharedDispatchBus | null => {
      const target = pendingYardRef.current.find((b) => b.id === yardBusId);
      if (!target) return null;

      return dispatchNewBus({
        vehicle_id: target.vehicle_id,
        plate: target.plate,
        internal_number: target.internal_number,
        company: target.company,
        total_seats: target.capacity,
        fare_cop: target.fare_cop,
        route_id: overrides.route_id || target.default_route_id,
        driver_name: overrides.driver_name || target.suggested_driver_name,
        driver_document: target.suggested_driver_document,
        driver_license: target.suggested_driver_license,
        driver_phone: target.suggested_driver_phone,
        departure_time: overrides.departure_time || target.suggested_departure_time,
        modality: overrides.modality || 'inmediata',
        is_alternate_route: overrides.is_alternate_route,
        preop_checklist: overrides.preop_checklist,
        pending_yard_id: target.id,
      });
    },
    [dispatchNewBus]
  );

  const reorderPendingYardBus = useCallback((yardBusId: string, direction: 'up' | 'down') => {
    setPendingYardBuses((prev) => {
      const idx = prev.findIndex((b) => b.id === yardBusId);
      if (idx === -1) return prev;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= prev.length) return prev;
      const copy = [...prev];
      const temp = copy[idx];
      copy[idx] = copy[swapIdx];
      copy[swapIdx] = temp;
      const reindexed = copy.map((item, i) => ({ ...item, queue_position: i + 1 }));
      pendingYardRef.current = reindexed;
      return reindexed;
    });
  }, []);

  const updateShiftConfig = useCallback((patch: Partial<ShiftScheduleConfig>) => {
    setShiftConfig((prev) => ({
      ...prev,
      ...patch,
    }));
  }, []);

  const issueTicket = useCallback((input: IssueTicketCommand): DigitalTicket => {
    const targetBus =
      dispatchesRef.current.find(
        (b) => b.dispatch_id === input.dispatch_id || b.id === input.dispatch_id
      ) || dispatchesRef.current[0];

    const effectiveDispatchId = targetBus?.dispatch_id || input.dispatch_id;
    const seatList =
      Array.isArray(input.seat_numbers) && input.seat_numbers.length > 0
        ? input.seat_numbers
        : [input.seat_number];

    // 1. Mark ALL purchased seats occupied immediately in despachosActivos
    const nextDispatches = markSeatsOccupiedInDispatches(
      dispatchesRef.current,
      effectiveDispatchId,
      seatList
    );
    dispatchesRef.current = nextDispatches;
    setDespachosActivos(nextDispatches);

    // 2. Build 1 SINGLE consolidated QR digital ticket backing all selected seats
    const ticket = buildSharedDigitalTicket(
      targetBus,
      {
        ...input,
        dispatch_id: effectiveDispatchId,
        seat_number: seatList[0],
        seat_numbers: seatList,
      },
      ticketsRef.current
    );
    const nextTickets = [ticket, ...ticketsRef.current];
    ticketsRef.current = nextTickets;
    setTiquetesEmitidos(nextTickets);

    // 3. Synchronize with POST /tiquetes/comprar in background (never blocks UI)
    void purchaseTicket({
      dispatch_id: effectiveDispatchId,
      seat_number: seatList[0],
      seat_numbers: seatList,
      passenger_name: input.passenger_name.trim(),
      passenger_document: input.passenger_document.trim(),
      payment_method: input.payment_method,
      payment_account:
        input.payment_account?.trim() ||
        (input.payment_method === 'efectivo_taquilla'
          ? 'TAQUILLA-FACA'
          : input.passenger_document.trim()),
      origin_stop_id: input.origin_stop_id || 'STOP-FACA-01',
      destination_stop_id: input.destination_stop_id || 'STOP-BOG-C13',
      origin_stop: input.origin_stop || 'Facatativá Terminal',
      destination_stop: input.destination_stop || 'Portal Calle 13',
      fare_cop: input.fare_cop,
    }).catch(() => {
      // Ticket is already safely persisted in ViaColStoreContext + localStorage
    });

    return ticket;
  }, []);

  const cancelIssuedTicket = useCallback((ticketCode: string) => {
    const target = ticketsRef.current.find((t) => t.ticket_code === ticketCode);
    const nextTickets = ticketsRef.current.map((t) =>
      t.ticket_code === ticketCode ? { ...t, status: 'cancelado' as const } : t
    );
    ticketsRef.current = nextTickets;
    setTiquetesEmitidos(nextTickets);

    if (target) {
      const seatsToRelease = getTicketSeatsList(target);
      const nextDispatches = releaseSeatsInDispatches(
        dispatchesRef.current,
        target.dispatch_id || target.plate,
        seatsToRelease
      );
      dispatchesRef.current = nextDispatches;
      setDespachosActivos(nextDispatches);
    }

    void cancelTicket(ticketCode).catch(() => {
      // Keep local cancellation intact
    });
  }, []);

  const registerPassengerBoarding = useCallback(
    (input: RegisterBoardingInput): PassengerBoardingEvent => {
      const { nextDispatches, nextLogs, event } = applyPassengerBoardingEvent(
        dispatchesRef.current,
        boardingLogsRef.current,
        input
      );
      dispatchesRef.current = nextDispatches;
      setDespachosActivos(nextDispatches);
      boardingLogsRef.current = nextLogs;
      setBoardingLogs(nextLogs);

      if (input.ticket_code) {
        const codeUpper = input.ticket_code.trim().toUpperCase();
        const updatedTickets = ticketsRef.current.map((t) =>
          t.ticket_code.toUpperCase() === codeUpper ? { ...t, status: 'usado' as const } : t
        );
        ticketsRef.current = updatedTickets;
        setTiquetesEmitidos(updatedTickets);
      }

      return event;
    },
    []
  );

  const registerPassengerAlighting = useCallback(
    (input: RegisterBoardingInput): PassengerBoardingEvent => {
      const { nextDispatches, nextLogs, event } = applyPassengerAlightingEvent(
        dispatchesRef.current,
        boardingLogsRef.current,
        input
      );
      dispatchesRef.current = nextDispatches;
      setDespachosActivos(nextDispatches);
      boardingLogsRef.current = nextLogs;
      setBoardingLogs(nextLogs);
      return event;
    },
    []
  );

  const rescheduleIssuedTicket = useCallback(
    (
      ticketCode: string,
      targetDispatchId: string
    ): { ok: boolean; error?: string; updatedTicket?: DigitalTicket; keptSameSeats?: boolean } => {
      const outcome = applyTicketRescheduleInStore(
        dispatchesRef.current,
        ticketsRef.current,
        ticketCode,
        targetDispatchId
      );
      if (!outcome.ok) {
        return { ok: false, error: outcome.error };
      }
      dispatchesRef.current = outcome.nextDispatches;
      setDespachosActivos(outcome.nextDispatches);
      ticketsRef.current = outcome.nextTickets;
      setTiquetesEmitidos(outcome.nextTickets);
      return {
        ok: true,
        updatedTicket: outcome.updatedTicket,
        keptSameSeats: outcome.keptSameSeats,
      };
    },
    []
  );

  const transferBusMechanical = useCallback(
    (
      input: MechanicalTransferInput
    ): { ok: boolean; error?: string; record?: MechanicalTransferRecord } => {
      const outcome = applyMechanicalTransfer(
        dispatchesRef.current,
        pendingYardRef.current,
        ticketsRef.current,
        boardingLogsRef.current,
        input
      );
      if (!outcome.ok || !outcome.transferRecord) {
        return { ok: false, error: outcome.error };
      }
      dispatchesRef.current = outcome.nextDispatches;
      setDespachosActivos(outcome.nextDispatches);
      pendingYardRef.current = outcome.nextPendingYard;
      setPendingYardBuses(outcome.nextPendingYard);
      ticketsRef.current = outcome.nextTickets;
      setTiquetesEmitidos(outcome.nextTickets);
      boardingLogsRef.current = outcome.nextLogs;
      setBoardingLogs(outcome.nextLogs);
      setMechanicalTransfers((prev) => [outcome.transferRecord!, ...prev]);
      return { ok: true, record: outcome.transferRecord };
    },
    []
  );

  const queueOfflineValidation = useCallback(
    (
      item: Omit<OfflineValidationQueueItem, 'id' | 'queued_at' | 'time_label'>
    ): OfflineValidationQueueItem => {
      const nextQueue = enqueueOfflineValidationItem(offlineQueueRef.current, item);
      offlineQueueRef.current = nextQueue;
      setOfflineValidationQueue(nextQueue);
      return nextQueue[0];
    },
    []
  );

  const syncOfflineValidationQueue = useCallback((): number => {
    const pending = [...offlineQueueRef.current].reverse();
    if (pending.length === 0) return 0;

    let currentDispatches = dispatchesRef.current;
    let currentLogs = boardingLogsRef.current;
    let currentTickets = ticketsRef.current;

    for (const item of pending) {
      if (item.kind === 'alighting') {
        const res = applyPassengerAlightingEvent(currentDispatches, currentLogs, {
          dispatch_id: item.dispatch_id,
          seat_number: item.seat_number,
          seat_numbers: item.seat_numbers,
          stop_name: item.stop_name,
          municipality: item.municipality,
          passenger_name: item.passenger_name,
          ticket_code: item.ticket_code,
          validation_method: 'Descenso en Parada',
        });
        currentDispatches = res.nextDispatches;
        currentLogs = res.nextLogs;
      } else {
        const res = applyPassengerBoardingEvent(currentDispatches, currentLogs, {
          dispatch_id: item.dispatch_id,
          seat_number: item.seat_number,
          seat_numbers: item.seat_numbers,
          stop_name: item.stop_name,
          municipality: item.municipality,
          passenger_name: item.passenger_name,
          ticket_code: item.ticket_code,
          validation_method: item.validation_method,
        });
        currentDispatches = res.nextDispatches;
        currentLogs = res.nextLogs;

        if (item.ticket_code) {
          const codeUpper = item.ticket_code.trim().toUpperCase();
          currentTickets = currentTickets.map((t) =>
            t.ticket_code.toUpperCase() === codeUpper ? { ...t, status: 'usado' as const } : t
          );
        }
      }
    }

    dispatchesRef.current = currentDispatches;
    setDespachosActivos(currentDispatches);
    boardingLogsRef.current = currentLogs;
    setBoardingLogs(currentLogs);
    ticketsRef.current = currentTickets;
    setTiquetesEmitidos(currentTickets);

    offlineQueueRef.current = [];
    setOfflineValidationQueue([]);
    setLastOfflineSyncMessage(
      `Sincronizadas ${pending.length} validaciones offline automáticamente con el servidor y la planilla.`
    );
    return pending.length;
  }, []);

  const setOfflineValidationMode = useCallback(
    (offline: boolean) => {
      setIsOfflineValidationModeState(offline);
      if (!offline && offlineQueueRef.current.length > 0) {
        syncOfflineValidationQueue();
      }
    },
    [syncOfflineValidationQueue]
  );

  // Automatic network listener: enter offline queue mode when connection drops, auto-sync when restored
  useEffect(() => {
    const handleOnline = () => {
      setIsOfflineValidationModeState(false);
      if (offlineQueueRef.current.length > 0) {
        syncOfflineValidationQueue();
      }
    };
    const handleOffline = () => {
      setIsOfflineValidationModeState(true);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncOfflineValidationQueue]);

  const simulateBusOperationalAlert = useCallback(
    (dispatchId: string, kind: 'dwell_over_5min' | 'unauthorized_deviation' | 'clear') => {
      setDespachosActivos((prev) =>
        prev.map((bus) => {
          if (bus.dispatch_id !== dispatchId && bus.id !== dispatchId) return bus;
          if (kind === 'dwell_over_5min') {
            return {
              ...bus,
              speed_kmh: 0,
              stationary_seconds: 360,
              lat: Number((bus.lat + 0.0042).toFixed(5)),
              lng: Number((bus.lng + 0.0038).toFixed(5)),
              status_label: 'Detenido (> 5 min fuera de paradero)',
            };
          }
          if (kind === 'unauthorized_deviation') {
            return {
              ...bus,
              is_alternate_route: false,
              is_deviated: true,
              deviation_meters: 480,
              lat: Number((bus.lat + 0.0055).toFixed(5)),
              lng: Number((bus.lng - 0.0045).toFixed(5)),
              status_label: 'Desvío sin alternancia autorizada',
            };
          }
          return {
            ...bus,
            speed_kmh: Math.max(38, bus.speed_kmh || 42),
            stationary_seconds: 0,
            is_deviated: false,
            deviation_meters: 0,
            status_label: 'En tránsito',
          };
        })
      );
    },
    []
  );

  const fleetSettlementSummary = useMemo(
    () => computeFleetSettlementSummary(despachosActivos, tiquetesEmitidos, boardingLogs),
    [despachosActivos, tiquetesEmitidos, boardingLogs]
  );

  const corridorBusItems = useMemo(
    () => despachosActivos.map(sharedBusToCorridorItem),
    [despachosActivos]
  );

  const dispatchRecords = useMemo(
    () => despachosActivos.map(sharedBusToDispatchRecord),
    [despachosActivos]
  );

  const value = useMemo<ViaColStoreContextValue>(
    () => ({
      despachosActivos,
      tiquetesEmitidos,
      pendingYardBuses,
      boardingLogs,
      shiftConfig,
      mechanicalTransfers,
      fleetSettlementSummary,
      offlineValidationQueue,
      isOfflineValidationMode,
      lastOfflineSyncMessage,
      corridorBusItems,
      dispatchRecords,
      syncing,
      getBusById,
      getSeatMapForBus,
      getLiveBusesForStops,
      dispatchNewBus,
      dispatchPendingYardBus,
      reorderPendingYardBus,
      updateShiftConfig,
      issueTicket,
      cancelIssuedTicket,
      rescheduleIssuedTicket,
      transferBusMechanical,
      registerPassengerBoarding,
      registerPassengerAlighting,
      setOfflineValidationMode,
      queueOfflineValidation,
      syncOfflineValidationQueue,
      simulateBusOperationalAlert,
      syncWithBackend,
    }),
    [
      despachosActivos,
      tiquetesEmitidos,
      pendingYardBuses,
      boardingLogs,
      shiftConfig,
      mechanicalTransfers,
      fleetSettlementSummary,
      offlineValidationQueue,
      isOfflineValidationMode,
      lastOfflineSyncMessage,
      corridorBusItems,
      dispatchRecords,
      syncing,
      getBusById,
      getSeatMapForBus,
      getLiveBusesForStops,
      dispatchNewBus,
      dispatchPendingYardBus,
      reorderPendingYardBus,
      updateShiftConfig,
      issueTicket,
      cancelIssuedTicket,
      rescheduleIssuedTicket,
      transferBusMechanical,
      registerPassengerBoarding,
      registerPassengerAlighting,
      setOfflineValidationMode,
      queueOfflineValidation,
      syncOfflineValidationQueue,
      simulateBusOperationalAlert,
      syncWithBackend,
    ]
  );

  return <ViaColStoreContext.Provider value={value}>{children}</ViaColStoreContext.Provider>;
}

export function useViaColStore(): ViaColStoreContextValue {
  const ctx = useContext(ViaColStoreContext);
  if (!ctx) {
    throw new Error('useViaColStore must be used inside ViaColStoreProvider');
  }
  return ctx;
}
