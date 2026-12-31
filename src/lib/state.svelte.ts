import { untrack } from 'svelte'
import type { Group, Kind, PlayerStatus, Scene, Session, Sfx, Track } from './types'
import { FADE_MS, GROUPS, LOOSE_ID, LOOSE_NAME, trackVolume, uid } from './types'
import { TrackPlayer, setPrimePriority } from './youtube'
import { fileOf, fileTitle, folder, hasFile, isFile, listedTags, locate, nameKey, onFolderChange, openFolder, sameFile, sectionOf, videoOf } from './folder.svelte'
import { sessionFromLink, sessionFromUrl, writeLink, currentLink } from './sync'
import { publishLink, fetchLatestLink, PUBLISH_ENABLED, READ_ENABLED } from './publish'

const STORAGE_KEY = 'dnd-soundboard-v1'

function defaultSession(): Session {
  return {
    version: 3,
    scenes: [{ id: uid(), name: 'Taberna', tracks: [], sfx: [] }],
    master: 80,
    ambienceMaster: 100,
    savedAt: 0,
  }
}

function load(): Session {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return normalize(JSON.parse(raw))
  } catch {
    /* fall through to defaults */
  }
  return defaultSession()
}

const GROUP_IDS = new Set<string>(GROUPS.map((g) => g.id))

/**
 * Fills in missing fields so older or hand-edited files still load.
 * Version 1 files had one global SFX list and untyped tracks: those tracks
 * become music, and the effects move into the first scene.
 * Up to version 2 ambience started at 70. One still there was never set, so it
 * moves to the current start; from version 3 on, a 70 is the user's choice.
 */
function normalize(data: unknown): Session {
  const d = (data ?? {}) as Partial<Session> & { sfx?: Partial<Sfx>[] }
  const oldStart = (Number(d.version) || 1) < 3
  const volumeOf = (volume: number | undefined, group: Group) =>
    volume === undefined || (oldStart && group === 'ambience' && volume === 70) ? trackVolume(group) : clamp(volume)
  const rawScenes = Array.isArray(d.scenes) ? d.scenes : []
  const normSfx = (list: unknown): Sfx[] =>
    (Array.isArray(list) ? (list as Partial<Sfx>[]) : [])
      .filter((s) => typeof s.ytId === 'string')
      .map((s) => ({
        id: s.id ?? uid(),
        ytId: s.ytId!,
        ...fileField(s.file),
        title: s.title ?? '',
        volume: clamp(s.volume ?? 100),
        ...tagsField(s.tags),
      }))
  const scenes: Scene[] = rawScenes.map((s) => ({
    id: s.id ?? uid(),
    name: s.name ?? 'Cena',
    tracks: (Array.isArray(s.tracks) ? s.tracks : [])
      .filter((t) => typeof t.ytId === 'string')
      .map((t) => ({ ...t, group: t.group && GROUP_IDS.has(t.group) ? t.group : ('music' as Group) }))
      .map((t) => ({
        id: t.id ?? uid(),
        ytId: t.ytId!,
        ...fileField(t.file),
        kind: t.kind === 'playlist' ? 'playlist' : 'video',
        title: t.title ?? '',
        volume: volumeOf(t.volume, t.group),
        shuffle: t.shuffle ?? false,
        group: t.group,
        ...(Number(t.endAt) > 0 ? { endAt: Number(t.endAt) } : {}),
        ...(t.fade === false ? { fade: false } : {}),
        ...tagsField(t.tags),
      })),
    sfx: normSfx(s.sfx),
  }))
  const legacySfx = normSfx(d.sfx)
  if (legacySfx.length) {
    if (!scenes.length) scenes.push({ id: uid(), name: 'Cena', tracks: [], sfx: [] })
    scenes[0].sfx.push(...legacySfx)
  }
  const loose = scenes.filter((s) => s.id === LOOSE_ID).map((s) => ({ ...s, name: LOOSE_NAME }))
  return {
    version: 3,
    scenes: [...scenes.filter((s) => s.id !== LOOSE_ID), ...loose],
    master: clamp(d.master ?? 80),
    ambienceMaster: clamp(d.ambienceMaster ?? 100),
    savedAt: Number(d.savedAt) || 0,
  }
}

function tagsField(tags: unknown): { tags?: string[] } {
  return Array.isArray(tags) ? { tags: tags.filter((t) => typeof t === 'string') } : {}
}

function fileField(file: unknown): { file?: string } {
  return typeof file === 'string' && isFile(file) ? { file } : {}
}

function clamp(v: number): number {
  return Math.max(0, Math.min(100, Number(v) || 0))
}

/**
 * Maps a 0..100 slider to a 0..1 gain. Squared so the low end of the
 * slider gets much finer control: 50 gives a quarter of the loudness of
 * 100, and the first few steps above 0 are barely audible.
 */
export function sliderToGain(v: number): number {
  const x = clamp(v) / 100
  return x * x
}

// ---------------------------------------------------------------------------
// Reactive state
// ---------------------------------------------------------------------------

export const session = $state<Session>(load())

/** The scenes the user made, in tab order: all but the holder of loose sounds, which comes last. */
export function realScenes(): Scene[] {
  return session.scenes.filter((s) => s.id !== LOOSE_ID)
}

/** A scene by id. The holder of loose sounds is created the first time it is asked for. */
function sceneFor(sceneId: string): Scene | undefined {
  if (sceneId === LOOSE_ID && !session.scenes.some((s) => s.id === LOOSE_ID)) {
    session.scenes.push({ id: LOOSE_ID, name: LOOSE_NAME, tracks: [], sfx: [] })
  }
  return session.scenes.find((s) => s.id === sceneId)
}

/** Value of runtime.viewSceneId while the library of every scene's sounds is on screen. */
export const ALL_VIEW = '*'

/** A removed track or effect. Its player stays alive too, so undoing brings the sound back in place. */
export interface Removed {
  sceneId: string
  /** Where it was in the scene's list. */
  index: number
  /** Shared by the copies of a sound removed together: they come back together. */
  batch: string
  wasPlaying: boolean
  track?: Track
  sfx?: Sfx
}

export const runtime = $state({
  /** Scene shown in the UI, or ALL_VIEW for the library of every scene's sounds. */
  viewSceneId: (realScenes()[0]?.id ?? null) as string | null,
  /** Scene that was last activated (crossfaded in). */
  activeSceneId: null as string | null,
  /** true while the active scene plays its battle tracks instead of its music. */
  battle: false,
  /** Track being dragged between or within groups, shared by every section. */
  dragTrackId: null as string | null,
  /** A copied track or effect, ready to paste into any scene. Not persisted. */
  clipboard: null as Clip | null,
  status: {} as Record<string, PlayerStatus>,
  /** Ids whose player is running (started and not fading out). Reactive twin of TrackPlayer.active. */
  live: {} as Record<string, boolean>,
  errors: {} as Record<string, string>,
  titles: {} as Record<string, string>,
  /** Which source each sound plays from: a YouTube id or a file. */
  source: {} as Record<string, string>,
  /** A short message at the bottom of the page, gone after a few seconds. */
  notice: '',
  showHelp: false,
  showLink: false,
  /** What the link this page was opened with contained, relative to the local copy. */
  link: { loaded: 'none' as 'none' | 'newer' | 'same' | 'older' },
  /** Automatic send of the link to the Drive form (see publish.ts). */
  publish: { enabled: PUBLISH_ENABLED, status: 'idle' as 'idle' | 'pending' | 'sent' | 'error', at: 0, message: '' },
  /** Automatic read of the latest link from the Drive sheet on open. */
  cloud: { enabled: READ_ENABLED, status: 'idle' as 'idle' | 'checking' | 'updated' | 'current' | 'error', at: 0, message: '' },
  /** A Drive version made elsewhere while this copy also changed. The user picks one; nothing is sent until then. */
  conflict: null as Session | null,
  /** Tracks and effects just removed, kept for a while so the removal can be undone. */
  removed: [] as Removed[],
})

/** JSON of the session without savedAt, fields always in the same order: what counts as a real change. */
function contentOf(s: Session): string {
  const { savedAt: _ignored, ...rest } = normalize(s)
  return JSON.stringify(rest)
}

let lastContent = contentOf(session)
/** true while a remote copy is being applied, so it is not stamped as a local edit. */
let applyingRemote = false

function persist() {
  const content = contentOf(session)
  const changed = content !== lastContent
  if (changed) {
    lastContent = content
    // Always later than the version it was made on, even if that one came
    // from a computer whose clock runs ahead.
    if (!applyingRemote) untrack(() => (session.savedAt = Math.max(Date.now(), session.savedAt + 1)))
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session))
  writeLink(session)
  if (changed && started) schedulePublish()
}

// Publishing waits for a quiet spell after the last edit, so dragging a
// slider sends one link, not fifty.
const PUBLISH_DEBOUNCE_MS = 5000
let publishTimer: number | null = null
let started = false

function schedulePublish() {
  if (!PUBLISH_ENABLED) return
  if (publishTimer !== null) clearTimeout(publishTimer)
  runtime.publish.status = 'pending'
  publishTimer = window.setTimeout(() => {
    publishTimer = null
    void syncNow()
  }, PUBLISH_DEBOUNCE_MS)
}

async function publish() {
  // The address bar is rewritten by an effect, which may not have run yet.
  writeLink(session)
  const at = session.savedAt
  const scenes = JSON.stringify(session.scenes)
  try {
    await publishLink(currentLink())
    markSynced(at, scenes)
    runtime.publish.status = 'sent'
    runtime.publish.at = Date.now()
    runtime.publish.message = ''
  } catch (e) {
    runtime.publish.status = 'error'
    runtime.publish.message = e instanceof Error ? e.message : String(e)
  }
}

// `syncedAt` is the savedAt of the last version this browser knows to be in
// the Drive. Comparing with it, not only with the local savedAt, tells an
// edit made on an up-to-date copy from one made on a stale copy: the second
// one must not replace a newer version it never saw.
const SYNCED_KEY = 'dnd-soundboard-synced'
let syncedAt = loadSyncedAt()
/** The scenes as they were at syncedAt; null when that is not known. */
let syncedScenes = syncedAt === session.savedAt ? JSON.stringify(session.scenes) : null

function loadSyncedAt(): number {
  const raw = localStorage.getItem(SYNCED_KEY)
  // Browsers from before this marker sent every change, so assume theirs arrived.
  return raw === null ? session.savedAt : Number(raw) || 0
}

function markSynced(at: number, scenes = JSON.stringify(session.scenes)) {
  syncedAt = at
  syncedScenes = scenes
  localStorage.setItem(SYNCED_KEY, String(at))
}

// A link with a newer session wins over what this browser had. Then write the
// normalized session once now (so an old-format file is migrated on disk right
// away), and on every change. $effect.root lets us do this outside a component.
loadFromLink()
persist()
started = true
$effect.root(() => {
  $effect(persist)
})

/** Takes over a Drive version, keeping it out of the "local edit" path. */
function adoptRemote(data: Session) {
  // Mark the content as already known so persist() does not stamp it as a local edit.
  lastContent = contentOf(data)
  applyingRemote = true
  try {
    applySession(data)
  } finally {
    applyingRemote = false
  }
  linkSources()
  runtime.conflict = null
  markSynced(data.savedAt)
  runtime.cloud.status = 'updated'
  runtime.cloud.at = Date.now()
}

/** Conflict, answered with the Drive version. */
export function useDriveVersion() {
  if (!runtime.conflict) return
  adoptRemote($state.snapshot(runtime.conflict) as Session)
  runtime.publish.status = 'idle'
}

/** Conflict, answered with this computer's version, which becomes the newest. */
export function keepLocalVersion() {
  const other = runtime.conflict
  if (!other) return
  session.savedAt = Math.max(Date.now(), other.savedAt + 1)
  runtime.conflict = null
  void publish()
}

let syncing = false
let syncAgain = false

/** One sync at a time; a request that arrives meanwhile runs right after. */
async function syncNow() {
  if (syncing) {
    syncAgain = true
    return
  }
  syncing = true
  try {
    await syncOnce()
  } finally {
    syncing = false
  }
  if (syncAgain) {
    syncAgain = false
    void syncNow()
  }
}

/**
 * Reads the newest version from the Drive, then adopts it, sends the local
 * one, or asks. Runs on open, when the tab comes back into view, when the
 * network returns and after each change, so a change is never sent without
 * first looking at what is there.
 */
async function syncOnce() {
  if (!READ_ENABLED) return publish()
  if (!navigator.onLine) {
    if (runtime.publish.status === 'pending') {
      runtime.publish.status = 'error'
      runtime.publish.message = 'sem internet, envia quando voltar'
    }
    return
  }
  runtime.cloud.status = 'checking'
  try {
    const link = await fetchLatestLink()
    const d = link ? (sessionFromUrl(link) as Partial<Session> | null) : null
    if (d && Array.isArray(d.scenes)) {
      const data = normalize(d)
      const edited = session.savedAt > syncedAt
      if (data.savedAt === session.savedAt || contentOf(data) === contentOf(session)) {
        if (data.savedAt > session.savedAt) return adoptRemote(data)
        runtime.conflict = null
        markSynced(session.savedAt)
        if (runtime.publish.status === 'pending') runtime.publish.status = 'idle'
      } else if (edited && data.savedAt > syncedAt) {
        // Both sides changed since they last agreed.
        if (JSON.stringify(session.scenes) !== syncedScenes) {
          runtime.conflict = data
          runtime.publish.status = 'idle'
        } else {
          // Only a master volume moved here: keep it, on top of the newer scenes.
          const { master, ambienceMaster } = session
          adoptRemote(data)
          setMaster(master)
          setAmbienceMaster(ambienceMaster)
          return
        }
      } else if (data.savedAt > session.savedAt) {
        return adoptRemote(data)
      } else {
        await publish()
      }
    } else {
      await publish()
    }
    runtime.cloud.status = 'current'
    runtime.cloud.at = Date.now()
  } catch (e) {
    runtime.cloud.status = 'error'
    runtime.cloud.message = e instanceof Error ? e.message : String(e)
    // Sending without knowing what is there could bury a newer version.
    if (runtime.publish.status === 'pending') {
      runtime.publish.status = 'error'
      runtime.publish.message = 'não consegui ler a Drive, tenta de novo na próxima alteração'
    }
  }
}

void syncNow()
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void syncNow()
})
const recoverPlayers = () => players.forEach((player) => player.recover())
window.addEventListener('online', () => {
  void syncNow()
  recoverPlayers()
})
onFolderChange(() => {
  linkSources()
  players.forEach((player) => player.folderChanged())
})

// ---------------------------------------------------------------------------
// Player registry (plain Map, not reactive on purpose)
// ---------------------------------------------------------------------------

const players = new Map<string, TrackPlayer>()

/** Tracks asked to play before their player existed: id -> fade ms. */
const pendingPlays = new Map<string, number>()

export interface RegisterOptions {
  ytId: string
  file?: string
  kind: Kind
  loop: boolean
  shuffle: boolean
  volume: number
  endAt?: number
}

export function registerPlayer(id: string, host: HTMLElement, opts: RegisterOptions) {
  // Read before unregisterPlayer, which clears the pending entry.
  const pendingFade = pendingPlays.get(id)
  unregisterPlayer(id)
  const player = new TrackPlayer(host, {
    id,
    ytId: opts.ytId,
    file: opts.file,
    kind: opts.kind,
    loop: opts.loop,
    shuffle: opts.shuffle,
    endAt: opts.endAt,
    // The whole folder may sit here without a scene. Where the folder cannot
    // be read, that must not open dozens of videos nobody asked for.
    lazy: () => untrack(() => sceneOfId(id)?.id === LOOSE_ID),
    gain: sliderToGain(opts.volume),
    master: untrack(() => masterFor(id)),
    onStatus: (status, detail) => {
      runtime.status[id] = status
      if (status === 'error') runtime.errors[id] = detail ?? 'erro'
      else delete runtime.errors[id]
    },
    onActive: (on) => {
      if (on) runtime.live[id] = true
      else delete runtime.live[id]
    },
    onSource: (source) => (runtime.source[id] = source),
    onTitle: (title) => {
      runtime.titles[id] = title
      const track = findTrack(id)
      if (track && !track.title) track.title = title
      const sfx = findSfx(id)
      if (sfx && !sfx.title) sfx.title = title
    },
  })
  players.set(id, player)
  if (pendingFade !== undefined) player.play(pendingFade)
}

function sceneOfId(id: string): Scene | undefined {
  return session.scenes.find((s) => s.tracks.some((t) => t.id === id) || s.sfx.some((x) => x.id === id))
}

// The scene on screen buffers first; the rest follow one at a time.
setPrimePriority((player) => (sceneOfId(player.id)?.id === runtime.viewSceneId ? 0 : 1))

export function unregisterPlayer(id: string) {
  players.get(id)?.destroy()
  players.delete(id)
  pendingPlays.delete(id)
  delete runtime.status[id]
  delete runtime.live[id]
  delete runtime.titles[id]
  delete runtime.source[id]
  delete runtime.errors[id]
}

export function getPlayer(id: string): TrackPlayer | undefined {
  return players.get(id)
}

function findTrack(id: string): Track | undefined {
  for (const scene of session.scenes) {
    const track = scene.tracks.find((t) => t.id === id)
    if (track) return track
  }
  // One just removed is still fading out, with its own group and fade.
  return runtime.removed.find((r) => r.track?.id === id)?.track
}

function findSfx(id: string): Sfx | undefined {
  for (const scene of session.scenes) {
    const sfx = scene.sfx.find((s) => s.id === id)
    if (sfx) return sfx
  }
  return undefined
}

/** Fade in: FADE_MS for a scene track unless its Fade button is off; SFX start at once. */
function fadeInFor(id: string): number {
  const track = findTrack(id)
  return track && track.fade !== false ? FADE_MS : 0
}

/** Fade out: always FADE_MS for a scene track, whatever its Fade button says; SFX are cut. */
function fadeOutFor(id: string): number {
  return findTrack(id) ? FADE_MS : 0
}

/**
 * Tracks a scene start plays: the first track of music or battle, whichever
 * mode is on, plus the first ambience track. Every group is an ordered list
 * whose first entry is the default; the rest are alternatives started by hand.
 */
function sceneTargets(scene: Scene): Track[] {
  const mode: Group = runtime.battle ? 'battle' : 'music'
  const out: Track[] = []
  for (const group of [mode, 'ambience'] as Group[]) {
    const first = scene.tracks.find((t) => t.group === group)
    if (first) out.push(first)
  }
  return out
}

// ---------------------------------------------------------------------------
// Playback control
// ---------------------------------------------------------------------------

/** Sounding and staying: playing or fading in. A fade out no longer counts. */
export function isPlaying(id: string): boolean {
  const s = runtime.status[id]
  return s === 'playing' || s === 'fading'
}

export function viewScene(sceneId: string) {
  runtime.viewSceneId = sceneId
}

/**
 * Fade the scene in with its ambience plus music or battle, whichever mode
 * is on. Every other scene track fades out, so switching scenes or modes is
 * a crossfade. Tracks that were not already playing start over (see
 * TrackPlayer.play); ones already playing are left alone.
 */
function startScene(sceneId: string) {
  const scene = session.scenes.find((s) => s.id === sceneId)
  if (!scene) return
  runtime.activeSceneId = sceneId
  runtime.viewSceneId = sceneId
  const wanted = new Set(sceneTargets(scene).map((t) => t.id))
  for (const [id, player] of players) {
    if (wanted.has(id)) continue
    if (player.active && findTrack(id)) player.stop(fadeOutFor(id))
  }
  pendingPlays.clear()
  for (const id of wanted) {
    const player = players.get(id)
    if (!player) pendingPlays.set(id, fadeInFor(id))
    // A track fading out counts as stopped: starting the scene brings it back from where it is.
    else if (!player.active || player.stopping) player.play(fadeInFor(id))
  }
}

/** Scene start: ambience and music. Battle is an explicit step from there. */
export function activateScene(sceneId: string) {
  runtime.battle = false
  startScene(sceneId)
}

/** Fade only this scene's tracks out. */
export function fadeOutScene(sceneId: string) {
  const scene = session.scenes.find((s) => s.id === sceneId)
  if (!scene) return
  if (runtime.activeSceneId === sceneId) runtime.activeSceneId = null
  for (const track of scene.tracks) {
    pendingPlays.delete(track.id)
    players.get(track.id)?.stop(fadeOutFor(track.id))
  }
}

/** Fade every ambient track out. SFX are cut immediately. */
export function stopAll(immediate = false) {
  runtime.activeSceneId = null
  runtime.battle = false
  pendingPlays.clear()
  for (const [id, player] of players) player.stop(immediate ? 0 : fadeOutFor(id))
}

/** Play button on a track card. Starting always restarts, same as a scene start. */
/**
 * Start one track, like the scene's Play button: a track already playing
 * is left alone, one fading out comes back in place. Its scene becomes the
 * active one, so every track sounding in any other scene fades out. Within
 * the scene, music and battle never overlap: every other music or battle
 * track fades out, and the group played sets the scene's mode.
 * A loose track has no scene to switch to, so it joins whatever is playing
 * under those same rules, and stays until another scene starts.
 */
export function playTrack(track: Track) {
  const player = players.get(track.id)
  if (!player || (player.active && !player.stopping)) return
  const scene = sceneOfId(track.id)
  const loose = scene?.id === LOOSE_ID
  const sameScene = loose || runtime.activeSceneId === scene?.id
  if (scene) {
    if (!loose) runtime.activeSceneId = scene.id
    if (track.group !== 'ambience') runtime.battle = track.group === 'battle'
  }
  for (const [id, other] of players) {
    const t = findTrack(id)
    if (!t || t === track) continue
    // Other scenes empty out entirely; this one, loose tracks included, keeps its ambience.
    const together = loose || scene?.tracks.includes(t) || (sameScene && sceneOfId(id)?.id === LOOSE_ID)
    if (together && (t.group === 'ambience' || track.group === 'ambience')) continue
    pendingPlays.delete(id)
    if (other.active) other.stop(fadeOutFor(id))
  }
  player.play(fadeInFor(track.id))
}

/** Fade one track out; nothing happens if it is not sounding. */
export function stopTrack(track: Track) {
  const player = players.get(track.id)
  if (!player || !player.active || player.stopping) return
  pendingPlays.delete(track.id)
  player.stop(fadeOutFor(track.id))
}

/**
 * How far the scene's running tracks have got: still loading, fading in, or
 * playing. Only tracks a start actually began count, so a track that is
 * merely pre-buffering does not show the scene as loading.
 */
export function sceneState(scene: Scene): 'loading' | 'fading' | 'playing' | null {
  let fading = false
  let playing = false
  for (const t of scene.tracks) {
    if (!runtime.live[t.id]) continue
    const s = runtime.status[t.id]
    if (s === 'loading') return 'loading'
    if (s === 'fading') fading = true
    if (s === 'playing') playing = true
  }
  return fading ? 'fading' : playing ? 'playing' : null
}

/** A track of the scene is fading out right now. */
export function sceneStopping(scene: Scene): boolean {
  return scene.tracks.some((t) => runtime.status[t.id] === 'stopping')
}

/**
 * What Parar tudo has to deal with: 'sounding' when something plays, fades
 * in or is about to; 'stopping' when the only sound left is fading out;
 * null when the board is silent.
 */
export function boardState(): 'sounding' | 'stopping' | null {
  let stopping = false
  for (const [id, s] of Object.entries(runtime.status)) {
    if (s === 'playing' || s === 'fading') return 'sounding'
    if (s === 'loading' && runtime.live[id]) return 'sounding'
    if (s === 'stopping') stopping = true
  }
  return stopping ? 'stopping' : null
}

/** Any track of this group is playing or fading in. */
export function groupPlaying(scene: Scene, group: Group): boolean {
  return scene.tracks.some((t) => t.group === group && isPlaying(t.id))
}

/**
 * Heading button of a group. On: fade every playing track of the group out.
 * Off: music and battle start their first track, with the same exclusivity
 * as its play button; ambience starts every one of its tracks, layered.
 * (A scene start still plays only the first ambience track.)
 */
export function toggleGroup(sceneId: string, group: Group) {
  const scene = session.scenes.find((s) => s.id === sceneId)
  if (!scene) return
  const tracks = scene.tracks.filter((t) => t.group === group)
  const active = tracks.filter((t) => {
    const p = players.get(t.id)
    return p?.active && !p.stopping
  })
  if (active.length) {
    for (const t of active) players.get(t.id)?.stop(fadeOutFor(t.id))
    return
  }
  if (group === 'ambience') for (const t of tracks) playTrack(t)
  else if (tracks[0]) playTrack(tracks[0])
}

export function nextInPlaylist(track: Track) {
  players.get(track.id)?.nextInPlaylist()
}

export function applyTrackSettings(track: Track) {
  const player = players.get(track.id)
  if (!player) return
  player.setGain(sliderToGain(track.volume))
  player.setShuffle(track.shuffle)
  player.setEndAt(track.endAt)
}

export function applySfxVolume(sfx: Sfx) {
  players.get(sfx.id)?.setGain(sliderToGain(sfx.volume))
}

/** Master gain for a player: the global master, times the ambience master for ambience tracks. */
function masterFor(id: string): number {
  const m = session.master / 100
  return findTrack(id)?.group === 'ambience' ? m * (session.ambienceMaster / 100) : m
}

function applyMasters() {
  for (const [id, player] of players) player.setMaster(masterFor(id))
}

export function setMaster(value: number) {
  session.master = clamp(value)
  applyMasters()
}

/** Second master that only scales ambience tracks, so they can sit under the music. */
export function setAmbienceMaster(value: number) {
  session.ambienceMaster = clamp(value)
  applyMasters()
}

/**
 * Browsers that refuse muted playback before a user gesture leave players
 * unbuffered; call this on the first click or key press to retry.
 */
/** Manual retry after a player error: rebuilds that track's YouTube players. */
export function retryPlayer(id: string) {
  delete runtime.errors[id]
  players.get(id)?.reload()
}

export function primeAll() {
  for (const player of players.values()) player.prime()
}

export function playSfx(sfx: Sfx) {
  players.get(sfx.id)?.playOnce()
}

// ---------------------------------------------------------------------------
// Session editing
// ---------------------------------------------------------------------------

export function addScene(name = 'Nova cena'): Scene {
  const scene: Scene = { id: uid(), name, tracks: [], sfx: [] }
  const index = realScenes().length
  session.scenes.splice(index, 0, scene)
  viewScene(scene.id)
  // Return the reactive proxy, not the plain object we inserted.
  return session.scenes[index]
}

export function removeScene(sceneId: string) {
  const index = session.scenes.findIndex((s) => s.id === sceneId)
  if (index < 0) return
  for (const track of session.scenes[index].tracks) unregisterPlayer(track.id)
  for (const sfx of session.scenes[index].sfx) unregisterPlayer(sfx.id)
  runtime.removed = runtime.removed.filter((r) => r.sceneId !== sceneId)
  session.scenes.splice(index, 1)
  if (runtime.activeSceneId === sceneId) runtime.activeSceneId = null
  if (runtime.viewSceneId === sceneId) runtime.viewSceneId = realScenes()[Math.max(0, index - 1)]?.id ?? null
}

/** Moves a scene so it ends up at `target` in the list (clamped). Used by tab drag and drop. */
export function moveSceneTo(sceneId: string, target: number) {
  const index = session.scenes.findIndex((s) => s.id === sceneId)
  if (index < 0) return
  target = Math.max(0, Math.min(realScenes().length - 1, target))
  if (target === index) return
  const [scene] = session.scenes.splice(index, 1)
  session.scenes.splice(target, 0, scene)
}

// ---------------------------------------------------------------------------
// One sound, two sources: a file of the folder and a YouTube video
// ---------------------------------------------------------------------------

/** Both sources of a sound, when the folder's list pairs them. YouTube goes in ytId, so it plays anywhere. */
function sourcesOf(ytId: string, kind: Kind = 'video', file?: string): { ytId: string; file?: string } {
  if (kind === 'playlist') return { ytId }
  if (isFile(ytId)) {
    const video = videoOf(ytId)
    return video ? { ytId: video, file: ytId } : { ytId }
  }
  // A file that was renamed is found again through the folder's list.
  const found = file && hasFile(file) ? file : (fileOf(ytId) ?? file)
  return found ? { ytId, file: found } : { ytId }
}

/** The name of the sound's file, while the folder has it: the board shows the folder's names. */
export function fileName(sound: { ytId: string; file?: string }): string | undefined {
  const file = sound.file ?? sound.ytId
  return isFile(file) && hasFile(file) ? fileTitle(locate(file)!) : undefined
}

/**
 * Gives every sound its other source and its file's name, once the folder is known. Players
 * keep going. It says nothing new about the session, so it does not count
 * as an edit: opening a page must not make it look newer than the Drive's.
 */
function linkSources() {
  const clean = contentOf(session) === lastContent
  const synced = JSON.stringify(session.scenes) === syncedScenes
  let changed = false
  for (const scene of session.scenes) {
    for (const sound of [...scene.tracks, ...scene.sfx]) {
      const { ytId, file } = sourcesOf(sound.ytId, (sound as Partial<Track>).kind, sound.file)
      const title = fileName({ ytId, file }) ?? sound.title
      const tags = sound.tags ?? listedTags({ ytId, file })
      if (ytId === sound.ytId && file === sound.file && title === sound.title && tags === sound.tags) continue
      sound.ytId = ytId
      sound.file = file
      sound.title = title
      if (tags) sound.tags = [...tags]
      changed = true
    }
  }
  if (!changed) return
  if (clean) lastContent = contentOf(session)
  if (synced) syncedScenes = JSON.stringify(session.scenes)
}

type Sources = { ytId: string; file?: string }
function sameSound(a: Sources, b: Sources): boolean {
  if (a.ytId === b.ytId) return true
  const [fa, fb] = [a, b].map((s) => s.file ?? (isFile(s.ytId) ? s.ytId : undefined))
  return !!fa && !!fb && sameFile(fa, fb)
}

/** The tags of a sound about to be added: those of its other copies, else the folder's list's. */
function tagsFor(sound: Sources): { tags?: string[] } {
  const twin = session.scenes.flatMap((s) => [...s.tracks, ...s.sfx]).find((s) => s.tags && sameSound(s, sound))
  const tags = twin?.tags ?? listedTags(sound)
  return tags ? { tags: [...tags] } : {}
}

/** Always on offer. They are the kinds of place and moment the Bardify channel sorts its music by. */
const TAGS = ['Cidades', 'Eventos', 'Lugares', 'Masmorras', 'Planos', 'Taverna', 'Viagem']

/** Tags some sound has, in alphabetical order. */
function usedTags(): string[] {
  const used = new Set(session.scenes.flatMap((s) => [...s.tracks, ...s.sfx].flatMap((x) => x.tags ?? [])))
  return [...used].sort((a, b) => a.localeCompare(b, 'pt'))
}
export function allTags(): string[] {
  return [...new Set([...TAGS, ...folder.tags, ...usedTags()])].sort((a, b) => a.localeCompare(b, 'pt'))
}

/** Tags belong to the sound, so every copy of it gets them, in any scene or section. */
export function setTag(sound: Track | Sfx, tag: string, on: boolean) {
  const tags = (sound.tags ?? []).filter((t) => t !== tag)
  if (on) tags.push(tag)
  for (const scene of session.scenes) for (const s of [...scene.tracks, ...scene.sfx]) if (s === sound || sameSound(s, sound)) s.tags = [...tags]
}

let noticeTimer = 0
function notify(text: string) {
  runtime.notice = text
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => (runtime.notice = ''), 6000)
}

/**
 * What the add boxes call. The same sound is not added twice, whichever
 * source it comes from: one already in the scene stays as it is, and so
 * does any one when adding to no scene. One without a scene moves into the
 * scene asked for. Different scenes can each have their own; so can a track
 * and an effect, which play differently.
 */
export function addSound(sceneId: string, section: Group | 'sfx', ytId: string, kind: Kind, title = '') {
  const wanted = sourcesOf(ytId, kind)
  const listOf = (s: Scene): (Track | Sfx)[] => (section === 'sfx' ? s.sfx : s.tracks)
  const places = [sceneId, ...(sceneId === LOOSE_ID ? realScenes().map((s) => s.id) : [LOOSE_ID])]
  for (const place of places) {
    const scene = session.scenes.find((s) => s.id === place)
    const found = scene && listOf(scene).find((s) => sameSound(s, wanted))
    if (!scene || !found) continue
    const name = found.title || runtime.titles[found.id] || 'Esse som'
    if (place === LOOSE_ID && sceneId !== LOOSE_ID) {
      moveToScene(found.id, sceneId)
      if (section !== 'sfx') moveTrackTo(sceneId, found.id, section, Infinity)
      notify(`«${name}» já existia sem cena: passou para ${sceneOfId(found.id)?.name}`)
      return
    }
    const where = 'group' in found ? GROUPS.find((g) => g.id === found.group)!.label : 'Efeitos'
    notify(`«${name}» já está em ${place === LOOSE_ID ? '' : `${scene.name}, `}${where}`)
    return
  }
  if (section === 'sfx') addSfx(sceneId, ytId, title)
  else addTrack(sceneId, section, ytId, kind, title)
}

/** Files of the folder that are not on the board yet, in any scene or in none. */
export function missingFiles(): string[] {
  if (folder.status !== 'ready') return []
  const sounds = session.scenes.flatMap((s) => [...s.tracks, ...s.sfx])
  const have = new Set<string | undefined>()
  for (const { ytId, file } of sounds) {
    have.add(ytId)
    for (const id of [ytId, file]) if (id && isFile(id)) have.add(locate(id))
  }
  return folder.files.filter((file) => {
    const video = videoOf(file)
    if (have.has(file) || (video && have.has(video))) return false
    if (video) have.add(video)
    return true
  })
}

/** A sound the add boxes can offer by name. */
export interface Found {
  /** What to add: the file while the folder has it, else the YouTube id. */
  ytId: string
  kind: Kind
  title: string
  section: Group | 'sfx'
}

/** Text as it is searched: no accents, no capitals. */
export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * Sounds with all the words written, in any order: those on the board, from
 * YouTube or the folder, and the folder's files that are not on it yet. Each
 * sound comes once. First the names that start with the text, then those
 * with words that start with it, then the rest. A single letter is in almost
 * every name, so it only counts at the start of a word.
 */
export function findSounds(text: string): Found[] {
  const words = plain(text).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const board = listSounds((scene): (Track | Sfx)[] => [...scene.tracks, ...scene.sfx]).map(({ copies: [{ sound }] }): Found => {
    const file = [sound.file, sound.ytId].find((id) => id && isFile(id) && hasFile(id))
    return {
      ytId: file ? locate(file)! : sound.ytId,
      kind: 'kind' in sound ? sound.kind : 'video',
      title: sound.title || runtime.titles[sound.id] || '',
      section: 'group' in sound ? sound.group : 'sfx',
    }
  })
  const files = missingFiles().map((file): Found => ({ ytId: file, kind: 'video', title: fileTitle(file), section: sectionOf(file) }))
  const start = plain(text).trim()
  const rank = ({ title }: Found) => {
    const name = plain(title)
    if (name.startsWith(start)) return 0
    const starts = name.split(/[^\p{L}\p{N}]+/u)
    if (words.every((w) => starts.some((s) => s.startsWith(w)))) return 1
    return start.length > 1 && words.every((w) => name.includes(w)) ? 2 : 3
  }
  return [...new Map([...board, ...files].map((f) => [f.ytId, f])).values()]
    .map((f) => ({ f, at: rank(f) }))
    .filter(({ at }) => at < 3)
    .sort((a, b) => a.at - b.at || a.f.title.localeCompare(b.f.title, 'pt'))
    .map(({ f }) => f)
}

/** Adds missing files without a scene, each in the section of its subfolder. */
export function addFolder(files = missingFiles()) {
  for (const file of files) {
    const section = sectionOf(file)
    if (section === 'sfx') addSfx(LOOSE_ID, file, fileTitle(file))
    else addTrack(LOOSE_ID, section, file, 'video', fileTitle(file))
  }
  notify(`${files.length === 1 ? '1 som adicionado' : `${files.length} sons adicionados`} em ♪ Todas`)
}

/** Names of the files this computer has already brought in, so one removed from the board stays out. */
const SEEN_KEY = 'dnd-soundboard-pasta'
/** More than this is hardly a sound folder: left for the button in Todas. */
const IMPORT_MAX = 200

/**
 * The header's Pasta button. Choosing a folder brings in all its sounds. The
 * browser also asks for a click to read the same folder again on a later
 * visit; that one brings in only files not seen before.
 */
export async function openSounds() {
  const how = await openFolder()
  if (!how || folder.status !== 'ready') return
  // That click is often the first thing done on the page. Adding before the
  // newest version arrives from the Drive would look like a conflict.
  for (let i = 0; syncing && i < 100; i++) await new Promise((r) => setTimeout(r, 100))
  if (runtime.conflict) return
  let seen: string[] = []
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')
  } catch {
    /* unreadable: as if nothing was seen */
  }
  const known = new Set(seen)
  const files = missingFiles().filter((file) => how === 'chosen' || !known.has(nameKey(file)))
  if (files.length > IMPORT_MAX) return notify(`A pasta tem ${files.length} sons. Para os juntar todos, usa + Pasta em ♪ Todas`)
  if (files.length) addFolder(files)
  localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...seen, ...folder.files.map(nameKey)])]))
}

/**
 * Puts another sound in the place of one that cannot play. Its name, volume,
 * position and the rest stay. False when the scene already has that sound,
 * which would leave it there twice.
 */
export function replaceSound(id: string, ytId: string, kind: Kind): boolean {
  const scene = sceneOfId(id)
  const track = scene?.tracks.find((t) => t.id === id)
  const target = track ?? scene?.sfx.find((s) => s.id === id)
  if (!scene || !target) return false
  const sources = sourcesOf(ytId, kind)
  const twin = (track ? scene.tracks : scene.sfx).find((s) => s.id !== id && sameSound(s, sources))
  if (twin) {
    notify(`«${twin.title || runtime.titles[twin.id] || 'Esse som'}» já está em ${scene.name}`)
    return false
  }
  if (target.ytId === sources.ytId && target.file === sources.file) {
    retryPlayer(id)
    return true
  }
  target.ytId = sources.ytId
  target.file = sources.file
  target.title = fileName(target) ?? target.title
  if (track) track.kind = kind
  return true
}

export function addTrack(
  sceneId: string,
  group: Group,
  ytId: string,
  kind: Kind,
  title = '',
  extra: Partial<Pick<Track, 'file' | 'volume' | 'shuffle' | 'endAt' | 'fade'>> = {},
): Track | null {
  const scene = sceneFor(sceneId)
  if (!scene) return null
  const { file, ...settings } = extra
  const track: Track = {
    id: uid(),
    ...sourcesOf(ytId, kind, file),
    kind,
    title,
    volume: trackVolume(group),
    shuffle: false,
    group,
    ...settings,
  }
  track.title = fileName(track) ?? title
  Object.assign(track, tagsFor(track))
  scene.tracks.push(track)
  return track
}

// ---------------------------------------------------------------------------
// Copy and paste between scenes
// ---------------------------------------------------------------------------

/** What a copied track or effect carries: everything but its id and group. */
export interface Clip {
  ytId: string
  file?: string
  kind: Kind
  title: string
  volume: number
  shuffle: boolean
  endAt?: number
  fade?: boolean
}

export function copyTrack(track: Track) {
  runtime.clipboard = {
    ytId: track.ytId,
    file: track.file,
    kind: track.kind,
    title: track.title || runtime.titles[track.id] || '',
    volume: track.volume,
    shuffle: track.shuffle,
    ...(track.endAt ? { endAt: track.endAt } : {}),
    ...(track.fade === false ? { fade: false } : {}),
  }
}

export function copySfx(sfx: Sfx) {
  runtime.clipboard = { ytId: sfx.ytId, file: sfx.file, kind: 'video', title: sfx.title || runtime.titles[sfx.id] || '', volume: sfx.volume, shuffle: false }
}

/** Pastes the clipboard as a new track of `group` in the scene. The clipboard stays, for more scenes. */
export function pasteAsTrack(sceneId: string, group: Group) {
  const c = runtime.clipboard
  if (!c) return
  addTrack(sceneId, group, c.ytId, c.kind, c.title, { file: c.file, volume: c.volume, shuffle: c.shuffle, endAt: c.endAt, fade: c.fade })
}

/** Pastes the clipboard as a new effect. Only videos: effects do not loop playlists. */
export function pasteAsSfx(sceneId: string) {
  const c = runtime.clipboard
  if (!c || c.kind !== 'video') return
  addSfx(sceneId, c.ytId, c.title, c.volume, c.file)
}

export function clearClipboard() {
  runtime.clipboard = null
}

/**
 * Moves a track to position `target` inside `group`, which may be a different
 * group from the one it is in now. Dropping into a group that already has
 * tracks adds to it; nothing is replaced. The player is untouched.
 */
export function moveTrackTo(sceneId: string, trackId: string, group: Group, target: number) {
  const scene = session.scenes.find((s) => s.id === sceneId)
  const track = scene?.tracks.find((t) => t.id === trackId)
  if (!scene || !track) return
  track.group = group
  // The ambience master applies by group, so a moved track picks up the right one.
  players.get(trackId)?.setMaster(masterFor(trackId))
  const members = scene.tracks.filter((t) => t.group === group && t.id !== trackId)
  target = Math.max(0, Math.min(members.length, target))
  members.splice(target, 0, track)
  // Groups are shown separately, so their relative order in the array does not matter.
  scene.tracks = [...scene.tracks.filter((t) => t.group !== group), ...members]
}

/**
 * Turns a track into an effect of the same scene. An effect plays once and
 * has no end point or fade, so those are dropped, and it needs a player of
 * its own, so a track that was sounding stops. Playlists cannot be effects.
 * `target` is its position among the scene's effects.
 */
export function trackToSfx(sceneId: string, trackId: string, target: number) {
  const track = session.scenes.find((s) => s.id === sceneId)?.tracks.find((t) => t.id === trackId)
  if (!track || track.kind !== 'video') return
  const sfx = addSfx(sceneId, track.ytId, track.title, track.volume, track.file)
  if (sfx) moveSfxTo(sceneId, sfx.id, target)
  const scene = session.scenes.find((s) => s.id === sceneId)
  if (scene) scene.tracks = scene.tracks.filter((t) => t.id !== trackId)
}

/** Moves an effect to position `target` in its scene. Its key follows its position; its player is untouched. */
export function moveSfxTo(sceneId: string, sfxId: string, target: number) {
  const scene = session.scenes.find((s) => s.id === sceneId)
  const sfx = scene?.sfx.find((s) => s.id === sfxId)
  if (!scene || !sfx) return
  const rest = scene.sfx.filter((s) => s.id !== sfxId)
  rest.splice(Math.max(0, Math.min(rest.length, target)), 0, sfx)
  scene.sfx = rest
}

/** Turns an effect into a looping track at position `target` of `group`, in the same scene. */
export function sfxToTrack(sceneId: string, sfxId: string, group: Group, target: number) {
  const sfx = session.scenes.find((s) => s.id === sceneId)?.sfx.find((s) => s.id === sfxId)
  if (!sfx) return
  const track = addTrack(sceneId, group, sfx.ytId, 'video', sfx.title, { file: sfx.file, volume: sfx.volume })
  if (track) moveTrackTo(sceneId, track.id, group, target)
  const scene = session.scenes.find((s) => s.id === sceneId)
  if (scene) scene.sfx = scene.sfx.filter((s) => s.id !== sfxId)
}

/** Moves a track or effect to the end of another scene. Its player is untouched, so it keeps sounding. */
export function moveToScene(id: string, sceneId: string) {
  const from = sceneOfId(id)
  const to = sceneFor(sceneId)
  if (!from || !to || from === to) return
  const track = from.tracks.find((t) => t.id === id)
  const sfx = from.sfx.find((s) => s.id === id)
  if (track) {
    from.tracks = from.tracks.filter((t) => t.id !== id)
    to.tracks.push(track)
  }
  if (sfx) {
    from.sfx = from.sfx.filter((s) => s.id !== id)
    to.sfx.push(sfx)
  }
  players.get(id)?.wake()
}

// ---------------------------------------------------------------------------
// One sound in several scenes. Each scene keeps its own copy, with its own
// player and settings; Todas shows them as one row.
// ---------------------------------------------------------------------------

export interface Copy<T extends Track | Sfx> {
  scene: Scene
  sound: T
}
export interface Listed<T extends Track | Sfx> {
  key: string
  copies: Copy<T>[]
  /** The copy its card stands for: the one heard, else the active scene's, else the first. */
  shown: Copy<T>
}

/** Groups the copies of each sound, in the order the sounds first appear. */
export function listSounds<T extends Track | Sfx>(pick: (scene: Scene) => T[]): Listed<T>[] {
  const rows = new Map<string, Copy<T>[]>()
  for (const scene of session.scenes) {
    for (const sound of pick(scene)) {
      const key = (isFile(sound.ytId) && locate(sound.ytId)) || sound.ytId
      const row = rows.get(key)
      if (row) row.push({ scene, sound })
      else rows.set(key, [{ scene, sound }])
    }
  }
  return [...rows].map(([key, copies]) => {
    const shown =
      copies.find((c) => runtime.live[c.sound.id] || isPlaying(c.sound.id)) ??
      copies.find((c) => runtime.status[c.sound.id] === 'stopping') ??
      copies.find((c) => c.scene.id === runtime.activeSceneId) ??
      copies[0]
    return { key, copies, shown }
  })
}

/** Puts a sound in one more scene, with the same settings. One without a scene just moves there. */
export function addToScene(id: string, sceneId: string) {
  const from = sceneOfId(id)
  if (!from || from.id === LOOSE_ID) return moveToScene(id, sceneId)
  const track = from.tracks.find((t) => t.id === id)
  const sfx = from.sfx.find((s) => s.id === id)
  if (track) {
    const { file, volume, shuffle, endAt, fade } = track
    addTrack(sceneId, track.group, track.ytId, track.kind, track.title, { file, volume, shuffle, endAt, fade })
  }
  if (sfx) addSfx(sceneId, sfx.ytId, sfx.title, sfx.volume, sfx.file)
}

/** Takes a sound out of a scene. Out of its last one, it stays on the board without a scene. */
export function takeFromScene(copies: Copy<Track | Sfx>[], sceneId: string) {
  const here = copies.filter((c) => c.scene.id === sceneId)
  if (here.length && here.length === copies.length) moveToScene(here.shift()!.sound.id, LOOSE_ID)
  removeSounds(here.map((c) => c.sound.id))
}

/** Removes sounds together: one Desfazer brings them all back. */
export function removeSounds(ids: string[]) {
  const batch = uid()
  for (const id of ids) {
    const scene = sceneOfId(id)
    if (!scene) continue
    if (scene.tracks.some((t) => t.id === id)) removeTrack(scene.id, id, batch)
    else removeSfx(scene.id, id, batch)
  }
}

/** Gives the other copies of a sound the settings just changed in one of them. */
export function shareSettings<T extends Track | Sfx>(from: T, to: T[], ...keys: (keyof T)[]) {
  for (const sound of to) {
    for (const key of keys) sound[key] = from[key]
    if ('group' in sound) applyTrackSettings(sound)
    else applySfxVolume(sound)
  }
}

/** How long a removal can be undone. Longer than a fade, so the sound leaves before its player does. */
const UNDO_MS = 8000

/** Takes a sound out of the undo list for good, player included (see Players.svelte). */
export function forgetRemoved(id: string) {
  runtime.removed = runtime.removed.filter((r) => (r.track ?? r.sfx)!.id !== id)
}

function keepForUndo(entry: Removed) {
  const id = (entry.track ?? entry.sfx)!.id
  runtime.removed.push(entry)
  window.setTimeout(() => forgetRemoved(id), UNDO_MS)
}

/** Removes a track with a fade out. It can be undone for a few seconds. */
export function removeTrack(sceneId: string, trackId: string, batch = trackId) {
  const scene = session.scenes.find((s) => s.id === sceneId)
  const index = scene?.tracks.findIndex((t) => t.id === trackId) ?? -1
  if (!scene || index < 0) return
  const track = scene.tracks[index]
  const wasPlaying = !!runtime.live[trackId]
  stopTrack(track)
  keepForUndo({ sceneId, index, batch, wasPlaying, track: $state.snapshot(track) as Track })
  scene.tracks = scene.tracks.filter((t) => t.id !== trackId)
}

/** Brings back everything removed together, last out first in, so each finds its old place. */
export function undoRemove(batch: string) {
  const ids = runtime.removed.filter((r) => r.batch === batch).map((r) => (r.track ?? r.sfx)!.id)
  for (const id of ids.reverse()) putBack(id)
}

/** Puts a removed sound back where it was, playing again if it was and nothing took its place. */
function putBack(id: string) {
  const entry = runtime.removed.find((r) => (r.track ?? r.sfx)!.id === id)
  const scene = session.scenes.find((s) => s.id === entry?.sceneId)
  if (entry && scene && sceneOfId(id) === undefined) {
    const { track, sfx } = $state.snapshot(entry) as Removed
    if (track) scene.tracks.splice(entry.index, 0, track)
    if (sfx) scene.sfx.splice(entry.index, 0, sfx)
  }
  forgetRemoved(id)
  const back = scene?.tracks.find((t) => t.id === id)
  if (!entry?.wasPlaying || !scene || !back || (scene.id !== LOOSE_ID && runtime.activeSceneId !== scene.id)) return
  const replaced = back.group !== 'ambience' && session.scenes.some((s) => s.tracks.some((t) => t.group !== 'ambience' && runtime.live[t.id]))
  if (!replaced) playTrack(back)
}

export function addSfx(sceneId: string, ytId: string, title = '', volume = 100, file?: string): Sfx | null {
  const scene = sceneFor(sceneId)
  if (!scene) return null
  const sfx: Sfx = { id: uid(), ...sourcesOf(ytId, 'video', file), title, volume }
  sfx.title = fileName(sfx) ?? title
  Object.assign(sfx, tagsFor(sfx))
  scene.sfx.push(sfx)
  return sfx
}

/** Removes an effect. It can be undone for a few seconds. */
export function removeSfx(sceneId: string, sfxId: string, batch = sfxId) {
  const scene = session.scenes.find((s) => s.id === sceneId)
  const index = scene?.sfx.findIndex((s) => s.id === sfxId) ?? -1
  if (!scene || index < 0) return
  players.get(sfxId)?.stop(0)
  keepForUndo({ sceneId, index, batch, wasPlaying: false, sfx: $state.snapshot(scene.sfx[index]) as Sfx })
  scene.sfx = scene.sfx.filter((s) => s.id !== sfxId)
}

// ---------------------------------------------------------------------------
// Import / export
// ---------------------------------------------------------------------------

export function exportSession() {
  const blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `dnd-soundboard-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Replaces the session in place. Players whose track keeps its id and video
 * survive (PlayerHost recreates the others), so a cloud copy can be applied
 * while something plays.
 */
function applySession(data: Session) {
  session.scenes = data.scenes
  session.master = data.master
  session.ambienceMaster = data.ambienceMaster
  session.savedAt = data.savedAt
  for (const scene of session.scenes) {
    for (const t of scene.tracks) applyTrackSettings(t)
    for (const s of scene.sfx) applySfxVolume(s)
  }
  applyMasters()
  if (runtime.activeSceneId && !session.scenes.some((s) => s.id === runtime.activeSceneId)) {
    runtime.activeSceneId = null
    runtime.battle = false
  }
  if (runtime.viewSceneId !== ALL_VIEW && !session.scenes.some((s) => s.id === runtime.viewSceneId)) {
    runtime.viewSceneId = realScenes()[0]?.id ?? null
  }
}

export async function importSession(file: File) {
  const data = normalize(JSON.parse(await file.text()))
  stopAll(true)
  data.savedAt = Date.now()
  applySession(data)
  linkSources()
}

// ---------------------------------------------------------------------------
// Session in the link (see sync.ts). Newest copy wins, by savedAt.
// ---------------------------------------------------------------------------

/**
 * On startup: if the link carries a session newer than the local one, take
 * it. Called once, before the first persist rewrites the link.
 */
function loadFromLink() {
  const d = sessionFromLink() as Partial<Session> | null
  if (!d || !Array.isArray(d.scenes)) return
  const data = normalize(d)
  if (data.savedAt > session.savedAt) {
    // No players exist yet at startup, so a plain replacement is enough.
    applyingRemote = true
    try {
      session.scenes = data.scenes
      session.master = data.master
      session.ambienceMaster = data.ambienceMaster
      session.savedAt = data.savedAt
      runtime.viewSceneId = realScenes()[0]?.id ?? null
    } finally {
      applyingRemote = false
    }
    // Some computer made this version; what the Drive has is compared with it from here on.
    markSynced(data.savedAt)
    runtime.link.loaded = 'newer'
  } else {
    runtime.link.loaded = data.savedAt === session.savedAt ? 'same' : 'older'
  }
}
