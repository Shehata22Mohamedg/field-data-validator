// The only place the offline service worker is registered. It runs on the published app only:
// never in development, inside the editor's preview frame, or on preview addresses, where it
// would serve stale pages. Add ?sw=off to the address to switch it off on a device.
import { appPath } from "./app-path";

const SW_PATH = appPath("sw.js");
/** pages kept for opening the app without internet */
const OFFLINE_PAGES = ["/", "/entry", "/settings", "/sieving"];

function isPreviewHost(host: string): boolean {
  const first = host.split(".")[0] ?? "";
  const lovableDomain = [".lovable.app", ".gpt-eng.com", ".gptengineer.run"].some((d) =>
    host.endsWith(d),
  );
  if (lovableDomain && /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(first)) return true;
  if (lovableDomain && /^project--.+-dev$/.test(first)) return true;
  return ["lovableproject.com", "lovableproject-dev.com", "beta.lovable.dev"].some(
    (d) => host === d || host.endsWith(`.${d}`),
  );
}

async function unregisterAppWorkers(): Promise<void> {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(
    registrations
      .filter((r) =>
        [r.active, r.waiting, r.installing].some(
          (w) => w && new URL(w.scriptURL).pathname === SW_PATH,
        ),
      )
      .map((r) => r.unregister()),
  );
}

export async function registerOfflineSupport(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const host = window.location.hostname.toLowerCase();
  const inFrame = window.self !== window.top;
  const off = new URLSearchParams(window.location.search).get("sw") === "off";
  if (!import.meta.env.PROD || inFrame || isPreviewHost(host) || off) {
    await unregisterAppWorkers().catch(() => undefined);
    return;
  }
  const registration = await navigator.serviceWorker.register(SW_PATH);
  await navigator.serviceWorker.ready;
  // Pages are kept only once they have been loaded through the worker, so fetch the app's
  // screens now: the next visit can then start on any of them without internet.
  try {
    const cache = await caches.open(`workbox-runtime-${registration.scope}`);
    await Promise.all(
      OFFLINE_PAGES.map(async (path) => {
        const url = appPath(path);
        const response = await fetch(url, { credentials: "same-origin" });
        if (response.ok) {
          await cache.put(url, response.clone());
          // Static hosts redirect directory URLs to a trailing slash. Keep both forms.
          if (!url.endsWith("/")) await cache.put(`${url}/`, response);
        }
      }),
    );
  } catch {
    /* offline right now, or storage unavailable: pages are kept as they are visited */
  }
}
