// The base config imported below already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// Never set ssr.external or resolve.external: the Worker has no runtime module resolution, so
// the build fails. Never add compression (compressPublicAssets, vite-plugin-compression):
// hosting already compresses at the edge.
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { VitePWA } from "vite-plugin-pwa";

// GitHub Pages serves only static files, often underneath the repository name.
// Other deployments retain the existing server-rendered configuration.
const githubPages = process.env["GITHUB_PAGES"] === "true";
const basePath = process.env["VITE_APP_BASE_PATH"] || "/";

// The voice engine's 27 MB runtime file is fetched once from its CDN and kept on the device, so the
// copy the bundler would also emit is never requested. It is above the 25 MB per-file hosting
// limit, so it is left out of the build.
const dropBundledVoiceRuntime = {
  name: "drop-bundled-voice-runtime",
  generateBundle(_options: unknown, bundle: Record<string, unknown>) {
    for (const file of Object.keys(bundle))
      if (/ort-wasm[^/]*\.wasm$/.test(file)) delete bundle[file];
  },
};

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    router: { basepath: basePath },
    ...(githubPages
      ? {
          pages: ["", "entry/", "settings/", "sieving/"].map((path) => ({ path: `${basePath}${path}` })),
          prerender: { enabled: true, autoStaticPathsDiscovery: false, concurrency: 2 },
        }
      : {}),
  },
  vite: {
    base: basePath,
    define: { "import.meta.env.VITE_GITHUB_PAGES": JSON.stringify(githubPages) },
    worker: { plugins: () => [dropBundledVoiceRuntime] },
    plugins: [
      dropBundledVoiceRuntime,
      // Offline use of the published app. Registered only by src/lib/register-sw.ts.
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: null,
        devOptions: { enabled: false },
        filename: "sw.js",
        outDir: "dist/client",
        manifest: false,
        workbox: {
          navigateFallback: null,
          globPatterns: ["**/*.{js,css,svg,png,webmanifest,woff2}"],
          // the Excel and voice code are large, and both must be on the device to work offline
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          runtimeCaching: [
            {
              urlPattern: ({ request, url }) =>
                request.mode === "navigate" && !/\/~oauth(?:\/|$)/.test(url.pathname),
              handler: "NetworkFirst",
              options: { networkTimeoutSeconds: 4, matchOptions: { ignoreSearch: true } },
            },
            {
              urlPattern: ({ url, sameOrigin }) =>
                sameOrigin && /\/assets\//.test(url.pathname),
              handler: "CacheFirst",
              options: { cacheName: "app-assets" },
            },
            {
              urlPattern: ({ url }) =>
                url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com",
              handler: "StaleWhileRevalidate",
              options: { cacheName: "app-fonts" },
            },
          ],
        },
      }),
    ],
  },
});
