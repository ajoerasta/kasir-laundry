"use strict";
// Menyimpan file app di HP. Selalu coba internet dulu (supaya update tetap masuk),
// pakai simpanan kalau internet mati atau terlalu lambat. Data Supabase tidak disentuh.
const GUDANG = "kasir-app";

async function simpan(req, res) {
  const c = await caches.open(GUDANG), jalur = new URL(req.url || req, location).pathname;
  for (const k of await c.keys()) if (new URL(k.url).pathname === jalur) await c.delete(k);
  await c.put(req, res);
}

self.addEventListener("install", e => e.waitUntil((async () => {
  const res = await fetch("index.html", { cache: "no-cache" });
  const html = await res.clone().text();
  await simpan(new URL("./", location).href, res);
  for (const [, url] of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css)[^"]*)"/g)) {
    const alamat = new URL(url, location).href;
    const r = await fetch(alamat, { mode: "cors" });
    if (r.ok) await simpan(alamat, r);
  }
  await self.skipWaiting();
})()));

self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== "GET" || (u.origin !== location.origin && u.hostname !== "cdn.jsdelivr.net")) return;
  e.respondWith((async () => {
    const dariNet = fetch(req).then(async r => {
      if (r.ok) await simpan(req, r.clone());
      return r;
    });
    const lambat = new Promise((_, gagal) => setTimeout(gagal, 4000));
    try { return await Promise.race([dariNet, lambat]); }
    catch {
      const ada = await caches.match(req) ||
        (req.mode === "navigate" && !u.pathname.endsWith("nota.html") && await caches.match(new URL("./", location).href));
      return ada || dariNet;
    }
  })());
});
