import { keepPageOffline } from './shell'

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
})

let handle: Folder | null = null
let handles = new Map<string, FileSystemFileHandle>()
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
  const before = `${folder.status}|${folder.files.join('|')}`
  if ((await handle.queryPermission({ mode: 'read' })) !== 'granted') {
    folder.status = 'locked'
    return
  }
  try {
    const found = new Map<string, FileSystemFileHandle>()
    await list(handle, PREFIX, found)
    handles = found
    folder.files = [...found.keys()].sort((a, b) => a.localeCompare(b, 'pt', { numeric: true }))
    folder.status = 'ready'
  } catch {
    folder.status = 'gone'
  }
  if (folder.status === 'ready' && before !== `ready|${folder.files.join('|')}`) onChange()
}

/** The header button: allow the known folder again, or choose one. Needs a click. */
export async function openFolder() {
  if (folder.status === 'locked' && handle) {
    await handle.requestPermission({ mode: 'read' })
    return scan()
  }
  try {
    handle = await picker!({ id: 'sons', mode: 'read' })
  } catch (e) {
    if ((e as Error).name === 'AbortError') return
    throw e
  }
  folder.name = handle.name
  await store(handle)
  // Ask the browser not to forget the choice when the disk runs low.
  void navigator.storage?.persist?.()
  await scan()
  keepPageOffline().catch(() => {})
}

/** Why a file cannot be read; the values are error codes (see ERROR_MESSAGES in youtube.ts). */
export const ERR = { MISSING: 900, UNREADABLE: 901, LOCKED: 902, NO_FOLDER: 903, UNSUPPORTED: 904, OFFLINE: 905 } as const

/** The file behind a track id, or the error code that says why not. */
export async function readFile(ytId: string): Promise<File | number> {
  await restored
  if (folder.status === 'unsupported') return ERR.UNSUPPORTED
  if (folder.status === 'none' || folder.status === 'gone') return ERR.NO_FOLDER
  if (folder.status === 'locked') return ERR.LOCKED
  try {
    return (await handles.get(ytId)?.getFile()) ?? ERR.MISSING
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
const restored = restore().catch(() => {})
window.addEventListener('focus', () => void scan().catch(() => {}))
