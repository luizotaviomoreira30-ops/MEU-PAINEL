// Meu Financeiro offline: the app's own files are fetched fresh whenever there is internet and kept as a copy
// for when there is not. A new version published on GitHub Pages is therefore always the one that opens online,
// with no cache to clear. Data never passes through here: Firestore and sign-in keep their own offline copy.
const CACHE = "meu-financeiro-v2";
const OWN = [
  "./", "./index.html", "./manifest.webmanifest", "./icon-192.png", "./icon-180.png", "./icon-512.png",
  "./css/financeiro.css",
  "./js/main.js", "./js/store.js", "./js/domain.js", "./js/ui.js", "./js/charts.js",
  "./js/views/overview.js", "./js/views/transactions.js", "./js/views/txnForm.js", "./js/views/bills.js",
  "./js/views/accounts.js", "./js/views/loans.js", "./js/views/cards.js", "./js/views/budget.js",
  "./js/views/reports.js", "./js/views/position.js", "./js/views/ledger.js", "./js/views/import.js", "./js/views/settings.js",
  "../shared/fincore.js", "../shared/firebase-config.js", "../shared/login.js"
];
// Fixed versions that never change: kept after the first download.
const FOREVER = [
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js",
  "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js"
];
const isForever = url => /^https:\/\/(www\.gstatic\.com\/firebasejs\/|cdn\.jsdelivr\.net\/npm\/[^/]+@\d|fonts\.gstatic\.com\/)/.test(url);
const isFont = url => url.startsWith("https://fonts.googleapis.com/");

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // One missing file must not stop the rest from being saved.
    await Promise.allSettled([...OWN.map(u => new Request(u, { cache: "reload" })), ...FOREVER].map(r => cache.add(r)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("meu-financeiro-") && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = req.url;
  const sameOrigin = new URL(url).origin === self.location.origin;
  if (isForever(url)) { event.respondWith(cacheFirst(req)); return; }
  if (isFont(url)) { event.respondWith(networkFirst(req, false)); return; }
  if (sameOrigin) { event.respondWith(networkFirst(req, true)); return; }
  // Anything else (Firestore, sign-in, Google APIs) goes straight to the network, untouched.
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") (await caches.open(CACHE)).put(req, res.clone());
  return res;
}
// Online: always the server's current file (asked with no-cache, so the browser's own cache cannot serve an
// old copy). Offline: the last copy saved here.
async function networkFirst(req, revalidate) {
  try {
    const res = await fetch(revalidate ? new Request(req, { cache: "no-cache" }) : req);
    if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
    return res;
  } catch (e) {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === "navigate") { const shell = await caches.match("./index.html"); if (shell) return shell; }
    throw e;
  }
}
