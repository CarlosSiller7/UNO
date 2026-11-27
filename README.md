# UNO

Jogo de cartas no navegador, online com amigos (salas com código) ou treinando contra bots.

## Como jogar

1. Abra o `index.html` no navegador.
2. Digite seu nome.
3. **Criar sala**: gera um código de 5 caracteres para passar aos amigos. O dono pode adicionar bots e inicia a partida (de 2 a 5 jogadores).
4. **Entrar**: digite o código que recebeu.
5. **Treinar sozinho**: partida local contra bots, sem internet.

### Regras

- Jogue uma carta da mesma **cor** ou do mesmo **número/símbolo** da mesa.
- **⊘ Pular**, **⇄ Inverter**, **+2**, **✦ Coringa** (escolhe a cor) e **+4**.
- **Corte** (3 ou mais jogadores): quem tem uma carta idêntica (mesma cor e mesmo número/símbolo) à que acabou de ser jogada pode jogá-la fora da sua vez, antes do jogador da vez. Quem estava na vez perde a vez e a partida segue a partir de quem cortou. Coringas não cortam.
- **Carta 0**: quem joga um 0 escolhe um jogador para ver as cartas dele ou trocar de mão com ele (ou não usar o efeito). A vez só passa depois da escolha.
- **Acumular +2/+4**: um +2 é coberto por +2 de qualquer cor ou por +4; um +4 é coberto por +4, ou por +2 da cor escolhida. Quem não cobrir clica em **Pegar cartas** (ou no monte), pega tudo que acumulou e perde a vez.
- Sem jogada, clique no monte para comprar.
- Com 2 cartas na mão, clique em **UNO!** antes de jogar ou compre 2 de castigo.

## Como funciona o online

As salas usam o **Supabase Realtime** (canais `uno-sala-CÓDIGO`), sem banco de dados.
O navegador de quem cria a sala roda a partida (regras + bots) e transmite a mesa,
e os convidados só enviam as jogadas.

- Se um convidado sai no meio da partida, um bot assume as cartas dele.
- Se o dono sai, a sala é encerrada para todos.

A configuração do Supabase fica em `js/config.js`.

## Estrutura

- `index.html`: telas (entrada, sala de espera, mesa, escolha de cor, fim de jogo)
- `style.css`: visual
- `js/game.js`: regras da partida e jogadas dos bots
- `js/motor.js`: roda a partida, controla os bots e gera a "foto" da mesa
- `js/rede.js`: conexão das salas (Supabase Realtime)
- `js/main.js`: telas, sala de espera e interface da mesa
