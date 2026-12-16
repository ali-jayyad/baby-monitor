export interface CompanionSessionInfo {
  id: string;
  peerLabel: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  activeStreams: number;
}

interface StoredSession extends CompanionSessionInfo {
  token: string;
}

export interface PairingStateSnapshot {
  code: string;
  codeExpiresAt: number;
  sessions: CompanionSessionInfo[];
}

export type PairAttemptResult =
  | { ok: true; token: string; session: CompanionSessionInfo; expiresAt: number }
  | { ok: false; status: number; error: string };

export const PAIRING_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
export const MAX_COMPANION_SESSIONS = 4;
export const MAX_PAIR_ATTEMPTS_PER_MIN = 10;
export const MAX_STREAMS_PER_SESSION = 2;
export const MAX_TOTAL_STREAMS = 8;

function randomInt(maxExclusive: number): number {
  const arr = new Uint32Array(1);
  globalThis.crypto.getRandomValues(arr);
  return arr[0] % maxExclusive;
}

function randomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export class PairingManager {
  private code = '';
  private codeExpiresAt = 0;
  private sessions = new Map<string, StoredSession>(); // keyed by token
  private attemptTimestamps: number[] = [];
  private nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
    this.regenerateCode();
  }

  private pruneExpired(): void {
    const now = this.nowFn();
    for (const [token, session] of this.sessions.entries()) {
      if (session.expiresAt <= now) {
        this.sessions.delete(token);
      }
    }
    this.attemptTimestamps = this.attemptTimestamps.filter((ts) => now - ts < 60_000);
    if (this.codeExpiresAt <= now) {
      this.regenerateCode();
    }
  }

  regenerateCode(): { code: string; expiresAt: number } {
    const num = randomInt(1_000_000);
    this.code = String(num).padStart(6, '0');
    this.codeExpiresAt = this.nowFn() + PAIRING_CODE_TTL_MS;
    return { code: this.code, expiresAt: this.codeExpiresAt };
  }

  getSnapshot(): PairingStateSnapshot {
    this.pruneExpired();
    return {
      code: this.code,
      codeExpiresAt: this.codeExpiresAt,
      sessions: Array.from(this.sessions.values()).map((s) => ({
        id: s.id,
        peerLabel: s.peerLabel,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
        lastSeenAt: s.lastSeenAt,
        activeStreams: s.activeStreams,
      })),
    };
  }

  attemptPair(submittedCode: string, peerLabel: string): PairAttemptResult {
    const now = this.nowFn();
    this.pruneExpired();

    if (this.attemptTimestamps.length >= MAX_PAIR_ATTEMPTS_PER_MIN) {
      return {
        ok: false,
        status: 429,
        error: 'Too many pairing attempts. Wait one minute before trying again.',
      };
    }
    this.attemptTimestamps.push(now);

    const normalized = submittedCode.trim();
    if (!/^\d{6}$/.test(normalized)) {
      return { ok: false, status: 400, error: 'Enter a valid 6-digit pairing code.' };
    }

    if (this.codeExpiresAt <= now) {
      this.regenerateCode();
      return { ok: false, status: 401, error: 'Pairing code expired. Enter the new code shown on the phone.' };
    }

    if (!constantTimeEquals(normalized, this.code)) {
      return { ok: false, status: 401, error: 'Incorrect pairing code.' };
    }

    if (this.sessions.size >= MAX_COMPANION_SESSIONS) {
      return {
        ok: false,
        status: 409,
        error: `Maximum of ${MAX_COMPANION_SESSIONS} paired companions reached. Revoke a session on the phone first.`,
      };
    }

    const token = randomHex(32);
    const id = randomHex(6);
    const session: StoredSession = {
      id,
      token,
      peerLabel: peerLabel.slice(0, 80) || 'Browser companion',
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      lastSeenAt: now,
      activeStreams: 1,
    };
    this.sessions.set(token, session);
    // Rotate code immediately after successful one-time pairing
    this.regenerateCode();

    return {
      ok: true,
      token,
      expiresAt: session.expiresAt,
      session: {
        id: session.id,
        peerLabel: session.peerLabel,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        lastSeenAt: session.lastSeenAt,
        activeStreams: session.activeStreams,
      },
    };
  }

  registerDirectSession(peerLabel: string): { token: string; session: CompanionSessionInfo } | null {
    this.pruneExpired();
    if (this.sessions.size >= MAX_COMPANION_SESSIONS) return null;
    const now = this.nowFn();
    const token = randomHex(32);
    const id = randomHex(6);
    const session: StoredSession = {
      id,
      token,
      peerLabel: peerLabel.slice(0, 80) || 'Peer companion',
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      lastSeenAt: now,
      activeStreams: 1,
    };
    this.sessions.set(token, session);
    return {
      token,
      session: {
        id: session.id,
        peerLabel: session.peerLabel,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        lastSeenAt: session.lastSeenAt,
        activeStreams: session.activeStreams,
      },
    };
  }

  validateToken(token: string | null | undefined): CompanionSessionInfo | null {
    if (!token) return null;
    this.pruneExpired();
    const session = this.sessions.get(token);
    if (!session) return null;
    session.lastSeenAt = this.nowFn();
    return {
      id: session.id,
      peerLabel: session.peerLabel,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      lastSeenAt: session.lastSeenAt,
      activeStreams: session.activeStreams,
    };
  }

  acquireStreamSlot(token: string): boolean {
    const session = this.sessions.get(token);
    if (!session) return false;
    let totalStreams = 0;
    for (const s of this.sessions.values()) {
      totalStreams += s.activeStreams;
    }
    if (session.activeStreams >= MAX_STREAMS_PER_SESSION || totalStreams >= MAX_TOTAL_STREAMS) {
      return false;
    }
    session.activeStreams += 1;
    return true;
  }

  releaseStreamSlot(token: string): void {
    const session = this.sessions.get(token);
    if (!session) return;
    session.activeStreams = Math.max(0, session.activeStreams - 1);
  }

  revokeByToken(token: string): boolean {
    return this.sessions.delete(token);
  }

  revokeById(id: string): boolean {
    for (const [token, session] of this.sessions.entries()) {
      if (session.id === id) {
        this.sessions.delete(token);
        return true;
      }
    }
    return false;
  }

  revokeAll(): number {
    const count = this.sessions.size;
    this.sessions.clear();
    return count;
  }
}
