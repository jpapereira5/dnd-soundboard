import { ERR, fileTitle, readFile } from './folder.svelte'

/** What TrackPlayer needs from a player: the part of YT.Player it calls. */
export type MediaPlayer = Pick<
  YT.Player,
  'playVideo' | 'pauseVideo' | 'seekTo' | 'setVolume' | 'mute' | 'unMute' | 'getPlayerState' | 'getDuration' | 'getCurrentTime' | 'destroy'
> &
  Partial<Pick<YT.Player, 'setLoop' | 'setShuffle' | 'nextVideo'>>

/** YT.PlayerState by value: the original only exists once YouTube's script has loaded. */
export const STATE = { ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3 } as const

/** Some browsers do not buffer before a click, so do not wait forever to be ready. */
const READY_TIMEOUT_MS = 5000

interface Events {
  onReady: () => void
  onState: (state: number) => void
  onError: (code: number) => void
}

/** An audio file behind the same calls and events as a YouTube player. */
export class FilePlayer implements MediaPlayer {
  private readonly audio = new Audio()
  private settled = false
  private destroyed = false
  private url = ''

  constructor(
    private readonly ytId: string,
    private readonly events: Events,
  ) {
    const { audio } = this
    audio.preload = 'auto'
    const on = (type: string, run: () => void) => audio.addEventListener(type, () => !this.destroyed && run())
    on('canplay', () => this.ready())
    on('playing', () => events.onState(STATE.PLAYING))
    // Reaching the end also fires pause, just before ended.
    on('pause', () => !audio.ended && events.onState(STATE.PAUSED))
    on('ended', () => events.onState(STATE.ENDED))
    on('error', () => {
      this.settled = true
      // Worth another try: the file may have been replaced, or still be on its way from the Drive.
      events.onError(audio.error?.code === MediaError.MEDIA_ERR_NETWORK ? 5 : ERR.UNREADABLE)
    })
    void readFile(ytId).then((file) => {
      if (this.destroyed) return
      if (typeof file === 'number') {
        this.settled = true
        return events.onError(file)
      }
      this.url = URL.createObjectURL(file)
      audio.src = this.url
      window.setTimeout(() => !this.destroyed && this.ready(), READY_TIMEOUT_MS)
    })
  }

  private ready() {
    if (this.settled) return
    this.settled = true
    this.events.onReady()
  }

  playVideo() {
    // Refused before the first click on the page, or cut short by a pause: both are fine.
    this.audio.play().catch(() => {})
  }
  pauseVideo() {
    this.audio.pause()
  }
  seekTo(seconds: number) {
    this.audio.currentTime = seconds
  }
  setVolume(volume: number) {
    this.audio.volume = Math.max(0, Math.min(1, volume / 100))
  }
  mute() {
    this.audio.muted = true
  }
  unMute() {
    this.audio.muted = false
  }
  getPlayerState(): YT.PlayerState {
    const { ended, paused, readyState } = this.audio
    if (ended) return STATE.ENDED
    if (paused) return STATE.PAUSED
    return readyState >= HTMLMediaElement.HAVE_FUTURE_DATA ? STATE.PLAYING : STATE.BUFFERING
  }
  getDuration(): number {
    return Number.isFinite(this.audio.duration) ? this.audio.duration : 0
  }
  getCurrentTime(): number {
    return this.audio.currentTime
  }
  getVideoData() {
    return { title: fileTitle(this.ytId) }
  }
  destroy() {
    this.destroyed = true
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
    if (this.url) URL.revokeObjectURL(this.url)
  }
}
