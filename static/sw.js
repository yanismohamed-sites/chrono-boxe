// Fonctionnement hors ligne : les fichiers du chrono sont gardés sur l'appareil.
// /health n'est jamais intercepté ni mis en cache : il doit toujours venir du serveur.
const CACHE = "chrono-boxe-__VERSION__"
const FILES = __FILES__

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("chrono-boxe-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener("fetch", (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (/\/health(\/|$)/.test(url.pathname)) return
  if (request.method !== "GET" || url.origin !== self.location.origin) return

  const scope = new URL("./", self.location).pathname
  const isHome = url.pathname === scope || url.pathname === `${scope}index.html`
  const file = isHome ? "./" : `./${url.pathname.slice(scope.length)}`
  if (!FILES.includes(file)) return

  event.respondWith(
    caches.open(CACHE).then((cache) => cache.match(file)).then((hit) => hit ?? fetch(request))
  )
})
