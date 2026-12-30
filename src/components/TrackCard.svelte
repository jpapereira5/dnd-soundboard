<script lang="ts">
  import type { Track } from '../lib/types'
  import { runtime, isPlaying, playTrack, stopTrack, removeSounds, shareSettings, applyTrackSettings, nextInPlaylist, retryPlayer, copyTrack, replaceSound, fileName } from '../lib/state.svelte'
  import { formatTime, parseTime } from '../lib/time'
  import { mediaUrl, copyText } from '../lib/url'
  import { isFile } from '../lib/folder.svelte'
  import AddMediaForm from './AddMediaForm.svelte'

  // `twins` are the same track in other scenes. Only the library gives them:
  // there one card stands for all, so what is changed on it goes to each.
  let { track, twins = [] }: { track: Track; twins?: Track[] } = $props()

  function changed(...keys: (keyof Track)[]) {
    applyTrackSettings(track)
    shareSettings(track, twins, ...keys)
  }
  const everyone = $derived([track, ...twins])

  const status = $derived(runtime.status[track.id] ?? 'loading')
  const source = $derived(track.kind === 'playlist' ? 'Playlist' : isFile(runtime.source[track.id] ?? track.ytId) ? 'Ficheiro do PC' : 'YouTube')
  const nowTitle = $derived(runtime.titles[track.id] ?? '')
  /** The name comes from the folder, so it is changed there. */
  const named = $derived(fileName(track) !== undefined)
  const playing = $derived(isPlaying(track.id))
  /** A start began and the player is still buffering: the Play button reads Loading. */
  const loading = $derived(status === 'loading' && !!runtime.live[track.id])
  const stopping = $derived(status === 'stopping')
  /** Something to stop: the track sounds or is about to. */
  const sounding = $derived(playing || loading)
  const playLabel = $derived(loading ? '▶ Loading' : playing ? '▶ Playing' : '▶ Play')
  const hint = $derived(
    status === 'error'
      ? `Erro: ${runtime.errors[track.id]}`
      : status === 'loading'
        ? 'A carregar'
        : status === 'asleep'
          ? `Carrega quando tocar · ${source}`
        : status === 'idle'
          ? `Armada, pronta a tocar · ${source}`
          : status === 'stopping'
            ? 'Em fade out'
            : track.kind === 'playlist'
          ? `Playlist · a tocar: ${nowTitle || '—'}`
          : source,
  )

  /** Commits the end field: keeps what was typed only if it reads as a time. */
  function setEnd(input: HTMLInputElement) {
    track.endAt = parseTime(input.value)
    input.value = formatTime(track.endAt)
    changed('endAt')
  }

  /** One copy: the link goes to the system clipboard, and the track is ready to paste into any scene. */
  let linkCopied = $state(false)
  async function copy() {
    copyTrack(track)
    linkCopied = await copyText(mediaUrl(track.ytId, track.kind))
    setTimeout(() => (linkCopied = false), 1500)
  }

  /** A track that cannot play can be given another file or link: a form takes the controls' place. */
  let swapping = $state(false)
  $effect(() => {
    if (status !== 'error') swapping = false
  })

  function toggleFade() {
    track.fade = track.fade === false ? undefined : false
    changed('fade')
  }

  function toggleShuffle() {
    track.shuffle = !track.shuffle
    changed('shuffle')
  }
</script>

<div class="card track row" class:playing class:failed={status === 'error'} title={hint}>

  <span class="status-dot {status}"></span>
  <input
    class="title"
    type="text"
    bind:value={track.title}
    oninput={() => changed('title')}
    readonly={named}
    title={named ? 'O nome é o do ficheiro na pasta: para o mudar, muda o nome do ficheiro' : undefined}
    placeholder={nowTitle || source}
  />
  {#if status === 'error' && swapping}
    <AddMediaForm allowPlaylist named={false} actions={[{ label: 'Trocar', onadd: (ytId, kind) => everyone.forEach((t) => replaceSound(t.id, ytId, kind)) }]} />
    <button class="icon" title="Cancelar a troca" onclick={() => (swapping = false)}>✕</button>
  {:else}
    {#if status === 'error'}
      <span class="error">{runtime.errors[track.id]}</span>
      <button class="icon" title="Tentar carregar de novo" onclick={() => everyone.forEach((t) => retryPlayer(t.id))}>↻</button>
      <button class="icon" title="Trocar por outro ficheiro ou link. O nome, o volume e o resto ficam." onclick={() => (swapping = true)}>⇄</button>
    {/if}

    <!-- Same pair as the scene header: Play → Loading (yellow) → Playing (green); Stop grey until something sounds, red while it fades out. -->
    <button class="play" class:primary={loading} class:ok={playing} disabled={status === 'error'} onclick={() => playTrack(track)}>{playLabel}</button>
    <button class="stop danger" class:on={stopping} disabled={!sounding && !stopping} onclick={() => stopTrack(track)}>{stopping ? '■ Fading out' : '■ Stop'}</button>
    {#if track.kind === 'playlist'}
      <button class="icon" title="Faixa seguinte" onclick={() => nextInPlaylist(track)}>⏭</button>
      <button class="icon" class:primary={track.shuffle} title="Shuffle" onclick={toggleShuffle}>🔀</button>
    {/if}

    <button
      class="fade"
      class:primary={track.fade !== false}
      title={track.fade === false ? 'Fade in desligado: a faixa entra de imediato. O fade out mantém-se. Clica para ligar.' : 'Fade in de 6 s ao arrancar. Clica para desligar; o fade out mantém-se sempre.'}
      onclick={toggleFade}>Fade</button
    >
    {#if track.kind === 'video'}
      <input
        class="end"
        type="text"
        value={formatTime(track.endAt)}
        placeholder="fim"
        title="Tocar só até este ponto e voltar ao início, com o mesmo fade. Vazio: até ao fim. Exemplo: 1:30"
        onchange={(e) => setEnd(e.currentTarget)}
      />
    {/if}

    <input class="vol" type="range" min="0" max="100" bind:value={track.volume} oninput={() => changed('volume')} />
    <span class="num">{track.volume}</span>

    <button class="icon" title="Copiar: o link fica na área de transferência e a faixa pronta a colar noutra cena" onclick={copy}>{linkCopied ? '✓' : '⧉'}</button>
    <button class="icon danger" title={twins.length ? 'Remover das cenas todas' : 'Remover track'} onclick={() => removeSounds(everyone.map((t) => t.id))}>✕</button>
  {/if}
</div>

<style>
  .track {
    padding: 0.5rem 0.7rem;
    flex-wrap: nowrap;
    overflow: visible;
  }
  .track.playing {
    border-color: var(--accent-2);
    box-shadow: 0 0 0 1px var(--accent-2);
  }
  /* Title takes all free space, so the controls sit on the right edge. */
  .title {
    flex: 1;
    min-width: 12rem;
    background: transparent;
    border-color: transparent;
    padding-left: 0.3rem;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* The message and its retry button take their room from the title. */
  .failed .title {
    min-width: 5rem;
  }
  .track :global(form.add) {
    flex: 3 1 24rem;
    margin-top: 0;
  }
  .title:hover,
  .title:focus {
    border-color: var(--line);
  }
  .error {
    color: #ffb3ad;
    font-size: 0.85rem;
    white-space: nowrap;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .play {
    width: 7em;
    white-space: nowrap;
  }
  .stop {
    width: 8em;
    white-space: nowrap;
  }
  .fade {
    flex: 0 0 auto;
    padding: 0.3rem 0.6rem;
  }
  .end {
    width: 4.5em;
    flex: 0 0 auto;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .vol {
    width: 10rem;
    flex: 0 0 auto;
  }
  .num {
    width: 2.2em;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 700px) {
    .track {
      flex-wrap: wrap;
    }
    .vol {
      flex: 1 1 8rem;
    }
  }
</style>
