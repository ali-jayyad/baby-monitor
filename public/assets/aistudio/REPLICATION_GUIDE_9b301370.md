# Local Nest: Functionality and Replication Guide

This document describes the behavior implemented by this repository as a product and as a system. It is intended to help recreate the app in another codebase. It supplements the source; the protocol and implementation details below reflect the current implementation and are not a generic baby-monitor design.

## 1. Product summary

Local Nest is an Android-first, foreground-only camera monitor. One Android phone owns the rear camera, optionally runs an offline YOLO26n object detector, and serves a paired web viewer to other devices on the same private network. A local-only Wi-Fi hotspot can be created when there is no router. The app has no account, cloud service, remote relay, recording, microphone, or internet runtime dependency.

The system has two clients:

- **Phone app:** configure monitoring, see the live preview, choose detection filters and video behavior, manage the hotspot and network address, pair/revoke viewers, and control the camera flashlight.
- **Browser companion:** pair with a short code, view the phone's latest JPEG frames with matching detection boxes, inspect stream/detection metrics, and toggle the phone flashlight. Labels can be hidden locally and the viewer can be expanded/fullscreen.

The phone must remain visible in the foreground while monitoring. Moving the app to the background stops capture, closes the server and hotspot, and revokes paired sessions. Bringing it back attempts to resume capture, but network pairing must be redone.

## 2. User flows

### Start monitoring

1. The app loads saved preferences, attaches native event listeners, and discovers a private IPv4 LAN address. It hosts the companion page whenever a usable address is available, even before camera monitoring starts.
2. The user taps **Start monitor**. Android grants camera permission and, on Android 17+, local-network permission. The Flutter controller sends the detection threshold and camera configuration to the native Android activity, then starts CameraX.
3. CameraX uses the rear camera. As soon as the stream runs, the UI shows the latest image, a LIVE indicator, approximate video FPS, and (when ready) detection rate. Model loading is asynchronous; the video can start while the model loads.
4. **Stop monitor** unbinds camera capture, clears the preview and torch state, resets metrics, and revokes all paired companion sessions.

Camera start failure is shown in an error notice and leaves the app in standby. Model load/inference failure is a non-fatal detection notice: video continues without boxes.

### Change detection and video behavior

The **Detection** tab contains:

- **Object detection:** on/off. Off bypasses inference and streams video only.
- **Detection speed:** Accurate (640 input) or Fast (320 input), shown only if a Fast model is bundled. Accurate is default. Smaller input is faster but can miss small/distant objects.
- **Boxes:** Smooth video (default) attaches the latest completed detection to full-rate video; boxes can trail motion. Exact sync waits for inference on each frame; video FPS becomes detector-limited.
- **Video resolution:** Low 320×240, Medium 640×480 (default), High 1280×720. Changing size restarts a running camera briefly.
- **Camera frame rate:** Auto (default, allows exposure to slow down in dim light) or Fixed 30 fps (when CameraX reports support; otherwise falls back to Auto). Changing mode restarts the camera.
- Three independent class-group switches: Person, Household items, and Office items.
- Minimum confidence slider, 10%–95%, default 40%.

Group and confidence filters are applied to native detection results in Dart, locally and before frames are exposed through the LAN API. Changing them immediately refilters the cached image's labels. Filters do not change model compute cost.

Supported COCO labels:

| Group | Labels |
|---|---|
| Person | person |
| Household items | bottle, cup, chair, couch, potted plant, bed, dining table, tv, microwave, refrigerator |
| Office items | laptop, mouse, keyboard, cell phone, book, clock, scissors |

Only entries whose native class ID and class name both match this allowlist can appear. Other model classes are dropped.

### Pair a browser companion

1. Phone and viewer device join the same reachable Wi-Fi/LAN, or the phone user taps **Create hotspot** and gives the viewer device the displayed Android-selected Wi-Fi name and password. The viewer should stay connected even if the Wi-Fi reports “No internet.”
2. In **Companion**, scan the QR code or enter the displayed exact `http://IP:port/` URL. The QR encodes only the URL.
3. Enter the phone's six-digit code. Pairing succeeds once, rotates the code, and gives the browser an eight-hour bearer session. The browser retains this token only in memory; reloading requires pairing again.
4. The companion list shows the peer address, active/inactive indication and revoke action. Phone controls can revoke one session or all sessions. Stop monitoring also revokes all sessions.

The code expires after five minutes and can be manually regenerated. There can be four paired sessions. Pair attempts are globally limited to ten per minute. A network/address or port change revokes sessions and requires the new URL/code.

### Hotspot and network management

The optional hotspot uses Android's public local-only hotspot API. Android chooses its SSID/password; both are shown only on the phone and held in memory. It does not provide cellular internet. On Android 13+, nearby Wi-Fi permission is needed. Android 8–12 require precise location permission and Location enabled, although the app does not read location. Starting a hotspot may disconnect the phone's current Wi-Fi. Backgrounding or stopping the hotspot closes it and disconnects viewers.

The app checks network interfaces every three seconds and serves only on private IPv4 Wi-Fi/Ethernet/AP interfaces, excluding cellular, VPN and loopback. While hotspot mode is active it avoids upstream interfaces so it advertises the hotspot address, not a concurrent Wi-Fi/Ethernet address. IP changes stop/rebind the HTTP server and revoke pairings. A refresh action and editable port are provided; valid ports are 1024–65535 (default 8080).

### Flashlight

The phone and browser flashlight controls share the same CameraX torch command. The control is disabled if the camera is stopped, the hardware lacks a flash, or an earlier command is pending. The UI updates from CameraX-confirmed state, never from an optimistic toggle. Browser status polling also refreshes the observed state.

## 3. Screens and interaction model

The Flutter app is a dark Material 3 single-page layout with a bottom navigation bar and three tabs. Content is constrained to 840 px on wide displays, scrolls vertically, and tab changes reset the list position.

### Monitor

- Brand title and LIVE/STANDBY chip.
- Short introductory copy and 4:3 placeholder until the first frame; then a live image/box canvas with FPS and detector rate.
- Start/Stop button and flashlight button.
- On-device detection summary and quick group FilterChips; Edit opens Detection tab.
- Companion count and link to Companion tab.
- Global notices for camera/network errors and nonfatal detection errors.

### Detection

- Intro copy explaining that labels are saved locally.
- Detection toggle; conditional model speed and overlay controls.
- Resolution and frame-rate segmented buttons.
- Group toggles, each listing its labels.
- Confidence slider.
- Note that classes are filtered from model output rather than retrained.

### Companion

- Instructions for same-Wi-Fi or direct hotspot use.
- Hotspot status/credentials and create/stop action.
- Network errors and, when available, QR, selectable URL, copy action, one-time code and regenerate action.
- Paired companion list, individual revoke, revoke-all.
- Trusted-network/unencrypted HTTP warning; network refresh and port editing.

### Browser companion

The static page is responsive and dependency-free, served directly from `assets/companion/`. It provides a pairing form before authentication. Once paired it shows connection state, video canvas, metrics, flashlight status/control, optional label visibility, reconnect/error messaging, and Full screen/Exit full screen. It uses the Fullscreen API where available and a viewport-filling expanded layout fallback otherwise. Escape exits. The image and detections are drawn into one canvas so resizing/letterboxing does not misalign the boxes.

## 4. Architecture and data flow

### Major components

| Component | Responsibility |
|---|---|
| `lib/main.dart` | Flutter UI, preview decode/painter, screen interactions |
| `lib/src/monitor_controller.dart` | Preferences, app lifecycle, native camera bridge, filtering, network discovery, server/pairing coordination |
| `lib/src/detection.dart` | Supported COCO ID/name allowlist, group mapping, threshold filtering, immutable frame model |
| `lib/src/pairing.dart` | One-time pairing code and in-memory session lifecycle/rate limit |
| `lib/src/lan_server.dart` | HTTP static app hosting, API authentication, frame transport and security checks |
| `lib/src/hotspot_controller.dart` | Flutter side of hotspot state and platform channel |
| `MainActivity.kt` | CameraX capture, image conversion/JPEG, YOLO inference, torch, camera permissions and lifecycle |
| `LocalHotspot.kt` | Native local-only hotspot permission flow, reservation ownership and credentials |
| `assets/companion/` | Browser HTML/CSS/JS source, served unchanged |
| `assets/models/` | Offline YOLO models and metadata |

### Camera and inference pipeline

CameraX is the sole camera owner; the app does not create a second plugin camera preview. It binds rear-camera `ImageAnalysis` to the visible Activity lifecycle, asks CameraX for upright RGBA frames and uses `STRATEGY_KEEP_ONLY_LATEST`. The negotiated image is scaled to the selected output size if needed.

Two single-thread workers separate video from inference:

1. The video/analyzer worker copies RGBA data to a reusable bitmap, packing row padding when necessary, then JPEG encodes (quality 70; quality 60 above 640×480).
2. The inference worker exclusively loads/runs/disposes the YOLO model. It requests GPU with automatic CPU fallback. Model creation and use remain on the same worker for delegate thread affinity.
3. A platform-channel acknowledgment gate allows one frame outstanding to Flutter. Extra frames are dropped rather than queued. A separate inference-busy gate prevents the input bitmap being reused while the model reads it.
4. Flutter emits the latest immutable `MonitorFrame` into a shared notifier and frame signal. The preview decodes only the latest image with at most one decode in flight. The server reuses the same frame/envelope for all clients.

**Smooth mode:** the video worker never waits for inference. When the inference worker is free, a frame is copied for detection; each outgoing image carries the latest finished detection. Metadata includes the capture timestamp of that detection. Results older than two seconds or from a previous camera/model generation are discarded.

**Exact mode:** the frame waits for its own inference before being emitted. While the model loads or has failed, frames still emit without boxes.

Frames and detections include processing timings and rate data. Video FPS is the smoothed incoming frame rate measured in Flutter; detection FPS is the native completed-inference rate. These are not cross-device latency measurements.

The bundled model is YOLO26n w8a32, 640×640, with an optional 320×320 variant. Its native predictor handles preprocessing, decoding and suppression. Native `Box` IDs/names/coordinates are used; box rectangles are in upright output-image pixels. Rear-camera images are not mirrored.

### Preview rendering

Flutter decodes JPEG with `dart:ui`, keeping one image alive and disposing the previous image. It skips corrupt frames and replaces pending decode work with the newest frame. A `CustomPainter` draws the image and its boxes/labels together, scaling source pixel coordinates to the preview dimensions. The browser follows the same matched-frame principle with a canvas.

### State persistence

SharedPreferences persists detection enablement, resolution, overlay mode, frame-rate mode, detection model choice, enabled group flags, confidence and server port. Defaults are: detection on; all groups on; confidence 0.4; 640×480; smooth overlay; Auto FPS; Accurate model; port 8080. Pairing codes/sessions, hotspot credentials, frames and torch state are memory-only.

## 5. LAN interface and wire format

The server binds a specific private IPv4 address, not all interfaces. It serves the browser static files without authentication and requires a bearer token for all API endpoints other than code pairing.

| Request | Purpose |
|---|---|
| `GET /`, `/app.js`, `/style.css` | Companion UI files |
| `POST /api/v1/pair` | Exchange six-digit code for session token |
| `GET /api/v1/status` | Camera, torch, settings, frame readiness and metrics |
| `GET /api/v1/frame?after=TIMESTAMP` | Long-poll one latest frame (fallback transport) |
| `GET /api/v1/stream` | Preferred continuous latest-only frame stream |
| `POST /api/v1/torch` | Set flashlight and return confirmed status |
| `DELETE /api/v1/session` | Revoke caller's session |

The browser prefers the continuous stream and falls back to frame long-polling after repeated stream errors or unsupported streaming. It polls status every second, reconnects with 0.5–5 second backoff, and holds only one decode in flight. The stream has length-prefixed messages and supports arbitrary network chunk boundaries. It sends a frame, waits for socket backpressure, and then sends the newest available image, so slow viewers skip frames instead of building a delayed queue.

Each stream message is `[4-byte unsigned big-endian envelope length][envelope]`. The envelope is `[4-byte unsigned big-endian JSON metadata length][UTF-8 JSON][JPEG bytes]`. Detection boxes use coordinates in that JPEG. Smooth mode's detection timestamp can precede the frame timestamp; Exact mode's timestamp matches it.

Status includes version, camera/torch state, stream readiness, available transports, model/detection settings, enabled groups, confidence, rates, latest timings, accelerator and user-facing status/error. See [`docs/PROTOCOL.md`](docs/PROTOCOL.md) for field examples, limits, routes, and error semantics.

## 6. Pairing and security behavior

- Pair code: cryptographically secure random six digits, five-minute lifetime; rotates on successful pairing and explicit regeneration.
- Session token: cryptographically secure 256-bit random bearer, held in memory, eight-hour expiry, maximum four sessions.
- Brute-force guard: ten attempts per minute across all remote addresses.
- Host header must equal the exact bound IP and port; foreign Origin is rejected; CORS is not enabled.
- API responses are `no-store`; static app sets a restrictive Content Security Policy. JSON bodies max 2 KiB and have a five-second read timeout.
- A session can hold at most two video streams; at most eight streams total. Server stops stream on revoke/expiry, camera/frame staleness, write stall, or shutdown.
- Port/IP changes and network changes revoke sessions. Stop camera/backgrounding revokes sessions.

Transport is plain HTTP. The bearer code/token/video can be intercepted by someone with access to the LAN. The intended use is a trusted private network; do not expose or forward the server port to the Internet. Pairing is access control, not encryption.

## 7. Android platform requirements

Current manifest uses minimum SDK 26 and target/compile SDK 37. The app needs camera, internet, network-state/Wi-Fi access, local-network permission on Android 17+, and hotspot permissions as described above. It has no audio, media, storage, background service, wake lock, or boot-receiver requirement. The app keeps the screen awake while capturing. Camera and hotspot are stopped when the activity backgrounds; there is no background-monitoring guarantee.

Native Flutter bridge channels:

- `local_nest/camera` method calls include permission check, model listing, configuration, start, stop, frame acknowledgment, threshold update and torch.
- `local_nest/events` carries frame, started/stopped, torch, loading, detection error and fatal error events.
- `local_nest/hotspot` methods cover status, start, stop and upstream-interface detection; `local_nest/hotspot_events` reports state changes.

Replicas on other platforms need substitutes for CameraX, Android local-only hotspot and Android runtime permission behavior; the browser protocol can remain unchanged.

## 8. Replication blueprint

To recreate the behavior, build these layers in order:

1. **Domain state:** enums/settings, COCO class mapping, confidence/group filtering, frame metadata and camera/session status.
2. **Native camera adapter:** one rear camera, latest-only analysis, upright RGBA output, resize/encode, torch capability/state, lifecycle stop/start and frame acknowledgment/backpressure.
3. **Detector adapter:** load offline model independently of the video path; serialize model operations on one worker; support smooth and exact association; keep video functioning on detector errors.
4. **Phone UI:** three screens and flows above; expose explicit busy/error states; persist only user settings; render boxes against the exact displayed frame.
5. **Pairing manager:** expiring one-time code, secure session token, attempt limit, max clients, expiry and individual/global revocation.
6. **LAN server:** bind to discovered private IPv4 only; package browser assets; implement routes and exact message framing; host/origin checks; latest-only stream and pull fallback.
7. **Hotspot adapter:** request OS permissions, own reservation only in foreground, surface credentials locally, rediscover the correct AP address, and tear down safely.
8. **Browser client:** memory-only token, pairing UI, status poll, stream parser, latest-only decode/draw, polling fallback, error/retry handling, torch confirmation and fullscreen fallback.
9. **Lifecycle and network invalidation:** stop capture/server/hotspot and revoke sessions on background; refresh address; restart capture on foreground if it had been running; force re-pair on address changes.

Keep the camera, inference, server and UI loosely coupled through an immutable current-frame object and explicit status/events. The key behavioral invariant is that image pixels and their attached boxes always travel and render together.

## 9. Boundaries and known limitations

- Android-first and foreground-only; no audio, recording, history, account or cloud.
- IPv4 private Wi-Fi/Ethernet/AP only. IPv6-only networks, VPN/cellular interfaces and guest Wi-Fi client isolation are unsupported.
- Not WebRTC: no websocket, SDP, ICE or peer connection. Video is JPEG over HTTP, with expected CPU/bandwidth costs.
- Browser interactive playback has not been fully validated across desktop/mobile browser matrices. Hardware behavior depends on Android/CameraX and the phone's camera/flash capabilities.
- On the previously tested LG VS988 / Android 9, real camera/inference, torch, pairing, unauthorized access, revocation and camera restart were exercised. The project report records an older serial pipeline measurement; current smooth-mode performance is not benchmarked there. See [`docs/TEST_REPORT.md`](docs/TEST_REPORT.md).
- Ultralytics package and model are AGPL-3.0; review license obligations before distributing a derivative.

## 10. Source map

| File | Read for |
|---|---|
| [`lib/main.dart`](lib/main.dart) | UI labels, screen layout, actions and painter |
| [`lib/src/monitor_controller.dart`](lib/src/monitor_controller.dart) | App state, preferences, camera lifecycle and network flow |
| [`lib/src/detection.dart`](lib/src/detection.dart) | Label allowlist and filtering |
| [`lib/src/pairing.dart`](lib/src/pairing.dart) | Pair code/session rules |
| [`lib/src/lan_server.dart`](lib/src/lan_server.dart) | HTTP routes, protocol framing and server checks |
| [`lib/src/hotspot_controller.dart`](lib/src/hotspot_controller.dart) | Flutter hotspot state |
| [`android/app/src/main/kotlin/com/localnest/local_nest/MainActivity.kt`](android/app/src/main/kotlin/com/localnest/local_nest/MainActivity.kt) | CameraX/inference/torch implementation |
| [`android/app/src/main/kotlin/com/localnest/local_nest/LocalHotspot.kt`](android/app/src/main/kotlin/com/localnest/local_nest/LocalHotspot.kt) | Android hotspot lifecycle |
| [`assets/companion/`](assets/companion/) | Browser implementation |
| [`docs/PROTOCOL.md`](docs/PROTOCOL.md) | Exact protocol schema and errors |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Model, transform and transport implementation decisions |

