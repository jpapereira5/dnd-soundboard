# D&D Soundboard

Mesa de som para sessões de D&D que corre inteiramente no browser. Toca vários vídeos, playlists do YouTube ou ficheiros de áudio ao mesmo tempo, cada um com volume próprio, fade in/out e loop.

## Funcionalidades

- **Cenas** (Taberna, Floresta, Cripta...): fade in numa cena faz fade out ao que estava a tocar. Todos os fades duram 6 segundos.
- **Botão "♪ Todas"**, na barra de cima, sempre à vista: os sons de todas as cenas numa só vista, divididos por Música, Combate, Ambiente e Efeitos, com os mesmos controlos. Cada som aparece uma só vez em cada secção, mesmo que esteja em várias cenas. O botão ao lado dele diz a cena e quantas mais há (`Urzin +5`) e abre a lista de cenas: um visto põe o som nessa cena, tirar o visto tira-o, e `↗` abre a cena. Mudar ali o volume, o fim, o fade ou o nome muda-o em todas as cenas do som; dentro de uma cena muda só nela. O Play usa a cena que estiver ativa, se o som for dela, e senão a primeira. Também dali se adicionam ou colam sons, sem cena (o que vem por defeito ao adicionar) ou na cena escolhida. Um som sem cena só aparece neste separador e toca junto com a cena ativa, sem a mudar: música e combate alternam, o ambiente toca por cima, e começar uma cena faz-lhe fade out; os vistos do botão "Sem cena" ao lado dele põem-no nas cenas que se quiser. Os sons da pasta entram ali sozinhos quando ela se abre (ver Ficheiros), e o botão `+ Pasta (n)` junta os que faltarem, cada um na secção da sua subpasta: `musica`, `combate`, `ambiente` (e `criaturas`) e `efeitos_sonoros`; o resto vai para Música. Um som sem cena cujo ficheiro não se consiga ler só carrega o vídeo quando se toca. Os sons também se arrastam pela pega para reordenar ou mudar de secção, sem mudar de cena. Uma faixa que passa a efeito perde o ponto de fim e o fade; as playlists não podem ser efeitos.
- **Quatro grupos por cena**: Música e Combate alternam, tocar uma faz fade out à outra; Ambiente toca sempre com a cena, e cada som novo entra com o volume a 30 em vez de 70, para ficar por baixo da música; Efeitos são sons curtos disparados por botão ou tecla, sem loop, que tocam por cima do que estiver a soar sem parar nada. Fade in numa cena toca a primeira faixa de Música e a primeira de Ambiente; o botão de cada grupo (Música, Combate, Ambiente) faz fade in ao grupo: à primeira faixa, ou, no Ambiente, a todas. Play numa faixa ou num grupo torna a cena dela a ativa e faz fade out ao que tocava noutras cenas. As faixas arrastam-se pela pega para reordenar ou mudar de grupo; a primeira de cada grupo é a principal.
- **Tracks**: vídeo ou playlist do YouTube, sempre em loop. Volume independente, shuffle em playlists. O botão `Fade` de cada faixa, ligado por defeito, desliga só o fade de entrada dessa faixa; a saída faz sempre fade. Um vídeo pode ter um ponto de fim (campo `fim`, ex. `1:30`): o loop acontece aí em vez do fim real, com o mesmo crossfade, útil para cortar outros e cartões finais.
- **Ficheiros**: um som também pode ser um ficheiro de áudio de uma pasta do computador, escolhida uma vez com o botão `Pasta`. Ao escolhê-la, todos os sons dela entram em "♪ Todas", sem cena e sem repetir os que já lá estão. Quando o browser pede de novo o clique para ler a mesma pasta, só entram ficheiros novos, para um som removido não voltar. A página lê-os dali, sem os enviar para lado nenhum; a sessão guarda só o caminho dentro da pasta. Uma pasta da Google Drive sincronizada pela app de computador serve todos os computadores. Usa os mesmos fades, loops e volumes. Só em Chrome e Edge, em computador.
- **PC e YouTube, o mesmo som**: se a pasta tiver na raiz um `faixas.md` com uma tabela em que a primeira coluna é o nome do ficheiro e a linha tem o link do vídeo, a página sabe que os dois são o mesmo som. Toca o ficheiro sempre que o consegue ler e, se não, o vídeo, sem mudar volume, cena nem definições; se o ficheiro falhar a meio, continua pelo YouTube, do início. Nunca troca de fonte com o som a tocar se nada falhou. Um ficheiro que mude de subpasta é encontrado pelo nome, e um que mude de nome é encontrado pelo `faixas.md`, se a lista mudar com ele.
- **Tags**: em "♪ Todas", o botão `#` ao lado de cada som abre uma lista de tags para marcar, com um campo para criar outras. Os botões por cima das secções, que ficam à vista ao descer, mostram só os sons com essa tag; outro clique mostra tudo. Cada um diz quantos sons tem, e fica a cinzento se nenhum a tiver. Filtrar não para nada. Uma tag é do som, por isso vale em todas as cenas e secções dele. Se uma tabela do `faixas.md` tiver uma coluna `Tags`, com as tags separadas por vírgulas, elas são o ponto de partida de cada som ainda sem tags; o que se muda na página fica na sessão e manda sobre a lista. Todas as tags dessa coluna aparecem nos botões e na lista do `#`, mesmo as de uma linha que não seja de um som: serve para juntar tags só tuas, como as de uma campanha.
- **Nomes**: um som com ficheiro na pasta tem o nome do ficheiro, sem a extensão. Para o mudar, muda-se o nome do ficheiro. Os que só existem no YouTube têm o nome que lhes deres.
- **Procurar ao adicionar**: escrever parte do nome no campo de adicionar mostra os sons com essas palavras, sem ligar a acentos nem maiúsculas: os ficheiros da pasta e os sons, do YouTube ou da pasta, que já estão nas cenas ou em "♪ Todas". Cada som aparece uma vez, com a secção e a origem. Escolhe-se com um clique ou com as setas e `Enter`; o botão da secção do som fica pronto, e outro `Enter` junta-o. Um link do YouTube cola-se no mesmo campo, como antes.
- **Sem repetidos**: adicionar um som que já está na cena, ou em qualquer cena quando se adiciona sem cena, não cria outro; um aviso diz onde está. Se existia sem cena, passa para a cena escolhida. Cenas diferentes podem ter o mesmo som, tal como uma faixa e um efeito.
- **Sons em falta**: um som que não está na pasta nem no YouTube fica no lugar, a vermelho, com nome e definições. Volta sozinho quando o ficheiro voltar. O botão `⇄`, que só aparece nos sons a vermelho, dá-lhe outro ficheiro ou link sem perder nome, volume, posição e o resto. Uma cena cuja primeira faixa falta não toca a seguinte: fica sem ela.
- **Sem internet**: escolhida a pasta, a página fica guardada no browser e abre offline, com os ficheiros a tocar. As faixas do YouTube ficam com "sem internet".
- **Copiar e colar**: o botão `⧉` de uma faixa ou efeito copia o link para a área de transferência e deixa-o pronto a colar; no fundo de qualquer cena aparece "Colar em" com os quatro destinos. A cópia mantém volume, shuffle, fim e fade.
- **Atalhos**: `1`–`9` ativam cenas, `Q`–`P`, `A`–`L`, `Z`–`M` disparam os efeitos da cena no ecrã, pela ordem em que estão (arrastam-se pela pega para reordenar), `Esc` faz fade out a tudo.
- **Persistência** em `localStorage`, com exportação e importação em JSON.
- **Desfazer**: remover uma faixa ou um efeito pode desfazer-se durante 8 segundos; se estava a tocar, volta a entrar.
- **Link**: a sessão inteira vai comprimida no link da página (`#s=…`), que é atualizado a cada alteração. O botão "Link" copia-o; abri-lo noutro computador carrega essa sessão, se for mais recente do que a que lá está. Sem conta nem serviço externo.
- **Envio automático para o Drive**: com um Google Form configurado em `src/lib/publish.ts`, cada alteração envia o link para a folha de respostas desse form, que fica assim sempre com a versão mais recente. Se outro computador tiver mudado a sessão entretanto, a página pergunta qual das duas fica. Ver `LINK.md`.

## Limitações conhecidas

- O YouTube só toca pelo leitor oficial (IFrame API). Não há acesso ao áudio bruto, logo não há equalizador.
- Vídeos monetizados podem mostrar anúncios. YouTube Premium na conta do browser resolve.
- Os leitores do YouTube ficam na página com altura zero: só há áudio. Os termos do YouTube pedem um leitor visível, decisão assumida pelo autor.
- O browser só deixa tocar som depois de um clique na página.
- O loop de um vídeo usa dois leitores em crossfade de 6 segundos entre o fim e o início, por isso é contínuo. Entre faixas de uma playlist a transição é a do YouTube, com um pequeno silêncio.
- Pensado para desktop. Browsers móveis bloqueiam vários leitores em simultâneo.

## Desenvolvimento

```bash
npm install
npm run dev
```

`npm run check` corre o `svelte-check`; `npm run build` gera a pasta `dist`. O workflow `verificar.yml` corre os dois em cada push e pull request, e o `deploy.yml` publica no GitHub Pages a cada push para `main`.

O código que vale é o deste repositório. Na Google Drive há só um backup em zip, refeito sozinho quando o código muda: não se edita lá.
