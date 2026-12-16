import { getAppBasePath, isAppRootPath, withAppBase } from '../shared/basePath';

export interface OfflineAsset {
  path: string;
  label: string;
  approxBytes: number;
}

export const OFFLINE_CACHE_NAME = 'local-nest-offline-v1';
const OFFLINE_IDB_NAME = 'local-nest-offline-idb';
const OFFLINE_IDB_STORE = 'assets';
export const OFFLINE_UPDATED_EVENT = 'local-nest-offline-updated';

const BASE_OFFLINE_ASSETS: readonly OfflineAsset[] = [
  { path: getAppBasePath(), label: 'App shell (HTML)', approxBytes: 4_000 },
  { path: withAppBase('models/yolo26n.onnx'), label: 'YOLO26n ONNX model', approxBytes: 9_942_005 },
  { path: withAppBase('apple-touch-icon.png'), label: 'iOS Home Screen icon', approxBytes: 28_500 },
  { path: withAppBase('pwa-192x192.png'), label: 'App icon (192px)', approxBytes: 32_500 },
  { path: withAppBase('pwa-512x512.png'), label: 'App icon (512px)', approxBytes: 227_000 },
  { path: withAppBase('icon.svg'), label: 'Vector icon', approxBytes: 1_100 },
];

const WASM_RUNTIME_ASSETS: readonly OfflineAsset[] = [
  { path: withAppBase('ort/ort-wasm-simd-threaded.wasm'), label: 'ONNX WASM SIMD core', approxBytes: 14_848_852 },
  { path: withAppBase('ort/ort-wasm-simd-threaded.mjs'), label: 'ONNX WASM loader', approxBytes: 24_738 },
];

const WEBGPU_RUNTIME_ASSETS: readonly OfflineAsset[] = [
  {
    path: withAppBase('ort/ort-wasm-simd-threaded.jsep.wasm'),
    label: 'ONNX WebGPU runtime',
    approxBytes: 29_520_971,
  },
  { path: withAppBase('ort/ort-wasm-simd-threaded.jsep.mjs'), label: 'ONNX WebGPU loader', approxBytes: 47_250 },
];

export function getRequiredOfflineAssets(options?: { webgpu?: boolean }): OfflineAsset[] {
  const runtimeAssets = options?.webgpu ? WEBGPU_RUNTIME_ASSETS : WASM_RUNTIME_ASSETS;
  return [...BASE_OFFLINE_ASSETS, ...runtimeAssets];
}

export const REQUIRED_OFFLINE_ASSETS: readonly OfflineAsset[] = getRequiredOfflineAssets({
  webgpu: false,
});

export interface OfflineCacheSummary {
  cachedCount: number;
  totalCount: number;
  missingAssets: OfflineAsset[];
  allReady: boolean;
  totalApproxMb: number;
  storageKind: 'cache' | 'indexeddb' | 'none';
}

export interface DownloadProgress {
  completedFiles: number;
  totalFiles: number;
  downloadedBytes: number;
  totalBytes: number;
  currentLabel: string;
}

export function normalizeCachePathname(urlOrPath: string): string {
  try {
    const parsed = new URL(urlOrPath, 'http://localhost');
    return parsed.pathname;
  } catch {
    return urlOrPath.split('?')[0] || urlOrPath;
  }
}

export function summarizeOfflineState(
  cachedUrlsOrPaths: readonly string[],
  requiredAssets: readonly OfflineAsset[] = REQUIRED_OFFLINE_ASSETS,
  storageKind: 'cache' | 'indexeddb' | 'none' = 'cache',
): OfflineCacheSummary {
  const cachedSet = new Set(cachedUrlsOrPaths.map(normalizeCachePathname));
  const missingAssets = requiredAssets.filter((asset) => !cachedSet.has(asset.path));
  const totalBytes = requiredAssets.reduce((sum, asset) => sum + asset.approxBytes, 0);

  return {
    cachedCount: requiredAssets.length - missingAssets.length,
    totalCount: requiredAssets.length,
    missingAssets,
    allReady: missingAssets.length === 0,
    totalApproxMb: Math.max(1, Math.round(totalBytes / (1024 * 1024))),
    storageKind,
  };
}

async function detectDeviceWebGpu(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } })
      .gpu;
    if (!gpu) return false;
    const adapter = await gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(OFFLINE_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(OFFLINE_IDB_STORE)) {
        db.createObjectStore(OFFLINE_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB unavailable'));
  });
}

async function idbListKeys(): Promise<string[]> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return [];
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(OFFLINE_IDB_STORE, 'readonly');
      const store = tx.objectStore(OFFLINE_IDB_STORE);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        db.close();
        resolve((req.result as unknown[]).map((k) => String(k)));
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

async function idbPutAsset(path: string, blob: Blob, contentType: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OFFLINE_IDB_STORE, 'readwrite');
    const store = tx.objectStore(OFFLINE_IDB_STORE);
    store.put({ blob, contentType, savedAt: Date.now() }, path);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to store offline file in IndexedDB'));
    };
  });
}

function isNonHtmlAssetPath(path: string): boolean {
  const normalized = normalizeCachePathname(path);
  return !isAppRootPath(normalized);
}

async function readResponsePrefix(response: Response): Promise<string> {
  const reader = response.clone().body?.getReader();
  if (!reader) {
    try {
      const text = await response.clone().text();
      return text.slice(0, 64);
    } catch {
      return '';
    }
  }
  try {
    const { value } = await reader.read();
    reader.releaseLock();
    if (!value) return '';
    return new TextDecoder().decode(value.subarray(0, 64));
  } catch {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
    return '';
  }
}

export async function isPoisonedHtmlResponse(path: string, response: Response): Promise<boolean> {
  if (!isNonHtmlAssetPath(path)) return false;
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) return true;
  try {
    const head = await readResponsePrefix(response);
    const trimmed = head.trimStart().toLowerCase();
    return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html');
  } catch {
    return false;
  }
}

export async function isPoisonedHtmlBlob(path: string, blob: Blob, contentType: string): Promise<boolean> {
  if (!isNonHtmlAssetPath(path)) return false;
  if (contentType.toLowerCase().includes('text/html')) return true;
  try {
    const head = await blob.slice(0, 64).text();
    const trimmed = head.trimStart().toLowerCase();
    return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html');
  } catch {
    return false;
  }
}

async function deleteFromAllCaches(path: string): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const normalized = normalizeCachePathname(path);
    const cacheNames = await window.caches.keys();
    for (const name of cacheNames) {
      const cache = await window.caches.open(name);
      await cache.delete(path, { ignoreSearch: true }).catch(() => false);
      if (normalized !== path) {
        await cache.delete(normalized, { ignoreSearch: true }).catch(() => false);
      }
    }
  } catch {
    // ignore cache cleanup errors
  }
}

export function extractHtmlTitle(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!match) return null;
  const cleaned = match[1].replace(/\s+/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 64) : null;
}

export function isValidAppShellHtml(html: string): boolean {
  const sample = html.slice(0, 16_384);
  const title = extractHtmlTitle(sample);
  if (title && !title.toLowerCase().includes('local nest')) {
    return false;
  }
  const lower = sample.toLowerCase();
  return lower.includes('local nest') && lower.includes('id="root"');
}

export function summarizeHtmlDiagnostic(
  html: string,
  status: number,
  finalUrl?: string,
): string {
  const sample = html.slice(0, 16_384);
  const title = extractHtmlTitle(sample);
  if (title) {
    return `received "${title}"`;
  }
  const stripped = sample
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped) {
    return `HTTP ${status}: "${stripped.slice(0, 72)}"`;
  }
  if (finalUrl) {
    try {
      const parsed = new URL(finalUrl, 'http://localhost');
      if (parsed.pathname && parsed.pathname !== '/') {
        return `HTTP ${status} at ${parsed.pathname}`;
      }
    } catch {
      // ignore invalid URL
    }
  }
  return `HTTP ${status}`;
}

export function buildOfflineBypassUrl(assetPath: string): string {
  const pathname = normalizeCachePathname(assetPath);
  const base = getAppBasePath();
  const shouldBypassSw =
    isAppRootPath(pathname) ||
    pathname.startsWith(`${base}models/`) ||
    pathname.startsWith(`${base}ort/`) ||
    pathname.startsWith(`${base}src/assets/`) ||
    pathname.startsWith(`${base}assets/`);
  if (!shouldBypassSw) {
    return assetPath;
  }
  const sep = assetPath.includes('?') ? '&' : '?';
  return `${assetPath}${sep}offline_dl=1`;
}

export async function resetOfflineServiceWorkerAndReload(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {
    // ignore SW unregister errors
  }
  try {
    if ('caches' in window) {
      const names = await window.caches.keys();
      await Promise.all(names.map((n) => window.caches.delete(n).catch(() => false)));
    }
  } catch {
    // ignore cache clear errors
  }
  const url = new URL(window.location.href);
  url.searchParams.set('reauth', String(Date.now()));
  window.location.replace(url.toString());
}

function buildSignInHtmlError(label: string, detail?: string | null, assetPath?: string): Error {
  const pathNote = assetPath && isNonHtmlAssetPath(assetPath) ? ` for ${assetPath}` : '';
  const suffix = detail ? ` (${detail}${pathNote})` : pathNote ? ` (${pathNote.trim()})` : '';
  if (detail && detail.toLowerCase().includes('local nest')) {
    return new Error(
      `Unexpected HTML fallback returned instead of ${label}${suffix}. Tap "Refresh session & reload" below to reload the app and try again.`,
    );
  }
  if (typeof window !== 'undefined') {
    let embedded = false;
    try {
      embedded = window.self !== window.top;
    } catch {
      embedded = true;
    }
    if (embedded) {
      return new Error(
        `Preview frame blocked ${label}${suffix}. Tap "Open direct app tab" above, then download in Safari.`,
      );
    }
    const nav = window.navigator as Navigator & { standalone?: boolean };
    const isStandalone =
      Boolean(nav.standalone) ||
      Boolean(window.matchMedia?.('(display-mode: standalone)').matches);
    if (isStandalone) {
      return new Error(
        `Home Screen mode cannot share Safari's sign-in cookie for ${label}${suffix}. Open this link in Safari first to download offline files, or use the Shared App URL.`,
      );
    }
  }
  return new Error(
    `Sign-in page returned instead of ${label}${suffix}. Tap "Refresh session & reload" below to clear cached navigation and sign in.`,
  );
}

export async function inspectOfflineCache(): Promise<OfflineCacheSummary> {
  if (typeof window === 'undefined') {
    return summarizeOfflineState([], REQUIRED_OFFLINE_ASSETS, 'none');
  }

  const webgpu = await detectDeviceWebGpu();
  const required = getRequiredOfflineAssets({ webgpu });
  const cachedPaths: string[] = [];
  let storageKind: 'cache' | 'indexeddb' | 'none' = 'none';

  if ('caches' in window) {
    try {
      const cacheNames = await window.caches.keys();
      for (const name of cacheNames) {
        const cache = await window.caches.open(name);
        const keys = await cache.keys();
        for (const req of keys) {
          const matched = await cache.match(req);
          if (matched && (await isPoisonedHtmlResponse(req.url, matched))) {
            await cache.delete(req);
            continue;
          }
          cachedPaths.push(req.url);
        }
      }
      storageKind = 'cache';
    } catch {
      // CacheStorage may be restricted in some embedded contexts; check IndexedDB below
    }
  }

  const idbKeys = await idbListKeys();
  if (idbKeys.length > 0) {
    cachedPaths.push(...idbKeys);
    if (storageKind === 'none') {
      storageKind = 'indexeddb';
    }
  }

  return summarizeOfflineState(cachedPaths, required, storageKind);
}

async function readDiagnosticFromResponse(response: Response): Promise<string> {
  try {
    const html = await response.text();
    return summarizeHtmlDiagnostic(html, response.status, response.url);
  } catch {
    return `HTTP ${response.status}`;
  }
}

async function fetchWithProgress(
  asset: OfflineAsset,
  onChunk: (bytesDelta: number) => void,
): Promise<{ blob: Blob; contentType: string; headers: Headers }> {
  // Remove any stale/poisoned entry first so Workbox CacheFirst hits the network cleanly later
  await deleteFromAllCaches(asset.path);

  const response = await fetch(buildOfflineBypassUrl(asset.path), {
    credentials: 'include',
    cache: 'no-store',
    redirect: 'follow',
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} while downloading ${asset.path}`);
  }

  if (response.redirected) {
    const finalOrigin = new URL(response.url).origin;
    if (finalOrigin !== window.location.origin) {
      await deleteFromAllCaches(asset.path);
      throw new Error(
        'Session sign-in expired. Tap "Refresh session & reload" below to sign in again.',
      );
    }
  }

  const contentType = response.headers.get('content-type') || 'application/octet-stream';
  if (isNonHtmlAssetPath(asset.path) && contentType.toLowerCase().includes('text/html')) {
    const detail = await readDiagnosticFromResponse(response);
    await deleteFromAllCaches(asset.path);
    throw buildSignInHtmlError(asset.label, detail, asset.path);
  }

  let blob: Blob;
  if (!response.body) {
    blob = await response.blob();
    onChunk(blob.size);
  } else {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        onChunk(value.byteLength);
      }
    }
    blob = new Blob(chunks as BlobPart[], { type: contentType });
  }

  if (!isNonHtmlAssetPath(asset.path)) {
    const htmlSnippet = await blob.slice(0, 16_384).text();
    if (!isValidAppShellHtml(htmlSnippet)) {
      await deleteFromAllCaches(asset.path);
      const detail = summarizeHtmlDiagnostic(htmlSnippet, response.status, response.url);
      throw buildSignInHtmlError(asset.label, detail, asset.path);
    }
  }

  if (await isPoisonedHtmlBlob(asset.path, blob, contentType)) {
    let detail: string = `HTTP ${response.status}`;
    try {
      const snippet = await blob.slice(0, 16_384).text();
      detail = summarizeHtmlDiagnostic(snippet, response.status, response.url);
    } catch {
      // ignore
    }
    await deleteFromAllCaches(asset.path);
    throw buildSignInHtmlError(asset.label, detail, asset.path);
  }

  return { blob, contentType, headers: response.headers };
}

function collectLoadedAppScripts(excludePaths?: ReadonlySet<string>): OfflineAsset[] {
  if (typeof performance === 'undefined' || !performance.getEntriesByType) {
    return [];
  }
  const seen = new Set<string>(excludePaths);
  const assets: OfflineAsset[] = [];
  const origin = window.location.origin;

  const base = getAppBasePath();

  for (const entry of performance.getEntriesByType('resource')) {
    const r = entry as PerformanceResourceTiming;
    if (!r.name.startsWith(origin)) continue;
    const parsed = new URL(r.name);
    const pathname = parsed.pathname;
    if (
      seen.has(pathname) ||
      isAppRootPath(pathname) ||
      pathname === `${base}dev-sw.js` ||
      pathname === `${base}sw.js` ||
      pathname === `${base}registerSW.js` ||
      pathname.startsWith(`${base}workbox-`) ||
      pathname.startsWith(`${base}models/`) ||
      pathname.startsWith(`${base}ort/`) ||
      pathname.startsWith(`${base}src/assets/`)
    ) {
      continue;
    }
    if (
      r.initiatorType === 'script' ||
      r.initiatorType === 'link' ||
      pathname.endsWith('.js') ||
      pathname.endsWith('.css') ||
      pathname.endsWith('.tsx') ||
      pathname.endsWith('.ts')
    ) {
      seen.add(pathname);
      assets.push({
        path: parsed.pathname + parsed.search,
        label: pathname.endsWith('/manifest.webmanifest') ? 'Web app manifest' : 'App bundle',
        approxBytes: r.transferSize > 0 ? r.transferSize : 32_000,
      });
    }
  }
  return assets;
}

export async function downloadAllAssetsOffline(
  onProgress?: (progress: DownloadProgress) => void,
): Promise<OfflineCacheSummary> {
  if (typeof window === 'undefined') {
    throw new Error('Offline download must run inside a browser.');
  }

  const webgpu = await detectDeviceWebGpu();
  const required = getRequiredOfflineAssets({ webgpu });
  const requiredPaths = new Set(required.map((item) => item.path));
  const loadedBundles = collectLoadedAppScripts(requiredPaths);
  const downloadQueue = [...required, ...loadedBundles];

  const totalBytes = downloadQueue.reduce((sum, item) => sum + item.approxBytes, 0);
  let downloadedBytes = 0;

  let cache: Cache | null = null;
  if ('caches' in window) {
    try {
      cache = await window.caches.open(OFFLINE_CACHE_NAME);
    } catch {
      cache = null;
    }
  }

  if (!cache && !('indexedDB' in window)) {
    throw new Error(
      'Offline storage requires opening this link over HTTPS directly in Safari (not inside a restricted preview).',
    );
  }

  for (let i = 0; i < downloadQueue.length; i++) {
    const asset = downloadQueue[i];
    onProgress?.({
      completedFiles: i,
      totalFiles: downloadQueue.length,
      downloadedBytes,
      totalBytes,
      currentLabel: asset.label,
    });

    let assetBytesRead = 0;
    const { blob, contentType } = await fetchWithProgress(asset, (delta) => {
      assetBytesRead += delta;
      const estimatedTotal = Math.max(totalBytes, downloadedBytes + assetBytesRead);
      onProgress?.({
        completedFiles: i,
        totalFiles: downloadQueue.length,
        downloadedBytes: downloadedBytes + assetBytesRead,
        totalBytes: estimatedTotal,
        currentLabel: asset.label,
      });
    });

    downloadedBytes += assetBytesRead;

    let storedInCache = false;
    if (cache) {
      try {
        const cachedResp = new Response(blob, {
          status: 200,
          headers: { 'Content-Type': contentType },
        });
        await cache.put(asset.path, cachedResp);
        storedInCache = true;
      } catch {
        storedInCache = false;
      }
    }

    if (!storedInCache) {
      await idbPutAsset(normalizeCachePathname(asset.path), blob, contentType);
    }

    onProgress?.({
      completedFiles: i + 1,
      totalFiles: downloadQueue.length,
      downloadedBytes,
      totalBytes: Math.max(totalBytes, downloadedBytes),
      currentLabel: asset.label,
    });
  }

  const summary = await inspectOfflineCache();
  window.dispatchEvent(new CustomEvent(OFFLINE_UPDATED_EVENT, { detail: summary }));
  return summary;
}
