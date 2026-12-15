Sobre la estructura actual de **ViaCol** (React + TypeScript + mapa interactivo y roles de Pasajero, Conductor, Despachador y Administrador), implementa las siguientes mejoras operativas avanzadas y el módulo de políticas del servicio, asegurando que todo quede funcional y conectado al estado de la aplicación:

---

### 1. Módulo Financiero y de Contingencia (Roles Despachador y Administrador)
* **Cuadre de caja y liquidación automática por planilla:**
  * En el detalle de cada planilla digital y en el panel de Administrador, agrega una pestaña o tarjeta de **"Cuadre de Caja / Liquidación"**.
  * Debe calcular y desglosar automáticamente:
    1. Total recaudado por **tiquetes digitales (QR validados)**.
    2. Total estimado recaudado **en efectivo en vía** (pasajeros abordados sin QR previo según el registro de subida/bajada).
    3. **Saldo neto total de la jornada** por placa y por flota.
* **Trasbordo rápido por varada o novedad mecánica:**
  * Añade un botón de acción **"Trasbordar Flota / Relevo Mecánico"** dentro de cada despacho activo.
  * Al activarlo, permite seleccionar otro bus disponible en cola de espera y **transfiere automáticamente en un solo paso** todos los tiquetes QR vigentes, la lista de pasajeros a bordo y la planilla digital hacia la nueva placa, notificando el cambio de vehículo en la vista del pasajero sin cobrarle nuevamente.
* **Alertas operativas en mapa (Tiempos muertos y desvíos):**
  * Configura una regla de monitoreo sobre las unidades activas que dispare una **alerta visual en el panel de Despachador/Administrador** si:
    1. Un vehículo permanece detenido **más de 5 minutos** fuera de un paradero oficial.
    2. La ubicación del bus se desvía de su polilínea vial asignada sin tener una **alternancia autorizada** activa.
* **Respaldo de validación sin conexión (Modo Offline):**
  * En el módulo de escaneo/validación QR de abordaje, implementa una cola de almacenamiento local (`localStorage`) con indicador visual de estado de red (*En línea* / *Modo Offline*).
  * Si se pierde conexión a internet en carretera, las validaciones QR y registros de subida/bajada deben guardarse localmente sin bloquear el abordaje y **sincronizarse automáticamente** apenas se restablezca la conexión.

---

### 2. Experiencia Avanzada del Viajero (Rol Pasajero)
* **Cálculo tarifario dinámico por tramo (Origen – Destino):**
  * Al seleccionar el paradero/ciudad de subida y el paradero/ciudad de bajada (ej. *Facatativá → Bogotá* frente a *Mosquera → Bogotá*), calcula automáticamente la **tarifa proporcional al tramo seleccionado** antes de confirmar la compra múltiple de sillas.
* **ETA dinámico al paradero del pasajero:**
  * Muestra un indicador en tiempo real con el **tiempo estimado de llegada (ETA) en minutos** del próximo bus hacia el paradero de origen elegido por el usuario, junto con una alerta visual cuando la buseta esté a **2 paradas de distancia**.
* **Botón "Compartir viaje en vivo":**
  * Dentro del tiquete QR activo del pasajero, incorpora un botón **"Compartir viaje en vivo"** que genere un resumen formateado con enlace directo (listo para copiar o abrir en WhatsApp) incluyendo: placa del vehículo, empresa/flota, ruta activa, hora de abordaje y paradero de destino.
* **Reprogramación flexible de QR no abordado:**
  * Si un pasajero tiene un tiquete QR pagado en estado *"Pendiente de abordar"* cuyo turno ya pasó o está próximo a salir, habilita un botón **"Cambiar al siguiente turno"** que permita reasignar ese mismo QR (con sus mismas sillas si hay cupo, o reasignando sillas disponibles) hacia el siguiente despacho activo de la misma flota **sin costo adicional** (máximo 1 reprogramación por tiquete).

---

### 3. Términos, Condiciones y Políticas Operativas del Servicio
* Crea un acceso visible en el pie de página y en el flujo de compra (**"Términos, Condiciones y Políticas de Viaje"**) que abra un modal limpio y estructurado con las reglas reales de operación de ViaCol:
  1. **Política de tiquetes QR múltiples y reprogramación:** Validez del código QR único para múltiples sillas y derecho a una (1) reprogramación gratuita hacia el siguiente turno de la misma flota antes del abordaje.
  2. **Garantía de trasbordo por novedad mecánica:** Cobertura automática de relevo vehicular sin cobro adicional ante fallas técnicas en ruta.
  3. **Tarifas por tramo y tiempos estimados:** Reglas de cobro según origen-destino y naturaleza referencial de los tiempos ETA según condiciones viales del corredor Sabana Occidente – Bogotá.
  4. **Control de abordaje y privacidad de ubicación:** Uso exclusivo de geolocalización para monitoreo de flota y seguridad del viaje compartido.