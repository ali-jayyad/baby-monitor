import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, testFirestoreConnection } from './firebase';

export const SIGNAL_CODE_REGEX = /^[0-9]{6}$/;
export const SIGNAL_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const MAX_PEER_LABEL_LEN = 80;
export const MAX_SDP_LEN = 32768;
export const MAX_ICE_COUNT = 30;
export const MAX_ICE_ITEM_LEN = 512;
export const MAX_ERROR_LEN = 300;

export type SignalPeerStatus =
  | 'joining'
  | 'offered'
  | 'answered'
  | 'connected'
  | 'rejected'
  | 'closed';

export interface SignalRoomDoc {
  code: string;
  monitorId: string;
  status: 'active' | 'closed';
  expiresAtMs: number;
}

export interface SignalPeerDoc {
  peerId: string;
  code: string;
  peerLabel: string;
  status: SignalPeerStatus;
  offerType: '' | 'offer';
  offerSdp: string;
  answerType: '' | 'answer';
  answerSdp: string;
  monitorIce: string[];
  viewerIce: string[];
  error: string;
}

export function isValidSignalCode(code: string): boolean {
  return SIGNAL_CODE_REGEX.test(code);
}

export function isValidSignalId(id: string): boolean {
  return id.length >= 4 && id.length <= 64 && SIGNAL_ID_REGEX.test(id);
}

export function createSignalId(prefix = 'p'): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}_${hex}`;
}

export function sanitizePeerLabel(raw: string): string {
  const cleaned = raw.trim().slice(0, MAX_PEER_LABEL_LEN);
  return cleaned.length > 0 ? cleaned : 'Viewer';
}

export function sanitizeIceCandidates(candidates: readonly RTCIceCandidateInit[]): string[] {
  const out: string[] = [];
  for (const cand of candidates) {
    if (out.length >= MAX_ICE_COUNT) break;
    try {
      const json = JSON.stringify(cand);
      if (json.length > 0 && json.length <= MAX_ICE_ITEM_LEN) {
        out.push(json);
      }
    } catch {
      // ignore unserializable candidate
    }
  }
  return out;
}

export function parseIceCandidates(serialized: readonly string[] | undefined): RTCIceCandidateInit[] {
  if (!Array.isArray(serialized)) return [];
  const out: RTCIceCandidateInit[] = [];
  for (const raw of serialized) {
    if (typeof raw !== 'string' || !raw) continue;
    try {
      const parsed = JSON.parse(raw) as RTCIceCandidateInit;
      if (parsed && typeof parsed.candidate === 'string') {
        out.push(parsed);
      }
    } catch {
      // ignore malformed candidate string
    }
  }
  return out;
}

export async function deleteSignalPeerDoc(code: string, peerId: string): Promise<void> {
  if (!isValidSignalCode(code) || !isValidSignalId(peerId)) return;
  try {
    await deleteDoc(doc(db, 'signalRooms', code, 'peers', peerId));
  } catch {
    // non-fatal if already deleted or offline
  }
}

export async function deleteRoomPeers(code: string): Promise<void> {
  if (!isValidSignalCode(code)) return;
  try {
    const q = query(collection(db, 'signalRooms', code, 'peers'), limit(10));
    const snap = await getDocs(q);
    if (snap.empty) return;
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
  } catch {
    // non-fatal during cleanup
  }
}

export async function registerMonitorSignalRoom(
  code: string,
  monitorId: string,
  expiresAtMs: number,
): Promise<{ ok: true } | { ok: false; collision?: boolean; offline?: boolean }> {
  if (!isValidSignalCode(code) || !isValidSignalId(monitorId)) {
    return { ok: false };
  }
  const online = await testFirestoreConnection();
  if (!online) {
    return { ok: false, offline: true };
  }

  const roomPath = `signalRooms/${code}`;
  const roomRef = doc(db, 'signalRooms', code);
  try {
    const existing = await getDoc(roomRef);
    if (existing.exists()) {
      const data = existing.data() as Partial<SignalRoomDoc>;
      if (data.monitorId === monitorId && data.status === 'active') {
        await updateDoc(roomRef, {
          status: 'active',
          expiresAtMs,
          updatedAt: serverTimestamp(),
        });
        return { ok: true };
      }
      if (data.status === 'closed' || (typeof data.expiresAtMs === 'number' && data.expiresAtMs < Date.now())) {
        await deleteRoomPeers(code);
        await deleteDoc(roomRef);
      } else {
        return { ok: false, collision: true };
      }
    }

    await setDoc(roomRef, {
      code,
      monitorId,
      status: 'active',
      expiresAtMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('the client is offline') || msg.includes('Failed to get document')) {
      return { ok: false, offline: true };
    }
    handleFirestoreError(err, OperationType.WRITE, roomPath);
  }
}

export async function closeMonitorSignalRoom(code: string): Promise<void> {
  if (!isValidSignalCode(code)) return;
  const roomPath = `signalRooms/${code}`;
  const roomRef = doc(db, 'signalRooms', code);
  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) return;
    await deleteRoomPeers(code);
    const data = snap.data() as Partial<SignalRoomDoc>;
    if (data.status !== 'closed') {
      await updateDoc(roomRef, {
        status: 'closed',
        updatedAt: serverTimestamp(),
      });
    }
    await deleteDoc(roomRef);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('offline') || msg.includes('not-found') || msg.includes('No document')) {
      return;
    }
    // Non-fatal on teardown
    console.warn(`Unable to close signal room ${roomPath}:`, err);
  }
}

export function subscribeRoomPeers(
  code: string,
  onPeers: (peers: SignalPeerDoc[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const peersPath = `signalRooms/${code}/peers`;
  const q = query(collection(db, 'signalRooms', code, 'peers'), limit(10));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SignalPeerDoc[] = [];
      for (const docSnap of snapshot.docs) {
        list.push(docSnap.data() as SignalPeerDoc);
      }
      onPeers(list);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, peersPath);
    },
  );
}

export function subscribePeerDoc(
  code: string,
  peerId: string,
  onPeer: (peer: SignalPeerDoc | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const peerPath = `signalRooms/${code}/peers/${peerId}`;
  return onSnapshot(
    doc(db, 'signalRooms', code, 'peers', peerId),
    (snapshot) => {
      onPeer(snapshot.exists() ? (snapshot.data() as SignalPeerDoc) : null);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.GET, peerPath);
    },
  );
}

export async function writeMonitorOffer(
  code: string,
  peerId: string,
  sdp: string,
  iceCandidates: readonly RTCIceCandidateInit[],
): Promise<void> {
  const peerPath = `signalRooms/${code}/peers/${peerId}`;
  if (sdp.length === 0 || sdp.length > MAX_SDP_LEN) {
    throw new Error('WebRTC offer SDP exceeds allowed length.');
  }
  try {
    await updateDoc(doc(db, 'signalRooms', code, 'peers', peerId), {
      status: 'offered',
      offerType: 'offer',
      offerSdp: sdp,
      monitorIce: sanitizeIceCandidates(iceCandidates),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, peerPath);
  }
}

export async function updateMonitorIce(
  code: string,
  peerId: string,
  iceCandidates: readonly RTCIceCandidateInit[],
): Promise<void> {
  const peerPath = `signalRooms/${code}/peers/${peerId}`;
  try {
    await updateDoc(doc(db, 'signalRooms', code, 'peers', peerId), {
      monitorIce: sanitizeIceCandidates(iceCandidates),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('No document') || msg.includes('not-found')) return;
    handleFirestoreError(err, OperationType.UPDATE, peerPath);
  }
}

export async function rejectMonitorPeer(
  code: string,
  peerId: string,
  errorMessage: string,
): Promise<void> {
  const peerPath = `signalRooms/${code}/peers/${peerId}`;
  try {
    await updateDoc(doc(db, 'signalRooms', code, 'peers', peerId), {
      status: 'rejected',
      error: errorMessage.slice(0, MAX_ERROR_LEN),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, peerPath);
  }
}

export async function updatePeerStatus(
  code: string,
  peerId: string,
  status: 'connected' | 'closed',
): Promise<void> {
  const peerPath = `signalRooms/${code}/peers/${peerId}`;
  try {
    await updateDoc(doc(db, 'signalRooms', code, 'peers', peerId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal during lifecycle cleanup
  }
}

export async function joinSignalRoomAsViewer(
  code: string,
  peerId: string,
  peerLabel: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidSignalCode(code)) {
    return { ok: false, error: 'Enter a valid 6-digit pairing code.' };
  }
  if (!isValidSignalId(peerId)) {
    return { ok: false, error: 'Invalid viewer session ID.' };
  }

  const roomPath = `signalRooms/${code}`;
  let roomSnap;
  try {
    roomSnap = await getDoc(doc(db, 'signalRooms', code));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('the client is offline') || msg.includes('Failed to get document')) {
      return {
        ok: false,
        error: 'Unable to reach Firebase signaling. Check your internet connection.',
      };
    }
    handleFirestoreError(err, OperationType.GET, roomPath);
  }

  if (!roomSnap.exists()) {
    return {
      ok: false,
      error: 'No active monitor found for that 6-digit code. Check the code on your camera device.',
    };
  }

  const roomData = roomSnap.data() as Partial<SignalRoomDoc>;
  if (
    roomData.status !== 'active' ||
    (typeof roomData.expiresAtMs === 'number' && roomData.expiresAtMs <= Date.now())
  ) {
    return {
      ok: false,
      error: 'That 6-digit pairing code has expired or was used. Check the new code on your camera device.',
    };
  }

  const peerPath = `signalRooms/${code}/peers/${peerId}`;
  try {
    await setDoc(doc(db, 'signalRooms', code, 'peers', peerId), {
      peerId,
      code,
      peerLabel: sanitizePeerLabel(peerLabel),
      status: 'joining',
      offerType: '',
      offerSdp: '',
      answerType: '',
      answerSdp: '',
      monitorIce: [],
      viewerIce: [],
      error: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, peerPath);
  }
}

export async function writeViewerAnswer(
  code: string,
  peerId: string,
  sdp: string,
  iceCandidates: readonly RTCIceCandidateInit[],
): Promise<void> {
  const peerPath = `signalRooms/${code}/peers/${peerId}`;
  if (sdp.length === 0 || sdp.length > MAX_SDP_LEN) {
    throw new Error('WebRTC answer SDP exceeds allowed length.');
  }
  try {
    await updateDoc(doc(db, 'signalRooms', code, 'peers', peerId), {
      status: 'answered',
      answerType: 'answer',
      answerSdp: sdp,
      viewerIce: sanitizeIceCandidates(iceCandidates),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, peerPath);
  }
}

export async function updateViewerIce(
  code: string,
  peerId: string,
  iceCandidates: readonly RTCIceCandidateInit[],
): Promise<void> {
  const peerPath = `signalRooms/${code}/peers/${peerId}`;
  try {
    await updateDoc(doc(db, 'signalRooms', code, 'peers', peerId), {
      viewerIce: sanitizeIceCandidates(iceCandidates),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('No document') || msg.includes('not-found')) return;
    handleFirestoreError(err, OperationType.UPDATE, peerPath);
  }
}
