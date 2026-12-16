import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REQUIRED_OFFLINE_ASSETS,
  buildOfflineBypassUrl,
  extractHtmlTitle,
  getRequiredOfflineAssets,
  isPoisonedHtmlBlob,
  isPoisonedHtmlResponse,
  isValidAppShellHtml,
  normalizeCachePathname,
  summarizeHtmlDiagnostic,
  summarizeOfflineState,
} from './offlineCache';

test('normalizeCachePathname strips origin and query parameters', () => {
  assert.equal(
    normalizeCachePathname('https://example.com/models/yolo26n.onnx?v=123'),
    '/models/yolo26n.onnx',
  );
  assert.equal(normalizeCachePathname('/'), '/');
});

test('getRequiredOfflineAssets selects single ONNX runtime matching WebGPU vs WASM', () => {
  const wasmAssets = getRequiredOfflineAssets({ webgpu: false });
  const webgpuAssets = getRequiredOfflineAssets({ webgpu: true });
  assert.equal(wasmAssets.some((a) => a.path.endsWith('ort-wasm-simd-threaded.wasm')), true);
  assert.equal(wasmAssets.some((a) => a.path.endsWith('.jsep.wasm')), false);
  assert.equal(webgpuAssets.some((a) => a.path.endsWith('.jsep.wasm')), true);
  assert.equal(webgpuAssets.some((a) => a.path.endsWith('ort-wasm-simd-threaded.wasm')), false);
});

test('summarizeOfflineState detects missing vs fully cached offline bundle', () => {
  const partial = summarizeOfflineState([
    'https://example.com/',
    'https://example.com/models/yolo26n.onnx?__WB_REVISION__=abc',
  ]);
  assert.equal(partial.cachedCount, 2);
  assert.equal(partial.totalCount, REQUIRED_OFFLINE_ASSETS.length);
  assert.equal(partial.allReady, false);

  const full = summarizeOfflineState(
    REQUIRED_OFFLINE_ASSETS.map((asset) => `https://example.com${asset.path}`),
  );
  assert.equal(full.cachedCount, REQUIRED_OFFLINE_ASSETS.length);
  assert.equal(full.missingAssets.length, 0);
  assert.equal(full.allReady, true);
  assert.ok(full.totalApproxMb < 30);
});

test('isPoisonedHtmlResponse and isPoisonedHtmlBlob flag HTML sign-in pages on binary assets only', async () => {
  const htmlResp = new Response('<!doctype html><html><body>Sign in</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
  assert.equal(await isPoisonedHtmlResponse('/', htmlResp), false);
  assert.equal(await isPoisonedHtmlResponse('/models/yolo26n.onnx', htmlResp), true);

  const octetHtmlResp = new Response('  <HTML><head></head></HTML>', {
    status: 200,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  assert.equal(await isPoisonedHtmlResponse('/models/yolo26n.onnx', octetHtmlResp), true);

  const validModelResp = new Response(new Uint8Array([0x08, 0x09, 0x12, 0x07]), {
    status: 200,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  assert.equal(await isPoisonedHtmlResponse('/models/yolo26n.onnx', validModelResp), false);

  const htmlBlob = new Blob(['<!DOCTYPE html><html></html>'], { type: 'application/octet-stream' });
  assert.equal(await isPoisonedHtmlBlob('/ort/ort-wasm-simd-threaded.wasm', htmlBlob, 'application/octet-stream'), true);

  const binaryBlob = new Blob([new Uint8Array([0x00, 0x61, 0x73, 0x6d])], { type: 'application/wasm' });
  assert.equal(await isPoisonedHtmlBlob('/ort/ort-wasm-simd-threaded.wasm', binaryBlob, 'application/wasm'), false);

  assert.equal(extractHtmlTitle('<html><head><title>Sign in - Google Accounts</title></head></html>'), 'Sign in - Google Accounts');
  assert.equal(extractHtmlTitle('<html><body>no title</body></html>'), null);
});

test('isValidAppShellHtml, summarizeHtmlDiagnostic, and buildOfflineBypassUrl behave strictly', () => {
  assert.equal(
    isValidAppShellHtml('<!doctype html><html><head><title>Local Nest — Monitor</title></head><body><div id="root"></div></body></html>'),
    true,
  );
  assert.equal(
    isValidAppShellHtml('<!doctype html><html><body><script>location.href="/auth"</script></body></html>'),
    false,
  );
  assert.equal(
    isValidAppShellHtml('<!doctype html><html><head><title>Sign in</title></head><body><div id="root"></div></body></html>'),
    false,
  );

  assert.equal(
    summarizeHtmlDiagnostic('<html><head><title>Google Auth</title></head></html>', 200),
    'received "Google Auth"',
  );
  assert.equal(
    summarizeHtmlDiagnostic('<html><body><p>Please sign in to continue</p></body></html>', 200),
    'HTTP 200: "Please sign in to continue"',
  );
  assert.equal(
    summarizeHtmlDiagnostic('<html><script>x=1</script></html>', 200, 'https://example.com/_auth/login'),
    'HTTP 200 at /_auth/login',
  );

  assert.equal(buildOfflineBypassUrl('/'), '/?offline_dl=1');
  assert.equal(buildOfflineBypassUrl('/models/yolo26n.onnx'), '/models/yolo26n.onnx?offline_dl=1');
  assert.equal(buildOfflineBypassUrl('/assets/index-abc.js'), '/assets/index-abc.js?offline_dl=1');
  assert.equal(buildOfflineBypassUrl('/manifest.webmanifest'), '/manifest.webmanifest');
  assert.equal(buildOfflineBypassUrl('/@vite-plugin-pwa/pwa-entry-point-loaded'), '/@vite-plugin-pwa/pwa-entry-point-loaded');
  assert.equal(buildOfflineBypassUrl('/node_modules/.vite/deps/react.js?v=123'), '/node_modules/.vite/deps/react.js?v=123');
});


