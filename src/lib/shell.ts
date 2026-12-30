// Keeps the page itself in this browser, so the board opens without internet
// (public/sw.js). It only happens once a sound folder is in use: without
// files there would be nothing to play offline.

const CACHE = 'dnd-shell'
/** Coming back to the window asks again, but not more often than this. */
const AGAIN_MS = 60_000
let last = 0

/** Stores the published page and the built files it names, dropping those of older versions. */
export async function keepPageOffline() {
  if (!import.meta.env.PROD || !navigator.onLine || !('serviceWorker' in navigator)) return
  if (Date.now() - last < AGAIN_MS) return
  last = Date.now()
  await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
  const root = new URL(import.meta.env.BASE_URL, window.location.origin).href
  const page = await fetch(root, { cache: 'no-cache' })
  if (!page.ok) return
  const html = new DOMParser().parseFromString(await page.clone().text(), 'text/html')
  const urls = [...html.querySelectorAll('script[src], link[href]')]
    .map((el) => new URL(el.getAttribute('src') ?? el.getAttribute('href')!, root).href)
    .filter((url) => url.startsWith(`${root}assets/`))
  const cache = await caches.open(CACHE)
  // Files first: the stored page must never name one that is not there.
  await cache.addAll(urls)
  await cache.put(root, page)
  const keep = new Set([root, ...urls])
  for (const request of await cache.keys()) if (!keep.has(request.url)) await cache.delete(request)
}
