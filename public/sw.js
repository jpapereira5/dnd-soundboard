// Opens the page without internet. Registered once a sound folder is chosen
// (see src/lib/shell.ts), which also fills the cache: this file only reads it.
const SHELL = 'dnd-shell'
const PAGE_TIMEOUT_MS = 4000
const root = new URL('./', self.location.href).href

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

const stored = async (url) => (await caches.open(SHELL)).match(url)

/** The page comes from the network when it answers in time, else from the cache. */
async function openPage(request) {
  const network = fetch(request)
  const late = new Promise((resolve) => setTimeout(resolve, PAGE_TIMEOUT_MS))
  const answer = await Promise.race([network.catch(() => undefined), late])
  if (answer) return answer
  return (await stored(root)) ?? network
}

self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (request.mode === 'navigate') {
    if (url.origin + url.pathname === root) e.respondWith(openPage(request))
  } else if (url.href.startsWith(`${root}assets/`)) {
    // Built files carry a hash in their name, so a stored one is never stale.
    e.respondWith(stored(url.href).then((hit) => hit ?? fetch(request)))
  }
})
