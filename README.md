# Sala de Jogos

Plataforma de jogos no navegador para jogar com amigos (salas online com código). A tela inicial
(`index.html`) deixa escolher o jogo:

- **UNO** (`uno/`): jogo de cartas online ou treinando contra bots.
- **Adedonha** (`adedonha/`): sorteia a letra, todo mundo preenche as categorias e alguém grita STOP.

Nome e foto de perfil ficam salvos no navegador e valem para todos os jogos.

## UNO

1. Digite seu nome (e, se quiser, escolha uma foto de perfil).
2. **Criar sala**: gera um código de 5 caracteres para passar aos amigos. O dono escolhe o **limite de jogadores** (de 2 a 10, padrão 5), pode adicionar bots e inicia a partida.
3. **Entrar**: digite o código que recebeu.
4. **Treinar sozinho**: partida local contra bots, sem internet.

### Regras

- Jogue uma carta da mesma **cor** ou do mesmo **número/símbolo** da mesa.
- **⊘ Pular**, **⇄ Inverter**, **+2**, **✦ Coringa** (escolhe a cor) e **+4**.
- **Corte** (3 ou mais jogadores): quem tem uma carta idêntica (mesma cor e mesmo número/símbolo) à que acabou de ser jogada pode jogá-la fora da sua vez, antes do jogador da vez. Quem estava na vez perde a vez e a partida segue a partir de quem cortou. Coringas não cortam.
- **Carta 0**: quem joga um 0 escolhe um jogador para ver as cartas dele ou trocar de mão com ele (ou não usar o efeito). A vez só passa depois da escolha.
- **Acumular +2/+4**: um +2 é coberto por +2 de qualquer cor ou por +4; um +4 é coberto por +4, ou por +2 da cor escolhida. Quem não cobrir clica em **Pegar cartas** (ou no monte), pega tudo que acumulou e perde a vez.
- Sem jogada, clique no monte para comprar.
- Com 2 cartas na mão, clique em **UNO!** antes de jogar ou compre 2 de castigo.

Durante a partida toca uma música de fundo baixinha (botão 🔊/🔇 na mesa).

## Adedonha

A sala funciona como a do UNO: o dono escolhe o limite de jogadores (de 2 a 10), adiciona bots, e quem sai no meio da partida vira bot.
Também dá para **treinar sozinho contra bots**.

1. O dono escolhe **10 temas** e o número de **rodadas** (linhas do papel).
2. Cada jogador tem um **papel**: a primeira linha tem os temas, a última coluna é o **Total**, e cada rodada é uma linha.
   Os papéis dos colegas aparecem virados de costas.
3. Antes de cada linha, todos escolhem de **1 a 5 dedos** numa placa. A soma conta o alfabeto (com K, W e Y) e dá a letra: 5 = E, 11 = K, e depois do Z volta ao A.
4. Escreva uma palavra com a letra para cada tema (o campo fica vermelho se a palavra começar com outra letra).
5. Todos preenchem ao mesmo tempo, sem relógio, e ninguém é obrigado a preencher tudo. O primeiro que apertar **STOP!** encerra a linha para todos.
6. Aparece a **conferência** com as respostas de todos (verde = só um escreveu, amarelo = iguais, vermelho = não vale).
   Quem decide se uma resposta é mesmo do tema são os jogadores: clique na resposta de outro jogador para votar que **não vale**.
   Ela é anulada quando mais da metade dos jogadores (sem contar o dono da resposta e os bots) vota contra.
7. Quando todos apertam **Próxima rodada**, os pontos da linha (já com os votos) são somados e começa a próxima.

Pontos: resposta só sua **10**, igual à de um ou mais colegas **5** (sem diferenciar maiúsculas e acentos), em branco, com outra letra ou anulada **0**.
Os pontos de cada linha vão para a coluna Total, e a próxima linha é liberada. Quem somar mais no fim vence.

As listas de palavras em `adedonha/js/palavras.js` agora servem só para os bots escolherem o que escrever.

## Como funciona o online

As salas usam o **Supabase Realtime** (canais `uno-sala-CÓDIGO` e `adedonha-sala-CÓDIGO`), sem banco de dados.
O navegador de quem cria a sala roda a partida e transmite o estado; os convidados só enviam as jogadas.

- Se um convidado sai no meio da partida, um bot assume o lugar dele (as cartas no UNO, o papel na Adedonha).
- Se o dono sai, a sala é encerrada para todos.

A configuração do Supabase fica em `comum/config.js`.

## Estrutura

- `index.html`: tela inicial para escolher o jogo
- `comum/`: o que todos os jogos usam
  - `base.css`: visual básico (botões, formulários, sala de espera, fotos, modais)
  - `config.js`, `rede.js`: conexão das salas (Supabase Realtime)
  - `perfil.js`: nome e foto de perfil
- `uno/`
  - `index.html`, `style.css`: telas e visual da mesa
  - `js/game.js`: regras da partida e jogadas dos bots
  - `js/motor.js`: roda a partida, controla os bots e gera a "foto" da mesa
  - `js/main.js`: telas, sala de espera e interface da mesa
  - `audio/musica-fundo.webm`: música de fundo
- `adedonha/`
  - `index.html`, `style.css`: telas e visual
  - `js/palavras.js`: palavras de cada tema que os bots usam
  - `js/regras.js`: dedos e letra, STOP, votos e pontos
  - `js/main.js`: telas, sala de espera, papel, placa de dedos e placar
