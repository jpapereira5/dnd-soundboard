<script lang="ts">
  import { realScenes } from '../lib/state.svelte'
  import { LOOSE_NAME } from '../lib/types'

  // The scenes a sound of the library is in. The button names one of them
  // and how many more there are; the list ticks each scene on or off.
  let {
    name,
    inside,
    open = $bindable(false),
    ontoggle,
    onview,
  }: { name: string; inside: string[]; open?: boolean; ontoggle: (sceneId: string, on: boolean) => void; onview: (sceneId: string) => void } = $props()

  let box: HTMLElement
  const more = $derived(inside.length - 1)

  /** Esc only closes the list; it must not reach the board, where it stops everything. */
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return
    e.stopPropagation()
    open = false
  }
  const show = (list: HTMLElement) => list.scrollIntoView({ block: 'nearest' })
</script>

<svelte:window
  onpointerdown={(e) => {
    if (open && !box.contains(e.target as Node)) open = false
  }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="scenes" bind:this={box} {onkeydown}>
  <button class="scene-chip" aria-expanded={open} title="Escolher as cenas deste som" onclick={() => (open = !open)}>
    <span class="name">{inside.length ? name : LOOSE_NAME}</span>
    {#if more > 0}<span class="more">+{more}</span>{/if}
    <span class="arrow">▾</span>
  </button>
  {#if open}
    <div class="menu" use:show>
      {#each realScenes() as scene (scene.id)}
        <div class="line">
          <label>
            <input type="checkbox" checked={inside.includes(scene.id)} onchange={(e) => ontoggle(scene.id, e.currentTarget.checked)} />
            <span class="name">{scene.name}</span>
          </label>
          <button class="icon" title="Abrir a cena «{scene.name}»" onclick={() => onview(scene.id)}>↗</button>
        </div>
      {:else}
        <span class="muted">Ainda não há cenas.</span>
      {/each}
    </div>
  {/if}
</div>

<style>
  .scenes {
    position: relative;
    /* Set, not left to the content: every row must start at the same place. */
    flex: 0 0 auto;
    width: 8rem;
    min-width: 0;
  }
  .scene-chip {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    width: 100%;
    padding: 0.3rem 0.5rem;
    font-size: 0.85rem;
    color: var(--muted);
  }
  .name {
    flex: 1;
    min-width: 0;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .more {
    color: var(--accent);
  }
  .arrow {
    font-size: 0.7rem;
  }
  .menu {
    position: absolute;
    top: calc(100% + 0.25rem);
    left: 0;
    z-index: 10;
    display: grid;
    /* Never wider than the list, or a long name pushes the button out. */
    grid-template-columns: minmax(0, 1fr);
    width: 16rem;
    max-width: calc(100vw - 3rem);
    max-height: 45vh;
    overflow-y: auto;
    padding: 0.3rem;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--bg-2);
    box-shadow: 0 6px 20px rgb(0 0 0 / 0.5);
  }
  .line {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    border-radius: 6px;
  }
  .line:hover {
    background: var(--bg-3);
  }
  label {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.4rem;
    cursor: pointer;
  }
  input {
    accent-color: var(--accent);
  }
  @media (max-width: 700px) {
    .scenes {
      width: 12rem;
    }
  }
</style>
