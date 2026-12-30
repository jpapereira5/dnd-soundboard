<script lang="ts">
  import { runtime, realScenes, undoRemove, forgetRemoved, undoEven, TRACK_VOLUME } from '../lib/state.svelte'

  // One line per sound just removed, whatever scenes it was in, each with
  // its own Desfazer. They leave
  // by themselves after a few seconds (see keepForUndo).
  const batches = $derived([...new Set(runtime.removed.map((r) => r.batch))].map((batch) => runtime.removed.filter((r) => r.batch === batch)))
  const from = (id: string, count: number) => {
    if (count > 1) return `saiu de ${count} cenas`
    const scene = realScenes().find((s) => s.id === id)
    return scene ? `saiu de ${scene.name}` : 'removido'
  }
</script>

<div class="toasts" role="status">
  {#each batches as gone (gone[0].batch)}
    {@const r = gone[0]}
    {@const item = (r.track ?? r.sfx)!}
    <div class="toast">
      <span class="text">«{item.title || 'Sem nome'}» {from(r.sceneId, gone.length)}</span>
      <button class="primary" onclick={() => undoRemove(r.batch)}>Desfazer</button>
      <button class="icon" title="Fechar" onclick={() => gone.forEach((g) => forgetRemoved((g.track ?? g.sfx)!.id))}>✕</button>
    </div>
  {/each}
  {#if runtime.evened}
    <div class="toast">
      <span class="text">{runtime.evened.size === 1 ? '1 faixa ficou' : `${runtime.evened.size} faixas ficaram`} com o volume a {TRACK_VOLUME}</span>
      <button class="primary" onclick={undoEven}>Desfazer</button>
      <button class="icon" title="Fechar" onclick={() => (runtime.evened = null)}>✕</button>
    </div>
  {/if}
  {#if runtime.notice}
    <div class="toast notice">
      <span class="text">{runtime.notice}</span>
      <button class="icon" title="Fechar" onclick={() => (runtime.notice = '')}>✕</button>
    </div>
  {/if}
</div>

<style>
  .toasts {
    position: fixed;
    left: 50%;
    bottom: 1rem;
    transform: translateX(-50%);
    z-index: 20;
    display: grid;
    gap: 0.4rem;
    width: max-content;
    max-width: calc(100vw - 2rem);
  }
  .toast {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.5rem 0.7rem 0.5rem 1rem;
    background: var(--bg-3);
    border: 1px solid var(--accent-2);
    border-radius: var(--radius);
    box-shadow: 0 6px 20px rgb(0 0 0 / 0.5);
  }
  .text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
