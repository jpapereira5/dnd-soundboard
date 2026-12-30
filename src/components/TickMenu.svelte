<script lang="ts">
  import type { Snippet } from 'svelte'

  // A button that opens a list of ticks. `line` adds something at the end
  // of each line, and `foot` below them all.
  export interface Item {
    id: string
    name: string
    on: boolean
  }
  let {
    items,
    open = $bindable(false),
    title,
    ontoggle,
    button,
    line,
    foot,
  }: {
    items: Item[]
    open?: boolean
    title: string
    ontoggle: (id: string, on: boolean) => void
    button: Snippet
    line?: Snippet<[Item]>
    foot?: Snippet
  } = $props()

  let box: HTMLElement

  /** Esc only closes the list; it must not reach the board, where it stops everything. */
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return
    e.stopPropagation()
    open = false
  }
  /** Near the right edge the list moves left to fit; then the page scrolls down to it if needed. */
  function show(list: HTMLElement) {
    const over = list.getBoundingClientRect().right - (document.documentElement.clientWidth - 8)
    if (over > 0) list.style.left = `${-over}px`
    list.scrollIntoView({ block: 'nearest' })
  }
</script>

<!-- On click, not on press: closing can shorten the page, and what was pressed would move from under the pointer. -->
<svelte:window
  onclickcapture={(e) => {
    if (open && !box.contains(e.target as Node)) open = false
  }}
/>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="ticks" bind:this={box} {onkeydown}>
  <button class="opener" aria-expanded={open} {title} onclick={() => (open = !open)}>{@render button()}</button>
  {#if open}
    <div class="menu" use:show>
      {#each items as item (item.id)}
        <div class="line">
          <label>
            <input type="checkbox" checked={item.on} onchange={(e) => ontoggle(item.id, e.currentTarget.checked)} />
            <span class="name">{item.name}</span>
          </label>
          {@render line?.(item)}
        </div>
      {/each}
      {@render foot?.()}
    </div>
  {/if}
</div>

<style>
  .ticks {
    position: relative;
    min-width: 0;
  }
  .opener {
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
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .menu {
    position: absolute;
    top: calc(100% + 0.25rem);
    left: 0;
    z-index: 10;
    display: grid;
    /* Never wider than the list, or a long name pushes the button out. */
    grid-template-columns: minmax(0, 1fr);
    width: var(--menu-width, 16rem);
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
</style>
