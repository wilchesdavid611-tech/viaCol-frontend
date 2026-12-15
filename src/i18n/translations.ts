export type Language = 'es' | 'en';

export interface Translations {
  nav: {
    map: string;
    tickets: string;
    alerts: string;
    driver: string;
    dispatcher: string;
    admin: string;
    analytics: string;
    users: string;
    settings: string;
    control: string;
    corridorActive: string;
    signIn: string;
    guestNoSession: string;
    seatSale: string;
    issuedTickets: string;
  };
  roles: {
    invitado: string;
    pasajero_registrado: string;
    conductor: string;
    despachador: string;
    admin: string;
  };
  settings: {
    title: string;
    subtitle: string;
    appearanceTitle: string;
    appearanceDesc: string;
    themeLabel: string;
    themeLight: string;
    themeDark: string;
    themeSystem: string;
    languageTitle: string;
    languageDesc: string;
    spanish: string;
    english: string;
    accessibilityTitle: string;
    textSizeLabel: string;
    textNormal: string;
    textLarge: string;
    speedUnitLabel: string;
    reducedMotionLabel: string;
    reducedMotionDesc: string;
    notificationsTitle: string;
    pushAlertsLabel: string;
    pushAlertsDesc: string;
    soundAlertsLabel: string;
    soundAlertsDesc: string;
    chatbotTitle: string;
    chatbotDesc: string;
    chatbotVisibleLabel: string;
    chatbotSuggestionsLabel: string;
    chatbotStyleLabel: string;
    chatbotConcise: string;
    chatbotDetailed: string;
    openChatbotNow: string;
    serverTitle: string;
    serverDesc: string;
    saveServer: string;
    saved: string;
    resetDefaults: string;
  };
  profile: {
    title: string;
    verifiedRoleTitle: string;
    verifiedRoleDesc: string;
    selectTargetRole: string;
    verifyAndSwitch: string;
    verifying: string;
    cancelSwitch: string;
    showTestHints: string;
    hideTestHints: string;
    signOut: string;
    signInOrRegister: string;
  };
  map: {
    mapView: string;
    accessibleList: string;
    upcomingDispatches: string;
    realtimeUpdated: string;
    reserveSeat: string;
    viewSeats: string;
    fullCapacity: string;
    noSeatsAvailable: string;
    nextService: string;
    boardingNote: string;
    freeSeats: string;
    corridorStops: string;
    activeBuses: string;
  };
  driver: {
    title: string;
    transmitting: string;
    standby: string;
    speed: string;
    heading: string;
    routeAxis: string;
    stopTimelineTitle: string;
    nextStop: string;
    markStopArrival: string;
    qrValidatorTitle: string;
    qrValidatorPlaceholder: string;
    validateBoarding: string;
    checklistTitle: string;
    occupancy: string;
    seatsLabel: string;
    availableCapacity: string;
    fullCapacityActive: string;
    startTrip: string;
    roadAlert: string;
    finalize: string;
    closeTrip: string;
    sendGpsNow: string;
    offlineQueue: string;
    capturePoint: string;
    syncBatch: string;
    doorStatus: string;
    doorOpen: string;
    doorClosed: string;
    fuelLevel: string;
    engineTemp: string;
  };
  chatbot: {
    title: string;
    subtitle: string;
    openLabel: string;
    closeLabel: string;
    placeholder: string;
    send: string;
    thinking: string;
    clearChat: string;
    welcome: string;
    quickPromptsTitle: string;
  };
  common: {
    back: string;
    refresh: string;
    available: string;
    onRoute: string;
  };
}

export const TRANSLATIONS: Record<Language, Translations> = {
  es: {
    nav: {
      map: 'Mapa en Vivo',
      tickets: 'Mis Tiquetes',
      alerts: 'Alertas Viales',
      driver: 'Cabina Conductor',
      dispatcher: 'Despacho Rutas',
      admin: 'Flota y Rutas',
      analytics: 'Analítica y KPIs',
      users: 'Usuarios y Permisos',
      settings: 'Configuración',
      control: 'Control',
      corridorActive: 'Corredor activo',
      signIn: 'Iniciar Sesión',
      guestNoSession: 'Sin sesión',
      seatSale: 'Venta Taquilla',
      issuedTickets: 'Tiquetes Emitidos',
    },
    roles: {
      invitado: 'Invitado',
      pasajero_registrado: 'Pasajero',
      conductor: 'Conductor',
      despachador: 'Despachador',
      admin: 'Administrador',
    },
    settings: {
      title: 'Configuración',
      subtitle: 'Idioma, tema visual, accesibilidad, asistente IA y preferencias de ViaCol',
      appearanceTitle: 'Apariencia y Tema',
      appearanceDesc: 'Alterna entre modo claro operativo y modo oscuro para menor fatiga visual.',
      themeLabel: 'Modo de color',
      themeLight: 'Claro',
      themeDark: 'Oscuro',
      themeSystem: 'Sistema',
      languageTitle: 'Idioma de la Interfaz',
      languageDesc: 'Cambia inmediatamente los textos de navegación, mapas, cabina y asistente.',
      spanish: 'Español (Colombia)',
      english: 'English (US)',
      accessibilityTitle: 'Accesibilidad y Unidades',
      textSizeLabel: 'Tamaño de texto',
      textNormal: 'Estándar',
      textLarge: 'Grande (+12%)',
      speedUnitLabel: 'Unidad de velocidad',
      reducedMotionLabel: 'Reducir animaciones',
      reducedMotionDesc: 'Minimiza transiciones visuales en pantallas y paneles.',
      notificationsTitle: 'Alertas y Notificaciones',
      pushAlertsLabel: 'Alertas de llegada y tráfico',
      pushAlertsDesc: 'Avisar cuando un bus en tu ruta esté a menos de 5 min o haya desvíos.',
      soundAlertsLabel: 'Sonido de aviso operativo',
      soundAlertsDesc: 'Emitir alerta auditiva en reportes críticos de vía.',
      chatbotTitle: 'Asistente Chatbot ViaCol',
      chatbotDesc: 'Configura el comportamiento del asistente virtual de movilidad.',
      chatbotVisibleLabel: 'Mostrar botón flotante del Chatbot',
      chatbotSuggestionsLabel: 'Mostrar opciones rápidas sugeridas',
      chatbotStyleLabel: 'Estilo de respuesta',
      chatbotConcise: 'Breve y directo',
      chatbotDetailed: 'Detallado',
      openChatbotNow: 'Abrir Chatbot Ahora',
      serverTitle: 'Conexión Backend FastAPI',
      serverDesc: 'Configura la dirección local o remota de la API ViaCol.',
      saveServer: 'Aplicar',
      saved: 'Guardado',
      resetDefaults: 'Restablecer valores predeterminados',
    },
    profile: {
      title: 'Perfil y Cambio Seguro de Rol',
      verifiedRoleTitle: 'Cambio de Rol con Validación',
      verifiedRoleDesc:
        'Por seguridad operativa, cambiar de perfil exige credenciales y parámetros específicos del rol.',
      selectTargetRole: 'Selecciona el rol al que deseas cambiar',
      verifyAndSwitch: 'Validar y Cambiar Rol',
      verifying: 'Validando parámetros...',
      cancelSwitch: 'Cancelar',
      showTestHints: 'Ver parámetros de prueba',
      hideTestHints: 'Ocultar parámetros de prueba',
      signOut: 'Cerrar Sesión',
      signInOrRegister: 'Iniciar Sesión o Registrarse',
    },
    map: {
      mapView: 'Vista Mapa',
      accessibleList: 'Vista Lista',
      upcomingDispatches: 'Próximos Despachos',
      realtimeUpdated: 'Actualizado en tiempo real',
      reserveSeat: 'Reservar Silla',
      viewSeats: 'Ver Asientos',
      fullCapacity: 'Cupo Lleno',
      noSeatsAvailable: 'Sin sillas reservables para esta parada',
      nextService: 'Siguiente',
      boardingNote:
        'Abordaje garantizado con código QR digital mostrando tu reserva al conductor antes de subir en cualquier paradero autorizado.',
      freeSeats: 'libres',
      corridorStops: 'Paraderos del Corredor',
      activeBuses: 'Buses Activos en Vía',
    },
    driver: {
      title: 'Cabina Conductor',
      transmitting: 'Transmitiendo en Ruta',
      standby: 'Cabina en Espera',
      speed: 'Velocidad',
      heading: 'Rumbo',
      routeAxis: 'Eje de Ruta',
      stopTimelineTitle: 'Secuencia de Paraderos y Checkpoints',
      nextStop: 'Próximo Paradero',
      markStopArrival: 'Registrar Paso por Paradero',
      qrValidatorTitle: 'Validador de Abordaje QR',
      qrValidatorPlaceholder: 'Código tiquete (ej. VC-894201)',
      validateBoarding: 'Validar Abordaje',
      checklistTitle: 'Inspección Pre-Operacional y Telemetría de Cabina',
      occupancy: 'Ocupación a Bordo',
      seatsLabel: 'Sillas',
      availableCapacity: 'CUPO DISPONIBLE',
      fullCapacityActive: 'CUPO LLENO ACTIVADO',
      startTrip: 'INICIAR RECORRIDO',
      roadAlert: 'ALERTA VIAL',
      finalize: 'FINALIZAR',
      closeTrip: 'Cerrar Recorrido',
      sendGpsNow: 'Enviar Coordenada GPS Ahora',
      offlineQueue: 'Cola Offline Store-and-Forward',
      capturePoint: 'Capturar Punto',
      syncBatch: 'Sincronizar Lote',
      doorStatus: 'Puertas',
      doorOpen: 'Abiertas (Abordaje)',
      doorClosed: 'Cerradas (En marcha)',
      fuelLevel: 'Combustible',
      engineTemp: 'Motor',
    },
    chatbot: {
      title: 'Asistente ViaCol',
      subtitle: 'Consultas de rutas, ETA, tarifas y soporte en vivo',
      openLabel: 'Abrir asistente virtual ViaCol',
      closeLabel: 'Cerrar asistente',
      placeholder: 'Escribe tu pregunta sobre buses, tarifas o tráfico...',
      send: 'Enviar',
      thinking: 'Consultando corredor...',
      clearChat: 'Limpiar',
      welcome:
        '¡Hola! Soy el asistente virtual de ViaCol. Puedo ayudarte con horarios y ETA del corredor Facatativá–Bogotá Calle 13, tarifas, compra de sillas con QR, alertas viales o procedimientos de operación.',
      quickPromptsTitle: 'Opciones rápidas',
    },
    common: {
      back: 'Volver',
      refresh: 'Actualizar',
      available: 'Disponible',
      onRoute: 'En Ruta',
    },
  },
  en: {
    nav: {
      map: 'Live Map',
      tickets: 'My Tickets',
      alerts: 'Road Alerts',
      driver: 'Driver Cabin',
      dispatcher: 'Route Dispatch',
      admin: 'Fleet & Routes',
      analytics: 'Analytics & KPIs',
      users: 'Users & Roles',
      settings: 'Settings',
      control: 'Account',
      corridorActive: 'Active corridor',
      signIn: 'Sign In',
      guestNoSession: 'Guest mode',
      seatSale: 'Booth Ticket Sale',
      issuedTickets: 'Issued Tickets',
    },
    roles: {
      invitado: 'Guest',
      pasajero_registrado: 'Passenger',
      conductor: 'Driver',
      despachador: 'Dispatcher',
      admin: 'Administrator',
    },
    settings: {
      title: 'Settings',
      subtitle: 'Language, light/dark theme, accessibility, AI chatbot and ViaCol preferences',
      appearanceTitle: 'Appearance & Theme',
      appearanceDesc: 'Switch between operational light mode and high-contrast dark mode.',
      themeLabel: 'Color theme',
      themeLight: 'Light',
      themeDark: 'Dark',
      themeSystem: 'System',
      languageTitle: 'Interface Language',
      languageDesc: 'Instantly switch navigation, map controls, driver cabin, and assistant copy.',
      spanish: 'Español (Colombia)',
      english: 'English (US)',
      accessibilityTitle: 'Accessibility & Units',
      textSizeLabel: 'Text size',
      textNormal: 'Standard',
      textLarge: 'Large (+12%)',
      speedUnitLabel: 'Speed unit',
      reducedMotionLabel: 'Reduce motion',
      reducedMotionDesc: 'Minimize visual animations across screens and drawers.',
      notificationsTitle: 'Alerts & Notifications',
      pushAlertsLabel: 'Arrival & traffic alerts',
      pushAlertsDesc: 'Notify when a bus on your route is under 5 min away or diverted.',
      soundAlertsLabel: 'Operational alert sound',
      soundAlertsDesc: 'Play an audio chime for critical road incidents.',
      chatbotTitle: 'ViaCol Chatbot Assistant',
      chatbotDesc: 'Configure virtual mobility assistant visibility and response style.',
      chatbotVisibleLabel: 'Show floating Chatbot button',
      chatbotSuggestionsLabel: 'Show quick prompt options',
      chatbotStyleLabel: 'Response style',
      chatbotConcise: 'Concise & direct',
      chatbotDetailed: 'Detailed',
      openChatbotNow: 'Open Chatbot Now',
      serverTitle: 'FastAPI Backend Connection',
      serverDesc: 'Configure your local or remote ViaCol backend API address.',
      saveServer: 'Apply',
      saved: 'Saved',
      resetDefaults: 'Reset to default settings',
    },
    profile: {
      title: 'Profile & Verified Role Switch',
      verifiedRoleTitle: 'Authenticated Role Switch',
      verifiedRoleDesc:
        'For operational security, switching roles requires credentials and role-specific parameters.',
      selectTargetRole: 'Select target operational role',
      verifyAndSwitch: 'Verify & Switch Role',
      verifying: 'Verifying parameters...',
      cancelSwitch: 'Cancel',
      showTestHints: 'Show test parameters',
      hideTestHints: 'Hide test parameters',
      signOut: 'Sign Out',
      signInOrRegister: 'Sign In or Register',
    },
    map: {
      mapView: 'Map View',
      accessibleList: 'List View',
      upcomingDispatches: 'Upcoming Dispatches',
      realtimeUpdated: 'Updated in real time',
      reserveSeat: 'Reserve Seat',
      viewSeats: 'View Seats',
      fullCapacity: 'Full Capacity',
      noSeatsAvailable: 'No reservable seats for this stop',
      nextService: 'Next',
      boardingNote:
        'Guaranteed boarding with your digital QR ticket shown to the driver before boarding at any authorized stop.',
      freeSeats: 'open',
      corridorStops: 'Corridor Stops',
      activeBuses: 'Active Buses on Road',
    },
    driver: {
      title: 'Driver Cabin',
      transmitting: 'Live Route Broadcast',
      standby: 'Cabin Standby',
      speed: 'Speed',
      heading: 'Heading',
      routeAxis: 'Route Axis',
      stopTimelineTitle: 'Stop Sequence & Checkpoints',
      nextStop: 'Next Stop',
      markStopArrival: 'Log Stop Arrival',
      qrValidatorTitle: 'QR Boarding Validator',
      qrValidatorPlaceholder: 'Ticket code (e.g. VC-894201)',
      validateBoarding: 'Validate Boarding',
      checklistTitle: 'Pre-Trip Inspection & Cabin Telemetry',
      occupancy: 'On-Board Occupancy',
      seatsLabel: 'Seats',
      availableCapacity: 'SEATS AVAILABLE',
      fullCapacityActive: 'FULL CAPACITY ACTIVE',
      startTrip: 'START TRIP',
      roadAlert: 'ROAD ALERT',
      finalize: 'FINALIZE',
      closeTrip: 'Close Shift',
      sendGpsNow: 'Send GPS Coordinate Now',
      offlineQueue: 'Offline Store-and-Forward Queue',
      capturePoint: 'Capture Point',
      syncBatch: 'Sync Batch',
      doorStatus: 'Doors',
      doorOpen: 'Open (Boarding)',
      doorClosed: 'Closed (In Motion)',
      fuelLevel: 'Fuel',
      engineTemp: 'Engine',
    },
    chatbot: {
      title: 'ViaCol Assistant',
      subtitle: 'Live routes, ETAs, fares & transit guidance',
      openLabel: 'Open ViaCol virtual assistant',
      closeLabel: 'Close assistant',
      placeholder: 'Ask about buses, fares, QR tickets, or traffic...',
      send: 'Send',
      thinking: 'Checking corridor data...',
      clearChat: 'Clear',
      welcome:
        'Hello! I am the ViaCol virtual assistant. Ask me about live ETAs on the Facatativá–Bogotá Calle 13 corridor, ticket fares, QR seat reservations, road alerts, or operational rules.',
      quickPromptsTitle: 'Quick options',
    },
    common: {
      back: 'Back',
      refresh: 'Refresh',
      available: 'Available',
      onRoute: 'On Route',
    },
  },
};
