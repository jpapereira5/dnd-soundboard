export type Kind = 'video' | 'playlist'

/**
 * Where a track sits inside its scene.
 * - ambience: always on while the scene plays.
 * - music / battle: one or the other. Switching fades the other group out.
 */
export type Group = 'ambience' | 'music' | 'battle'

export const GROUPS: { id: Group; label: string }[] = [
  { id: 'ambience', label: 'Ambiente' },
  { id: 'music', label: 'Música' },
  { id: 'battle', label: 'Combate' },
]

export interface Track {
  id: string
  /** YouTube video or playlist id, or "pasta/<path>" for a file of the sound folder (see folder.svelte.ts). */
  ytId: string
  /** The same sound as a file of the folder, when `ytId` is its YouTube video. Preferred while it can be read. */
  file?: string
  kind: Kind
  title: string
  /** 0..100 */
  volume: number
  /** playlists only */
  shuffle: boolean
  group: Group
  /**
   * Seconds. Loop back here instead of at the real end of the video, so a
   * track can skip an outro. Undefined means play to the end. Videos only.
   */
  endAt?: number
  /** false: start at once instead of fading in over FADE_MS. Fade out is never skipped. Default true. */
  fade?: boolean
  /** Words to find the sound by, the same in all its copies. Undefined: never set, so the folder's list may. */
  tags?: string[]
}

export interface Sfx {
  id: string
  ytId: string
  /** As in Track. */
  file?: string
  title: string
  /** 0..100 */
  volume: number
  /** As in Track. */
  tags?: string[]
}

export interface Scene {
  id: string
  name: string
  tracks: Track[]
  /** One-shot effects of this scene, fired by button or key. */
  sfx: Sfx[]
}

/**
 * Id of the holder for sounds that belong to no scene. It is stored as a
 * scene, always the last one, so everything that walks the scenes finds
 * those sounds; it is never shown or started as one. Being a plain scene
 * also means a page still running an older version keeps them.
 */
export const LOOSE_ID = 'loose'
export const LOOSE_NAME = 'Sem cena'

/** Fade in/out time used everywhere: scenes, tracks and the loop crossfade. */
export const FADE_MS = 6000

/** Slider a new track starts at. Ambience plays under the music, so it starts lower. */
export const trackVolume = (group: Group) => (group === 'ambience' ? 30 : 70)

export interface Session {
  /** Up to 2, ambience tracks started at 70 like the rest (see normalize). */
  version: 3
  scenes: Scene[]
  /** 0..100 */
  master: number
  /** 0..100, applied on top of master to ambience tracks only. */
  ambienceMaster: number
  /** Time of the last local change (ms). Newest copy wins when syncing. */
  savedAt: number
}

/** 'asleep' loads when played (see TrackPlayer.wake); 'fading' is a fade in; 'stopping' a fade out. */
export type PlayerStatus = 'asleep' | 'idle' | 'loading' | 'playing' | 'fading' | 'stopping' | 'error'

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}
