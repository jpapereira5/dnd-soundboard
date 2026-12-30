<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Sfx } from '../lib/types'
  import { runtime, playSfx, removeSounds, shareSettings, applySfxVolume, retryPlayer, copySfx, replaceSound, fileName } from '../lib/state.svelte'
  import { mediaUrl, copyText } from '../lib/url'
  import AddMediaForm from './AddMediaForm.svelte'

  // One effect: fire button, name, copy, remove and volume. `hotkey` is the
  // key that fires it in its scene's view and `grip` its drag handle there;
  // the library shows no key and has its own handle outside the card.
  // `twins` are the same effect in other scenes, as in TrackCard.
  let { sfx, twins = [], hotkey = '', grip }: { sfx: Sfx; twins?: Sfx[]; hotkey?: string; grip?: Snippet } = $props()
  const everyone = $derived([sfx, ...twins])

  const status = $derived(runtime.status[sfx.id] ?? 'idle')
  /** The name comes from the folder, so it is changed there. */
  const named = $derived(fileName(sfx) !== undefined)

  /** As in TrackCard: an effect that cannot play can be given another file or link. */
  let swapping = $state(false)
  $effect(() => {
    if (status !== 'error') swapping = false
  })

  /** One copy: the link goes to the system clipboard, and the effect is ready to paste into any scene. */
  let linkCopied = $state(false)
  async function copy() {
    copySfx(sfx)
    linkCopied = await copyText(mediaUrl(sfx.ytId, 'video'))
    setTimeout(() => (linkCopied = false), 1500)
  }
</script>

<div class="card" class:playing={status === 'playing'}>
  <div class="body">
    <button class="fire primary" disabled={status === 'error'} onclick={() => playSfx(sfx)}>
      {#if hotkey}<kbd>{hotkey.toUpperCase()}</kbd>{/if}
      <span class="label">{sfx.title || runtime.titles[sfx.id] || 'Efeito'}</span>
    </button>
    {#if status === 'error'}
      <div class="error">
        Erro: {runtime.errors[sfx.id]}
        <button class="icon" title="Tentar carregar de novo" onclick={() => everyone.forEach((s) => retryPlayer(s.id))}>↻</button>
        <button class="icon" class:primary={swapping} title="Trocar por outro ficheiro ou link. O nome e o volume ficam." onclick={() => (swapping = !swapping)}>⇄</button>
      </div>
      {#if swapping}
        <AddMediaForm named={false} actions={[{ label: 'Trocar', videoOnly: true, onadd: (ytId, kind) => everyone.forEach((s) => replaceSound(s.id, ytId, kind)) }]} />
      {/if}
    {/if}
    <div class="row">
      {@render grip?.()}
      <input class="name" type="text" bind:value={sfx.title} oninput={() => shareSettings(sfx, twins, 'title')} placeholder="Nome" readonly={named} title={named ? 'O nome é o do ficheiro na pasta: para o mudar, muda o nome do ficheiro' : undefined} />
      <button class="icon" title="Copiar: o link fica na área de transferência e o efeito pronto a colar noutra cena" onclick={copy}>{linkCopied ? '✓' : '⧉'}</button>
      <button class="icon danger" title={twins.length ? 'Remover das cenas todas' : 'Remover efeito'} onclick={() => removeSounds(everyone.map((s) => s.id))}>✕</button>
    </div>
    <label class="vol">
      <span class="muted">Vol</span>
      <input type="range" min="0" max="100" bind:value={sfx.volume} oninput={() => (applySfxVolume(sfx), shareSettings(sfx, twins, 'volume'))} />
      <span class="num">{sfx.volume}</span>
    </label>
  </div>
</div>

<style>
  .card.playing {
    border-color: var(--accent);
  }
  .body {
    padding: 0.6rem 0.7rem 0.7rem;
    display: grid;
    /* Never wider than the card, whatever it holds. */
    grid-template-columns: minmax(0, 1fr);
    gap: 0.5rem;
    min-width: 0;
  }
  .body > * {
    min-width: 0;
  }
  .fire {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.6rem;
    font-weight: 600;
  }
  .fire .label {
    flex: 1;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .body :global(form.add) {
    margin-top: 0;
  }
  .body :global(form.add .url) {
    flex-basis: 100%;
    min-width: 0;
  }
  .name {
    flex: 1;
    min-width: 0;
  }
  .error {
    color: #ffb3ad;
    font-size: 0.85rem;
  }
  .vol {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .num {
    width: 2.2em;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
