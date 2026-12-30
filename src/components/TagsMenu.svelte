<script lang="ts">
  import { allTags } from '../lib/state.svelte'
  import TickMenu from './TickMenu.svelte'

  // The tags of a sound of the library: tick them, or write a new one.
  let { tags, open = $bindable(false), ontoggle }: { tags: string[]; open?: boolean; ontoggle: (tag: string, on: boolean) => void } = $props()

  const items = $derived(allTags().map((t) => ({ id: t, name: t, on: tags.includes(t) })))
  let fresh = $state('')
  function add(e: SubmitEvent) {
    e.preventDefault()
    const name = fresh.replace(/\s+/g, ' ').trim()
    // Written again with other capitals it is still the same tag.
    if (name) ontoggle(items.find((i) => i.name.toLowerCase() === name.toLowerCase())?.name ?? name, true)
    fresh = ''
  }
</script>

<div class="tags-chip" class:some={tags.length > 0}>
  <TickMenu {items} bind:open title={tags.length ? `Tags: ${tags.join(', ')}` : 'Pôr tags neste som'} {ontoggle}>
    {#snippet button()}<span>#</span>{#if tags.length > 1}<span>{tags.length}</span>{/if}{/snippet}
    {#snippet foot()}
      <form onsubmit={add}><input type="text" maxlength="24" placeholder="Nova tag" bind:value={fresh} /></form>
    {/snippet}
  </TickMenu>
</div>

<style>
  .tags-chip {
    --menu-width: 12rem;
    flex: 0 0 auto;
    width: 2.4rem;
  }
  .tags-chip :global(.opener) {
    justify-content: center;
  }
  .some :global(.opener) {
    color: var(--accent);
  }
  form {
    padding: 0.3rem;
  }
  input {
    width: 100%;
  }
</style>
