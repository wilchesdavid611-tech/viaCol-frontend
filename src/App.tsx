import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppShell } from './components/AppShell';
import { ChatBotWidget } from './components/ChatBotWidget';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ProfileModal } from './components/ProfileModal';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { SettingsProvider, useSettings } from './context/SettingsContext';
import { ViaColStoreProvider, useViaColStore } from './context/ViaColStoreContext';
import { INITIAL_ALERTS, INITIAL_ROUTES } from './data/seedData';
import { AdminAnalyticsScreen } from './screens/AdminAnalyticsScreen';
import { AdminPanelScreen } from './screens/AdminPanelScreen';
import { AdminTicketsScreen } from './screens/AdminTicketsScreen';
import { AdminUsersScreen } from './screens/AdminUsersScreen';
import { CorridorMapScreen } from './screens/CorridorMapScreen';
import { DigitalTicketScreen } from './screens/DigitalTicketScreen';
import { DispatcherScreen } from './screens/DispatcherScreen';
import { DriverConsoleScreen } from './screens/DriverConsoleScreen';
import { LoginScreen } from './screens/LoginScreen';
import { RoadAlertsScreen } from './screens/RoadAlertsScreen';
import { SeatSelectionScreen } from './screens/SeatSelectionScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import {
  createCorridorWebSocket,
  getCorridors,
  getLiveBuses,
  getRouteAlerts,
} from './services/api';
import type {
  AppScreen,
  DigitalTicket,
  LiveBus,
  MasterRoute,
  RoadAlert,
  UserRole,
} from './types/viacol';
import { getLiveMapPollingIntervalMs } from './utils/settingsHelpers';
import {
  type BusDwellTracker,
  detectOperationalTelemetryAlerts,
  type OperationalTelemetryAlert,
} from './utils/telematicsLogic';

function defaultScreenForRole(role: UserRole): AppScreen {
  switch (role) {
    case 'conductor':
      return 'driver';
    case 'despachador':
      return 'dispatcher';
    case 'admin':
      return 'analytics';
    case 'pasajero_registrado':
    case 'invitado':
    default:
      return 'map';
  }
}

function ViaColAppInner() {
  const { user, enterAsGuest, authNotice, sessionExpiredMessage } = useAuth();
  const { settings } = useSettings();
  const { despachosActivos, getLiveBusesForStops, syncWithBackend } = useViaColStore();

  const [activeScreen, setActiveScreen] = useState<AppScreen>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        return 'map';
      }
    }
    return user ? defaultScreenForRole(user.role) : 'login';
  });

  const [routes, setRoutes] = useState<MasterRoute[]>(INITIAL_ROUTES);
  const [activeRouteId, setActiveRouteId] = useState<string>(INITIAL_ROUTES[0].id);
  const [buses, setBuses] = useState<LiveBus[]>([]);
  const [alerts, setAlerts] = useState<RoadAlert[]>(INITIAL_ALERTS);
  const [wsStatus, setWsStatus] = useState<'connected' | 'reconnecting' | 'simulated'>(
    'simulated'
  );

  const [selectedDispatchId, setSelectedDispatchId] = useState<string>('');
  const [seatReturnScreen, setSeatReturnScreen] = useState<AppScreen>('map');
  const [focusedBusId, setFocusedBusId] = useState<string | null>(null);
  const [highlightedTicketId, setHighlightedTicketId] = useState<string | null>(null);
  const [ticketPurchasedBanner, setTicketPurchasedBanner] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [chatbotOpen, setChatbotOpen] = useState(false);
  const [operationalAlerts, setOperationalAlerts] = useState<OperationalTelemetryAlert[]>([]);
  const dwellTrackerRef = useRef<BusDwellTracker>({});

  // Handle ?autostart=1 guest session initialization
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1' && !user && !sessionExpiredMessage && !authNotice) {
        enterAsGuest();
      }
    }
  }, [user, enterAsGuest, sessionExpiredMessage, authNotice]);

  // Redirect immediately to login screen if the 401 interceptor or manual logout clears the session
  useEffect(() => {
    if ((sessionExpiredMessage || authNotice) && !user) {
      setProfileOpen(false);
      setActiveScreen('login');
    }
  }, [sessionExpiredMessage, authNotice, user]);

  // Ensure authenticated users always land on a screen allowed by their authoritative Supabase role
  useEffect(() => {
    if (!user || user.role === 'invitado') return;
    if (activeScreen === 'login') {
      setActiveScreen(defaultScreenForRole(user.role));
      return;
    }
    if (
      user.role === 'conductor' &&
      !['driver', 'map', 'alerts', 'settings'].includes(activeScreen)
    ) {
      setActiveScreen('driver');
    } else if (
      user.role === 'despachador' &&
      !['dispatcher', 'map', 'seats', 'alerts', 'settings'].includes(activeScreen)
    ) {
      setActiveScreen('dispatcher');
    } else if (
      user.role === 'pasajero_registrado' &&
      ['driver', 'dispatcher', 'admin', 'analytics', 'users'].includes(activeScreen)
    ) {
      setActiveScreen('map');
    }
  }, [user, activeScreen]);

  const refreshCorridorsAndBuses = useCallback(async () => {
    const fetchedRoutes = await getCorridors();
    let effectiveRouteId = activeRouteId;
    if (fetchedRoutes.length > 0) {
      const mergedRoutes: MasterRoute[] = INITIAL_ROUTES.map((seedRoute) => {
        const match = fetchedRoutes.find((r) => r.id === seedRoute.id);
        if (!match) return seedRoute;
        return {
          ...seedRoute,
          ...match,
          fleet_company: match.fleet_company || seedRoute.fleet_company,
          route_color: match.route_color || seedRoute.route_color,
          service_pattern: match.service_pattern || seedRoute.service_pattern,
          alternate_corridor_note:
            match.alternate_corridor_note || seedRoute.alternate_corridor_note,
          polyline:
            Array.isArray(match.polyline) && match.polyline.length >= 12
              ? match.polyline
              : seedRoute.polyline,
          stops:
            Array.isArray(match.stops) && match.stops.length >= seedRoute.stops.length
              ? match.stops.map((st, i) => ({
                  ...seedRoute.stops[i],
                  ...st,
                }))
              : seedRoute.stops,
        };
      });
      for (const extra of fetchedRoutes) {
        if (!mergedRoutes.some((r) => r.id === extra.id)) {
          mergedRoutes.push(extra);
        }
      }
      setRoutes(mergedRoutes);
      if (!mergedRoutes.some((r) => r.id === activeRouteId)) {
        effectiveRouteId = mergedRoutes[0].id;
        setActiveRouteId(effectiveRouteId);
      }
    }
    const [fetchedBuses, fetchedAlerts] = await Promise.all([
      getLiveBuses(effectiveRouteId),
      getRouteAlerts(effectiveRouteId),
    ]);
    setBuses(fetchedBuses);
    setAlerts(fetchedAlerts);
    void syncWithBackend(effectiveRouteId, user?.role === 'admin');
  }, [activeRouteId, syncWithBackend, user?.role]);

  useEffect(() => {
    refreshCorridorsAndBuses();
  }, [refreshCorridorsAndBuses]);

  // Poll live corridor buses every 4s (or 12s when Data Saver Mode is active in Settings)
  useEffect(() => {
    let active = true;
    const intervalMs = getLiveMapPollingIntervalMs(settings.dataSaverMode);
    const pollInterval = setInterval(async () => {
      try {
        const fetchedBuses = await getLiveBuses(activeRouteId);
        if (active) {
          setBuses(fetchedBuses);
        }
      } catch {
        // keep current markers on transient poll error
      }
    }, intervalMs);
    return () => {
      active = false;
      clearInterval(pollInterval);
    };
  }, [activeRouteId, settings.dataSaverMode]);

  // Connect WebSocket / live corridor stream for the selected route
  useEffect(() => {
    const cleanup = createCorridorWebSocket(
      activeRouteId,
      (updatedBuses) => setBuses(updatedBuses),
      (status) => setWsStatus(status)
    );
    return cleanup;
  }, [activeRouteId]);

  const activeRoute =
    routes.find((r) => r.id === activeRouteId) || routes[0] || INITIAL_ROUTES[0];

  // Evaluate automatic operational telemetry alerts (dead dwell > 5 min outside stops, unauthorized deviations > 200m, overspeed > 80 km/h)
  useEffect(() => {
    const allStops = routes.flatMap((r) => r.stops);
    const storeBuses = getLiveBusesForStops(allStops);
    const fleetToMonitor = storeBuses.length > 0 ? storeBuses : buses;
    const { alerts: detected, nextTracker } = detectOperationalTelemetryAlerts(
      fleetToMonitor,
      allStops,
      dwellTrackerRef.current,
      Date.now(),
      routes
    );
    dwellTrackerRef.current = nextTracker;
    setOperationalAlerts(detected);
  }, [buses, routes, getLiveBusesForStops]);

  if (activeScreen === 'login') {
    return (
      <>
        <LoginScreen
          onLoginSuccess={(loggedInUser) => {
            setActiveScreen(defaultScreenForRole(loggedInUser.role));
          }}
          onEnterGuest={() => {
            setActiveScreen('map');
          }}
        />
        {settings.chatbotEnabled && (
          <ChatBotWidget
            isOpen={chatbotOpen}
            onToggle={setChatbotOpen}
            activeRoute={activeRoute}
            buses={buses}
            alerts={alerts}
            onRequireLogin={() => setActiveScreen('login')}
          />
        )}
      </>
    );
  }

  const handleReserveSeat = (dispatchId: string, returnTo: AppScreen = 'map') => {
    setSelectedDispatchId(dispatchId);
    setSeatReturnScreen(returnTo);
    setActiveScreen('seats');
  };

  const handleTicketPurchased = (ticket: DigitalTicket) => {
    setHighlightedTicketId(ticket.id);
    setTicketPurchasedBanner('✓ Tu tiquete QR ya está activo en tu lista');
    refreshCorridorsAndBuses();
    setActiveScreen('tickets');
  };

  const handleTrackBusLive = (dispatchId: string) => {
    setFocusedBusId(dispatchId);
    setActiveScreen('map');
  };

  return (
    <>
      <AppShell
        activeScreen={activeScreen}
        onNavigate={(screen) => {
          if (screen === 'seats') {
            setSeatReturnScreen(user?.role === 'despachador' ? 'dispatcher' : 'map');
            if (!selectedDispatchId) {
              const firstDispatchId =
                despachosActivos[0]?.dispatch_id || buses[0]?.dispatch_id || '';
              if (firstDispatchId) {
                setSelectedDispatchId(firstDispatchId);
              }
            }
          }
          setActiveScreen(screen);
        }}
        onOpenProfile={() => setProfileOpen(true)}
        wsStatus={wsStatus}
      >
        {activeScreen === 'map' && (
          <CorridorMapScreen
            routes={routes}
            activeRoute={activeRoute}
            onSelectRoute={setActiveRouteId}
            buses={buses.length > 0 ? buses : getLiveBusesForStops(activeRoute.stops)}
            wsStatus={wsStatus}
            focusedBusId={focusedBusId}
            onReserveSeat={(dispatchId) => handleReserveSeat(dispatchId, 'map')}
            onTicketPurchased={handleTicketPurchased}
            onRefreshBuses={refreshCorridorsAndBuses}
          />
        )}

        {activeScreen === 'seats' && (
          <SeatSelectionScreen
            dispatchId={selectedDispatchId}
            stops={activeRoute.stops}
            activeRoute={activeRoute}
            liveBuses={buses}
            onBack={() => setActiveScreen(seatReturnScreen)}
            onGoToDispatcher={() => setActiveScreen('dispatcher')}
            onTicketPurchased={
              user?.role === 'despachador' || user?.role === 'admin'
                ? (ticket) => {
                    setHighlightedTicketId(ticket.id);
                    refreshCorridorsAndBuses();
                  }
                : handleTicketPurchased
            }
            onRequireLogin={() => setActiveScreen('login')}
          />
        )}

        {activeScreen === 'tickets' &&
          (user?.role === 'admin' ? (
            <AdminTicketsScreen />
          ) : (
            <DigitalTicketScreen
              highlightedTicketId={highlightedTicketId}
              purchaseBannerMessage={ticketPurchasedBanner}
              onDismissPurchaseBanner={() => setTicketPurchasedBanner(null)}
              activeRoute={activeRoute}
              liveBuses={buses}
              onTrackBusLive={handleTrackBusLive}
              onGoToMap={() => setActiveScreen('map')}
              onTicketCancelled={refreshCorridorsAndBuses}
              onTicketPurchased={(ticket) => {
                setHighlightedTicketId(ticket.id);
                setTicketPurchasedBanner('✓ Tu tiquete QR ya está activo en tu lista');
                refreshCorridorsAndBuses();
              }}
            />
          ))}

        {activeScreen === 'alerts' && (
          <RoadAlertsScreen
            activeRoute={activeRoute}
            onRequireLogin={() => setActiveScreen('login')}
          />
        )}

        {activeScreen === 'driver' && (
          <DriverConsoleScreen
            activeRoute={activeRoute}
            buses={buses}
            onBusUpdated={refreshCorridorsAndBuses}
            onQuickAlert={() => setActiveScreen('alerts')}
          />
        )}

        {activeScreen === 'dispatcher' && (
          <DispatcherScreen
            routes={routes}
            activeRoute={activeRoute}
            buses={buses}
            operationalAlerts={settings.autoTelemetryAlertsEnabled ? operationalAlerts : []}
            onDispatchCreated={refreshCorridorsAndBuses}
            onOpenTicketSale={(dispatchId) => handleReserveSeat(dispatchId, 'dispatcher')}
            onOpenBayCongestionAlert={() => setActiveScreen('alerts')}
          />
        )}

        {activeScreen === 'analytics' && (
          <AdminAnalyticsScreen
            operationalAlerts={settings.autoTelemetryAlertsEnabled ? operationalAlerts : []}
          />
        )}

        {activeScreen === 'users' && <AdminUsersScreen />}

        {activeScreen === 'admin' && (
          <AdminPanelScreen
            routes={routes}
            operationalAlerts={settings.autoTelemetryAlertsEnabled ? operationalAlerts : []}
            onDataChanged={refreshCorridorsAndBuses}
          />
        )}

        {activeScreen === 'settings' && (
          <SettingsScreen onOpenChatbot={() => setChatbotOpen(true)} />
        )}
      </AppShell>

      <ProfileModal
        isOpen={profileOpen}
        onClose={() => setProfileOpen(false)}
        stops={activeRoute.stops}
        buses={buses}
        onGoToLogin={() => setActiveScreen('login')}
        onOpenSettings={() => setActiveScreen('settings')}
      />

      {settings.chatbotEnabled && (
        <ChatBotWidget
          isOpen={chatbotOpen}
          onToggle={setChatbotOpen}
          activeRoute={activeRoute}
          buses={buses}
          alerts={alerts}
          placement="corner"
          onRequireLogin={() => setActiveScreen('login')}
          onTicketRescheduled={(updatedTicket) => {
            setHighlightedTicketId(updatedTicket.id);
            refreshCorridorsAndBuses();
          }}
          onOpenTickets={(ticketId) => {
            setHighlightedTicketId(ticketId);
            setActiveScreen('tickets');
          }}
        />
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SettingsProvider>
        <LanguageProvider>
          <AuthProvider>
            <ViaColStoreProvider>
              <ViaColAppInner />
            </ViaColStoreProvider>
          </AuthProvider>
        </LanguageProvider>
      </SettingsProvider>
    </ErrorBoundary>
  );
}
