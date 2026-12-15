import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ClipboardCheck,
  CloudOff,
  CloudUpload,
  Compass,
  DoorClosed,
  DoorOpen,
  Flag,
  Fuel,
  MapPin,
  Navigation,
  Play,
  QrCode,
  Radio,
  Route as RouteIcon,
  ShieldCheck,
  Thermometer,
  Users,
  Wifi,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import { useViaColStore } from '../context/ViaColStoreContext';
import {
  boardPassengerTicket,
  finalizeDriverTrip,
  getMyTickets,
  sendDriverTelemetry,
  sendDriverTelemetryBatch,
  startDriverTrip,
  toggleDriverCapacity,
} from '../services/api';
import type {
  DigitalTicket,
  LiveBus,
  MasterRoute,
  TelemetryPoint,
  TripSummary,
} from '../types/viacol';
import { getDriverStopVisualState } from '../utils/apiPayloadBuilders';
import { extractTicketCodeFromQr } from '../utils/fastapiAdapters';
import {
  getDriverDisplayedSpeed,
  isPreTripChecklistComplete,
  resolveSafeDriverBus,
} from '../utils/operationalFixes';
import {
  detectStopGeofenceEntry,
  loadOfflineTelemetryQueue,
  saveOfflineTelemetryQueue,
} from '../utils/telematicsLogic';
import {
  enqueueOfflineTelemetry,
  evaluateRouteDeviation,
  formatCOP,
  headingToCardinal,
  interpolateAlongPolyline,
} from '../utils/transitLogic';

const QR_READER_ELEMENT_ID = 'viacol-driver-qr-reader';

interface DriverConsoleScreenProps {
  activeRoute: MasterRoute;
  buses: LiveBus[];
  onBusUpdated: () => void;
  onQuickAlert: () => void;
}

interface SafetyItem {
  id: string;
  labelEs: string;
  labelEn: string;
  detailEs: string;
  detailEn: string;
  checked: boolean;
}

const INITIAL_SAFETY_ITEMS: SafetyItem[] = [
  { id: 'doors', labelEs: 'Puertas', labelEn: 'Doors', detailEs: 'Cierre neumático y sensores', detailEn: 'Pneumatic seal & sensors', checked: false },
  { id: 'fuel', labelEs: 'Combustible', labelEn: 'Fuel', detailEs: 'Nivel ACPM ≥ 50% (78%)', detailEn: 'Diesel level ≥ 50% (78%)', checked: false },
  { id: 'engine', labelEs: 'Motor', labelEn: 'Engine', detailEs: 'Temperatura y presión aceite OK', detailEn: 'Temp & oil pressure OK', checked: false },
  { id: 'brakes', labelEs: 'Frenos', labelEn: 'Brakes', detailEs: 'Presión de aire y pedal OK', detailEn: 'Air pressure & pedal OK', checked: false },
  { id: 'lights', labelEs: 'Luces', labelEn: 'Lights', detailEs: 'Altas, bajas, freno y direccionales', detailEn: 'Headlights, brake & turn signals', checked: false },
  { id: 'kit', labelEs: 'Botiquín', labelEn: 'First-Aid Kit', detailEs: 'Botiquín, extintor y salidas', detailEn: 'First-aid, extinguisher & exits', checked: false },
];

export function DriverConsoleScreen({
  activeRoute,
  buses,
  onBusUpdated,
  onQuickAlert,
}: DriverConsoleScreenProps) {
  const { user } = useAuth();
  const { formatSpeed, t } = useSettings();
  const { isEs, tr } = useLanguage();
  const {
    tiquetesEmitidos,
    offlineValidationQueue,
    isOfflineValidationMode,
    setOfflineValidationMode,
    queueOfflineValidation,
    syncOfflineValidationQueue,
    registerPassengerBoarding,
  } = useViaColStore();

  const safeStops = Array.isArray(activeRoute?.stops) ? activeRoute.stops : [];
  const safePolyline =
    Array.isArray(activeRoute?.polyline) && activeRoute.polyline.length > 0
      ? activeRoute.polyline
      : safeStops.map((s) => ({ lat: s.lat, lng: s.lng }));
  const initialBus = resolveSafeDriverBus(buses, activeRoute);

  const DRIVER_SESSION_KEY = `viacol_driver_trip_state_${user?.username || 'conductor'}`;
  const persistedTrip = (() => {
    try {
      if (typeof window === 'undefined') return null;
      const raw = window.sessionStorage.getItem(DRIVER_SESSION_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as {
        tripActive?: boolean;
        currentStopIdx?: number;
        visitedStopIds?: string[];
        checkedIds?: string[];
      };
    } catch {
      return null;
    }
  })();

  const [tripActive, setTripActive] = useState<boolean>(Boolean(persistedTrip?.tripActive));
  const [activeBus, setActiveBus] = useState<LiveBus>(initialBus);
  const [gpsPermission, setGpsPermission] = useState<'pending' | 'granted' | 'simulated'>(
    'pending'
  );
  const [offlineMode, setOfflineMode] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [offlineQueue, setOfflineQueue] = useState<TelemetryPoint[]>(() =>
    loadOfflineTelemetryQueue()
  );
  const [simulatorActive, setSimulatorActive] = useState(false);
  const [simPointIndex, setSimPointIndex] = useState(0);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [heading, setHeading] = useState(initialBus?.heading ?? 58);
  const [deviationMeters, setDeviationMeters] = useState(initialBus?.deviation_meters ?? 24);
  const [coords, setCoords] = useState({
    lat: initialBus?.lat ?? 4.7165,
    lng: initialBus?.lng ?? -74.2442,
  });
  const [gpsAccuracy, setGpsAccuracy] = useState<number>(3.2);
  const [isFull, setIsFull] = useState(initialBus?.is_full ?? false);
  const [progress, setProgress] = useState(initialBus?.route_progress ?? 0.05);
  const [tripSummary, setTripSummary] = useState<TripSummary | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Sync activeBus safely if live buses arrive after initial render
  useEffect(() => {
    if (!Array.isArray(buses) || buses.length === 0) return;
    setActiveBus((prev) => {
      if (!prev || prev.dispatch_id === 'dsp-standby') {
        const resolved = resolveSafeDriverBus(buses, activeRoute);
        setCoords({ lat: resolved.lat, lng: resolved.lng });
        setHeading(resolved.heading ?? 58);
        setIsFull(Boolean(resolved.is_full));
        return resolved;
      }
      return prev;
    });
  }, [buses, activeRoute]);

  // Always start at stop 0 in standby so NO stop is prematurely marked "Completado"
  const [currentStopIdx, setCurrentStopIdx] = useState<number>(
    persistedTrip?.tripActive && typeof persistedTrip.currentStopIdx === 'number'
      ? persistedTrip.currentStopIdx
      : 0
  );
  const [visitedStopIds, setVisitedStopIds] = useState<string[]>(
    persistedTrip?.tripActive && Array.isArray(persistedTrip.visitedStopIds)
      ? persistedTrip.visitedStopIds
      : []
  );
  const [doorsOpen, setDoorsOpen] = useState(false);
  const [safetyChecklist, setSafetyChecklist] = useState<SafetyItem[]>(() => {
    const checkedIds = persistedTrip?.checkedIds;
    if (Array.isArray(checkedIds) && checkedIds.length > 0) {
      return INITIAL_SAFETY_ITEMS.map((item) => ({
        ...item,
        checked: checkedIds.includes(item.id),
      }));
    }
    return INITIAL_SAFETY_ITEMS;
  });

  useEffect(() => {
    try {
      if (typeof window === 'undefined') return;
      if (!tripActive) {
        window.sessionStorage.removeItem(DRIVER_SESSION_KEY);
        return;
      }
      window.sessionStorage.setItem(
        DRIVER_SESSION_KEY,
        JSON.stringify({
          tripActive,
          currentStopIdx,
          visitedStopIds,
          checkedIds: safetyChecklist.filter((i) => i.checked).map((i) => i.id),
        })
      );
    } catch {
      // Ignore storage restrictions
    }
  }, [DRIVER_SESSION_KEY, tripActive, currentStopIdx, visitedStopIds, safetyChecklist]);

  // QR Boarding Validator + Camera Scanner
  const [qrInput, setQrInput] = useState('');
  const [qrValidating, setQrValidating] = useState(false);
  const [qrFeedback, setQrFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [validatedCodes, setValidatedCodes] = useState<string[]>([]);
  const [pendingTickets, setPendingTickets] = useState<DigitalTicket[]>([]);
  const [boardedDelta, setBoardedDelta] = useState(0);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const offlineModeRef = useRef(offlineMode);
  offlineModeRef.current = offlineMode;
  const offlineQueueRef = useRef(offlineQueue);
  offlineQueueRef.current = offlineQueue;
  const visitedStopIdsRef = useRef(visitedStopIds);
  visitedStopIdsRef.current = visitedStopIds;
  const latestRealGpsRef = useRef<{
    lat: number;
    lng: number;
    speedKmh: number;
    heading: number;
    accuracy: number;
    updatedAt: number;
  } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const qrScannerRef = useRef<any>(null);

  useEffect(() => {
    const localActive = tiquetesEmitidos.filter((tk) => tk.status === 'activo');
    getMyTickets()
      .then((tickets) => {
        const remoteActive = (tickets || []).filter((tk) => tk?.status === 'activo');
        const mergedMap = new Map<string, DigitalTicket>();
        for (const tk of [...localActive, ...remoteActive]) {
          mergedMap.set(tk.ticket_code.toUpperCase(), tk);
        }
        setPendingTickets(Array.from(mergedMap.values()));
      })
      .catch(() => {
        setPendingTickets(localActive);
      });
  }, [tiquetesEmitidos]);

  useEffect(() => {
    saveOfflineTelemetryQueue(offlineQueue);
  }, [offlineQueue]);

  // Automatic 100 m geofence stop-arrival evaluator
  const evaluateGeofenceForPoint = useCallback(
    (point: { lat: number; lng: number }) => {
      if (safeStops.length === 0) return;
      const match = detectStopGeofenceEntry(point, safeStops, visitedStopIdsRef.current, 100);
      if (!match) return;
      const reachedIdx = safeStops.findIndex((s) => s.id === match.stop.id);
      const nextIdx =
        reachedIdx >= 0 ? (reachedIdx + 1 >= safeStops.length ? 0 : reachedIdx + 1) : currentStopIdx;
      const upcomingStop = safeStops[nextIdx] || match.stop;
      setVisitedStopIds((prev) =>
        prev.includes(match.stop.id) ? prev : [...prev, match.stop.id]
      );
      setCurrentStopIdx(nextIdx);
      setActiveBus((prev) => ({
        ...(prev || resolveSafeDriverBus(buses, activeRoute)),
        next_stop_id: upcomingStop.id,
        next_stop_name: upcomingStop.name,
      }));
      setSyncMessage(
        isEs
          ? `Geocerca 100m activada: llegada automática a ${match.stop.name} (${match.distanceMeters}m). Próximo: ${upcomingStop.name}.`
          : `100m Geofence: arrival logged at ${match.stop.name} (${match.distanceMeters}m). Next: ${upcomingStop.name}.`
      );
    },
    [safeStops, currentStopIdx, buses, activeRoute, isEs]
  );

  const handleSyncOfflineBatch = useCallback(async () => {
    const queueSnapshot = offlineQueueRef.current;
    if (queueSnapshot.length === 0) return;
    setBusyAction(true);
    try {
      const res = await sendDriverTelemetryBatch(queueSnapshot);
      setOfflineQueue([]);
      setOfflineMode(false);
      setSyncMessage(
        isEs
          ? `Reconexión detectada: ${res.synced_count} puntos GPS pendientes sincronizados.`
          : `Reconnected: ${res.synced_count} queued GPS points synced.`
      );
      onBusUpdated();
    } catch (err) {
      setSyncMessage(
        err instanceof Error
          ? err.message
          : tr('Error al sincronizar lote offline.', 'Failed to sync offline batch.')
      );
    } finally {
      setBusyAction(false);
    }
  }, [isEs, tr, onBusUpdated]);

  useEffect(() => {
    const onOffline = () => {
      setOfflineMode(true);
      setOfflineValidationMode(true);
      setSyncMessage(
        tr(
          'Conexión perdida: activado Modo Offline. Coordenadas GPS y validaciones QR se guardarán en cola local.',
          'Connection lost: Offline Mode enabled. GPS points and QR validations will queue locally.'
        )
      );
    };
    const onOnline = () => {
      setOfflineMode(false);
      setOfflineValidationMode(false);
      if (offlineQueueRef.current.length > 0) {
        void handleSyncOfflineBatch();
      }
      const syncedQr = syncOfflineValidationQueue();
      if (syncedQr > 0) {
        setSyncMessage(
          tr(
            `Conexión restablecida: ${syncedQr} validaciones QR offline sincronizadas automáticamente.`,
            `Connection restored: ${syncedQr} offline QR validations auto-synced.`
          )
        );
      }
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [handleSyncOfflineBatch, setOfflineValidationMode, syncOfflineValidationQueue, tr]);

  const startGeolocationWatch = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsPermission('simulated');
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        const nextSpeed =
          typeof pos.coords.speed === 'number' && !Number.isNaN(pos.coords.speed)
            ? Math.max(0, Math.round(pos.coords.speed * 3.6))
            : speedKmh;
        const nextHeading =
          typeof pos.coords.heading === 'number' && !Number.isNaN(pos.coords.heading)
            ? Math.round(pos.coords.heading)
            : heading;
        const acc = Number((pos.coords.accuracy || 3.2).toFixed(1));
        const dev =
          safePolyline.length >= 2
            ? evaluateRouteDeviation({ lat: nextLat, lng: nextLng }, safePolyline)
            : { isDeviated: false, distanceMeters: 0 };

        latestRealGpsRef.current = {
          lat: nextLat,
          lng: nextLng,
          speedKmh: nextSpeed,
          heading: nextHeading,
          accuracy: acc,
          updatedAt: Date.now(),
        };

        setGpsPermission('granted');
        setCoords({ lat: nextLat, lng: nextLng });
        setSpeedKmh(nextSpeed);
        setHeading(nextHeading);
        setGpsAccuracy(acc);
        setDeviationMeters(dev.distanceMeters);
        evaluateGeofenceForPoint({ lat: nextLat, lng: nextLng });
      },
      () => {
        setGpsPermission('simulated');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 5000 }
    );
  }, [safePolyline, heading, speedKmh, evaluateGeofenceForPoint]);

  const handleRequestGps = () => {
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const nextLat = Number(pos.coords.latitude.toFixed(6));
          const nextLng = Number(pos.coords.longitude.toFixed(6));
          setGpsPermission('granted');
          setCoords({ lat: nextLat, lng: nextLng });
          setGpsAccuracy(Number((pos.coords.accuracy || 3.2).toFixed(1)));
          setSyncMessage(tr('Permiso GPS concedido por el dispositivo.', 'Device GPS permission granted.'));
          setTimeout(() => setSyncMessage(null), 3000);
          if (tripActive) startGeolocationWatch();
        },
        () => {
          setGpsPermission('simulated');
          setSyncMessage(
            tr(
              'GPS del navegador no disponible — modo simulación de corredor habilitado.',
              'Browser GPS unavailable — corridor simulation mode enabled.'
            )
          );
          setTimeout(() => setSyncMessage(null), 3500);
        },
        { enableHighAccuracy: true, timeout: 3000 }
      );
    } else {
      setGpsPermission('simulated');
    }
  };

  const preTripComplete = isPreTripChecklistComplete(safetyChecklist);
  const checkedSafetyCount = safetyChecklist.filter((i) => i.checked).length;

  const handleStartTrip = async () => {
    if (!preTripComplete) {
      setSyncMessage(
        tr(
          'Completa los 6 puntos de la Inspección Pre-Operacional antes de iniciar recorrido.',
          'Complete all 6 Pre-Trip Inspection items before starting the trip.'
        )
      );
      return;
    }

    setBusyAction(true);
    setSyncMessage(null);
    try {
      startGeolocationWatch();
      const safeBus = activeBus || resolveSafeDriverBus(buses, activeRoute);
      const started = await startDriverTrip({
        route_id: activeRoute?.id || safeBus.route_id || 'RUTA-01',
        vehicle_id: safeBus.vehicle_id || 'veh-104',
        vehicle_plate: safeBus.plate || 'SIN-ASIGNAR',
        driver_username: user?.username || 'conductor_viacol',
        dispatch_id:
          safeBus.dispatch_id && safeBus.dispatch_id !== 'dsp-standby'
            ? safeBus.dispatch_id
            : undefined,
        lat: coords.lat,
        lng: coords.lng,
      });
      setActiveBus(started);
      setIsFull(Boolean(started?.is_full));
      setSpeedKmh(started?.speed_kmh && started.speed_kmh > 0 ? started.speed_kmh : 38);
      setCurrentStopIdx(0);
      setVisitedStopIds([]);
      setTripActive(true);
      setDoorsOpen(false);
      setSyncMessage(
        tr(
          'Recorrido EN RUTA. Validador QR promovido al frente.',
          'Trip EN RUTA. QR Validator promoted to the top.'
        )
      );
      onBusUpdated();
    } catch (err) {
      setSyncMessage(
        err instanceof Error
          ? err.message
          : tr('No se pudo iniciar el recorrido con el servidor.', 'Could not start trip.')
      );
    } finally {
      setBusyAction(false);
    }
  };

  // 4-second live GPS telemetry & Calle 13 live route simulator with automatic 100m geofencing
  useEffect(() => {
    if (!tripActive && !simulatorActive) return;

    const pushTelemetryTick = async () => {
      const realReading = latestRealGpsRef.current;
      const useRealGps =
        !simulatorActive &&
        gpsPermission === 'granted' &&
        realReading !== null &&
        Date.now() - realReading.updatedAt < 15000;

      let point: TelemetryPoint;
      const dispatchId = activeBus?.dispatch_id || 'dsp-standby';

      if (useRealGps && realReading) {
        point = {
          dispatch_id: dispatchId,
          lat: realReading.lat,
          lng: realReading.lng,
          speed_kmh: doorsOpen ? 0 : realReading.speedKmh,
          heading: realReading.heading,
          timestamp: new Date().toISOString(),
          accuracy_m: realReading.accuracy,
        };
        evaluateGeofenceForPoint({ lat: realReading.lat, lng: realReading.lng });
      } else if (simulatorActive && safePolyline.length >= 2) {
        const nextIdx = (simPointIndex + 1) % safePolyline.length;
        const nextNode = safePolyline[nextIdx];
        const prevNode = safePolyline[simPointIndex % safePolyline.length] || nextNode;
        const nextProg = Number((nextIdx / Math.max(1, safePolyline.length - 1)).toFixed(3));
        const nextHeading =
          nextNode.lat === prevNode.lat && nextNode.lng === prevNode.lng
            ? heading
            : Math.round(
                ((Math.atan2(nextNode.lng - prevNode.lng, nextNode.lat - prevNode.lat) * 180) /
                  Math.PI +
                  360) %
                  360
              );
        const nextSpeed = doorsOpen
          ? 0
          : Math.max(36, Math.min(62, Math.round(49 + (Math.random() * 10 - 5))));

        if (nextIdx === 0) {
          setVisitedStopIds([]);
        }
        setSimPointIndex(nextIdx);
        setProgress(nextProg);
        setCoords({ lat: nextNode.lat, lng: nextNode.lng });
        setHeading(nextHeading);
        setSpeedKmh(nextSpeed);
        setDeviationMeters(8);
        evaluateGeofenceForPoint({ lat: nextNode.lat, lng: nextNode.lng });

        point = {
          dispatch_id: dispatchId,
          lat: nextNode.lat,
          lng: nextNode.lng,
          speed_kmh: nextSpeed,
          heading: nextHeading,
          timestamp: new Date().toISOString(),
          accuracy_m: 3.0,
        };
      } else {
        const nextProgress = progress + 0.02 > 0.98 ? 0.05 : progress + 0.02;
        const interp =
          safePolyline.length >= 2
            ? interpolateAlongPolyline(safePolyline, nextProgress)
            : { lat: coords.lat, lng: coords.lng, heading };
        const nextSpeed = doorsOpen
          ? 0
          : Math.max(24, Math.min(68, Math.round(48 + (Math.random() * 14 - 7))));
        const dev =
          safePolyline.length >= 2
            ? evaluateRouteDeviation({ lat: interp.lat, lng: interp.lng }, safePolyline)
            : { isDeviated: false, distanceMeters: 0 };

        setProgress(nextProgress);
        setCoords({ lat: interp.lat, lng: interp.lng });
        setHeading(interp.heading);
        setSpeedKmh(nextSpeed);
        setDeviationMeters(dev.distanceMeters);
        evaluateGeofenceForPoint({ lat: interp.lat, lng: interp.lng });

        point = {
          dispatch_id: dispatchId,
          lat: interp.lat,
          lng: interp.lng,
          speed_kmh: nextSpeed,
          heading: interp.heading,
          timestamp: new Date().toISOString(),
          accuracy_m: 3.2,
        };
      }

      if (offlineModeRef.current) {
        setOfflineQueue((prev) => enqueueOfflineTelemetry(prev, point, 100));
      } else {
        await sendDriverTelemetry(point);
        onBusUpdated();
      }
    };

    const intervalId = setInterval(pushTelemetryTick, 4000);
    return () => clearInterval(intervalId);
  }, [
    tripActive,
    simulatorActive,
    simPointIndex,
    progress,
    doorsOpen,
    gpsPermission,
    safePolyline,
    coords.lat,
    coords.lng,
    heading,
    activeBus?.dispatch_id,
    onBusUpdated,
    evaluateGeofenceForPoint,
  ]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (qrScannerRef.current) {
        void qrScannerRef.current.stop().catch(() => undefined);
      }
    };
  }, []);

  const handleSendManualPoint = async () => {
    const nextProgress = progress + 0.015 > 0.96 ? 0.12 : progress + 0.015;
    const interp =
      safePolyline.length >= 2
        ? interpolateAlongPolyline(safePolyline, nextProgress)
        : { lat: coords.lat, lng: coords.lng, heading };
    setProgress(nextProgress);
    setCoords({ lat: interp.lat, lng: interp.lng });
    setHeading(interp.heading);

    const point: TelemetryPoint = {
      dispatch_id: activeBus?.dispatch_id || 'dsp-standby',
      lat: interp.lat,
      lng: interp.lng,
      speed_kmh: getDriverDisplayedSpeed(tripActive, doorsOpen, speedKmh),
      heading: interp.heading,
      timestamp: new Date().toISOString(),
      accuracy_m: gpsAccuracy,
    };

    if (offlineMode) {
      setOfflineQueue((prev) => enqueueOfflineTelemetry(prev, point, 100));
      setSyncMessage(
        tr('Modo Offline: coordenada almacenada en cola local.', 'Offline: coordinate queued.')
      );
    } else {
      await sendDriverTelemetry(point);
      setSyncMessage(
        tr('Coordenada GPS transmitida al corredor.', 'GPS coordinate transmitted to corridor.')
      );
      onBusUpdated();
    }
  };

  const handleToggleCapacity = async () => {
    setBusyAction(true);
    try {
      const nextFull = !isFull;
      await toggleDriverCapacity(activeBus?.dispatch_id || 'dsp-standby', nextFull);
      setIsFull(nextFull);
      setSyncMessage(
        nextFull
          ? tr(
              'Estado actualizado a CUPO LLENO. Venta web bloqueada.',
              'Status updated to FULL CAPACITY. Web sales paused.'
            )
          : tr(
              'Cupo disponible habilitado para siguientes paraderos.',
              'Available capacity enabled for upcoming stops.'
            )
      );
      onBusUpdated();
    } catch (err) {
      setSyncMessage(
        err instanceof Error
          ? err.message
          : tr('No se pudo actualizar el cupo del vehículo.', 'Could not update vehicle capacity.')
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleFinalizeTrip = async () => {
    setBusyAction(true);
    try {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      const summary = await finalizeDriverTrip(activeBus?.dispatch_id || 'dsp-standby');
      setTripActive(false);
      setSpeedKmh(0);
      setCurrentStopIdx(0);
      setVisitedStopIds([]);
      setTripSummary(summary);
      setSyncMessage(tr('Recorrido finalizado. Cabina en espera.', 'Trip finalized. Cabin on standby.'));
      onBusUpdated();
    } catch (err) {
      setSyncMessage(
        err instanceof Error
          ? err.message
          : tr('No se pudo finalizar el recorrido.', 'Could not finalize trip.')
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleAdvanceStop = () => {
    if (safeStops.length === 0) return;
    if (!tripActive) {
      setSyncMessage(
        tr(
          'Inicia el recorrido para registrar llegadas en los paraderos.',
          'Start the trip first to log stop arrivals.'
        )
      );
      return;
    }
    const safeIdx = Math.min(currentStopIdx, safeStops.length - 1);
    const nextIdx = safeIdx + 1 >= safeStops.length ? 0 : safeIdx + 1;
    const reachedStop = safeStops[safeIdx];
    const upcomingStop = safeStops[nextIdx] || reachedStop;
    if (!reachedStop) return;
    setCurrentStopIdx(nextIdx);
    setCoords({ lat: reachedStop.lat, lng: reachedStop.lng });
    setActiveBus((prev) => ({
      ...(prev || resolveSafeDriverBus(buses, activeRoute)),
      next_stop_id: upcomingStop?.id || reachedStop.id,
      next_stop_name: upcomingStop?.name || reachedStop.name,
    }));
    setSyncMessage(
      tr(
        `Paso registrado en ${reachedStop.name}. Siguiente paradero: ${upcomingStop?.name || reachedStop.name}.`,
        `Arrival logged at ${reachedStop.name}. Next stop: ${upcomingStop?.name || reachedStop.name}.`
      )
    );
  };

  const handleValidateQr = useCallback(
    async (rawPayload: string) => {
      const code = extractTicketCodeFromQr(rawPayload);
      if (!code) {
        setQrFeedback({
          ok: false,
          text: tr('Ingresa o escanea un código de tiquete válido.', 'Enter or scan a valid ticket code.'),
        });
        return;
      }

      const matchedTicket = tiquetesEmitidos.find(
        (tk) => tk.ticket_code.toUpperCase() === code.toUpperCase()
      );
      const currentStop = safeStops[currentStopIdx] || safeStops[0];
      const isCurrentlyOffline = offlineModeRef.current || isOfflineValidationMode;

      // Offline resilience: store QR boarding validation in localStorage queue and auto-sync when online
      if (isCurrentlyOffline) {
        const seats =
          matchedTicket?.seat_numbers && matchedTicket.seat_numbers.length > 0
            ? matchedTicket.seat_numbers
            : [matchedTicket?.seat_number || 1];
        queueOfflineValidation({
          kind: 'qr_boarding',
          dispatch_id: matchedTicket?.dispatch_id || activeBus?.dispatch_id || 'dsp-wnf-482',
          plate: matchedTicket?.plate || activeBus?.plate || 'WNF-482',
          seat_number: seats[0],
          seat_numbers: seats,
          stop_name: currentStop?.name || matchedTicket?.origin || 'Facatativá Terminal',
          municipality: currentStop?.municipality || 'Facatativá',
          passenger_name: matchedTicket?.passenger_name || `Pasajero QR ${code}`,
          ticket_code: code,
          validation_method: 'Escaneo QR',
        });
        setValidatedCodes((prev) => (prev.includes(code) ? prev : [...prev, code]));
        setBoardedDelta((d) => d + seats.length);
        setQrInput('');
        setQrFeedback({
          ok: true,
          text: tr(
            `Modo Offline · Validación QR ${code} guardada en cola local (${seats.length} silla${seats.length > 1 ? 's' : ''}). Se sincronizará automáticamente al volver la señal.`,
            `Offline Mode · QR ${code} queued locally (${seats.length} seat${seats.length > 1 ? 's' : ''}). Will auto-sync when online.`
          ),
        });
        return;
      }

      setQrValidating(true);
      try {
        const result = await boardPassengerTicket(code);
        if (result.valid) {
          setValidatedCodes((prev) => (prev.includes(code) ? prev : [...prev, code]));
          setBoardedDelta((d) => d + 1);
          setQrInput('');
          setPendingTickets((prev) =>
            prev.filter((tk) => tk.ticket_code.toUpperCase() !== code)
          );
          if (matchedTicket) {
            registerPassengerBoarding({
              dispatch_id: matchedTicket.dispatch_id,
              seat_number: matchedTicket.seat_number,
              seat_numbers: matchedTicket.seat_numbers,
              stop_name: currentStop?.name || matchedTicket.origin,
              municipality: currentStop?.municipality || 'Facatativá',
              passenger_name: matchedTicket.passenger_name,
              ticket_code: matchedTicket.ticket_code,
              validation_method: 'Escaneo QR',
            });
          }
          setQrFeedback({
            ok: true,
            text:
              result.passenger_name && result.seat_number
                ? tr(
                    `Tiquete válido · Abordaje confirmado: ${result.passenger_name} (Silla #${result.seat_number}).`,
                    `Valid ticket · Boarding confirmed: ${result.passenger_name} (Seat #${result.seat_number}).`
                  )
                : result.message,
          });
          onBusUpdated();
        } else {
          setQrFeedback({ ok: false, text: result.message });
        }
      } catch (err) {
        // Network drop fallback: queue offline automatically
        if (matchedTicket) {
          const seats =
            matchedTicket.seat_numbers && matchedTicket.seat_numbers.length > 0
              ? matchedTicket.seat_numbers
              : [matchedTicket.seat_number];
          queueOfflineValidation({
            kind: 'qr_boarding',
            dispatch_id: matchedTicket.dispatch_id,
            plate: matchedTicket.plate,
            seat_number: seats[0],
            seat_numbers: seats,
            stop_name: currentStop?.name || matchedTicket.origin,
            municipality: currentStop?.municipality || 'Facatativá',
            passenger_name: matchedTicket.passenger_name,
            ticket_code: code,
            validation_method: 'Escaneo QR',
          });
          setValidatedCodes((prev) => (prev.includes(code) ? prev : [...prev, code]));
          setQrInput('');
          setQrFeedback({
            ok: true,
            text: tr(
              `Sin señal · QR ${code} respaldado en cola offline local. Se sincronizará automáticamente.`,
              `Signal unavailable · QR ${code} backed up in offline queue. Will auto-sync.`
            ),
          });
        } else {
          setQrFeedback({
            ok: false,
            text: err instanceof Error ? err.message : tr('Error al validar tiquete.', 'Error validating ticket.'),
          });
        }
      } finally {
        setQrValidating(false);
      }
    },
    [
      tr,
      onBusUpdated,
      tiquetesEmitidos,
      safeStops,
      currentStopIdx,
      isOfflineValidationMode,
      activeBus?.dispatch_id,
      activeBus?.plate,
      queueOfflineValidation,
      registerPassengerBoarding,
    ]
  );

  const handleStopCamera = useCallback(async () => {
    if (qrScannerRef.current) {
      try {
        await qrScannerRef.current.stop();
        await qrScannerRef.current.clear();
      } catch {
        // ignore stop errors
      }
      qrScannerRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const handleToggleCamera = async () => {
    setCameraError(null);
    if (cameraActive) {
      await handleStopCamera();
      return;
    }
    setCameraActive(true);
    try {
      const { Html5Qrcode } = await import('html5-qrcode');
      await new Promise((r) => setTimeout(r, 80));
      const scanner = new Html5Qrcode(QR_READER_ELEMENT_ID);
      qrScannerRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 210, height: 210 } },
        (decodedText: string) => {
          void handleValidateQr(decodedText);
          void handleStopCamera();
        },
        () => {}
      );
    } catch {
      setCameraActive(false);
      qrScannerRef.current = null;
      setCameraError(
        tr(
          'No se detectó cámara o permiso denegado. Usa el campo manual de código QR.',
          'Camera unavailable or permission denied. Use the manual QR code input.'
        )
      );
    }
  };

  const toggleSafetyItem = (id: string) => {
    setSafetyChecklist((prev) =>
      prev.map((item) => (item.id === id ? { ...item, checked: !item.checked } : item))
    );
  };

  const checkAllSafetyItems = () => {
    setSafetyChecklist((prev) => prev.map((item) => ({ ...item, checked: true })));
  };

  const safeTotalSeats =
    Number.isFinite(activeBus?.total_seats) && (activeBus?.total_seats ?? 0) > 0
      ? activeBus.total_seats
      : 40;
  const safeAvailableSeats = Number.isFinite(activeBus?.available_seats)
    ? activeBus.available_seats
    : safeTotalSeats;
  const occupiedSeats = Math.min(
    safeTotalSeats,
    Math.max(0, safeTotalSeats - safeAvailableSeats + boardedDelta)
  );
  const openSeats = Math.max(0, safeTotalSeats - occupiedSeats);
  const occupancyPct = Math.round((occupiedSeats / Math.max(1, safeTotalSeats)) * 100);
  const activeStop = safeStops[currentStopIdx] || safeStops[0];
  const displayedSpeedKmh = getDriverDisplayedSpeed(tripActive || simulatorActive, doorsOpen, speedKmh);

  // Pre-Trip Inspection: full interactive checklist in standby; compact verified summary + En-Route actions when tripActive
  const preTripSection = tripActive ? (
    <section
      aria-label={tr('Control de recorrido activo', 'Active trip controls')}
      data-testid="driver-pretrip-panel"
      className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 rounded-2xl p-4 space-y-3 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
              {tr('Pre-Operacional Verificada (6/6 OK)', 'Pre-Trip Verified (6/6 OK)')}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {tr('Puertas · Combustible 78% · Motor 86 °C', 'Doors · Fuel 78% · Engine 86 °C')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDoorsOpen((v) => !v)}
          aria-pressed={doorsOpen}
          className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 ${
            doorsOpen
              ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-200'
              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
          }`}
        >
          {doorsOpen ? <DoorOpen className="w-3.5 h-3.5" /> : <DoorClosed className="w-3.5 h-3.5" />}
          <span>{doorsOpen ? t.driver.doorOpen : t.driver.doorClosed}</span>
        </button>
      </div>

      <div className="grid sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onQuickAlert}
          className="py-3.5 px-4 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white font-display font-extrabold text-xs flex items-center justify-center gap-2 min-h-[48px] transition-colors"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{tr('Alerta Vial 1-Toque', '1-Tap Road Alert')}</span>
        </button>

        <button
          type="button"
          data-testid="driver-finalize-trip-btn"
          disabled={busyAction}
          onClick={handleFinalizeTrip}
          className="py-3.5 px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-display font-extrabold text-xs flex items-center justify-center gap-2 min-h-[48px] transition-colors"
        >
          <Flag className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{tr('FINALIZAR RECORRIDO', 'FINISH TRIP')}</span>
        </button>
      </div>
    </section>
  ) : (
    <section
      aria-label={tr('Inspección Pre-Operacional y Control de Inicio', 'Pre-Trip Inspection & Start Control')}
      data-testid="driver-pretrip-panel"
      className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700/70 rounded-2xl p-5 space-y-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
            {tr('Inspección Pre-Operacional', 'Pre-Trip Inspection')}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {tr(
              'Verifica los 6 puntos de seguridad para habilitar el inicio de recorrido.',
              'Verify all 6 safety checkpoints to unlock trip departure.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            data-testid="driver-pretrip-counter"
            className={`font-mono-tabular text-xs font-extrabold px-2.5 py-1 rounded-lg border ${
              preTripComplete
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
            }`}
          >
            {checkedSafetyCount}/{safetyChecklist.length} OK
          </span>
          {!preTripComplete && (
            <button
              type="button"
              data-testid="driver-check-all-pretrip"
              onClick={checkAllSafetyItems}
              className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 dark:bg-amber-900/50 dark:hover:bg-amber-900/80 text-amber-950 dark:text-amber-100 text-xs font-extrabold border border-amber-300 dark:border-amber-700 transition-colors"
            >
              {tr('Marcar 6/6 OK', 'Mark 6/6 OK')}
            </button>
          )}
        </div>
      </div>

      {/* 6 Pre-Trip Items */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
        {safetyChecklist.map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`pretrip-item-${item.id}`}
            onClick={() => toggleSafetyItem(item.id)}
            aria-pressed={item.checked}
            className={`flex items-start gap-2.5 p-3 rounded-xl border text-left transition-colors min-h-[56px] ${
              item.checked
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 dark:border-emerald-700 text-emerald-950 dark:text-emerald-100'
                : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-[#D97706] dark:hover:border-amber-500'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 mt-0.5 ${
                item.checked
                  ? 'bg-[#16A34A] text-white'
                  : 'border-2 border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900'
              }`}
            >
              {item.checked && <Check className="w-3.5 h-3.5" />}
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-extrabold leading-tight">
                {isEs ? item.labelEs : item.labelEn}
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {isEs ? item.detailEs : item.detailEn}
              </span>
            </span>
          </button>
        ))}
      </div>

      {/* Compact Cabin Hardware Row */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => setDoorsOpen((v) => !v)}
          aria-pressed={doorsOpen}
          className={`p-2.5 rounded-xl border text-left transition-colors ${
            doorsOpen
              ? 'bg-amber-100 dark:bg-amber-950/50 border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-100'
              : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
          }`}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
            {doorsOpen ? (
              <DoorOpen className="w-3.5 h-3.5 text-[#D97706]" />
            ) : (
              <DoorClosed className="w-3.5 h-3.5 text-[#16A34A]" />
            )}
            {t.driver.doorStatus}
          </span>
          <span className="block text-xs font-extrabold mt-0.5">
            {doorsOpen ? t.driver.doorOpen : t.driver.doorClosed}
          </span>
        </button>

        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Fuel className="w-3.5 h-3.5 text-[#D97706]" aria-hidden="true" />
            {t.driver.fuelLevel}
          </span>
          <span className="block font-mono-tabular text-xs font-extrabold text-slate-900 dark:text-white mt-0.5">
            78% · ACPM
          </span>
        </div>

        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Thermometer className="w-3.5 h-3.5 text-[#16A34A]" aria-hidden="true" />
            {t.driver.engineTemp}
          </span>
          <span className="block font-mono-tabular text-xs font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
            86 °C
          </span>
        </div>
      </div>

      {/* Primary Start Trip CTA */}
      <div className="space-y-2 pt-1">
        <button
          type="button"
          data-testid="driver-start-trip-btn"
          disabled={busyAction || !preTripComplete}
          onClick={handleStartTrip}
          className="w-full py-3.5 px-6 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-500 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white font-display font-extrabold text-sm flex items-center justify-center gap-2.5 shadow-sm min-h-[54px] transition-colors"
        >
          <Play className="w-5 h-5 fill-current shrink-0" aria-hidden="true" />
          <span>
            {busyAction
              ? tr('INICIANDO RECORRIDO...', 'STARTING TRIP...')
              : preTripComplete
                ? tr('INICIAR RECORRIDO', 'START TRIP')
                : `${tr('COMPLETA PRE-OPERACIONAL', 'COMPLETE PRE-TRIP')} (${checkedSafetyCount}/6)`}
          </span>
        </button>
        {!preTripComplete && (
          <p className="text-center text-xs font-semibold text-amber-800 dark:text-amber-300 flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
            {tr(
              'Marca los 6 puntos de seguridad para habilitar la salida a ruta.',
              'Check all 6 safety items to unlock route departure.'
            )}
          </p>
        )}
      </div>
    </section>
  );

  const qrValidatorSection = (
    <section
      aria-label={t.driver.qrValidatorTitle}
      data-testid="driver-qr-validator"
      className={`bg-white dark:bg-slate-900 rounded-2xl p-5 space-y-3.5 shadow-xs ${
        tripActive
          ? 'border-2 border-[#D97706] dark:border-amber-500'
          : 'border border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <QrCode className="w-5 h-5 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
            {t.driver.qrValidatorTitle}
          </h2>
          {tripActive && (
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
              {tr(
                'Prioridad En Ruta · Escaneo rápido de abordaje',
                'En-Route Priority · Fast boarding validation'
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="driver-qr-offline-toggle"
            onClick={() => {
              const next = !(offlineMode || isOfflineValidationMode);
              setOfflineMode(next);
              setOfflineValidationMode(next);
              if (!next) {
                const synced = syncOfflineValidationQueue();
                if (synced > 0) {
                  setQrFeedback({
                    ok: true,
                    text: tr(
                      `Conexión restablecida · ${synced} validaciones QR offline sincronizadas automáticamente.`,
                      `Connection restored · ${synced} offline QR validations auto-synced.`
                    ),
                  });
                }
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-extrabold transition-colors ${
              offlineMode || isOfflineValidationMode
                ? 'bg-amber-100 dark:bg-amber-950/70 border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-200'
                : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
            }`}
          >
            {offlineMode || isOfflineValidationMode ? (
              <>
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tr('Modo Offline', 'Offline Mode')}</span>
              </>
            ) : (
              <>
                <Wifi className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tr('En línea', 'Online')}</span>
              </>
            )}
            {offlineValidationQueue.length > 0 && (
              <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-amber-600 text-white text-[10px]">
                {offlineValidationQueue.length}
              </span>
            )}
          </button>
          <span className="font-mono-tabular text-xs font-extrabold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300">
            {validatedCodes.length} {tr('validados', 'validated')}
          </span>
          <button
            type="button"
            onClick={handleToggleCamera}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold min-h-[38px] ${
              cameraActive
                ? 'bg-red-50 dark:bg-red-950/60 border-red-300 dark:border-red-700 text-red-800 dark:text-red-300'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 hover:bg-amber-100 dark:hover:bg-amber-900/60'
            }`}
          >
            {cameraActive ? (
              <>
                <CameraOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tr('Detener Cámara', 'Stop Camera')}</span>
              </>
            ) : (
              <>
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tr('Escanear QR', 'Scan QR')}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {cameraActive && (
        <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-700 p-2">
          <div id={QR_READER_ELEMENT_ID} className="w-full min-h-[220px]" />
        </div>
      )}

      {cameraError && (
        <div
          role="alert"
          className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-xs font-semibold text-amber-900 dark:text-amber-200"
        >
          {cameraError}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleValidateQr(qrInput);
        }}
        className="flex flex-col sm:flex-row gap-2"
      >
        <label htmlFor="cabin-qr-input" className="sr-only">
          {t.driver.qrValidatorPlaceholder}
        </label>
        <input
          id="cabin-qr-input"
          type="text"
          value={qrInput}
          onChange={(e) => setQrInput(e.target.value)}
          placeholder={t.driver.qrValidatorPlaceholder}
          className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-mono-tabular uppercase text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#D97706]"
        />
        <button
          type="submit"
          disabled={qrValidating}
          className="px-4 py-2.5 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:opacity-60 text-white text-xs font-extrabold min-h-[44px] whitespace-nowrap transition-colors"
        >
          {qrValidating ? tr('Validando...', 'Validating...') : t.driver.validateBoarding}
        </button>
      </form>

      {pendingTickets.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {pendingTickets.slice(0, 3).map((tk) => {
            const already = validatedCodes.includes(tk.ticket_code.toUpperCase());
            return (
              <button
                key={tk.id}
                type="button"
                disabled={already || qrValidating}
                onClick={() => void handleValidateQr(tk.ticket_code)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono-tabular font-bold transition-colors ${
                  already
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-700 text-amber-950 dark:text-amber-100 hover:border-[#D97706]'
                }`}
              >
                {already ? '✓ ' : '+ '}
                {tk.ticket_code} · #{tk.seat_number}
              </button>
            );
          })}
        </div>
      )}

      {qrFeedback && (
        <div
          role="status"
          data-testid="driver-qr-feedback"
          className={`p-3 rounded-xl text-xs font-bold border flex items-center gap-2 ${
            qrFeedback.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/50 border-red-300 dark:border-red-800 text-red-900 dark:text-red-200'
          }`}
        >
          {qrFeedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
          )}
          <span>{qrFeedback.text}</span>
        </div>
      )}
    </section>
  );

  return (
    <div
      data-testid="driver-light-amber-cabin"
      className="flex-1 bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col overflow-x-hidden"
    >
      {/* Clean Operational Header */}
      <header className="relative bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 py-4 shrink-0">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div>
            <p
              data-testid="driver-status-badge"
              className={`inline-flex items-center px-2.5 py-0.5 rounded-md border text-[11px] font-extrabold tracking-widest uppercase ${
                tripActive
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-300'
                  : 'bg-amber-100 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-200'
              }`}
            >
              {tripActive
                ? tr('EN RUTA · TRANSMITIENDO GPS', 'EN ROUTE · GPS ACTIVE')
                : tr('CABINA EN ESPERA', 'CABIN ON STANDBY')}
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {t.driver.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="driver-route-simulator-toggle"
              aria-pressed={simulatorActive}
              onClick={() => {
                const nextSim = !simulatorActive;
                setSimulatorActive(nextSim);
                if (nextSim) {
                  setSimPointIndex(0);
                  setVisitedStopIds([]);
                  setSpeedKmh(48);
                  if (safePolyline[0]) {
                    setCoords({ lat: safePolyline[0].lat, lng: safePolyline[0].lng });
                  }
                  setSyncMessage(
                    tr(
                      'Simulador Calle 13 activo: transmitiendo punto a punto cada 4s.',
                      'Live Calle 13 simulator active: transmitting point-by-point every 4s.'
                    )
                  );
                } else {
                  if (!tripActive) setSpeedKmh(0);
                  setSyncMessage(
                    tr('Simulador de recorrido pausado.', 'Route simulator paused.')
                  );
                }
              }}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-extrabold transition-colors min-h-[40px] ${
                simulatorActive
                  ? 'bg-[#D97706] border-[#B45309] text-white'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              <RouteIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {simulatorActive
                  ? tr('Simulando C13 (4s)', 'Simulating C13 (4s)')
                  : tr('Simular GPS', 'Simulate GPS')}
              </span>
            </button>

            <button
              type="button"
              onClick={handleRequestGps}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs font-extrabold text-amber-950 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 min-h-[40px]"
            >
              <Radio className="w-4 h-4 shrink-0 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
              <span>
                {gpsPermission === 'granted'
                  ? `GPS ±${gpsAccuracy}m`
                  : gpsPermission === 'simulated'
                    ? tr('GPS Simulado', 'Simulated GPS')
                    : tr('Activar GPS', 'Enable GPS')}
              </span>
            </button>

            <button
              type="button"
              data-testid="driver-offline-badge"
              onClick={() => {
                const nextOffline = !offlineMode;
                setOfflineMode(nextOffline);
                if (!nextOffline && offlineQueueRef.current.length > 0) {
                  void handleSyncOfflineBatch();
                }
              }}
              aria-pressed={offlineMode}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-extrabold transition-colors min-h-[40px] ${
                offlineMode || offlineQueue.length > 0
                  ? 'bg-amber-100 dark:bg-amber-950/60 border-amber-400 dark:border-amber-700 text-amber-950 dark:text-amber-200'
                  : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-300'
              }`}
            >
              {offlineMode ? (
                <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Wifi className="w-4 h-4 shrink-0 text-[#16A34A] dark:text-emerald-400" aria-hidden="true" />
              )}
              <span className="font-mono-tabular">
                {offlineMode
                  ? `${tr('Offline', 'Offline')} (${offlineQueue.length})`
                  : offlineQueue.length > 0
                    ? `${tr('En Línea', 'Online')} (${offlineQueue.length})`
                    : tr('GPS OK', 'GPS OK')}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Ergonomic 2-Column Workspace */}
      <div className="max-w-6xl w-full mx-auto px-4 lg:px-8 py-5 pb-28 space-y-5">
        {/* Compact Top Telemetry Strip */}
        <div
          data-testid="driver-telemetry-strip"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.driver.speed}
            </p>
            <p
              data-testid="driver-speed-value"
              className="font-mono-tabular text-2xl font-extrabold text-slate-900 dark:text-white mt-0.5"
            >
              {formatSpeed(displayedSpeedKmh)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.driver.nextStop}
            </p>
            <p className="font-display text-base font-extrabold text-slate-900 dark:text-white mt-1 truncate">
              {activeStop?.name || activeBus?.next_stop_name || tr('Por asignar', 'Unassigned')}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {tr('Vehículo', 'Vehicle')}
            </p>
            <p className="font-mono-tabular text-base font-extrabold text-slate-900 dark:text-white mt-1 truncate">
              {activeBus?.plate || tr('Sin asignar', 'Unassigned')}{' '}
              <span className="text-xs text-[#B45309] dark:text-amber-400">
                {activeBus?.internal_number || '#000'}
              </span>
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t.driver.heading} · {t.driver.routeAxis}
            </p>
            <p className="font-mono-tabular text-base font-extrabold text-slate-900 dark:text-white mt-1 flex items-center gap-2">
              <Compass className="w-4 h-4 shrink-0 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
              <span>{headingToCardinal(heading)}</span>
              <span className={deviationMeters > 200 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>
                {deviationMeters > 200 ? `${deviationMeters}m` : 'OK'}
              </span>
            </p>
          </div>
        </div>

        {syncMessage && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-xs font-bold text-amber-950 dark:text-amber-200"
          >
            {syncMessage}
          </div>
        )}

        {/* Balanced 2-Column Ergonomic Split:
            Left (7 cols): Pre-Op + Start (standby) OR QR Validator + Compact En-Route Controls (en-route)
            Right (5 cols): Cupo Disponible + Secuencia de Paraderos y Checkpoints */}
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN */}
          <div className="lg:col-span-7 space-y-5 min-w-0">
            {tripActive ? (
              <>
                {qrValidatorSection}
                {preTripSection}
              </>
            ) : (
              <>
                {preTripSection}
                {qrValidatorSection}
              </>
            )}

            {(offlineQueue.length > 0 || offlineMode) && (
              <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <CloudOff className="w-5 h-5 text-[#D97706] dark:text-amber-400 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-extrabold text-amber-950 dark:text-amber-100">
                      {tr(`Modo Offline (${offlineQueue.length} pts)`, `Offline Mode (${offlineQueue.length} pts)`)}
                    </p>
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                      {tr(
                        'Las coordenadas GPS se sincronizarán al recuperar conexión.',
                        'GPS points will sync automatically when connection returns.'
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSendManualPoint}
                    className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 text-amber-950 dark:text-amber-100 text-xs font-bold border border-amber-300 dark:border-amber-700 min-h-[40px]"
                  >
                    {t.driver.capturePoint}
                  </button>
                  {offlineQueue.length > 0 && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleSyncOfflineBatch()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-bold min-h-[40px]"
                    >
                      <CloudUpload className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{t.driver.syncBatch}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Cupo Disponible + Secuencia de Paraderos y Checkpoints */}
          <div className="lg:col-span-5 space-y-4">
            {/* Occupancy & Capacity Card */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#D97706] dark:text-amber-400" aria-hidden="true" />
                  {t.driver.occupancy}
                </span>
                <span className="font-mono-tabular font-extrabold text-lg text-slate-900 dark:text-white">
                  {occupiedSeats} / {safeTotalSeats}{' '}
                  <span className="text-xs font-sans font-semibold text-slate-500 dark:text-slate-400">
                    {t.driver.seatsLabel}
                  </span>
                </span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    isFull ? 'bg-[#DC2626]' : 'bg-[#D97706]'
                  }`}
                  style={{ width: `${isFull ? 100 : occupancyPct}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-xs">
                <span className="text-amber-900 dark:text-amber-300 font-bold">
                  {isFull
                    ? tr('0 Asientos Libres', '0 Seats Free')
                    : `${openSeats} ${tr('Asientos Libres', 'Seats Free')}`}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {tr('Sincronizado en vivo', 'Live synced')}
                </span>
              </div>

              {/* Tactile Cupo Disponible / Cupo Lleno Toggle */}
              <button
                type="button"
                disabled={busyAction}
                onClick={handleToggleCapacity}
                aria-pressed={isFull}
                className={`w-full p-3.5 rounded-xl border-2 flex items-center justify-between gap-3 text-left transition-all min-h-[60px] ${
                  isFull
                    ? 'bg-red-50 dark:bg-red-950/50 border-[#DC2626] text-red-950 dark:text-red-100'
                    : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 hover:border-[#D97706] text-slate-900 dark:text-white'
                }`}
              >
                <div>
                  <p className="font-display font-extrabold text-sm">
                    {isFull ? t.driver.fullCapacityActive : t.driver.availableCapacity}
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    {isFull
                      ? tr('Toca para habilitar abordaje nuevamente', 'Tap to re-enable boarding')
                      : tr('Venta web habilitada para siguientes paraderos', 'Web sales open for upcoming stops')}
                  </p>
                </div>
                <span
                  className={`px-3 py-1.5 rounded-lg text-xs font-extrabold uppercase tracking-wider shrink-0 ${
                    isFull
                      ? 'bg-[#DC2626] text-white'
                      : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-300'
                  }`}
                >
                  {isFull ? tr('Lleno', 'Full') : tr('Abierto', 'Open')}
                </span>
              </button>
            </div>

            {/* Secuencia de Paraderos y Checkpoints — ALL Pendiente while in CABINA EN ESPERA */}
            <section
              aria-label={t.driver.stopTimelineTitle}
              data-testid="driver-checkpoint-panel"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3.5 shadow-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#B45309] dark:text-amber-400 flex items-center gap-1.5">
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                    {tr('Secuencia de Paraderos', 'Stop Sequence')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {activeRoute?.origin || 'Facatativá'} → {activeRoute?.destination || 'Portal Calle 13'}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="driver-advance-stop"
                  onClick={handleAdvanceStop}
                  disabled={!tripActive || safeStops.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white font-display font-extrabold text-xs transition-colors min-h-[38px]"
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.driver.markStopArrival}</span>
                </button>
              </div>

              {safeStops.length === 0 ? (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-5 text-xs text-slate-500 dark:text-slate-400">
                  {tr('Cargando paraderos del corredor...', 'Loading corridor stops...')}
                </div>
              ) : (
                <ol className="space-y-2">
                  {safeStops.map((stop, idx) => {
                    const visualState = getDriverStopVisualState(
                      idx,
                      stop.id,
                      tripActive,
                      currentStopIdx,
                      visitedStopIds
                    );
                    const isDone = visualState === 'done';
                    const isNext = visualState === 'next';
                    return (
                      <li
                        key={stop.id}
                        data-testid={`driver-stop-${idx}`}
                        data-stop-state={visualState}
                        className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border transition-colors ${
                          isNext
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-400 dark:border-amber-700 text-slate-900 dark:text-white'
                            : isDone
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-slate-700 dark:text-slate-300'
                              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center font-mono-tabular text-[11px] font-extrabold shrink-0 ${
                              isNext
                                ? 'bg-[#D97706] text-white'
                                : isDone
                                  ? 'bg-[#16A34A] text-white'
                                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600'
                            }`}
                          >
                            {isDone ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold truncate text-slate-900 dark:text-white">
                              {stop.name}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {stop.municipality} · Km {stop.km_from_start}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          {isNext ? (
                            <span className="inline-block px-2 py-0.5 rounded-md bg-[#D97706] text-white font-mono-tabular text-[10px] font-bold">
                              {tr('Siguiente', 'Next')} · ~4 min
                            </span>
                          ) : isDone ? (
                            <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400">
                              {tr('Completado', 'Completed')}
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              {tr('Pendiente', 'Pending')}
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            {/* Quick Secondary Actions */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={onQuickAlert}
                className="py-3 px-3 rounded-xl bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/50 dark:hover:bg-amber-900/70 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 text-xs font-extrabold flex items-center justify-center gap-1.5 min-h-[44px] transition-colors"
              >
                <AlertTriangle className="w-4 h-4 text-[#D97706] dark:text-amber-400 shrink-0" aria-hidden="true" />
                <span className="truncate">{tr('Alerta 1-Toque', '1-Tap Alert')}</span>
              </button>

              <button
                type="button"
                onClick={handleSendManualPoint}
                className="py-3 px-3 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 min-h-[44px] truncate"
              >
                {tr('Enviar GPS', 'Send GPS')}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Trip Balance Summary Modal after Finalize */}
      {tripSummary && (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="trip-summary-title"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-3xl p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="trip-summary-title" className="font-display font-extrabold text-lg">
                    {tr('Recorrido Finalizado', 'Trip Finalized')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {tripSummary.plate} · {tripSummary.started_at} – {tripSummary.finished_at}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTripSummary(null)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white"
                aria-label={tr('Cerrar resumen de recorrido', 'Close trip summary')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Recaudo Total', 'Total Revenue')}
                </p>
                <p className="font-mono-tabular font-extrabold text-lg text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatCOP(tripSummary.total_revenue_cop)}
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Pasajeros Abordados', 'Boarded Passengers')}
                </p>
                <p className="font-mono-tabular font-extrabold text-lg text-slate-900 dark:text-white mt-0.5">
                  {tripSummary.passengers_boarded + boardedDelta}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500 dark:text-slate-400">
                    ({tripSummary.tickets_sold_web + validatedCodes.length} QR)
                  </span>
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Duración / Distancia', 'Duration / Distance')}
                </p>
                <p className="font-mono-tabular font-bold text-sm text-slate-900 dark:text-white mt-0.5">
                  {tripSummary.duration_minutes} min · {tripSummary.distance_km} km
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr('Puntos GPS Enviados', 'GPS Points Synced')}
                </p>
                <p className="font-mono-tabular font-bold text-sm text-[#B45309] dark:text-amber-400 mt-0.5">
                  {tripSummary.gps_points_synced} pts
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setTripSummary(null)}
              className="w-full py-3 rounded-xl bg-[var(--role-primary)] hover:bg-[var(--role-primary-hover)] text-white font-display font-bold text-sm min-h-[46px] transition-colors"
            >
              {tr('Entendido, Volver a Cabina', 'Done, Return to Cabin')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
