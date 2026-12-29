<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Sfx } from '../lib/types'
  import { runtime, playSfx, removeSfx, applySfxVolume, retryPlayer, copySfx } from '../lib/state.svelte'
  import { youtubeUrl, copyText } from '../lib/url'

  // One effect: fire button, name, copy, remove and volume. `hotkey` is the
  // key that fires it in its scene's view and `grip` its drag handle there;
  // the library shows no key and has its own handle outside the card.
  let { sfx, sceneId, hotkey = '', grip }: { sfx: Sfx; sceneId: string; hotkey?: string; grip?: Snippet } = $props()

  const status = $derived(runtime.status[sfx.id] ?? 'idle')

  /** One copy: the YouTube link goes to the system clipboard, and the effect is ready to paste into any scene. */
  let linkCopied = $state(false)
  async function copy() {
    copySfx(sfx)
    linkCopied = await copyText(youtubeUrl(sfx.ytId, 'video'))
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
        <button class="icon" title="Tentar carregar de novo" onclick={() => retryPlayer(sfx.id)}>↻</button>
      </div>
    {/if}
    <div class="row">
      {@render grip?.()}
      <input class="name" type="text" bind:value={sfx.title} placeholder="Nome" />
      <button class="icon" title="Copiar: o link do YouTube fica na área de transferência e o efeito pronto a colar noutra cena" onclick={copy}>{linkCopied ? '✓' : '⧉'}</button>
      <button class="icon danger" title="Remover efeito" onclick={() => removeSfx(sceneId, sfx.id)}>✕</button>
    </div>
    <label class="vol">
      <span class="muted">Vol</span>
      <input type="range" min="0" max="100" bind:value={sfx.volume} oninput={() => applySfxVolume(sfx)} />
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
