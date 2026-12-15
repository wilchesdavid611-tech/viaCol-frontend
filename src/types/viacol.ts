export type UserRole =
  | 'pasajero_registrado'
  | 'conductor'
  | 'despachador'
  | 'admin'
  | 'invitado';

export type AppScreen =
  | 'login'
  | 'map'
  | 'seats'
  | 'tickets'
  | 'alerts'
  | 'driver'
  | 'dispatcher'
  | 'admin'
  | 'analytics'
  | 'users'
  | 'settings';

export interface UserProfile {
  id: string;
  username: string;
  full_name: string;
  email?: string;
  role: UserRole;
  document_id?: string;
  phone?: string;
  license_info?: string;
  assigned_vehicle?: string;
  station_name?: string;
  favorite_stops: string[];
  push_alerts_enabled: boolean;
}

export interface AuthResponse {
  access_token: string;
  refresh_token?: string;
  token_type: string;
  user: UserProfile;
}

export interface BackendHealthStatus {
  status: 'checking' | 'connected' | 'disconnected';
  label: string;
  detail?: string;
  baseUrl: string;
  checkedAt?: string;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export type StopBoardingPolicy = 'subida_y_bajada' | 'solo_subida' | 'solo_bajada';

export interface CorridorStop {
  id: string;
  code: string;
  name: string;
  municipality: string;
  direction_label: string;
  flow_status: 'Flujo Normal' | 'Tráfico Moderado' | 'Congestión Alta';
  lat: number;
  lng: number;
  order: number;
  km_from_start: number;
  eta_offset_min?: number;
  boarding_policy?: StopBoardingPolicy;
}

export interface BusStopDwellEvent {
  id: string;
  stop_id?: string;
  stop_name: string;
  municipality: string;
  arrival_time: string;
  dwell_minutes: number;
  lat: number;
  lng: number;
  passengers_boarded: number;
  passengers_alighted: number;
  note?: string;
}

export interface VehiclePreopChecklist {
  frenos: boolean;
  luces: boolean;
  llantas: boolean;
  niveles: boolean;
  aseo: boolean;
  soat_vigente: boolean;
  tecnomecanica_vigente: boolean;
  approved_at?: string;
  inspector_name?: string;
}

export interface DriverDigitalWaybill {
  planilla_number: string;
  driver_name: string;
  driver_document: string;
  driver_license: string;
  driver_phone: string;
  plate: string;
  route_id: string;
  route_name: string;
  dispatch_time: string;
  validation_status: 'Validada' | 'Pendiente';
  preop_approved: boolean;
}

export interface PendingYardBus {
  id: string;
  vehicle_id: string;
  plate: string;
  internal_number: string;
  company: string;
  capacity: number;
  fare_cop: number;
  default_route_id: string;
  suggested_driver_name: string;
  suggested_driver_document: string;
  suggested_driver_license: string;
  suggested_driver_phone: string;
  suggested_departure_time: string;
  queue_position: number;
  yard_bay: string;
}

export interface ShiftScheduleConfig {
  shift_start: string; // HH:MM e.g. '05:00'
  shift_end: string; // HH:MM e.g. '22:00'
  interval_minutes: number; // e.g. 8
  corridor_mode: 'intercalado' | 'calle_13' | 'calle_80';
}

export interface InterleavedScheduleSlot {
  slot_number: number;
  departure_time: string;
  estimated_arrival_time: string;
  route_id: string;
  route_code: string;
  route_name: string;
  company: string;
  route_color: string;
  service_pattern: 'Directo' | 'Con Paradas' | 'Variante';
  assigned_plate?: string;
  status: 'despachado' | 'en_cola' | 'programado';
}

export interface PassengerBoardingEvent {
  id: string;
  event_type: 'subida' | 'bajada';
  dispatch_id: string;
  plate: string;
  company: string;
  route_name: string;
  seat_number: number;
  seat_numbers?: number[];
  stop_name: string;
  municipality: string;
  timestamp: string;
  time_label: string;
  passenger_name: string;
  ticket_code?: string;
  validation_method: 'Escaneo QR' | 'Control Abordaje' | 'Descenso en Parada';
}

export interface MapRouteOverlay {
  id: string;
  route_id: string;
  label: string;
  company: string;
  color: string;
  polyline: LatLng[];
  is_alternate?: boolean;
  is_selected?: boolean;
  is_dimmed?: boolean;
}

export interface MasterRoute {
  id: string;
  code: string;
  name: string;
  origin: string;
  destination: string;
  base_fare_cop: number;
  distance_km: number;
  estimated_duration_min: number;
  corridor_avg_speed_kmh: number;
  status_summary: string;
  delay_summary_min: number;
  fleet_company?: string;
  route_color?: string;
  service_pattern?: 'Directo' | 'Con Paradas' | 'Variante';
  alternate_corridor_note?: string;
  polyline: LatLng[];
  stops: CorridorStop[];
}

export interface LiveBus {
  dispatch_id: string;
  route_id: string;
  vehicle_id: string;
  plate: string;
  internal_number: string;
  company: string;
  service_type: string;
  line_name: string;
  driver_name: string;
  lat: number;
  lng: number;
  heading: number;
  speed_kmh: number;
  total_seats: number;
  available_seats: number;
  fare_cop: number;
  is_full: boolean;
  is_deviated: boolean;
  deviation_meters: number;
  signal_attenuated: boolean;
  last_report_seconds_ago: number;
  delay_warning: boolean;
  stationary_seconds: number;
  status_label: string;
  departure_time: string;
  actual_departure_time?: string;
  estimated_arrival_time: string;
  actual_arrival_time?: string;
  route_color?: string;
  is_alternate_route?: boolean;
  alternate_route_label?: string;
  stop_events?: BusStopDwellEvent[];
  next_stop_id: string;
  next_stop_name: string;
  route_progress: number; // 0..1 along polyline
}

export interface StopEtaBus {
  dispatch_id: string;
  plate: string;
  internal_number: string;
  company: string;
  service_type: string;
  eta_minutes: number;
  available_seats: number;
  total_seats: number;
  fare_cop: number;
  is_full: boolean;
  delay_warning: boolean;
  delay_reason?: string;
  signal_attenuated: boolean;
  last_report_minutes?: number;
  status_label: string;
  next_service_minutes?: number;
}

export interface StopEtaResponse {
  route_id: string;
  stop_id: string;
  stop_name: string;
  updated_at: string;
  buses: StopEtaBus[];
}

export type SeatPosition = 'ventana_a' | 'pasillo_b' | 'pasillo_c' | 'ventana_d';

export type SeatStatus = 'disponible' | 'bloqueado' | 'ocupada';

export interface BusSeat {
  seat_number: number;
  code: string;
  row: number;
  position: SeatPosition;
  position_label: string;
  status: SeatStatus;
  price_cop?: number;
  locked_until?: string;
}

export interface SeatLockResponse {
  dispatch_id: string;
  seat_number: number;
  status: 'bloqueado';
  expires_at: string;
  ttl_seconds: number;
}

export interface TicketBoardingResult {
  valid: boolean;
  ticket_code: string;
  message: string;
  passenger_name?: string;
  seat_number?: number;
  status?: string;
}

export interface SeatMapResponse {
  dispatch_id: string;
  plate: string;
  internal_number: string;
  company: string;
  line_name: string;
  origin: string;
  destination: string;
  departure_time: string;
  arrival_time: string;
  fare_cop: number;
  total_seats: number;
  available_seats: number;
  is_full: boolean;
  seats: BusSeat[];
}

export type PaymentMethodCode =
  | 'nequi'
  | 'daviplata'
  | 'pse'
  | 'tarjeta_credito'
  | 'efectivo_taquilla';

export interface PaymentMethod {
  code: PaymentMethodCode;
  name: string;
  subtitle: string;
  badge?: string;
  requires_phone: boolean;
  requires_card: boolean;
  input_label: string;
  input_placeholder: string;
}

export interface TicketPurchaseRequest {
  dispatch_id: string;
  seat_number: number;
  seat_numbers?: number[];
  passenger_name: string;
  passenger_document: string;
  payment_method: PaymentMethodCode;
  payment_account: string;
  origin_stop: string;
  destination_stop: string;
  origin_stop_id?: string;
  destination_stop_id?: string;
  fare_cop?: number;
}

export interface DigitalTicket {
  id: string;
  ticket_code: string;
  dispatch_id: string;
  route_id?: string;
  corridor_name?: string;
  departure_time?: string;
  status: 'activo' | 'usado' | 'cancelado';
  issued_at: string;
  travel_date_label: string;
  origin: string;
  origin_terminal: string;
  destination: string;
  destination_terminal: string;
  duration_label: string;
  seat_number: number;
  seat_numbers?: number[];
  seat_position_label: string;
  plate: string;
  internal_number: string;
  company: string;
  passenger_name: string;
  passenger_document: string;
  fare_cop: number;
  payment_method: PaymentMethodCode;
  payment_method_label: string;
  payment_reference: string;
  qr_payload: string;
  rescheduled?: boolean;
  rescheduled_count?: number;
  rescheduled_from_plate?: string;
  rescheduled_from_seat?: number;
  rescheduled_from_time?: string;
  rescheduled_at?: string;
  transferred_from_plate?: string;
  transfer_notice?: string;
  transferred_at?: string;
}

export interface MechanicalTransferRecord {
  id: string;
  source_dispatch_id: string;
  source_plate: string;
  target_dispatch_id: string;
  target_plate: string;
  company: string;
  route_name: string;
  reason: string;
  passengers_transferred: number;
  tickets_transferred: number;
  transferred_at: string;
  time_label: string;
}

export interface WaybillSettlement {
  dispatch_id: string;
  planilla_number: string;
  plate: string;
  company: string;
  driver_name: string;
  route_name: string;
  digital_qr_tickets_count: number;
  digital_qr_seats_count: number;
  digital_qr_total_cop: number;
  cash_en_via_passengers_count: number;
  cash_en_via_total_cop: number;
  net_total_cop: number;
  unit_fare_cop: number;
}

export interface FleetSettlementCompanyRow {
  company: string;
  units_count: number;
  digital_qr_total_cop: number;
  cash_en_via_total_cop: number;
  net_total_cop: number;
  total_passengers: number;
}

export interface FleetSettlementSummary {
  by_waybill: WaybillSettlement[];
  by_company: FleetSettlementCompanyRow[];
  total_digital_qr_cop: number;
  total_cash_en_via_cop: number;
  total_net_cop: number;
}

export interface OfflineValidationQueueItem {
  id: string;
  kind: 'qr_boarding' | 'boarding' | 'alighting';
  dispatch_id: string;
  plate: string;
  ticket_code?: string;
  seat_number: number;
  seat_numbers?: number[];
  stop_name: string;
  municipality: string;
  passenger_name: string;
  validation_method: 'Escaneo QR' | 'Control Abordaje' | 'Descenso en Parada';
  queued_at: string;
  time_label: string;
}

export interface PassengerStopEtaStatus {
  stop_id: string;
  stop_name: string;
  municipality: string;
  bus_dispatch_id: string;
  plate: string;
  company: string;
  route_name: string;
  eta_minutes: number;
  stops_away: number;
  distance_km: number;
  is_two_stops_or_closer: boolean;
}

export interface RescheduleTicketRequest {
  nuevo_dispatch_id: string;
  nuevo_seat_number: number;
}

export type AlertType =
  | 'accidente'
  | 'obra'
  | 'bloqueo'
  | 'desvio'
  | 'mecanica'
  | 'trafico_pesado';

export type AlertSeverity = 'alta' | 'media' | 'baja';

export interface RoadAlert {
  id: string;
  route_id: string;
  type: AlertType;
  severity: AlertSeverity;
  severity_label: string;
  badge_label: string;
  title: string;
  description: string;
  location_label: string;
  impact_summary: string;
  delay_minutes: number;
  lat: number;
  lng: number;
  author_username: string;
  created_at: string;
  minutes_ago: number;
  rating_stars: number;
  votes_count: number;
  confirmations: number;
  user_confirmed?: boolean;
  resolved?: boolean;
}

export interface CreateAlertRequest {
  route_id: string;
  type: AlertType;
  alert_type?: string;
  description: string;
  location_label: string;
  lat: number;
  lng: number;
  rating_stars: number;
}

export interface TelemetryPoint {
  dispatch_id: string;
  lat: number;
  lng: number;
  speed_kmh: number;
  heading: number;
  timestamp: string;
  accuracy_m: number;
}

export interface TripSummary {
  dispatch_id: string;
  plate: string;
  route_name: string;
  started_at: string;
  finished_at: string;
  duration_minutes: number;
  distance_km: number;
  passengers_boarded: number;
  tickets_sold_web: number;
  total_revenue_cop: number;
  average_speed_kmh: number;
  gps_points_synced: number;
}

export interface DispatchRecord {
  id: string;
  dispatch_id?: string;
  dispatch_code: string;
  route_id: string;
  vehicle_id: string;
  plate: string;
  vehicle_plate?: string;
  internal_number: string;
  company?: string;
  line_name?: string;
  driver_id: string;
  driver_name: string;
  departure_time: string;
  modality: 'inmediata' | 'programada';
  scheduled_time?: string;
  status: 'activo' | 'en_ruta' | 'en_transito' | 'programado' | 'finalizado';
  location_status: string;
  minutes_since_last: number;
  seconds_since_last: number;
  headway_warning: boolean;
  created_at: string;
  available_seats?: number;
  total_seats?: number;
  is_full?: boolean;
  fare_cop?: number;
  lat?: number;
  lng?: number;
  speed_kmh?: number;
}

export interface FrequencyResponse {
  route_id: string;
  last_dispatch_seconds_ago: number;
  headway_warning: boolean;
  recommended_wait_seconds: number;
  active_buses_count: number;
  avg_corridor_speed_kmh: number;
  dispatches: DispatchRecord[];
}

export interface Vehicle {
  id: string;
  plate: string;
  internal_number: string;
  capacity: number;
  company: string;
  line_name: string;
  fare_cop: number;
  status: 'disponible' | 'en_ruta' | 'mantenimiento';
  assigned_driver?: string;
}

export interface DriverOption {
  id: string;
  username: string;
  full_name: string;
  license_label: string;
  available: boolean;
}

export interface CreateVehicleRequest {
  plate: string;
  internal_number: string;
  capacity: number;
  company: string;
  line_name: string;
  fare_cop: number;
}

export interface UpdateVehicleRequest {
  fare_cop?: number;
  status?: 'disponible' | 'en_ruta' | 'mantenimiento';
  capacity?: number;
  line_name?: string;
  company?: string;
}

export interface CreateRouteRequest {
  code: string;
  name: string;
  origin: string;
  destination: string;
  base_fare_cop: number;
  stops: Array<{
    name: string;
    municipality: string;
    lat: number;
    lng: number;
  }>;
}

export interface AdminMetricsResponse {
  ingresos_totales_cop: number;
  ingresos_por_metodo_pago: Record<string, number>;
  tiquetes_vendidos: number;
  tiquetes_abordados: number;
  tiquetes_cancelados: number;
  flota_total: number;
  flota_activa: number;
  despachos_en_ruta: number;
  despachos_finalizados: number;
  ocupacion_promedio_pct: number;
  alertas_viales_activas: number;
  calificacion_promedio_estrellas: number;
  total_calificaciones: number;
  updated_at?: string;
}

export interface AdminUserRecord {
  id: string;
  username: string;
  full_name: string;
  email: string;
  document_id: string;
  role: UserRole;
  is_active: boolean;
  created_at?: string;
}
