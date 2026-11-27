# Sala de Jogos

Plataforma de jogos no navegador para jogar com amigos (salas online com código). A tela inicial
(`index.html`) deixa escolher o jogo:

- **UNO** (`uno/`): jogo de cartas online ou treinando contra bots.
- **Adedonha** (`adedonha/`): sorteia a letra, todo mundo preenche as categorias e alguém grita STOP.

Nome e foto de perfil ficam salvos no navegador e valem para todos os jogos.

## UNO

1. Digite seu nome (e, se quiser, escolha uma foto de perfil).
2. **Criar sala**: gera um código de 5 caracteres para passar aos amigos. O dono pode adicionar bots e inicia a partida (de 2 a 5 jogadores).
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

1. Crie uma sala (ou entre com o código) ou jogue sozinho para treinar.
2. O dono escolhe as **categorias**, o número de **rodadas** e o **tempo** de cada rodada.
3. A cada rodada uma **letra** é sorteada (sem K, Q, W, X, Y, Z e sem repetir na partida).
4. Preencha uma palavra com a letra para cada categoria. Quem preencher tudo pode apertar **STOP!**, e a rodada acaba para todos (ou quando o tempo acabar).
5. Na **revisão**, todo mundo vê as respostas e pode clicar em **✗** para contestar a dos outros. A resposta é anulada se a maioria dos outros jogadores contestar.

Pontos: resposta só sua **10**, repetida **5** (sem diferenciar maiúsculas e acentos), em branco, com outra letra ou anulada **0**. Quem somar mais no fim vence.

## Como funciona o online

As salas usam o **Supabase Realtime** (canais `uno-sala-CÓDIGO` e `adedonha-sala-CÓDIGO`), sem banco de dados.
O navegador de quem cria a sala roda a partida e transmite o estado; os convidados só enviam as jogadas.

- No UNO, se um convidado sai no meio da partida, um bot assume as cartas dele. Na Adedonha, ele sai do placar.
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
  - `js/regras.js`: letras, STOP, votos e pontuação
  - `js/main.js`: telas, sala de espera, rodada, revisão e placar
