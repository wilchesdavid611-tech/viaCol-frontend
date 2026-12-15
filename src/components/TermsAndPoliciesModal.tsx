import React, { useEffect } from 'react';
import {
  FileText,
  QrCode,
  Wrench,
  Route as RouteIcon,
  ShieldCheck,
  X,
} from 'lucide-react';

interface TermsAndPoliciesModalProps {
  open: boolean;
  onClose: () => void;
}

const POLICY_SECTIONS = [
  {
    id: 'qr-reschedule',
    icon: QrCode,
    title: '1. Política de tiquetes QR múltiples y reprogramación',
    accent: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    items: [
      'Un solo código QR agrupa todas las sillas adquiridas en la misma compra (compra única o grupal), mostrando claramente la cantidad de cupos y los números de asiento reservados.',
      'Si el pasajero no alcanzó a abordar su turno asignado y el tiquete permanece en estado Activo, podrá reprogramarlo una (1) sola vez al siguiente turno disponible de la misma flota a costo $0 COP.',
      'La reprogramación conserva automáticamente las mismas sillas si se encuentran libres en el vehículo siguiente; de lo contrario, el sistema asigna de inmediato sillas equivalentes disponibles y actualiza la planilla digital del conductor.',
      'Una vez abordado y validado el código QR, o luego de utilizar la única reprogramación gratuita permitida por tiquete, no se admiten cambios adicionales.',
    ],
  },
  {
    id: 'mechanical-transfer',
    icon: Wrench,
    title: '2. Garantía de trasbordo por novedad mecánica',
    accent: 'text-amber-700 bg-amber-50 border-amber-200',
    items: [
      'En caso de varada, avería o novedad mecánica en carretera, el despachador o administrador ejecuta un relevo mecánico inmediato asignando un vehículo disponible en patio para cubrir el corredor.',
      'El tiquete QR, los asientos reservados y el estado de abordaje de cada pasajero se transfieren automáticamente a la nueva placa de relevo sin ningún cobro adicional ($0 COP).',
      'El pasajero recibe una notificación visible en su tiquete digital indicando la placa anterior, la nueva placa asignada y el estado actualizado del recorrido.',
    ],
  },
  {
    id: 'segment-fares-eta',
    icon: RouteIcon,
    title: '3. Tarifas por tramo y tiempos estimados (ETA)',
    accent: 'text-sky-700 bg-sky-50 border-sky-200',
    items: [
      'La tarifa se calcula de forma dinámica y proporcional según la distancia real del tramo seleccionado (paradero de origen y paradero de destino) dentro del corredor autorizado.',
      'El valor total mostrado antes del pago corresponde a la tarifa unitaria del tramo multiplicada por el número de sillas seleccionadas, sin cargos ocultos.',
      'Los tiempos estimados de llegada (ETA) al paradero y la alerta de proximidad a dos (2) paradas se calculan con base en la telemetría GPS en tiempo real del corredor y pueden variar por condiciones de tráfico, clima o desvíos autorizados.',
    ],
  },
  {
    id: 'boarding-privacy',
    icon: ShieldCheck,
    title: '4. Control de abordaje y privacidad de ubicación',
    accent: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    items: [
      'Todo abordaje y descenso debe realizarse únicamente en paraderos oficiales autorizados. El conductor y el personal operativo validan el QR o el registro de subida/bajada con respaldo en modo sin conexión (offline) que se sincroniza al recuperar señal.',
      'La ubicación del dispositivo del pasajero se utiliza exclusivamente durante la sesión activa para ubicar el paradero más cercano, calcular tiempos de aproximación y activar alertas de descenso; nunca se almacena historial personal permanente fuera del viaje.',
      'La función "Compartir viaje en vivo" genera un resumen con placa, empresa, ruta, hora y enlace de seguimiento que el usuario decide compartir voluntariamente con familiares o contactos de confianza.',
    ],
  },
];

export const TermsAndPoliciesModal: React.FC<TermsAndPoliciesModalProps> = ({
  open,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[2200] flex items-center justify-center bg-slate-950/70 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="viacol-terms-modal-title"
      data-testid="terms-policies-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/30">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-300">
                ViaCol · Servicio Intermunicipal
              </p>
              <h2
                id="viacol-terms-modal-title"
                className="text-base sm:text-lg font-bold leading-snug text-white"
              >
                Términos, Condiciones y Políticas Operativas del Servicio
              </h2>
              <p className="mt-0.5 text-xs text-slate-300">
                Reglas vigentes para tiquetes QR, relevos mecánicos, tarifas por tramo y validación en corredor.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar términos y condiciones"
            data-testid="close-terms-modal-btn"
            className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 bg-slate-50/70">
          {POLICY_SECTIONS.map((section) => {
            const Icon = section.icon;
            return (
              <section
                key={section.id}
                data-testid={`policy-section-${section.id}`}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
              >
                <div className="flex items-center gap-2.5 mb-2.5">
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${section.accent}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <h3 className="text-sm font-bold text-slate-900">
                    {section.title}
                  </h3>
                </div>
                <ul className="space-y-2 text-xs sm:text-[13px] leading-relaxed text-slate-600 list-disc pl-5">
                  {section.items.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              </section>
            );
          })}

          <div className="rounded-xl border border-slate-200 bg-slate-100/80 px-4 py-3 text-[11px] leading-relaxed text-slate-600">
            Al comprar un tiquete digital o abordar una unidad vinculada en ViaCol, el usuario acepta estas políticas operativas. Para soporte de relevos, reprogramaciones o reclamos en vía, comuníquese con el despacho central de la empresa operadora indicada en su planilla o tiquete QR.
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3.5">
          <span className="text-[11px] font-medium text-slate-500">
            Vigencia operativa: Corredores Girardot · Tocaima · Bogotá
          </span>
          <button
            type="button"
            onClick={onClose}
            data-testid="accept-terms-modal-btn"
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
};
