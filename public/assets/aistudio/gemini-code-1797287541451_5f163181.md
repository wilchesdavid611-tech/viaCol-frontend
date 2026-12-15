Actúa como un arquitecto de software Full-Stack senior especializado en sistemas de gestión de transporte inteligente (React + TypeScript + Leaflet/Mapbox en frontend, y FastAPI + Supabase + WebSockets en backend).

Necesito actualizar y mejorar integralmente la aplicación **ViaCol** (sistema de movilidad y despacho de flotas en el corredor Sabana Occidente – Bogotá). Actualmente existen elementos estáticos, vistas sin interactividad y una representación de rutas en el mapa que no refleja la operación real de múltiples flotas.

Implementa de forma funcional y conectada (tanto en interfaz como en lógica de estado/API) las siguientes mejoras divididas por módulo y rol:

---

### 1. Mapa Interactivo Realista e Independencia de Rutas por Flota (Corrección Crítica)
* **Problema actual a corregir:** La línea azul de la ruta en el mapa es única/fija, se dibuja de forma lineal (en línea recta sin respetar las carreteras), no llega correctamente a los puntos reales de destino y se comparte de manera genérica entre todas las flotas sin distinguir empresas ni recorridos.
* **Comportamiento requerido:**
  * **Polilínea independiente por flota y ruta:** Cada empresa/flota y cada ruta activa debe renderizar su **propia polilínea independiente** (diferenciada por flota/ruta) siguiendo **fielmente el trazado real de las vías y carreteras** sobre el mapa (utilizando enrutamiento vial real como OSRM `router.project-osrm.org` o coordenadas GeoJSON viales reales que conecten exactamente el origen, las paradas intermedias y el destino final sin líneas rectas irreales).
  * **Información operativa enriquecida en el mapa:** Al seleccionar una ruta o vehículo en el mapa, debe mostrar claramente:
    1. **Hora de salida** (programada y real).
    2. **Hora estimada y real de llegada** al destino final.
    3. **Registro visual de paradas y detenciones:** Marcadores específicos en los puntos exactos donde el bus se detuvo durante el trayecto, indicando lugar, hora y tiempo de detención.
    4. **Alternancias y desvíos de ruta:** Indicadores claros cuando una unidad tome una ruta alterna o variante operativa (por ejemplo, alternancia entre corredor Calle 13 y Calle 80 o variantes municipales).

---

### 2. Panel de Despachador y Control Operativo de Flota
* **Actualización de etiqueta:** Cambiar el texto actual `"Despachos última hora"` por **`"Despachos actuales"`**.
* **Interactividad total en despachos:** Hacer que cada tarjeta o fila dentro de **Despachos actuales** sea completamente funcional al hacer clic. Al seleccionar un despacho:
  * Se debe abrir su panel de detalle operativo y enfocar/filtrar el mapa interactivo en esa unidad específica, mostrando su polilínea vial real, placa, conductor, paradas realizadas, hora de salida/llegada y ocupantes.
* **Buses pendientes de enrutar y despachar:** Crear una sección o bandeja operativa dedicada a los **buses disponibles en patio/terminal que están pendientes de enrutar y despachar**, permitiendo asignarles ruta, horario y conductor para pasarlos a estado activo.
* **Control de jornada y cola de espera:** Implementar un gestor de **hora de inicio y salida de jornada con cola de espera** (turnero cronológico ordenado que muestre qué vehículo sale primero, cuál sigue en turno y los tiempos de intervalo desde el inicio hasta el cierre de la jornada).
* **Buses activos y Planilla Digital del Conductor:**
  * Mostrar una sección titulada **"Buses activos para la ruta"** identificando cada vehículo por su **número de placa**.
  * Asociar a cada vehículo un **registro de conductor tipo Planilla Digital** que incluya: nombre completo del conductor, número de identificación/licencia, teléfono, placa asignada, ruta, hora de despacho, número de planilla y estado de validación digital.
* **Confirmación de estado óptimo del vehículo (Preoperacional):**
  * Incorporar una validación/checklist obligatorio de **confirmación de estado óptimo del vehículo** antes de autorizar el despacho (verificación de frenos, luces, llantas, niveles, aseo y documentación vigente como SOAT y revisión técnico-mecánica), mostrando un distintivo visual de *"Vehículo en estado óptimo / Aprobado"* para poder despachar.

---

### 3. Rol Pasajero (`ROL PASAJERO`)
* **Compra múltiple de asientos con QR único consolidado:**
  * Modificar el módulo de compra de tiquetes para eliminar la restricción de un solo asiento o códigos separados.
  * El pasajero debe poder **seleccionar y comprar todas las sillas que desee** (1, 2, 3 o más asientos disponibles) dentro del esquema visual del bus en una misma transacción.
  * Al finalizar la compra, el sistema debe **generar un único (1 solo) código QR consolidado** que respalde y valide **todas las sillas adquiridas** en esa compra.
  * El tiquete digital resultante debe mostrar claramente: el código QR único, la lista exacta de todas las sillas compradas (ej. `Sillas: 4, 5, 6`), la flota, placa del bus, ruta, parada de abordaje/destino y estado del tiquete.

---

### 4. Rol Administrador (`ROL ADM`)
* **Registro de subida y bajada de pasajeros:**
  * Implementar un módulo y log en tiempo real dentro del panel de administración que registre y muestre cada **subida (abordaje) y bajada (descenso)** de pasajeros en la buseta (detallando placa del vehículo, número de puesto, paradero/ciudad, hora exacta y validación mediante lectura de QR o control de abordaje).
* **Habilitación inmediata de puestos al descender:**
  * Conectar el evento de descenso con el inventario de sillas en tiempo real para que, **en el mismo instante en que se registre la bajada de una persona, su puesto quede habilitado y disponible inmediatamente** en el mapa de asientos tanto para el conductor/administrador como para nuevos pasajeros que aborden en paradas intermedias.

---

### 5. Estructura de Rutas Intercaladas y Paradas Detalladas por Ciudades
* **Rutas intercaladas:**
  * Configurar el motor de programación y visualización de horarios para que las **rutas operen de forma intercalada** (alternando salidas consecutivas entre diferentes flotas/empresas o entre servicios directos y con paradas, evitando salidas simultáneas redundantes y manteniendo frecuencias escalonadas).
* **Paradas oficiales detalladas por ciudades:**
  * Estructurar las rutas incluyendo **paradas detalladas por cada ciudad/municipio** del corredor (por ejemplo: **Facatativá**, **Madrid**, **Mosquera**, **Funza** y puntos clave en **Bogotá** como Portal Calle 13 y Portal 80).
  * Cada ruta debe especificar en orden secuencial: nombre de la ciudad/municipio, nombre exacto del paradero, coordenadas reales sobre la vía, tiempo estimado de llegada entre paradas y control de subida/bajada permitido en cada punto.

---

### Criterios Técnicos de Entrega
1. Asegúrate de que no queden botones muertos, listas estáticas ni datos simulados desconectados entre roles: lo que se despache o libere en **Despachador/Administrador** debe reflejarse inmediatamente en la disponibilidad y trazado visible para el **Pasajero**.
2. Mantén la coherencia visual por rol (identidad cromática diferenciada para Pasajero, Conductor, Despachador y Administrador) con una interfaz limpia de nivel producción.