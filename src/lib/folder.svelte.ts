import { keepPageOffline } from './shell'
import type { Group } from './types'

// The sound folder: one folder of this computer, chosen once and read
// directly, never uploaded. Kept in the Drive and synced by its desktop app,
// it is the same on every computer. A track or effect points at a file
// through its `ytId`, as "pasta/<path inside the folder>": no YouTube id has
// a slash, so the two never mix, and links, copies and old sessions need no
// other field. Only Chromium browsers can read a folder.

const PREFIX = 'pasta/'
const AUDIO = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i

// Not in TypeScript's DOM types yet.
type Permission = { queryPermission(o: { mode: 'read' }): Promise<PermissionState>; requestPermission(o: { mode: 'read' }): Promise<PermissionState> }
type Folder = FileSystemDirectoryHandle & Permission & { values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle> }
const picker = (window as unknown as { showDirectoryPicker?: (o: { id: string; mode: 'read' }) => Promise<Folder> }).showDirectoryPicker

export const folder = $state({
  /**
   * - none: not chosen on this computer.
   * - locked: chosen, but the browser wants a click before reading it again.
   * - gone: chosen, but not there now (Drive app closed, folder moved).
   */
  status: (picker ? 'none' : 'unsupported') as 'unsupported' | 'none' | 'locked' | 'gone' | 'ready',
  name: '',
  /** Track ids of the audio files, sorted. */
  files: [] as string[],
  /** Every tag written in faixas.md, to be offered for any sound. */
  tags: [] as string[],
})

let handle: Folder | null = null
let handles = new Map<string, FileSystemFileHandle>()
/** From the folder's own list, faixas.md: name of a file (see nameKey) -> YouTube video it came from. */
let videos = new Map<string, string>()
/** Also from faixas.md: tags of a sound, by the name of its file and by its video. */
let tags = new Map<string, string[]>()
let onChange: () => void = () => {}

/** Told when files may have become available, so players that failed can try again. */
export function onFolderChange(fn: () => void) {
  onChange = fn
}

export function isFile(ytId: string): boolean {
  return ytId.startsWith(PREFIX)
}

/** Path inside the folder, as shown in lists. */
export function filePath(ytId: string): string {
  return ytId.slice(PREFIX.length)
}

/** File name without folders or extension. */
export function fileTitle(ytId: string): string {
  return ytId.slice(ytId.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '')
}

/** A name as it can be compared: no folder, extension or characters Windows refuses in file names. */
export function nameKey(name: string): string {
  const base = name.normalize('NFC').replace(AUDIO, '')
  return base.slice(base.lastIndexOf('/') + 1).replace(/[\\:*?"<>|`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
}

/** Where a file is now: at its path, or in another subfolder if it was moved and the name is still unique. */
export function locate(id: string): string | undefined {
  if (handles.has(id)) return id
  const key = nameKey(id)
  const found = [...handles.keys()].filter((path) => nameKey(path) === key)
  return found.length === 1 ? found[0] : undefined
}

export function hasFile(id: string): boolean {
  return folder.status === 'ready' && locate(id) !== undefined
}

export function sameFile(a: string, b: string): boolean {
  return a === b || (locate(a) !== undefined && locate(a) === locate(b))
}

/** Which part of the board a file belongs to, by its subfolder. Anything unknown is music. */
export function sectionOf(file: string): Group | 'sfx' {
  const [top, ...rest] = filePath(file).split('/')
  const name = rest.length ? top.toLowerCase() : ''
  if (/^combate/.test(name)) return 'battle'
  // Creature sounds go over the music, looping, and must be easy to stop.
  if (/^(ambiente|criatura)/.test(name)) return 'ambience'
  return /^efeito/.test(name) ? 'sfx' : 'music'
}

/** The YouTube video a file came from, if faixas.md says so. */
export function videoOf(file: string): string | undefined {
  return videos.get(nameKey(file))
}

/** The tags faixas.md gives a sound, if any. */
export function listedTags(sound: { ytId: string; file?: string }): string[] | undefined {
  return tags.get(sound.ytId) ?? tags.get(nameKey(sound.file ?? sound.ytId))
}

/** The file that holds a YouTube video, if faixas.md says so and the file is there. */
export function fileOf(video: string): string | undefined {
  return folder.files.find((file) => videoOf(file) === video)
}

/**
 * faixas.md, at the top of the folder, is a list kept by hand: table rows
 * whose first cell is a file name and that have a YouTube link in them. A
 * table with a column called Tags also says how to tag each sound.
 */
async function readList(dir: Folder) {
  const out = new Map<string, string>()
  const tagged = new Map<string, string[]>()
  let column = -1
  try {
    const text = await (await (await dir.getFileHandle('faixas.md')).getFile()).text()
    for (const line of text.split('\n')) {
      const cells = line.trim().startsWith('|') ? line.split('|').map((c) => c.trim()) : []
      // Outside a table: the next one has its own columns.
      if (!cells.length) column = -1
      const header = cells.findIndex((c) => c.toLowerCase() === 'tags')
      if (header > 0) {
        column = header
        continue
      }
      const name = nameKey(cells[1] ?? '')
      const video = line.match(/(?:[?&]v=|youtu\.be\/)([\w-]{11})(?![\w-])/)?.[1]
      if (name && video) out.set(name, video)
      const words = (cells[column] ?? '').split(',').map((t) => t.trim()).filter((t) => /[^-:\s]/.test(t))
      if (!words.length) continue
      if (name) tagged.set(name, words)
      if (video) tagged.set(video, words)
    }
  } catch {
    /* no list: files and videos are just not paired */
  }
  videos = out
  tags = tagged
  folder.tags = [...new Set([...tagged.values()].flat())]
}

async function list(dir: Folder, base: string, out: Map<string, FileSystemFileHandle>) {
  for await (const entry of dir.values()) {
    // macOS and Windows may spell the same accent differently; the session must not.
    const path = base + entry.name.normalize('NFC')
    if (entry.name.startsWith('.')) continue
    if (entry.kind === 'directory') await list(entry as Folder, `${path}/`, out)
    else if (AUDIO.test(entry.name)) out.set(path, entry)
  }
}

/** Reads the folder again. Runs on open and whenever the window gets the focus back. */
async function scan() {
  if (!handle) return
  const state = () => [folder.status, ...folder.files, ...[...videos].flat(), ...[...tags].flat(2)].join('|')
  const before = state()
  if ((await handle.queryPermission({ mode: 'read' })) !== 'granted') {
    folder.status = 'locked'
    return
  }
  try {
    const found = new Map<string, FileSystemFileHandle>()
    await list(handle, PREFIX, found)
    await readList(handle)
    handles = found
    folder.files = [...found.keys()].sort((a, b) => a.localeCompare(b, 'pt', { numeric: true }))
    folder.status = 'ready'
  } catch {
    folder.status = 'gone'
  }
  if (folder.status === 'ready' && before !== state()) onChange()
}

/** The header button: allow the known folder again, or choose one. Needs a click. Says which it did, if any. */
export async function openFolder(): Promise<'allowed' | 'chosen' | null> {
  if (folder.status === 'locked' && handle) {
    await handle.requestPermission({ mode: 'read' })
    await scan()
    return 'allowed'
  }
  try {
    handle = await picker!({ id: 'sons', mode: 'read' })
  } catch (e) {
    if ((e as Error).name === 'AbortError') return null
    throw e
  }
  folder.name = handle.name
  await store(handle)
  // Ask the browser not to forget the choice when the disk runs low.
  void navigator.storage?.persist?.()
  await scan()
  keepPageOffline().catch(() => {})
  return 'chosen'
}

/** Why a file cannot be read; the values are error codes (see ERROR_MESSAGES in youtube.ts). */
export const ERR = { MISSING: 900, UNREADABLE: 901, LOCKED: 902, NO_FOLDER: 903, UNSUPPORTED: 904, OFFLINE: 905 } as const

/** The file behind a track id, or the error code that says why not. */
export async function readFile(ytId: string): Promise<File | number> {
  await folderKnown
  if (folder.status === 'unsupported') return ERR.UNSUPPORTED
  if (folder.status === 'none' || folder.status === 'gone') return ERR.NO_FOLDER
  if (folder.status === 'locked') return ERR.LOCKED
  try {
    return (await handles.get(locate(ytId) ?? '')?.getFile()) ?? ERR.MISSING
  } catch (e) {
    return (e as Error).name === 'NotAllowedError' ? ERR.LOCKED : ERR.MISSING
  }
}

// ---------------------------------------------------------------------------
// The choice is kept in IndexedDB, the only storage that takes a folder handle.
// ---------------------------------------------------------------------------

function db<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('dnd-soundboard', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('pasta')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const request = run(open.result.transaction('pasta', mode).objectStore('pasta'))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    }
  })
}
const store = (h: Folder) => db('readwrite', (s) => s.put(h, 'sons'))

async function restore() {
  if (!picker) return
  handle = ((await db('readonly', (s) => s.get('sons'))) as Folder | undefined) ?? null
  if (!handle) return
  folder.name = handle.name
  await scan()
  keepPageOffline().catch(() => {})
}
/** Settles once the folder chosen before, if any, was looked at. */
export const folderKnown = restore().catch(() => {})
window.addEventListener('focus', () => void scan().catch(() => {}))
// A board left open for days would keep the offline copy of the day it was
// opened: a new version is stored as soon as one comes back to the window.
const refreshPage = () => {
  if (handle && document.visibilityState === 'visible') keepPageOffline().catch(() => {})
}
document.addEventListener('visibilitychange', refreshPage)
window.addEventListener('focus', refreshPage)
window.addEventListener('online', refreshPage)
