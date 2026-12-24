<script lang="ts">
  import type { Scene } from '../lib/types'
  import { addSfx } from '../lib/state.svelte'
  import { SFX_KEYS } from '../lib/hotkeys'
  import AddMediaForm from './AddMediaForm.svelte'
  import SfxCard from './SfxCard.svelte'

  let { scene }: { scene: Scene } = $props()
</script>

<section class="sfx">
  <div class="line">
    <h3>Efeitos</h3>
    <div class="content">
      {#if scene.sfx.length === 0}
        <AddMediaForm actions={[{ label: '+', videoOnly: true, onadd: (ytId, _kind, title) => addSfx(scene.id, ytId, title) }]} />
      {:else}
        <div class="grid">
          {#each scene.sfx as sfx, i (sfx.id)}
            <SfxCard {sfx} sceneId={scene.id} hotkey={SFX_KEYS[i]} />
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
</style>
