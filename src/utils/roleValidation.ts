import type { UserRole } from '../types/viacol';

export type TargetSwitchRole = Exclude<UserRole, 'invitado'>;

export interface RoleSwitchParameters {
  targetRole: TargetSwitchRole;
  username: string;
  password: string;
  // Passenger parameter
  documentId?: string;
  // Driver parameters
  licenseCode?: string;
  vehiclePlate?: string;
  // Dispatcher parameters
  stationCode?: string;
  shift?: string;
  // Admin parameters
  securityToken2FA?: string;
  auditReason?: string;
}

export interface RoleValidationResult {
  valid: boolean;
  error?: string;
}

const PLATE_REGEX = /^[A-Z]{3}-?\d{3}$/i;
const TOKEN_2FA_REGEX = /^\d{6}$/;

/**
 * Pure validation rules for authenticated operational role switching.
 * Ensures switching roles is never a 1-click bypass and requires valid
 * role-specific operational parameters.
 */
export function validateRoleSwitchParameters(
  params: RoleSwitchParameters,
  lang: 'es' | 'en' = 'es'
): RoleValidationResult {
  const es = lang === 'es';

  if (!params.username.trim()) {
    return {
      valid: false,
      error: es
        ? 'Ingresa el usuario operativo del rol destino.'
        : 'Enter the operational username for the target role.',
    };
  }

  if (!params.password || params.password.length < 6) {
    return {
      valid: false,
      error: es
        ? 'La contraseña debe tener al menos 6 caracteres.'
        : 'Password must be at least 6 characters long.',
    };
  }

  switch (params.targetRole) {
    case 'pasajero_registrado': {
      const cleanDoc = (params.documentId || '').replace(/[^\d]/g, '');
      if (cleanDoc.length < 6) {
        return {
          valid: false,
          error: es
            ? 'Ingresa un número de documento/cédula válido (mínimo 6 dígitos).'
            : 'Enter a valid passenger ID document (minimum 6 digits).',
        };
      }
      return { valid: true };
    }

    case 'conductor': {
      const lic = (params.licenseCode || '').trim().toUpperCase();
      if (!lic || !/(C2|C3)/.test(lic) || lic.length < 5) {
        return {
          valid: false,
          error: es
            ? 'Ingresa una licencia de conducción válida categoría C2 o C3 (ej. LIC-C2-2028).'
            : 'Enter a valid C2 or C3 commercial driver license code (e.g. LIC-C2-2028).',
        };
      }
      const plate = (params.vehiclePlate || '').trim().toUpperCase();
      if (!PLATE_REGEX.test(plate)) {
        return {
          valid: false,
          error: es
            ? 'Ingresa la placa del bus asignado en formato colombiano (ej. WNF-482).'
            : 'Enter the assigned bus plate in standard format (e.g. WNF-482).',
        };
      }
      return { valid: true };
    }

    case 'despachador': {
      const station = (params.stationCode || '').trim().toUpperCase();
      if (station.length < 4) {
        return {
          valid: false,
          error: es
            ? 'Ingresa el código de terminal o bahía de despacho (ej. FACA-B03).'
            : 'Enter the terminal or dispatch bay code (e.g. FACA-B03).',
        };
      }
      if (!params.shift || !params.shift.trim()) {
        return {
          valid: false,
          error: es
            ? 'Selecciona el turno operativo (Mañana, Tarde o Noche).'
            : 'Select an operational shift (Morning, Afternoon, or Night).',
        };
      }
      return { valid: true };
    }

    case 'admin': {
      const token = (params.securityToken2FA || '').trim();
      if (!TOKEN_2FA_REGEX.test(token)) {
        return {
          valid: false,
          error: es
            ? 'Ingresa el código de verificación 2FA institucional de 6 dígitos (ej. 482910).'
            : 'Enter a valid 6-digit institutional 2FA verification code (e.g. 482910).',
        };
      }
      if (!params.auditReason || params.auditReason.trim().length < 5) {
        return {
          valid: false,
          error: es
            ? 'Especifica el motivo de auditoría administrativa (mín. 5 caracteres).'
            : 'Provide an administrative audit reason (minimum 5 characters).',
        };
      }
      return { valid: true };
    }

    default:
      return { valid: false, error: es ? 'Rol no soportado.' : 'Unsupported role.' };
  }
}
