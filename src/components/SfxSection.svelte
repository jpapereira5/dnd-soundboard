<script lang="ts">
  import type { Scene } from '../lib/types'
  import { addSound, moveSfxTo } from '../lib/state.svelte'
  import { SFX_KEYS } from '../lib/hotkeys'
  import { gridIndex } from '../lib/dnd'
  import AddMediaForm from './AddMediaForm.svelte'
  import SfxCard from './SfxCard.svelte'

  let { scene }: { scene: Scene } = $props()

  // Effects reorder by their grip, and their keys follow the new order.
  // `dropIndex` is the card the effect would land before, or the count of
  // cards for the end.
  let dragId = $state<string | null>(null)
  let dropIndex = $state<number | null>(null)

  function onDragStart(e: DragEvent, id: string) {
    dragId = id
    // Firefox only starts a drag when some data is set.
    e.dataTransfer?.setData('text/plain', id)
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
  }

  function onDragOver(e: DragEvent) {
    if (!dragId) return
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
    dropIndex = gridIndex((e.currentTarget as HTMLElement).children, e.clientX, e.clientY)
  }

  function onDrop(e: DragEvent) {
    e.preventDefault()
    if (dragId && dropIndex !== null) {
      const from = scene.sfx.findIndex((s) => s.id === dragId)
      // Taking the dragged card out shifts the ones after it back.
      moveSfxTo(scene.id, dragId, dropIndex > from ? dropIndex - 1 : dropIndex)
    }
    onDragEnd()
  }

  function onDragEnd() {
    dragId = null
    dropIndex = null
  }

  function onDragLeave(e: DragEvent) {
    const next = e.relatedTarget as Node | null
    if (!next || !(e.currentTarget as HTMLElement).contains(next)) dropIndex = null
  }
</script>

<section class="sfx">
  <div class="line">
    <h3>Efeitos</h3>
    <div class="content">
      {#if scene.sfx.length === 0}
        <AddMediaForm actions={[{ label: '+', videoOnly: true, onadd: (ytId, kind, title) => addSound(scene.id, 'sfx', ytId, kind, title) }]} />
      {:else}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="grid" ondragover={onDragOver} ondrop={onDrop} ondragleave={onDragLeave}>
          {#each scene.sfx as sfx, i (sfx.id)}
            <div
              class="effect"
              class:dragging={dragId === sfx.id}
              class:drop-before={dropIndex === i}
              class:drop-after={dropIndex === i + 1 && i === scene.sfx.length - 1}
            >
              <SfxCard {sfx} sceneId={scene.id} hotkey={SFX_KEYS[i]}>
                {#snippet grip()}
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <span
                    class="grip"
                    draggable="true"
                    title="Arrastar para reordenar. As teclas seguem a ordem."
                    ondragstart={(e) => onDragStart(e, sfx.id)}
                    ondragend={onDragEnd}>⠿</span
                  >
                {/snippet}
              </SfxCard>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</section>

<style>
  /* Heading on the left, centred on the content, like the track groups. */
  .line {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    flex-wrap: wrap;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    flex: 0 0 6rem;
    padding-left: 0.8rem;
  }
  .content {
    flex: 1 1 24rem;
    min-width: 0;
  }
  .content :global(form.add) {
    margin-top: 0;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 0.8rem;
  }
  .effect {
    position: relative;
    min-width: 0;
  }
  .effect.dragging {
    opacity: 0.4;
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
  /* Insertion bar in the gap beside the card. */
  .drop-before::before,
  .drop-after::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    width: 3px;
    border-radius: 2px;
    background: var(--accent);
    pointer-events: none;
  }
  .drop-before::before {
    left: calc(-0.4rem - 2px);
  }
  .drop-after::after {
    right: calc(-0.4rem - 2px);
  }
</style>
