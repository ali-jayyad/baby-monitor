# Firestore Security Specification — Local Nest WebRTC Signaling

## 1. Data Invariants
1. **No Room Enumeration**: `/signalRooms` has `allow list: if false;` so clients cannot scan or discover active 6-digit pairing codes. Only a peer holding the exact 6-digit `code` can `get` `/signalRooms/{code}`.
2. **Strict Code & ID Format**: Room IDs must match `^[0-9]{6}$`. Peer IDs and `monitorId` must match `^[a-zA-Z0-9_-]+$` and stay within `4..64` characters.
3. **Parent Gate & Active Room Check**: A `SignalPeer` document at `/signalRooms/{code}/peers/{peerId}` can only be created when `/signalRooms/{code}` exists and has `status == 'active'`.
4. **State Machine Integrity**:
   - `SignalPeer` creation must start in `status: 'joining'` with empty SDP/error/ICE fields.
   - Monitor transitions `'joining' -> 'offered'` (with non-empty `offerSdp`) or `'joining' -> 'rejected'`.
   - Viewer transitions `'offered' -> 'answered'` (with non-empty `answerSdp`).
   - Once `'rejected'` or `'closed'`, the peer document is locked against further updates.
5. **Strict Size & Key Allowlists**: Every string, list, and key map is strictly bounded (`offerSdp`/`answerSdp` <= 32768 bytes, `monitorIce`/`viewerIce` <= 30 items, `error` <= 300 bytes) with `hasAll`/`hasOnly` on create and `affectedKeys().hasOnly(...)` on every action update.
6. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time`, and `createdAt` is immutable on update.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Fail)
1. List query on `/signalRooms` to enumerate active codes (`allow list: if false`).
2. Create `/signalRooms/abc` with non-6-digit room ID (`isValidCode` fails).
3. Create `/signalRooms/123456` with extra shadow field `isAdmin: true` (`hasOnly` fails).
4. Create `/signalRooms/123456` with spoofed `createdAt` timestamp != `request.time`.
5. Update `/signalRooms/123456` to mutate immutable `monitorId` or `createdAt`.
6. Update `/signalRooms/123456` after `status` is already `'closed'`.
7. Create `/signalRooms/999999/peers/p1234` when room `999999` does not exist or is `'closed'`.
8. Create `/signalRooms/123456/peers/p1234` skipping directly to `status: 'offered'` or injecting `offerSdp`.
9. Create `/signalRooms/123456/peers/p1234` with oversized `peerLabel` (> 80 chars).
10. Update `/signalRooms/123456/peers/p1234` from `'joining'` directly to `'answered'` (state shortcutting).
11. Update `/signalRooms/123456/peers/p1234` with `offerSdp` > 32768 chars or > 30 ICE candidates.
12. Update `/signalRooms/123456/peers/p1234` after `status` reached `'rejected'` or `'closed'`.
