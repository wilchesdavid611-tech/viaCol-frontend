import { sanitizeApiBaseUrl } from './apiAuthHelpers';

export type ProximityAlarmMeters = 300 | 500 | 1000;
export type TargetHeadwayMinutes = 6 | 8 | 10;

export const DEFAULT_BACKEND_FALLBACK_URL = 'http://127.0.0.1:8000';

/**
 * Quiet internal backend URL resolver: reads VITE_API_URL, strips /docs and
 * trailing slashes, and falls back to http://127.0.0.1:8000.
 */
export function buildQuietBackendUrl(envUrl?: string | null): string {
  const cleaned = sanitizeApiBaseUrl(envUrl || '');
  return cleaned || DEFAULT_BACKEND_FALLBACK_URL;
}

/**
 * Returns live map polling interval: 12s when Mobile Data Saver is enabled,
 * 4s under normal high-frequency tracking.
 */
export function getLiveMapPollingIntervalMs(dataSaverMode: boolean): number {
  return dataSaverMode ? 12000 : 4000;
}

/**
 * Human-readable proximity label for 300 m, 500 m, or 1 km drop-off alerts.
 */
export function formatProximityDistanceLabel(meters: ProximityAlarmMeters): string {
  if (meters >= 1000) return '1 km';
  return `${meters} m`;
}

/**
 * Plays a crisp, pleasant 2-tone operational notification chime using native
 * Web Audio API (zero external audio files required).
 */
export function playOperationalChime(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(784, now); // G5
    osc1.frequency.setValueAtTime(1046.5, now + 0.14); // C6

    gain1.gain.setValueAtTime(0.001, now);
    gain1.gain.exponentialRampToValueAtTime(0.16, now + 0.03);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.44);
    return true;
  } catch {
    return false;
  }
}

/**
 * Hands-free Spanish voice synthesizer for critical road alerts using native
 * browser SpeechSynthesis API (ideal for drivers in motion).
 */
export function speakRoadAlertSpanish(message: string, enabled = true): boolean {
  if (!enabled || !message.trim()) return false;
  if (
    typeof window === 'undefined' ||
    typeof window.speechSynthesis === 'undefined' ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message.trim());
    utterance.lang = 'es-CO';
    utterance.rate = 1.02;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices?.() || [];
    const spanishVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith('es-co')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('es-419')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('es'));
    if (spanishVoice) {
      utterance.voice = spanishVoice;
    }

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export interface PasswordValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Validates change-password form fields cleanly before submitting.
 */
export function validatePasswordChange(
  currentPassword: string,
  newPassword: string,
  confirmPassword: string
): PasswordValidationResult {
  if (!currentPassword.trim()) {
    return { valid: false, error: 'Ingresa tu contraseña actual.' };
  }
  if (newPassword.length < 6) {
    return {
      valid: false,
      error: 'La nueva contraseña debe tener al menos 6 caracteres.',
    };
  }
  if (newPassword === currentPassword) {
    return {
      valid: false,
      error: 'La nueva contraseña debe ser diferente a la actual.',
    };
  }
  if (newPassword !== confirmPassword) {
    return { valid: false, error: 'Las nuevas contraseñas no coinciden.' };
  }
  return { valid: true };
}
