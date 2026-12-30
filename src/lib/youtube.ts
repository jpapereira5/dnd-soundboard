import { FilePlayer, STATE, type MediaPlayer } from './files'
import { ERR, folder, folderKnown, hasFile, isFile } from './folder.svelte'
import { FADE_MS, type Kind, type PlayerStatus } from './types'

declare global {
  interface Window {
    YT?: typeof YT
    onYouTubeIframeAPIReady?: () => void
  }
}

let apiPromise: Promise<typeof YT> | null = null

/** Injects the IFrame API script once and resolves when `YT.Player` is usable. */
export function loadYouTubeApi(): Promise<typeof YT> {
  if (apiPromise) return apiPromise
  apiPromise = new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT)
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      resolve(window.YT!)
    }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => {
      // Forget the attempt, so the next player to load tries again.
      apiPromise = null
      script.remove()
      reject(new Error('YouTube unreachable'))
    }
    document.head.appendChild(script)
  })
  return apiPromise
}

export interface TrackPlayerOptions {
  /** Track or effect id, so the priming queue can ask what to load first. */
  id: string
  ytId: string
  /** The same sound in the folder; used instead of the video while it can be read. */
  file?: string
  kind: Kind
  loop: boolean
  shuffle: boolean
  /** Seconds; loop back here instead of at the end of the video. */
  endAt?: number
  /** Asked before loading a video that stands in for a file: true leaves it for when it is played. */
  lazy?: () => boolean
  /** 0..1 */
  gain: number
  /** 0..1 */
  master: number
  onStatus?: (status: PlayerStatus, detail?: string) => void
  onTitle?: (title: string) => void
  /** Told whenever the track starts or stops counting as sounding (active and not fading out). */
  onActive?: (on: boolean) => void
  /** Told which of the two sources is loading: a YouTube id or a file. */
  onSource?: (source: string) => void
}

const FADE_STEP_MS = 40

/**
 * Shape of a fade over time (t in 0..1 → progress in 0..1).
 * - `scene`: slow start, then a steady climb that is still audible in the
 *   last second. Used for scene and track fades: on YouTube's scale the top
 *   fifth of the range barely registers, so a curve that flattens early
 *   makes a fade feel shorter than it is.
 * - `cross`: smoothstep, symmetric with cross(t) + cross(1 - t) = 1, so the
 *   two sides of the loop crossfade always sum to the same volume.
 */
export type FadeShape = 'scene' | 'cross'
const SHAPES: Record<FadeShape, (t: number) => number> = {
  scene: (t) => Math.pow(t, 1.5),
  cross: (t) => t * t * (3 - 2 * t),
}
/** Overlap between the end of a looping video and its restart. */
const LOOP_CROSSFADE_MS = FADE_MS
const LOOP_POLL_MS = 250
/** A pause must last this long to count: YouTube reports short ones while it seeks. */
const PAUSE_CONFIRM_MS = 600
/** Transient errors further apart than this do not add up towards the retry limit. */
const RELOAD_WINDOW_MS = 60_000

const ERROR_MESSAGES: Record<number, string> = {
  2: 'ID inválido',
  5: 'erro do leitor HTML5',
  100: 'vídeo não encontrado',
  101: 'o autor não permite embed',
  150: 'o autor não permite embed',
  [ERR.MISSING]: 'não está na pasta',
  [ERR.UNREADABLE]: 'não consegui ler o ficheiro',
  [ERR.LOCKED]: 'clica em Pasta',
  [ERR.NO_FOLDER]: 'falta a pasta',
  [ERR.UNSUPPORTED]: 'ficheiros só no Chrome ou Edge',
  [ERR.OFFLINE]: 'sem internet',
}

/**
 * One player, YouTube or file, plus its own fade envelope (`level`, 0..1).
 * Volume applied = 100 * gain * master * level. The shape of a fade lives
 * in how `level` moves over time (see FadeShape), not here. `gain` already
 * carries the slider curve (see `sliderToGain`). The value is passed
 * unrounded: a whole-number step from 0 to 1 is too coarse at the quiet end.
 */
class Voice {
  player: MediaPlayer | null = null
  ready = false
  level = 0
  private fadeTimer: number | null = null
  /** Fade waiting for the player to actually start emitting sound. */
  private armed: { target: number; ms: number; shape: FadeShape; done?: () => void; onStart?: () => void } | null = null
  /** Set once the player has played at least once, so the next playVideo starts without buffering. */
  buffered = false
  /** Playing silently just to buffer; paused again as soon as PLAYING arrives. */
  priming = false
  /** Told when a priming run ends, however it ends. Set by the priming queue. */
  onPrimed: (() => void) | null = null

  constructor(private readonly volumeFor: (level: number) => number) {}

  /** A fade is armed but the sound it goes with has not started yet. */
  get waiting(): boolean {
    return this.armed !== null
  }

  get fading(): boolean {
    return this.fadeTimer !== null
  }

  applyVolume() {
    if (!this.ready || !this.player) return
    const v = this.volumeFor(this.level)
    this.player.setVolume(Math.max(0, Math.min(100, v)))
  }

  cancelFade() {
    this.armed = null
    if (this.fadeTimer !== null) {
      clearInterval(this.fadeTimer)
      this.fadeTimer = null
    }
  }

  /**
   * Like fadeTo, but the ramp only starts once the player reports PLAYING
   * (see startArmedFade). playVideo() on a video that is not buffered yet
   * takes a while before any sound comes out; a fade started right away
   * would be half done by then and the sound would come in with a jump.
   */
  armFade(target: number, ms: number, shape: FadeShape, done?: () => void, onStart?: () => void) {
    this.cancelFade()
    this.armed = { target, ms, shape, done, onStart }
    if (this.playing) this.startArmedFade()
  }

  startArmedFade() {
    const armed = this.armed
    if (!armed) return
    this.armed = null
    armed.onStart?.()
    this.fadeTo(armed.target, armed.ms, armed.shape, armed.done)
  }

  get playing(): boolean {
    return this.ready && this.player?.getPlayerState() === STATE.PLAYING
  }

  /**
   * Play muted so the video buffers; handlePlaying pauses it again. Muted
   * playback is allowed without a user gesture, so this runs as soon as the
   * player is ready. Safe to call again while a first attempt is pending:
   * if the browser refused it, the retry after a click goes through.
   */
  prime() {
    if (!this.ready || !this.player || this.buffered) return
    this.priming = true
    this.level = 0
    this.applyVolume()
    this.player.mute()
    this.player.playVideo()
  }

  /** Leaves priming mode; the next PLAYING is real playback. */
  unprime() {
    if (!this.priming) return
    this.priming = false
    this.player?.unMute()
    this.primed()
  }

  private primed() {
    const cb = this.onPrimed
    this.onPrimed = null
    cb?.()
  }

  /** Called on the player's PLAYING event. Returns true when it was only a priming run. */
  handlePlaying(): boolean {
    this.buffered = true
    if (this.priming) {
      this.pause()
      this.seekToStart()
      this.unprime()
      return true
    }
    this.startArmedFade()
    return false
  }

  fadeTo(target: number, ms: number, shape: FadeShape, done?: () => void) {
    this.cancelFade()
    if (ms <= 0) {
      this.level = target
      this.applyVolume()
      done?.()
      return
    }
    const from = this.level
    const start = performance.now()
    const curve = SHAPES[shape]
    this.fadeTimer = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / ms)
      this.level = from + (target - from) * curve(t)
      this.applyVolume()
      if (t >= 1) {
        this.cancelFade()
        done?.()
      }
    }, FADE_STEP_MS)
  }

  /** Silence and pause right away. */
  cut() {
    this.cancelFade()
    this.unprime()
    this.level = 0
    this.applyVolume()
    this.pause()
  }

  /** YT.Player only grows its methods after onReady, so guard every call. */
  pause() {
    if (this.ready) this.player?.pauseVideo()
  }

  seekToStart() {
    if (this.ready) this.player?.seekTo(0, true)
  }

  destroy() {
    this.cancelFade()
    this.player?.destroy()
    this.player = null
  }
}

// ---------------------------------------------------------------------------
// Priming queue: one voice buffers at a time. Dozens of players all starting
// a muted play at once is what triggers YouTube's transient errors.
// ---------------------------------------------------------------------------

const PRIME_GAP_MS = 400
/** Give up waiting for PLAYING (blocked autoplay, slow video) and move on. */
const PRIME_TIMEOUT_MS = 4000

const primeQueue: { player: TrackPlayer; voice: Voice }[] = []
let primeBusy = false
let primePriority: (player: TrackPlayer) => number = () => 0

/** Lower numbers prime first. The app uses it to put the visible scene ahead. */
export function setPrimePriority(fn: (player: TrackPlayer) => number) {
  primePriority = fn
}

function enqueuePrime(player: TrackPlayer, voice: Voice) {
  if (voice.buffered || primeQueue.some((e) => e.voice === voice)) return
  primeQueue.push({ player, voice })
  pumpPrime()
}

function pumpPrime() {
  if (primeBusy) return
  primeQueue.sort((a, b) => primePriority(a.player) - primePriority(b.player))
  while (primeQueue.length) {
    const { player, voice } = primeQueue.shift()!
    if (player.destroyed || voice.buffered || player.active || !voice.ready) continue
    primeBusy = true
    let finished = false
    const done = () => {
      if (finished) return
      finished = true
      primeBusy = false
      window.setTimeout(pumpPrime, PRIME_GAP_MS)
    }
    voice.onPrimed = done
    voice.prime()
    window.setTimeout(done, PRIME_TIMEOUT_MS)
    return
  }
}

/**
 * Wraps one track. Looping videos get two voices: while one plays, the
 * other waits at the start; near the end they crossfade so the loop has
 * no gap. Playlists and one-shots use a single voice.
 */
export class TrackPlayer {
  private voices: Voice[] = []
  private current = 0
  private ready = false
  destroyed = false
  private pendingPlay: number | null = null
  private loopTimer: number | null = null
  private crossfading = false
  /** true between play() and the end of stop() */
  active = false
  /** true while a stop() fade out runs; play() cancels it and fades back in. */
  stopping = false
  gain: number
  master: number
  loop: boolean
  shuffle: boolean
  endAt?: number
  readonly kind: Kind
  private ytId: string
  private file?: string
  /** What the voices were built from: ytId or file. Empty until that is known. */
  private source = ''
  /** The file was there but did not play; stay on YouTube until the folder changes. */
  private fileFailed = false
  private readonly lazy?: () => boolean
  /** Loads the video left unloaded because of `lazy`; null when there is none. */
  private wakeUp: (() => void) | null = null
  /** Played or needed once: from then on it loads like any other. */
  private awake = false
  readonly id: string
  private host: HTMLElement
  /** Automatic reloads after a transient player error (code 5). */
  private reloads = 0
  /** Playlist items skipped in a row because they cannot be embedded or are gone. */
  private skips = 0
  private reloadTimer: number | null = null
  private lastErrorAt = 0
  /** The last thing YouTube said was an error. Stopping must not hide it. */
  private failed = false
  /** Paused from outside the app (media key, browser media panel). Playing from outside brings it back. */
  private interrupted = false
  /** Fade in of the last play(), to come back the same way after a reload. */
  private lastFade = 0
  private onStatus?: TrackPlayerOptions['onStatus']
  private onTitle?: TrackPlayerOptions['onTitle']
  private onActive?: TrackPlayerOptions['onActive']
  private onSource?: TrackPlayerOptions['onSource']

  private announce() {
    this.onActive?.(this.active && !this.stopping)
  }

  constructor(host: HTMLElement, opts: TrackPlayerOptions) {
    this.id = opts.id
    this.ytId = opts.ytId
    this.file = opts.file
    this.kind = opts.kind
    this.loop = opts.loop
    this.shuffle = opts.shuffle
    this.endAt = opts.endAt
    this.lazy = opts.lazy
    this.gain = opts.gain
    this.master = opts.master
    this.onStatus = opts.onStatus
    this.onTitle = opts.onTitle
    this.onActive = opts.onActive
    this.onSource = opts.onSource
    this.host = host
    this.createVoices()
  }

  private createVoices() {
    const voiceCount = this.kind === 'video' && this.loop ? 2 : 1
    this.onStatus?.('loading')
    const voices = Array.from({ length: voiceCount }, () => new Voice((level) => 100 * this.gain * this.master * level))
    this.voices = voices
    this.source = ''
    const build = () => {
      if (this.destroyed || this.voices !== voices) return
      const source = this.wanted()
      this.onSource?.(source)
      const fill = () => {
        this.source = source
        voices.forEach((voice, i) => this.fillVoice(this.host, voice, i))
      }
      if (this.awake || this.pendingPlay !== null || !this.file || isFile(source) || !this.lazy?.()) return fill()
      this.wakeUp = fill
      this.onStatus?.('asleep')
    }
    this.wakeUp = null
    // With two sources, first see whether the folder can be read.
    if (this.file) void folderKnown.then(build)
    else build()
  }

  /** Loads a video that was left for later. */
  wake() {
    this.awake = true
    const fill = this.wakeUp
    if (!fill || this.destroyed) return
    this.wakeUp = null
    this.onStatus?.('loading')
    fill()
  }

  // ---------------------------------------------------------------------
  // Two sources, one sound: the file while the folder has it, else YouTube
  // ---------------------------------------------------------------------

  private wanted(): string {
    return this.file && !this.fileFailed && hasFile(this.file) ? this.file : this.ytId
  }

  /** Loads the other source if it is now the right one. Never while the sound plays: stopping calls it again. */
  private refreshSource() {
    if (this.destroyed || this.active || !this.source) return
    // A folder that cannot be read right now says nothing about its files.
    const removed = folder.status === 'ready' && isFile(this.source) && !hasFile(this.source)
    if (removed || this.wanted() !== this.source) this.reload()
  }

  /** Files were added to the folder or taken from it. */
  folderChanged() {
    this.fileFailed = false
    if (this.failed || this.wakeUp) this.reload()
    else this.refreshSource()
  }

  /** The track's sources changed. False when they are of another sound, which needs a new player. */
  adopt(ytId: string, kind: Kind, file?: string): boolean {
    const mine = [this.ytId, this.file]
    if (kind !== this.kind || !(mine.includes(ytId) || (file && mine.includes(file)))) return false
    this.ytId = ytId
    this.file = file
    if (this.wakeUp) this.reload()
    else this.refreshSource()
    return true
  }

  /**
   * Throw the YouTube players away and build them again from scratch.
   * Used after "erro do leitor HTML5" (code 5), which the player never
   * recovers from on its own but which a fresh load usually clears.
   * With `resume` the track starts again as soon as the new player is ready.
   */
  reload(resume = false) {
    if (this.destroyed) return
    if (this.reloadTimer !== null) {
      clearTimeout(this.reloadTimer)
      this.reloadTimer = null
    }
    this.stopLoopWatch()
    this.active = resume
    this.stopping = false
    this.failed = false
    this.interrupted = false
    this.announce()
    this.pendingPlay = resume ? this.lastFade : null
    this.ready = false
    this.current = 0
    for (const voice of this.voices) voice.destroy()
    this.voices = []
    this.host.replaceChildren()
    this.createVoices()
  }

  private fillVoice(host: HTMLElement, voice: Voice, index: number) {
    if (isFile(this.source)) {
      voice.player = new FilePlayer(this.source, {
        onReady: () => {
          // A file buffers by itself, with no silent run.
          voice.buffered = true
          this.handleReady(index)
        },
        onState: (state) => this.handleState(index, state),
        onError: (code) => this.handleError(code),
      })
      return
    }
    // The API replaces the target element with the iframe, so give it a
    // throwaway child rather than a node Svelte owns.
    const target = document.createElement('div')
    host.appendChild(target)

    loadYouTubeApi().then((yt) => {
      if (this.destroyed || !this.voices.includes(voice)) return
      const playerVars: YT.PlayerVars = {
        autoplay: 0,
        controls: 0,
        disablekb: 1,
        rel: 0,
        playsinline: 1,
        origin: window.location.origin,
      }
      if (this.kind === 'playlist') {
        playerVars.listType = 'playlist'
        playerVars.list = this.source
        playerVars.loop = this.loop ? 1 : 0
      }
      voice.player = new yt.Player(target, {
        width: '100%',
        height: '100%',
        ...(this.kind === 'video' ? { videoId: this.source } : {}),
        playerVars,
        events: {
          onReady: () => this.handleReady(index),
          onStateChange: (e) => this.handleState(index, e.data),
          onError: (e) => this.handleError(e.data),
        },
      })
    }, () => {
      if (!this.destroyed && this.voices.includes(voice)) this.handleError(ERR.OFFLINE)
    })
  }

  private get voice(): Voice {
    return this.voices[this.current]
  }

  private handleReady(index: number) {
    if (this.destroyed) return
    const voice = this.voices[index]
    voice.ready = true
    voice.applyVolume()
    if (index !== 0) {
      enqueuePrime(this, voice)
      return
    }

    this.ready = true
    if (this.kind === 'playlist' && voice.player) {
      voice.player.setLoop?.(this.loop)
      voice.player.setShuffle?.(this.shuffle)
    }
    this.emitTitle(voice)
    if (this.pendingPlay !== null) {
      const fade = this.pendingPlay
      this.pendingPlay = null
      this.play(fade)
    } else if (voice.buffered) {
      this.onStatus?.('idle')
    } else {
      // Stays 'loading' until the priming run has buffered the video.
      enqueuePrime(this, voice)
    }
  }

  private handleState(index: number, state: number) {
    if (this.destroyed) return
    const voice = this.voices[index]
    const S = STATE
    if (state === S.PLAYING) {
      this.skips = 0
      this.failed = false
      if (this.interrupted && index === this.current) return this.comeBack(voice)
      if (voice.handlePlaying()) {
        // Priming done: the track is armed and can start without delay.
        if (index === this.current && !this.active) this.onStatus?.('idle')
        return
      }
      this.emitTitle(voice)
      if (index === this.current && this.active) {
        this.onStatus?.(this.stopping ? 'stopping' : voice.fading ? 'fading' : 'playing')
        // Buffer the other loop voice now, while this one plays, so the
        // first crossfade starts as promptly as the later ones.
        for (const other of this.voices) if (other !== voice) enqueuePrime(this, other)
      }
    } else if (state === S.PAUSED) {
      window.setTimeout(() => this.checkPaused(voice), PAUSE_CONFIRM_MS)
    } else if (state === S.ENDED) {
      if (index !== this.current) {
        voice.pause()
        return
      }
      if (this.active && this.loop && this.kind === 'video' && voice.player) {
        // Fallback for when the crossfade could not start (duration unknown,
        // second voice not ready). Restarts with a small gap.
        voice.player.seekTo(0, true)
        voice.player.playVideo()
      } else if (this.active) {
        // Playlist loops are handled by YouTube itself, so ENDED here means "really over".
        this.active = false
        this.announce()
        this.stopLoopWatch()
        this.onStatus?.('idle')
        this.refreshSource()
      }
    }
  }

  /**
   * The app pauses a voice only after it stops counting as active, so an
   * active one that stays paused was paused by something else: a media key,
   * the browser's media panel, YouTube itself. Show it as stopped, since
   * there is no sound, and remember it in case the same thing resumes it.
   */
  private checkPaused(voice: Voice) {
    if (this.destroyed || !this.active || this.stopping || voice !== this.voice || voice.waiting || voice.priming) return
    if (voice.player?.getPlayerState() !== STATE.PAUSED) return
    voice.cancelFade()
    for (const other of this.voices) if (other !== voice) other.cut()
    this.stopLoopWatch()
    this.active = false
    this.interrupted = this.loop
    this.announce()
    this.onStatus?.('idle')
  }

  /** Resumed from outside after checkPaused: pick up where it was. */
  private comeBack(voice: Voice) {
    this.interrupted = false
    this.active = true
    this.announce()
    this.startLoopWatch()
    const ms = Math.round(this.lastFade * (1 - voice.level))
    this.onStatus?.(ms > 0 ? 'fading' : 'playing')
    voice.fadeTo(1, ms, 'scene', () => this.onStatus?.('playing'))
  }

  private handleError(code: number) {
    // In a playlist, 100/101/150 concern the current item only: the owner
    // of that one video blocked embedding or removed it. YouTube stops on
    // it instead of moving on, so skip ahead ourselves. The cap guards
    // against a list where every item is blocked.
    if (this.kind === 'playlist' && (code === 100 || code === 101 || code === 150) && this.skips < 10) {
      this.skips += 1
      this.voices[0].player?.nextVideo?.()
      return
    }
    if (isFile(this.source) && !isFile(this.ytId)) {
      // The file is gone or broken, but the same sound is on YouTube: carry on from there.
      this.fileFailed = true
      return this.reload(this.loop && this.active && !this.stopping)
    }
    if (this.reloadTimer !== null) return
    const now = performance.now()
    if (now - this.lastErrorAt > RELOAD_WINDOW_MS) this.reloads = 0
    this.lastErrorAt = now
    // Code 5 is usually transient (many players loading at once). Retry a
    // few times with growing delays; the card also offers a manual retry.
    const retry = code === 5 && this.reloads < 3
    // A looping track that was sounding must come back by itself. It stays
    // active meanwhile, so a stop or another scene still reaches it.
    const resume = retry && this.loop && this.active && !this.stopping
    this.stopLoopWatch()
    for (const voice of this.voices) voice.cancelFade()
    this.stopping = false
    this.interrupted = false
    // Broken until reloaded: a play() meanwhile waits for the new player.
    if (retry) this.ready = false
    if (resume) {
      this.pendingPlay = this.lastFade
      this.onStatus?.('loading')
    } else {
      this.active = false
      this.pendingPlay = null
      this.failed = true
      const nowhere = this.file && folder.status === 'ready' && (code === 100 || code === 101 || code === 150)
      this.onStatus?.('error', nowhere ? 'não está na pasta nem no YouTube' : (ERROR_MESSAGES[code] ?? `erro ${code}`))
    }
    this.announce()
    if (retry) {
      this.reloads += 1
      this.reloadTimer = window.setTimeout(() => {
        this.reloadTimer = null
        // Whatever was asked while it waited counts: stopped stays silent, started plays.
        this.reload(this.loop && this.active)
      }, 1500 * this.reloads)
    }
  }

  private emitTitle(voice: Voice) {
    const data = (voice.player as unknown as { getVideoData?: () => { title?: string } } | null)?.getVideoData?.()
    if (data?.title) this.onTitle?.(data.title)
  }

  // ---------------------------------------------------------------------
  // Gapless loop
  // ---------------------------------------------------------------------

  private startLoopWatch() {
    if (this.voices.length < 2 || this.loopTimer !== null) return
    this.loopTimer = window.setInterval(() => this.checkLoop(), LOOP_POLL_MS)
  }

  private stopLoopWatch() {
    if (this.loopTimer !== null) {
      clearInterval(this.loopTimer)
      this.loopTimer = null
    }
    this.crossfading = false
  }

  private checkLoop() {
    if (!this.active || this.crossfading) return
    const player = this.voice.player
    if (!this.voice.ready || !player) return
    const duration = player.getDuration()
    if (!duration || duration <= 0) return
    // A track can be cut short: loop back at endAt instead of the real end.
    const end = this.endAt && this.endAt < duration ? this.endAt : duration
    const overlap = Math.min(LOOP_CROSSFADE_MS, (end * 1000) / 3)
    const remaining = (end - player.getCurrentTime()) * 1000
    if (remaining <= overlap) this.loopCrossfade(overlap)
  }

  private loopCrossfade(ms: number) {
    const outgoing = this.voice
    const incoming = this.voices[1 - this.current]
    if (!incoming.ready || !incoming.player || !outgoing.player) return
    this.crossfading = true
    incoming.unprime()
    incoming.level = 0
    incoming.applyVolume()
    incoming.player.seekTo(0, true)
    incoming.player.playVideo()
    // The outgoing ramp waits for the incoming voice too, so the two stay aligned.
    incoming.armFade(1, ms, 'cross', undefined, () =>
      outgoing.fadeTo(0, ms, 'cross', () => {
        outgoing.pause()
        outgoing.seekToStart()
        this.crossfading = false
      }),
    )
    this.current = 1 - this.current
  }

  // ---------------------------------------------------------------------
  // Public control
  // ---------------------------------------------------------------------

  /**
   * Fade in from the start of the current video, never from where it
   * paused. For a playlist that means the start of the song that was last
   * playing, not the first song: seeking keeps the playlist index.
   */
  play(fadeMs: number) {
    if (this.destroyed) return
    this.wake()
    const voice = this.voice
    this.lastFade = fadeMs
    // Never loaded, for lack of internet for example: asking to play tries again.
    if (this.failed && !this.ready) return this.reload(true)
    if (!this.ready || !voice?.player) {
      // Active from now on, so the board shows it loading and can stop it.
      this.pendingPlay = fadeMs
      this.active = true
      this.stopping = false
      this.announce()
      this.onStatus?.('loading')
      return
    }
    if (this.interrupted) {
      // Start over with its fade in, not at the volume it was paused at.
      this.interrupted = false
      voice.level = 0
    }
    // Called during a fade out: the video is still playing, so leave it
    // where it is and just bring the volume back up. Seeking to the start
    // here would be heard as a cut.
    const resuming = this.stopping
    this.active = true
    this.stopping = false
    this.announce()
    for (const other of this.voices) if (other !== voice) other.cut()
    this.startLoopWatch()
    voice.unprime()
    if (resuming) {
      this.onStatus?.('fading')
      // Ramp at the normal speed over the distance left, not the full time.
      voice.fadeTo(1, Math.round(fadeMs * (1 - voice.level)), 'scene', () => this.onStatus?.('playing'))
      return
    }
    voice.seekToStart()
    if (!voice.fading && voice.level > 0) {
      voice.player.playVideo()
      this.onStatus?.('playing')
      return
    }
    this.onStatus?.('loading')
    voice.applyVolume()
    voice.player.playVideo()
    voice.armFade(1, fadeMs, 'scene', () => this.onStatus?.('playing'))
  }

  /** One-shot from the start, no fade in. Used by SFX. */
  playOnce() {
    if (this.destroyed) return
    this.wake()
    const voice = this.voices[0]
    this.lastFade = 0
    if (this.failed && !this.ready) return this.reload(true)
    if (!this.ready || !voice.player) {
      this.pendingPlay = 0
      return
    }
    voice.cancelFade()
    voice.unprime()
    this.active = true
    this.stopping = false
    this.announce()
    voice.level = 1
    voice.applyVolume()
    voice.player.seekTo(0, true)
    voice.player.playVideo()
    this.onStatus?.('playing')
  }

  stop(fadeMs: number) {
    if (this.destroyed) return
    this.pendingPlay = null
    if (this.interrupted) {
      this.interrupted = false
      this.voice.cut()
    }
    // Nothing sounding: leave the status alone, it may be an error or still loading.
    if (!this.active) return
    // Already leaving: a second stop must not stretch the fade.
    if (this.stopping && fadeMs > 0) return
    this.stopLoopWatch()
    if (!this.ready) {
      this.active = false
      this.announce()
      this.onStatus?.('loading')
      return
    }
    this.stopping = true
    this.announce()
    this.onStatus?.('stopping')
    const current = this.voice
    for (const voice of this.voices) {
      if (voice === current) continue
      if (voice.level > 0 || voice.fading) voice.fadeTo(0, fadeMs, 'scene', () => voice.pause())
    }
    current.fadeTo(0, current.level > 0 ? fadeMs : 0, 'scene', () => {
      this.active = false
      this.stopping = false
      this.announce()
      current.pause()
      this.onStatus?.('idle')
      this.refreshSource()
    })
  }

  /** The internet or the folder is back: load again if that never worked. */
  recover() {
    if (this.failed && !this.ready) this.reload()
  }

  /** Queue every voice that has not played yet for buffering. Retried after the first user gesture. */
  prime() {
    if (this.destroyed || this.active) return
    for (const voice of this.voices) enqueuePrime(this, voice)
  }

  setGain(gain: number) {
    this.gain = gain
    for (const voice of this.voices) voice.applyVolume()
  }

  setMaster(master: number) {
    this.master = master
    for (const voice of this.voices) voice.applyVolume()
  }

  setLoop(loop: boolean) {
    this.loop = loop
    if (this.kind === 'playlist' && this.ready) this.voices[0].player?.setLoop?.(loop)
  }

  /** Seconds, or undefined to play to the end. Takes effect at the next poll. */
  setEndAt(endAt: number | undefined) {
    this.endAt = endAt
  }

  setShuffle(shuffle: boolean) {
    this.shuffle = shuffle
    if (this.kind === 'playlist' && this.ready) this.voices[0].player?.setShuffle?.(shuffle)
  }

  nextInPlaylist() {
    if (this.kind === 'playlist' && this.ready) this.voices[0].player?.nextVideo?.()
  }

  destroy() {
    this.destroyed = true
    if (this.reloadTimer !== null) clearTimeout(this.reloadTimer)
    this.stopLoopWatch()
    for (const voice of this.voices) voice.destroy()
    this.voices = []
  }
}
