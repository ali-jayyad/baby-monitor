# Local Nest — On-Device Camera & Baby Monitor

Local Nest turns any spare phone, tablet, or laptop into a private nursery camera and lets you watch live from another browser—without cloud video storage, accounts, or subscriptions. AI person detection, motion analysis, and audio metering all run locally on your camera device using **YOLO26n** (`onnxruntime-web` via WebGPU or WASM), and live video/audio streams directly peer-to-peer over **WebRTC**.

---

## Key Features

- **100% On-Device AI Detection:** Runs YOLO26n (`640×640`) locally in a Web Worker using WebGPU when available or SIMD multi-threaded WASM as fallback.
- **Motion Heat Map & Nursery Status:** Highlights movement zones on the live feed and summarizes activity (*Quiet*, *Stirring*, *Active*) alongside live visual sound and motion meters.
- **Bedside Viewer Controls & Push-to-Talk:** Streamlined primary controls (*Listen*, *Hold to talk*, *Alerts*, *Flashlight*, *Full screen*) with display toggles (*Zoom 1x/1.5x/2x*, *Heat map*, *Person boxes*, *Confidence labels*, *Stream stats*, and *Save snapshot*).
- **Offline & iPhone Safari Ready:** Downloads the app shell, YOLO26n model, and ONNX runtime (~25–39 MB depending on WASM/WebGPU) into browser storage so it boots and monitors even offline or from iOS Home Screen.
- **Zero-Account Ephemeral Pairing:** Connect devices in seconds using a rotating 6-digit pairing code, QR scan, or copyable pairing link—temporary Firebase handshake records auto-delete once peer-to-peer streaming starts.

---

## How to Use

### 1. Set Up the Camera Device (**Monitor** tab)
1. Open the app in Safari (iOS) or Chrome/Edge/Firefox on the device watching the room.
2. *(Optional for iPhone offline use)* Tap **Download offline files** under **Offline storage & iPhone app**, then use Safari's **Share → Add to Home Screen**.
3. Tap **Start Monitor** and grant camera (and microphone if you want audio levels/listen-in) permission.
4. Keep the Monitor device plugged in and open on screen; the app creates a temporary 6-digit pairing code and QR code.

### 2. Connect From Your Phone (**Viewer** tab)
1. Open the same app URL on your second phone or laptop.
2. Switch to **Viewer** and either **Scan QR Code**, enter the **6-digit code**, or paste the pairing link.
3. Once connected, tap **Listen** to unmute nursery audio, press and hold **Hold to talk** to speak to the camera phone, toggle **Alerts** for bedside chime/notifications on sound or person detection, or tap **Flashlight** to remotely illuminate the room (on supported mobile cameras).

> **Network tip:** Pairing works across devices on the same Wi-Fi and across different networks when NAT allows direct WebRTC P2P (via STUN). Strict corporate/carrier symmetric NATs or Wi-Fi AP client isolation may block direct P2P without a TURN relay.

---

## Security & Privacy Architecture

Local Nest is designed so **your camera feed never touches a cloud server**:

### 1. Direct End-to-End Encrypted Media (No Cloud Video)
- **Local inference only:** Camera frames stay inside the Monitor device's browser memory for YOLO26n detection and motion heat-map calculation.
- **DTLS-SRTP WebRTC streams:** Video, audio, flashlight control commands, and telemetry travel peer-to-peer between your Monitor and Viewer browsers using mandatory WebRTC encryption (**DTLS** for data/keys and **SRTP** for media).
- **No media on servers:** Snapshots are saved directly to your viewing device; no video frames, audio clips, or images are uploaded to Firebase or any backend.

### 2. Ephemeral, Strictly Locked Signaling (`firestore.rules`)
- When pairing over Firebase Firestore, **only** temporary WebRTC handshake metadata (SDP offer/answer and ICE network candidates) passes through `/signalRooms/{code}/peers/{peerId}`.
- **Auto-deleted after P2P connects:** As soon as the direct WebRTC connection opens (or if pairing times out, fails, rotates, or disconnects), Local Nest automatically deletes the temporary peer and rotated room documents from Firestore so nothing stays stored unnecessarily.
- **No room scanning (`allow list: if false`):** Clients cannot list or enumerate `/signalRooms`, so attackers cannot query for active 6-digit codes.
- **Strict schema & state machine:** `firestore.rules` enforces exact field allowlists (`hasOnly`), bounded payload sizes (`<= 32 KB` SDP, `<= 30` ICE candidates, `<= 80` char device labels), server-verified timestamps (`request.time`), and a forward-only handshake state machine (`joining → offered → answered → connected`). Closed or rejected peer entries cannot be reopened or modified.

### 3. Pairing Safeguards (`src/shared/pairing.ts`)
- **CSPRNG codes & rotation:** Pairing codes are generated with `crypto.getRandomValues`, compared in constant time, expire after **5 minutes**, and rotate automatically after a successful pair.
- **Rate limiting & caps:** Pairing attempts are rate-limited to **10 attempts/minute**, each Monitor allows at most **4 simultaneous viewers**, and sessions expire after **8 hours**.
- **Instant revocation:** From the Monitor screen, you can view connected viewers and revoke access immediately at any time.

### Important Security Notes
- Anyone who sees or receives your active 6-digit code or QR code within its **5-minute** validity window can request to connect—keep the Monitor screen private and revoke any unfamiliar viewer if needed.
- On static hosts like GitHub Pages, only Firebase Firestore signaling + direct P2P WebRTC are active (the optional `/ws/signal` Node WebSocket relay in `server.ts` is not used on static hosting).

---

## Running Locally & Deploying to GitHub Pages

### Local Development
```bash
npm install
npm run dev
```

### Static Production Build
```bash
npm run build
```

### Automatic GitHub Pages Hosting
This repository includes `.github/workflows/deploy-pages.yml`:
1. Push to a public GitHub repository on `main` (or `master`).
2. In your repository, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The workflow automatically configures `VITE_BASE_PATH` for your repository (`/` for `<username>.github.io` or `/<repo-name>/` for project repos), builds `dist/`, and deploys it to GitHub Pages over HTTPS.
