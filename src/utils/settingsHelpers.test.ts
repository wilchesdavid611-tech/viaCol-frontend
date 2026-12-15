import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildQuietBackendUrl,
  formatProximityDistanceLabel,
  getLiveMapPollingIntervalMs,
  playOperationalChime,
  speakRoadAlertSpanish,
  validatePasswordChange,
} from './settingsHelpers';

describe('Commercial Settings & Operational Helpers', () => {
  it('resolves VITE_API_URL quietly without /docs or trailing slash and defaults to 127.0.0.1:8000', () => {
    assert.equal(
      buildQuietBackendUrl('https://api.viacol.co/docs/'),
      'https://api.viacol.co'
    );
    assert.equal(buildQuietBackendUrl('https://api.viacol.co/'), 'https://api.viacol.co');
    assert.equal(buildQuietBackendUrl(''), 'http://127.0.0.1:8000');
    assert.equal(buildQuietBackendUrl(undefined), 'http://127.0.0.1:8000');
  });

  it('switches live map polling interval between 4s (normal) and 12s (data saver)', () => {
    assert.equal(getLiveMapPollingIntervalMs(false), 4000);
    assert.equal(getLiveMapPollingIntervalMs(true), 12000);
  });

  it('formats drop-off proximity threshold labels for 300m, 500m, and 1km', () => {
    assert.equal(formatProximityDistanceLabel(300), '300 m');
    assert.equal(formatProximityDistanceLabel(500), '500 m');
    assert.equal(formatProximityDistanceLabel(1000), '1 km');
  });

  it('validates password update rules cleanly', () => {
    assert.equal(validatePasswordChange('', 'abcdef', 'abcdef').valid, false);
    assert.equal(validatePasswordChange('old123', '123', '123').valid, false);
    assert.equal(validatePasswordChange('old123', 'old123', 'old123').valid, false);
    assert.equal(validatePasswordChange('old123', 'newpass1', 'newpass2').valid, false);
    assert.equal(validatePasswordChange('old123', 'newpass1', 'newpass1').valid, true);
  });

  it('safely guards Web Audio and SpeechSynthesis in non-browser runtimes', () => {
    assert.equal(playOperationalChime(), false);
    assert.equal(speakRoadAlertSpanish('Alerta en vía: Trancón en Mosquera', true), false);
    assert.equal(speakRoadAlertSpanish('Alerta en vía', false), false);
  });
});
