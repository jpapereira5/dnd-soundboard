<script lang="ts">
  import { parseYouTube } from '../lib/url'
  import { folder, filePath, fileTitle, isFile } from '../lib/folder.svelte'
  import { findSounds, plain, type Found } from '../lib/state.svelte'
  import { GROUPS, type Group, type Kind } from '../lib/types'

  type Add = (ytId: string, kind: Kind, title: string) => void

  /**
   * One submit button per action, e.g. "+ Música" and "+ Efeito" on the same
   * form. An action with `videoOnly` rejects playlist links; `section` is
   * where it puts the sound. `named` off hides the name, for a sound that
   * already has one.
   */
  let {
    actions,
    allowPlaylist = false,
    named = true,
  }: { actions: { label: string; onadd: Add; videoOnly?: boolean; section?: Group | 'sfx' }[]; allowPlaylist?: boolean; named?: boolean } = $props()

  let url = $state('')
  let title = $state('')
  let error = $state('')
  let prefer = $state<Kind>('playlist')

  const hasBoth = $derived.by(() => {
    const p = parseYouTube(url)
    return allowPlaylist && !!p?.videoId && !!p?.playlistId
  })

  let chosen = $state(0)

  // Anything written that is not a link is searched among the names of the
  // folder's files and of the sounds already on the board. Picking one puts
  // its name in the box, and it stays picked until the box is edited.
  const uid = $props.id()
  let picked = $state<Found | null>(null)
  let open = $state(false)
  let at = $state(0)
  let buttons: HTMLButtonElement[] = $state([])
  const isLink = $derived(/:\/\/|youtu\.?be/i.test(url) || isFile(url.trim()))
  const found = $derived.by(() => {
    if (picked || isLink) return []
    const all = findSounds(url).filter((f) => f.kind === 'video' || (allowPlaylist && !actions.every((a) => a.videoOnly)))
    // A box that adds to one section shows that section's sounds first.
    const own = actions.length === 1 ? actions[0].section : undefined
    return own ? [...all.filter((f) => f.section === own), ...all.filter((f) => f.section !== own)] : all
  })
  const listing = $derived(open && found.length > 0)
  const labelOf = (section: Group | 'sfx') => GROUPS.find((g) => g.id === section)?.label ?? 'Efeitos'

  /** The name in pieces, to mark the ones that match what was written. */
  function pieces(name: string): { text: string; hit: boolean }[] {
    const letters = [...name]
    const bare = letters.map((c) => plain(c) || c)
    // Letters that change length without their accent would shift the marks.
    if (bare.some((c) => [...c].length !== 1)) return [{ text: name, hit: false }]
    const hits = letters.map(() => false)
    for (const word of plain(url).split(/\s+/).filter(Boolean)) {
      const size = [...word].length
      for (let i = 0; i + size <= bare.length; i++) {
        const loose = size === 1 && i > 0 && /[\p{L}\p{N}]/u.test(bare[i - 1])
        if (!loose && bare.slice(i, i + size).join('') === word) hits.fill(true, i, i + size)
      }
    }
    const out: { text: string; hit: boolean }[] = []
    letters.forEach((c, i) => {
      const last = out[out.length - 1]
      if (last?.hit === hits[i]) last.text += c
      else out.push({ text: c, hit: hits[i] })
    })
    return out
  }

  function pick(sound: Found) {
    picked = sound
    url = sound.title
    open = false
    error = ''
    // The button of the sound's own section is ready: Enter adds it there.
    const own = actions.findIndex((a) => a.section === sound.section)
    buttons[Math.max(own, 0)]?.focus()
  }

  function onkeydown(e: KeyboardEvent) {
    if (!listing) return
    if (e.key === 'ArrowDown') at = (at + 1) % found.length
    else if (e.key === 'ArrowUp') at = (at - 1 + found.length) % found.length
    else if (e.key === 'Enter') pick(found[at])
    else if (e.key === 'Escape') {
      // Only closes the list: on the board, Esc stops everything.
      e.stopPropagation()
      open = false
    } else return
    e.preventDefault()
  }

  /** At the bottom of the window, the page moves up to show the list. */
  function reveal(list: HTMLElement) {
    list.scrollIntoView({ block: 'nearest' })
  }

  /** Keeps the marked line in sight, as the arrows move it. */
  function follow(line: HTMLElement, marked: boolean) {
    const update = (on: boolean) => on && line.scrollIntoView({ block: 'nearest' })
    update(marked)
    return { update }
  }

  function clear() {
    url = ''
    title = ''
    error = ''
    picked = null
  }

  function submit(e: Event) {
    e.preventDefault()
    const action = actions[chosen] ?? actions[0]
    // One result is not a choice: no need to pick it first.
    const sound = picked ?? (found.length === 1 ? found[0] : null)
    if (sound) {
      if (sound.kind === 'playlist' && action.videoOnly) {
        error = 'Efeitos têm de ser um vídeo, não uma playlist'
        return
      }
      action.onadd(sound.ytId, sound.kind, title.trim() || sound.title)
      clear()
      return
    }
    if (found.length) {
      error = 'Escolhe um som da lista'
      open = true
      return
    }
    const file = url.trim()
    if (isFile(file)) {
      if (!folder.files.includes(file)) {
        error = 'Esse ficheiro não está na pasta'
        return
      }
      action.onadd(file, 'video', title.trim() || fileTitle(file))
      clear()
      return
    }
    const p = parseYouTube(url)
    if (!p) {
      error = isLink || !url.trim() ? 'Link do YouTube inválido' : 'Não há nenhum som com esse nome'
      return
    }
    const playlists = allowPlaylist && !action.videoOnly
    if (playlists && p.playlistId && (!p.videoId || prefer === 'playlist')) {
      action.onadd(p.playlistId, 'playlist', title.trim())
    } else if (p.videoId) {
      action.onadd(p.videoId, 'video', title.trim())
    } else {
      error = 'Efeitos têm de ser um vídeo, não uma playlist'
      return
    }
    clear()
  }
</script>

<form class="add row" onsubmit={submit}>
  <div class="search">
    <input
      type="text"
      bind:value={url}
      placeholder="Nome de um som, ou link do YouTube{allowPlaylist ? ' (vídeo ou playlist)' : ''}"
      autocomplete="off"
      role="combobox"
      aria-expanded={listing}
      aria-controls="{uid}-list"
      aria-activedescendant={listing ? `${uid}-${at}` : undefined}
      oninput={() => {
        picked = null
        error = ''
        at = 0
        open = true
      }}
      onfocus={() => (open = true)}
      onblur={() => (open = false)}
      {onkeydown}
    />
    {#if listing}
      <div class="found" use:reveal id="{uid}-list" role="listbox">
        {#each found as sound, i (sound.ytId)}
          <!-- Pressing must not take the focus from the box, or the list would close before the click. -->
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div
            class="line"
            class:on={i === at}
            id="{uid}-{i}"
            role="option"
            tabindex="-1"
            aria-selected={i === at}
            use:follow={i === at}
            onmousedown={(e) => e.preventDefault()}
            onclick={() => pick(sound)}
          >
            <span class="sound">{#each pieces(sound.title) as { text, hit }}{#if hit}<b>{text}</b>{:else}{text}{/if}{/each}</span>
            <span class="muted">{labelOf(sound.section)} · {isFile(sound.ytId) ? 'Pasta' : 'YouTube'}</span>
          </div>
        {/each}
      </div>
    {/if}
  </div>
  {#if folder.files.length}
    <!-- Picking a file fills the box like a pasted link would. -->
    <select
      class="file"
      title="Ficheiros da pasta «{folder.name}»"
      onchange={(e) => {
        url = e.currentTarget.value
        picked = null
        error = ''
        e.currentTarget.value = ''
      }}
    >
      <option value="">Ficheiro…</option>
      {#each folder.files as file (file)}
        <option value={file}>{filePath(file)}</option>
      {/each}
    </select>
  {/if}
  {#if named}
    <input class="name" type="text" bind:value={title} placeholder="Nome (opcional)" />
  {/if}
  {#if hasBoth}
    <select bind:value={prefer}>
      <option value="playlist">a playlist toda</option>
      <option value="video">só este vídeo</option>
    </select>
  {/if}
  {#each actions as action, i}
    <button type="submit" class="primary" bind:this={buttons[i]} onclick={() => (chosen = i)}>{action.label}</button>
  {/each}
  {#if error}
    <span class="error">{error}</span>
  {/if}
</form>

<style>
  .add {
    margin-top: 1rem;
  }
  .search {
    position: relative;
    flex: 1 1 18rem;
    min-width: 0;
  }
  .search input {
    width: 100%;
  }
  .found {
    position: absolute;
    z-index: 10;
    top: calc(100% + 4px);
    left: 0;
    right: 0;
    max-height: 18rem;
    overflow-y: auto;
    padding: 0.3rem;
    border: 1px solid var(--accent-2);
    border-radius: 8px;
    background: var(--bg-2);
    box-shadow: 0 8px 24px #0009;
  }
  .line {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.35rem 0.5rem;
    border-radius: 6px;
    cursor: pointer;
  }
  .line.on,
  .line:hover {
    background: var(--bg-3);
  }
  .sound {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sound b {
    color: var(--accent);
    font-weight: 600;
  }
  .line .muted {
    flex: none;
    font-size: 0.85rem;
  }
  .file {
    width: 7.5rem;
  }
  .name {
    flex: 0 1 12rem;
  }
  .error {
    color: #ffb3ad;
  }
</style>
