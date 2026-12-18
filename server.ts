import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { SignalingRegistry } from './src/shared/signaling.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface SignalMessage {
  type: string;
  code?: string;
  peerId?: string;
  peerLabel?: string;
  sessionId?: string;
  requestId?: string;
  on?: boolean;
  error?: string;
  sdp?: unknown;
  candidate?: unknown;
  payload?: unknown;
  status?: unknown;
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws/signal') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  const registry = new SignalingRegistry();
  const monitors = new Map<string, WebSocket>();
  const viewers = new Map<
    string,
    { ws: WebSocket; monitorId: string | null; relayActive: boolean }
  >();
  const aliveSockets = new WeakMap<WebSocket, boolean>();

  function sendJson(ws: WebSocket | undefined, payload: Record<string, unknown>) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      if (aliveSockets.get(client) === false) {
        client.terminate();
        continue;
      }
      aliveSockets.set(client, false);
      try {
        client.ping();
      } catch {
        // ignore closed socket
      }
    }
  }, 25_000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws) => {
    const clientId = crypto.randomBytes(8).toString('hex');
    let role: 'monitor' | 'viewer' | null = null;
    aliveSockets.set(ws, true);

    ws.on('pong', () => {
      aliveSockets.set(ws, true);
    });

    ws.on('message', (raw, isBinary) => {
      aliveSockets.set(ws, true);

      // Binary frame envelopes from Monitor -> all relay-active viewers for this monitor
      if (isBinary) {
        if (role !== 'monitor') return;
        for (const viewer of viewers.values()) {
          if (
            viewer.monitorId === clientId &&
            viewer.relayActive &&
            viewer.ws.readyState === WebSocket.OPEN
          ) {
            viewer.ws.send(raw, { binary: true });
          }
        }
        return;
      }

      let msg: SignalMessage;
      try {
        msg = JSON.parse(String(raw)) as SignalMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong' });
        return;
      }

      if (msg.type === 'monitor:register') {
        role = 'monitor';
        monitors.set(clientId, ws);
        if (typeof msg.code === 'string') {
          registry.registerMonitor(clientId, msg.code);
        }
        sendJson(ws, { type: 'monitor:registered', code: msg.code ?? null });
        return;
      }

      if (msg.type === 'viewer:join') {
        role = 'viewer';
        const code = typeof msg.code === 'string' ? msg.code.trim() : '';
        const monitorId = registry.resolveMonitorByCode(code);
        const monitorWs = monitorId ? monitors.get(monitorId) : undefined;
        if (!monitorId || !monitorWs || monitorWs.readyState !== WebSocket.OPEN) {
          sendJson(ws, {
            type: 'pair:error',
            error:
              'No active monitor found for that 6-digit code. Make sure both devices are open to the exact same app URL (not dev preview on one and Shared App on the other) and check the code on your camera device.',
          });
          return;
        }
        viewers.set(clientId, { ws, monitorId, relayActive: false });
        sendJson(monitorWs, {
          type: 'viewer:join',
          peerId: clientId,
          code,
          peerLabel: typeof msg.peerLabel === 'string' ? msg.peerLabel : 'Wi-Fi Viewer',
        });
        return;
      }

      if (role === 'monitor') {
        if (msg.type === 'relay:status' && !msg.peerId) {
          for (const viewer of viewers.values()) {
            if (viewer.monitorId === clientId && viewer.relayActive) {
              sendJson(viewer.ws, { type: 'status', payload: msg.payload });
            }
          }
          return;
        }

        const peerId = typeof msg.peerId === 'string' ? msg.peerId : '';
        const viewerEntry = viewers.get(peerId);
        if (!viewerEntry || viewerEntry.monitorId !== clientId) return;

        if (msg.type === 'monitor:pair_reject') {
          sendJson(viewerEntry.ws, {
            type: 'pair:error',
            error: msg.error || 'Pairing rejected by monitor.',
          });
        } else if (msg.type === 'signal:offer') {
          sendJson(viewerEntry.ws, {
            type: 'signal:offer',
            peerId,
            sessionId: msg.sessionId,
            sdp: msg.sdp,
          });
        } else if (msg.type === 'signal:ice') {
          sendJson(viewerEntry.ws, {
            type: 'signal:ice',
            peerId,
            candidate: msg.candidate,
          });
        } else if (msg.type === 'relay:status') {
          sendJson(viewerEntry.ws, {
            type: 'status',
            payload: msg.payload,
          });
        } else if (msg.type === 'relay:torch_result') {
          sendJson(viewerEntry.ws, {
            type: 'torch:result',
            requestId: msg.requestId,
            status: msg.status,
            error: msg.error,
          });
        } else if (msg.type === 'monitor:revoke') {
          sendJson(viewerEntry.ws, { type: 'session:revoked' });
          viewerEntry.relayActive = false;
        }
        return;
      }

      if (role === 'viewer') {
        const viewerEntry = viewers.get(clientId);
        if (!viewerEntry?.monitorId) return;
        const monitorWs = monitors.get(viewerEntry.monitorId);
        if (!monitorWs) return;

        if (msg.type === 'signal:answer') {
          sendJson(monitorWs, {
            type: 'signal:answer',
            peerId: clientId,
            sdp: msg.sdp,
          });
        } else if (msg.type === 'signal:ice') {
          sendJson(monitorWs, {
            type: 'signal:ice',
            peerId: clientId,
            candidate: msg.candidate,
          });
        } else if (msg.type === 'relay:activate') {
          viewerEntry.relayActive = true;
          sendJson(monitorWs, {
            type: 'relay:activate',
            peerId: clientId,
          });
          sendJson(ws, { type: 'relay:ready' });
        } else if (msg.type === 'relay:torch_set') {
          sendJson(monitorWs, {
            type: 'relay:torch_set',
            peerId: clientId,
            requestId: msg.requestId,
            on: msg.on,
          });
        } else if (msg.type === 'relay:leave') {
          viewerEntry.relayActive = false;
          sendJson(monitorWs, {
            type: 'viewer:left',
            peerId: clientId,
          });
        }
      }
    });

    ws.on('close', () => {
      if (role === 'monitor') {
        monitors.delete(clientId);
        registry.unregisterMonitor(clientId);
        for (const viewer of viewers.values()) {
          if (viewer.monitorId === clientId && viewer.relayActive) {
            sendJson(viewer.ws, { type: 'session:revoked' });
          }
        }
      } else if (role === 'viewer') {
        const viewerEntry = viewers.get(clientId);
        if (viewerEntry?.monitorId && viewerEntry.relayActive) {
          const monitorWs = monitors.get(viewerEntry.monitorId);
          sendJson(monitorWs, { type: 'viewer:left', peerId: clientId });
        }
        viewers.delete(clientId);
      }
    });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const binaryRoots = isProduction
    ? [path.resolve(process.cwd(), 'dist'), path.resolve(process.cwd(), 'public')]
    : [path.resolve(process.cwd(), 'public')];

  const binaryMimeByExt: Record<string, string> = {
    '.onnx': 'application/octet-stream',
    '.wasm': 'application/wasm',
    '.mjs': 'text/javascript; charset=utf-8',
  };

  for (const mount of ['/models', '/ort']) {
    app.use(mount, (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.status(405).type('text/plain').send('Method not allowed.');
        return;
      }
      const relPath = req.originalUrl.split('?')[0].replace(/^\/+/, '');
      for (const rootDir of binaryRoots) {
        const candidate = path.resolve(rootDir, relPath);
        if (!candidate.startsWith(rootDir + path.sep)) continue;
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          const ext = path.extname(candidate).toLowerCase();
          const mime = binaryMimeByExt[ext] || 'application/octet-stream';
          res.setHeader('Content-Type', mime);
          res.setHeader('Cache-Control', 'no-cache');
          res.sendFile(candidate);
          return;
        }
      }
      if (mount === '/ort') {
        const ortDistDir = path.resolve(process.cwd(), 'node_modules/onnxruntime-web/dist');
        const ortRelPath = relPath.replace(/^ort\/+/, '');
        if (ortRelPath) {
          const ortCandidate = path.resolve(ortDistDir, ortRelPath);
          if (
            ortCandidate.startsWith(ortDistDir + path.sep) &&
            fs.existsSync(ortCandidate) &&
            fs.statSync(ortCandidate).isFile()
          ) {
            const ext = path.extname(ortCandidate).toLowerCase();
            const mime = binaryMimeByExt[ext] || 'application/octet-stream';
            res.setHeader('Content-Type', mime);
            res.setHeader('Cache-Control', 'no-cache');
            res.sendFile(ortCandidate);
            return;
          }
        }
      }
      res.status(404).type('text/plain').send('Offline asset not found.');
    });
  }

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Local Nest server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
