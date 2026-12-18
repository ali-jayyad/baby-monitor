import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function normalizeViteBase(rawBase?: string): string {
  const trimmed = (rawBase || '/').trim();
  if (!trimmed || trimmed === '/') return '/';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig(() => {
  const base = normalizeViteBase(process.env.VITE_BASE_PATH);

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: base,
          name: 'Local Nest — On-Device Camera Monitor',
          short_name: 'Local Nest',
          description:
            'On-device YOLO26n camera monitor for iPhone Safari that caches and runs completely offline.',
          theme_color: '#F6FAFF',
          background_color: '#F6FAFF',
          display: 'standalone',
          start_url: base,
          scope: base,
          icons: [
            {
              src: `${base}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${base}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 35 * 1024 * 1024,
          navigateFallback: null,
          globPatterns: ['**/*.{js,css,ico,png,svg,jpg,woff,woff2}'],
          runtimeCaching: [
            {
              urlPattern: ({request, url}) => {
                if (url.searchParams.has('offline_dl')) return false;
                const scopePath = new URL('./', self.location.href).pathname;
                return (
                  request.mode === 'navigate' ||
                  url.pathname === scopePath ||
                  url.pathname === `${scopePath}index.html` ||
                  url.pathname === '/'
                );
              },
              handler: 'NetworkFirst',
              options: {
                cacheName: 'local-nest-offline-v1',
                networkTimeoutSeconds: 3,
                expiration: {
                  maxEntries: 8,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({url}) => {
                if (url.searchParams.has('offline_dl')) return false;
                const scopePath = new URL('./', self.location.href).pathname;
                return (
                  url.pathname.startsWith(`${scopePath}models/`) ||
                  url.pathname.startsWith(`${scopePath}ort/`) ||
                  url.pathname.startsWith(`${scopePath}src/assets/`)
                );
              },
              handler: 'CacheFirst',
              options: {
                cacheName: 'local-nest-offline-v1',
                expiration: {
                  maxEntries: 32,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({url}) => {
                if (url.searchParams.has('offline_dl') || url.origin !== self.location.origin) {
                  return false;
                }
                const scopePath = new URL('./', self.location.href).pathname;
                return (
                  url.pathname.startsWith(`${scopePath}src/`) ||
                  url.pathname.startsWith(`${scopePath}node_modules/`) ||
                  url.pathname.startsWith(`${scopePath}assets/`)
                );
              },
              handler: 'NetworkFirst',
              options: {
                cacheName: 'local-nest-offline-v1',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'classic',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      // Serves ONNX Runtime Web WASM/MJS files in dev and copies them into dist/ort
      // at build time so 44MB of duplicate binaries do not need to be committed to Git.
      {
        name: 'onnxruntime-web-ort-assets',
        configureServer(server): void {
          const ortDistDir = path.resolve(__dirname, 'node_modules/onnxruntime-web/dist');
          const ortPrefix = `${base}ort/`;
          const mimeByExt: Record<string, string> = {
            '.wasm': 'application/wasm',
            '.mjs': 'text/javascript; charset=utf-8',
          };
          server.middlewares.use((req, res, next) => {
            if (req.method !== 'GET' && req.method !== 'HEAD') {
              next();
              return;
            }
            const reqPath = (req.url || '/').split('?')[0];
            if (!reqPath.startsWith(ortPrefix)) {
              next();
              return;
            }
            const rel = reqPath.slice(ortPrefix.length).replace(/^\/+/, '');
            if (!rel || rel.includes('..')) {
              next();
              return;
            }
            const candidate = path.resolve(ortDistDir, rel);
            if (
              candidate.startsWith(ortDistDir + path.sep) &&
              fs.existsSync(candidate) &&
              fs.statSync(candidate).isFile()
            ) {
              const ext = path.extname(candidate).toLowerCase();
              res.setHeader('Content-Type', mimeByExt[ext] || 'application/octet-stream');
              res.setHeader('Cache-Control', 'no-cache');
              fs.createReadStream(candidate).pipe(res);
              return;
            }
            next();
          });
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const ortDistDir = path.resolve(__dirname, 'node_modules/onnxruntime-web/dist');
          const outOrtDir = path.resolve(__dirname, 'dist/ort');
          const requiredOrtFiles = [
            'ort-wasm-simd-threaded.wasm',
            'ort-wasm-simd-threaded.mjs',
            'ort-wasm-simd-threaded.jsep.wasm',
            'ort-wasm-simd-threaded.jsep.mjs',
          ];
          if (!fs.existsSync(ortDistDir)) {
            return;
          }
          fs.mkdirSync(outOrtDir, {recursive: true});
          for (const fileName of requiredOrtFiles) {
            const srcFile = path.join(ortDistDir, fileName);
            const destFile = path.join(outOrtDir, fileName);
            if (fs.existsSync(srcFile)) {
              fs.copyFileSync(srcFile, destFile);
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      exclude: ['onnxruntime-web'],
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
