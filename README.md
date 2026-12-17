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

## Security & Privacy Guarantee for Parents

Local Nest is built from the ground up with a **"Zero-Cloud Video, Zero-Subscription, Maximum Privacy"** security architecture. We know that privacy is paramount when monitoring your child, which is why Local Nest guarantees:

1. **Your Video & Audio Never Leave Your Devices:** 
   - All AI person detection, motion heat mapping, and audio metering run **100% locally** on the camera (Monitor) device using on-device WebGPU / WASM (`YOLO26n`).
   - No video frames, audio recordings, or snapshots are ever uploaded to cloud servers, third-party storage, or databases.
2. **Encrypted Direct Peer-to-Peer Connection:**
   - Once paired, your live video and audio stream **directly** between the nursery phone and viewer device via WebRTC.
   - All streams and remote commands are secured with **military-grade DTLS-SRTP end-to-end encryption**.
3. **Ephemeral Pairing & Automatic Cleanup:**
   - Connection pairing uses short-lived, cryptographically secure 6-digit codes generated via `crypto.getRandomValues()` that expire after **5 minutes**.
   - Temporary signaling metadata in Firebase is automatically and permanently deleted the moment your direct P2P connection establishes.
4. **Strict Firestore Security Rules (`firestore.rules`):**
   - **No Room Enumeration:** Attackers cannot list or scan active pairing codes (`allow list: if false`).
   - **State Machine Protection:** Signaling handshakes follow a strict, unbypassable state machine (`joining → offered → answered → connected`) with strict payload size limits and type validation.
5. **Instant Remote Revocation:**
   - You maintain absolute control from the Monitor screen: you can view active paired devices and revoke access or disconnect any viewer instantly with a single tap.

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
