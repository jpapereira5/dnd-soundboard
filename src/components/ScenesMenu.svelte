<script lang="ts">
  import { realScenes } from '../lib/state.svelte'
  import { LOOSE_NAME } from '../lib/types'
  import TickMenu from './TickMenu.svelte'

  // The scenes a sound of the library is in. The button names one of them
  // and how many more there are; the list ticks each scene on or off.
  let {
    name,
    inside,
    open = $bindable(false),
    ontoggle,
    onview,
  }: { name: string; inside: string[]; open?: boolean; ontoggle: (sceneId: string, on: boolean) => void; onview: (sceneId: string) => void } = $props()

  const more = $derived(inside.length - 1)
  const items = $derived(realScenes().map((s) => ({ id: s.id, name: s.name, on: inside.includes(s.id) })))
</script>

<div class="scene-chip">
  <TickMenu {items} bind:open title="Escolher as cenas deste som" {ontoggle}>
    {#snippet button()}
      <span class="name">{inside.length ? name : LOOSE_NAME}</span>
      {#if more > 0}<span class="more">+{more}</span>{/if}
      <span class="arrow">▾</span>
    {/snippet}
    {#snippet line(scene)}
      <button class="icon" title="Abrir a cena «{scene.name}»" onclick={() => onview(scene.id)}>↗</button>
    {/snippet}
    {#snippet foot()}
      {#if !items.length}<span class="muted">Ainda não há cenas.</span>{/if}
    {/snippet}
  </TickMenu>
</div>

<style>
  .scene-chip {
    /* Set, not left to the content: every row must start at the same place. */
    flex: 0 0 auto;
    width: 8rem;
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
  @media (max-width: 700px) {
    .scene-chip {
      width: 12rem;
    }
  }
</style>
