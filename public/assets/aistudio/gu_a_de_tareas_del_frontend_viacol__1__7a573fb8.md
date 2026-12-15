# Guía de Tareas del Frontend — Proyecto ViaCol

## 1. Resumen Rápido (Contexto para el Desarrollador o IA)
**ViaCol** es una plataforma web (React + Vite + Tailwind CSS) para transporte intermunicipal en Cundinamarca (corredor Facatativá – Madrid – Mosquera – Funza – Bogotá) que combina tres funciones principales:
1. **Estilo Moovit:** Mapa en vivo con buses, rutas y tiempo estimado de llegada (ETA).
2. **Estilo Waze:** Reporte de tráfico, accidentes, bloqueos y alertas de desvío.
3. **Estilo redBus:** Mapa interactivo de sillas del bus, compra de tiquetes con métodos de pago y pase digital con código QR.

**Estado actual:**
* **El Backend ya está construido** en FastAPI + Supabase y corre localmente en `http://127.0.0.1:8000` (documentación en `http://127.0.0.1:8000/docs`).
* **El Frontend actual** (`viacol-—-sabana-transit`) ya tiene un excelente diseño visual, pero **está desconectado**: usa datos falsos en `src/data/sabanaCorridor.ts`, un mapa dibujado en SVG y todavía le faltan algunas pantallas.

**Objetivo:** Conectar las pantallas actuales al Backend real y crear las vistas faltantes para los 4 roles de usuario.

---

## 2. Lista de Tareas por Hacer en el Frontend

### Tarea 1: Configurar conexión a la API y limpiar el proyecto
* Crear un archivo `.env` en el frontend con:
  ```env
  VITE_API_URL=http://127.0.0.1:8000
  VITE_WS_URL=ws://127.0.0.1:8000
  ```
* Crear un archivo central **`src/services/api.ts`** para hacer todas las peticiones `fetch` al backend enviando automáticamente el token JWT (`Authorization: Bearer <token>`).
* Reemplazar los datos quemados de `src/data/sabanaCorridor.ts` por los datos reales que devuelve el servidor (usando los IDs reales/UUIDs que manda el backend).
* **Limpieza:** Instalar `leaflet` (para el mapa real) y `qrcode.react` (para el QR real). Quitar librerías que no se usan en el frontend del `package.json` (`express`, `@google/genai`, `tsx`).

### Tarea 2: Pantalla de Login, Registro y Permisos por Rol
* Crear una vista de **Inicio de Sesión** y **Registro** conectada al backend.
* Guardar el usuario, su rol y el token en un estado global (`AuthContext` + `localStorage`).
* Mostrar pantallas y botones según el rol del usuario:
  * **Pasajero (`pasajero_registrado`):** Mapa, compra de sillas, mis tiquetes, alertas y paraderos favoritos.
  * **Conductor (`conductor`):** Acceso a la Consola del Conductor (`DriverConsoleScreen.tsx`).
  * **Despachador (`despachador`):** Acceso al Panel de Despachos.
  * **Administrador (`admin`):** Acceso al Panel de Empresa/Flota.

### Tarea 3: Mapa Real en Vivo (Estilo Moovit)
* En `CorridorMapScreen.tsx`, cambiar el mapa SVG estático por un mapa real ligero con **Leaflet (OpenStreetMap)** usando las coordenadas reales (`lat`, `lng`) de rutas, paraderos y buses.
* Conectar el **WebSocket** (`/ws/corredor/{route_id}`) para que los buses se muevan solos en vivo sin recargar la página (y con reconexión automática si falla el internet).
* Mostrar el ETA real de cada paradero al hacer clic en él.
* Mostrar alertas visuales cuando el backend indique:
  * Señal perdida por más de 45 segundos (`signal_attenuated: true`): mostrar etiqueta *"Último reporte hace X min"*.
  * Bus detenido por más de 3 minutos (`delay_warning: true`): mostrar aviso de retraso.

### Tarea 4: Selección de Sillas, Pagos y Código QR Real (Estilo redBus)
* En `SeatSelectionScreen.tsx`:
  * Cargar el mapa real de sillas libres y ocupadas desde el backend (`GET /tiquetes/bus/{dispatch_id}/asientos`).
  * Cargar los **5 métodos de pago** reales (`GET /tiquetes/metodos-pago`): Nequi, DaviPlata, PSE, Tarjeta de Crédito/Débito y Efectivo en Taquilla.
  * Agregar campos para escribir el **nombre del pasajero**, **número de cédula/documento** y **número de celular o tarjeta** antes de confirmar la compra.
* En `DigitalTicketScreen.tsx`:
  * Mostrar los datos del tiquete real devuelto por el backend y generar un código QR real con `qrcode.react` usando el campo `qr_payload`.
  * Conectar la pestaña de "Mis Tiquetes" a `GET /tiquetes/mis-tiquetes`.

### Tarea 5: Consola del Conductor con GPS Real y Modo Offline
* En `DriverConsoleScreen.tsx`:
  * Pedir permiso real de ubicación del dispositivo (`navigator.geolocation.watchPosition`) antes de dejar pulsar **"Iniciar Recorrido"**.
  * Conectar los botones reales de **Iniciar Recorrido**, **Cupo Lleno** y **Finalizar Recorrido** (mostrando el resumen del viaje al terminar).
  * Enviar la ubicación GPS cada 10 segundos al backend.
  * **Modo sin internet:** Si se pierde la señal, guardar hasta 100 ubicaciones en `localStorage` o `IndexedDB` y enviarlas todas juntas al recuperar conexión usando el endpoint `/conductor/telemetria/batch`.

### Tarea 6: Alertas Viales y Calificación del Viaje (Estilo Waze)
* Conectar la pestaña de alertas (`SecondaryTabs.tsx`) para listar y crear alertas reales (`accidente`, `obra`, `bloqueo`, `desvio`, `mecanica`, `trafico_pesado`).
* Agregar un pequeño formulario/modal para que el pasajero pueda calificar su viaje de 1 a 5 estrellas (`rating_stars`) al reportar novedades o finalizar un trayecto.

### Tarea 7: Crear las 2 Pantallas Faltantes (Despachador y Admin)
* **Panel del Despachador:**
  * Formulario para asignar un bus (placa), conductor y ruta a una nueva salida (`POST /despachos`).
  * Mostrar un aviso claro si el backend responde error `409` (significa que ese bus ya está en ruta y no ha cerrado turno).
  * Lista de salidas recientes y tiempo transcurrido desde el último despacho (`GET /despachos/frecuencias/{route_id}`).
* **Panel del Administrador:**
  * Formulario para registrar vehículos nuevos (placa, número interno, capacidad de sillas, empresa y precio del pasaje).
  * Formulario para crear nuevas rutas maestras.

---

## 3. Endpoints del Backend Disponibles para Conectar

Base URL local: `http://127.0.0.1:8000`

| Módulo | Método y Ruta | Para qué sirve |
| :--- | :--- | :--- |
| **Usuarios** | `POST /usuarios/login-json` | Iniciar sesión con JSON (`username`, `password`) y recibir el Token JWT |
| **Usuarios** | `POST /usuarios/registro` | Registrar un nuevo usuario |
| **Usuarios** | `GET /usuarios/perfil` | Obtener datos y paraderos favoritos del usuario logueado |
| **Usuarios** | `PUT /usuarios/favoritos` | Guardar paraderos favoritos y alertas push |
| **Moovit** | `GET /corredores` | Traer las rutas, polilíneas y paraderos reales |
| **Moovit** | `GET /corredores/{route_id}/buses-en-vivo` | Traer los buses activos, su ubicación GPS y sillas libres |
| **Moovit** | `GET /paraderos/{route_id}/{stop_id}/eta` | Consultar los próximos buses y minutos de llegada a un paradero |
| **Moovit** | `WS /ws/corredor/{route_id}` | WebSocket en tiempo real para movimiento GPS, cupo y sillas vendidas |
| **redBus** | `GET /tiquetes/metodos-pago` | Listar los 5 métodos de pago disponibles |
| **redBus** | `GET /tiquetes/bus/{dispatch_id}/asientos` | Traer el mapa de sillas libres y ocupadas de un bus |
| **redBus** | `POST /tiquetes/comprar` | Comprar un tiquete, reservar la silla y obtener el `qr_payload` |
| **redBus** | `GET /tiquetes/mis-tiquetes` | Ver historial de tiquetes comprados por el pasajero |
| **Conductor** | `POST /conductor/recorrido/iniciar` | Iniciar turno de conducción |
| **Conductor** | `POST /conductor/telemetria` | Enviar coordenada GPS cada 10 segundos |
| **Conductor** | `POST /conductor/telemetria/batch` | Sincronizar lote de hasta 100 coordenadas guardadas sin internet |
| **Conductor** | `PATCH /conductor/recorrido/{dispatch_id}/cupo` | Activar o desactivar el estado de "Cupo Lleno" |
| **Conductor** | `POST /conductor/recorrido/{dispatch_id}/finalizar` | Cerrar el recorrido y recibir el balance del viaje |
| **Waze** | `GET /alertas/ruta/{route_id}` | Ver alertas viales activas en el corredor |
| **Waze** | `POST /alertas` | Publicar un reporte de tráfico/incidente y calificación opcional |
| **Despacho** | `POST /despachos` | Programar y despachar un bus con conductor |
| **Despacho** | `GET /despachos/frecuencias/{route_id}` | Ver historial de salidas y control de frecuencias |
| **Admin** | `POST /admin/vehiculos` | Registrar un nuevo bus y su tarifa en COP |
| **Admin** | `POST /admin/rutas` | Crear una nueva ruta maestra |

---

## 4. Usuarios de Prueba (Ya cargados en el Backend)
Para probar los 4 roles sin tener que crear cuentas desde cero:
* **Pasajero:** `pasajero_david` / `Pasajero123*`
* **Conductor:** `conductor_01` / `Conductor123*`
* **Despachador:** `despachador_faca` / `Despacho123*`
* **Administrador:** `admin_empresa` / `Admin123*`

---

## 5. Mensaje sugerido para pedirle ayuda a una IA
*(Tu compañero puede copiar este texto y pegarlo junto con esta guía y los archivos del proyecto)*:

> "Tengo un frontend en React + Vite + Tailwind (`viacol-—-sabana-transit`) que actualmente usa datos de prueba en `src/data/sabanaCorridor.ts`. Necesito que me ayudes paso a paso a conectarlo a mi backend en FastAPI que corre en `http://127.0.0.1:8000` siguiendo la guía adjunta. Empecemos por la Tarea 1 y Tarea 2: crear `src/services/api.ts`, el `AuthContext` y la pantalla de Login/Registro con los 4 roles."