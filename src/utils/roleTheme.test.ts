import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ROLE_THEME_PALETTES,
  applyRoleThemeToDocument,
  getRoleThemeTokens,
  resolveThemeRole,
} from './roleTheme';

test('returns exact mandatory HEX palettes for all 4 roles', () => {
  assert.deepEqual(getRoleThemeTokens('pasajero_registrado'), {
    primary: '#1D4ED8',
    primaryHover: '#1E40AF',
    softBg: '#EFF6FF',
    softText: '#1D4ED8',
    border: '#BFDBFE',
  });

  assert.deepEqual(getRoleThemeTokens('conductor'), {
    primary: '#D97706',
    primaryHover: '#B45309',
    softBg: '#FFFBEB',
    softText: '#B45309',
    border: '#FDE68A',
  });

  assert.deepEqual(getRoleThemeTokens('despachador'), {
    primary: '#059669',
    primaryHover: '#047857',
    softBg: '#ECFDF5',
    softText: '#047857',
    border: '#A7F3D0',
  });

  assert.deepEqual(getRoleThemeTokens('admin'), {
    primary: '#0F172A',
    primaryHover: '#1E293B',
    softBg: '#F1F5F9',
    softText: '#0F172A',
    border: '#CBD5E1',
  });
});

test('falls back safely to pasajero_registrado palette for guest or null roles', () => {
  assert.equal(resolveThemeRole('invitado'), 'pasajero_registrado');
  assert.equal(resolveThemeRole(null), 'pasajero_registrado');
  assert.equal(resolveThemeRole(undefined), 'pasajero_registrado');
  assert.deepEqual(getRoleThemeTokens('invitado'), ROLE_THEME_PALETTES.pasajero_registrado);
});

test('injects all 5 CSS custom properties and data-user-role on documentElement target', () => {
  const props = new Map<string, string>();
  const attrs = new Map<string, string>();
  const mockRoot = {
    style: {
      setProperty: (name: string, value: string) => {
        props.set(name, value);
      },
    },
    setAttribute: (name: string, value: string) => {
      attrs.set(name, value);
    },
  };

  applyRoleThemeToDocument('conductor', mockRoot);
  assert.equal(props.get('--role-primary'), '#D97706');
  assert.equal(props.get('--role-primary-hover'), '#B45309');
  assert.equal(props.get('--role-soft-bg'), '#FFFBEB');
  assert.equal(props.get('--role-soft-text'), '#B45309');
  assert.equal(props.get('--role-border'), '#FDE68A');
  assert.equal(attrs.get('data-user-role'), 'conductor');

  applyRoleThemeToDocument('despachador', mockRoot);
  assert.equal(props.get('--role-primary'), '#059669');
  assert.equal(attrs.get('data-user-role'), 'despachador');

  applyRoleThemeToDocument('admin', mockRoot);
  assert.equal(props.get('--role-primary'), '#0F172A');
  assert.equal(props.get('--role-primary-hover'), '#1E293B');
  assert.equal(attrs.get('data-user-role'), 'admin');
});
