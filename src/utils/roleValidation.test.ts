import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRoleSwitchParameters } from './roleValidation';

test('rejects conductor switch when C2/C3 license or bus plate is missing/invalid', () => {
  const noLic = validateRoleSwitchParameters({
    targetRole: 'conductor',
    username: 'conductor_01',
    password: 'Conductor123*',
    licenseCode: 'B1-123',
    vehiclePlate: 'WNF-482',
  });
  assert.equal(noLic.valid, false);

  const badPlate = validateRoleSwitchParameters({
    targetRole: 'conductor',
    username: 'conductor_01',
    password: 'Conductor123*',
    licenseCode: 'LIC-C2-2028',
    vehiclePlate: '1234',
  });
  assert.equal(badPlate.valid, false);

  const ok = validateRoleSwitchParameters({
    targetRole: 'conductor',
    username: 'conductor_01',
    password: 'Conductor123*',
    licenseCode: 'LIC-C2-2028',
    vehiclePlate: 'WNF-482',
  });
  assert.equal(ok.valid, true);
});

test('rejects admin switch without 6-digit 2FA token and audit reason', () => {
  const badToken = validateRoleSwitchParameters({
    targetRole: 'admin',
    username: 'admin_empresa',
    password: 'Admin123*',
    securityToken2FA: '123',
    auditReason: 'Registro flota',
  });
  assert.equal(badToken.valid, false);

  const noReason = validateRoleSwitchParameters({
    targetRole: 'admin',
    username: 'admin_empresa',
    password: 'Admin123*',
    securityToken2FA: '482910',
    auditReason: 'ok',
  });
  assert.equal(noReason.valid, false);

  const ok = validateRoleSwitchParameters({
    targetRole: 'admin',
    username: 'admin_empresa',
    password: 'Admin123*',
    securityToken2FA: '482910',
    auditReason: 'Auditoría de flota semanal',
  });
  assert.equal(ok.valid, true);
});

test('validates dispatcher station code + shift and passenger document ID', () => {
  assert.equal(
    validateRoleSwitchParameters({
      targetRole: 'despachador',
      username: 'despachador_faca',
      password: 'Despacho123*',
      stationCode: 'FACA-B03',
      shift: 'Mañana',
    }).valid,
    true
  );

  assert.equal(
    validateRoleSwitchParameters({
      targetRole: 'pasajero_registrado',
      username: 'pasajero_david',
      password: 'Pasajero123*',
      documentId: '123',
    }).valid,
    false
  );

  assert.equal(
    validateRoleSwitchParameters({
      targetRole: 'pasajero_registrado',
      username: 'pasajero_david',
      password: 'Pasajero123*',
      documentId: '1.020.485.912',
    }).valid,
    true
  );
});
