import type { UserRole } from '../types/viacol';

export type ThemeRoleKey = Exclude<UserRole, 'invitado'>;

export interface RoleThemeTokens {
  primary: string;
  primaryHover: string;
  softBg: string;
  softText: string;
  border: string;
}

export const ROLE_THEME_PALETTES: Record<ThemeRoleKey, RoleThemeTokens> = {
  pasajero_registrado: {
    primary: '#1D4ED8',
    primaryHover: '#1E40AF',
    softBg: '#EFF6FF',
    softText: '#1D4ED8',
    border: '#BFDBFE',
  },
  conductor: {
    primary: '#D97706',
    primaryHover: '#B45309',
    softBg: '#FFFBEB',
    softText: '#B45309',
    border: '#FDE68A',
  },
  despachador: {
    primary: '#059669',
    primaryHover: '#047857',
    softBg: '#ECFDF5',
    softText: '#047857',
    border: '#A7F3D0',
  },
  admin: {
    primary: '#0F172A',
    primaryHover: '#1E293B',
    softBg: '#F1F5F9',
    softText: '#0F172A',
    border: '#CBD5E1',
  },
};

export function resolveThemeRole(role?: UserRole | string | null): ThemeRoleKey {
  if (role === 'conductor' || role === 'despachador' || role === 'admin') {
    return role;
  }
  return 'pasajero_registrado';
}

export function getRoleThemeTokens(role?: UserRole | string | null): RoleThemeTokens {
  return ROLE_THEME_PALETTES[resolveThemeRole(role)];
}

export interface StyleTarget {
  style: {
    setProperty: (name: string, value: string) => void;
  };
  setAttribute?: (name: string, value: string) => void;
}

export function applyRoleThemeToDocument(
  role?: UserRole | string | null,
  target?: StyleTarget | null
): RoleThemeTokens {
  const resolvedRole = resolveThemeRole(role);
  const tokens = ROLE_THEME_PALETTES[resolvedRole];
  const root =
    target !== undefined
      ? target
      : typeof document !== 'undefined'
        ? document.documentElement
        : null;

  if (root) {
    root.style.setProperty('--role-primary', tokens.primary);
    root.style.setProperty('--role-primary-hover', tokens.primaryHover);
    root.style.setProperty('--role-soft-bg', tokens.softBg);
    root.style.setProperty('--role-soft-text', tokens.softText);
    root.style.setProperty('--role-border', tokens.border);
    root.setAttribute?.('data-user-role', resolvedRole);
  }

  return tokens;
}
