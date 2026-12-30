<script lang="ts">
  import type { Group, Kind, Scene } from '../lib/types'
  import { LOOSE_ID, LOOSE_NAME } from '../lib/types'
  import { session, realScenes, runtime, viewScene, moveToScene, addSound, addFolder, missingFiles, pasteAsTrack, pasteAsSfx, clearClipboard, moveTrackTo, moveSfxTo, trackToSfx, sfxToTrack } from '../lib/state.svelte'
  import { gridIndex } from '../lib/dnd'
  import TrackCard from './TrackCard.svelte'
  import SfxCard from './SfxCard.svelte'
  import AddMediaForm from './AddMediaForm.svelte'

  // Every sound of every scene, sorted by kind instead of by scene. The
  // cards are the same ones the scenes show, bound to the same tracks, so
  // anything played or changed here is the scene's own track.
  const sections: { id: Group; label: string }[] = [
    { id: 'music', label: 'Música' },
    { id: 'battle', label: 'Combate' },
    { id: 'ambience', label: 'Ambiente' },
  ]
  const tracksOf = (group: Group) =>
    session.scenes.flatMap((scene) => scene.tracks.filter((t) => t.group === group).map((track) => ({ scene, track })))
  const effects = $derived(session.scenes.flatMap((scene) => scene.sfx.map((sfx) => ({ scene, sfx }))))

  // Any sound can be dragged by its grip, to another place in its section or
  // into another one. That changes its kind, never its scene: rows are listed scene by scene, so the bar
  // shows where it will really land, among its own scene's rows.
  type Section = Group | 'sfx'
  type Row = { scene: Scene; id: string }
  let drag = $state<{ sceneId: string; id: string; from: Section; playlist: boolean } | null>(null)
  let drop = $state<{ section: Section; target: number; bar: number } | null>(null)

  const sfxBar = $derived(drop?.section === 'sfx' ? drop.bar : -1)

  /** Position among the scene's own sounds of the section, and the row the bar goes before. */
  function landing(rows: Row[], index: number) {
    const own = rows.flatMap((r, i) => (r.scene.id === drag!.sceneId && r.id !== drag!.id ? [i] : []))
    const target = own.filter((i) => i < index).length
    if (target < own.length) return { target, bar: own[target] }
    if (own.length) return { target, bar: own[own.length - 1] + 1 }
    // First of its scene in this section: it goes where the scene's turn comes.
    const order = (id: string) => session.scenes.findIndex((s) => s.id === id)
    const next = rows.findIndex((r) => r.id !== drag!.id && order(r.scene.id) > order(drag!.sceneId))
    return { target, bar: next < 0 ? rows.length : next }
  }

  function onDragStart(e: DragEvent, sceneId: string, id: string, from: Section, playlist = false) {
    drag = { sceneId, id, from, playlist }
    // Firefox only starts a drag when some data is set.
    e.dataTransfer?.setData('text/plain', id)
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  }

  function onDragOver(e: DragEvent, section: Section, rows: Row[]) {
    if (!drag) return
    // Effects play once, so a playlist cannot become one.
    if (section === 'sfx' && drag.playlist) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    const box = e.currentTarget as HTMLElement
    if (section === 'sfx') {
      drop = { section, ...landing(rows, gridIndex(box.querySelectorAll('.effect'), e.clientX, e.clientY)) }
      return
    }
    // The first row whose middle is below the pointer; past them all, the end.
    const items = [...box.querySelectorAll<HTMLElement>('.item')]
    const hit = items.findIndex((el) => {
      const rect = el.getBoundingClientRect()
      return e.clientY < rect.top + rect.height / 2
    })
    drop = { section, ...landing(rows, hit < 0 ? items.length : hit) }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    if (drag && drop) {
      if (drop.section === 'sfx' && drag.from === 'sfx') moveSfxTo(drag.sceneId, drag.id, drop.target)
      else if (drop.section === 'sfx') trackToSfx(drag.sceneId, drag.id, drop.target)
      else if (drag.from === 'sfx') sfxToTrack(drag.sceneId, drag.id, drop.section, drop.target)
      else moveTrackTo(drag.sceneId, drag.id, drop.section, drop.target)
    }
    onDragEnd()
  }

  function onDragEnd() {
    drag = null
    drop = null
  }

  function onDragLeave(e: DragEvent) {
    const next = e.relatedTarget as Node | null
    if (!next || !(e.currentTarget as HTMLElement).contains(next)) drop = null
  }

  // Where a sound added or pasted here goes: no scene, or one of them. The
  // choice sticks. Until one is made, adding goes to no scene, and pasting,
  // which is for sharing a sound between scenes, to the active or first one.
  const scenes = $derived(realScenes())
  let picked = $state('')
  const chosen = $derived(picked === LOOSE_ID || scenes.some((s) => s.id === picked) ? picked : '')
  const addId = $derived(chosen || LOOSE_ID)
  const pasteId = $derived(chosen || (scenes.find((s) => s.id === runtime.activeSceneId) ?? scenes[0])?.id || LOOSE_ID)

  const missing = $derived(missingFiles().length)

  // Same form as a scene's Adicionar box: paste a link, then pick where it goes.
  let adding = $state(false)
  const adder = (label: string, group: Group) => ({
    label,
    onadd: (ytId: string, kind: Kind, title: string) => {
      addSound(addId, group, ytId, kind, title)
      adding = false
    },
  })
  const actions = [
    adder('+ Música', 'music'),
    adder('+ Combate', 'battle'),
    adder('+ Ambiente', 'ambience'),
    {
      label: '+ Efeito',
      videoOnly: true,
      onadd: (ytId: string, kind: Kind, title: string) => {
        addSound(addId, 'sfx', ytId, kind, title)
        adding = false
      },
    },
  ]
</script>

{#snippet tag(scene: Scene, id: string, from: Section, playlist: boolean)}
  <div class="tag">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <span
      class="grip"
      draggable="true"
      title="Arrastar para reordenar ou mudar de secção. O som fica na mesma cena."
      ondragstart={(e) => onDragStart(e, scene.id, id, from, playlist)}
      ondragend={onDragEnd}>⠿</span
    >
    {#if scene.id === LOOSE_ID}
      <!-- No scene to open: the same spot offers to give it one. -->
      <select class="scene-chip" title="Som sem cena. Escolhe uma para o passar para lá." value={LOOSE_ID} onchange={(e) => moveToScene(id, e.currentTarget.value)}>
        <option value={LOOSE_ID}>{LOOSE_NAME}</option>
        {#each scenes as s (s.id)}
          <option value={s.id}>{s.name}</option>
        {/each}
      </select>
    {:else}
      <button class="scene-chip" title="Abrir a cena «{scene.name}»" onclick={() => viewScene(scene.id)}>{scene.name}</button>
    {/if}
  </div>
{/snippet}

<section class="library">
  <div class="row head">
    <h2>Todas as faixas</h2>
    <span class="muted">Todos os sons, por tipo. Clica no nome da cena para a abrir; arrasta a pega ⠿ para reordenar ou mudar de secção.</span>
  </div>

  <div class="sections">
    {#each sections as section (section.id)}
      {@const rows = tracksOf(section.id)}
      {@const bar = drop?.section === section.id ? drop.bar : -1}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="box" ondragover={(e) => onDragOver(e, section.id, rows.map((r) => ({ scene: r.scene, id: r.track.id })))} ondrop={onDrop} ondragleave={onDragLeave}>
        <h3>{section.label} <span class="muted count">{rows.length}</span></h3>
        <div class="list" class:drop-end={bar === rows.length}>
          {#each rows as { scene, track }, i (track.id)}
            <div class="item" class:dragging={drag?.id === track.id} class:drop-before={bar === i}>
              {@render tag(scene, track.id, section.id, track.kind === 'playlist')}
              <TrackCard {track} sceneId={scene.id} />
            </div>
          {:else}
            <span class="muted none">Nenhuma faixa.</span>
          {/each}
        </div>
      </div>
    {/each}

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="box" ondragover={(e) => onDragOver(e, 'sfx', effects.map((r) => ({ scene: r.scene, id: r.sfx.id })))} ondrop={onDrop} ondragleave={onDragLeave}>
      <h3>Efeitos <span class="muted count">{effects.length}</span></h3>
      <div class="list" class:drop-end={sfxBar === 0 && effects.length === 0}>
        {#if effects.length === 0}
          <span class="muted none">Nenhum efeito.</span>
        {:else}
          <div class="grid">
            {#each effects as { scene, sfx }, i (sfx.id)}
              <div
                class="effect"
                class:dragging={drag?.id === sfx.id}
                class:drop-left={sfxBar === i}
                class:drop-right={sfxBar === i + 1 && i === effects.length - 1}
              >
                {@render tag(scene, sfx.id, 'sfx', false)}
                <SfxCard {sfx} sceneId={scene.id} />
              </div>
            {/each}
          </div>
        {/if}
      </div>
    </div>

    {#snippet scenePicker(value: string)}
      <select class="scene-pick" title="Cena que recebe o som, ou nenhuma" {value} onchange={(e) => (picked = e.currentTarget.value)}>
        <option value={LOOSE_ID}>{LOOSE_NAME}</option>
        {#each scenes as scene (scene.id)}
          <option value={scene.id}>{scene.name}</option>
        {/each}
      </select>
    {/snippet}

    {#if adding}
      <div class="box add-box">
        <h3>Adicionar a</h3>
        {@render scenePicker(addId)}
        <AddMediaForm allowPlaylist {actions} />
      </div>
    {/if}
    <div class="row">
      <button class:primary={adding} onclick={() => (adding = !adding)}>{adding ? 'Fechar' : '+ Adicionar'}</button>
      {#if missing}
        <button title="Adicionar, sem cena, os sons da pasta que ainda não estão aqui. Cada um vai para a secção da sua subpasta." onclick={() => addFolder()}>+ Pasta ({missing})</button>
      {/if}
      {#if runtime.clipboard}
        <span class="paste row">
          <span class="muted">Colar «{runtime.clipboard.title || runtime.clipboard.ytId}» em</span>
          {@render scenePicker(pasteId)}
          <button onclick={() => pasteAsTrack(pasteId, 'music')}>Música</button>
          <button onclick={() => pasteAsTrack(pasteId, 'battle')}>Combate</button>
          <button onclick={() => pasteAsTrack(pasteId, 'ambience')}>Ambiente</button>
          {#if runtime.clipboard.kind === 'video'}
            <button onclick={() => pasteAsSfx(pasteId)}>Efeitos</button>
          {/if}
          <button class="icon" title="Esquecer o que foi copiado" onclick={clearClipboard}>✕</button>
        </span>
      {/if}
    </div>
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
    position: relative;
    flex: 1 1 24rem;
    min-width: 0;
    display: grid;
    /* Never wider than the box, whatever the cards hold. */
    grid-template-columns: minmax(0, 1fr);
    gap: 0.5rem;
  }
  .none {
    padding: 0.7rem 0;
  }
  .item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .item > :global(.track) {
    flex: 1;
    min-width: 0;
  }
  /* The scene name takes room a scene's own view has, so titles give some up. */
  .item :global(.title) {
    min-width: 8rem;
  }
  .dragging {
    opacity: 0.4;
  }
  /* Insertion bar: above the row it lands before, or at the end of the section. */
  .item.drop-before::before,
  .list.drop-end::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    height: 3px;
    border-radius: 2px;
    background: var(--accent);
    pointer-events: none;
  }
  .item.drop-before::before {
    top: calc(-0.25rem - 2px);
  }
  .list.drop-end::after {
    bottom: -0.35rem;
  }
  .tag {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
  }
  .grip {
    cursor: grab;
    color: var(--muted);
    user-select: none;
    padding: 0.2rem 0.1rem;
    font-size: 1.1rem;
    line-height: 1;
  }
  .grip:active {
    cursor: grabbing;
  }
  /* The scene a sound belongs to; a button, since it opens that scene. The
     width is set, not only the basis: the menu of a loose sound would grow to
     its longest scene name and push its row out of line. */
  .scene-chip {
    flex: 0 0 auto;
    width: 8rem;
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
    position: relative;
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  /* Effects sit side by side, so their bar stands in the gap between cards. */
  .drop-left::before,
  .drop-right::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    width: 3px;
    border-radius: 2px;
    background: var(--accent);
    pointer-events: none;
  }
  .drop-left::before {
    left: calc(-0.4rem - 2px);
  }
  .drop-right::after {
    right: calc(-0.4rem - 2px);
  }
  .effect .scene-chip {
    flex: 0 1 auto;
    width: auto;
    max-width: 8rem;
  }
  /* Too narrow for a card on one line: let its controls wrap. */
  @media (max-width: 1240px) {
    .item > :global(.track) {
      flex-wrap: wrap;
    }
  }
  /* Narrow screens: the scene name sits above its card instead of beside it. */
  @media (max-width: 700px) {
    .item {
      flex-direction: column;
      align-items: stretch;
      gap: 0.3rem;
    }
    .scene-chip {
      flex: 0 1 auto;
      width: auto;
      max-width: 100%;
    }
  }
</style>
