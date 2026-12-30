<script lang="ts">
  import { tick } from 'svelte'
  import type { Group, Kind, Sfx, Track } from '../lib/types'
  import { LOOSE_ID, LOOSE_NAME } from '../lib/types'
  import { session, realScenes, runtime, viewScene, listSounds, addToScene, takeFromScene, addSound, addFolder, missingFiles, pasteAsTrack, pasteAsSfx, clearClipboard, moveTrackTo, moveSfxTo, trackToSfx, sfxToTrack, allTags, setTag, canEven, evenVolumes, TRACK_VOLUME } from '../lib/state.svelte'
  import type { Listed } from '../lib/state.svelte'
  import { gridIndex } from '../lib/dnd'
  import TrackCard from './TrackCard.svelte'
  import SfxCard from './SfxCard.svelte'
  import AddMediaForm from './AddMediaForm.svelte'
  import ScenesMenu from './ScenesMenu.svelte'
  import TagsMenu from './TagsMenu.svelte'

  // Every sound of every scene, sorted by kind instead of by scene. The
  // cards are the same ones the scenes show, bound to the same tracks, so
  // anything played or changed here is the scene's own track.
  const sections: { id: Group; label: string }[] = [
    { id: 'music', label: 'Música' },
    { id: 'battle', label: 'Combate' },
    { id: 'ambience', label: 'Ambiente' },
  ]
  // A sound that is in several scenes is one row, for all its copies.
  type Section = Group | 'sfx'
  type Row = Listed<Track | Sfx>

  // One tag at a time narrows the list. It only hides rows: nothing stops.
  let picking = $state('')
  // Every tag is on show, with how many sounds have it: a tag no sound has
  // yet is grey, but it can be seen that it exists.
  const tags = $derived.by(() => {
    const listed = listSounds((scene) => [...scene.tracks, ...scene.sfx])
    return allTags().map((name) => ({ name, count: listed.filter((r) => r.shown.sound.tags?.includes(name)).length }))
  })
  // The last sound with the tag may have just lost it.
  const filter = $derived(tags.some((t) => t.name === picking && t.count) ? picking : '')

  let sectionsBox = $state<HTMLElement>()
  let filterBar = $state<HTMLElement>()
  /** The bar follows the page down, so a tag picked there has to bring its sounds up into view. */
  async function pick(name: string) {
    picking = filter === name ? '' : name
    await tick()
    const hidden = filterBar!.getBoundingClientRect().bottom - sectionsBox!.getBoundingClientRect().top
    if (hidden > 0) window.scrollBy(0, -hidden)
  }

  // Giving a scene to a sound changes its place in the list, and taking a
  // tag may hide it. While its menu is open the rows stay where they are, or
  // it would run from the pointer.
  let menu = $state<{ section: Section; key: string; of: 'scenes' | 'tags'; order: string[] } | null>(null)
  function inOrder<T extends Track | Sfx>(section: Section, all: Listed<T>[]): Listed<T>[] {
    const held = menu?.section === section ? menu.order : []
    const rows = all.filter((r) => !filter || r.shown.sound.tags?.includes(filter) || held.includes(r.key))
    if (menu?.section !== section) return rows
    const place = (row: Listed<T>) => (menu!.order.includes(row.key) ? menu!.order.indexOf(row.key) : Infinity)
    return [...rows].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)))
  }
  const tracksOf = (group: Group) => inOrder(group, listSounds((scene) => scene.tracks.filter((t) => t.group === group)))
  const effects = $derived(inOrder('sfx', listSounds((scene) => scene.sfx)))
  const opened = (section: Section, row: Row, of: 'scenes' | 'tags') => menu?.section === section && menu.key === row.key && menu.of === of
  function openMenu(section: Section, row: Row, of: 'scenes' | 'tags', rows: Row[], open: boolean) {
    // One menu closing as another opens must not take the new one with it.
    if (open) menu = { section, key: row.key, of, order: rows.map((r) => r.key) }
    else if (opened(section, row, of)) menu = null
  }
  const others = <T extends Track | Sfx>(row: Listed<T>) => row.copies.map((c) => c.sound).filter((s) => s !== row.shown.sound)

  // Any sound can be dragged by its grip, to another place in its section or
  // into another one. That changes its kind, never its scenes: rows are listed
  // by the first scene of each, so the bar shows where it will really land,
  // among that scene's rows.
  let drag = $state<{ row: Row; from: Section; playlist: boolean } | null>(null)
  let drop = $state<{ section: Section; target: number; bar: number } | null>(null)

  const sfxBar = $derived(drop?.section === 'sfx' ? drop.bar : -1)
  const home = (row: Row) => row.copies[0].scene.id

  /** Position among the scene's own sounds of the section, and the row the bar goes before. */
  function landing(section: Section, rows: Row[], index: number) {
    const { row: dragged } = drag!
    const scene = dragged.copies[0].scene
    const own = rows.flatMap((r, i) => (home(r) === scene.id && r.key !== dragged.key ? [i] : []))
    const before = own.filter((i) => i < index).length
    // The scene may also have sounds listed under an earlier scene, so its own list is asked.
    const list: (Track | Sfx)[] = (section === 'sfx' ? scene.sfx : scene.tracks.filter((t) => t.group === section)).filter((s) => s.id !== dragged.copies[0].sound.id)
    const at = (i: number) => list.indexOf(rows[i].copies[0].sound)
    if (before < own.length) return { target: at(own[before]), bar: own[before] }
    if (own.length) return { target: at(own[own.length - 1]) + 1, bar: own[own.length - 1] + 1 }
    // First of its scene in this section: it goes where the scene's turn comes.
    const order = (id: string) => session.scenes.findIndex((s) => s.id === id)
    const next = rows.findIndex((r) => r.key !== dragged.key && order(home(r)) > order(scene.id))
    return { target: list.length, bar: next < 0 ? rows.length : next }
  }

  function onDragStart(e: DragEvent, row: Row, from: Section) {
    menu = null
    drag = { row, from, playlist: 'kind' in row.shown.sound && row.shown.sound.kind === 'playlist' }
    // Firefox only starts a drag when some data is set.
    e.dataTransfer?.setData('text/plain', row.key)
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
      drop = { section, ...landing(section, rows, gridIndex(box.querySelectorAll('.effect'), e.clientX, e.clientY)) }
      return
    }
    // The first row whose middle is below the pointer; past them all, the end.
    const items = [...box.querySelectorAll<HTMLElement>('.item')]
    const hit = items.findIndex((el) => {
      const rect = el.getBoundingClientRect()
      return e.clientY < rect.top + rect.height / 2
    })
    drop = { section, ...landing(section, rows, hit < 0 ? items.length : hit) }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    if (drag && drop) {
      const { section } = drop
      // The first scene's copy lands where the bar is. In the others, reordering
      // changes nothing, and a new section takes the sound at its end.
      drag.row.copies.forEach(({ scene, sound }, i) => {
        if (i > 0 && section === drag!.from) return
        const target = i === 0 ? drop!.target : Infinity
        if (section === 'sfx' && drag!.from === 'sfx') moveSfxTo(scene.id, sound.id, target)
        else if (section === 'sfx') trackToSfx(scene.id, sound.id, target)
        else if (drag!.from === 'sfx') sfxToTrack(scene.id, sound.id, section, target)
        else moveTrackTo(scene.id, sound.id, section, target)
      })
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
      // What was just added must be seen, whatever its tags.
      picking = ''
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
        picking = ''
        adding = false
      },
    },
  ]
</script>

{#snippet tag(row: Row, from: Section, rows: Row[])}
  {@const inside = [...new Set(row.copies.map((c) => c.scene.id))].filter((id) => id !== LOOSE_ID)}
  <div class="tag">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <span
      class="grip"
      draggable="true"
      title="Arrastar para reordenar ou mudar de secção. O som fica nas mesmas cenas."
      ondragstart={(e) => onDragStart(e, row, from)}
      ondragend={onDragEnd}>⠿</span
    >
    <ScenesMenu
      name={(row.shown.scene.id === LOOSE_ID ? row.copies[0] : row.shown).scene.name}
      {inside}
      bind:open={() => opened(from, row, 'scenes'), (open) => openMenu(from, row, 'scenes', rows, open)}
      ontoggle={(id, on) => (on ? addToScene(row.shown.sound.id, id) : takeFromScene(row.copies, id))}
      onview={viewScene}
    />
    <TagsMenu
      tags={row.shown.sound.tags ?? []}
      bind:open={() => opened(from, row, 'tags'), (open) => openMenu(from, row, 'tags', rows, open)}
      ontoggle={(tag, on) => setTag(row.shown.sound, tag, on)}
    />
  </div>
{/snippet}

<section class="library">
  <div class="row head">
    <h2>Todas as faixas</h2>
    <span class="muted">Todos os sons, por tipo. Clica no nome da cena para escolher as cenas do som; arrasta a pega ⠿ para reordenar ou mudar de secção.</span>
    <button
      class="even"
      disabled={!canEven()}
      title="Põe a {TRACK_VOLUME} o volume das faixas de Música e Combate que têm ficheiro na pasta, em todas as cenas"
      onclick={evenVolumes}>Igualar volumes</button
    >
  </div>

  <div class="row filter" bind:this={filterBar}>
    <span class="muted">Filtrar por tag</span>
    {#each tags as { name, count } (name)}
      <button
        class:primary={filter === name}
        aria-pressed={filter === name}
        disabled={!count}
        title={count ? '' : 'Nenhum som tem esta tag. Marca-a no # ao lado de um som'}
        onclick={() => pick(name)}>{name}{#if count}{' '}<span class="count">{count}</span>{/if}</button
      >
    {/each}
  </div>

  <div class="sections" bind:this={sectionsBox}>
    {#each sections as section (section.id)}
      {@const rows = tracksOf(section.id)}
      {@const bar = drop?.section === section.id ? drop.bar : -1}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="box" ondragover={(e) => onDragOver(e, section.id, rows)} ondrop={onDrop} ondragleave={onDragLeave}>
        <h3>{section.label} <span class="muted count">{rows.length}</span></h3>
        <div class="list" class:drop-end={bar === rows.length}>
          {#each rows as row, i (row.key)}
            <div class="item" class:dragging={drag?.from === section.id && drag.row.key === row.key} class:drop-before={bar === i}>
              {@render tag(row, section.id, rows)}
              <TrackCard track={row.shown.sound} twins={others(row)} />
            </div>
          {:else}
            <span class="muted none">Nenhuma faixa.</span>
          {/each}
        </div>
      </div>
    {/each}

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="box" ondragover={(e) => onDragOver(e, 'sfx', effects)} ondrop={onDrop} ondragleave={onDragLeave}>
      <h3>Efeitos <span class="muted count">{effects.length}</span></h3>
      <div class="list" class:drop-end={sfxBar === 0 && effects.length === 0}>
        {#if effects.length === 0}
          <span class="muted none">Nenhum efeito.</span>
        {:else}
          <div class="grid">
            {#each effects as row, i (row.key)}
              <div
                class="effect"
                class:dragging={drag?.from === 'sfx' && drag.row.key === row.key}
                class:drop-left={sfxBar === i}
                class:drop-right={sfxBar === i + 1 && i === effects.length - 1}
              >
                {@render tag(row, 'sfx', effects)}
                <SfxCard sfx={row.shown.sound} twins={others(row)} />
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
  .even {
    margin-left: auto;
  }
  /* Under the header, which also stays, and over the rows but not over their lists. */
  .filter {
    position: sticky;
    top: var(--header, 0px);
    z-index: 5;
    margin: 0 -1.2rem;
    padding: 0.5rem 1.2rem;
    gap: 0.4rem;
    background: var(--bg);
  }
  .filter button {
    padding: 0.35rem 0.6rem;
    font-size: 0.9rem;
  }
  .filter .count {
    opacity: 0.7;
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
  /* Too narrow for a card on one line: let its controls wrap. */
  @media (max-width: 1240px) {
    .item > :global(.track) {
      flex-wrap: wrap;
    }
  }
  /* Narrow screens: the scene name sits above its card instead of beside it. */
  @media (max-width: 700px) {
    /* One line that slides sideways, or it would cover half a phone. */
    .filter {
      flex-wrap: nowrap;
      overflow-x: auto;
    }
    .filter > * {
      flex: none;
    }
    .item {
      flex-direction: column;
      align-items: stretch;
      gap: 0.3rem;
    }
  }
</style>
