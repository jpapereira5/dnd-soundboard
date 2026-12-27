<script lang="ts">
  import type { Group, Kind } from '../lib/types'
  import { session, runtime, viewScene, addTrack, addSfx, pasteAsTrack, pasteAsSfx, clearClipboard } from '../lib/state.svelte'
  import TrackCard from './TrackCard.svelte'
  import SfxCard from './SfxCard.svelte'
  import AddMediaForm from './AddMediaForm.svelte'

  // Every sound of every scene, sorted by kind instead of by scene. The
  // cards are the same ones the scenes show, bound to the same tracks, so
  // anything played or changed here is the scene's own track.
  const sections: { id: Group; label: string }[] = [
    { id: 'music', label: 'Música' },
    { id: 'battle', label: 'Batalha' },
    { id: 'ambience', label: 'Ambiente' },
  ]
  const tracksOf = (group: Group) =>
    session.scenes.flatMap((scene) => scene.tracks.filter((t) => t.group === group).map((track) => ({ scene, track })))
  const effects = $derived(session.scenes.flatMap((scene) => scene.sfx.map((sfx) => ({ scene, sfx }))))

  // A sound always lives in a scene, so adding or pasting here asks which
  // one. The choice sticks; until one is made it follows the active scene,
  // or the first one.
  let picked = $state('')
  const targetId = $derived(
    (session.scenes.find((s) => s.id === picked) ?? session.scenes.find((s) => s.id === runtime.activeSceneId) ?? session.scenes[0])?.id ?? '',
  )

  // Same form as a scene's Adicionar box: paste a link, then pick where it goes.
  let adding = $state(false)
  const adder = (label: string, group: Group) => ({
    label,
    onadd: (ytId: string, kind: Kind, title: string) => {
      addTrack(targetId, group, ytId, kind, title)
      adding = false
    },
  })
  const actions = [
    adder('+ Música', 'music'),
    adder('+ Batalha', 'battle'),
    adder('+ Ambiente', 'ambience'),
    {
      label: '+ Efeito',
      videoOnly: true,
      onadd: (ytId: string, _kind: Kind, title: string) => {
        addSfx(targetId, ytId, title)
        adding = false
      },
    },
  ]
</script>

<section class="library">
  <div class="row head">
    <h2>Todas as faixas</h2>
    <span class="muted">Os sons de todas as cenas, por tipo. Clica no nome da cena para a abrir.</span>
  </div>

  <div class="sections">
    {#each sections as section (section.id)}
      {@const rows = tracksOf(section.id)}
      <div class="box">
        <h3>{section.label} <span class="muted count">{rows.length}</span></h3>
        <div class="list">
          {#each rows as { scene, track } (track.id)}
            <div class="item">
              <button class="scene-chip" title="Abrir a cena «{scene.name}»" onclick={() => viewScene(scene.id)}>{scene.name}</button>
              <TrackCard {track} sceneId={scene.id} />
            </div>
          {:else}
            <span class="muted none">Nenhuma faixa.</span>
          {/each}
        </div>
      </div>
    {/each}

    <div class="box">
      <h3>Efeitos <span class="muted count">{effects.length}</span></h3>
      <div class="list">
        {#if effects.length === 0}
          <span class="muted none">Nenhum efeito.</span>
        {:else}
          <div class="grid">
            {#each effects as { scene, sfx } (sfx.id)}
              <div class="effect">
                <button class="scene-chip" title="Abrir a cena «{scene.name}»" onclick={() => viewScene(scene.id)}>{scene.name}</button>
                <SfxCard {sfx} sceneId={scene.id} />
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    {#snippet scenePicker()}
      <select class="scene-pick" title="Cena que recebe o som" value={targetId} onchange={(e) => (picked = e.currentTarget.value)}>
        {#each session.scenes as scene (scene.id)}
          <option value={scene.id}>{scene.name}</option>
        {/each}
      </select>
    {/snippet}

    {#if session.scenes.length === 0}
      <span class="muted">Cria primeiro uma cena com "+ Cena" para lhe adicionar sons.</span>
    {:else}
      {#if adding}
        <div class="box add-box">
          <h3>Adicionar a</h3>
          {@render scenePicker()}
          <AddMediaForm allowPlaylist {actions} />
        </div>
      {/if}
      <div class="row">
        <button class:primary={adding} onclick={() => (adding = !adding)}>{adding ? 'Fechar' : '+ Adicionar'}</button>
        {#if runtime.clipboard}
          <span class="paste row">
            <span class="muted">Colar «{runtime.clipboard.title || runtime.clipboard.ytId}» em</span>
            {@render scenePicker()}
            <button onclick={() => pasteAsTrack(targetId, 'music')}>Música</button>
            <button onclick={() => pasteAsTrack(targetId, 'battle')}>Batalha</button>
            <button onclick={() => pasteAsTrack(targetId, 'ambience')}>Ambiente</button>
            {#if runtime.clipboard.kind === 'video'}
              <button onclick={() => pasteAsSfx(targetId)}>Efeitos</button>
            {/if}
            <button class="icon" title="Esquecer o que foi copiado" onclick={clearClipboard}>✕</button>
          </span>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .library {
    padding: 1rem 1.2rem 2rem;
  }
  .head {
    margin-bottom: 1rem;
    align-items: baseline;
  }
  h2 {
    margin: 0;
    font-size: 1.2rem;
  }
  .sections {
    display: grid;
    gap: 0.8rem;
  }
  /* Same shape as a scene's boxes: heading on the left, content beside it. */
  .box {
    display: flex;
    align-items: flex-start;
    gap: 0.8rem;
    flex-wrap: wrap;
    padding: 0.8rem 1rem;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--bg-2) 60%, transparent);
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    flex: 0 0 7rem;
    padding: 0.7rem 0 0 0.8rem;
    white-space: nowrap;
  }
  .count {
    font-weight: 400;
    font-size: 0.85rem;
    margin-left: 0.2rem;
  }
  .list {
    flex: 1 1 24rem;
    min-width: 0;
    display: grid;
    gap: 0.5rem;
  }
  .none {
    padding: 0.7rem 0;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .item > :global(.track) {
    flex: 1;
    min-width: 0;
  }
  /* The scene a sound belongs to; a button, since it opens that scene. */
  .scene-chip {
    flex: 0 0 8rem;
    padding: 0.3rem 0.5rem;
    font-size: 0.85rem;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 0.8rem;
  }
  /* Add form on one line, like a scene's: heading, target scene, then the form. */
  .add-box {
    align-items: center;
  }
  .add-box h3 {
    padding-top: 0;
  }
  .add-box :global(form.add) {
    flex: 1 1 24rem;
    margin-top: 0;
  }
  .scene-pick {
    flex: 0 1 12rem;
    min-width: 0;
    max-width: 100%;
  }
  .paste {
    flex: 1 1 20rem;
    gap: 0.4rem;
  }
  .effect {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  .effect .scene-chip {
    justify-self: start;
    max-width: 100%;
  }
  /* Narrow screens: the scene name sits above its card instead of beside it. */
  @media (max-width: 700px) {
    .item {
      flex-direction: column;
      align-items: stretch;
      gap: 0.3rem;
    }
    .scene-chip {
      flex: 0 0 auto;
      align-self: flex-start;
      max-width: 100%;
    }
  }
</style>
