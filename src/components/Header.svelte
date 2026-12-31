<script lang="ts">
  import { session, runtime, setMaster, setAmbienceMaster, stopAll, exportSession, importSession, boardState, openSounds, useDriveVersion, keepLocalVersion, viewScene, ALL_VIEW } from '../lib/state.svelte'
  import { currentLink } from '../lib/sync'
  import { folder } from '../lib/folder.svelte'

  let fileInput = $state<HTMLInputElement>()
  const board = $derived(boardState())
  let copied = $state(false)

  // The bar stays on top and may take more than one line: what sticks below it needs its height.
  let height = $state(0)
  $effect(() => document.documentElement.style.setProperty('--header', `${height}px`))

  async function copyLink() {
    const link = currentLink()
    try {
      await navigator.clipboard.writeText(link)
      copied = true
      setTimeout(() => (copied = false), 1500)
    } catch {
      prompt('Copia o link:', link)
    }
  }

  const folderHint = $derived(
    {
      unsupported: '',
      none: 'Escolher a pasta dos teus ficheiros de som neste computador. Os sons entram todos em ♪ Todas',
      locked: `O browser pede autorização para voltar a ler a pasta «${folder.name}»`,
      gone: `Não encontro a pasta «${folder.name}». Abre a app da Drive e volta a esta página, ou clica para a escolher de novo`,
      ready: `Pasta «${folder.name}», ${folder.files.length} ficheiros. Clica para escolher outra`,
    }[folder.status],
  )

  async function onImport(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    try {
      await importSession(file)
    } catch (err) {
      alert(`Não consegui importar: ${err instanceof Error ? err.message : err}`)
    }
    input.value = ''
  }
</script>

<header class="row" bind:offsetHeight={height}>
  <h1>🎲 Soundboard</h1>

  <!-- Here and not among the scenes: it is not one, and here it never moves nor scrolls away. -->
  <button
    class="all"
    class:primary={runtime.viewSceneId === ALL_VIEW}
    title="Ver os sons de todas as cenas, por tipo, e filtrar por tag"
    onclick={() => {
      viewScene(ALL_VIEW)
      window.scrollTo(0, 0)
    }}>♪ Todas</button
  >

  <label class="master">
    <span class="muted">Master</span>
    <input type="range" min="0" max="100" value={session.master} oninput={(e) => setMaster(Number(e.currentTarget.value))} />
    <span class="num">{session.master}</span>
  </label>

  <label class="master" title="Só as faixas de ambiente, por cima do master">
    <span class="muted">Ambiente</span>
    <input type="range" min="0" max="100" value={session.ambienceMaster} oninput={(e) => setAmbienceMaster(Number(e.currentTarget.value))} />
    <span class="num">{session.ambienceMaster}</span>
  </label>

  <!-- Grey while the board is silent; red 'Fading out' while the last sound leaves. -->
  <button class="danger" class:on={board === 'stopping'} disabled={board === null} onclick={() => stopAll()}>
    {board === 'stopping' ? '■ Fading out' : '■ Parar tudo'} <kbd>Esc</kbd>
  </button>

  <span class="grow"></span>

  {#if folder.status !== 'unsupported'}
    <!-- Green while the folder can be read, red when it needs a click. -->
    <button
      class:ok={folder.status === 'ready'}
      class:danger={folder.status === 'locked' || folder.status === 'gone'}
      class:on={folder.status === 'locked' || folder.status === 'gone'}
      title={folderHint}
      onclick={() => openSounds().catch((err) => alert(`Não consegui abrir a pasta: ${err.message}`))}
      >Pasta</button
    >
  {/if}
  <button class:primary={runtime.showLink} title="Link que leva esta sessão para outro computador" onclick={() => (runtime.showLink = !runtime.showLink)}>
    Link
  </button>
  <button onclick={exportSession}>Exportar</button>
  <button onclick={() => fileInput?.click()}>Importar</button>
  <input type="file" accept="application/json" hidden bind:this={fileInput} onchange={onImport} />
  <button class:primary={runtime.showHelp} onclick={() => (runtime.showHelp = !runtime.showHelp)}>?</button>
</header>

{#if runtime.conflict}
  <aside class="help conflict row" role="alert">
    <span>
      A Drive tem uma versão feita noutro computador, de
      {new Date(runtime.conflict.savedAt).toLocaleString('pt-PT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}, e esta página
      também mudou. Com qual ficas?
    </span>
    <button class="primary" onclick={useDriveVersion}>Usar a da Drive</button>
    <button onclick={keepLocalVersion}>Manter a daqui</button>
  </aside>
{/if}

{#if runtime.showLink}
  <aside class="help sync">
    <p>
      A sessão inteira vai dentro do link desta página, que se mantém sempre atualizado na barra de endereços. Copia-o para abrir a mesma sessão noutro
      computador: cenas, faixas, volumes, tudo. Não há conta nem serviço externo. Guarda-o nas notas da campanha ou nos favoritos, e copia de novo quando
      fizeres alterações.
    </p>
    {#if runtime.cloud.enabled}
      <p class="muted small">
        Versão na Drive:
        {#if runtime.cloud.status === 'checking'}a verificar…{:else if runtime.cloud.status === 'updated'}esta página recebeu uma versão mais recente às
          {new Date(runtime.cloud.at).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}{:else if runtime.cloud.status === 'current'}a sessão daqui é a mais recente{:else if runtime.cloud.status === 'error'}não consegui ler
          ({runtime.cloud.message}){:else}verifica ao abrir a página{/if}
      </p>
    {/if}
    {#if runtime.publish.enabled}
      <p class="muted small">
        Envio automático para o Drive:
        {#if runtime.publish.status === 'pending'}a enviar daqui a instantes…{:else if runtime.publish.status === 'sent'}enviado às
          {new Date(runtime.publish.at).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}{:else if runtime.publish.status === 'error'}falhou
          ({runtime.publish.message}){:else}ligado, envia depois de cada alteração{/if}
      </p>
    {/if}
    <p class="row">
      <button class="primary" onclick={copyLink}>{copied ? 'Copiado ✓' : 'Copiar link'}</button>
      {#if runtime.link.loaded === 'newer'}
        <span class="muted small">Esta página abriu com um link mais recente do que a sessão que aqui estava: ficou a do link.</span>
      {:else if runtime.link.loaded === 'older'}
        <span class="muted small">O link com que abriste era mais antigo do que a sessão deste computador: ficou a daqui.</span>
      {/if}
    </p>
  </aside>
{/if}

{#if runtime.showHelp}
  <aside class="help">
    <ul>
      <li><kbd>1</kbd>–<kbd>9</kbd> fazem fade in à cena e fade out ao que estava a tocar. Clique numa cena só a mostra, duplo clique faz fade in.</li>
      <li>Cada cena tem Música, Combate, Ambiente e Efeitos. Fade in numa cena toca a primeira faixa de Música e a primeira de Ambiente; o botão de um grupo faz fade in à primeira faixa dele, ou, no Ambiente, a todas. Play numa faixa ou num grupo torna a cena dela a ativa e faz fade out às outras cenas. Disparar um efeito não pára nada: toca por cima do que estiver a soar. Música e Combate alternam: tocar uma faz fade out à outra. Arrasta a pega ⠿ de uma faixa para a reordenar ou mover para outro grupo; a primeira de cada grupo é a principal. Os efeitos também se reordenam pela pega, e as teclas seguem a ordem.</li>
      <li>O botão <kbd>♪ Todas</kbd>, na barra de cima, mostra os sons de todas as cenas por tipo: Música, Combate, Ambiente e Efeitos. Um som que esteja em várias cenas aparece uma só vez: o botão ao lado diz a cena e quantas mais há, por exemplo <kbd>Urzin +5</kbd>. Clica nele para marcar as cenas do som; <kbd>↗</kbd> abre a cena. Mudar ali o volume, o fim, o fade ou o nome vale para todas as cenas do som; dentro de uma cena, só para ela. O Play usa a cena ativa, se o som for dela, e senão a primeira. <kbd>+ Adicionar</kbd> e a barra de colar funcionam lá também: escolhe-se a cena que recebe o som, ou <kbd>Sem cena</kbd>. Um som sem cena só aparece ali e toca junto com a cena ativa: a música troca com a música ou combate, o ambiente toca por cima. Começar uma cena faz-lhe fade out. Para o pôr em cenas, marca-as onde diz <kbd>Sem cena</kbd>. <kbd>+ Pasta</kbd> junta de uma vez os sons da pasta que faltarem ali. Arrastar a pega ⠿ reordena um som ou muda-o de secção, sempre dentro da cena dele; ao passar a efeito perde o ponto de fim e o fade, e as playlists não podem ser efeitos.</li>
      <li>Todos os fades duram 6 segundos. O botão <kbd>Fade</kbd> de cada faixa, ligado por defeito, desliga o fade in dela: entra de imediato. O fade out mantém-se sempre.</li>
      <li>O botão <kbd>⧉</kbd> de uma faixa ou efeito copia o link e deixa-o pronto a colar: no fundo de qualquer cena escolhe onde, Música, Combate, Ambiente ou Efeitos. A cópia fica com o mesmo volume e definições.</li>
      <li>O campo <kbd>fim</kbd> de cada vídeo corta a faixa mais cedo: escreve <kbd>1:30</kbd> e ela volta ao início nesse ponto, com o mesmo fade. Vazio toca até ao fim.</li>
      <li><kbd>Q</kbd>–<kbd>P</kbd>, <kbd>A</kbd>–<kbd>L</kbd>, <kbd>Z</kbd>–<kbd>M</kbd> disparam os efeitos da cena que está no ecrã, pela ordem em que estão.</li>
      <li>Para encontrar um som depressa em <kbd>♪ Todas</kbd>, usa as tags: os botões por cima da lista mostram só os sons com essa tag, e outro clique mostra tudo outra vez. O número diz quantos sons a têm; a cinzento, ainda nenhum. Não para nada do que esteja a tocar. O <kbd>#</kbd> ao lado de cada som escolhe as tags dele e cria novas. Valem para o som em todas as cenas.</li>
      <li>Além do YouTube, uma faixa ou um efeito pode ser um ficheiro teu. O botão <kbd>Pasta</kbd> escolhe a pasta uma vez em cada computador e junta logo todos os sons dela em <kbd>♪ Todas</kbd>, sem cena, cada um na secção da sua subpasta. Quando o browser voltar a pedir o clique, só entram os ficheiros novos: um som que removeste não volta. Os ficheiros aparecem também na lista <kbd>Ficheiro…</kbd> ao adicionar. Nada é enviado nem fica público. Uma pasta da Drive serve, com a app da Drive aberta e a pasta marcada como disponível offline. A partir daí a página abre e os ficheiros tocam sem internet. Só no Chrome e no Edge, em computador.</li>
      <li>Ao adicionar, escreve parte do nome de um som para o procurar entre os ficheiros da pasta e os sons, do YouTube ou da pasta, que já tens nas cenas ou em <kbd>♪ Todas</kbd>. Clica no que queres, ou escolhe com as setas e <kbd>Enter</kbd>, e depois no botão da secção. Colar um link do YouTube continua a funcionar.</li>
      <li>O mesmo som pode estar no PC e no YouTube: a página usa o ficheiro do PC e, se ele faltar, passa para o YouTube, com o mesmo volume e definições. Sabe que são o mesmo pela lista <kbd>faixas.md</kbd> da tua pasta. Ao adicionar, não repete um som que já lá esteja e diz-te onde está. Um som que não esteja em lado nenhum fica no seu lugar, a vermelho, e volta sozinho quando o ficheiro voltar. O botão <kbd>⇄</kbd> dele troca-o por outro ficheiro ou link, com as mesmas definições.</li>
      <li>Um som com ficheiro na pasta tem o nome do ficheiro. Para o mudar, muda o nome do ficheiro.</li>
      <li>Remover uma faixa ou um efeito pode desfazer-se durante 8 segundos, no aviso que aparece em baixo.</li>
      <li><kbd>Esc</kbd> ou <kbd>0</kbd> fazem fade out a tudo.</li>
      <li>O browser só deixa tocar som depois de um clique na página. Se uma cena não arrancar, clica em qualquer lado e tenta de novo.</li>
      <li>Todas as tracks carregam ao abrir a página e ficam pré-carregadas em silêncio, prontas a arrancar sem atraso. Só os sons sem cena, se a pasta não estiver aberta, esperam que lhes toques.</li>
      <li>Círculo à esquerda de cada track: laranja intermitente a carregar, verde pronta a tocar ou em fade out, verde com brilho a tocar ou em fade in, vermelho erro.</li>
      <li>Tudo fica guardado neste browser e no link da página. O botão Link copia-o para abrires a mesma sessão noutro computador. Exportar e Importar continuam a funcionar.</li>
    </ul>
  </aside>
{/if}

<style>
  header {
    padding: 0.7rem 1.2rem;
    border-bottom: 1px solid var(--line);
    background: var(--bg-2);
    position: sticky;
    top: 0;
    z-index: 10;
  }
  h1 {
    font-size: 1.2rem;
    margin: 0 0.6rem 0 0;
  }
  .master {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .master input[type='range'] {
    width: 10rem;
  }
  .num {
    width: 2.2em;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .grow {
    flex: 1;
  }
  .help {
    padding: 0.5rem 1.2rem;
    background: var(--bg-3);
    border-bottom: 1px solid var(--line);
    font-size: 0.9rem;
  }
  .help ul {
    margin: 0.3rem 0;
    padding-left: 1.2rem;
  }
  .conflict {
    border-left: 4px solid var(--accent);
  }
  .sync p {
    margin: 0.4rem 0;
  }
  .small {
    font-size: 0.85rem;
  }

</style>
