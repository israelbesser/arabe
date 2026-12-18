/* Deixa o app instalável e faz tudo abrir sem internet: telas, a aula e os áudios ficam guardados no aparelho.
   Áudio e aula: do aparelho primeiro (não mudam). O resto: rede primeiro, para versão nova aparecer sozinha.
   Nada do Supabase nem do Gemini passa por aqui. */
const CACHE = "arabe-v1";
self.addEventListener("install", e => {
  e.waitUntil(fetch("guardar.json", { cache: "no-store" }).then(r => r.json()).then(async lista => {
    const c = await caches.open(CACHE);
    await Promise.all(lista.map(u => c.add(u).catch(() => {})));
  }).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const guardar = (r, resp) => { if (resp.ok && resp.status === 200) { const copia = resp.clone(); caches.open(CACHE).then(c => c.put(r, copia)).catch(() => {}); } return resp; };
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin) return;
  const achar = () => caches.match(r, { ignoreSearch: true });
  if (/\/(audio|icones)\//.test(u.pathname) || /vendor\/genai\.mjs$/.test(u.pathname)) {
    e.respondWith(achar().then(m => m || fetch(r).then(resp => guardar(r, resp))));
    return;
  }
  e.respondWith(fetch(r).then(resp => guardar(r, resp)).catch(() => achar().then(m => m || (r.mode === "navigate" ? caches.match("./") : Response.error()))));
});
