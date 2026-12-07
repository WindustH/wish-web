import { execSync } from 'node:child_process';
import { defineConfig } from 'vite';

// Short source revision, surfaced in the UI so "did this deploy reach me?"
// is answerable at a glance (info panel build row).
const buildId = (() => {
  // CI and constrained builders can supply the revision even when spawning Git is unavailable.
  const supplied = process.env.WISH_BUILD_ID?.trim();
  if (supplied) return supplied.slice(0, 12);
  try {
    return execSync('git rev-parse HEAD').toString().trim().slice(0, 12);
  } catch {
    return 'dev';
  }
})();
// Unique for every build, including two deployments built from the same commit.
const webBuildId = `${buildId}-${Date.now().toString(36)}`;
import vue from '@vitejs/plugin-vue';
import pxtorem from 'postcss-pxtorem';
import { VitePWA } from 'vite-plugin-pwa';
import { appIcons } from './tools/app-icons.ts';
import { pdfAssets } from './tools/pdf-assets.ts';

export default defineConfig({
  // Wraith resolves its module worker and Wasm relative to the published package.
  optimizeDeps: { exclude: ['wraithterm'] },
  worker: { format: 'es' },
  cacheDir: '.cache/vite',
  // Adjust only the CJK faces, including Fontsource's generated shards.
  // Latin, monospace and math retain their own metrics.
  css: {
    postcss: {
      plugins: [
        {
          postcssPlugin: 'wish-cjk-metrics',
          AtRule: {
            'font-face': (rule) => {
              rule.walkDecls('font-family', (family) => {
                const name = family.value.replace(/["']/g, '');
                const scale =
                  name === 'Sarasa Gothic SC' ? '95%' : name === 'Noto Serif SC Variable' ? '96%' : undefined;
                if (scale) rule.append({ prop: 'size-adjust', value: scale });
              });
            },
          },
        },
        // Font sizes are written in px and served in rem, so the text size setting scales them all.
        pxtorem({
          rootValue: 16,
          propList: [
            'font',
            'font-size',
            'line-height',
            'letter-spacing',
            '--message-size',
            '--dialog-heading',
            '--page-heading',
            '--sl-title-line',
          ],
          minPixelValue: 2,
        }),
      ],
    },
  },
  plugins: [
    pdfAssets(),
    appIcons(),
    // Kept out of Workbox's precache (which only includes HTML/CSS/JS/images).
    // Fetching this file therefore asks the live server even from an old tab.
    {
      name: 'wish-build-info',
      configureServer(server) {
        server.middlewares.use('/build-info.json', (_req, res) => {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify({ id: webBuildId }));
        });
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'build-info.json', source: JSON.stringify({ id: webBuildId }) });
      },
    },
    vue(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: false,
      includeAssets: [],
      workbox: {
        clientsClaim: true,
        // Keep SW precaching tiny (entry shell + icons, ~8 files instead of ~500 chunks) so
        // updates complete reliably over high-latency reverse proxies; hashed /assets/* chunks
        // are immutable and cached on demand below.
        globPatterns: ['app-icons/*.{png,svg}', 'assets/index-*.{js,css}'],
        // Stamp every build into the SW manifest so registration.update() always detects a new
        // release, even across two builds from the same commit.
        additionalManifestEntries: [{ url: 'manifest.webmanifest', revision: webBuildId }],
        // Do not trap navigations behind an old precached index.html when online; use NetworkFirst below.
        navigateFallback: null,
        cleanupOutdatedCaches: true,
        // Fontsource splits CJK by unicode range. Cache only requested shards;
        // precaching the complete font families would download unused glyphs.
        runtimeCaching: [
          {
            // Online navigations fetch the latest index.html directly; offline falls back to cache.
            // Requests the auth proxy must answer itself (/login, /logout) and API/health endpoints bypass SW.
            urlPattern: ({ request, url, sameOrigin }) =>
              sameOrigin &&
              request.mode === 'navigate' &&
              !/^\/(?:api(?:\/|$)|healthz$|login(?:\/|\?|$)|logout(?:\/|\?|$))/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'wish-pages',
              networkTimeoutSeconds: 4,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 8 },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /^\/assets\/.+\.(?:m?js|css|svg|png|wasm|deflate|ttf)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'wish-feature-assets', expiration: { maxEntries: 768, maxAgeSeconds: 31536000 } },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/pdfjs/'),
            handler: 'NetworkFirst',
            options: { cacheName: 'wish-pdf-resources', expiration: { maxEntries: 256 } },
          },
          {
            urlPattern: /\/assets\/(?:noto-|sarasa-|maple-|STIXTwoMath-|montserrat-|bitter-).*\.woff2$/,
            handler: 'CacheFirst',
            options: { cacheName: 'wish-fonts', expiration: { maxEntries: 1200, maxAgeSeconds: 31536000 } },
          },
        ],
      },
    }),
  ],
  define: { __BUILD_ID__: JSON.stringify(buildId), __WEB_BUILD_ID__: JSON.stringify(webBuildId) },
  build: { target: 'es2022' },
  server: {
    watch: { ignored: ['**/src-tauri/gen/android/**/build/**', '**/src-tauri/target/**'] },
    proxy: {
      '/api': {
        ws: true,
        target: process.env.WISH_UPSTREAM || 'http://127.0.0.1:9780',
        headers: process.env.WISH_HTTP_TOKEN ? { Authorization: `Bearer ${process.env.WISH_HTTP_TOKEN}` } : {},
      },
    },
  },
});
