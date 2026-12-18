# Local Nest — On-Device Camera & Baby Monitor

Local Nest turns any spare phone, tablet, or laptop into a private nursery camera and lets you watch live from another browser—without cloud video storage, accounts, or subscriptions. AI person detection, motion analysis, and audio metering all run locally on your camera device using **YOLO26n** (`onnxruntime-web` via WebGPU or WASM), and live video/audio streams directly peer-to-peer over **WebRTC**.

> 🚀 **Run the App Instantly:** [Access Local Nest Live](https://ali-jayyad.github.io/baby-monitor/)

---

## Mobile Screenshots

<table>
  <tr>
    <td align="center">
      <img src="docs/screenshots/mobile-monitor.png" width="230" alt="Nursery Monitor running live on mobile" /><br />
      <sub><b>1. Nursery Monitor (Camera Phone)</b><br />Live crib preview, sound &amp; motion meters, flashlight &amp; dimmer</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/mobile-pairing.png" width="230" alt="Companion QR code and 6-digit pairing on mobile" /><br />
      <sub><b>2. QR &amp; 6-Digit Pairing</b><br />One-time expiring pairing code &amp; shareable viewer link</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/mobile-viewer-pair.png" width="230" alt="Viewer pairing screen with one-tap reconnect" /><br />
      <sub><b>3. Viewer Quick Reconnect</b><br />QR scanner, code entry &amp; remembered last camera card</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/screenshots/mobile-viewer.png" width="230" alt="Connected Parent Viewer live stream on mobile" /><br />
      <sub><b>4. Companion Live View</b><br />WebRTC P2P feed, person box, PiP, Nightstand &amp; Lullabies</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/mobile-sleep-timeline.png" width="230" alt="Sleep and Activity Insights timeline on mobile" /><br />
      <sub><b>5. Sleep &amp; Activity Insights</b><br />Quiet sleep total, longest stretch, wake/stir count &amp; timeline bar</sub>
    </td>
    <td align="center">
      <img src="docs/screenshots/mobile-nightstand.png" width="230" alt="Nightstand dimmed bedside clock mode on mobile" /><br />
      <sub><b>6. Nightstand Bedside Mode</b><br />Low-glare clock, VOX audio squelch &amp; auto-wake on cry/motion</sub>
    </td>
  </tr>
</table>

---

## Key Features

- **100% On-Device AI Detection:** Runs YOLO26n (`640×640`) locally in a Web Worker using WebGPU when available or SIMD multi-threaded WASM as fallback.
- **Sleep & Activity Insights:** Tracks rolling overnight *Quiet sleep*, *Stirring*, *Active*, and *Crying* stretches locally in browser storage with longest quiet stretch and wake/stir summaries.
- **Nightstand Mode & VOX Squelch:** Dims the parent viewer into a low-glare bedside clock with customizable VOX noise squelch gating and optional auto-wake to reveal live video when baby stirs or cries.
- **Bedside Controls, Lullabies & PiP:** Streamlined mobile controls (*Listen*, *Hold to talk*, *Alerts*, *Nightstand*, *Flashlight*, *Lullaby* tracks with sleep timer, *Picture-in-Picture*, *Full screen*, and *Snapshot*) plus custom ROI zones, heat map, person boxes, and 1x/1.5x/2x zoom.
- **Offline & iPhone Safari Ready:** Downloads the app shell, YOLO26n model, and ONNX runtime (~25–39 MB depending on WASM/WebGPU) into browser storage so it boots and monitors even offline or from iOS Home Screen.
- **Zero-Account Ephemeral Pairing:** Connect devices in seconds using a rotating 6-digit pairing code, QR scan, or remembered last camera bookmark—temporary Firebase handshake records auto-delete once peer-to-peer streaming starts.

---

## How to Use

### 1. Set Up the Camera Device (**Monitor** tab)
1. Open the app in Safari (iOS) or Chrome/Edge/Firefox on the device watching the room.
2. *(Optional for iPhone offline use)* Tap **Download offline files** under **Offline storage & iPhone app**, then use Safari's **Share → Add to Home Screen**.
3. Tap **Start monitor** and grant camera (and microphone if you want audio levels/listen-in) permission.
4. Keep the Monitor device plugged in and tap **Dim screen** to lower glow while keeping the camera active; open **Companion** to reveal the temporary 6-digit pairing code and QR code.

### 2. Connect From Your Phone (**Viewer** tab)
1. Open the same app URL on your second phone or laptop.
2. Switch to **Viewer** and either **Scan QR code**, enter the **6-digit pairing code**, or tap the remembered **Reconnect to last camera** card.
3. Once connected, tap **Room sound** to listen (with optional VOX squelch), tap/hold **Push to talk**, toggle **Alerts** for bedside chimes and browser notifications, launch **Nightstand** beside your bed, or control soothing **Lullaby** audio and **Flashlight** remotely.

> **Network tip:** Pairing works directly peer-to-peer over WebRTC STUN across the same Wi-Fi and networks where NAT traversal is permitted.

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
