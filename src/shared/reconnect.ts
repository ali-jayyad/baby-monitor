export type ViewerLinkHealth = 'connected' | 'reconnecting' | 'disconnected';

export const MAX_AUTO_RECONNECT_ATTEMPTS = 8;
export const ICE_DISCONNECT_GRACE_MS = 4000;

export const RECONNECT_DELAYS_MS = [
  1000,
  2000,
  4000,
  6000,
  8000,
  10_000,
  12_000,
  15_000,
] as const;

export function getReconnectDelayMs(attemptIndex: number): number {
  if (!Number.isFinite(attemptIndex) || attemptIndex <= 0) {
    return RECONNECT_DELAYS_MS[0];
  }
  const idx = Math.min(Math.floor(attemptIndex), RECONNECT_DELAYS_MS.length - 1);
  return RECONNECT_DELAYS_MS[idx];
}

export interface AutoReconnectInput {
  hasSession: boolean;
  revokedByMonitor: boolean;
  userDisconnected: boolean;
  attempt: number;
  isOnline: boolean;
  permanentRejection?: boolean;
}

export interface AutoReconnectDecision {
  action: 'retry_now' | 'wait_online' | 'stop';
  delayMs: number;
}

export function shouldAutoReconnect(input: AutoReconnectInput): AutoReconnectDecision {
  if (
    !input.hasSession ||
    input.revokedByMonitor ||
    input.userDisconnected ||
    input.permanentRejection ||
    input.attempt >= MAX_AUTO_RECONNECT_ATTEMPTS
  ) {
    return { action: 'stop', delayMs: 0 };
  }

  if (!input.isOnline) {
    return { action: 'wait_online', delayMs: 0 };
  }

  return {
    action: 'retry_now',
    delayMs: getReconnectDelayMs(input.attempt),
  };
}

export function isPermanentPairingRejection(errorMessage: string | null | undefined): boolean {
  if (!errorMessage) return false;
  const lower = errorMessage.toLowerCase();
  return (
    lower.includes('rejected') ||
    lower.includes('maximum of') ||
    lower.includes('invalid viewer session') ||
    lower.includes('valid 6-digit pairing code')
  );
}
