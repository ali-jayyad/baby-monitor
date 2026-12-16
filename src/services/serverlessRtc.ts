const CHUNK_PAYLOAD_SIZE = 32 * 1024; // 32 KiB safe across iOS Safari & Chrome SCTP

export function buildSignalWebSocketUrl(origin?: string): string {
  const base =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
  const url = new URL(base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/ws/signal';
  url.search = '';
  url.hash = '';
  return url.toString();
}

export interface SignalPayload {
  sdp: string;
  type: RTCSdpType;
}

export function encodeSignalToken(signal: SignalPayload): string {
  const json = JSON.stringify(signal);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeSignalToken(tokenOrUrl: string): SignalPayload {
  let raw = tokenOrUrl.trim();
  if (/^https?:\/\//i.test(raw) || raw.includes('offer=') || raw.includes('answer=')) {
    try {
      const parsedUrl = raw.startsWith('http')
        ? new URL(raw)
        : new URL(raw.startsWith('?') ? `https://local.invalid/${raw}` : `https://local.invalid/?${raw}`);
      const extracted =
        parsedUrl.searchParams.get('offer') || parsedUrl.searchParams.get('answer');
      if (extracted) {
        raw = extracted.trim();
      }
    } catch {
      // fall back to treating input as raw token
    }
  }
  const clean = decodeURIComponent(raw).replace(/-/g, '+').replace(/_/g, '/');
  const padded = clean + '==='.slice((clean.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as SignalPayload;
  if (
    !parsed ||
    typeof parsed.sdp !== 'string' ||
    (parsed.type !== 'offer' && parsed.type !== 'answer')
  ) {
    throw new Error('Invalid peer signal token');
  }
  return parsed;
}

export function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onChange);
      pc.removeEventListener('icecandidate', onCandidate);
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === 'complete') {
        cleanup();
        resolve();
      }
    };
    const onCandidate = (evt: RTCPeerConnectionIceEvent) => {
      if (evt.candidate === null) {
        cleanup();
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onChange);
    pc.addEventListener('icecandidate', onCandidate);
  });
}

export function createPeerConnection(): RTCPeerConnection {
  // Prefer direct LAN host candidates when on Wi-Fi, with public STUN fallback so
  // browsers without camera permissions (viewers) can still negotiate direct P2P.
  return new RTCPeerConnection({
    iceCandidatePoolSize: 2,
    iceServers: [
      {
        urls: [
          'stun:stun.l.google.com:19302',
          'stun:stun1.l.google.com:19302',
          'stun:stun.cloudflare.com:3478',
        ],
      },
    ],
  });
}

/**
 * Splits a binary envelope into <=32KiB chunks for reliable RTCDataChannel delivery:
 * [4-byte frameId][2-byte chunkIdx][2-byte totalChunks][slice]
 */
export function sendEnvelopeOverDataChannel(
  dc: RTCDataChannel,
  frameId: number,
  envelope: Uint8Array,
): void {
  if (dc.readyState !== 'open' || dc.bufferedAmount > 256 * 1024) return;
  const totalChunks = Math.max(1, Math.ceil(envelope.byteLength / CHUNK_PAYLOAD_SIZE));
  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_PAYLOAD_SIZE;
    const end = Math.min(envelope.byteLength, start + CHUNK_PAYLOAD_SIZE);
    const slice = envelope.subarray(start, end);
    const packet = new Uint8Array(8 + slice.byteLength);
    const view = new DataView(packet.buffer);
    view.setUint32(0, frameId >>> 0, false);
    view.setUint16(4, i, false);
    view.setUint16(6, totalChunks, false);
    packet.set(slice, 8);
    dc.send(packet);
  }
}

export class DataChannelFrameAssembler {
  private currentFrameId = -1;
  private totalChunks = 0;
  private receivedCount = 0;
  private parts: Uint8Array[] = [];

  push(chunk: Uint8Array): Uint8Array | null {
    if (chunk.byteLength < 8) return null;
    const view = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    const frameId = view.getUint32(0, false);
    const idx = view.getUint16(4, false);
    const total = view.getUint16(6, false);
    if (total === 0 || idx >= total) return null;

    if (frameId !== this.currentFrameId) {
      this.currentFrameId = frameId;
      this.totalChunks = total;
      this.receivedCount = 0;
      this.parts = new Array(total);
    }

    if (!this.parts[idx]) {
      this.parts[idx] = chunk.slice(8);
      this.receivedCount += 1;
    }

    if (this.receivedCount === this.totalChunks) {
      let totalLen = 0;
      for (const p of this.parts) totalLen += p.byteLength;
      const full = new Uint8Array(totalLen);
      let offset = 0;
      for (const p of this.parts) {
        full.set(p, offset);
        offset += p.byteLength;
      }
      this.parts = [];
      this.receivedCount = 0;
      return full;
    }
    return null;
  }
}
